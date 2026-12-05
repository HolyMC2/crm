<!-- Inbox left pane (286px): search + channel pills + conversation rows. handoff §5.1 -->
<template>
  <div
    class="flex flex-col bg-surface-base"
    :class="
      isMobile
        ? 'relative min-h-0 w-full flex-1'
        : 'w-[286px] flex-none border-r border-outline-gray-1'
    "
  >
    <!-- Phone: the shared search panel (ui/SearchPanel, WhatsApp pattern):
         only the search pill on top; focusing it slides open the channel
         toggles, filters, tags and recent chats over the greyed list. -->
    <SearchPanel
      v-if="isMobile"
      v-model:open="searchOpen"
      class="flex-none"
      :query="queueSearch"
      :placeholder="__('Buscar equipo, cliente…')"
      :label="__('Buscar en la bandeja')"
      @update:query="onPanelQuery"
    >
      <template #trailing>
        <button
          type="button"
          class="relative flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-6 hover:bg-surface-gray-2"
          :aria-label="__('Más opciones de la bandeja')"
          data-testid="queue-more"
          @click="moreOpen = true"
        >
          <LucideEllipsisVertical class="size-5" />
          <!-- lit only while the Sin asignar group is on the list: the same rule
               the list obeys, so the dot never points at something a filter or
               tag hides. The sheet keeps the full «sin atender» count. -->
          <span
            v-if="shownUnassigned.length"
            class="absolute right-2 top-2 size-2 rounded-full bg-surface-amber-7"
            aria-hidden="true"
          />
        </button>
      </template>
      <template #active>
        <div
          v-if="activeTabChip || queueTag"
          class="mb-1 flex flex-wrap gap-1.5"
        >
          <button
            v-if="activeTabChip"
            type="button"
            :class="chipClass(true)"
            :aria-label="__('Quitar filtro {0}', [activeTabChip.label])"
            data-testid="queue-active-tab"
            @click="setInboxTab('all')"
          >
            {{ activeTabChip.label }}
            <LucideX class="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            v-if="queueTag"
            type="button"
            :class="chipClass(true)"
            :aria-label="__('Quitar filtro {0}', [queueTag])"
            @click="setQueueTag(queueTag)"
          >
            🏷 {{ queueTag }}
            <LucideX class="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
        <!-- «Por responder»: everyone's conversations, or only mine (deal/lead owner) -->
        <div v-if="replying" class="mt-2 flex items-center gap-1.5">
          <button
            class="press inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
            :class="
              replyMine
                ? 'bg-surface-green-2 text-ink-green-8'
                : 'bg-surface-gray-2 text-ink-gray-6 hover:bg-surface-gray-3'
            "
            :aria-pressed="replyMine"
            data-testid="reply-mine"
            @click="setReplyMine(!replyMine)"
          >
            {{ __('Mine') }}
            <span v-if="replyQueue.data" class="text-[10px] opacity-70">{{
              replyQueue.data.mine
            }}</span>
          </button>
          <span class="text-[11px] text-ink-gray-5">{{
            __('Most overdue first')
          }}</span>
        </div>
        <QueueFilters v-if="filterableTab" summary class="mt-1" />
      </template>
      <RecentPicks
        v-if="!queueSearch"
        :picks="recent.picks.value"
        @pick="openRecent"
        @clear="recent.clear()"
      />
      <ChipGroup
        :label="__('Mostrar')"
        :options="tabOptions"
        :model-value="inboxTab"
        clear-value="all"
        testid="inbox-tab"
        @update:model-value="setInboxTab"
      />
      <!-- estado, actividad and the hand-picked statuses in place, not behind
           a «Filtros» popover (Marco, 2026-10-28) -->
      <QueueFilters v-if="filterableTab" inline />
      <ChipGroup
        v-if="(conversationTags.data || []).length"
        :label="__('Etiquetas')"
        :options="tagOptions"
        :model-value="queueTag || ''"
        @update:model-value="(tag) => setQueueTag(tag || queueTag)"
      />
    </SearchPanel>
    <div v-else class="flex-none px-3.5 pb-2.5 pt-3.5">
      <!-- Phone: the shell bar already names the page; message search, sound,
           push and the unattended count live behind ⋯ and «Nuevo trato» is the
           FAB (Shell S4, inbox #3–#6). -->
      <div class="mb-3 flex items-center justify-between">
        <div class="text-[15px] font-bold text-ink-gray-9">
          {{ __('Mi bandeja') }}
        </div>
        <div class="flex items-center gap-2">
          <button
            class="flex size-11 items-center justify-center text-ink-gray-5 hover:text-ink-gray-9 sm:size-auto"
            :title="__('Buscar mensajes')"
            :aria-label="__('Buscar mensajes')"
            @click="showGlobalSearch = true"
          >
            <LucideSearch class="h-4 w-4" />
          </button>
          <button
            class="flex size-11 items-center justify-center sm:size-auto"
            :class="soundEnabled ? 'text-ink-green-7' : 'text-ink-gray-5'"
            :title="
              soundEnabled
                ? __('Sonido de notificación activado')
                : __('Activar sonido de notificación')
            "
            :aria-label="__('Sonido de notificación')"
            :aria-pressed="soundEnabled"
            @click="toggleSound"
          >
            <LucideVolume2 v-if="soundEnabled" class="h-4 w-4" />
            <LucideVolumeX v-else class="h-4 w-4" />
          </button>
          <!-- Web Push toggle (spec 1.1) — was mobile-sidebar-only; desktop operators
               couldn't subscribe at all. Hidden when unsupported/unconfigured. -->
          <button
            v-if="!['unsupported', 'unconfigured'].includes(pushState)"
            class="flex size-11 items-center justify-center sm:size-auto"
            :class="pushState === 'on' ? 'text-ink-green-7' : 'text-ink-gray-5'"
            :disabled="pushBusy || pushState === 'denied'"
            :title="
              pushState === 'denied'
                ? __('Notificaciones bloqueadas en el navegador')
                : pushState === 'on'
                  ? __('Notificaciones push activadas')
                  : __('Activar notificaciones push')
            "
            :aria-label="__('Notificaciones push')"
            :aria-pressed="pushState === 'on'"
            @click="togglePush"
          >
            <LucideBellRing v-if="pushState === 'on'" class="h-4 w-4" />
            <LucideBellOff v-else class="h-4 w-4" />
          </button>
          <span
            class="rounded-full px-2 py-0.5 text-[11px] font-semibold"
            :class="
              unattendedTotal
                ? 'text-ink-amber-9 bg-surface-amber-2'
                : 'text-ink-green-8 bg-surface-green-2'
            "
            :title="
              __(
                'Cosas sin atender (sin asignar + vencidos + comentarios nuevos)',
              )
            "
            :aria-label="__('Cosas sin atender') + ': ' + unattendedTotal"
          >
            {{ unattendedTotal }}
          </span>
          <button
            class="min-h-11 rounded-6 px-2.5 py-1 text-[12px] font-semibold text-white sm:min-h-0"
            style="background: var(--brand)"
            :aria-label="__('New Deal')"
            @click="newDeal"
          >
            + {{ __('Trato') }}
          </button>
          <button
            v-if="!isMobile"
            class="text-[13px] text-ink-gray-5 hover:text-ink-gray-9"
            :aria-label="__('Ocultar bandeja')"
            :title="__('Ocultar bandeja')"
            @click="queueCollapsed = true"
          >
            ⟨
          </button>
        </div>
      </div>
      <!-- one row for the in-list search and «Filtros» -->
      <div class="mb-3 flex items-center gap-1">
        <div
          class="flex min-w-0 flex-1 items-center gap-2 rounded-[9px] border border-outline-gray-2 px-2.5 py-[7px] focus-within:border-outline-gray-4 focus-within:ring-1 focus-within:ring-outline-gray-3"
        >
          <LucideSearch class="h-3.5 w-3.5 flex-none text-ink-gray-4" />
          <input
            ref="searchEl"
            data-list-search
            :value="queueSearch"
            :aria-label="__('Buscar en la bandeja')"
            :placeholder="__('Buscar equipo, cliente…') + '  ( / )'"
            class="w-full border-0 bg-transparent text-[12.5px] text-ink-gray-8 placeholder:text-ink-gray-4 focus:outline-none focus:ring-0"
            @input="onSearchInput($event.target.value)"
            @keydown.esc="clearQueueSearch"
          />
          <button
            v-if="queueSearch"
            class="flex size-4 flex-none items-center justify-center rounded-full text-ink-gray-5 hover:bg-surface-gray-3 hover:text-ink-gray-7"
            :aria-label="__('Limpiar búsqueda')"
            :title="__('Limpiar búsqueda')"
            @click="clearQueueSearch"
          >
            <LucideX class="h-3 w-3" />
          </button>
        </div>
        <!-- record filters: estado del trato / lead / reparación + rango de
             fechas. Only on the conversation-list tabs — Por responder, Comentarios
             and Por aprobar are separate surfaces with their own queries. -->
        <QueueFilters v-if="filterableTab" />
      </div>
      <!-- omnichannel tabs (Meta-style): Todos | WhatsApp | Messenger | Comentarios | …
           They wrap and never scroll sideways (Marco, 2026-10-21). -->
      <div class="flex flex-wrap gap-1.5">
        <button
          v-for="t in inboxTabs"
          :key="t.id"
          class="inline-flex flex-none items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold"
          :class="
            inboxTab === t.id
              ? 'bg-surface-green-2 text-ink-green-8'
              : 'bg-surface-gray-2 text-ink-gray-6 hover:bg-surface-gray-3'
          "
          :aria-pressed="inboxTab === t.id"
          :title="t.title || undefined"
          :data-testid="`inbox-tab-${t.id}`"
          @click="setInboxTab(t.id)"
        >
          <span
            v-if="t.dot"
            class="h-1.5 w-1.5 rounded-full"
            :style="`background:${t.dot}`"
          />
          {{ t.label }}
          <span v-if="t.count != null" class="text-[10px] opacity-70">{{
            t.count
          }}</span>
        </button>
      </div>
      <!-- «Por responder»: everyone's conversations, or only mine (deal/lead owner) -->
      <div v-if="replying" class="mt-2 flex items-center gap-1.5">
        <button
          class="press inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
          :class="
            replyMine
              ? 'bg-surface-green-2 text-ink-green-8'
              : 'bg-surface-gray-2 text-ink-gray-6 hover:bg-surface-gray-3'
          "
          :aria-pressed="replyMine"
          data-testid="reply-mine"
          @click="setReplyMine(!replyMine)"
        >
          {{ __('Mine') }}
          <span v-if="replyQueue.data" class="text-[10px] opacity-70">{{
            replyQueue.data.mine
          }}</span>
        </button>
        <span class="text-[11px] text-ink-gray-5">{{
          __('Most overdue first')
        }}</span>
      </div>
      <!-- what narrows the list beyond the default view, and «Limpiar»; renders
           nothing in the default view -->
      <QueueFilters v-if="filterableTab" summary class="mt-2" />
      <!-- 🏷 etiqueta filter (spec 2.2) — wraps, tap toggles -->
      <div
        v-if="(conversationTags.data || []).length"
        class="mt-2 flex flex-wrap gap-1.5"
      >
        <button
          v-for="tg in conversationTags.data"
          :key="tg"
          class="press flex-none whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold"
          :class="
            queueTag === tg
              ? 'bg-surface-violet-2 text-ink-violet-8'
              : 'bg-surface-gray-2 text-ink-gray-6 hover:bg-surface-gray-3'
          "
          :aria-pressed="queueTag === tg"
          @click="setQueueTag(tg)"
        >
          🏷 {{ tg }}
        </button>
      </div>
    </div>

    <!-- listbox: roving-tabindex rows (one tab stop), ↑/↓/Home/End move focus, Enter
      opens (native button). Selection is exposed via aria-selected, not colour alone. -->
    <div
      ref="listEl"
      role="listbox"
      :aria-label="__('Conversaciones')"
      class="scb flex-1 overflow-y-auto px-2 pt-0.5"
      :class="isMobile ? 'pb-24' : 'pb-2.5'"
      @keydown="onListKeydown"
      @touchstart="ptrStart"
      @touchmove="ptrMove"
      @touchend="ptrEnd"
      @touchcancel="ptrEnd"
    >
      <!-- pull-to-refresh indicator (mobile): grows with the drag, spins while loading -->
      <div
        v-if="ptrY > 0 || ptrRefreshing"
        class="flex items-center justify-center overflow-hidden"
        :style="`height:${ptrRefreshing ? 40 : Math.min(ptrY, 64)}px`"
        aria-hidden="true"
      >
        <LucideRefreshCw
          class="h-4.5 w-4.5 text-ink-gray-5"
          :class="ptrRefreshing ? 'animate-spin' : ''"
          :style="!ptrRefreshing ? `transform:rotate(${ptrY * 2.4}deg)` : ''"
        />
      </div>
      <!-- "Sin asignar": inbound WhatsApp from numbers with no Lead/Deal. Pinned
        above the deals so an unknown customer never goes unseen; clicking opens
        the orphan thread + Crear Lead/Trato. -->
      <div v-if="shownUnassigned.length" class="mb-1.5">
        <div
          class="flex items-center gap-1.5 px-1.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wide text-ink-amber-9"
        >
          ⚠ {{ __('Sin asignar') }}
          <span
            class="rounded-full bg-surface-amber-1 px-1.5 text-[10px] text-ink-amber-9"
            >{{ shownUnassigned.length }}</span
          >
        </div>
        <button
          v-for="u in shownUnassigned"
          :key="orphanKey(u)"
          data-key-row
          role="option"
          :aria-selected="
            activeUnassigned ===
            (u.last_channel === 'messenger' ? u.psid : u.phone)
          "
          :tabindex="rovingKey === orphanKey(u) ? 0 : -1"
          class="mb-1 block w-full rounded-[11px] p-[11px] text-left hover:bg-surface-gray-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-amber-4"
          :class="
            activeUnassigned ===
            (u.last_channel === 'messenger' ? u.psid : u.phone)
              ? 'bg-surface-amber-1'
              : ''
          "
          :style="
            activeUnassigned ===
            (u.last_channel === 'messenger' ? u.psid : u.phone)
              ? 'border-left:3px solid #f59e0b'
              : 'border-left:3px solid #f59e0b66'
          "
          @click="
            selectUnassigned(
              u.last_channel === 'messenger' ? u.psid : u.phone,
              u.last_channel,
            )
          "
        >
          <div class="mb-1 flex items-center gap-2">
            <span
              class="flex h-[30px] w-[30px] flex-none items-center justify-center rounded-full bg-surface-amber-1 text-ink-amber-9"
            >
              <LucideMessageCircleQuestion class="h-4 w-4" />
            </span>
            <div class="min-w-0 flex-1">
              <div class="flex min-w-0 items-center gap-1.5">
                <span
                  class="truncate text-[13px] font-semibold text-ink-gray-9"
                  >{{
                    u.contact_name ||
                    (u.last_channel === 'messenger'
                      ? __('Messenger') + ' ' + (u.psid || '').slice(-6)
                      : formatPhone(u.phone))
                  }}</span
                >
                <!-- registered with «+ Cliente», still no Lead/Deal: stays here
                     until archived (notes and follow-ups live on the contact) -->
                <span
                  v-if="u.registered"
                  class="flex-none rounded-4 px-1.5 py-0.5 text-[9.5px] font-semibold"
                  style="color: #5b21b6; background: #ede9fe"
                  >{{ __('Contacto') }}</span
                >
              </div>
              <div class="truncate text-[11px] text-ink-gray-5">
                {{
                  u.last_channel === 'messenger'
                    ? __('Messenger')
                    : formatPhone(u.phone)
                }}
              </div>
            </div>
            <div
              class="flex-none text-right text-[10px] font-semibold text-ink-gray-4"
            >
              {{ timeAgo(u.last_message_ts) }}
            </div>
          </div>
          <div class="flex items-center gap-1.5 text-[11.5px] text-ink-gray-6">
            <span
              v-if="u.last_message"
              class="size-1.5 flex-none rounded-full"
              :style="`background: ${u.last_channel === 'messenger' ? '#0084ff' : '#25d366'}`"
              :title="chName(u.last_channel || 'whatsapp')"
            /><span v-if="u.last_message" class="sr-only">{{
              chName(u.last_channel || 'whatsapp')
            }}</span>
            <span v-if="u.last_message" class="truncate"
              >{{ u.last_direction === 'out' ? '↪ ' : ''
              }}{{ lastMessageText(u.last_message) }}</span
            >
            <span
              v-if="u.count > 1"
              class="flex-none text-[10px] text-ink-gray-4"
              >· {{ u.count }}</span
            >
          </div>
          <!-- Messenger: answered (and from where: CRM, bot or Meta's apps) or how
               long the customer has waited and how much of Meta's 24 h is left.
               Meta's automatic greeting is not an answer (utils/messengerOrigin). -->
          <div v-if="orphanChip(u)" class="mt-1 flex">
            <span
              class="rounded-4 px-1.5 py-px text-[11px] font-semibold"
              :class="ORIGIN_CHIP_CLASS[orphanChip(u).tone]"
              :title="orphanChip(u).title"
              data-testid="orphan-chip"
              >{{ orphanChip(u).text }}</span
            >
          </div>
        </button>
        <div class="mx-1 mb-1 mt-0.5 border-b border-outline-gray-1" />
      </div>

      <!-- «Limpiados»: the ledger of conversations an operator marked handled with the
           × on the Responder chip. On a CLOSED deal that also takes it out of the queue,
           so this is where it went — with who cleared it and when. A «Sin asignar» chat
           the assistant cleared after a bare «ok» (`unassigned`) opens as that chat. -->
      <div
        v-if="
          inboxTab !== 'comments' &&
          inboxTab !== 'aprobar' &&
          inboxTab !== 'snoozed' &&
          !replying &&
          !unstatusedHidden
        "
        class="mb-1.5"
      >
        <button
          class="flex w-full items-center gap-1.5 rounded-5 px-1.5 py-1 text-[10px] font-bold uppercase tracking-wide text-ink-gray-5 hover:bg-surface-gray-2"
          :aria-expanded="showCleared"
          @click="toggleCleared"
        >
          <LucideCheckCheck class="h-3 w-3" />
          {{ __('Limpiados') }}
          <span
            v-if="showCleared && (cleared.data || []).length"
            class="rounded-full bg-surface-gray-3 px-1.5 text-ink-gray-6"
            >{{ (cleared.data || []).length }}</span
          >
          <LucideChevronDown
            class="ml-auto h-3.5 w-3.5 transition-transform"
            :class="showCleared ? 'rotate-180' : ''"
          />
        </button>
        <div v-if="showCleared" class="mt-0.5">
          <div
            v-if="cleared.loading && !(cleared.data || []).length"
            class="px-2 py-3 text-center text-[11px] text-ink-gray-4"
          >
            {{ __('Cargando…') }}
          </div>
          <div
            v-else-if="!(cleared.data || []).length"
            class="px-2 py-3 text-center text-[11px] text-ink-gray-4"
          >
            {{ __('Nada limpiado todavía') }}
          </div>
          <button
            v-for="c in cleared.data || []"
            :key="'cleared:' + clearedKey(c)"
            class="mb-1 block w-full rounded-[11px] p-[11px] text-left opacity-75 hover:bg-surface-gray-2 hover:opacity-100"
            style="border-left: 3px solid #94a3b8"
            @click="openCleared(c)"
          >
            <div class="flex items-center gap-2">
              <span
                class="flex h-[30px] w-[30px] flex-none items-center justify-center rounded-full bg-surface-gray-3 text-ink-gray-7"
              >
                <LucideCheckCheck class="h-3.5 w-3.5" />
              </span>
              <div class="min-w-0 flex-1">
                <div class="truncate text-[13px] font-semibold text-ink-gray-8">
                  {{
                    c.contact_name ||
                    (c.unassigned
                      ? c.last_channel === 'messenger'
                        ? __('Messenger') + ' ' + (c.psid || '').slice(-6)
                        : formatPhone(c.phone)
                      : formatPhone(c.mobile_no))
                  }}
                </div>
                <div class="truncate text-[11px] text-ink-gray-5">
                  {{
                    c.unassigned
                      ? __('Sin asignar')
                      : recordStageLabel(c.status, c.ref_doctype) || '—'
                  }}
                  ·
                  {{ __('por') }}
                  {{ (c.cleared_by || '').split('@')[0] }}
                </div>
              </div>
              <div
                class="flex-none text-right text-[10px] font-semibold text-ink-gray-4"
              >
                {{ timeAgo(c.cleared_at) }}
              </div>
            </div>
          </button>
        </div>
        <div class="mx-1 mb-1 mt-0.5 border-b border-outline-gray-1" />
      </div>

      <!-- "Archivados": orphans the operator closed-but-kept (no lead/deal worth opening).
        Discreet collapsed toggle; loaded on demand. The thread stays reachable + replyable
        and a NEWER inbound auto-resurfaces it back into "Sin asignar". -->
      <!-- orphans carry no deal/lead/repair status, so a record filter must hide them —
           otherwise "Completado" still shows a wall of Sin-asignar numbers -->
      <div
        v-if="
          inboxTab !== 'comments' &&
          inboxTab !== 'aprobar' &&
          inboxTab !== 'snoozed' &&
          !replying &&
          !unstatusedHidden
        "
        class="mb-1.5"
      >
        <button
          class="flex w-full items-center gap-1.5 rounded-5 px-1.5 py-1 text-[10px] font-bold uppercase tracking-wide text-ink-gray-5 hover:bg-surface-gray-2"
          :aria-expanded="showArchived"
          @click="toggleArchived"
        >
          <LucideArchive class="h-3 w-3" />
          {{ __('Archivados') }}
          <span
            v-if="showArchived && visibleArchived.length"
            class="rounded-full bg-surface-gray-3 px-1.5 text-ink-gray-6"
            >{{ visibleArchived.length }}</span
          >
          <LucideChevronDown
            class="ml-auto h-3.5 w-3.5 transition-transform"
            :class="showArchived ? 'rotate-180' : ''"
          />
        </button>
        <div v-if="showArchived" class="mt-0.5">
          <div
            v-if="archived.loading && !visibleArchived.length"
            class="px-2 py-3 text-center text-[11px] text-ink-gray-4"
          >
            {{ __('Cargando…') }}
          </div>
          <div
            v-else-if="!visibleArchived.length"
            class="px-2 py-3 text-center text-[11px] text-ink-gray-4"
          >
            {{ __('Nada archivado') }}
          </div>
          <button
            v-for="u in visibleArchived"
            :key="'arch:' + orphanKey(u)"
            class="mb-1 block w-full rounded-[11px] p-[11px] text-left opacity-75 hover:bg-surface-gray-2 hover:opacity-100"
            :class="
              activeUnassigned ===
              (u.last_channel === 'messenger' ? u.psid : u.phone)
                ? 'bg-surface-gray-2 opacity-100'
                : ''
            "
            style="border-left: 3px solid #cbd5e1"
            @click="
              selectUnassigned(
                u.last_channel === 'messenger' ? u.psid : u.phone,
                u.last_channel,
                true,
              )
            "
          >
            <div class="mb-1 flex items-center gap-2">
              <span
                class="flex h-[30px] w-[30px] flex-none items-center justify-center rounded-full bg-surface-gray-3 text-ink-gray-7"
              >
                <LucideArchive class="h-3.5 w-3.5" />
              </span>
              <div class="min-w-0 flex-1">
                <div class="truncate text-[13px] font-semibold text-ink-gray-8">
                  {{
                    u.contact_name ||
                    (u.last_channel === 'messenger'
                      ? __('Messenger') + ' ' + (u.psid || '').slice(-6)
                      : formatPhone(u.phone))
                  }}
                </div>
                <div class="truncate text-[11px] text-ink-gray-5">
                  {{
                    u.last_channel === 'messenger'
                      ? __('Messenger')
                      : formatPhone(u.phone)
                  }}
                </div>
              </div>
              <div
                class="flex-none text-right text-[10px] font-semibold text-ink-gray-4"
              >
                {{ timeAgo(u.last_message_ts) }}
              </div>
            </div>
            <div
              class="flex items-center gap-1.5 text-[11.5px] text-ink-gray-6"
            >
              <span
                v-if="u.last_message"
                class="size-1.5 flex-none rounded-full"
                :style="`background: ${u.last_channel === 'messenger' ? '#0084ff' : '#25d366'}`"
                :title="chName(u.last_channel || 'whatsapp')"
              /><span v-if="u.last_message" class="sr-only">{{
                chName(u.last_channel || 'whatsapp')
              }}</span>
              <span v-if="u.last_message" class="truncate"
                >{{ u.last_direction === 'out' ? '↪ ' : ''
                }}{{ lastMessageText(u.last_message) }}</span
              >
            </div>
          </button>
        </div>
        <div class="mx-1 mb-1 mt-0.5 border-b border-outline-gray-1" />
      </div>

      <!-- "Comentarios": comments on our Facebook posts. In the Comentarios TAB the
        status chips (Nuevos/Respondidos/Todos) let you review answered ones too. -->
      <!-- same reason as Sin asignar: a FB comment has no deal/lead/repair status, so
           it must not survive a record filter on the Todos tab -->
      <div
        v-if="
          inboxTab === 'comments' ||
          (inboxTab === 'all' && commentGroups.length && !unstatusedHidden)
        "
        class="mb-1.5"
      >
        <div
          class="flex items-center gap-1.5 px-1.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wide text-ink-blue-9"
        >
          <FacebookIcon aria-hidden="true" focusable="false" class="h-3 w-3" />
          {{ __('Comentarios') }}
          <span
            class="rounded-full bg-surface-blue-1 px-1.5 text-[10px] text-ink-blue-9"
            >{{ commentGroups.length }}</span
          >
        </div>
        <!-- status sub-filter — answered comments stay reviewable, never lost -->
        <div v-if="inboxTab === 'comments'" class="mb-1.5 flex gap-1.5 px-1.5">
          <button
            v-for="s in commentStatusChips"
            :key="s.id"
            class="rounded-full px-2 py-0.5 text-[10px] font-semibold"
            :class="
              commentStatus === s.id
                ? 'bg-surface-blue-2 text-ink-blue-9'
                : 'bg-surface-gray-2 text-ink-gray-6 hover:bg-surface-gray-3'
            "
            :aria-pressed="commentStatus === s.id"
            @click="setCommentStatus(s.id)"
          >
            {{ s.label
            }}<span v-if="s.count != null" class="ml-1 opacity-70">{{
              s.count
            }}</span>
          </button>
        </div>
        <!-- search by commenter / text -->
        <div
          v-if="inboxTab === 'comments'"
          class="mb-1.5 flex items-center gap-2 rounded-[9px] border border-outline-gray-2 px-2.5 py-[6px] focus-within:border-outline-gray-4 focus-within:ring-1 focus-within:ring-outline-gray-3"
        >
          <LucideSearch class="h-3.5 w-3.5 flex-none text-ink-gray-4" />
          <input
            :value="commentSearch"
            :aria-label="__('Buscar comentario o usuario')"
            @input="setCommentSearch($event.target.value)"
            @keydown.esc="clearCommentSearch"
            :placeholder="__('Buscar comentario o usuario…')"
            class="w-full border-0 bg-transparent text-[12px] text-ink-gray-8 placeholder:text-ink-gray-4 focus:outline-none focus:ring-0"
          />
          <button
            v-if="commentSearch"
            class="-my-2 -mr-2 flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-5 hover:bg-surface-gray-3 hover:text-ink-gray-7 sm:my-0 sm:mr-0 sm:size-4"
            :aria-label="__('Limpiar búsqueda')"
            :title="__('Limpiar búsqueda')"
            @click="clearCommentSearch"
          >
            <LucideX class="h-3 w-3" />
          </button>
        </div>
        <div
          v-if="
            inboxTab === 'comments' &&
            commentPosts.error &&
            !commentGroups.length
          "
          class="px-2 py-6 text-center text-xs text-ink-red-7"
        >
          {{ __('No se pudieron cargar los comentarios.') }}
          <button
            class="ml-1 font-semibold underline hover:text-ink-red-7"
            @click="reloadComments"
          >
            {{ __('Reintentar') }}
          </button>
        </div>
        <div
          v-else-if="inboxTab === 'comments' && !commentGroups.length"
          class="px-2 py-6 text-center text-xs text-ink-gray-4"
        >
          {{ commentSearch ? __('Sin resultados') : __('Sin comentarios') }}
        </div>
        <!-- one row per POST (grouped) — opens the post + all its comments -->
        <button
          v-for="g in commentGroups"
          :key="g.post_id || g.latest_name"
          data-key-row
          role="option"
          :aria-selected="activeCommentPost === (g.post_id || g.latest_name)"
          :tabindex="rovingKey === commentKey(g) ? 0 : -1"
          class="mb-1 block w-full rounded-[11px] p-[11px] text-left hover:bg-surface-gray-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-blue-4"
          :class="
            activeCommentPost === (g.post_id || g.latest_name)
              ? 'bg-surface-blue-1'
              : ''
          "
          :style="`border-left:3px solid ${(g.channel === 'IG' ? '#E4405F' : '#1877f2') + (activeCommentPost === (g.post_id || g.latest_name) ? '' : '66')}`"
          @click="selectCommentGroup(g.post_id || g.latest_name)"
        >
          <div class="mb-1 flex items-center gap-2">
            <span
              class="flex h-[30px] w-[30px] flex-none items-center justify-center rounded-full text-white"
              :style="
                g.channel === 'IG'
                  ? 'background: linear-gradient(45deg,#f09433,#e6683c,#dc2743,#cc2366,#bc1888)'
                  : 'background: #1877f2'
              "
            >
              <InstagramIcon v-if="g.channel === 'IG'" class="h-3.5 w-3.5" />
              <FacebookIcon
                v-else
                aria-hidden="true"
                focusable="false"
                class="h-3.5 w-3.5"
              />
            </span>
            <div class="min-w-0 flex-1">
              <div class="truncate text-[13px] font-semibold text-ink-gray-9">
                {{
                  g.channel === 'IG'
                    ? __('Publicación de Instagram')
                    : __('Publicación')
                }}
              </div>
              <div class="truncate text-[11px] text-ink-gray-5">
                {{ g.count }}
                {{ g.count === 1 ? __('comentario') : __('comentarios') }}
              </div>
            </div>
            <div
              class="flex-none text-right text-[10px] font-semibold text-ink-gray-4"
            >
              {{ timeAgo(g.latest_ts) }}
            </div>
          </div>
          <div class="flex items-center gap-1.5 text-[11.5px] text-ink-gray-6">
            <span
              class="inline-flex flex-none items-center font-semibold text-ink-gray-8"
              >{{ g.from_name || g.channel || 'FB' }}:</span
            >
            <span class="truncate">{{ g.message || '—' }}</span>
            <span
              v-if="g.lead"
              class="flex-none rounded-4 px-1 text-[9px] font-semibold text-ink-violet-8 bg-surface-violet-2"
              >{{ __('Lead') }}</span
            >
          </div>
        </button>
        <div class="mx-1 mb-1 mt-0.5 border-b border-outline-gray-1" />
      </div>

      <!-- "Por aprobar": review-gated auto-acuses (#22) swap the whole list for the
        approval panel — nothing here has been sent to a customer yet. -->
      <AutoAckReview v-if="inboxTab === 'aprobar'" />

      <template v-if="inboxTab !== 'comments' && inboxTab !== 'aprobar'">
        <!-- cold-start skeleton (no cached rows yet) — paints structure instantly -->
        <div
          v-if="queue.loading && !rows.length && !shownUnassigned.length"
          aria-hidden="true"
          class="pt-0.5"
        >
          <div
            v-for="i in 7"
            :key="'skel' + i"
            class="mb-1 flex items-center gap-2 rounded-[11px] p-[11px]"
          >
            <span class="skel h-[30px] w-[30px] flex-none rounded-full" />
            <div class="min-w-0 flex-1">
              <div
                class="skel mb-1.5 h-3 rounded-4"
                :style="`width:${55 + ((i * 13) % 35)}%`"
              />
              <div
                class="skel h-2.5 rounded-4"
                :style="`width:${68 - ((i * 9) % 30)}%`"
              />
            </div>
            <span class="skel h-2.5 w-8 flex-none rounded-4" />
          </div>
        </div>
        <div
          v-else-if="listError && !rows.length && !shownUnassigned.length"
          class="px-2 py-6 text-center text-xs text-ink-red-7"
        >
          {{ __('No se pudo cargar la bandeja.') }}
          <button
            class="ml-1 font-semibold underline hover:text-ink-red-7"
            @click="retryList"
          >
            {{ __('Reintentar') }}
          </button>
        </div>
        <div
          v-else-if="!rows.length && !shownUnassigned.length && replying"
          class="px-2 py-6 text-center text-xs text-ink-gray-5"
          role="status"
          data-testid="reply-empty"
        >
          {{
            replyMine
              ? __('Nobody is waiting for your answer.')
              : __('Nobody is waiting for an answer.')
          }}
        </div>
        <div
          v-else-if="!rows.length && !shownUnassigned.length"
          class="px-2 py-6 text-center text-xs text-ink-gray-4"
        >
          {{ __('Sin conversaciones') }}
        </div>
        <div
          v-for="r in rows"
          :key="(r.ref_doctype || 'CRM Deal') + ':' + r.name"
          class="cv-row relative"
        >
          <!-- swipe-left action underlay (mobile, rows owed an answer): «Resolver sin preguntar» -->
          <div
            v-if="swipeKey === convKey(r)"
            class="absolute inset-y-0 right-0 mb-1 flex w-[132px] items-center justify-end rounded-r-[11px] bg-surface-green-2 pr-4 text-[11px] font-bold text-ink-green-8"
            aria-hidden="true"
          >
            ✓ {{ __('Resolved') }}
          </div>
          <div
            data-key-row
            :data-row-current="
              (activeDeal === r.name &&
                activeDealDoctype === (r.ref_doctype || 'CRM Deal')) ||
              undefined
            "
            role="option"
            :aria-selected="
              activeDeal === r.name &&
              activeDealDoctype === (r.ref_doctype || 'CRM Deal')
            "
            :tabindex="rovingKey === convKey(r) ? 0 : -1"
            class="mb-1 block w-full cursor-pointer rounded-[11px] p-[11px] text-left hover:bg-surface-gray-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-green-4"
            :class="[
              activeDeal === r.name &&
              activeDealDoctype === (r.ref_doctype || 'CRM Deal')
                ? 'bg-surface-green-2'
                : r.mine_to_reply
                  ? 'bg-surface-amber-1'
                  : '',
              swipeKey === convKey(r) ? 'bg-surface-base' : '',
            ]"
            :style="
              (activeDeal === r.name &&
              activeDealDoctype === (r.ref_doctype || 'CRM Deal')
                ? 'border-left:3px solid var(--brand);'
                : r.mine_to_reply
                  ? 'border-left:3px solid #f59e0b;'
                  : 'border-left:3px solid transparent;') + rowSwipeStyle(r)
            "
            @click="onRowClick(r)"
            @touchstart="rowTouchStart(r, $event)"
            @touchmove="rowTouchMove(r, $event)"
            @touchend="rowTouchEnd(r)"
            @touchcancel="rowTouchEnd(r, true)"
          >
            <!-- WhatsApp's chat row: photo, name and time; the last message
                 and the unread mark; then one quiet line with where the deal
                 stands (due, stage, repair, balance). -->
            <div class="flex items-start gap-3">
              <span
                class="mt-0.5 flex size-12 flex-none items-center justify-center rounded-full text-[15px] font-semibold"
                :style="`background:${avatarColor(r.contact_name)[0]};color:${avatarColor(r.contact_name)[1]}`"
              >
                {{ initials(r.contact_name) }}
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex items-baseline gap-2">
                  <span
                    class="min-w-0 flex-1 truncate text-[16px] font-semibold text-ink-gray-9"
                  >
                    {{ r.contact_name || r.mobile_no || __('Sin nombre') }}
                  </span>
                  <span
                    class="flex-none text-[12px]"
                    :class="
                      r.sla_overdue
                        ? 'font-semibold text-ink-red-7'
                        : r.unread_dot
                          ? 'font-semibold text-ink-green-7'
                          : 'text-ink-gray-5'
                    "
                  >
                    {{ timeAgo(r.last_message_ts) }}
                  </span>
                </div>
                <div class="mt-0.5 flex items-center gap-2">
                  <!-- the channel as a coloured dot, its name for screen readers:
                       «WA» before every line read as jargon (Shell S4) -->
                  <span
                    v-if="r.last_channel && r.last_message"
                    class="size-1.5 flex-none rounded-full"
                    :style="`background:${chColor(r.last_channel)}`"
                    :title="chName(r.last_channel)"
                  /><span
                    v-if="r.last_channel && r.last_message"
                    class="sr-only"
                    >{{ chName(r.last_channel) }}</span
                  >
                  <!-- the Tratos-list identity line (equipo · reparación · teléfono)
                       stands in when there is no message yet -->
                  <span
                    class="min-w-0 flex-1 truncate text-[14px]"
                    :class="
                      r.unread_dot ? 'text-ink-gray-8' : 'text-ink-gray-6'
                    "
                  >
                    {{
                      r.last_message
                        ? lastMessageText(r.last_message)
                        : subtitle(r)
                    }}
                  </span>
                  <!-- unread mark: an inbound message newer than your last open.
                       A READ marker: it clears when you open the conversation,
                       independent of the due chip (which clears on reply). -->
                  <span
                    v-if="r.unread_dot"
                    class="size-2.5 flex-none rounded-full"
                    style="background: var(--brand)"
                    :aria-label="__('Mensajes sin abrir')"
                    :title="
                      __(
                        'Mensajes nuevos sin abrir · desaparece al abrir la conversación (no es lo mismo que «Responder»)',
                      )
                    "
                  />
                </div>
                <div
                  v-if="
                    dueChip(r) || r.snoozed_until || r.reactivated || rowMeta(r)
                  "
                  class="mt-1 flex min-w-0 items-center gap-1.5 text-[12px] text-ink-gray-5"
                >
                  <!-- The one due chip («Venció hace 25 min» red · «Vence en 12 min»
                       amber · «Esperando 3 h» with no limit set): the customer is
                       waiting for our answer. It clears when you reply or resolve,
                       not on open. The × resolves it without asking. -->
                  <span
                    v-if="dueChip(r)"
                    class="inline-flex flex-none items-center gap-0.5 rounded-4 py-px pl-1.5 pr-0.5 text-[11px] font-semibold"
                    :class="CHIP_CLASS[dueChip(r).tone]"
                    :title="
                      __(
                        'The customer is waiting for your answer. It clears when you reply or resolve the conversation.',
                      )
                    "
                    data-testid="due-chip"
                  >
                    {{ dueChip(r).text }}
                    <button
                      class="ml-0.5 flex size-4 items-center justify-center rounded-full leading-none hover:bg-surface-gray-3"
                      :aria-label="__('Resolve without asking')"
                      :title="__('Resolve without asking')"
                      @click.stop="
                        clearResponder(r.ref_doctype || 'CRM Deal', r.name)
                      "
                    >
                      ×
                    </button>
                  </span>
                  <span
                    v-if="r.snoozed_until"
                    class="flex-none rounded-4 bg-surface-violet-2 px-1.5 py-px text-[11px] font-semibold text-ink-violet-8"
                    :title="__('Pospuesta — reaparece sola')"
                  >
                    💤 {{ fmtSnooze(r.snoozed_until) }}
                  </span>
                  <!-- ⏰ the snooze sweep brought this conversation back (woke after
                       your last open, nobody replied since). Clears when you open it. -->
                  <span
                    v-else-if="r.reactivated"
                    class="flex-none rounded-4 bg-surface-violet-2 px-1.5 py-px text-[11px] font-semibold text-ink-violet-8"
                    :title="
                      __(
                        'Pospuesta vencida: volvió a la bandeja y nadie la ha abierto — desaparece al abrirla',
                      )
                    "
                  >
                    ⏰ {{ __('Reactivada') }}
                  </span>
                  <span
                    v-if="r.status"
                    class="size-1.5 flex-none rounded-full"
                    :style="`background:${statusColor(r.status)}`"
                    aria-hidden="true"
                  />
                  <span class="min-w-0 truncate">{{ rowMeta(r) }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
        <!-- «Por responder» lists the most urgent first; say so when there are more -->
        <p
          v-if="replying && (replyQueue.data?.count || 0) > rows.length"
          class="px-2 py-3 text-center text-[11px] text-ink-gray-5"
        >
          {{ __('Showing the {0} most urgent.', [rows.length]) }}
        </p>
        <!-- infinite-scroll: the observer loads the next page as this nears the viewport -->
        <div
          v-if="paginatable && queueHasMore"
          ref="sentinelEl"
          class="h-px w-full"
          aria-hidden="true"
        />
        <div
          v-if="paginatable && queueLoadingMore"
          class="px-2 py-3 text-center text-[11px] text-ink-gray-4"
        >
          {{ __('Cargando más…') }}
        </div>
      </template>
    </div>

    <DealModal
      v-if="showDealModal"
      v-model="showDealModal"
      :redirect="{ name: 'Deal 360' }"
    />
    <GlobalSearch
      v-if="showGlobalSearch"
      @open="onGlobalSearchOpen"
      @close="showGlobalSearch = false"
    />
    <template v-if="isMobile">
      <Fab :label="__('Nuevo trato')" @click="newDeal" />
      <BottomSheet v-model:open="moreOpen" :title="__('Bandeja')" flush>
        <ListRow
          icon="lucide-inbox"
          :title="__('{0} sin atender', [unattendedTotal])"
          :subtitle="__('Sin asignar, vencidos y comentarios nuevos')"
        />
        <ListRow
          icon="lucide-search"
          :title="__('Buscar en los mensajes')"
          @click="openMessageSearch"
        />
        <ListRow
          :icon="soundEnabled ? 'lucide-volume-2' : 'lucide-volume-x'"
          :title="__('Sonido de avisos')"
          :subtitle="soundEnabled ? __('Activado') : __('Desactivado')"
          role="switch"
          :aria-checked="soundEnabled"
          @click="toggleSound"
        />
        <ListRow
          v-if="!['unsupported', 'unconfigured'].includes(pushState)"
          :icon="pushState === 'on' ? 'lucide-bell-ring' : 'lucide-bell-off'"
          :title="__('Avisos en este teléfono')"
          :subtitle="
            pushState === 'denied'
              ? __('Bloqueados en el navegador')
              : pushState === 'on'
                ? __('Activados')
                : __('Desactivados')
          "
          role="switch"
          :aria-checked="pushState === 'on'"
          :aria-disabled="pushBusy || pushState === 'denied' || undefined"
          @click="pushState !== 'denied' && !pushBusy && togglePush()"
        />
      </BottomSheet>
    </template>
  </div>
</template>

<script setup>
import { matchTokens } from '@/vendor/muelle-shell/contracts/search'
import {
  computed,
  defineAsyncComponent,
  ref,
  watch,
  onMounted,
  onBeforeUnmount,
} from 'vue'
import LucideSearch from '~icons/lucide/search'
import LucideEllipsisVertical from '~icons/lucide/ellipsis-vertical'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import Fab from '@/components/ui/Fab.vue'
import ListRow from '@/components/ui/ListRow.vue'
import LucideX from '~icons/lucide/x'
import LucideMessageCircleQuestion from '~icons/lucide/message-circle-question'
import FacebookIcon from '@/components/Icons/FacebookIcon.vue'
import InstagramIcon from '@/components/Icons/InstagramIcon.vue'
import LucideArchive from '~icons/lucide/archive'
import LucideCheckCheck from '~icons/lucide/check-check'
import LucideChevronDown from '~icons/lucide/chevron-down'
import LucideVolume2 from '~icons/lucide/volume-2'
import LucideVolumeX from '~icons/lucide/volume-x'
import LucideRefreshCw from '~icons/lucide/refresh-cw'
import { useRoute } from 'vue-router'
import { statusesStore } from '@/stores/statuses'
import { recordStageLabel } from '@/utils/stageLabel'
import { soundEnabled, toggleSound } from '@/composables/notificationSound'
import {
  CHIP_CLASS,
  REPLY_TAB,
  dueChip,
  tabFromQuery,
  urlWithTab,
} from '@/utils/atencion'
import {
  pushState,
  pushBusy,
  refreshPushState,
  enablePush,
  disablePush,
} from '@/composables/push'
import { isMobile } from '@/composables/breakpoint'
import { lastMessageText } from '@/utils/inboxMessage'
import { ORIGIN_CHIP_CLASS, orphanChip } from '@/utils/messengerOrigin'
import {
  clearedKey,
  clearedTarget,
  filtersHideUnstatused,
  orphansForFilters,
} from '@/utils/inboxOrphans'
import { formatMoney } from '@/composables/crmFormat'
import { useListKeys } from '@/composables/pageKeys'
import AutoAckReview from '@/components/doco/inbox/AutoAckReview.vue'
import GlobalSearch from '@/components/doco/inbox/GlobalSearch.vue'
import QueueFilters from '@/components/doco/inbox/QueueFilters.vue'
import SearchPanel from '@/components/ui/SearchPanel.vue'
import ChipGroup from '@/components/ui/ChipGroup.vue'
import RecentPicks from '@/components/ui/RecentPicks.vue'
import { chipClass } from '@/components/ui/chipClass'
import { useRecentPicks } from '@/composables/useRecentPicks'
import {
  queue,
  unassigned,
  archived,
  showArchived,
  cleared,
  showCleared,
  toggleCleared,
  toggleArchived,
  commentPosts,
  commentCounts,
  channelCounts,
  replyQueue,
  replyMine,
  setReplyMine,
  unattendedTotal,
  autoAckCount,
  queueRows,
  snoozedCount,
  conversationTags,
  queueTag,
  setQueueTag,
  queueDealStatus,
  queueLeadStatus,
  queueRepairStatus,
  queueDealState,
  queueLeadState,
  queueDateFrom,
  queueDateTo,
  queueHasMore,
  queueLoadingMore,
  loadMoreQueue,
  messengerEnabled,
  inboxTab,
  commentStatus,
  commentSearch,
  reloadComments,
  setCommentSearch,
  clearCommentSearch,
  queueSearch,
  clearQueueSearch,
  queueCollapsed,
  activeDeal,
  activeDealDoctype,
  activeUnassigned,
  activeUnassignedChannel,
  activeCommentPost,
  selectDeal,
  selectUnassigned,
  selectCommentGroup,
  setInboxTab,
  setCommentStatus,
  onSearchInput,
  reloadQueue,
  reloadReplyQueue,
  reloadUnassigned,
  clearResponder,
  avatarColor,
  initials,
  timeAgo,
  CHANNEL_META,
} from '@/composables/inbox'

const { getDealStatus } = statusesStore()

// Phone search panel (ui/SearchPanel) and the chats opened lately on this
// device, as «Recientes» bubbles.
const searchOpen = ref(false)
function onPanelQuery(text) {
  if (text) onSearchInput(text)
  else clearQueueSearch()
}
const activeTabChip = computed(() =>
  inboxTab.value === 'all'
    ? null
    : inboxTabs.value.find((t) => t.id === inboxTab.value) || null,
)
const tabOptions = computed(() =>
  inboxTabs.value.map((t) => ({
    value: t.id,
    label: t.label,
    color: t.dot,
    count: t.count,
    title: t.title,
  })),
)
const tagOptions = computed(() =>
  (conversationTags.data || []).map((tag) => ({
    value: tag,
    label: `🏷 ${tag}`,
  })),
)
const recent = useRecentPicks('muelle:inbox-recent')
watch(activeDeal, (name) => {
  if (!name) return
  const row = (queueRows.value || []).find((r) => r.name === name)
  const label = row && (row.contact_name || formatPhone(row.mobile_no))
  recent.touch({
    name,
    doctype: activeDealDoctype.value || 'CRM Deal',
    label,
  })
})
function openRecent(chat) {
  searchOpen.value = false
  selectDeal(chat.name, chat.doctype)
}

// the doco DealModal — deal + customer sync, and «Crear y recibir equipo» into taller
// Intake (not the generic doctype modal, which only creates a bare deal)
// Loads on «Nuevo trato» only: it carries the field layout and the editor
// (bundle budget, SPEC §4).
const DealModal = defineAsyncComponent(
  () => import('@/components/Modals/DealModal.vue'),
)
const showDealModal = ref(false)
function newDeal() {
  showDealModal.value = true
}

// 🔍 global message search (spec 2.6+2.7): the modal owns its own state; a row tap
// emits open(reference_doctype, reference_name) → selectDeal (already imported).
const showGlobalSearch = ref(false)
// phone ⋯ sheet: what the desk header row shows inline
const moreOpen = ref(false)
function openMessageSearch() {
  moreOpen.value = false
  showGlobalSearch.value = true
}
function onGlobalSearchOpen(refDoctype, refName) {
  showGlobalSearch.value = false
  selectDeal(refName, refDoctype || 'CRM Deal')
}

// «Por responder» swaps the row source to the server-ranked reply queue (most overdue
// first, then soonest due, across all conversations — a thread buried by recency is the
// point); every other tab shows the normal recency queue.
const replying = computed(() => inboxTab.value === REPLY_TAB)
const rows = computed(() =>
  replying.value ? replyQueue.data?.conversations || [] : queueRows.value,
)
// Record filters ride the queue query, so they're offered only on the tabs that
// render that query (Por responder/Comentarios/Por aprobar have their own endpoints).
const filterableTab = computed(() =>
  ['all', 'whatsapp', 'messenger', 'snoozed'].includes(inboxTab.value),
)

// «Por responder» lives in the URL (?tab=por-responder: Hoy's card, a reload and a
// return_to land back on it). The address bar is updated in place — a router
// navigation would remount the inbox on phones and lose the open conversation.
const route = useRoute()
onMounted(() => {
  const tab = tabFromQuery(route.query)
  if (tab && inboxTab.value !== tab) setInboxTab(tab)
})
watch(inboxTab, (tab) => {
  if (typeof window === 'undefined' || route.name !== 'Inbox') return
  const here = window.location.pathname + window.location.search
  const next = urlWithTab(here, tab) + window.location.hash
  if (next !== here + window.location.hash)
    window.history.replaceState(window.history.state, '', next)
})
function openRow(r) {
  selectDeal(r.name, r.ref_doctype || 'CRM Deal', {
    fromReplyQueue: replying.value,
  })
}

function fmtSnooze(ts) {
  try {
    return new Date(String(ts).replace(' ', 'T')).toLocaleString('es-MX', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch (e) {
    return ts
  }
}

// ── row swipe (mobile): left-swipe an unread row → «marcar respondido» ─────────
// Follow-finger translate with the green underlay behind; fires clearResponder
// past the threshold. Vertical intent cancels immediately so scrolling never fights.
const swipeKey = ref(null)
const swipeX = ref(0)
let _sw = null
// audit M4: browsers usually suppress the synthesized click after a real swipe
// (tap-slop), but that's convention, not contract — guard it explicitly.
let _swMoved = false
function onRowClick(r) {
  if (_swMoved) {
    _swMoved = false
    return
  }
  openRow(r)
}
function rowSwipeStyle(r) {
  if (swipeKey.value !== convKey(r)) return ''
  const drag = _sw?.active
  return `transform:translateX(${swipeX.value}px);transition:${drag ? 'none' : 'transform .18s ease'}`
}
function rowTouchStart(r, e) {
  _swMoved = false
  if (!isMobile.value || !dueChip(r)) return
  const t = e.touches[0]
  _sw = { key: convKey(r), x: t.clientX, y: t.clientY, active: false }
}
function rowTouchMove(r, e) {
  if (!_sw) return
  const t = e.touches[0]
  const dx = t.clientX - _sw.x
  const dy = t.clientY - _sw.y
  if (!_sw.active) {
    if (Math.abs(dy) > 14) {
      _sw = null // vertical scroll wins
      return
    }
    if (dx > -14) return // only a left swipe arms
    _sw.active = true
    _swMoved = true // suppress the synthesized click after this gesture (M4)
    swipeKey.value = _sw.key
  }
  e.preventDefault()
  swipeX.value = Math.max(-132, Math.min(0, dx))
}
function rowTouchEnd(r, cancel = false) {
  if (!_sw) return
  const fire = !cancel && _sw.active && swipeX.value <= -96
  _sw = null
  if (fire) {
    try {
      navigator.vibrate?.(15) // tactile confirm (Android; iOS has no vibrate API)
    } catch {
      // Haptic feedback is optional; the responder action must still complete.
    }
    clearResponder(r.ref_doctype || 'CRM Deal', r.name)
  }
  swipeX.value = 0 // rowSwipeStyle now has a transition → animates back
  setTimeout(() => {
    swipeKey.value = null
  }, 200)
}

// ── pull-to-refresh (mobile): drag down from the top of the list ──────────────
const ptrY = ref(0)
const ptrRefreshing = ref(false)
let _ptr = null
function ptrStart(e) {
  if (!isMobile.value || ptrRefreshing.value) return
  if ((listEl.value?.scrollTop || 0) > 0) return
  _ptr = { y: e.touches[0].clientY, armed: false }
}
function ptrMove(e) {
  if (!_ptr) return
  const dy = e.touches[0].clientY - _ptr.y
  if (dy < 0 || (listEl.value?.scrollTop || 0) > 0) {
    _ptr = null
    ptrY.value = 0
    return
  }
  if (dy > 8) {
    _ptr.armed = true
    e.preventDefault() // the drag is ours, not the scroller's
    ptrY.value = Math.min(90, dy * 0.5) // rubber-band resistance
  }
}
async function ptrEnd() {
  if (!_ptr) return
  const fire = _ptr.armed && ptrY.value >= 48
  _ptr = null
  ptrY.value = 0
  if (!fire) return
  ptrRefreshing.value = true
  try {
    navigator.vibrate?.(10)
  } catch {
    // Haptic feedback is optional; refreshing does not depend on it.
  }
  try {
    await Promise.all([reloadQueue(), reloadUnassigned()])
  } catch (e) {
    /* network hiccup — the stale list stays, user can pull again */
  }
  ptrRefreshing.value = false
}
// A failed list load must not read as an empty inbox — surface the resource error + retry.
const listError = computed(() =>
  replying.value ? replyQueue.error : queue.error,
)
function retryList() {
  if (replying.value) reloadReplyQueue()
  else reloadQueue()
}
const unassignedRows = computed(() => unassigned.data || [])
// Server-grouped: one entry per post {post_id, count, latest_ts, from_name, message, lead}.
const commentGroups = computed(() => commentPosts.data || [])

// Orphans visible in the current tab: both on Todos, channel-scoped on WhatsApp/Messenger,
// none on Por responder (orphans have no record → no response clock).
// The queue search applies here too (client-side — the orphan list is small and
// already loaded): searching a customer must not leave unrelated pinned orphans
// shouting above the filtered results.
const visibleUnassigned = computed(() => {
  if (replying.value || inboxTab.value === 'aprobar') return []
  let rows = unassignedRows.value
  if (inboxTab.value === 'whatsapp')
    rows = rows.filter((u) => u.last_channel !== 'messenger')
  else if (inboxTab.value === 'messenger')
    rows = rows.filter((u) => u.last_channel === 'messenger')
  const q = queueSearch.value.trim()
  if (!q) return rows
  // the shell's search rule: any word order, accent-blind
  return rows.filter((u) =>
    matchTokens(q, u.contact_name, u.phone, u.psid, u.last_message),
  )
})

const recordFilters = computed(() => ({
  tag: queueTag.value,
  dealStatus: queueDealStatus.value,
  leadStatus: queueLeadStatus.value,
  repairStatus: queueRepairStatus.value,
  dealState: queueDealState.value,
  leadState: queueLeadState.value,
  dateFrom: queueDateFrom.value,
  dateTo: queueDateTo.value,
}))
// Archivados, Limpiados and comments have no status either: the same rule.
const unstatusedHidden = computed(() =>
  filtersHideUnstatused(recordFilters.value),
)

// The orphans the list actually shows above the deals: hidden on Comentarios
// and Pospuestos, and filtered by the record filters an orphan can answer
// (utils/inboxOrphans — the default «Abiertos» view keeps them). The loading,
// error and empty states count only these, so a hidden orphan never leaves the
// list blank while the queue loads.
const shownUnassigned = computed(() =>
  inboxTab.value === 'comments' || inboxTab.value === 'snoozed'
    ? []
    : orphansForFilters(visibleUnassigned.value, recordFilters.value),
)

// Archived orphans, same channel-scoping as the live list.
const archivedRows = computed(() => archived.data || [])
const visibleArchived = computed(() => {
  if (inboxTab.value === 'whatsapp')
    return archivedRows.value.filter((u) => u.last_channel !== 'messenger')
  if (inboxTab.value === 'messenger')
    return archivedRows.value.filter((u) => u.last_channel === 'messenger')
  return archivedRows.value
})

// ── a11y: listbox roving tabindex + arrow-key nav (#26) ──────────────────────
// Per-row identity, shared by the v-for, the roving tab stop, and selection detection.
const listEl = ref(null)
function openCleared(row) {
  const t = clearedTarget(row)
  if (t.kind === 'orphan') selectUnassigned(t.id, t.channel)
  else selectDeal(t.name, t.doctype)
}
function orphanKey(u) {
  return u.last_channel === 'messenger' ? 'm:' + u.psid : 'w:' + u.phone
}
function commentKey(g) {
  return 'c:' + (g.post_id || g.latest_name)
}
function convKey(r) {
  return (r.ref_doctype || 'CRM Deal') + ':' + r.name
}
// The key of the currently-selected row, whatever its kind.
const selectedRowKey = computed(() => {
  if (activeUnassigned.value)
    return (
      (activeUnassignedChannel.value === 'messenger' ? 'm:' : 'w:') +
      activeUnassigned.value
    )
  if (activeCommentPost.value) return 'c:' + activeCommentPost.value
  if (activeDeal.value) return activeDealDoctype.value + ':' + activeDeal.value
  return null
})
// Keys of the rows actually rendered, in DOM order (orphans → comments → conversations).
const renderedKeys = computed(() => {
  const ks = []
  for (const u of shownUnassigned.value) ks.push(orphanKey(u))
  const commentsShown =
    inboxTab.value === 'comments' ||
    (inboxTab.value === 'all' &&
      commentGroups.value.length &&
      !unstatusedHidden.value)
  if (commentsShown) for (const g of commentGroups.value) ks.push(commentKey(g))
  if (inboxTab.value !== 'comments' && inboxTab.value !== 'aprobar')
    for (const r of rows.value) ks.push(convKey(r))
  return ks
})
// The single tab stop: the selected row when it's on screen, else the first row — so
// Tab always lands on exactly one row and arrows take over from there.
const rovingKey = computed(() => {
  if (selectedRowKey.value && renderedKeys.value.includes(selectedRowKey.value))
    return selectedRowKey.value
  return renderedKeys.value[0] || null
})

function onListKeydown(e) {
  // Enter/Space activate the focused option — the main queue row is a <div>
  // (a nested clear-responder button forbids button-in-button, a11y S-4), so
  // activation no longer comes free from a native button.
  if (
    (e.key === 'Enter' || e.key === ' ') &&
    document.activeElement?.getAttribute('role') === 'option'
  ) {
    e.preventDefault()
    document.activeElement.click()
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
  const opts = Array.from(
    listEl.value?.querySelectorAll('[role="option"]') || [],
  )
  if (!opts.length) return
  e.preventDefault()
  const cur = opts.indexOf(document.activeElement)
  let next
  if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = opts.length - 1
  else if (e.key === 'ArrowDown')
    next = cur < 0 ? 0 : Math.min(cur + 1, opts.length - 1)
  else next = cur < 0 ? 0 : Math.max(cur - 1, 0)
  opts[next]?.focus()
}

// ── infinite-scroll (#28) ────────────────────────────────────────────────────
// Only the recency queue pages (Vencidos = its own ranked list; Comentarios/Por-aprobar
// are separate surfaces). An IntersectionObserver on a bottom sentinel pulls the next
// page as it nears the viewport — no scroll-event polling, no extra dependency.
const sentinelEl = ref(null)
// 'all' + the channel tabs page: the backend applies the channel filter BEFORE the
// page slice (queue.py wa_ts/mm_ts aggregates), so a full page-of-50 ⟺ more exists
// holds per channel too. Vencidos/Comentarios/Por-aprobar are separate surfaces.
const paginatable = computed(() =>
  ['all', 'whatsapp', 'messenger'].includes(inboxTab.value),
)
let _io = null
// The sentinel is v-if'd (only while more pages exist) — (re)observe as it comes
// and goes. Top-level watch (not inside onMounted) so its disposal on unmount is
// explicit, not reliant on hook-scope binding (audit M3).
const stopSentinelWatch = watch(sentinelEl, (el, old) => {
  if (old) _io?.unobserve(old)
  if (el) _io?.observe(el)
})
onMounted(() => {
  _io = new IntersectionObserver(
    (entries) => {
      if (paginatable.value && entries.some((e) => e.isIntersecting))
        loadMoreQueue()
    },
    { root: listEl.value, rootMargin: '300px' },
  )
  if (sentinelEl.value) _io.observe(sentinelEl.value)
})
onBeforeUnmount(() => {
  stopSentinelWatch()
  _io?.disconnect()
})

// ── keyboard standard (through the shell's listener) ─────────────────────────
// «/» and Ctrl+Shift+K focus the queue search (never while typing a draft),
// j/k walk the conversations (the listbox keeps ↑↓/Home/End/Enter itself),
// Enter opens, c starts a new deal.
const searchEl = ref(null)
useListKeys({
  page: 'inbox',
  search: true,
  rows: true,
  open: true,
  create: () => newDeal(),
})

// Web Push (desktop surface — same flow as MobileSidebar)
onMounted(refreshPushState)
function togglePush() {
  if (pushState.value === 'on') disablePush()
  else enablePush() // user gesture — permission prompt allowed here
}

// Pretty-print a raw WhatsApp number (e.g. 5216691530561 / 526691530561) as
// +52 669 153 0561 — strip the country code + the MX mobile "1", group the rest.
function formatPhone(raw) {
  const d = String(raw || '').replace(/\D/g, '')
  let n = d
  if (n.startsWith('521')) n = n.slice(3)
  else if (n.startsWith('52')) n = n.slice(2)
  if (n.length === 10)
    return `+52 ${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`
  return raw ? `+${d}` : '—'
}

// Card subtitle. A repair conversation shows the job (Equipo · Reparación); any
// other one shows the phone. Appending the phone to the repair line looked richer
// but at 390px it truncated mid-number — worse than not showing it, and the number
// is one tap away inside the conversation.
function subtitle(r) {
  const job = [r.device, r.repair_type].filter((p) => p && String(p).trim())
  if (job.length) return job.join(' · ')
  return r.mobile_no ? formatPhone(r.mobile_no) : '—'
}

// The row's quiet third line: where the deal and its device stand, and what
// is still owed. The deal status says where the sale is; the repair says where
// the device is (the pair the Tratos list shows as columns).
function rowMeta(r) {
  const repair = r.repair_order
    ? [__('Reparación'), r.repair_status].filter(Boolean).join(': ') +
      (r.repair_count > 1 ? ` +${r.repair_count - 1}` : '')
    : ''
  return [
    r.ref_doctype === 'CRM Lead' ? __('Lead') : '',
    r.status ? recordStageLabel(r.status, r.ref_doctype) : '',
    repair,
    r.saldo ? __('Saldo {0}', [formatMoney(r.saldo)]) : '',
    ...(r.tags || []).slice(0, 2).map((tag) => `#${tag}`),
  ]
    .filter(Boolean)
    .join(' · ')
}

// Omnichannel tabs (Meta-style). Counts are REAL per-channel totals across all
// conversations (api.inbox.get_channel_counts), not the loaded/channel-filtered page —
// otherwise the inactive channel always read 0. Comentarios = new comments.
const inboxTabs = computed(() => [
  { id: 'all', label: __('Todos'), count: channelCounts.data?.all ?? null },
  {
    id: 'whatsapp',
    label: 'WhatsApp',
    dot: CHANNEL_META.whatsapp?.[1] || '#25d366',
    count: channelCounts.data?.whatsapp ?? null,
  },
  // Messenger tab only when the channel is enabled (Marketing Settings.enable_messenger);
  // a WhatsApp-only tenant shouldn't see a dead Messenger tab.
  ...(messengerEnabled.value
    ? [
        {
          id: 'messenger',
          label: 'Messenger',
          dot: CHANNEL_META.messenger?.[1] || '#0084ff',
          count: channelCounts.data?.messenger ?? null,
        },
      ]
    : []),
  {
    id: 'comments',
    label: __('Comentarios'),
    dot: '#1877f2',
    count: commentCounts.data?.new ?? null,
  },
  // «Por responder»: everyone still owed an answer; the dot turns red when one is overdue.
  {
    id: REPLY_TAB,
    label: __('To answer'),
    dot: replyQueue.data?.overdue ? '#dc2626' : '#f59e0b',
    count: replyQueue.data?.count ?? null,
    title: replyQueue.data?.overdue
      ? __('{0} overdue', [replyQueue.data.overdue])
      : __('Nobody overdue'),
  },
  // 💤 Pospuestas: snoozed conversations waiting for their wake time (hidden at 0)
  ...((snoozedCount.data || 0) > 0
    ? [
        {
          id: 'snoozed',
          label: __('Pospuestas'),
          dot: '#8b5cf6',
          count: snoozedCount.data,
        },
      ]
    : []),
  // Por aprobar: review-gated auto-acuses awaiting a human OK. Only shown when the
  // feature has ever drafted something (count > 0) — a clean tenant sees no dead tab.
  ...((autoAckCount.data || 0) > 0
    ? [
        {
          id: 'aprobar',
          label: __('Por aprobar'),
          dot: 'var(--brand)',
          count: autoAckCount.data,
        },
      ]
    : []),
])
// Comentarios status sub-filter chips (review answered comments).
const commentStatusChips = computed(() => [
  { id: 'all', label: __('Todos'), count: commentCounts.data?.all },
  { id: 'New', label: __('Nuevos'), count: commentCounts.data?.new },
  {
    id: 'answered',
    label: __('Respondidos'),
    count: commentCounts.data?.answered,
  },
])

function chColor(key) {
  return CHANNEL_META[key]?.[1] || '#9aa2ae'
}
function chName(key) {
  return key === 'whatsapp'
    ? 'WhatsApp'
    : key === 'messenger'
      ? 'Messenger'
      : key === 'instagram'
        ? 'Instagram'
        : CHANNEL_META[key]?.[0] || key
}
// status hue as a small dot only; the label rides a theme-aware ink color so it
// stays readable in dark (the stored status .color can be a dark hex or a color
// name like "black"/"gray" — using it as text rendered black-on-black in dark).
// A stored colour CSS cannot paint (a theme word like «amber») left an empty gap
// before the label: fall back to grey then.
function statusColor(status) {
  const color = getDealStatus(status)?.color
  const paintable =
    color &&
    (typeof CSS === 'undefined' ||
      !CSS.supports ||
      CSS.supports('color', color))
  return paintable ? color : '#9aa2ae'
}
</script>
