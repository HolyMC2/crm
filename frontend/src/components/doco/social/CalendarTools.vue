<!--
  CalendarTools — what Calendario is showing: the month or week, how it is drawn, and one
  row of chips that narrows it. The states lead (each chip's icon is the one its posts
  carry, so the row is the legend too); the kind and the network wait in «Tipo y red».
-->
<template>
  <div>
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 sm:px-4">
      <div class="flex min-w-0 items-center max-sm:flex-1">
        <button
          type="button"
          :class="ICON"
          :aria-label="__('Antes')"
          :title="__('Antes')"
          data-testid="cal-prev"
          @click="emit('shift', -1)"
        >
          <span class="lucide-chevron-left size-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="press min-h-11 min-w-0 rounded-full px-3 text-center text-lg font-semibold text-ink-gray-9 max-sm:flex-1 sm:min-w-44"
          :title="__('Volver a hoy')"
          data-testid="cal-range"
          @click="emit('today')"
        >
          {{ label }}
        </button>
        <button
          type="button"
          :class="ICON"
          :aria-label="__('Después')"
          :title="__('Después')"
          data-testid="cal-next"
          @click="emit('shift', 1)"
        >
          <span class="lucide-chevron-right size-5" aria-hidden="true" />
        </button>
      </div>
      <div v-if="!isMobile" class="ml-auto w-fit">
        <Segmented
          v-model="calView"
          fit="content"
          :options="[
            { value: 'month', label: __('Mes') },
            { value: 'week', label: __('Semana') },
            { value: 'list', label: __('Lista') },
          ]"
          :label="__('Cómo se ve')"
        />
      </div>
    </div>
    <FilterChips
      v-if="states.length"
      multiple
      :model-value="statuses.length || others ? statuses : ['']"
      :chips="states"
      :label="__('Estado')"
      :filters-label="__('Tipo y red')"
      :filters-count="others"
      data-testid="cal-filters"
      @update:model-value="pickStates"
      @clear-filters="clearOthers"
    >
      <template #filters>
        <div class="space-y-3">
          <ChipGroup
            v-if="kindOptions.length"
            v-model="kinds"
            multiple
            :options="kindOptions"
            :label="__('Tipo de publicación')"
            testid="filter-kind"
          />
          <ChipGroup
            v-if="networkOptions.length"
            v-model="families"
            multiple
            :options="networkOptions"
            :label="__('Dónde sale')"
            testid="filter-network"
          />
        </div>
      </template>
    </FilterChips>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { ChipGroup, FilterChips, Segmented } from '@/components/ui'
import { isMobile } from '@/composables/breakpoint'
import {
  CHANNEL_FAMILIES,
  KINDS,
  STATUSES,
  postState,
} from '@/composables/socialCalendar'

const props = defineProps({
  /** «Diciembre de 2026», «21–27 dic 2026» */
  label: { type: String, default: '' },
  /** { kinds, statuses, families }: how many of each are loaded. */
  counts: { type: Object, required: true },
})
const emit = defineEmits(['shift', 'today'])
const calView = defineModel('calView', { type: String, default: 'month' })
const statuses = defineModel('statuses', { type: Array, default: () => [] })
const kinds = defineModel('kinds', { type: Array, default: () => [] })
const families = defineModel('families', { type: Array, default: () => [] })

const ICON =
  'press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7'

const others = computed(() => kinds.value.length + families.value.length)
// Only what some post has, and whatever is on: a chip that is on can always be let go.
const offered = (values, counts, on) =>
  values.filter((value) => counts[value] || on.includes(value))
const states = computed(() => {
  const chips = offered(STATUSES, props.counts.statuses, statuses.value).map(
    (status) => {
      const { label, icon } = postState({ status })
      return {
        value: status,
        label,
        icon,
        count: props.counts.statuses[status] || 0,
      }
    },
  )
  return chips.length ? [{ value: '', label: __('Todas') }, ...chips] : []
})
const kindOptions = computed(() =>
  offered(KINDS, props.counts.kinds, kinds.value).map((kind) => ({
    value: kind,
    label: kind,
    count: props.counts.kinds[kind] || 0,
  })),
)
const networkOptions = computed(() =>
  CHANNEL_FAMILIES.filter(
    ({ key }) => props.counts.families[key] || families.value.includes(key),
  ).map(({ key, label }) => ({
    value: key,
    label,
    count: props.counts.families[key] || 0,
  })),
)

function clearOthers() {
  kinds.value = []
  families.value = []
}
// «Todas» takes everything off; any state takes «Todas» off.
function pickStates(next) {
  const wasAll = !statuses.value.length && !others.value
  if (next.includes('') && !wasAll) {
    statuses.value = []
    clearOthers()
  } else statuses.value = next.filter((value) => value !== '')
}
</script>
