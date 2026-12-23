<template>
  <!-- Lots by the day they expire, the first to expire on top: how much is at
       risk, which ones, and a tap to set one aside or see where it went. -->
  <section class="flex flex-col gap-3" data-tab-fefo>
    <EmptyState
      v-if="read.error && !read.data"
      :state="read.refused ? 'denied' : 'error'"
      :title="
        read.refused
          ? __('This is not in your access', null, CTX)
          : __('The lots did not load', null, CTX)
      "
      :message="read.error"
      :action="read.refused ? '' : __('Retry', null, CTX)"
      data-fefo-error
      @action="load"
    />
    <div
      v-else-if="!read.data"
      role="status"
      :aria-label="__('Looking at your lots…', null, CTX)"
      class="space-y-3"
    >
      <div class="skel h-20 rounded-7" />
      <div v-for="n in 6" :key="n" class="skel h-14 rounded-6" />
    </div>
    <EmptyState
      v-else-if="!lots.length && !store"
      :title="__('No lot is about to expire', null, CTX)"
      :message="__('Nothing expires in the next 90 days.', null, CTX)"
    />
    <template v-else>
      <div class="rounded-7 bg-surface-gray-1 px-4 py-3" data-fefo-answer>
        <p class="num text-4xl font-semibold leading-none text-ink-gray-9">
          {{ costs ? bigMoney(sum.value, currency) : pieces(sum.qty) }}
        </p>
        <p class="mt-1 text-sm text-[var(--muelle-on-surface-variant)]">
          {{ answer }}
        </p>
      </div>
      <FilterChips
        class="-mx-4"
        :model-value="bucket"
        :chips="chips"
        :label="__('When it expires', null, CTX)"
        :filters-label="store ? storeName(store) : __('Store', null, CTX)"
        :filters-count="store ? 1 : 0"
        data-fefo-bucket-chips
        @update:model-value="(value) => (bucket = value)"
        @clear-filters="store = ''"
      >
        <template v-if="warehouses.length > 1" #filters>
          <ChipGroup
            :model-value="store"
            :options="[
              { value: '', label: __('All', null, CTX) },
              ...warehouses,
            ]"
            :allow-empty="false"
            :max="12"
            testid="caducidad-bodega"
            @update:model-value="(value) => (store = value)"
          />
        </template>
      </FilterChips>
      <EmptyState
        v-if="!rows.length"
        :title="__('No lot here with that', null, CTX)"
        :action="__('See everything', null, CTX)"
        @action="(bucket = ''), (store = '')"
      />
      <ListGroup v-else tag="ul" data-fefo-list>
        <li v-for="row in rows" :key="keyOf(row)">
          <ListRow
            :title="row.item_name"
            :subtitle="whereOf(row)"
            :subtitle-lines="2"
            :meta="
              known(row.value_at_risk) && row.value_at_risk
                ? formatCurrency(row.value_at_risk, currency)
                : ''
            "
            data-fefo-row
            @click="pick(row)"
          >
            <template #trailing>
              <StatusChip
                :label="aside[keyOf(row)] ? aside[keyOf(row)].label : when(row)"
                :tone="aside[keyOf(row)] ? 'neutral' : TONE[row.bucket]"
              />
            </template>
          </ListRow>
        </li>
      </ListGroup>
    </template>

    <BottomSheet
      v-if="lot"
      v-model:open="open"
      :title="shortName(lot.item_name)"
      :subtitle="lotLine"
      data-quarantine-sheet
    >
      <div class="space-y-3">
        <ListGroup>
          <ListRow
            v-if="aside[keyOf(lot)]?.to"
            icon="lucide-file-text"
            :title="aside[keyOf(lot)].label"
            :subtitle="aside[keyOf(lot)].name"
            :to="aside[keyOf(lot)].to"
          />
          <ListRow
            icon="lucide-history"
            :title="__('See where it went', null, CTX)"
            data-fefo-trace
            @click="trace"
          />
        </ListGroup>
        <p
          v-if="error"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-quarantine-error
        >
          {{ error }}
        </p>
        <template v-if="canSetAside">
          <ChipGroup
            v-if="targets.length <= 6"
            v-model="form.to"
            :label="__('Set it aside in', null, CTX)"
            :options="targets"
            :allow-empty="false"
            testid="cuarentena"
          />
          <Field
            v-else
            v-model="form.to"
            type="select"
            :label="__('Set it aside in', null, CTX)"
            :placeholder="__('Choose the store', null, CTX)"
            :options="targets"
            data-quarantine-warehouse
          />
          <Field
            v-model="form.qty"
            type="number"
            :label="
              __('How many, of {0}', [formatQty(lot.qty, lot.stock_uom)], CTX)
            "
            :error="
              Number(form.qty) > lot.qty
                ? __(
                    'There are only {0}.',
                    [formatQty(lot.qty, lot.stock_uom)],
                    CTX,
                  )
                : ''
            "
            min="0"
            step="any"
            inputmode="decimal"
            data-quarantine-qty
          />
        </template>
      </div>
      <template v-if="canSetAside" #actions>
        <Button
          :label="__('Cancel', null, CTX)"
          variant="ghost"
          size="lg"
          class="min-h-11 w-full"
          @click="open = false"
        />
        <Button
          :label="
            form.to
              ? __('Save the transfer as a draft', null, CTX)
              : __('Choose where it goes', null, CTX)
          "
          variant="solid"
          size="lg"
          class="min-h-11 w-full"
          :disabled="!ready"
          data-submit-quarantine
          @click="setAside"
        />
      </template>
    </BottomSheet>
  </section>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { call, toast } from 'frappe-ui'
import {
  BottomSheet,
  Button,
  ChipGroup,
  EmptyState,
  Field,
  FilterChips,
  ListGroup,
  ListRow,
  StatusChip,
} from '@/components/ui'
import { storeName } from '@/documentos/profiles/_generic'
import { formatDate, formatQty } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { formatCurrency, tenantCurrency } from '@/utils/tenantFormat'
import {
  API,
  CTX,
  bigMoney,
  known,
  pieces,
  recordTo,
  stores,
  shortName,
} from './profundo'

const props = defineProps({
  /** The page's read of `radar_caducidad_fefo`. */
  read: { type: Object, required: true },
})
const emit = defineEmits(['trace'])
const router = useRouter()

const TONE = {
  vencidos: 'danger',
  '30d': 'warning',
  '60d': 'neutral',
  '90d': 'neutral',
}
const bucket = ref('')
const store = ref('')
const lot = ref(null)
const open = ref(false)
const error = ref('')
const form = reactive({ to: '', qty: '' })
const aside = reactive({})

const load = () => props.read.load({ horizon_days: 90 })
if (!props.read.data && !props.read.loading) load()

const currency = computed(() => props.read.data?.currency || tenantCurrency())
const lots = computed(() => props.read.data?.lotes || [])
const costs = computed(() => known(props.read.data?.kpis?.total_value_at_risk))
// The stores to choose from are the ones that hold one of these lots.
const warehouses = computed(() =>
  stores(props.read.data?.warehouses).filter((row) =>
    lots.value.some((one) => one.warehouse === row.value),
  ),
)
const here = computed(() =>
  lots.value.filter((row) => !store.value || row.warehouse === store.value),
)
const rows = computed(() =>
  here.value.filter((row) => !bucket.value || row.bucket === bucket.value),
)
const chips = computed(() => {
  const count = (key) =>
    here.value.filter((row) => !key || row.bucket === key).length
  return [
    { value: '', label: __('All', null, CTX) },
    { value: 'vencidos', label: __('Expired', null, CTX) },
    { value: '30d', label: __('30 days', null, CTX) },
    { value: '60d', label: __('60 days', null, CTX) },
    { value: '90d', label: __('90 days', null, CTX) },
  ]
    .map((chip) => ({ ...chip, count: count(chip.value) }))
    .filter((chip) => !chip.value || chip.count || chip.value === bucket.value)
})
const sum = computed(() =>
  rows.value.reduce(
    (total, row) => ({
      value: total.value + (row.value_at_risk || 0),
      qty: total.qty + (Number(row.qty) || 0),
    }),
    { value: 0, qty: 0 },
  ),
)
const answer = computed(() => {
  const count = rows.value.length
  const words = {
    '': __('at risk in {0} lots', [count], CTX),
    vencidos: __('already expired, in {0} lots', [count], CTX),
  }
  return words[bucket.value] ?? __('about to expire, in {0} lots', [count], CTX)
})

const keyOf = (row) => `${row.batch_no}::${row.warehouse}`
const whereOf = (row) =>
  [
    formatQty(row.qty, row.stock_uom),
    row.warehouse
      ? __('in {0}', [storeName(row.warehouse)], CTX)
      : __('with no store', null, CTX),
    __('lot {0}', [row.batch_no], CTX),
  ].join(', ')
function when(row) {
  const days = Number(row.days_to_expiry) || 0
  if (days < -1) return __('{0} days ago', [-days], CTX)
  if (days === -1) return __('Expired yesterday', null, CTX)
  if (days === 0) return __('Expires today', null, CTX)
  if (days === 1) return __('Expires tomorrow', null, CTX)
  return __('In {0} days', [days], CTX)
}
const lotLine = computed(() =>
  [
    whereOf(lot.value),
    __('expires {0}', [formatDate(lot.value.expiry_date)], CTX),
  ]
    .filter(Boolean)
    .join(', '),
)

const targets = computed(() => {
  const { quarantine_warehouses: meant, warehouses: every } = props.read.data
  return stores(meant?.length ? meant : every).filter(
    (row) => row.value !== lot.value?.warehouse,
  )
})
const canSetAside = computed(
  () =>
    props.read.data?.can_quarantine &&
    !!lot.value?.warehouse &&
    targets.value.length > 0,
)
const ready = computed(
  () => !!form.to && Number(form.qty) > 0 && Number(form.qty) <= lot.value.qty,
)
watch(
  () => form.to,
  () => (error.value = ''),
)

function pick(row) {
  lot.value = row
  error.value = ''
  form.qty = row.qty
  const meant = targets.value.filter((one) => one.recommended)
  // The shop's own quarantine is the default; any other store is a choice.
  form.to =
    meant.length === 1
      ? meant[0].value
      : targets.value.length === 1
        ? targets.value[0].value
        : ''
  open.value = true
}
function trace() {
  open.value = false
  emit('trace', lot.value.batch_no)
}

// Set aside at the tap; a refusal opens the sheet again with its reason.
async function setAside() {
  const row = lot.value
  const key = keyOf(row)
  const label = __('Set aside, in draft', null, CTX)
  aside[key] = { label }
  open.value = false
  try {
    const saved = await call(`${API}.crear_borrador_cuarentena_lote`, {
      item_code: row.item_code,
      batch_no: row.batch_no,
      source_warehouse: row.warehouse,
      quarantine_warehouse: form.to,
      qty: Number(form.qty),
      company: props.read.data.company || '',
    })
    const to = recordTo('Stock Entry', saved.name)
    aside[key] = { label, name: saved.name, to }
    toast.success(
      label,
      to
        ? {
            action: {
              label: __('Open', null, CTX),
              onClick: () => router.push(to),
            },
          }
        : undefined,
    )
  } catch (failure) {
    const reason = errorText(failure, __('It was not saved.', null, CTX))
    delete aside[key]
    if (open.value || lot.value !== row) {
      toast.error(reason)
      return
    }
    error.value = reason
    open.value = true
  }
}
</script>
