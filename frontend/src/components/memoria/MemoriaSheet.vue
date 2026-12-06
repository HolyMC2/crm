<!--
  One memory in a sheet: what the assistant must remember, its figure (only for who sees
  the money), and on an edit the date it was confirmed and whether it still holds. A new
  one asks for whom when the person may write the shop's.
-->
<template>
  <BottomSheet
    :open="open"
    :title="row ? __('Edit memory') : __('New memory')"
    :dismissible="!dirty"
    @update:open="$emit('update:open', $event)"
  >
    <div class="flex flex-col gap-3">
      <Field
        v-model="draft.texto"
        type="textarea"
        :label="__('What to remember')"
        data-autofocus
        data-testid="memoria-texto"
      />
      <Field
        v-if="money"
        v-model="draft.cifra"
        type="money"
        :currency="currency"
        :label="__('Amount it states')"
        data-testid="memoria-cifra"
      />
      <DateField
        v-if="row"
        v-model="draft.confirmada"
        :label="__('Confirmed on')"
      />
      <Switch
        v-if="row"
        v-model="draft.activa"
        :label="__('Still holds')"
      />
      <div
        v-if="!row && canAddShop"
        class="flex flex-wrap gap-2"
        role="radiogroup"
        :aria-label="__('Who it is for')"
      >
        <button
          v-for="option in scopes"
          :key="option.value"
          type="button"
          role="radio"
          :aria-checked="draft.alcance === option.value"
          :class="chipClass(draft.alcance === option.value)"
          @click="draft.alcance = option.value"
        >
          {{ option.label }}
        </button>
      </div>
      <ErrorMessage v-if="error" :message="error" />
    </div>
    <template #actions>
      <Button :label="__('Cancel')" @click="$emit('update:open', false)" />
      <Button
        variant="solid"
        :label="__('Save memory')"
        :disabled="!canSave(draft)"
        :loading="busy"
        data-testid="memoria-guardar"
        @click="$emit('save', { ...draft })"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { BottomSheet, DateField, Field, Switch, chipClass } from '@/components/ui'
import { Button, ErrorMessage } from 'frappe-ui'
import { computed, reactive, watch } from 'vue'
import { canSave, draftFrom } from './memoria'

const props = defineProps({
  open: { type: Boolean, default: false },
  row: { type: Object, default: null },
  money: { type: Boolean, default: false },
  currency: { type: String, default: '' },
  canAddShop: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
})
defineEmits(['update:open', 'save'])

const draft = reactive(draftFrom(null))
const scopes = [
  { value: 'tienda', label: __('Whole shop') },
  { value: 'mia', label: __('Only me') },
]
watch(
  () => [props.open, props.row],
  ([open]) => {
    if (!open) return
    Object.assign(draft, draftFrom(props.row))
    // who may not write the shop's memories keeps their own
    if (!props.row && !props.canAddShop) draft.alcance = 'mia'
  },
  { immediate: true },
)
const dirty = computed(() => {
  const start = draftFrom(props.row)
  return Object.keys(start).some((key) => String(start[key]) !== String(draft[key]))
})
</script>
