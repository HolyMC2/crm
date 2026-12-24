<!-- The chat's one star: everything Muelle can do with this conversation, each
     by what it does (there were three stars, and nobody could tell them apart).
     With a draft it leads with what it can do to those words. A menu with a
     mouse, a sheet on a phone. Nothing here sends: the person does. -->
<template>
  <Dropdown
    v-if="groups.length && !isMobile"
    :options="groups"
    side="top"
    align="end"
  >
    <button
      type="button"
      class="chat-tool"
      :title="busy ? __('Pensando…') : __('Muelle te ayuda')"
      :aria-label="__('Muelle te ayuda')"
      data-testid="chat-muelle"
      @pointerenter="warm"
      @mousedown.prevent
    >
      <span
        class="lucide-sparkles size-5"
        :class="busy && 'animate-pulse'"
        aria-hidden="true"
      />
    </button>
  </Dropdown>
  <template v-else-if="groups.length">
    <button
      type="button"
      class="chat-tool"
      :title="busy ? __('Pensando…') : __('Muelle te ayuda')"
      :aria-label="__('Muelle te ayuda')"
      data-testid="chat-muelle"
      @pointerdown="warm"
      @click="show"
    >
      <span
        class="lucide-sparkles size-5"
        :class="busy && 'animate-pulse'"
        aria-hidden="true"
      />
    </button>
    <BottomSheet
      v-if="mounted"
      v-model:open="open"
      :title="__('Muelle te ayuda')"
    >
      <section
        v-for="g in groups"
        :key="g.group"
        ref="mark"
        class="pb-2"
        :aria-label="g.group"
      >
        <p class="px-2 pb-0.5 pt-1 text-sm font-medium text-ink-gray-6">
          {{ g.group }}
        </p>
        <button
          v-for="o in g.options"
          :key="o.label"
          type="button"
          class="state-layer flex min-h-12 w-full items-center gap-4 rounded-5 px-2 text-left text-base text-ink-gray-9"
          @click="run(o)"
        >
          <span
            :class="[o.icon, 'size-5 flex-none text-ink-gray-7']"
            aria-hidden="true"
          />
          {{ o.label }}
        </button>
      </section>
    </BottomSheet>
  </template>
</template>

<script setup>
import { computed, defineAsyncComponent, ref } from 'vue'
import { Dropdown } from 'frappe-ui'
import { warmAssistant } from '@/components/assistant/assistantDoor'
import { afterSheet } from './afterSheet'
import { isMobile } from '@/composables/breakpoint'
import { openThreadTool, threadTools } from '@/composables/inbox'

const BottomSheet = defineAsyncComponent(
  () => import('@/components/ui/BottomSheet.vue'),
)

const props = defineProps({
  /** What it can do to the draft: `[{ label, icon, onClick }]`, none without one. */
  draft: { type: Array, default: () => [] },
  /** What the field itself offers for this chat (the short answers to pick from). */
  field: { type: Array, default: () => [] },
  busy: { type: Boolean, default: false },
})

const tool = (t) => ({
  label: t.label,
  icon: t.icon,
  onClick: () => openThreadTool(t.key),
})
const groups = computed(() =>
  [
    { group: __('Tu texto'), options: props.draft },
    {
      group: __('Este chat'),
      options: [
        ...props.field,
        ...threadTools.value.filter((t) => !t.does).map(tool),
      ],
    },
    {
      group: __('Que Muelle lo haga'),
      options: threadTools.value.filter((t) => t.does).map(tool),
    },
  ].filter((g) => g.options.length),
)

// The assistant's files, ahead of the pick that opens it.
function warm() {
  if (threadTools.value.some((t) => t.does)) warmAssistant()
}

const mark = ref(null)
const mounted = ref(false)
const open = ref(false)
function show() {
  mounted.value = true
  open.value = true
}
function run(option) {
  afterSheet(mark.value?.[0], option.onClick)
  open.value = false
}
</script>
