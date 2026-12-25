<template>
  <!-- Actividad y comentarios of any record (Shell SPEC §6 DD5/DD7): who is on
       it, its tags and shares as chips that also change them, a comment box,
       «Enviar por correo», and one timeline of events, comments and emails
       with a filter. Works on any readable doctype through crm.api.documentos;
       pages mount it lazily. A comment, an assignee, a tag or a share shows
       at the tap, marked until the server answers; a refusal takes it back
       with the reason (a comment's words return to the box). -->
  <section
    class="flex flex-col gap-3"
    aria-labelledby="doc-record-activity"
    data-testid="record-activity"
  >
    <h2
      id="doc-record-activity"
      class="px-4 text-base font-semibold text-ink-gray-9"
    >
      Actividad y comentarios
    </h2>

    <!-- Who, tags, shares: each chip shows the state and opens its sheet. -->
    <div
      class="-my-1 flex gap-1.5 overflow-x-auto px-4 py-1 [scrollbar-width:none]"
      data-testid="record-activity-chips"
    >
      <button
        type="button"
        :class="chipClass(assigned.length > 0)"
        data-testid="record-activity-assign"
        @click="openSheet('assign')"
      >
        <span
          :class="
            assignOps.size
              ? 'lucide-loader-circle animate-spin'
              : 'lucide-user-plus'
          "
          class="size-4"
          aria-hidden="true"
        />
        {{ assignedLabel }}
      </button>
      <button
        v-for="tag in tags"
        :key="tag"
        type="button"
        :class="chipClass(true)"
        :aria-label="`Etiqueta ${tag}: cambiar etiquetas`"
        @click="openSheet('tag')"
      >
        <span
          :class="
            tagOps.has(tag.toLowerCase())
              ? 'lucide-loader-circle animate-spin'
              : 'lucide-tag'
          "
          class="size-4"
          aria-hidden="true"
        />
        {{ tag }}
      </button>
      <button
        type="button"
        :class="chipClass(false)"
        data-testid="record-activity-tag"
        @click="openSheet('tag')"
      >
        <span
          :class="tags.length ? 'lucide-plus' : 'lucide-tag'"
          class="size-4"
          aria-hidden="true"
        />
        {{ tags.length ? 'Etiqueta' : 'Etiquetar' }}
      </button>
      <button
        type="button"
        :class="chipClass(sharedPeople.length > 0)"
        data-testid="record-activity-share"
        @click="openSheet('share')"
      >
        <span
          :class="
            shareOps.size ? 'lucide-loader-circle animate-spin' : 'lucide-users'
          "
          class="size-4"
          aria-hidden="true"
        />
        {{ sharedLabel }}
      </button>
    </div>
    <p
      v-if="chipError && !sheet"
      role="alert"
      class="px-4 text-base text-ink-red-7"
      data-testid="record-activity-chip-error"
    >
      {{ chipError }}
    </p>

    <!-- The comment box: always open, one tap to write (Enter adds a line,
         Ctrl/⌘+Enter sends). When `camera` is on, camera and clip sit beside
         the box so photos and files go straight into Actividad. -->
    <form class="flex items-end gap-1.5 px-4" @submit.prevent="send">
      <label class="sr-only" for="doc-record-comment">Comentario</label>
      <textarea
        id="doc-record-comment"
        ref="field"
        v-model="text"
        rows="1"
        maxlength="4000"
        enterkeyhint="enter"
        class="max-h-40 min-h-11 min-w-0 flex-1 resize-none rounded-[22px] border border-outline-gray-2 bg-surface-base px-4 py-2.5 text-base leading-snug text-ink-gray-9 placeholder:text-ink-gray-5"
        placeholder="Comenta a tu equipo…"
        data-testid="record-activity-text"
        @input="grow"
        @keydown.enter.ctrl.prevent="send"
        @keydown.enter.meta.prevent="send"
      />
      <button
        v-if="camera && canAttach"
        type="button"
        class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-8"
        aria-label="Tomar foto"
        title="Tomar foto"
        data-testid="record-activity-camera"
        @click="emit('camera')"
      >
        <span class="lucide-camera size-5" aria-hidden="true" />
      </button>
      <button
        v-if="camera && canAttach"
        type="button"
        class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-8"
        aria-label="Adjuntar"
        title="Adjuntar"
        data-testid="record-activity-attach"
        @click="emit('attach')"
      >
        <span class="lucide-paperclip size-5" aria-hidden="true" />
      </button>
      <button
        type="submit"
        class="press flex size-11 flex-none items-center justify-center rounded-full bg-surface-gray-10 text-ink-base disabled:opacity-40"
        :disabled="!text.trim()"
        aria-label="Comentar"
        data-testid="record-activity-send"
      >
        <span class="lucide-send size-5" aria-hidden="true" />
      </button>
    </form>
    <p v-if="error" role="alert" class="px-4 text-base text-ink-red-7">
      {{ error }}
    </p>
    <div v-if="canEmail" class="-mt-1 px-4">
      <button
        type="button"
        :class="BTN.text"
        class="-ml-4"
        data-testid="record-activity-email"
        @click="openSheet('correo')"
      >
        <span class="lucide-mail size-5" aria-hidden="true" />
        Enviar por correo
      </button>
    </div>

    <div class="px-4">
      <ChipGroup
        v-model="filter"
        :options="filterOptions"
        clear-value="all"
        testid="record-activity-filter"
      />
    </div>
    <p v-if="loading && !current" class="px-4 text-base text-ink-gray-6">
      Cargando la actividad…
    </p>
    <p
      v-else-if="loadError && !current"
      role="alert"
      class="px-4 text-base text-ink-gray-6"
    >
      {{ loadError }}
      <button
        type="button"
        class="min-h-11 text-base-medium text-ink-gray-8 underline"
        @click="load"
      >
        Reintentar
      </button>
    </p>
    <Actividad
      v-if="current || extraFiles.length || uploading.length"
      :activity="current"
      :noun="noun"
      :currency="currency"
      :heading="false"
      :events-hidden="!current"
      :files="files"
      :can-attach="canAttach"
      :composer-attach="camera && canAttach"
      :extra-files="mergedExtraFiles"
      :uploading="uploading"
      :viewer-title="title"
      :filter="filter"
      :emails="emails"
      @attach="emit('attach')"
      @retry-upload="emit('retry-upload', $event)"
      @drop-upload="emit('drop-upload', $event)"
    />

    <AssignSheet
      v-if="sheet === 'assign'"
      :open="true"
      :doctype="doctype"
      :name="name"
      :subtitle="title"
      :assigned="assigned"
      :save="assignAtTap"
      :pending="[...assignOps.keys()]"
      :refusal="chipError"
      @update:open="closeSheet"
    />
    <TagSheet
      v-if="sheet === 'tag'"
      :open="true"
      :doctype="doctype"
      :name="name"
      :subtitle="title"
      :tags="tags"
      :can="!!can.tag"
      :save="tagAtTap"
      :pending="[...tagOps.keys()]"
      :refusal="chipError"
      @update:open="closeSheet"
    />
    <ShareSheet
      v-if="sheet === 'share'"
      :open="true"
      :doctype="doctype"
      :name="name"
      :title="title"
      :shared="shared"
      :can="!!can.share"
      :save="shareAtTap"
      :pending="[...shareOps.keys()]"
      :refusal="chipError"
      @update:open="closeSheet"
    />
    <CorreoSheet
      v-if="correoMounted"
      v-model:open="correoOpen"
      :doctype="doctype"
      :name="name"
      :title="title"
      :curate="curate"
      @sent="loadEmails"
    />
  </section>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import ChipGroup from '@/components/ui/ChipGroup.vue'
import { chipClass } from '@/components/ui/chipClass'
import Actividad from '@/components/documentos/Actividad.vue'
import { docApi, errorText } from '@/documentos/api'
import { BTN } from '@/documentos/tools'
import { FILTERS, emailEvents, filterCounts } from '@/documentos/actividad'
import { isStandIn } from '@/documentos/enCamino'
import { sendKept } from '@/documentos/escrituras'
import { newRequestId, useTapWrites } from '@/composables/useTapWrites'
import { shellBoot } from '@/composables/muelleShell'
import { hilo, senderName } from '@/components/correo/correo'
import { tenantCurrency } from '@/utils/tenantFormat'

const AssignSheet = defineAsyncComponent(
  () => import('@/components/documentos/AssignSheet.vue'),
)
const TagSheet = defineAsyncComponent(
  () => import('@/components/documentos/TagSheet.vue'),
)
const ShareSheet = defineAsyncComponent(
  () => import('@/components/documentos/ShareSheet.vue'),
)
const CorreoSheet = defineAsyncComponent(
  () => import('@/components/correo/CorreoSheet.vue'),
)

const props = defineProps({
  doctype: { type: String, required: true },
  name: { type: String, required: true },
  // The record's Actividad when the page already has it (the record bundle);
  // without it the block asks crm.api.documentos.timeline itself.
  activity: { type: Object, default: null },
  // «la factura», «el producto»: the record in a sentence.
  noun: { type: String, default: 'el documento' },
  currency: { type: String, default: tenantCurrency },
  // The record's title for the sheets («Cliente prueba», «Pedido 0012»).
  title: { type: String, default: '' },
  // Show «Archivos» (off where the page lists files itself).
  files: { type: Boolean, default: true },
  canAttach: { type: Boolean, default: false },
  // Put camera and clip icons in the composer (runs the parent's upload flow).
  camera: { type: Boolean, default: false },
  // Files the parent already has (or just uploaded) before the timeline answers.
  extraFiles: { type: Array, default: () => [] },
  // Uploads in flight or refused, shown as optimistic tiles until filed.
  uploading: { type: Array, default: () => [] },
  // The profile's print-format curation for «Enviar por correo».
  curate: { type: Object, default: null },
})
const emit = defineEmits([
  'changed',
  'attach',
  'camera',
  'retry-upload',
  'drop-upload',
])

const own = ref(props.activity)
const loading = ref(false)
const loadError = ref('')
const correos = ref([])
const canSendEmail = ref(false)
const filter = ref('all')
const text = ref('')
const error = ref('')
const chipError = ref('')
const field = ref(null)
const sheet = ref('')
const correoOpen = ref(false)
const correoMounted = ref(false)

// What was tapped and is still on its way, over the server's Actividad: new
// comments first, and per person or tag whether it is being added or taken off.
const writes = useTapWrites()
const pendingComments = ref([])
const localAttachments = ref([])
const assignOps = reactive(new Map())
const tagOps = reactive(new Map())
const shareOps = reactive(new Map())

const mergedExtraFiles = computed(() => {
  const out = [...props.extraFiles]
  const seen = new Set(out.map((f) => f.name || f.file_url))
  for (const file of localAttachments.value) {
    const key = file.name || file.file_url
    if (!seen.has(key)) {
      seen.add(key)
      out.push(file)
    }
  }
  return out
})

function overlay(list, ops, keyOf) {
  const out = list.filter((x) => ops.get(keyOf(x))?.add !== false)
  for (const [key, op] of ops)
    if (op.add && !out.some((x) => keyOf(x) === key)) out.push(op.entry)
  return out
}
const current = computed(() => {
  const base = own.value
  if (!base) return base
  return {
    ...base,
    events: [...pendingComments.value, ...(base.events || [])],
    assigned: overlay(base.assigned || [], assignOps, (a) => a.user),
    tags: overlay(base.tags || [], tagOps, (t) => t.toLowerCase()),
    shared: overlay(base.shared || [], shareOps, (s) => s.user),
  }
})
const assigned = computed(() => current.value?.assigned || [])
const tags = computed(() => current.value?.tags || [])
const shared = computed(() => current.value?.shared || [])
const sharedPeople = computed(() => shared.value.filter((s) => !s.everyone))
const can = computed(() => current.value?.can || {})
const canEmail = computed(() => canSendEmail.value || !!can.value.email)
const emails = computed(() => emailEvents(correos.value, senderName))
const counts = computed(() =>
  filterCounts([...(current.value?.events || []), ...emails.value]),
)
const filterOptions = computed(() =>
  FILTERS.filter(
    (f) => f.value !== 'email' || counts.value.email || canEmail.value,
  ).map((f) => ({ ...f, count: counts.value[f.value] })),
)

const assignedLabel = computed(() => {
  const names = assigned.value.map((a) => a.name)
  if (!names.length) return 'Asignar'
  return names.length > 2
    ? `${names.slice(0, 2).join(', ')} +${names.length - 2}`
    : names.join(', ')
})
const sharedLabel = computed(() => {
  if (shared.value.some((s) => s.everyone)) return 'Compartido con todos'
  const n = sharedPeople.value.length
  if (!n) return 'Compartir'
  return n === 1
    ? `Compartido con ${sharedPeople.value[0].name}`
    : `Compartido con ${n}`
})

watch(
  () => props.activity,
  (value) => {
    if (value) own.value = value
  },
)

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    setActivity(
      await docApi('timeline', { doctype: props.doctype, name: props.name }),
    )
  } catch (e) {
    loadError.value = errorText(e)
  } finally {
    loading.value = false
  }
}

async function loadEmails() {
  try {
    const out = await hilo(props.doctype, props.name)
    correos.value = out?.correos || []
    canSendEmail.value = Boolean(out?.puede_enviar)
  } catch {
    // No mail for this worker here: the block shows the rest.
    correos.value = []
  }
}

watch(
  () => [props.doctype, props.name],
  () => {
    filter.value = 'all'
    pendingComments.value = []
    localAttachments.value = []
    for (const ops of [assignOps, tagOps, shareOps]) ops.clear()
    chipError.value = ''
    if (!props.activity) {
      own.value = null
      load()
    }
    // A new document still saving has no mail yet.
    if (!isStandIn(props.name)) loadEmails()
  },
  { immediate: true },
)

function setActivity(value) {
  if (!value) return
  own.value = value
  emit('changed', value)
}

function grow() {
  const el = field.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

const target = () => ({ doctype: props.doctype, name: props.name })
const me = () => shellBoot.value?.user?.full_name || ''
// A refusal after the worker left the record names it and opens it again
// where the tap was.
const router = useRouter()
let left = false
onBeforeUnmount(() => {
  left = true
})
const showing = (t) =>
  !left && props.doctype === t.doctype && props.name === t.name
const tappedAt = () => ({
  where: router?.currentRoute.value.fullPath || '',
  label: props.title || props.name,
})
function refusedAway({ where, label }, e) {
  toast.error(`${label}: ${errorText(e)}`, {
    ...(where && {
      action: { label: 'Abrir', onClick: () => router.push(where) },
    }),
  })
}

function send() {
  const typed = text.value
  if (!typed.trim()) return
  const t = target()
  const origin = tappedAt()
  const rid = newRequestId()
  const event = {
    id: rid,
    kind: 'comment',
    at: new Date().toISOString(),
    who: me(),
    text: typed.trim(),
    pending: 'Enviando…',
  }
  pendingComments.value = [event, ...pendingComments.value]
  text.value = ''
  error.value = ''
  filter.value = filter.value === 'comment' ? 'comment' : 'all'
  nextTick(grow)
  const drop = () => {
    pendingComments.value = pendingComments.value.filter((e) => e.id !== rid)
  }
  return writes.run(
    async () => {
      try {
        const activity = await sendKept('comment', {
          ...t,
          text: typed,
          request_id: rid,
        })
        drop()
        if (showing(t)) setActivity(activity)
      } catch (e) {
        drop()
        if (!showing(t)) return refusedAway(origin, e)
        error.value = errorText(e)
        // The words come back to the box, before anything written since.
        text.value = text.value.trim() ? `${typed}\n${text.value}` : typed
        nextTick(grow)
      }
    },
    { settle: false },
  )
}

// One write per tap, in order behind the others; a second tap on the same
// person or tag waits for the first.
function change(method, ops, key, op, args) {
  if (ops.has(key)) return
  const t = target()
  const origin = tappedAt()
  const rid = newRequestId()
  ops.set(key, op)
  chipError.value = ''
  return writes.run(
    async () => {
      try {
        const activity = await sendKept(method, {
          ...t,
          ...args,
          request_id: rid,
        })
        if (!showing(t)) return
        ops.delete(key)
        setActivity(activity)
      } catch (e) {
        if (!showing(t)) return refusedAway(origin, e)
        ops.delete(key)
        chipError.value = errorText(e)
      }
    },
    { settle: false },
  )
}
function assignAtTap(person, key) {
  const user = person.user
  return change(
    'assign',
    assignOps,
    user,
    { add: key === 'add', entry: { user, name: person.name } },
    { [key]: [user] },
  )
}
function tagAtTap(key, tag) {
  return change(
    'tag',
    tagOps,
    tag.toLowerCase(),
    { add: key === 'add', entry: tag },
    { [key]: [tag] },
  )
}
function shareAtTap(person, key) {
  const user = person.user
  return change(
    'share',
    shareOps,
    user,
    {
      add: key === 'add',
      entry: { user, name: person.name, everyone: false, write: false },
    },
    { [key]: [user] },
  )
}

function openSheet(key) {
  if (key === 'correo') {
    correoMounted.value = true
    correoOpen.value = true
    return
  }
  sheet.value = key
}
function closeSheet(open) {
  if (!open) sheet.value = ''
}

// The «⋯» sheet that asked is still open: its focus trap refuses the box, and
// when it leaves the page (after its closing animation) it gives the focus
// back to «⋯». The box takes it once no dialog is left, a frame after that.
const LAYER = '[role="dialog"], [role="alertdialog"], [aria-modal="true"]'
const FOCUS_WAIT_MS = 1200
function focusField() {
  const until = Date.now() + FOCUS_WAIT_MS
  let clear = 0
  const step = () => {
    const el = field.value
    if (!el?.isConnected || Date.now() > until) return
    if (document.querySelector(LAYER)) clear = 0
    else if (++clear >= 2) {
      if (document.activeElement !== el) el.focus({ preventScroll: true })
      if (clear >= 4) return
    }
    requestAnimationFrame(step)
  }
  step()
}

/** For the page's «⋯» tools: open one of this block's sheets or the comment box. */
function open(key) {
  if (key === 'comment') {
    field.value?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    focusField()
    return
  }
  openSheet(key)
}
function addAttachment(file) {
  if (!file) return
  const key = file.name || file.file_url
  if (localAttachments.value.some((f) => (f.name || f.file_url) === key)) return
  localAttachments.value = [...localAttachments.value, file]
}
defineExpose({ open, reload: load, addAttachment })
</script>
