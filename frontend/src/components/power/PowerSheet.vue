<template>
  <!-- One container for a power app's forms: the kit's sheet on a phone (big
       tap targets, the actions at the thumb), a dialog on wider screens. A
       navigation closes the kit's sheets: a page that also changes its address
       does that first. -->
  <BottomSheet
    v-if="phone"
    :open="modelValue"
    :title="title"
    :subtitle="subtitle"
    @update:open="(value) => $emit('update:modelValue', value)"
  >
    <div ref="form" class="space-y-3 text-base" :data-power-sheet="kind">
      <slot />
    </div>
    <!-- Full width at the foot, 44 px each (their own min-h-11). -->
    <template v-if="$slots.actions" #actions>
      <slot name="actions" />
    </template>
  </BottomSheet>
  <Dialog
    v-else
    :model-value="modelValue"
    :title="title"
    :size="size"
    @update:model-value="(value) => $emit('update:modelValue', value)"
  >
    <template #default>
      <div class="space-y-3 text-base" :data-power-sheet="kind">
        <p v-if="subtitle" class="text-sm text-ink-gray-6">{{ subtitle }}</p>
        <slot />
      </div>
    </template>
    <template #actions>
      <div class="flex flex-wrap justify-end gap-2">
        <slot name="actions" />
      </div>
    </template>
  </Dialog>
</template>
<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'
import { Dialog } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'
import { reducedMotion } from '@/components/ui/swipe'
import { isMobile } from '@/composables/breakpoint'
import { scrollWithin } from '@/utils/scrollWithin'

defineProps({
  modelValue: { type: Boolean, default: false },
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  size: { type: String, default: 'md' },
  kind: { type: String, default: '' },
})
defineEmits(['update:modelValue'])
const phone = isMobile

// A form says how a press went at its end (a refusal, what is missing, «copied»),
// and its buttons stay at the foot: in a long form that line would be out of
// sight. What a press brings is shown; typing or ticking never moves the form.
const MESSAGE = '[role="alert"], [role="status"]'
const form = ref(null)
let pressed = false
let answers = null
function messageOf({ target, addedNodes }) {
  // A new text in a message already there, or a message that arrives.
  const at =
    target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement
  const same = at?.closest(MESSAGE)
  if (same) return same
  return [...addedNodes]
    .filter((node) => node.nodeType === Node.ELEMENT_NODE)
    .map((node) =>
      node.matches(MESSAGE) ? node : node.querySelector('[role="alert"]'),
    )
    .filter(Boolean)
    .pop()
}
function showAnswer(changes) {
  if (!pressed) return
  const message = changes.map(messageOf).filter(Boolean).pop()
  if (message?.isConnected)
    scrollWithin(message, {
      block: 'nearest',
      behavior: reducedMotion() ? 'auto' : 'smooth',
    })
}
watch(
  form,
  (el) => {
    answers?.disconnect()
    pressed = false
    if (!el) return
    const sheet = el.closest('[data-ui-sheet]')
    sheet?.addEventListener('click', () => (pressed = true), true)
    sheet?.addEventListener('input', () => (pressed = false), true)
    answers = new MutationObserver(showAnswer)
    answers.observe(el, { childList: true, characterData: true, subtree: true })
  },
  { flush: 'post' },
)
onBeforeUnmount(() => answers?.disconnect())
</script>
