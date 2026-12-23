<template>
  <!-- What was checked and how it came out. A row opens the inspection; the
       icon beside it follows its lot. -->
  <section class="flex flex-col gap-3" data-tab-inspecciones>
    <EmptyState
      v-if="read.error && !read.data"
      :state="read.refused ? 'denied' : 'error'"
      :title="
        read.refused
          ? __('This is not in your access', null, CTX)
          : __('The inspections did not load', null, CTX)
      "
      :message="read.error"
      :action="read.refused ? '' : __('Retry', null, CTX)"
      data-list-error
      @action="read.load()"
    />
    <div
      v-else-if="!read.data"
      role="status"
      :aria-label="__('Looking for the inspections…', null, CTX)"
      class="space-y-3"
    >
      <div v-for="n in 6" :key="n" class="skel h-14 rounded-6" />
    </div>
    <EmptyState
      v-else-if="!all.length"
      :title="__('Nothing inspected yet', null, CTX)"
      :message="
        read.data.can_create
          ? __(
              'Record how something arrived, was made or left, and it stays on its lot.',
              null,
              CTX,
            )
          : ''
      "
    />
    <template v-else>
      <FilterChips
        class="-mx-4"
        :model-value="filter"
        :chips="chips"
        :label="__('Result', null, CTX)"
        :filters-label="__('Stage', null, CTX)"
        :filters-count="stage ? 1 : 0"
        data-status-chips
        @update:model-value="(value) => (filter = value)"
        @clear-filters="stage = ''"
      >
        <template v-if="stages.length > 1" #filters>
          <ChipGroup
            :model-value="stage"
            :options="[
              { value: '', label: __('All of them', null, CTX) },
              ...stages,
            ]"
            :allow-empty="false"
            testid="etapa"
            @update:model-value="(value) => (stage = value)"
          />
        </template>
      </FilterChips>
      <EmptyState
        v-if="!rows.length"
        :title="__('No inspection here with that', null, CTX)"
        :action="__('See everything', null, CTX)"
        @action="(filter = ''), (stage = '')"
      />
      <ListGroup v-else tag="ul" data-inspections-list>
        <li
          v-for="row in rows"
          :key="row.name"
          class="flex items-center"
          data-inspection-row
        >
          <ListRow
            class="min-w-0 flex-1"
            :title="row.item_name"
            :subtitle="lineOf(row)"
            :subtitle-lines="2"
            :to="row.saving ? null : recordTo('Quality Inspection', row.name)"
          >
            <template #trailing>
              <StatusChip
                v-if="row.status === 'Rejected'"
                :label="__('Rejected', null, CTX)"
                tone="danger"
              />
              <StatusChip
                v-if="row.es_borrador"
                :label="__('Draft', null, CTX)"
                tone="neutral"
              />
            </template>
          </ListRow>
          <button
            v-if="lotOf(row)"
            type="button"
            class="press mr-1 flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7"
            :aria-label="__('Follow lot {0}', [lotOf(row)], CTX)"
            :title="__('Follow lot {0}', [lotOf(row)], CTX)"
            :data-trace-from-row="lotOf(row)"
            @click="emit('trace', lotOf(row))"
          >
            <span class="lucide-history size-5" aria-hidden="true" />
          </button>
        </li>
      </ListGroup>
      <p v-if="rate" class="px-4 text-sm text-ink-gray-6" data-approval-rate>
        {{ rate }}
      </p>
    </template>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import {
  ChipGroup,
  EmptyState,
  FilterChips,
  ListGroup,
  ListRow,
  StatusChip,
} from '@/components/ui'
import { formatDate } from '@/utils/display'
import { CTX, percent, recordTo } from './profundo'
import { stageWords } from './calidad'

const props = defineProps({
  /** The page's read of `listar_inspecciones_calidad`. */
  read: { type: Object, required: true },
})
const emit = defineEmits(['trace'])
const filter = ref('')
const stage = ref('')

if (!props.read.data && !props.read.loading) props.read.load()

const all = computed(() => props.read.data?.inspecciones || [])
const TESTS = {
  '': () => true,
  Rejected: (row) => row.status === 'Rejected',
  draft: (row) => row.es_borrador,
  Accepted: (row) => row.status === 'Accepted',
}
const stages = computed(() =>
  stageWords().filter((one) =>
    all.value.some((row) => row.inspection_type === one.value),
  ),
)
const staged = computed(() =>
  all.value.filter(
    (row) => !stage.value || row.inspection_type === stage.value,
  ),
)
const chips = computed(() =>
  [
    { value: '', label: __('All of them', null, CTX) },
    { value: 'Rejected', label: __('All rejected', null, CTX) },
    { value: 'draft', label: __('Drafts', null, CTX) },
    { value: 'Accepted', label: __('All approved', null, CTX) },
  ]
    .map((chip) => ({
      ...chip,
      count: staged.value.filter(TESTS[chip.value]).length,
    }))
    .filter((chip) => !chip.value || chip.count || chip.value === filter.value),
)
const rows = computed(() => staged.value.filter(TESTS[filter.value]))
const rate = computed(() => {
  const { tasa_aprobacion: value, total } = props.read.data?.kpis || {}
  return total
    ? __('{0} of {1} inspections passed', [percent(value), total], CTX)
    : ''
})
const lotOf = (row) => row.batch_no || row.item_serial_no
const lineOf = (row) =>
  [
    stageWords().find((one) => one.value === row.inspection_type)?.label,
    formatDate(row.report_date),
    row.batch_no
      ? __('lot {0}', [row.batch_no], CTX)
      : row.item_serial_no && __('serial {0}', [row.item_serial_no], CTX),
    row.remarks,
  ]
    .filter(Boolean)
    .join(', ')
</script>
