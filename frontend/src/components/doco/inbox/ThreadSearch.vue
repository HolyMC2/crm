<!--
  In-thread search (spec 2.7). A floating bar over the conversation that finds
  matches WITHIN the loaded messages by walking the rendered bubbles — no
  upstream data-flow changes, works on whatever pages are in the DOM. Navigation
  scrolls match-to-match with a temporary ring highlight; nothing in the thread
  DOM is mutated (Vue re-renders stay safe). Matching is case- and diacritic-
  insensitive (utils/threadSearch). Long threads beyond the loaded pages are out
  of scope for v1 — the bar says «en lo cargado» so the operator knows.
-->
<template>
  <div
    v-if="open"
    class="absolute left-1/2 top-2 z-20 flex w-[min(92%,380px)] -translate-x-1/2 items-center gap-1.5 rounded-7 border border-outline-gray-2 bg-surface-base px-2.5 py-1.5 shadow-lg"
  >
    <LucideSearch class="size-4 flex-none text-ink-gray-5" aria-hidden="true" />
    <input
      ref="inputEl"
      v-model="query"
      class="min-w-0 flex-1 border-0 bg-transparent text-[0.8125rem] text-ink-gray-9 placeholder:text-ink-gray-4 focus:outline-none focus:ring-0"
      :aria-label="__('Buscar en la conversación (solo mensajes cargados)')"
      :placeholder="__('Buscar en lo cargado…')"
      @keydown.enter.prevent="go(1)"
      @keydown.esc.prevent="close"
    />
    <span
      class="flex-none text-[0.6875rem] tabular-nums text-ink-gray-5"
      role="status"
      aria-live="polite"
      :aria-label="
        matches.length
          ? __('resultado {0} de {1}', [current + 1, matches.length])
          : ''
      "
    >
      {{
        matches.length
          ? `${current + 1}/${matches.length}`
          : query.trim().length >= 2
            ? '0'
            : ''
      }}
    </span>
    <button
      class="press flex-none px-1 text-[0.8125rem] text-ink-gray-6 disabled:opacity-40"
      :disabled="!matches.length"
      :aria-label="__('Anterior')"
      @click="go(-1)"
    >
      ↑
    </button>
    <button
      class="press flex-none px-1 text-[0.8125rem] text-ink-gray-6 disabled:opacity-40"
      :disabled="!matches.length"
      :aria-label="__('Siguiente')"
      @click="go(1)"
    >
      ↓
    </button>
    <button
      class="press flex-none px-1 text-[0.9375rem] text-ink-gray-5"
      :aria-label="__('Cerrar búsqueda')"
      @click="close"
    >
      ×
    </button>
  </div>
</template>

<script setup>
import { ref, watch, nextTick, onBeforeUnmount } from 'vue'
import { matchesQuery, stepMatch } from '@/utils/threadSearch'
import LucideSearch from '~icons/lucide/search'

const props = defineProps({
  // the scrollable conversation container to search within (.doco-convo element)
  container: { type: Object, default: null },
})

const open = ref(false)
const query = ref('')
const matches = ref([])
const current = ref(-1)
const inputEl = ref(null)

let _debounce = null
let _lastHighlight = null

function toggle() {
  open.value = !open.value
  if (open.value) nextTick(() => inputEl.value?.focus())
  else close()
}
// Opened from a menu (the chat's ⋮ «Buscar»): the closing menu hands focus
// back to its trigger, so take it once more when that happens.
function show() {
  open.value = true
  nextTick(() => inputEl.value?.focus())
  const reclaim = (event) => {
    if (!event.target?.matches?.('[aria-haspopup="menu"]')) return
    document.removeEventListener('focusin', reclaim)
    if (open.value) inputEl.value?.focus()
  }
  document.addEventListener('focusin', reclaim)
  setTimeout(() => document.removeEventListener('focusin', reclaim), 1000)
}
defineExpose({ toggle, show })

function close() {
  open.value = false
  query.value = ''
  matches.value = []
  current.value = -1
  _clearHighlight()
}

function _clearHighlight() {
  if (_lastHighlight) {
    _lastHighlight.style.boxShadow = ''
    _lastHighlight = null
  }
}

// The message bubbles = the direct per-message wrappers inside the scroller.
// We match on textContent per bubble — no DOM mutation, re-render-safe.
function _bubbles() {
  const root = props.container?.$el || props.container
  if (!root?.querySelectorAll) return []
  // upstream renders one wrapper per message name; fall back to generic blocks
  return Array.from(root.querySelectorAll('[class*="max-w-"]')).filter(
    (el) => el.textContent && el.closest('.doco-convo'),
  )
}

function runSearch() {
  _clearHighlight()
  current.value = -1
  const q = query.value
  if (q.trim().length < 2) {
    matches.value = []
    return
  }
  matches.value = _bubbles().filter((el) => matchesQuery(el.textContent, q))
  if (matches.value.length) go(1)
}

function go(dir) {
  const next = stepMatch(current.value, matches.value.length, dir)
  if (next < 0) return
  current.value = next
  const el = matches.value[next]
  _clearHighlight()
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  el.style.boxShadow = 'inset 0 0 0 2px var(--muelle-accent)'
  _lastHighlight = el
}

watch(query, () => {
  clearTimeout(_debounce)
  _debounce = setTimeout(runSearch, 250)
})

onBeforeUnmount(() => {
  clearTimeout(_debounce)
  _clearHighlight()
})
</script>
