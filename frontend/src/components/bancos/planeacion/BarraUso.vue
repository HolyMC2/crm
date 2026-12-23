<template>
  <!-- How much of a plan is used, with a mark where today should be. -->
  <span
    role="progressbar"
    class="relative block h-2 w-full rounded-full bg-surface-gray-4"
    :aria-label="label"
    :aria-valuenow="Math.min(100, Math.round(used))"
    aria-valuemin="0"
    aria-valuemax="100"
  >
    <span
      class="absolute inset-y-0 left-0 rounded-full"
      :class="FILL[state] || FILL.within"
      :style="{ width: `${Math.min(100, Math.max(0, used))}%` }"
    />
    <span
      v-if="pace > 0 && pace < 99.5"
      class="absolute -inset-y-1 w-0.5 rounded-full bg-surface-gray-7"
      :style="{ left: `${pace}%` }"
      data-pace
    />
  </span>
</template>

<script setup>
defineProps({
  used: { type: Number, default: 0 },
  // percent of the plan the calendar has reached; 0 or 100 draws no mark
  pace: { type: Number, default: 0 },
  state: { type: String, default: 'within' },
  label: { type: String, default: '' },
})
const FILL = {
  within: 'bg-surface-gray-7',
  goal: 'bg-surface-green-5',
  near: 'bg-surface-amber-5',
  over: 'bg-surface-red-5',
}
</script>
