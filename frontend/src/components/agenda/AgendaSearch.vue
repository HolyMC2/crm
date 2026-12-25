<template>
  <template v-if="dock">
    <Teleport v-if="docked" :key="`bar-${docked}`" to="#shell-page-tools" defer>
      <label class="dock-pill" data-agenda-search-dock>
        <span class="lucide-search size-5 flex-none" aria-hidden="true" />
        <input
          ref="input"
          v-model="text"
          type="search"
          enterkeyhint="search"
          :placeholder="__('Search in the agenda')"
          :aria-label="__('Search in the agenda')"
          autocomplete="off"
          data-agenda-search-input
          @focus="open = true"
          @keydown.esc.prevent="onEsc"
          @keydown.down.prevent="move(1)"
          @keydown.up.prevent="move(-1)"
          @keydown.enter.prevent="choose(results[active])"
        />
        <button
          v-if="text"
          type="button"
          class="press -ml-1 -mr-3 flex size-10 flex-none items-center justify-center rounded-full"
          :aria-label="__('Clear search')"
          :title="__('Clear search')"
          data-agenda-search-clear
          @pointerdown.prevent
          @click.prevent="clearText"
        >
          <span class="lucide-x size-5" aria-hidden="true" />
        </button>
      </label>
    </Teleport>
    <Teleport
      v-if="docked"
      :key="`panel-${docked}`"
      to="#shell-page-panel"
      defer
    >
      <div ref="dockPanel" class="relative" data-agenda-search-panel>
        <Transition name="tool-scrim">
          <div
            v-if="open"
            class="tool-dock-scrim"
            aria-hidden="true"
            data-agenda-search-scrim
            @click="stop"
          />
        </Transition>
        <ExpandTransition rise>
          <div
            v-if="open && showResults"
            class="tool-dock-panel !block"
            data-agenda-search-results
          >
            <div
              v-if="error"
              role="alert"
              class="flex items-center justify-between gap-3 px-2 py-2"
            >
              <p class="min-w-0 flex-1 text-sm text-ink-red-6">{{ error }}</p>
              <button
                type="button"
                class="press min-h-11 shrink-0 rounded-full px-3 text-sm font-medium text-ink-gray-9"
                data-agenda-search-retry
                @pointerdown.prevent
                @click="retry"
              >
                {{ __('Try again') }}
              </button>
            </div>
            <p
              v-else-if="loading && !results.length"
              class="ag-search__hint"
              role="status"
            >
              {{ __('Searching…') }}
            </p>
            <p v-else-if="!results.length" class="ag-search__hint">
              {{ __('No results in the agenda') }}
            </p>
            <ul v-else class="space-y-0.5" role="listbox">
              <li
                v-for="(row, index) in results"
                :key="rowKey(row)"
                role="option"
                :aria-selected="index === active"
              >
                <button
                  type="button"
                  class="ag-search__row ag-search__row--dock state-layer"
                  :class="{ 'is-active': index === active }"
                  @pointerdown.prevent
                  @mouseenter="active = index"
                  @click="choose(row)"
                >
                  <span
                    class="ag-search__dot"
                    :style="{ background: dotColor(row) }"
                  />
                  <span class="min-w-0 flex-1">
                    <span class="block truncate font-medium text-ink-gray-9">{{
                      row.title
                    }}</span>
                    <span
                      v-if="sourceNote(row)"
                      class="block truncate text-xs text-ink-gray-6"
                      >{{ sourceNote(row) }}</span
                    >
                  </span>
                  <span class="shrink-0 text-xs text-ink-gray-6">{{
                    when(row)
                  }}</span>
                </button>
              </li>
            </ul>
          </div>
        </ExpandTransition>
        <button
          v-if="searchAll && open"
          type="button"
          class="state-layer relative flex min-h-11 w-full items-center gap-3 bg-[var(--muelle-surface-container)] px-5 py-2.5 text-left text-[0.9375rem] leading-snug text-[var(--muelle-on-surface-variant)]"
          data-agenda-search-all
          @pointerdown.prevent
          @click="goWide"
        >
          <span class="lucide-search size-5 flex-none" aria-hidden="true" />
          <span class="min-w-0 flex-1 break-words">{{
            text.trim()
              ? __('Search «{0}» everywhere', [text.trim()])
              : __('Search everywhere')
          }}</span>
        </button>
      </div>
    </Teleport>
  </template>
  <div v-else ref="rootEl" class="ag-search" :class="{ 'is-open': open }">
    <button
      v-if="!open"
      type="button"
      class="ag-search__btn"
      :aria-label="__('Search in the agenda')"
      :title="__('Search in the agenda')"
      @click="start"
    >
      <span class="lucide-search h-5 w-5" aria-hidden="true" />
    </button>
    <template v-else>
      <span
        class="lucide-search h-4 w-4 shrink-0 text-ink-gray-6"
        aria-hidden="true"
      />
      <input
        ref="input"
        v-model="text"
        class="ag-search__input"
        :placeholder="__('Search in the agenda')"
        :aria-label="__('Search in the agenda')"
        autocomplete="off"
        data-agenda-search-input
        @keydown.esc.prevent="stop"
        @keydown.down.prevent="move(1)"
        @keydown.up.prevent="move(-1)"
        @keydown.enter.prevent="choose(results[active])"
      />
      <button
        type="button"
        class="ag-search__btn"
        :aria-label="__('Close')"
        @click="stop"
      >
        <span class="lucide-x h-4 w-4" aria-hidden="true" />
      </button>
      <div v-if="showResults" class="ag-search__results">
        <div
          v-if="error"
          role="alert"
          class="flex items-center justify-between gap-2 px-3.5 py-2.5"
        >
          <p class="min-w-0 flex-1 text-xs text-ink-red-6">{{ error }}</p>
          <button
            type="button"
            class="press shrink-0 rounded-full px-2.5 py-1 text-xs font-medium text-ink-gray-9"
            data-agenda-search-retry
            @click="retry"
          >
            {{ __('Try again') }}
          </button>
        </div>
        <p
          v-else-if="loading && !results.length"
          class="ag-search__hint"
          role="status"
        >
          {{ __('Searching…') }}
        </p>
        <p v-else-if="!results.length" class="ag-search__hint">
          {{ __('No results in the agenda') }}
        </p>
        <ul v-else role="listbox">
          <li
            v-for="(row, index) in results"
            :key="rowKey(row)"
            role="option"
            :aria-selected="index === active"
          >
            <button
              type="button"
              class="ag-search__row state-layer"
              :class="{ 'is-active': index === active }"
              @mouseenter="active = index"
              @click="choose(row)"
            >
              <span
                class="ag-search__dot"
                :style="{ background: dotColor(row) }"
              />
              <span class="min-w-0 flex-1">
                <span class="block truncate">{{ row.title }}</span>
                <span
                  v-if="sourceNote(row)"
                  class="block truncate text-xs text-ink-gray-6"
                  >{{ sourceNote(row) }}</span
                >
              </span>
              <span class="shrink-0 text-xs text-ink-gray-6">{{
                when(row)
              }}</span>
            </button>
          </li>
        </ul>
      </div>
    </template>
  </div>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { debounce } from 'frappe-ui'
import ExpandTransition from '@/components/ui/ExpandTransition.vue'
import { uiSearchAll, watchSoftKeyboard } from '@/components/ui/host'
import {
  pageToolsDocked,
  searchDock,
  searchDockActive,
} from '@/components/ui/toolDock'
import {
  calendarKey,
  calendarLabel,
  errorText,
  formatSearchDate,
  searchAgenda,
} from '@/composables/useAgenda'

// Searches every enabled Agenda source and pendientes over the active window.
// On a phone with the command bar (searchDock) the field docks at the thumb.
const props = defineProps({
  locale: { type: String, default: undefined },
  timeZone: { type: String, default: '' },
  window: { type: Object, default: null },
  colorOf: { type: Function, default: null },
  fallbackColor: { type: String, default: '#039be5' },
  dock: { type: Boolean, default: false },
})
const emit = defineEmits(['pick'])

const open = ref(false)
const text = ref('')
const results = ref([])
const loading = ref(false)
const error = ref('')
const active = ref(0)
const input = ref(null)
const rootEl = ref(null)
const dockPanel = ref(null)

const docked = computed(() => props.dock && searchDock.value)
const searchAll = computed(() => uiSearchAll())
const showResults = computed(() => text.value.trim().length >= 2)

watch(
  docked,
  (now, before) => {
    if (now && !before) pageToolsDocked.value += 1
    else if (!now && before) pageToolsDocked.value -= 1
  },
  { immediate: true },
)

const searchActive = computed(
  () => docked.value && (open.value || Boolean(text.value.trim())),
)
watch(
  searchActive,
  (now, before) => {
    if (now && !before) searchDockActive.value += 1
    else if (!now && before) searchDockActive.value -= 1
  },
  { immediate: true },
)

async function start() {
  open.value = true
  await nextTick()
  input.value?.focus()
}

function stop() {
  request++
  open.value = false
  text.value = ''
  results.value = []
  error.value = ''
  loading.value = false
  input.value?.blur()
}

function clearText() {
  request++
  text.value = ''
  results.value = []
  error.value = ''
  loading.value = false
  input.value?.focus()
}

function onEsc() {
  if (text.value) clearText()
  else stop()
}

function goWide() {
  const run = searchAll.value
  if (!run) return
  const query = text.value.trim()
  stop()
  run(query)
}

let request = 0
async function execute(query) {
  const mine = ++request
  loading.value = true
  error.value = ''
  try {
    const answer = await searchAgenda(query, {
      start: props.window?.start,
      end: props.window?.end,
    })
    if (mine === request) {
      results.value = answer?.results || []
      active.value = 0
    }
  } catch (err) {
    if (mine === request) {
      results.value = []
      error.value = errorText(err)
    }
  } finally {
    if (mine === request) loading.value = false
  }
}

const run = debounce((query) => execute(query), 250)

function retry() {
  const query = text.value.trim().slice(0, 80)
  if (query.length < 2) return
  execute(query)
}

watch(text, (value) => {
  const query = value.trim()
  if (query.length < 2) {
    request++
    results.value = []
    error.value = ''
    loading.value = false
    return
  }
  run(query.slice(0, 80))
})

function dockArea() {
  const bar = input.value?.closest('#shell-page-tools')?.parentElement
  return {
    contains: (el) =>
      Boolean(el && (bar?.contains(el) || dockPanel.value?.contains(el))),
    addEventListener: (...args) => bar?.addEventListener(...args),
    removeEventListener: (...args) => bar?.removeEventListener(...args),
  }
}

let unwatchKeyboard = null
watch(
  [input, docked],
  ([el, isDocked]) => {
    unwatchKeyboard?.()
    unwatchKeyboard =
      el && isDocked
        ? watchSoftKeyboard({
            input: el,
            within: dockArea(),
            onHide: () => {
              if (!text.value.trim()) stop()
              else input.value?.blur()
            },
          })
        : null
  },
  { flush: 'post' },
)

onBeforeUnmount(() => {
  request++
  unwatchKeyboard?.()
  if (docked.value) pageToolsDocked.value -= 1
  if (searchActive.value) searchDockActive.value -= 1
})

function move(step) {
  if (!results.value.length) return
  active.value =
    (active.value + step + results.value.length) % results.value.length
}

function choose(row) {
  if (!row) return
  emit('pick', row)
  stop()
}

function rowKey(row) {
  return `${row.source || 'Event'}:${row.id}`
}

function dotColor(row) {
  if (props.colorOf) return props.colorOf(row)
  return row.color || props.fallbackColor
}

function sourceNote(row) {
  const key = calendarKey(row)
  const label =
    key === 'Event'
      ? ''
      : calendarLabel(row.source === 'Event' ? key : row.source)
  const extra = row.practitionerName || row.location || row.referenceLabel || ''
  return [label, extra].filter(Boolean).join(' · ')
}

function when(row) {
  return formatSearchDate(row, props.timeZone, props.locale)
}

defineExpose({ start, stop })
</script>
<style scoped>
.ag-search {
  position: relative;
  display: flex;
  align-items: center;
}
.ag-search.is-open {
  gap: 6px;
  width: min(360px, 40vw);
  height: 40px;
  padding: 0 4px 0 12px;
  border-radius: 999px;
  background: var(--surface-gray-2);
}
.ag-search__btn {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 999px;
  color: var(--ink-gray-7);
}
.ag-search.is-open .ag-search__btn {
  width: 32px;
  height: 32px;
}
.ag-search__btn:hover {
  background: var(--surface-gray-3);
}
.ag-search__input {
  flex: 1 1 auto;
  min-width: 0;
  height: 36px;
  padding: 0;
  border: 0;
  background: transparent;
  font-size: 0.875rem;
  color: var(--ink-gray-9);
  box-shadow: none;
  outline: none;
}
.ag-search__results {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  right: 0;
  z-index: 70;
  max-height: 360px;
  overflow-y: auto;
  padding: 6px 0;
  border-radius: 12px;
  background: var(--surface-elevation-2, var(--surface-base));
  box-shadow:
    0 10px 30px -6px rgba(0, 0, 0, 0.35),
    0 0 0 1px var(--outline-gray-1);
}
.ag-search__hint {
  padding: 10px 16px;
  font-size: 0.8125rem;
  color: var(--ink-gray-6);
}
.ag-search__row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  padding: 6px 14px;
  font-size: 0.875rem;
  text-align: left;
  color: var(--ink-gray-8);
}
.ag-search__row--dock {
  min-height: 48px;
  border-radius: 12px;
  padding: 8px 12px;
}
.ag-search__row.is-active {
  background: var(--surface-gray-2);
}
.ag-search__dot {
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: 999px;
}
</style>
