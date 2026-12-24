<!-- The Bandeja's queue (360 px on the desk): its search, the channel chips, the folded groups and the conversation rows. -->
<template>
  <div
    class="flex flex-col bg-surface-base"
    :class="
      isMobile
        ? 'relative min-h-0 w-full flex-1'
        : 'w-[360px] flex-none border-r border-outline-gray-1'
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
        <div v-if="replying" class="flex items-center gap-2">
          <button
            type="button"
            :class="chipClass(replyMine)"
            :aria-pressed="String(replyMine)"
            data-testid="reply-mine"
            @click="setReplyMine(!replyMine)"
          >
            {{ __('Mine') }}
            <span v-if="replyQueue.data" class="tabular-nums font-normal">{{
              replyQueue.data.mine
            }}</span>
          </button>
          <span class="text-[0.75rem] text-ink-gray-5">{{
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
    <!-- Desktop, as WhatsApp Web: the search, what narrows it, the list's
         menu and the one filled button; then one line of views. -->
    <div v-else class="flex-none px-3 pb-1.5 pt-2.5">
      <div class="flex items-center gap-1">
        <div
          class="ui-focus-within flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-surface-gray-3 px-3.5"
        >
          <LucideSearch class="size-4 flex-none text-ink-gray-6" />
          <input
            ref="searchEl"
            data-list-search
            aria-keyshortcuts="/"
            :value="queueSearch"
            :aria-label="__('Buscar en la bandeja')"
            :placeholder="__('Buscar equipo, cliente…')"
            class="h-full w-full min-w-0 border-0 bg-transparent p-0 text-sm text-ink-gray-9 placeholder:text-ink-gray-6 focus:outline-none focus:ring-0"
            @input="onSearchInput($event.target.value)"
            @keydown.esc="clearQueueSearch"
          />
          <button
            v-if="queueSearch"
            type="button"
            class="press -mr-1.5 flex size-7 flex-none items-center justify-center rounded-full text-ink-gray-6"
            :aria-label="__('Limpiar búsqueda')"
            :title="__('Limpiar búsqueda')"
            @click="clearQueueSearch"
          >
            <LucideX class="size-4" />
          </button>
        </div>
        <Dropdown :options="deskMenu" align="end">
          <button
            type="button"
            class="press flex size-10 flex-none items-center justify-center rounded-full text-ink-gray-7"
            :title="__('Más opciones de la bandeja')"
            :aria-label="__('Más opciones de la bandeja')"
            data-testid="queue-menu"
          >
            <LucideEllipsisVertical class="size-5" />
          </button>
        </Dropdown>
        <button
          type="button"
          class="press flex size-10 flex-none items-center justify-center rounded-full bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]"
          :title="__('Nuevo trato')"
          :aria-label="__('Nuevo trato')"
          @click="newDeal"
        >
          <span class="lucide-plus size-5" aria-hidden="true" />
        </button>
      </div>
      <!-- «Todos» first, then the view that is on (or «Por responder»), and the
           rest with the etiquetas behind the arrow: one line, never four -->
      <div class="flex items-center">
        <FilterChips
          class="-mx-4 min-w-0 flex-1"
          :label="__('Mostrar')"
          :chips="mainChips"
          :model-value="inboxTab === 'all' ? '' : inboxTab"
          @update:model-value="(tab) => setInboxTab(tab || 'all')"
        />
        <Dropdown :options="moreViews" align="end">
          <button
            type="button"
            class="press flex size-8 flex-none items-center justify-center rounded-full text-ink-gray-7"
            :title="__('Más vistas')"
            :aria-label="__('Más vistas')"
            data-testid="queue-views"
          >
            <span class="lucide-chevron-down size-5" aria-hidden="true" />
          </button>
        </Dropdown>
        <!-- record filters: estado del trato / lead / reparación + rango de
             fechas. Only on the conversation-list tabs — Por responder, Comentarios
             and Por aprobar are separate surfaces with their own queries. -->
        <QueueFilters v-if="filterableTab" />
      </div>
      <!-- «Por responder»: everyone's conversations, or only mine (deal/lead owner) -->
      <div v-if="replying" class="flex items-center gap-2">
        <button
          type="button"
          :class="chipClass(replyMine)"
          :aria-pressed="String(replyMine)"
          data-testid="reply-mine"
          @click="setReplyMine(!replyMine)"
        >
          {{ __('Mine') }}
          <span v-if="replyQueue.data" class="tabular-nums font-normal">{{
            replyQueue.data.mine
          }}</span>
        </button>
        <span class="text-[0.75rem] text-ink-gray-5">{{
          __('Most overdue first')
        }}</span>
      </div>
      <!-- what narrows the list beyond the default view, and «Limpiar»; renders
           nothing in the default view -->
      <QueueFilters v-if="filterableTab" summary class="mt-2" />
      <!-- 🏷 the etiqueta the list is filtered by (spec 2.2); the rest are in «Más vistas» -->
      <button
        v-if="queueTag"
        type="button"
        :class="chipClass(true)"
        :aria-label="__('Quitar filtro {0}', [queueTag])"
        data-testid="queue-active-tag"
        @click="setQueueTag(queueTag)"
      >
        #{{ queueTag }}
        <LucideX class="size-3.5" aria-hidden="true" />
      </button>
    </div>

    <!-- Nothing read yet: the list's shape, until all of it lands together
         (composables/inbox, «Opening the list»). -->
    <QueueSkeleton
      v-if="unread"
      class="flex-1 overflow-hidden px-2 pt-0.5"
      :groups="ledgersShown ? 3 : 0"
    />
    <!-- listbox: roving-tabindex rows (one tab stop), ↑/↓/Home/End move focus, Enter
      opens (native button). Selection is exposed via aria-selected, not colour alone. -->
    <div
      v-show="!unread"
      ref="listEl"
      role="listbox"
      :aria-label="__('Conversaciones')"
      :aria-busy="opening || undefined"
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
      <div
        class="mb-1 flex flex-wrap items-center gap-x-1.5 px-1"
        data-cola-grupos
      >
        <!-- The groups above the conversations. With two or more, each starts
           folded to its header row so the conversations with known customers
           show first; Sin asignar and Comentarios remember what the person
           opened on this device (utils/inboxGroups), Limpiados and Archivados
           read their rows when opened. -->
        <!-- «Sin asignar»: inbound messages from numbers with no Lead or Deal;
           a row opens the chat with «Capturar y convertir». -->
        <QueueGroup
          v-if="groupShown('unassigned')"
          id="sin-asignar"
          :label="__('Sin asignar')"
          :count="unassigned.data ? shownUnassigned.length : null"
          :open="groupIsOpen('unassigned')"
          :warm="unassignedWarm"
          @toggle="toggleGroup('unassigned')"
        >
          <QueueRow
            v-for="u in shownUnassigned"
            :key="orphanKey(u)"
            data-key-row
            role="option"
            :aria-selected="String(orphanSelected(u))"
            :tabindex="rovingKey === orphanKey(u) ? 0 : -1"
            :title="orphanTitle(u)"
            :subtitle="orphanSubtitle(u)"
            :meta="chatWhen(u.last_message_ts)"
            :name="u.contact_name || ''"
            :icon="
              u.last_channel === 'messenger' ? 'lucide-user' : 'lucide-phone'
            "
            :channel="chName(u.last_channel || 'whatsapp')"
            :selected="orphanSelected(u)"
            @click="
              selectUnassigned(
                u.last_channel === 'messenger' ? u.psid : u.phone,
                u.last_channel,
              )
            "
          >
            <template v-if="orphanChip(u) || u.registered" #chip>
              <!-- the customer still waits inside the free 24 h window -->
              <StatusChip
                v-if="orphanChip(u)"
                :label="orphanChip(u).text"
                tone="warning"
                class="flex-none"
                data-testid="orphan-chip"
              />
              <!-- registered with «+ Cliente», still no Lead/Deal: stays here
                 until archived (notes and follow-ups live on the contact) -->
              <StatusChip
                v-if="u.registered"
                :label="__('Contacto')"
                tone="neutral"
                class="flex-none"
              />
            </template>
          </QueueRow>
        </QueueGroup>

        <!-- «Limpiados»: the ledger of conversations an operator marked handled with the
           × on the Responder chip. On a CLOSED deal that also takes it out of the queue,
           so this is where it went — with who cleared it and when. A «Sin asignar» chat
           the assistant cleared after a bare «ok» (`unassigned`) opens as that chat. -->
        <QueueGroup
          v-if="ledgersShown"
          id="limpiados"
          :label="__('Limpiados')"
          :count="cleared.data ? cleared.data.length : null"
          :open="showCleared"
          @toggle="toggleCleared"
        >
          <div
            v-if="cleared.loading && !clearedWasRead()"
            class="px-2 py-3 text-center text-[0.75rem] text-ink-gray-5"
          >
            {{ __('Cargando…') }}
          </div>
          <p
            v-else-if="clearedFailed && !clearedWasRead()"
            role="alert"
            class="flex items-center justify-center gap-2 px-2 text-[0.75rem] text-ink-red-7"
            data-limpiados-error
          >
            {{ __('This could not be loaded') }}
            <Button
              variant="ghost"
              class="min-h-11 min-w-32"
              :label="__('Retry')"
              @click="readCleared"
            />
          </p>
          <div
            v-else-if="!(cleared.data || []).length"
            class="px-2 py-3 text-center text-[0.75rem] text-ink-gray-5"
          >
            {{ __('Nada limpiado todavía') }}
          </div>
          <QueueRow
            v-for="c in cleared.data || []"
            :key="'cleared:' + clearedKey(c)"
            :title="
              c.contact_name ||
              (c.unassigned ? orphanTitle(c) : formatPhone(c.mobile_no))
            "
            :subtitle="
              [
                c.unassigned
                  ? __('Sin asignar')
                  : recordStageLabel(c.status, c.ref_doctype) || '—',
                clearedBy(c),
              ]
                .filter(Boolean)
                .join(' · ')
            "
            :meta="timeAgo(c.cleared_at)"
            :name="c.contact_name || ''"
            @click="openCleared(c)"
          />
          <!-- a failed re-read keeps what was read (rows or «Nada limpiado todavía») and
             says so under it, so nothing moves; it stays while «Reintentar» reads, and
             the button keeps its width while it spins -->
          <p
            v-if="clearedFailed && clearedWasRead()"
            role="status"
            class="flex items-center justify-center gap-2 px-2 text-[0.75rem] text-ink-gray-6"
            data-limpiados-error
          >
            {{ __('Could not refresh') }}
            <Button
              variant="ghost"
              class="min-h-11 min-w-32"
              :label="__('Retry')"
              :loading="cleared.loading"
              @click="readCleared"
            />
          </p>
        </QueueGroup>

        <!-- «Archivados»: orphans the operator closed but kept (no lead or deal worth
           opening), read on demand. The chat stays reachable and replyable, and a
           newer inbound brings it back into «Sin asignar» by itself. Orphans carry
           no deal, lead or repair status, so a record filter hides them. -->
        <QueueGroup
          v-if="ledgersShown"
          id="archivados"
          :label="__('Archivados')"
          :count="archived.data ? visibleArchived.length : null"
          :open="showArchived"
          @toggle="toggleArchived"
        >
          <div
            v-if="archived.loading && !visibleArchived.length"
            class="px-2 py-3 text-center text-[0.75rem] text-ink-gray-5"
          >
            {{ __('Cargando…') }}
          </div>
          <div
            v-else-if="!visibleArchived.length"
            class="px-2 py-3 text-center text-[0.75rem] text-ink-gray-5"
          >
            {{ __('Nada archivado') }}
          </div>
          <QueueRow
            v-for="u in visibleArchived"
            :key="'arch:' + orphanKey(u)"
            :title="orphanTitle(u)"
            :subtitle="orphanSubtitle(u)"
            :meta="chatWhen(u.last_message_ts)"
            :name="u.contact_name || ''"
            :icon="
              u.last_channel === 'messenger' ? 'lucide-user' : 'lucide-phone'
            "
            :channel="chName(u.last_channel || 'whatsapp')"
            :selected="orphanSelected(u)"
            @click="
              selectUnassigned(
                u.last_channel === 'messenger' ? u.psid : u.phone,
                u.last_channel,
                true,
              )
            "
          />
        </QueueGroup>

        <!-- «Comentarios»: comments on our Facebook posts, grouped by post. On Todos a
           group like the others; on the Comentarios tab they are the list, with
           the status chips (Nuevos/Respondidos/Todos) and their own search. A
           comment has no deal, lead or repair status either, so a record filter
           hides the group on Todos. -->
        <QueueGroup
          v-if="commentsShown"
          id="comentarios"
          :fold="inboxTab !== 'comments'"
          :label="__('Comentarios')"
          :count="commentPosts.data ? commentGroups.length : null"
          :open="groupIsOpen('comments')"
          @toggle="toggleGroup('comments')"
        >
          <!-- status sub-filter — answered comments stay reviewable, never lost -->
          <div
            v-if="inboxTab === 'comments'"
            class="mb-1.5 flex gap-1.5 px-1.5"
          >
            <button
              v-for="s in commentStatusChips"
              :key="s.id"
              class="rounded-full px-2 py-0.5 text-[0.625rem] font-semibold"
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
              class="w-full border-0 bg-transparent text-[0.75rem] text-ink-gray-8 placeholder:text-ink-gray-4 focus:outline-none focus:ring-0"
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
                class="flex h-7.5 w-7.5 flex-none items-center justify-center rounded-full text-white"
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
                <div
                  class="truncate text-[0.8125rem] font-semibold text-ink-gray-9"
                >
                  {{
                    g.channel === 'IG'
                      ? __('Publicación de Instagram')
                      : __('Publicación')
                  }}
                </div>
                <div class="truncate text-[0.6875rem] text-ink-gray-5">
                  {{ g.count }}
                  {{ g.count === 1 ? __('comentario') : __('comentarios') }}
                </div>
              </div>
              <div
                class="flex-none text-right text-[0.625rem] font-semibold text-ink-gray-4"
              >
                {{ timeAgo(g.latest_ts) }}
              </div>
            </div>
            <div
              class="flex items-center gap-1.5 text-[0.71875rem] text-ink-gray-6"
            >
              <span
                class="inline-flex flex-none items-center font-semibold text-ink-gray-8"
                >{{ g.from_name || g.channel || 'FB' }}:</span
              >
              <span class="truncate">{{ g.message || '—' }}</span>
              <span
                v-if="g.lead"
                class="flex-none rounded-4 px-1 text-[0.5625rem] font-semibold text-ink-violet-8 bg-surface-violet-2"
                >{{ __('Lead') }}</span
              >
            </div>
          </button>
        </QueueGroup>
      </div>

      <!-- "Por aprobar": review-gated auto-acuses (#22) swap the whole list for the
        approval panel — nothing here has been sent to a customer yet. -->
      <AutoAckReview v-if="inboxTab === 'aprobar'" />

      <template v-if="inboxTab !== 'comments' && inboxTab !== 'aprobar'">
        <!-- another view of the list, with no rows to keep on screen -->
        <QueueSkeleton
          v-if="queue.loading && !rows.length && !shownUnassigned.length"
          :groups="0"
        />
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
            class="absolute inset-y-0 right-0 mb-1 flex w-[132px] items-center justify-end rounded-r-[11px] bg-surface-green-2 pr-4 text-[0.6875rem] font-bold text-ink-green-8"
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
            class="state-layer mb-1 block w-full cursor-pointer rounded-[11px] p-[11px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-green-4"
            :class="[
              activeDeal === r.name &&
              activeDealDoctype === (r.ref_doctype || 'CRM Deal')
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : '',
              swipeKey === convKey(r) ? 'bg-surface-base' : '',
            ]"
            :style="
              (activeDeal === r.name &&
              activeDealDoctype === (r.ref_doctype || 'CRM Deal')
                ? 'border-left:3px solid transparent;'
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
                class="mt-0.5 flex size-12 flex-none items-center justify-center rounded-full text-[0.9375rem] font-semibold"
                :style="`background:${avatarColor(personOf(r))[0]};color:${avatarColor(personOf(r))[1]}`"
              >
                <template v-if="personOf(r)">{{
                  initials(personOf(r))
                }}</template>
                <span v-else class="lucide-user size-5" aria-hidden="true" />
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex items-baseline gap-2">
                  <span
                    class="min-w-0 flex-1 truncate text-[1rem] font-semibold text-ink-gray-9"
                  >
                    {{
                      personOf(r) ||
                      formatPhone(r.contact_name || r.mobile_no) ||
                      __('Sin nombre')
                    }}
                  </span>
                  <span
                    class="flex-none text-[0.75rem]"
                    :class="
                      r.sla_overdue
                        ? 'font-semibold text-ink-red-7'
                        : r.unread_dot
                          ? 'font-semibold text-ink-green-7'
                          : 'text-ink-gray-5'
                    "
                  >
                    {{ chatWhen(r.last_message_ts) }}
                  </span>
                </div>
                <div class="mt-0.5 flex items-center gap-2">
                  <!-- WhatsApp is the rule here and says nothing; another channel
                       is a coloured dot. Every one has its name for screen readers -->
                  <span
                    v-if="
                      r.last_channel &&
                      r.last_channel !== 'whatsapp' &&
                      r.last_message
                    "
                    class="size-1.5 flex-none rounded-full"
                    :style="`background:${chColor(r.last_channel)}`"
                    :title="chName(r.last_channel)"
                  /><span
                    v-if="r.last_channel && r.last_message"
                    class="sr-only"
                    >{{ chName(r.last_channel) }}</span
                  >
                  <!-- we spoke last -->
                  <span
                    v-if="r.last_message && r.last_direction === 'out'"
                    class="lucide-check size-4 flex-none text-ink-gray-5"
                    role="img"
                    :aria-label="__('Enviado')"
                    :title="__('Enviado')"
                  />
                  <!-- the Tratos-list identity line (equipo · reparación · teléfono)
                       stands in when there is no message yet -->
                  <span
                    class="min-w-0 flex-1 truncate text-[0.875rem]"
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
                  <!-- the etiqueta, always here and whole: the message gives way to it,
                       and the state's line has no room beside a due chip -->
                  <span
                    v-if="r.tags?.length"
                    class="max-w-[45%] flex-none truncate text-[0.75rem] text-ink-gray-6"
                    :title="r.tags.join(', ')"
                    data-testid="row-tag"
                    >{{ rowTag(r.tags) }}</span
                  >
                  <!-- unread mark: an inbound message newer than your last open.
                       A READ marker: it clears when you open the conversation,
                       independent of the due chip (which clears on reply). -->
                  <span
                    v-if="r.unread_dot"
                    class="size-2.5 flex-none rounded-full"
                    style="background: var(--muelle-accent)"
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
                  class="mt-1 flex min-w-0 items-center gap-1.5 text-[0.75rem] text-ink-gray-5 large-text:flex-wrap"
                >
                  <!-- The one due chip («Venció hace 25 min» red · «Vence en 12 min»
                       amber · «Esperando 3 h» with no limit set): the customer is
                       waiting for our answer. It clears when you reply or resolve,
                       not on open. The × resolves it without asking. -->
                  <span
                    v-if="dueChip(r)"
                    class="inline-flex flex-none items-center gap-0.5 rounded-4 py-px pl-1.5 pr-0.5 text-[0.6875rem] font-semibold"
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
                    class="flex-none rounded-4 bg-surface-violet-2 px-1.5 py-px text-[0.6875rem] font-semibold text-ink-violet-8"
                    :title="__('Pospuesta — reaparece sola')"
                  >
                    💤 {{ fmtSnooze(r.snoozed_until) }}
                  </span>
                  <!-- ⏰ the snooze sweep brought this conversation back (woke after
                       your last open, nobody replied since). Clears when you open it. -->
                  <span
                    v-else-if="r.reactivated"
                    class="flex-none rounded-4 bg-surface-violet-2 px-1.5 py-px text-[0.6875rem] font-semibold text-ink-violet-8"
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
          class="px-2 py-3 text-center text-[0.6875rem] text-ink-gray-5"
        >
          {{ __('Showing the {0} most urgent.', [rows.length]) }}
        </p>
        <!-- infinite-scroll: the observers load the next page as this comes near. What sits
             under the last row is no anchor: a page that lands while the end is on screen
             goes below the rows being read, and does not carry the person past it. -->
        <div
          v-if="paginatable && queueHasMore"
          ref="sentinelEl"
          class="h-px w-full"
          style="overflow-anchor: none"
          aria-hidden="true"
          data-testid="queue-end"
        />
        <div
          v-if="paginatable && queueLoadingMore"
          class="px-2 py-3 text-center text-[0.6875rem] text-ink-gray-4"
          style="overflow-anchor: none"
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
  shallowRef,
  watch,
  onMounted,
  onBeforeUnmount,
} from 'vue'
import LucideSearch from '~icons/lucide/search'
import LucideEllipsisVertical from '~icons/lucide/ellipsis-vertical'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import Fab from '@/components/ui/Fab.vue'
import ListRow from '@/components/ui/ListRow.vue'
import Button from '@/components/ui/Button.vue'
import FilterChips from '@/components/ui/FilterChips.vue'
import StatusChip from '@/components/ui/StatusChip.vue'
import LucideX from '~icons/lucide/x'
import FacebookIcon from '@/components/Icons/FacebookIcon.vue'
import InstagramIcon from '@/components/Icons/InstagramIcon.vue'
import LucideRefreshCw from '~icons/lucide/refresh-cw'
import { useRoute } from 'vue-router'
import { Dropdown } from 'frappe-ui'
import { chatWhen } from '@/utils/chatDays'
import { statusesStore } from '@/stores/statuses'
import { usersStore } from '@/stores/users'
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
import { orphanChip } from '@/utils/messengerOrigin'
import {
  clearedByName,
  clearedKey,
  clearedTarget,
  filtersHideUnstatused,
  orphanSubtitle,
  orphanTitle,
  orphansForFilters,
} from '@/utils/inboxOrphans'
import { bandejaPliegue, groupOpen } from '@/utils/inboxGroups'
import { shellBoot } from '@/composables/muelleShell'
import { formatMoney, formatPhone, personName } from '@/composables/crmFormat'
import { useListKeys } from '@/composables/pageKeys'
import AutoAckReview from '@/components/doco/inbox/AutoAckReview.vue'
import GlobalSearch from '@/components/doco/inbox/GlobalSearch.vue'
import QueueFilters from '@/components/doco/inbox/QueueFilters.vue'
import QueueGroup from '@/components/doco/inbox/QueueGroup.vue'
import QueueRow from '@/components/doco/inbox/QueueRow.vue'
import QueueSkeleton from '@/components/doco/inbox/QueueSkeleton.vue'
import SearchPanel from '@/components/ui/SearchPanel.vue'
import ChipGroup from '@/components/ui/ChipGroup.vue'
import RecentPicks from '@/components/ui/RecentPicks.vue'
import { chipClass } from '@/components/ui/chipClass'
import { useRecentPicks } from '@/composables/useRecentPicks'
import {
  queue,
  opening,
  queueKnown,
  lateGroups,
  keepWhatIsAbove,
  unassigned,
  archived,
  showArchived,
  cleared,
  showCleared,
  clearedFailed,
  readCleared,
  toggleCleared,
  ledgersShown,
  queueRecordFilters,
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
  queueHasMore,
  queueLoadingMore,
  loadMoreQueue,
  mayLoadAhead,
  queueSettled,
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
import { tenantLocale } from '@/utils/tenantFormat'

const { getDealStatus } = statusesStore()
const { getUser } = usersStore()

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
// The desktop's line of views: «Todos», and the one that is on or «Por responder».
const mainChips = computed(() => {
  const on = inboxTab.value === 'all' ? REPLY_TAB : inboxTab.value
  return above.value.chips.filter((c) => !c.value || c.value === on)
})
const moreViews = computed(() =>
  [
    {
      group: __('Mostrar'),
      hideLabel: true,
      options: above.value.chips
        .filter((c) => !mainChips.value.some((m) => m.value === c.value))
        .map((c) => ({
          label: c.count == null ? c.label : `${c.label}  ${c.count}`,
          onClick: () => setInboxTab(c.value),
        })),
    },
    {
      group: __('Etiquetas'),
      options: above.value.tags.map((tag) => ({
        label: tag,
        icon: queueTag.value === tag ? 'lucide-check' : 'lucide-tag',
        onClick: () => setQueueTag(tag),
      })),
    },
  ].filter((g) => g.options.length),
)
// Sound and push say what a tap does to them now.
const deskMenu = computed(() =>
  [
    unattendedTotal.value && {
      label: __('{0} sin atender', [unattendedTotal.value]),
      icon: 'lucide-inbox',
      onClick: () => setInboxTab(REPLY_TAB),
    },
    {
      label: __('Buscar en los mensajes'),
      icon: 'lucide-search',
      onClick: () => (showGlobalSearch.value = true),
    },
    {
      label: soundEnabled.value
        ? __('Apagar el sonido de avisos')
        : __('Encender el sonido de avisos'),
      icon: soundEnabled.value ? 'lucide-volume-2' : 'lucide-volume-x',
      onClick: toggleSound,
    },
    !['unsupported', 'unconfigured'].includes(pushState.value) && {
      label:
        pushState.value === 'denied'
          ? __('Avisos bloqueados en el navegador')
          : pushState.value === 'on'
            ? __('Apagar los avisos de este navegador')
            : __('Encender los avisos de este navegador'),
      icon: pushState.value === 'on' ? 'lucide-bell-ring' : 'lucide-bell-off',
      disabled: pushBusy.value || pushState.value === 'denied',
      onClick: togglePush,
    },
    {
      label: __('Ocultar bandeja'),
      icon: 'lucide-panel-left-close',
      onClick: () => (queueCollapsed.value = true),
    },
  ].filter(Boolean),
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
    return new Date(String(ts).replace(' ', 'T')).toLocaleString(
      tenantLocale(),
      {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      },
    )
  } catch (e) {
    return ts
  }
}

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

// Archivados, Limpiados and comments have no status either: the same rule.
const unstatusedHidden = computed(() =>
  filtersHideUnstatused(queueRecordFilters.value),
)

// The orphans the list actually shows above the deals: hidden on Comentarios
// and Pospuestos, and filtered by the record filters an orphan can answer
// (utils/inboxOrphans — the default «Abiertos» view keeps them). The loading,
// error and empty states count only these, so a hidden orphan never leaves the
// list blank while the queue loads.
const shownUnassigned = computed(() =>
  inboxTab.value === 'comments' || inboxTab.value === 'snoozed'
    ? []
    : orphansForFilters(visibleUnassigned.value, queueRecordFilters.value),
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

// Whether a «Limpiados» read ever answered: a list read empty stays «Nada limpiado
// todavía» when a later read fails.
function clearedWasRead() {
  return !!cleared.fetched || (cleared.data || []).length > 0
}
// A group shows its header while it has rows. During an opening the list keeps the
// headers it began with, and one whose read is late keeps its place empty: a count that
// lands never moves a conversation.
const hasRows = (key) =>
  key === 'unassigned'
    ? shownUnassigned.value.length > 0
    : commentGroups.value.length > 0
const groupHidden = (key) =>
  unstatusedHidden.value ||
  !(key === 'unassigned' ? ['all', 'whatsapp', 'messenger'] : ['all']).includes(
    inboxTab.value,
  )
function groupShown(key) {
  if (began.value) return began.value.groups[key]
  return hasRows(key) || (lateGroups.has(key) && !groupHidden(key))
}
// The comments are the list on their own tab, a group on Todos.
const commentsShown = computed(
  () =>
    inboxTab.value === 'comments' ||
    (inboxTab.value === 'all' &&
      groupShown('comments') &&
      !unstatusedHidden.value),
)
// The groups over the conversations right now, for the «two or more» rule.
const shownGroups = computed(() =>
  [
    groupShown('unassigned') ? 'unassigned' : '',
    ledgersShown.value ? 'cleared' : '',
    ledgersShown.value ? 'archived' : '',
    commentsShown.value ? 'comments' : '',
  ].filter(Boolean),
)
// What this device remembers for the shop (utils/inboxGroups), and the taps
// made during this search or since the open chat changed: they win over the
// group that holds the open chat, so its header still folds on a tap.
const company = computed(() => shellBoot.value?.company || '')
const remembered = ref({ open: {} })
const tapped = ref({})
watch(
  company,
  (name) => {
    remembered.value = bandejaPliegue.read(name)
    tapped.value = {}
  },
  { immediate: true },
)
watch(queueSearch, () => (tapped.value = {}))
watch(activeUnassigned, () => {
  if (!queueSearch.value.trim()) tapped.value = {}
})
function groupIsOpen(key) {
  // Its rows would land over the conversations: a late group waits folded.
  if (lateGroups.has(key) && typeof tapped.value[key] !== 'boolean')
    return false
  return groupOpen(key, {
    shown: shownGroups.value,
    remembered: remembered.value.open,
    searching: Boolean(queueSearch.value.trim()),
    matched: key === 'unassigned' && shownUnassigned.value.length > 0,
    holdsSelection:
      key === 'unassigned' && shownUnassigned.value.some(orphanSelected),
    toggled: tapped.value[key],
  })
}
function toggleGroup(key) {
  const open = !groupIsOpen(key)
  tapped.value = { ...tapped.value, [key]: open }
  if (!queueSearch.value.trim())
    remembered.value = bandejaPliegue.write(company.value, {
      open: { [key]: open },
    })
}
// Amber only while a customer of the group still waits inside the free 24 h window.
const unassignedWarm = computed(() =>
  shownUnassigned.value.some((u) => orphanChip(u)),
)
function orphanSelected(u) {
  return (
    activeUnassigned.value ===
    (u.last_channel === 'messenger' ? u.psid : u.phone)
  )
}

// Per-row identity, shared by the v-for, the roving tab stop, and selection detection.
const listEl = ref(null)
function openCleared(row) {
  const t = clearedTarget(row)
  if (t.kind === 'orphan') selectUnassigned(t.id, t.channel)
  else selectDeal(t.name, t.doctype)
}
// Who cleared a «Limpiados» row, by name. The users store reads the people it
// does not know yet when the rows arrive, outside the render; a login with no
// name shows nothing.
watch(
  () => cleared.data,
  (rows) => {
    for (const c of rows || []) if (c.cleared_by) getUser(c.cleared_by)
  },
  { immediate: true },
)
function clearedBy(row) {
  return row.cleared_by
    ? clearedByName(row.cleared_by, getUser(row.cleared_by))
    : ''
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
// Keys of the rows actually rendered, in DOM order (orphans → comments →
// conversations); a folded group renders none.
const renderedKeys = computed(() => {
  const ks = []
  if (groupIsOpen('unassigned'))
    for (const u of shownUnassigned.value) ks.push(orphanKey(u))
  if (
    commentsShown.value &&
    (inboxTab.value === 'comments' || groupIsOpen('comments'))
  )
    for (const g of commentGroups.value) ks.push(commentKey(g))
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
  // Enter/Space activate the focused option — the main queue row is a <div>,
  // so activation no longer comes free from a native button.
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

// Only the recency queue pages (Vencidos = its own ranked list; Comentarios/Por-aprobar
// are separate surfaces). Two IntersectionObservers on a bottom sentinel pull the next
// page: `ahead` from about half a page of rows away, so it is there before the person is
// (never more than the one: a page is longer than AHEAD_PX), and `end` at the end itself,
// for a slow, busy line that takes nothing ahead.
const AHEAD_PX = 2400
const END_PX = 300
const sentinelEl = ref(null)
// The tabs over the recency queue page. Vencidos/Comentarios/Por-aprobar are separate
// surfaces.
const paginatable = computed(() =>
  ['all', 'whatsapp', 'messenger', 'snoozed'].includes(inboxTab.value),
)
let _near = []
function nearEnd(px, may) {
  return new IntersectionObserver(
    (entries) => {
      // the newest entry is how things are now
      if (paginatable.value && entries.at(-1).isIntersecting && may())
        loadMoreQueue()
    },
    { root: listEl.value, rootMargin: `${px}px 0px` },
  )
}
function watchEnd(el, old) {
  for (const io of _near) {
    if (old) io.unobserve(old)
    if (el) io.observe(el)
  }
}
// The sentinel is v-if'd (only while more pages exist): (re)observe as it comes and goes,
// and once each page is over: observing again tells whether the end is still in reach.
// Top-level watches (not inside onMounted) so their disposal on unmount is explicit, not
// reliant on hook-scope binding.
const stopSentinelWatch = watch(sentinelEl, watchEnd)
const stopSettledWatch = watch(
  queueSettled,
  () => watchEnd(sentinelEl.value, sentinelEl.value),
  { flush: 'post' },
)
onMounted(() => {
  _near = [nearEnd(AHEAD_PX, mayLoadAhead), nearEnd(END_PX, () => true)]
  watchEnd(sentinelEl.value)
})
onBeforeUnmount(() => {
  stopSentinelWatch()
  stopSettledWatch()
  for (const io of _near) io.disconnect()
})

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

// Card subtitle. A repair conversation shows the job (Equipo · Reparación); any
// other one shows the phone. Appending the phone to the repair line looked richer
// but at 390px it truncated mid-number — worse than not showing it, and the number
// is one tap away inside the conversation.
const personOf = (r) => personName(r.contact_name)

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
  ]
    .filter(Boolean)
    .join(' · ')
}

// The row's etiqueta (the one the list is filtered by, else its first) and how many more it has.
function rowTag(tags) {
  const shown = tags.includes(queueTag.value) ? queueTag.value : tags[0]
  return `#${shown}` + (tags.length > 1 ? ` +${tags.length - 1}` : '')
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
          dot: 'var(--muelle-accent)',
          count: autoAckCount.data,
        },
      ]
    : []),
])
// The desktop's chip row: '' is «Todos» (FilterChips leads with it), counts in
// the chip's own ink, no dots: each row already shows its channel.
const tabChips = computed(() =>
  inboxTabs.value.map((t) => ({
    value: t.id === 'all' ? '' : t.id,
    label: t.label,
    count: t.count,
  })),
)
// What sits over the desktop's list. An opening keeps what it began with (the last
// counts, or none) until everything lands with the conversations.
const aboveNow = () => ({
  chips: tabChips.value,
  tags: conversationTags.data || [],
  groups: { unassigned: hasRows('unassigned'), comments: hasRows('comments') },
})
const began = shallowRef(null)
watch(opening, (on) => (began.value = on ? aboveNow() : null), {
  immediate: true,
  flush: 'sync',
})
const above = computed(() => began.value || aboveNow())
// Nothing of this list was ever read: neither this visit nor a copy has it.
const unread = computed(
  () =>
    opening.value &&
    !['comments', 'aprobar'].includes(inboxTab.value) &&
    !(replying.value
      ? Array.isArray(replyQueue.data?.conversations)
      : queueKnown.value),
)
onBeforeUnmount(keepWhatIsAbove)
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
