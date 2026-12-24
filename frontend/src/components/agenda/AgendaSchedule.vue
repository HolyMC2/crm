<template>
  <div class="ag-sch" :aria-label="__('Schedule view')">
    <button
      type="button"
      class="ag-sch__edge"
      data-no-swipe
      @click="emit('earlier')"
    >
      <span class="lucide-chevron-up h-4 w-4" aria-hidden="true" />
      {{ __('Earlier days') }}
    </button>
    <template v-for="block in blocks" :key="block.key">
      <h2 v-if="block.type === 'month'" class="ag-sch__month">
        {{ block.label }}
      </h2>
      <p v-else-if="block.type === 'week'" class="ag-sch__week">
        {{ block.label }}
      </p>
      <!-- The days left out at an end, so «Earlier days» and «Show more days»
           say what they found. -->
      <div
        v-else-if="block.type === 'free'"
        class="ag-sch__free"
        role="status"
        :data-free="block.edge"
      >
        <span>{{ block.label }}</span>
        <span v-if="read">{{ __('Nothing scheduled') }}</span>
        <span
          v-else
          class="lucide-loader-circle h-4 w-4 animate-spin"
          role="img"
          :aria-label="__('Loading')"
        />
      </div>
      <section
        v-else
        class="ag-sch__day"
        :class="{ 'is-today': block.date === today }"
        :aria-labelledby="`ag-sch-${block.date}`"
        :data-day="block.date"
      >
        <button
          :id="`ag-sch-${block.date}`"
          type="button"
          class="ag-sch__date"
          :aria-label="__('Open {0}', [longDate(block.date)])"
          @click="emit('open-day', block.date)"
        >
          <span class="ag-sch__weekday">{{ weekday(block.date) }}</span>
          <span class="ag-sch__num num">{{ Number(block.date.slice(8)) }}</span>
        </button>
        <ul class="ag-sch__events">
          <template v-for="row in block.rows" :key="row.key">
            <li v-if="row.now" class="ag-sch__now" aria-hidden="true">
              <span class="ag-sch__nowdot" />
            </li>
            <li v-else>
              <button
                type="button"
                class="ag-sch__pill"
                :class="pillClasses(row.event)"
                :style="pillStyle(row.event)"
                :aria-current="selected === key(row.event) ? 'true' : undefined"
                :data-event-id="row.event.id"
                @click="
                  emit(
                    'select',
                    row.event,
                    $event.currentTarget.getBoundingClientRect(),
                  )
                "
              >
                <span class="ag-sch__title">
                  <span
                    v-if="row.event.kind === 'task'"
                    :class="
                      row.event.status === 'Done'
                        ? 'lucide-circle-check'
                        : 'lucide-circle'
                    "
                    class="h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span
                    v-else-if="kindIcon(row.event)"
                    :class="kindIcon(row.event)"
                    class="h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span class="truncate">{{ row.event.title }}</span>
                </span>
                <span
                  v-if="row.caption || row.event.location"
                  class="ag-sch__meta"
                >
                  <span v-if="row.caption" class="num shrink-0">{{
                    row.caption
                  }}</span>
                  <span v-if="row.event.location" class="ag-sch__place"
                    ><span
                      class="lucide-map-pin h-3 w-3 shrink-0"
                      aria-hidden="true"
                    /><span class="truncate">{{
                      row.event.location
                    }}</span></span
                  >
                </span>
              </button>
            </li>
          </template>
          <li v-if="!block.rows.some((row) => !row.now)">
            <button
              type="button"
              class="ag-sch__empty"
              :disabled="!canCreate"
              @click="emit('create', block.date)"
            >
              {{
                canCreate
                  ? __('Nothing planned today. Tap to schedule.')
                  : __('Nothing scheduled')
              }}
            </button>
          </li>
        </ul>
      </section>
    </template>
    <div ref="sentinel" class="ag-sch__sentinel" aria-hidden="true" />
    <button
      type="button"
      class="ag-sch__edge"
      data-no-swipe
      @click="emit(full ? 'later' : 'more')"
    >
      {{ full ? __('Next days') : __('Show more days') }}
      <span class="lucide-chevron-down h-4 w-4" aria-hidden="true" />
    </button>
  </div>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  cardPaint,
  kindIcon,
  timeAt,
  timeSpan,
} from '@/components/agenda/agendaCard'
import { eventDates } from '@/components/agenda/agendaGrid'
import { eventKey } from '@/composables/useAgenda'

// The phone schedule, as a native calendar draws it: the date on the left (today in a
// circle), each event a colored pill with its time, a line where «now» is, week and month
// headings, and days without plans left out (today always shows). Multi-day events show on
// every day they cover. Reaching the end loads more days.
const props = defineProps({
  events: { type: Array, required: true },
  range: { type: Object, required: true },
  timeZone: { type: String, required: true },
  locale: { type: String, default: undefined },
  hour12: { type: Boolean, default: true },
  today: { type: String, required: true },
  now: { type: Number, required: true },
  selected: { type: String, default: '' },
  canCreate: { type: Boolean, default: false },
  colorOf: { type: Function, required: true },
  weekStartsOn: { type: Number, default: 1 },
  // No more days fit in one load: the end offers the next range instead.
  full: { type: Boolean, default: false },
  dimPast: { type: Boolean, default: true },
  // Every calendar was read for these days; until then none is called free.
  read: { type: Boolean, default: false },
  waiting: { type: Boolean, default: false },
})
const emit = defineEmits([
  'select',
  'create',
  'open-day',
  'more',
  'later',
  'earlier',
])
const key = eventKey
const sentinel = ref(null)

const fmt = (options) =>
  new Intl.DateTimeFormat(props.locale, { ...options, timeZone: 'UTC' })
const civil = (date) => new Date(`${date}T12:00:00Z`)
const weekdayFmt = computed(() => fmt({ weekday: 'short' }))
const monthFmt = computed(() => fmt({ month: 'long', year: 'numeric' }))
const shortFmt = computed(() => fmt({ day: 'numeric', month: 'short' }))
const longFmt = computed(() =>
  fmt({ weekday: 'long', day: 'numeric', month: 'long' }),
)
const clock = computed(() => ({
  locale: props.locale,
  timeZone: props.timeZone,
  hour12: props.hour12,
}))
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1)
const weekday = (date) =>
  capital(weekdayFmt.value.format(civil(date)).replace('.', ''))
const longDate = (date) => longFmt.value.format(civil(date))
const clean = (text) => text.replace(/\./g, '')

function shift(date, days) {
  const value = civil(date)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}
function weekStart(date) {
  const day = civil(date).getUTCDay()
  return shift(date, -((day - props.weekStartsOn + 7) % 7))
}
const weekLabel = (first) => spanLabel(first, shift(first, 6))
function spanLabel(first, last) {
  // «12–18 oct», «28 sept – 4 oct»: the locale's own range format.
  if (shortFmt.value.formatRange)
    return clean(shortFmt.value.formatRange(civil(first), civil(last)))
  return clean(
    `${shortFmt.value.format(civil(first))} – ${shortFmt.value.format(civil(last))}`,
  )
}

function span(event) {
  if (event.kind === 'task') return { first: event.date, last: event.date }
  return eventDates(event, props.timeZone)
}
function caption(event, date) {
  if (event.kind === 'task') return ''
  if (event.allDay) return ''
  const s = span(event)
  if (s.first === s.last) return timeSpan(event.start, event.end, clock.value)
  const start = timeAt(event.start, clock.value)
  const end = timeAt(event.end, clock.value)
  if (date === s.first) return __('From {0}', [start])
  if (date === s.last) return __('Until {0}', [end])
  return __('All day')
}

const blocks = computed(() => {
  const dates = props.range.dates || []
  const byDate = new Map(dates.map((date) => [date, []]))
  for (const event of props.events) {
    const s = span(event)
    for (let date = s.first; date <= s.last; date = shift(date, 1)) {
      if (byDate.has(date)) byDate.get(date).push(event)
      if (date > dates[dates.length - 1]) break
    }
  }
  const shown = dates.filter(
    (date) => byDate.get(date).length || date === props.today,
  )
  const free = (edge, first, last) =>
    !(props.read || props.waiting) || !first || !last || first > last
      ? []
      : [
          {
            type: 'free',
            key: `free-${edge}`,
            edge,
            label: spanLabel(first, last),
          },
        ]
  if (!shown.length) return free('all', dates[0], dates.at(-1))
  const rows = free('before', dates[0], shift(shown[0], -1))
  let month = ''
  let week = ''
  for (const date of shown) {
    const events = byDate.get(date)
    if (date.slice(0, 7) !== month) {
      month = date.slice(0, 7)
      // The current month needs no heading: the bar already names it.
      if (month !== String(props.today || '').slice(0, 7))
        rows.push({
          type: 'month',
          key: `m-${month}`,
          label: capital(monthFmt.value.format(civil(date))),
        })
      week = ''
    }
    const first = weekStart(date)
    if (first !== week) {
      week = first
      rows.push({ type: 'week', key: `w-${date}`, label: weekLabel(first) })
    }
    const sorted = events
      .slice()
      .sort(
        (a, b) =>
          Number(Boolean(b.allDay || b.kind === 'task')) -
            Number(Boolean(a.allDay || a.kind === 'task')) ||
          String(a.start).localeCompare(String(b.start)),
      )
    const items = sorted.map((event) => ({
      key: `${key(event)}|${date}`,
      event,
      caption: caption(event, date),
    }))
    if (date === props.today) {
      // The now line sits after what already started.
      const index = items.findIndex(
        (row) =>
          !row.event.allDay &&
          row.event.kind !== 'task' &&
          Date.parse(row.event.start) > props.now,
      )
      const at = index < 0 ? items.length : index
      if (items.length) items.splice(at, 0, { key: 'now', now: true })
    }
    rows.push({ type: 'day', key: `d-${date}`, date, rows: items })
  }
  return [...rows, ...free('after', shift(shown.at(-1), 1), dates.at(-1))]
})

const isPast = (event) =>
  props.dimPast && event.kind !== 'task' && Date.parse(event.end) < props.now
function pillStyle(event) {
  const color = props.colorOf(event)
  if (event.kind === 'task')
    return {
      background: 'transparent',
      color: 'var(--ink-gray-9)',
      boxShadow: `inset 0 0 0 1.5px ${color}`,
    }
  return cardPaint(event, color, { past: isPast(event) })
}
const pillClasses = (event) => ({
  'is-past': isPast(event),
  'is-done': event.status === 'Done' || event.status === 'Cancelled',
  'is-selected': props.selected === key(event),
  'is-pending': Boolean(event.pending),
  'is-fresh': Boolean(event.fresh),
})

// Scrolling to the end asks for more days (the page grows the range up to its
// limit). An end in view as the list mounts asks for nothing. It is in view
// before the rows come, under a short range and after the skeleton rows, so
// the page reads the range it shows once and «Show more days» stays at the end.
let observer
onMounted(() => {
  if (!globalThis.IntersectionObserver || !sentinel.value) return
  let inView = null
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const reached = inView === false && entry.isIntersecting
        inView = entry.isIntersecting
        if (reached && !props.full) emit('more')
      }
    },
    { rootMargin: '400px 0px' },
  )
  observer.observe(sentinel.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>
<style scoped>
.ag-sch {
  display: flex;
  flex-direction: column;
  padding: 0 12px 112px 0;
}
.ag-sch__edge {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  margin: 4px 12px;
  border-radius: 999px;
  font-size: 0.875rem;
  color: var(--ink-gray-7);
}
.ag-sch__edge:active {
  background: var(--surface-gray-2);
}
.ag-sch__month {
  padding: 18px 16px 4px 72px;
  font-size: 1.375rem;
  font-weight: 500;
  color: var(--ink-gray-9);
}
.ag-sch__week {
  padding: 10px 16px 4px 72px;
  font-size: 0.8125rem;
  color: var(--ink-gray-6);
}
.ag-sch__free {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  padding: 0 16px 0 72px;
  font-size: 0.875rem;
  color: var(--ink-gray-6);
}
.ag-sch__day {
  display: flex;
  align-items: flex-start;
  padding: 4px 0 6px;
  animation: ag-sch-in 0.22s ease-out both;
}
@keyframes ag-sch-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
}
.ag-sch__date {
  display: flex;
  flex: 0 0 calc(32px + 2rem);
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding-top: 4px;
}
.ag-sch__weekday {
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--ink-gray-6);
}
.ag-sch__num {
  display: grid;
  place-items: center;
  width: calc(20px + 1.25rem);
  height: calc(20px + 1.25rem);
  border-radius: 999px;
  font-size: 1.375rem;
  color: var(--ink-gray-9);
}
.ag-sch__day.is-today .ag-sch__weekday {
  color: var(--ag-accent-ink);
}
.ag-sch__day.is-today .ag-sch__num {
  background: var(--ag-select-strong);
  color: var(--ag-accent-ink);
  font-weight: 600;
}
.ag-sch__events {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding-top: 4px;
}
.ag-sch__pill {
  display: flex;
  width: 100%;
  min-height: 44px;
  flex-direction: column;
  justify-content: center;
  padding: 6px 14px;
  border-radius: 12px;
  text-align: left;
  transition:
    transform 0.12s,
    filter 0.12s;
}
.ag-sch__pill:active {
  transform: scale(0.98);
  filter: brightness(0.92);
}
.ag-sch__pill.is-done .ag-sch__title > .truncate {
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, currentColor 55%, transparent);
}
.ag-sch__pill.is-fresh {
  /* A teammate just added it: a ring that fades out. */
  outline: 2px solid var(--ag-accent);
  outline-offset: 2px;
  animation: ag-fresh 4s ease-out forwards;
}
@keyframes ag-fresh {
  70% {
    outline-color: var(--ag-accent);
  }
  to {
    outline-color: transparent;
  }
}
@media (prefers-reduced-motion: reduce) {
  .ag-sch__pill.is-fresh {
    animation: none;
  }
}
.ag-sch__pill.is-pending {
  /* Saved on this screen, on its way to the server: drawn at once, opened once it lands. */
  pointer-events: none;
  opacity: 0.72;
}
.ag-sch__pill.is-selected {
  box-shadow: 0 0 0 2px var(--ag-accent);
}
.ag-sch__title {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 0.9375rem;
  font-weight: 500;
  line-height: 1.25rem;
}
.ag-sch__meta {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  font-size: 0.8125rem;
  line-height: 1.125rem;
  opacity: 0.88;
}
.ag-sch__meta .num {
  font-size: 0.875rem;
}
.ag-sch__place {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
}
.ag-sch__now {
  position: relative;
  height: 2px;
  margin: 2px 0;
  background: var(--ink-gray-8);
}
.ag-sch__nowdot {
  position: absolute;
  left: -6px;
  top: -5px;
  width: 12px;
  height: 12px;
  border-radius: 999px;
  background: var(--ink-gray-8);
}
.ag-sch__empty {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 44px;
  padding: 0 14px;
  border-radius: 12px;
  font-size: 0.875rem;
  color: var(--ink-gray-6);
  text-align: left;
}
.ag-sch__empty:not(:disabled):active {
  background: var(--surface-gray-2);
}
.ag-sch__sentinel {
  height: 1px;
}
</style>
