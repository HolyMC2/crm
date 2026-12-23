<template>
  <!-- The week's shifts: what is not covered first, then each person's seven
       days as cells. A tap on a cell gives that day its shift. -->
  <div class="space-y-3" data-testid="turnos-section">
    <div class="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
      <p
        class="title-face min-w-0 text-2xl font-semibold leading-tight text-ink-gray-9"
        data-titular
      >
        {{ headline }}
      </p>
      <div class="-mr-2 ml-auto flex flex-none items-center">
        <button
          type="button"
          class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('Previous week', null, 'Equipo')"
          :title="__('Previous week', null, 'Equipo')"
          data-testid="week-prev"
          @click="go(-7)"
        >
          <span class="lucide-chevron-left size-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="press num min-h-11 whitespace-nowrap rounded-full px-2 text-base text-ink-gray-7"
          :aria-label="__('Choose a week', null, 'Asistencia')"
          data-testid="week-pick"
          @click="picking = true"
        >
          {{ weekRange({ start, end: moveDay(start, 6) }) }}
        </button>
        <button
          type="button"
          class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('Next week', null, 'Equipo')"
          :title="__('Next week', null, 'Equipo')"
          data-testid="week-next"
          @click="go(7)"
        >
          <span class="lucide-chevron-right size-5" aria-hidden="true" />
        </button>
      </div>
    </div>
    <EmptyState
      v-if="problem && !roster"
      role="alert"
      state="error"
      :title="__('The shifts did not load', null, 'Asistencia')"
      :message="problem"
      :action="__('Try again', null, 'Asistencia')"
      @action="load"
    />
    <EmptyState
      v-else-if="!roster"
      state="loading"
      :title="__('Loading shifts…', null, 'Asistencia')"
    />
    <EmptyState
      v-else-if="!roster.rows.length"
      :title="__('Nobody works here yet', null, 'Asistencia')"
    />
    <template v-else>
      <ul
        v-if="warnings.length"
        class="space-y-1 rounded-6 bg-surface-amber-1 px-4 py-3 text-base text-ink-amber-8"
        data-testid="roster-warnings"
      >
        <li v-for="line in warnings" :key="line">{{ line }}</li>
      </ul>
      <div class="space-y-2 rounded-7 bg-surface-gray-1 p-3">
        <div class="grid grid-cols-7 gap-1 text-center" data-cobertura>
          <div
            v-for="day in coverage"
            :key="day.date"
            class="rounded-4 py-1 text-xs"
            :class="day.gap ? 'text-ink-amber-8' : 'text-ink-gray-7'"
            :title="
              __(
                '{0} people on {1}',
                [day.assigned_count, dayWord(day.date)],
                'Asistencia',
              )
            "
          >
            <span class="block">{{ weekday(day.date) }}</span>
            <span
              class="num block text-base"
              :class="day.date === today ? 'font-semibold' : ''"
              >{{ Number(day.date.slice(8)) }}</span
            >
            <span class="num flex items-center justify-center gap-0.5">
              <span class="lucide-user size-3" aria-hidden="true" />
              {{ day.assigned_count }}
            </span>
          </div>
        </div>
        <div
          v-for="row in people"
          :key="row.employee"
          class="space-y-1"
          :data-roster-employee="row.employee"
        >
          <p class="flex items-baseline justify-between gap-3">
            <span
              class="min-w-0 truncate text-md font-medium text-ink-gray-9"
              >{{ row.employee_name }}</span
            >
            <span
              class="flex-none text-sm"
              :class="
                row.rest_warning || row.overlap_count
                  ? 'text-ink-red-7'
                  : 'text-ink-gray-6'
              "
              >{{ rowNote(row) }}</span
            >
          </p>
          <div class="grid grid-cols-7 gap-1">
            <button
              v-for="cell in row.days"
              :key="cell.date"
              type="button"
              class="state-layer num flex h-11 min-w-0 flex-col items-center justify-center overflow-hidden rounded-4 text-xs leading-tight"
              :class="fill(cell)"
              :disabled="!roster.can_assign"
              :aria-label="spoken(row, cell)"
              :data-dia="`${row.employee} ${cell.date}`"
              @click="open(row.employee, cell.date)"
            >
              <template v-if="cell.shifts.length">
                <span>{{ hour(cell.shifts[0].start_time) }}</span>
                <span>{{ hour(cell.shifts[0].end_time) }}</span>
              </template>
              <span v-else aria-hidden="true">–</span>
            </button>
          </div>
        </div>
      </div>
    </template>

    <Fab
      v-if="roster?.can_assign && roster.rows.length && phone"
      :label="__('Assign shift')"
      icon="lucide-calendar-plus"
      data-asignar
      @click="open('', start)"
    />
    <div v-else-if="roster?.can_assign && roster.rows.length" class="flex">
      <Button
        icon-left="lucide-calendar-plus"
        :label="__('Assign shift')"
        data-asignar
        @click="open('', start)"
      />
    </div>
    <BottomSheet
      v-model:open="picking"
      :title="__('Choose a week', null, 'Asistencia')"
    >
      <DateField
        :model-value="start"
        :label="__('A day of that week', null, 'Asistencia')"
        required
        data-testid="week-start-input"
        @update:model-value="choose"
      />
    </BottomSheet>
    <BottomSheet v-model:open="assigning" :title="__('Assign shift')">
      <form
        class="space-y-3"
        data-testid="assign-shift-form"
        @submit.prevent="save"
      >
        <Field
          v-model="form.employee"
          type="select"
          :label="__('Person', null, 'Asistencia')"
          :options="
            (roster?.rows || []).map((row) => ({
              value: row.employee,
              label: row.employee_name,
            }))
          "
          data-testid="assign-employee"
        />
        <Field
          v-model="form.shift_type"
          type="select"
          :label="__('Shift', null, 'Asistencia')"
          :options="
            (roster?.shift_types || []).map((type) => ({
              value: type.name,
              label: `${type.name}, ${type.start_time} ${__('to', null, 'Asistencia')} ${type.end_time}`,
            }))
          "
          data-testid="assign-shift-type"
        />
        <DateField
          v-model="form.start_date"
          :label="__('From the day', null, 'Asistencia')"
          required
          data-testid="assign-start-date"
        />
        <Switch
          v-model="form.several"
          :label="__('Several days in a row', null, 'Asistencia')"
          data-varios
        />
        <DateField
          v-if="form.several"
          v-model="form.end_date"
          :label="__('Until the day', null, 'Asistencia')"
          data-testid="assign-end-date"
        />
        <p v-if="refused" role="alert" class="text-sm text-ink-red-7">
          {{ refused }}
        </p>
      </form>
      <template #actions>
        <Button
          :label="__('Cancel', null, 'Asistencia')"
          @click="assigning = false"
        />
        <Button
          variant="solid"
          :label="__('Save as a draft', null, 'Asistencia')"
          :disabled="!form.employee || !form.shift_type || !form.start_date"
          data-testid="assign-submit"
          @click="save"
        />
      </template>
    </BottomSheet>
  </div>
</template>
<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { toast } from 'frappe-ui'
import {
  BottomSheet,
  Button,
  DateField,
  EmptyState,
  Fab,
  Field,
  Switch,
} from '@/components/ui'
import { isMobile as phone } from '@/composables/breakpoint'
import { comprasApi } from '@/composables/useCompras'
import { errorText } from '@/utils/errorText'
import { matchTokens } from '@/vendor/muelle-shell/contracts'
import { weekRange, weekday } from '../semana'
import { moveDay } from './equipoHoy'

const API = 'doco.workspaces.equipo_turnos_gastos.'
const props = defineProps({
  company: { type: String, default: '' },
  branch: { type: String, default: '' },
  today: { type: String, required: true },
  search: { type: String, default: '' },
})

const monday = (iso) => {
  const [y, m, d] = iso.split('-').map(Number)
  return moveDay(iso, -((new Date(y, m - 1, d).getDay() + 6) % 7))
}
const start = ref(monday(props.today))
const roster = ref(null)
const problem = ref('')
const picking = ref(false)

const people = computed(() =>
  (roster.value?.rows || []).filter((row) =>
    matchTokens(props.search, row.employee_name, row.department),
  ),
)
const coverage = computed(() => roster.value?.coverage_by_day || [])
const headline = computed(() => {
  const gaps = roster.value?.kpis?.coverage_gaps
  if (gaps === undefined) return __('Shifts', null, 'Asistencia')
  if (!gaps) return __('The week is covered', null, 'Asistencia')
  return gaps === 1
    ? __('1 day with nobody', null, 'Asistencia')
    : __('{0} days with nobody', [gaps], 'Asistencia')
})
const warnings = computed(() => {
  const r = roster.value
  if (!r) return []
  return [
    r.coverage_gaps?.length
      ? __(
          'Nobody on {0}',
          [r.coverage_gaps.map((gap) => dayWord(gap.date)).join(', ')],
          'Asistencia',
        )
      : '',
    ...(r.rest_warnings || []).map((w) => w.message),
    ...(r.shift_overlaps || []).map((w) => w.message),
  ].filter(Boolean)
})
function dayWord(iso) {
  return `${weekday(iso, 'long')} ${Number(iso.slice(8))}`
}
// «9», «14:30»: the hour as a cell can hold it.
function hour(time) {
  const [h, m] = String(time || '').split(':')
  return m && m !== '00' ? `${Number(h)}:${m}` : String(Number(h))
}
function fill(cell) {
  if (cell.overlap) return 'bg-surface-red-1 text-ink-red-7'
  if (!cell.shifts.length) return 'bg-surface-gray-2 text-ink-gray-6'
  if (cell.shifts.some((shift) => shift.docstatus === 0))
    return 'border border-dashed border-outline-gray-3 text-ink-gray-9'
  return 'bg-surface-gray-4 text-ink-gray-9'
}
function spoken(row, cell) {
  const shifts = cell.shifts.map((shift) =>
    [
      `${shift.shift_type}, ${shift.start_time} ${__('to', null, 'Asistencia')} ${shift.end_time}`,
      shift.docstatus === 0 ? __('draft', null, 'Asistencia') : '',
    ]
      .filter(Boolean)
      .join(', '),
  )
  return `${row.employee_name}, ${dayWord(cell.date)}: ${shifts.join('; ') || __('no shift', null, 'Asistencia')}`
}
function rowNote(row) {
  if (row.overlap_count) return __('Two shifts at once', null, 'Asistencia')
  if (row.rest_warning) return __('7 days without a rest', null, 'Asistencia')
  return row.days_scheduled === 1
    ? __('1 day', null, 'Asistencia')
    : __('{0} days', [row.days_scheduled], 'Asistencia')
}

let ticket = 0
async function load() {
  const mine = ++ticket
  problem.value = ''
  const args = { week_start: start.value }
  if (props.company) args.company = props.company
  if (props.branch) args.branch = props.branch
  try {
    const got = await comprasApi(`${API}listar_turnos_semana`, args)
    if (mine !== ticket) return
    roster.value = got
    if (got?.week_start) start.value = got.week_start
  } catch (error) {
    if (mine !== ticket) return
    problem.value = errorText(
      error,
      __('The server did not answer.', null, 'Asistencia'),
    )
    if (roster.value) toast.error(problem.value)
  }
}
function go(days) {
  start.value = moveDay(start.value, days)
  load()
}
function choose(value) {
  if (!value) return
  picking.value = false
  start.value = monday(value)
  load()
}

const assigning = ref(false)
const refused = ref('')
const form = reactive({
  employee: '',
  shift_type: '',
  start_date: '',
  end_date: '',
  several: false,
})
function open(employee, date) {
  refused.value = ''
  const row = roster.value.rows.find((r) => r.employee === employee)
  const own = row?.days.flatMap((day) => day.shifts)[0]?.shift_type
  Object.assign(form, {
    employee: employee || roster.value.rows[0]?.employee || '',
    shift_type:
      own || form.shift_type || roster.value.shift_types[0]?.name || '',
    start_date: date,
    end_date: employee ? '' : moveDay(date, 4),
    several: !employee,
  })
  assigning.value = true
}
// The cell wears its draft at the tap; a refusal takes it off and opens the form again.
async function save() {
  const last = form.several && form.end_date ? form.end_date : form.start_date
  const type = roster.value.shift_types.find((s) => s.name === form.shift_type)
  const before = roster.value
  roster.value = {
    ...before,
    rows: before.rows.map((row) =>
      row.employee !== form.employee
        ? row
        : {
            ...row,
            days: row.days.map((day) =>
              day.date < form.start_date || day.date > last
                ? day
                : {
                    ...day,
                    shifts: [
                      ...day.shifts,
                      {
                        shift_type: form.shift_type,
                        start_time: type?.start_time,
                        end_time: type?.end_time,
                        docstatus: 0,
                      },
                    ],
                  },
            ),
          },
    ),
  }
  assigning.value = false
  refused.value = ''
  try {
    const got = await comprasApi(`${API}asignar_turno_empleado`, {
      employee: form.employee,
      shift_type: form.shift_type,
      start_date: form.start_date,
      end_date: last,
      company: props.company || before.company || '',
    })
    toast.success(
      got?.message || __('Shift saved as a draft', null, 'Asistencia'),
    )
    load()
  } catch (error) {
    roster.value = before
    refused.value = errorText(
      error,
      __('The shift was not saved. Try again.', null, 'Asistencia'),
    )
    assigning.value = true
  }
}

watch(() => [props.company, props.branch], load)
onMounted(load)
</script>
