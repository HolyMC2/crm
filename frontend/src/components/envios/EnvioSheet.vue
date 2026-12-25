<template>
  <!-- Shipping sheet: address gaps, box & weight, live quotes, branch picker,
       one-press purchase (with price_changed & unknown handling), and print. -->
  <BottomSheet
    :open="open"
    :title="sheetTitle"
    :dismissible="!compra.state.looking && compra.state.kind !== 'buying'"
    data-envio-sheet
    @update:open="onToggle"
  >
    <div class="space-y-4 pb-4">
      <EmptyState
        v-if="loadError"
        v-bind="loadError"
        data-envio-sheet-error
        @action="load"
      />
      <EmptyState
        v-else-if="loading"
        state="loading"
        :title="__('Preparing shipment…', null, 'Envios')"
      />

      <!-- Purchase result / active state view -->
      <div
        v-else-if="view"
        class="space-y-4"
        :data-envio-estado="compra.state.kind"
      >
        <div class="rounded-6 bg-surface-gray-1 p-4 space-y-2">
          <div class="flex items-center gap-2">
            <span
              v-if="view.icon"
              class="size-5 flex-none"
              :class="[view.icon, TONE_TEXT[view.tone] || 'text-ink-gray-9']"
              aria-hidden="true"
            />
            <span class="text-base font-medium text-ink-gray-9">{{
              view.title
            }}</span>
          </div>
          <p
            v-if="view.text"
            class="text-sm text-[var(--muelle-on-surface-variant)]"
          >
            {{ view.text }}
          </p>
          <p
            v-if="view.prices"
            class="num text-base text-ink-gray-9"
            data-envio-precio-cambio
          >
            {{ view.prices.before }} → {{ view.prices.now }}
          </p>
          <p
            v-if="view.ask"
            class="text-sm text-[var(--muelle-on-surface-variant)]"
          >
            {{ view.ask }}
          </p>
          <p
            v-if="compra.state.refusal || printError"
            role="alert"
            class="text-sm text-ink-red-7"
          >
            {{ compra.state.refusal || printError }}
          </p>
        </div>

        <!-- Unknown purchase resolution: never offers buying again -->
        <div
          v-if="compra.state.kind === 'unknown'"
          class="space-y-3"
          data-envio-duda
        >
          <div
            v-if="compra.state.attempt?.candidates?.length"
            class="space-y-2"
          >
            <button
              v-for="cand in compra.state.attempt.candidates"
              :key="cand.provider_shipment_id"
              type="button"
              class="state-layer flex min-h-12 w-full items-center justify-between rounded-6 bg-surface-gray-1 px-4 py-2 text-left"
              :data-envio-candidato="cand.provider_shipment_id"
              @click="
                compra.decide('adopt', {
                  candidate: cand.provider_shipment_id,
                })
              "
            >
              <span class="text-base text-ink-gray-9">
                {{ cand.carrier_name || cand.carrier }}
                {{ cand.tracking_number }}
              </span>
              <span class="num text-sm text-ink-gray-8">{{
                amountText(cand)
              }}</span>
            </button>
          </div>
          <div class="flex flex-wrap gap-2">
            <Button
              class="min-h-11"
              :loading="compra.state.looking"
              :label="__('Check now', null, 'Envios')"
              data-envio-revisar
              @click="compra.look()"
            />
            <Button
              v-if="compra.state.attempt?.can_mark_not_bought"
              class="min-h-11"
              :loading="compra.state.deciding"
              :label="__('It was not bought', null, 'Envios')"
              data-envio-no-compro
              @click="compra.decide('not_bought')"
            />
          </div>
        </div>
      </div>

      <!-- Manual tracking number registration -->
      <div v-else-if="manualMode" class="space-y-3" data-envio-manual>
        <Field
          v-model="manual.carrier"
          :label="__('Carrier', null, 'Envios')"
          data-envio-manual-carrier
        />
        <Field
          v-model="manual.tracking_number"
          :label="__('Tracking number', null, 'Envios')"
          data-envio-manual-number
        />
        <p v-if="manualError" role="alert" class="text-sm text-ink-red-7">
          {{ manualError }}
        </p>
      </div>

      <!-- Main quoting surface -->
      <div v-else-if="draftData" class="space-y-4">
        <div
          v-if="draftData.state && !draftData.state.can_quote"
          class="rounded-6 bg-surface-gray-1 p-4 space-y-2"
          data-envio-bloqueado
        >
          <p class="text-base text-ink-gray-9">
            {{ draftData.state.message }}
          </p>
          <Button
            v-if="draftData.state.can_manage"
            class="min-h-11"
            :label="__('Open the shipping settings', null, 'Envios')"
            @click="goSettings"
          />
        </div>

        <!-- Shop origin selector (when multiple active origins) -->
        <div
          v-if="choices.origins.length > 1"
          class="flex flex-wrap gap-2"
          role="group"
          :aria-label="__('Shop location', null, 'Envios')"
        >
          <button
            v-for="place in choices.origins"
            :key="place.name"
            type="button"
            class="press min-h-11 rounded-4 px-3 text-sm"
            :class="
              selectedOrigin === place.name
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)] font-medium'
                : 'bg-surface-gray-2 text-ink-gray-8'
            "
            :aria-pressed="selectedOrigin === place.name"
            @click="pickOrigin(place.name)"
          >
            {{ place.title }}
          </button>
        </div>

        <!-- Counterparty address summary / inline editor when incomplete or editing -->
        <div class="rounded-6 bg-surface-gray-1 p-3 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="min-w-0 flex-1 text-base text-ink-gray-9">
              {{ otherAddressSummary }}
            </span>
            <Button
              variant="ghost"
              class="min-h-11 flex-none"
              :label="
                editingAddress
                  ? __('Done', null, 'Envios')
                  : __('Edit', null, 'Envios')
              "
              data-envio-editar-dir
              @click="editingAddress = !editingAddress"
            />
          </div>
          <div
            v-if="editingAddress"
            class="grid grid-cols-1 gap-2 sm:grid-cols-2"
            data-envio-dir-campos
          >
            <Field
              v-model="otherAddress.name"
              :label="__('Recipient', null, 'Envios')"
              @update:model-value="onEdited"
            />
            <Field
              v-model="otherAddress.phone"
              :label="__('Phone', null, 'Envios')"
              @update:model-value="onEdited"
            />
            <Field
              v-model="otherAddress.street"
              :label="__('Street', null, 'Envios')"
              @update:model-value="onEdited"
            />
            <Field
              v-model="otherAddress.number"
              :label="__('Exterior number', null, 'Envios')"
              @update:model-value="onEdited"
            />
            <Field
              v-model="otherAddress.postal_code"
              :label="__('Postal code', null, 'Envios')"
              @update:model-value="onEdited"
            />
            <Field
              v-model="otherAddress.city"
              :label="__('City', null, 'Envios')"
              @update:model-value="onEdited"
            />
            <Field
              v-model="otherAddress.state"
              :label="__('State', null, 'Envios')"
              @update:model-value="onEdited"
            />
            <Field
              v-model="otherAddress.country"
              :label="__('Country', null, 'Envios')"
              @update:model-value="onEdited"
            />
          </div>
        </div>

        <!-- Parcel size & weight -->
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Field
            v-model="parcel.length"
            type="number"
            :label="__('Length', null, 'Envios')"
            @update:model-value="onEdited"
          />
          <Field
            v-model="parcel.width"
            type="number"
            :label="__('Width', null, 'Envios')"
            @update:model-value="onEdited"
          />
          <Field
            v-model="parcel.height"
            type="number"
            :label="__('Height', null, 'Envios')"
            @update:model-value="onEdited"
          />
          <Field
            v-model="parcel.weight"
            type="number"
            :label="__('Weight', null, 'Envios')"
            @update:model-value="onEdited"
          />
        </div>

        <!-- Delivery mode & re-quote trigger -->
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex gap-2">
            <button
              v-for="mode in DELIVERY_MODES"
              :key="mode.value"
              type="button"
              class="press min-h-11 rounded-4 px-3 text-sm"
              :class="
                delivery === mode.value
                  ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)] font-medium'
                  : 'bg-surface-gray-2 text-ink-gray-8'
              "
              :aria-pressed="delivery === mode.value"
              @click="setDelivery(mode.value)"
            >
              {{ mode.label }}
            </button>
          </div>
          <Button
            class="min-h-11"
            :loading="cotizacion.state.loading"
            :label="__('See prices', null, 'Envios')"
            data-envio-cotizar
            @click="askQuotes"
          />
        </div>

        <!-- Branch picker for a quote with branch_missing -->
        <div
          v-if="branchPicker.quoteId"
          class="rounded-6 bg-surface-gray-1 p-3 space-y-2"
          data-envio-sucursales
        >
          <div class="flex items-center justify-between gap-2">
            <span class="text-base font-medium text-ink-gray-9">{{
              __('Choose the branch', null, 'Envios')
            }}</span>
            <Button
              variant="ghost"
              class="min-h-11"
              :label="__('Close', null, 'Envios')"
              @click="branchPicker.quoteId = ''"
            />
          </div>
          <p
            v-if="branchPicker.error"
            role="alert"
            class="text-sm text-ink-red-7"
          >
            {{ branchPicker.error }}
          </p>
          <ListGroup v-else-if="branchPicker.points.length" tag="ul">
            <li v-for="pt in branchPicker.points" :key="pt.code">
              <button
                type="button"
                class="state-layer flex min-h-12 w-full items-center justify-between gap-2 px-4 py-2 text-left"
                :data-envio-sucursal="pt.code"
                @click="pickBranch(pt.code)"
              >
                <span class="min-w-0 flex-1">
                  <span class="block text-base text-ink-gray-9">{{
                    pt.name || pt.code
                  }}</span>
                  <span
                    class="block text-sm text-[var(--muelle-on-surface-variant)]"
                    >{{
                      [pt.address?.street, pt.address?.city]
                        .filter(Boolean)
                        .join(', ')
                    }}</span
                  >
                </span>
                <span v-if="pt.distance_km" class="num text-sm text-ink-gray-7"
                  >{{ pt.distance_km }} km</span
                >
              </button>
            </li>
          </ListGroup>
        </div>

        <!-- Quotes list -->
        <p
          v-if="cotizacion.state.problem || cotizacion.state.message"
          class="text-sm text-ink-amber-8"
          data-envio-cotizacion-aviso
        >
          {{ cotizacion.state.problem || cotizacion.state.message }}
        </p>
        <ListGroup
          v-if="cotizacion.state.quotes.length"
          tag="ul"
          data-envio-cotizaciones
        >
          <li
            v-for="q in cotizacion.state.quotes"
            :key="q.quote_id"
            :data-envio-quote="q.quote_id"
          >
            <button
              type="button"
              class="state-layer flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2 text-left"
              :class="
                selectedQuoteId === q.quote_id
                  ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                  : ''
              "
              :aria-pressed="selectedQuoteId === q.quote_id"
              @click="selectQuote(q)"
            >
              <span class="min-w-0 flex-1">
                <span class="flex flex-wrap items-center gap-2">
                  <span class="text-base font-medium text-ink-gray-9"
                    >{{ q.carrier_name }} · {{ q.service_name }}</span
                  >
                  <StatusChip
                    v-if="q.buyer_chose"
                    :label="__('Buyer chose', null, 'Envios')"
                    tone="info"
                  />
                  <StatusChip
                    v-if="q.branch"
                    :label="q.branch"
                    tone="neutral"
                  />
                </span>
                <span
                  class="block text-sm text-[var(--muelle-on-surface-variant)]"
                >
                  {{
                    q.can_buy
                      ? daysText(q)
                      : quoteReason(q.reason) || daysText(q)
                  }}
                </span>
              </span>
              <span class="num flex-none text-base font-medium text-ink-gray-9">
                {{ formatMoney(q.amount, q.currency) }}
              </span>
            </button>
          </li>
        </ListGroup>

        <div class="pt-1">
          <Button
            variant="ghost"
            class="min-h-11"
            :label="__('I already have the number', null, 'Envios')"
            data-envio-abrir-manual
            @click="manualMode = true"
          />
        </div>
      </div>
    </div>

    <template #actions>
      <!-- Purchase result actions (one filled button) -->
      <template v-if="view">
        <Button
          v-if="compra.state.kind === 'bought'"
          variant="solid"
          class="min-h-11"
          :loading="printing"
          :label="__('Print label', null, 'Envios')"
          data-envio-imprimir
          @click="printBought"
        />
        <Button
          v-else-if="view.action"
          variant="solid"
          class="min-h-11"
          :label="view.action.label"
          :data-envio-accion="view.action.key"
          @click="runViewAction(view.action.key)"
        />
        <Button
          v-for="extra in view.others || []"
          :key="extra.key"
          class="min-h-11"
          :label="extra.label"
          @click="runViewAction(extra.key)"
        />
      </template>

      <!-- Manual registration actions -->
      <template v-else-if="manualMode">
        <Button
          class="min-h-11"
          :label="__('Back', null, 'Envios')"
          @click="manualMode = false"
        />
        <Button
          variant="solid"
          class="min-h-11"
          :loading="savingManual"
          :label="__('Save number', null, 'Envios')"
          data-envio-guardar-manual
          @click="saveManual"
        />
      </template>

      <!-- Docked buy action for the selected quote -->
      <template v-else-if="selectedQuote && selectedQuote.can_buy">
        <Button
          variant="solid"
          class="min-h-11"
          :disabled="cotizacion.state.stale || !draftData?.state?.can_buy"
          :label="
            __(
              'Buy for {0}',
              [formatMoney(selectedQuote.amount, selectedQuote.currency)],
              'Envios',
            )
          "
          data-envio-comprar
          @click="buySelected"
        />
      </template>
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  BottomSheet,
  Button,
  EmptyState,
  Field,
  ListGroup,
  StatusChip,
} from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { newRequestId } from '@/composables/useTapWrites'
import { formatMoney } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { readFailure } from '@/utils/readFailure'
import { enviosApi, shippingChoices } from './api'
import { printLabels } from './impresion'
import { amountText, daysText } from './palabras'
import { resultView } from './resultado'
import { usePurchase } from './useCompra'
import { bestQuote, quoteReason, useQuotes } from './useCotizacion'

const props = defineProps({
  open: { type: Boolean, default: false },
  doctype: { type: String, default: '' },
  name: { type: String, default: '' },
  shipment: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'changed'])

const router = useRouter()
const TONE_TEXT = {
  info: 'text-ink-blue-7',
  success: 'text-ink-green-8',
  warning: 'text-ink-amber-8',
  danger: 'text-ink-red-7',
  neutral: 'text-ink-gray-8',
}
const DELIVERY_MODES = [
  { value: 'door', label: __('To door', null, 'Envios') },
  { value: 'branch', label: __('To branch', null, 'Envios') },
]

const loading = ref(false)
const loadError = ref(null)
const draftData = ref(null)
const choices = reactive({ enabled: true, origins: [], carriers: [] })
const selectedOrigin = ref('')
const otherAddress = reactive({
  name: '',
  phone: '',
  street: '',
  number: '',
  postal_code: '',
  city: '',
  state: '',
  country: '',
})
const editingAddress = ref(false)
const parcel = reactive({
  ref: '1',
  box: '',
  length: '',
  width: '',
  height: '',
  weight: '',
  size_unit: 'cm',
  weight_unit: 'kg',
})
const delivery = ref('door')
const selectedQuoteId = ref('')
const branchPicker = reactive({ quoteId: '', points: [], error: '' })
const manualMode = ref(false)
const manual = reactive({ carrier: '', tracking_number: '' })
const manualError = ref('')
const savingManual = ref(false)
const printing = ref(false)
const printError = ref('')

const cotizacion = useQuotes()
const compra = usePurchase({
  reread: async () => {
    const answer = await enviosApi(
      'draft',
      props.shipment
        ? { shipment: props.shipment }
        : { doctype: props.doctype, name: props.name },
    )
    return answer?.shipments || []
  },
  changed: (row) => emit('changed', row),
})

const direction = computed(() => draftData.value?.direction || 'out')
const sheetTitle = computed(() =>
  direction.value === 'return'
    ? __('Return label', null, 'Envios')
    : __('Shipping', null, 'Envios'),
)
const otherAddressSummary = computed(
  () =>
    [
      otherAddress.name,
      otherAddress.street,
      otherAddress.city,
      otherAddress.postal_code,
    ]
      .filter(Boolean)
      .join(', ') || __('Address missing', null, 'Envios'),
)
const selectedQuote = computed(
  () =>
    cotizacion.state.quotes.find((q) => q.quote_id === selectedQuoteId.value) ||
    null,
)
const view = computed(() =>
  compra.state.kind
    ? resultView(compra.state.kind, {
        answer: compra.state.answer,
        seen: compra.state.seen,
        said: compra.state.said,
        canManage: Boolean(draftData.value?.state?.can_manage),
      })
    : null,
)

function onToggle(value) {
  if (!value) compra.rest()
  emit('update:open', value)
}

function hydrateFromDraft(data) {
  draftData.value = data
  const ownIsOrigin = (data.direction || 'out') === 'out'
  const shopSide = ownIsOrigin ? data.origin : data.destination
  const otherSide = ownIsOrigin ? data.destination : data.origin
  selectedOrigin.value = shopSide?.name || choices.origins[0]?.name || ''
  Object.assign(otherAddress, {
    name: '',
    phone: '',
    street: '',
    number: '',
    postal_code: '',
    city: '',
    state: '',
    country: '',
    ...(otherSide || {}),
  })
  const firstBox = data.parcels?.[0] || {}
  Object.assign(parcel, {
    ref: firstBox.ref || '1',
    box: firstBox.box || '',
    length: firstBox.length ?? '',
    width: firstBox.width ?? '',
    height: firstBox.height ?? '',
    weight: firstBox.weight ?? '',
    size_unit: firstBox.size_unit || 'cm',
    weight_unit: firstBox.weight_unit || 'kg',
  })
  const openRow = (data.shipments || []).find((r) =>
    ['buying', 'pending', 'unknown', 'void_requested'].includes(r.purchase),
  )
  editingAddress.value = (data.missing || []).some(
    (gap) => gap.where === (ownIsOrigin ? 'destination' : 'origin'),
  )
  if (openRow) compra.adopt(openRow)
}

async function load() {
  loading.value = true
  loadError.value = null
  printError.value = ''
  manualMode.value = false
  compra.wake()
  cotizacion.reset()
  try {
    const [data, list] = await Promise.all([
      enviosApi(
        'draft',
        props.shipment
          ? { shipment: props.shipment }
          : { doctype: props.doctype, name: props.name },
      ),
      shippingChoices(),
    ])
    Object.assign(choices, list)
    hydrateFromDraft(data)
    if (data?.state?.can_quote && !compra.state.kind) await askQuotes()
  } catch (error) {
    loadError.value = readFailure(error)
  } finally {
    loading.value = false
  }
}

function quoteArgs() {
  const ownIsOrigin = direction.value === 'out'
  const shopVal = selectedOrigin.value || undefined
  const otherVal = { ...otherAddress }
  return {
    ...(props.shipment
      ? { shipment: props.shipment }
      : { source: { doctype: props.doctype, name: props.name } }),
    origin: ownIsOrigin ? shopVal : otherVal,
    destination: ownIsOrigin ? otherVal : shopVal,
    parcels: [
      {
        ...parcel,
        length: Number(parcel.length) || 0,
        width: Number(parcel.width) || 0,
        height: Number(parcel.height) || 0,
        weight: Number(parcel.weight) || 0,
      },
    ],
    options: { delivery: [delivery.value] },
    save_address: editingAddress.value ? 1 : 0,
  }
}

async function askQuotes() {
  branchPicker.quoteId = ''
  await cotizacion.ask(quoteArgs())
  const best = bestQuote(cotizacion.state.quotes)
  selectedQuoteId.value = best?.quote_id || ''
}

function onEdited() {
  cotizacion.touch()
}
function pickOrigin(name) {
  selectedOrigin.value = name
  cotizacion.touch()
  askQuotes()
}
function setDelivery(mode) {
  delivery.value = mode
  askQuotes()
}

async function selectQuote(quote) {
  selectedQuoteId.value = quote.quote_id
  if (quote.reason === 'branch_missing') {
    branchPicker.quoteId = quote.quote_id
    branchPicker.points = []
    branchPicker.error = ''
    try {
      const answer = await enviosApi('dropoff_points', {
        quote_id: quote.quote_id,
      })
      branchPicker.points = answer?.points || []
    } catch (error) {
      branchPicker.error = errorText(
        error,
        __('Branches could not be loaded.', null, 'Envios'),
      )
    }
  }
}

async function pickBranch(code) {
  const oldId = branchPicker.quoteId
  branchPicker.error = ''
  try {
    const answer = await enviosApi('choose_branch', {
      quote_id: oldId,
      destination: code,
      request_id: newRequestId(),
    })
    if (answer?.quote) {
      cotizacion.replace(oldId, answer.quote)
      selectedQuoteId.value = answer.quote.quote_id
      branchPicker.quoteId = ''
    } else if (answer?.message) {
      branchPicker.error = answer.message
    }
  } catch (error) {
    branchPicker.error = errorText(
      error,
      __('That branch could not be chosen.', null, 'Envios'),
    )
  }
}

function buySelected() {
  if (!selectedQuote.value?.can_buy) return
  compra.buy(selectedQuote.value, draftData.value?.shipments || [])
}

async function printBought() {
  const name = compra.state.answer?.shipment
  if (!name || printing.value) return
  printing.value = true
  printError.value = ''
  try {
    const out = await printLabels([name], { phone: isPhone.value })
    if (!out.ok) printError.value = out.reason
  } catch (error) {
    printError.value = errorText(
      error,
      __('The label could not be printed.', null, 'Envios'),
    )
  } finally {
    printing.value = false
  }
}

function goSettings() {
  emit('update:open', false)
  router.push({ name: 'NegocioEnvios' })
}

function runViewAction(key) {
  if (key === 'accept') return compra.accept()
  if (key === 'retry') return compra.retry()
  if (key === 'reread') return compra.readAgain()
  if (key === 'look') return compra.look()
  if (key === 'quotes') {
    compra.clear()
    return askQuotes()
  }
  if (key === 'data') {
    compra.clear()
    editingAddress.value = true
    return
  }
  if (key === 'settings') return goSettings()
  if (key === 'print') return printBought()
  if (key === 'parcel' && compra.state.answer?.shipment) {
    emit('update:open', false)
    router.push({
      name: 'EnvioPaquete',
      params: { name: compra.state.answer.shipment },
    })
  }
}

async function saveManual() {
  manualError.value = ''
  savingManual.value = true
  try {
    const answer = await enviosApi('register', {
      source: { doctype: props.doctype, name: props.name },
      carrier: manual.carrier,
      tracking_number: manual.tracking_number,
      request_id: newRequestId(),
    })
    if (answer?.result === 'refused') {
      manualError.value = answer.message
      return
    }
    if (answer?.row) emit('changed', answer.row)
    manualMode.value = false
    emit('update:open', false)
  } catch (error) {
    manualError.value = errorText(
      error,
      __('The number could not be saved.', null, 'Envios'),
    )
  } finally {
    savingManual.value = false
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) load()
    else compra.rest()
  },
  { immediate: true },
)
</script>
