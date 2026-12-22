<template>
  <!-- CFDI stamps: either prepaid 1-year packs (capability «stamp_packs»:
       balance, active lots, presets + custom quantity with live quote,
       wallet or card payment) or monthly packages (capability
       «stamp_packages»). When both capabilities are active, a segmented
       toggle switches between them. -->
  <BottomSheet
    :open="open"
    :title="title"
    :dismissible="!busy"
    @update:open="(value) => !value && $emit('close')"
  >
    <template v-if="showModeToggle" #header>
      <Segmented
        :model-value="mode"
        :options="modeOptions"
        :label="__('Stamp purchase mode', null, 'Cuenta')"
        data-testid="timbres-modo"
        @update:model-value="switchMode"
      />
    </template>
    <div class="space-y-4 pt-1 pb-2" data-testid="timbres-cambio">
      <!-- ── Prepaid 1-year stamp packs (capability «stamp_packs») ── -->
      <template v-if="mode === 'packs'">
        <div
          v-if="packLoading"
          class="space-y-3 py-1"
          role="status"
          data-testid="timbres-pack-cargando"
        >
          <span class="sr-only">{{
            __('Checking your stamps…', null, 'Cuenta')
          }}</span>
          <div class="h-5 w-44 animate-pulse rounded bg-surface-gray-2" />
          <div class="flex flex-wrap gap-2">
            <div
              class="h-9 w-16 animate-pulse rounded-full bg-surface-gray-2"
            />
            <div
              class="h-9 w-16 animate-pulse rounded-full bg-surface-gray-2"
            />
            <div
              class="h-9 w-16 animate-pulse rounded-full bg-surface-gray-2"
            />
            <div
              class="h-9 w-20 animate-pulse rounded-full bg-surface-gray-2"
            />
          </div>
          <div class="h-11 w-full animate-pulse rounded-6 bg-surface-gray-2" />
        </div>
        <template v-else-if="packAnswer">
          <div
            v-if="packBalance || packLots.length"
            class="space-y-2 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3"
            data-testid="timbres-saldo-box"
          >
            <p
              class="text-base font-semibold text-ink-gray-9"
              data-testid="timbres-saldo-disponible"
            >
              {{ packBalance }}
            </p>
            <ul
              v-if="packLots.length"
              class="divide-y divide-outline-gray-1"
              data-testid="timbres-lotes"
            >
              <li
                v-for="lot in packLots"
                :key="lot.name"
                class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5 text-sm"
              >
                <span class="num font-medium text-ink-gray-8">{{
                  lot.remainingLabel
                }}</span>
                <span v-if="lot.expiresLabel" class="text-ink-gray-6">{{
                  lot.expiresLabel
                }}</span>
              </li>
            </ul>
          </div>

          <div class="space-y-2">
            <p class="text-sm font-semibold text-ink-gray-7">
              {{ __('Choose a quantity', null, 'Cuenta') }}
            </p>
            <div
              class="flex flex-wrap gap-2"
              role="group"
              :aria-label="__('Quick stamp quantities', null, 'Cuenta')"
              data-testid="timbres-presets"
            >
              <button
                v-for="preset in catalog.presets"
                :key="preset"
                type="button"
                :aria-pressed="packQty === preset"
                :disabled="busy"
                :class="chipClass(packQty === preset)"
                :data-preset="preset"
                @click="pickPreset(preset)"
              >
                <span class="num">{{ stamps(preset) }}</span>
              </button>
            </div>
          </div>

          <label class="block space-y-1">
            <span class="block text-sm font-medium text-ink-gray-7">
              {{ __('How many stamps do you need?', null, 'Cuenta') }}
            </span>
            <input
              :value="packInput"
              type="number"
              inputmode="numeric"
              :min="catalog.minQty"
              :max="catalog.maxQty"
              step="1"
              :disabled="busy"
              class="num h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9 focus:border-outline-gray-4 focus:outline-none"
              data-testid="timbres-cantidad"
              @input="onPackInput($event.target.value)"
            />
            <span
              v-if="packInputError"
              role="alert"
              class="block text-sm text-ink-red-7"
              data-testid="timbres-cantidad-error"
            >
              {{ packInputError }}
            </span>
          </label>

          <div
            ref="outcome"
            class="space-y-3"
            data-testid="timbres-pack-resultado"
          >
            <div role="status" aria-live="polite" class="space-y-1">
              <p v-if="packQuoting" class="text-base text-ink-gray-6">
                {{ __('Working out the amount…', null, 'Cuenta') }}
              </p>
              <template v-else-if="packView">
                <div class="flex flex-wrap items-baseline gap-2">
                  <p
                    class="num title-face text-3xl font-semibold text-ink-gray-9"
                    data-testid="timbres-pack-total"
                  >
                    {{ packView.total }}
                  </p>
                  <StatusChip
                    v-if="packView.savings"
                    :label="packView.savings"
                    tone="success"
                    data-testid="timbres-pack-ahorro"
                  />
                </div>
                <p class="text-sm text-ink-gray-6">
                  {{ packView.totalNote }}
                </p>
                <p
                  v-if="packView.unitPrice"
                  class="num text-sm font-medium text-ink-gray-8"
                  data-testid="timbres-pack-unitario"
                >
                  {{ packView.unitPrice }}
                </p>
                <p
                  class="text-sm text-ink-gray-7"
                  data-testid="timbres-pack-vigencia"
                >
                  {{ packView.validity }}
                </p>
                <p
                  v-if="packView.message && !packView.total"
                  class="pt-1 text-sm text-ink-gray-8"
                >
                  {{ packView.message }}
                </p>
              </template>
            </div>

            <fieldset
              v-if="packView && !packQuoting"
              class="space-y-2"
              data-testid="timbres-pack-pago"
            >
              <legend class="pb-1 text-sm font-semibold text-ink-gray-7">
                {{ __('How to pay', null, 'Cuenta') }}
              </legend>
              <label
                v-if="packView.canPayWithWallet"
                class="press flex min-h-12 items-center gap-3 rounded-7 border px-3 py-2"
                :class="
                  packPaymentMethod === 'wallet'
                    ? 'border-outline-gray-4 bg-surface-gray-2'
                    : 'border-outline-gray-2'
                "
                data-payment="wallet"
              >
                <input
                  type="radio"
                  name="cuenta-timbres-pago"
                  value="wallet"
                  class="size-4 flex-none"
                  :checked="packPaymentMethod === 'wallet'"
                  :disabled="busy"
                  @change="packPaymentMethod = 'wallet'"
                />
                <span class="min-w-0 flex-1">
                  <span class="block text-base font-medium text-ink-gray-9">
                    {{ __('Pay with balance', null, 'Cuenta') }}
                  </span>
                  <span
                    v-if="packView.saldo"
                    class="num block text-sm text-ink-gray-6"
                  >
                    {{
                      __('Available balance: {0}', [packView.saldo], 'Cuenta')
                    }}
                  </span>
                </span>
              </label>
              <label
                class="press flex min-h-12 items-center gap-3 rounded-7 border px-3 py-2"
                :class="
                  packPaymentMethod === 'stripe'
                    ? 'border-outline-gray-4 bg-surface-gray-2'
                    : 'border-outline-gray-2'
                "
                data-payment="stripe"
              >
                <input
                  type="radio"
                  name="cuenta-timbres-pago"
                  value="stripe"
                  class="size-4 flex-none"
                  :checked="packPaymentMethod === 'stripe'"
                  :disabled="busy"
                  @change="packPaymentMethod = 'stripe'"
                />
                <span class="min-w-0 flex-1">
                  <span class="block text-base font-medium text-ink-gray-9">
                    {{ __('Pay with card', null, 'Cuenta') }}
                  </span>
                  <span class="block text-sm text-ink-gray-6">
                    {{
                      __(
                        'On the payment processor’s secure page',
                        null,
                        'Cuenta',
                      )
                    }}
                  </span>
                </span>
              </label>
            </fieldset>

            <div
              v-if="!packQuoting && packRefusal"
              role="alert"
              class="space-y-2"
              data-testid="timbres-negado"
            >
              <p class="text-base text-ink-gray-8">{{ packRefusal.text }}</p>
              <Button
                v-if="packRefusal.next"
                class="min-h-11"
                :label="packRefusal.next.label"
                @click="$emit('act', packRefusal.next.act)"
              />
            </div>
            <div
              v-if="!packQuoting && packFailure"
              role="alert"
              class="space-y-2"
            >
              <p class="text-sm text-ink-red-7">{{ packFailure }}</p>
              <Button
                v-if="!packQuote"
                class="min-h-11"
                :label="__('Try again', null, 'Cuenta')"
                @click="packAnswer ? askPack() : loadPacks()"
              />
            </div>
          </div>
        </template>
        <template v-if="!packAnswer && !packLoading">
          <div
            v-if="packRefusal"
            role="alert"
            class="space-y-2"
            data-testid="timbres-negado"
          >
            <p class="text-base text-ink-gray-8">{{ packRefusal.text }}</p>
            <Button
              v-if="packRefusal.next"
              class="min-h-11"
              :label="packRefusal.next.label"
              @click="$emit('act', packRefusal.next.act)"
            />
          </div>
          <div v-if="packFailure" role="alert" class="space-y-2">
            <p class="text-sm text-ink-red-7">{{ packFailure }}</p>
            <Button
              class="min-h-11"
              :label="__('Try again', null, 'Cuenta')"
              @click="loadPacks()"
            />
          </div>
        </template>
      </template>

      <!-- ── Monthly stamp packages (capability «stamp_packages») ── -->
      <template v-else>
        <p
          v-if="loading"
          class="text-base text-ink-gray-6"
          role="status"
          data-testid="timbres-cargando"
        >
          {{ __('Checking your stamps…', null, 'Cuenta') }}
        </p>
        <template v-else-if="answer">
          <p
            v-if="answer.state !== 'off' && answer.package_qty"
            class="text-base text-ink-gray-8"
            data-testid="timbres-uso"
          >
            {{
              __(
                '{0} of {1} stamps this month',
                [stamps(answer.used), stamps(answer.included)],
                'Cuenta',
              )
            }}
          </p>
          <fieldset class="space-y-2" data-testid="timbres-paquetes">
            <legend class="pb-1 text-sm font-semibold text-ink-gray-7">
              {{ __('Stamps a month', null, 'Cuenta') }}
            </legend>
            <!-- A package that cannot be chosen reads muted and dashed, with
                 Boat's reason below. Name, then the prices on their own line,
                 so every row reads the same at 305 px. -->
            <label
              v-for="row in rows"
              :key="row.qty"
              class="flex min-h-12 items-start gap-3 rounded-7 border px-3 py-2.5"
              :class="[
                row.qty === target
                  ? 'border-outline-gray-4 bg-surface-gray-2'
                  : 'border-outline-gray-2',
                selectable(row) ? 'press' : 'border-dashed',
              ]"
              :data-qty="row.qty"
              :aria-disabled="selectable(row) ? undefined : 'true'"
            >
              <input
                type="radio"
                name="cuenta-timbres-paquete"
                class="mt-1 size-4 flex-none"
                :value="row.qty"
                :checked="row.qty === target"
                :disabled="!selectable(row) || busy"
                @change="choose(row.qty)"
              />
              <span class="min-w-0 flex-1">
                <span
                  class="block text-base font-medium"
                  :class="
                    selectable(row) ? 'text-ink-gray-9' : 'text-ink-gray-5'
                  "
                  >{{ row.label }}</span
                >
                <span
                  v-if="row.price"
                  class="num block text-sm font-medium"
                  :class="
                    selectable(row) ? 'text-ink-gray-8' : 'text-ink-gray-5'
                  "
                  data-testid="timbres-precio"
                  >{{ row.price }}</span
                >
                <span
                  v-if="row.perStamp"
                  class="num block text-sm"
                  :class="
                    selectable(row) ? 'text-ink-gray-6' : 'text-ink-gray-5'
                  "
                  data-testid="timbres-por-timbre"
                  >{{ row.perStamp }}</span
                >
                <span
                  v-if="row.current"
                  class="block text-sm text-ink-gray-6"
                  data-testid="timbres-actual"
                  >{{ __('Your package', null, 'Cuenta') }}</span
                >
                <span
                  v-else-if="!row.available && row.note"
                  class="block text-sm text-ink-gray-8"
                  >{{ row.note }}</span
                >
              </span>
            </label>
          </fieldset>

          <!-- Boat's answer to the package chosen sits under the packages: the
               charge, a refusal, or a call that did not go through. -->
          <div ref="outcome" class="space-y-4" data-testid="timbres-resultado">
            <div role="status" aria-live="polite" class="space-y-1">
              <p v-if="quoting" class="text-base text-ink-gray-6">
                {{ __('Working out the amount…', null, 'Cuenta') }}
              </p>
              <template v-else-if="view && view.changed">
                <template v-if="view.amount">
                  <p
                    class="num title-face text-3xl font-semibold text-ink-gray-9"
                    data-testid="timbres-monto"
                  >
                    {{ view.amount }}
                  </p>
                  <p class="text-sm text-ink-gray-6">{{ view.per }}</p>
                </template>
                <p
                  v-else-if="view.nothingToday"
                  class="text-base font-medium text-ink-gray-9"
                >
                  {{ __('Nothing is charged today.', null, 'Cuenta') }}
                </p>
                <p
                  v-for="line in view.lines"
                  :key="line"
                  class="pt-1 text-base text-ink-gray-8"
                  data-testid="timbres-linea"
                >
                  {{ line }}
                </p>
                <p v-if="view.message" class="pt-1 text-base text-ink-gray-8">
                  {{ view.message }}
                </p>
              </template>
              <p
                v-else-if="view && view.message"
                class="text-base text-ink-gray-8"
              >
                {{ view.message }}
              </p>
            </div>
            <div
              v-if="!quoting && refusal"
              role="alert"
              class="space-y-2"
              data-testid="timbres-negado"
            >
              <p class="text-base text-ink-gray-8">{{ refusal.text }}</p>
              <Button
                v-if="refusal.next"
                class="min-h-11"
                :label="refusal.next.label"
                @click="$emit('act', refusal.next.act)"
              />
            </div>
            <div v-if="!quoting && failure" role="alert" class="space-y-2">
              <p class="text-sm text-ink-red-7">{{ failure }}</p>
              <!-- A lost read asks again; a lost confirm goes again with its key. -->
              <Button
                v-if="!quote"
                class="min-h-11"
                :label="__('Try again', null, 'Cuenta')"
                @click="answer ? ask() : load()"
              />
            </div>
          </div>

          <div v-if="terms.extra || terms.rules.length" class="space-y-2">
            <h3 class="text-sm font-semibold text-ink-gray-7">
              {{ __('How stamps are counted', null, 'Cuenta') }}
            </h3>
            <p
              v-if="terms.extra"
              class="text-sm text-ink-gray-8"
              data-testid="timbres-extra"
            >
              {{ terms.extra }}
            </p>
            <ul
              class="space-y-1 text-sm text-ink-gray-7"
              data-testid="timbres-reglas"
            >
              <li v-for="rule in terms.rules" :key="rule" class="flex gap-2">
                <span
                  class="lucide-check mt-0.5 size-4 flex-none text-ink-gray-5"
                  aria-hidden="true"
                />
                <span class="min-w-0">{{ rule }}</span>
              </li>
            </ul>
          </div>
          <p
            v-if="view && view.consent"
            class="text-sm text-ink-gray-7"
            data-testid="timbres-consentimiento"
          >
            {{ view.consent }}
          </p>
        </template>

        <!-- The packages could not be read: why, and «Volver a intentar». -->
        <template v-if="!answer && !loading">
          <div
            v-if="refusal"
            role="alert"
            class="space-y-2"
            data-testid="timbres-negado"
          >
            <p class="text-base text-ink-gray-8">{{ refusal.text }}</p>
            <Button
              v-if="refusal.next"
              class="min-h-11"
              :label="refusal.next.label"
              @click="$emit('act', refusal.next.act)"
            />
          </div>
          <div v-if="failure" role="alert" class="space-y-2">
            <p class="text-sm text-ink-red-7">{{ failure }}</p>
            <Button
              class="min-h-11"
              :label="__('Try again', null, 'Cuenta')"
              @click="load()"
            />
          </div>
        </template>
      </template>

      <p
        v-if="held"
        id="timbres-cambio-motivo"
        class="text-sm text-ink-gray-7"
        role="status"
      >
        {{ door.paymentActionReason.value }}
      </p>
    </div>
    <template #actions>
      <Button
        class="min-h-11 w-full"
        :label="__('Cancel', null, 'Cuenta')"
        @click="$emit('close')"
      />
      <Button
        variant="solid"
        class="min-h-11 w-full"
        :label="confirmLabel"
        :loading="busy"
        :disabled="!canConfirm"
        aria-describedby="timbres-cambio-motivo"
        data-testid="timbres-confirmar"
        @click="confirm"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Button } from 'frappe-ui'
import { BottomSheet, Segmented, StatusChip, chipClass } from '@/components/ui'
import { leaveTo } from '@/composables/leavePage'
import { scrollParent } from '@/utils/scrollWithin'
import { mutate, seam } from './api'
import {
  capable,
  clientKey,
  failureText,
  refusalView,
  seamOff,
} from './autoservicio'
import { checkoutUrl } from './pagos'
import {
  STAMPS_ADDON,
  hasStampPacks,
  hasStamps,
  ladderRows,
  packCatalog,
  packQuoteFor,
  quoteFor,
  stampPackLots,
  stampPackQuoteView,
  stamps,
  stampsAction,
  stampsQuoteView,
  stampsTerms,
  stampsTitle,
  startingPackage,
  validatePackQty,
} from './timbres'

const props = defineProps({
  /** The page's payment door (pagos.js createPagos). */
  door: { type: Object, required: true },
  open: { type: Boolean, default: false },
  /** The monthly package to open on (stamps a month), else the one held. */
  wanted: { type: Number, default: null },
  /** CFDI is being turned on: only a monthly package does it, so the prepaid packs are not offered. */
  turningOn: { type: Boolean, default: false },
  /** Optional starting mode ('packs' | 'monthly') when both capabilities are active. */
  initialMode: { type: String, default: '' },
  debounceMs: { type: Number, default: 300 },
  /** Redirect handler for hosted checkout URLs. */
  navigate: { type: Function, default: (url) => leaveTo(url) },
})
const emit = defineEmits(['close', 'done', 'act', 'off'])

const hasPacksCap = computed(
  () => !props.turningOn && capable(props.door.boot.value, 'stamp_packs'),
)
const hasMonthlyCap = computed(() =>
  capable(props.door.boot.value, 'stamp_packages'),
)
const hasMonthlyHeld = computed(() => {
  const sp = props.door.boot.value?.stamp_packages
  return Boolean(sp && sp.state !== 'off' && Number.isInteger(sp.package_qty))
})
const showModeToggle = computed(() => hasPacksCap.value && hasMonthlyCap.value)
const modeOptions = computed(() => [
  { value: 'packs', label: __('Prepaid (1 year)', null, 'Cuenta') },
  { value: 'monthly', label: __('Monthly plan', null, 'Cuenta') },
])
const mode = ref('monthly')

// ── Monthly stamp packages state ──
const answer = ref(null)
const loading = ref(false)
const target = ref(null)
const quote = ref(null)
const quoting = ref(false)
const busy = ref(false)
const refusal = ref(null)
const failure = ref('')
const outcome = ref(null)
let key = ''
let turn = 0
let wait = null

// ── Prepaid 1-year stamp packs state ──
const packAnswer = ref(null)
const packLoading = ref(false)
const packQty = ref(null)
const packInput = ref('')
const packInputError = ref('')
const packQuote = ref(null)
const packQuoting = ref(false)
const packPaymentMethod = ref('stripe')
const packRefusal = ref(null)
const packFailure = ref('')
let packKey = ''
let packTurn = 0
let packWait = null

const rows = computed(() => ladderRows(answer.value))
const terms = computed(() => stampsTerms(answer.value))
const catalog = computed(() => packCatalog(packAnswer.value))
const packLots = computed(() => stampPackLots(packAnswer.value?.packs))
const packBalance = computed(() => {
  const n = Number(packAnswer.value?.available_stamps)
  if (!Number.isFinite(n)) return ''
  return __(
    '{0} stamps available',
    [stamps(Math.max(0, Math.floor(n)))],
    'Cuenta',
  )
})
const packView = computed(() =>
  packQuoteFor(packQuote.value, packQty.value)
    ? stampPackQuoteView(packQuote.value)
    : null,
)

const title = computed(() => {
  if (mode.value === 'packs') return __('Buy stamps', null, 'Cuenta')
  return answer.value ? stampsTitle(answer.value) : __('CFDI', null, 'Cuenta')
})
const view = computed(() => stampsQuoteView(quote.value))
// Boat's quote for this very package: one still answering an earlier tap
// never confirms the one on screen.
const action = computed(() =>
  quoteFor(quote.value, target.value) ? stampsAction(quote.value) : null,
)
const held = computed(() => props.door.paymentActionsBlocked() && !busy.value)

const canConfirmMonthly = computed(
  () =>
    Boolean(view.value?.changed) &&
    Boolean(action.value) &&
    !quoting.value &&
    !busy.value &&
    !refusal.value &&
    !props.door.paymentActionsBlocked(),
)
const canConfirmPack = computed(
  () =>
    Boolean(packView.value) &&
    !packInputError.value &&
    !packQuoting.value &&
    !packLoading.value &&
    !busy.value &&
    !packRefusal.value &&
    !props.door.paymentActionsBlocked(),
)
const canConfirm = computed(() =>
  mode.value === 'packs' ? canConfirmPack.value : canConfirmMonthly.value,
)

const confirmLabel = computed(() => {
  if (mode.value === 'packs') {
    if (packView.value && !packQuoting.value) {
      return packPaymentMethod.value === 'wallet' &&
        packView.value.canPayWithWallet
        ? __('Pay {0} with balance', [packView.value.total], 'Cuenta')
        : __('Pay {0} with card', [packView.value.total], 'Cuenta')
    }
    return packPaymentMethod.value === 'wallet'
      ? __('Pay with balance', null, 'Cuenta')
      : __('Pay with card', null, 'Cuenta')
  }
  if (action.value) return action.value.label
  if (loading.value || quoting.value || busy.value)
    return __('Confirm', null, 'Cuenta')
  if (answer.value && target.value === null)
    return __('Choose a package', null, 'Cuenta')
  if (refusal.value || (view.value && !view.value.changed))
    return __('Choose another package', null, 'Cuenta')
  return __('Confirm', null, 'Cuenta')
})

// The one held stays choosable (to cancel a scheduled change or resume it).
const selectable = (row) => row.available || row.current

const OUTCOME_LINES_PX = 140
async function showOutcome({ alert = false } = {}) {
  await nextTick()
  const el = alert
    ? outcome.value?.querySelector('[role="alert"]')
    : outcome.value
  const box = el ? scrollParent(el) : null
  if (!box) return
  const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top
  const height = el.offsetHeight || 0
  const bottom = top + (alert ? height : Math.min(height, OUTCOME_LINES_PX))
  if (top >= 0 && bottom <= box.clientHeight) return
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  box.scrollTo({
    top: Math.max(0, box.scrollTop + bottom - box.clientHeight + 16),
    behavior: still ? 'auto' : 'smooth',
  })
}

function defaultMode() {
  if (props.initialMode === 'packs' && hasPacksCap.value) return 'packs'
  if (props.initialMode === 'monthly' && hasMonthlyCap.value) return 'monthly'
  if (hasPacksCap.value && (!hasMonthlyCap.value || !hasMonthlyHeld.value))
    return 'packs'
  return 'monthly'
}

function switchMode(next) {
  if (busy.value || next === mode.value) return
  mode.value = next
  if (next === 'packs' && !packAnswer.value && !packLoading.value) loadPacks()
  if (next === 'monthly' && !answer.value && !loading.value) load()
}

// ── Monthly package reads ──
async function load() {
  const mine = ++turn
  loading.value = true
  refusal.value = null
  failure.value = ''
  quote.value = null
  let out
  try {
    out = await seam('stamp_package_quote', {})
  } catch (error) {
    if (mine !== turn) return
    loading.value = false
    failure.value = failureText(error)
    return
  }
  if (mine !== turn) return
  loading.value = false
  if (hasStamps(out)) {
    answer.value = out
    target.value = startingPackage(out, props.wanted)
    if (target.value !== null) ask()
  } else if (seamOff(out)) emit('off')
  else
    refusal.value = refusalView(
      out,
      __('We could not read your stamps.', null, 'Cuenta'),
    )
}

async function ask({ reveal = false } = {}) {
  const mine = ++turn
  quoting.value = true
  refusal.value = null
  failure.value = ''
  try {
    const out = await seam('stamp_package_quote', {
      package_qty: target.value,
    })
    if (mine !== turn) return
    key = clientKey()
    quote.value = out?.ok === true ? out : null
    refusal.value = refusalView(out)
  } catch (error) {
    if (mine !== turn) return
    quote.value = null
    failure.value = failureText(error)
  } finally {
    if (mine === turn) quoting.value = false
  }
  if (reveal && mine === turn) showOutcome()
}

function choose(qty) {
  if (busy.value || qty === target.value) return
  target.value = qty
  clearTimeout(wait)
  turn++
  quoting.value = true
  wait = setTimeout(() => ask({ reveal: true }), props.debounceMs)
}

// ── Prepaid pack reads ──
function syncPackPaymentMethod(out) {
  if (out?.can_pay_with_wallet === true) {
    if (
      packPaymentMethod.value !== 'stripe' &&
      packPaymentMethod.value !== 'wallet'
    )
      packPaymentMethod.value = 'wallet'
  } else {
    packPaymentMethod.value = 'stripe'
  }
}

async function loadPacks() {
  const mine = ++packTurn
  packLoading.value = true
  packRefusal.value = null
  packFailure.value = ''
  packQuote.value = null
  packInputError.value = ''
  let out
  try {
    out = await seam('stamp_pack_quote', {})
  } catch (error) {
    if (mine !== packTurn) return
    packLoading.value = false
    packFailure.value = failureText(error)
    return
  }
  if (mine !== packTurn) return
  packLoading.value = false
  if (hasStampPacks(out)) {
    packAnswer.value = out
    const cat = packCatalog(out)
    const initialQty =
      Number.isInteger(out.qty) &&
      out.qty >= cat.minQty &&
      out.qty <= cat.maxQty
        ? out.qty
        : cat.presets[0]
    packQty.value = initialQty
    packInput.value = String(initialQty)
    packPaymentMethod.value =
      out.can_pay_with_wallet === true ? 'wallet' : 'stripe'
    if (packQuoteFor(out, initialQty)) {
      packQuote.value = out
      packKey = clientKey()
    } else {
      askPack()
    }
  } else if (seamOff(out)) {
    if (hasMonthlyCap.value) {
      mode.value = 'monthly'
      load()
    } else emit('off')
  } else {
    packRefusal.value = refusalView(
      out,
      __('We could not read your stamps.', null, 'Cuenta'),
    )
  }
}

async function askPack({ reveal = false } = {}) {
  const mine = ++packTurn
  packQuoting.value = true
  packRefusal.value = null
  packFailure.value = ''
  try {
    const out = await seam('stamp_pack_quote', { qty: packQty.value })
    if (mine !== packTurn) return
    packKey = clientKey()
    if (out?.ok === true) {
      packQuote.value = out
      if (typeof out.available_stamps === 'number') {
        packAnswer.value = {
          ...packAnswer.value,
          available_stamps: out.available_stamps,
          packs: Array.isArray(out.packs) ? out.packs : packAnswer.value?.packs,
        }
      }
      syncPackPaymentMethod(out)
    } else {
      packQuote.value = null
      packRefusal.value = refusalView(out)
    }
  } catch (error) {
    if (mine !== packTurn) return
    packQuote.value = null
    packFailure.value = failureText(error)
  } finally {
    if (mine === packTurn) packQuoting.value = false
  }
  if (reveal && mine === packTurn) showOutcome()
}

function schedulePackQuote(qty) {
  packQty.value = qty
  clearTimeout(packWait)
  packTurn++
  packQuoting.value = true
  packWait = setTimeout(() => askPack({ reveal: true }), props.debounceMs)
}

function pickPreset(qty) {
  if (busy.value) return
  packInput.value = String(qty)
  packInputError.value = ''
  if (qty === packQty.value && packQuoteFor(packQuote.value, qty)) return
  schedulePackQuote(qty)
}

function onPackInput(raw) {
  packInput.value = raw
  const check = validatePackQty(raw, catalog.value)
  if (!check.ok) {
    packInputError.value = check.error
    clearTimeout(packWait)
    packTurn++
    packQuoting.value = false
    packQuote.value = null
    return
  }
  packInputError.value = ''
  if (check.qty === packQty.value && packQuoteFor(packQuote.value, check.qty))
    return
  schedulePackQuote(check.qty)
}

watch(
  () => props.open,
  (open) => {
    if (!open) return
    answer.value = null
    packAnswer.value = null
    packQuote.value = null
    packRefusal.value = null
    packFailure.value = ''
    mode.value = defaultMode()
    if (mode.value === 'packs') loadPacks()
    else load()
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  clearTimeout(wait)
  clearTimeout(packWait)
})

async function confirmPack() {
  if (!canConfirmPack.value) return
  busy.value = true
  packFailure.value = ''
  packRefusal.value = null
  const method =
    packPaymentMethod.value === 'wallet' && packView.value?.canPayWithWallet
      ? 'wallet'
      : 'stripe'
  try {
    const out = await mutate('stamp_pack_buy', {
      qty: packQty.value,
      payment_method: method,
      idempotency_key: packKey,
    })
    if (out?.ok === false) {
      packRefusal.value = refusalView(out)
    } else if (out?.checkout_url) {
      const url = checkoutUrl(out.checkout_url)
      if (url) props.navigate(url)
      else
        packFailure.value = __(
          'We could not open the payment page. Try again.',
          null,
          'Cuenta',
        )
    } else {
      emit(
        'done',
        out,
        __('You bought {0} stamps', [stamps(packQty.value)], 'Cuenta'),
      )
    }
  } catch (error) {
    // Keep packKey on network retry so Boat answers the first purchase once.
    packFailure.value = failureText(error)
  } finally {
    busy.value = false
  }
  if (packRefusal.value || packFailure.value) showOutcome({ alert: true })
}

async function confirm() {
  if (mode.value === 'packs') return confirmPack()
  if (!canConfirmMonthly.value) return
  busy.value = true
  failure.value = ''
  try {
    const out = await mutate('toggle_addon', {
      service_key: STAMPS_ADDON,
      action: 'activate',
      package_qty: target.value,
      idempotency_key: key,
    })
    if (out?.ok === false) refusal.value = refusalView(out)
    else emit('done', out, action.value?.done || '')
  } catch (error) {
    failure.value = failureText(error)
  } finally {
    busy.value = false
  }
  if (refusal.value || failure.value) showOutcome({ alert: true })
}
</script>
