<template>
  <!-- Actividad (Shell SPEC §6 DD7): who did each step and when, newest first,
       with full names (never emails). Files sit under «Archivos». Inside
       RecordActivity it drops its heading and shows one filter at a time,
       with the record's emails among the events. -->
  <section
    v-if="!eventsHidden"
    :aria-labelledby="heading ? 'doc-actividad' : undefined"
    :aria-label="heading ? undefined : 'Actividad'"
    class="px-4"
  >
    <h2
      v-if="heading"
      id="doc-actividad"
      class="pb-1 text-base font-semibold text-ink-gray-9"
    >
      Actividad
    </h2>
    <p v-if="heading && assigned.length" class="pb-2 text-sm text-ink-gray-7">
      Asignado a {{ assigned.map((a) => a.name).join(', ') }}
    </p>
    <p
      v-if="!heading && !visible.length"
      class="py-3 text-base text-ink-gray-6"
      data-testid="documentos-events-empty"
    >
      {{ emptyText }}
    </p>
    <ol class="divide-y divide-outline-gray-1">
      <li
        v-for="(event, i) in visible"
        :key="`${event.at}-${i}`"
        class="flex gap-3 py-2.5"
        data-testid="documentos-event"
      >
        <span
          class="mt-0.5 flex size-8 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-7"
          aria-hidden="true"
        >
          <span :class="[ICONS[event.kind] || 'lucide-circle-dot', 'size-4']" />
        </span>
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="break-words text-base leading-snug text-ink-gray-9">{{
            sentence(event)
          }}</span>
          <!-- The attribution ledger: what this person actually changed, one short line
               per field and per item row («Monto: $2,000.00 → $2,500.00»). -->
          <ul
            v-if="diffLines(event).length"
            class="flex flex-col gap-0.5"
            data-testid="documentos-diff"
          >
            <li
              v-for="(line, j) in diffLines(event)"
              :key="j"
              class="break-words text-sm leading-snug text-ink-gray-8"
              data-testid="documentos-diff-line"
            >
              {{ line }}
            </li>
          </ul>
          <span
            v-if="event.kind === 'comment' && event.text"
            class="w-fit max-w-full whitespace-pre-line break-words rounded-[14px] rounded-tl-[4px] bg-surface-gray-2 px-3 py-2 text-base text-ink-gray-9"
            data-testid="documentos-comment"
            >{{ event.text }}</span
          >
          <!-- A message of the record's room (crm.salas): its text, and the room. -->
          <RouterLink
            v-if="event.kind === 'sala' && event.room"
            :to="{ path: `/salas/${encodeURIComponent(event.room)}` }"
            class="w-fit max-w-full whitespace-pre-line break-words rounded-[14px] rounded-tl-[4px] bg-surface-gray-2 px-3 py-2 text-base text-ink-gray-9 hover:bg-surface-gray-3"
            data-testid="documentos-sala"
            >{{
              event.text || (event.files ? 'Mandó un archivo' : '')
            }}</RouterLink
          >
          <RouterLink
            v-if="event.kind === 'email' && event.id"
            :to="{ path: `/correo/${encodeURIComponent(event.id)}` }"
            class="flex min-h-11 flex-col justify-center rounded-[14px] border border-outline-gray-2 px-3 py-2 hover:bg-surface-gray-1"
            data-testid="documentos-email"
          >
            <span
              class="line-clamp-2 break-words text-base-medium text-ink-gray-9"
            >
              {{ event.text }}
            </span>
            <span
              v-if="event.snippet"
              class="line-clamp-2 break-words text-sm text-ink-gray-6"
              >{{ event.snippet }}</span
            >
          </RouterLink>
          <!-- A write still on its way says so («Enviando…») where its time goes. -->
          <span
            class="text-sm text-ink-gray-6"
            data-testid="documentos-event-when"
            >{{ event.pending || when(event.at) }}</span
          >
        </span>
      </li>
    </ol>
    <button
      v-if="events.length > LIMIT && !all"
      type="button"
      class="min-h-11 text-base-medium text-ink-gray-8"
      @click="all = true"
    >
      Ver toda la actividad ({{ events.length }})
    </button>
  </section>
  <section
    v-if="
      files &&
      (attachments.length || uploading.length || (canAttach && !composerAttach))
    "
    :aria-labelledby="composerAttach ? undefined : 'doc-archivos'"
    :aria-label="composerAttach ? 'Archivos' : undefined"
    class="px-4"
    data-testid="documentos-files"
  >
    <div
      v-if="!composerAttach"
      class="flex items-center justify-between gap-2 pb-1"
    >
      <h2 id="doc-archivos" class="text-base font-semibold text-ink-gray-9">
        Archivos<template v-if="attachments.length">
          ({{ attachments.length }})</template
        >
      </h2>
      <button
        v-if="canAttach"
        type="button"
        class="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-base-medium text-ink-gray-8 hover:bg-surface-gray-2"
        data-testid="documentos-attach"
        @click="emit('attach')"
      >
        <span class="lucide-paperclip size-5" aria-hidden="true" />
        Adjuntar
      </button>
    </div>
    <p
      v-if="!composerAttach && !attachments.length && !uploading.length"
      class="pb-2 text-base text-ink-gray-6"
    >
      Fotos, PDF o comprobantes de este documento.
    </p>
    <ul
      v-if="attachments.length || uploading.length"
      class="flex flex-wrap gap-2"
    >
      <li v-for="file in attachments" :key="file.name || file.file_url">
        <!-- Images and videos open in the kit MediaViewer, never a new tab. -->
        <button
          v-if="fileKind(file)"
          type="button"
          class="press flex min-h-11 max-w-60 items-center gap-2 rounded-6 bg-surface-gray-1 p-1 pr-3 text-left text-sm text-ink-gray-8"
          data-attachment-media
          @click="openMedia(file)"
        >
          <img
            v-if="fileKind(file) === 'image'"
            :src="file.preview || file.file_url"
            alt=""
            class="size-10 shrink-0 rounded-4 object-cover"
            loading="lazy"
          />
          <span
            v-else
            class="flex size-10 shrink-0 items-center justify-center rounded-4 bg-surface-gray-2 text-ink-gray-7"
            aria-hidden="true"
          >
            <span class="lucide-film size-5" />
          </span>
          <span class="min-w-0 truncate">{{ file.file_name }}</span>
        </button>
        <!-- Other files download instead of leaving the app in a blank tab. -->
        <a
          v-else
          :href="file.file_url"
          :download="file.file_name || ''"
          class="state-layer flex min-h-11 max-w-60 items-center gap-2 rounded-6 bg-surface-gray-1 p-1 pr-3 text-sm text-ink-gray-8"
          data-attachment-download
        >
          <span
            class="flex size-10 shrink-0 items-center justify-center rounded-4 bg-surface-gray-2 text-ink-gray-6"
            aria-hidden="true"
          >
            <span class="lucide-file size-5" />
          </span>
          <span class="min-w-0 flex-1 truncate">{{ file.file_name }}</span>
          <span
            class="lucide-download size-4 flex-none text-ink-gray-6"
            aria-hidden="true"
          />
        </a>
      </li>
      <!-- On its way up: shown at once from this phone, then replaced by the
           server's file; refused, it says why with «Quitar» and «Reintentar»
           when the answer was lost. -->
      <li
        v-for="file in uploading"
        :key="file.key"
        class="flex min-h-11 items-center gap-2 rounded-6 bg-surface-gray-1 p-1 text-sm text-ink-gray-8"
        :class="file.failed ? 'w-full flex-wrap' : 'max-w-60 pr-3'"
        data-upload
      >
        <img
          v-if="file.preview"
          :src="file.preview"
          alt=""
          class="size-10 shrink-0 rounded-4 object-cover"
        />
        <span
          v-else
          class="flex size-10 shrink-0 items-center justify-center rounded-4 bg-surface-gray-2 text-ink-gray-6"
          aria-hidden="true"
        >
          <span class="lucide-file size-5" />
        </span>
        <span :class="file.failed ? 'min-w-40 flex-1' : 'min-w-0'">
          <span class="block truncate">{{ file.file_name }}</span>
          <span
            v-if="file.failed"
            role="alert"
            class="block text-xs text-ink-red-7"
            >{{ file.lost ? file.failed : `No se subió: ${file.failed}` }}</span
          >
          <span v-else class="block text-xs text-ink-gray-6">Subiendo…</span>
        </span>
        <span v-if="file.failed" class="ml-auto flex items-center gap-1">
          <button
            v-if="file.lost"
            type="button"
            class="press inline-flex min-h-11 items-center rounded-full bg-[var(--muelle-secondary-container)] px-3 text-sm font-medium text-[var(--muelle-on-secondary-container)] sm:min-h-8"
            @click="emit('retry-upload', file)"
          >
            Reintentar
          </button>
          <button
            type="button"
            class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7 sm:size-8"
            aria-label="Quitar"
            title="Quitar"
            @click="emit('drop-upload', file)"
          >
            <span class="lucide-x size-4" aria-hidden="true" />
          </button>
        </span>
      </li>
    </ul>
    <MediaViewer
      v-if="viewer.mounted && mediaItems.length"
      v-model:open="viewer.open"
      v-model:index="viewer.index"
      :items="mediaItems"
      :title="viewerTitle"
    />
  </section>
</template>
<script setup>
import { computed, defineAsyncComponent, reactive, ref } from 'vue'
import { inFilter } from '@/documentos/actividad'
import { mediaKind } from '@/components/ui/imageFiles'
import {
  formatDateTime,
  formatMoney,
  formatQty,
  statusEntry,
} from '@/utils/display'
import { tenantCurrency } from '@/utils/tenantFormat'

const MediaViewer = defineAsyncComponent(
  () => import('@/components/ui/MediaViewer.vue'),
)

const LIMIT = 8
const ICONS = {
  create: 'lucide-file-plus',
  submit: 'lucide-circle-check',
  cancel: 'lucide-circle-x',
  edit: 'lucide-pencil',
  comment: 'lucide-message-square',
  sala: 'lucide-message-square-text',
  email: 'lucide-mail',
  assignment: 'lucide-user-plus',
  attachment: 'lucide-paperclip',
  share: 'lucide-users',
  workflow: 'lucide-git-branch',
  info: 'lucide-info',
  status: 'lucide-tag',
}

const props = defineProps({
  activity: { type: Object, default: null },
  // «la factura», «la cotización»: the record in a sentence.
  noun: { type: String, default: 'el documento' },
  // Money in the diff lines («$2,500.00») keeps the record's currency.
  currency: { type: String, default: tenantCurrency },
  // Show «Adjuntar» (the record allows attaching).
  canAttach: { type: Boolean, default: false },
  // Its own «Actividad» heading and assignees line (RecordActivity draws both).
  heading: { type: Boolean, default: true },
  // Hide the timeline list while its read is still loading or errored.
  eventsHidden: { type: Boolean, default: false },
  // The «Archivos» section (off where the page shows files itself).
  files: { type: Boolean, default: true },
  // Camera & clip live in RecordActivity's composer: skip the «Archivos» heading & button.
  composerAttach: { type: Boolean, default: false },
  // Additional files the parent already holds (e.g. optimistic or pre-timeline).
  extraFiles: { type: Array, default: () => [] },
  // Uploads in flight or refused, shown beside attachments.
  uploading: { type: Array, default: () => [] },
  // Title for MediaViewer's top bar.
  viewerTitle: { type: String, default: '' },
  // 'all' | 'comment' | 'email' | 'change' (RecordActivity's filter)
  filter: { type: String, default: 'all' },
  // The record's emails as events (kind 'email'), merged by date.
  emails: { type: Array, default: () => [] },
})
const emit = defineEmits(['attach', 'retry-upload', 'drop-upload'])
const all = ref(false)
const viewer = reactive({ mounted: false, open: false, index: 0 })
const events = computed(() => {
  const own = props.activity?.events || []
  const list = props.emails.length
    ? [...own, ...props.emails].sort((a, b) =>
        String(b.at || '').localeCompare(String(a.at || '')),
      )
    : own
  return list.filter((event) => inFilter(event, props.filter))
})
const emptyText = computed(
  () =>
    ({
      comment: 'Nadie ha comentado todavía. Escribe arriba para tu equipo.',
      email: 'Aún no se ha mandado ningún correo de este documento.',
      change: 'Sin cambios todavía.',
    })[props.filter] || 'Sin actividad todavía.',
)
const assigned = computed(() => props.activity?.assigned || [])
const attachments = computed(() => {
  const fromActivity = props.activity?.attachments || []
  if (!props.extraFiles.length) return fromActivity
  const out = [...fromActivity]
  const byName = new Set(out.map((f) => f.name).filter(Boolean))
  const byUrl = new Set(out.map((f) => f.file_url).filter(Boolean))
  for (const file of props.extraFiles) {
    if (
      (file.name && byName.has(file.name)) ||
      (file.file_url && byUrl.has(file.file_url))
    )
      continue
    if (file.name) byName.add(file.name)
    if (file.file_url) byUrl.add(file.file_url)
    out.push(file)
  }
  return out
})
const fileKind = (file) =>
  mediaKind(file?.file_name || file?.file_url || '', file?.type || '')
const mediaItems = computed(() =>
  attachments.value
    .filter((file) => fileKind(file))
    .map((file) => ({
      url: file.file_url,
      kind: fileKind(file),
      thumb: file.preview || file.file_url,
      name: file.file_name,
    })),
)
function openMedia(file) {
  const at = mediaItems.value.findIndex((item) => item.url === file.file_url)
  viewer.index = Math.max(0, at)
  viewer.mounted = true
  viewer.open = true
}
const visible = computed(() =>
  all.value ? events.value : events.value.slice(0, LIMIT),
)

function list(words) {
  if (words.length < 2) return words[0] || ''
  return `${words.slice(0, -1).join(', ')} y ${words[words.length - 1]}`
}

function sentence(event) {
  const who = event.who || 'Alguien'
  switch (event.kind) {
    case 'create':
      // The assistant built it for the person: «Ernesto creó la factura · con Contabot».
      return event.via
        ? `${who} creó ${props.noun} · con ${event.via}`
        : `${who} creó ${props.noun}`
    case 'submit':
      return `${who} confirmó ${props.noun}`
    case 'cancel':
      return `${who} canceló ${props.noun}`
    case 'edit': {
      // A person's record (Equipo) names the steps the owner took, in their words:
      // «Karla M. le dio acceso y cambió su cargo a Vendedor». No ledger under it.
      if (event.steps?.length) return `${who} ${list(event.steps)}`
      // A newer server sends the diff itself (`changes`, `items`): the lines under the
      // sentence say WHAT changed, so the sentence only names the record.
      if (hasDiff(event)) return `${who} cambió ${props.noun}`
      const parts = []
      if (event.fields?.length)
        parts.push(
          list(event.fields.map((f) => f.toLowerCase())) +
            (event.more ? ` y ${event.more} más` : ''),
        )
      if (event.rows) parts.push(tableLabels(event) || 'los artículos')
      if (!parts.length) return `${who} cambió ${props.noun}`
      return `${who} cambió ${list(parts)}`
    }
    case 'comment':
      return `${who} comentó`
    case 'sala':
      return `${who} escribió en la sala`
    case 'attachment': {
      // The step, with the file's name: «Marco adjuntó «INE frente.jpeg»».
      const file = String(event.text || '').trim()
      if (!file) return `${who} cambió los archivos`
      return event.removed
        ? `${who} quitó el archivo «${file}»`
        : `${who} adjuntó «${file}»`
    }
    case 'email':
      return event.direction === 'recibido'
        ? `Llegó un correo de ${who}`
        : `${who} envió un correo`
    case 'status':
      // ERPNext notes the new status as written in its writer's language («To
      // Bill» or «Por facturar»): say it as a change, in the list's words.
      return event.text
        ? `${who} cambió el estado a ${statusWord(event.text)}`
        : `${who} cambió el estado`
    default: {
      // An older server sends status notes as plain «info».
      const status = event.text && statusEntry(event.text.trim())?.[0]
      if (status) return `${who} cambió el estado a ${status}`
      return event.text ? `${who}: ${event.text}` : who
    }
  }
}

function statusWord(text) {
  return statusEntry(text.trim())?.[0] || text.trim()
}

function hasDiff(event) {
  return !!(event.changes?.length || event.items)
}

// «Artículos»: the tables whose rows moved, as the server labelled them.
function tableLabels(event) {
  const labels = (event.tables || [])
    .filter((table) => table.label)
    .map((table) => table.label.toLowerCase())
  return list(labels)
}

function shownValue(value, type) {
  if (value === null || value === undefined || value === '') return '—'
  if (type === 'money') return formatMoney(value, props.currency)
  if (type === 'number') return formatQty(value)
  if (type === 'percent') return `${formatQty(value)}%`
  return String(value)
}

function changeLine(change, { colon = true } = {}) {
  const from = shownValue(change.from, change.type)
  const to = shownValue(change.to, change.type)
  return colon
    ? `${change.label}: ${from} → ${to}`
    : `${change.label} ${from} → ${to}`
}

function itemLine(row) {
  const parts = [row.label || 'Artículo']
  if (row.qty !== null && row.qty !== undefined) parts.push(formatQty(row.qty))
  if (row.amount !== null && row.amount !== undefined)
    parts.push(formatMoney(row.amount, props.currency))
  return parts.join(' · ')
}

function diffLines(event) {
  if (event.kind !== 'edit') return []
  const lines = []
  // The rows first: «+2 Funda iPhone» is what a worker changed on a Gastos bill; the
  // totals that moved because of it follow.
  const items = event.items || {}
  for (const row of items.added || []) lines.push(`+ ${itemLine(row)}`)
  for (const row of items.removed || []) lines.push(`− ${itemLine(row)}`)
  for (const row of items.changed || []) {
    // «Funda iPhone: Cantidad 1 → 2»: the row names the item, the field keeps its word.
    const parts = (row.changes || []).map((change) =>
      changeLine(change, { colon: false }),
    )
    if (parts.length)
      lines.push(`${row.label || 'Artículo'}: ${parts.join('; ')}`)
  }
  // Item rows the payload did not detail (a long table): say how many moved.
  const detailed =
    (items.added?.length || 0) +
    (items.removed?.length || 0) +
    (items.changed?.length || 0)
  // Only when the server detailed some rows: an older payload has no item detail at all.
  const hidden = event.items ? Math.max(0, (event.rows || 0) - detailed) : 0
  if (hidden)
    lines.push(
      `y ${hidden} ${hidden === 1 ? 'cambio más' : 'cambios más'} en las filas`,
    )
  for (const change of event.changes || []) lines.push(changeLine(change))
  if (event.changes_more)
    lines.push(
      `y ${event.changes_more} ${event.changes_more === 1 ? 'campo más' : 'campos más'}`,
    )
  return lines
}

function when(at) {
  return formatDateTime(at)
}
</script>
