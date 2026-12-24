<!--
  CalendarGrid — the days of Redes with their posts, as a list (a phone, or «Lista») or as
  a grid of weeks: one, a month, or the four that Hoy looks ahead. A post is carried to
  another day by dragging it or with Shift held and the arrows (letting Shift go drops it,
  Esc leaves it), and past or blocked days take none; «⋯» or «m» opens «Mover o duplicar»
  anywhere, a phone included. The drafts with no date lead Calendario's list and close
  everything else. Emits open-new(day), open-edit(post), plan(post) and
  reschedule({ post, dayKey }); the page owns the data and its filters.
-->
<template>
  <div
    v-if="isList"
    class="flex max-w-3xl flex-col gap-3 px-4 pb-6 pt-2"
    @keydown="onKeydown"
  >
    <section
      v-if="drafts.length"
      :class="ahead ? 'order-last' : ''"
      :aria-label="__('Sin fecha')"
      data-testid="undated"
    >
      <div class="flex min-h-11 items-center gap-2 text-base">
        <span class="font-semibold text-ink-gray-9">{{ __('Sin fecha') }}</span>
        <span class="num text-ink-gray-7">{{ drafts.length }}</span>
      </div>
      <div class="flex flex-col gap-0.5">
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
          class="press min-h-11 self-start rounded-full px-3 text-base font-medium text-ink-gray-8"
          @click="allDrafts = true"
        >
          {{ __('+{0} más', [drafts.length - shownDrafts.length]) }}
        </button>
      </div>
    </section>
    <p
      v-if="!agendaDays.length"
      class="py-10 text-center text-base text-ink-gray-7"
    >
      {{ __('Sin publicaciones este mes') }}
    </p>
    <section v-for="day in agendaDays" :key="day.key" :aria-label="day.label">
      <div class="flex min-h-11 items-center gap-2 text-base">
        <span class="font-semibold text-ink-gray-9">{{ day.label }}</span>
        <span
          v-if="day.isToday"
          class="rounded-full bg-[var(--muelle-secondary-container)] px-2 text-sm font-medium text-[var(--muelle-on-secondary-container)]"
          >{{ __('Hoy') }}</span
        >
        <span
          v-if="!(postsByDay[day.key] || []).length"
          class="min-w-0 truncate text-sm text-ink-gray-7"
          >{{ isBlackout(day) ? __('Bloqueado') : __('Nada planeado') }}</span
        >
        <button
          v-if="takesPosts(day.key)"
          type="button"
          class="press ml-auto flex size-11 items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('Nueva publicación el {0}', [day.label])"
          :title="__('Nueva publicación este día')"
          @click="emit('open-new', day)"
        >
          <span class="lucide-plus size-5" aria-hidden="true" />
        </button>
      </div>
      <div
        v-if="(postsByDay[day.key] || []).length"
        class="flex flex-col gap-0.5"
      >
        <CalendarPost
          v-for="p in postsByDay[day.key]"
          :key="p.name"
          :post="p"
          shape="row"
          :branch="branchOf(p)"
          @open="emit('open-edit', p)"
          @plan="emit('plan', p)"
        />
      </div>
    </section>
  </div>

  <div
    v-else
    ref="grid"
    class="social-grid px-4 pb-6 pt-1"
    @keydown="onKeydown"
    @keyup="onKeyup"
    @focusout="byKeys && putBack()"
  >
    <p class="sr-only" role="status">{{ said }}</p>
    <div class="grid grid-cols-7 gap-1 px-1.5 text-sm text-ink-gray-7">
      <div v-for="d in WEEKDAYS" :key="d">{{ d }}</div>
    </div>
    <div class="mt-1 grid grid-cols-7 gap-1">
      <div
        v-for="day in days"
        :key="day.key"
        class="min-h-24 min-w-0 cursor-pointer rounded-5 p-1 text-left"
        :class="[
          takesPosts(day.key) && day.inMonth ? 'bg-surface-gray-1' : '',
          dragOver === day.key ? 'ring-2 ring-[var(--muelle-accent)]' : '',
        ]"
        :title="isBlackout(day) ? __('Día bloqueado') : undefined"
        :data-testid="
          isBlackout(day) ? `cal-blackout-${day.key}` : `cal-day-${day.key}`
        "
        @click="takesPosts(day.key) && emit('open-new', day)"
        @dragover.prevent="onDragOver(day)"
        @dragleave="dragOver = dragOver === day.key ? '' : dragOver"
        @drop="onDrop(day)"
      >
        <div class="mb-0.5 flex min-h-6 items-center gap-1 text-sm">
          <span
            class="num flex h-6 min-w-6 flex-none items-center justify-center rounded-full px-1"
            :class="
              day.isToday
                ? 'bg-[var(--muelle-secondary-container)] font-semibold text-[var(--muelle-on-secondary-container)]'
                : day.inMonth
                  ? 'text-ink-gray-8'
                  : 'text-ink-gray-6'
            "
            >{{ dayNumber(day) }}</span
          >
          <span
            v-if="isBlackout(day)"
            class="lucide-ban size-3.5 flex-none text-ink-gray-7"
            role="img"
            :aria-label="__('Día bloqueado')"
          />
          <span
            v-for="rib in seasonByDay[day.key] || []"
            :key="rib.name"
            class="min-w-0 flex-1 truncate rounded-full bg-surface-gray-3 px-1.5 text-xs text-ink-gray-8"
            :class="seasonSaid(rib, day) ? '' : 'h-1 self-center'"
            :title="seasonName(rib.label)"
            >{{ seasonSaid(rib, day) ? seasonName(rib.label) : '' }}</span
          >
        </div>
        <div class="flex flex-col gap-0.5">
          <CalendarPost
            v-for="p in cellPosts(day)"
            :key="p.name"
            :post="p"
            :branch="branchOf(p)"
            :opened="p.name === opened"
            draggable
            @open="emit('open-edit', p)"
            @plan="emit('plan', p)"
            @lift="dragged = p"
            @drop="dragged = null"
          />
          <button
            v-if="hiddenCount(day)"
            type="button"
            class="state-layer min-h-6 rounded-4 px-1.5 text-left text-xs font-medium text-ink-gray-8"
            @click.stop="expand(day)"
          >
            {{ __('+{0} más', [hiddenCount(day)]) }}
          </button>
        </div>
      </div>
    </div>

    <section
      v-if="drafts.length"
      class="mt-4"
      :aria-label="__('Sin fecha')"
      data-testid="undated"
    >
      <div class="mb-1 flex items-center gap-2 px-1.5 text-base">
        <span class="font-semibold text-ink-gray-9">{{ __('Sin fecha') }}</span>
        <span class="num text-ink-gray-7">{{ drafts.length }}</span>
      </div>
      <div class="flex flex-wrap gap-1.5">
        <CalendarPost
          v-for="p in drafts"
          :key="p.name"
          :post="p"
          shape="tray"
          :branch="branchOf(p)"
          :opened="p.name === opened"
          draggable
          @open="emit('open-edit', p)"
          @plan="emit('plan', p)"
          @lift="dragged = p"
          @drop="dragged = null"
        />
      </div>
    </section>
  </div>
</template>

<script setup>
import { ref, computed, nextTick, watch } from 'vue'
import { createResource } from 'frappe-ui'
import CalendarPost from '@/components/doco/social/CalendarPost.vue'
import { isMobile } from '@/composables/breakpoint'
import {
  WEEKDAYS,
  canMove,
  dayWords,
  seasonName,
  stepDay,
} from '@/composables/socialCalendar'
import { tenantLocale } from '@/utils/tenantFormat'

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
  /** Hoy: the days from now on, so a full month's rules do not apply. */
  ahead: { type: Boolean, default: false },
  /** The post open beside the calendar. */
  opened: { type: String, default: '' },
})
const emit = defineEmits(['open-new', 'open-edit', 'plan', 'reschedule'])

// list view (explicit) OR mobile (the grid is unreadable at phone widths)
const isList = computed(() => props.calView === 'list' || isMobile.value)

const branchOf = (p) => (props.shopLabel ? props.shopLabel(p.shop) : '')
// The first of a month says which one it is.
const dayNumber = (day) =>
  day.n === 1 && day.date
    ? `1 ${day.date.toLocaleDateString(tenantLocale(), { month: 'short' })}`
    : day.n
// A season says its name where it starts and on each week's first day; the rest is a line.
const seasonSaid = (rib, day) =>
  rib.isStart || day.key === props.days[0]?.key || day.date?.getDay() === 1

// The list opens on its days, so the drafts take three rows until asked for more.
const allDrafts = ref(false)
const shownDrafts = computed(() =>
  allDrafts.value || props.drafts.length <= 4
    ? props.drafts
    : props.drafts.slice(0, 3),
)

// ── a full day shows three posts and «+N más», which opens it in place ──
// (one week alone has room for all of them; a list shows everything)
const CELL_CAP = 3
const oneWeek = computed(() => props.days.length <= 7)
const expandedDays = ref(new Set())
watch(
  () => props.days[0]?.key,
  () => (expandedDays.value = new Set()),
) // new window, collapse
function cellPosts(day) {
  const list = props.postsByDay[day.key] || []
  if (
    oneWeek.value ||
    list.length <= CELL_CAP ||
    expandedDays.value.has(day.key)
  )
    return list
  return list.slice(0, CELL_CAP - 1)
}
function hiddenCount(day) {
  const list = props.postsByDay[day.key] || []
  if (
    oneWeek.value ||
    expandedDays.value.has(day.key) ||
    list.length <= CELL_CAP
  )
    return 0
  return list.length - (CELL_CAP - 1)
}
function expand(day) {
  expandedDays.value = new Set(expandedDays.value).add(day.key)
}

// ── the days the shop publishes nothing: they take no post ──
// Read over the days on screen, again when they change.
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

<style scoped>
/* A narrow day (the calendar beside the pane, a tablet) keeps the hour and gives the title two lines. */
.social-grid {
  container-type: inline-size;
}
@container (max-width: 44rem) {
  .social-grid :deep(.post-networks) {
    display: none;
  }
  .social-grid :deep(.post-title) {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    white-space: normal;
  }
}
</style>
