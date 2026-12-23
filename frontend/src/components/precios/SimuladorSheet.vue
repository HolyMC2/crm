<template>
  <!-- What to charge this customer for this many: the answer first, and it
       changes as you type. -->
  <BottomSheet
    :open="open"
    :title="__('What do I charge?', null, 'Ventas recurrentes')"
    @update:open="(value) => emit('update:open', value)"
  >
    <div class="space-y-3" data-simulador>
      <div
        class="min-h-24 rounded-7 bg-surface-gray-1 p-4"
        aria-live="polite"
        data-simulador-respuesta
      >
        <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
          {{ problem }}
        </p>
        <template v-else-if="answer">
          <p class="flex flex-wrap items-baseline gap-2">
            <span
              class="num text-3xl font-semibold text-ink-gray-9"
              data-simulador-precio
              >{{ money(answer.final_unit_price) }}</span
            >
            <span
              v-if="answer.discount_pct > 0"
              class="num text-base text-ink-gray-6 line-through"
              >{{ money(answer.base_unit_price) }}</span
            >
            <span class="text-sm text-ink-gray-7">{{
              __('each', null, 'Ventas recurrentes')
            }}</span>
          </p>
          <p class="num text-sm text-ink-gray-7">
            {{
              __('{0} in total', [money(answer.total)], 'Ventas recurrentes')
            }}
          </p>
          <p class="text-sm text-ink-gray-7" data-simulador-regla>
            {{
              answer.applied_rule
                ? __(
                    '{0} off with «{1}»',
                    [percent(answer.discount_pct), answer.applied_rule.title],
                    'Ventas recurrentes',
                  )
                : __('No discount applies', null, 'Ventas recurrentes')
            }}
          </p>
          <p
            v-if="margin !== null"
            class="text-sm font-medium"
            :class="
              margin < 0
                ? 'text-ink-red-7'
                : margin < 10
                  ? 'text-ink-amber-8'
                  : 'text-ink-green-8'
            "
            data-simulador-margen
          >
            {{
              margin < 0
                ? __(
                    'Below cost, you lose {0}',
                    [percent(-margin)],
                    'Ventas recurrentes',
                  )
                : __('Margin {0}', [percent(margin)], 'Ventas recurrentes')
            }}
          </p>
        </template>
        <p v-else class="text-sm text-ink-gray-7">
          {{
            form.item
              ? __('Working it out…', null, 'Ventas recurrentes')
              : __('Choose the product', null, 'Ventas recurrentes')
          }}
        </p>
      </div>
      <FilterLink
        v-model="form.item"
        doctype="Item"
        :label="__('Product', null, 'Ventas recurrentes')"
        :chosen-title="row && row.item_code === form.item ? row.item_name : ''"
        :clear-label="__('Tap to change it', null, 'Ventas recurrentes')"
      />
      <Field
        v-model="form.qty"
        type="number"
        :label="__('How many', null, 'Ventas recurrentes')"
        min="1"
        data-simulador-cantidad
      />
      <FilterLink
        v-model="form.customer"
        doctype="Customer"
        :label="__('Customer', null, 'Ventas recurrentes')"
        :clear-label="__('Tap to change it', null, 'Ventas recurrentes')"
      />
      <Field
        v-if="lists.length > 1"
        v-model="form.price_list"
        type="select"
        :label="__('Price list', null, 'Ventas recurrentes')"
        :options="listOptions"
        data-simulador-lista
      />
    </div>
    <template #actions>
      <Button
        :label="__('Close', null, 'Ventas recurrentes')"
        @click="emit('update:open', false)"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useDebounceFn } from '@vueuse/core'
import { call } from 'frappe-ui'
import { BottomSheet, Button, Field } from '@/components/ui'
import FilterLink from '@/components/documentos/FilterLink.vue'
import { costFor, marginPct } from '@/composables/usePrecios'
import { formatMoney } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { priceListLabel } from '@/utils/priceList'
import { percent } from './reglas'

const props = defineProps({
  open: { type: Boolean, default: false },
  /** The workbench row it was opened from: its product, and what it really cost. */
  row: { type: Object, default: null },
  lists: { type: Array, default: () => [] },
})
const emit = defineEmits(['update:open'])

const form = reactive({ item: '', qty: '1', customer: '', price_list: '' })
const answer = ref(null)
const problem = ref('')
let ticket = 0

const listOptions = computed(() => [
  { value: '', label: __('The customer’s own', null, 'Ventas recurrentes') },
  ...props.lists.map((name) => ({ value: name, label: priceListLabel(name) })),
])
const money = (value) => formatMoney(value, answer.value?.currency)
// The last purchase where the workbench knows it, else the product's stored
// cost; without either there is no margin to tell.
const margin = computed(() => {
  const got = answer.value
  if (!got) return null
  const row = props.row?.item_code === got.item_code ? props.row : null
  const cost =
    (row && costFor(row, row.prices?.[got.price_list])) ||
    Number(got.valuation_rate || 0)
  return cost > 0 ? marginPct(got.final_unit_price, cost) : null
})

async function read() {
  const mine = ++ticket
  problem.value = ''
  if (!form.item || !(Number(form.qty) > 0)) {
    answer.value = null
    return
  }
  try {
    const got = await call(
      'doco.workspaces.ventas_precios_ciclo.simular_precio_cliente',
      {
        item_code: form.item,
        qty: Number(form.qty),
        customer: form.customer || '',
        price_list: form.price_list || '',
      },
    )
    if (mine === ticket) answer.value = got
  } catch (error) {
    if (mine !== ticket) return
    answer.value = null
    problem.value = errorText(
      error,
      __('It could not be worked out. Try again.', null, 'Ventas recurrentes'),
    )
  }
}
const readSoon = useDebounceFn(read, 250)
watch(
  () => props.open,
  (on) => {
    if (!on) return
    answer.value = null
    Object.assign(form, {
      item: props.row?.item_code || '',
      qty: '1',
      customer: '',
      price_list: '',
    })
    read()
  },
  { immediate: true },
)
watch(form, () => {
  if (props.open) readSoon()
})
</script>
