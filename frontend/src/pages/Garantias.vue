<template>
  <ModuleLayout
    title="Garantías"
    :entries="entries"
    :active-key="state.segment"
    @select="selectSegment"
  >
    <section
      v-if="guard"
      role="alert"
      class="mx-auto w-full max-w-xl space-y-4 p-6"
    >
      <h1 class="text-xl font-semibold">
        {{ __('Garantías is not available') }}
      </h1>
      <p class="text-base text-ink-gray-7">{{ guard }}</p>
      <div class="flex flex-wrap gap-2">
        <Button :label="__('Retry permissions')" @click="retryBoot" />
        <Button :label="__('Copy access request')" @click="copyRequest" />
        <Button :label="__('Back', null, 'Garantías')" @click="router.back()" />
      </div>
      <p v-if="copied" role="status" class="text-sm text-ink-gray-6">
        {{ copied }}
      </p>
    </section>
    <div
      v-else
      :ref="(el) => (list.scroller.value = el)"
      class="flex min-h-0 flex-1 flex-col overflow-y-auto"
      data-garantias-scroller
      @scroll.passive="list.rememberScroll"
    >
      <PowerAppBar
        v-if="list.phone.value"
        v-model:search="list.search.value"
        v-model:search-open="list.searchOpen.value"
        :title="segmentLabel(state.segment)"
        :count="countLabel(state.segment)"
        :loading="list.loading.value && rows.length > 0"
        :entries="phoneEntries"
        :active="state.segment"
        :search-label="__('Search customer, serial or document')"
        :selectable="rows.length > 0 && state.segment !== 'cerradas'"
        :select-label="__('Select cases')"
        :selecting="list.selecting.value"
        :selected-count="list.selected.value.size"
        @select="selectSegment"
        @start-select="list.selecting.value = true"
        @select-all="list.selectAll"
        @clear-selection="list.clearSelection"
      >
        <template
          v-if="boot?.capabilities?.create || manualPlace?.count"
          #actions
        >
          <a
            v-if="manualPlace?.count"
            :href="MANUAL_HREF"
            class="flex size-12 items-center justify-center rounded-full text-ink-gray-7"
            :aria-label="__('Shop manual')"
            @click="openManual"
          >
            <LucideBookOpen class="h-6 w-6" />
          </a>
          <button
            v-if="boot?.capabilities?.create"
            type="button"
            class="flex size-12 items-center justify-center rounded-full text-ink-gray-7"
            :aria-label="__('New case')"
            @click="openCreate()"
          >
            <LucidePlus class="h-6 w-6" />
          </button>
        </template>
        <!-- Search opens the filters under it (ui/AppBar #search-panel); the
             closed bar keeps only what narrows the list. -->
        <template #search-panel>
          <FilterChips
            v-if="chipRow.length"
            inline
            multiple
            :model-value="chipModel"
            :chips="chipRow"
            :label="__('Needs attention')"
            @update:model-value="onChips"
          />
          <ChipGroup
            :label="__('Kind', null, 'Garantías')"
            :options="kindOptions.filter((option) => option.value)"
            :model-value="state.kind || ''"
            data-garantias-kind
            @update:model-value="(value) => list.navigate({ kind: value })"
          />
        </template>
        <template #active>
          <FilterChips
            summary
            multiple
            :model-value="chipModel"
            :chips="chipRow"
            @update:model-value="onChips"
          />
          <button
            v-if="state.kind"
            type="button"
            :class="[chipClass(true), 'mt-1.5']"
            :aria-label="__('Remove filter {0}', [kindLabel(state.kind)])"
            @click="list.navigate({ kind: '' })"
          >
            {{ kindLabel(state.kind) }}
            <span class="lucide-x size-3 flex-none" aria-hidden="true" />
          </button>
        </template>
      </PowerAppBar>
      <header
        v-else
        class="flex flex-wrap items-center gap-3 px-4 pb-2 pt-4 sm:px-6 sm:pt-6"
      >
        <div class="min-w-0 flex-1">
          <h1 class="truncate text-xl font-semibold text-ink-gray-9">
            {{ segmentLabel(state.segment) }}
          </h1>
          <p class="text-sm text-ink-gray-6">{{ subtitle }}</p>
        </div>
        <a
          v-if="manualPlace?.count"
          :href="MANUAL_HREF"
          class="inline-flex items-center gap-1 text-sm text-ink-gray-6 hover:text-ink-gray-8"
          @click="openManual"
        >
          <LucideBookOpen class="h-4 w-4" />
          {{ __('Shop manual') }}
        </a>
        <button
          type="button"
          class="text-sm text-ink-gray-6 hover:text-ink-gray-8"
          :aria-keyshortcuts="'Alt+H'"
          @click="openShortcutSheet()"
        >
          <kbd
            class="rounded-4 border border-outline-gray-2 px-1.5 py-0.5 text-xs"
            >?</kbd
          >
          {{ __('Keyboard shortcuts') }}
        </button>
        <Button
          v-if="boot?.capabilities?.create"
          variant="solid"
          :icon-left="LucidePlus"
          :label="__('New case')"
          class="min-h-11 sm:min-h-8"
          @click="openCreate()"
        />
      </header>
      <p
        v-if="boot?.setup_note"
        role="status"
        class="mx-4 my-3 rounded-5 bg-surface-amber-1 px-3 py-2 text-sm text-ink-amber-8 sm:mx-6 sm:mt-0"
      >
        {{ boot.setup_note }}
      </p>
      <!-- On a phone the kind is in the search panel. -->
      <div
        v-if="!list.phone.value"
        class="flex flex-wrap items-center gap-2 px-4 pb-2 pt-2 sm:px-6 sm:pt-0"
      >
        <FormControl
          v-if="!list.phone.value"
          v-model="list.search.value"
          class="min-w-0 flex-1 sm:max-w-xs"
          type="search"
          :placeholder="__('Search customer, serial or document')"
          :aria-label="__('Search customer, serial or document')"
          :aria-keyshortcuts="'/'"
          data-power-search
        />
        <FormControl
          type="select"
          class="h-11 w-40 sm:h-auto"
          :aria-label="__('Kind', null, 'Garantías')"
          :model-value="state.kind"
          :options="[
            { label: __('All kinds'), value: '' },
            ...KINDS.map((k) => ({
              label: kindLabel(k.value),
              value: k.value,
            })),
          ]"
          @update:model-value="(value) => list.navigate({ kind: value })"
        />
      </div>
      <!-- One filter row: what needs attention (past the SLA, nobody on it)
           and «Míos» instead of a separate checkbox. Phone: in the search
           panel above. -->
      <div
        v-if="chipRow.length && !list.phone.value"
        class="pb-3 sm:px-2"
        data-garantias-chips
      >
        <FilterChips
          multiple
          :model-value="chipModel"
          :chips="chipRow"
          :label="__('Needs attention')"
          @update:model-value="onChips"
        />
      </div>
      <div
        v-if="problem"
        role="alert"
        class="mx-4 mb-3 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7 sm:mx-6"
      >
        <strong>{{ problem.title }}.</strong> {{ problem.detail }}
        <Button
          v-if="problem.row"
          class="ml-2"
          :label="__('Open case')"
          @click="list.openRow(problem.row)"
        />
        <Button
          class="ml-2"
          :label="__('Retry', null, 'Garantías')"
          @click="retry"
        />
      </div>
      <div class="flex-1 pb-6">
        <div
          v-if="list.loading.value && !rows.length"
          role="status"
          class="px-6 py-8 text-sm text-ink-gray-6"
        >
          {{ __('Loading cases…') }}
        </div>
        <div
          v-else-if="!rows.length"
          class="mx-auto max-w-md px-6 py-10 text-center text-ink-gray-7"
        >
          <p class="text-lg font-semibold">{{ emptyTitle }}</p>
          <p class="mt-1 text-sm">{{ emptyBody }}</p>
          <Button
            v-if="state.chip"
            class="mt-3 min-h-11 sm:min-h-8"
            :label="__('Show every case')"
            @click="list.navigate({ chip: '' })"
          />
          <Button
            v-else-if="state.segment === 'nuevas' && boot?.capabilities?.create"
            class="mt-4 min-h-11 sm:min-h-8"
            :label="__('New case')"
            @click="openCreate()"
          />
        </div>
        <ul
          v-else
          :ref="(el) => (list.listbox.value = el)"
          tabindex="0"
          class="divide-y divide-outline-gray-1 focus:outline-none"
          role="listbox"
          :aria-label="segmentLabel(state.segment)"
          :aria-multiselectable="true"
          :aria-activedescendant="
            list.focusKey.value ? list.domId(list.focusKey.value) : undefined
          "
        >
          <li
            v-for="row in rows"
            :id="list.domId(row.name)"
            :key="row.name"
            role="option"
            :aria-selected="list.selected.value.has(row.name)"
            :data-row-key="row.name"
            class="group relative"
            :class="[
              list.focusKey.value === row.name ? 'bg-surface-gray-2' : '',
              list.selected.value.has(row.name) ? 'bg-surface-blue-1' : '',
            ]"
          >
            <div class="flex items-start">
              <label
                v-if="
                  state.segment !== 'cerradas' &&
                  (!list.phone.value || list.selecting.value)
                "
                class="flex min-h-14 shrink-0 cursor-pointer items-center pl-5"
                :aria-label="__('Select {0}', [row.name])"
              >
                <input
                  type="checkbox"
                  class="h-5 w-5 rounded-4"
                  :checked="list.selected.value.has(row.name)"
                  @change="list.toggleRow(row)"
                />
              </label>
              <a
                :href="recordHref(row)"
                class="flex min-h-14 min-w-0 flex-1 items-start gap-3 px-4 py-3 hover:bg-surface-gray-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:px-6"
                :class="
                  !list.phone.value || list.selecting.value
                    ? 'pl-2 sm:pl-2'
                    : ''
                "
                @click="list.onRowClick($event, row)"
              >
                <LucideShield class="mt-0.5 h-4 w-4 shrink-0 text-ink-gray-5" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate font-medium text-ink-gray-9">
                    {{ row.customer_name }}
                  </span>
                  <span class="block truncate text-sm text-ink-gray-6">
                    {{
                      [
                        row.name,
                        row.item_name || row.serial_no,
                        row.against_name,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    }}
                  </span>
                  <span
                    v-if="row.complaint"
                    class="mt-0.5 block truncate text-sm text-ink-gray-8"
                    >{{ row.complaint }}</span
                  >
                  <span
                    v-if="nextStepLabel(row)"
                    class="mt-0.5 block truncate text-sm font-medium text-ink-gray-8"
                    data-next-step
                    >{{ nextStepLabel(row) }}</span
                  >
                  <!-- one meta line instead of a row of tags: kind · state or
                       deadline · age · who; only the deadline and alerts carry colour -->
                  <span
                    class="mt-0.5 block truncate text-[13px] text-ink-gray-6"
                    data-garantias-meta
                  >
                    <template
                      v-for="(part, i) in metaParts(row)"
                      :key="part.key"
                      ><span v-if="i" aria-hidden="true"> · </span
                      ><span
                        :class="TONE_TEXT[part.tone] || ''"
                        v-bind="part.attrs"
                        >{{ part.text }}</span
                      ></template
                    >
                  </span>
                </span>
              </a>
            </div>
            <!-- The focused row's actions, each with its key (desktop; a phone opens the case). -->
            <div
              v-if="
                !list.phone.value &&
                list.focusKey.value === row.name &&
                state.segment !== 'cerradas'
              "
              class="flex flex-wrap justify-end gap-1 px-4 pb-2"
              data-row-actions
            >
              <Button
                v-for="action in rowActions(row)"
                :key="action.key"
                size="sm"
                variant="ghost"
                :label="`${action.label} · ${action.hint}`"
                :aria-keyshortcuts="action.hint"
                @click="runVerb(action.key, row)"
              >
                <template #prefix>
                  <Icon :icon="action.icon" class="h-4 w-4" />
                </template>
              </Button>
            </div>
          </li>
        </ul>
        <div v-if="list.hasMore.value" class="px-4 py-4 sm:px-6">
          <Button
            :label="__('Load more', null, 'Garantías')"
            :loading="list.loading.value"
            class="min-h-11 w-full sm:w-auto"
            @click="list.load({ more: true })"
          />
        </div>
      </div>

      <PowerBulkBar
        v-if="list.selected.value.size"
        :count="list.selected.value.size"
        :label="__('Selected cases')"
      >
        <Button
          variant="solid"
          class="min-h-12 sm:min-h-8"
          :label="__('Assign', null, 'Garantías')"
          @click="bulkOpen = true"
        >
          <template #prefix><LucideUserPlus class="h-4 w-4" /></template>
        </Button>
      </PowerBulkBar>
    </div>
    <NewClaimDialog
      v-model="creating"
      :prefill="prefill"
      @created="onCreated"
    />
    <AssignDialog
      v-model="assignOpen"
      :claim="sheetRow?.name || ''"
      :assignees="sheetRow?.assignees || []"
      @changed="assigned"
    />
    <BulkAssignSheet
      v-model="bulkOpen"
      :rows="list.selectedRows.value"
      :me="boot?.user || ''"
      @done="bulkDone"
      @open="openFromResult"
    />
  </ModuleLayout>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, FormControl, toast } from 'frappe-ui'
import { shellBoot } from '@/composables/muelleShell'
import { useTapWrites } from '@/composables/useTapWrites'
import { personName } from '@/utils/display'
import { saidNo } from '@/utils/errorText'
import { FilterChips } from '@/components/ui'
import ModuleLayout from '@/components/shell/ModuleLayout.vue'
import AssignDialog from '@/components/garantias/AssignDialog.vue'
import BulkAssignSheet from '@/components/garantias/BulkAssignSheet.vue'
import NewClaimDialog from '@/components/garantias/NewClaimDialog.vue'
import PowerAppBar from '@/components/power/PowerAppBar.vue'
import ChipGroup from '@/components/ui/ChipGroup.vue'
import { chipClass } from '@/components/ui/chipClass'
import PowerBulkBar from '@/components/power/PowerBulkBar.vue'
import { openShortcutSheet } from '@/composables/shellKeyboard'
import { offerUndo, runUndo } from '@/composables/powerUndo'
import { usePowerList } from '@/composables/usePowerList'
import {
  CHIPS,
  CREATE_KEYS,
  CTX,
  HANDOFF_KEYS,
  KINDS,
  LIVE_DOCTYPES,
  MANUAL_HREF,
  QUEUE_KEYS,
  SEGMENTS,
  ageLabel,
  ageTone,
  caseStep,
  createPrefill,
  dueLabel,
  dueTheme,
  garantiasApi,
  garantiasBoot,
  handoffQuery,
  kindLabel,
  listHref,
  listMemoryKey,
  loadGarantiasBoot,
  loadManualPlace,
  manualPlace,
  nextStepLabel,
  normalizeSegment,
  problemOf,
  queueShortcuts,
  queueState,
  recordRoute,
  segmentLabel,
  stateLabel,
  stateTheme,
} from '@/composables/useGarantias'
import Icon from '@/components/Icon.vue'
import LucideBookOpen from '~icons/lucide/book-open'
import LucidePlus from '~icons/lucide/plus'
import LucideShield from '~icons/lucide/shield'
import LucideUserPlus from '~icons/lucide/user-plus'

const route = useRoute()
const router = useRouter()
const boot = garantiasBoot
const counts = ref({})
const attention = ref(null)
const slaTracked = ref(false)
const countCap = ref(100)
const copied = ref('')
const creating = ref(false)
const prefill = ref({})
const sheetRow = ref(null)
const assignOpen = ref(false)
const bulkOpen = ref(false)
// The URL is the state: list, attention chip, kind, mine, search and focused case.
const state = computed(() => queueState(route.query))
// «Tomar» and «Revisar» on a row: one ordered queue of writes, each answered
// by the case itself, so the queue is never read again after them.
const writes = useTapWrites()

const list = usePowerList({
  name: 'garantias',
  routeName: 'Garantias',
  filters: (query) => {
    const s = queueState(query)
    return [s.segment, s.chip, s.kind, s.mine, s.q]
  },
  memoryKey: listMemoryKey,
  fetch: async ({ start, page_length }) => {
    const from = writes.readFrom()
    const page = await garantiasApi('queue', {
      segment: state.value.segment,
      kind: state.value.kind,
      mine: state.value.mine ? 1 : 0,
      chip: state.value.chip,
      q: state.value.q.trim(),
      start,
      page_length,
    })
    return keepTapped(page, from)
  },
  onPage: (page) => {
    counts.value = page.counts || {}
    attention.value = page.attention || null
    slaTracked.value = Boolean(page.sla)
    countCap.value = page.count_cap || 100
  },
  problemOf,
  open: (row) => router.push(recordRouteFor(row)),
  keys: QUEUE_KEYS,
  verbs: {
    assign: (row, { selectedRows }) =>
      selectedRows.length ? (bulkOpen.value = true) : runVerb('assign', row),
    take: (row) => runVerb('take', row),
    review: (row) => runVerb('review', row),
  },
  shortcuts: () => queueShortcuts(),
  enabled: () => Boolean(boot.value?.enabled),
  paused: () => Boolean(guard.value),
  // Assigning several cases at once is the bulk action: open cases only.
  selectable: () => state.value.segment !== 'cerradas',
  live: { doctypes: LIVE_DOCTYPES, minIntervalMs: 5000 },
})
const rows = list.rows
const problem = list.problem

const capText = (value) =>
  value === undefined || value === null
    ? ''
    : value >= countCap.value
      ? `${countCap.value - 1}+`
      : String(value)
function countLabel(value) {
  return value === 'cerradas' || counts.value[value] === undefined
    ? undefined
    : capText(counts.value[value])
}
const entries = computed(() =>
  SEGMENTS.map((s) => ({
    ...s,
    label:
      segmentLabel(s.value) +
      (countLabel(s.value) !== undefined ? ` (${countLabel(s.value)})` : ''),
  })),
)
const phoneEntries = computed(() =>
  SEGMENTS.map((s) => ({
    ...s,
    title: segmentLabel(s.value),
    count: countLabel(s.value),
  })),
)
const chips = computed(() =>
  CHIPS.filter((chip) => chip.value !== 'vencidas' || slaTracked.value).map(
    (chip) => ({
      ...chip,
      label: __(chip.label, null, CTX),
      count: chip.value ? capText(attention.value?.[chip.value]) : undefined,
    }),
  ),
)
const kindOptions = computed(() => [
  { label: __('All kinds'), value: '' },
  ...KINDS.map((k) => ({ label: kindLabel(k.value), value: k.value })),
])
// One chip row (S1 FilterChips, with its edge fade): the attention chips,
// one chosen at a time, and «Míos» on top of any of them.
const chipRow = computed(() => [
  ...(state.value.segment !== 'cerradas' ? chips.value : []),
  ...(state.value.segment !== 'mis-casos'
    ? [{ value: 'mine', label: __('Mine', null, CTX) }]
    : []),
])
const chipModel = computed(() => [
  ...(state.value.segment !== 'cerradas' ? [state.value.chip || ''] : []),
  ...(state.value.mine ? ['mine'] : []),
])
function onChips(next) {
  const mine = next.includes('mine')
  if (mine !== Boolean(state.value.mine))
    return list.navigate({ mine: mine ? '1' : '' })
  const current = state.value.chip || ''
  const picked = next.find((value) => value !== 'mine' && value !== current)
  list.navigate({ chip: picked !== undefined ? picked : '' })
}
const guard = computed(() =>
  boot.value && !boot.value.enabled
    ? boot.value.reason ||
      __('Ask your manager for access to warranty and return cases.')
    : '',
)
const subtitle = computed(
  () =>
    ({
      'mis-casos': __(
        'Open cases assigned to you, oldest first, with their next step.',
      ),
      nuevas: __('Cases nobody has reviewed yet, oldest first.'),
      'en-revision': __('Cases being repaired or decided.'),
      'con-proveedor': __('Products sent to the supplier.'),
      cerradas: __('Resolved and cancelled cases.'),
    })[state.value.segment],
)
const emptyTitle = computed(() =>
  state.value.q ? __('No cases match') : __('Nothing here', null, 'Garantías'),
)
const emptyBody = computed(() => {
  if (state.value.q)
    return __('Try another customer, serial number or document.')
  if (state.value.chip === 'vencidas')
    return __('No case in this list is past its due time.')
  if (state.value.chip === 'sin-asignar')
    return __('Every case in this list has someone on it.')
  if (state.value.segment === 'mis-casos')
    return __(
      'Take a case (key T) or ask to be assigned one, and it shows up here.',
    )
  return state.value.segment === 'nuevas'
    ? __(
        'When a customer comes back with a product, open a case here or from Taller.',
      )
    : __('Cases move here as they progress.')
})

// Badge themes as text colour for the row's meta line; gray stays quiet.
const TONE_TEXT = {
  red: 'font-medium text-ink-red-7',
  orange: 'text-ink-amber-8',
  amber: 'text-ink-amber-8',
  green: 'text-ink-green-7',
  blue: 'text-ink-blue-7',
}
function metaParts(row) {
  const parts = [{ key: 'kind', text: kindLabel(row.kind), tone: 'gray' }]
  const closed = state.value.segment === 'cerradas'
  if (closed || state.value.segment === 'mis-casos')
    parts.push({
      key: 'state',
      text: stateLabel(row.state),
      tone: stateTheme(row.state),
    })
  if (!closed) {
    if (row.due)
      parts.push({
        key: 'due',
        text: dueLabel(row.due),
        tone: dueTheme(row.due),
      })
    if (ageLabel(row.age_days))
      parts.push({
        key: 'age',
        text: ageLabel(row.age_days),
        tone: ageTone(row.age_days),
        attrs: { 'data-age': '' },
      })
    if (!row.assignees?.length)
      parts.push({ key: 'nobody', text: __('Unassigned'), tone: 'orange' })
  }
  if (row.assignees?.length)
    parts.push({
      key: 'who',
      text: row.assignees.map((person) => person.full_name).join(', '),
      tone: 'gray',
    })
  return parts
}

/** The record's route; going back lands on this row of this list. */
function recordRouteFor(row) {
  return {
    ...recordRoute(row.name),
    query: { list: listHref(list.returnQuery(row)) },
  }
}
function recordHref(row) {
  const { query } = recordRouteFor(row)
  return `/crm/garantias/${encodeURIComponent(row.name)}?${new URLSearchParams(query)}`
}

function rowActions(row) {
  const mine = (row.assignees || []).some((a) => a.user === boot.value?.user)
  return [
    !mine && {
      key: 'take',
      label: __('Take the case'),
      icon: 'user-check',
      hint: 'T',
    },
    {
      key: 'assign',
      label: __('Assign the case'),
      icon: 'user-plus',
      hint: 'A',
    },
    row.state === 'Nueva' && {
      key: 'review',
      label: __('Start the review'),
      icon: 'play',
      hint: 'R',
    },
  ].filter(Boolean)
}

function explain(step, row) {
  if (step.kind === 'closed' || step.kind === 'open')
    return toast.error(step.text, {
      action: { label: __('Open case'), onClick: () => list.openRow(row) },
    })
  return toast.success(step.text)
}

async function runVerb(action, row) {
  if (!row) return
  list.focusRow(row)
  sheetRow.value = row
  const step = caseStep(row, action, boot.value?.user)
  if (step.kind !== 'go') return explain(step, row)
  if (action === 'assign') return (assignOpen.value = true)
  if (action === 'take') return take(row)
  if (action === 'review') return review(row)
}

const isMine = (row) =>
  (row?.assignees || []).some((person) => person.user === boot.value?.user)

/** «Tomar el caso»: the row names me at the tap; «Deshacer» once it is saved. */
function take(row) {
  const me = boot.value?.user
  const full_name = shellBoot.value?.user?.full_name || personName(me)
  tapRow(row, {
    patch: (shown) =>
      isMine(shown)
        ? shown
        : {
            ...shown,
            assignees: [...(shown.assignees || []), { user: me, full_name }],
          },
    send: () => garantiasApi('assign', { name: row.name, user: me }),
    landed: isMine,
    done: () =>
      offerUndo(__('Case {0} is yours', [row.name]), () =>
        runUndo(() => garantiasApi('unassign', { name: row.name, user: me }), {
          done: __('Case {0} put back', [row.name]),
          describe: (error) => problemOf(error).detail,
          reload: () => list.load({ quiet: true }),
        }),
      ),
  })
}

/** «Revisar»: the Workflow's own first step (the server says who may), in review at the tap. */
function review(row) {
  tapRow(row, {
    patch: (shown) => ({
      ...shown,
      state: 'En revisión',
      next: shown.remedy ? 'follow_remedy' : 'decide',
    }),
    send: () =>
      garantiasApi('transition', {
        name: row.name,
        action: 'Revisar',
        modified: row.modified || null,
      }),
    landed: (view) => view.state === 'En revisión',
    done: () => toast.success(__('Case {0} is in review', [row.name])),
  })
}

// case → { base: the row as the server last answered it, taps: the patches
// still on their way, at: the write generation from which a queue read has
// them, scope: the kind and search it was tapped under, index: where it was }
const tapped = new Map()
const shownRow = (entry) =>
  entry.taps.reduce((row, tap) => tap.patch(row), entry.base)
const scopeKey = () => JSON.stringify([state.value.kind, state.value.q])
let gone = false
onBeforeUnmount(() => (gone = true))

/** A row's step at the tap: `patch` shows it, `send` writes it behind the others, `landed(view)` reads a lost answer's case, `done()` once it is saved. */
function tapRow(row, { patch, send, landed, done }) {
  const entry = tapped.get(row.name) || {
    base: row,
    taps: [],
    scope: scopeKey(),
  }
  const tap = { patch }
  const before = shownRow(entry)
  entry.taps.push(tap)
  entry.at = Infinity
  tapped.set(row.name, entry)
  problem.value = null
  paint(entry, before, shownRow(entry))
  writes.run(
    async () => {
      let view
      try {
        view = await send()
      } catch (error) {
        // No answer: the case read again says whether it landed before anything says it failed.
        const now = saidNo(error)
          ? null
          : await garantiasApi('get_claim', { name: row.name }).catch(
              () => null,
            )
        if (!now || !landed(now)) return settle(entry, tap, now, error)
        view = now
      }
      settle(entry, tap, view)
      done()
    },
    { settle: false },
  )
}

/** A tap's write ended: the row takes the answer, or goes back with the reason. */
function settle(entry, tap, view, error = null) {
  const before = shownRow(entry)
  if (view?.state) entry.base = rowFromView(entry.base, view)
  else if (!error) entry.base = tap.patch(entry.base)
  entry.taps = entry.taps.filter((t) => t !== tap)
  if (!entry.taps.length) entry.at = writes.readFrom() + 1
  const name = entry.base.name
  if (!gone) paint(entry, before, shownRow(entry))
  if (!error) return
  const found = problemOf(error)
  if (!gone) return (problem.value = { ...found, row: shownRow(entry) })
  toast.error(__('{0}: {1}', [name, found.detail]), {
    action: {
      label: __('Open case'),
      onClick: () => router.push(recordRoute(name)),
    },
  })
}

/** The queue row from a write's answer (the case), as doco's queue would read it. */
function rowFromView(row, view) {
  let next = null
  if (view.state === 'Nueva') next = 'review'
  else if (view.state === 'Con proveedor') next = 'supplier_answer'
  else if (view.state === 'En revisión')
    next = view.outcome ? 'resolve' : view.remedy ? 'follow_remedy' : 'decide'
  return {
    ...row,
    state: view.state,
    assignees: view.assignees || [],
    remedy: view.remedy || null,
    due: view.sla ? view.sla.due : row.due,
    next,
  }
}

// What each list holds, as doco's queue filters it.
const OPEN_STATES = ['Nueva', 'En revisión', 'Con proveedor']
const SEGMENT_STATES = {
  'mis-casos': OPEN_STATES,
  nuevas: ['Nueva'],
  'en-revision': ['En revisión'],
  'con-proveedor': ['Con proveedor'],
  cerradas: ['Resuelta', 'Cancelada'],
}
function inQueue(row, states, { chip = '', mine = false } = {}) {
  if (!states.includes(row.state)) return false
  if (mine && !isMine(row)) return false
  if (chip === 'sin-asignar') return !row.assignees?.length
  if (chip === 'vencidas') return dueTheme(row.due) === 'red'
  return true
}
function inList(row) {
  const s = state.value
  return inQueue(row, SEGMENT_STATES[s.segment] || [], {
    chip: s.segment === 'cerradas' ? '' : s.chip,
    mine: Boolean(s.mine) || s.segment === 'mis-casos',
  })
}
/** The segment and attention counts once a row of this list went from `before` to `after` (a capped count stays). */
function recount(tally, before, after) {
  const s = state.value
  const counts = { ...tally.counts }
  const attention = { ...tally.attention }
  const move = (bag, key, was, is) => {
    if (was === is || typeof bag[key] !== 'number') return
    if (bag[key] >= countCap.value) return
    bag[key] = Math.max(0, bag[key] + (is ? 1 : -1))
  }
  for (const [key, states] of Object.entries(SEGMENT_STATES)) {
    const mine = Boolean(s.mine) || key === 'mis-casos'
    move(
      counts,
      key,
      inQueue(before, states, { mine }),
      inQueue(after, states, { mine }),
    )
  }
  const states =
    SEGMENT_STATES[s.segment === 'cerradas' ? 'mis-casos' : s.segment] || []
  const mine = Boolean(s.mine) || s.segment === 'mis-casos'
  for (const chip of ['vencidas', 'sin-asignar'])
    move(
      attention,
      chip,
      inQueue(before, states, { chip, mine }),
      inQueue(after, states, { chip, mine }),
    )
  return { counts, attention }
}

/** Paint a row's change: it takes its place, leaves this list, or comes back where it was; the counts follow. */
function paint(entry, before, after) {
  const here = entry.scope === scopeKey()
  if (here) {
    const tally = recount(
      { counts: counts.value, attention: attention.value || {} },
      before,
      after,
    )
    counts.value = tally.counts
    attention.value = tally.attention
  }
  const next = [...rows.value]
  const index = next.findIndex((row) => row.name === after.name)
  if (index >= 0 && inList(after)) next[index] = after
  else if (index >= 0) {
    next.splice(index, 1)
    entry.index = index
    if (list.selected.value.has(after.name))
      list.selected.value = new Set(
        [...list.selected.value].filter((name) => name !== after.name),
      )
  } else if (here && entry.index !== undefined && inList(after))
    next.splice(Math.min(entry.index, next.length), 0, after)
  rows.value = next
  list.remember({
    counts: counts.value,
    attention: attention.value,
    sla: slaTracked.value,
    count_cap: countCap.value,
  })
}

/** A queue read that started before a tap's write ended shows that row as the tap left it. */
function keepTapped(page, from) {
  if (writes.isFresh(from)) {
    tapped.clear()
    return page
  }
  for (const [name, entry] of tapped) if (entry.at <= from) tapped.delete(name)
  if (!page?.rows?.some((row) => tapped.has(row.name))) return page
  let tally = { counts: page.counts || {}, attention: page.attention || {} }
  const rowsKept = []
  for (const row of page.rows) {
    const entry = tapped.get(row.name)
    if (!entry) {
      rowsKept.push(row)
      continue
    }
    const after = shownRow(entry)
    tally = recount(tally, row, after)
    if (inList(after)) rowsKept.push(after)
  }
  return { ...page, rows: rowsKept, ...tally }
}

function assigned() {
  list.load({ quiet: true })
}

function bulkDone(results) {
  const done = results.filter((entry) => entry.status === 'done')
  list.clearSelection()
  list.load({ quiet: true })
  if (!done.length) return
  const user = done[0].user
  offerUndo(
    done.length === 1
      ? __('1 case assigned')
      : __('{0} cases assigned', [done.length]),
    () =>
      runUndo(
        async () => {
          for (const entry of done)
            await garantiasApi('unassign', { name: entry.item.name, user })
        },
        {
          done: __('Assignment undone'),
          describe: (error) => problemOf(error).detail,
          reload: () => list.load({ quiet: true }),
        },
      ),
  )
}
function openFromResult(row) {
  bulkOpen.value = false
  list.openRow(row)
}

function retry() {
  problem.value = null
  list.load({ quiet: true })
}
function selectSegment(value) {
  list.navigate({
    segment: normalizeSegment(value),
    // «Mis casos» is mine already; the closed list has no attention chips.
    ...(value === 'mis-casos' ? { mine: '' } : {}),
    ...(value === 'cerradas' ? { chip: '' } : {}),
  })
}

/** The manual's Garantías chapter inside the shell; a modified click keeps the browser's own open. */
function openManual(event) {
  if (event.metaKey || event.ctrlKey || event.shiftKey) return
  event.preventDefault()
  router.push(MANUAL_HREF.slice('/crm'.length))
}
/** «Nuevo caso», or a hand-off from Taller/Ventas with the document prefilled. */
function openCreate(values = {}) {
  prefill.value = values
  creating.value = true
}
// A hand-off (Taller order, POS sale) brings its way back in the URL; the new case keeps it.
let handedOff = false
function onCreated(name) {
  handedOff = true
  const query = handoffQuery(route.query) || { list: route.fullPath }
  router.push({ ...recordRoute(name), query })
}
function createFromQuery() {
  if (route.query.create !== '1' || !boot.value?.capabilities?.create) return
  const values = createPrefill(route.query)
  const query = { ...route.query }
  for (const key of ['create', ...CREATE_KEYS]) delete query[key]
  router.replace({ query })
  openCreate(values)
}
// Closing the dialog without a case drops the way back; a saved case took it along.
watch(creating, (open) => {
  if (open) {
    handedOff = false
    return
  }
  if (handedOff || !handoffQuery(route.query)) return
  const query = { ...route.query }
  for (const key of HANDOFF_KEYS) delete query[key]
  router.replace({ query })
})

async function retryBoot() {
  await loadGarantiasBoot({ refresh: true })
  if (boot.value?.enabled) list.load({ restore: true })
}
async function copyRequest() {
  const text = __(
    'I need access to Garantías: read permission for Warranty Claim in my company so I can follow warranty and return cases.',
  )
  try {
    await navigator.clipboard.writeText(text)
    copied.value = __('Request copied. Share it with your manager.')
  } catch {
    copied.value = text
  }
}

onMounted(async () => {
  await loadGarantiasBoot()
  if (!boot.value?.enabled) return
  loadManualPlace()
  createFromQuery()
  list.load({ restore: true })
})
</script>
