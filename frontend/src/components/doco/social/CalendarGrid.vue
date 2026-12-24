<!--
  CalendarGrid — the Social calendar view (W6 B0 extract, B1 juiced). Renders one of:
  · agenda LIST (calView 'list' or mobile) — days with posts,
  · WEEK row (7 cells) or MONTH grid (42 cells) — same markup, `days` length differs.
  Tiles are colored by PILLAR (post_kind); each channel shows a status-colored dot;
  evergreen posts get ♻, recycled get ↺; season ribbons band the grid cells. A post is
  carried to another day by dragging it or with Shift held and the arrows (letting Shift
  go drops it, Esc leaves it), and past or blocked days take none; «⋯» or «m» opens
  «Mover o duplicar» anywhere, a phone included. The list starts with the drafts that
  have no date. Emits open-new(day), open-edit(post), plan(post) and
  reschedule({ post, dayKey }) up to the page; the page owns the resources + filters.
-->
<template>
  <!-- agenda / list (also the mobile default): the 7-col grid is unreadable at 390px -->
  <div v-if="isList" class="p-3" @keydown="onKeydown">
    <section
      v-if="drafts.length"
      class="mb-3"
      :aria-label="__('Sin fecha')"
      data-testid="undated"
    >
      <div class="mb-1 flex items-baseline gap-1.5 px-1 text-sm">
        <span class="font-semibold text-ink-gray-9">{{ __('Sin fecha') }}</span>
        <span class="tabular-nums text-ink-gray-6">{{ drafts.length }}</span>
      </div>
      <div class="flex flex-col gap-1">
        <CalendarPost
          v-for="p in shownDrafts"
          :key="p.name"
          :post="p"
          shape="row"
          :branch="branchOf(p)"
          @open="emit('open-edit', p)"
          @plan="emit('plan', p)"
        />
        <button
          v-if="drafts.length > shownDrafts.length"
          type="button"
          class="press min-h-11 self-start rounded-full px-3 text-sm font-medium text-ink-gray-7"
          @click="allDrafts = true"
        >
          {{ __('+{0} more', [drafts.length - shownDrafts.length]) }}
        </button>
      </div>
    </section>
    <div
      v-if="!agendaDays.length"
      class="py-10 text-center text-sm text-ink-gray-6"
    >
      {{ __('Sin publicaciones este mes') }}
    </div>
    <div
      v-for="day in agendaDays"
      :key="day.key"
      class="mb-2 rounded-6 border border-outline-gray-2 bg-surface-base p-2"
    >
      <div class="flex items-center justify-between">
        <span
          class="text-sm font-semibold"
          :class="day.isToday ? 'text-ink-green-7' : 'text-ink-gray-7'"
        >
          {{ day.label }}<span v-if="day.isToday"> · {{ __('hoy') }}</span>
        </span>
        <button
          type="button"
          class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('Nueva publicación este día')"
          :title="__('Nueva publicación este día')"
          @click="emit('open-new', day)"
        >
          <span class="lucide-plus size-5" aria-hidden="true" />
        </button>
      </div>
      <div class="flex flex-col gap-1">
        <CalendarPost
          v-for="p in postsByDay[day.key] || []"
          :key="p.name"
          :post="p"
          shape="row"
          :branch="branchOf(p)"
          @open="emit('open-edit', p)"
          @plan="emit('plan', p)"
        />
      </div>
    </div>
  </div>

  <div
    v-else
    ref="grid"
    class="p-4"
    @keydown="onKeydown"
    @keyup="onKeyup"
    @focusout="byKeys && putBack()"
  >
    <p class="sr-only" role="status">{{ said }}</p>
    <!-- weekday header -->
    <div
      class="grid grid-cols-7 gap-1 text-center text-[0.625rem] font-bold uppercase tracking-wide text-ink-gray-4"
    >
      <div v-for="d in WEEKDAYS" :key="d">{{ d }}</div>
    </div>
    <!-- month (42) or week (7) grid — same cells, driven by `days` length -->
    <div class="mt-1 grid grid-cols-7 gap-1">
      <div
        v-for="day in days"
        :key="day.key"
        class="min-h-23 cursor-pointer rounded-6 border p-1 text-left"
        :class="[
          isBlackout(day)
            ? 'border-outline-gray-2 bg-surface-gray-3 opacity-60'
            : day.isToday
              ? 'border-green-400 dark:border-green-500 bg-surface-base'
              : day.inMonth
                ? 'border-outline-gray-2 bg-surface-base hover:border-outline-gray-3'
                : 'border-transparent bg-surface-gray-1/50',
          dragOver === day.key
            ? 'ring-2 ring-green-400 dark:ring-green-500'
            : '',
          day.key < todayKey ? 'opacity-70' : '',
        ]"
        :title="isBlackout(day) ? __('Día bloqueado') : undefined"
        :data-testid="
          isBlackout(day) ? `cal-blackout-${day.key}` : `cal-day-${day.key}`
        "
        @click="emit('open-new', day)"
        @dragover.prevent="onDragOver(day)"
        @dragleave="dragOver = dragOver === day.key ? '' : dragOver"
        @drop="onDrop(day)"
      >
        <!-- season ribbons: label on the span's first visible day, emoji elsewhere -->
        <div
          v-for="rib in seasonByDay[day.key] || []"
          :key="rib.name"
          class="mb-0.5 truncate rounded-1 bg-surface-amber-1 px-1 text-[0.53125rem] font-semibold leading-tight text-ink-amber-9 dark:bg-amber-300/15 dark:text-amber-200"
          :title="rib.label"
        >
          {{ rib.isStart ? rib.label : rib.emoji }}
        </div>
        <div
          class="mb-0.5 text-[0.6875rem]"
          :class="
            day.isToday ? 'font-bold text-ink-green-7' : 'text-ink-gray-6'
          "
        >
          <span
            v-if="isBlackout(day)"
            class="mr-0.5"
            :title="__('Día bloqueado')"
            >🚫</span
          >{{ day.n }}
        </div>
        <div class="flex flex-col gap-0.5">
          <CalendarPost
            v-for="p in cellPosts(day)"
            :key="p.name"
            :post="p"
            :branch="branchOf(p)"
            draggable
            @open="emit('open-edit', p)"
            @plan="emit('plan', p)"
            @lift="dragged = p"
            @drop="dragged = null"
          />
          <button
            v-if="hiddenCount(day)"
            class="rounded-4 px-1 py-0.5 text-left text-[0.625rem] font-semibold text-ink-gray-5 hover:bg-surface-gray-2 hover:text-ink-gray-8"
            @click.stop="expand(day)"
          >
            +{{ hiddenCount(day) }} {{ __('más') }}
          </button>
        </div>
      </div>
    </div>

    <!-- pillar legend -->
    <div class="mt-3 flex flex-wrap items-center gap-1.5 text-[0.65625rem]">
      <span class="font-semibold text-ink-gray-5">{{ __('Tipo') }}:</span>
      <span
        v-for="pl in PILLARS"
        :key="pl.kind"
        class="rounded-4 px-1.5 py-0.5 font-medium"
        :class="pl.chip"
        >{{ pl.emoji }} {{ pl.kind }}</span
      >
    </div>
    <!-- channel status-dot legend -->
    <div
      class="mt-1.5 flex flex-wrap items-center gap-2 text-[0.65625rem] text-ink-gray-6"
    >
      <span class="font-semibold text-ink-gray-5">{{ __('Canal') }}:</span>
      <span
        v-for="sd in DOT_LEGEND"
        :key="sd.status"
        class="inline-flex items-center gap-1"
      >
        <span class="inline-block size-1.5 rounded-full" :class="sd.dot" />{{
          sd.label
        }}
      </span>
    </div>

    <!-- unscheduled drafts tray -->
    <div v-if="drafts.length" class="mt-4">
      <div
        class="mb-1 text-[0.625rem] font-bold uppercase tracking-wide text-ink-gray-4"
      >
        {{ __('Borradores sin programar') }}
      </div>
      <div class="flex flex-wrap gap-1.5">
        <CalendarPost
          v-for="p in drafts"
          :key="p.name"
          :post="p"
          shape="tray"
          :branch="branchOf(p)"
          draggable
          @open="emit('open-edit', p)"
          @plan="emit('plan', p)"
          @lift="dragged = p"
          @drop="dragged = null"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, nextTick, watch } from 'vue'
import { createResource } from 'frappe-ui'
import CalendarPost from '@/components/doco/social/CalendarPost.vue'
import { isMobile } from '@/composables/breakpoint'
import {
  WEEKDAYS,
  PILLARS,
  canMove,
  dayWords,
  statusDot,
  stepDay,
} from '@/composables/socialCalendar'

const props = defineProps({
  days: { type: Array, default: () => [] },
  postsByDay: { type: Object, default: () => ({}) },
  agendaDays: { type: Array, default: () => [] },
  drafts: { type: Array, default: () => [] },
  calView: { type: String, default: 'month' },
  seasonByDay: { type: Object, default: () => ({}) },
  todayKey: { type: String, default: '' },
  /** (shop) → its name, while the calendar shows several branches; null otherwise. */
  shopLabel: { type: Function, default: null },
})
const emit = defineEmits(['open-new', 'open-edit', 'plan', 'reschedule'])

// list view (explicit) OR mobile (the grid is unreadable at phone widths)
const isList = computed(() => props.calView === 'list' || isMobile.value)

const branchOf = (p) => (props.shopLabel ? props.shopLabel(p.shop) : '')

// The list opens on the month, so its drafts take three rows until asked for more.
const allDrafts = ref(false)
const shownDrafts = computed(() =>
  allDrafts.value || props.drafts.length <= 4
    ? props.drafts
    : props.drafts.slice(0, 3),
)

// ── month-cell overflow: cap at 4 tiles, «+N más» expands the day in place ──
// (week cells have room; list view shows everything by design)
const CELL_CAP = 4
const expandedDays = ref(new Set())
watch(
  () => props.days[0]?.key,
  () => (expandedDays.value = new Set()),
) // new window, collapse
function cellPosts(day) {
  const list = props.postsByDay[day.key] || []
  if (
    props.calView !== 'month' ||
    list.length <= CELL_CAP ||
    expandedDays.value.has(day.key)
  )
    return list
  return list.slice(0, CELL_CAP - 1)
}
function hiddenCount(day) {
  const list = props.postsByDay[day.key] || []
  if (
    props.calView !== 'month' ||
    expandedDays.value.has(day.key) ||
    list.length <= CELL_CAP
  )
    return 0
  return list.length - (CELL_CAP - 1)
}
function expand(day) {
  expandedDays.value = new Set(expandedDays.value).add(day.key)
}

// ── blackout days (store-wide "no posting" days) — non-droppable + muted (B4) ──
// The composable is frozen, so the grid owns this resource; it fetches over its own
// visible range (props.days) and refetches when the shell shifts month/week.
const blackoutsRes = createResource({
  url: 'doco_marketing.api.social.get_blackouts',
  makeParams: () => ({
    start: props.days[0]?.key,
    end: props.days[props.days.length - 1]?.key,
  }),
  auto: true,
})
const blackoutSet = computed(() => new Set(blackoutsRes.data || []))
const isBlackout = (day) => blackoutSet.value.has(day.key)
watch(
  () => `${props.days[0]?.key}|${props.days[props.days.length - 1]?.key}`,
  () => blackoutsRes.reload(),
)

const DOT_LEGEND = [
  { status: 'Published', label: __('Publicada'), dot: statusDot('Published') },
  { status: 'Scheduled', label: __('Programada'), dot: statusDot('Scheduled') },
  { status: 'Failed', label: __('Falló'), dot: statusDot('Failed') },
  { status: 'Skipped', label: __('Omitido'), dot: statusDot('Skipped') },
]

const takesPosts = (key) => key >= props.todayKey && !blackoutSet.value.has(key)
const dragged = ref(null)
const dragOver = ref('')
function onDragOver(day) {
  if (takesPosts(day.key)) dragOver.value = day.key
}
function onDrop(day) {
  dragOver.value = ''
  const p = dragged.value
  dragged.value = null
  if (!p || !takesPosts(day.key)) return
  emit('reschedule', { post: p, dayKey: day.key })
}

// ── the same carry from the keyboard ──
const STEP = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
const grid = ref(null)
const byKeys = ref(false)
const said = ref('')
const dayOf = (p) => (p.scheduled_time || '').slice(0, 10)

function focusedPost(event) {
  const name = event.target?.closest?.('[data-post]')?.dataset.post
  if (!name) return null
  return [...Object.values(props.postsByDay).flat(), ...props.drafts].find(
    (p) => p.name === name,
  )
}

function onKeydown(event) {
  if (event.key === 'Escape' && byKeys.value) {
    event.stopPropagation()
    putBack()
    return
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return
  const post = focusedPost(event)
  if (!post) return
  if (event.key.toLowerCase() === 'm') {
    event.preventDefault()
    emit('plan', post)
    return
  }
  const step = STEP[event.key]
  if (!step || !event.shiftKey || isList.value || !canMove(post)) return
  event.preventDefault()
  const from = byKeys.value ? dragOver.value : dayOf(post)
  const to = stepDay(
    props.days.map((d) => d.key),
    from,
    step,
    takesPosts,
  )
  if (!to) return
  byKeys.value = true
  dragged.value = post
  dragOver.value = to
  said.value = dayWords(to)
}

async function onKeyup(event) {
  if (event.key !== 'Shift' || !byKeys.value) return
  const { name } = dragged.value
  const day = { key: dragOver.value }
  byKeys.value = false
  onDrop(day)
  // The post is another day's now: the focus goes with it, past a full day's «+N más».
  expand(day)
  await nextTick()
  grid.value
    ?.querySelector(`[data-post="${CSS.escape(name)}"]`)
    ?.focus({ preventScroll: true })
}

function putBack() {
  byKeys.value = false
  dragged.value = null
  dragOver.value = ''
  said.value = ''
}
</script>
