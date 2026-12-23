<template>
  <!-- What to do with a product that stands still: move it where it sells,
       clear it, or stop ordering it. Every one leaves a draft or a level,
       nothing leaves the shelf here. The tap answers at once: the sheet
       closes, the row says it, and a refusal opens it again as it was. -->
  <BottomSheet
    :open="open"
    :title="shortName(item.item_name)"
    :subtitle="subtitle"
    data-dead-stock-action-sheet
    @update:open="(value) => emit('update:open', value)"
  >
    <div class="space-y-3">
      <ListGroup v-if="done?.to">
        <ListRow
          icon="lucide-file-text"
          :title="done.label"
          :subtitle="done.name"
          :to="done.to"
          data-action-done
        />
      </ListGroup>
      <Segmented
        v-model="mode"
        :options="MODES"
        :label="__('What to do with it', null, CTX)"
        data-action-mode-tabs
      />
      <p
        v-if="error"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        data-action-error
      >
        {{ error }}
      </p>

      <template v-if="mode === 'trasladar'">
        <ChipGroup
          v-if="targets.length && targets.length <= 6"
          v-model="transfer.to"
          :label="__('Send to', null, CTX)"
          :options="targets"
          :allow-empty="false"
          testid="destino"
        />
        <Field
          v-else-if="targets.length"
          v-model="transfer.to"
          type="select"
          :label="__('Send to', null, CTX)"
          :placeholder="__('Choose the store', null, CTX)"
          :options="targets"
          data-transfer-target
        />
        <p v-else class="text-sm text-ink-gray-7">
          {{ __('There is no other store to send it to.', null, CTX) }}
        </p>
        <Field
          v-if="targets.length"
          v-model="transfer.qty"
          type="number"
          :label="__('How many, of {0}', [onHand], CTX)"
          :error="qtyError"
          min="0"
          step="any"
          inputmode="decimal"
          data-transfer-qty
        />
      </template>

      <template v-else-if="mode === 'liquidar'">
        <ChipGroup
          v-model="pct"
          :label="__('Discount', null, CTX)"
          :options="
            [15, 20, 30, 50].map((value) => ({ value, label: `${value} %` }))
          "
          :allow-empty="false"
          testid="descuento"
        />
        <Field
          v-model="pct"
          type="number"
          :label="__('Another discount, %', null, CTX)"
          min="1"
          max="99"
          inputmode="decimal"
          data-discount-input
        />
        <div
          v-if="price"
          class="rounded-6 bg-surface-gray-1 px-4 py-3"
          data-markdown-preview
        >
          <p class="flex items-baseline justify-between gap-3">
            <span class="num text-3xl font-semibold text-ink-gray-9">{{
              money(price.suggested)
            }}</span>
            <span
              v-if="price.price"
              class="num text-base text-ink-gray-6 line-through"
              >{{ money(price.price) }}</span
            >
          </p>
          <p
            v-if="price.margin !== null"
            class="text-sm"
            :class="price.below ? 'text-ink-red-7' : 'text-ink-gray-7'"
            :role="price.below ? 'alert' : undefined"
            data-markdown-margin
          >
            {{
              price.below
                ? __(
                    'You lose {0} on each one: it cost {1}.',
                    [money(-price.margin), money(price.cost)],
                    CTX,
                  )
                : __(
                    'You make {0} on each one: it cost {1}.',
                    [money(price.margin), money(price.cost)],
                    CTX,
                  )
            }}
          </p>
        </div>
        <p
          v-else-if="facts.data && !facts.data.current_price"
          class="text-sm text-ink-gray-7"
          data-no-price
        >
          {{ __('This product has no selling price yet.', null, CTX) }}
        </p>
        <div v-else-if="facts.loading" class="skel h-20 rounded-6" />
        <p
          v-if="facts.data && !facts.data.can_create_draft"
          class="text-sm text-ink-gray-7"
        >
          {{
            __('Ask whoever sets the prices to save the clearance.', null, CTX)
          }}
        </p>
      </template>

      <template v-else>
        <Field
          v-if="places.length > 1"
          v-model="reorder.store"
          type="select"
          :label="__('Store', null, CTX)"
          :options="places"
          data-reorder-warehouse
        />
        <div class="grid grid-cols-2 gap-2">
          <Field
            v-model="reorder.level"
            type="number"
            :label="__('Order below', null, CTX)"
            min="0"
            step="any"
            inputmode="decimal"
            data-reorder-level
          />
          <Field
            v-model="reorder.qty"
            type="number"
            :label="__('Pieces to order', null, CTX)"
            :error="
              Number(reorder.level) > 0 && !(Number(reorder.qty) > 0)
                ? __('How many?', null, CTX)
                : ''
            "
            min="0"
            step="any"
            inputmode="decimal"
            data-reorder-qty
          />
        </div>
      </template>
    </div>
    <template #actions>
      <Button
        :label="__('Cancel', null, CTX)"
        variant="ghost"
        size="lg"
        class="min-h-11 w-full"
        @click="emit('update:open', false)"
      />
      <Button
        :label="action.label"
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :disabled="!action.ready"
        data-submit-action
        @click="send"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useStorage } from '@vueuse/core'
import { call, toast } from 'frappe-ui'
import {
  BottomSheet,
  Button,
  ChipGroup,
  Field,
  ListGroup,
  ListRow,
  Segmented,
} from '@/components/ui'
import { formatQty } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { formatCurrency } from '@/utils/tenantFormat'
import { storeName } from '@/documentos/profiles/_generic'
import { useRead } from './useRead'
import { API, CTX, clearance, known, recordTo, shortName } from './profundo'

const props = defineProps({
  open: { type: Boolean, default: false },
  item: { type: Object, required: true },
  /** What this product already got here: { label, name, to }. */
  done: { type: Object, default: null },
  warehouses: { type: Array, default: () => [] },
  company: { type: String, default: '' },
  currency: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'done', 'undone'])
const router = useRouter()

const MODES = [
  { value: 'trasladar', label: __('Move', null, CTX) },
  { value: 'liquidar', label: __('Clear', null, CTX) },
  { value: 'reorden', label: __('Reorder', null, CTX) },
]
// The job repeats down the list: the last thing done and the last store it
// went to are where the next one starts, on this device.
const mode = useStorage('muelle:quieto:accion', 'trasladar')
const lastStore = useStorage('muelle:quieto:destino', '')

const error = ref('')
const transfer = reactive({ to: '', qty: '' })
const pct = ref(20)
const reorder = reactive({ store: '', level: 0, qty: 0 })

const money = (value) => formatCurrency(value, props.currency)
const keyOf = (item) => `${item.item_code}::${item.warehouse}`
const place = (name) =>
  props.warehouses.find((row) => row.value === name)?.label || storeName(name)
const subtitle = computed(() =>
  [
    __(
      '{0} days still in {1}',
      [props.item.oldest_age_days, place(props.item.warehouse)],
      CTX,
    ),
    formatQty(props.item.dead_stock_qty, props.item.stock_uom),
    props.item.dead_stock_value ? money(props.item.dead_stock_value) : '',
    shortName(props.item.item_name) === props.item.item_name
      ? ''
      : props.item.item_code,
  ]
    .filter(Boolean)
    .join(', '),
)
const targets = computed(() =>
  props.warehouses.filter((row) => row.value !== props.item.warehouse),
)
const places = computed(() =>
  props.warehouses.some((row) => row.value === props.item.warehouse)
    ? props.warehouses
    : [
        { value: props.item.warehouse, label: place(props.item.warehouse) },
        ...props.warehouses,
      ],
)
const most = computed(() => Number(props.item.qty ?? props.item.dead_stock_qty))
const onHand = computed(() => formatQty(most.value, props.item.stock_uom))
const qtyError = computed(() =>
  Number(transfer.qty) > most.value
    ? __('There are only {0}.', [onHand.value], CTX)
    : '',
)

const facts = useRead(
  (params) => call(`${API}.sugerir_liquidacion_producto`, params),
  () => __('The price did not load.', null, CTX),
)
const price = computed(() => clearance(facts.data, pct.value))
const levels = useRead(
  (item) =>
    call('frappe.client.get_list', {
      doctype: 'Item Reorder',
      parent: 'Item',
      filters: { parent: item },
      fields: ['warehouse', 'warehouse_reorder_level', 'warehouse_reorder_qty'],
      limit_page_length: 0,
    }),
  () => __('The saved levels did not load.', null, CTX),
)

function start() {
  error.value = ''
  transfer.qty = props.item.dead_stock_qty
  transfer.to =
    targets.value.length === 1
      ? targets.value[0].value
      : targets.value.find((row) => row.value === lastStore.value)?.value || ''
  pct.value = 20
  facts.data = null
  levels.data = null
  reorder.store = props.item.warehouse
  ask()
}
// Only what the open tab needs is read.
function ask() {
  const code = props.item.item_code
  if (mode.value === 'liquidar' && !facts.data)
    facts.load({
      item_code: code,
      discount_pct: 20,
      create_draft: 0,
      company: props.company,
    })
  if (mode.value === 'reorden' && !levels.data) levels.load(code)
}
let sent = false
watch(
  () => [props.open, keyOf(props.item)],
  ([open]) => {
    // A refusal opens the sheet again as it was sent.
    if (open && !sent) start()
    sent = false
  },
  { immediate: true },
)
watch(mode, () => {
  error.value = ''
  ask()
})
// The level that is saved, so saving never wipes one nobody saw.
watch(
  () => [levels.data, reorder.store],
  () => {
    const saved = (levels.data || []).find(
      (row) => row.warehouse === reorder.store,
    )
    reorder.level = saved?.warehouse_reorder_level ?? 0
    reorder.qty = saved?.warehouse_reorder_qty ?? 0
  },
)

const action = computed(() => {
  if (mode.value === 'trasladar')
    return {
      label: transfer.to
        ? __('Save the transfer as a draft', null, CTX)
        : __('Choose where it goes', null, CTX),
      ready: !!transfer.to && Number(transfer.qty) > 0 && !qtyError.value,
    }
  if (mode.value === 'liquidar')
    return {
      label: __('Save the clearance, switched off', null, CTX),
      ready:
        !!price.value &&
        facts.data?.can_create_draft !== false &&
        pct.value < 96,
    }
  const level = Number(reorder.level) || 0
  return {
    label: level
      ? __('Save the reorder level', null, CTX)
      : __('Stop ordering it', null, CTX),
    ready:
      known(levels.data) && level >= 0 && (!level || Number(reorder.qty) > 0),
  }
})

const WORK = {
  trasladar: () => ({
    method: 'crear_borrador_traslado_stock',
    params: {
      item_code: props.item.item_code,
      source_warehouse: props.item.warehouse,
      target_warehouse: transfer.to,
      qty: Number(transfer.qty),
      company: props.company,
    },
    label: __('Transfer in draft', null, CTX),
    record: (answer) => ['Stock Entry', answer.name],
  }),
  liquidar: () => ({
    method: 'sugerir_liquidacion_producto',
    params: {
      item_code: props.item.item_code,
      discount_pct: Number(pct.value),
      create_draft: 1,
      company: props.company,
    },
    label: __('Clearance saved', null, CTX),
    record: (answer) => ['Pricing Rule', answer.pricing_rule],
  }),
  reorden: () => ({
    method: 'ajustar_reorden_producto',
    params: {
      item_code: props.item.item_code,
      warehouse: reorder.store,
      reorder_level: Number(reorder.level) || 0,
      reorder_qty: Number(reorder.level) ? Number(reorder.qty) : 0,
    },
    label: Number(reorder.level)
      ? __('Level saved', null, CTX)
      : __('No longer ordered', null, CTX),
  }),
}

async function send() {
  if (!action.value.ready) return
  const work = WORK[mode.value]()
  const key = keyOf(props.item)
  if (mode.value === 'trasladar') lastStore.value = transfer.to
  error.value = ''
  emit('done', { key, label: work.label })
  emit('update:open', false)
  try {
    const answer = await call(`${API}.${work.method}`, work.params)
    const [doctype, name] = work.record?.(answer) || []
    const to = name ? recordTo(doctype, name) : null
    emit('done', { key, label: work.label, name, to })
    toast.success(
      work.label,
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
    emit('undone', key)
    if (props.open || keyOf(props.item) !== key) {
      toast.error(reason)
      return
    }
    sent = true
    error.value = reason
    emit('update:open', true)
  }
}
</script>
