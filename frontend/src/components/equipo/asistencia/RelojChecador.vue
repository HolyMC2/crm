<template>
  <!-- The shared clock by the door: find your name, one big button at the
       thumb, and the answer over the list the moment it is tapped, so the next
       person is already choosing theirs. -->
  <div
    class="flex min-h-0 flex-1 flex-col"
    data-testid="asistencia-kiosco"
    @pointerdown.passive="touched"
  >
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-5xl space-y-3 px-4 pb-4 pt-1 sm:px-6">
        <div
          class="sticky top-0 z-10 flex min-h-20 items-center gap-4 rounded-7 px-4 py-3"
          :class="band.fill"
          role="status"
          aria-live="assertive"
          :data-testid="last ? 'kiosco-feedback' : 'kiosco-clock'"
          :data-estado="last?.state || ''"
        >
          <span
            v-if="last"
            :class="[band.icon, 'size-8 flex-none']"
            aria-hidden="true"
          />
          <div class="min-w-0 flex-1">
            <template v-if="last">
              <p class="break-words text-xl font-semibold leading-tight">
                {{ last.name }}
              </p>
              <p class="text-base">{{ band.words }}</p>
            </template>
            <template v-else>
              <p
                class="num text-4xl font-semibold leading-none text-ink-gray-9"
              >
                {{ clockTime }}
              </p>
              <p class="text-base text-ink-gray-7">{{ clockDate }}</p>
            </template>
          </div>
        </div>
        <slot />
        <EmptyState
          v-if="!shown.length"
          :title="
            search
              ? __('Nobody with that name', null, 'Asistencia')
              : __('Nobody works here yet', null, 'Asistencia')
          "
        />
        <ul
          v-else
          class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
          data-testid="kiosco-list"
        >
          <li v-for="p in shown" :key="p.employee">
            <button
              type="button"
              class="state-layer flex min-h-16 w-full items-center gap-3 rounded-6 px-4 py-2 text-left"
              :class="
                p.employee === chosen
                  ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                  : 'bg-surface-gray-1'
              "
              :aria-pressed="String(p.employee === chosen)"
              :data-kiosco-employee="p.employee"
              @click="choose(p)"
            >
              <span class="min-w-0 flex-1">
                <span class="block text-lg font-medium text-ink-gray-9">{{
                  p.employee_name
                }}</span>
                <span
                  class="block text-base"
                  :class="
                    p.status === 'dentro'
                      ? 'text-ink-green-8'
                      : 'text-ink-gray-7'
                  "
                  >{{ p.words }}</span
                >
              </span>
            </button>
          </li>
        </ul>
      </div>
    </div>
    <div
      v-if="mine"
      class="flex-none space-y-2 rounded-t-8 bg-[var(--muelle-surface-container-high)] px-4 pb-3 pt-3"
      data-testid="kiosco-panel"
    >
      <div class="mx-auto flex w-full max-w-xl items-center gap-2">
        <p class="min-w-0 flex-1 text-lg font-semibold text-ink-gray-9">
          {{ mine.employee_name }}
        </p>
        <button
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('It is not me', null, 'Asistencia')"
          :title="__('It is not me', null, 'Asistencia')"
          data-testid="kiosco-next"
          @click="chosen = ''"
        >
          <span class="lucide-x size-5" aria-hidden="true" />
        </button>
      </div>
      <button
        v-if="canRegister"
        type="button"
        class="press mx-auto flex min-h-16 w-full max-w-xl items-center justify-center gap-3 rounded-full bg-[var(--muelle-accent)] px-6 text-xl font-semibold text-[var(--muelle-accent-ink)]"
        data-testid="kiosco-punch"
        @click="punch"
      >
        <span
          :class="[
            mine.next_log_type === 'OUT' ? 'lucide-log-out' : 'lucide-log-in',
            'size-6',
          ]"
          aria-hidden="true"
        />
        {{
          mine.next_log_type === 'OUT'
            ? __('Mark exit', null, 'Asistencia')
            : __('Mark entry', null, 'Asistencia')
        }}
      </button>
      <p v-else class="mx-auto w-full max-w-xl text-base text-ink-gray-7">
        {{
          __(
            'This account cannot mark. Ask whoever runs the team to sign in here.',
            null,
            'Asistencia',
          )
        }}
      </p>
    </div>
  </div>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { EmptyState } from '@/components/ui'
import { tenantLocale } from '@/utils/tenantFormat'
import { matchTokens } from '@/vendor/muelle-shell/contracts'
import { clock } from '../semana'
import { minuteOf, person } from './equipoHoy'

const props = defineProps({
  rows: { type: Array, default: () => [] },
  today: { type: String, required: true },
  search: { type: String, default: '' },
  canRegister: { type: Boolean, default: false },
  /** ms between this device's clock and the shop's. */
  gap: { type: Number, default: 0 },
  /** The mark just tapped, live: its state moves as the server answers. */
  last: { type: Object, default: null },
})
const emit = defineEmits(['punch', 'forget', 'clear-search'])

// Whoever walks away with their name open must not mark for the next person.
const IDLE_MS = 20000
const SHOWN_MS = 5000

const chosen = ref('')
const people = computed(() =>
  props.rows
    .map((row) => person(row, props.today))
    .sort((a, b) => a.employee_name.localeCompare(b.employee_name)),
)
const shown = computed(() =>
  people.value.filter((p) => matchTokens(props.search, p.employee_name)),
)
const mine = computed(
  () => people.value.find((p) => p.employee === chosen.value) || null,
)

const tick = ref(Date.now())
const now = computed(() => new Date(tick.value + props.gap))
const clockTime = computed(() =>
  new Intl.DateTimeFormat(tenantLocale(), {
    hour: 'numeric',
    minute: '2-digit',
  }).format(now.value),
)
const clockDate = computed(() =>
  new Intl.DateTimeFormat(tenantLocale(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(now.value),
)

const PLAIN = { fill: 'bg-surface-gray-1' }
const band = computed(() => {
  const mark = props.last
  if (!mark) return PLAIN
  const at = clock(minuteOf(mark.told || mark.at))
  const said =
    mark.type === 'OUT'
      ? __('Left at {0}', [at], 'Asistencia')
      : __('In at {0}', [at], 'Asistencia')
  if (mark.state === 'no')
    return {
      fill: 'bg-surface-red-1 text-ink-red-7',
      icon: 'lucide-circle-x',
      words: __('Not saved. {0}', [mark.reason], 'Asistencia'),
    }
  if (mark.state === 'espera')
    return {
      fill: 'bg-surface-amber-1 text-ink-amber-8',
      icon: 'lucide-cloud-off',
      words: __(
        '{0}, no connection: it is kept here and goes by itself.',
        [at],
        'Asistencia',
      ),
    }
  if (mark.repeated)
    return {
      fill: 'bg-surface-amber-1 text-ink-amber-8',
      icon: 'lucide-circle-check',
      words: __('It was already marked at {0}', [at], 'Asistencia'),
    }
  return {
    fill: 'bg-surface-green-1 text-ink-green-8',
    icon: 'lucide-circle-check',
    words: said,
  }
})

let idle = null
let shownAt = 0
function touched() {
  clearTimeout(idle)
  idle = setTimeout(() => (chosen.value = ''), IDLE_MS)
}
function choose(p) {
  chosen.value = chosen.value === p.employee ? '' : p.employee
}
function punch() {
  const p = mine.value
  if (!p) return
  navigator.vibrate?.(10)
  chosen.value = ''
  shownAt = Date.now()
  emit('punch', p)
  emit('clear-search')
}
const beat = setInterval(() => {
  if (typeof document !== 'undefined' && document.hidden) return
  tick.value = Date.now()
  // A mark still on its way, or refused, stays until it is settled or read.
  const state = props.last?.state
  if (
    props.last &&
    state !== 'va' &&
    state !== 'no' &&
    Date.now() - shownAt > SHOWN_MS
  )
    emit('forget')
}, 1000)
onMounted(() => (tick.value = Date.now()))
onBeforeUnmount(() => {
  clearInterval(beat)
  clearTimeout(idle)
})
</script>
