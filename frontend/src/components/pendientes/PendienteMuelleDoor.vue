<!--
  The pendiente's door to Muelle, in its action row (the phone's dock covers the
  shell's command bar and its sparkle). «Que lo haga Muelle» hands the pendiente
  to the assistant, which works it in the person's conversation; «Pregúntale a
  Muelle» opens the conversation with this pendiente as its screen. Shows only
  when the assistant is on for this person.
-->
<template>
  <Dropdown v-if="assistantOn" :options="options">
    <Button
      class="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8"
      :icon="LucideSparkles"
      :aria-label="__('Muelle')"
      :title="__('Muelle')"
      :disabled="disabled"
      data-testid="pendiente-muelle"
      @pointerenter="warmAssistant"
      @focus="warmAssistant"
    />
  </Dropdown>
</template>

<script setup>
import { computed } from 'vue'
import { Button, Dropdown } from 'frappe-ui'
import {
  assistantOn,
  warmAssistant,
} from '@/components/assistant/assistantDoor'
import { muelleOpen } from '@/components/pendientes/pendienteMuelle'
import LucideSparkles from '~icons/lucide/sparkles'
import LucideMessageCircle from '~icons/lucide/message-circle'
import LucideBot from '~icons/lucide/bot'

const props = defineProps({
  row: { type: Object, required: true },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['hand', 'chat'])

const options = computed(() => {
  const open = props.row.status === 'Open' && !props.row.cancelled
  const first = muelleOpen(props.row.muelle)
    ? {
        label: __('See how Muelle is doing'),
        icon: LucideBot,
        onClick: () => emit('chat'),
      }
    : open
      ? {
          label: __('Let Muelle do it'),
          icon: LucideBot,
          onClick: () => emit('hand'),
        }
      : null
  return [
    ...(first ? [first] : []),
    {
      label: __('Ask Muelle about it'),
      icon: LucideMessageCircle,
      onClick: () => emit('chat'),
    },
  ]
})
</script>
