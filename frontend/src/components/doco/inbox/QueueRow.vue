<template>
  <!-- A row of the Bandeja's groups in the conversation rows' shape: a grey
       disc with the initials (an icon when there is no name), the title once
       with its time, one line under it. #chip holds a state only when it sets
       the row apart from its neighbours. The pointer's layer is a
       background-image, so the selected row keeps its container under it.
       The caller's role, tabindex and data-* land on the button. -->
  <button
    type="button"
    class="state-layer mb-1 flex w-full items-center gap-3 rounded-[11px] py-2 pl-[14px] pr-[11px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-4"
    :class="
      selected
        ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
        : ''
    "
  >
    <span
      class="flex size-12 flex-none items-center justify-center rounded-full text-[0.9375rem] font-semibold"
      :class="avatarClass(name)"
      aria-hidden="true"
    >
      <template v-if="name">{{ initials(name) }}</template>
      <span v-else :class="[icon, 'size-5']" />
    </span>
    <span class="flex min-w-0 flex-1 flex-col">
      <span class="flex min-w-0 items-center gap-2">
        <span
          class="min-w-0 flex-1 truncate text-[1rem] font-semibold text-ink-gray-9"
          data-queue-row-title
          >{{ title }}</span
        >
        <span v-if="channel" class="sr-only">{{ channel }}</span>
        <span class="flex-none text-[0.75rem] text-ink-gray-5">{{ meta }}</span>
      </span>
      <span
        v-if="subtitle || $slots.chip"
        class="mt-0.5 flex min-w-0 items-center gap-2"
      >
        <span
          class="min-w-0 flex-1 truncate text-[0.875rem] text-ink-gray-6"
          data-queue-row-subtitle
          >{{ subtitle }}</span
        >
        <slot name="chip" />
      </span>
    </span>
  </button>
</template>

<script setup>
import { avatarClass, initials } from '@/composables/crmFormat'

defineProps({
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  /** The time on the title's line («11d»). */
  meta: { type: String, default: '' },
  /** A person's name: its initials fill the disc. */
  name: { type: String, default: '' },
  /** A literal lucide mask class for the disc when there is no name. */
  icon: { type: String, default: 'lucide-phone' },
  /** The channel's name, for a screen reader only («WhatsApp»). */
  channel: { type: String, default: '' },
  selected: { type: Boolean, default: false },
})
</script>
