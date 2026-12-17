<template>
  <!-- Cash in an open register or a safe: the reason and the signature. -->
  <div v-if="plan?.fields.length" class="flex flex-col gap-3 pb-3">
    <Field
      v-if="plan.fields.includes('reason')"
      :model-value="modelValue.reason"
      type="textarea"
      :rows="2"
      label="Motivo"
      placeholder="Ocho letras o más"
      :disabled="busy"
      data-testid="cancelar-motivo"
      @update:model-value="set('reason', $event)"
    />
    <Field
      v-if="plan.fields.includes('password')"
      :model-value="modelValue.password"
      type="password"
      label="Tu contraseña"
      autocomplete="current-password"
      :disabled="busy"
      data-testid="cancelar-contrasena"
      @update:model-value="set('password', $event)"
    />
  </div>
</template>
<script setup>
import { Field } from '@/components/ui'

const props = defineProps({
  plan: { type: Object, default: null },
  modelValue: {
    type: Object,
    default: () => ({ reason: '', password: '' }),
  },
  busy: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])

function set(key, value) {
  emit('update:modelValue', { ...props.modelValue, [key]: value })
}
</script>
