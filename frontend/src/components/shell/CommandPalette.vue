<template>
  <div
    ref="dialog"
    class="palette-in fixed inset-0 z-50 flex justify-center sm:items-start sm:pt-[12vh]"
    role="dialog"
    aria-modal="true"
    data-shell-layer="palette"
    :data-mode="activeMode"
    :aria-label="__('Command palette')"
  >
    <!-- One search dialog, two modes (Muelle keyboard standard): ⌘K / Ctrl+K
         «Buscar o ir a…» and ⌘G / Ctrl+G «Buscar registros». The other key or
         chip switches modes here and keeps the typed text. -->
    <div class="absolute inset-0 bg-black/30" @click="close" />
    <div
      data-palette-panel
      class="relative flex h-full w-full flex-col bg-surface-base sm:h-auto sm:max-h-[70vh] sm:w-[640px] sm:rounded-7 sm:shadow-2xl"
    >
      <div
        class="flex items-center gap-1.5 px-3 pt-[calc(env(safe-area-inset-top)+0.5rem)] sm:pt-2"
        role="group"
        :aria-label="__('Search')"
      >
        <button
          v-for="chip in chips"
          :key="chip.mode"
          type="button"
          class="flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm"
          :class="
            chip.mode === activeMode
              ? 'bg-surface-gray-3 font-semibold text-ink-gray-9'
              : 'text-ink-gray-7 hover:bg-surface-gray-2'
          "
          :aria-pressed="chip.mode === activeMode"
          :aria-keyshortcuts="chip.aria"
          :data-palette-mode="chip.mode"
          @click="setMode(chip.mode)"
        >
          {{ chip.label }}
          <kbd
            class="hidden rounded-4 border border-outline-gray-2 px-1 font-sans text-xs font-normal text-ink-gray-6 sm:inline"
            >{{ chip.key }}</kbd
          >
        </button>
      </div>
      <div class="flex items-center gap-2 border-b border-outline-gray-1 px-4">
        <span
          class="lucide-search size-5 flex-none text-ink-gray-6"
          aria-hidden="true"
        />
        <input
          ref="input"
          v-model="raw"
          type="search"
          enterkeyhint="search"
          autocomplete="off"
          class="min-h-14 min-w-0 flex-1 border-0 bg-transparent text-base text-ink-gray-9 placeholder-ink-gray-5 focus:ring-0 [&::-webkit-search-cancel-button]:hidden"
          :placeholder="placeholder"
          :aria-label="placeholder"
          role="combobox"
          aria-autocomplete="list"
          :aria-expanded="flat.length > 0"
          aria-controls="muelle-palette-results"
          :aria-activedescendant="
            flat[cursor] ? `palette-item-${cursor}` : undefined
          "
        />
        <button
          class="flex size-11 flex-none items-center justify-center rounded-6 text-sm text-ink-gray-6"
          :aria-label="__('Close')"
          @click="close"
        >
          <span class="hidden sm:inline">Esc</span>
          <span class="lucide-x size-5 sm:hidden" aria-hidden="true" />
        </button>
      </div>
      <div
        id="muelle-palette-results"
        role="listbox"
        class="min-h-0 flex-1 overflow-y-auto py-2"
      >
        <template
          v-for="section in sections"
          :key="section.group + (section.lead ? ':lead' : '')"
        >
          <div
            v-if="!section.lead"
            class="px-4 pb-1 pt-3 text-sm font-semibold text-ink-gray-6"
          >
            {{ shellT(PALETTE_GROUP_LABELS[section.group]) }}
          </div>
          <button
            v-for="item in section.items"
            :id="`palette-item-${flat.indexOf(item)}`"
            :key="(item.source || '') + item.id"
            role="option"
            tabindex="-1"
            :aria-selected="flat.indexOf(item) === cursor"
            class="flex min-h-12 w-full items-center gap-3 px-4 text-left"
            :class="flat.indexOf(item) === cursor ? 'bg-surface-gray-2' : ''"
            @mousemove="cursor = flat.indexOf(item)"
            @click="choose(item)"
          >
            <span
              :class="[
                item.icon || 'lucide-circle-dot',
                'size-4 flex-none text-ink-gray-6',
              ]"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm text-ink-gray-9">{{
                item.title
              }}</span>
              <span
                v-if="item.subtitle"
                class="block truncate text-xs text-ink-gray-6"
                >{{ item.subtitle }}</span
              >
            </span>
            <kbd
              v-if="keyShown(item)"
              class="hidden flex-none rounded-4 border border-outline-gray-2 px-1.5 font-sans text-xs text-ink-gray-6 sm:inline"
              >{{ keyLabel(item.shortcut) }}</kbd
            >
            <span
              v-if="item.external || item.scanPick || item.desk"
              class="lucide-arrow-up-right size-3.5 flex-none text-ink-gray-5"
              :title="__('Opens in another app')"
              aria-hidden="true"
            />
          </button>
        </template>
        <p
          v-if="searching"
          role="status"
          class="px-4 py-2 text-sm text-ink-gray-6"
        >
          {{ __('Searching…') }}
        </p>
        <p
          v-else-if="query.kind !== 'empty' && !flat.length && !asking"
          class="px-4 py-6 text-center text-sm text-ink-gray-6"
        >
          {{ __('Nothing matches «{0}».', [query.text]) }}
        </p>
      </div>
      <div
        class="hidden border-t border-outline-gray-1 px-4 py-2 text-xs text-ink-gray-6 sm:block"
        data-testid="palette-footer"
      >
        {{ shellT(PALETTE_FOOTER) }}
      </div>
    </div>
  </div>
</template>
<script>
import { hasStoredReach, loadPaletteReach } from '@/utils/paletteReach'
import { loadProductIndex } from '@/utils/productIndex'
import { moduleEnabled } from '@/vendor/muelle-shell/contracts'
import { shellBoot } from '@/composables/muelleShell'

// This module loads in idle time after the first route (MuelleShell). A
// browser that keeps no reach yet reads it then, so the first ⌘K already has
// its lists, reports and Desk rows; later visits open on the kept copy.
if (!hasStoredReach()) loadPaletteReach()
// The worker's products come to this device the same way, so the first ⌘K
// already ranks them on the keystroke (utils/productIndex).
const warmProducts = () => {
  if (moduleEnabled(shellBoot.value, 'productos')) loadProductIndex()
}
warmProducts()
</script>
<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { toast } from 'frappe-ui'
import { openAssistant } from '@/components/assistant/useAssistant'
import { openCamera } from '@/components/captura/cameraDoor'
import { openScan } from '@/components/escaneo/scanDoor'
import { openHelpSheet } from './helpDoor'
import { useRouter } from 'vue-router'
import {
  PALETTE_DEBOUNCE_MS,
  PALETTE_FOOTER,
  PALETTE_GROUP_LABELS,
  PALETTE_MODES,
  PALETTE_MODE_COPY,
  PALETTE_MODE_KEYS,
  federatedSearch,
  groupPaletteItems,
  parsePaletteQuery,
  providersFor,
  SHELL_MODULES,
  DESK_PREFIXES,
  pushRecent,
  safeReturn,
} from '@/vendor/muelle-shell/contracts'
import {
  moduleKeyFor,
  openSalesSettings,
  shellModules,
} from '@/composables/muelleShell'
import { scanPickHref, siblingHref } from '@/composables/shellRail'
import {
  createShellProviders,
  instantRows,
  loadRecent,
  orderPaletteSections,
  recentWithVisits,
  resolveRecent,
  saveRecent,
  statesToShow,
  toRecentRef,
} from '@/utils/shellPalette'
import { takeVisits } from '@/utils/visited'
import { useShellTheme } from '@/composables/shellTheme'
import { runRecordAction } from '@/composables/recordActions'
import { letterHintsOn } from '@/composables/letterHintsSwitch'
import {
  closeSheet,
  installSheetHistory,
  openSheet,
  settle,
} from '@/components/ui/sheetHistory'
import {
  ariaKeys,
  keyLabel,
  openShortcutSheet,
  pageShortcuts,
  shellCreate,
  shellKeymap,
  shellT,
  useShellLayer,
} from '@/composables/shellKeyboard'

const props = defineProps({
  modelValue: Boolean,
  /** 'all' (⌘K «Buscar o ir a…») or 'records' (⌘G «Buscar registros»). */
  mode: { type: String, default: 'all' },
  /** Bumped when the open dialog's key is pressed again: refocus the input. */
  focusKey: { type: Number, default: 0 },
  /** Words the palette opens with: a list search taken across everything. */
  text: { type: String, default: '' },
})
const emit = defineEmits(['update:modelValue', 'update:mode'])
const router = useRouter()
// Back (the phone's button or gesture) closes the palette and stays on the
// page: like a sheet, the open palette owns one history entry
// (components/ui/sheetHistory). Without it, back left the page, and an
// installed app with nothing behind it closed.
installSheetHistory(router)
const historyToken = `palette-${Math.random().toString(36).slice(2)}`
let inHistory = true
openSheet(historyToken, () => {
  inHistory = false
  close()
})
function leaveHistory() {
  if (!inHistory) return
  inHistory = false
  closeSheet(historyToken)
}
const { setTheme } = useShellTheme()
const dialog = ref(null)
const input = ref(null)
// An open palette makes sure the product list is on the device, and current.
warmProducts()
const raw = ref(props.text)
const cursor = ref(0)
const states = ref([])
const searching = ref(false)
// Recientes: what the palette opened, and the record pages opened since.
const visits = takeVisits(router.currentRoute.value.path)
let recentRefs = recentWithVisits(loadRecent(), visits)
if (visits.length) saveRecent(recentRefs)
// Shown only once the server confirms read access to each record.
const recent = ref([])
resolveRecent(recentRefs, shellBoot.value).then((items) => {
  if (items === null) return
  recent.value = items
  recentRefs = items.map(toRecentRef)
  saveRecent(recentRefs)
})
// A provider marked `local` (actions, places, Listas, Reportes, Desk) answers
// from memory on every keystroke; one that asks the server waits until the
// typing pauses for PALETTE_DEBOUNCE_MS. A provider with `instant` (Productos)
// shows what the device knows on the keystroke while its `search` asks.
const pause = (ms, signal) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true },
    )
  })
const providers = createShellProviders({
  boot: shellBoot,
  modules: shellModules,
}).map((provider) =>
  provider.local
    ? provider
    : {
        ...provider,
        async search(query, signal) {
          if (query.kind !== 'empty') await pause(PALETTE_DEBOUNCE_MS, signal)
          return signal.aborted ? [] : provider.search(query, signal)
        },
      },
)
const activeMode = computed(() =>
  PALETTE_MODES.includes(props.mode) ? props.mode : 'all',
)
// «Todo»: the catalog's bare «All» is «Todos» (contract copy for es, else a context).
const chips = computed(() =>
  PALETTE_MODES.map((value) => ({
    mode: value,
    label:
      value === 'all'
        ? shellT(PALETTE_MODE_COPY[value].chip, [], 'Palette mode')
        : shellT(PALETTE_MODE_COPY[value].chip),
    key: keyLabel(PALETTE_MODE_KEYS[value]),
    aria: ariaKeys(PALETTE_MODE_KEYS[value]),
  })),
)
// A row shows its key only when the shell answers it everywhere (go-to, Alt+H);
// «c» only on the create action of the module the worker is in (what «c» runs).
const answered = computed(
  () =>
    new Set(
      shellKeymap(shellModules.value)
        .filter((shortcut) => shortcut.context === 'global')
        .flatMap((shortcut) => shortcut.keys),
    ),
)
function keyShown(item) {
  if (item.shortcut === 'c') return shellCreate.value?.id === item.id
  // A record action's key: only while the page answers it (keyed and enabled).
  if (item.action === 'record')
    return pageShortcuts.value.extra.some(
      (shortcut) =>
        shortcut.id === `record.${item.args?.id}` &&
        shortcut.keys.includes(item.shortcut),
    )
  return answered.value.has(item.shortcut)
}
const placeholder = computed(() =>
  shellT(PALETTE_MODE_COPY[activeMode.value].placeholder),
)
const query = computed(() => parsePaletteQuery(raw.value))
// Records mode shows Registros, plus Recientes while the input is empty
// (order: orderPaletteSections).
const sections = computed(() => {
  const empty = query.value.kind === 'empty'
  const grouped = empty
    ? groupPaletteItems(
        [
          ...states.value,
          { key: 'recent', label: '', status: 'done', items: recent.value },
        ],
        activeMode.value,
      )
    : groupPaletteItems(states.value, activeMode.value)
  return orderPaletteSections(grouped, { empty })
})
const flat = computed(() => sections.value.flatMap((section) => section.items))
// «Nothing matches» waits for every provider: a record search may still answer.
const asking = computed(() =>
  states.value.some(
    (state) => state.status === 'loading' || state.status === 'slow',
  ),
)

let controller = null
watch([raw, activeMode], run, { immediate: true })
async function run() {
  controller?.abort()
  controller = new AbortController()
  const signal = controller.signal
  const current = query.value
  cursor.value = 0
  const answering = providersFor(
    providers,
    current,
    'contactos',
    activeMode.value,
  )
  const known = instantRows(answering, current)
  await federatedSearch(answering, current, {
    signal,
    onUpdate(next) {
      states.value = statesToShow(next, states.value, known, current.text)
      searching.value = next.some((state) => state.status === 'slow')
    },
  })
  if (!signal.aborted) searching.value = false
}

// Closing walks back over the palette's entry at once, so whatever comes next
// (a route, a sheet, another page) lands after that back, not under it.
function close() {
  leaveHistory()
  emit('update:modelValue', false)
}
function focusInput() {
  nextTick(() => input.value?.focus())
}
function setMode(next) {
  if (next !== activeMode.value) emit('update:mode', next)
  focusInput()
}
function choose(item) {
  if (!item) return
  const reference = toRecentRef(item)
  if (reference) {
    recentRefs = pushRecent(recentRefs, reference).map(toRecentRef)
    saveRecent(recentRefs)
  }
  if (item.action === 'theme') setTheme(item.args?.theme)
  if (item.action === 'letters') {
    letterHintsOn.value = !letterHintsOn.value
    toast.success(
      letterHintsOn.value
        ? shellT('Jump with letters is on: press F')
        : shellT('Jump with letters is off'),
    )
  }
  // The calculator's result goes to the clipboard.
  if (item.action === 'copy') copyText(String(item.args?.text ?? ''))
  const href = item.href && safeReturn(`/crm${item.href}`, ['/crm/'])
  // Sibling apps (Escáner, POS…) open with «Volver a …» back to this page.
  const external = item.scanPick
    ? scanPickHref(
        router.currentRoute.value.fullPath,
        moduleLabelFor(router.currentRoute.value),
      )
    : item.external && siblingTarget(item.external)
  // A Desk page (Inmobiliaria's records, a report, a workspace) opens in this
  // tab; Desk takes no way back.
  const desk = item.desk && safeReturn(item.desk, DESK_PREFIXES)
  close()
  // The sheet returns the focus to whatever had it before the palette opened.
  if (item.action === 'shortcuts') openShortcutSheet(previousFocus)
  // The record's action runs once the palette is gone (its focus restored).
  if (item.action === 'record') nextTick(() => runRecordAction(item.args?.id))
  // «Preguntar a Muelle»: the sheet opens over this screen and asks.
  if (item.action === 'assistant')
    nextTick(() => openAssistant({ text: item.args?.text, send: true }))
  // «Escanear documento»: the camera sheet opens over this screen.
  if (item.action === 'camera') nextTick(() => openCamera())
  // «Escanear un código»: the shell's scanner opens over this screen.
  if (item.action === 'scan') nextTick(() => openScan())
  // «Ajustes de Ventas» opens over Ventas (settingsDoors.js).
  if (item.action === 'sales-settings')
    nextTick(() => openSalesSettings(router))
  // In-app help & manual sheet.
  if (item.action === 'help') nextTick(() => openHelpSheet())
  // Support actions from docoSupport (report a problem, my reports).
  if (item.action === 'support')
    nextTick(() => window.docoSupport?.[item.args?.method]?.())
  if (href) router.push(href.replace(/^\/crm/, ''))
  // Another page loads once the back over the palette's entry has landed, so
  // its own back returns here.
  else if (external || desk)
    settle().then(() => window.location.assign(external || desk))
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(__('Copied'))
  } catch {
    // No clipboard here (an insecure page): the result stays on screen to read.
    toast.info(text)
  }
}
function siblingTarget(path) {
  if (!safeReturn(path)) return null
  const current = router.currentRoute.value
  return siblingHref({ path }, current.fullPath, moduleLabelFor(current))
}
function moduleLabelFor(route) {
  const key = moduleKeyFor(route)
  return SHELL_MODULES.find((module) => module.key === key)?.label
}
// Esc, ↑↓ and ↵ answer wherever the focus is while the palette is open; Tab
// stays inside it (shell layer). A focused chip or button takes its own ↵.
function onKeydown(event) {
  if (event.isComposing) return
  const focused = document.activeElement
  if (event.key === 'Escape') close()
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const step = event.key === 'ArrowDown' ? 1 : -1
    cursor.value = Math.max(
      0,
      Math.min(cursor.value + step, flat.value.length - 1),
    )
    if (focused !== input.value) focusInput()
  } else if (event.key === 'Enter') {
    if (
      focused !== input.value &&
      dialog.value?.contains(focused) &&
      focused.matches('button, a[href]')
    )
      return
    choose(flat.value[cursor.value])
  } else return
  event.preventDefault()
  event.stopPropagation()
}
useShellLayer(dialog, { onKeydown })
const previousFocus = document.activeElement
watch(() => props.focusKey, focusInput)
onMounted(focusInput)
onBeforeUnmount(() => {
  // The shell closed it (the help key opens the shortcuts in its place).
  leaveHistory()
  controller?.abort()
  previousFocus?.focus?.()
})
</script>
