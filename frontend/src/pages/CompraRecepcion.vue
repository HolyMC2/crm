<template>
  <!-- Recepción: what arrived from the supplier, counted against the order
       inside the shell. The tally is the hero; one field takes a scanner gun,
       a typed code or a name (it filters the lines as the worker types); each
       line has a stepper. Taps answer at once and reach the server in order.
       Confirming adds the stock and goes back to the order. Serials, lotes and
       odd units go to Escáner, which resolves them. Each line shows its
       product's photo; one without a photo is the camera, while the piece is
       in hand (Fotos de lo que llega). -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-recepcion
  >
    <AppBar
      :back="true"
      :back-label="__('Purchase', null, 'Recepción')"
      :title="title"
      :bell="phone"
      :loading="syncing"
      @back="leave"
    >
      <template v-if="doc" #title>
        <div class="flex min-h-12 min-w-0 flex-col justify-center px-3">
          <span
            class="title-face line-clamp-2 break-words text-xl font-semibold leading-tight [text-wrap:balance]"
            data-appbar-title
            >{{ title }}</span
          >
          <span class="flex min-w-0 items-center gap-2 pt-0.5">
            <StatusChip
              :label="stateLabel"
              :tone="draft || preparing || registering ? 'neutral' : 'success'"
              data-recepcion-estado
            />
            <span class="truncate text-sm leading-tight text-ink-gray-6">{{
              __('Receipt', null, 'Recepción')
            }}</span>
          </span>
        </div>
      </template>
      <template v-if="doc && current" #actions>
        <div class="flex items-center rounded-full bg-surface-gray-2">
          <a
            :href="escanerHref"
            class="press flex size-11 items-center justify-center rounded-full text-ink-gray-8 hover:bg-surface-gray-3"
            :aria-label="__('Open in Escáner', null, 'Recepción')"
            :title="__('Open in Escáner', null, 'Recepción')"
            data-recepcion-escaner
          >
            <span class="lucide-scan-barcode size-5" aria-hidden="true" />
          </a>
          <a
            v-if="doc.pdf_url"
            :href="doc.pdf_url"
            target="_blank"
            rel="noopener"
            class="press flex size-11 items-center justify-center rounded-full text-ink-gray-8 hover:bg-surface-gray-3"
            :aria-label="__('Print', null, 'Recepción')"
            :title="__('Print', null, 'Recepción')"
          >
            <span class="lucide-printer size-5" aria-hidden="true" />
          </a>
        </div>
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto">
      <EmptyState
        v-if="guard"
        role="alert"
        state="error"
        :title="guard.title"
        :message="guard.detail"
        :action="__('Retry', null, 'Recepción')"
        @action="load"
      />
      <EmptyState
        v-else-if="!doc"
        role="status"
        state="loading"
        :title="__('Opening the receipt…', null, 'Recepción')"
      />

      <div
        v-else
        class="mx-auto grid w-full max-w-5xl gap-x-8 px-4 pb-6 pt-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:px-6"
      >
        <!-- The tally: first on a phone, the right column on a desk. -->
        <aside class="lg:col-start-2 lg:row-start-1">
          <!-- While «Recibir» prepares the receipt, the same elements hold
               the place, so nothing moves when it arrives. -->
          <div class="lg:sticky lg:top-4" data-recepcion-tally>
            <p class="flex items-baseline gap-2">
              <span
                class="num title-face text-5xl font-semibold leading-none text-ink-gray-9"
                ><Ghost :on="unknown">{{ qty(count.toward) }}</Ghost></span
              >{{ ' '
              }}<span
                v-if="count.expected"
                class="num title-face text-2xl leading-none text-ink-gray-5"
                >{{ __('of {0}', [qty(count.expected)], 'Recepción') }}</span
              >
            </p>
            <p class="pt-1 text-base text-ink-gray-7">
              <Ghost :on="unknown">{{ tallyLine }}</Ghost>
            </p>
            <div
              class="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-gray-2"
              role="progressbar"
              :aria-valuenow="Math.round(count.ratio * 100)"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-label="__('Received', null, 'Recepción')"
            >
              <div
                class="h-full origin-left rounded-full transition-transform duration-200 motion-reduce:transition-none"
                :class="
                  count.complete ? 'bg-surface-green-7' : 'bg-surface-gray-9'
                "
                :style="{ transform: `scaleX(${count.ratio})` }"
              />
            </div>
            <dl class="mt-4 grid gap-1 text-base text-ink-gray-7">
              <div class="flex justify-between gap-2">
                <dt>{{ __('Lines', null, 'Recepción') }}</dt>
                <dd class="num">
                  <Ghost :on="unknown">{{ lines.length }}</Ghost>
                </dd>
              </div>
              <div class="flex justify-between gap-2">
                <dt>{{ __('Total', null, 'Recepción') }}</dt>
                <dd class="num">
                  <Ghost :on="preparing">{{ money(doc.grand_total) }}</Ghost>
                </dd>
              </div>
            </dl>
            <!-- The record's one next step, in the hero. -->
            <div v-if="draft || preparing" class="mt-4 grid">
              <button
                type="button"
                :class="['press w-full', BTN.filled]"
                :disabled="!lines.length || preparing"
                data-recepcion-confirmar
                @click="confirmOpen = true"
              >
                {{ __('Confirm receipt', null, 'Recepción') }}
              </button>
              <p
                v-if="!lines.length && !preparing"
                class="pt-2 text-sm text-ink-gray-6"
              >
                {{ emptyReason }}
              </p>
            </div>
          </div>
        </aside>

        <section class="flex min-w-0 flex-col gap-3 pt-5 lg:pt-0">
          <form
            v-if="draft || preparing"
            class="relative"
            @submit.prevent="submitField"
          >
            <span
              class="lucide-search pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-ink-gray-5"
              aria-hidden="true"
            />
            <input
              ref="field"
              v-model="query"
              type="text"
              inputmode="search"
              enterkeyhint="go"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              class="h-12 w-full rounded-full border-0 bg-surface-gray-2 pl-12 text-base text-ink-gray-9 placeholder-ink-gray-5 focus:bg-surface-gray-3 focus:ring-2 focus:ring-outline-gray-3"
              :class="canCamera ? 'pr-14' : 'pr-4'"
              :placeholder="
                __('Scan or type a code or name', null, 'Recepción')
              "
              :aria-label="__('Scan or type a code or name', null, 'Recepción')"
              data-recepcion-campo
            />
            <button
              v-if="canCamera"
              type="button"
              class="press absolute right-1 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full text-ink-gray-8 hover:bg-surface-gray-3"
              :aria-label="__('Scan with the camera', null, 'Recepción')"
              :title="__('Scan with the camera', null, 'Recepción')"
              @click="camera = true"
            >
              <span class="lucide-camera size-5" aria-hidden="true" />
            </button>
          </form>

          <div
            role="status"
            aria-live="polite"
            class="empty:hidden"
            data-recepcion-aviso
          >
            <p
              v-if="notice"
              class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-6 px-3 py-2 text-base"
              :class="NOTICE[notice.tone] || NOTICE.neutral"
            >
              <span class="min-w-0 flex-1">{{ notice.text }}</span>
              <a
                v-if="notice.escaner"
                :href="escanerHref"
                class="font-medium underline"
                >{{ __('Open in Escáner', null, 'Recepción') }}</a
              >
            </p>
          </div>

          <ul class="flex flex-col gap-2" data-recepcion-lineas>
            <li
              v-for="{ line, state } in shown"
              :key="line.row"
              :data-row="line.row"
              class="rounded-7 border px-3 py-2.5 transition-colors duration-300 motion-reduce:transition-none"
              :class="
                flash === line.row
                  ? 'border-transparent bg-surface-green-2'
                  : 'border-outline-gray-1 bg-surface-base'
              "
              data-recepcion-linea
            >
              <div class="flex items-start gap-3">
                <span
                  v-if="preparing"
                  class="skel size-11 flex-none rounded-6"
                  aria-hidden="true"
                />
                <img
                  v-else-if="linePhoto(line)"
                  :src="linePhoto(line)"
                  alt=""
                  class="size-11 flex-none rounded-6 bg-surface-gray-2 object-cover"
                  :class="shots[line.row] ? 'opacity-60' : ''"
                  loading="lazy"
                />
                <button
                  v-else-if="canPhoto"
                  type="button"
                  class="press flex size-11 flex-none items-center justify-center rounded-6 bg-surface-gray-2 text-ink-gray-8 ring-1 ring-outline-gray-3"
                  :aria-label="
                    __(
                      'Take the photo of {0}',
                      [line.item_name || line.item_code],
                      'Recepción',
                    )
                  "
                  :title="
                    __(
                      'Take the photo of {0}',
                      [line.item_name || line.item_code],
                      'Recepción',
                    )
                  "
                  data-recepcion-foto
                  @pointerenter="loadCameraSheet"
                  @click="shootLine(line)"
                >
                  <span class="lucide-camera size-5" aria-hidden="true" />
                </button>
                <p
                  class="line-clamp-2 min-w-0 flex-1 break-words pt-0.5 text-base leading-snug text-ink-gray-9"
                >
                  {{ line.item_name || line.item_code }}
                </p>
              </div>
              <div class="flex items-center gap-2 pt-1.5">
                <p
                  class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1"
                >
                  <StatusChip :label="state.text" :tone="state.tone" />
                  <span
                    v-if="owed(line) !== null"
                    class="num text-sm text-ink-gray-6"
                    >{{
                      __(
                        '{0} of {1}',
                        [qty(line.qty), formatQty(owed(line), line.uom)],
                        'Recepción',
                      )
                    }}</span
                  >
                </p>
                <div
                  v-if="draft || preparing"
                  class="flex flex-none items-center rounded-full bg-surface-gray-2"
                  role="group"
                  :aria-label="
                    __(
                      'Quantity of {0}',
                      [line.item_name || line.item_code],
                      'Recepción',
                    )
                  "
                >
                  <button
                    type="button"
                    class="press flex size-11 items-center justify-center rounded-full text-ink-gray-8 hover:bg-surface-gray-3"
                    :aria-label="__('One less', null, 'Recepción')"
                    @click="bump(line, -1)"
                  >
                    <span class="lucide-minus size-4" aria-hidden="true" />
                  </button>
                  <input
                    :value="qty(line.qty)"
                    type="text"
                    inputmode="decimal"
                    class="num h-11 w-12 border-0 bg-transparent p-0 text-center text-base font-medium text-ink-gray-9 focus:ring-0"
                    :aria-label="
                      __(
                        'Received of {0}',
                        [line.item_name || line.item_code],
                        'Recepción',
                      )
                    "
                    @focus="$event.target.select()"
                    @change="typeQty(line, $event)"
                    @keydown.enter.prevent="$event.target.blur()"
                  />
                  <button
                    type="button"
                    class="press flex size-11 items-center justify-center rounded-full text-ink-gray-8 hover:bg-surface-gray-3"
                    :aria-label="__('One more', null, 'Recepción')"
                    @click="bump(line, 1)"
                  >
                    <span class="lucide-plus size-4" aria-hidden="true" />
                  </button>
                </div>
                <span v-else class="num flex-none text-base text-ink-gray-9">{{
                  formatQty(line.qty, line.uom)
                }}</span>
              </div>
            </li>
          </ul>
          <ul
            v-if="preparing && !lines.length"
            class="flex flex-col gap-2"
            aria-hidden="true"
            data-recepcion-preparando
          >
            <li
              v-for="n in 2"
              :key="n"
              class="flex items-center gap-3 rounded-7 border border-outline-gray-1 px-3 py-2.5"
            >
              <span class="skel size-11 flex-none rounded-6" />
              <span class="skel block h-4 flex-1 rounded-4" />
            </li>
          </ul>
          <p
            v-if="query && !shown.length && !preparing"
            class="px-1 py-2 text-base text-ink-gray-6"
          >
            {{
              __(
                'No line matches «{0}». Press Enter to look it up as a code.',
                [query],
                'Recepción',
              )
            }}
          </p>
          <EmptyState
            v-if="!lines.length && !query && !preparing"
            :title="__('Nothing counted yet', null, 'Recepción')"
            :message="emptyReason"
          />
        </section>
      </div>
    </div>

    <BottomSheet
      v-if="confirmMounted"
      v-model:open="confirmOpen"
      :title="__('Confirm receipt', null, 'Recepción')"
    >
      <div class="flex flex-col gap-2 text-base text-ink-gray-8">
        <p>
          {{
            __(
              '{0} pieces go into stock. The stock changes as soon as you confirm.',
              [qty(count.counted)],
              'Recepción',
            )
          }}
        </p>
        <p v-if="count.missing" class="text-ink-gray-7">
          {{
            __(
              '{0} pieces are still missing; they stay pending on the order for another delivery.',
              [qty(count.missing)],
              'Recepción',
            )
          }}
        </p>
        <p v-if="count.over" class="text-ink-amber-8">
          {{
            __(
              '{0} pieces more than ordered came in.',
              [qty(count.over)],
              'Recepción',
            )
          }}
        </p>
      </div>
      <template #actions>
        <button
          type="button"
          :class="['press', BTN.tonal]"
          @click="confirmOpen = false"
        >
          {{ __('Keep counting', null, 'Recepción') }}
        </button>
        <button
          type="button"
          :class="['press', BTN.filled]"
          data-recepcion-confirmar-final
          @click="confirm"
        >
          {{ __('Confirm receipt', null, 'Recepción') }}
        </button>
      </template>
    </BottomSheet>

    <!-- An item on two order rows: the worker says which one it arrived for. -->
    <BottomSheet
      v-if="ambiguous"
      :open="Boolean(ambiguous)"
      :title="__('Which line is it for?', null, 'Recepción')"
      flush
      @update:open="(open) => !open && (ambiguous = null)"
    >
      <ul class="flex flex-col px-2 pb-2">
        <li v-for="line in ambiguousLines" :key="line.row">
          <button
            type="button"
            class="press flex min-h-12 w-full items-center gap-3 rounded-8 px-3 py-2 text-left hover:bg-surface-gray-2"
            @click="pickRow(line.row)"
          >
            <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
              line.item_name || line.item_code
            }}</span>
            <span class="num text-sm text-ink-gray-6">{{
              __(
                '{0} of {1}',
                [qty(line.qty), qty(owed(line) ?? 0)],
                'Recepción',
              )
            }}</span>
          </button>
        </li>
      </ul>
    </BottomSheet>

    <BarcodeCamera v-if="camera" @code="onCamera" @close="camera = false" />
  </div>
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  h,
  nextTick,
  onBeforeUnmount,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import { claimScans } from '@/components/escaneo/scanDoor'
import { loadCameraSheet, openCamera } from '@/components/captura/cameraDoor'
import { photoOf } from '@/composables/useProductos'
import { sendProductPhoto, whyNot } from '@/composables/useProductPhotos'
import { AppBar, EmptyState, StatusChip, isMobile } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import { formatMoney, formatQty } from '@/utils/display'
import {
  outcomeUnknown,
  problemOf,
  receiptRoute,
  requestId,
  scannerReceiptUrl,
} from '@/composables/useCompras'
import {
  NEW_RECEIPT,
  dismissRegistration,
  filterLines,
  followRegistrations,
  learnCodes,
  loadReceipt,
  localLine,
  orderedLines,
  owed,
  receivedFor,
  refuseReceiving,
  registerReceipt,
  registrations,
  scanCode,
  scanOutcome,
  seededReceipt,
  setLineQty,
  startReceiving,
  tally,
} from '@/composables/useRecepcion'
import { tenantCurrency } from '@/utils/tenantFormat'
import { whenIdle } from '@/utils/idleWarm'

const BottomSheet = defineAsyncComponent(
  () => import('@/components/ui/BottomSheet.vue'),
)
const BarcodeCamera = defineAsyncComponent(
  () => import('@/components/documentos/BarcodeCamera.vue'),
)

const props = defineProps({ name: { type: String, required: true } })
const route = useRoute()
const router = useRouter()
followRegistrations(router)
const phone = isMobile

const NOTICE = {
  neutral: 'bg-surface-gray-2 text-ink-gray-8',
  success: 'bg-surface-green-1 text-ink-green-8',
  warning: 'bg-surface-amber-1 text-ink-amber-9',
  error: 'bg-surface-red-1 text-ink-red-7',
}

const doc = ref(null)
const guard = ref(null)
const query = ref('')
const field = ref(null)
const notice = ref(null)
const flash = ref('')
const camera = ref(false)
const confirmOpen = ref(false)
const confirmMounted = ref(false)
const ambiguous = ref(null)
// The receipt's own name: empty while «Recibir» prepares it from the order.
const current = ref('')
// Each line's item: its barcodes and whether it takes a lote or a serie
// (doc_detail), so a plain code counts at the scan.
const codes = new Map()
// Order row → receipt row, for taps made on the order's lines before the receipt arrived.
let rowBySource = new Map()
// Order row → the quantity the worker set on it before the receipt arrived.
const tapped = new Map()
let gone = false
let leaving = false
// Resolves with the receipt's name once it is here (null when it was refused).
let ready = Promise.resolve(null)
const pending = ref(0)
const syncing = computed(() => pending.value > 0)
const canCamera = typeof window !== 'undefined' && 'BarcodeDetector' in window
let flashTimer = 0
// A line's photo taken here, on screen while it goes up (row → picture).
const shots = reactive({})
const canPhoto = computed(() => Boolean(doc.value?.can_photo))

const preparing = computed(() => Boolean(doc.value?.preparing))
// From the list «Recibir» knows no lines: the tally's numbers are still on their way.
const unknown = computed(() => preparing.value && !lines.value.length)
/** A value still on its way: its own text, unseen, under the kit's skeleton block no taller than the text. The text keeps the line's baseline (.skel clips, which would move it), so nothing moves when the value arrives. */
const Ghost = (props, { slots }) =>
  props.on
    ? h('span', { class: 'relative inline-block min-w-8 leading-none' }, [
        h('span', { class: 'invisible' }, slots.default?.()),
        h('span', { class: 'absolute inset-0' }, [
          h('span', { class: 'skel block h-full rounded-4' }),
        ]),
      ])
    : slots.default?.()
Ghost.props = ['on']
const registration = computed(() => registrations.get(current.value) || null)
const registering = computed(() => registration.value?.state === 'registering')
const draft = computed(
  () =>
    !preparing.value &&
    !registering.value &&
    Number(doc.value?.docstatus) === 0,
)
const stateLabel = computed(() => {
  if (preparing.value) return __('Preparing', null, 'Recepción')
  if (registering.value) return __('Registering', null, 'Recepción')
  return Number(doc.value?.docstatus) === 0
    ? __('To confirm', null, 'Recepción')
    : __('Confirmed', null, 'Recepción')
})
const lines = computed(() => doc.value?.lines || [])
const count = computed(() => tally(lines.value))
const shown = computed(() =>
  filterLines(orderedLines(lines.value), query.value),
)
const title = computed(
  () =>
    doc.value?.party_label ||
    doc.value?.party ||
    __('Receipt', null, 'Recepción'),
)
const order = computed(
  () =>
    lines.value.find((line) => line.purchase_order)?.purchase_order ||
    (typeof route.query.orden === 'string' ? route.query.orden : ''),
)
const list = computed(() =>
  typeof route.query.list === 'string' ? route.query.list : '',
)
const escanerHref = computed(() =>
  scannerReceiptUrl(current.value, order.value, list.value),
)
const tallyLine = computed(() => {
  const { missing, over, expected, complete } = count.value
  if (!expected) return __('pieces received', null, 'Recepción')
  // Over-received pieces are not counted toward the order; the line says so.
  if (complete && !over)
    return __('Everything on the order arrived', null, 'Recepción')
  if (complete) return __('{0} more than ordered', [qty(over)], 'Recepción')
  return __('{0} still to count', [qty(missing)], 'Recepción')
})
const emptyReason = computed(() =>
  __(
    'Scan the first piece or type its code; the order lines show up here.',
    null,
    'Recepción',
  ),
)
const ambiguousLines = computed(() =>
  lines.value.filter((line) => ambiguous.value?.rows.includes(line.row)),
)

function linePhoto(line) {
  return shots[line.row] || photoOf(line)
}

function shootLine(line) {
  const name = line.item_name || line.item_code
  return openCamera({
    title: name,
    photo: true,
    onFiles: ([file]) => {
      sendLinePhoto(line, name, file)
      return true
    },
  })
}

/** The picture shows on the line at once and goes up behind it; every line of the same product shows it (the photo is the product's). */
async function sendLinePhoto(line, name, file) {
  const local = URL.createObjectURL(file)
  shots[line.row] = local
  try {
    const answer = await sendProductPhoto(line.item_code, file, {
      principal: true,
    })
    for (const row of lines.value)
      if (row.item_code === line.item_code) {
        row.image = answer.image || answer.row?.file_url || ''
        row.media = answer.row?.media
      }
  } catch (error) {
    toast.error(
      [
        __('The photo of {0} was not saved.', [name], 'Recepción'),
        whyNot(error),
      ]
        .filter(Boolean)
        .join(' '),
    )
  } finally {
    delete shots[line.row]
    URL.revokeObjectURL(local)
  }
}

function qty(value, uom) {
  const n = Number(value) || 0
  const text = Number.isInteger(n) ? String(n) : String(+n.toFixed(3))
  return uom ? `${text} ${uom}` : text
}
const money = (value) =>
  formatMoney(value, doc.value?.currency || tenantCurrency())

function leave() {
  if (order.value)
    return router.push({
      name: 'CompraOrden',
      params: { name: order.value },
      query: list.value ? { list: list.value } : {},
    })
  // A receipt without an order came from Compras › Facturas: back to that row.
  router.push(
    list.value.startsWith('/compras') ? list.value : { name: 'Compras' },
  )
}

async function load() {
  guard.value = null
  // prepare() settles a refusal itself: nothing of it reaches this call.
  if (props.name === NEW_RECEIPT) return void prepare()
  const reading = loadReceipt(props.name)
  ready = reading.then(
    (fresh) => fresh.name,
    () => null,
  )
  try {
    const fresh = await reading
    current.value = fresh.name
    learnCodes(codes, fresh.lines)
    doc.value = fresh
    if (registration.value?.state === 'failed') notice.value = refusedNotice()
    if (draft.value) nextTick(() => field.value?.focus({ preventScroll: true }))
  } catch (error) {
    guard.value = problemOf(error)
  }
}

/** «Recibir» opened this page at the tap: the order shows at once and start_receipt answers behind it; taps made meanwhile wait in the chain and go to their order rows. */
function prepare() {
  const orden = order.value
  const started = startReceiving(orden)
  doc.value = seededReceipt(started.seed, orden)
  current.value = ''
  nextTick(() => field.value?.focus({ preventScroll: true }))
  tapped.clear()
  const run = enqueue(async () => {
    const { receipt } = await started.promise
    const fresh = await loadReceipt(receipt)
    const rows = new Map()
    for (const line of fresh.lines)
      rows.set(line.source_row, [...(rows.get(line.source_row) || []), line])
    // An order row split over several receipt rows (lotes) takes no tap made
    // on its total: the worker counts it again on each one.
    rowBySource = new Map(
      [...rows]
        .filter(([, on]) => on.length === 1)
        .map(([s, [l]]) => [s, l.row]),
    )
    // What the worker counted on the order's lines meanwhile is queued behind.
    let split = null
    for (const line of fresh.lines) {
      if (!tapped.has(line.source_row)) continue
      if (rowBySource.has(line.source_row))
        line.qty = tapped.get(line.source_row)
      else split = line
    }
    // A tapped order row the receipt does not carry (another store's) took no count.
    const absent = (doc.value?.lines || []).find(
      (line) => tapped.has(line.source_row) && !rows.has(line.source_row),
    )
    current.value = fresh.name
    learnCodes(codes, fresh.lines)
    doc.value = fresh
    if (split)
      notice.value = {
        tone: 'warning',
        text: __(
          '{0} is on more than one line: count it on each.',
          [split.item_name || split.item_code],
          'Recepción',
        ),
      }
    else if (absent)
      notice.value = {
        tone: 'warning',
        text: __(
          '{0} is not on this receipt: that count did not go in.',
          [absent.item_name || absent.item_code],
          'Recepción',
        ),
      }
    else if (registration.value?.state === 'failed')
      notice.value = refusedNotice()
    receivedFor(orden)
    if (!gone) router.replace(receiptRoute(fresh.name, orden, list.value))
    return fresh
  })
  ready = run.then(
    (fresh) => fresh.name,
    () => null,
  )
  run.catch((error) => {
    const found = problemOf(error)
    if (outcomeUnknown(error)) {
      guard.value = found
      return
    }
    // Refused (Escáner not set up for the store, no permission): back where
    // «Recibir» was tapped, which shows why.
    refuseReceiving(orden, found)
    if (gone) return
    if (router.options.history.state?.back) router.back()
    else leave()
  })
}

function refusedNotice() {
  return {
    tone: 'error',
    text: __(
      'The receipt was not confirmed. {0}',
      [registration.value?.message || ''],
      'Recepción',
    ),
  }
}

/** The receipt row a line writes to: its own, or the one for its order row once the receipt is here. */
function rowOf(line) {
  return line.row.startsWith('seed:')
    ? rowBySource.get(line.source_row) || ''
    : line.row
}

// Every change reaches the server in the order it was made; the screen shows
// the worker's numbers at once and takes the server's whole receipt once
// nothing else is on its way.
let chain = Promise.resolve()
// Counts the server did not take, and the last one's reason: a confirmation
// queued behind one is not sent.
let failures = 0
let lastFailure = null
function failed(error) {
  failures += 1
  lastFailure = error
}
function enqueue(task) {
  pending.value += 1
  const run = chain.then(task).then((result) => {
    if (result?.lines && pending.value === 1) doc.value = result
    return result
  })
  chain = run.catch(failed).finally(() => {
    pending.value -= 1
  })
  return run
}

function syncProblem(error) {
  const found = problemOf(error)
  notice.value = { tone: 'error', text: `${found.title}. ${found.detail}` }
  if (!current.value) return
  // What is on screen may be ahead of the server: show the server's again.
  loadReceipt(current.value)
    .then((fresh) => (doc.value = fresh))
    .catch(() => {})
}

function show(row) {
  if (!row) return
  flash.value = row
  window.clearTimeout(flashTimer)
  flashTimer = window.setTimeout(() => (flash.value = ''), 900)
  nextTick(() =>
    document
      .querySelector(`[data-row="${CSS.escape(row)}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
  )
}

function lineNotice(row) {
  const line = lines.value.find((l) => l.row === row)
  if (!line) return null
  const want = owed(line)
  return {
    tone: 'success',
    text:
      want === null
        ? `${line.item_name || line.item_code}: ${qty(line.qty)}`
        : __(
            '{0}: {1} of {2}',
            [line.item_name || line.item_code, qty(line.qty), qty(want)],
            'Recepción',
          ),
  }
}

function setQty(line, value) {
  const next = Math.max(0, Math.round(value * 1000) / 1000)
  if (next === Number(line.qty)) return
  line.qty = next
  if (line.row.startsWith('seed:')) tapped.set(line.source_row, next)
  show(line.row)
  notice.value =
    next === 0
      ? {
          tone: 'neutral',
          text: __(
            '{0} is off this receipt; it stays pending on the order.',
            [line.item_name || line.item_code],
            'Recepción',
          ),
        }
      : lineNotice(line.row)
  enqueue(() => {
    const row = rowOf(line)
    return row ? setLineQty(current.value, row, next) : null
  }).catch(syncProblem)
}

function bump(line, delta) {
  setQty(line, (Number(line.qty) || 0) + delta)
}

function typeQty(line, event) {
  const value = Number(String(event.target.value).replace(',', '.'))
  if (!Number.isFinite(value) || value < 0) {
    event.target.value = qty(line.qty)
    return
  }
  setQty(line, value)
}

async function send(code, { row = null, uuid = requestId() } = {}) {
  const looking = {
    tone: 'neutral',
    text: __('Looking up «{0}»…', [code], 'Recepción'),
  }
  // The receipt is still on its way: the code waits for it.
  if (!current.value) {
    notice.value = looking
    if (!(await ready)) return
  }
  const here = row ? null : localLine(lines.value, code, codes)
  if (here) return countHere(here, code, uuid)
  notice.value = looking
  let result
  try {
    result = await enqueue(() => scanCode(current.value, code, { row, uuid }))
  } catch (error) {
    return syncProblem(error)
  }
  answer(result, code, uuid)
}

/** A plain code of one order line counts there at the scan; scan_add_line follows in the chain, and a refusal takes the piece back with the server's words. */
async function countHere(line, code, uuid) {
  line.qty = (Number(line.qty) || 0) + 1
  show(line.row)
  notice.value = lineNotice(line.row)
  let result
  try {
    result = await enqueue(async () => {
      const answered = await scanCode(current.value, code, { uuid })
      // Decided in the chain, so a confirmation already behind it stops.
      if (!countedOn(line, answered, code))
        failed(
          new Error(
            scanOutcome(answered, code).text ||
              __(
                '«{0}» did not count on {1}.',
                [code, line.item_name || line.item_code],
                'Recepción',
              ),
          ),
        )
      return answered
    })
  } catch (error) {
    takeBack(line)
    return syncProblem(error)
  }
  if (countedOn(line, result, code)) return
  takeBack(line)
  answer(result, code, uuid)
}

/** The server counted the scan on the line the screen counted it on. */
function countedOn(line, result, code) {
  const outcome = scanOutcome(result, code)
  return (
    outcome.kind === 'applied' && (!outcome.row || outcome.row === rowOf(line))
  )
}

/** The piece counted at the scan did not count on the server (a line the server replaced is no longer on screen). */
function takeBack(line) {
  line.qty = Math.max(0, (Number(line.qty) || 0) - 1)
}

function answer(result, code, uuid) {
  const outcome = scanOutcome(result, code)
  if (outcome.kind === 'applied') {
    notice.value = lineNotice(outcome.row) || {
      tone: 'success',
      text: __('Counted.', null, 'Recepción'),
    }
    return show(outcome.row)
  }
  if (outcome.kind === 'ambiguous') {
    ambiguous.value = { code, uuid, rows: outcome.rows }
    notice.value = null
    return
  }
  if (outcome.kind === 'unknown') {
    // Not a code: a name the worker typed that names exactly one line.
    const named = filterLines(orderedLines(lines.value), code)
    if (named.length === 1) {
      bump(named[0].line, 1)
      return
    }
  }
  notice.value = {
    tone: 'warning',
    text: outcome.text || __('Nothing was counted.', null, 'Recepción'),
    escaner: outcome.escaner,
  }
}

function submitField() {
  const code = query.value.trim()
  if (!code) return
  query.value = ''
  send(code)
  field.value?.focus({ preventScroll: true })
}

function pickRow(row) {
  const { code, uuid } = ambiguous.value
  ambiguous.value = null
  send(code, { row, uuid })
}

function onCamera(code) {
  camera.value = false
  if (code) send(String(code))
}

// The shell's «Escanear» counts here too: a code read from the bar goes
// against this receipt like one typed in the field.
claimScans((code) => send(String(code)))

watch(confirmOpen, (open) => {
  if (open) confirmMounted.value = true
})

/** The sheet closes at the tap and the order shows the receipt «registrando»; it posts behind what is still on its way, so the confirmed numbers are these. */
function confirm() {
  // A second tap (or Ctrl+Enter) before the route changes sends nothing.
  if (leaving) return
  const name = current.value
  if (!name) return
  const seen = failures
  const after = chain.then(() => {
    if (failures > seen) throw lastFailure
  })
  confirmOpen.value = false
  notice.value = null
  leaving = true
  registerReceipt({
    name,
    order: order.value,
    party: doc.value?.party_label || doc.value?.party || '',
    after,
  })
  leave()
}

// Back on a receipt whose confirmation settled: confirmed reads as such, a
// refusal says why and the worker confirms again.
watch(
  () => registration.value?.state,
  (state, was) => {
    // Confirmed from here: the order page it went to says how it ended.
    if (was !== 'registering' || leaving) return
    if (state === 'failed') notice.value = refusedNotice()
    if (state === 'done') {
      dismissRegistration(current.value)
      load()
    }
  },
)

watch(
  () => props.name,
  (name) => {
    // «nueva» became the receipt's own name: the page already holds it.
    if (name && name === current.value) return
    doc.value = null
    load()
  },
  { immediate: true },
)
// Confirming goes back to the order at the tap: its page is loaded meanwhile.
whenIdle(() => import('@/pages/CompraOrden.vue'))

onBeforeUnmount(() => {
  gone = true
  window.clearTimeout(flashTimer)
})
</script>
