<template>
  <!-- A new contract: who, which plan and from when. The price and how often
       it is charged are the plan's. -->
  <BottomSheet
    :open="open"
    :title="__('New subscription', null, 'Ventas recurrentes')"
    :dismissible="!form.customer"
    @update:open="(value) => emit('update:open', value)"
  >
    <div class="space-y-3">
      <FilterLink
        :model-value="form.customer"
        :chosen-title="form.customerName"
        doctype="Customer"
        :label="__('Customer', null, 'Ventas recurrentes')"
        :clear-label="__('Tap to change it', null, 'Ventas recurrentes')"
        data-cliente
        @update:model-value="
          (value, name) => {
            form.customer = value
            form.customerName = name
          }
        "
      />
      <Field
        v-if="plans.length"
        v-model="form.plan"
        type="select"
        :label="__('Plan', null, 'Ventas recurrentes')"
        :options="options"
        data-plan-nuevo
      />
      <template v-else>
        <Field
          v-model="form.plan"
          :label="__('Plan', null, 'Ventas recurrentes')"
          data-plan-nuevo
        />
        <p class="text-sm text-ink-gray-7">
          {{
            __(
              'Your shop has no plans yet: this is kept as a draft that charges nothing.',
              null,
              'Ventas recurrentes',
            )
          }}
          <RouterLink
            v-if="newPlan"
            :to="newPlan"
            class="press inline-flex min-h-11 items-center font-medium text-ink-gray-9 underline"
            >{{ __('Create a plan', null, 'Ventas recurrentes') }}</RouterLink
          >
        </p>
      </template>
      <DateField
        v-model="form.start_date"
        :label="__('It starts', null, 'Ventas recurrentes')"
        required
      />
      <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
        {{ problem }}
      </p>
    </div>
    <template #actions>
      <Button
        :label="__('Cancel', null, 'Ventas recurrentes')"
        @click="emit('update:open', false)"
      />
      <Button
        variant="solid"
        :label="__('Create subscription', null, 'Ventas recurrentes')"
        :disabled="!form.customer || !form.plan.trim()"
        data-crear
        @click="create"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, reactive, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { BottomSheet, Button, DateField, Field } from '@/components/ui'
import FilterLink from '@/components/documentos/FilterLink.vue'
import { shellBoot } from '@/composables/muelleShell'
import { documentRoute } from '@/documentos/registry'
import { formatMoney } from '@/utils/display'
import { cycleWord } from './suscripciones'

const props = defineProps({
  open: { type: Boolean, default: false },
  plans: { type: Array, default: () => [] },
  today: { type: String, default: '' },
  problem: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'create'])

const form = reactive({
  customer: '',
  customerName: '',
  plan: '',
  start_date: '',
})
const options = computed(() =>
  props.plans.map((plan) => ({
    value: plan.name,
    label: `${plan.plan_name}, ${formatMoney(plan.cost, plan.currency)} ${cycleWord(plan.billing_cycle)}`,
  })),
)
const newPlan = computed(() =>
  documentRoute('Subscription Plan', 'nuevo', { boot: shellBoot.value }),
)
// A refusal opens it again with what was typed.
watch(
  () => props.open,
  (on) => {
    if (!on || props.problem) return
    form.customer = ''
    form.customerName = ''
    form.plan = props.plans[0]?.name || ''
    form.start_date = props.today
  },
  { immediate: true },
)
function create() {
  emit('create', {
    customer: form.customer,
    plan: form.plan.trim(),
    start_date: form.start_date,
  })
}
</script>
