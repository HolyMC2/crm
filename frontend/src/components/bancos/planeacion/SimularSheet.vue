<template>
  <!-- What something would depreciate, before buying it or with other terms. -->
  <BottomSheet
    v-model:open="open"
    :title="__('Try a depreciation', null, 'Planeación')"
    layer="bancos-simular"
  >
    <form class="space-y-3 pb-2" @submit.prevent="work">
      <Field
        v-if="assets.length"
        :model-value="from"
        type="select"
        :options="sources"
        :label="__('Starting from', null, 'Planeación')"
        data-testid="schedule-asset-select"
        @update:model-value="pick"
      />
      <div class="grid grid-cols-2 gap-3">
        <Field
          v-model="form.cost"
          type="money"
          :currency="currency"
          :label="__('What it cost', null, 'Planeación')"
          data-testid="schedule-purchase-amount"
        />
        <Field
          v-model="form.rest"
          type="money"
          :currency="currency"
          :label="__('Worth at the end', null, 'Planeación')"
          data-testid="schedule-salvage-value"
        />
        <Field
          v-model="form.months"
          type="number"
          min="1"
          max="600"
          :label="__('Months it lasts', null, 'Planeación')"
          data-testid="schedule-periods"
        />
        <Field
          v-model="form.method"
          type="select"
          :options="WAYS"
          :label="__('How it loses value', null, 'Planeación')"
          data-testid="schedule-method"
        />
      </div>
      <Fecha
        v-model="form.since"
        :label="__('In use since', null, 'Planeación')"
        data-testid="schedule-start-date"
      />
      <p
        v-if="problem"
        role="alert"
        class="text-base text-ink-red-7"
        data-testid="schedule-error"
      >
        {{ problem }}
      </p>
    </form>
    <div v-if="result" class="pb-2" data-testid="schedule-result">
      <dl class="grid grid-cols-2 gap-x-4">
        <Cifra
          :label="__('It loses', null, 'Planeación')"
          :value="money(result.total_depreciation, currency)"
        />
        <Cifra
          :label="__('Worth at the end', null, 'Planeación')"
          :value="money(result.final_book_value, currency)"
        />
      </dl>
      <CalendarioTabla :rows="result.rows" :currency="currency" />
    </div>
    <template #actions>
      <Button
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :label="__('Work it out', null, 'Planeación')"
        :loading="working"
        data-testid="btn-calc-schedule"
        @click="work"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { BottomSheet, Button, Field } from '@/components/ui'
import { money } from '@/components/bancos/bancos'
import Fecha from './Fecha.vue'
import CalendarioTabla from './CalendarioTabla.vue'
import Cifra from './Cifra.vue'
import { amountOf } from './activos'
import { planApi, why } from './lectura'

const props = defineProps({
  assets: { type: Array, default: () => [] },
  currency: { type: String, default: '' },
  today: { type: String, default: '' },
})
const open = defineModel('open', { type: Boolean, default: false })
const api = planApi('activos_ciclo')
const WAYS = [
  {
    value: 'straight_line',
    label: __('The same each time', null, 'Planeación'),
  },
  {
    value: 'double_declining',
    label: __('Twice as fast at first', null, 'Planeación'),
  },
]

const from = ref('')
const form = reactive({})
const result = ref(null)
const problem = ref('')
const working = ref(false)
const sources = computed(() => [
  { value: '', label: __('My own figures', null, 'Planeación') },
  ...props.assets.map((asset) => ({
    value: asset.name,
    label: asset.asset_name,
  })),
])

function pick(name) {
  from.value = name
  result.value = null
  const asset = props.assets.find((row) => row.name === name)
  if (!asset) return
  form.cost = String(asset.cost)
  form.since = asset.available_for_use_date || asset.purchase_date || form.since
}
async function work() {
  problem.value =
    amountOf(form.cost) > 0 ? '' : __('Write what it cost.', null, 'Planeación')
  if (problem.value) return
  working.value = true
  try {
    result.value = await api('previsualizar_depreciacion_activo', {
      asset_name: from.value,
      purchase_amount: amountOf(form.cost),
      salvage_value: amountOf(form.rest),
      total_periods: Number(form.months) || 36,
      method: form.method,
      start_date: form.since,
    })
  } catch (error) {
    problem.value = why(error)
  } finally {
    working.value = false
  }
}
watch(
  open,
  (now) => {
    if (!now) return
    from.value = ''
    result.value = null
    problem.value = ''
    Object.assign(form, {
      cost: '',
      rest: '',
      months: 36,
      method: 'straight_line',
      since: props.today,
    })
  },
  { immediate: true },
)
</script>
