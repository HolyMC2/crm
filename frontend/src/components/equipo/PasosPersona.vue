<template>
  <!-- A person's next steps as buttons: at most one filled. -->
  <div class="flex flex-wrap gap-2" data-testid="equipo-next">
    <button
      v-for="step in steps"
      :key="step.key"
      type="button"
      :class="['press', step.filled ? BTN.filled : BTN.tonal]"
      :disabled="!!busy"
      :data-step="step.key"
      @click="step.run()"
    >
      <span
        :class="[
          busy === step.key ? 'lucide-loader-circle animate-spin' : step.icon,
          'size-5',
        ]"
        aria-hidden="true"
      />
      {{ step.label }}
    </button>
  </div>
</template>
<script setup>
import { BTN } from '@/documentos/tools'

defineProps({
  // [{ key, label, icon, filled?, run }]
  steps: { type: Array, required: true },
  // the key of the step being saved
  busy: { type: String, default: '' },
})
</script>
