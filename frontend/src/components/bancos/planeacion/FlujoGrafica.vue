<template>
  <!-- The balance each week closes with, on one axis with its zero line: a week
       that ends short hangs under it. A tap on a week says it in figures. -->
  <div class="flex gap-2" data-testid="flujo-chart">
    <div
      class="num relative h-40 w-12 flex-none text-right text-xs leading-none text-[var(--muelle-on-surface-variant)] sm:h-48"
      aria-hidden="true"
    >
      <span class="absolute right-0 top-0">{{ axis(shape.top) }}</span>
      <span
        v-if="shape.bottom < 0"
        class="absolute bottom-0 right-0 text-ink-red-7"
        >{{ axis(shape.bottom) }}</span
      >
    </div>
    <div class="relative flex min-w-0 flex-1">
      <button
        v-for="(week, i) in weeks"
        :key="week.week_index"
        type="button"
        class="state-layer flex min-w-0 flex-1 flex-col items-center rounded-4"
        :aria-pressed="String(week.week_index === picked)"
        :aria-label="spoken(week)"
        :data-week="week.week_index"
        :data-status="week.state"
        data-testid="flujo-bar"
        @click="emit('pick', week.week_index === picked ? 0 : week.week_index)"
      >
        <span class="relative block h-40 w-full sm:h-48" aria-hidden="true">
          <span
            class="absolute inset-x-0.5 rounded-3 sm:inset-x-1.5"
            :class="FILL[week.state]"
            :style="{
              top: `${shape.bars[i].top}%`,
              height: `${shape.bars[i].height}%`,
            }"
          />
        </span>
        <span
          class="num mt-1 flex h-10 w-full flex-col items-center justify-center rounded-4 text-xs leading-tight"
          :class="
            week.week_index === picked
              ? 'bg-[var(--muelle-secondary-container)] font-semibold text-[var(--muelle-on-secondary-container)]'
              : 'text-[var(--muelle-on-surface-variant)]'
          "
          aria-hidden="true"
        >
          <span>{{ Number(week.week_start.slice(8)) }}</span>
          <span class="h-3.5">{{ months[i] }}</span>
        </span>
      </button>
      <div
        class="pointer-events-none absolute inset-x-0 top-0 h-40 sm:h-48"
        aria-hidden="true"
      >
        <div
          class="absolute inset-x-0 border-t border-outline-gray-3"
          :style="{ top: `${shape.zero}%` }"
        />
        <div
          v-if="shape.cushion !== null"
          class="absolute inset-x-0 border-t border-dashed border-outline-amber-5"
          :style="{ top: `${shape.cushion}%` }"
          data-testid="flujo-buffer-line"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { formatCurrencyCompact, formatLocaleDate } from '@/utils/tenantFormat'
import { plot } from './flujo'
import { day, whole } from './lectura'

const props = defineProps({
  // judge()'s weeks
  weeks: { type: Array, required: true },
  cushion: { type: Number, default: 0 },
  currency: { type: String, default: '' },
  // the week_index that is open, 0 for none
  picked: { type: Number, default: 0 },
})
const emit = defineEmits(['pick'])

const FILL = {
  ok: 'bg-surface-gray-7',
  low: 'bg-surface-amber-5',
  short: 'bg-surface-red-5',
}

const shape = computed(() => plot(props.weeks, props.cushion))
// The month is written once, under the first week that starts in it.
const months = computed(() =>
  props.weeks.map((week, i) => {
    const month = week.week_start.slice(0, 7)
    if (i && props.weeks[i - 1].week_start.startsWith(month)) return ''
    return formatLocaleDate(`${week.week_start}T12:00:00`, {
      month: 'short',
    }).replace('.', '')
  }),
)

function axis(value) {
  return formatCurrencyCompact(value, props.currency).replace('-', '−')
}
function spoken(week) {
  return __(
    'Week of {0}: closes with {1}',
    [day(week.week_start), whole(week.closing, props.currency)],
    'Planeación',
  )
}
</script>
