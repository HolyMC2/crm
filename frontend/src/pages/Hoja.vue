<template>
  <div class="flex h-full min-h-0 min-w-0 flex-1 flex-col">
    <AppBar
      v-if="phone"
      back
      back-label="Hojas"
      :title="sheet?.title || 'Hoja'"
      :loading="loading || saving"
    >
      <template #actions>
        <button
          type="button"
          class="press flex size-12 items-center justify-center rounded-full text-ink-gray-7"
          aria-label="Pídeselo a Muelle"
          title="Pídeselo a Muelle"
          @click="ask"
        >
          <span class="lucide-sparkles size-5" aria-hidden="true" />
        </button>
        <Dropdown v-if="sheet" :options="menu" align="end">
          <button
            type="button"
            class="press flex size-12 items-center justify-center rounded-full text-ink-gray-7"
            aria-label="Más acciones de la hoja"
            title="Más acciones"
          >
            <span class="lucide-ellipsis-vertical size-5" aria-hidden="true" />
          </button>
        </Dropdown>
      </template>
    </AppBar>

    <header
      v-if="!phone"
      class="flex flex-wrap items-center gap-3 border-b border-outline-gray-1 px-6 py-3"
    >
      <RouterLink
        :to="HOME"
        class="press flex size-10 items-center justify-center rounded-full text-ink-gray-6 hover:bg-surface-gray-2"
        aria-label="Volver a Hojas"
        title="Hojas"
      >
        <span class="lucide-arrow-left size-5" aria-hidden="true" />
      </RouterLink>
      <div class="min-w-0 flex-1">
        <h1 class="title-face truncate text-xl font-semibold text-ink-gray-9">
          {{ sheet?.title || 'Hoja' }}
        </h1>
        <p class="truncate text-sm text-ink-gray-6">
          <template v-if="saving">Guardando…</template>
          <template v-else-if="sheet && !sheet.can_write">
            Solo lectura · de {{ sheet.owner_name }}
          </template>
          <template v-else-if="sheet && !sheet.mine">
            De {{ sheet.owner_name }}
          </template>
        </p>
      </div>
      <Button
        v-if="sheet"
        class="min-h-11"
        label="Cambios"
        data-testid="open-changes"
        @click="changes.open = true"
      >
        <template #prefix>
          <span class="lucide-history size-4" aria-hidden="true" />
        </template>
      </Button>
      <Button
        v-if="sheet"
        class="min-h-11"
        label="Descargar Excel"
        data-testid="download-excel"
        @click="download"
      >
        <template #prefix>
          <span class="lucide-download size-4" aria-hidden="true" />
        </template>
      </Button>
      <Button
        variant="solid"
        class="min-h-11"
        label="Pídeselo a Muelle"
        data-testid="ask"
        @click="ask"
      >
        <template #prefix>
          <span class="lucide-sparkles size-4" aria-hidden="true" />
        </template>
      </Button>
      <Dropdown v-if="sheet" :options="menu" align="end">
        <Button class="min-h-11" aria-label="Más acciones de la hoja">
          <span class="lucide-ellipsis-vertical size-4" aria-hidden="true" />
        </Button>
      </Dropdown>
    </header>

    <EmptyState
      v-if="problem"
      state="error"
      :title="problem.title"
      :message="problem.detail"
      action="Volver a intentar"
      @action="load"
    />
    <EmptyState v-else-if="opening" state="loading" title="Abriendo la hoja…" />
    <!-- Who else is on the sheet, and what Muelle just changed (docs/HOJAS.md §8). -->
    <div
      v-if="sheet && !problem && !opening && (others.length || note)"
      class="flex flex-wrap items-center gap-2 border-b border-outline-gray-1 px-4 py-2 text-sm"
      aria-live="polite"
      data-testid="sheet-presence"
    >
      <span
        v-for="p in others"
        :key="p.cliente"
        class="inline-flex min-h-7 items-center gap-1.5 rounded-full bg-surface-gray-2 px-3 text-ink-gray-8"
        :data-presence="p.cliente"
      >
        <span
          class="size-2 rounded-full bg-[var(--muelle-accent)]"
          aria-hidden="true"
        />
        {{ p.name }} · {{ p.celda }}
      </span>
      <span
        v-if="note"
        class="inline-flex min-h-7 items-center gap-1.5 rounded-full bg-surface-blue-1 px-3 text-ink-blue-8"
        data-testid="sheet-bot-note"
      >
        <span class="lucide-sparkles size-3.5" aria-hidden="true" />
        {{ note }}
      </span>
    </div>
    <!-- Live list refresh bar + mobile view switcher -->
    <div
      v-if="
        sheet &&
        !problem &&
        !opening &&
        (liveSource || (phone && mobileGrid.columns.length))
      "
      class="flex flex-wrap items-center gap-2 border-b border-outline-gray-1 bg-[var(--muelle-surface-container-low)] px-4 py-2 text-sm"
      data-testid="hoja-live-bar"
    >
      <button
        v-if="liveSource"
        type="button"
        class="press inline-flex min-h-11 items-center gap-2 rounded-full border border-outline-gray-1 bg-surface-base px-3.5 text-sm font-medium text-ink-gray-9"
        :disabled="refreshing"
        data-testid="hoja-live-refresh"
        @click="refreshLive"
      >
        <span
          class="lucide-refresh-cw size-4 flex-none"
          :class="refreshing ? 'animate-spin' : ''"
          aria-hidden="true"
        />
        <span>{{
          refreshing
            ? __('Refreshing…', null, LIVE_CTX)
            : __('Refresh', null, LIVE_CTX)
        }}</span>
      </button>
      <span
        v-if="liveSource && liveUpdatedLabel"
        class="min-w-0 truncate text-sm text-ink-gray-6"
        data-testid="hoja-live-timestamp"
      >
        {{ __('Updated · {0}', [liveUpdatedLabel], LIVE_CTX) }}
      </span>
      <button
        v-if="phone && mobileGrid.columns.length"
        type="button"
        class="press ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--muelle-secondary-container)] px-3.5 text-sm font-medium text-[var(--muelle-on-secondary-container)]"
        data-testid="hoja-toggle-editor"
        @click="toggleMobileEditor"
      >
        <span
          :class="forceEditor ? 'lucide-table' : 'lucide-pencil'"
          class="size-4 flex-none"
          aria-hidden="true"
        />
        <span>{{
          forceEditor
            ? __('Mobile view', null, LIVE_CTX)
            : __('Full editor', null, LIVE_CTX)
        }}</span>
      </button>
    </div>

    <!-- Mobile-first touch grid (360-412 px): sticky first column, smooth horizontal pan, tap-to-inspect -->
    <section
      v-if="showMobileGrid"
      class="flex min-h-0 flex-1 flex-col"
      :aria-label="sheet?.title || 'Hoja'"
      data-testid="hoja-mobile-grid"
    >
      <div
        class="hoja-mobile-scroll min-h-0 flex-1 touch-pan-x touch-pan-y overflow-auto overscroll-x-contain"
      >
        <table class="w-max min-w-full border-collapse text-left text-base">
          <thead
            class="sticky top-0 z-20 bg-[var(--muelle-surface-container)] text-sm font-medium text-ink-gray-7"
          >
            <tr>
              <th
                v-for="(col, colIdx) in mobileGrid.columns"
                :key="col.key"
                scope="col"
                class="border-b border-outline-gray-1 px-3.5 py-2.5 whitespace-nowrap"
                :class="[
                  colIdx === 0
                    ? 'sticky left-0 z-30 border-r border-outline-gray-1 bg-[var(--muelle-surface-container)]'
                    : '',
                  col.kind === 'money' ||
                  col.kind === 'number' ||
                  col.kind === 'percent'
                    ? 'text-right'
                    : '',
                ]"
                :data-sticky-col="colIdx === 0 ? 'true' : undefined"
              >
                {{ col.label }}
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-outline-gray-1">
            <tr
              v-for="row in mobileGrid.rows"
              :key="row.index"
              class="bg-surface-base"
              :data-testid="`hoja-mobile-row-${row.index}`"
            >
              <td
                v-for="(cell, colIdx) in row.cells"
                :key="cell.key"
                class="p-0 align-middle"
                :class="
                  colIdx === 0
                    ? 'sticky left-0 z-10 border-r border-outline-gray-1 bg-[var(--muelle-surface-container-low)]'
                    : ''
                "
              >
                <button
                  type="button"
                  class="press flex min-h-11 min-w-11 w-full items-center px-3.5 py-2 text-left text-base text-ink-gray-9"
                  :class="[
                    colIdx === 0
                      ? 'max-w-[11rem] font-medium'
                      : 'max-w-[14rem]',
                    cell.kind === 'money' ||
                    cell.kind === 'number' ||
                    cell.kind === 'percent'
                      ? 'num justify-end text-right'
                      : '',
                  ]"
                  :data-testid="`hoja-cell-${row.index}-${colIdx}`"
                  @click="inspectCell(row, cell)"
                >
                  <span class="truncate">{{
                    formatCell(cell.value, cell.kind)
                  }}</span>
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <div
      v-show="sheet && !problem && !opening && !showMobileGrid"
      ref="host"
      class="hoja-host relative min-h-0 flex-1"
      data-testid="sheet-editor"
    />

    <!-- Tap-to-inspect cell & row BottomSheet on mobile -->
    <BottomSheet
      v-model:open="inspector.open"
      :title="inspector.cell?.label || __('Cell detail', null, LIVE_CTX)"
      :subtitle="
        inspector.row ? __('Row {0}', [inspector.row.index], LIVE_CTX) : ''
      "
    >
      <div
        v-if="inspector.row && inspector.cell"
        class="space-y-4 py-1"
        data-testid="hoja-cell-inspector"
      >
        <div
          class="rounded-6 bg-[var(--muelle-secondary-container)] p-3.5 text-[var(--muelle-on-secondary-container)]"
        >
          <p class="text-sm font-medium opacity-80">
            {{ inspector.cell.label }}
          </p>
          <p class="mt-1 break-words text-lg font-semibold leading-snug">
            {{ formatCell(inspector.cell.value, inspector.cell.kind) }}
          </p>
          <p
            v-if="inspector.cell.formula"
            class="mt-1 break-all font-mono text-xs opacity-80"
          >
            {{ inspector.cell.formula }}
          </p>
        </div>

        <dl class="divide-y divide-outline-gray-1">
          <div
            v-for="item in inspector.row.cells"
            :key="item.key"
            class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5"
          >
            <dt class="text-sm font-medium text-ink-gray-6">
              {{ item.label }}
            </dt>
            <dd
              class="min-w-0 break-words text-base text-ink-gray-9"
              :class="
                item.kind === 'money' ||
                item.kind === 'number' ||
                item.kind === 'percent'
                  ? 'num text-right'
                  : ''
              "
            >
              {{ formatCell(item.value, item.kind) }}
            </dd>
          </div>
        </dl>
      </div>
    </BottomSheet>

    <BottomSheet v-model:open="changes.open" title="Cambios">
      <p
        v-if="!changeList.length"
        class="py-6 text-center text-base text-ink-gray-6"
      >
        Todavía no hay cambios guardados.
      </p>
      <ul v-else class="divide-y divide-outline-gray-1">
        <li
          v-for="row in changeList"
          :key="row.revision"
          class="flex items-start gap-3 py-3"
          :data-testid="`change-${row.revision}`"
        >
          <div class="min-w-0 flex-1">
            <p class="text-base font-medium text-ink-gray-9">
              {{ row.author }}
              <span class="font-normal text-ink-gray-6"
                >· {{ when(row.at) }}</span
              >
            </p>
            <p v-if="row.why" class="text-base text-ink-gray-8">
              {{ row.why }}
            </p>
            <p class="text-sm text-ink-gray-6">{{ row.what }}</p>
          </div>
          <Button
            v-if="sheet?.can_write"
            class="min-h-11 shrink-0"
            label="Regresar a antes"
            :loading="restoring === row.revision"
            @click="restore(row.revision)"
          />
        </li>
      </ul>
    </BottomSheet>

    <ShareSheet
      v-if="share.mounted && sheet"
      v-model:open="share.open"
      doctype="Hoja"
      :name="sheet.name"
      :title="sheet.title"
      :shared="sheet.shared || []"
      :can="sheet.mine"
      @done="load({ quiet: true })"
    />
    <BottomSheet v-model:open="rename.open" title="Nombre de la hoja">
      <form id="rename-sheet" @submit.prevent="saveTitle">
        <FormControl
          v-model="rename.title"
          type="text"
          label="Nombre"
          :maxlength="140"
          class="[&_input]:min-h-11"
        />
      </form>
      <template #footer>
        <Button
          variant="solid"
          type="submit"
          form="rename-sheet"
          class="min-h-11 w-full"
          label="Guardar nombre"
          :disabled="!rename.title.trim()"
        />
      </template>
    </BottomSheet>
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  getCurrentInstance,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Button, Dropdown, FormControl, toast } from 'frappe-ui'
import { AppBar, BottomSheet, EmptyState } from '@/components/ui'
import {
  openAssistant,
  useAssistantContext,
} from '@/components/assistant/useAssistant'
import { isMobile as phone } from '@/composables/breakpoint'
import { shellBoot } from '@/composables/muelleShell'
import { useShellTheme } from '@/composables/shellTheme'
import { formatDateTime } from '@/utils/display'
import {
  HOME,
  SAVE_DELAY_MS,
  askPrompt,
  bookOf,
  changeRows,
  excelUrl,
  extractActiveSheetGrid,
  formatLiveTimestamp,
  formatSheetCell,
  hojaLiveSource,
  hojasApi,
  loadEditor,
  botNote,
  liveStep,
  presenceRows,
  problemOf,
  sheetContext,
} from '@/hojas/hoja'
import { movesCells } from '@/hojas/moves'

const ShareSheet = defineAsyncComponent(
  () => import('@/components/documentos/ShareSheet.vue'),
)

const route = useRoute()
const router = useRouter()
const name = computed(() => String(route.params.name || ''))
const sheet = ref(null)
const loading = ref(false)
const saving = ref(false)
const problem = ref(null)
const host = ref(null)
const restoring = ref(null)
const removing = ref(false)
const LIVE_CTX = 'ListasAHojas'
const changes = reactive({ open: false })
const share = reactive({ mounted: false, open: false })
const rename = reactive({ open: false, title: '' })
const inspector = reactive({ open: false, row: null, cell: null })
const refreshing = ref(false)
const liveData = ref(null)
const forceEditor = ref(false)
const changeList = computed(() => changeRows(sheet.value))
const currency = computed(() => shellBoot.value?.currency || '')
const liveSource = computed(() => hojaLiveSource(sheet.value))
const liveUpdatedLabel = computed(() =>
  formatLiveTimestamp(
    liveData.value?.updated_at || liveSource.value?.updated_at || '',
  ),
)
const mobileGrid = computed(() =>
  extractActiveSheetGrid(sheet.value, liveData.value),
)
const showMobileGrid = computed(() =>
  Boolean(
    phone.value &&
      sheet.value &&
      !problem.value &&
      !opening.value &&
      !forceEditor.value &&
      mobileGrid.value.columns.length,
  ),
)

function formatCell(value, kind) {
  return formatSheetCell(value, kind, currency.value)
}

function inspectCell(row, cell) {
  inspector.row = row
  inspector.cell = cell
  inspector.open = true
}

async function toggleMobileEditor() {
  forceEditor.value = !forceEditor.value
  if (forceEditor.value && !editor && sheet.value) {
    await mount()
  }
}

async function refreshLive() {
  if (refreshing.value || !sheet.value?.name) return
  refreshing.value = true
  try {
    const refreshed = await hojasApi('refrescar_fuente', {
      name: sheet.value.name,
    })
    sheet.value = refreshed
    if (refreshed?.live_data) liveData.value = refreshed.live_data
    dirty = false
    if (!showMobileGrid.value) {
      await mount()
    }
    toast.success(__('Live data updated', null, LIVE_CTX))
  } catch (error) {
    toast.error(problemOf(error).detail)
  } finally {
    refreshing.value = false
  }
}

let editor = null
let timer = null
let dirty = false
let inFlight = null
// This page among the others open on the sheet: its saves come back as events it skips.
const cliente =
  globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)
// Revisions already replayed here (an event and a save's answer may both bring one).
const seen = new Set()
// Save edits as mutations; off after the server could not replay one (whole sheet then).
let live = true
const presence = ref({})
const now = ref(Date.now())
const others = computed(() => presenceRows(presence.value, now.value))
const note = ref('')
let noteTimer = null
let clock = null
// The editor's files start downloading with the page, alongside the sheet itself.
loadEditor().catch(() => {})
const mounting = ref(false)
// «Abriendo la hoja…» covers the first open only; a live reload swaps the sheet in place.
const shown = ref(false)
const opening = computed(
  () => !problem.value && (loading.value || (mounting.value && !shown.value)),
)
const { theme } = useShellTheme()
const dark = computed(
  () =>
    theme.value === 'dark' ||
    (theme.value === 'system' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches),
)
watch(dark, (value) => editor?.setDark(value))

async function mount() {
  editor?.dispose()
  editor = null
  mounting.value = true
  try {
    const { mountSheet } = await loadEditor()
    await nextTick()
    if (!host.value || !sheet.value) return
    editor = mountSheet(host.value, bookOf(sheet.value), {
      onEdit,
      onSelect,
      dark: dark.value,
      phone: phone.value,
      readOnly: !sheet.value.can_write,
    })
    shown.value = true
  } catch {
    problem.value = {
      title: 'No se pudo abrir el editor',
      detail: 'Revisa tu conexión y vuelve a intentar.',
    }
  } finally {
    mounting.value = false
  }
}

function onEdit() {
  dirty = true
  clearTimeout(timer)
  timer = setTimeout(save, SAVE_DELAY_MS)
}

async function save() {
  clearTimeout(timer)
  if (!dirty || !editor || !sheet.value?.can_write) return
  if (inFlight) return inFlight.then(save)
  dirty = false
  if (live) {
    const batch = editor.takeMutations()
    if (batch.length) return saveLive(batch)
  }
  return saveWhole()
}

// The edits as mutations on the revision this page has: they land on top of whatever
// others changed meanwhile, and the answer brings those changes to replay here.
async function saveLive(batch) {
  saving.value = true
  inFlight = hojasApi('guardar_cambios', {
    name: sheet.value.name,
    base: sheet.value.revision,
    mutaciones: JSON.stringify(batch),
    cliente,
  })
  try {
    const out = await inFlight
    if (out.necesita_hoja) {
      live = false
      inFlight = null
      dirty = true
      return saveWhole()
    }
    const theirs = (out.ajenas || []).filter((a) => !seen.has(a.revision))
    if (theirs.length && editor) {
      if (theirs.some((a) => !a.mutations) || movesCells(batch)) {
        inFlight = null
        await load({ quiet: true })
        return
      }
      for (const a of theirs) {
        editor.applyRemote(a.mutations, batch)
        seen.add(a.revision)
      }
    }
    seen.add(out.revision)
    Object.assign(sheet.value, {
      revision: out.revision,
      cambios: out.cambios,
      modified: out.modified,
    })
    if (editor && !editor.hasPending()) editor.markSaved(editor.snapshotText())
  } catch (error) {
    if (error?.exc_type === 'Conflict') {
      toast.info(
        'Alguien más movió filas o columnas; se abrió con sus cambios.',
      )
      inFlight = null
      await load({ quiet: true })
    } else {
      editor?.putBack(batch)
      dirty = true
      toast.error(problemOf(error).detail)
    }
  } finally {
    inFlight = null
    saving.value = false
  }
}

async function saveWhole() {
  editor?.takeMutations()
  const text = editor?.changes()
  if (!text) return
  saving.value = true
  inFlight = hojasApi('guardar', {
    name: sheet.value.name,
    revision: sheet.value.revision,
    snapshot: text,
  })
  try {
    const out = await inFlight
    editor?.markSaved(text)
    Object.assign(sheet.value, {
      revision: out.revision,
      cambios: out.cambios,
      modified: out.modified,
    })
  } catch (error) {
    if (error?.exc_type === 'Conflict') {
      toast.info('Alguien más cambió la hoja; se abrió con sus cambios.')
      await load({ quiet: true })
    } else {
      dirty = true
      toast.error(problemOf(error).detail)
    }
  } finally {
    inFlight = null
    saving.value = false
  }
}

async function load({ quiet = false } = {}) {
  if (!name.value) return
  if (!quiet) loading.value = true
  problem.value = null
  try {
    sheet.value = await hojasApi('abrir', { name: name.value })
    liveData.value = sheet.value?.live_data || null
    dirty = false
    if (
      phone.value &&
      !forceEditor.value &&
      extractActiveSheetGrid(sheet.value, liveData.value).columns.length
    ) {
      shown.value = true
    } else {
      await mount()
    }
  } catch (error) {
    problem.value = problemOf(error)
  } finally {
    loading.value = false
  }
}

function show(view) {
  sheet.value = view
  dirty = false
  mount()
}

async function undo() {
  try {
    await save()
    show(await hojasApi('deshacer', { name: sheet.value.name }))
    toast.success('Listo, quedó como antes.')
  } catch (error) {
    toast.error(problemOf(error).detail)
  }
}

async function restore(revision) {
  restoring.value = revision
  try {
    await save()
    show(await hojasApi('restaurar', { name: sheet.value.name, revision }))
    changes.open = false
    toast.success('Listo, regresó a como estaba. Puedes deshacerlo.')
  } catch (error) {
    toast.error(problemOf(error).detail)
  } finally {
    restoring.value = null
  }
}

async function saveTitle() {
  try {
    const out = await hojasApi('renombrar', {
      name: sheet.value.name,
      title: rename.title,
    })
    sheet.value.title = out.title
    rename.open = false
  } catch (error) {
    toast.error(problemOf(error).detail)
  }
}

async function duplicate() {
  try {
    await save()
    const copy = await hojasApi('duplicar', { name: sheet.value.name })
    router.push(`${HOME}/${copy.name}`)
  } catch (error) {
    toast.error(problemOf(error).detail)
  }
}

async function remove() {
  if (!removing.value) {
    removing.value = true
    toast.info('Toca «Borrar hoja» otra vez para borrarla.')
    setTimeout(() => (removing.value = false), 4000)
    return
  }
  try {
    await hojasApi('borrar', { name: sheet.value.name })
    toast.success('Hoja borrada.')
    router.replace(HOME)
  } catch (error) {
    toast.error(problemOf(error).detail)
  }
}

async function download() {
  await save()
  window.location.href = excelUrl(sheet.value.name)
}

const menu = computed(() => {
  const s = sheet.value
  if (!s) return []
  const items = []
  if (phone.value) {
    items.push({ label: 'Cambios', onClick: () => (changes.open = true) })
    items.push({ label: 'Descargar Excel', onClick: download })
  }
  if (s.can_write) {
    items.push({
      label: 'Cambiar nombre',
      onClick: () => Object.assign(rename, { open: true, title: s.title }),
    })
    if (s.cambios?.length)
      items.push({ label: 'Deshacer el último cambio', onClick: undo })
  }
  items.push({ label: 'Duplicar hoja', onClick: duplicate })
  if (s.mine)
    items.push({
      label: 'Compartir',
      onClick: () => Object.assign(share, { mounted: true, open: true }),
    })
  if (s.mine)
    items.push({
      label: removing.value ? 'Borrar hoja (confirma)' : 'Borrar hoja',
      theme: 'red',
      onClick: remove,
    })
  return items
})

function when(at) {
  return at ? formatDateTime(at) : ''
}

useAssistantContext(() => sheetContext(sheet.value))

async function ask() {
  await save()
  const opened = await openAssistant({ text: askPrompt(sheet.value) })
  if (!opened) toast.error('El asistente no está disponible para tu usuario.')
}

// (docs/HOJAS.md §8). A gap or a change too big to travel opens the sheet again.
const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket
async function onRemote(event) {
  let step = liveStep(event, { sheet: sheet.value, cliente, seen, inFlight })
  if (step === 'wait') {
    await inFlight?.catch(() => {})
    step = liveStep(event, { sheet: sheet.value, cliente, seen, inFlight })
  }
  if (step === 'ignore') return
  showNote(botNote(event))
  if (step === 'apply' && editor) {
    if (editor.pendingMovesCells()) {
      // The person just moved rows or columns: save first; the answer brings this change.
      await save()
      return
    }
    editor.applyRemote(event.mutations)
    seen.add(event.revision)
    sheet.value.revision = event.revision
    if (!editor.hasPending()) editor.markSaved(editor.snapshotText())
    return
  }
  await save()
  await load({ quiet: true })
}

function showNote(text) {
  if (!text) return
  note.value = text
  clearTimeout(noteTimer)
  noteTimer = setTimeout(() => (note.value = ''), 12000)
}

let lastCell = null
let presenceTimer = null
function onSelect(celda) {
  lastCell = celda
  if (presenceTimer) return
  presenceTimer = setTimeout(() => {
    presenceTimer = null
    tellWhere(lastCell)
  }, 1500)
}
function tellWhere(celda) {
  if (!sheet.value) return
  hojasApi('presente', { name: sheet.value.name, celda, cliente }).catch(
    () => {},
  )
}
function onPresence(event) {
  if (!sheet.value || event?.name !== sheet.value.name) return
  if (event.cliente === cliente || !event.cliente) return
  const next = { ...presence.value }
  if (event.celda)
    next[event.cliente] = {
      user_name: event.user_name,
      celda: event.celda,
      at: Date.now(),
    }
  else delete next[event.cliente]
  presence.value = next
}

function flush() {
  if (dirty) save()
}

onMounted(() => {
  socket?.on?.('doco_hoja', onRemote)
  socket?.on?.('doco_hoja_presencia', onPresence)
  window.addEventListener('pagehide', flush)
  clock = setInterval(() => (now.value = Date.now()), 15000)
})
onBeforeUnmount(() => {
  flush()
  if (lastCell) tellWhere(null)
  socket?.off?.('doco_hoja', onRemote)
  socket?.off?.('doco_hoja_presencia', onPresence)
  window.removeEventListener('pagehide', flush)
  clearTimeout(timer)
  clearTimeout(noteTimer)
  clearTimeout(presenceTimer)
  clearInterval(clock)
  editor?.dispose()
  editor = null
})

watch(
  name,
  (value) => {
    if (!value || route.name !== 'Hoja') return
    shown.value = false
    load()
  },
  { immediate: true },
)
</script>
<style scoped>
.hoja-host :deep(.univer-workbench) {
  height: 100%;
}
.hoja-mobile-scroll {
  -webkit-overflow-scrolling: touch;
}
</style>
