<template>
  <!-- A queue and the record it opens: beside the list where the page has
       room for both, in a sheet over it where it has not. -->
  <div ref="root" class="flex min-h-0 flex-1" data-lista-detalle>
    <div class="min-w-0 flex-1 overflow-y-auto pb-24 lg:pb-12">
      <div class="mx-auto w-full max-w-3xl space-y-3 px-4 pt-2 sm:px-6">
        <slot />
      </div>
    </div>
    <template v-if="shown">
      <aside
        v-if="split"
        class="flex w-96 flex-none flex-col border-l border-outline-gray-1"
        :aria-label="title"
        data-detalle
      >
        <div class="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-12 pt-2">
          <div>
            <h2 class="text-lg font-semibold text-ink-gray-9">{{ title }}</h2>
            <p v-if="subtitle" class="text-sm text-ink-gray-7">
              {{ subtitle }}
            </p>
          </div>
          <slot name="detail" />
          <div class="flex flex-col gap-2 empty:hidden">
            <slot name="actions" />
          </div>
        </div>
      </aside>
      <BottomSheet
        v-else
        :open="open"
        :title="title"
        :subtitle="subtitle"
        @update:open="(value) => emit('update:open', value)"
        @closed="emit('closed')"
      >
        <div class="space-y-3" data-detalle><slot name="detail" /></div>
        <template v-if="$slots.actions" #actions>
          <slot name="actions" />
        </template>
      </BottomSheet>
    </template>
  </div>
</template>
<script setup>
import { ref, watch } from 'vue'
import { BottomSheet } from '@/components/ui'
import { useTableWidth } from '@/composables/useTableWidth'

defineProps({
  /** Something to show in the detail. */
  shown: { type: Boolean, default: false },
  /** The sheet is open (a page without room for the pane). */
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'update:split', 'closed'])

// The list keeps about 500 px beside the pane's 384.
const SPLIT_MIN = 880
const root = ref(null)
const split = useTableWidth(root, SPLIT_MIN)
watch(split, (value) => emit('update:split', value), { immediate: true })
</script>
