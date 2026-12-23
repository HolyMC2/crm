<template>
  <PowerSheet
    :model-value="modelValue"
    kind="payment"
    size="xl"
    :title="draftOnly ? __('Payment in draft') : __('Register payment')"
    :subtitle="ctx ? ctx.customer_name : customerName"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div v-if="loading && !ctx" role="status" class="text-sm text-ink-gray-6">
      {{ __('Loading what this customer owes…') }}
    </div>
    <div
      v-if="loadError"
      role="alert"
      class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
    >
      <strong>{{ loadError.title }}.</strong> {{ loadError.detail }}
      <Button class="ml-2" :label="__('Retry', null, CTX)" @click="load" />
    </div>

    <template v-if="ctx">
      <!-- Refused: the specific reason, and both ways out (ask, or the register). -->
      <div
        v-if="!ctx.can_pay && !ctx.can_draft"
        role="alert"
        class="space-y-2 rounded-6 bg-surface-amber-1 p-3 text-sm"
        data-payment-refused
      >
        <p>{{ ctx.problem }}</p>
        <div class="flex flex-wrap gap-2">
          <Button
            class="min-h-11 sm:min-h-8"
            :label="__('Copy access request')"
            @click="copyRequest"
          />
          <Button
            v-if="caps.collect"
            class="min-h-11 sm:min-h-8"
            :label="__('Collect at the register')"
            @click="collect"
          />
        </div>
      </div>

      <template v-else>
        <PagoEnBorrador :drafts="ctx.drafts || []" :invoices="form.invoices" />

        <div class="flex items-center gap-2">
          <Field
            v-model="form.amount"
            class="min-w-0 flex-1"
            type="money"
            :currency="currency"
            :label="__('Amount received ({0})', [currency])"
            data-payment-amount
            @update:model-value="amountTouched = true"
          />
          <button
            type="button"
            :class="chipClass(false)"
            data-payment-all
            @click="fillAll"
          >
            {{ __('All of it', null, CTX) }}
          </button>
        </div>
        <Field
          v-model="form.mode"
          type="select"
          :label="__('How did they pay?')"
          :placeholder="__('Choose an option')"
          :options="modeOptions"
          :error="modeNote"
          data-payment-mode
        />
        <Field
          v-if="needsReference"
          v-model="form.reference"
          :label="__('Transfer or deposit reference')"
          data-payment-reference
        />
        <RepartoLista
          v-model:chosen="form.invoices"
          v-model:typed="form.typed"
          :rows="rows"
          :split="split"
          :currency="currency"
          :label="__('Invoices this payment settles')"
          @update:chosen="followChoice"
        />

        <div class="grid grid-cols-2 gap-3">
          <FormControl
            v-model="form.date"
            type="date"
            :label="__('Payment date')"
            :max="ctx.today"
          />
          <FormControl
            v-if="needsReference"
            v-model="form.referenceDate"
            type="date"
            :label="__('Reference date')"
            :max="ctx.today"
          />
          <Field
            v-if="foreign"
            v-model="form.rate"
            class="col-span-2"
            inputmode="decimal"
            :label="
              __('Exchange rate (1 {0} = ? {1})', [
                currency,
                ctx.company_currency,
              ])
            "
          />
        </div>
        <Field v-model="form.remarks" :label="__('Note (optional)')" />
        <Button
          v-if="caps.collect"
          class="-ml-2 min-h-11 sm:min-h-8"
          variant="ghost"
          :label="__('Collect at the register instead')"
          @click="collect"
        />

        <div
          v-if="shownProblem"
          role="status"
          class="space-y-2 rounded-6 bg-surface-amber-1 p-3 text-sm"
          data-payment-problem
        >
          <p>{{ shownProblem.text }}</p>
          <div v-if="shownProblem.action" class="flex flex-wrap gap-2">
            <Button
              v-if="shownProblem.action === 'copy_request'"
              class="min-h-11 sm:min-h-8"
              :label="__('Copy access request')"
              @click="copyRequest"
            />
            <a
              v-if="shownProblem.action === 'setup_modes'"
              class="inline-flex min-h-11 items-center text-ink-blue-link underline sm:min-h-0"
              href="/app/mode-of-payment"
              target="_blank"
              rel="noopener"
              >{{ __('Open modes of payment') }}</a
            >
          </div>
        </div>
        <div
          v-if="saveError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        >
          <strong>{{ saveError.title }}.</strong> {{ saveError.detail }}
          <!-- Refused by the server: the draft stays; ask for access or collect at the register. -->
          <div
            v-if="saveError.kind === 'permission'"
            class="mt-2 flex flex-wrap gap-2"
          >
            <Button
              class="min-h-11 sm:min-h-8"
              :label="__('Copy access request')"
              @click="copyRequest"
            />
            <Button
              v-if="caps.collect"
              class="min-h-11 sm:min-h-8"
              :label="__('Collect at the register')"
              @click="collect"
            />
          </div>
        </div>
      </template>
    </template>

    <template #actions>
      <div class="flex gap-2 sm:contents">
        <Button
          class="min-h-11 flex-1 sm:min-h-8 sm:flex-none"
          :label="__('Cancel')"
          @click="$emit('update:modelValue', false)"
        />
        <Button
          v-if="ctx?.can_draft"
          class="min-h-11 flex-1 sm:min-h-8 sm:flex-none"
          :variant="draftOnly ? 'solid' : 'subtle'"
          :label="__('Leave in draft', null, CTX)"
          :loading="saving === 'draft'"
          :disabled="Boolean(draftProblem) || Boolean(saving)"
          data-payment-draft
          @click="save('draft')"
        />
      </div>
      <Button
        v-if="ctx?.can_pay"
        class="min-h-11 sm:min-h-8"
        variant="solid"
        :label="
          amountIn(form.amount) > 0
            ? __('Register {0}', [money(amountIn(form.amount), currency)])
            : __('Register payment')
        "
        :loading="saving === 'register'"
        :disabled="Boolean(problem) || Boolean(saving)"
        data-payment-register
        @click="save('register')"
      />
    </template>
  </PowerSheet>
</template>
<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { Button, FormControl, toast } from 'frappe-ui'
import { Field, chipClass } from '@/components/ui'
import PagoEnBorrador from '@/components/pagos/PagoEnBorrador.vue'
import RepartoLista from '@/components/pagos/RepartoLista.vue'
import PowerSheet from '@/components/power/PowerSheet.vue'
import {
  ACTIONS,
  CTX,
  agingLabel,
  cobranzaApi,
  money,
  paymentProblem,
  problemOf,
} from '@/composables/useCobranza'
import { createRequests } from '@/composables/useCobranzaActions'
import { modeOfPaymentLabel } from '@/utils/modeOfPayment'
import { amountIn, owedBy, splitOf } from '@/utils/reparto'

// «Registrar pago»: one ERPNext Payment Entry over the customer's invoices
// (bank transfer, deposit, cash received outside the register), each taking
// what the list says. Registered now, or left in draft for a person to check
// and confirm. Cash at the counter keeps going through the register («Cobrar
// en caja»). The server checks every permission and amount again.
const props = defineProps({
  modelValue: { type: Boolean, default: false },
  customer: { type: String, default: '' },
  company: { type: String, default: '' },
  customerName: { type: String, default: '' },
  invoice: { type: String, default: '' },
  caps: { type: Object, default: () => ({}) },
})
const emit = defineEmits(['update:modelValue', 'saved', 'collect'])
const call = createRequests()
const ctx = ref(null)
const loading = ref(false)
const loadError = ref(null)
const saveError = ref(null)
// 'register' or 'draft' while that one saves
const saving = ref('')
const amountTouched = ref(false)
const form = reactive({
  key: '',
  invoices: [],
  // {invoice: text} while the person splits by hand
  typed: null,
  amount: '',
  mode: '',
  date: '',
  reference: '',
  referenceDate: '',
  rate: '',
  remarks: '',
})

const chosen = computed(() =>
  (ctx.value?.invoices || []).filter((inv) => form.invoices.includes(inv.name)),
)
const currency = computed(
  () => chosen.value[0]?.currency || ctx.value?.invoices?.[0]?.currency || '',
)
const foreign = computed(
  () =>
    Boolean(currency.value && ctx.value?.company_currency) &&
    currency.value !== ctx.value.company_currency,
)
const mode = computed(() =>
  (ctx.value?.modes || []).find((m) => m.name === form.mode),
)
const needsReference = computed(() => Boolean(mode.value?.needs_reference))
// ERPNext's seeded modes read in Spanish («Cash» → «Efectivo»); the value
// stays the record name.
const modeOptions = computed(() =>
  (ctx.value?.modes || []).map((m) => ({
    label: m.account
      ? modeOfPaymentLabel(m.name)
      : __('{0} (no account)', [modeOfPaymentLabel(m.name)]),
    value: m.name,
  })),
)
const modeNote = computed(() =>
  mode.value && !mode.value.account ? mode.value.problem || '' : '',
)
const rows = computed(() =>
  (ctx.value?.invoices || []).map((inv) => ({
    name: inv.name,
    title: agingLabel(inv, ctx.value.today),
    folio: inv.name,
    overdue: inv.overdue_days > 0,
    outstanding: inv.outstanding,
  })),
)
// What the list shows is what is sent.
const split = computed(() =>
  splitOf(ctx.value?.invoices, {
    chosen: form.invoices,
    amount: form.amount,
    typed: form.typed,
  }),
)
const problem = computed(() => paymentProblem(ctx.value, form))
const draftProblem = computed(() =>
  paymentProblem(ctx.value, form, { draft: true }),
)
const draftOnly = computed(() =>
  Boolean(ctx.value?.can_draft && !ctx.value.can_pay),
)
const shownProblem = computed(() =>
  draftOnly.value ? draftProblem.value : problem.value,
)

// Until the person writes an amount, it is what the chosen invoices owe.
function followChoice() {
  if (!amountTouched.value) fillAll()
}
function fillAll() {
  form.amount = String(owedBy(chosen.value))
}

async function load() {
  loading.value = true
  loadError.value = null
  try {
    const data = await cobranzaApi(`${ACTIONS}.payment_context`, {
      customer: props.customer,
      company: props.company,
    })
    ctx.value = data
    const key = `${props.customer}|${props.company}|${props.invoice}`
    if (form.key === key) return
    // A fresh form: the invoice the worker came from, else everything overdue.
    const overdue = data.invoices.filter((inv) => inv.overdue_days > 0)
    const start = props.invoice
      ? data.invoices.filter((inv) => inv.name === props.invoice)
      : overdue.length
        ? overdue
        : data.invoices
    amountTouched.value = false
    Object.assign(form, {
      key,
      invoices: start.map((inv) => inv.name),
      typed: null,
      amount: String(owedBy(start)),
      mode: data.default_mode || '',
      date: data.today,
      reference: '',
      referenceDate: data.today,
      rate: data.suggested_rate ? String(data.suggested_rate) : '',
      remarks: '',
    })
    saveError.value = null
  } catch (error) {
    loadError.value = problemOf(error)
  } finally {
    loading.value = false
  }
}

watch(
  () => [props.modelValue, props.customer, props.company, props.invoice],
  ([open]) => {
    if (open && props.customer && props.company) load()
  },
  { immediate: true },
)

// Both buttons share one request: after a lost answer the next tap, whichever
// it is, learns what the first one did instead of paying twice.
async function save(way) {
  const draft = way === 'draft'
  if (saving.value || (draft ? draftProblem.value : problem.value)) return
  saving.value = way
  saveError.value = null
  try {
    const result = await call(
      `payment:${props.customer}:${props.company}`,
      `${ACTIONS}.register_payment`,
      {
        customer: props.customer,
        company: props.company,
        allocations: Object.entries(split.value.amounts).map(
          ([invoice, amount]) => ({ invoice, amount }),
        ),
        mode_of_payment: form.mode,
        posting_date: form.date,
        reference_no: needsReference.value ? form.reference : '',
        reference_date: needsReference.value ? form.referenceDate : '',
        exchange_rate: foreign.value && form.rate ? form.rate : null,
        remarks: form.remarks,
        amount: amountIn(form.amount),
        ...(draft ? { draft: 1 } : {}),
      },
    )
    form.key = ''
    emit('update:modelValue', false)
    emit('saved', result)
  } catch (error) {
    saveError.value = problemOf(error)
  } finally {
    saving.value = ''
  }
}

function collect() {
  emit('update:modelValue', false)
  emit('collect', form.invoices[0] || props.invoice || '')
}

async function copyRequest() {
  const text = __(
    'I need permission to register customer payments in Cobranza (create and submit Payment Entry) for {0}.',
    [props.company],
  )
  try {
    await navigator.clipboard.writeText(text)
    toast.success(__('Request copied. Share it with your manager.'))
  } catch {
    toast.success(text)
  }
}
</script>
