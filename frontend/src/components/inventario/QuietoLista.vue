<template>
  <!-- Where the money stands still: how much, how old, and the products to move,
       clear or stop ordering, dearest first. A tap on one opens what to do. -->
  <section class="flex flex-col gap-3 pt-3" data-tab-antiguedad>
    <SearchPanel
      v-model:open="panel"
      class="-mx-3.5"
      :query="query"
      :placeholder="__('Search a product', null, CTX)"
      @update:query="(value) => (query = value)"
    >
      <template v-if="store || days !== 90" #active>
        <div class="flex flex-wrap gap-x-2">
          <button
            v-if="store"
            type="button"
            :class="chipClass(true)"
            :aria-label="__('Remove filter {0}', [storeLabel(store)], CTX)"
            @click="store = ''"
          >
            {{ storeLabel(store) }}
            <span class="lucide-x -mr-1 size-4 flex-none" aria-hidden="true" />
          </button>
          <button
            v-if="days !== 90"
            type="button"
            :class="chipClass(true)"
            :aria-label="
              __('Remove filter {0}', [__('{0} days', [days], CTX)], CTX)
            "
            @click="days = 90"
          >
            {{ __('{0} days', [days], CTX) }}
            <span class="lucide-x -mr-1 size-4 flex-none" aria-hidden="true" />
          </button>
        </div>
      </template>
      <ChipGroup
        :label="__('Still for more than', null, CTX)"
        :model-value="days"
        :options="
          [60, 90, 180].map((value) => ({
            value,
            label: __('{0} days', [value], CTX),
          }))
        "
        :allow-empty="false"
        testid="quieto-dias"
        @update:model-value="(value) => (days = value)"
      />
      <ChipGroup
        v-if="storeOptions.length > 1"
        :label="__('Store', null, CTX)"
        :model-value="store"
        :options="[{ value: '', label: __('All', null, CTX) }, ...storeOptions]"
        :allow-empty="false"
        testid="quieto-bodega"
        @update:model-value="(value) => (store = value)"
      />
      <Button
        :label="__('Download the list', null, CTX)"
        icon-left="lucide-download"
        :disabled="!rows.length"
        data-export-csv
        @click="download"
      />
    </SearchPanel>

    <EmptyState
      v-if="read.error && !read.data"
      :state="read.refused ? 'denied' : 'error'"
      :title="
        read.refused
          ? __('This is not in your access', null, CTX)
          : __('The inventory did not load', null, CTX)
      "
      :message="read.error"
      :action="read.refused ? '' : __('Retry', null, CTX)"
      @action="load"
    />
    <div
      v-else-if="!read.data"
      role="status"
      :aria-label="__('Adding up the inventory…', null, CTX)"
      class="space-y-3"
    >
      <div class="skel h-32 rounded-7" />
      <div v-for="n in 6" :key="n" class="skel h-14 rounded-6" />
    </div>
    <template v-else>
      <button
        v-if="read.data.total_qty"
        type="button"
        class="state-layer block w-full rounded-7 bg-surface-gray-1 px-4 py-3 text-left"
        :aria-expanded="String(detail)"
        data-aging-answer
        @click="detail = !detail"
      >
        <span class="flex items-start justify-between gap-2">
          <span class="min-w-0">
            <span
              class="num block text-4xl font-semibold leading-none text-ink-gray-9"
              data-still
              >{{
                costs ? bigMoney(still.value, currency) : pieces(still.qty)
              }}</span
            >
            <span
              class="mt-1 block text-sm text-[var(--muelle-on-surface-variant)]"
              >{{ answer }}</span
            >
          </span>
          <span
            class="lucide-chevron-down size-5 flex-none text-ink-gray-6 transition-transform"
            :class="detail ? 'rotate-180' : ''"
            aria-hidden="true"
          />
        </span>
        <span
          v-if="buckets.some((bucket) => bucket.share)"
          class="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-full"
          aria-hidden="true"
          data-aging-buckets
        >
          <span
            v-for="bucket in buckets.filter((one) => one.share)"
            :key="bucket.key"
            :class="AGE[bucket.key]"
            :style="{ flex: `${bucket.share} 1 4px` }"
            :data-bucket="bucket.key"
          />
        </span>
      </button>
      <ExpandTransition>
        <dl v-if="detail" class="px-4 text-sm" data-aging-detail>
          <div
            v-for="bucket in buckets"
            :key="bucket.key"
            class="flex min-h-10 items-center gap-2"
          >
            <dt class="flex min-w-0 flex-1 items-center gap-2 text-ink-gray-8">
              <span
                class="size-2.5 flex-none rounded-full"
                :class="AGE[bucket.key]"
                aria-hidden="true"
              />
              <span class="min-w-0">
                {{ bucket.label }}
                <span class="num block text-xs text-ink-gray-6"
                  >{{ pieces(bucket.qty) }}, {{ percent(bucket.share) }}</span
                >
              </span>
            </dt>
            <dd v-if="costs" class="num font-medium text-ink-gray-9">
              {{ bigMoney(bucket.value, currency) }}
            </dd>
          </div>
          <div
            v-for="fact in facts"
            :key="fact.label"
            class="flex min-h-10 items-center gap-2 border-t border-outline-gray-1"
          >
            <dt class="flex-1 text-ink-gray-8">{{ fact.label }}</dt>
            <dd class="num font-medium text-ink-gray-9">{{ fact.value }}</dd>
          </div>
        </dl>
      </ExpandTransition>

      <EmptyState
        v-if="!rows.length"
        :title="
          query
            ? __('No still product by that name', null, CTX)
            : __('Everything here is moving', null, CTX)
        "
        :message="
          query
            ? ''
            : __('Nothing has been still for more than {0} days.', [days], CTX)
        "
        :action="query ? __('Clear the search', null, CTX) : ''"
        @action="query = ''"
      />
      <template v-else>
        <ListGroup tag="ul" data-dead-stock-list>
          <li v-for="row in rows.slice(0, shown)" :key="keyOf(row)">
            <ListRow
              :title="row.item_name"
              :meta="metaOf(row)"
              :subtitle-lines="2"
              :selected="open && keyOf(row) === keyOf(picked)"
              data-dead-stock-row
              @click="pick(row)"
            >
              <template #subtitle>{{ whereOf(row) }}</template>
              <template v-if="done[keyOf(row)]" #trailing>
                <StatusChip :label="done[keyOf(row)].label" tone="neutral" />
              </template>
            </ListRow>
          </li>
        </ListGroup>
        <Button
          v-if="rows.length > shown"
          class="min-h-11 w-full"
          :label="__('Show {0} more of {1}', moreOf, CTX)"
          data-dead-stock-more
          @click="shown += PAGE"
        />
      </template>
    </template>

    <QuietoSheet
      v-if="picked"
      v-model:open="open"
      :item="picked"
      :done="done[keyOf(picked)]"
      :warehouses="warehouses"
      :company="read.data?.company || ''"
      :currency="currency"
      @done="(entry) => (done[entry.key] = entry)"
      @undone="(key) => delete done[key]"
    />
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, reactive, ref, watch } from 'vue'
import { matchTokens } from '@/vendor/muelle-shell/contracts'
import {
  Button,
  ChipGroup,
  EmptyState,
  ExpandTransition,
  ListGroup,
  ListRow,
  SearchPanel,
  StatusChip,
  chipClass,
} from '@/components/ui'
import { formatQty } from '@/utils/display'
import { formatCurrency, tenantCurrency } from '@/utils/tenantFormat'
import {
  CTX,
  bigMoney,
  buildDeadStockCsv,
  known,
  percent,
  pieces,
  stores,
} from './profundo'

const QuietoSheet = defineAsyncComponent(() => import('./QuietoSheet.vue'))

const props = defineProps({
  /** The page's read of `antiguedad_inventario`; it outlives a change of tab. */
  read: { type: Object, required: true },
})

const PAGE = 40
// Older weighs more: two greys, then amber, then red.
const AGE = {
  '0-30': 'bg-surface-gray-4',
  '31-60': 'bg-surface-gray-5',
  '61-90': 'bg-surface-amber-3',
  '90+': 'bg-surface-red-5',
}

const query = ref('')
const panel = ref(false)
const detail = ref(false)
const store = ref('')
const days = ref(90)
const shown = ref(PAGE)
const open = ref(false)
const picked = ref(null)
const done = reactive({})

const load = () =>
  props.read.load({
    dead_stock_days: days.value,
    compact: 1,
    ...(store.value ? { warehouse: store.value } : {}),
  })
if (!props.read.data && !props.read.loading) load()
watch([store, days], load)
watch([query, store, days], () => (shown.value = PAGE))

const currency = computed(() => props.read.data?.currency || tenantCurrency())
const costs = computed(() => known(props.read.data?.total_value))
const warehouses = computed(() => stores(props.read.data?.warehouses))
const labels = computed(
  () => new Map(warehouses.value.map((row) => [row.value, row.label])),
)
const storeLabel = (name) => labels.value.get(name) || name

// The stores to choose from are the ones with something still, as the read of
// the whole business said it.
const storeOptions = ref([])
watch(
  () => props.read.data,
  (data) => {
    if (!data || data.warehouse) return
    const names = new Set(data.dead_stock_items.map((row) => row.warehouse))
    storeOptions.value = warehouses.value.filter((row) => names.has(row.value))
  },
  { immediate: true },
)

// The list narrows at the tap; the totals of the store follow with its read.
const still = computed(() => {
  const data = props.read.data
  if (!store.value || data.warehouse === store.value)
    return { value: data.dead_stock_value, qty: data.dead_stock_qty }
  return inStore.value.reduce(
    (sum, row) => ({
      value: sum.value + (row.dead_stock_value || 0),
      qty: sum.qty + (row.dead_stock_qty || 0),
    }),
    { value: 0, qty: 0 },
  )
})
const inStore = computed(() =>
  (props.read.data?.dead_stock_items || []).filter(
    (row) => !store.value || row.warehouse === store.value,
  ),
)
const rows = computed(() =>
  query.value.trim()
    ? inStore.value.filter((row) =>
        matchTokens(query.value, row.item_name, row.item_code),
      )
    : inStore.value,
)
const moreOf = computed(() => [
  Math.min(PAGE, rows.value.length - shown.value),
  rows.value.length,
])

const buckets = computed(() => {
  const all = props.read.data?.buckets || []
  const field = costs.value ? 'value' : 'qty'
  const total = all.reduce((sum, bucket) => sum + (bucket[field] || 0), 0)
  return all.map((bucket) => ({
    ...bucket,
    label: {
      '0-30': __('0 to 30 days', null, CTX),
      '31-60': __('31 to 60 days', null, CTX),
      '61-90': __('61 to 90 days', null, CTX),
      '90+': __('More than 90 days', null, CTX),
    }[bucket.key],
    share: total > 0 ? ((bucket[field] || 0) / total) * 100 : 0,
  }))
})
const answer = computed(() => {
  const data = props.read.data
  if (!costs.value)
    return __(
      'still for more than {0} days, of {1}',
      [days.value, pieces(data.total_qty)],
      CTX,
    )
  return __(
    'still for more than {0} days, {1} of {2}',
    [
      days.value,
      percent(data.dead_stock_pct),
      bigMoney(data.total_value, currency.value),
    ],
    CTX,
  )
})
const facts = computed(() => {
  const data = props.read.data
  return [
    costs.value && {
      label: __('Slow, more than 60 days', null, CTX),
      value: `${bigMoney(data.slow_moving_value, currency.value)}, ${percent(data.slow_moving_pct)}`,
    },
    {
      label: __('Average age', null, CTX),
      value: __('{0} days', [Math.round(data.weighted_avg_age || 0)], CTX),
    },
    {
      label: __('Products in stock', null, CTX),
      value: pieces(data.items_count ?? data.items?.length ?? 0).replace(
        /\D+$/u,
        '',
      ),
    },
  ].filter(Boolean)
})

const keyOf = (row) => `${row.item_code}::${row.warehouse}`
// A name several products share says nothing: those carry their code.
const shared = computed(() => {
  const codes = new Map()
  for (const row of props.read.data?.dead_stock_items || [])
    codes.set(
      row.item_name,
      (codes.get(row.item_name) || new Set()).add(row.item_code),
    )
  return new Set(
    [...codes].filter(([, set]) => set.size > 1).map(([name]) => name),
  )
})
const whereOf = (row) =>
  [
    __('{0} days', [row.oldest_age_days], CTX),
    costs.value && formatQty(row.dead_stock_qty, row.stock_uom),
    storeLabel(row.warehouse),
    shared.value.has(row.item_name) && row.item_code,
  ]
    .filter(Boolean)
    .join(', ')
// Money leads for who sees it; a product nobody priced says so instead of $0.
const metaOf = (row) => {
  if (!costs.value) return formatQty(row.dead_stock_qty, row.stock_uom)
  return row.dead_stock_value
    ? formatCurrency(row.dead_stock_value, currency.value)
    : __('No cost', null, CTX)
}

function pick(row) {
  picked.value = row
  open.value = true
}

function download() {
  const url = URL.createObjectURL(
    new Blob([buildDeadStockCsv(rows.value)], {
      type: 'text/csv;charset=utf-8;',
    }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = `${__('still-inventory', null, CTX)}-${props.read.data.as_of_date}.csv`
  link.click()
  URL.revokeObjectURL(url)
}
</script>
