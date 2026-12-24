<!-- What a chat can send besides words, as WhatsApp lays it out on a phone: a
     grid of tiles at the thumb. With a mouse the same list is the «+» menu. -->
<template>
  <BottomSheet v-model:open="open" :aria-label="__('Adjuntar')">
    <ul
      ref="mark"
      class="grid grid-cols-4 gap-x-2 gap-y-4 pb-2 pt-1 large-text:grid-cols-3 max-[359px]:grid-cols-3"
      data-testid="chat-attach"
    >
      <li v-for="o in options" :key="o.label">
        <button
          type="button"
          class="press flex w-full flex-col items-center gap-1.5"
          @click="run(o)"
        >
          <span
            class="flex h-12 w-full max-w-20 items-center justify-center rounded-full border border-outline-gray-2"
            :class="o.tone || 'text-ink-gray-7'"
          >
            <span :class="[o.icon, 'size-6']" aria-hidden="true" />
          </span>
          <span
            class="text-center text-[0.8125rem] leading-tight text-ink-gray-7"
            >{{ o.label }}</span
          >
        </button>
      </li>
    </ul>
  </BottomSheet>
</template>

<script setup>
import { ref } from 'vue'
import { BottomSheet } from '@/components/ui'
import { afterSheet } from './afterSheet'

defineProps({
  /**
   * `[{ label, icon, tone, onClick, file }]`, literal class names both; `file` for
   * one that opens the browser's picker.
   */
  options: { type: Array, default: () => [] },
})
const open = defineModel('open', { type: Boolean, default: false })

// The browser opens its picker only inside the tap, so that one runs at once; the
// rest wait for the sheet to go (afterSheet).
const mark = ref(null)
function run(option) {
  if (option.file) option.onClick()
  else afterSheet(mark.value, option.onClick)
  open.value = false
}
</script>
