<template>
  <!-- One supplier's whole quote: what an order made from it would carry, each
       line against the best price, and the order in draft. -->
  <BottomSheet
    :open="open"
    :title="shortName(quote.supplier_name)"
    :subtitle="subtitle"
    data-quote-sheet
    @update:open="(value) => emit('update:open', value)"
  >
    <div class="space-y-3">
      <p
        v-if="error"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        data-draft-po-error
      >
        {{ error }}
      </p>
      <ListGroup v-if="order?.to">
        <ListRow
          icon="lucide-file-text"
          :title="__('Order in draft', null, CTX)"
          :subtitle="order.name"
          :to="order.to"
          data-open-draft-po
        />
      </ListGroup>
      <ListGroup tag="ul" data-quote-lines>
        <li
          v-for="{ group, bid } in lines"
          :key="group.group_key"
          class="flex items-start gap-3 px-4 py-2"
        >
          <span class="min-w-0 flex-1">
            <span
              class="line-clamp-2 break-words text-base font-medium leading-snug text-ink-gray-9"
              >{{ group.item_name }}</span
            >
            <span class="text-sm text-ink-gray-6">{{
              formatQty(bid.qty, bid.uom)
            }}</span>
          </span>
          <PrecioOferta
            class="max-w-[45%] flex-none text-right"
            :bid="bid"
            :group="group"
            :currency="currency"
          />
        </li>
      </ListGroup>
      <ListGroup v-if="recordTo('Supplier Quotation', quote.quotation)">
        <ListRow
          icon="lucide-file-text"
          :title="__('See the quote', null, CTX)"
          :subtitle="quote.quotation"
          :to="recordTo('Supplier Quotation', quote.quotation)"
        />
      </ListGroup>
      <p v-if="why" class="text-sm text-ink-gray-7" data-why-not>{{ why }}</p>
    </div>
    <template v-if="!why && !order" #actions>
      <Button
        :label="__('Cancel', null, CTX)"
        variant="ghost"
        size="lg"
        class="min-h-11 w-full"
        @click="emit('update:open', false)"
      />
      <Button
        :label="
          lines.length === 1
            ? __('Order it, in draft', null, CTX)
            : __('Order these {0}, in draft', [lines.length], CTX)
        "
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        data-create-draft-po
        @click="create"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { call, toast } from 'frappe-ui'
import { BottomSheet, Button, ListGroup, ListRow } from '@/components/ui'
import { known, recordTo, shortName } from '@/components/inventario/profundo'
import { formatDate, formatQty } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { formatCurrency } from '@/utils/tenantFormat'
import PrecioOferta from './PrecioOferta.vue'
import { API, CTX } from './comparar'

const props = defineProps({
  open: { type: Boolean, default: false },
  quote: { type: Object, required: true },
  /** [{ group, bid }]: the quote's lines, each with who it competes with. */
  lines: { type: Array, required: true },
  currency: { type: String, required: true },
  mayOrder: { type: Boolean, default: false },
  /** The order made from it here: { name, to }. */
  order: { type: Object, default: null },
})
const emit = defineEmits(['update:open', 'ordered', 'undone'])
const router = useRouter()

const error = ref('')
let sent = false
watch(
  () => [props.open, props.quote.quotation],
  ([open]) => {
    if (open && !sent) error.value = ''
    sent = false
  },
)

const subtitle = computed(() =>
  [
    known(props.quote.landed_total) &&
      formatCurrency(
        props.quote.landed_total,
        props.quote.currency || props.currency,
      ),
    props.quote.valid_till &&
      __('good until {0}', [formatDate(props.quote.valid_till)], CTX),
  ]
    .filter(Boolean)
    .join(', '),
)
const why = computed(() => {
  if (props.quote.expired)
    return __(
      'This quote expired. Ask the supplier for a new one to order from it.',
      null,
      CTX,
    )
  if (!props.mayOrder)
    return __('Ask whoever buys to make the order.', null, CTX)
  return ''
})

// The list says it at the tap; a refusal opens this again with its reason.
async function create() {
  const name = props.quote.quotation
  error.value = ''
  emit('ordered', name, {})
  emit('update:open', false)
  try {
    const answer = await call(`${API}.crear_borrador_orden_desde_cotizacion`, {
      supplier_quotation: name,
    })
    const to = { path: answer.route }
    emit('ordered', name, { name: answer.purchase_order, to })
    toast.success(__('Order in draft', null, CTX), {
      action: {
        label: __('Open', null, 'Inventario'),
        onClick: () => router.push(to),
      },
    })
  } catch (failure) {
    const reason = errorText(failure, __('It was not saved.', null, CTX))
    emit('undone', name)
    if (props.open || props.quote.quotation !== name) {
      toast.error(reason)
      return
    }
    sent = true
    error.value = reason
    emit('update:open', true)
  }
}
</script>
