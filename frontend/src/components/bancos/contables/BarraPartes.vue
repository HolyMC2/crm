<template>
  <!-- What a whole splits into, drawn to scale with its shares named under it.
       A negative part has no width to draw, so then there is no bar. -->
  <div v-if="drawn.length" data-barra-partes>
    <div
      class="flex h-3 gap-0.5 overflow-hidden rounded-full"
      aria-hidden="true"
    >
      <span
        v-for="part in drawn"
        :key="part.key"
        class="min-w-1"
        :class="part.fill"
        :style="{ flexGrow: part.value, flexBasis: 0 }"
      />
    </div>
    <ul
      v-if="legend"
      class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-gray-7"
    >
      <li
        v-for="part in drawn"
        :key="part.key"
        class="flex items-center gap-1.5"
      >
        <span
          class="size-2.5 flex-none rounded-full"
          :class="part.fill"
          aria-hidden="true"
        />
        {{ part.label }}
        <span class="num font-semibold text-ink-gray-9">{{ part.share }}</span>
      </li>
    </ul>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  /** [{ key, label, value, fill }], `fill` a background class. */
  parts: { type: Array, default: () => [] },
  legend: { type: Boolean, default: true },
})

const drawn = computed(() => {
  const total = props.parts.reduce((sum, part) => sum + part.value, 0)
  if (!(total > 0) || props.parts.some((part) => part.value < 0)) return []
  return props.parts
    .filter((part) => part.value > 0)
    .map((part) => ({
      ...part,
      share: `${Math.round((part.value / total) * 100)}%`,
    }))
})
</script>
