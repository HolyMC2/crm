<template>
  <!-- How many came out, with one thumb: the count between a minus and a plus,
       what is left in one tap, the scrap beside it. The order moves at the
       tap; a refusal puts it back and opens this again as it was. -->
  <BottomSheet
    :open="open"
    :title="shortName(order.item_name || order.production_item)"
    :subtitle="subtitle"
    data-progress-sheet
    @update:open="(value) => emit('update:open', value)"
  >
    <div class="space-y-3">
      <p
        v-if="error"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        data-progress-error
      >
        {{ error }}
      </p>
      <template v-if="mayRecord">
        <div class="flex items-center gap-2">
          <button
            type="button"
            :class="STEP"
            :aria-label="__('One less', null, CTX)"
            :disabled="Number(made) <= 1"
            data-quick-minus-one
            @click="bump(-1)"
          >
            <span class="lucide-minus size-6" aria-hidden="true" />
          </button>
          <Field
            v-model="made"
            class="min-w-0 flex-1"
            type="number"
            :label="__('Came out right', null, CTX)"
            :error="
              problem === 'over'
                ? __('There are only {0} left to make.', [left], CTX)
                : ''
            "
            min="0"
            step="any"
            inputmode="decimal"
            data-input-produced
          />
          <button
            type="button"
            :class="STEP"
            :aria-label="__('One more', null, CTX)"
            :disabled="Number(made) >= Number(order.remaining_qty)"
            data-quick-plus-one
            @click="bump(1)"
          >
            <span class="lucide-plus size-6" aria-hidden="true" />
          </button>
        </div>
        <div class="flex flex-wrap gap-x-2">
          <button
            v-for="step in [5, 10, 50].filter(
              (one) => one < Number(order.remaining_qty),
            )"
            :key="step"
            type="button"
            :class="chipClass(false)"
            :data-quick-plus="step"
            @click="bump(step)"
          >
            +{{ step }}
          </button>
          <button
            type="button"
            :class="chipClass(false)"
            data-quick-complete
            @click="made = Number(order.remaining_qty)"
          >
            {{ __('All that is left, {0}', [left], CTX) }}
          </button>
        </div>
        <Field
          v-model="scrap"
          type="number"
          :label="__('Went to waste', null, CTX)"
          min="0"
          step="any"
          inputmode="decimal"
          data-input-scrap
        />
      </template>
      <p v-else-if="isOpen(order)" class="text-sm text-ink-gray-7">
        {{
          __(
            'Ask whoever runs the inventory for access to record what you make.',
            null,
            CTX,
          )
        }}
      </p>
      <ListGroup v-if="order.shortfalls?.length" tag="ul" data-order-shortfalls>
        <li
          v-for="need in order.shortfalls"
          :key="`${need.item_code}-${need.warehouse}`"
        >
          <ListRow
            :title="need.item_name || need.item_code"
            :subtitle="
              __(
                '{0} of {1} in {2}',
                [
                  formatQty(need.available_qty),
                  formatQty(need.required_qty, need.stock_uom),
                  storeName(need.warehouse) || __('no store', null, CTX),
                ],
                CTX,
              )
            "
            :subtitle-lines="2"
            :meta="
              __(
                'Missing {0}',
                [formatQty(need.shortfall_qty, need.stock_uom)],
                CTX,
              )
            "
            meta-tone="danger"
          />
        </li>
      </ListGroup>
      <ListGroup v-if="recordTo('Work Order', order.name)">
        <ListRow
          icon="lucide-file-text"
          :title="__('See the order', null, CTX)"
          :subtitle="order.name"
          :to="recordTo('Work Order', order.name)"
        />
      </ListGroup>
    </div>
    <template v-if="mayRecord" #actions>
      <Button
        :label="__('Cancel', null, CTX)"
        variant="ghost"
        size="lg"
        class="min-h-11 w-full"
        @click="emit('update:open', false)"
      />
      <Button
        :label="
          problem === 'none'
            ? __('Say how many came out', null, CTX)
            : __('Save {0}', [formatQty(made, order.stock_uom)], CTX)
        "
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :disabled="!!problem"
        data-submit-progress
        @click="save"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { call, toast } from 'frappe-ui'
import {
  BottomSheet,
  Button,
  Field,
  ListGroup,
  ListRow,
  chipClass,
} from '@/components/ui'
import { newRequestId } from '@/composables/useTapWrites'
import { storeName } from '@/documentos/profiles/_generic'
import { formatQty } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { formatCurrency } from '@/utils/tenantFormat'
import { known, recordTo, shortName } from '@/components/inventario/profundo'
import { API, CTX, doneOf, open as isOpen, trouble } from './piso'

const props = defineProps({
  open: { type: Boolean, default: false },
  order: { type: Object, required: true },
  canRecord: { type: Boolean, default: false },
  currency: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'made', 'undone', 'saved'])

const STEP =
  'press flex size-14 flex-none items-center justify-center rounded-full bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)] disabled:opacity-50'

const made = ref(1)
const scrap = ref(0)
const error = ref('')
let requestId = ''
let sent = false

const mayRecord = computed(
  () =>
    props.canRecord &&
    isOpen(props.order) &&
    ['Not Started', 'In Process'].includes(props.order.status),
)
const left = computed(() =>
  formatQty(props.order.remaining_qty, props.order.stock_uom),
)
const problem = computed(() => trouble(props.order, made.value, scrap.value))
const subtitle = computed(() =>
  [
    doneOf(props.order),
    isOpen(props.order) && __('{0} to go', [left.value], CTX),
  ]
    .filter(Boolean)
    .join(', '),
)

watch(
  () => [props.open, props.order.name],
  ([open]) => {
    if (open && !sent) {
      made.value = Math.min(1, Number(props.order.remaining_qty) || 1)
      scrap.value = 0
      error.value = ''
    }
    sent = false
  },
  { immediate: true },
)
// The same pieces sent again after a lost answer count once.
watch([made, scrap, () => props.order.name], () => (requestId = ''))

function bump(by) {
  const next = Math.round((Number(made.value) + by) * 10000) / 10000
  made.value = Math.min(
    Number(props.order.remaining_qty) || 0,
    Math.max(1, next),
  )
}

async function save() {
  if (problem.value) return
  const before = props.order
  const pieces = Number(made.value)
  requestId ||= newRequestId()
  error.value = ''
  emit('made', before.name, pieces)
  emit('update:open', false)
  try {
    const answer = await call(`${API}.registrar_avance_produccion`, {
      work_order: before.name,
      produced_qty: pieces,
      scrap_qty: Number(scrap.value) || 0,
      request_id: requestId,
    })
    requestId = ''
    // Without the right to post it stays a draft: the pieces do not count yet.
    if (answer.submitted === false) emit('undone', before)
    const cost = answer.cost?.unit_cost
    toast.success(
      answer.submitted === false
        ? __(
            '{0} saved as a draft for review',
            [formatQty(pieces, before.stock_uom)],
            CTX,
          )
        : known(cost)
          ? __(
              'Recorded: {0}, at {1} each',
              [
                formatQty(pieces, before.stock_uom),
                formatCurrency(cost, props.currency),
              ],
              CTX,
            )
          : __('Recorded: {0}', [formatQty(pieces, before.stock_uom)], CTX),
    )
    emit('saved')
  } catch (failure) {
    const reason = errorText(failure, __('It was not saved.', null, CTX))
    emit('undone', before)
    if (props.open || props.order.name !== before.name) {
      toast.error(reason)
      return
    }
    sent = true
    error.value = reason
    emit('update:open', true)
  }
}
</script>
