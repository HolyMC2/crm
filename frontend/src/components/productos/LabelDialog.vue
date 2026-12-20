<template>
  <Dialog v-model="open" :title="__('Print labels', null, CTX)">
    <template #default>
      <div class="space-y-4">
        <div class="flex flex-wrap items-end gap-3">
          <label class="flex flex-col gap-1 text-xs text-ink-gray-6">
            {{ __('Size', null, CTX) }}
            <select
              v-model="size"
              class="h-11 rounded-5 border border-outline-gray-2 bg-surface-base px-2 text-base text-ink-gray-9 sm:h-8 sm:text-sm"
            >
              <option v-for="entry in SIZES" :key="entry.id" :value="entry.id">
                {{ entry.label }}
              </option>
            </select>
          </label>
          <label
            v-if="!units"
            class="flex flex-col gap-1 text-xs text-ink-gray-6"
          >
            {{ __('Copies', null, CTX) }}
            <input
              v-model.number="copies"
              type="number"
              min="1"
              max="200"
              inputmode="numeric"
              class="h-11 w-24 rounded-5 border border-outline-gray-2 bg-surface-base px-2 text-base text-ink-gray-9 sm:h-8 sm:text-sm"
            />
          </label>
        </div>
        <template v-if="units">
          <p class="text-sm text-ink-gray-7">
            {{
              hasSerial
                ? __(
                    'One label per serial number on hand. Choose which.',
                    null,
                    CTX,
                  )
                : __(
                    'One label per unit of each batch on hand. Choose which.',
                    null,
                    CTX,
                  )
            }}
          </p>
          <p
            v-if="!unitRows.length"
            class="rounded-6 bg-surface-gray-2 p-3 text-sm text-ink-gray-7"
          >
            {{ __('Nothing on hand to label in your stores.', null, CTX) }}
          </p>
          <ul
            v-else
            class="max-h-64 divide-y divide-outline-gray-1 overflow-y-auto rounded-6 border border-outline-gray-2"
          >
            <li v-for="(row, index) in unitRows" :key="index">
              <label
                class="flex min-h-11 items-center gap-3 px-3 py-1.5 text-sm sm:min-h-9"
              >
                <input v-model="picked" type="checkbox" :value="index" />
                <span class="min-w-0 flex-1 truncate font-mono">{{
                  row.serial_no || row.batch_no
                }}</span>
                <span
                  v-if="row.batch_no && !row.serial_no"
                  class="tabular-nums text-ink-gray-6"
                  >× {{ row.qty }}</span
                >
              </label>
            </li>
          </ul>
        </template>
        <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
          {{ problem }}
        </p>
        <!-- Templates, several products and the print history live in
             Productos › Etiquetas (Shell-S13), with this product on it. -->
        <RouterLink
          v-if="sheetHref"
          :to="etiquetasHref([item])"
          class="inline-block text-sm text-ink-gray-6 underline-offset-2 hover:text-ink-gray-9 hover:underline"
          data-label-more
          @click="open = false"
          >{{ __('More sizes and sheets in Etiquetas', null, CTX) }}</RouterLink
        >
      </div>
    </template>
    <template #actions>
      <div class="flex flex-wrap justify-end gap-2">
        <Button :label="__('Close', null, CTX)" @click="open = false" />
        <Button
          variant="solid"
          :label="__('Print', null, CTX)"
          :loading="printing"
          :disabled="units && !picked.length"
          @click="print"
        />
      </div>
    </template>
  </Dialog>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { Button, Dialog } from 'frappe-ui'
import { useDebounceFn } from '@vueuse/core'
import { CTX, problemOf, productosApi } from '@/composables/useProductos'
import { etiquetasHref, printHtml } from '@/composables/useEtiquetas'

// «Imprimir etiqueta» in place: Mercado renders the label (its sizes, the
// shop's price and barcode) and the browser prints it. Serialized and batched
// products print one label per unit on hand, chosen here. The labels are
// drawn while the dialog is open, so «Imprimir» opens the print at the tap.
const props = defineProps({
  item: { type: String, required: true },
  hasSerial: { type: Boolean, default: false },
  hasBatch: { type: Boolean, default: false },
  sheetHref: { type: String, default: '' },
  // The product page's units on hand: serials [{serial}] or batches
  // [{batch, qty, expiry}] in the worker's stores.
  onHand: { type: Array, default: () => [] },
})
const open = defineModel({ type: Boolean, default: false })
const LABELS = 'mercado.api.labels'
const SIZE_KEY = 'muelle:productos:label-size'
const SIZES = [
  { id: 'xs', label: '30 × 15 mm' },
  { id: 'small', label: '38 × 25 mm' },
  { id: 'medium', label: '50 × 30 mm' },
  { id: 'wide', label: '57 × 40 mm' },
  { id: 'large', label: '80 × 50 mm' },
  { id: 'gondola', label: '100 × 60 mm' },
]
const remembered = () => {
  try {
    const value = localStorage.getItem(SIZE_KEY)
    return SIZES.some((entry) => entry.id === value) ? value : 'medium'
  } catch {
    return 'medium'
  }
}
const size = ref(remembered())
const copies = ref(1)
const unitRows = ref([])
const picked = ref([])
const printing = ref(false)
const problem = ref('')
const units = computed(() => props.hasSerial || props.hasBatch)

function fail(error) {
  const found = problemOf(error)
  problem.value = [found.title, found.detail].filter(Boolean).join('. ')
}

// The units are the ones this page shows (the worker's stores), one label
// per serial number and one per unit of a batch.
function loadUnits() {
  unitRows.value = props.onHand.map((row) =>
    row.serial
      ? { serial_no: row.serial, qty: 1 }
      : {
          batch_no: row.batch,
          qty: Math.min(200, Math.max(1, Math.round(Number(row.qty) || 1))),
          expiry_date: row.expiry || '',
        },
  )
  picked.value = unitRows.value.map((_, index) => index)
}

// The product's name, barcode and price, read once per opening.
let base = null
async function rowsToPrint() {
  if (!base) {
    const answer = await productosApi(`${LABELS}.resolve_label_items`, {
      codes: JSON.stringify([props.item]),
    })
    base = answer?.items?.[props.item] || null
  }
  if (!base) throw new Error(__('This product cannot be labelled.', null, CTX))
  if (units.value)
    return picked.value.map((index) => ({ ...base, ...unitRows.value[index] }))
  const count = Math.min(200, Math.max(1, Number(copies.value) || 1))
  return [{ ...base, qty: count }]
}

// What is chosen now: the labels drawn for it print at the tap.
const choice = computed(() =>
  JSON.stringify([
    size.value,
    units.value ? [...picked.value].sort() : Number(copies.value) || 1,
  ]),
)
async function draw(key) {
  const rows = await rowsToPrint()
  const answer = await productosApi(`${LABELS}.render_label_batch`, {
    rows: JSON.stringify(rows),
    source: `preset:${size.value}`,
    mode: 'html',
  })
  return { key, html: answer?.html || '' }
}
// The labels for the choice on screen, drawn as it changes.
let ahead = null
let drawing = null
const drawAhead = useDebounceFn(() => {
  if (!open.value || (units.value && !picked.value.length)) return
  const key = choice.value
  drawing = draw(key)
  drawing.then(
    (drawn) => {
      if (drawn.key === choice.value) ahead = drawn
    },
    () => {
      // «Imprimir» asks again and says why.
    },
  )
}, 250)
watch(choice, drawAhead)

// A second tap while the print it started is still opening does nothing.
let opening = false
async function print() {
  if (printing.value || opening) return
  problem.value = ''
  try {
    localStorage.setItem(SIZE_KEY, size.value)
  } catch {
    // Private mode: the size is just not remembered.
  }
  const key = choice.value
  let html = ahead?.key === key ? ahead.html : ''
  try {
    if (!html) {
      // Still drawing (or it failed): wait for it, or draw it now.
      printing.value = true
      const pending = await drawing?.catch(() => null)
      html = pending?.key === key ? pending.html : (await draw(key)).html
      printing.value = false
    }
    opening = true
    const outcome = await printHtml(html)
    if (!outcome.ok) problem.value = outcome.reason
  } catch (error) {
    if (error instanceof Error && !error.messages) problem.value = error.message
    else fail(error)
  } finally {
    printing.value = false
    opening = false
  }
}

watch(open, (value) => {
  ahead = null
  drawing = null
  base = null
  if (!value) return
  problem.value = ''
  if (units.value) loadUnits()
  drawAhead()
})
</script>
