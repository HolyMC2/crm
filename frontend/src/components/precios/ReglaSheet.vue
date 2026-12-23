<template>
  <!-- A new discount: how much off, on what, from how many and for whom. Its
       name writes itself from that. It is kept off until someone turns it on. -->
  <BottomSheet
    :open="open"
    :title="__('New discount', null, 'Ventas recurrentes')"
    @update:open="(value) => emit('update:open', value)"
  >
    <form class="space-y-3" data-regla @submit.prevent="save">
      <Field
        v-model="form.discount_pct"
        type="number"
        :label="__('Percent off', null, 'Ventas recurrentes')"
        inputmode="decimal"
        min="0"
        max="95"
        step="0.5"
        :error="
          wrong
            ? __(
                'Type a percent above 0, up to 95.',
                null,
                'Ventas recurrentes',
              )
            : ''
        "
        data-regla-descuento
      />
      <ChipGroup
        v-model="form.apply_on"
        :label="__('On', null, 'Ventas recurrentes')"
        :options="ON"
        :allow-empty="false"
      />
      <FilterLink
        v-if="LINKED[form.apply_on]"
        :key="form.apply_on"
        :model-value="form.item_or_group"
        :chosen-title="form.targetName"
        :doctype="LINKED[form.apply_on]"
        :label="ON.find((o) => o.value === form.apply_on).label"
        :clear-label="__('Tap to change it', null, 'Ventas recurrentes')"
        @update:model-value="
          (value, title) =>
            Object.assign(form, { item_or_group: value, targetName: title })
        "
      />
      <div class="grid grid-cols-2 gap-3">
        <Field
          v-model="form.min_qty"
          type="number"
          :label="__('From how many', null, 'Ventas recurrentes')"
          min="0"
          data-regla-desde
        />
        <Field
          v-model="form.max_qty"
          type="number"
          :label="__('Up to how many', null, 'Ventas recurrentes')"
          :placeholder="__('No limit', null, 'Ventas recurrentes')"
          min="0"
          :error="
            crossed
              ? __(
                  'It must be more than the first one.',
                  null,
                  'Ventas recurrentes',
                )
              : ''
          "
          data-regla-hasta
        />
      </div>
      <ChipGroup
        v-model="form.who"
        :label="__('For', null, 'Ventas recurrentes')"
        :options="WHO"
        :allow-empty="false"
      />
      <FilterLink
        v-if="form.who"
        :key="form.who"
        :model-value="form.whoName"
        :chosen-title="form.whoTitle"
        :doctype="form.who"
        :label="WHO.find((o) => o.value === form.who).label"
        :clear-label="__('Tap to change it', null, 'Ventas recurrentes')"
        @update:model-value="
          (value, title) =>
            Object.assign(form, { whoName: value, whoTitle: title })
        "
      />
      <Switch
        v-model="form.dated"
        :label="__('Only between two dates', null, 'Ventas recurrentes')"
      />
      <template v-if="form.dated">
        <DateField
          v-model="form.valid_from"
          :label="__('From the day', null, 'Ventas recurrentes')"
        />
        <DateField
          v-model="form.valid_upto"
          :label="__('Until the day', null, 'Ventas recurrentes')"
        />
      </template>
      <Field
        v-model="form.titulo"
        :label="__('Name', null, 'Ventas recurrentes')"
        :placeholder="name"
        data-regla-nombre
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
        :label="missing || __('Save it turned off', null, 'Ventas recurrentes')"
        :disabled="!!missing"
        data-regla-guardar
        @click="save"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, reactive, watch } from 'vue'
import {
  BottomSheet,
  Button,
  ChipGroup,
  DateField,
  Field,
  Switch,
} from '@/components/ui'
import FilterLink from '@/components/documentos/FilterLink.vue'
import { percent, target, terms } from './reglas'

const props = defineProps({
  open: { type: Boolean, default: false },
  problem: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'save'])

const ON = [
  { value: 'Item Code', label: __('Product', null, 'Ventas recurrentes') },
  { value: 'Item Group', label: __('Group', null, 'Ventas recurrentes') },
  { value: 'Brand', label: __('Brand', null, 'Ventas recurrentes') },
  {
    value: 'Transaction',
    label: __('The whole sale', null, 'Ventas recurrentes'),
  },
]
const LINKED = {
  'Item Code': 'Item',
  'Item Group': 'Item Group',
  Brand: 'Brand',
}
const WHO = [
  { value: '', label: __('Everyone', null, 'Ventas recurrentes') },
  { value: 'Customer', label: __('Customer', null, 'Ventas recurrentes') },
  {
    value: 'Customer Group',
    label: __('Customer group', null, 'Ventas recurrentes'),
  },
]
const EMPTY = {
  titulo: '',
  discount_pct: '10',
  apply_on: 'Item Code',
  item_or_group: '',
  targetName: '',
  min_qty: '1',
  max_qty: '',
  who: '',
  whoName: '',
  whoTitle: '',
  dated: false,
  valid_from: '',
  valid_upto: '',
}
const form = reactive({ ...EMPTY })
watch(
  () => props.open,
  (on) => {
    if (on && !props.problem) Object.assign(form, EMPTY)
  },
)
watch(
  () => form.apply_on,
  () => Object.assign(form, { item_or_group: '', targetName: '' }),
)
watch(
  () => form.who,
  () => Object.assign(form, { whoName: '', whoTitle: '' }),
)

const percentOff = computed(() => Number(form.discount_pct))
const wrong = computed(
  () =>
    form.discount_pct !== '' &&
    !(percentOff.value > 0 && percentOff.value <= 95),
)
const crossed = computed(
  () =>
    Number(form.max_qty || 0) > 0 &&
    Number(form.max_qty) < Number(form.min_qty || 0),
)
const missing = computed(() => {
  if (wrong.value || form.discount_pct === '')
    return __('Set the percent', null, 'Ventas recurrentes')
  if (LINKED[form.apply_on] && !form.item_or_group)
    return __('Choose what it is on', null, 'Ventas recurrentes')
  if (form.who && !form.whoName)
    return __('Choose who it is for', null, 'Ventas recurrentes')
  if (crossed.value)
    return __('Check the quantities', null, 'Ventas recurrentes')
  return ''
})
const rule = computed(() => ({
  apply_on: form.apply_on,
  item_or_group:
    form.apply_on === 'Transaction' ? '' : String(form.item_or_group || ''),
  min_qty: Number(form.min_qty || 0),
  max_qty: Number(form.max_qty || 0),
  customer: form.who === 'Customer' ? form.whoName : '',
  customer_group: form.who === 'Customer Group' ? form.whoName : '',
  valid_from: form.dated ? form.valid_from : '',
  valid_upto: form.dated ? form.valid_upto : '',
}))
// The name writes itself with what things are called, not with their keys.
const name = computed(() => {
  const named = {
    ...rule.value,
    target_names: form.item_or_group
      ? [form.targetName || form.item_or_group]
      : [],
    customer: rule.value.customer && (form.whoTitle || form.whoName),
    customer_group:
      rule.value.customer_group && (form.whoTitle || form.whoName),
  }
  return [
    __(
      '{0} off {1}',
      [percent(form.discount_pct), target(named)],
      'Ventas recurrentes',
    ),
    terms(named),
  ]
    .filter(Boolean)
    .join(', ')
})
function save() {
  if (missing.value) return
  emit('save', {
    ...rule.value,
    titulo: form.titulo.trim() || name.value.slice(0, 140),
    discount_pct: percentOff.value,
  })
}
</script>
