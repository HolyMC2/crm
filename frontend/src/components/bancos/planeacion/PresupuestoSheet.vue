<template>
  <!-- The year's plan of one cost center: an account and its amount per line,
       and what happens when it is passed. -->
  <BottomSheet
    v-model:open="open"
    :title="__('Budget {0}', [board?.fiscal_year || ''], 'Planeación')"
    :dismissible="!saving"
    layer="bancos-presupuesto"
  >
    <form
      class="space-y-3 pb-2"
      data-testid="budget-form"
      @submit.prevent="save"
    >
      <Field
        v-if="centers.length > 1"
        :model-value="center"
        type="select"
        :options="centers"
        :label="__('Branch', null, 'Planeación')"
        data-testid="form-cost-center"
        @update:model-value="pickCenter"
      />
      <div class="grid gap-3 sm:grid-cols-2">
        <Field
          v-for="line in lines.filter((row) => row.saved)"
          :key="line.id"
          v-model="line.amount"
          type="money"
          :currency="currency"
          :label="labelOf(line.account)"
          :data-form-saved="line.account"
          data-testid="form-account-row"
        />
      </div>
      <div
        v-for="(line, at) in lines.filter((row) => !row.saved)"
        :key="line.id"
        class="flex items-start gap-2"
        data-testid="form-account-row"
      >
        <Field
          v-model="line.account"
          class="min-w-0 flex-1"
          type="select"
          :options="accountsFor(line)"
          :placeholder="__('Choose an account', null, 'Planeación')"
          :label="__('Account', null, 'Planeación')"
          :data-form-account="at"
        />
        <Field
          v-model="line.amount"
          class="w-32 flex-none"
          type="money"
          :currency="currency"
          :label="__('Per year', null, 'Planeación')"
          :data-form-amount="at"
        />
        <button
          v-if="lines.length > 1"
          type="button"
          class="press -mr-2 mt-1.5 flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('Remove the account', null, 'Planeación')"
          :title="__('Remove the account', null, 'Planeación')"
          data-testid="form-quitar"
          @click="lines = lines.filter((row) => row.id !== line.id)"
        >
          <span class="lucide-trash-2 size-5" aria-hidden="true" />
        </button>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="ghost"
          class="-ml-2 min-h-11"
          :label="__('Add account', null, 'Planeación')"
          data-testid="btn-add-account"
          @click="lines.push(budgetLine())"
        />
        <p
          v-if="total"
          class="num text-base text-[var(--muelle-on-surface-variant)]"
          data-testid="form-total"
        >
          {{
            __(
              '{0} a year, {1} a month',
              [whole(total, currency), whole(total / 12, currency)],
              'Planeación',
            )
          }}
        </p>
      </div>
      <ChipGroup
        v-model="action"
        :options="ACTIONS"
        :label="__('When an account goes over', null, 'Planeación')"
        clear-value="Warn"
        testid="form-action"
      />
      <p
        v-if="problem"
        role="alert"
        class="text-base text-ink-red-7"
        data-testid="form-error"
      >
        {{ problem }}
      </p>
    </form>
    <template #actions>
      <Button
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :label="__('Save budget', null, 'Planeación')"
        :loading="saving"
        data-testid="btn-save-budget"
        @click="save"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { BottomSheet, Button, ChipGroup, Field } from '@/components/ui'
import { newRequestId } from '@/composables/useTapWrites'
import { planApi, whole, why } from './lectura'
import { budgetLine, budgetLines } from './presupuestos'

const props = defineProps({
  board: { type: Object, default: null },
  currency: { type: String, default: '' },
  // the cost center it opens on; the first one otherwise
  costCenter: { type: String, default: '' },
})
const emit = defineEmits(['saved'])
const open = defineModel('open', { type: Boolean, default: false })

const api = planApi('consolidacion_presupuestos')
const ACTIONS = [
  { value: 'Warn', label: __('Warn', null, 'Planeación') },
  { value: 'Stop', label: __('Block the entry', null, 'Planeación') },
  { value: 'Ignore', label: __('Only record it', null, 'Planeación') },
]

const center = ref('')
const action = ref('Warn')
const lines = ref([])
const saving = ref(false)
const problem = ref('')
let requestId = ''

const centers = computed(() =>
  (props.board?.cost_centers || []).map((row) => ({
    value: row.name,
    label: row.label,
  })),
)
const total = computed(() =>
  lines.value.reduce((all, line) => all + amountOf(line), 0),
)

function amountOf(line) {
  return Number(String(line.amount).replace(/[^\d.]/g, '')) || 0
}
function labelOf(account) {
  return (
    props.board?.rows?.find((row) => row.account === account)?.account_name ||
    account
  )
}
// An account planned twice would be one the books keep once.
function accountsFor(line) {
  const taken = new Set(
    lines.value.filter((row) => row !== line).map((row) => row.account),
  )
  return (props.board?.accounts_catalog || [])
    .filter((account) => !taken.has(account.name))
    .map((account) => ({ value: account.name, label: account.label }))
}

function fill() {
  lines.value = budgetLines(props.board, center.value)
  action.value =
    props.board?.rows?.find((row) => row.cost_center === center.value)
      ?.action_if_annual_budget_exceeded || 'Warn'
}
function pickCenter(next) {
  center.value = next
  fill()
}

async function save() {
  const accounts = lines.value
    .filter((line) => line.account && amountOf(line) > 0)
    .map((line) => ({ account: line.account, budget_amount: amountOf(line) }))
  if (!accounts.length) {
    problem.value = __(
      'Choose an account and write its amount for the year.',
      null,
      'Planeación',
    )
    return
  }
  saving.value = true
  problem.value = ''
  try {
    const answer = await api('guardar_presupuesto', {
      company: props.board.company,
      fiscal_year: props.board.fiscal_year,
      cost_center: center.value,
      action_if_annual_budget_exceeded: action.value,
      accounts,
      request_id: requestId,
    })
    open.value = false
    emit('saved', answer?.board || null, answer?.docstatus === 0)
  } catch (error) {
    problem.value = why(error)
  } finally {
    saving.value = false
  }
}

watch(
  open,
  (now) => {
    if (!now) return
    requestId = newRequestId()
    problem.value = ''
    center.value = props.costCenter || centers.value[0]?.value || ''
    fill()
  },
  { immediate: true },
)
</script>
