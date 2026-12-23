<template>
  <!-- Who to buy from: each supplier with how much of the request it covers and
       where it wins, then every product with its prices side by side. A tap on
       a supplier or a price opens that quote, and its order starts there. -->
  <section class="flex flex-col gap-3 pt-3" data-tab-comparar>
    <SearchPanel
      v-model:open="panel"
      class="-mx-3.5"
      :query="query"
      :placeholder="__('Search a product or supplier', null, CTX)"
      @update:query="(value) => (query = value)"
    />
    <EmptyState
      v-if="read.error && !read.data"
      :state="read.refused ? 'denied' : 'error'"
      :title="
        read.refused
          ? __('This is not in your access', null, 'Inventario')
          : __('The quotes did not load', null, CTX)
      "
      :message="read.error"
      :action="read.refused ? '' : __('Retry', null, CTX)"
      data-quotes-error
      @action="read.load()"
    />
    <div
      v-else-if="!read.data"
      role="status"
      :aria-label="__('Lining up the quotes…', null, CTX)"
      class="space-y-3"
    >
      <div class="skel h-20 rounded-7" />
      <div v-for="n in 5" :key="n" class="skel h-14 rounded-6" />
    </div>
    <EmptyState
      v-else-if="!groups.length"
      :title="__('No quotes to compare', null, CTX)"
      :message="
        __(
          'Ask several suppliers for a price; what they answer lines up here.',
          null,
          CTX,
        )
      "
    />
    <template v-else>
      <FilterChips
        v-if="requests.length > 1"
        class="-mx-4"
        :model-value="request"
        :chips="
          requests.map((name) => ({
            value: name || 'loose',
            label: name
              ? __('Request {0}', [shortNumber(name)], CTX)
              : __('Without a request', null, CTX),
          }))
        "
        :deselectable="false"
        :label="__('Which request', null, CTX)"
        data-quote-requests
        @update:model-value="(value) => (chosen = value)"
      />
      <div
        v-if="saving > 0"
        class="rounded-7 bg-surface-gray-1 px-4 py-3"
        data-quotes-answer
      >
        <p class="num text-4xl font-semibold leading-none text-ink-gray-9">
          {{ bigMoney(saving, currency) }}
        </p>
        <p class="mt-1 text-sm text-[var(--muelle-on-surface-variant)]">
          {{
            __(
              'between the dearest and the cheapest of each product',
              null,
              CTX,
            )
          }}
        </p>
      </div>
      <ListGroup tag="ul" data-quote-suppliers>
        <li v-for="quote in quotes" :key="quote.quotation">
          <ListRow
            :title="quote.supplier_name"
            :subtitle="coverOf(quote)"
            :subtitle-lines="2"
            :meta="
              known(quote.landed_total)
                ? formatCurrency(quote.landed_total, quote.currency || currency)
                : ''
            "
            :data-quote="quote.quotation"
            @click="pick(quote.quotation)"
          >
            <template
              v-if="ordered[quote.quotation] || quote.expired"
              #trailing
            >
              <StatusChip
                :label="
                  ordered[quote.quotation]
                    ? __('Order in draft', null, CTX)
                    : __('Expired', null, CTX)
                "
                :tone="ordered[quote.quotation] ? 'neutral' : 'warning'"
              />
            </template>
          </ListRow>
        </li>
      </ListGroup>

      <EmptyState
        v-if="!rows.length"
        :title="__('No product here with that', null, CTX)"
        :action="__('Clear the search', null, 'Inventario')"
        @action="query = ''"
      />
      <!-- At a desk: one row per product, one column per supplier. -->
      <div v-else-if="columns.length" data-quote-matrix>
        <div
          class="sticky top-16 z-10 grid items-end gap-x-3 border-b border-outline-gray-1 bg-surface-base px-4 py-2 text-sm"
          :style="tracks"
        >
          <span class="text-ink-gray-6">{{ __('Product', null, CTX) }}</span>
          <button
            v-for="quote in columns"
            :key="quote.quotation"
            type="button"
            class="state-layer line-clamp-2 rounded-4 text-right font-medium text-ink-gray-8"
            :title="quote.supplier_name"
            @click="pick(quote.quotation)"
          >
            {{ quote.supplier_name }}
          </button>
        </div>
        <div
          v-for="group in rows"
          :key="group.group_key"
          class="grid items-start gap-x-3 border-b border-outline-gray-1 px-4 py-2"
          :style="tracks"
          :data-group-key="group.group_key"
        >
          <span class="min-w-0">
            <span
              class="line-clamp-2 break-words text-md font-medium leading-snug text-ink-gray-9"
              >{{ group.item_name }}</span
            >
            <span class="text-sm text-ink-gray-6">{{ needOf(group) }}</span>
          </span>
          <button
            v-for="quote in columns"
            :key="quote.quotation"
            type="button"
            class="state-layer min-h-11 rounded-4 text-right"
            :disabled="!bidOf(group, quote)"
            @click="pick(quote.quotation)"
          >
            <PrecioOferta
              v-if="bidOf(group, quote)"
              :bid="bidOf(group, quote)"
              :group="group"
              :currency="currency"
            />
            <span v-else class="text-sm text-ink-gray-5">{{
              __('Did not quote it', null, CTX)
            }}</span>
          </button>
        </div>
        <p
          v-if="quotes.length > columns.length"
          class="px-4 py-2 text-sm text-ink-gray-6"
        >
          {{
            __(
              '{0} more suppliers are in the list above.',
              [quotes.length - columns.length],
              CTX,
            )
          }}
        </p>
      </div>
      <!-- In the hand: each product with its prices, the best first. -->
      <div
        v-for="group in rows"
        v-else
        :key="group.group_key"
        class="flex flex-col"
        :data-group-key="group.group_key"
      >
        <p
          class="line-clamp-3 break-words px-4 text-md font-semibold leading-snug text-ink-gray-9"
        >
          {{ group.item_name }}
        </p>
        <p class="px-4 pb-1 text-sm text-ink-gray-6">{{ needOf(group) }}</p>
        <ListGroup tag="ul">
          <li v-for="bid in group.bids" :key="bid.quotation">
            <button
              type="button"
              class="state-layer flex w-full items-start gap-3 px-4 py-2 text-left"
              :data-bid-quotation="bid.quotation"
              @click="pick(bid.quotation)"
            >
              <span class="min-w-0 flex-1">
                <span
                  class="line-clamp-2 break-words text-base leading-snug text-ink-gray-9"
                  >{{ bid.supplier_name }}</span
                >
                <span class="text-sm text-ink-gray-6">{{ termsOf(bid) }}</span>
              </span>
              <PrecioOferta
                class="max-w-[45%] flex-none text-right"
                :bid="bid"
                :group="group"
                :currency="currency"
              />
            </button>
          </li>
        </ListGroup>
      </div>
    </template>

    <CotizacionSheet
      v-if="picked"
      v-model:open="sheet"
      :quote="picked"
      :lines="linesOf(groups, picked.quotation)"
      :currency="currency"
      :may-order="Boolean(read.data?.capabilities?.create_po)"
      :order="ordered[picked.quotation]"
      @ordered="(name, order) => (ordered[name] = order)"
      @undone="(name) => delete ordered[name]"
    />
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, reactive, ref } from 'vue'
import { matchTokens } from '@/vendor/muelle-shell/contracts'
import {
  EmptyState,
  FilterChips,
  ListGroup,
  ListRow,
  SearchPanel,
  StatusChip,
} from '@/components/ui'
import { bigMoney, known } from '@/components/inventario/profundo'
import { formatDate, formatQty } from '@/utils/display'
import { formatCurrency, tenantCurrency } from '@/utils/tenantFormat'
import PrecioOferta from './PrecioOferta.vue'
import { CTX, answering, linesOf, requestsOf, shortNumber } from './comparar'

const CotizacionSheet = defineAsyncComponent(
  () => import('./CotizacionSheet.vue'),
)

const props = defineProps({
  /** The page's read of `listar_comparativo_cotizaciones`. */
  read: { type: Object, required: true },
  /** The width the page gives the list, for the table at a desk. */
  width: { type: Number, default: 0 },
  /** The request a document sent here with. */
  asked: { type: String, default: '' },
})
if (!props.read.data && !props.read.loading) props.read.load()

const query = ref('')
const panel = ref(false)
const chosen = ref(props.asked)
const picked = ref(null)
const sheet = ref(false)
const ordered = reactive({})

const currency = computed(() => props.read.data?.currency || tenantCurrency())
const groups = computed(() => props.read.data?.groups || [])
const requests = computed(() => requestsOf(groups.value))
const request = computed(() =>
  requests.value.some((name) => (name || 'loose') === chosen.value)
    ? chosen.value
    : requests.value[0] || 'loose',
)
const inRequest = computed(() =>
  groups.value.filter(
    (group) => (group.request_for_quotation || 'loose') === request.value,
  ),
)
const quotes = computed(() =>
  answering(
    props.read.data?.quotations || [],
    groups.value,
    request.value === 'loose' ? '' : request.value,
  ),
)
const rows = computed(() =>
  query.value.trim()
    ? inRequest.value.filter((group) =>
        matchTokens(
          query.value,
          group.item_name,
          group.item_code,
          ...group.bids.map((bid) => bid.supplier_name),
        ),
      )
    : inRequest.value,
)
const saving = computed(() =>
  inRequest.value.reduce(
    (sum, group) => sum + (Number(group.savings_amount) || 0),
    0,
  ),
)

// A column per supplier only where each one has room for a price.
const PRODUCT = 260
const PRICE = 132
const columns = computed(() => {
  const room = Math.floor((props.width - 32 - PRODUCT) / (PRICE + 12))
  if (props.width < 720 || quotes.value.length < 2 || room < 2) return []
  return quotes.value.slice(0, room)
})
const tracks = computed(() => ({
  gridTemplateColumns: `minmax(0, 1fr) repeat(${columns.value.length}, ${PRICE}px)`,
}))
const bidOf = (group, quote) =>
  group.bids.find((bid) => bid.quotation === quote.quotation)

const needOf = (group) => {
  const most = Math.max(...group.bids.map((bid) => Number(bid.stock_qty) || 0))
  return most > 0 ? formatQty(most, group.stock_uom) : ''
}
const days = (value) =>
  value === 0
    ? __('same day', null, CTX)
    : value === 1
      ? __('in 1 day', null, CTX)
      : __('in {0} days', [Math.round(value)], CTX)
const termsOf = (bid) =>
  [
    bid.expired && __('expired', null, CTX),
    known(bid.lead_time_days)
      ? days(bid.lead_time_days)
      : __('did not say when', null, CTX),
  ]
    .filter(Boolean)
    .join(', ')
const coverOf = (quote) =>
  [
    quote.items_asked > quote.items_quoted
      ? __(
          'only {0} of {1} products',
          [quote.items_quoted, quote.items_asked],
          CTX,
        )
      : quote.items_quoted === 1
        ? __('1 product', null, 'Inventario')
        : __('{0} products', [quote.items_quoted], 'Inventario'),
    quote.items_unpriced > 0 &&
      __('{0} without a price', [quote.items_unpriced], CTX),
    quote.lowest_price_wins > 0 &&
      __('cheapest in {0}', [quote.lowest_price_wins], CTX),
    known(quote.avg_lead_time_days) && days(quote.avg_lead_time_days),
    quote.valid_till &&
      !quote.expired &&
      __('good until {0}', [formatDate(quote.valid_till)], CTX),
  ]
    .filter(Boolean)
    .join(', ')

function pick(name) {
  picked.value = props.read.data.quotations.find(
    (quote) => quote.quotation === name,
  )
  sheet.value = Boolean(picked.value)
}
</script>
