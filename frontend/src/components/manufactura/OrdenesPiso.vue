<template>
  <!-- What to make now: the started orders that have their material first. A
       row is the whole tap: it opens on how many came out. -->
  <section class="flex flex-col gap-3 pt-3" data-tab-ordenes>
    <SearchPanel
      v-model:open="panel"
      class="-mx-3.5"
      :query="query"
      :placeholder="__('Search a product or order', null, CTX)"
      @update:query="(value) => (query = value)"
    />
    <FilterChips
      class="-mx-4"
      :model-value="filter"
      :chips="chips"
      :label="__('Which orders', null, CTX)"
      data-piso-chips
      @update:model-value="choose"
    />
    <EmptyState
      v-if="!rows.length"
      :title="
        query || (filter && filter !== 'done')
          ? __('No order here with that', null, CTX)
          : filter
            ? __('Nothing finished yet', null, CTX)
            : __('Nothing to make', null, CTX)
      "
      :action="query || filter ? __('See what is left to make', null, CTX) : ''"
      @action="(query = ''), choose('')"
    />
    <ListGroup v-else tag="ul" data-piso-orders>
      <li v-for="order in rows" :key="order.name">
        <ListRow
          :title="order.item_name || order.production_item"
          :subtitle-lines="2"
          :meta="doneOf(order)"
          :data-work-order="order.name"
          @click="pick(order)"
        >
          <template #subtitle>
            <span class="flex flex-col gap-1.5">
              <span class="line-clamp-2 break-words">
                <span v-if="late(order, today)" class="text-ink-red-7"
                  >{{ dueOf(order) }}, </span
                ><template v-else-if="dueOf(order)"
                  >{{ dueOf(order) }}, </template
                >{{ noteOf(order) }}
              </span>
              <span
                v-if="Number(order.produced_qty) > 0"
                class="block h-1.5 overflow-hidden rounded-full bg-surface-gray-3"
                role="progressbar"
                :aria-label="__('Progress', null, CTX)"
                :aria-valuenow="order.progress_pct"
                aria-valuemin="0"
                aria-valuemax="100"
              >
                <span
                  class="block h-full rounded-full bg-surface-green-3"
                  :style="{ width: `${order.progress_pct}%` }"
                />
              </span>
            </span>
          </template>
          <template v-if="missing(order)" #trailing>
            <StatusChip
              :label="__('Missing material', null, CTX)"
              tone="warning"
            />
          </template>
        </ListRow>
      </li>
    </ListGroup>
    <p v-if="today_line" class="px-4 text-sm text-ink-gray-6" data-piso-today>
      {{ today_line }}
    </p>

    <AvanceSheet
      v-if="picked"
      v-model:open="sheet"
      :order="picked"
      :can-record="Boolean(board.can_record_progress)"
      :currency="board.currency"
      @made="(name, made) => put(name, (order) => after(order, made))"
      @undone="(order) => put(order.name, () => order)"
      @saved="emit('saved')"
    />
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, ref } from 'vue'
import { matchTokens } from '@/vendor/muelle-shell/contracts'
import {
  EmptyState,
  FilterChips,
  ListGroup,
  ListRow,
  SearchPanel,
  StatusChip,
} from '@/components/ui'
import { formatDate, formatQty } from '@/utils/display'
import { shortNumber } from '@/components/compras/comparar/comparar'
import { percent } from '@/components/inventario/profundo'
import { CTX, after, byTurn, doneOf, late, missing, open } from './piso'

const AvanceSheet = defineAsyncComponent(() => import('./AvanceSheet.vue'))

const props = defineProps({
  /** The page's read of `tablero_produccion` (what is open). */
  read: { type: Object, required: true },
  /** The same read of what is finished, asked for with its chip. */
  finished: { type: Object, required: true },
})
const emit = defineEmits(['saved'])

const query = ref('')
const panel = ref(false)
const filter = ref('')
const picked = ref(null)
const sheet = ref(false)

const board = computed(() => props.read.data)
const today = computed(() => String(board.value.as_of_date || ''))
const orders = computed(() => board.value.work_orders || [])

const TESTS = {
  '': open,
  ready: (order) => open(order) && !missing(order),
  missing: (order) => open(order) && missing(order) > 0,
  started: (order) => open(order) && order.status === 'In Process',
}
const chips = computed(() => {
  const count = (key) => orders.value.filter(TESTS[key]).length
  return [
    { value: '', label: __('To make', null, CTX), count: count('') },
    { value: 'started', label: __('Started', null, CTX) },
    { value: 'ready', label: __('With its material', null, CTX) },
    { value: 'missing', label: __('Missing material', null, CTX) },
  ]
    .map((chip) => ({ ...chip, count: count(chip.value) }))
    .filter((chip) => !chip.value || chip.count || chip.value === filter.value)
    .concat({ value: 'done', label: __('Finished', null, CTX) })
})
function choose(value) {
  filter.value = value
  if (value === 'done') props.finished.load()
}
const rows = computed(() => {
  const from =
    filter.value === 'done'
      ? props.finished.data?.work_orders || []
      : byTurn(orders.value.filter(TESTS[filter.value]), today.value)
  return query.value.trim()
    ? from.filter((order) =>
        matchTokens(
          query.value,
          order.item_name,
          order.production_item,
          order.name,
        ),
      )
    : from
})

// Two orders of the same product are told apart by their number.
const shared = computed(() => {
  const seen = new Map()
  for (const order of orders.value)
    seen.set(order.item_name, (seen.get(order.item_name) || 0) + 1)
  return seen
})
const dueOf = (order) =>
  open(order) && order.expected_delivery_date
    ? late(order, today.value)
      ? __('Was for {0}', [formatDate(order.expected_delivery_date)], CTX)
      : __('For {0}', [formatDate(order.expected_delivery_date)], CTX)
    : ''
const noteOf = (order) =>
  [
    open(order)
      ? __('{0} to go', [formatQty(order.remaining_qty, order.stock_uom)], CTX)
      : __('finished', null, CTX),
    shared.value.get(order.item_name) > 1 &&
      __('order {0}', [shortNumber(order.name)], CTX),
  ]
    .filter(Boolean)
    .join(', ')
const today_line = computed(() => {
  const { produced_today: made, avg_progress_pct: progress } =
    board.value.kpis || {}
  return made > 0
    ? __(
        '{0} made today, the open orders are at {1}',
        [formatQty(made, 'Nos'), percent(progress)],
        CTX,
      )
    : ''
})

const put = (name, change) =>
  props.read.patch(({ work_orders: all }) => ({
    work_orders: all.map((order) =>
      order.name === name ? change(order) : order,
    ),
  }))
function pick(order) {
  picked.value = order
  sheet.value = true
}
</script>
