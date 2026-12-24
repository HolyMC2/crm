<!-- A held message on a phone, as WhatsApp opens it: the reactions, what can be
     done with it, and who sent it and when. -->
<template>
  <BottomSheet v-model:open="open" :aria-label="__('Mensaje')">
    <div
      ref="mark"
      class="flex justify-between pb-2"
      data-testid="chat-reactions"
    >
      <button
        v-for="e in REACTIONS"
        :key="e"
        type="button"
        class="press flex size-12 items-center justify-center rounded-full text-[1.75rem] leading-none"
        :class="
          menu.message.reaction === e &&
          'bg-[var(--muelle-secondary-container)]'
        "
        :aria-label="__('Reaccionar') + ' ' + e"
        @click="react(e)"
      >
        {{ e }}
      </button>
    </div>
    <button
      v-for="o in menu.options"
      :key="o.label"
      type="button"
      class="state-layer flex min-h-12 w-full items-center gap-4 rounded-5 px-2 text-left text-base text-ink-gray-9 disabled:opacity-50"
      :disabled="o.disabled"
      @click="run(o)"
    >
      <span
        :class="[o.icon, 'size-5 flex-none text-ink-gray-7']"
        aria-hidden="true"
      />
      {{ o.label }}
    </button>
    <p class="px-2 pt-2 text-sm text-ink-gray-6">
      {{ menu.at }}
      <span v-if="menu.status" class="block">{{ menu.status }}</span>
      <span v-if="menu.sentBy" class="block">{{ menu.sentBy }}</span>
    </p>
  </BottomSheet>
</template>

<script setup>
import { ref } from 'vue'
import { BottomSheet } from '@/components/ui'
import { afterSheet } from './afterSheet'

defineProps({
  /** `{ message, options, at, status, sentBy }` (WhatsAppBubble's «menu»). */
  menu: { type: Object, required: true },
})
const emit = defineEmits(['react'])
const open = defineModel('open', { type: Boolean, default: false })

// WhatsApp's own six
const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏']

const mark = ref(null)
function react(emoji) {
  open.value = false
  emit('react', emoji)
}
function run(option) {
  // «Copiar» needs the tap; «Responder» takes the field, so it waits
  if (option.now) option.onClick()
  else afterSheet(mark.value, option.onClick)
  open.value = false
}
</script>
