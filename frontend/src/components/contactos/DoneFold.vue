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
      <Icon
        icon="chevron-right"
        class="h-4 w-4 transition-transform duration-150"
        :class="open ? 'rotate-90' : ''"
        aria-hidden="true"
      />
      Completados ({{ count }}{{ more ? '+' : '' }})
    </button>
    <ExpandTransition>
      <div v-if="open"><slot /></div>
    </ExpandTransition>
  </div>
</template>
<script setup>
import Icon from '@/components/Icon.vue'
import { ExpandTransition } from '@/components/ui'
defineProps({ count: { type: Number, default: 0 }, more: Boolean })
const open = defineModel('open', { type: Boolean, default: false })
</script>
