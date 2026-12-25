<template>
  <!-- Phone: Etiqueta · Conteo · Precios at the thumb on the container tone,
       no border or shadow. Two tonal pills and one filled primary. -->
  <div
    class="sticky bottom-0 z-20 mt-auto bg-[var(--muelle-surface-container)] px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2"
    data-producto-bar
  >
    <div class="flex gap-2">
      <button
        v-for="entry in actions"
        :key="entry.key"
        type="button"
        class="press flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link"
        :class="
          entry.primary
            ? 'bg-surface-gray-10 text-ink-base'
            : 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
        "
        :title="entry.title || entry.reason || undefined"
        :data-action="entry.key"
        @click="emit('run', entry)"
      >
        <!-- Below 360px the three words need the whole button. -->
        <Icon :icon="entry.icon" class="h-4 w-4 shrink-0 max-[359px]:hidden" />
        <span class="truncate">{{ entry.label }}</span>
      </button>
    </div>
  </div>
</template>

<script setup>
import Icon from '@/components/Icon.vue'

defineProps({ actions: { type: Array, required: true } })
const emit = defineEmits(['run'])
</script>
