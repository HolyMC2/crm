<template>
  <!-- The person's week, the page's hero: where they are right now, and seven
       columns on one time axis. Each column draws the planned shift as a track
       and the hours clocked over it, so a late entrada, a short day or a day
       with no shift is seen, not read. A tap on a day says it in words and
       offers the shift it lacks. -->
  <section :aria-label="__('Their week', null, 'Equipo')" class="px-4">
    <div class="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
      <p
        class="title-face min-w-0 text-2xl font-semibold leading-tight text-ink-gray-9"
        data-testid="semana-ahora"
      >
        {{ headline }}
      </p>
      <div class="-mr-2 ml-auto flex flex-none items-center">
        <button
          type="button"
          class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('Previous week', null, 'Equipo')"
          :title="__('Previous week', null, 'Equipo')"
          data-testid="semana-antes"
          @click="emit('move', week.period.previous)"
        >
          <span class="lucide-chevron-left size-5" aria-hidden="true" />
        </button>
        <span class="num whitespace-nowrap text-base text-ink-gray-7">{{
          weekRange(week.period)
        }}</span>
        <button
          type="button"
          class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('Next week', null, 'Equipo')"
          :title="__('Next week', null, 'Equipo')"
          data-testid="semana-despues"
          @click="emit('move', week.period.next)"
        >
          <span class="lucide-chevron-right size-5" aria-hidden="true" />
        </button>
      </div>
    </div>

    <div
      class="mt-2 rounded-7 bg-surface-gray-1 p-3 transition-opacity"
      :class="busy ? 'opacity-60' : ''"
      :aria-busy="busy || undefined"
    >
      <div class="flex gap-1.5">
        <!-- The axis: only its two ends, the hours in between are the shape. -->
        <div
          class="num flex h-32 flex-none flex-col justify-between text-right text-xs leading-none text-[var(--muelle-on-surface-variant)]"
          aria-hidden="true"
        >
          <span>{{ clock(axis.from) }}</span>
          <span>{{ clock(axis.to) }}</span>
        </div>
        <button
          v-for="day in week.days"
          :key="day.date"
          type="button"
          class="state-layer flex min-w-0 flex-1 flex-col items-center gap-1.5 rounded-6 text-[var(--muelle-on-surface-variant)]"
          :aria-pressed="day.date === picked"
          :aria-label="spoken(day)"
          :data-dia="day.date"
          @click="picked = day.date"
        >
          <span class="relative block h-32 w-full" aria-hidden="true">
            <span
              v-if="day.plan"
              class="absolute inset-x-1 rounded-4 bg-surface-gray-4 sm:inset-x-2"
              :style="span(day.plan, axis)"
              data-plan
            />
            <span
              v-else-if="
                day.date >= week.today && day.status === 'sin_confirmar'
              "
              class="absolute inset-x-1 inset-y-1 rounded-4 border border-dashed border-outline-gray-3 sm:inset-x-2"
              data-sin-turno
            />
            <span
              v-if="day.late"
              class="absolute inset-x-1 rounded-t-4 bg-surface-amber-3 sm:inset-x-2"
              :style="span([day.plan[0], day.work[0][0]], axis)"
              data-tarde
            />
            <span
              v-for="(stretch, i) in stretches(day, week)"
              :key="i"
              class="absolute inset-x-2 rounded-4 sm:inset-x-3.5"
              :class="stretch.live ? 'bg-surface-green-5' : 'bg-surface-gray-7'"
              :style="span([stretch.from, stretch.to], axis)"
              data-trabajo
            />
            <span
              v-if="day.date === week.today && nowOnAxis"
              class="absolute inset-x-0 h-0.5 rounded-full bg-surface-red-5"
              :style="{ top: nowOnAxis }"
              data-ahora
            />
          </span>
          <!-- The pick sits on the date, so the column's own tones stay readable. -->
          <span
            class="flex w-full max-w-14 flex-col items-center rounded-6 py-1.5 leading-tight"
            :class="
              day.date === picked
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : ''
            "
          >
            <span class="text-xs">{{ weekday(day.date) }}</span>
            <span
              class="num text-base"
              :class="day.date === week.today ? 'font-semibold' : ''"
              >{{ Number(day.date.slice(8)) }}</span
            >
          </span>
        </button>
      </div>

      <div
        v-if="facts"
        class="mt-3 flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1"
        aria-live="polite"
        data-testid="semana-dia"
      >
        <span class="min-w-0 flex-1 basis-48">
          <span class="block text-base font-medium text-ink-gray-9">{{
            facts.title
          }}</span>
          <span
            v-if="facts.facts.length"
            class="block break-words text-sm text-[var(--muelle-on-surface-variant)]"
            >{{ facts.facts.join(', ') }}</span
          >
        </span>
        <span v-if="facts.hours" class="num text-md font-medium">{{
          facts.hours
        }}</span>
        <button
          v-if="facts.needsShift && canAssign"
          type="button"
          :class="['press', BTN.tonal]"
          data-testid="semana-turno"
          @click="emit('assign', picked)"
        >
          <span class="lucide-calendar-plus size-5" aria-hidden="true" />
          {{ __('Assign shift') }}
        </button>
      </div>
    </div>
  </section>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { BTN } from '@/documentos/tools'
import {
  clock,
  dayFacts,
  hoursWords,
  nowWords,
  openingDay,
  span,
  stretches,
  weekAxis,
  weekRange,
  weekday,
} from './semana'

const props = defineProps({
  // get_week's answer, its `minute` moved on by the page's clock
  week: { type: Object, required: true },
  // the day it opens on (a record's own); today otherwise
  day: { type: String, default: '' },
  canAssign: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
})
const emit = defineEmits(['move', 'assign'])

const picked = ref('')
watch(
  () => props.week.period.start,
  () => {
    const own = props.week.days.some((row) => row.date === props.day)
    picked.value = own
      ? props.day
      : openingDay(props.week.days, props.week.today)
  },
  { immediate: true },
)

const axis = computed(() => weekAxis(props.week.days, props.week.minute))
const nowOnAxis = computed(() => {
  const { from, to } = axis.value
  const minute = props.week.minute
  return minute < from || minute > to
    ? ''
    : span([minute, minute], axis.value).top
})
// The week's hours speak when nothing says where they are (another week, a
// shop without the clock).
const headline = computed(() => {
  const now = nowWords(props.week.now)
  if (now) return now
  const worked = props.week.hours?.worked
  return worked
    ? __('{0} worked', [hoursWords(worked)], 'Equipo')
    : __('Their week', null, 'Equipo')
})
const facts = computed(() => {
  const day = props.week.days.find((row) => row.date === picked.value)
  return day ? dayFacts(day, props.week) : null
})
function spoken(day) {
  const told = dayFacts(day, props.week)
  return [told.title, ...told.facts, told.hours].filter(Boolean).join(', ')
}
</script>
