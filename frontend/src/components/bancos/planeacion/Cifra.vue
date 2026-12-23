<template>
  <!-- A label over its figure, for a sheet's summary. Lay them in a dl. -->
  <div>
    <dt class="text-sm text-[var(--muelle-on-surface-variant)]">{{ label }}</dt>
    <dd
      class="num text-xl font-semibold leading-tight"
      :class="
        tone === 'danger'
          ? 'text-ink-red-7'
          : tone === 'success'
            ? 'text-ink-green-8'
            : 'text-ink-gray-9'
      "
    >
      {{ value }}
    </dd>
  </div>
</template>

<script setup>
defineProps({
  label: { type: String, required: true },
  value: { type: String, default: '' },
  tone: { type: String, default: '' },
})
</script>
