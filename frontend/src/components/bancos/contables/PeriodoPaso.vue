<template>
  <!-- One period and the way to its neighbours: the arrows step it, its name
       opens the year to jump anywhere. -->
  <div
    class="-ml-3 flex min-w-0 items-center"
    role="group"
    :aria-label="__('Period', null, 'Contabilidad')"
    data-periodo-paso
  >
    <button
      type="button"
      :class="STEP"
      :aria-label="__('Previous period', null, 'Contabilidad')"
      :title="__('Previous period', null, 'Contabilidad')"
      data-periodo-prev
      @click="step(-1)"
    >
      <span class="lucide-chevron-left size-5" aria-hidden="true" />
    </button>
    <button
      type="button"
      class="press title-face min-h-11 min-w-0 rounded-full px-2 text-lg font-semibold leading-tight text-ink-gray-9"
      aria-haspopup="dialog"
      data-periodo-abrir
      @click="openPicker"
    >
      {{ periodLabel(from, to) }}
    </button>
    <button
      type="button"
      :class="STEP"
      :aria-label="__('Next period', null, 'Contabilidad')"
      :title="__('Next period', null, 'Contabilidad')"
      data-periodo-next
      @click="step(1)"
    >
      <span class="lucide-chevron-right size-5" aria-hidden="true" />
    </button>

    <BottomSheet
      v-if="used"
      v-model:open="open"
      :title="__('Period', null, 'Contabilidad')"
    >
      <div
        v-if="kind !== 'anio'"
        class="mb-1 flex items-center justify-center gap-2"
      >
        <button
          type="button"
          :class="STEP"
          :aria-label="__('Previous year', null, 'Contabilidad')"
          data-periodo-anio-prev
          @click="year -= 1"
        >
          <span class="lucide-chevron-left size-5" aria-hidden="true" />
        </button>
        <span class="num text-xl font-semibold text-ink-gray-9">{{
          year
        }}</span>
        <button
          type="button"
          :class="STEP"
          :aria-label="__('Next year', null, 'Contabilidad')"
          data-periodo-anio-next
          @click="year += 1"
        >
          <span class="lucide-chevron-right size-5" aria-hidden="true" />
        </button>
      </div>
      <div class="grid grid-cols-3 gap-x-2">
        <button
          v-for="choice in choices"
          :key="choice.from"
          type="button"
          :class="[chipClass(choice.from === from), 'justify-center']"
          :aria-pressed="String(choice.from === from)"
          :data-periodo-opcion="choice.from"
          @click="pick(choice)"
        >
          {{ choice.label }}
        </button>
      </div>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, ref } from 'vue'
import { chipClass } from '@/components/ui'
import {
  kindOf,
  monthName,
  periodLabel,
  periodOf,
  shiftPeriod,
} from '@/components/bancos/contables/periodos'

const BottomSheet = defineAsyncComponent(
  () => import('@/components/ui/BottomSheet.vue'),
)

const STEP =
  'press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7'

const props = defineProps({
  from: { type: String, default: '' },
  to: { type: String, default: '' },
  /** 'mes' | 'trimestre' | 'anio': what a step moves. */
  kind: { type: String, default: 'mes' },
})
const emit = defineEmits(['change'])

const open = ref(false)
const used = ref(false)
const year = ref(0)

function openPicker() {
  year.value = Number(String(props.from).slice(0, 4))
  used.value = true
  open.value = true
}

// A range of one's own steps from the period that holds its first day.
function step(steps) {
  const inside = kindOf(props.from, props.to) === props.kind
  emit(
    'change',
    inside || steps < 0
      ? shiftPeriod(props.kind, props.from, steps)
      : periodOf(props.kind, props.to),
  )
}

const choices = computed(() => {
  if (props.kind === 'anio')
    return Array.from({ length: 6 }, (_, i) => {
      const period = periodOf('anio', `${year.value - i}-01-01`)
      return { ...period, label: String(year.value - i) }
    })
  const size = props.kind === 'trimestre' ? 3 : 1
  return Array.from({ length: 12 / size }, (_, i) => {
    const month = i * size
    const period = periodOf(
      props.kind,
      `${year.value}-${String(month + 1).padStart(2, '0')}-01`,
    )
    return {
      ...period,
      label:
        size === 1
          ? monthName(month, 'short')
          : __('Q{0} {1}', [i + 1, year.value], 'Contabilidad'),
    }
  })
})

function pick(choice) {
  open.value = false
  emit('change', { from: choice.from, to: choice.to })
}
</script>
