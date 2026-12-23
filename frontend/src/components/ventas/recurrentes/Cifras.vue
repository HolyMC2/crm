<template>
  <!-- The page's figures in one tonal strip. A figure with a queue behind it
       is a button that filters the list under it. -->
  <div
    class="grid grid-cols-3 gap-1 rounded-7 bg-surface-gray-1 p-1"
    data-cifras
  >
    <template v-for="item in items" :key="item.key">
      <button
        v-if="item.pressed !== undefined"
        type="button"
        class="press flex min-w-0 flex-col justify-between rounded-6 px-2 py-2 text-left sm:px-3"
        :class="
          item.pressed
            ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
            : 'text-[var(--muelle-on-surface-variant)]'
        "
        :aria-pressed="String(item.pressed)"
        :data-cifra="item.key"
        @click="emit('pick', item.key)"
      >
        <span class="break-words text-sm leading-snug">{{ item.label }}</span>
        <span
          class="num break-words text-lg font-semibold leading-snug"
          :class="TONE[item.tone] || TONE.neutral"
          >{{ item.value }}</span
        >
      </button>
      <div
        v-else
        class="flex min-w-0 flex-col justify-between px-2 py-2 text-[var(--muelle-on-surface-variant)]"
        :data-cifra="item.key"
      >
        <span class="break-words text-sm leading-snug">{{ item.label }}</span>
        <span
          class="num break-words text-lg font-semibold leading-snug"
          :class="TONE[item.tone] || TONE.neutral"
          >{{ item.value }}</span
        >
      </div>
    </template>
  </div>
</template>
<script setup>
defineProps({
  /** [{ key, label, value, tone?, pressed? }]; `pressed` makes it a filter. */
  items: { type: Array, required: true },
})
const emit = defineEmits(['pick'])
const TONE = {
  neutral: 'text-ink-gray-9',
  danger: 'text-ink-red-7',
  warning: 'text-ink-amber-8',
  success: 'text-ink-green-8',
}
</script>
