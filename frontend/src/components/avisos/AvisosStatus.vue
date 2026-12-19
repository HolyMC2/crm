<template>
  <!-- What the last tap did (or why it failed), with its Undo while it has one. -->
  <p
    v-if="actions.status.value"
    role="status"
    class="flex items-center gap-2 rounded-6 px-3 py-2 text-sm"
    :class="
      actions.status.value.error
        ? 'bg-surface-red-1 text-ink-red-7'
        : 'bg-surface-gray-2 text-ink-gray-8'
    "
  >
    <span class="flex-1">{{ actions.status.value.text }}</span>
    <Button
      v-if="actions.status.value.undo"
      variant="ghost"
      :label="__('Undo')"
      @click="actions.undo()"
    />
  </p>
</template>
<script setup>
defineProps({
  /** useAvisosActions(): its status and undo. */
  actions: { type: Object, required: true },
})
</script>
