<!-- Period presets as the chip row, plus a custom range; what else narrows the
     page goes in the #filters slot (the «Filtros» sheet). The page owns the
     state (URL query). -->
<template>
  <div class="flex min-w-0 flex-col gap-2">
    <FilterChips
      class="-mx-4"
      :label="__('Período')"
      :model-value="shown"
      :chips="presets"
      :deselectable="false"
      :filters-count="filtersCount"
      @update:model-value="pick"
      @clear-filters="$emit('clear-filters')"
    >
      <template v-if="$slots.filters" #filters="scope">
        <slot name="filters" v-bind="scope" />
      </template>
    </FilterChips>
    <form
      v-if="shown === 'custom'"
      class="flex flex-wrap items-end gap-2"
      @submit.prevent="apply"
    >
      <label class="flex flex-col gap-1 text-xs text-ink-gray-6">
        {{ __('Desde') }}
        <input
          v-model="draftFrom"
          type="date"
          class="h-11 rounded-4 border border-outline-gray-2 bg-surface-base px-2 text-sm text-ink-gray-8 sm:h-8"
          :max="draftTo || undefined"
          required
        />
      </label>
      <label class="flex flex-col gap-1 text-xs text-ink-gray-6">
        {{ __('Hasta') }}
        <input
          v-model="draftTo"
          type="date"
          class="h-11 rounded-4 border border-outline-gray-2 bg-surface-base px-2 text-sm text-ink-gray-8 sm:h-8"
          :min="draftFrom || undefined"
          required
        />
      </label>
      <button
        type="submit"
        class="h-11 rounded-4 bg-surface-gray-3 px-3 text-sm font-medium text-ink-gray-8 hover:bg-surface-gray-4 disabled:opacity-50 sm:h-8"
        :disabled="!valid"
      >
        {{ __('Aplicar') }}
      </button>
    </form>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import FilterChips from '@/components/ui/FilterChips.vue'
import { periodRange } from '@/utils/pipelineMath'

const props = defineProps({
  period: { type: String, required: true },
  // the range currently shown, used to prefill a custom range
  range: { type: Object, default: null },
  // how many filters of the #filters slot are on
  filtersCount: { type: Number, default: 0 },
})
const emit = defineEmits(['change', 'clear-filters'])

const presets = [
  { value: '30d', label: __('30 días') },
  { value: '90d', label: __('90 días') },
  { value: 'month', label: __('Este mes') },
  { value: 'prev_month', label: __('Mes anterior') },
  { value: 'year', label: __('Este año') },
  { value: 'custom', label: __('Personalizado') },
]

// «Personalizado» opens the form without reloading until a range is applied.
const editing = ref(false)
const shown = computed(() => (editing.value ? 'custom' : props.period))
const draftFrom = ref('')
const draftTo = ref('')
const valid = computed(
  () =>
    !!periodRange('custom', draftTo.value || '2000-01-01', {
      from: draftFrom.value,
      to: draftTo.value,
    }),
)

function syncDraft() {
  draftFrom.value = props.range?.from || ''
  draftTo.value = props.range?.to || ''
}
watch(() => props.range, syncDraft, { immediate: true })
watch(
  () => props.period,
  () => (editing.value = false),
)

function pick(key) {
  if (key === 'custom') {
    syncDraft()
    editing.value = true
    return
  }
  editing.value = false
  emit('change', { period: key, from: '', to: '' })
}
function apply() {
  if (!valid.value) return
  editing.value = false
  emit('change', { period: 'custom', from: draftFrom.value, to: draftTo.value })
}
</script>
