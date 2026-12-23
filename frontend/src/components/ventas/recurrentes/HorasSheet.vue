<template>
  <!-- Hours worked on a project. The amount to invoice reads back as it is
       typed; «Guardar» closes at once and a refusal opens it again as it was. -->
  <BottomSheet
    :open="open"
    :title="__('Log hours', null, 'Ventas recurrentes')"
    :subtitle="project?.project_name || ''"
    :dismissible="!form.hours"
    @update:open="(value) => emit('update:open', value)"
  >
    <form class="space-y-3" data-horas @submit.prevent="save">
      <Field
        v-if="projects.length"
        :model-value="project?.name || ''"
        type="select"
        :label="__('Project', null, 'Ventas recurrentes')"
        :options="projects"
        data-proyecto
        @update:model-value="(value) => emit('project', value)"
      />
      <Field
        v-model="form.hours"
        type="number"
        :label="__('Hours', null, 'Ventas recurrentes')"
        inputmode="decimal"
        step="0.25"
        min="0"
        :error="
          badHours
            ? __('Type how many hours, above zero.', null, 'Ventas recurrentes')
            : ''
        "
        required
        data-autofocus
        data-horas-campo
      />
      <Field
        v-model="form.activity_type"
        type="select"
        :label="__('Work', null, 'Ventas recurrentes')"
        :options="activities.map((name) => ({ value: name, label: name }))"
      />
      <DateField
        v-model="form.date"
        :label="__('Day', null, 'Ventas recurrentes')"
        required
      />
      <Switch
        v-model="form.billable"
        :label="__('Charge them to the customer', null, 'Ventas recurrentes')"
        data-cobrables
      />
      <div class="grid grid-cols-2 gap-3">
        <Field
          v-if="form.billable"
          v-model="form.billing_rate"
          type="money"
          :label="__('Price per hour', null, 'Ventas recurrentes')"
          :currency="currency"
          data-tarifa
        />
        <Field
          v-if="costs"
          v-model="form.costing_rate"
          type="money"
          :label="__('Cost per hour', null, 'Ventas recurrentes')"
          :currency="currency"
          data-costo
        />
      </div>
      <Field
        v-model="form.description"
        type="textarea"
        :label="__('What was done', null, 'Ventas recurrentes')"
        :rows="2"
      />
      <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
        {{ problem }}
      </p>
    </form>
    <template #actions>
      <Button
        :label="__('Cancel', null, 'Ventas recurrentes')"
        @click="emit('update:open', false)"
      />
      <Button
        variant="solid"
        :label="
          toInvoice
            ? __(
                'Save, {0} to invoice',
                [formatMoney(toInvoice, currency)],
                'Ventas recurrentes',
              )
            : __('Save hours', null, 'Ventas recurrentes')
        "
        :disabled="!(Number(form.hours) > 0) || !project"
        data-guardar
        @click="save"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { BottomSheet, Button, DateField, Field, Switch } from '@/components/ui'
import { formatMoney } from '@/utils/display'

const props = defineProps({
  open: { type: Boolean, default: false },
  project: { type: Object, default: null },
  /** The projects to pick from when it was opened with none in hand. */
  projects: { type: Array, default: () => [] },
  activities: { type: Array, default: () => [] },
  currency: { type: String, default: '' },
  today: { type: String, default: '' },
  /** What the work costs the shop may be seen (and typed). */
  costs: { type: Boolean, default: true },
  problem: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'project', 'save'])

const form = reactive({
  hours: '',
  activity_type: '',
  date: '',
  billable: true,
  billing_rate: '',
  costing_rate: '',
  description: '',
})
const badHours = ref(false)
const toInvoice = computed(() =>
  form.billable
    ? Number(form.hours || 0) * Number(form.billing_rate || 0) || 0
    : 0,
)
// A refusal opens it again with what was typed.
watch(
  () => props.open,
  (on) => {
    if (!on || props.problem) return
    badHours.value = false
    Object.assign(form, {
      hours: '',
      activity_type: props.activities[0] || '',
      date: props.today,
      billable: true,
      billing_rate: '',
      costing_rate: '',
      description: '',
    })
  },
  { immediate: true },
)
function save() {
  badHours.value = !(Number(form.hours) > 0)
  if (badHours.value || !props.project) return
  emit('save', {
    hours: Number(form.hours),
    activity_type: form.activity_type,
    description: form.description,
    billable: form.billable ? 1 : 0,
    billing_rate: form.billable ? Number(form.billing_rate || 0) : 0,
    costing_rate: Number(form.costing_rate || 0),
    date: form.date || undefined,
  })
}
</script>
