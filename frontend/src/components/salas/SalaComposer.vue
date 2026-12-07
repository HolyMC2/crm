<template>
  <!-- The room's composer, the assistant's card on the room: the files waiting
       to go (AssistantAttachment), «@» coworkers above the text so the phone
       keyboard never covers them, the text, then «+» and the mic (doco's voice
       turns a held note into text) on the left and send on the right. Files
       also come by paste and by dropping them on the room. When the room has
       people from outside or a customer, «Para» chips over the text send the
       message to them too: it waits in Por aprobar (text only) unless the
       person is a worker reached without review. -->
  <form
    ref="form"
    class="px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1"
    data-testid="sala-composer"
    @submit.prevent="submit"
  >
    <p
      v-if="disabledReason"
      class="rounded-7 bg-surface-gray-2 px-4 py-3 text-sm text-ink-gray-8"
      data-testid="sala-composer-off"
    >
      {{ disabledReason }}
    </p>
    <div
      v-else
      class="relative rounded-8 border border-outline-gray-2 bg-surface-base shadow-sm focus-within:border-outline-gray-3"
    >
      <div
        v-if="dragging"
        class="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-8 border-2 border-dashed border-outline-gray-4 bg-surface-base text-base font-medium text-ink-gray-9"
      >
        <span class="lucide-paperclip size-5" aria-hidden="true" />
        Suelta los archivos para adjuntarlos
      </div>
      <AssistantAttachment
        v-if="files.length === 1"
        :file="files[0]"
        @remove="remove(files[0])"
      />
      <div
        v-else-if="files.length"
        class="flex gap-3 overflow-x-auto px-3 pt-3 [scrollbar-width:none]"
      >
        <AssistantAttachment
          v-for="file in files"
          :key="file.id"
          :file="file"
          compact
          @remove="remove(file)"
        />
      </div>
      <div
        v-if="targets.length"
        class="flex gap-2 overflow-x-auto px-3 pt-3 [scrollbar-width:none]"
        role="group"
        aria-label="Para quién más"
        data-testid="sala-para"
      >
        <span class="flex-none self-center text-sm text-ink-gray-8">Para</span>
        <button
          v-for="target in targets"
          :key="target.key"
          type="button"
          :class="[chipClass(para.includes(target.key)), 'flex-none']"
          :aria-pressed="String(para.includes(target.key))"
          :data-para="target.key"
          @click="togglePara(target.key)"
        >
          {{ target.label }}
        </button>
      </div>
      <p
        v-if="paraNote"
        class="px-4 pt-2 text-sm text-ink-gray-8"
        data-testid="sala-para-note"
      >
        {{ paraNote }}
      </p>
      <ul
        v-if="suggest.open"
        id="sala-mentions"
        role="listbox"
        aria-label="Compañeros en la sala"
        class="max-h-56 overflow-y-auto border-b border-outline-gray-1 py-1"
        data-testid="sala-mentions"
      >
        <li
          v-for="(person, index) in suggest.items"
          :id="`sala-mention-${index}`"
          :key="person.user"
          role="option"
          :aria-selected="index === suggest.active"
          class="flex min-h-11 cursor-pointer items-center gap-2 px-4 py-1 text-sm"
          :class="
            index === suggest.active
              ? 'bg-surface-gray-3 text-ink-gray-9'
              : 'text-ink-gray-8 hover:bg-surface-gray-2'
          "
          :data-mention="person.name"
          @mousedown.prevent="pick(index)"
        >
          <span class="min-w-0 truncate font-medium">{{ person.name }}</span>
        </li>
      </ul>
      <label class="sr-only" :for="inputId">Mensaje</label>
      <textarea
        :id="inputId"
        ref="input"
        v-model="draft"
        rows="1"
        class="max-h-32 min-h-11 w-full resize-none border-0 bg-transparent px-4 pb-1 pt-3 text-base text-ink-gray-9 placeholder:text-ink-gray-5 focus:ring-0"
        placeholder="Escribe a la sala…"
        enterkeyhint="send"
        role="combobox"
        aria-autocomplete="list"
        aria-controls="sala-mentions"
        :aria-expanded="suggest.open"
        :aria-activedescendant="
          suggest.open ? `sala-mention-${suggest.active}` : undefined
        "
        data-testid="sala-input"
        @keydown="onKey"
        @input="onInput"
        @click="onCaret"
        @blur="closeSuggest"
      />
      <div class="flex items-center gap-1 px-2 pb-2">
        <button
          type="button"
          class="flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2"
          aria-label="Adjuntar fotos o archivos"
          title="Adjuntar fotos o archivos"
          data-testid="sala-attach"
          @click="picker?.click()"
        >
          <span class="lucide-plus size-5" aria-hidden="true" />
        </button>
        <input
          ref="picker"
          type="file"
          class="sr-only"
          tabindex="-1"
          aria-hidden="true"
          multiple
          :accept="ACCEPT"
          data-testid="sala-file-input"
          @change="picked"
        />
        <AssistantMic @text="heard" @error="(text) => toast.error(text)" />
        <span class="flex-1" />
        <button
          type="submit"
          class="flex size-11 flex-none items-center justify-center rounded-full bg-surface-gray-10 text-ink-base disabled:bg-surface-gray-3 disabled:text-ink-gray-5"
          :disabled="!ready || sending"
          aria-label="Enviar"
          data-testid="sala-send"
        >
          <span
            :class="[
              sending
                ? 'lucide-loader-circle animate-spin motion-reduce:animate-none'
                : 'lucide-arrow-up',
              'size-5',
            ]"
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
  </form>
</template>
<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  useId,
  watch,
} from 'vue'
import { toast } from 'frappe-ui'
import AssistantAttachment from '@/components/assistant/AssistantAttachment.vue'
import AssistantMic from '@/components/assistant/AssistantMic.vue'
import {
  draggingFiles,
  fileKind,
  pastedFiles,
} from '@/components/assistant/assistantFiles'
import { prepareImage } from '@/components/ui/imageFiles'
import { chipClass } from '@/components/ui'
import { salasApi, uploadToRoom } from '@/salas/api'
import {
  insertMention,
  keptMentions,
  matchMembers,
  mentionQuery,
} from '@/salas/text'
import { errorText } from '@/utils/errorText'

const props = defineProps({
  room: { type: String, required: true },
  /** The room's people ({ user, name, me }), for «@». */
  members: { type: Array, default: () => [] },
  /** Why nothing can be written here now (an archived room), or ''. */
  disabledReason: { type: String, default: '' },
  /** The room's people from outside ({ member, name, reviewed }). */
  outside: { type: Array, default: () => [] },
  /** The record's customer conversation ({ can_send }), or null. */
  customer: { type: Object, default: null },
})
const emit = defineEmits(['sent'])

const FILES_MAX = 10
const ACCEPT =
  'image/*,video/*,audio/*,application/pdf,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt'
const inputId = useId()
const input = ref(null)
const picker = ref(null)
const form = ref(null)
const draft = ref('')
const files = ref([])
const chosen = ref([]) // people picked with «@» ({ user, name })
const sending = ref(false)
const suggest = reactive({ open: false, items: [], active: 0, start: 0 })

// «Para»: the customer first, then the room's people from outside.
const CUSTOMER = 'cliente'
const para = ref([])
const targets = computed(() => [
  ...(props.customer?.can_send
    ? [{ key: CUSTOMER, label: 'Cliente', reviewed: true }]
    : []),
  ...props.outside.map((p) => ({
    key: p.member,
    label: p.name,
    reviewed: p.reviewed !== false,
  })),
])
function togglePara(key) {
  para.value = para.value.includes(key)
    ? para.value.filter((k) => k !== key)
    : [...para.value, key]
}
const paraNote = computed(() => {
  if (!para.value.length) return ''
  if (files.value.length)
    return 'A quien está fuera solo le llega el texto: manda los archivos aparte.'
  const going = targets.value.filter((t) => para.value.includes(t.key))
  return going.some((t) => t.reviewed)
    ? 'Sale cuando un encargado lo aprueba en Por aprobar.'
    : ''
})

const ready = computed(() => {
  if (para.value.length)
    return Boolean(draft.value.trim()) && files.value.length === 0
  return Boolean(draft.value.trim()) || files.value.length > 0
})

let seq = 0
function wrap(file) {
  const kind = fileKind(file)
  return {
    id: `f${++seq}`,
    file,
    name: file.name,
    size: file.size,
    type: file.type,
    kind,
    previewUrl: kind === 'image' ? URL.createObjectURL(file) : '',
  }
}

function addFiles(list) {
  const room = FILES_MAX - files.value.length
  if (list.length > room)
    toast.error(`Un mensaje lleva hasta ${FILES_MAX} archivos.`)
  files.value = [...files.value, ...list.slice(0, Math.max(0, room)).map(wrap)]
}

function remove(file) {
  if (file.previewUrl) URL.revokeObjectURL(file.previewUrl)
  files.value = files.value.filter((f) => f.id !== file.id)
}

function picked(event) {
  const list = Array.from(event.target.files || [])
  event.target.value = ''
  if (list.length) addFiles(list)
}

// ── «@» coworkers ───────────────────────────────────────────────────────────

function onCaret() {
  const el = input.value
  if (!el) return
  const found = mentionQuery(el.value, el.selectionStart ?? el.value.length)
  if (!found) return closeSuggest()
  const items = matchMembers(props.members, found.query)
  suggest.open = items.length > 0
  suggest.items = items
  suggest.start = found.start
  if (suggest.active >= items.length) suggest.active = 0
}

function closeSuggest() {
  suggest.open = false
  suggest.active = 0
}

function pick(index) {
  const person = suggest.items[index]
  const el = input.value
  if (!person || !el) return
  const out = insertMention(
    draft.value,
    suggest.start,
    el.selectionStart ?? draft.value.length,
    person.name,
  )
  draft.value = out.text
  if (!chosen.value.some((p) => p.user === person.user))
    chosen.value = [...chosen.value, { user: person.user, name: person.name }]
  closeSuggest()
  nextTick(() => {
    el.focus()
    el.setSelectionRange?.(out.caret, out.caret)
    grow()
  })
}

function onKey(event) {
  if (suggest.open) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const n = suggest.items.length
      suggest.active =
        (suggest.active + (event.key === 'ArrowDown' ? 1 : n - 1)) % n
      return
    }
    if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
      event.preventDefault()
      return pick(suggest.active)
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      return closeSuggest()
    }
  }
  // Enter sends from a keyboard; a phone's Enter is a new line.
  const fine = globalThis.matchMedia?.('(pointer: fine)').matches
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && fine) {
    event.preventDefault()
    submit()
  }
}

function onInput() {
  grow()
  onCaret()
}

function grow() {
  const el = input.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 128)}px`
}

function heard(text) {
  draft.value = [draft.value.trim(), text].filter(Boolean).join(' ')
  nextTick(grow)
}

// ── sending ─────────────────────────────────────────────────────────────────

async function submit() {
  if (!ready.value || sending.value || props.disabledReason) return
  sending.value = true
  closeSuggest()
  const clientId =
    globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`
  try {
    const names = []
    for (const item of files.value) {
      if (!item.uploaded) {
        const file = await prepareImage(item.file)
        item.uploaded = await uploadToRoom(props.room, file)
      }
      names.push(item.uploaded.name)
    }
    const message = await salasApi('post', {
      room: props.room,
      body: draft.value,
      files: JSON.stringify(names),
      mentions: JSON.stringify(
        keptMentions(draft.value, chosen.value).map((p) => p.user),
      ),
      client_id: clientId,
      ...(para.value.length
        ? {
            outside: JSON.stringify(
              para.value.filter((key) => key !== CUSTOMER),
            ),
            to_customer: para.value.includes(CUSTOMER) ? 1 : 0,
          }
        : {}),
    })
    para.value = []
    for (const item of files.value)
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
    draft.value = ''
    files.value = []
    chosen.value = []
    nextTick(grow)
    emit('sent', message)
  } catch (error) {
    toast.error(
      errorText(error, 'No se mandó. Revisa tu conexión e inténtalo de nuevo.'),
    )
  } finally {
    sending.value = false
  }
}

// ── paste and drop on the room ──────────────────────────────────────────────

function onPaste(event) {
  const list = pastedFiles(event.clipboardData)
  if (!list.length) return
  event.preventDefault()
  addFiles(list)
}

const dragging = ref(false)
let depth = 0
function onDragEnter(event) {
  if (!draggingFiles(event.dataTransfer)) return
  event.preventDefault()
  depth += 1
  dragging.value = true
}
function onDragOver(event) {
  if (draggingFiles(event.dataTransfer)) event.preventDefault()
}
function onDragLeave(event) {
  if (!draggingFiles(event.dataTransfer)) return
  depth = Math.max(0, depth - 1)
  if (!depth) dragging.value = false
}
function onDrop(event) {
  if (!draggingFiles(event.dataTransfer)) return
  event.preventDefault()
  depth = 0
  dragging.value = false
  addFiles(Array.from(event.dataTransfer.files || []))
}

const EVENTS = {
  paste: onPaste,
  dragenter: onDragEnter,
  dragover: onDragOver,
  dragleave: onDragLeave,
  drop: onDrop,
}
let layer = null
onMounted(() => {
  layer = form.value?.closest('[data-sala-room]') || form.value
  for (const [name, fn] of Object.entries(EVENTS))
    layer?.addEventListener(name, fn)
})
onBeforeUnmount(() => {
  for (const [name, fn] of Object.entries(EVENTS))
    layer?.removeEventListener(name, fn)
  for (const item of files.value)
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
})

// A new room starts with an empty composer.
watch(
  () => props.room,
  () => {
    draft.value = ''
    files.value = []
    chosen.value = []
    para.value = []
  },
)
// Someone taken out of the room is no longer a «Para».
watch(targets, (list) => {
  const keys = new Set(list.map((t) => t.key))
  para.value = para.value.filter((key) => keys.has(key))
})
defineExpose({ focus: () => input.value?.focus() })
</script>
