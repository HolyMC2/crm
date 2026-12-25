<!-- eslint-disable vue/no-v-html -->
<!--
  Messenger conversation display (MA-23 / Phase D follow-on). Renders the PSID thread
  returned by doco_marketing.api.inbox.get_communications(channel='messenger'):
  in = left/grey, out = right/blue. Shows message_reactions as an emoji badge
  on the bubble + a CTWA/ad referral chip (which ad/link drove the DM). Attachments
  shown as a link. Mirrors the slot WhatsAppArea occupies.
  Each reply says who sent it (teammate · Bot · Desde Meta · Automático de Meta, see
  utils/messengerOrigin) with its ticks, and the last line says until when Meta lets us answer.
-->
<template>
  <div
    ref="scrollEl"
    class="chat-look chat-paper flex max-h-full flex-col overflow-y-auto px-3 pb-2 sm:px-10"
    :data-channel="isMetaChat ? 'messenger' : 'whatsapp'"
  >
    <p v-if="!messages.length" class="chat-pill m-auto">
      {{ __('Sin mensajes todavía.') }}
    </p>
    <section v-for="day in days" :key="day.day" class="first:mt-auto">
      <div
        v-if="day.day"
        class="pointer-events-none sticky top-1 z-10 flex justify-center py-2"
      >
        <span class="chat-pill font-medium">{{ dayLabel(day.day) }}</span>
      </div>
      <div
        v-for="{ m, first } in day.items"
        :key="m.id"
        class="flex flex-col"
        :class="[
          m.direction === 'out' ? 'items-end' : 'items-start',
          first ? 'mt-2.5' : 'mt-[3px]',
          m.reaction ? 'pb-5' : '',
        ]"
      >
        <!-- attribution: the ad / m.me link / CTWA that drove this conversation -->
        <div
          v-if="m.referral_ref || m.referral_source"
          class="chat-pill mb-1 inline-flex items-center gap-1"
          :title="__('Origen del mensaje (anuncio / enlace)')"
        >
          <span class="lucide-megaphone size-3.5" aria-hidden="true" />
          {{ __('vino de') }} {{ m.referral_ref || m.referral_source
          }}<template v-if="m.referral_source && m.referral_ref"
            >, {{ m.referral_source }}</template
          >
        </div>
        <div
          class="chat-bubble"
          :class="[
            m.direction === 'out' && !solidOut(m)
              ? 'outline-dashed outline-1 -outline-offset-1 outline-[var(--chat-accent)]'
              : '',
            m._optimistic ? 'opacity-60' : '',
          ]"
          :data-out="m.direction === 'out' || undefined"
          :data-first="first || undefined"
        >
          <!-- image attachment inline; other types as a typed link -->
          <a
            v-if="m.attach && m.content_type === 'image'"
            :href="m.attach"
            target="_blank"
            rel="noopener"
            class="block"
          >
            <img
              :src="m.attach"
              class="mb-1 max-h-60 rounded-6"
              :alt="__('imagen')"
            />
          </a>
          <a
            v-else-if="m.attach"
            :href="m.attach"
            target="_blank"
            rel="noopener"
            class="block break-all text-[var(--chat-link)] underline"
          >
            {{ attachLabel(m.content_type) }}
          </a>
          <!-- Archivos: only offered when this is a true WhatsApp Message (its
             `id` resolves there); Webchat/Messenger/Instagram rows are a
             different doctype the save endpoint does not accept (see
             conversation_threads._message/_scope, crm/api). -->
          <div
            v-if="
              archivosEnabled &&
              m.attach &&
              isWhatsappInboxMessage(m, conversation)
            "
          >
            <a
              v-if="saved[m.attach]"
              :href="archivosHref({ document: saved[m.attach] })"
              class="mt-1 inline-flex items-center gap-1 rounded-4 bg-surface-green-1 px-1.5 py-0.5 text-2xs font-medium text-ink-green-9 hover:underline"
            >
              {{ __('In Files') }}
            </a>
            <Dropdown v-else :options="attachmentOptions(m)">
              <button
                type="button"
                class="mt-1 inline-flex items-center gap-1 rounded-4 px-1.5 py-0.5 text-2xs underline opacity-80 hover:opacity-100 disabled:opacity-60"
                :disabled="isBusy(m.attach)"
              >
                {{ isBusy(m.attach) ? __('Saving…') : __('Files…') }}
              </button>
            </Dropdown>
          </div>
          <!-- What doco's reading found in a picture or document (a payment proof opens its check). -->
          <MediaReadingChip
            v-if="m.media_state"
            :message="{ ...m, name: m.id }"
            :doctype="readingDoctype(conversation?.provider)"
          />
          <!-- A customer's voice note in words (doco_marketing voice_notes). -->
          <p
            v-if="m.transcript"
            class="mt-1 whitespace-pre-wrap italic [overflow-wrap:anywhere]"
            data-testid="voice-transcript"
          >
            <span
              class="lucide-mic mr-1 inline-block size-3 align-[-1px]"
              aria-hidden="true"
            />{{ m.transcript }}
          </p>
          <p
            v-else-if="
              m.content_type === 'audio' && m.transcript_state === 'Pendiente'
            "
            class="mt-1 text-2xs italic"
          >
            {{ __('Transcribiendo…') }}
          </p>
          <div class="chat-said">
            <span
              v-if="m.content && !(m.transcript && m.content === 'Audio')"
              class="chat-text [overflow-wrap:anywhere]"
              v-html="
                whatsappHtml(escapeHtml(m.content), {
                  marks: conversation?.provider === 'WhatsApp',
                })
              "
            />
            <LinkProgress
              v-if="chatDeal && m.direction === 'out' && linkIn(m.content)"
              :deal="chatDeal"
              :link="linkIn(m.content)"
            />
            <span class="chat-meta">
              <span
                v-if="originOf(m)"
                :title="originOf(m).title"
                data-testid="messenger-origin"
                >{{ originOf(m).text }}</span
              >
              <span>{{ formatClock(m.timestamp) }}</span>
              <span
                v-if="statusTick(m)"
                :title="statusTick(m).title"
                :class="
                  statusTick(m).read && 'font-bold text-[var(--chat-read)]'
                "
                data-testid="messenger-tick"
                >{{ statusTick(m).text }}</span
              >
            </span>
          </div>
          <!-- message_reaction: the emoji the customer tapped on this message -->
          <span
            v-if="m.reaction"
            class="absolute -bottom-4 flex h-6 min-w-8 items-center justify-center rounded-full bg-[var(--chat-chip)] px-1.5 text-sm shadow-[0_0_0_2px_var(--chat-bg)]"
            :class="m.direction === 'out' ? 'right-2' : 'left-2'"
          >
            {{ m.reaction }}
          </span>
        </div>
      </div>
    </section>
    <!-- Meta's reply window: free replies 24 h after the customer's last message,
         then only with the «Agente humano» tag up to 7 days. -->
    <div
      v-if="notice"
      class="mx-auto mt-1 max-w-[92%] rounded-6 px-2.5 py-1 text-center text-[0.6875rem] leading-snug"
      :class="ORIGIN_CHIP_CLASS[notice.tone]"
      data-testid="messenger-window"
    >
      {{ notice.text }}
    </div>
  </div>
</template>

<script setup>
import {
  ref,
  watch,
  inject,
  nextTick,
  computed,
  onBeforeUnmount,
  defineAsyncComponent,
} from 'vue'
import LinkProgress from '@/components/chat/LinkProgress.vue'
import { CHAT_DEAL, linkIn } from '@/components/chat/linkProgress'
import { Dropdown, call } from 'frappe-ui'
import {
  ORIGIN_CHIP_CLASS,
  originLabel,
  replyWindow,
  statusTick,
  windowNotice,
} from '@/utils/messengerOrigin'
import { archivosHref } from '@/composables/useArchivos'
import { shellBoot } from '@/composables/muelleShell'
import { moduleEnabled } from '@/vendor/muelle-shell/contracts'
import {
  useConversationArchivos,
  whatsappSaveArgs,
  isWhatsappInboxMessage,
  collectFileUrls,
} from '@/composables/useConversationArchivos'
import { formatClock } from '@/utils'
import { byDirection, chatDays } from '@/utils/chatDays'
import { whatsappHtml } from '@/utils/whatsappText'
import { dayLabel } from '@/salas/when'
import '@/components/chat/chat.css'

const MediaReadingChip = defineAsyncComponent(
  () => import('@/components/doco/inbox/MediaReadingChip.vue'),
)

const props = defineProps({
  messages: { type: Array, default: () => [] },
  // The conversation this history belongs to ({ provider, ... } from
  // crm.api.conversation_threads). Optional: without it the Files actions
  // stay hidden, since only a WhatsApp conversation's message id is a
  // WhatsApp Message name the save endpoint accepts. ConversationWorkspace.vue
  // passes it as `:conversation="state.conversation"`.
  conversation: { type: Object, default: null },
  // The «until when can we answer» line. Off where the composer already says it
  // (MessengerBox in the deal view).
  window: { type: Boolean, default: true },
})

const scrollEl = ref(null)
const givenDeal = inject(CHAT_DEAL, null)
const chatDeal = computed(
  () =>
    givenDeal?.value ||
    (props.conversation?.reference_doctype === 'CRM Deal' &&
      props.conversation.reference_name) ||
    '',
)

// Only Meta chats get labels and the window line: Conversaciones also renders
// WhatsApp and Webchat histories here.
const isMetaChat = computed(() =>
  props.conversation
    ? ['Messenger', 'Instagram'].includes(props.conversation.provider)
    : props.messages.every((m) => !m.channel || m.channel === 'messenger'),
)

// Conversaciones' history (crm) carries no sender: ask doco_marketing for the
// outgoing rows on screen. Labels are a nicety, so a failed call leaves them off.
const origins = ref({})
watch(
  () => [props.messages, props.conversation?.provider],
  async () => {
    if (!props.conversation || !isMetaChat.value) return
    const names = props.messages
      .filter(
        (m) =>
          m.direction === 'out' &&
          m.id &&
          m.sent_via === undefined &&
          !(m.id in origins.value),
      )
      .map((m) => m.id)
    if (!names.length) return
    try {
      const found = await call(
        'doco_marketing.api.inbox.get_messenger_origins',
        {
          names,
        },
      )
      origins.value = { ...origins.value, ...(found || {}) }
    } catch {
      // the bubbles still render, just without who sent them
    }
  },
  { immediate: true },
)

function originOf(m) {
  if (!isMetaChat.value) return null
  return originLabel(
    m.sent_via === undefined ? { ...m, ...origins.value[m.id] } : m,
  )
}

// Meta's automatic replies are drawn outlined, not as our solid blue bubble.
function solidOut(m) {
  return m.direction === 'out' && !originOf(m)?.auto
}

const now = ref(Date.now())
const ticker = setInterval(() => (now.value = Date.now()), 60 * 1000)
onBeforeUnmount(() => clearInterval(ticker))
const notice = computed(() =>
  props.window && isMetaChat.value
    ? windowNotice(replyWindow(props.messages, now.value), now.value)
    : null,
)

// «Guardar en Archivos» / «Vincular a…», gated the same way the rest of
// the shell reads the Archivos module flag.
const archivosEnabled = computed(() =>
  moduleEnabled(shellBoot.value, 'archivos'),
)
const { saved, isBusy, refreshSaved, save, linkTo } = useConversationArchivos()
watch(
  () => [props.messages, props.conversation],
  () => {
    if (archivosEnabled.value)
      refreshSaved(() => ({
        fileUrls: collectFileUrls(props.messages, (m) =>
          isWhatsappInboxMessage(m, props.conversation),
        ),
      }))
  },
  { immediate: true },
)
function attachmentOptions(m) {
  return [
    {
      label: __('Save to Files'),
      onClick: () =>
        save(m.attach, whatsappSaveArgs({ name: m.id, attach: m.attach })),
    },
    {
      label: __('Link to…'),
      onClick: () =>
        linkTo(m.attach, whatsappSaveArgs({ name: m.id, attach: m.attach }), {
          target:
            props.conversation?.reference_doctype &&
            props.conversation?.reference_name
              ? {
                  doctype: props.conversation.reference_doctype,
                  name: props.conversation.reference_name,
                }
              : null,
          returnLabel: __('Conversation'),
        }),
    },
  ]
}

// The message doctype doco's reading names a file by (its proof or proposal).
const READING_DOCTYPES = {
  WhatsApp: 'WhatsApp Message',
  Webchat: 'CRM Webchat Message',
}
function readingDoctype(provider) {
  return READING_DOCTYPES[provider] || 'Messenger Message'
}

function attachLabel(ct) {
  return ct === 'video'
    ? '📹 ' + __('Ver video')
    : ct === 'audio'
      ? '🎵 ' + __('Escuchar audio')
      : '📎 ' + __('Ver adjunto')
}

const days = computed(() => chatDays(props.messages, byDirection))

// These channels' words are kept as they were typed, so a «<» is a «<».
const escapeHtml = (text) =>
  String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

// Stick to the newest message ONLY when the user is already near the bottom (#21).
// Measured BEFORE the DOM updates (watch flushes pre-render), so an incoming message
// while you've scrolled up to read history no longer yanks you down. Your own send
// happens at the bottom → still auto-scrolls.
watch(
  () => props.messages.length,
  () => {
    const el = scrollEl.value
    const near = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120
    // Our own just-sent (optimistic) bubble always scrolls into view, even if the user
    // had scrolled up — you should see the message you just sent.
    const last = props.messages[props.messages.length - 1]
    const ownSend = !!last?._optimistic
    nextTick(() => {
      if ((near || ownSend) && scrollEl.value)
        scrollEl.value.scrollTop = scrollEl.value.scrollHeight
    })
  },
  { immediate: true },
)
</script>
