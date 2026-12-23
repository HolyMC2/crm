<template>
  <!-- What was ordered against what arrived and what was billed: the orders
       that do not add up first, each saying what is off. -->
  <section class="flex flex-col gap-3 pt-3" data-tab-cotejo>
    <SearchPanel
      v-model:open="panel"
      class="-mx-3.5"
      :query="query"
      :placeholder="__('Search a supplier or order', null, CTX)"
      @update:query="(value) => (query = value)"
    >
      <template v-if="tolerance !== 1" #active>
        <button type="button" :class="chipClass(true)" @click="tolerance = 1">
          {{ __('Up to {0} % off', [tolerance], CTX) }}
          <span class="lucide-x -mr-1 size-4 flex-none" aria-hidden="true" />
        </button>
      </template>
      <ChipGroup
        :label="__('Let pass a difference of', null, CTX)"
        :model-value="tolerance"
        :options="[0, 1, 2, 5].map((value) => ({ value, label: `${value} %` }))"
        :allow-empty="false"
        testid="tolerancia"
        @update:model-value="(value) => (tolerance = value)"
      />
      <Field
        :model-value="tolerance"
        type="number"
        :label="__('Another percentage', null, CTX)"
        min="0"
        max="100"
        step="0.5"
        inputmode="decimal"
        data-tolerance-input
        @update:model-value="typed"
      />
    </SearchPanel>
    <EmptyState
      v-if="read.error && !read.data"
      :state="read.refused ? 'denied' : 'error'"
      :title="
        read.refused
          ? __('This is not in your access', null, 'Inventario')
          : __('The orders did not load', null, CTX)
      "
      :message="read.error"
      :action="read.refused ? '' : __('Retry', null, CTX)"
      data-match-error
      @action="load()"
    />
    <div
      v-else-if="!read.data"
      role="status"
      :aria-label="__('Checking orders, receipts and bills…', null, CTX)"
      class="space-y-3"
    >
      <div v-for="n in 6" :key="n" class="skel h-14 rounded-6" />
    </div>
    <template v-else>
      <FilterChips
        v-if="orders.length"
        class="-mx-4"
        :model-value="filter"
        :chips="chips"
        :label="__('What is off', null, CTX)"
        data-match-chips
        @update:model-value="(value) => (filter = value)"
      />
      <EmptyState
        v-if="!rows.length"
        :title="
          query || filter
            ? __('No order here with that', null, CTX)
            : __('No orders to check yet', null, CTX)
        "
        :action="
          query
            ? __('Look for {0} in every order', [query.trim()], CTX)
            : filter
              ? __('See everything', null, 'Inventario')
              : ''
        "
        @action="query ? load(query.trim()) : (filter = '')"
      />
      <ListGroup v-else tag="ul" data-match-list>
        <li v-for="row in rows" :key="row.purchase_order">
          <ListRow
            :title="row.supplier_name"
            :subtitle="lineOf(row)"
            :subtitle-lines="2"
            :meta="offBy(row)"
            :meta-tone="row.amount_variance ? 'danger' : ''"
            :data-match-po="row.purchase_order"
            @click="pick(row)"
          >
            <template v-if="row.status !== 'coincide'" #trailing>
              <StatusChip :label="WORDS[row.status]" :tone="TONE[row.status]" />
            </template>
          </ListRow>
        </li>
      </ListGroup>
    </template>

    <BottomSheet
      v-if="picked"
      v-model:open="sheet"
      :title="shortName(picked.supplier_name)"
      :subtitle="lineOf(picked)"
      data-match-sheet
    >
      <div class="space-y-3">
        <ListGroup>
          <ListRow
            icon="lucide-file-text"
            :title="__('See the order', null, CTX)"
            :subtitle="picked.purchase_order"
            :to="{ path: picked.route }"
            data-open-order
          />
        </ListGroup>
        <div
          v-if="known(picked.ordered_amount)"
          class="grid grid-cols-3 gap-2 px-4 text-sm"
          data-match-amounts
        >
          <span
            v-for="fact in amountsOf(picked)"
            :key="fact.label"
            class="min-w-0"
          >
            <span class="block text-ink-gray-6">{{ fact.label }}</span>
            <span class="num block break-words font-medium text-ink-gray-9">{{
              fact.value
            }}</span>
          </span>
        </div>
        <ListGroup tag="ul" data-match-lines>
          <li
            v-for="(line, index) in offFirst(picked.lines)"
            :key="`${line.item_code}-${index}`"
          >
            <ListRow
              :title="line.item_name"
              :subtitle="countsOf(line)"
              :subtitle-lines="2"
            >
              <template v-if="line.status !== 'coincide'" #trailing>
                <StatusChip
                  :label="WORDS[line.status]"
                  :tone="TONE[line.status]"
                />
              </template>
            </ListRow>
          </li>
        </ListGroup>
      </div>
    </BottomSheet>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useDebounceFn } from '@vueuse/core'
import { matchTokens } from '@/vendor/muelle-shell/contracts'
import {
  BottomSheet,
  ChipGroup,
  EmptyState,
  Field,
  FilterChips,
  ListGroup,
  ListRow,
  SearchPanel,
  StatusChip,
  chipClass,
} from '@/components/ui'
import { known, shortName } from '@/components/inventario/profundo'
import { formatDate, formatQty } from '@/utils/display'
import { formatCurrency } from '@/utils/tenantFormat'
import { CTX, MATCHES, shortNumber, signedPercent } from './comparar'

const props = defineProps({
  /** The page's read of `verificar_tres_vias`. */
  read: { type: Object, required: true },
})

const WORDS = {
  coincide: __('It adds up', null, CTX),
  diferencia_cantidad: __('Pieces', null, CTX),
  diferencia_precio: __('Price', null, CTX),
  pendiente_recepcion: __('Not arrived', null, CTX),
  pendiente_factura: __('Not billed', null, CTX),
}
const TONE = {
  coincide: 'success',
  diferencia_cantidad: 'danger',
  diferencia_precio: 'danger',
  pendiente_recepcion: 'warning',
  pendiente_factura: 'warning',
}

const query = ref('')
const panel = ref(false)
const filter = ref('')
const tolerance = ref(1)
const picked = ref(null)
const sheet = ref(false)

const load = (order = '') =>
  props.read.load({
    tolerance_pct: tolerance.value,
    ...(order ? { purchase_order: order } : {}),
  })
if (!props.read.data && !props.read.loading) load()
watch(tolerance, () => load())
const typed = useDebounceFn((value) => {
  if (value !== '' && value >= 0 && value <= 100)
    tolerance.value = Number(value)
}, 400)

const orders = computed(() => props.read.data?.rows || [])
const chips = computed(() =>
  [
    {
      value: '',
      label: __('All of them', null, 'Inventario'),
      count: orders.value.length,
    },
    ...MATCHES.map((status) => ({
      value: status,
      label: WORDS[status],
      count: orders.value.filter((row) => row.status === status).length,
    })),
  ].filter((chip) => !chip.value || chip.count || chip.value === filter.value),
)
const rows = computed(() =>
  orders.value.filter(
    (row) =>
      (!filter.value || row.status === filter.value) &&
      (!query.value.trim() ||
        matchTokens(query.value, row.supplier_name, row.purchase_order)),
  ),
)

const countsOf = (row) =>
  [
    __('{0} ordered', [formatQty(row.ordered_qty, row.uom)], CTX),
    __('{0} arrived', [formatQty(row.received_qty)], CTX),
    __('{0} billed', [formatQty(row.billed_qty)], CTX),
    row.price_variance_pct > 0 &&
      __('price {0}', [signedPercent(row.price_variance_pct)], CTX),
  ]
    .filter(Boolean)
    .join(', ')
const lineOf = (row) =>
  [
    __('Order {0}', [shortNumber(row.purchase_order)], CTX),
    formatDate(row.transaction_date),
    countsOf(row),
  ]
    .filter(Boolean)
    .join(', ')
const money = (row, value) =>
  formatCurrency(value, row.currency || props.read.data.currency)
// What a bill is over or under is the figure; an order that adds up shows its total.
const offBy = (row) => {
  if (!known(row.ordered_amount)) return ''
  return row.amount_variance
    ? `${row.amount_variance > 0 ? '+' : ''}${money(row, row.amount_variance)}`
    : money(row, row.ordered_amount)
}
const amountsOf = (row) => [
  { label: __('Ordered', null, CTX), value: money(row, row.ordered_amount) },
  { label: __('Arrived', null, CTX), value: money(row, row.received_amount) },
  { label: __('Billed', null, CTX), value: money(row, row.billed_amount) },
]

// What is off leads; the lines that add up are only there to be checked.
const offFirst = (lines) =>
  [...(lines || [])].sort(
    (a, b) => (a.status === 'coincide') - (b.status === 'coincide'),
  )

function pick(row) {
  picked.value = row
  sheet.value = true
}
</script>
