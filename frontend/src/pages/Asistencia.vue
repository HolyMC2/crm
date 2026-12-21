<template>
  <div class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
    <AppBar
      :back="true"
      back-label="Equipo"
      context="Equipo"
      title="Asistencia"
      @back="onBack"
    >
      <template #actions>
        <button
          v-if="activeTab === 'registro' && mode === 'equipo' && board"
          type="button"
          class="press flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-ink-gray-8 active:bg-surface-gray-2 [@media(hover:hover)]:hover:bg-surface-gray-2"
          :disabled="exporting"
          data-testid="asistencia-export"
          @click="exportCsv"
        >
          <span class="lucide-download size-4" aria-hidden="true" />
          <span>{{ exporting ? 'Exportando…' : 'Exportar CSV' }}</span>
        </button>
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-28 sm:pb-12">
      <div class="mx-auto w-full max-w-4xl space-y-4 px-4 pt-3 sm:px-6">
        <Segmented
          v-model="activeTab"
          :options="TAB_OPTIONS"
          fit="content"
          label="Secciones de asistencia"
          data-testid="asistencia-tabs"
        />

        <TurnosPrenominaPanel
          v-if="activeTab === 'turnos'"
          :company="activeCompany"
          :branch="selectedBranch"
        />

        <GastosReembolsoPanel
          v-else-if="activeTab === 'gastos'"
          :company="activeCompany"
        />

        <template v-else>
          <Segmented
            v-model="mode"
            :options="MODE_OPTIONS"
            label="Modo de vista"
            data-testid="asistencia-mode"
          />

          <EmptyState
            v-if="guard"
            role="alert"
            state="error"
            :title="guard.title"
            :message="guard.detail"
            action="Reintentar"
            @action="load"
          />
          <EmptyState
            v-else-if="!board && loading"
            role="status"
            state="loading"
            title="Cargando asistencia…"
          />

          <template v-else-if="board">
            <div
              v-if="notice && mode === 'equipo'"
              role="status"
              data-testid="asistencia-notice"
              class="rounded-6 bg-surface-green-1 px-3 py-2.5 text-sm text-ink-green-8"
            >
              {{ notice }}
            </div>
            <div
              v-if="problem"
              role="alert"
              data-testid="asistencia-problem"
              class="rounded-6 bg-surface-red-1 px-3 py-2.5 text-sm text-ink-red-7"
            >
              {{ problem }}
            </div>

            <section
              v-if="mode === 'equipo'"
              class="space-y-4"
              data-testid="asistencia-equipo"
            >
              <div
                class="flex flex-wrap items-center justify-between gap-2 rounded-6 border border-outline-gray-2 bg-surface-gray-1 p-2.5"
              >
                <div class="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-2 [@media(hover:hover)]:hover:bg-surface-gray-2"
                    aria-label="Día anterior"
                    data-testid="date-prev"
                    @click="shiftDate(-1)"
                  >
                    <span
                      class="lucide-chevron-left size-5"
                      aria-hidden="true"
                    />
                  </button>
                  <input
                    v-model="selectedDate"
                    type="date"
                    aria-label="Fecha"
                    data-testid="asistencia-date"
                    class="min-h-11 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm font-medium text-ink-gray-9"
                    @change="load"
                  />
                  <button
                    type="button"
                    class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-2 [@media(hover:hover)]:hover:bg-surface-gray-2"
                    aria-label="Día siguiente"
                    data-testid="date-next"
                    @click="shiftDate(1)"
                  >
                    <span
                      class="lucide-chevron-right size-5"
                      aria-hidden="true"
                    />
                  </button>
                  <button
                    v-if="selectedDate !== todayIso"
                    type="button"
                    class="press min-h-11 rounded-6 px-3 text-sm font-medium text-ink-gray-7 active:bg-surface-gray-2 [@media(hover:hover)]:hover:bg-surface-gray-2"
                    data-testid="date-today"
                    @click="goToday"
                  >
                    Hoy
                  </button>
                </div>

                <label
                  v-if="branches.length > 1"
                  class="flex items-center gap-2 text-sm text-ink-gray-7"
                >
                  <span class="sr-only">Sucursal</span>
                  <select
                    v-model="selectedBranch"
                    aria-label="Sucursal"
                    data-testid="asistencia-branch"
                    class="min-h-11 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
                    @change="load"
                  >
                    <option value="">Todas las sucursales</option>
                    <option v-for="b in branches" :key="b" :value="b">
                      {{ b }}
                    </option>
                  </select>
                </label>
              </div>

              <KpiGrid
                aria-label="Resumen del día"
                data-testid="asistencia-kpis"
              >
                <KpiTile
                  label="Presentes"
                  :value="kpis.presentes"
                  :hint="
                    kpis.en_turno
                      ? `${kpis.en_turno} en turno ahora`
                      : `${kpis.total} en plantilla`
                  "
                  :tone="kpis.presentes > 0 ? 'success' : 'neutral'"
                  data-kpi="presentes"
                />
                <KpiTile
                  label="Tarde"
                  :value="kpis.tarde"
                  :hint="
                    kpis.tarde
                      ? 'Llegaron después de tolerancia'
                      : 'Sin retardos'
                  "
                  :tone="kpis.tarde > 0 ? 'warning' : 'neutral'"
                  data-kpi="tarde"
                />
                <KpiTile
                  label="Sin checar"
                  :value="kpis.ausentes"
                  :hint="
                    kpis.ausentes ? 'Sin registro de entrada' : 'Todos checaron'
                  "
                  :tone="kpis.ausentes > 0 ? 'danger' : 'neutral'"
                  data-kpi="ausentes"
                />
                <KpiTile
                  label="Horas extra"
                  :value="formatHours(kpis.horas_extra)"
                  :hint="`Límite semanal: ${formatHours(board.weekly_limit_hours || 48)}`"
                  :tone="kpis.horas_extra > 0 ? 'warning' : 'neutral'"
                  data-kpi="horas_extra"
                />
              </KpiGrid>

              <div class="flex flex-wrap items-center gap-2">
                <input
                  v-model="search"
                  type="search"
                  placeholder="Buscar persona o sucursal…"
                  aria-label="Buscar persona o sucursal"
                  data-testid="roster-search"
                  class="min-h-11 min-w-0 flex-1 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9 placeholder:text-ink-gray-5"
                />
                <div
                  class="flex flex-wrap gap-1.5"
                  role="group"
                  aria-label="Filtrar estado"
                >
                  <button
                    v-for="chip in STATUS_FILTERS"
                    :key="chip.value"
                    type="button"
                    class="press min-h-10 rounded-full px-3 text-xs font-medium"
                    :class="
                      statusFilter === chip.value
                        ? 'bg-ink-gray-9 text-white'
                        : 'bg-surface-gray-2 text-ink-gray-7'
                    "
                    :aria-pressed="String(statusFilter === chip.value)"
                    @click="statusFilter = chip.value"
                  >
                    {{ chip.label }}
                  </button>
                </div>
              </div>

              <EmptyState
                v-if="!filteredRows.length"
                title="Sin personas para mostrar"
                :message="
                  rows.length
                    ? 'Prueba con otro filtro o limpia la búsqueda.'
                    : 'Cuando haya personal activo aparecerá aquí para registrar su asistencia.'
                "
              />

              <ul
                v-else
                class="divide-y divide-outline-gray-1 rounded-6 border border-outline-gray-2 bg-surface-base"
                data-testid="asistencia-roster"
              >
                <li
                  v-for="row in filteredRows"
                  :key="`${row.date}-${row.employee}`"
                  class="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center"
                  :data-employee="row.employee"
                >
                  <div class="min-w-0 flex-1 space-y-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <span
                        class="truncate text-base font-medium text-ink-gray-9"
                      >
                        {{ row.employee_name }}
                      </span>
                      <StatusChip
                        :label="statusText(row.status)"
                        :tone="statusTone(row.status)"
                      />
                      <span
                        v-for="code in row.anomalies || []"
                        :key="code"
                        data-testid="anomaly-badge"
                        class="inline-flex h-6 items-center rounded-full bg-surface-amber-1 px-2 text-xs font-medium text-ink-amber-8"
                      >
                        {{ anomalyText(code) }}
                      </span>
                    </div>
                    <p class="truncate text-sm text-ink-gray-6">
                      {{ rowSubtitle(row) }}
                    </p>
                    <p class="text-sm tabular-nums text-ink-gray-7">
                      <span>{{ scheduleSummary(row) }}</span>
                      <span
                        v-if="row.is_late"
                        class="ml-2 font-medium text-ink-amber-8"
                      >
                        · Retardo de {{ row.late_minutes }} min
                      </span>
                      <span
                        v-if="row.overtime_hours > 0"
                        class="ml-2 font-medium text-ink-amber-8"
                      >
                        · +{{ formatHours(row.overtime_hours) }} extra
                      </span>
                    </p>
                  </div>

                  <div
                    v-if="board.can_register"
                    class="flex flex-none items-center"
                  >
                    <button
                      type="button"
                      class="press min-h-11 w-full rounded-6 px-4 text-sm font-semibold sm:w-auto"
                      :class="
                        row.next_log_type === 'OUT'
                          ? 'bg-surface-gray-2 text-ink-gray-9 hover:bg-surface-gray-3'
                          : 'bg-ink-gray-9 text-white hover:opacity-90'
                      "
                      :disabled="busyEmployee === row.employee"
                      :data-testid="`punch-btn-${row.employee}`"
                      @click="
                        punch(row.employee, row.next_log_type, 'muelle-equipo')
                      "
                    >
                      {{
                        busyEmployee === row.employee
                          ? 'Guardando…'
                          : row.next_log_type === 'OUT'
                            ? 'Registrar salida'
                            : 'Registrar entrada'
                      }}
                    </button>
                  </div>
                </li>
              </ul>
            </section>

            <section v-else class="space-y-4" data-testid="asistencia-kiosco">
              <div
                class="rounded-7 bg-surface-gray-1 px-5 py-4 text-center"
                data-testid="kiosco-clock"
              >
                <p
                  class="text-xs font-medium uppercase tracking-wide text-ink-gray-7"
                >
                  Reloj checador
                </p>
                <p class="num mt-1 text-4xl font-semibold text-ink-gray-9">
                  {{ clockTime }}
                </p>
                <p class="mt-0.5 text-sm text-ink-gray-6">{{ clockDate }}</p>
              </div>

              <div
                v-if="kioskFeedback"
                role="status"
                data-testid="kiosco-feedback"
                class="space-y-2 rounded-7 border px-4 py-4"
                :class="
                  kioskFeedback.debounced
                    ? 'border-outline-amber-4 bg-surface-amber-1 text-ink-amber-8'
                    : 'border-outline-green-4 bg-surface-green-1 text-ink-green-8'
                "
              >
                <div class="flex items-start justify-between gap-3">
                  <div>
                    <p class="text-base font-semibold">
                      {{ kioskFeedback.message }}
                    </p>
                    <p class="text-sm">
                      {{ kioskFeedback.employee_name }} ·
                      {{
                        kioskFeedback.log_type === 'IN' ? 'Entrada' : 'Salida'
                      }}
                      a las {{ shortTime(kioskFeedback.time) }}
                    </p>
                  </div>
                  <button
                    type="button"
                    class="press min-h-10 rounded-6 bg-surface-base px-3 text-xs font-semibold text-ink-gray-9"
                    data-testid="kiosco-next"
                    @click="resetKioskSelection"
                  >
                    Siguiente persona
                  </button>
                </div>
              </div>

              <div class="space-y-2">
                <label class="block text-sm font-medium text-ink-gray-8">
                  ¿Quién checa ahora?
                </label>
                <input
                  v-model="kioskSearch"
                  type="search"
                  placeholder="Escribe tu nombre o sucursal…"
                  aria-label="Buscar persona en reloj checador"
                  data-testid="kiosco-search"
                  class="min-h-12 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-4 text-base text-ink-gray-9 placeholder:text-ink-gray-5"
                />
              </div>

              <div
                v-if="selectedKioskRow"
                class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
                data-testid="kiosco-panel"
              >
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p class="text-lg font-semibold text-ink-gray-9">
                      {{ selectedKioskRow.employee_name }}
                    </p>
                    <p class="text-sm text-ink-gray-6">
                      {{
                        selectedKioskRow.open_shift
                          ? `En turno desde las ${shortTime(selectedKioskRow.first_in)}`
                          : selectedKioskRow.first_in
                            ? `Último registro: ${shortTime(selectedKioskRow.last_out || selectedKioskRow.first_in)}`
                            : 'Aún sin entrada hoy'
                      }}
                    </p>
                  </div>
                  <StatusChip
                    :label="statusText(selectedKioskRow.status)"
                    :tone="statusTone(selectedKioskRow.status)"
                  />
                </div>

                <button
                  v-if="board.can_register"
                  type="button"
                  class="press flex min-h-16 w-full items-center justify-center gap-2 rounded-7 px-6 text-lg font-semibold text-white"
                  :class="
                    selectedKioskRow.next_log_type === 'OUT'
                      ? 'bg-ink-gray-9'
                      : 'bg-ink-green-8'
                  "
                  :disabled="busyEmployee === selectedKioskRow.employee"
                  data-testid="kiosco-punch"
                  @click="
                    punch(selectedKioskRow.employee, 'AUTO', 'muelle-kiosco')
                  "
                >
                  <span
                    :class="[
                      selectedKioskRow.next_log_type === 'OUT'
                        ? 'lucide-log-out'
                        : 'lucide-log-in',
                      'size-5',
                    ]"
                    aria-hidden="true"
                  />
                  <span>
                    {{
                      busyEmployee === selectedKioskRow.employee
                        ? 'Registrando…'
                        : selectedKioskRow.next_log_type === 'OUT'
                          ? 'Registrar salida'
                          : 'Registrar entrada'
                    }}
                  </span>
                </button>
                <p v-else class="text-sm text-ink-gray-6">
                  No tienes permiso para registrar entradas o salidas desde esta
                  cuenta.
                </p>
              </div>

              <ul
                class="grid grid-cols-1 gap-2 sm:grid-cols-2"
                data-testid="kiosco-list"
              >
                <li v-for="row in kioskRows" :key="row.employee">
                  <button
                    type="button"
                    class="press flex min-h-14 w-full items-center justify-between gap-3 rounded-6 border px-4 py-3 text-left"
                    :class="
                      kioskEmployee === row.employee
                        ? 'border-ink-gray-9 bg-surface-gray-2'
                        : 'border-outline-gray-2 bg-surface-base hover:bg-surface-gray-1'
                    "
                    :data-kiosco-employee="row.employee"
                    @click="selectKioskEmployee(row.employee)"
                  >
                    <span class="min-w-0 flex-1">
                      <span
                        class="block truncate text-base font-medium text-ink-gray-9"
                      >
                        {{ row.employee_name }}
                      </span>
                      <span class="block truncate text-xs text-ink-gray-6">
                        {{ rowSubtitle(row) }}
                      </span>
                    </span>
                    <StatusChip
                      :label="
                        row.open_shift ? 'En turno' : statusText(row.status)
                      "
                      :tone="
                        row.open_shift ? 'success' : statusTone(row.status)
                      "
                    />
                  </button>
                </li>
              </ul>
            </section>
          </template>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  AppBar,
  EmptyState,
  KpiGrid,
  KpiTile,
  Segmented,
  StatusChip,
} from '@/components/ui'
import TurnosPrenominaPanel from '@/components/equipo/TurnosPrenominaPanel.vue'
import GastosReembolsoPanel from '@/components/equipo/GastosReembolsoPanel.vue'
import { comprasApi, problemOf, requestId } from '@/composables/useCompras'
import { formatNumber, tenantLocale } from '@/utils/tenantFormat'

const API = 'doco.workspaces.asistencia.'
const TAB_OPTIONS = Object.freeze([
  {
    value: 'registro',
    label: 'Registro diario',
    icon: 'lucide-clipboard-check',
  },
  {
    value: 'turnos',
    label: 'Turnos y prenómina',
    icon: 'lucide-calendar-days',
  },
  { value: 'gastos', label: 'Gastos de equipo', icon: 'lucide-receipt' },
])
const MODE_OPTIONS = Object.freeze([
  { value: 'equipo', label: 'Equipo hoy', icon: 'lucide-users' },
  { value: 'kiosco', label: 'Modo reloj checador', icon: 'lucide-clock' },
])
const STATUS_FILTERS = Object.freeze([
  { value: 'todos', label: 'Todos' },
  { value: 'en_turno', label: 'En turno' },
  { value: 'tarde', label: 'Tarde' },
  { value: 'ausente', label: 'Sin checar' },
  { value: 'anomalias', label: 'Con avisos' },
])
const STATUS_META = Object.freeze({
  presente: { label: 'Presente', tone: 'success' },
  tarde: { label: 'Tarde', tone: 'warning' },
  completo: { label: 'Jornada completa', tone: 'info' },
  ausente: { label: 'Sin checar', tone: 'neutral' },
  anomalia: { label: 'Revisar', tone: 'danger' },
})
const ANOMALY_LABELS = Object.freeze({
  missing_out: 'Sin salida',
  double_in: 'Doble entrada',
  out_without_in: 'Salida sin entrada',
})

function localIsoDate(d = new Date()) {
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const router = useRouter()
const todayIso = localIsoDate()
const activeTab = ref('registro')
const mode = ref('equipo')
const selectedDate = ref(todayIso)
const selectedBranch = ref('')
const search = ref('')
const statusFilter = ref('todos')
const kioskSearch = ref('')
const kioskEmployee = ref('')
const kioskFeedback = ref(null)

const board = ref(null)
const loading = ref(false)
const exporting = ref(false)
const busyEmployee = ref('')
const guard = ref(null)
const notice = ref('')
const problem = ref('')
const nowTick = ref(new Date())
let clockTimer = null

const rows = computed(() => board.value?.rows || [])
const branches = computed(() => board.value?.branches || [])
const activeCompany = computed(
  () => board.value?.company || board.value?.companies?.[0] || '',
)
const kpis = computed(
  () =>
    board.value?.kpis || {
      total: 0,
      presentes: 0,
      en_turno: 0,
      tarde: 0,
      ausentes: 0,
      anomalias: 0,
      horas_extra: 0,
      horas_trabajadas: 0,
    },
)

const filteredRows = computed(() => {
  const query = search.value.trim().toLowerCase()
  return rows.value.filter((row) => {
    if (statusFilter.value === 'en_turno' && !row.open_shift) return false
    if (statusFilter.value === 'tarde' && !row.is_late) return false
    if (statusFilter.value === 'ausente' && row.status !== 'ausente')
      return false
    if (statusFilter.value === 'anomalias' && !(row.anomalies || []).length)
      return false
    if (!query) return true
    const haystack = [
      row.employee_name,
      row.employee,
      row.branch,
      row.department,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return haystack.includes(query)
  })
})

const kioskRows = computed(() => {
  const query = kioskSearch.value.trim().toLowerCase()
  if (!query) return rows.value
  return rows.value.filter((row) =>
    [row.employee_name, row.employee, row.branch]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(query),
  )
})

const selectedKioskRow = computed(
  () => rows.value.find((r) => r.employee === kioskEmployee.value) || null,
)

const clockTime = computed(() => {
  const locale = tenantLocale()
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(nowTick.value)
})

const clockDate = computed(() => {
  const locale = tenantLocale()
  return new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(nowTick.value)
})

function statusText(status) {
  return STATUS_META[status]?.label || status || 'Sin registro'
}

function statusTone(status) {
  return STATUS_META[status]?.tone || 'neutral'
}

function anomalyText(code) {
  return ANOMALY_LABELS[code] || code
}

function shortTime(ts) {
  if (!ts) return '—'
  const text = String(ts)
  const match = text.match(/(\d{2}:\d{2})/)
  return match ? match[1] : text
}

function formatHours(value) {
  const num = Number(value || 0)
  if (!Number.isFinite(num) || num === 0) return '0 h'
  return `${formatNumber(num, { maximumFractionDigits: 1 })} h`
}

function rowSubtitle(row) {
  return (
    [row.branch, row.department, row.designation].filter(Boolean).join(' · ') ||
    'Equipo activo'
  )
}

function scheduleSummary(row) {
  if (!row.first_in && !row.last_out) return 'Sin registro de checada'
  const parts = []
  if (row.first_in) parts.push(`Entrada ${shortTime(row.first_in)}`)
  if (row.last_out) parts.push(`Salida ${shortTime(row.last_out)}`)
  else if (row.open_shift) parts.push('En turno')
  if (row.worked_hours > 0) parts.push(formatHours(row.worked_hours))
  return parts.join(' · ')
}

function onBack(event) {
  event?.preventDefault?.()
  router.push('/equipo')
}

function shiftDate(deltaDays) {
  const [y, m, d] = selectedDate.value.split('-').map(Number)
  const next = new Date(y, m - 1, d + deltaDays)
  selectedDate.value = localIsoDate(next)
  load()
}

function goToday() {
  selectedDate.value = todayIso
  load()
}

function selectKioskEmployee(employee) {
  kioskEmployee.value = employee
  kioskFeedback.value = null
  problem.value = ''
}

function resetKioskSelection() {
  kioskEmployee.value = ''
  kioskSearch.value = ''
  kioskFeedback.value = null
}

async function load() {
  loading.value = true
  guard.value = null
  problem.value = ''
  try {
    const args = { date: selectedDate.value }
    if (selectedBranch.value) args.branch = selectedBranch.value
    board.value = await comprasApi(`${API}resumen_asistencia`, args)
  } catch (error) {
    const info = problemOf(error)
    guard.value = {
      title: info.message || 'No se pudo cargar la asistencia',
      detail: info.detail || '',
    }
  } finally {
    loading.value = false
  }
}

async function punch(employee, logType, deviceId) {
  busyEmployee.value = employee
  problem.value = ''
  notice.value = ''
  try {
    const res = await comprasApi(`${API}registrar_checada`, {
      employee,
      log_type: logType,
      device_id: deviceId,
      request_id: requestId(),
    })
    if (mode.value === 'kiosco') {
      kioskFeedback.value = res
    } else {
      notice.value = `${res.employee_name}: ${res.message} (${shortTime(res.time)})`
    }
    await load()
  } catch (error) {
    const info = problemOf(error)
    problem.value =
      info.detail || info.message || 'No se pudo registrar la checada.'
  } finally {
    busyEmployee.value = ''
  }
}

function triggerDownload(filename, csvText) {
  const blob = new Blob([`\uFEFF${csvText}`], {
    type: 'text/csv;charset=utf-8;',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

async function exportCsv() {
  exporting.value = true
  problem.value = ''
  try {
    const args = {
      from_date: selectedDate.value,
      to_date: selectedDate.value,
    }
    if (selectedBranch.value) args.branch = selectedBranch.value
    const res = await comprasApi(`${API}exportar_asistencia_csv`, args)
    triggerDownload(
      res.filename || `asistencia_${selectedDate.value}.csv`,
      res.csv || '',
    )
    notice.value = `Archivo listo: ${res.filename}`
  } catch (error) {
    const info = problemOf(error)
    problem.value =
      info.detail || info.message || 'No se pudo exportar el archivo.'
  } finally {
    exporting.value = false
  }
}

onMounted(() => {
  load()
  clockTimer = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return
    nowTick.value = new Date()
  }, 1000)
})

onUnmounted(() => {
  if (clockTimer) clearInterval(clockTimer)
})
</script>
