<template>
  <!-- Equipo › Asistencia: the team's day, the shared clock by the door, the
       week's shifts, the period's hours and what the team paid. The title
       opens the others; each has its own address (?vista=), so a tablet can
       open straight on the clock. -->
  <div class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
    <AppBar
      :title="VISTAS[view]()"
      :context="__('Attendance', null, 'Asistencia')"
      :back="{ path: '/equipo' }"
      :back-label="__('Back to Equipo', null, 'Asistencia')"
      :scopes="phone ? scopes : []"
      :scope="view"
      :scope-title="__('Attendance', null, 'Asistencia')"
      :loading="loading && !!board"
      :searchable="!!board && board.rows.length > 0"
      :search="search"
      :search-label="
        view === 'reloj'
          ? __('Find your name', null, 'Asistencia')
          : __('Search person', null, 'Asistencia')
      "
      @update:scope="go"
      @update:search="(value) => (search = value)"
    >
      <template v-if="exportable" #actions>
        <button
          type="button"
          class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7"
          :disabled="exporting"
          :aria-label="__('Export CSV', null, 'Asistencia')"
          :title="__('Export CSV', null, 'Asistencia')"
          data-testid="asistencia-export"
          @click="exportCsv"
        >
          <span class="lucide-download size-6" aria-hidden="true" />
        </button>
      </template>
    </AppBar>
    <div v-if="!phone" class="flex-none px-4 pb-2 sm:px-6">
      <Segmented
        :model-value="view"
        :options="scopes"
        fit="content"
        :label="__('Attendance', null, 'Asistencia')"
        data-testid="asistencia-tabs"
        @update:model-value="go"
      />
    </div>
    <EmptyState
      v-if="problem && !board"
      role="alert"
      state="error"
      :title="problem.title"
      :message="problem.detail"
      :action="__('Try again', null, 'Asistencia')"
      @action="load()"
    />
    <EmptyState
      v-else-if="!board"
      state="loading"
      :title="__('Loading attendance…', null, 'Asistencia')"
    />
    <RelojChecador
      v-else-if="view === 'reloj'"
      :rows="rows"
      :today="today"
      :search="search"
      :can-register="!!board.can_register"
      :gap="gap"
      :last="last"
      @punch="(p) => punch(p, 'AUTO', 'muelle-kiosco')"
      @forget="last = null"
      @clear-search="search = ''"
    >
      <MarcasPendientes
        :marks="queue.marks.filter((mark) => mark.id !== last?.id)"
        @send="queue.send()"
        @read="(id) => queue.drop((mark) => mark.id === id)"
      />
    </RelojChecador>
    <div v-else class="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-12">
      <div class="mx-auto w-full max-w-3xl space-y-3 px-4 pt-1 sm:px-6">
        <MarcasPendientes
          :marks="queue.marks"
          @send="queue.send()"
          @read="(id) => queue.drop((mark) => mark.id === id)"
        />
        <EquipoHoy
          v-if="!view"
          :rows="rows"
          :date="date"
          :today="today"
          :search="search"
          :branch="branch"
          :branches="branches"
          :can-register="!!board.can_register"
          @move="(days) => setDay(moveDay(date, days))"
          @day="setDay"
          @branch="setBranch"
          @punch="(p) => punch(p, p.next_log_type, 'muelle-equipo')"
          @team="router.push('/equipo')"
        />
        <TurnosSemana
          v-else-if="view === 'turnos'"
          :company="company"
          :branch="branch"
          :today="today"
          :search="search"
        />
        <HorasPeriodo
          v-else-if="view === 'horas'"
          ref="hoursView"
          :company="company"
          :today="today"
          :search="search"
          @exportable="(on) => (hoursExportable = on)"
        />
        <GastosEquipo
          v-else
          :company="company"
          :today="today"
          :search="search"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  ref,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import { AppBar, EmptyState, Segmented } from '@/components/ui'
import EquipoHoy from '@/components/equipo/asistencia/EquipoHoy.vue'
import MarcasPendientes from '@/components/equipo/asistencia/MarcasPendientes.vue'
import { downloadCsv } from '@/components/equipo/asistencia/csv'
import {
  clockGap,
  isoDay,
  moveDay,
  stamp,
  withMark,
} from '@/components/equipo/asistencia/equipoHoy'
import { usePorMandar } from '@/components/equipo/asistencia/porMandar'
import { isMobile as phone } from '@/composables/breakpoint'
import { useLiveList } from '@/composables/liveList'
import { comprasApi, problemOf } from '@/composables/useCompras'

const RelojChecador = defineAsyncComponent(
  () => import('@/components/equipo/asistencia/RelojChecador.vue'),
)
const TurnosSemana = defineAsyncComponent(
  () => import('@/components/equipo/asistencia/TurnosSemana.vue'),
)
const HorasPeriodo = defineAsyncComponent(
  () => import('@/components/equipo/asistencia/HorasPeriodo.vue'),
)
const GastosEquipo = defineAsyncComponent(
  () => import('@/components/equipo/asistencia/GastosEquipo.vue'),
)

const API = 'doco.workspaces.asistencia.'
const VISTAS = {
  '': () => __('The team today', null, 'Asistencia'),
  reloj: () => __('Time clock', null, 'Asistencia'),
  turnos: () => __('Shifts', null, 'Asistencia'),
  horas: () => __('Hours and lateness', null, 'Asistencia'),
  gastos: () => __('Team expenses', null, 'Asistencia'),
}
const route = useRoute()
const router = useRouter()

const view = computed(() =>
  Object.hasOwn(VISTAS, String(route.query.vista || ''))
    ? String(route.query.vista || '')
    : '',
)
const scopes = computed(() =>
  Object.entries(VISTAS).map(([value, label]) => ({ value, label: label() })),
)
function go(value) {
  search.value = ''
  last.value = null
  router.replace({ query: { ...route.query, vista: value || undefined } })
  if (value === 'reloj' && date.value !== today.value) setDay(today.value)
}

const board = ref(null)
const loading = ref(false)
const problem = ref(null)
const search = ref('')
const branch = ref('')
const branches = ref([])
const gap = ref(0)
const today = ref(isoDay(new Date()))
const date = ref(today.value)
const company = computed(
  () => board.value?.company || board.value?.companies?.[0] || '',
)

// The marks still on their way show on the board as if they were on it.
const queue = usePorMandar()
const rows = computed(() => {
  const list = board.value?.rows || []
  const mine = queue.marks.filter(
    (mark) => mark.state !== 'no' && mark.at.startsWith(date.value),
  )
  if (!mine.length) return list
  return list.map((row) =>
    mine
      .filter((mark) => mark.employee === row.employee)
      .reduce((now, mark) => withMark(now, mark), row),
  )
})

let ticket = 0
async function load({ quiet = false } = {}) {
  const mine = ++ticket
  // What the server had already answered when this read began is on it.
  const known = new Set(
    queue.marks.filter((mark) => mark.state === 'ya').map((mark) => mark.id),
  )
  loading.value = !quiet
  if (!quiet) problem.value = null
  const args = { date: date.value }
  if (branch.value) args.branch = branch.value
  try {
    const got = await comprasApi(`${API}resumen_asistencia`, args)
    if (mine !== ticket) return
    if (got?.now) {
      gap.value = clockGap(got.now)
      const shopDay = got.now.slice(0, 10)
      // A device on another day opens on the shop's.
      const wasToday = date.value === today.value
      today.value = shopDay
      if (wasToday && date.value !== shopDay) {
        date.value = shopDay
        return load({ quiet })
      }
    }
    board.value = got
    if (!branch.value) branches.value = got?.branches || []
    queue.drop((mark) => known.has(mark.id))
  } catch (error) {
    if (mine !== ticket) return
    const info = problemOf(error)
    if (info.kind === 'permission') board.value = null
    else if (quiet) return
    problem.value = info
    if (board.value) toast.error(info.detail)
  } finally {
    if (mine === ticket) loading.value = false
  }
}
function setDay(value) {
  date.value = value
  load()
}
function setBranch(value) {
  branch.value = value
  load()
}
useLiveList(
  () => (board.value ? ['Employee Checkin', 'Shift Assignment'] : ''),
  () => load({ quiet: true }),
)

// The tap is the mark: it is on the board and on the clock at once, with the
// shop's hour; the queue sends it and says so when it cannot.
const last = ref(null)
function punch(p, log, device) {
  last.value = queue.add({
    employee: p.employee,
    name: p.employee_name,
    type: p.next_log_type,
    log,
    device,
    at: stamp(new Date(Date.now() + gap.value)),
  })
}
const stopHearing = queue.hear((mark) => {
  if (mark.state === 'no') {
    navigator.vibrate?.([40, 60, 40])
    return
  }
  load({ quiet: true })
})
onBeforeUnmount(stopHearing)

const hoursView = ref(null)
const hoursExportable = ref(false)
const exporting = ref(false)
const exportable = computed(() =>
  view.value === 'horas'
    ? hoursExportable.value
    : !view.value && Boolean(board.value?.rows?.length),
)
async function exportCsv() {
  if (view.value === 'horas') return hoursView.value?.exportCsv()
  exporting.value = true
  try {
    const args = { from_date: date.value, to_date: date.value }
    if (branch.value) args.branch = branch.value
    const got = await comprasApi(`${API}exportar_asistencia_csv`, args)
    downloadCsv(got?.filename || `asistencia_${date.value}.csv`, got?.csv || '')
  } catch (error) {
    toast.error(problemOf(error).detail)
  } finally {
    exporting.value = false
  }
}

onMounted(() => load())
</script>
