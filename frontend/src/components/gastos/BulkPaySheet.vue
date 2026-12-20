<template>
  <!-- «Pagar» several bills: each one paid in full by its own payment (the
       same «Pagar» as one bill, re-checked by the server), from one account.
       It closes at the tap; the rows flip as each answers, and it comes back
       with one result per bill only when one was not paid. -->
  <PowerSheet
    :model-value="modelValue"
    kind="bulk-pay"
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
        <p class="text-base text-ink-gray-8">
          {{
            plan.payable.length === 1
              ? __('1 bill · {0} in total', [money(plan.total, plan.currency)])
              : __('{0} bills · {1} in total', [
                  plan.payable.length,
                  money(plan.total, plan.currency),
                ])
          }}
        </p>
        <ul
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
          <FormControl
            v-model="form.account"
            type="select"
            :label="__('Pay from')"
            :options="[
              { label: __('Choose an account'), value: '' },
              ...accounts.map((a) => ({
                label: `${a.label} · ${a.type === 'Bank' ? __('Bank') : __('Cash', null, 'Gastos')}`,
                value: a.account,
              })),
            ]"
          />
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
        v-if="!results.length && canRun"
        variant="solid"
        class="min-h-11 sm:min-h-8"
        :disabled="!toPay.length"
        :label="
          !toPay.length
            ? __('Paying…')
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
import { Button, FormControl } from 'frappe-ui'
import PowerResults from '@/components/power/PowerResults.vue'
import PowerSheet from '@/components/power/PowerSheet.vue'
import PaymentDates from '@/components/gastos/PaymentDates.vue'
import {
  answersElsewhere,
  bulkAccounts,
  bulkPayMissing,
  bulkPayPlan,
  cachedPayOptions,
  gastosApi,
  loadPayOptions,
  money,
  needsReference,
  paying,
  problemOf,
  sendPayment,
} from '@/composables/useGastos'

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
// A bill whose payment is still saving waits for its answer.
const toPay = computed(() =>
  plan.value.payable.filter((row) => !paying.has(row.name)),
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
  if (missing.value.length) return
  problem.value = ''
  const done = new Set(
    results.value
      .filter((entry) => entry.status === 'done' || entry.status === 'already')
      .map((entry) => entry.item.name),
  )
  const kept = results.value.filter((entry) => done.has(entry.item.name))
  batch.value ||= { rows: plan.value.payable, currency: plan.value.currency }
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
        amount: row.outstanding_amount,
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
