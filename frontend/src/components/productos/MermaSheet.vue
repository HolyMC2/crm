<template>
  <!-- «Registrar merma»: pieces that broke, expired or went missing leave one
       store's stock (doco.workspaces.product_merma). The store, how many (the
       serial numbers on a product that has them, its lot on one with lots),
       the motivo and what will be left. Who may confirm stock entries changes
       the stock at once; anyone else leaves a draft for who manages it. -->
  <BottomSheet
    v-model:open="open"
    title="Registrar merma"
    :subtitle="itemName || item"
    :dismissible="!saving"
  >
    <div class="space-y-5 pt-2" data-merma-sheet>
      <ChipGroup
        v-if="stores.length > 1"
        v-model="warehouse"
        label="Tienda"
        :options="storeOptions"
        :clear-value="warehouse"
        testid="merma-tienda"
      />

      <section v-if="serial" :aria-labelledby="qtyId">
        <h3 :id="qtyId" class="text-base-medium text-ink-gray-8">
          ¿Cuáles se dan de baja?
        </h3>
        <ul
          v-if="here.serials.length"
          role="group"
          :aria-labelledby="qtyId"
          class="mt-2 max-h-56 overflow-y-auto rounded-7 border border-outline-gray-1"
        >
          <li v-for="code in here.serials" :key="code">
            <ListRow
              role="checkbox"
              :aria-checked="picked.includes(code) ? 'true' : 'false'"
              :title="code"
              data-merma-serie
              @click="toggle(code)"
            >
              <template #leading>
                <!-- The row is the checkbox; this is only its box. -->
                <span
                  class="flex size-10 flex-none items-center justify-center"
                  aria-hidden="true"
                >
                  <span
                    class="flex size-5 items-center justify-center rounded-[3px] border-2"
                    :class="
                      picked.includes(code)
                        ? 'border-transparent bg-surface-gray-10 text-ink-base'
                        : 'border-outline-gray-4'
                    "
                  >
                    <span
                      v-if="picked.includes(code)"
                      class="lucide-check size-4"
                    />
                  </span>
                </span>
              </template>
            </ListRow>
          </li>
        </ul>
        <p v-else class="mt-2 text-sm text-ink-gray-6" data-merma-sin-series>
          No veo números de serie de este producto en {{ storeName }}. Revisa
          sus unidades en la ficha o pide el conteo.
        </p>
      </section>

      <section v-else class="flex flex-col items-center gap-2">
        <h3 :id="qtyId" class="text-base-medium text-ink-gray-8">
          Piezas que se dan de baja
        </h3>
        <!-- 305 px: the two buttons and the number share 273 px. -->
        <div class="flex items-center gap-3 min-[360px]:gap-4">
          <button
            type="button"
            class="press flex size-14 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-8 hover:bg-surface-gray-3 disabled:opacity-40"
            aria-label="Una menos"
            :disabled="saving || !(amount > 1)"
            data-merma-menos
            @click="step(-1)"
          >
            <span class="lucide-minus size-6" aria-hidden="true" />
          </button>
          <input
            v-model="typed"
            type="text"
            inputmode="decimal"
            :aria-labelledby="qtyId"
            class="num h-20 w-28 min-w-0 rounded-full border min-[360px]:w-36 border-outline-gray-2 bg-surface-base text-center text-4xl font-semibold text-ink-gray-9 focus:border-outline-gray-4 focus:outline-none"
            :disabled="saving"
            data-merma-qty
            @focus="$event.target.select()"
          />
          <button
            type="button"
            class="press flex size-14 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-8 hover:bg-surface-gray-3 disabled:opacity-40"
            aria-label="Una más"
            :disabled="saving || amount >= max"
            data-merma-mas
            @click="step(1)"
          >
            <span class="lucide-plus size-6" aria-hidden="true" />
          </button>
        </div>
        <p class="text-sm text-ink-gray-6" data-merma-hay>
          Hay <span class="num">{{ pieces(max) }}</span>
          {{ batch ? `en el lote ${batch}` : `en ${storeName}` }}
        </p>
      </section>

      <section v-if="lots" aria-label="Lote">
        <p class="mb-1.5 text-xs font-medium text-ink-gray-6">Lote</p>
        <ul
          v-if="here.batches.length"
          role="radiogroup"
          aria-label="Lote"
          class="max-h-56 overflow-y-auto rounded-7 border border-outline-gray-1"
        >
          <li v-for="entry in here.batches" :key="entry.batch">
            <ListRow
              role="radio"
              :aria-checked="batch === entry.batch ? 'true' : 'false'"
              :title="entry.batch"
              :subtitle="lotLine(entry)"
              :subtitle-tone="entry.expired ? 'danger' : ''"
              :selected="batch === entry.batch"
              data-merma-lote
              @click="pickLot(entry)"
            >
              <template #leading>
                <RadioDot :on="batch === entry.batch" />
              </template>
            </ListRow>
          </li>
        </ul>
        <p v-else class="text-sm text-ink-gray-6">
          No veo lotes de este producto en {{ storeName }}.
        </p>
      </section>

      <ChipGroup
        v-model="reason"
        label="Motivo"
        :options="reasonOptions"
        :clear-value="reason"
        testid="merma-motivo"
      />
      <FormControl
        v-model="note"
        type="text"
        :label="reason === 'otro' ? 'Qué pasó' : 'Qué pasó (opcional)'"
        :placeholder="
          reason === 'otro'
            ? 'Ej. se regaló de muestra'
            : 'Ej. se cayó del anaquel'
        "
        maxlength="200"
        class="[&_input]:min-h-12"
        data-merma-nota
      />

      <!-- What is missing while it cannot be sent, else what it will do. -->
      <p
        v-if="problem"
        role="status"
        class="text-sm"
        :class="over ? 'text-ink-red-7' : 'text-ink-gray-7'"
        data-merma-falta
      >
        {{ problem }}
      </p>
      <p v-else class="text-sm text-ink-gray-6" data-merma-efecto>
        {{ effect }}
      </p>
      <p
        v-if="error"
        ref="errorEl"
        role="alert"
        class="space-y-1 text-sm text-ink-red-7"
        data-merma-error
      >
        <span v-if="errorTitle" class="block font-medium">{{
          errorTitle
        }}</span>
        <span class="block">{{ error }}</span>
      </p>
    </div>
    <template #actions>
      <Button
        class="min-h-12 w-full"
        variant="solid"
        label="Registrar merma"
        :disabled="!ready"
        :loading="saving"
        data-merma-guardar
        @click="save"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { Button, FormControl } from 'frappe-ui'
import { BottomSheet, ChipGroup, ListRow } from '@/components/ui'
import RadioDot from '@/components/documentos/RadioDot.vue'
import { scrollWithin } from '@/utils/scrollWithin'
import {
  outcomeUnknown,
  problemOf,
  productosApi,
  requestId,
  toastFailure,
} from '@/composables/useProductos'
import { formatDate, formatQty } from '@/utils/display'
import {
  MERMA_METHOD,
  MERMA_REASONS,
  mermaLeft,
  mermaPayload,
  mermaProblem,
  mermaQty,
  mermaStores,
  mermaUnits,
} from './merma'

const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({
  item: { type: String, required: true },
  itemName: { type: String, default: '' },
  uom: { type: String, default: '' },
  // The record's stock rows: { warehouse, label, actual_qty }.
  rows: { type: Array, default: () => [] },
  // The store to start on (its row's own button); else the one with most.
  store: { type: String, default: '' },
  // The record's merma action: { mode: 'confirm' | 'draft', reasons }.
  action: { type: Object, default: null },
  // The record's `units`: serial numbers and lots on hand, by store.
  units: { type: Object, default: null },
  serial: { type: Boolean, default: false },
  lots: { type: Boolean, default: false },
  // The page's write (args): with it the sheet closes at the tap and the page
  // shows the store's stock leaving, «registrando», until Doco answers; a
  // refusal opens the sheet again as typed, with the reason. Without it the
  // sheet waits for Doco.
  send: { type: Function, default: null },
})
// saved (Doco's answer: { entry, confirmed, qty, uom, store, left }, and the store's
// parts of the record with `send`): the page says it. refresh: a refusal; the
// page reads the record again so the sheet shows what is there now.
const emit = defineEmits(['saved', 'refresh'])

const qtyId = `merma-qty-${Math.random().toString(36).slice(2, 8)}`
const warehouse = ref('')
const typed = ref('1')
const picked = ref([])
const batch = ref('')
const reason = ref('danado')
const note = ref('')
const saving = ref(false)
const error = ref('')
const errorTitle = ref('')
const errorEl = ref(null)
// The request id stays while the same merma is sent again after an unknown
// outcome, so Doco answers with what it already did instead of doing it twice.
let rid = null
let sentKey = ''
// Opened again by a refusal: what was typed and the reason stay.
let reopening = false

const stores = computed(() => mermaStores(props.rows))
const storeOptions = computed(() =>
  stores.value.map((row) => ({
    value: row.warehouse,
    label: row.label || row.warehouse,
    count: pieces(row.actual_qty),
  })),
)
const row = computed(
  () =>
    stores.value.find((entry) => entry.warehouse === warehouse.value) || null,
)
const storeName = computed(
  () => row.value?.label || row.value?.warehouse || 'esta tienda',
)
const here = computed(() => mermaUnits(props.units, warehouse.value))
const lot = computed(
  () => here.value.batches.find((entry) => entry.batch === batch.value) || null,
)
const max = computed(() =>
  props.lots && lot.value
    ? Number(lot.value.qty) || 0
    : Number(row.value?.actual_qty) || 0,
)
const amount = computed(() =>
  props.serial ? picked.value.length : mermaQty(typed.value),
)
const reasonOptions = computed(() =>
  (props.action?.reasons?.length ? props.action.reasons : MERMA_REASONS).map(
    (entry) => ({ value: entry.key, label: entry.label }),
  ),
)
const problem = computed(() =>
  mermaProblem({
    qty: amount.value,
    max: max.value,
    reason: reason.value,
    note: note.value,
    serial: props.serial,
    lots: props.lots,
    batch: batch.value,
  }),
)
const over = computed(() => !!amount.value && amount.value > max.value)
const ready = computed(() => !problem.value && !saving.value && !!row.value)
const effect = computed(() => {
  if (props.action?.mode === 'draft')
    return 'Queda como borrador: la existencia baja cuando lo confirma quien administra el inventario.'
  const left =
    amount.value && amount.value <= max.value
      ? ` ${mermaLeft(
          (Number(row.value?.actual_qty) || 0) - amount.value,
          props.uom,
        )} en ${storeName.value}.`
      : ''
  return `Sale del inventario ahora.${left}`
})

function pieces(n) {
  return formatQty(n, props.uom)
}
function lotLine(entry) {
  return [
    pieces(entry.qty),
    entry.expiry
      ? `${entry.expired ? 'Caducó' : 'Caduca'} ${formatDate(entry.expiry)}`
      : '',
  ]
    .filter(Boolean)
    .join(', ')
}

function start() {
  const wanted = stores.value.find((entry) => entry.warehouse === props.store)
  warehouse.value = (wanted || stores.value[0])?.warehouse || ''
  typed.value = '1'
  picked.value = []
  batch.value = ''
  reason.value = 'danado'
  note.value = ''
  error.value = ''
  errorTitle.value = ''
  rid = null
  sentKey = ''
}
// Immediate: the page mounts the sheet on its first tap, already open.
watch(
  open,
  (now) => {
    if (!now) return
    if (reopening) reopening = false
    else start()
  },
  { immediate: true },
)
// Another store has its own serial numbers and lots.
watch(warehouse, () => {
  picked.value = []
  batch.value = ''
})
// A reload under the open sheet (a refusal): what left the store leaves the picks.
watch(
  () => here.value.serials,
  (now) => {
    picked.value = picked.value.filter((code) => now.includes(code))
  },
)

function step(delta) {
  const base = amount.value || 0
  const next = Math.round((base + delta) * 1000) / 1000
  typed.value = String(Math.min(Math.max(next, 1), Math.max(max.value, 1)))
}
function toggle(code) {
  picked.value = picked.value.includes(code)
    ? picked.value.filter((entry) => entry !== code)
    : [...picked.value, code]
}
function pickLot(entry) {
  batch.value = entry.batch
  // A lot that expired is almost always why it is being written off.
  if (entry.expired && reason.value === 'danado') reason.value = 'caducado'
}

async function save() {
  // A second tap while the sheet leaves sends nothing more.
  if (!ready.value || (props.send && !open.value)) return
  const payload = {
    item: props.item,
    warehouse: warehouse.value,
    qty: amount.value,
    reason: reason.value,
    note: note.value,
    serials: props.serial ? [...picked.value] : [],
    batch: props.lots ? batch.value : '',
  }
  const key = JSON.stringify(payload)
  if (!rid || key !== sentKey) rid = requestId()
  sentKey = key
  error.value = ''
  errorTitle.value = ''
  const args = mermaPayload({ ...payload, requestId: rid })
  if (props.send) return saveAtTap(args)
  saving.value = true
  try {
    const result = await productosApi(MERMA_METHOD, args)
    rid = null
    open.value = false
    emit('saved', result)
  } catch (failure) {
    said(failure)
    emit('refresh')
  } finally {
    saving.value = false
  }
}

// The sheet closes at the tap; the page shows the stock leaving and queues
// the call. A refusal brings the sheet back as it was sent, with Doco's
// reason; a lost answer keeps its request id, so sending it again as it was
// never registers it twice.
async function saveAtTap(args) {
  const item = props.item
  const sent = {
    warehouse: warehouse.value,
    typed: typed.value,
    picked: [...picked.value],
    batch: batch.value,
    reason: reason.value,
    note: note.value,
    key: sentKey,
  }
  open.value = false
  try {
    const result = await props.send(args)
    if (rid === args.request_id) rid = null
    if (result) emit('saved', result)
  } catch (failure) {
    // Another product opened meanwhile: the page said it.
    if (props.item !== item) return
    // The sheet open again: what this one met goes in a toast, and a lost
    // one keeps its request id, so sending it again as it was is answered
    // with what Doco did instead of registering it twice.
    if (open.value) {
      toastFailure(failure, 'La merma no se registró')
      if (outcomeUnknown(failure) && !rid) {
        rid = args.request_id
        sentKey = sent.key
      }
      return
    }
    said(failure)
    rid = outcomeUnknown(failure) ? args.request_id : null
    sentKey = sent.key
    reopening = true
    open.value = true
    // The store first: its own serial numbers and lots come back after it.
    warehouse.value = sent.warehouse
    nextTick(() => {
      typed.value = sent.typed
      picked.value = sent.picked
      batch.value = sent.batch
      reason.value = sent.reason
      note.value = sent.note
    })
    emit('refresh')
    // Its reason in sight above the button, even on a small phone.
    requestAnimationFrame(() =>
      requestAnimationFrame(
        () =>
          errorEl.value &&
          scrollWithin(errorEl.value, { block: 'nearest', behavior: 'auto' }),
      ),
    )
  }
}

// Doco's words (more than there is, a serial that left), under «No sabemos
// si se guardó» when the answer never came; a lost answer keeps its request id.
function said(failure) {
  const problem = problemOf(failure)
  const unknown = outcomeUnknown(failure)
  error.value = problem.detail
  errorTitle.value = unknown ? problem.title : ''
  if (!unknown) rid = null
}
</script>
