<template>
  <Dialog v-model="open" :title="__('Change price')">
    <template #default>
      <div class="space-y-4">
        <div
          v-if="costLine"
          class="flex items-start gap-2 rounded-6 bg-surface-gray-2 p-3 text-sm tabular-nums text-ink-gray-8"
          data-price-cost
        >
          <span
            class="lucide-lock mt-0.5 size-4 shrink-0 text-ink-gray-5"
            aria-hidden="true"
          />
          <p class="flex flex-wrap gap-x-3 gap-y-1">
            <span v-for="part in costLine" :key="part">{{ part }}</span>
          </p>
        </div>
        <p
          v-if="
            requestedUnit && rows.some((row) => unitOf(row) !== requestedUnit)
          "
          role="status"
          class="rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-7"
        >
          {{
            __(
              'You came from a {0} line. These prices are per {1}; the price per {0} is not changed here.',
              [unitLabel(requestedUnit), unitWord(rows[0])],
            )
          }}
        </p>
        <div
          v-for="row in rows"
          :key="row.price_list"
          class="space-y-2 rounded-6 border border-outline-gray-2 p-3"
        >
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <span class="font-medium text-ink-gray-9">{{
              priceListLabel(row.price_list)
            }}</span>
            <span class="text-sm tabular-nums text-ink-gray-7">
              {{
                row.rate === null || row.rate === undefined
                  ? __('No price yet per {0}', [unitWord(row)])
                  : __('Now {0} per {1}', [
                      money(row.rate, row.currency),
                      unitWord(row),
                    ])
              }}
            </span>
          </div>
          <p v-if="!row.can_write" class="text-sm text-ink-gray-6">
            {{
              plain(row.blocked_reason) || __('You cannot change this list.')
            }}
          </p>
          <template v-else>
            <FormControl
              v-model="drafts[row.price_list]"
              :data-autofocus="row.price_list === focus || undefined"
              type="number"
              inputmode="decimal"
              min="0"
              step="0.01"
              :label="priceLabel(row)"
            />
            <p
              v-if="checks[row.price_list]?.changed"
              class="text-sm tabular-nums text-ink-gray-8"
            >
              {{
                checks[row.price_list].first
                  ? __('First price: {0} per {1}', [
                      money(drafts[row.price_list], row.currency),
                      unitWord(row),
                    ])
                  : __('{0} → {1} ({2}%)', [
                      money(row.rate, row.currency),
                      money(drafts[row.price_list], row.currency),
                      checks[row.price_list].percent,
                    ])
              }}
            </p>
            <p
              v-if="margins[row.price_list]"
              class="text-sm tabular-nums"
              :class="
                margins[row.price_list].amount < 0
                  ? 'text-ink-red-7'
                  : 'text-ink-gray-7'
              "
              data-price-margin
            >
              {{
                margins[row.price_list].basis === 'last_cost'
                  ? __('Margin over last cost: {0} ({1}%)', [
                      money(margins[row.price_list].amount, row.currency),
                      margins[row.price_list].percent,
                    ])
                  : __('Margin over valuation: {0} ({1}%)', [
                      money(margins[row.price_list].amount, row.currency),
                      margins[row.price_list].percent,
                    ])
              }}
            </p>
            <label
              v-if="checks[row.price_list]?.needsAck"
              class="flex min-h-11 items-start gap-2 text-sm text-ink-amber-7"
            >
              <input
                v-model="acknowledged[row.price_list]"
                type="checkbox"
                class="mt-1"
              />
              <span>
                {{
                  row.requires_ack
                    ? __(
                        'This price also applies to the other units of the product ({0}). I reviewed them.',
                        [unitList(row)],
                      )
                    : __(
                        'This change is {0}% or more of the current price. I reviewed it.',
                        [row.warning_percent],
                      )
                }}
              </span>
            </label>
          </template>
          <div
            v-if="recent[row.price_list].length"
            class="border-t border-outline-gray-1 pt-2"
            data-price-recent
          >
            <p class="text-xs font-medium text-ink-gray-6">
              {{ __('Recent prices') }}
            </p>
            <ul class="mt-1 space-y-0.5 text-xs tabular-nums text-ink-gray-7">
              <li
                v-for="(change, index) in recent[row.price_list]"
                :key="index"
                class="flex flex-wrap gap-x-2"
              >
                <span class="text-ink-gray-6">{{ formatDate(change.at) }}</span>
                <span class="font-medium text-ink-gray-8">{{
                  change.new_rate === null || change.new_rate === undefined
                    ? __('Removed')
                    : money(change.new_rate, change.currency)
                }}</span>
                <span v-if="change.by" class="text-ink-gray-6">{{
                  change.by
                }}</span>
              </li>
            </ul>
          </div>
        </div>
        <div
          v-if="problem"
          ref="problemEl"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        >
          <strong>{{ problem.title }}.</strong> {{ problem.detail }}
          <div class="mt-2 flex flex-wrap gap-2">
            <Button
              v-if="problem.kind === 'conflict'"
              :label="__('Refresh and compare')"
              @click="$emit('refresh')"
            />
            <Button
              v-if="problem.kind === 'permission'"
              :label="__('Ask for a price change')"
              @click="$emit('request', proposal())"
            />
            <Button
              v-if="problem.kind === 'offline'"
              :label="__('Check result')"
              @click="save"
            />
          </div>
        </div>
      </div>
    </template>
    <template #actions>
      <div class="flex flex-wrap justify-end gap-2">
        <Button
          :label="__('Cancel', null, 'Productos')"
          @click="open = false"
        />
        <Button
          variant="solid"
          :label="__('Confirm price')"
          :disabled="!ready"
          @click="save"
        />
      </div>
    </template>
  </Dialog>
</template>
<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { Button, Dialog, FormControl } from 'frappe-ui'
import { priceListLabel } from '@/utils/priceList'
import { formatDate, unitLabel } from '@/utils/display'
import { scrollWithin } from '@/utils/scrollWithin'
import {
  missingAcks,
  money,
  outcomeUnknown,
  plain,
  priceCheck,
  priceMargin,
  pricePayload,
  problemOf,
  productosApi,
  recentPrices,
  requestId,
} from '@/composables/useProductos'
import { tenantCurrency } from '@/utils/tenantFormat'

// «Cambiar precio»: the price owner's path through Productos. The worker sees
// old → new per list and acknowledges large or multi-unit changes; a retry
// after a lost answer reuses the same request id. «Confirmar precio» closes at
// the tap; a refusal opens it again as typed, with the server's reason.
const props = defineProps({
  item: { type: String, required: true },
  rows: { type: Array, default: () => [] },
  focus: { type: String, default: '' },
  // The unit the link that opened Productos asked for (`uom=`), if any.
  requestedUnit: { type: String, default: '' },
  // The page's cost block (only for who sees cost) and its price changes,
  // so the worker prices against what the product cost and what it sold for.
  cost: { type: Object, default: null },
  history: { type: Array, default: () => [] },
  // The page's write (its queue paints the new price at the tap and patches
  // the record from the answer); without it, the call alone.
  send: { type: Function, default: null },
})
const emit = defineEmits(['saved', 'refresh', 'request'])
const open = defineModel({ type: Boolean, default: false })
const drafts = reactive({})
const acknowledged = reactive({})
const problem = ref(null)
const problemEl = ref(null)
let rid = null
let sentPayload = ''
// Opened again by a refusal: what was typed and the reason stay.
let reopening = false

const checks = computed(() =>
  Object.fromEntries(
    props.rows.map((row) => [
      row.price_list,
      priceCheck(row, drafts[row.price_list]),
    ]),
  ),
)
const margins = computed(() =>
  Object.fromEntries(
    props.rows.map((row) => [
      row.price_list,
      checks.value[row.price_list]?.changed
        ? priceMargin(row, drafts[row.price_list], props.cost)
        : priceMargin(row, row.rate, props.cost),
    ]),
  ),
)
const recent = computed(() =>
  Object.fromEntries(
    props.rows.map((row) => [row.price_list, recentPrices(props.history, row)]),
  ),
)
const costLine = computed(() => {
  const cost = props.cost
  if (!cost || (!cost.last_cost && !cost.valuation_rate)) return null
  const currency = cost.currency || props.rows[0]?.currency
  const unit = unitLabel(props.rows[0]?.stock_uom)
  const parts = []
  if (cost.last_cost)
    parts.push(
      __('Last cost {0} per {1}', [money(cost.last_cost, currency), unit]),
    )
  if (cost.valuation_rate)
    parts.push(__('Valuation {0}', [money(cost.valuation_rate, currency)]))
  return parts
})
const payload = computed(() => pricePayload(props.rows, drafts, acknowledged))
const ready = computed(
  () =>
    Object.keys(payload.value.prices).length > 0 &&
    !missingAcks(props.rows, drafts, acknowledged).length,
)

function unitOf(row) {
  return row?.uom || row?.stock_uom || ''
}
/** The row's unit in the worker's words: «pza», not the stored «Nos». */
function unitWord(row) {
  return unitLabel(unitOf(row))
}
/** The currency is named only when the list is not in the shop's own. */
function priceLabel(row) {
  const currency = row.currency || tenantCurrency()
  return currency === tenantCurrency()
    ? __('New price per {0}', [unitWord(row)])
    : __('New price per {0} ({1})', [unitWord(row), currency])
}
function unitList(row) {
  return (row.impact || []).map((unit) => unitLabel(unit.uom)).join(', ')
}
function proposal() {
  const list =
    props.focus || Object.keys(drafts).find((key) => drafts[key]) || ''
  return { price_list: list, proposed_rate: drafts[list] || '' }
}

watch(open, (value) => {
  if (!value) return
  if (reopening) {
    reopening = false
    return
  }
  problem.value = null
  rid = null
  for (const key of Object.keys(acknowledged)) delete acknowledged[key]
  for (const row of props.rows)
    if (!(row.price_list in drafts)) drafts[row.price_list] = ''
})
// The list refreshed (after «Actualizar y comparar»): keep what was written,
// ask for the acknowledgements again against the new current price. A new
// revision makes a new request; the same one (Doco did not keep a lost
// change) asks again with the same id.
watch(
  () => props.rows,
  () => {
    for (const key of Object.keys(acknowledged)) delete acknowledged[key]
  },
)

async function save() {
  if (!ready.value) return
  const body = JSON.stringify(payload.value)
  // Same action, same id: a retry after a lost answer is not a second change.
  if (!rid || body !== sentPayload) rid = requestId()
  sentPayload = body
  const args = { request_id: rid, item: props.item, ...payload.value }
  problem.value = null
  open.value = false
  try {
    const result = await (props.send
      ? props.send(args)
      : productosApi('change_price', args))
    if (rid === args.request_id) {
      rid = null
      for (const key of Object.keys(drafts)) drafts[key] = ''
    }
    emit('saved', result)
  } catch (error) {
    problem.value = problemOf(error)
    if (!outcomeUnknown(error)) rid = null
    reopening = true
    open.value = true
    showProblem()
  }
}
// Opened again by a refusal: its reason in sight, even on a small phone.
function showProblem() {
  requestAnimationFrame(() =>
    requestAnimationFrame(
      () =>
        problemEl.value &&
        scrollWithin(problemEl.value, { block: 'nearest', behavior: 'auto' }),
    ),
  )
}
</script>
