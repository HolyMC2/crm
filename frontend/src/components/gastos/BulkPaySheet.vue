<template>
  <!-- «Pagar» several bills: each one by its own payment (the same «Pagar» as
       one bill, re-checked by the server), from one account. It closes at the
       tap; the rows flip as each answers, and it comes back with one result per
       bill only when one was not paid. Bills of one supplier take any amount,
       oldest first or by hand, and may be left as one payment in draft for a
       person to confirm. -->
  <PowerSheet
    :model-value="modelValue"
    kind="bulk-pay"
    size="lg"
    :title="title"
    @update:model-value="close"
  >
    <PowerResults
      v-if="results.length"
      :results="resultRows"
      :done-label="__('Paid', null, 'Gastos')"
      @open="(entry) => $emit('open', entry.row)"
      @retry="run"
    />
    <template v-else>
      <div
        v-if="plan.mixed"
        role="alert"
        class="space-y-2 rounded-6 bg-surface-amber-1 p-3 text-sm"
        data-bulk-mixed
      >
        <p>
          {{
            __(
              'These bills are of different companies or currencies. Pay them one group at a time:',
            )
          }}
        </p>
        <div class="flex flex-wrap gap-2">
          <Button
            v-for="group in plan.groups"
            :key="group.key"
            class="min-h-11 sm:min-h-8"
            :label="
              __('Keep {0} · {1} ({2})', [
                group.company,
                group.currency,
                group.rows.length,
              ])
            "
            @click="$emit('narrow', group.rows)"
          />
        </div>
      </div>
      <template v-else-if="plan.payable.length">
        <PagoEnBorrador
          :drafts="options?.drafts || []"
          :invoices="plan.payable.map((row) => row.name)"
          kind="Pay"
        />
        <div v-if="supplier" class="flex items-center gap-2">
          <Field
            v-model="split.amount"
            class="min-w-0 flex-1"
            type="money"
            :currency="plan.currency"
            :label="__('You pay', null, 'Planeación')"
            data-bulk-amount
            @update:model-value="split.touched = true"
          />
          <button
            type="button"
            :class="chipClass(false)"
            data-bulk-all
            @click="fillAll"
          >
            {{ __('All of it', null, 'Planeación') }}
          </button>
        </div>
        <p v-else class="text-base text-ink-gray-8">
          {{
            plan.payable.length === 1
              ? __('1 bill · {0} in total', [money(plan.total, plan.currency)])
              : __('{0} bills · {1} in total', [
                  plan.payable.length,
                  money(plan.total, plan.currency),
                ])
          }}
        </p>
        <RepartoLista
          v-if="supplier"
          v-model:chosen="split.chosen"
          v-model:typed="split.typed"
          :rows="billRows"
          :split="shares"
          :currency="plan.currency"
          :label="__('Bills this payment settles')"
          @update:chosen="split.touched || fillAll()"
        />
        <ul
          v-else
          class="max-h-48 divide-y divide-outline-gray-1 overflow-y-auto text-sm"
        >
          <li
            v-for="row in plan.payable"
            :key="row.name"
            class="flex justify-between gap-2 py-1.5"
          >
            <span class="min-w-0 truncate"
              >{{ row.party || row.name }} · {{ row.bill_no || row.name }}</span
            >
            <span class="shrink-0 tabular-nums">{{
              money(row.outstanding_amount, row.owed_currency || row.currency)
            }}</span>
          </li>
        </ul>
        <p v-if="loading" role="status" class="text-sm text-ink-gray-6">
          {{ __('Loading accounts…') }}
        </p>
        <div
          v-else-if="!accounts.length"
          role="alert"
          class="space-y-2 rounded-6 bg-surface-amber-1 p-3 text-sm"
        >
          <p>{{ noAccount }}</p>
        </div>
        <template v-else>
          <Field
            v-model="form.account"
            type="select"
            :label="__('Pay from')"
            :placeholder="__('Choose an account')"
            :options="
              accounts.map((a) => ({
                label: `${a.label} · ${a.type === 'Bank' ? __('Bank') : __('Cash', null, 'Gastos')}`,
                value: a.account,
              }))
            "
          />
          <Field
            v-model="form.reference_no"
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
          />
        </template>
      </template>
      <p
        v-if="plan.skipped.length"
        class="text-sm text-ink-gray-6"
        data-bulk-skipped
      >
        {{
          __('Left out: {0}', [
            plan.skipped
              .map((s) => `${s.row.bill_no || s.row.name} (${s.reason})`)
              .join('; '),
          ])
        }}
      </p>
      <p
        v-if="tried && missing.length"
        role="alert"
        class="text-sm text-ink-red-7"
      >
        {{ __('Missing: {0}', [missingText]) }}
      </p>
      <p
        v-if="shownSplitProblem"
        role="status"
        class="rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-gray-8"
        data-bulk-split
      >
        {{ shownSplitProblem }}
      </p>
      <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
        {{ problem }}
      </p>
    </template>
    <template #actions>
      <Button
        class="min-h-11 sm:min-h-8"
        :label="
          results.length
            ? __('Close', null, 'Gastos')
            : __('Cancel', null, 'Gastos')
        "
        @click="close(false)"
      />
      <Button
        v-if="!results.length && canRun && supplier && options?.can_draft"
        class="min-h-11 sm:min-h-8"
        :variant="mayPay ? 'subtle' : 'solid'"
        :label="__('Leave in draft', null, 'Gastos')"
        :loading="drafting"
        :disabled="Boolean(draftProblem) || drafting"
        data-bulk-draft
        @click="leaveInDraft"
      />
      <Button
        v-if="!results.length && canRun && mayPay"
        variant="solid"
        class="min-h-11 sm:min-h-8"
        :disabled="!toPay.length || Boolean(payProblem) || drafting"
        data-bulk-pay
        :label="
          !toPay.length && !payProblem
            ? __('Paying…')
            : supplier && shares.total > 0
              ? __('Pay {0}', [money(shares.total, plan.currency)], 'Gastos')
              : toPay.length === 1
                ? __('Pay 1 bill')
                : __('Pay {0} bills', [toPay.length])
        "
        @click="run"
      />
    </template>
  </PowerSheet>
</template>
<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Button, toast } from 'frappe-ui'
import { Field, chipClass } from '@/components/ui'
import PagoEnBorrador from '@/components/pagos/PagoEnBorrador.vue'
import RepartoLista from '@/components/pagos/RepartoLista.vue'
import PowerResults from '@/components/power/PowerResults.vue'
import PowerSheet from '@/components/power/PowerSheet.vue'
import PaymentDates from '@/components/gastos/PaymentDates.vue'
import {
  answersElsewhere,
  bulkAccounts,
  bulkPayMissing,
  bulkPayPlan,
  cachedPayOptions,
  cancelPayment,
  dueLabel,
  forgetPayOptions,
  gastosApi,
  loadPayOptions,
  money,
  needsReference,
  outcomeUnknown,
  paying,
  problemOf,
  requestId,
  sendPayment,
} from '@/composables/useGastos'
import { offerUndo, runUndo } from '@/composables/powerUndo'
import { amountIn, owedBy, splitOf } from '@/utils/reparto'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  rows: { type: Array, default: () => [] },
})
const emit = defineEmits([
  'update:modelValue',
  'paying',
  'done',
  'open',
  'narrow',
])
const router = useRouter()
const options = ref(null)
const loading = ref(false)
const tried = ref(false)
const problem = ref('')
const results = ref([])
const form = reactive({
  account: '',
  reference_no: '',
  reference_date: '',
  posting_date: '',
  mode_of_payment: '',
})

// The bills shown while the sheet leaves: the list's selection clears at the tap.
const leaving = ref(null)
const plan = computed(() => bulkPayPlan(leaving.value || props.rows))
// The supplier, when every bill to pay is of the same one: then the payment
// may be any amount, spread over its bills.
const supplier = computed(() => {
  const { payable, mixed } = plan.value
  const first = payable[0]?.supplier || ''
  return first && !mixed && payable.every((row) => row.supplier === first)
    ? first
    : ''
})
const split = reactive({ chosen: [], amount: '', typed: null, touched: false })
const billRows = computed(() =>
  [...plan.value.payable]
    .sort((a, b) =>
      String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')),
    )
    .map((row) => ({
      name: row.name,
      title: dueLabel(row.due_date, options.value?.today),
      folio: row.bill_no || row.name,
      overdue: Boolean(row.overdue),
      outstanding: row.outstanding_amount,
    })),
)
// What the list shows is what is sent, to pay it or to leave it in draft.
const shares = computed(() => splitOf(billRows.value, split))
const amountOf = (row) =>
  supplier.value ? shares.value.amounts[row.name] || 0 : row.outstanding_amount
function fillAll() {
  split.amount = String(
    owedBy(billRows.value.filter((row) => split.chosen.includes(row.name))),
  )
}
// A bill whose payment is still saving waits for its answer.
const toPay = computed(() =>
  plan.value.payable.filter(
    (row) => !paying.has(row.name) && amountOf(row) > 0,
  ),
)
const mayPay = computed(() => options.value?.can_pay !== false)
// What the split lacks to be left in draft, and what it lacks to be paid.
const draftProblem = computed(() => {
  if (!supplier.value) return ''
  const { over, short, total } = shares.value
  const say = (value) => money(value, plan.value.currency)
  if (!split.chosen.length) return __('Choose at least one invoice.')
  if (!(amountIn(split.amount) > 0))
    return __('Write how much you pay.', null, 'Gastos')
  if (over)
    return __('Invoice {0} gets more than it owes ({1}).', [
      over.folio,
      say(over.outstanding),
    ])
  if (short > 0)
    return __('You split {0} more than you pay.', [say(short)], 'Gastos')
  if (!(total > 0)) return __('Write how much goes to each invoice.')
  return ''
})
const payProblem = computed(() => {
  if (draftProblem.value || !supplier.value) return draftProblem.value
  const { left } = shares.value
  if (!(left > 0)) return ''
  const said = __('{0} is still not split.', [money(left, plan.value.currency)])
  return options.value?.can_draft
    ? `${said} ${__('In a draft, what is left over stays in your favour.', null, 'Gastos')}`
    : said
})
const shownSplitProblem = computed(() =>
  canRun.value && !results.value.length
    ? mayPay.value
      ? payProblem.value
      : draftProblem.value ||
        (supplier.value
          ? ''
          : __('Choose bills of one supplier to leave their payment in draft.'))
    : '',
)
// The bills of the run on screen and their currency: a retry pays those still
// without a result, also once the list's selection is gone.
const batch = ref(null)
const accounts = computed(() =>
  bulkAccounts(options.value, batch.value?.currency ?? plan.value.currency),
)
const account = computed(() =>
  accounts.value.find((a) => a.account === form.account),
)
const missing = computed(() => bulkPayMissing(form, accounts.value))
const LABELS = {
  account: 'account',
  reference_no: 'transfer or check number',
  reference_date: 'date on the bank or receipt',
  posting_date: 'posting date',
}
const missingText = computed(() =>
  missing.value.map((key) => __(LABELS[key])).join(', '),
)
const canRun = computed(
  () =>
    !plan.value.mixed &&
    plan.value.payable.length > 0 &&
    accounts.value.length > 0 &&
    !loading.value,
)
const title = computed(() =>
  results.value.length ? __('Payments', null, 'Gastos') : __('Pay bills'),
)
const noAccount = computed(
  () =>
    options.value?.refusal?.reason ||
    __(
      'No bank or cash account in {0} can pay these bills here. Pay them one by one from each bill (to type an exchange rate), or ask for an account to be set up.',
      [plan.value.currency],
    ),
)
const resultRows = computed(() =>
  results.value.map((entry) => ({
    key: entry.item.name,
    row: entry.item,
    status: entry.status,
    label: `${entry.item.party || entry.item.name} · ${entry.item.bill_no || entry.item.name}`,
    detail: entry.detail,
    actionLabel: __('Open bill'),
  })),
)

function fill(found) {
  options.value = found
  const usable = accounts.value
  const preferred = usable.find((a) => a.is_default) || usable[0]
  Object.assign(split, {
    chosen: billRows.value.map((row) => row.name),
    typed: null,
    touched: false,
  })
  fillAll()
  Object.assign(form, {
    account: preferred?.account || '',
    reference_no: '',
    reference_date: found.today,
    posting_date: found.today,
    mode_of_payment: '',
  })
}
// Reopened by a run with a bill not paid: it shows that run's results.
let reopening = false
watch(
  () => props.modelValue,
  async (open) => {
    if (!open) return
    if (reopening) {
      reopening = false
      return
    }
    results.value = []
    batch.value = null
    leaving.value = null
    problem.value = ''
    tried.value = false
    options.value = null
    const first = plan.value.payable[0]
    if (!first || plan.value.mixed) return
    // Read when the selection was made, so the sheet opens filled.
    const cached = cachedPayOptions(first.name)
    if (cached) return fill(cached)
    loading.value = true
    try {
      fill(await loadPayOptions(first.name))
    } catch (error) {
      problem.value = problemOf(error).detail
    } finally {
      loading.value = false
    }
  },
)

let runs = 0
let gone = false
onBeforeUnmount(() => (gone = true))

function entryOf(row, answer) {
  if (answer.status === 'done')
    return {
      item: row,
      status: answer.result.already ? 'already' : 'done',
      result: answer.result,
      detail: __('Paid with {0}', [answer.result.payment_entry]),
    }
  return {
    item: row,
    status: answer.status === 'unknown' ? 'unknown' : 'blocked',
    detail: answer.problem.detail,
    error: answer.error,
  }
}

// One payment per bill, queued at the tap: the sheet closes and the list's
// rows read «Pagando…» until each one answers.
async function run() {
  tried.value = true
  if (missing.value.length || (!batch.value && payProblem.value)) return
  problem.value = ''
  const done = new Set(
    results.value
      .filter((entry) => entry.status === 'done' || entry.status === 'already')
      .map((entry) => entry.item.name),
  )
  const kept = results.value.filter((entry) => done.has(entry.item.name))
  batch.value ||= {
    rows: plan.value.payable.filter((row) => amountOf(row) > 0),
    currency: plan.value.currency,
    amounts: Object.fromEntries(
      plan.value.payable.map((row) => [row.name, amountOf(row)]),
    ),
  }
  const { amounts } = batch.value
  const rows = batch.value.rows.filter(
    (row) => !done.has(row.name) && !paying.has(row.name),
  )
  if (!rows.length) return
  const typed = { ...form }
  const outcomes = rows.map((row) =>
    sendPayment(
      gastosApi,
      row.name,
      {
        account: typed.account,
        amount: amounts[row.name],
        reference_no: typed.reference_no,
        reference_date: typed.reference_date,
        posting_date: typed.posting_date,
        mode_of_payment: typed.mode_of_payment,
        exchange_rate: 0,
      },
      {
        owed: row.outstanding_amount,
        currency: row.owed_currency || row.currency,
      },
    ),
  )
  const mine = ++runs
  if (props.rows.length) leaving.value = props.rows
  emit('update:modelValue', false)
  emit('paying', outcomes)
  const answers = await Promise.all(outcomes)
  const fresh = answers.map((answer, i) => entryOf(rows[i], answer))
  // The page left, or the sheet is open on another run by now: one toast for
  // the bills paid (once the page left), one per bill not paid with the bill
  // one tap away.
  if (gone || mine !== runs || props.modelValue) {
    elsewhere(
      gone ? answers : answers.filter((answer) => answer.status !== 'done'),
      rows,
    )
    if (!gone) emit('done', fresh)
    return
  }
  results.value = [...kept, ...fresh]
  if (fresh.some((entry) => !entry.result)) {
    reopening = true
    emit('update:modelValue', true)
  }
  // Only this run's payments: an earlier run already offered its own «Deshacer».
  emit('done', fresh)
}

// One payment over the supplier's bills, left for a person to confirm. The same
// request id until the server answers, so a second tap never leaves two.
const drafting = ref(false)
let draftId = ''
async function leaveInDraft() {
  tried.value = true
  if (drafting.value || missing.value.length || draftProblem.value) return
  drafting.value = true
  problem.value = ''
  draftId ||= requestId()
  try {
    const result = await gastosApi('draft_payment', {
      request_id: draftId,
      supplier: supplier.value,
      company: plan.value.payable[0].company,
      allocations: Object.entries(shares.value.amounts).map(
        ([bill, amount]) => ({ bill, amount }),
      ),
      amount: amountIn(split.amount),
      account: form.account,
      reference_no: form.reference_no,
      reference_date: form.reference_date,
      posting_date: form.posting_date,
      mode_of_payment: form.mode_of_payment,
    })
    draftId = ''
    forgetPayOptions()
    emit('update:modelValue', false)
    emit('done', [])
    const saved = __('Payment of {0} left in draft', [
      money(result.amount, result.currency),
    ])
    if (!result.can_cancel) return toast.success(saved)
    offerUndo(saved, () =>
      runUndo(() => cancelPayment(gastosApi, result.payment_entry, '', true), {
        done: __('Draft discarded'),
        describe: (error) => problemOf(error).detail,
        reload: () => forgetPayOptions(),
      }),
    )
  } catch (error) {
    if (!outcomeUnknown(error)) draftId = ''
    problem.value = problemOf(error).detail
  } finally {
    drafting.value = false
  }
}

function elsewhere(answers, rows) {
  answersElsewhere(answers, {
    who: (bill) => rows.find((row) => row.name === bill)?.party || '',
    open: (bill) =>
      router.push({
        name: 'GastoFactura',
        params: { name: bill },
        query: { accion: 'pagar' },
      }),
  })
}

function close(value) {
  if (value) return
  emit('update:modelValue', false)
}
</script>
