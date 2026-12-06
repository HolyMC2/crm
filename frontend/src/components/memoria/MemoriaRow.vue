<!--
  One memory as a row of a tonal group: the fact, who said it and when and its confirmed
  date, the figure at the right, and an island with the pencil and the bin. The bin asks
  once more in place («Borrar» where the bin was).
-->
<template>
  <li
    class="flex items-start gap-3 px-4 py-3"
    :data-testid="`memoria-${row.name}`"
  >
    <div class="min-w-0 flex-1">
      <p
        v-if="showRecord && record"
        class="text-sm font-medium text-ink-gray-7"
      >
        {{ record }}
      </p>
      <p class="break-words text-base text-ink-gray-9">{{ row.content }}</p>
      <p
        v-if="amount"
        class="num text-base text-ink-gray-9"
        data-testid="memoria-amount"
      >
        {{ amount }}
      </p>
      <p class="text-sm text-[var(--muelle-on-surface-variant)]">
        {{ meta }}
      </p>
      <div
        v-if="row.scope === 'mia' || !row.active"
        class="mt-1 flex flex-wrap gap-1.5"
      >
        <StatusChip
          v-if="row.scope === 'mia'"
          :label="__('Only yours')"
          tone="neutral"
        />
        <StatusChip v-if="!row.active" :label="__('Paused')" tone="warning" />
      </div>
    </div>
    <div v-if="row.can_edit" class="flex shrink-0 items-center">
      <button
        type="button"
        class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7"
        :aria-label="__('Edit memory')"
        :title="__('Edit memory')"
        @click="$emit('edit', row)"
      >
        <span class="lucide-pencil size-4" aria-hidden="true" />
      </button>
      <button
        v-if="!confirming"
        type="button"
        class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7"
        :aria-label="__('Delete memory')"
        :title="__('Delete memory')"
        @click="confirming = true"
      >
        <span class="lucide-trash-2 size-4" aria-hidden="true" />
      </button>
      <Button
        v-else
        theme="red"
        variant="subtle"
        class="min-h-11"
        :label="__('Delete', null, 'Memoria')"
        :loading="busy"
        data-testid="memoria-borrar"
        @click="$emit('forget', row)"
      />
    </div>
  </li>
</template>

<script setup>
import { StatusChip } from '@/components/ui'
import { Button } from 'frappe-ui'
import { computed, ref } from 'vue'
import { amountText, metaLine, recordLabel } from './memoria'

const props = defineProps({
  row: { type: Object, required: true },
  currency: { type: String, default: '' },
  showRecord: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
})
defineEmits(['edit', 'forget'])

const confirming = ref(false)
const meta = computed(() => metaLine(props.row))
const amount = computed(() => amountText(props.row, props.currency))
const record = computed(() => recordLabel(props.row))
</script>
