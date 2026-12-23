<template>
  <div class="flex h-full min-h-0 min-w-0 flex-1">
    <aside
      v-if="aside"
      class="hidden w-[204px] shrink-0 overflow-y-auto border-r border-outline-gray-2 bg-surface-gray-1 px-3 py-5 sm:block"
      :aria-label="__('Lists of {0}', [title], 'Lista')"
    >
      <div class="px-3 pb-4 text-base font-semibold">{{ title }}</div>
      <!-- A rule sets the saved lists apart; their name is for a screen reader. -->
      <nav
        v-for="(group, index) in groups"
        :key="index"
        class="flex flex-col gap-1"
        :class="index ? 'mt-3 border-t border-outline-gray-2 pt-3' : ''"
        :aria-label="group.label"
      >
        <button
          v-for="entry in group.entries"
          :key="entry.value"
          class="state-layer flex min-h-11 items-center gap-2.5 rounded-6 px-3 py-1.5 text-left text-sm leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-outline-gray-4"
          :class="
            activeKey === entry.value
              ? 'bg-[var(--muelle-secondary-container)] font-semibold text-[var(--muelle-on-secondary-container)]'
              : 'text-ink-gray-7'
          "
          :aria-current="activeKey === entry.value ? 'page' : undefined"
          @click="$emit('select', entry.value)"
        >
          <Icon :icon="entry.icon || group.icon" class="h-4 w-4 shrink-0" />
          <span class="line-clamp-2 min-w-0 flex-1 break-words">{{
            entry.label
          }}</span>
          <span
            v-if="entry.count"
            class="num shrink-0 font-normal"
            data-entry-count
            >{{ entry.count }}</span
          >
        </button>
      </nav>
      <slot name="sidebar" />
    </aside>
    <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
      <slot />
    </div>
  </div>
</template>
<script setup>
import { computed } from 'vue'
import Icon from '@/components/Icon.vue'

const props = defineProps({
  title: { type: String, required: true },
  /** [{ value, label, icon?, count? }]: a count shows as a figure at the row's end, never inside the label. */
  entries: { type: Array, default: () => [] },
  activeKey: { type: String, default: '' },
  /** The same shape; a rule sets them apart from `entries`. */
  savedEntries: { type: Array, default: () => [] },
  /** What the saved ones are, for a screen reader. */
  savedLabel: { type: String, default: '' },
  /** false: no side column; the page shows its lists as chips and Vistas. */
  aside: { type: Boolean, default: true },
})
defineEmits(['select'])
const groups = computed(() =>
  [
    { label: props.title, icon: 'list', entries: props.entries },
    {
      label: props.savedLabel || props.title,
      icon: 'bookmark',
      entries: props.savedEntries,
    },
  ].filter((group) => group.entries.length),
)
</script>
