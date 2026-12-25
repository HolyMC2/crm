<template>
  <!-- Open section of the product record: split by a hairline rule, no outer
       card, with its title as the first row, optional count and trailing
       actions. -->
  <section
    class="scroll-mt-4 border-t border-outline-gray-1 pt-4"
    data-product-section
  >
    <header class="flex flex-wrap items-center gap-2 pb-2">
      <slot name="leading" />
      <h2
        class="flex min-w-0 flex-1 items-baseline gap-2 text-base font-semibold text-ink-gray-9"
      >
        <span>{{ title }}</span>
        <span
          v-if="hasCount"
          class="num text-sm font-normal text-ink-gray-5"
          data-product-section-count
          >{{ count }}</span
        >
        <slot name="meta" />
      </h2>
      <slot name="actions" />
    </header>
    <slot />
  </section>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  title: { type: String, required: true },
  count: { type: [Number, String], default: null },
})

const hasCount = computed(
  () => props.count !== null && props.count !== undefined && props.count !== '',
)
</script>
