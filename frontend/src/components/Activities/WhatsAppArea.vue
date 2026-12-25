<!-- eslint-disable vue/no-v-html -->
<template>
  <div>
    <!-- Header + pinned notes float together at the top: one sticky block with
         an opaque bg so the message thread scrolls underneath them. -->
    <div
      v-if="contact?.phone || contact?.name || pinnedNotes.length"
      class="sticky top-0 z-20 pt-2"
    >
      <!-- WhatsApp-style conversation header: avatar + name + phone -->
      <div
        v-if="contact?.phone || contact?.name"
        class="wa-contact-header mb-3 flex items-center gap-3 rounded-6 bg-[var(--chat-chip)] px-3 py-2 text-[var(--chat-ink)] shadow-[var(--chat-edge)]"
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
      <div v-if="pinnedNotes.length" class="wa-pins mb-2 flex flex-col gap-1">
        <div
          v-for="note in pinnedNotes"
          :key="note.name"
          class="flex items-start gap-2 rounded-5 bg-surface-amber-2 px-3 py-1.5"
        >
          <LucideBookmark class="mt-0.5 size-4 shrink-0 text-ink-amber-9" />
          <div
            class="min-w-0 flex-1"
            :class="!unsaved(note) && 'cursor-pointer'"
            @click="!unsaved(note) && emit('openNote', note)"
          >
            <!-- One title row (date at its end) and one line of content keep
                 three pins to about a quarter of the thread on desktop. -->
            <div class="flex items-baseline gap-2">
              <div
                class="min-w-0 flex-1 truncate text-sm font-semibold text-ink-gray-8"
              >
                {{ note.title }}
              </div>
              <!-- a note the composer is saving: the clock until the server has it -->
              <span
                v-if="note._pending"
                class="lucide-clock size-3 shrink-0 self-center text-ink-gray-5"
                role="img"
                :aria-label="__('Guardando…')"
              />
              <div
                v-else-if="!note._failed && (note.modified || note.creation)"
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
            <!-- a note that was not saved: why, and the way on -->
            <div
              v-if="note._failed"
              class="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-ink-gray-7"
              data-testid="save-failed"
            >
              <span class="min-w-0 flex-1 basis-48">
                <span class="font-semibold text-ink-red-7">{{
                  __('Not saved.')
                }}</span>
                {{ note._reason }}
              </span>
              <span class="-mr-1.5 ml-auto flex">
                <Button
                  variant="ghost"
                  size="sm"
                  @click.stop="emit('retry', note)"
                >
                  {{ __('Retry') }}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  @click.stop="emit('edit', note)"
                >
                  {{ __('Edit') }}
                </Button>
              </span>
            </div>
          </div>
          <button
            v-if="!unsaved(note)"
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

    <!-- one section per day, so its pill stays over it while it scrolls -->
    <section v-for="day in days" :key="day.day">
      <div
        v-if="day.day"
        class="pointer-events-none flex justify-center py-2"
        :class="pinnedNotes.length ? '' : 'sticky top-1 z-10'"
      >
        <span class="chat-pill font-medium" data-testid="chat-day">{{
          dayLabel(day.day)
        }}</span>
      </div>
      <WhatsAppBubble
        v-for="{ m, first } in day.items"
        :key="m.name"
        v-memo="[
          m,
          m.name,
          m.status,
          m.reaction,
          m.doco_transcript,
          m.doco_transcript_state,
          m.doco_lectura_estado,
          m.failure_reason,
          m.attach,
          m.content_type,
          m._optimistic,
          m._pending,
          m._failed,
          m._reason,
          m._waiting,
          m._sending,
          m._unsure,
          m.native?.can_retry,
          m.native?.can_cancel,
          first,
          archivosEnabled,
          archivosEnabled && m.attach ? saved[m.attach] || '' : '',
          archivosEnabled && !!m.attach && isBusy(m.attach),
          nativeBusy === m.name,
        ]"
        :message="m"
        :first="first"
        :archivos="archivosEnabled"
        :saved-doc="archivosEnabled && m.attach ? saved[m.attach] || '' : ''"
        :archivos-busy="archivosEnabled && !!m.attach && isBusy(m.attach)"
        :native-busy="nativeBusy === m.name"
        @reply="(r) => (reply = r)"
        @react="(e) => reactOnMessage(m.name, e)"
        @save="saveToArchivos(m)"
        @link="linkToArchivos(m)"
        @native="(action) => nativeAction(m, action)"
        @retry="emit('retry', m)"
        @edit="emit('edit', m)"
        @discard="emit('discard', m)"
        @view="openPicture"
        @menu="openMenu"
      />
    </section>
    <!-- a held message on a phone: its reactions, its actions and who sent it -->
    <ChatMessageSheet
      v-if="menu"
      v-model:open="menuOpen"
      :menu="menu"
      @react="(e) => reactOnMessage(menu.message.name, e)"
    />
    <!-- every photo and video of the thread, a swipe from one to the next -->
    <MediaViewer
      v-if="viewerWanted"
      v-model:open="viewerOpen"
      v-model:index="viewerAt"
      :items="pictures"
      :title="contact?.name || ''"
    />
  </div>
</template>

<script setup>
import WhatsAppBubble from '@/components/Activities/WhatsAppBubble.vue'
import { Button } from '@/components/ui'
import { formatDateTime, formatTimestampFull, sanitizeHTML } from '@/utils'
import { useTelemetry } from '@framework/ui'
import { call, createResource, toast } from 'frappe-ui'
import { ref, computed, watch, defineAsyncComponent } from 'vue'
import { useRoute } from 'vue-router'
import { shellBoot } from '@/composables/muelleShell'
import { chatDays } from '@/utils/chatDays'
import { dayLabel } from '@/salas/when'
import { moduleEnabled } from '@/vendor/muelle-shell/contracts'
import {
  useConversationArchivos,
  whatsappSaveArgs,
  collectFileUrls,
} from '@/composables/useConversationArchivos'
import { isUserId } from '@/utils/whatsappPeer'
import LucideBookmark from '~icons/lucide/bookmark'
import LucideX from '~icons/lucide/x'

const ChatMessageSheet = defineAsyncComponent(
  () => import('@/components/chat/ChatMessageSheet.vue'),
)
const MediaViewer = defineAsyncComponent(
  () => import('@/components/ui/MediaViewer.vue'),
)

const props = defineProps({
  messages: { type: Array, default: () => [] },
  contact: {
    type: Object,
    default: () => ({}),
  },
  pinnedNotes: { type: Array, default: () => [] },
  moreNotes: { type: Number, default: 0 },
})

// retry, edit and discard: a bubble whose send did not go out (composables/threadSends)
const emit = defineEmits([
  'openNote',
  'unpinNote',
  'openNotes',
  'retry',
  'edit',
  'discard',
])

const list = defineModel({ type: Object })

// a note the composer is saving or could not save: no note page to open, nothing to unpin
const unsaved = (note) => !!(note._pending || note._failed)

const days = computed(() => chatDays(props.messages))

const menu = ref(null)
const menuOpen = ref(false)
function openMenu(told) {
  menu.value = told
  menuOpen.value = true
}

const pictures = computed(() =>
  props.messages
    .filter((m) => m.attach && ['image', 'video'].includes(m.content_type))
    .map((m) => ({ key: m.name, url: m.attach, kind: m.content_type })),
)
const viewerWanted = ref(false)
const viewerOpen = ref(false)
const viewerAt = ref(0)
function openPicture(m) {
  viewerAt.value = Math.max(
    0,
    pictures.value.findIndex((p) => p.key === m.name),
  )
  viewerWanted.value = true
  viewerOpen.value = true
}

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
  if (isUserId(p)) return __('Hidden number')
  const d = String(p).replace(/\D/g, '')
  // MX +52 + 10 digits → "+52 669 259 0270"
  if (d.length === 12 && d.startsWith('52')) {
    return `+52 ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}`
  }
  return p.startsWith('+') ? p : `+${d}`
})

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
// Asked again only when the thread's files change: a bubble sent or a status
// ticking over does not.
const savedFiles = computed(() =>
  archivosEnabled.value
    ? collectFileUrls(props.messages.filter((m) => !m._optimistic)).join('\n')
    : '',
)
watch(
  savedFiles,
  (files) => {
    if (files) refreshSaved(() => ({ fileUrls: files.split('\n') }))
  },
  { immediate: true },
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
      if (Array.isArray(list.value?.data)) {
        const idx = list.value.data.findIndex((row) => row.name === name)
        if (idx >= 0) {
          const next = list.value.data.slice()
          next[idx] = { ...next[idx], reaction: emoji }
          list.value.data = next
          return
        }
      }
      list.value?.reload?.()
    },
    onError(error) {
      toast.error(
        error.messages?.[0] || __('Failed to add reaction to the message'),
      )
    },
  })
}

const reply = defineModel('reply', { type: Object, default: () => ({}) })
</script>
