<!-- The phone's line about the messages the server has not answered, on every page while
     one waits. A tap opens them (OutboxDialog). The desk says it in the top bar
     (ShellStatus). -->
<template>
  <button
    v-if="outboxWaiting.length"
    type="button"
    class="state-layer flex min-h-11 w-full flex-none items-center gap-2 px-4 py-2 text-left text-sm font-medium"
    :class="
      outboxHeld
        ? 'bg-surface-red-1 text-ink-red-8'
        : 'bg-surface-gray-2 text-ink-gray-8'
    "
    :aria-busy="outboxFlushing ? 'true' : undefined"
    data-testid="outbox-strip"
    @click="openOutbox()"
  >
    <span
      :class="[
        outboxFlushing
          ? 'lucide-loader-circle animate-spin'
          : outboxHeld
            ? 'lucide-triangle-alert'
            : 'lucide-send',
        'size-4 flex-none',
      ]"
      aria-hidden="true"
    />
    <span class="min-w-0 flex-1" role="status">{{ words }}</span>
    <span class="lucide-chevron-right size-4 flex-none" aria-hidden="true" />
  </button>
</template>

<script setup>
import { computed } from 'vue'
import {
  openOutbox,
  outboxFlushing,
  outboxHeld,
  outboxWaiting,
} from '@/composables/outbox'

const words = computed(() => {
  if (outboxFlushing.value) return __('Sending…')
  const held = outboxHeld.value
  if (held)
    return held === 1
      ? __('1 message was not sent')
      : __('{0} messages were not sent', [held])
  return outboxWaiting.value.length === 1
    ? __('1 message waiting to send')
    : __('{0} messages waiting to send', [outboxWaiting.value.length])
})
</script>
