<template>
  <!-- One currency's rate, and what it makes of the money held in it. -->
  <BottomSheet
    v-model:open="open"
    :title="
      fixed
        ? __('Rate of {0}', [code], 'Planeación')
        : __('Exchange rate', null, 'Planeación')
    "
    layer="bancos-tipo-cambio"
  >
    <form class="space-y-3 pb-2" @submit.prevent="save">
      <Field
        v-if="!fixed && currencies.length"
        v-model="code"
        type="select"
        :options="currencies"
        :placeholder="__('Choose a currency', null, 'Planeación')"
        :label="__('Currency', null, 'Planeación')"
        data-testid="input-rate-currency"
      />
      <Field
        v-else-if="!fixed"
        v-model="code"
        maxlength="16"
        :label="__('Currency code', null, 'Planeación')"
        data-testid="input-rate-currency"
      />
      <Field
        v-model="rate"
        type="money"
        :currency="base"
        :label="
          code
            ? __('One {0} is worth', [code], 'Planeación')
            : __('One is worth', null, 'Planeación')
        "
        :error="problem"
        data-autofocus
        data-testid="input-rate-value"
      />
      <div>
        <p class="mb-0.5 text-xs font-medium text-ink-gray-6">
          {{ __('Since', null, 'Planeación') }}
        </p>
        <DateField
          v-model="since"
          required
          :label="__('Since', null, 'Planeación')"
          data-testid="input-rate-date"
        />
      </div>
      <p
        v-if="effect"
        class="num text-base text-[var(--muelle-on-surface-variant)]"
        data-testid="rate-effect"
      >
        {{ effect }}
      </p>
    </form>
    <template #actions>
      <Button
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :label="__('Save rate', null, 'Planeación')"
        data-testid="btn-confirm-rate"
        @click="save"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { BottomSheet, Button, DateField, Field } from '@/components/ui'
import { money } from '@/components/bancos/bancos'
import { amountOf } from './activos'
import { whole } from './lectura'

const props = defineProps({
  // one of currencyGroups(), or null to pick a currency
  group: { type: Object, default: null },
  data: { type: Object, default: null },
})
// `save` carries { code, rate, date }: the page shows it at once
const emit = defineEmits(['save'])
const open = defineModel('open', { type: Boolean, default: false })

const code = ref('')
const rate = ref('')
const since = ref('')
const problem = ref('')
const fixed = computed(() => Boolean(props.group))
const base = computed(() => props.data?.company_currency || '')
const currencies = computed(() =>
  (props.data?.currencies || []).map((row) => ({
    value: row.code,
    label: row.name === row.code ? row.code : `${row.code}, ${row.name}`,
  })),
)
const effect = computed(() => {
  const held = props.group?.rows.length ? props.group.balance : 0
  const value = amountOf(rate.value)
  if (!held || !value) return ''
  return __(
    'Your {0} become {1}',
    [money(held, code.value), whole(held * value, base.value)],
    'Planeación',
  )
})

function save() {
  const value = amountOf(rate.value)
  const picked = String(code.value).trim().toUpperCase()
  problem.value = !picked
    ? __('Choose a currency first.', null, 'Planeación')
    : value <= 0
      ? __('Write a rate above zero.', null, 'Planeación')
      : ''
  if (problem.value) return
  open.value = false
  emit('save', { code: picked, rate: value, date: since.value })
}

watch(
  open,
  (now) => {
    if (!now) return
    problem.value = ''
    code.value = props.group?.code || ''
    rate.value = props.group?.rate ? String(props.group.rate.exchange_rate) : ''
    since.value = props.data?.as_of_date || ''
  },
  { immediate: true },
)
</script>
