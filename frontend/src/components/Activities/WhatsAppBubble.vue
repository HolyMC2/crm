<!-- eslint-disable vue/no-v-html -->
<!-- One entry of a WhatsApp thread (a message or an inline internal comment). Its
     own component, so a new bubble or one whose status changed renders alone: the
     thread around it keeps its nodes. -->
<template>
  <!-- internal comment, inline in the thread -->
  <div
    v-if="message._kind === 'comment'"
    class="activity my-2 flex justify-center"
    :data-estado="
      message._failed ? 'fallo' : message._pending ? 'guardando' : undefined
    "
  >
    <div class="max-w-[88%] rounded-6 bg-surface-blue-2 px-3 py-2">
      <div class="mb-1 flex flex-wrap items-center gap-2">
        <span
          class="inline-flex items-center gap-1 text-xs font-semibold text-ink-blue-9"
        >
          <span class="lucide-lock size-3" aria-hidden="true" />
          {{ __('Internal') }}
        </span>
        <span class="text-sm font-medium text-ink-gray-8">
          {{ message.owner_name || message.owner }}
        </span>
        <!-- the composer is saving it: the clock until the server has it -->
        <LucideClock
          v-if="message._pending"
          class="size-3 text-ink-gray-4"
          role="img"
          :aria-label="__('Guardando…')"
        />
        <Tooltip v-else-if="!message._failed" :text="fullTime">
          <span class="text-2xs text-ink-gray-6">{{ shortTime }}</span>
        </Tooltip>
      </div>
      <div
        class="prose-f text-sm text-ink-gray-7"
        v-html="sanitizeHTML(message.content)"
      />
      <!-- a comment that was not saved: why, and the way on -->
      <div
        v-if="message._failed"
        class="mt-1 flex flex-wrap items-center gap-x-2 border-t border-outline-gray-1 pt-1 text-xs text-ink-gray-7"
        data-testid="save-failed"
      >
        <span class="min-w-0 flex-1 basis-48">
          <span class="font-semibold text-ink-red-7">{{
            __('Not saved.')
          }}</span>
          {{ message._reason }}
        </span>
        <span class="-mr-1.5 ml-auto flex">
          <Button
            variant="ghost"
            size="sm"
            @mousedown.prevent
            @click="emit('retry')"
          >
            {{ __('Retry') }}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            @mousedown.prevent
            @click="emit('edit')"
          >
            {{ __('Edit') }}
          </Button>
        </span>
      </div>
    </div>
  </div>

  <!-- a message, as WhatsApp draws it (components/chat/chat.css) -->
  <div
    v-else
    class="activity group relative flex touch-pan-y items-center gap-1"
    :class="[
      out ? 'flex-row-reverse' : '',
      first ? 'mt-2.5' : 'mt-[3px]',
      message.reaction ? 'mb-5' : '',
    ]"
    :data-estado="
      message._failed
        ? 'fallo'
        : message._waiting && !message._sending
          ? 'espera'
          : message._optimistic
            ? 'enviando'
            : undefined
    "
    @touchstart.passive="onTouchStart"
    @touchmove.passive="onTouchMove"
    @touchend.passive="onTouchEnd"
    @touchcancel.passive="onTouchEnd"
  >
    <!-- the arrow a swipe to the right uncovers: past it, the message is quoted -->
    <span
      v-if="pulled"
      class="absolute left-3 flex size-8 items-center justify-center rounded-full bg-[var(--chat-chip)] text-[var(--chat-meta)]"
      :style="{ opacity: Math.min(1, pulled / REPLY_AT) }"
      aria-hidden="true"
    >
      <span class="lucide-reply size-4" />
    </span>
    <div
      :id="message.name"
      class="group/message chat-bubble"
      :class="held && 'brightness-90'"
      :style="pulled ? { transform: `translateX(${pulled}px)` } : undefined"
      :data-out="out || undefined"
      :data-first="first || undefined"
      :data-media="picture || undefined"
    >
      <!-- unified-thread: which other deal/RO this bubble belongs to -->
      <div
        v-if="message._ref_label && !message._is_active_ref"
        class="mb-0.5 flex items-center gap-1 text-xs font-medium text-[var(--meta)]"
        :title="__('De otro trato del mismo cliente')"
      >
        <span class="lucide-link size-3 flex-none" aria-hidden="true" />
        {{ message._ref_label }}
      </div>
      <button
        v-if="message.is_reply"
        type="button"
        class="chat-quote"
        @click="scrollToMessage(message.reply_to)"
      >
        <span class="block font-semibold text-[var(--chat-accent)]">
          {{ message.reply_to_from || __('You') }}
        </span>
        <span
          class="chat-text line-clamp-2 block"
          v-html="whatsappHtml(message.reply_message)"
        />
      </button>
      <!-- the message's menu: the arrow with a mouse, a held finger on a phone -->
      <div
        v-if="settled"
        class="absolute right-1 top-1 z-[1] rounded-full bg-[var(--bubble)] opacity-0 shadow-[0_0_6px_4px_var(--bubble)] focus-within:opacity-100 group-hover/message:opacity-100 [@media(pointer:coarse)]:hidden"
      >
        <Dropdown :options="messageOptions">
          <button
            type="button"
            class="flex size-6 items-center justify-center rounded-full text-[var(--meta)]"
            :aria-label="__('Opciones del mensaje')"
          >
            <span class="lucide-chevron-down size-4.5" aria-hidden="true" />
          </button>
        </Dropdown>
      </div>
      <button
        v-if="picture"
        type="button"
        class="relative block w-64 max-w-full overflow-hidden rounded-[0.85rem] bg-[var(--chat-quote)]"
        :aria-label="
          message.content_type === 'video' ? __('Ver video') : __('Ver foto')
        "
        data-testid="chat-picture"
        @click="emit('view', message)"
      >
        <!-- the height a picture takes before it loads, so nothing under it jumps -->
        <img
          v-if="message.content_type === 'image'"
          :src="message.attach"
          loading="lazy"
          decoding="async"
          alt=""
          class="block max-h-80 min-h-28 w-full object-cover"
        />
        <template v-else>
          <video
            :src="message.attach"
            preload="metadata"
            muted
            playsinline
            class="block max-h-80 min-h-28 w-full object-cover"
          />
          <span
            class="absolute inset-0 m-auto flex size-12 items-center justify-center rounded-full bg-black/50 text-white"
            aria-hidden="true"
          >
            <span class="lucide-play size-6" />
          </span>
        </template>
      </button>
      <div
        class="chat-said"
        :data-emoji="bigEmoji || undefined"
        :data-bare="(overPicture && !savedDoc) || undefined"
      >
        <template v-if="message.message_type == 'Template'">
          <div v-if="message.header" class="mb-0.5 font-semibold">
            {{ message.header }}
          </div>
          <span class="chat-text" v-html="whatsappHtml(message.template)" />
          <div
            v-if="message.footer"
            class="mt-1 text-[0.8125rem] text-[var(--meta)]"
          >
            {{ message.footer }}
          </div>
        </template>
        <VoiceNote
          v-else-if="message.content_type == 'audio'"
          :src="message.attach"
        />
        <a
          v-else-if="message.content_type == 'document'"
          :href="message.attach"
          target="_blank"
          rel="noopener"
          class="flex min-h-12 min-w-52 max-w-72 items-center gap-2.5 rounded-[0.7rem] bg-[var(--chat-quote)] px-2.5 py-1.5"
          data-testid="chat-document"
        >
          <span
            class="lucide-file-text size-7 flex-none text-[var(--chat-accent)]"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1">
            <span class="line-clamp-2 text-sm font-medium">{{
              file.name || __('Document')
            }}</span>
            <span v-if="file.ext" class="block text-xs text-[var(--meta)]">{{
              file.ext
            }}</span>
          </span>
        </a>
        <!-- message is null on media-only rows, and a file's own path is not its words -->
        <span v-if="words" class="chat-text" v-html="body" />
        <span v-else-if="unreadable" class="chat-text italic">{{
          __('Este mensaje solo se ve en WhatsApp')
        }}</span>
        <LinkProgress
          v-if="sentLink && chatDeal"
          :deal="chatDeal"
          :link="sentLink"
        />
        <!-- What doco's reading found (a payment proof opens its check). -->
        <MediaReadingChip
          v-if="message.doco_lectura_estado"
          :message="message"
        />
        <!-- A customer's voice note in words (doco_marketing voice_notes). -->
        <p
          v-if="message.doco_transcript"
          class="mt-1 max-w-80 whitespace-pre-wrap text-sm"
          data-testid="voice-transcript"
        >
          {{ message.doco_transcript }}
        </p>
        <p
          v-else-if="
            message.content_type == 'audio' &&
            message.doco_transcript_state === 'Pendiente'
          "
          class="mt-1 text-sm text-[var(--meta)]"
        >
          {{ __('Transcribiendo…') }}
        </p>
        <!-- Archivos: once saved, a small badge links to the Doco Document
             for this media attachment. -->
        <a
          v-if="savedDoc"
          :href="archivosHref({ document: savedDoc })"
          class="mt-1 inline-flex w-fit items-center gap-1 rounded-4 bg-surface-green-1 px-1.5 py-0.5 text-2xs font-medium text-ink-green-9 hover:underline"
        >
          {{ __('In Files') }}
        </a>
        <span
          class="chat-meta"
          :data-over="overPicture || undefined"
          data-testid="chat-meta"
        >
          <!-- who answered, only when it was not me: a teammate by name on the
               first of a run, the bot and the automatic messages by their icon -->
          <span
            v-if="provenance && (provenance.icon || first)"
            class="inline-flex min-w-0 max-w-28 items-center"
            :title="provenance.tip"
          >
            <span
              v-if="provenance.icon"
              :class="[provenance.icon, 'size-3.5']"
              role="img"
              :aria-label="provenance.tip"
            />
            <span v-else class="truncate">{{ provenance.label }}</span>
          </span>
          <span :title="fullTime">{{ shortTime }}</span>
          <!-- ✓ enviado, ✓✓ entregado, ✓✓ azul leído, el reloj enviando -->
          <span
            v-if="out && !message._failed"
            class="inline-flex"
            role="img"
            :title="statusLabel"
            :aria-label="statusLabel"
            data-testid="chat-tick"
          >
            <span
              v-if="['failed', 'unknown'].includes(message.status)"
              class="lucide-circle-alert size-4 text-ink-red-6"
            />
            <DoubleCheckIcon
              v-else-if="['read', 'delivered'].includes(message.status)"
              class="size-4"
              :class="
                message.status === 'read' &&
                !overPicture &&
                'text-[var(--chat-read)]'
              "
            />
            <CheckIcon
              v-else-if="['sent', 'Success'].includes(message.status)"
              class="size-4"
            />
            <LucideClock v-else class="size-3" />
          </span>
        </span>
      </div>
      <!-- Meta answered that it did not arrive, or never answered: why, in
           sight (131047 = outside the 24 h window: send a template) -->
      <p
        v-if="['failed', 'unknown'].includes(message.status)"
        class="mt-1 border-t border-current/15 pt-1 text-xs"
        data-testid="send-refused"
      >
        <span class="font-semibold text-ink-red-7">{{
          message.status === 'failed' ? __('No entregado') : __('Sin confirmar')
        }}</span>
        {{ message.failure_reason }}
      </p>
      <span
        v-if="message.reaction"
        class="absolute -bottom-4 flex h-6 min-w-8 items-center justify-center rounded-full bg-[var(--chat-chip)] px-1.5 text-sm shadow-[0_0_0_2px_var(--chat-bg)]"
        :class="out ? 'right-2' : 'left-2'"
        data-testid="chat-reaction"
        >{{ message.reaction }}</span
      >
      <!-- a send that did not go out: say why here and let the operator act -->
      <div
        v-if="message._failed"
        class="mt-1 flex flex-wrap items-center gap-x-2 border-t border-current/15 pt-1 text-xs text-[var(--chat-ink)]"
        data-testid="send-failed"
      >
        <!-- the reason takes the line on a phone, the actions go under it -->
        <span class="min-w-0 flex-1 basis-56">
          <span class="font-semibold text-ink-red-7">{{
            __('Not sent.')
          }}</span>
          {{ message._reason }}
        </span>
        <span class="-mr-1.5 ml-auto flex">
          <Button
            v-if="!message._final"
            variant="ghost"
            size="sm"
            @mousedown.prevent
            @click="emit('retry')"
          >
            {{ __('Retry') }}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            @mousedown.prevent
            @click="emit(editable ? 'edit' : 'discard')"
          >
            {{ editable ? __('Edit') : __('Remove', null, 'Bandeja') }}
          </Button>
        </span>
      </div>
      <!-- kept on this device until the server answers, in the words of the
           shell's line, which opens the same list -->
      <div
        v-else-if="message._waiting && !message._sending"
        class="mt-1 flex items-center border-t border-current/15 pt-1 text-xs"
        data-testid="send-waiting"
      >
        <Button
          variant="ghost"
          size="sm"
          class="-ml-1.5"
          @mousedown.prevent
          @click="openOutbox()"
        >
          {{ __('Waiting to send') }}
        </Button>
        <Button
          v-if="editable"
          variant="ghost"
          size="sm"
          class="-mr-1.5 ml-auto"
          @mousedown.prevent
          @click="emit('edit')"
        >
          {{ __('Edit') }}
        </Button>
      </div>
      <!-- a catalog card, a document or a quote with no answer: nothing sends it by itself -->
      <p
        v-else-if="message._unsure"
        class="mt-1 border-t border-current/15 pt-1 text-xs text-[var(--chat-ink)]"
        role="status"
        data-testid="send-unsure"
      >
        {{
          __(
            'No connection. This one does not go by itself: when it returns you will see here if it was sent.',
          )
        }}
      </p>
      <div
        v-else-if="
          message.native &&
          (message.native.can_retry || message.native.can_cancel)
        "
        class="mt-1 flex flex-wrap items-center gap-x-2 border-t border-current/15 pt-1 text-xs text-[var(--chat-ink)]"
      >
        <span v-if="message.native.reason" class="min-w-0 flex-1">{{
          message.native.reason
        }}</span>
        <button
          v-if="message.native.can_retry"
          type="button"
          class="font-semibold underline"
          :disabled="nativeBusy"
          @mousedown.prevent
          @click="emit('native', 'retry')"
        >
          {{ __('Reintentar') }}
        </button>
        <button
          v-if="message.native.can_cancel"
          type="button"
          class="underline"
          :disabled="nativeBusy"
          @mousedown.prevent
          @click="emit('native', 'cancel')"
        >
          {{ __('Cancelar envío') }}
        </button>
      </div>
    </div>
    <div
      v-if="settled"
      class="flex flex-none items-center opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(pointer:coarse)]:hidden"
    >
      <IconPicker
        v-slot="{ togglePopover }"
        v-model="emoji"
        v-model:reaction="reaction"
        @update:modelValue="() => emit('react', emoji)"
      >
        <button
          type="button"
          class="press flex size-7 items-center justify-center rounded-full bg-[var(--chat-chip)] text-[var(--chat-meta)]"
          :title="__('Reaccionar')"
          :aria-label="__('Reaccionar')"
          @click="() => (reaction = true) && togglePopover()"
        >
          <span class="lucide-smile size-4" aria-hidden="true" />
        </button>
      </IconPicker>
    </div>
  </div>
</template>

<script setup>
import IconPicker from '@/components/IconPicker.vue'
import CheckIcon from '@/components/Icons/CheckIcon.vue'
import DoubleCheckIcon from '@/components/Icons/DoubleCheckIcon.vue'
import VoiceNote from '@/components/chat/VoiceNote.vue'
import LinkProgress from '@/components/chat/LinkProgress.vue'
import { CHAT_DEAL, linkIn } from '@/components/chat/linkProgress'
import { Button } from '@/components/ui'
import { formatClock, formatDayAndClock, sanitizeHTML } from '@/utils'
import { onlyEmoji, whatsappHtml, whatsappPlain } from '@/utils/whatsappText'
import { scrollWithin } from '@/utils/scrollWithin'
import { archivosHref } from '@/composables/useArchivos'
import { openOutbox } from '@/composables/outbox'
import { isWhatsappAttachment } from '@/composables/useConversationArchivos'
import { usersStore } from '@/stores/users'
import { Dropdown, Tooltip, toast } from 'frappe-ui'
import {
  computed,
  defineAsyncComponent,
  inject,
  onBeforeUnmount,
  ref,
} from 'vue'
import LucideClock from '~icons/lucide/clock'
import '@/components/chat/chat.css'

const MediaReadingChip = defineAsyncComponent(
  () => import('@/components/doco/inbox/MediaReadingChip.vue'),
)

const props = defineProps({
  message: { type: Object, required: true },
  // opens a run of the same side (utils/chatDays): the bubble with the tail
  first: { type: Boolean, default: true },
  // the Archivos document this attachment was saved to (when Archivos is on)
  savedDoc: { type: String, default: '' },
  // «Guardar en Archivos» / «Vincular a…» offered, and whether one is saving now
  archivos: { type: Boolean, default: false },
  archivosBusy: { type: Boolean, default: false },
  nativeBusy: { type: Boolean, default: false },
})

const emit = defineEmits([
  'reply',
  'react',
  'save',
  'link',
  'native',
  'retry',
  'edit',
  'discard',
  'view', // a photo or a video, in the thread's viewer
  'menu', // a held finger: the thread's one sheet, with `options`
])

const { getUser } = usersStore()

// Read once per message, not on every render of the thread.
const shortTime = computed(() => formatClock(props.message.creation))
const fullTime = computed(() => formatDayAndClock(props.message.creation))
const body = computed(() => whatsappHtml(props.message.message))
const out = computed(() => props.message.type === 'Outgoing')
// a quote's page or a charge this deal was sent: the bubble says how it goes
const chatDeal = inject(CHAT_DEAL, null)
const sentLink = computed(() =>
  out.value && !(props.message._ref_label && !props.message._is_active_ref)
    ? linkIn(props.message.message)
    : '',
)
const picture = computed(
  () =>
    ['image', 'video'].includes(props.message.content_type) &&
    !!props.message.attach,
)
// what it says besides its file or its template
const words = computed(
  () =>
    props.message.message_type !== 'Template' &&
    !!props.message.message &&
    !isFilePath(String(props.message.message)),
)
// a place, a contact, a poll: nothing of it is kept here
const unreadable = computed(
  () =>
    props.message.message_type !== 'Template' &&
    !props.message.attach &&
    !props.message._optimistic &&
    props.message.content_type !== 'audio',
)
const bigEmoji = computed(() => words.value && onlyEmoji(props.message.message))
const overPicture = computed(
  () => picture.value && !words.value && !props.message.doco_lectura_estado,
)
const file = computed(() => {
  const path = String(props.message.attach || '').split(/[?#]/)[0]
  let name = path.split('/').pop()
  try {
    name = decodeURIComponent(name)
  } catch {
    // a name with a bare «%» reads as it is
  }
  const ext = name.match(/\.([a-z0-9]{1,5})$/i)?.[1] || ''
  return path.startsWith('blob:')
    ? { name: '', ext: '' }
    : { name, ext: ext.toUpperCase() }
})

// Reply, react and forward need the provider's message id: only once it was sent.
const settled = computed(
  () =>
    !props.message._optimistic &&
    !['failed', 'unknown', 'Queued', 'Sending'].includes(props.message.status),
)
// A typed message that did not go out goes back to the composer to be changed.
const editable = computed(
  () => props.message.content_type === 'text' && !!props.message.message,
)

// Who sent it for the shop, when it was not me: a rule, the bot or a teammate. In a
// chat of two nobody else needs a name.
const provenance = computed(() => {
  const wa = props.message
  if (wa.doco_sent_by_type === 'Automation')
    return {
      icon: 'lucide-zap',
      tip: wa.doco_automation_source || __('Automatic message'),
    }
  if (wa.doco_sent_by_type === 'Bot')
    return { icon: 'lucide-bot', tip: wa.doco_bot || __('Bot') }
  if (!out.value || !wa.doco_actor_user) return null
  if (wa.doco_actor_user === getUser()?.name) return null
  const name = getUser(wa.doco_actor_user)?.full_name || wa.doco_actor_user
  return { label: name.split(' ')[0], tip: __('Sent by') + ' ' + name }
})

// Inbound media is now private; the old heuristic only skipped a bare
// "/files/..." body and would show the raw private URL as the caption.
function isFilePath(message) {
  return message.startsWith('/files/') || message.startsWith('/private/files/')
}

// 'Success' is the local post-send state before Meta's first 'sent' callback; both
// read as Enviado.
const statusLabel = computed(() => {
  const { status, _waiting, _sending } = props.message
  if (_waiting && !_sending) return __('Waiting to send')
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
})

const messageOptions = computed(() => {
  const message = props.message
  const options = [
    { label: __('Reply'), icon: 'lucide-reply', onClick: quoteIt },
  ]
  if (said.value)
    options.push({
      label: __('Copiar'),
      icon: 'lucide-copy',
      now: true,
      onClick: copyIt,
    })
  if (props.archivos && isWhatsappAttachment(message)) {
    options.push(
      {
        label: props.archivosBusy ? __('Saving…') : __('Save to Files'),
        icon: 'lucide-folder',
        disabled: props.archivosBusy,
        onClick: () => emit('save'),
      },
      {
        label: __('Link to…'),
        icon: 'lucide-link',
        disabled: props.archivosBusy,
        onClick: () => emit('link'),
      },
    )
  }
  return options
})

const said = computed(() =>
  props.message.message_type === 'Template'
    ? props.message.template
    : words.value
      ? props.message.message
      : '',
)
function quoteIt() {
  emit('reply', {
    ...props.message,
    message:
      whatsappHtml(said.value) ||
      { image: __('Foto'), video: __('Video'), audio: __('Audio') }[
        props.message.content_type
      ] ||
      __('Document'),
  })
}
async function copyIt() {
  try {
    await navigator.clipboard.writeText(whatsappPlain(said.value))
    toast.success(__('Copiado'))
  } catch {
    toast.error(__('No se pudo copiar'))
  }
}

// A finger: held, it opens the message's menu; pulled to the right, it quotes the
// message (as WhatsApp does both). A pull that starts at the screen's edge is the
// way back (composables/swipeBack), and one that goes up or down is a scroll.
const REPLY_AT = 48
const HOLD_MS = 420
const pulled = ref(0)
const held = ref(false)
let touch = null
let holdTimer = null
function onTouchStart(e) {
  const t = e.touches[0]
  touch = null
  if (e.touches.length > 1 || !settled.value) return
  touch = { x: t.clientX, y: t.clientY, way: '' }
  holdTimer = setTimeout(() => {
    if (!touch || touch.way) return
    touch = null
    held.value = true
    setTimeout(() => (held.value = false), 250)
    navigator.vibrate?.(10)
    emit('menu', {
      message: props.message,
      options: messageOptions.value,
      sentBy: provenance.value?.tip || '',
      at: fullTime.value,
      status: out.value ? statusLabel.value : '',
    })
  }, HOLD_MS)
}
function onTouchMove(e) {
  if (!touch) return
  const dx = e.touches[0].clientX - touch.x
  const dy = e.touches[0].clientY - touch.y
  if (!touch.way) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 10) return
    clearTimeout(holdTimer)
    touch.way = dx > Math.abs(dy) * 1.4 && touch.x > 36 ? 'reply' : 'scroll'
  }
  if (touch.way !== 'reply') return
  const past = pulled.value >= REPLY_AT
  // past the point it takes, it gives less
  pulled.value =
    dx <= 0 ? 0 : dx < REPLY_AT ? dx : REPLY_AT + (dx - REPLY_AT) / 5
  if (!past && pulled.value >= REPLY_AT) navigator.vibrate?.(10)
}
function onTouchEnd() {
  clearTimeout(holdTimer)
  if (touch?.way === 'reply' && pulled.value >= REPLY_AT) quoteIt()
  touch = null
  pulled.value = 0
}
onBeforeUnmount(() => clearTimeout(holdTimer))

const emoji = ref('')
const reaction = ref(true)

function scrollToMessage(name) {
  const element = document.getElementById(name)
  if (!element) return
  // the thread scrolls, never the page around it (utils/scrollWithin)
  scrollWithin(element)

  element.classList.add('chat-found')
  setTimeout(() => element.classList.remove('chat-found'), 1400)
}
</script>
