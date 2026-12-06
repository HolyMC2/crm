<!-- eslint-disable vue/no-v-html -->
<template>
  <div>
    <!-- Header + pinned notes float together at the top: one sticky block with
         an opaque bg so the message thread scrolls underneath them. -->
    <div
      v-if="contact?.phone || contact?.name || pinnedNotes.length"
      class="sticky top-0 z-20 bg-surface-base pt-2 dark:bg-surface-gray-1"
    >
      <!-- WhatsApp-style conversation header: avatar + name + phone -->
      <div
        v-if="contact?.phone || contact?.name"
        class="wa-contact-header mx-3 mb-3 flex items-center gap-3 rounded-5 border bg-surface-base px-3 py-2 shadow-sm dark:bg-surface-gray-2 sm:mx-10"
      >
        <div
          class="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-gray-3 text-sm font-semibold text-ink-gray-7"
        >
          <img
            v-if="contact?.image"
            :src="contact.image"
            :alt="contact?.name || contact?.phone"
            class="h-full w-full object-cover"
          />
          <span v-else>{{ headerInitials }}</span>
        </div>
        <div class="flex min-w-0 flex-1 flex-col leading-tight">
          <div class="truncate text-sm font-semibold text-ink-gray-9">
            {{ contact?.name || contact?.phone || __('Conversation') }}
          </div>
          <div v-if="contact?.phone" class="font-mono text-xs text-ink-gray-5">
            {{ formattedPhone }}
          </div>
        </div>
      </div>

      <!-- pinned notes, kept on top of the conversation. Phone: one line per
           note (title only); tapping it opens the full note. -->
      <div
        v-if="pinnedNotes.length"
        class="wa-pins mx-3 mb-2 flex flex-col gap-1.5 sm:mx-10 sm:mb-3 sm:gap-2"
      >
        <div
          v-for="note in pinnedNotes"
          :key="note.name"
          class="flex items-start gap-2 rounded-5 border border-amber-200 bg-surface-amber-1 px-3 py-1.5 dark:border-amber-900/40 sm:py-2"
        >
          <LucideBookmark class="mt-0.5 size-4 shrink-0 text-ink-amber-9" />
          <div
            class="min-w-0 flex-1 cursor-pointer"
            @click="emit('openNote', note)"
          >
            <!-- One title row (date at its end) and one line of content keep
                 three pins to about a quarter of the thread on desktop. -->
            <div class="flex items-baseline gap-2">
              <div
                class="min-w-0 flex-1 truncate text-sm font-semibold text-ink-gray-8"
              >
                {{ note.title }}
              </div>
              <div
                v-if="note.modified || note.creation"
                class="shrink-0 text-2xs text-ink-gray-5 max-sm:hidden"
                :title="formatTimestampFull(note.modified || note.creation)"
              >
                {{ formatDateTime(note.modified || note.creation) }}
              </div>
            </div>
            <div
              v-if="note.content"
              class="prose-f line-clamp-1 text-xs text-ink-gray-6 max-sm:hidden"
              v-html="sanitizeHTML(note.content)"
            />
          </div>
          <button
            type="button"
            class="shrink-0 text-ink-gray-4 hover:text-ink-gray-7"
            :title="__('Unpin')"
            @click.stop="emit('unpinNote', note)"
          >
            <LucideX class="size-4" />
          </button>
        </div>
        <button
          v-if="moreNotes > 0"
          type="button"
          class="self-start text-xs font-medium text-ink-blue-link hover:underline"
          @click="emit('openNotes')"
        >
          + {{ moreNotes }} {{ __('more notes') }}
        </button>
      </div>
    </div>

    <template v-for="whatsapp in messages" :key="whatsapp.name">
      <!-- internal comment, inline in the thread -->
      <div
        v-if="whatsapp._kind === 'comment'"
        class="my-3 flex justify-center px-3 sm:px-10"
      >
        <div
          class="max-w-[88%] rounded-6 border border-blue-200 bg-surface-blue-1 px-3 py-2 dark:border-blue-900/40"
        >
          <div class="mb-1 flex flex-wrap items-center gap-2">
            <span
              class="rounded-4 bg-surface-blue-2 px-1.5 py-0.5 text-2xs font-semibold uppercase text-ink-blue-9"
            >
              {{ __('Internal') }}
            </span>
            <span class="text-sm font-medium text-ink-gray-8">
              {{ whatsapp.owner_name || whatsapp.owner }}
            </span>
            <Tooltip :text="formatTimestampFull(whatsapp.creation)">
              <span class="text-2xs text-ink-gray-4">
                {{ formatDateTime(whatsapp.creation) }}
              </span>
            </Tooltip>
          </div>
          <!-- eslint-disable-next-line vue/no-v-html -->
          <div
            class="prose-f text-sm text-ink-gray-7"
            v-html="sanitizeHTML(whatsapp.content)"
          />
        </div>
      </div>

      <!-- whatsapp message bubble -->
      <div
        v-else
        class="activity group flex gap-2"
        :class="[
          whatsapp.type == 'Outgoing' ? 'flex-row-reverse' : '',
          whatsapp.reaction ? 'mb-7' : 'mb-3',
        ]"
      >
        <div
          :id="whatsapp.name"
          class="group/message relative max-w-[85%] min-w-0 sm:max-w-[34rem] [overflow-wrap:anywhere] [&_a]:[overflow-wrap:anywhere] rounded-5 bg-surface-gray-1 text-ink-gray-9 p-1.5 pl-2 text-base shadow-sm"
          :class="{ 'opacity-60': whatsapp._optimistic }"
        >
          <!-- hover explains WHY Meta rejected it (e.g. 131047 = outside the 24h
             session window → resend as template or from the number with the
             open session) instead of a bare 'failed' -->
          <Tooltip
            v-if="whatsapp.status == 'failed'"
            :text="whatsapp.failure_reason || __('No entregado')"
          >
            <Badge
              theme="red"
              :label="__('No entregado')"
              class="absolute -top-2 right-0"
            />
          </Tooltip>
          <!-- the provider may or may not have delivered it: never offered for retry -->
          <Tooltip
            v-else-if="whatsapp.status == 'unknown'"
            :text="whatsapp.failure_reason || __('Sin confirmar')"
          >
            <Badge
              theme="orange"
              :label="__('Sin confirmar')"
              class="absolute -top-2 right-0"
            />
          </Tooltip>
          <!-- unified-thread: which other deal/RO this bubble belongs to -->
          <div
            v-if="whatsapp._ref_label && !whatsapp._is_active_ref"
            class="mb-1 inline-flex items-center gap-1 rounded-4 bg-surface-gray-3 px-1.5 py-px text-[9.5px] font-semibold text-ink-gray-6"
            :title="__('De otro trato del mismo cliente')"
          >
            🔗 {{ whatsapp._ref_label }}
          </div>
          <div
            v-if="whatsapp.is_reply"
            class="mb-1 cursor-pointer rounded-4 border-0 border-l-4 bg-surface-gray-3 p-2 text-ink-gray-7"
            :class="
              whatsapp.reply_to_type == 'Incoming'
                ? 'border-green-500'
                : 'border-blue-400'
            "
            @click="() => scrollToMessage(whatsapp.reply_to)"
          >
            <div
              class="mb-1 text-sm-bold"
              :class="
                whatsapp.reply_to_type == 'Incoming'
                  ? 'text-ink-green-7'
                  : 'text-ink-blue-link'
              "
            >
              {{ whatsapp.reply_to_from || __('You') }}
            </div>
            <div class="flex flex-col gap-2 max-h-12 overflow-hidden">
              <div v-if="whatsapp.header" class="text-base-semibold">
                {{ whatsapp.header }}
              </div>
              <div v-html="formatWhatsAppMessage(whatsapp.reply_message)" />
              <div v-if="whatsapp.footer" class="text-xs text-ink-gray-5">
                {{ whatsapp.footer }}
              </div>
            </div>
          </div>
          <!-- content + timestamp. On mobile the timestamp cluster (date + full sender
             name + receipts) is wide, so force the content to full width and let the
             timestamp wrap BELOW it (basis-full) — otherwise the content is squeezed to
             ~1 char and text renders vertically. Desktop keeps them inline (sm:basis-auto). -->
          <div
            class="flex flex-wrap items-end gap-x-2 gap-y-1 [&>div]:min-w-0 [&>div:not(:last-child)]:basis-full sm:[&>div:not(:last-child)]:basis-auto"
          >
            <div
              v-if="settled(whatsapp)"
              class="absolute -right-0.5 -top-0.5 flex cursor-pointer gap-1 rounded-full bg-surface-base pb-2 pl-2 pr-1.5 pt-1.5 opacity-0 group-hover/message:opacity-100"
              :style="{
                background:
                  'radial-gradient(circle at 50% 50%, rgba(255, 255, 255, 1) 0%, rgba(255, 255, 255, 1) 35%, rgba(238, 130, 238, 0) 100%)',
              }"
            >
              <Dropdown :options="messageOptions(whatsapp)">
                <span
                  class="lucide-chevron-down size-4 text-ink-gray-5"
                  aria-hidden="true"
                />
              </Dropdown>
            </div>
            <div
              v-if="whatsapp.reaction"
              class="absolute -bottom-5 flex gap-1 rounded-full border bg-surface-base p-1 pb-[3px] shadow-sm"
            >
              <div class="flex size-4 items-center justify-center">
                {{ whatsapp.reaction }}
              </div>
            </div>
            <div
              v-if="whatsapp.message_type == 'Template'"
              class="flex flex-col gap-2"
            >
              <div v-if="whatsapp.header" class="text-base-semibold">
                {{ whatsapp.header }}
              </div>
              <div v-html="formatWhatsAppMessage(whatsapp.template)" />
              <div v-if="whatsapp.footer" class="text-xs text-ink-gray-5">
                {{ whatsapp.footer }}
              </div>
            </div>
            <div
              v-else-if="whatsapp.content_type == 'text'"
              v-html="formatWhatsAppMessage(whatsapp.message)"
            />
            <div
              v-else-if="whatsapp.content_type == 'button'"
              v-html="formatWhatsAppMessage(whatsapp.message)"
            />
            <div v-else-if="whatsapp.content_type == 'image'">
              <!-- concrete width (w-60) so the bubble — a shrink-to-fit max-w box —
                 sizes to the image; max-w-[68vw] keeps it inside narrow phones
                 (never tied to the collapsing flex item). NO flex-1: flex-basis:0%
                 inside a shrink-to-fit parent collapses the whole bubble. -->
              <img
                :src="whatsapp.attach"
                loading="lazy"
                decoding="async"
                class="h-auto w-60 max-w-[60vw] cursor-pointer rounded-5 sm:max-w-[15rem]"
                @click="() => openFileInAnotherTab(whatsapp.attach)"
              />
              <!-- message is null on media-only rows; guard before .startsWith or
              the throw blanks the whole thread (Vue aborts the v-for subtree).
              Inbound media now saves as a private file, so the body-vs-URL
              heuristic must also catch '/private/files/'. -->
              <div
                v-if="whatsapp.message && !isFilePath(whatsapp.message)"
                class="mt-1.5"
                v-html="formatWhatsAppMessage(whatsapp.message)"
              />
              <!-- What doco's reading found (a payment proof opens its check). -->
              <MediaReadingChip
                v-if="whatsapp.doco_lectura_estado"
                :message="whatsapp"
              />
            </div>
            <div
              v-else-if="whatsapp.content_type == 'document'"
              class="flex flex-col gap-1"
            >
              <div class="flex items-center gap-2">
                <DocumentIcon
                  class="size-10 cursor-pointer rounded-5 text-ink-gray-4"
                  @click="() => openFileInAnotherTab(whatsapp.attach)"
                />
                <div class="text-ink-gray-5">{{ __('Document') }}</div>
              </div>
              <MediaReadingChip
                v-if="whatsapp.doco_lectura_estado"
                :message="whatsapp"
              />
            </div>
            <div
              v-else-if="whatsapp.content_type == 'audio'"
              class="flex flex-col gap-1"
            >
              <audio
                :src="whatsapp.attach"
                controls
                preload="none"
                class="cursor-pointer"
              />
              <!-- A customer's voice note in words (doco_marketing voice_notes). -->
              <p
                v-if="whatsapp.doco_transcript"
                class="max-w-80 whitespace-pre-wrap text-sm italic text-ink-gray-8 [overflow-wrap:anywhere]"
                data-testid="voice-transcript"
              >
                <span
                  class="lucide-mic mr-1 inline-block size-3 align-[-1px]"
                  aria-hidden="true"
                />{{ whatsapp.doco_transcript }}
              </p>
              <p
                v-else-if="whatsapp.doco_transcript_state === 'Pendiente'"
                class="text-sm italic text-ink-gray-7"
              >
                {{ __('Transcribiendo…') }}
              </p>
            </div>
            <div
              v-else-if="whatsapp.content_type == 'video'"
              class="flex-col items-center gap-2"
            >
              <video
                :src="whatsapp.attach"
                controls
                preload="metadata"
                class="h-auto w-60 max-w-[60vw] cursor-pointer rounded-5 sm:max-w-[15rem]"
              />
              <!-- same null guard as the image branch -->
              <div
                v-if="whatsapp.message && !isFilePath(whatsapp.message)"
                class="mt-1.5"
                v-html="formatWhatsAppMessage(whatsapp.message)"
              />
            </div>
            <!-- Archivos: once saved, a small badge links to the Doco Document
                 for this media attachment. -->
            <a
              v-if="archivosEnabled && savedArchivo(whatsapp)"
              :href="archivosHref({ document: savedArchivo(whatsapp) })"
              class="inline-flex w-fit items-center gap-1 rounded-4 bg-surface-green-1 px-1.5 py-0.5 text-2xs font-medium text-ink-green-9 hover:underline"
            >
              {{ __('In Files') }}
            </a>
            <div
              class="-mb-1 ml-auto flex shrink-0 items-end gap-1 text-ink-gray-5"
            >
              <Tooltip :text="formatTimestampFull(whatsapp.creation)">
                <div class="text-2xs">
                  {{ formatDateTime(whatsapp.creation) }}
                </div>
              </Tooltip>
              <Tooltip
                v-if="provenanceBadge(whatsapp)"
                :text="provenanceBadge(whatsapp).tip"
              >
                <span
                  class="rounded-4 bg-surface-gray-3 px-1 text-2xs text-ink-gray-6"
                >
                  {{ provenanceBadge(whatsapp).icon }}
                  {{ provenanceBadge(whatsapp).label }}
                </span>
              </Tooltip>
              <!-- WhatsApp-style receipts: ✓ enviado · ✓✓ entregado · ✓✓ azul leído ·
                 🕓 enviando. Tooltip names each so it's self-explanatory. -->
              <div v-if="whatsapp.type == 'Outgoing'" class="flex items-end">
                <Tooltip :text="waStatusLabel(whatsapp.status)">
                  <span class="inline-flex">
                    <DoubleCheckIcon
                      v-if="whatsapp.status == 'read'"
                      class="size-4 text-ink-blue-6"
                    />
                    <DoubleCheckIcon
                      v-else-if="whatsapp.status == 'delivered'"
                      class="size-4"
                    />
                    <CheckIcon
                      v-else-if="['sent', 'Success'].includes(whatsapp.status)"
                      class="size-4"
                    />
                    <LucideClock
                      v-else-if="
                        !['failed', 'unknown'].includes(whatsapp.status)
                      "
                      class="size-3 text-ink-gray-4"
                    />
                  </span>
                </Tooltip>
              </div>
            </div>
          </div>
          <!-- a native send that did not go out: say why here and let the operator act -->
          <div
            v-if="
              whatsapp.native &&
              (whatsapp.native.can_retry || whatsapp.native.can_cancel)
            "
            class="mt-1 flex flex-wrap items-center gap-x-2 border-t border-outline-gray-2 pt-1 text-xs text-ink-gray-6"
          >
            <span v-if="whatsapp.native.reason" class="min-w-0 flex-1">{{
              whatsapp.native.reason
            }}</span>
            <button
              v-if="whatsapp.native.can_retry"
              type="button"
              class="font-semibold text-ink-gray-8 underline"
              :disabled="nativeBusy === whatsapp.name"
              @mousedown.prevent
              @click="nativeAction(whatsapp, 'retry')"
            >
              {{ __('Reintentar') }}
            </button>
            <button
              v-if="whatsapp.native.can_cancel"
              type="button"
              class="underline"
              :disabled="nativeBusy === whatsapp.name"
              @mousedown.prevent
              @click="nativeAction(whatsapp, 'cancel')"
            >
              {{ __('Cancelar envío') }}
            </button>
          </div>
        </div>
        <div
          v-if="settled(whatsapp)"
          class="flex items-center justify-center opacity-0 transition-all ease-in group-hover:opacity-100"
        >
          <IconPicker
            v-slot="{ togglePopover }"
            v-model="emoji"
            v-model:reaction="reaction"
            @update:modelValue="() => reactOnMessage(whatsapp.name, emoji)"
          >
            <Button
              class="rounded-full !size-6 mt-0.5"
              @click="() => (reaction = true) && togglePopover()"
            >
              <template #icon>
                <ReactIcon class="text-ink-gray-3" />
              </template>
            </Button>
          </IconPicker>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import IconPicker from '@/components/IconPicker.vue'
import { scrollWithin } from '@/utils/scrollWithin'
import CheckIcon from '@/components/Icons/CheckIcon.vue'
import DoubleCheckIcon from '@/components/Icons/DoubleCheckIcon.vue'
import DocumentIcon from '@/components/Icons/DocumentIcon.vue'
import ReactIcon from '@/components/Icons/ReactIcon.vue'
import {
  formatDate,
  formatDateTime,
  formatTimestampFull,
  sanitizeHTML,
} from '@/utils'
import { useTelemetry } from '@framework/ui'
import { Tooltip, Dropdown, call, createResource, toast } from 'frappe-ui'
import { ref, computed, watch, defineAsyncComponent } from 'vue'
import { useRoute } from 'vue-router'
import { usersStore } from '@/stores/users'
import { shellBoot } from '@/composables/muelleShell'
import { moduleEnabled } from '@/vendor/muelle-shell/contracts'
import { archivosHref } from '@/composables/useArchivos'
import {
  useConversationArchivos,
  whatsappSaveArgs,
  isWhatsappAttachment,
  collectFileUrls,
} from '@/composables/useConversationArchivos'
import LucideBookmark from '~icons/lucide/bookmark'
import LucideX from '~icons/lucide/x'
import LucideClock from '~icons/lucide/clock'

const MediaReadingChip = defineAsyncComponent(
  () => import('@/components/doco/inbox/MediaReadingChip.vue'),
)

const { getUser } = usersStore()

// Phase-1 message provenance badge: who/how an outgoing message was sent.
// Automation (which rule) · Bot (which flow) · Human (which teammate typed it).
function provenanceBadge(wa) {
  const t = wa.doco_sent_by_type
  if (t === 'Automation')
    return {
      icon: '⚙',
      label: __('Auto'),
      tip: wa.doco_automation_source || __('Automatic message'),
    }
  if (t === 'Bot')
    return {
      icon: '🤖',
      label: wa.doco_bot || __('Bot'),
      tip: wa.doco_bot || __('Bot'),
    }
  if (wa.type === 'Outgoing' && wa.doco_actor_user) {
    const name = getUser(wa.doco_actor_user)?.full_name || wa.doco_actor_user
    return { icon: '', label: name, tip: __('Sent by') + ' ' + name }
  }
  return null
}

const props = defineProps({
  messages: { type: Array, default: () => [] },
  contact: {
    type: Object,
    default: () => ({}),
  },
  pinnedNotes: { type: Array, default: () => [] },
  moreNotes: { type: Number, default: 0 },
})

const emit = defineEmits(['openNote', 'unpinNote', 'openNotes'])

const list = defineModel({ type: Object })

const headerInitials = computed(() => {
  const n = (props.contact?.name || props.contact?.phone || '?').trim()
  const parts = n.split(/\s+/).filter(Boolean).slice(0, 2)
  return (
    parts
      .map((p) => p[0])
      .join('')
      .toUpperCase() || '?'
  )
})

const formattedPhone = computed(() => {
  const p = props.contact?.phone
  if (!p) return ''
  const d = String(p).replace(/\D/g, '')
  // MX +52 + 10 digits → "+52 669 259 0270"
  if (d.length === 12 && d.startsWith('52')) {
    return `+52 ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}`
  }
  return p.startsWith('+') ? p : `+${d}`
})

// Inbound media is now private (ARC-S2.1); the old heuristic only skipped a
// bare "/files/..." body and would show the raw private URL as the caption.
function isFilePath(message) {
  return message.startsWith('/files/') || message.startsWith('/private/files/')
}

// «Guardar en Archivos» / «Vincular a…»: only when the Archivos module is on
// for this user (same boot the rest of the shell reads).
const route = useRoute()
const archivosEnabled = computed(() =>
  moduleEnabled(shellBoot.value, 'archivos'),
)
// This bubble's conversation record: the Deal/Lead page this area is mounted
// in, read from the route the same way Deal.vue/Lead.vue load it.
const archivosTarget = computed(() => {
  if (route.params.dealId)
    return { doctype: 'CRM Deal', name: String(route.params.dealId) }
  if (route.params.leadId)
    return { doctype: 'CRM Lead', name: String(route.params.leadId) }
  return null
})
const { saved, isBusy, refreshSaved, save, linkTo } = useConversationArchivos()
function savedArchivo(whatsapp) {
  return whatsapp.attach ? saved[whatsapp.attach] : ''
}
watch(
  () => props.messages,
  () => {
    if (archivosEnabled.value)
      refreshSaved(() => ({ fileUrls: collectFileUrls(props.messages) }))
  },
  { immediate: true, deep: false },
)
async function saveToArchivos(whatsapp) {
  await save(whatsapp.attach, whatsappSaveArgs(whatsapp))
}
async function linkToArchivos(whatsapp) {
  await linkTo(whatsapp.attach, whatsappSaveArgs(whatsapp), {
    target: archivosTarget.value,
    returnLabel: props.contact?.name || props.contact?.phone || '',
  })
}

const { capture } = useTelemetry()

function openFileInAnotherTab(url) {
  window.open(url, '_blank')
}

// WhatsApp delivery-receipt label for the per-message tooltip. 'Success' is the
// local post-send state before Meta's first 'sent' callback; both read as Enviado.
function waStatusLabel(status) {
  return (
    {
      read: __('Leído'),
      delivered: __('Entregado'),
      sent: __('Enviado'),
      Success: __('Enviado'),
      failed: __('No entregado'),
      Queued: __('En cola'),
      unknown: __('Sin confirmar'),
    }[status] || __('Enviando…')
  )
}

// Reply, react and forward need the provider's message id: only once it was sent.
function settled(wa) {
  return !['failed', 'unknown', 'Queued', 'Sending'].includes(wa.status)
}

// A native send that did not go out can be retried or cancelled from its bubble.
const nativeBusy = ref('')
async function nativeAction(wa, action) {
  if (nativeBusy.value || !wa.native?.intent) return
  nativeBusy.value = wa.name
  try {
    await call(
      action === 'retry'
        ? 'crm.api.outbox.retry_intent'
        : 'crm.api.outbox.cancel_intent',
      {
        name: wa.native.intent,
      },
    )
    list.value?.reload?.()
  } catch (error) {
    toast.error(error?.messages?.[0] || __('No se pudo actualizar el envío.'))
  } finally {
    nativeBusy.value = ''
  }
}

function formatWhatsAppMessage(message) {
  // Guard null/undefined. A single message with no text body (a media-only row,
  // a template row whose `message` is empty, etc.) would otherwise throw on
  // .replace() — and because this runs inside the thread's v-for, ONE such
  // message makes Vue abort the whole subtree and render an EMPTY conversation
  // while the header/composer (sibling components) stay. That is the
  // "thread shows empty but the preview has messages" bug.
  if (message == null) return ''
  message = String(message)
  // if message contains _text_, make it italic
  message = message.replace(/_(.*?)_/g, '<i>$1</i>')
  // if message contains *text*, make it bold
  message = message.replace(/\*(.*?)\*/g, '<b>$1</b>')
  // if message contains ~text~, make it strikethrough
  message = message.replace(/~(.*?)~/g, '<s>$1</s>')
  // if message contains ```text```, make it monospace
  message = message.replace(/```(.*?)```/g, '<code>$1</code>')
  // if message contains `text`, make it inline code
  message = message.replace(/`(.*?)`/g, '<code>$1</code>')
  // if message contains > text, make it a blockquote
  message = message.replace(/^> (.*)$/gm, '<blockquote>$1</blockquote>')
  // if contain /n, make it a new line
  message = message.replace(/\n/g, '<br>')
  // if contains *<space>text, make it a bullet point
  message = message.replace(/\* (.*?)(?=\s*\*|$)/g, '<li>$1</li>')
  message = message.replace(/- (.*?)(?=\s*-|$)/g, '<li>$1</li>')
  message = message.replace(/(\d+)\. (.*?)(?=\s*(\d+)\.|$)/g, '<li>$2</li>')

  return sanitizeHTML(message)
}

const emoji = ref('')
const reaction = ref(true)

function reactOnMessage(name, emoji) {
  createResource({
    url: 'crm.api.whatsapp.react_on_whatsapp_message',
    params: {
      emoji,
      reply_to_name: name,
    },
    auto: true,
    onSuccess() {
      capture('whatsapp_react_on_message')
      list.value.reload()
    },
    onError(error) {
      toast.error(
        error.messages?.[0] || __('Failed to add reaction to the message'),
      )
    },
  })
}

const reply = defineModel('reply', { type: Object, default: () => ({}) })
const replyMode = ref(false)

function messageOptions(message) {
  const options = [
    {
      label: 'Reply',
      onClick: () => {
        replyMode.value = true
        reply.value = {
          ...message,
          message: formatWhatsAppMessage(message.message),
        }
      },
    },
    // {
    //   label: 'Forward',
    //   onClick: () => console.log('Forward'),
    // },
    // {
    //   label: 'Delete',
    //   onClick: () => console.log('Delete'),
    // },
  ]
  if (archivosEnabled.value && isWhatsappAttachment(message)) {
    options.push(
      {
        label: isBusy(message.attach) ? __('Saving…') : __('Save to Files'),
        disabled: isBusy(message.attach),
        onClick: () => saveToArchivos(message),
      },
      {
        label: __('Link to…'),
        disabled: isBusy(message.attach),
        onClick: () => linkToArchivos(message),
      },
    )
  }
  return options
}

function scrollToMessage(name) {
  const element = document.getElementById(name)
  if (!element) return
  // the thread scrolls, never the page around it (utils/scrollWithin)
  scrollWithin(element)

  // Highlight the message
  element.classList.add('bg-yellow-100')
  setTimeout(() => {
    element.classList.remove('bg-yellow-100')
  }, 1000)
}
</script>
