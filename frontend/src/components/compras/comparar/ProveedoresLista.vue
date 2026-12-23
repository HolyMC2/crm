<template>
  <!-- How each supplier delivers: their mark, and the three things behind it.
       The agreements with a set amount follow, only in a shop that has any. -->
  <section class="flex flex-col gap-3 pt-3" data-tab-proveedores>
    <SearchPanel
      v-model:open="panel"
      class="-mx-3.5"
      :query="query"
      :placeholder="__('Search a supplier', null, CTX)"
      @update:query="(value) => (query = value)"
    >
      <template v-if="months !== 6 || order !== 'score'" #active>
        <div class="flex flex-wrap gap-x-2">
          <button
            v-if="months !== 6"
            type="button"
            :class="chipClass(true)"
            @click="months = 6"
          >
            {{ __('{0} months', [months], CTX) }}
            <span class="lucide-x -mr-1 size-4 flex-none" aria-hidden="true" />
          </button>
          <button
            v-if="order !== 'score'"
            type="button"
            :class="chipClass(true)"
            @click="order = 'score'"
          >
            {{ ORDERS.find((one) => one.value === order)?.label }}
            <span class="lucide-x -mr-1 size-4 flex-none" aria-hidden="true" />
          </button>
        </div>
      </template>
      <ChipGroup
        :label="__('What they did in the last', null, CTX)"
        :model-value="months"
        :options="
          [3, 6, 12].map((value) => ({
            value,
            label: __('{0} months', [value], CTX),
          }))
        "
        :allow-empty="false"
        testid="meses"
        @update:model-value="(value) => (months = value)"
      />
      <ChipGroup
        :label="__('First, the ones with', null, CTX)"
        :model-value="order"
        :options="orders"
        :allow-empty="false"
        testid="orden"
        @update:model-value="(value) => (order = value)"
      />
    </SearchPanel>
    <EmptyState
      v-if="scores.error && !scores.data"
      :state="scores.refused ? 'denied' : 'error'"
      :title="
        scores.refused
          ? __('This is not in your access', null, 'Inventario')
          : __('The suppliers did not load', null, CTX)
      "
      :message="scores.error"
      :action="scores.refused ? '' : __('Retry', null, CTX)"
      data-scorecards-error
      @action="load"
    />
    <div
      v-else-if="!scores.data"
      role="status"
      :aria-label="__('Going over your suppliers…', null, CTX)"
      class="space-y-3"
    >
      <div v-for="n in 6" :key="n" class="skel h-14 rounded-6" />
    </div>
    <template v-else>
      <FilterChips
        v-if="suppliers.length"
        class="-mx-4"
        :model-value="grade"
        :chips="chips"
        :label="__('Mark', null, CTX)"
        data-grade-chips
        @update:model-value="(value) => (grade = value)"
      />
      <EmptyState
        v-if="!rows.length"
        :title="
          query || grade
            ? __('No supplier here with that', null, CTX)
            : __('No orders in these months', null, CTX)
        "
        :action="query || grade ? __('See everything', null, 'Inventario') : ''"
        @action="(query = ''), (grade = '')"
      />
      <ListGroup v-else tag="ul" data-supplier-list>
        <li v-for="row in rows" :key="row.supplier">
          <ListRow
            :avatar="row.supplier_name"
            :title="row.supplier_name"
            :subtitle="marksOf(row)"
            :subtitle-lines="2"
            :meta="
              known(row.total_spend)
                ? bigMoney(row.total_spend, row.currency || currency)
                : ''
            "
            :to="recordTo('Supplier', row.supplier)"
            :data-supplier-row="row.supplier"
          >
            <template #trailing>
              <StatusChip
                v-if="gradeOf(row) !== 'none'"
                :label="`${row.grade} ${Math.round(row.score)}`"
                :tone="GRADES[row.grade]"
              />
              <StatusChip
                v-else
                :label="__('Nothing to go by', null, CTX)"
                tone="neutral"
              />
            </template>
          </ListRow>
        </li>
      </ListGroup>
    </template>

    <EmptyState
      v-if="contracts.error && !contracts.refused"
      state="error"
      :title="__('The agreements did not load', null, CTX)"
      :message="contracts.error"
      :action="__('Retry', null, CTX)"
      @action="contracts.load()"
    />
    <ListGroup
      v-else-if="agreements.length"
      tag="ul"
      :aria-label="__('Agreements with suppliers', null, CTX)"
      data-blanket-list
    >
      <li v-for="row in agreements" :key="row.name">
        <ListRow
          icon="lucide-file-text"
          :title="row.supplier_name"
          :subtitle-lines="2"
          :to="recordTo('Blanket Order', row.name)"
          :data-blanket-order="row.name"
        >
          <template #subtitle>
            <span class="flex flex-col gap-1.5">
              <span class="line-clamp-2">{{ usedOf(row) }}</span>
              <span
                class="block h-1.5 overflow-hidden rounded-full bg-surface-gray-3"
                role="progressbar"
                :aria-label="__('Used of the agreement', null, CTX)"
                :aria-valuenow="Math.min(100, row.consumed_pct)"
                aria-valuemin="0"
                aria-valuemax="100"
              >
                <span
                  class="block h-full rounded-full bg-surface-gray-6"
                  :style="{ width: `${Math.min(100, row.consumed_pct)}%` }"
                />
              </span>
            </span>
          </template>
          <template v-if="row.expired || row.expiring_soon" #trailing>
            <StatusChip
              :label="untilOf(row)"
              :tone="row.expired ? 'danger' : 'warning'"
            />
          </template>
        </ListRow>
      </li>
    </ListGroup>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { matchTokens } from '@/vendor/muelle-shell/contracts'
import {
  ChipGroup,
  EmptyState,
  FilterChips,
  ListGroup,
  ListRow,
  SearchPanel,
  StatusChip,
  chipClass,
} from '@/components/ui'
import {
  bigMoney,
  known,
  percent,
  recordTo,
} from '@/components/inventario/profundo'
import { formatDate, formatQty } from '@/utils/display'
import { formatCurrency, tenantCurrency } from '@/utils/tenantFormat'
import { CTX, rankSuppliers, signedPercent } from './comparar'

const props = defineProps({
  /** The page's reads of `evaluacion_proveedores` and `contratos_marco_proveedores`. */
  scores: { type: Object, required: true },
  contracts: { type: Object, required: true },
})

const GRADES = { A: 'success', B: 'neutral', C: 'warning', D: 'danger' }
const ORDERS = [
  { value: 'score', label: __('The best mark', null, CTX) },
  { value: 'on_time_pct', label: __('More on time', null, CTX) },
  { value: 'price_variance_pct', label: __('Steadier prices', null, CTX) },
  { value: 'quality_pass_pct', label: __('Better quality', null, CTX) },
  { value: 'total_spend', label: __('More bought', null, CTX) },
  { value: 'order_count', label: __('More orders', null, CTX) },
]

const query = ref('')
const panel = ref(false)
const grade = ref('')
const months = ref(6)
const order = ref('score')

const load = () => props.scores.load({ months: months.value })
if (!props.scores.data && !props.scores.loading) load()
if (!props.contracts.data && !props.contracts.loading) props.contracts.load()
watch(months, load)

const currency = computed(() => props.scores.data?.currency || tenantCurrency())
const suppliers = computed(() => props.scores.data?.suppliers || [])
// What nobody measured or may not be seen is not offered to sort by.
const orders = computed(() =>
  ORDERS.filter((one) => suppliers.value.some((row) => known(row[one.value]))),
)
const hasMarks = (row) =>
  known(row.on_time_pct) ||
  known(row.price_variance_pct) ||
  known(row.quality_pass_pct)
// Nobody measured is not the worst mark.
const gradeOf = (row) =>
  row.evaluated !== false && hasMarks(row) ? row.grade : 'none'
const chips = computed(() =>
  [
    {
      value: '',
      label: __('All', null, 'Inventario'),
      count: suppliers.value.length,
    },
    ...Object.keys(GRADES).map((value) => ({
      value,
      label: value,
      count: suppliers.value.filter((row) => gradeOf(row) === value).length,
    })),
    {
      value: 'none',
      label: __('Nothing to go by', null, CTX),
      count: suppliers.value.filter((row) => gradeOf(row) === 'none').length,
    },
  ].filter((chip) => !chip.value || chip.count || chip.value === grade.value),
)
const rows = computed(() =>
  rankSuppliers(suppliers.value, order.value).filter(
    (row) =>
      (!grade.value || gradeOf(row) === grade.value) &&
      (!query.value.trim() || matchTokens(query.value, row.supplier_name)),
  ),
)
const marksOf = (row) =>
  [
    known(row.on_time_pct)
      ? __(
          '{0} of {1} on time',
          [row.on_time_deliveries, row.deliveries_count],
          CTX,
        )
      : __('no deliveries', null, CTX),
    known(row.price_variance_pct) &&
      (row.price_variance_pct
        ? __('price {0}', [signedPercent(row.price_variance_pct)], CTX)
        : __('price as agreed', null, CTX)),
    known(row.quality_pass_pct) &&
      __('{0} passed quality', [percent(row.quality_pass_pct)], CTX),
    row.order_count === 1
      ? __('1 order', null, CTX)
      : __('{0} orders', [row.order_count], CTX),
  ]
    .filter(Boolean)
    .join(', ')

const agreements = computed(() =>
  (props.contracts.data?.contracts || []).filter(
    (row) => !query.value.trim() || matchTokens(query.value, row.supplier_name),
  ),
)
const usedOf = (row) =>
  [
    __(
      '{0} of {1} used',
      [formatQty(row.ordered_qty), formatQty(row.contracted_qty, 'Nos')],
      CTX,
    ),
    known(row.contracted_amount) &&
      row.contracted_amount > 0 &&
      __(
        '{0} of {1}',
        [
          formatCurrency(row.ordered_amount, props.contracts.data.currency),
          formatCurrency(row.contracted_amount, props.contracts.data.currency),
        ],
        CTX,
      ),
    row.to_date &&
      !row.expired &&
      !row.expiring_soon &&
      __('until {0}', [formatDate(row.to_date)], CTX),
  ]
    .filter(Boolean)
    .join(', ')
const untilOf = (row) => {
  const left = Number(row.days_remaining)
  if (row.expired) return __('Ended', null, CTX)
  if (left === 0) return __('Ends today', null, CTX)
  if (left === 1) return __('Ends tomorrow', null, CTX)
  return __('Ends in {0} days', [left], CTX)
}
</script>
