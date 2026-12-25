<!--
  "Sin asignar" workspace — shown when an orphan (unknown-number) WhatsApp
  conversation is selected. Read-only thread + a quick capture form that converts
  the number to a Lead, Deal, or Customer(+Contact). Fields map to real doctype
  fields server-side (assign_unassigned); a Deal/Lead then opens in the normal
  workspace. A Customer keeps the chat here (no Lead/Deal yet) with the contact's
  notes and follow-ups beside it, until someone archives it.
-->
<template>
  <div class="flex min-h-0 min-w-0 flex-1 flex-col">
    <CatalogPicker v-if="catalogOpen" @sent="onCatalogSent" />
    <div
      class="flex h-15 flex-none items-center gap-2.5 border-b border-outline-gray-1 bg-surface-base px-4"
    >
      <button
        v-if="isMobile"
        class="-ml-1.5 flex h-9 w-7 flex-none items-center justify-center text-ink-gray-6 hover:text-ink-gray-9"
        :aria-label="__('Volver a la bandeja')"
        @click="mobileBack"
      >
        <LucideChevronLeft class="h-6 w-6" />
      </button>
      <img
        v-if="headerImage"
        :src="headerImage"
        class="h-9 w-9 flex-none rounded-full object-cover"
        alt=""
      />
      <span
        v-else-if="boundContact"
        class="flex h-9 w-9 flex-none items-center justify-center rounded-full text-sm-semibold"
        style="color: #5b21b6; background: #ede9fe"
      >
        {{ contactInitials }}
      </span>
      <span
        v-else
        class="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-surface-amber-1 text-ink-amber-9"
      >
        <LucideMessageCircleQuestion class="h-5 w-5" />
      </span>
      <div class="min-w-0">
        <!-- When the number is bound to a Contact (linked, no open deal → stays here),
             show the person's name + data on top, like a Deal header. Else fall back to
             the WhatsApp profile name / raw number. -->
        <div class="flex items-center gap-1.5">
          <span class="truncate text-[0.9375rem] font-semibold text-ink-gray-9">
            {{
              boundContact?.name ||
              moving?.title ||
              prefillName ||
              (isMessenger
                ? __('Messenger') + ' · ' + (activeUnassigned || '').slice(-8)
                : formatPhone(activeUnassigned))
            }}
          </span>
          <span
            v-if="boundContact"
            class="flex-none rounded-4 px-1.5 py-0.5 text-[0.59375rem] font-semibold"
            style="color: #5b21b6; background: #ede9fe"
            >{{ __('Contacto') }}</span
          >
        </div>
        <div
          v-if="boundContact"
          class="truncate text-[0.6875rem] font-medium text-ink-gray-5"
        >
          {{ formatPhone(activeUnassigned)
          }}<template v-if="boundContact.email">
            · {{ boundContact.email }}</template
          >
        </div>
        <!-- a conversion on its way: the record it becomes -->
        <div
          v-else-if="moving"
          class="text-[0.6875rem] font-medium text-ink-gray-5"
          data-testid="orphan-moving"
        >
          {{ moving.doctype === 'CRM Lead' ? __('Lead') : __('Deal') }}
        </div>
        <div
          v-else
          class="text-[0.6875rem] font-medium"
          :class="isArchived ? 'text-ink-gray-5' : 'text-ink-amber-9'"
        >
          {{
            isArchived ? __('Archivado — sigue disponible') : __('Sin asignar')
          }}
        </div>
      </div>

      <!-- Archive = "cerrar sin trato pero conservar". Leaves "Sin asignar"; the thread
           stays here in Archivados and a nuevo mensaje la reaparece sola. -->
      <div v-if="!moving" class="ml-auto flex flex-none items-center gap-1.5">
        <!-- phone: the next step for this number, up here so the chat keeps its foot -->
        <button
          v-if="isMobile"
          type="button"
          class="press flex h-9 flex-none items-center rounded-full bg-[var(--muelle-accent)] px-3.5 text-sm font-medium text-[var(--muelle-accent-ink)]"
          data-testid="orphan-capture"
          @click="captureOpen = true"
        >
          {{ boundContact ? __('Crear Trato') : __('Capturar') }}
        </button>
        <button
          v-else-if="!panes.panel"
          type="button"
          class="press flex h-9 flex-none items-center rounded-full bg-[var(--muelle-accent)] px-3.5 text-sm font-medium text-[var(--muelle-accent-ink)]"
          data-testid="orphan-capture"
          @click="panelChoice = true"
        >
          {{ boundContact ? __('Crear Trato') : __('Capturar y convertir') }}
        </button>
        <button
          v-if="!isArchived"
          type="button"
          class="press flex size-9 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2 hover:text-ink-gray-9"
          :aria-label="__('Archivar')"
          :title="__('Archivar')"
          data-testid="orphan-archive"
          @click="onArchive"
        >
          <LucideArchive class="size-4" aria-hidden="true" />
        </button>
        <button
          v-else
          type="button"
          class="press flex size-9 flex-none items-center justify-center rounded-full bg-surface-blue-1 text-ink-blue-9 hover:bg-surface-blue-2"
          :aria-label="__('Desarchivar')"
          :title="__('Desarchivar')"
          data-testid="orphan-unarchive"
          @click="onUnarchive"
        >
          <LucideArchiveRestore class="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>

    <div class="flex min-h-0 flex-1" :class="isMobile ? 'flex-col' : ''">
      <!-- thread + reply bar -->
      <!-- mobile: the thread owns the screen (was crushed to 38vh above an
           always-visible form); the capture form moved to a bottom sheet -->
      <div
        class="flex min-h-0 flex-col border-outline-gray-1"
        :class="isMobile || panes.fold ? 'flex-1' : 'flex-1 border-r'"
      >
        <!-- Messenger orphans render through MessengerArea (reactions + referral chip +
             inline image attachments, identical to the assigned conversation). -->
        <MessengerArea
          v-if="isMessenger"
          :messages="messengerMessages"
          class="flex-1"
        />
        <div
          v-else
          ref="threadEl"
          class="chat-look chat-paper scb min-h-0 flex-1 overflow-y-auto px-3 pb-1.5 sm:px-10"
        >
          <!-- the scroller's one child: useStickToEnd follows its height -->
          <div class="flex min-h-full flex-col">
            <div
              v-if="unassignedThread.loading && !messages.length"
              class="chat-pill m-auto text-center"
            >
              {{ __('Cargando…') }}
            </div>
            <div
              v-else-if="unassignedThread.error && !messages.length"
              class="chat-pill m-auto text-center !text-ink-red-7"
            >
              {{ __('No se pudo cargar la conversación.') }}
              <button
                class="ml-1 font-semibold underline hover:text-ink-red-7"
                @click="unassignedThread.reload()"
              >
                {{ __('Reintentar') }}
              </button>
            </div>
            <div
              v-else-if="!messages.length"
              class="chat-pill m-auto text-center"
            >
              {{ __('Sin mensajes') }}
            </div>
            <!-- Reuse the real conversation renderer (templates, media, receipts, replies,
               provenance) — the same component the assigned deal thread uses, so an
               outbound Template (e.g. "orden recibida") shows its body instead of a blank
               bubble. WhatsAppArea's own contact header is suppressed (:contact empty);
               the workspace header above carries the identity. -->
            <WhatsAppArea
              v-else
              v-model="waList"
              v-model:reply="waReply"
              class="mt-auto"
              :messages="messages"
              :contact="{}"
            />
          </div>
        </div>
        <!-- reply bar: chat the unknown number BEFORE deciding lead/deal/wrong number.
             Sends a reference-less WhatsApp message; it stays in this thread until
             you convert, then assign_unassigned re-points every message to the new
             record. replyOnly hides notes/comments/templates (no reference doc yet). -->
        <div
          class="chat-look chat-paper chat-paper-foot flex-none"
          :data-channel="isMessenger ? 'messenger' : 'whatsapp'"
        >
          <!-- WhatsApp's 24 h: past it only an approved template goes out, and this
               reply bar (no record yet) has none, so it says what to do. -->
          <div
            v-if="!isMessenger && waNotice && !moving"
            class="flex justify-center px-3 pt-2"
            data-testid="wa-window"
          >
            <span
              class="chat-pill text-center"
              :class="waNotice.tone !== 'gray' && '!text-ink-amber-9'"
              >{{ waNotice.text }}</span
            >
          </div>
          <AskNumber
            v-if="numberHidden && !moving && waWindow?.state === 'open'"
            class="mx-3 mt-2"
            :customer="activeUnassigned"
            @asked="unassignedThread.reload()"
          />
          <WhatsAppBox
            v-if="!isMessenger"
            v-model="unassignedDoc"
            v-model:whatsapp="waModel"
            v-model:reply="waReply"
            :doctype="''"
            :to-override="activeUnassigned || ''"
            :to-name="boundContact?.name || prefillName || ''"
            reply-only
            @catalog="onWaCatalog"
          />
          <!-- Messenger orphan: reply directly by PSID — no assignment needed (the
               PSID is the recipient). The row stays in this orphan thread and is
               re-pointed onto the record when you convert/link below. -->
          <div
            v-else
            class="flex items-end gap-1.5 px-2 pb-2 pt-1.5 sm:gap-2 sm:px-10 sm:pb-3"
          >
            <div class="chat-field">
              <div class="flex min-h-11 items-end sm:min-h-10">
                <FileUploader @success="(file) => onMsgrFile(file)">
                  <template #default="{ openFileSelector }">
                    <Dropdown :options="msgrUploadOptions(openFileSelector)">
                      <button
                        type="button"
                        class="chat-tool"
                        :title="__('Adjuntar')"
                        :aria-label="__('Adjuntar')"
                      >
                        <span class="lucide-plus size-5.5" aria-hidden="true" />
                      </button>
                    </Dropdown>
                  </template>
                </FileUploader>
                <IconPicker
                  v-slot="{ togglePopover }"
                  v-model="msgrEmoji"
                  @update:modelValue="onMsgrEmoji"
                >
                  <button
                    type="button"
                    class="chat-tool"
                    :title="__('Emojis')"
                    :aria-label="__('Emojis')"
                    @click="togglePopover"
                  >
                    <span class="lucide-smile size-5.5" aria-hidden="true" />
                  </button>
                </IconPicker>
                <textarea
                  ref="msgrTextareaRef"
                  v-model="msgrReply"
                  rows="1"
                  :aria-label="__('Responder por Messenger')"
                  :placeholder="__('Mensaje')"
                  class="chat-write scb"
                  @keydown.enter.exact.prevent="sendMsgr"
                />
                <CannedReplyPicker
                  channel="Messenger"
                  align="end"
                  @pick="onMsgrCanned"
                />
              </div>
            </div>
            <button
              type="button"
              class="chat-send press"
              :disabled="!msgrReply.trim()"
              :title="__('Enviar')"
              :aria-label="__('Enviar')"
              @click="sendMsgr"
            >
              <span
                class="lucide-send-horizontal size-5.5"
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      </div>

      <!-- backdrop for the mobile capture sheet -->
      <div
        v-if="isMobile && captureOpen"
        class="fixed inset-0 z-40 bg-black/40"
        @click="captureOpen = false"
      />
      <!-- desktop without room for thread and form side by side: the form
           folds to a strip, and opening it folds the queue (utils/inboxPanes) -->
      <PaneFold
        v-if="!isMobile && panes.fold"
        side="right"
        :open="panes.panel"
        :label="
          panes.panel
            ? __('Ocultar datos')
            : boundContact
              ? __('Crear Trato')
              : __('Capturar y convertir')
        "
        data-testid="capture-fold"
        @click="panelChoice = !panes.panel"
      />
      <!-- capture form: docked 300px panel on desktop; bottom sheet on mobile -->
      <div
        v-show="isMobile ? captureOpen : panes.panel"
        :role="isMobile && captureOpen ? 'dialog' : undefined"
        :aria-modal="isMobile && captureOpen ? 'true' : undefined"
        :aria-label="isMobile ? __('Capturar y convertir') : undefined"
        :aria-busy="moving ? 'true' : undefined"
        class="scb flex flex-col overflow-y-auto bg-surface-base px-3.5 py-3.5"
        :class="
          isMobile
            ? 'sheet-in fixed inset-x-0 bottom-0 z-50 max-h-[82vh] rounded-t-8 pb-[calc(env(safe-area-inset-bottom)+14px)] shadow-[0_-8px_32px_rgba(0,0,0,.18)]'
            : 'w-[300px] flex-none'
        "
        @keydown.esc="captureOpen = false"
      >
        <div
          v-if="isMobile"
          class="mx-auto mb-2 h-1 w-10 flex-none rounded-full bg-surface-gray-4"
          aria-hidden="true"
        />
        <OrphanContactPanel
          v-if="boundContact?.contact"
          :contact="boundContact"
        />
        <div class="mb-2 flex items-center justify-between">
          <div
            class="text-[0.6875rem] font-bold uppercase tracking-[.08em] text-ink-gray-4"
          >
            {{ __('Datos') }}
          </div>
          <button
            v-if="isMobile"
            class="press flex h-7 w-7 items-center justify-center rounded-6 text-ink-gray-5"
            :aria-label="__('Cerrar')"
            @click="captureOpen = false"
          >
            ✕
          </button>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <label class="block"
            ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
              __('Nombre')
            }}</span>
            <input v-model="form.first_name" :class="inputCls"
          /></label>
          <label class="block"
            ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
              __('Apellido')
            }}</span>
            <input v-model="form.last_name" :class="inputCls"
          /></label>
        </div>
        <label v-if="!isMessenger && !numberHidden" class="mt-2 block"
          ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
            __('Teléfono')
          }}</span>
          <input
            :value="formatPhone(activeUnassigned)"
            disabled
            :class="inputCls"
        /></label>
        <label class="mt-2 block"
          ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
            __('Email')
          }}</span>
          <input v-model="form.email" type="email" :class="inputCls"
        /></label>
        <label class="mt-2 block"
          ><span class="text-[0.625rem] font-medium text-ink-gray-5"
            >{{ __('Dispositivo / Empresa') }}
            <span class="text-ink-gray-4">({{ __('opcional') }})</span></span
          >
          <input v-model="form.device" :class="inputCls"
        /></label>
        <!-- ERPNext's own customer data: the group brings its price list (a
             «Técnico» buys at technician prices), the territory is the branch town -->
        <div
          v-if="!isMessenger && (opts.customer_group || opts.territory)"
          class="mt-2 grid grid-cols-2 gap-2"
        >
          <label v-if="opts.customer_group" class="block"
            ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
              __('Grupo de cliente')
            }}</span>
            <select v-model="form.customer_group" :class="inputCls">
              <option v-for="o in opts.customer_group" :key="o" :value="o">
                {{ o }}
              </option>
            </select></label
          >
          <label v-if="opts.territory" class="block"
            ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
              __('Zona')
            }}</span>
            <select v-model="form.territory" :class="inputCls">
              <option v-for="o in opts.territory" :key="o" :value="o">
                {{ o }}
              </option>
            </select></label
          >
        </div>

        <!-- Forecasting (only when CRM forecasting is on): a Deal then requires an
             expected value + closure date, else "Crear Trato" fails server-side. -->
        <div
          v-if="forecastingEnabled"
          class="mt-2 grid grid-cols-2 gap-2 rounded-6 border border-outline-blue-4 bg-surface-blue-1 p-2"
        >
          <label class="block"
            ><span class="text-[0.625rem] font-medium text-ink-gray-6"
              >{{ __('Valor estimado') }} *</span
            >
            <input
              v-model="form.expected_deal_value"
              type="number"
              min="0"
              :class="inputCls"
          /></label>
          <label class="block"
            ><span class="text-[0.625rem] font-medium text-ink-gray-6">{{
              __('Cierre estimado')
            }}</span>
            <input
              v-model="form.expected_closure_date"
              type="date"
              :class="inputCls"
          /></label>
        </div>

        <button
          v-if="!isMessenger"
          class="mt-3 flex items-center gap-1 text-[0.6875rem] font-semibold text-ink-gray-6"
          :aria-expanded="showFiscal"
          @click="showFiscal = !showFiscal"
        >
          {{ showFiscal ? '▾' : '▸' }} {{ __('Más datos del cliente') }}
          <span class="text-ink-gray-4">({{ __('opcional') }})</span>
        </button>
        <div v-if="showFiscal" class="mt-1.5 flex flex-col gap-2">
          <div class="grid grid-cols-2 gap-2">
            <label class="block"
              ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
                __('Tipo')
              }}</span>
              <select v-model="form.customer_type" :class="inputCls">
                <option value="Individual">{{ __('Persona') }}</option>
                <option value="Company">{{ __('Empresa') }}</option>
              </select></label
            >
            <label v-if="opts.gender" class="block"
              ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
                __('Género')
              }}</span>
              <select v-model="form.gender" :class="inputCls">
                <option value="" />
                <option v-for="o in opts.gender" :key="o" :value="o">
                  {{ __(o) }}
                </option>
              </select></label
            >
          </div>
          <label class="block"
            ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
              __('RFC')
            }}</span>
            <input v-model="form.rfc" :class="inputCls"
          /></label>
          <label class="block"
            ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
              __('Razón social')
            }}</span>
            <input v-model="form.legal_name" :class="inputCls"
          /></label>
          <div class="grid grid-cols-2 gap-2">
            <label class="block"
              ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
                __('Dirección')
              }}</span>
              <input v-model="form.address" :class="inputCls"
            /></label>
            <label class="block"
              ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
                __('Ciudad')
              }}</span>
              <input v-model="form.city" :class="inputCls"
            /></label>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <label class="block"
              ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
                __('Código postal')
              }}</span>
              <input
                v-model="form.pincode"
                inputmode="numeric"
                maxlength="5"
                :class="inputCls"
            /></label>
            <label class="block"
              ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
                __('Estado')
              }}</span>
              <input v-model="form.state" :class="inputCls"
            /></label>
          </div>
          <label v-if="opts.mx_tax_regime" class="block"
            ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
              __('Régimen fiscal')
            }}</span>
            <select v-model="form.mx_tax_regime" :class="inputCls">
              <option value="" />
              <option v-for="o in opts.mx_tax_regime" :key="o" :value="o">
                {{ o }}
              </option>
            </select></label
          >
          <label v-if="opts.mx_cfdi_use" class="block"
            ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
              __('Uso de CFDI')
            }}</span>
            <select v-model="form.mx_cfdi_use" :class="inputCls">
              <option value="" />
              <option v-for="o in opts.mx_cfdi_use" :key="o" :value="o">
                {{ o }}
              </option>
            </select></label
          >
          <label class="block"
            ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
              __('Cumpleaños')
            }}</span>
            <input v-model="form.birth_date" type="date" :class="inputCls"
          /></label>
          <label class="block"
            ><span class="text-[0.625rem] font-medium text-ink-gray-5">{{
              __('Notas del cliente')
            }}</span>
            <textarea
              v-model="form.customer_details"
              rows="2"
              :placeholder="__('Ej. técnico de Rosario, compra pantallas')"
              :class="inputCls"
            />
          </label>
        </div>

        <!-- a refused conversion or link: the server's reason, the fields as typed -->
        <p
          v-if="refusal"
          class="mt-3 text-[0.75rem] text-ink-red-7"
          role="alert"
          data-testid="orphan-refusal"
        >
          {{ refusal }}
        </p>
        <div class="mt-4 flex flex-col gap-2">
          <button
            class="rounded-6 px-3 py-2 text-[0.78125rem] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)] disabled:opacity-50"
            :disabled="!!moving"
            @click="convert('CRM Deal')"
          >
            + {{ __('Crear Trato') }}
          </button>
          <div class="grid grid-cols-2 gap-2">
            <button
              class="rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.75rem] font-semibold text-ink-gray-7 hover:bg-surface-gray-2 disabled:opacity-50"
              :disabled="!!moving"
              @click="convert('CRM Lead')"
            >
              + {{ __('Lead') }}
            </button>
            <button
              v-if="!isMessenger && !boundContact"
              class="rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.75rem] font-semibold text-ink-gray-7 hover:bg-surface-gray-2 disabled:opacity-50"
              :disabled="!!moving"
              @click="convert('Customer')"
            >
              + {{ __('Cliente') }}
            </button>
          </div>
        </div>

        <!-- or LINK to an existing Contact / Lead / Deal (universal across channels) -->
        <div class="mt-4 border-t border-outline-gray-1 pt-3">
          <div
            class="mb-1 text-[0.6875rem] font-bold uppercase tracking-[.08em] text-ink-gray-4"
          >
            {{ __('O vincular a existente') }}
          </div>

          <!-- auto-suggestions by name / number — surfaced, NEVER auto-linked -->
          <div v-if="suggestionRows.length" class="mb-2">
            <div class="mb-1 text-[0.625rem] font-semibold text-ink-gray-5">
              ✨ {{ __('Sugerencias') }}
            </div>
            <div class="flex flex-col gap-1">
              <button
                v-for="t in suggestionRows"
                :key="'s:' + t.doctype + ':' + t.name"
                class="flex items-center justify-between gap-2 rounded-5 border border-outline-blue-4 bg-surface-blue-1 px-2.5 py-1.5 text-left text-[0.75rem] hover:bg-surface-blue-2 disabled:opacity-50"
                :disabled="!!moving"
                @click="linkTo(t)"
              >
                <span class="min-w-0">
                  <span class="block truncate font-medium text-ink-gray-8">{{
                    t.label
                  }}</span>
                  <span class="block truncate text-[0.65625rem] text-ink-gray-5"
                    >{{ t.reason
                    }}<template v-if="t.sublabel">
                      · {{ t.sublabel }}</template
                    ></span
                  >
                </span>
                <span
                  class="flex-none rounded-4 px-1.5 py-0.5 text-[0.625rem] font-semibold"
                  :class="docBadge(t.doctype)"
                  >{{ docLabel(t.doctype) }}</span
                >
              </button>
            </div>
          </div>

          <input
            v-model="linkQuery"
            :placeholder="__('Buscar contacto, Prospecto o Trato…')"
            :class="inputCls"
            @input="onSearch"
          />
          <div
            v-if="searching"
            class="mt-1.5 flex items-center gap-1.5 text-[0.6875rem] text-ink-gray-4"
          >
            <LucideLoader class="h-3 w-3 animate-spin" />
            {{ __('Buscando…') }}
          </div>
          <div
            v-else-if="linkResults.length"
            class="mt-1.5 flex flex-col gap-1"
          >
            <div class="text-[0.625rem] font-semibold text-ink-gray-5">
              🔎 {{ __('Resultados de búsqueda') }}
            </div>
            <button
              v-for="t in linkResults"
              :key="t.doctype + ':' + t.name"
              class="flex items-center justify-between gap-2 rounded-5 border border-outline-gray-2 px-2.5 py-1.5 text-left text-[0.75rem] hover:bg-surface-gray-2 disabled:opacity-50"
              :disabled="!!moving"
              @click="linkTo(t)"
            >
              <span class="min-w-0">
                <span class="block truncate text-ink-gray-8">{{
                  t.label
                }}</span>
                <span
                  v-if="t.sublabel"
                  class="block truncate text-[0.65625rem] text-ink-gray-5"
                  >{{ t.sublabel }}</span
                >
              </span>
              <span
                class="flex-none rounded-4 px-1.5 py-0.5 text-[0.625rem] font-semibold"
                :class="docBadge(t.doctype)"
                >{{ docLabel(t.doctype) }}</span
              >
            </button>
          </div>
          <div
            v-else-if="linkQuery.trim().length >= 2 && !searching"
            class="mt-1 text-[0.6875rem] text-ink-gray-4"
          >
            {{ __('Sin coincidencias') }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { replyWindow, windowNotice } from '@/utils/messengerOrigin'
import { toast, call, FileUploader, Dropdown } from 'frappe-ui'
import { errorText } from '@/utils/errorText'
import { isUserId } from '@/utils/whatsappPeer'
import AskNumber from '@/components/WhatsApp/AskNumber.vue'
import { mediaKind } from '@/components/ui/imageFiles'
import LucideMessageCircleQuestion from '~icons/lucide/message-circle-question'
import LucideChevronLeft from '~icons/lucide/chevron-left'
import LucideArchive from '~icons/lucide/archive'
import LucideArchiveRestore from '~icons/lucide/archive-restore'
import WhatsAppBox from '@/components/Activities/WhatsAppBox.vue'
import WhatsAppArea from '@/components/Activities/WhatsAppArea.vue'
import '@/components/chat/chat.css'
import { useStickToEnd } from '@/composables/stickToEnd'
import MessengerArea from '@/components/Activities/MessengerArea.vue'
import IconPicker from '@/components/IconPicker.vue'
import CannedReplyPicker from '@/components/doco/inbox/CannedReplyPicker.vue'
import { isMobile } from '@/composables/breakpoint'
import CatalogPicker from '@/components/doco/inbox/CatalogPicker.vue'
import OrphanContactPanel from '@/components/doco/inbox/OrphanContactPanel.vue'
import {
  activeUnassigned,
  activeUnassignedChannel,
  activeUnassignedArchived,
  unassignedThread,
  suggestions,
  assignUnassigned,
  captureOptions,
  linkUnassignedToExisting,
  sendUnassignedMessenger,
  archiveOrphan,
  unarchiveOrphan,
  orphanKeyOf,
  orphanMoving,
  orphanRefusal,
  orphanDrafts,
  pendingOrphanSends,
  mobileBack,
  forecastingEnabled,
  catalogOpen,
  openCatalog,
  panes,
  panelChoice,
} from '@/composables/inbox'
import PaneFold from '@/components/doco/inbox/PaneFold.vue'
import LucideImage from '~icons/lucide/image'
import LucideVideo from '~icons/lucide/video'
import LucideFile from '~icons/lucide/file'
import LucidePackage from '~icons/lucide/package'
import LucideLoader from '~icons/lucide/loader'

const isMessenger = computed(
  () => activeUnassignedChannel.value === 'messenger',
)
// A WhatsApp customer who hides their number: the chat goes by their user id.
const numberHidden = computed(
  () => !isMessenger.value && isUserId(activeUnassigned.value),
)

// 📦/"/cat" from the orphan composer: the box only EMITS — without this handler
// (and a mounted CatalogPicker) the Catálogo button was dead in "Sin asignar".
// Reference-less ctx: send_items threads the cards into this orphan conversation.
function onWaCatalog(q) {
  openCatalog(
    {
      reference_doctype: '',
      reference_name: '',
      channel: 'whatsapp',
      to: activeUnassigned.value || '',
      customer_name: boundContact.value?.name || prefillName.value || '',
    },
    q,
  )
}
// 📦 in the Messenger orphan bar: the same picker, sent to this PSID.
function onMsgrCatalog(q) {
  openCatalog(
    {
      reference_doctype: '',
      reference_name: '',
      channel: 'messenger',
      to: activeUnassigned.value || '',
      customer_name: prefillName.value || '',
    },
    q,
  )
}
function onCatalogSent() {
  unassignedThread.reload()
}
const isArchived = computed(() => activeUnassignedArchived.value)
// This chat's key, and the conversion or link on its way from it (inbox.js answers at the tap).
const chatKey = computed(() =>
  orphanKeyOf(activeUnassignedChannel.value, activeUnassigned.value),
)
const moving = computed(() => orphanMoving.get(chatKey.value) || null)

// «Archivar» and «Desarchivar» answer at the tap (the chat closes, the row moves).
function onArchive() {
  archiveOrphan(activeUnassignedChannel.value, activeUnassigned.value)
}
function onUnarchive() {
  unarchiveOrphan(activeUnassignedChannel.value, activeUnassigned.value)
}

// auto-suggested existing Contact/Lead/Deal matches (by name + number) for this orphan
const suggestionRows = computed(() => suggestions.data || [])
function docLabel(dt) {
  return dt === 'Contact'
    ? __('Contacto')
    : dt === 'CRM Deal'
      ? __('Trato')
      : __('Lead')
}
function docBadge(dt) {
  // frappe-ui semantic tokens — auto dark-safe (was fixed light-mode hex)
  if (dt === 'Contact') return 'bg-surface-violet-2 text-ink-violet-8'
  if (dt === 'CRM Deal') return 'bg-surface-green-2 text-ink-green-8'
  return 'bg-surface-blue-1 text-ink-blue-9'
}

// Free Messenger reply to an orphan PSID (no assignment required).
const msgrReply = ref('')
const msgrEmoji = ref('')
const msgrTextareaRef = ref(null)
function onMsgrEmoji() {
  msgrReply.value += msgrEmoji.value
  msgrTextareaRef.value?.focus?.()
}
function onMsgrCanned(body) {
  msgrReply.value = msgrReply.value.trim()
    ? msgrReply.value + '\n' + body
    : body
  msgrTextareaRef.value?.focus?.()
}
function msgrUploadOptions(openFileSelector) {
  return [
    {
      label: __('Imagen'),
      icon: LucideImage,
      onClick: () => openFileSelector('image/*'),
    },
    {
      label: __('Video'),
      icon: LucideVideo,
      onClick: () => openFileSelector('video/*'),
    },
    {
      label: __('Documento'),
      icon: LucideFile,
      onClick: () => openFileSelector(),
    },
    {
      label: __('Catálogo'),
      icon: LucidePackage,
      onClick: () => onMsgrCatalog(''),
    },
  ]
}
// A refused reply: its words come back to the bar (when it is still this chat's and empty).
function giveBack(psid, text, error, fallback) {
  if (text && activeUnassigned.value === psid && !msgrReply.value.trim())
    msgrReply.value = text
  toast.error(errorText(error, fallback))
}
function onMsgrFile(file) {
  if (!file?.file_url) return
  const text = msgrReply.value.trim()
  const psid = activeUnassigned.value
  const kind = mediaKind(file.file_url) || 'file'
  msgrReply.value = ''
  sendUnassignedMessenger(text, file.file_url, kind).catch((e) =>
    giveBack(psid, text, e, __('No se pudo enviar el adjunto')),
  )
}
// «/cat fundas 15 pro max» typed in the Messenger bar opens the picker with that search,
// as it does in the WhatsApp box.
const MSGR_CAT_RE = /^\/(cat|cat[aá]logo)\b\s*/i
// The bubble shows at the tap and the bar empties; the send queues (inbox.js).
function sendMsgr() {
  const text = msgrReply.value.trim()
  if (!text) return
  if (MSGR_CAT_RE.test(text)) {
    onMsgrCatalog(text.replace(MSGR_CAT_RE, ''))
    msgrReply.value = ''
    return
  }
  const psid = activeUnassigned.value
  msgrReply.value = ''
  sendUnassignedMessenger(text).catch((e) =>
    giveBack(psid, text, e, __('No se pudo enviar')),
  )
}
watch(activeUnassigned, () => (msgrReply.value = ''))

// Link-to-existing picker (universal across channels).
const linkQuery = ref('')
const linkResults = ref([])
const searching = ref(false)
let searchTimer = null
function onSearch() {
  clearTimeout(searchTimer)
  const q = linkQuery.value.trim()
  if (q.length < 2) {
    linkResults.value = []
    return
  }
  searching.value = true
  searchTimer = setTimeout(async () => {
    try {
      linkResults.value = await call(
        'doco_marketing.api.inbox.search_link_targets',
        { query: q },
      )
    } catch {
      linkResults.value = []
    } finally {
      searching.value = false
    }
  }, 250)
}
// «Vincular» answers at the tap: the sheet closes and the chat joins the record (inbox.js).
function linkTo(t) {
  // one conversion at a time: the desktop panel stays until the record opens
  if (moving.value) return
  refusal.value = ''
  captureOpen.value = false
  linkUnassignedToExisting(
    activeUnassigned.value,
    t.doctype,
    t.name,
    activeUnassignedChannel.value,
    { title: t.label || '' },
  )
  linkQuery.value = ''
  linkResults.value = []
}

// Reply-bar models for WhatsAppBox. No reference doc (name=''), so the send goes
// out reference-less to the active number; the whatsapp model just proxies the
// post-send reload back to the orphan thread.
const unassignedDoc = ref({ name: '' })
const waReply = ref({})
const waModel = reactive({
  attach: '',
  content_type: 'text',
  reload: () => unassignedThread.reload(),
})
// WhatsAppArea's list model — it calls list.reload() after a reaction; route that
// back to the orphan thread fetch (same reload target as the composer).
const waList = ref({ reload: () => unassignedThread.reload() })

const inputCls =
  'w-full rounded-5 border border-outline-gray-2 bg-surface-gray-2 px-2 py-1 text-[0.78125rem] text-ink-gray-8 hover:bg-surface-gray-3 focus:bg-surface-base focus:border-outline-gray-4 focus:outline-none focus:ring-0 disabled:opacity-60'

// mobile capture bottom sheet — closed by default, reset when switching orphans
const captureOpen = ref(false)
// why the last conversion or link of this chat was refused (shown in the sheet)
const refusal = ref('')
watch(activeUnassigned, () => {
  captureOpen.value = false
  refusal.value = ''
})
watch(captureOpen, (open) => {
  if (!open) refusal.value = ''
})
// A refused conversion or link of this chat: the sheet comes back with the reason.
watch(orphanRefusal, (r) => {
  if (!r || r.key !== chatKey.value) return
  refusal.value = r.reason
  if (isMobile.value) captureOpen.value = true
  else if (panes.value.fold) panelChoice.value = true
})
const showFiscal = ref(false)
const messages = computed(() => unassignedThread.data?.messages || [])
// A Messenger chat's replies still on their way show after the thread's own.
const messengerMessages = computed(() => [
  ...messages.value,
  ...pendingOrphanSends(activeUnassigned.value, messages.value),
])

// The WhatsApp orphan's reply window (utils/messengerOrigin, WhatsApp rules).
const waNow = ref(Date.now())
const waTicker = setInterval(() => (waNow.value = Date.now()), 60 * 1000)
onBeforeUnmount(() => clearInterval(waTicker))
const threadEl = ref(null)
useStickToEnd(threadEl, activeUnassigned)

const waWindow = computed(() =>
  isMessenger.value
    ? null
    : replyWindow(
        messages.value.map((m) => ({
          direction: m.type === 'Incoming' ? 'in' : 'out',
          timestamp: m.creation,
        })),
        waNow.value,
        'whatsapp',
      ),
)
const waNotice = computed(() => {
  const win = waWindow.value
  if (!win) return null
  if (win.state === 'template')
    return {
      tone: 'amber',
      text: __(
        'Pasaron 24 h desde su último mensaje: WhatsApp solo deja mandar una plantilla. Captura al cliente para mandársela.',
      ),
    }
  return windowNotice(win, waNow.value)
})
// The ERPNext Customer/Contact/Address fields «+ Cliente» sends as `customer`
// (doco_marketing orphans._customer_fields writes only the ones the site has).
const CUSTOMER_KEYS = [
  'customer_group',
  'territory',
  'customer_type',
  'gender',
  'mx_tax_regime',
  'mx_cfdi_use',
  'pincode',
  'state',
  'customer_details',
]
function emptyForm() {
  const defaults = captureOptions.data?.defaults || {}
  return {
    first_name: '',
    last_name: '',
    email: '',
    device: '',
    rfc: '',
    legal_name: '',
    address: '',
    city: '',
    birth_date: '',
    expected_deal_value: '',
    expected_closure_date: '',
    customer_group: defaults.customer_group || '',
    territory: defaults.territory || '',
    customer_type: 'Individual',
    gender: '',
    mx_tax_regime: '',
    mx_cfdi_use: '',
    pincode: '',
    state: '',
    customer_details: '',
  }
}
const form = reactive(emptyForm())
const opts = computed(() => captureOptions.data || {})
if (!captureOptions.data && !captureOptions.loading) captureOptions.fetch()
// The options arrive after the form exists: fill the site defaults once.
watch(
  () => captureOptions.data?.defaults,
  (d) => {
    if (!d) return
    if (!form.customer_group && d.customer_group)
      form.customer_group = d.customer_group
    if (!form.territory && d.territory) form.territory = d.territory
  },
  { immediate: true },
)

// Contact bound to this orphan number (kept-unassigned link) — drives the header's
// name/data + avatar. WhatsApp only; a Messenger orphan carries no phone-bound Contact.
const boundContact = computed(
  () => (isMessenger.value ? null : unassignedThread.data?.contact) || null,
)
const contactInitials = computed(() => {
  const parts = (boundContact.value?.name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
  return (
    parts
      .map((p) => p[0])
      .join('')
      .toUpperCase() || '?'
  )
})
// FB/WhatsApp avatar (Messenger gives profile_pic; WhatsApp none) + the resolved name.
const profilePic = computed(
  () => unassignedThread.data?.prefill?.profile_pic || null,
)
const headerImage = computed(
  () => boundContact.value?.image || profilePic.value || null,
)
const prefillName = computed(() => {
  const p = unassignedThread.data?.prefill
  if (!p) return null
  return [p.first_name, p.last_name].filter(Boolean).join(' ') || null
})

// Reset the capture form + picker when switching orphans; a refused conversion's
// fields come back as they were sent.
watch(activeUnassigned, () => {
  Object.assign(form, emptyForm(), orphanDrafts.get(chatKey.value) || {})
  linkQuery.value = ''
  linkResults.value = []
})
// Prefill with whatever the channel actually gave us — never clobber operator edits.
watch(
  () => unassignedThread.data,
  (d) => {
    const p = d?.prefill
    if (!p) return
    if (!form.first_name && p.first_name) form.first_name = p.first_name
    if (!form.last_name && p.last_name) form.last_name = p.last_name
    if (!form.email && p.email) form.email = p.email
    if (!form.birth_date && p.birth_date) form.birth_date = p.birth_date
  },
)

function formatPhone(raw) {
  if (isUserId(raw)) return __('Hidden number')
  const d = String(raw || '').replace(/\D/g, '')
  let n = d
  if (n.startsWith('521')) n = n.slice(3)
  else if (n.startsWith('52')) n = n.slice(2)
  if (n.length === 10)
    return `+52 ${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`
  return raw ? `+${d}` : '—'
}

// A conversion answers at the tap: the sheet closes and the chat moves (inbox.js); a
// refusal brings the sheet back with these fields and the reason.
function convert(target) {
  if (moving.value) return
  // Forecasting: a Deal needs an expected value, else the server MandatoryErrors. Block
  // the blank submit with a clear hint instead of bouncing the raw validation error.
  if (
    target === 'CRM Deal' &&
    forecastingEnabled.value &&
    !form.expected_deal_value
  ) {
    toast.error(__('Captura el valor estimado para crear el trato.'))
    return
  }
  const fields = {}
  const customer = {}
  for (const [k, v] of Object.entries(form)) {
    if (!v || k === 'device') continue
    if (CUSTOMER_KEYS.includes(k)) customer[k] = v
    else fields[k] = v
  }
  if (target === 'Customer') fields.customer = customer
  // one "Dispositivo / Empresa" input: the repair device on a Deal, the
  // organization on a Lead/Customer.
  if (form.device) {
    if (target === 'CRM Deal') fields.device = form.device
    else fields.organization = form.device
  }
  refusal.value = ''
  captureOpen.value = false
  assignUnassigned(
    activeUnassigned.value,
    target,
    fields,
    activeUnassignedChannel.value,
    { title: typedName(), draft: { ...form } },
  )
}
// The name the conversation takes in the queue until the record answers with its own.
function typedName() {
  return (
    [form.first_name, form.last_name].filter(Boolean).join(' ') ||
    prefillName.value ||
    (isMessenger.value
      ? __('Messenger') + ' · ' + (activeUnassigned.value || '').slice(-8)
      : formatPhone(activeUnassigned.value))
  )
}
</script>
