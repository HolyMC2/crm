<!-- eslint-disable vue/no-v-html -->
<!-- One entry of a WhatsApp thread (a message or an inline internal comment). Its
     own component, so a new bubble or one whose status changed renders alone: the
     thread around it keeps its nodes. -->
<template>
  <!-- internal comment, inline in the thread -->
  <div
    v-if="message._kind === 'comment'"
    class="activity mt-3 flex justify-center px-3 pb-3 sm:px-10"
    :data-estado="
      message._failed ? 'fallo' : message._pending ? 'guardando' : undefined
    "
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
          <span class="text-2xs text-ink-gray-4">{{ shortTime }}</span>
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

  <!-- whatsapp message bubble -->
  <div
    v-else
    class="activity group flex gap-2"
    :class="[
      message.type == 'Outgoing' ? 'flex-row-reverse' : '',
      message.reaction ? 'mb-7' : 'mb-3',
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
  >
    <div
      :id="message.name"
      class="group/message relative max-w-[85%] min-w-0 sm:max-w-[34rem] [overflow-wrap:anywhere] [&_a]:[overflow-wrap:anywhere] rounded-5 bg-surface-gray-1 text-ink-gray-9 p-1.5 pl-2 text-base shadow-sm"
    >
      <!-- hover explains WHY Meta rejected it (e.g. 131047 = outside the 24h
         session window → resend as template or from the number with the
         open session) instead of a bare 'failed' -->
      <Tooltip
        v-if="message.status == 'failed'"
        :text="message.failure_reason || __('No entregado')"
      >
        <Badge
          theme="red"
          :label="__('No entregado')"
          class="absolute -top-2 right-0"
        />
      </Tooltip>
      <!-- the provider may or may not have delivered it: never offered for retry -->
      <Tooltip
        v-else-if="message.status == 'unknown'"
        :text="message.failure_reason || __('Sin confirmar')"
      >
        <Badge
          theme="orange"
          :label="__('Sin confirmar')"
          class="absolute -top-2 right-0"
        />
      </Tooltip>
      <!-- unified-thread: which other deal/RO this bubble belongs to -->
      <div
        v-if="message._ref_label && !message._is_active_ref"
        class="mb-1 inline-flex items-center gap-1 rounded-4 bg-surface-gray-3 px-1.5 py-px text-[0.59375rem] font-semibold text-ink-gray-6"
        :title="__('De otro trato del mismo cliente')"
      >
        🔗 {{ message._ref_label }}
      </div>
      <div
        v-if="message.is_reply"
        class="mb-1 cursor-pointer rounded-4 border-0 border-l-4 bg-surface-gray-3 p-2 text-ink-gray-7"
        :class="
          message.reply_to_type == 'Incoming'
            ? 'border-green-500'
            : 'border-blue-400'
        "
        @click="() => scrollToMessage(message.reply_to)"
      >
        <div
          class="mb-1 text-sm-bold"
          :class="
            message.reply_to_type == 'Incoming'
              ? 'text-ink-green-7'
              : 'text-ink-blue-link'
          "
        >
          {{ message.reply_to_from || __('You') }}
        </div>
        <div class="flex flex-col gap-2 max-h-12 overflow-hidden">
          <div v-if="message.header" class="text-base-semibold">
            {{ message.header }}
          </div>
          <div v-html="formatWhatsAppMessage(message.reply_message)" />
          <div v-if="message.footer" class="text-xs text-ink-gray-5">
            {{ message.footer }}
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
          v-if="settled"
          class="absolute -right-0.5 -top-0.5 flex cursor-pointer gap-1 rounded-full bg-surface-base pb-2 pl-2 pr-1.5 pt-1.5 opacity-0 group-hover/message:opacity-100"
          :style="{
            background:
              'radial-gradient(circle at 50% 50%, rgba(255, 255, 255, 1) 0%, rgba(255, 255, 255, 1) 35%, rgba(238, 130, 238, 0) 100%)',
          }"
        >
          <Dropdown :options="messageOptions">
            <span
              class="lucide-chevron-down size-4 text-ink-gray-5"
              aria-hidden="true"
            />
          </Dropdown>
        </div>
        <div
          v-if="message.reaction"
          class="absolute -bottom-5 flex gap-1 rounded-full border bg-surface-base p-1 pb-[3px] shadow-sm"
        >
          <div class="flex size-4 items-center justify-center">
            {{ message.reaction }}
          </div>
        </div>
        <div
          v-if="message.message_type == 'Template'"
          class="flex flex-col gap-2"
        >
          <div v-if="message.header" class="text-base-semibold">
            {{ message.header }}
          </div>
          <div v-html="formatWhatsAppMessage(message.template)" />
          <div v-if="message.footer" class="text-xs text-ink-gray-5">
            {{ message.footer }}
          </div>
        </div>
        <div
          v-else-if="['text', 'button'].includes(message.content_type)"
          v-html="body"
        />
        <div v-else-if="message.content_type == 'image'">
          <!-- concrete width (w-60) so the bubble — a shrink-to-fit max-w box —
             sizes to the image; max-w-[68vw] keeps it inside narrow phones
             (never tied to the collapsing flex item). NO flex-1: flex-basis:0%
             inside a shrink-to-fit parent collapses the whole bubble. -->
          <img
            :src="message.attach"
            loading="lazy"
            decoding="async"
            class="h-auto w-60 max-w-[60vw] cursor-pointer rounded-5 sm:max-w-[15rem]"
            @click="() => openFileInAnotherTab(message.attach)"
          />
          <!-- message is null on media-only rows; guard before .startsWith or
          the throw blanks the whole thread (Vue aborts the v-for subtree).
          Inbound media now saves as a private file, so the body-vs-URL
          heuristic must also catch '/private/files/'. -->
          <div
            v-if="message.message && !isFilePath(message.message)"
            class="mt-1.5"
            v-html="body"
          />
          <!-- What doco's reading found (a payment proof opens its check). -->
          <MediaReadingChip
            v-if="message.doco_lectura_estado"
            :message="message"
          />
        </div>
        <div
          v-else-if="message.content_type == 'document'"
          class="flex flex-col gap-1"
        >
          <div class="flex items-center gap-2">
            <DocumentIcon
              class="size-10 cursor-pointer rounded-5 text-ink-gray-4"
              @click="() => openFileInAnotherTab(message.attach)"
            />
            <div class="text-ink-gray-5">{{ __('Document') }}</div>
          </div>
          <MediaReadingChip
            v-if="message.doco_lectura_estado"
            :message="message"
          />
        </div>
        <div
          v-else-if="message.content_type == 'audio'"
          class="flex flex-col gap-1"
        >
          <audio
            :src="message.attach"
            controls
            preload="none"
            class="max-w-full cursor-pointer"
          />
          <!-- A customer's voice note in words (doco_marketing voice_notes). -->
          <p
            v-if="message.doco_transcript"
            class="max-w-80 whitespace-pre-wrap text-sm italic text-ink-gray-8 [overflow-wrap:anywhere]"
            data-testid="voice-transcript"
          >
            <span
              class="lucide-mic mr-1 inline-block size-3 align-[-1px]"
              aria-hidden="true"
            />{{ message.doco_transcript }}
          </p>
          <p
            v-else-if="message.doco_transcript_state === 'Pendiente'"
            class="text-sm italic text-ink-gray-7"
          >
            {{ __('Transcribiendo…') }}
          </p>
        </div>
        <div
          v-else-if="message.content_type == 'video'"
          class="flex-col items-center gap-2"
        >
          <video
            :src="message.attach"
            controls
            preload="metadata"
            class="h-auto w-60 max-w-[60vw] cursor-pointer rounded-5 sm:max-w-[15rem]"
          />
          <!-- same null guard as the image branch -->
          <div
            v-if="message.message && !isFilePath(message.message)"
            class="mt-1.5"
            v-html="body"
          />
        </div>
        <!-- Archivos: once saved, a small badge links to the Doco Document
             for this media attachment. -->
        <a
          v-if="savedDoc"
          :href="archivosHref({ document: savedDoc })"
          class="inline-flex w-fit items-center gap-1 rounded-4 bg-surface-green-1 px-1.5 py-0.5 text-2xs font-medium text-ink-green-9 hover:underline"
        >
          {{ __('In Files') }}
        </a>
        <div
          class="-mb-1 ml-auto flex shrink-0 items-end gap-1 text-ink-gray-5"
        >
          <Tooltip :text="fullTime">
            <div class="text-2xs">{{ shortTime }}</div>
          </Tooltip>
          <Tooltip v-if="provenance" :text="provenance.tip">
            <span
              class="rounded-4 bg-surface-gray-3 px-1 text-2xs text-ink-gray-6"
            >
              {{ provenance.icon }}
              {{ provenance.label }}
            </span>
          </Tooltip>
          <!-- WhatsApp-style receipts: ✓ enviado · ✓✓ entregado · ✓✓ azul leído ·
             🕓 enviando. Tooltip names each so it's self-explanatory. -->
          <div
            v-if="message.type == 'Outgoing' && !message._failed"
            class="flex items-end"
          >
            <Tooltip
              :text="
                message._waiting && !message._sending
                  ? __('Waiting to send')
                  : waStatusLabel(message.status)
              "
            >
              <span class="inline-flex">
                <DoubleCheckIcon
                  v-if="message.status == 'read'"
                  class="size-4 text-ink-blue-6"
                />
                <DoubleCheckIcon
                  v-else-if="message.status == 'delivered'"
                  class="size-4"
                />
                <CheckIcon
                  v-else-if="['sent', 'Success'].includes(message.status)"
                  class="size-4"
                />
                <LucideClock
                  v-else-if="!['failed', 'unknown'].includes(message.status)"
                  class="size-3 text-ink-gray-4"
                />
              </span>
            </Tooltip>
          </div>
        </div>
      </div>
      <!-- a send that did not go out: say why here and let the operator act -->
      <div
        v-if="message._failed"
        class="mt-1 flex flex-wrap items-center gap-x-2 border-t border-outline-gray-1 pt-1 text-xs text-ink-gray-6"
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
        class="mt-1 flex items-center border-t border-outline-gray-1 pt-1 text-xs"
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
        class="mt-1 border-t border-outline-gray-1 pt-1 text-xs text-ink-gray-7"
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
        class="mt-1 flex flex-wrap items-center gap-x-2 border-t border-outline-gray-2 pt-1 text-xs text-ink-gray-6"
      >
        <span v-if="message.native.reason" class="min-w-0 flex-1">{{
          message.native.reason
        }}</span>
        <button
          v-if="message.native.can_retry"
          type="button"
          class="font-semibold text-ink-gray-8 underline"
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
      class="flex items-center justify-center opacity-0 transition-all ease-in group-hover:opacity-100"
    >
      <IconPicker
        v-slot="{ togglePopover }"
        v-model="emoji"
        v-model:reaction="reaction"
        @update:modelValue="() => emit('react', emoji)"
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

<script setup>
import IconPicker from '@/components/IconPicker.vue'
import CheckIcon from '@/components/Icons/CheckIcon.vue'
import DoubleCheckIcon from '@/components/Icons/DoubleCheckIcon.vue'
import DocumentIcon from '@/components/Icons/DocumentIcon.vue'
import ReactIcon from '@/components/Icons/ReactIcon.vue'
import { Button } from '@/components/ui'
import { formatDateTime, formatTimestampFull, sanitizeHTML } from '@/utils'
import { scrollWithin } from '@/utils/scrollWithin'
import { archivosHref } from '@/composables/useArchivos'
import { openOutbox } from '@/composables/outbox'
import { isWhatsappAttachment } from '@/composables/useConversationArchivos'
import { usersStore } from '@/stores/users'
import { Dropdown, Tooltip } from 'frappe-ui'
import { computed, defineAsyncComponent, ref } from 'vue'
import LucideClock from '~icons/lucide/clock'

const MediaReadingChip = defineAsyncComponent(
  () => import('@/components/doco/inbox/MediaReadingChip.vue'),
)

const props = defineProps({
  message: { type: Object, required: true },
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
])

const { getUser } = usersStore()

// Read once per message, not on every render of the thread.
const shortTime = computed(() => formatDateTime(props.message.creation))
const fullTime = computed(() => formatTimestampFull(props.message.creation))
const body = computed(() => formatWhatsAppMessage(props.message.message))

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

// Phase-1 message provenance badge: who/how an outgoing message was sent.
// Automation (which rule) · Bot (which flow) · Human (which teammate typed it).
const provenance = computed(() => {
  const wa = props.message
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
})

// Inbound media is now private; the old heuristic only skipped a bare
// "/files/..." body and would show the raw private URL as the caption.
function isFilePath(message) {
  return message.startsWith('/files/') || message.startsWith('/private/files/')
}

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

const messageOptions = computed(() => {
  const message = props.message
  const options = [
    {
      label: __('Reply'),
      onClick: () =>
        emit('reply', {
          ...message,
          message: formatWhatsAppMessage(message.message),
        }),
    },
  ]
  if (props.archivos && isWhatsappAttachment(message)) {
    options.push(
      {
        label: props.archivosBusy ? __('Saving…') : __('Save to Files'),
        disabled: props.archivosBusy,
        onClick: () => emit('save'),
      },
      {
        label: __('Link to…'),
        disabled: props.archivosBusy,
        onClick: () => emit('link'),
      },
    )
  }
  return options
})

const emoji = ref('')
const reaction = ref(true)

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
</script>
