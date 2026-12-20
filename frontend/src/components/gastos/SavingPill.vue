<template>
  <!-- A write saving where its step was («Reembolsando…», «Pagando…»), until
       the server says. -->
  <span
    role="status"
    class="inline-flex min-h-12 items-center gap-2 rounded-full bg-surface-blue-1 px-5 text-base-medium text-ink-blue-9"
  >
    <span class="lucide-loader-circle size-5 animate-spin" aria-hidden="true" />
    {{ label }}
  </span>
</template>
<script setup>
defineProps({ label: { type: String, required: true } })
</script>
