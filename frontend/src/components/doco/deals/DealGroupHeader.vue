<!--
  One collapsible group header in the deals list.

  `exact` is the honest bit: the stage groups carry the server's filtered count,
  every other dimension is counted off the rows that are loaded, so the header
  says «cargados» instead of pretending to be the total.
-->
<template>
  <button
    type="button"
    class="flex w-full items-center border-b border-outline-gray-1 bg-surface-gray-2 py-1.5 text-left hover:bg-surface-gray-3"
    :aria-expanded="!collapsed"
    @click="$emit('toggle')"
  >
    <!-- the row grid side-scrolls; the group's identity stays at the left edge -->
    <span class="sticky left-0 flex min-w-0 items-center gap-2 px-5">
      <span
        class="w-3 flex-none text-[0.625rem] text-ink-gray-5"
        aria-hidden="true"
        >{{ collapsed ? '▸' : '▾' }}</span
      >
      <!-- a stage's colour is an ink class, a repair state's a hex -->
      <span v-if="color" v-bind="dotBinding(color)" />
      <span class="truncate text-[0.75rem] font-semibold text-ink-gray-8">{{
        label || emptyLabel
      }}</span>
      <span
        class="flex-none rounded-full bg-surface-gray-3 px-2 py-px text-[0.6875rem] font-semibold text-ink-gray-6"
        >{{ count }}</span
      >
      <span v-if="!exact" class="flex-none text-[0.6875rem] text-ink-gray-4">{{
        __('cargados')
      }}</span>
    </span>
  </button>
</template>

<script setup>
import { dotBinding } from '@/components/ui/chipClass'

defineProps({
  label: { type: String, default: '' },
  emptyLabel: { type: String, default: () => __('Sin asignar') },
  count: { type: Number, default: 0 },
  // false when the count only covers the loaded page
  exact: { type: Boolean, default: true },
  collapsed: { type: Boolean, default: false },
  color: { type: String, default: '' },
})
defineEmits(['toggle'])
</script>
