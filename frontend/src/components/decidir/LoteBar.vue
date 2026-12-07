<template>
  <!-- The chosen cards' bar, under the thumb: how many, all or none, one
       island (Opción, Pasar a, Después, ⋯ with Nota, Crear tarea, Reasignar
       and «No a todas») and the one filled «Revisar N». -->
  <div
    class="absolute inset-x-0 bottom-0 z-10 bg-surface-gray-2 px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-2"
    role="toolbar"
    :aria-label="__('Chosen cards')"
    data-lote-barra
  >
    <div class="mx-auto flex max-w-3xl flex-wrap items-center gap-2">
      <button
        type="button"
        class="press min-h-11 rounded-full px-3 text-sm font-medium text-ink-gray-8"
        data-lote-todas
        @click="$emit(count === total ? 'none' : 'all')"
      >
        {{
          count === total ? __('None', null, 'Decidir') : __('All {0}', [total])
        }}
      </button>
      <div
        class="flex items-center gap-1 rounded-full bg-surface-gray-1 p-1"
        role="group"
        :aria-label="__('For the chosen ones')"
      >
        <button
          v-for="action in island"
          :key="action.key"
          type="button"
          class="press grid size-11 place-items-center rounded-full text-ink-gray-8 disabled:opacity-50"
          :aria-label="action.label"
          :title="action.label"
          :disabled="!count || busy"
          :data-lote-accion="action.key"
          @click="press(action.key)"
        >
          <span :class="[action.icon, 'size-5']" aria-hidden="true" />
        </button>
      </div>
      <Button
        variant="solid"
        class="ml-auto min-h-11"
        :label="count === 1 ? __('Review 1') : __('Review {0}', [count])"
        :disabled="!count || busy"
        :loading="busy"
        data-lote-revisar
        @click="$emit('review')"
      />
    </div>
    <BottomSheet
      :open="sheet === 'opcion'"
      :title="__('Option')"
      @update:open="(v) => !v && (sheet = '')"
    >
      <ChipGroup
        v-if="options.length"
        :model-value="''"
        :label="__('Option')"
        :options="options.map((o) => ({ value: o.key, label: o.label }))"
        @update:model-value="(v) => choose('option', v)"
      />
      <p v-else class="text-sm text-ink-gray-7">
        {{ __('These cards share no option; change each one with its ⋯.') }}
      </p>
    </BottomSheet>
    <BottomSheet
      :open="sheet === 'mas'"
      :title="__('More')"
      @update:open="(v) => !v && (sheet = '')"
    >
      <div class="-mx-4" data-lote-mas>
        <ListRow
          v-for="row in more"
          :key="row.key"
          :title="row.label"
          :icon="row.icon"
          @click="choose('action', row.key)"
        />
      </div>
    </BottomSheet>
  </div>
</template>
<script setup>
import { computed, ref } from 'vue'
import { Button } from 'frappe-ui'
import { BottomSheet, ChipGroup, ListRow } from '@/components/ui'

const props = defineProps({
  count: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  busy: { type: Boolean, default: false },
  /** the options every chosen card has (utils/lote commonOptions) */
  options: { type: Array, default: () => [] },
  /** some chosen card is of a record someone else may take («Reasignar») */
  records: { type: Boolean, default: false },
})
const emit = defineEmits(['action', 'option', 'review', 'all', 'none'])

const sheet = ref('')
function press(key) {
  if (key === 'opcion' || key === 'mas') sheet.value = key
  else emit('action', key)
}
function choose(what, value) {
  sheet.value = ''
  if (!value) return
  if (what === 'option') emit('option', value)
  else emit('action', value)
}

// an island holds four; the rest of the chosen ones' actions sit behind «⋯»
const island = [
  { key: 'opcion', label: __('Option'), icon: 'lucide-list-checks' },
  { key: 'pasar', label: __('Pass to'), icon: 'lucide-user-round' },
  { key: 'despues', label: __('Later'), icon: 'lucide-calendar-clock' },
  { key: 'mas', label: __('More'), icon: 'lucide-ellipsis' },
]
const more = computed(() => [
  { key: 'nota', label: __('Note'), icon: 'lucide-sticky-note' },
  { key: 'tarea', label: __('Create a task'), icon: 'lucide-clipboard-list' },
  ...(props.records
    ? [{ key: 'reasignar', label: __('Reassign'), icon: 'lucide-users' }]
    : []),
  { key: 'no', label: __('No to all'), icon: 'lucide-circle-x' },
])
</script>
