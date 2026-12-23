<template>
  <!-- Change the plan, or try a price: the plans to pick from, what the change
       costs today, and the one button that makes it. «Another price» only
       works the sum out; there is no plan behind it to change to. -->
  <BottomSheet
    :open="open"
    :title="__('Change plan', null, 'Ventas recurrentes')"
    :subtitle="contract?.customer_name || ''"
    @update:open="(value) => emit('update:open', value)"
  >
    <div v-if="contract" class="space-y-3">
      <ListGroup
        role="radiogroup"
        :aria-label="__('Plan', null, 'Ventas recurrentes')"
      >
        <div v-for="plan in choices" :key="plan.name">
          <ListRow
            role="radio"
            :aria-checked="String(picked === plan.name)"
            :selected="picked === plan.name"
            :title="plan.plan_name"
            :subtitle="cycleWord(plan.billing_cycle)"
            :meta="formatMoney(plan.cost, plan.currency)"
            :data-plan="plan.name"
            @click="pick(plan.name)"
          />
        </div>
        <div>
          <ListRow
            role="radio"
            :aria-checked="String(picked === OTHER)"
            :selected="picked === OTHER"
            :title="__('Another price', null, 'Ventas recurrentes')"
            :subtitle="
              __('Only works out the difference', null, 'Ventas recurrentes')
            "
            data-plan="otro"
            @click="pick(OTHER)"
          />
        </div>
      </ListGroup>
      <div v-if="picked === OTHER" class="space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <Field
            v-model="rate"
            type="money"
            :label="__('Price per cycle', null, 'Ventas recurrentes')"
            :currency="contract.currency"
            data-tarifa
          />
          <Field
            v-model="days"
            type="number"
            :label="__('Days in the cycle', null, 'Ventas recurrentes')"
            min="1"
            data-dias
          />
        </div>
        <DateField
          v-model="date"
          :label="__('From', null, 'Ventas recurrentes')"
          required
        />
      </div>
      <dl
        v-if="sum"
        class="space-y-2 rounded-6 bg-surface-gray-1 p-4 text-sm text-ink-gray-7"
        aria-live="polite"
        data-ajuste
      >
        <div class="flex justify-between gap-3">
          <dt>
            {{
              __(
                'Days not used of the current plan',
                null,
                'Ventas recurrentes',
              )
            }}
          </dt>
          <dd class="num text-ink-gray-9">{{ money(-sum.credit) }}</dd>
        </div>
        <div class="flex justify-between gap-3">
          <dt>
            {{ __('Days left on the new one', null, 'Ventas recurrentes') }}
          </dt>
          <dd class="num text-ink-gray-9">{{ money(sum.charge) }}</dd>
        </div>
        <div
          class="flex justify-between gap-3 border-t border-outline-gray-2 pt-2 text-base font-semibold text-ink-gray-9"
        >
          <dt>
            {{
              sum.net > 0
                ? __('To charge today', null, 'Ventas recurrentes')
                : sum.net < 0
                  ? __('In the customer’s favour', null, 'Ventas recurrentes')
                  : __('Nothing to charge today', null, 'Ventas recurrentes')
            }}
          </dt>
          <dd class="num" data-neto>{{ money(Math.abs(sum.net)) }}</dd>
        </div>
        <div v-if="sum.next" class="flex justify-between gap-3">
          <dt>
            {{
              __(
                'Next invoice, {0}',
                [formatDate(sum.next.billing_date)],
                'Ventas recurrentes',
              )
            }}
          </dt>
          <dd class="num text-ink-gray-9">
            {{ money(sum.next.estimated_total) }}
          </dd>
        </div>
      </dl>
      <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
        {{ problem }}
      </p>
    </div>
    <template #actions>
      <Button
        :label="__('Close', null, 'Ventas recurrentes')"
        @click="emit('update:open', false)"
      />
      <Button
        v-if="target"
        variant="solid"
        :label="__('Change to {0}', [target.plan_name], 'Ventas recurrentes')"
        data-confirmar
        @click="emit('confirm', target)"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { useDebounceFn } from '@vueuse/core'
import { call } from 'frappe-ui'
import {
  BottomSheet,
  Button,
  DateField,
  Field,
  ListGroup,
  ListRow,
} from '@/components/ui'
import { formatDate, formatMoney } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { cycleWord, proration } from './suscripciones'

const API = 'doco.workspaces.suscripciones_ventas.'
const OTHER = '\u0000otro'
const props = defineProps({
  open: { type: Boolean, default: false },
  contract: { type: Object, default: null },
  plans: { type: Array, default: () => [] },
  today: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'confirm'])

const picked = ref('')
const rate = ref('')
const days = ref(30)
const date = ref('')
const answer = ref(null)
const problem = ref('')
let ticket = 0

const choices = computed(() =>
  props.plans.filter((plan) => plan.name !== props.contract?.plan),
)
const target = computed(
  () => choices.value.find((plan) => plan.name === picked.value) || null,
)
const sum = computed(
  () => answer.value || proration(props.contract, target.value),
)
const money = (value) => formatMoney(value, props.contract?.currency)

function pick(name) {
  picked.value = name
  answer.value = null
  read()
}
const readSoon = useDebounceFn(() => read(), 250)
watch([rate, days, date], () => {
  if (props.open && picked.value === OTHER) readSoon()
})

async function read() {
  const mine = ++ticket
  problem.value = ''
  try {
    const next = target.value ? await planSum() : await priceSum()
    if (mine === ticket) answer.value = next
  } catch (error) {
    if (mine !== ticket) return
    answer.value = null
    problem.value = errorText(
      error,
      __(
        'The difference could not be worked out. Try again.',
        null,
        'Ventas recurrentes',
      ),
    )
  }
}
async function planSum() {
  const got = await call(`${API}cambiar_estado_suscripcion`, {
    name: props.contract.name,
    action: 'preview_upgrade',
    new_plan: target.value.name,
  })
  const p = got?.proration
  return p
    ? {
        credit: p.unused_credit,
        charge: p.prorated_new_charge,
        net: p.net_charge,
      }
    : null
}
async function priceSum() {
  const value = Number(rate.value)
  if (!Number.isFinite(value) || rate.value === '') return null
  const got = await call(`${API}previsualizar_cambio_plan`, {
    subscription_name: props.contract.name,
    new_plan_rate: value,
    effective_date: date.value || props.today,
    billing_cycle_days: Number(days.value || 30),
  })
  return got
    ? {
        credit: got.unused_credit,
        charge: got.prorated_new_charge,
        net: got.net_delta,
        next: got.next_cycle_invoice,
      }
    : null
}
watch(
  () => props.open,
  (on) => {
    if (!on || !props.contract) return
    rate.value = String(Number(props.contract.amount || 0))
    days.value = Number(props.contract.cycle_days || 30)
    date.value = props.today
    pick(choices.value[0]?.name || OTHER)
  },
  { immediate: true },
)
</script>
