<template>
  <!-- One group above the Bandeja's conversations, folded to its header row:
       the name, the count in one right-hand column and the chevron. A tap
       opens the rows in place. The count takes the warning ink only while
       something in the group still needs an answer in time (`warm`). A
       group that is the whole list (`fold` off) shows its rows bare. -->
  <section class="mb-1.5" :data-cola-grupo="id">
    <button
      v-if="fold"
      type="button"
      class="state-layer flex min-h-12 w-full items-center gap-2 rounded-[11px] pl-[14px] pr-[11px] text-left"
      :aria-expanded="String(open)"
      :aria-controls="`cola-grupo-${id}`"
      data-cola-plegar
      @click="$emit('toggle')"
    >
      <span
        class="min-w-0 flex-1 truncate text-[0.9375rem] font-semibold text-ink-gray-9"
        >{{ label }}</span
      >
      <span
        class="num w-12 flex-none text-right text-[0.9375rem] font-semibold"
        :class="
          warm ? 'text-[var(--muelle-status-orange-ink)]' : 'text-ink-gray-7'
        "
        data-cola-cuenta
        >{{ count ?? '' }}</span
      >
      <span
        class="lucide-chevron-down size-5 flex-none text-ink-gray-6 transition-transform motion-reduce:transition-none"
        :class="open ? 'rotate-180' : ''"
        aria-hidden="true"
      />
    </button>
    <ExpandTransition>
      <div v-if="open || !fold" :id="`cola-grupo-${id}`" class="pt-0.5">
        <slot />
      </div>
    </ExpandTransition>
    <div v-if="fold" class="mx-1 mt-0.5 border-b border-outline-gray-1" />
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
