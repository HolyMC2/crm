<template>
  <BottomSheet
    :open="helpSheet.open"
    layer="help"
    :title="__('Help & support')"
    :subtitle="__('Manual, solutions and support')"
    @update:open="(value) => !value && closeHelpSheet()"
  >
    <template #header>
      <div class="relative pb-1">
        <label class="sr-only" for="muelle-help-search">{{
          __('Search manual and solutions…')
        }}</label>
        <span
          class="lucide-search pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-gray-6"
          aria-hidden="true"
        />
        <input
          id="muelle-help-search"
          ref="searchField"
          v-model="query"
          type="search"
          enterkeyhint="search"
          autocomplete="off"
          class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base pl-9 pr-10 text-base text-ink-gray-9 placeholder-ink-gray-5 focus:border-outline-gray-4 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          :placeholder="__('Search manual and solutions…')"
          data-testid="help-search-input"
        />
        <button
          v-if="query"
          type="button"
          class="press absolute right-1 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-ink-gray-6 hover:bg-surface-gray-2 hover:text-ink-gray-9"
          :aria-label="__('Clear search')"
          data-testid="help-search-clear"
          @click="clearSearch"
        >
          <span class="lucide-x size-4" aria-hidden="true" />
        </button>
      </div>
    </template>

    <div class="space-y-4 pb-2 pt-1">
      <section
        v-if="guideUrl"
        class="rounded-7 border border-outline-gray-1 bg-surface-gray-1 p-3.5"
        aria-labelledby="help-screen-guide-heading"
        data-testid="help-screen-guide"
      >
        <div class="flex items-center justify-between gap-3">
          <div class="flex min-w-0 items-center gap-2.5">
            <span
              class="lucide-book-open size-5 shrink-0 text-[var(--muelle-accent)]"
              aria-hidden="true"
            />
            <h3
              id="help-screen-guide-heading"
              class="truncate text-base font-semibold text-ink-gray-9"
            >
              {{ __('Guide for this screen') }}
            </h3>
          </div>
          <a
            :href="guideUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="press inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-6 bg-surface-base px-3 text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-9"
            data-testid="help-screen-guide-link"
          >
            {{ __('Open guide') }}
            <span class="lucide-external-link size-3.5" aria-hidden="true" />
          </a>
        </div>
      </section>

      <div v-if="searching" role="status" class="space-y-2 py-2">
        <span class="sr-only">{{ __('Searching…') }}</span>
        <div
          v-for="row in 2"
          :key="row"
          class="h-14 animate-pulse rounded-6 bg-surface-gray-2 motion-reduce:animate-none"
        />
      </div>

      <p
        v-else-if="searchUnavailable"
        role="status"
        class="rounded-6 bg-surface-gray-1 px-3.5 py-3 text-sm text-ink-gray-7"
        data-testid="help-search-unavailable"
      >
        {{
          __(
            'Could not load the manual right now. You can still report a problem or ask the assistant.',
          )
        }}
      </p>

      <template v-else>
        <section v-if="traps.length" aria-labelledby="help-solutions-heading">
          <h3
            id="help-solutions-heading"
            class="pb-2 text-base font-semibold text-ink-gray-7"
          >
            {{ __('Solutions') }}
          </h3>
          <ul class="space-y-2">
            <li
              v-for="trap in traps"
              :key="trap.name || trap.trap_key || trap.symptom_es"
              class="rounded-7 border border-outline-gray-1 bg-surface-gray-1 px-3.5 py-3"
              data-testid="help-trap-card"
            >
              <p class="text-sm font-semibold text-ink-gray-9">
                {{ trap.symptom_es || trap.trap_key }}
              </p>
              <p v-if="trap.root_cause" class="mt-1 text-sm text-ink-gray-6">
                {{ trap.root_cause }}
              </p>
              <p
                v-if="trap.fix_steps_es"
                class="mt-1.5 whitespace-pre-line text-sm text-ink-gray-8"
              >
                {{ trap.fix_steps_es }}
              </p>
              <a
                v-if="safeUrl(trap.manual_url)"
                :href="safeUrl(trap.manual_url)"
                target="_blank"
                rel="noopener noreferrer"
                class="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-gray-9 underline hover:text-ink-gray-7 sm:min-h-8"
              >
                {{ __('Open guide') }}
                <span
                  class="lucide-external-link size-3.5"
                  aria-hidden="true"
                />
              </a>
            </li>
          </ul>
        </section>

        <section v-if="wiki.length" aria-labelledby="help-manual-heading">
          <h3
            id="help-manual-heading"
            class="pb-2 text-base font-semibold text-ink-gray-7"
          >
            {{ __('Manual') }}
          </h3>
          <ul class="space-y-1.5">
            <li
              v-for="item in wiki"
              :key="item.route || item.title"
              data-testid="help-wiki-item"
            >
              <a
                v-if="safeUrl(item.route)"
                :href="safeUrl(item.route)"
                target="_blank"
                rel="noopener noreferrer"
                class="press flex min-h-11 items-center gap-2.5 rounded-6 border border-outline-gray-1 bg-surface-gray-1 px-3.5 py-2 text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link"
                data-testid="help-wiki-link"
              >
                <span
                  class="lucide-book-open size-4 shrink-0 text-ink-gray-6"
                  aria-hidden="true"
                />
                <span class="min-w-0 flex-1 truncate">{{
                  item.title || item.route
                }}</span>
                <span
                  class="lucide-external-link size-4 shrink-0 text-ink-gray-6"
                  aria-hidden="true"
                />
              </a>
            </li>
          </ul>
        </section>

        <p
          v-if="!traps.length && !wiki.length"
          role="status"
          class="rounded-6 bg-surface-gray-1 px-3.5 py-3 text-sm text-ink-gray-6"
          data-testid="help-empty"
        >
          {{
            query.trim()
              ? __(
                  'No results for «{0}». Try different words or report a problem.',
                  [query.trim()],
                )
              : __(
                  'Type what you need help with to search guides and solutions.',
                )
          }}
        </p>
      </template>

      <section
        v-if="hasQuickActions"
        class="border-t border-outline-gray-1 pt-3"
        aria-labelledby="help-actions-heading"
        data-testid="help-quick-actions"
      >
        <h3
          id="help-actions-heading"
          class="pb-2 text-base font-semibold text-ink-gray-7"
        >
          {{ __('Quick actions') }}
        </h3>
        <div class="space-y-1.5">
          <button
            v-if="assistantOn"
            type="button"
            :class="ACTION_ROW"
            data-testid="help-action-assistant"
            @click="askAssistant"
          >
            <span
              class="lucide-sparkles size-4 shrink-0 text-[var(--muelle-accent)]"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1">{{ __('Ask the assistant') }}</span>
          </button>
          <button
            v-if="canReport"
            type="button"
            :class="ACTION_ROW"
            data-testid="help-action-report"
            @click="reportProblem"
          >
            <span
              class="lucide-flag size-4 shrink-0 text-ink-gray-6"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1">{{ __('Report a problem') }}</span>
          </button>
          <button
            v-if="canReports"
            type="button"
            :class="ACTION_ROW"
            data-testid="help-action-reports"
            @click="openReports"
          >
            <span
              class="lucide-clipboard-list size-4 shrink-0 text-ink-gray-6"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1">{{ __('My support reports') }}</span>
          </button>
        </div>
      </section>
    </div>
  </BottomSheet>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { call, frappeRequest } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'
import {
  assistantOn,
  loadAssistant,
} from '@/components/assistant/assistantDoor'
import { closeHelpSheet, helpSheet } from './helpDoor'

const DEBOUNCE_MS = 250
const ACTION_ROW =
  'press flex min-h-11 w-full items-center gap-2.5 rounded-6 bg-surface-gray-1 px-3.5 text-left text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link'

const route = useRoute()
const searchField = ref(null)
const query = ref('')
const searching = ref(false)
const searchUnavailable = ref(false)
const traps = ref([])
const wiki = ref([])
const guideUrl = ref('')

let debounceTimer = null
let searchTicket = 0
let guideTicket = 0

function safeUrl(value) {
  const url = String(value || '').trim()
  return /^(https?:\/\/|\/(?!\/))/.test(url) ? url : ''
}

function spaRoutePath(path) {
  const clean = String(path || '').trim()
  if (!clean) return '/crm'
  if (clean.startsWith('/crm')) return clean
  return `/crm${clean.startsWith('/') ? clean : `/${clean}`}`
}

function hasSupport(method) {
  return (
    typeof window !== 'undefined' &&
    typeof window.docoSupport?.[method] === 'function'
  )
}

const canReport = ref(false)
const canReports = ref(false)

function refreshSupportDoors() {
  canReport.value = hasSupport('openReport')
  canReports.value = hasSupport('openReports')
}

const hasQuickActions = computed(
  () => Boolean(assistantOn.value) || canReport.value || canReports.value,
)

async function runSearch(raw) {
  const mine = ++searchTicket
  const term = String(raw || '').trim()
  searching.value = true
  searchUnavailable.value = false
  try {
    const answer = await call('doco.docoutils.support_traps.search_help', {
      query: term,
    })
    if (mine !== searchTicket) return
    traps.value = Array.isArray(answer?.traps) ? answer.traps : []
    wiki.value = Array.isArray(answer?.wiki)
      ? answer.wiki.filter((item) => safeUrl(item?.route))
      : []
  } catch {
    if (mine !== searchTicket) return
    traps.value = []
    wiki.value = []
    searchUnavailable.value = true
  } finally {
    if (mine === searchTicket) searching.value = false
  }
}

async function loadScreenGuide() {
  const mine = ++guideTicket
  guideUrl.value = ''
  try {
    const answer = await frappeRequest({
      url: 'doco.docoutils.support_traps.screen_guide',
      method: 'GET',
      params: {
        context_type: 'SPA Route',
        context_key: spaRoutePath(route.path),
      },
    })
    if (mine !== guideTicket) return
    guideUrl.value = safeUrl(answer?.url)
  } catch {
    if (mine === guideTicket) guideUrl.value = ''
  }
}

function clearTimer() {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
}

function clearSearch() {
  clearTimer()
  query.value = ''
  runSearch('')
  nextTick(() => searchField.value?.focus())
}

watch(
  () => helpSheet.open,
  (open) => {
    clearTimer()
    if (!open) return
    refreshSupportDoors()
    loadScreenGuide()
    runSearch(query.value)
    nextTick(() => searchField.value?.focus())
  },
  { immediate: true },
)

watch(
  () => route.path,
  () => {
    if (helpSheet.open) loadScreenGuide()
  },
)

watch(query, (value) => {
  if (!helpSheet.open) return
  clearTimer()
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    runSearch(value)
  }, DEBOUNCE_MS)
})

onBeforeUnmount(() => {
  clearTimer()
  searchTicket += 1
  guideTicket += 1
})

function reportProblem() {
  closeHelpSheet()
  window.docoSupport?.openReport?.()
}

function openReports() {
  closeHelpSheet()
  window.docoSupport?.openReports?.()
}

function askAssistant() {
  closeHelpSheet()
  loadAssistant().then((module) => module.openAssistant())
}
</script>
