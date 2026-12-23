<template>
  <!-- How far a sale has come, one mark per step. -->
  <span
    class="flex w-20 gap-0.5"
    role="img"
    :aria-label="
      __('{0} of {1} steps done', [done, counted.length], 'Ventas recurrentes')
    "
    data-pasos-venta
  >
    <span
      v-for="stage in counted"
      :key="stage.key"
      class="h-1.5 flex-1 rounded-full"
      :class="FILL[stage.status] || 'bg-surface-gray-4'"
    />
  </span>
</template>
<script setup>
import { computed } from 'vue'

const props = defineProps({ stages: { type: Array, default: () => [] } })
const FILL = {
  completado: 'bg-surface-green-5',
  parcial: 'bg-surface-amber-5',
}
// An order taken without a quote has no quote step to miss.
const counted = computed(() =>
  props.stages.filter((stage) => !stage.direct_order),
)
const done = computed(
  () => counted.value.filter((stage) => stage.status === 'completado').length,
)
</script>
