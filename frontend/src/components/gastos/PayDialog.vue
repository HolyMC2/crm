<template>
  <!-- A bottom sheet on a phone (the list's «$» and the bill's «Pagar»), a
       dialog on wider screens. -->
  <PowerSheet v-model="open" kind="pay" :title="__('Pay {0}', [party || name])">
    <div class="space-y-4">
      <!-- first, so a sheet that comes back refused shows why at once -->
      <div v-if="problem" class="space-y-2">
        <p role="alert" class="text-sm text-ink-red-7">
          {{ problem.detail }}
        </p>
        <!-- Offline asks again with «Comprobar resultado»; a conflict reads
             the bill again. Any other refusal has a person to ask. -->
        <Button
          v-if="!['offline', 'conflict'].includes(problem.kind)"
          :label="__('Ask for a review')"
          @click="askReview"
        />
      </div>
      <p v-if="loading" role="status" class="text-sm text-ink-gray-6">
        {{ __('Loading accounts…') }}
      </p>
      <template v-else-if="options">
        <div
          v-if="options.refusal"
          role="alert"
          class="space-y-2 rounded-6 bg-surface-amber-1 p-3 text-sm"
        >
          <p>{{ options.refusal.reason }}</p>
          <Button
            v-if="options.refusal.fallback === 'release'"
            :label="__('Release hold')"
            @click="handOff('release')"
          />
          <Button
            v-else
            :label="__('Ask for a review')"
            @click="handOff('review')"
          />
        </div>
        <div
          v-else-if="options.needs_setup"
          role="alert"
          class="space-y-2 rounded-6 bg-surface-amber-1 p-3 text-sm"
        >
          <p>
            {{
              __(
                'This company has no bank or cash account to pay from yet. Ask for it to be set up; this bill stays here.',
              )
            }}
          </p>
          <p v-if="options.other_currency?.length">
            {{ otherCurrencyText }}
          </p>
          <Button :label="__('Ask for setup')" @click="askSetup" />
        </div>
        <template v-else>
          <PagoEnBorrador
            :drafts="options.drafts || []"
            :invoices="[name]"
            kind="Pay"
          />
          <p class="text-sm text-ink-gray-7">
            {{
              __('Owed: {0}', [
                money(options.outstanding_amount, options.currency),
              ])
            }}
          </p>
          <!-- A bank line for this amount pays it and links in one tap. -->
          <section
            v-if="options.movimientos?.length"
            :aria-label="__('Bank movements')"
            data-pay-movements
          >
            <h3 class="pb-1 text-base font-semibold text-ink-gray-9">
              {{ __('Bank movements') }}
            </h3>
            <ul class="divide-y divide-outline-gray-1">
              <li
                v-for="move in options.movimientos"
                :key="move.name"
                class="flex min-h-14 items-center gap-3 py-2"
              >
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="text-base tabular-nums text-ink-gray-9">{{
                    money(move.amount, options.currency)
                  }}</span>
                  <span class="break-words text-sm text-ink-gray-6">{{
                    [move.date, move.account_label, move.description]
                      .filter(Boolean)
                      .join(' · ')
                  }}</span>
                </span>
                <Button
                  :label="__('Pay with it')"
                  :disabled="saving"
                  @click="payWithMovement(move)"
                />
              </li>
            </ul>
          </section>
          <!-- The supplier's unapplied debits: an advance, a journal entry, a debit note. -->
          <section
            v-if="options.a_favor?.length"
            :aria-label="__('In our favour')"
            data-pay-credits
          >
            <h3 class="pb-1 text-base font-semibold text-ink-gray-9">
              {{ __('In our favour') }}
            </h3>
            <ul class="divide-y divide-outline-gray-1">
              <li
                v-for="credit in options.a_favor"
                :key="credit.name"
                class="flex min-h-14 items-center gap-3 py-2"
              >
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="text-base tabular-nums text-ink-gray-9">{{
                    money(credit.amount, options.currency)
                  }}</span>
                  <span class="text-sm text-ink-gray-6">{{
                    [credit.label, credit.name, credit.date]
                      .filter(Boolean)
                      .join(' · ')
                  }}</span>
                </span>
                <Button
                  :label="__('Apply')"
                  :disabled="saving"
                  @click="applyCredit(credit)"
                />
              </li>
            </ul>
          </section>
          <p
            v-if="options.fixed_by && account"
            class="rounded-6 bg-surface-gray-2 p-3 text-sm text-ink-gray-8"
          >
            {{
              __(
                'This bill is set to be paid by {0}, so it is paid from {1}.',
                [options.fixed_by, account.label],
              )
            }}
          </p>
          <FormControl
            v-model="form.account"
            type="select"
            :disabled="Boolean(options.fixed_by)"
            :label="__('Pay from')"
            :options="[
              { label: __('Choose an account'), value: '' },
              ...options.accounts.map((a) => ({
                label: `${a.label} · ${accountKind(a)}`,
                value: a.account,
              })),
            ]"
          />
          <p
            v-if="options.other_currency?.length"
            class="text-xs text-ink-gray-6"
          >
            {{ otherCurrencyText }}
          </p>
          <FormControl
            v-model="form.amount"
            type="number"
            :label="__('Amount ({0})', [options.currency])"
            :min="0"
            :step="0.01"
          />
          <!-- Within a peso of the balance: the payer decides whether the rest closes. -->
          <label
            v-if="nearBalance"
            class="flex min-h-11 items-center gap-3 text-base text-ink-gray-8"
            data-pay-round-off
          >
            <input
              v-model="form.round_off"
              type="checkbox"
              class="size-5 rounded-4"
            />
            {{
              __('Close the difference of {0} by rounding', [
                money(nearBalance, options.currency),
              ])
            }}
          </label>
          <template v-if="needsRate(account, options)">
            <FormControl
              v-model="form.exchange_rate"
              type="number"
              :label="
                __('Exchange rate ({0} to {1})', [
                  options.exchange_rate.from,
                  options.exchange_rate.to,
                ])
              "
              :min="0"
              :step="0.0001"
            />
            <p
              v-if="options.exchange_rate.missing"
              role="alert"
              class="text-sm text-ink-amber-9"
            >
              {{ options.exchange_rate.missing }}
              <a
                v-if="boot?.capabilities?.desk"
                class="text-ink-blue-link underline"
                :href="options.exchange_rate.desk"
                target="_blank"
                rel="noopener"
                >{{ __('Open exchange rates') }}</a
              >
              {{ __('You can also type the rate your bank used.') }}
            </p>
            <p v-else class="text-xs text-ink-gray-6">
              {{
                __(
                  'Rate on file for {0}: {1}. Change it if your bank used another.',
                  [options.exchange_rate.date, options.exchange_rate.rate],
                )
              }}
            </p>
            <p v-if="bank" class="text-sm text-ink-gray-8">
              {{
                __('{0} leaves the account.', [
                  money(bank.amount, bank.currency),
                ])
              }}
            </p>
          </template>
          <FormControl
            v-model="form.reference_no"
            type="text"
            :label="
              needsReference(account)
                ? __('Transfer or check number')
                : __('Reference (optional)')
            "
          />
          <PaymentDates
            v-model:reference-date="form.reference_date"
            v-model:posting-date="form.posting_date"
            v-model:mode="form.mode_of_payment"
            :options="options"
            :account="form.account"
            :fixed="options.fixed_by || ''"
          />
          <!-- Cash counted out of a safe of the register, handed to the supplier. -->
          <section
            v-if="options.safes?.length"
            :aria-label="__('From the safe')"
            data-pay-safes
          >
            <h3 class="pb-1 text-base font-semibold text-ink-gray-9">
              {{ __('From the safe') }}
            </h3>
            <ul class="divide-y divide-outline-gray-1">
              <li
                v-for="safe in options.safes"
                :key="safe.safe"
                class="flex min-h-14 items-center gap-3 py-2"
              >
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="break-words text-base text-ink-gray-9">{{
                    safe.label
                  }}</span>
                  <span class="text-sm text-ink-gray-6">{{
                    __('{0} loose in the safe', [
                      money(safe.loose, safe.currency),
                    ])
                  }}</span>
                </span>
                <Button
                  :label="
                    __('Pay {0} from it', [
                      money(form.amount, options.currency),
                    ])
                  "
                  :disabled="saving || !(Number(form.amount) > 0)"
                  @click="payFromSafe(safe)"
                />
              </li>
            </ul>
          </section>
          <p
            v-if="tried && missing.length"
            role="alert"
            class="text-sm text-ink-red-7"
          >
            {{ __('Missing: {0}', [missingText]) }}
          </p>
          <p
            v-if="Number(form.amount) > Number(options.outstanding_amount)"
            class="text-sm text-ink-amber-9"
          >
            {{ __('That is more than what is owed on this bill.') }}
          </p>
        </template>
      </template>
      <!-- Paid outside Muelle: the receipt becomes a draft payment to review. -->
      <button
        v-if="canCaptureReceipt && !loading"
        type="button"
        class="min-h-11 text-left text-sm text-ink-blue-link underline sm:min-h-0"
        data-capture-receipt
        @click="captureReceipt"
      >
        {{ __('Already paid by transfer? Upload the receipt') }}
      </button>
      <p v-if="resumed" role="status" class="text-sm text-ink-gray-7">
        {{
          __(
            'A payment of this bill was sent and we did not hear back. Check result asks about that same payment; it never pays twice.',
          )
        }}
      </p>
    </div>
    <template #actions>
      <Button
        class="min-h-11 sm:min-h-8"
        :label="__('Cancel', null, 'Gastos')"
        @click="open = false"
      />
      <Button
        v-if="options && !options.needs_setup && !options.refusal"
        variant="solid"
        class="min-h-11 sm:min-h-8"
        :disabled="saving"
        :label="
          saving
            ? __('Paying…')
            : resumed
              ? __('Check result')
              : __('Pay', null, 'Gastos')
        "
        @click="pay"
      />
    </template>
  </PowerSheet>
  <CapturarDocumentoButton
    v-model:open="captureOpen"
    :trigger="false"
    :label="__('Capture receipt')"
    :targets="['Payment Entry']"
    :invoice="name"
  />
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Button, FormControl } from 'frappe-ui'
import CapturarDocumentoButton from '@/components/captura/CapturarDocumentoButton.vue'
import PowerSheet from '@/components/power/PowerSheet.vue'
import PaymentDates from '@/components/gastos/PaymentDates.vue'
import PagoEnBorrador from '@/components/pagos/PagoEnBorrador.vue'
import { allowedTargets, capturaBoot } from '@/composables/useCaptura'
import {
  answerElsewhere,
  bankSide,
  cachedPayOptions,
  gastosApi,
  gastosBoot as boot,
  keptPayment,
  loadPayOptions,
  money,
  needsRate,
  needsReference,
  owedAfter,
  paying,
  payMissing,
  pendingPayment,
  problemOf,
  roundingGap,
  sendPayment,
  sendSettle,
} from '@/composables/useGastos'
import { accountKind, facturaApi } from '@/composables/useFacturaCompra'

// «Pagar»: ERPNext maps the payment from the bill on the server; this form
// only picks the account, amount, the bank reference, the books date and the
// mode of payment. It closes at the tap: `paying` hands the page the answer
// to come (the page shows the bill «Pagando…» and reopens it as typed on a
// refusal); `paid` or `failed` follow with the answer itself.
const props = defineProps({
  name: { type: String, required: true },
  party: { type: String, default: '' },
  // The answer carries the bill as it now stands (the bill page paints from it).
  withBill: { type: Boolean, default: false },
  // The bill's `modified`: options read for an older version are read again.
  version: { type: String, default: '' },
  // The page follows `paying` (shows the bill saving, says the answer, also
  // once it has left); any other page hears `paid` or `failed`.
  follows: { type: Boolean, default: false },
})
const emit = defineEmits([
  'paying',
  'paid',
  'failed',
  'setup',
  'release',
  'review',
])
const open = defineModel({ type: Boolean, default: false })
const router = useRouter()
// A page that does not follow `paying` and has gone: a toast says the answer.
let gone = false
onBeforeUnmount(() => (gone = true))
const options = ref(null)
const loading = ref(false)
const tried = ref(false)
const problem = ref(null)
const resumed = ref(false)
const form = reactive({
  account: '',
  amount: '',
  reference_no: '',
  reference_date: '',
  posting_date: '',
  mode_of_payment: '',
  exchange_rate: '',
  round_off: false,
})

const account = computed(() =>
  options.value?.accounts?.find((a) => a.account === form.account),
)
// This bill's payment is still saving: a second one waits for its answer.
const saving = computed(() => paying.has(props.name))
const bank = computed(() => bankSide(form, options.value))
const nearBalance = computed(() => roundingGap(form.amount, options.value))
const otherCurrencyText = computed(() =>
  __(
    'Accounts in another currency ({0}) cannot pay this bill here yet; use one in {1}.',
    [
      options.value.other_currency
        .map((a) => `${a.label} · ${a.currency}`)
        .join(', '),
      [
        ...new Set([options.value.currency, options.value.company_currency]),
      ].join(' / '),
    ],
  ),
)
const missing = computed(() => payMissing(form, options.value))
const LABELS = {
  account: 'account',
  amount: 'amount',
  reference_no: 'transfer or check number',
  reference_date: 'date on the bank or receipt',
  posting_date: 'posting date',
  exchange_rate: 'exchange rate',
}
const missingText = computed(() =>
  missing.value.map((key) => __(LABELS[key])).join(', '),
)

// One tap sends one payment; a second tap while the sheet leaves sends nothing.
let sent = false

// The options were read with the bill (or its focused row): the form fills
// in the frame it opens; without them it reads them now.
function fill(found, kept, pending) {
  options.value = found
  const preferred =
    found.accounts.find((a) => a.is_default) || found.accounts[0]
  // A refused payment keeps what the worker typed for the next try.
  Object.assign(
    form,
    { posting_date: found.today, mode_of_payment: '' },
    pending?.data ||
      kept?.form || {
        account: preferred?.account || '',
        amount: found.outstanding_amount,
        reference_no: '',
        reference_date: found.today,
        exchange_rate: found.exchange_rate?.rate || '',
        round_off: false,
      },
  )
}
watch(open, async (value) => {
  if (!value) return
  const name = props.name
  const kept = keptPayment(name)
  problem.value = kept?.problem || null
  tried.value = false
  sent = false
  const pending = pendingPayment(name)
  resumed.value = Boolean(pending)
  const cached = cachedPayOptions(name, props.version)
  if (cached) return fill(cached, kept, pending)
  loading.value = true
  try {
    const found = await loadPayOptions(name, props.version)
    if (open.value && props.name === name) fill(found, kept, pending)
  } catch (error) {
    problem.value = problemOf(error)
  } finally {
    loading.value = false
  }
})

function shown(amount) {
  return {
    amount: Number(amount),
    currency: options.value?.currency || '',
    after: owedAfter(options.value?.outstanding_amount, amount),
  }
}
function pay() {
  tried.value = true
  if (sent || saving.value) return
  if (!resumed.value && missing.value.length) return
  sent = true
  const outcome = sendPayment(gastosApi, props.name, form, {
    owed: options.value?.outstanding_amount,
    currency: options.value?.currency,
    extra: props.withBill ? { with_bill: 1 } : {},
  })
  open.value = false
  answered(outcome)
}
function answered(outcome) {
  emit('paying', outcome)
  const who = props.party || props.name
  outcome.then((answer) => {
    if (gone && !props.follows)
      return answerElsewhere(answer, {
        who,
        open: (bill) =>
          router.push({
            name: 'GastoFactura',
            params: { name: bill },
            query: { accion: 'pagar' },
          }),
      })
    if (answer.status === 'done') return emit('paid', answer.result)
    // Opened again on this bill while it saved: the reason shows here.
    if (open.value && props.name === answer.bill) showKept(answer.bill)
    emit('failed', answer.problem)
  })
}
// What a tap that was not paid kept for this bill: why, and what was typed.
function showKept(bill) {
  const kept = keptPayment(bill)
  if (!kept) return
  problem.value = kept.problem
  if (kept.form) Object.assign(form, kept.form)
  resumed.value = Boolean(pendingPayment(bill))
}
// The other ways to settle it, each one request id per tap (a retry after a
// lost answer asks about the same one).
function settle(key, run, shape, kind = 'pay', amount = form.amount) {
  if (sent || saving.value) return
  sent = true
  const outcome = sendSettle(props.name, key, run, {
    kind,
    ...shown(amount),
  }).then((answer) =>
    answer.status === 'done'
      ? { ...answer, result: shape(answer.result) }
      : answer,
  )
  open.value = false
  answered(outcome)
}
function payWithMovement(move) {
  return settle(
    move.name,
    (rid) =>
      gastosApi('pay', {
        request_id: rid,
        name: props.name,
        movement: move.name,
        ...(props.withBill ? { with_bill: 1 } : {}),
      }),
    (result) => result,
    'pay',
    move.amount,
  )
}
function applyCredit(credit) {
  return settle(
    credit.name,
    (rid) =>
      facturaApi('apply_credit', {
        request_id: rid,
        name: props.name,
        doctype: credit.doctype,
        voucher: credit.name,
      }),
    (result) => ({
      ...result,
      payment_entry: credit.name,
      credit: { doctype: credit.doctype, voucher: credit.name },
      can_cancel: true,
    }),
    'credit',
    credit.amount,
  )
}
function payFromSafe(safe) {
  const amount = Number(form.amount)
  return settle(
    safe.safe,
    (rid) =>
      facturaApi('pay_from_safe', {
        request_id: rid,
        name: props.name,
        safe: safe.safe,
        amount,
      }),
    // The safe keeps its own count of it: undone there, in Efectivo.
    (result) => ({
      ...result,
      payment_entry: result.journal_entry,
      can_cancel: false,
    }),
    'pay',
    amount,
  )
}
// The capture sheet lives outside this one: close «Pagar», then open it.
const captureOpen = ref(false)
const canCaptureReceipt = computed(
  () =>
    Boolean(props.name) &&
    allowedTargets(capturaBoot.value, ['Payment Entry']).length > 0,
)
async function captureReceipt() {
  open.value = false
  await nextTick()
  captureOpen.value = true
}
function handOff(next) {
  open.value = false
  emit(next, options.value.refusal.reason)
}
function askSetup() {
  open.value = false
  emit('setup')
}
function askReview() {
  open.value = false
  emit('review', problem.value.detail)
}
</script>
