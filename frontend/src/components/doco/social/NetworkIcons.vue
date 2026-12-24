<!-- NetworkIcons — the networks of a post, one mark each; red on the one that did not take it, and in words for who cannot see it. -->
<template>
  <span v-if="networks.length" class="inline-flex flex-none items-center gap-1">
    <span
      v-for="n in networks"
      :key="n.key"
      class="inline-flex"
      :class="n.failed ? 'text-ink-red-8' : ''"
      :title="n.title"
      role="img"
      :aria-label="n.title"
    >
      <NetworkIcon :channel="n.key" :class="small ? '!size-3' : '!size-3.5'" />
    </span>
  </span>
</template>

<script setup>
import { computed } from 'vue'
import NetworkIcon from '@/components/doco/social/NetworkIcon.vue'
import { networksOf } from '@/composables/socialCalendar'

const props = defineProps({
  /** [{ channel, status }] */
  channels: { type: Array, default: () => [] },
  small: { type: Boolean, default: false },
})
const networks = computed(() => networksOf(props.channels))
</script>
