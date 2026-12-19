<template>
  <!-- Done and cancelled pendientes fold away under the open ones (Tasks). -->
  <div v-if="count || more">
    <button
      type="button"
      class="c-task-fold state-layer"
      :aria-expanded="open"
      data-testid="followups-done-toggle"
      @click="open = !open"
    >
      <Icon :icon="open ? 'chevron-down' : 'chevron-right'" class="h-4 w-4" />
      Completados ({{ count }}{{ more ? '+' : '' }})
    </button>
    <slot v-if="open" />
  </div>
</template>
<script setup>
import Icon from '@/components/Icon.vue'
defineProps({ count: { type: Number, default: 0 }, more: Boolean })
const open = defineModel('open', { type: Boolean, default: false })
</script>
