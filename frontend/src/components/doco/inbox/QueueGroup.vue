<template>
  <!-- One group above the Bandeja's conversations, folded to a door: the name,
       and the count. The doors share one line (the caller's
       flex-wrap row) so the first chat is near the top, and a tap opens the
       group's rows under them. The count takes the warning ink only while
       something in the group still needs an answer in time (`warm`). A
       group that is the whole list (`fold` off) shows its rows bare. -->
  <section class="contents" :data-cola-grupo="id">
    <button
      v-if="fold"
      type="button"
      class="press flex min-h-11 items-center sm:min-h-9"
      :aria-expanded="String(open)"
      :aria-controls="`cola-grupo-${id}`"
      data-cola-plegar
      @click="$emit('toggle')"
    >
      <span
        class="flex h-8 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[0.78125rem] font-medium sm:h-7"
        :class="
          open
            ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
            : 'bg-surface-gray-2 text-ink-gray-7'
        "
      >
        {{ label }}
        <span
          class="num font-semibold empty:hidden"
          :class="warm ? 'text-[var(--muelle-status-orange-ink)]' : ''"
          data-cola-cuenta
          >{{ count ?? '' }}</span
        >
        <span
          v-if="open"
          class="lucide-chevron-up size-3.5 flex-none"
          aria-hidden="true"
        />
      </span>
    </button>
    <div class="order-1 min-w-0 basis-full empty:hidden">
      <ExpandTransition>
        <div v-if="open || !fold" :id="`cola-grupo-${id}`" class="pt-0.5">
          <slot />
        </div>
      </ExpandTransition>
    </div>
  </section>
</template>

<script setup>
import ExpandTransition from '@/components/ui/ExpandTransition.vue'

defineProps({
  id: { type: String, required: true },
  label: { type: String, default: '' },
  /** Null while the group's rows have not been read. */
  count: { type: Number, default: null },
  open: { type: Boolean, default: false },
  warm: { type: Boolean, default: false },
  fold: { type: Boolean, default: true },
})
defineEmits(['toggle'])
</script>
