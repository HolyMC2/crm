<!--
  How Muelle's encargo about this pendiente goes (doco pendientes/muelle.py):
  working, its question, a proposal to decide, paused or done. The chat is one
  tap away; a paused or stopped one goes on with «Seguir».
-->
<template>
  <section
    v-if="line"
    role="status"
    class="mt-4 flex items-start gap-3 rounded-6 p-3"
    :class="TONES[line.tone]"
    data-testid="pendiente-muelle-status"
  >
    <span
      class="mt-0.5 size-5 flex-none"
      :class="
        line.tone === 'working'
          ? 'lucide-loader-circle animate-spin motion-reduce:animate-none'
          : 'lucide-sparkles'
      "
      aria-hidden="true"
    />
    <div class="min-w-0 flex-1">
      <p class="text-base font-medium">{{ line.title }}</p>
      <p
        v-if="line.detail"
        class="mt-0.5 whitespace-pre-line text-sm [overflow-wrap:break-word]"
      >
        {{ line.detail }}
      </p>
      <div class="mt-2 flex flex-wrap gap-2">
        <Button
          v-if="line.action === 'continue'"
          variant="solid"
          class="min-h-11 sm:min-h-8"
          :label="__('Continue', null, 'Encargo')"
          :loading="continuing"
          :disabled="disabled"
          data-testid="pendiente-muelle-continue"
          @click="emit('continue')"
        />
        <Button
          class="min-h-11 sm:min-h-8"
          :variant="
            line.action && line.action !== 'continue' ? 'solid' : 'subtle'
          "
          :label="chatLabel"
          data-testid="pendiente-muelle-chat"
          @pointerenter="warmAssistant"
          @focus="warmAssistant"
          @click="emit('chat')"
        />
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { Button } from 'frappe-ui'
import { warmAssistant } from '@/components/assistant/assistantDoor'
import { muelleLine } from '@/components/pendientes/pendienteMuelle'

const props = defineProps({
  muelle: { type: Object, default: null },
  continuing: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['chat', 'continue'])

// Literal classes: a class built at runtime is never generated.
const TONES = {
  working: 'bg-surface-blue-1 text-ink-blue-8',
  waiting: 'bg-surface-gray-2 text-ink-gray-8',
  ask: 'bg-surface-amber-1 text-ink-amber-8',
  stopped: 'bg-surface-amber-1 text-ink-amber-8',
  done: 'bg-surface-green-1 text-ink-green-8',
}

const line = computed(() => muelleLine(props.muelle))
const chatLabel = computed(() => {
  if (line.value?.action === 'answer') return __('Answer', null, 'Muelle')
  if (line.value?.action === 'review') return __('Review', null, 'Muelle')
  return __('Open chat')
})
</script>
