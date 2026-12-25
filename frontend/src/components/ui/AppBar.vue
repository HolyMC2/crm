<!-- Vendored from muelle/workspace/packages/ui@0.9.0 (79217bbcadd2). DO NOT EDIT: change the package, then run its scripts/vendor.mjs against this directory. -->
<template>
  <!-- The one phone top app bar (Shell SPEC §2.2.1), grown from PowerAppBar:
       up/back · title (optionally a scope picker) · ≤3 icon actions · bell.
       The title wraps to two lines and never collapses to a letter: when the
       icons leave it too little room it moves to its own row (M3 medium bar).
       Beside a back arrow the title, its count and its chevron share the row
       only on one line. A bar with no title (a record whose name is its hero)
       never gives the title a row.
       A record's island (`island`) follows the name from 768 px. No rule under
       it: the bar is 64 px of the page's own surface. -->
  <header
    ref="bar"
    v-bind="$attrs"
    class="sticky top-0 z-20 bg-surface-base pt-[env(safe-area-inset-top)]"
    data-appbar
  >
    <div class="flex min-h-16 items-center gap-1 px-1 py-1">
      <template v-if="selecting">
        <button
          type="button"
          :class="ICON_BUTTON"
          :aria-label="t('Clear selection')"
          @click="$emit('clear-selection')"
        >
          <span class="lucide-x size-6" aria-hidden="true" />
        </button>
        <p class="min-w-0 flex-1 truncate px-1 text-lg font-semibold">
          {{
            selectedCount === 1
              ? t('1 selected')
              : t('{0} selected', [selectedCount])
          }}
        </p>
        <slot name="selection-actions" />
        <button
          type="button"
          :class="ICON_BUTTON"
          :aria-label="t('Select the visible page')"
          @click="$emit('select-all')"
        >
          <span class="lucide-square-check-big size-6" aria-hidden="true" />
        </button>
      </template>
      <template v-else-if="searchOpen && searchable && !docked">
        <button
          type="button"
          :class="ICON_BUTTON"
          :aria-label="t('Close search')"
          @click="closeSearch"
        >
          <span class="lucide-arrow-left size-6" aria-hidden="true" />
        </button>
        <input
          ref="input"
          :value="search"
          type="search"
          enterkeyhint="search"
          class="ui-focus h-12 min-w-0 flex-1 rounded-full border-0 bg-surface-gray-4 px-4 text-base placeholder:text-[var(--muelle-on-surface-variant)] [&::-webkit-search-cancel-button]:hidden"
          :placeholder="searchLabel || t('Search')"
          :aria-label="searchLabel || t('Search')"
          v-bind="searchInputAttrs"
          data-appbar-search
          @input="onInput"
        />
        <button
          v-if="search"
          type="button"
          :class="ICON_BUTTON"
          :aria-label="t('Clear search')"
          @click="clearSearch"
        >
          <span class="lucide-x size-6" aria-hidden="true" />
        </button>
        <!-- Typing folds the panel so the results show live; this unfolds it over them. -->
        <button
          v-if="search && $slots['search-panel']"
          type="button"
          :class="ICON_BUTTON"
          :aria-label="t('Filters')"
          :aria-pressed="String(!folded)"
          data-appbar-panel-toggle
          @click="togglePanel"
        >
          <span class="lucide-sliders-horizontal size-6" aria-hidden="true" />
        </button>
      </template>
      <template v-else>
        <UiTag
          v-if="back"
          :as="backTarget ? RouterLink : 'button'"
          :to="backTarget || undefined"
          :type="backTarget ? undefined : 'button'"
          :class="ICON_BUTTON"
          :aria-label="backLabel || t('Back')"
          data-appbar-back
          @click="onBack"
        >
          <span class="lucide-arrow-left size-6" aria-hidden="true" />
        </UiTag>
        <div
          v-if="!stacked"
          ref="titleBeside"
          class="flex min-w-0 flex-1"
          :class="island ? 'md:flex-initial' : ''"
        >
          <slot name="title">
            <AppBarTitle v-bind="titleProps" @pick="pick" />
          </slot>
        </div>
        <span v-else class="flex-1" />
        <span
          v-if="loading"
          class="lucide-loader-circle size-5 flex-none animate-spin text-ink-gray-6"
          role="status"
          :aria-label="t('Loading')"
        />
        <div
          ref="icons"
          class="flex flex-none items-center large-text:min-w-0 large-text:flex-initial large-text:flex-wrap large-text:justify-end"
          :class="island && !stacked ? 'md:mr-auto' : ''"
          :data-appbar-island="island ? '' : undefined"
        >
          <slot name="actions" />
          <button
            v-if="searchable && !docked"
            type="button"
            :class="ICON_BUTTON"
            :aria-label="searchLabel || t('Search')"
            data-appbar-search-open
            @click="$emit('update:searchOpen', true)"
          >
            <span class="lucide-search size-6" aria-hidden="true" />
          </button>
          <button
            v-if="selectable"
            type="button"
            :class="ICON_BUTTON"
            :aria-label="selectLabel || t('Select')"
            @click="$emit('start-select')"
          >
            <span class="lucide-square-check-big size-6" aria-hidden="true" />
          </button>
          <component :is="Bell" v-if="Bell" :active="bellActive" />
        </div>
      </template>
    </div>
    <!-- Narrow screens: the title gets its own full-width row. -->
    <div
      v-if="stacked && !selecting && !(searchOpen && searchable && !docked)"
      ref="titleRow"
      class="flex px-1 pb-2"
    >
      <slot name="title">
        <AppBarTitle v-bind="titleProps" @pick="pick" />
      </slot>
    </div>
    <!-- Search open (WhatsApp pattern, Marco 2026-10-28): the page's filters,
         toggles and recent records slide open under the search field, over
         the greyed list. Typing folds the panel so the results show live
         (Marco 2026-11-06); the filters button at the field's end unfolds it
         over them, and an empty field shows it again. The keyboard going away
         or the list scrolling folds it too (host.js watchSoftKeyboard,
         watchListScroll); with nothing typed they end the search. Folded or
         closed, #active keeps what narrows the list in sight as chips. -->
    <Transition name="fade">
      <div
        v-if="panelOpen && !search && !docked"
        class="ui-scrim absolute inset-x-0 top-full h-[100dvh]"
        aria-hidden="true"
        data-appbar-scrim
        @click="closeSearch"
      />
    </Transition>
    <ExpandTransition>
      <div
        v-if="panelOpen && !docked"
        class="max-h-[64dvh] space-y-3 overflow-y-auto overscroll-contain px-4 pb-3 pt-1"
        data-appbar-search-panel
      >
        <slot name="search-panel" :close="closeSearch" />
      </div>
    </ExpandTransition>
    <ExpandTransition>
      <div
        v-if="
          $slots.active &&
          !selecting &&
          (!(searchOpen && searchable) || folded || docked)
        "
        class="px-4 pb-2 empty:hidden"
        data-appbar-active
      >
        <slot name="active" />
      </div>
    </ExpandTransition>
    <!-- What matters in this list, in sight while it scrolls. The search's
         panel takes its room here; docked, that panel hangs over the page. -->
    <ExpandTransition>
      <div
        v-if="$slots.summary && (docked || !panelOpen)"
        class="flex flex-wrap gap-x-6 gap-y-1 px-4 pb-2.5 pt-1 text-xs text-ink-gray-6"
        data-appbar-summary
      >
        <slot name="summary" />
      </div>
    </ExpandTransition>
    <!-- On a phone with the shell's command bar the list's search is the bar's
         pill, at the thumb (Marco 2026-11-23: a search at the top is hard to
         reach, and two searches on one screen are one too many). The field
         narrows the list as it types; the page's filters and recents rise
         above the bar; the row over the bar takes the same words to the
         app's search across everything. -->
    <Teleport v-if="docked" to="#shell-page-tools" defer>
      <label class="dock-pill" data-appbar-dock>
        <span class="lucide-search size-5 flex-none" aria-hidden="true" />
        <input
          ref="input"
          :value="search"
          type="search"
          enterkeyhint="search"
          :placeholder="searchLabel || t('Search')"
          :aria-label="searchLabel || t('Search')"
          v-bind="searchInputAttrs"
          data-appbar-search
          @focus="onDockFocus"
          @input="onInput"
        />
        <button
          v-if="search"
          type="button"
          class="press -ml-1 -mr-3 flex size-10 flex-none items-center justify-center rounded-full"
          :aria-label="t('Clear search')"
          :title="t('Clear search')"
          data-appbar-search-clear
          @click.prevent="clearSearch"
        >
          <span class="lucide-x size-5" aria-hidden="true" />
        </button>
      </label>
      <button
        v-if="searchOpen && $slots['search-panel']"
        type="button"
        class="dock-icon"
        :aria-label="t('Filters')"
        :title="t('Filters')"
        :aria-pressed="String(panelOpen)"
        data-appbar-panel-toggle
        @click="togglePanel"
      >
        <span class="lucide-sliders-horizontal size-6" aria-hidden="true" />
      </button>
    </Teleport>
    <Teleport v-if="docked" to="#shell-page-panel" defer>
      <div ref="dockPanel" class="relative" data-appbar-dock-panel>
        <Transition name="tool-scrim">
          <div
            v-if="panelOpen && !search"
            class="tool-dock-scrim"
            aria-hidden="true"
            data-appbar-scrim
            @click="closeSearch"
          />
        </Transition>
        <ExpandTransition rise>
          <div
            v-if="panelOpen"
            class="tool-dock-panel !block space-y-3"
            data-appbar-search-panel
          >
            <slot name="search-panel" :close="closeSearch" />
          </div>
        </ExpandTransition>
        <button
          v-if="searchAll && searchOpen"
          type="button"
          class="state-layer relative flex min-h-11 w-full items-center gap-3 bg-[var(--muelle-surface-container)] px-5 py-2.5 text-left text-[0.9375rem] leading-snug text-[var(--muelle-on-surface-variant)]"
          data-appbar-search-all
          @pointerdown.prevent
          @click="goWide"
        >
          <span class="lucide-search size-5 flex-none" aria-hidden="true" />
          <span class="min-w-0 flex-1 break-words">{{
            search
              ? t('Search «{0}» everywhere', [search])
              : t('Search everywhere')
          }}</span>
        </button>
      </div>
    </Teleport>
    <!-- The title's scope sheet: the lists (or views) this screen can show. -->
    <BottomSheet
      v-if="scopes.length && sheetUsed"
      v-model:open="scopeSheet"
      :title="scopeTitle || t('Choose a list')"
      flush
    >
      <nav class="px-2 pb-3" :aria-label="scopeTitle || t('Choose a list')">
        <button
          v-for="entry in scopes"
          :key="entry.value"
          type="button"
          class="state-layer flex min-h-12 w-full items-center gap-3 rounded-8 px-4 text-left text-base"
          :class="
            scope === entry.value
              ? 'bg-[var(--muelle-secondary-container)] font-semibold text-[var(--muelle-on-secondary-container)]'
              : ''
          "
          :aria-current="scope === entry.value ? 'true' : undefined"
          @click="choose(entry.value)"
        >
          <span
            v-if="entry.icon"
            :class="[entry.icon, 'size-5 flex-none opacity-70']"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 break-words">{{ entry.label }}</span>
          <span
            v-if="entry.count !== undefined && entry.count !== null"
            class="tabular-nums font-normal"
            >{{ entry.count }}</span
          >
        </button>
      </nav>
    </BottomSheet>
  </header>
</template>
<script setup>
import { t } from './host'
import {
  computed,
  defineAsyncComponent,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useSlots,
  watch,
} from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import ExpandTransition from './ExpandTransition.vue'
import {
  canReturnToReferrer,
  uiBell,
  uiSearchAll,
  watchListScroll,
  watchSoftKeyboard,
} from './host'
import { pageToolsDocked, searchDock, searchDockActive } from './toolDock'
import UiTag from './UiTag'

// The scope sheet loads on its first open: the shell header renders this bar
// on every page, and the sheet (reka Dialog) would otherwise sit in the entry
// chunk (budget 180 KB gzip).
const BottomSheet = defineAsyncComponent(() => import('./BottomSheet.vue'))

// 48 px, with the kit's state layer (.press): its hover is for a pointer only, since a tap
// leaves :hover on the button it landed on and the next page's arrow would show as pressed.
const ICON_BUTTON =
  'press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7'

// The docked search renders beside the header (Teleports), so the page's
// attributes (class, style, data-testid) go on the header itself.
defineOptions({ inheritAttrs: false })
const props = defineProps({
  title: { type: String, default: '' },
  /** Where the title sits, in one short line above it: the module («Cobranza»). */
  context: { type: String, default: '' },
  count: { type: [Number, String], default: undefined },
  /** Up/back: a route location (up to the parent list), or true for history back. */
  back: { type: [Boolean, String, Object], default: false },
  backLabel: { type: String, default: '' },
  /** With entries, the title opens a sheet to switch list: [{ value, label, count?, icon? }]. */
  scopes: { type: Array, default: () => [] },
  scope: { type: String, default: '' },
  scopeTitle: { type: String, default: '' },
  /** The title opens the page's own sheet instead (emits `pick`): a list's «Vistas». */
  picker: { type: Boolean, default: false },
  pickerOpen: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  searchable: { type: Boolean, default: false },
  search: { type: String, default: '' },
  searchOpen: { type: Boolean, default: false },
  searchLabel: { type: String, default: '' },
  selectable: { type: Boolean, default: false },
  selectLabel: { type: String, default: '' },
  selecting: { type: Boolean, default: false },
  selectedCount: { type: Number, default: 0 },
  /** The Avisos bell is part of every bar; turn it off only where the bar is inside a sheet. */
  bell: { type: Boolean, default: true },
  /** The bell's «you are here» state, on the Avisos page itself. */
  bellActive: { type: Boolean, default: false },
  /** false: the title stays beside the back arrow and truncates (a drill-down
   *  record keeps arrow and name on one line, M3 small bar) until the icons
   *  leave it less than TITLE_MIN; then it takes its own row like any title. */
  stack: { type: Boolean, default: true },
  /** The actions are a record's island (reach, bolt, «⋯»): from 768 px they
   *  follow the title and the spare width trails them, so on a wide desk they
   *  stay by the name; the phone keeps them at the edge, in thumb reach. */
  island: { type: Boolean, default: false },
  /** Extra attributes for the search field (a page's own hook, e.g. data-power-search). */
  searchInputAttrs: { type: Object, default: () => ({}) },
})
const emit = defineEmits([
  'back',
  'update:scope',
  'pick',
  'update:search',
  'update:searchOpen',
  'start-select',
  'select-all',
  'clear-selection',
])

const router = useRouter()
const input = ref(null)
const bar = ref(null)
const icons = ref(null)
const scopeSheet = ref(false)
const sheetUsed = ref(false)
watch(scopeSheet, (open) => {
  if (open) sheetUsed.value = true
})
const stacked = ref(false)

const Bell = computed(() => (props.bell ? uiBell() : null))
const backTarget = computed(() =>
  props.back && props.back !== true ? props.back : null,
)
const pickable = computed(() => props.picker || props.scopes.length > 0)
function pick() {
  if (props.picker) emit('pick')
  else scopeSheet.value = true
}
const titleProps = computed(() => ({
  title: props.title,
  context: props.context,
  count: props.count,
  pickable: pickable.value,
  open: props.picker ? props.pickerOpen : scopeSheet.value,
  pickLabel: props.scopeTitle || t('Choose a list'),
  // A top-level bar is the page's heading: its title takes display size.
  large: !props.back,
}))

function onBack(event) {
  emit('back', event)
  if (backTarget.value || event.defaultPrevented) return
  if (window.history.state?.back) router.back()
  else if (returnsToReferrer()) window.history.back()
  else router.push('/')
}
// A page opened from another page of this origin (the Desk, another app) has no router entry
// behind it, so the arrow would send it home. Its previous browser entry is that page.
function returnsToReferrer() {
  return canReturnToReferrer({
    referrer: document.referrer,
    origin: window.location.origin,
    historyLength: window.history.length,
  })
}
function choose(value) {
  scopeSheet.value = false
  emit('update:scope', value)
}
const slots = useSlots()
// The list's search docks into the phone command bar while the shell offers it
// (ui/toolDock searchDock); a selection keeps the top bar's own row.
const docked = computed(
  () => props.searchable && searchDock.value && !props.selecting,
)
watch(
  docked,
  (now, before) => {
    if (now && !before) pageToolsDocked.value += 1
    else if (!now && before) pageToolsDocked.value -= 1
  },
  { immediate: true },
)
const dockPanel = ref(null)
const searchAll = computed(() => uiSearchAll())
function onDockFocus() {
  if (!props.searchOpen) emit('update:searchOpen', true)
}
// The same words, across everything the app reaches (the shell's palette).
function goWide() {
  const run = searchAll.value
  if (!run) return
  input.value?.blur()
  run(props.search)
}
// The panel folded away: typing folds it so the results show live, the
// keyboard going folds it, the filters button unfolds it over the results,
// and an empty field shows it again.
const folded = ref(Boolean(props.search))
const panelOpen = computed(
  () =>
    props.searchOpen &&
    props.searchable &&
    !props.selecting &&
    !folded.value &&
    Boolean(slots['search-panel']),
)
const searchActive = computed(
  () => docked.value && (Boolean(props.search) || panelOpen.value),
)
watch(
  searchActive,
  (now, before) => {
    if (now && !before) searchDockActive.value += 1
    else if (!now && before) searchDockActive.value -= 1
  },
  { immediate: true },
)
function closeSearch() {
  emit('update:searchOpen', false)
  if (props.search) emit('update:search', '')
}
function clearSearch() {
  emit('update:search', '')
  input.value?.focus()
}
function onInput(event) {
  const value = event.target.value
  folded.value = value !== ''
  emit('update:search', value)
}
// Unfolded, the keyboard leaves the panel its room; folded, the field types.
function togglePanel() {
  folded.value = !folded.value
  if (folded.value) input.value?.focus()
  else input.value?.blur()
}
// The worker moved on (the keyboard went, the list scrolled): nothing typed
// ends the search (the title and the active chips come back); a query stays
// in the field over its results, panel folded.
function fold() {
  if (!slots['search-panel']) return
  if (!props.search) {
    closeSearch()
    return
  }
  folded.value = true
  input.value?.blur()
}
watch(
  () => props.search,
  (value) => {
    folded.value = Boolean(value)
  },
)
let unwatchKeyboard = null
watch(
  input,
  (el) => {
    unwatchKeyboard?.()
    unwatchKeyboard = el
      ? watchSoftKeyboard({
          input: el,
          within: docked.value ? dockArea() : bar.value,
          onHide: fold,
        })
      : null
  },
  { flush: 'post' },
)
// Docked, the field and its panel live in the shell's bar: taps and scrolls
// there are the search's own, not the worker moving on.
function dockArea() {
  const tools = input.value?.closest('#shell-page-tools')?.parentElement
  return {
    contains: (el) =>
      Boolean(
        el &&
          (tools?.contains(el) ||
            dockPanel.value?.contains(el) ||
            bar.value?.contains(el)),
      ),
    addEventListener: (...args) => tools?.addEventListener(...args),
    removeEventListener: (...args) => tools?.removeEventListener(...args),
  }
}
function withinSearch(el) {
  return docked.value ? dockArea().contains(el) : bar.value?.contains(el)
}
let listScroll = null
onMounted(() => {
  listScroll = watchListScroll({
    within: { contains: withinSearch },
    onScroll: fold,
  })
  if (panelOpen.value) listScroll.arm()
})
watch(panelOpen, (open) => (open ? listScroll?.arm() : listScroll?.disarm()))
watch(
  () => props.searchOpen,
  (open) => {
    folded.value = Boolean(props.search)
    if (open) nextTick(() => input.value?.focus())
  },
  { immediate: true },
)

// The title gets its own row (M3 medium bar) when the icons leave it too
// little room, or when it does not fit beside them: a top-level title may wrap
// to two lines there, a back title (with its count and chevron) only takes
// one. Too little room is 9.5rem for a top-level title (at 22px a narrower
// slot breaks «Por comprar» one word per line) and, beside a back arrow, about
// eleven letters: 7.75rem at 22px, 6.7rem on a phone under 360px, where the
// title is 19px.
const titleMin = () =>
  (props.back ? (barWidth < 360 ? 107 : 124) : 152) * textSize
// Average glyph width, Archivo semibold at the title width (92 %) and 22px,
// the size of both titles: the estimate where the title's own width is not
// measured (a custom #title, no layout).
const charPx = () => 11.5 * textSize
// How much larger than usual the person's text is (rem follows it).
let textSize = 1
let observer = null
let observedTitle = null
// The widths come from the ResizeObserver, whose callback runs after layout
// (free reads); a loading or stack change reuses them, so it never forces a
// layout of its own.
let barWidth = 0
let iconsWidth = 0
// The title's width on one line: its words and count as they render, added
// up over the lines they wrap to, so it is the same wrapped or not.
let titleWidth = 0
const titleBeside = ref(null)
const titleRow = ref(null)
const heading = () =>
  (titleBeside.value || titleRow.value)?.querySelector('[data-appbar-title]') ||
  null
function measureTitle() {
  const el = heading()
  titleWidth = 0
  if (!el || typeof document.createRange !== 'function') return
  const range = document.createRange()
  if (typeof range.getClientRects !== 'function') return
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    range.selectNodeContents(node)
    for (const rect of range.getClientRects()) titleWidth += rect.width
  }
  // the count's ml-1
  if (titleWidth && hasCount()) titleWidth += 4
}
const hasCount = () =>
  props.count !== undefined && props.count !== null && props.count !== ''
function fit() {
  if (!barWidth || !icons.value) return
  // Nothing to title (a record whose name is its hero): no row for it.
  if (!props.title && !props.context && !hasCount() && !slots.title) {
    stacked.value = false
    return
  }
  // 40: the row's padding and gaps, and the title's own padding.
  const used =
    iconsWidth + (props.back ? 48 : 0) + (props.loading ? 24 : 0) + 40
  const room = barWidth - used
  const text = `${props.title} ${props.count ?? ''}`.trim()
  const chevron = pickable.value ? 24 : 0
  // Beside a back arrow the title, its count and its chevron fit on one line
  // or take their own row, where they may wrap.
  if (props.back && props.stack) {
    const line = (titleWidth || text.length * charPx()) + chevron
    stacked.value = room < titleMin() || line > room
    return
  }
  const needed = text.length * charPx() + chevron
  stacked.value = room < titleMin() || (props.stack && needed > room * 2 * 0.9)
}
function measure() {
  textSize = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1
  barWidth = bar.value?.clientWidth || 0
  iconsWidth = icons.value?.offsetWidth || 0
  measureTitle()
  fit()
}
// The icons mount only in the normal mode (not while selecting or
// searching): observe them whenever they (re)appear, and measure once now so
// the first paint has the right rows (one layout per mount; the observer
// keeps the widths current from then on).
watch(
  icons,
  (el) => {
    observer?.disconnect()
    observedTitle = null
    if (typeof ResizeObserver !== 'undefined' && bar.value) {
      observer = new ResizeObserver(measure)
      observer.observe(bar.value)
      if (el) observer.observe(el)
      observedTitle = heading()
      if (observedTitle) observer.observe(observedTitle)
    }
    measure()
  },
  { flush: 'post' },
)
// The title's box is watched too: new words, or the font arriving, change it.
watch(
  [titleBeside, titleRow],
  () => {
    const el = heading()
    if (el === observedTitle) return
    if (observedTitle) observer?.unobserve(observedTitle)
    observedTitle = el
    if (el) observer?.observe(el)
  },
  { flush: 'post' },
)
watch(() => [props.loading, props.back, props.stack], fit, { flush: 'post' })
watch(
  () => [props.title, props.count],
  () => {
    measureTitle()
    fit()
  },
  { flush: 'post' },
)
onBeforeUnmount(() => {
  observer?.disconnect()
  unwatchKeyboard?.()
  listScroll?.stop()
  if (docked.value) pageToolsDocked.value -= 1
  if (searchActive.value) searchDockActive.value -= 1
})

// The title: plain, or a button that opens the scope sheet.
const AppBarTitle = (attrs, { emit: emitTitle }) => {
  const count =
    attrs.count !== undefined && attrs.count !== null && attrs.count !== ''
      ? h(
          'span',
          { class: 'num ml-1 whitespace-nowrap font-normal text-ink-gray-6' },
          `(${attrs.count})`,
        )
      : null
  const heading = h(
    'span',
    {
      class: [
        'title-face line-clamp-2 break-words font-semibold leading-tight [text-wrap:balance]',
        // 22 px at the top of a list and beside a back arrow alike; a step
        // down on the narrowest phones.
        attrs.large
          ? 'text-3xl max-[359px]:text-2xl'
          : 'text-[1.375rem] max-[359px]:text-2xl',
      ],
      'data-appbar-title': '',
    },
    [attrs.title, count],
  )
  const context = attrs.context
    ? h(
        'span',
        { class: 'truncate text-sm leading-tight text-ink-gray-6' },
        attrs.context,
      )
    : null
  const text = h('span', { class: 'flex min-w-0 flex-col' }, [context, heading])
  if (!attrs.pickable)
    return h('div', { class: 'flex min-h-12 min-w-0 items-center px-3' }, [
      text,
    ])
  return h(
    'button',
    {
      type: 'button',
      class:
        'state-layer flex min-h-12 min-w-0 items-center gap-1 rounded-7 px-3 text-left',
      'aria-haspopup': 'dialog',
      'aria-expanded': String(!!attrs.open),
      title: attrs.pickLabel,
      onClick: () => emitTitle('pick'),
    },
    [
      text,
      h('span', {
        class: 'lucide-chevron-down size-5 flex-none text-ink-gray-6',
        'aria-hidden': 'true',
      }),
    ],
  )
}
AppBarTitle.props = [
  'title',
  'context',
  'count',
  'pickable',
  'open',
  'pickLabel',
  'large',
]
AppBarTitle.emits = ['pick']
</script>
