<template>
  <!-- The period's hours for payroll: extra, late and missing, person by
       person. Nothing here is paid; it is what payroll reads. -->
  <div class="space-y-3" data-testid="prenomina-section">
    <div class="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
      <p
        class="title-face min-w-0 text-2xl font-semibold leading-tight text-ink-gray-9"
        data-titular
      >
        {{ headline }}
      </p>
      <button
        type="button"
        class="press num -mr-2 ml-auto inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full px-3 text-base text-ink-gray-7"
        :aria-label="__('Period and rules', null, 'Asistencia')"
        data-periodo
        @click="openRules"
      >
        {{ weekRange({ start: rules.from_date, end: rules.to_date }) }}
        <span class="lucide-sliders-horizontal size-4" aria-hidden="true" />
      </button>
    </div>
    <EmptyState
      v-if="problem && !data"
      role="alert"
      state="error"
      :title="__('The hours did not load', null, 'Asistencia')"
      :message="problem"
      :action="__('Try again', null, 'Asistencia')"
      @action="load"
    />
    <EmptyState
      v-else-if="!data"
      state="loading"
      :title="__('Adding up the hours…', null, 'Asistencia')"
    />
    <template v-else>
      <FilterChips
        class="-mx-4"
        :model-value="view"
        :chips="viewChips"
        :label="__('Hours of the period', null, 'Asistencia')"
        @update:model-value="(value) => (view = value || '')"
      />
      <EmptyState
        v-if="!shown.length"
        :title="__('Nobody here', null, 'Asistencia')"
        :action="view ? __('See everyone', null, 'Asistencia') : ''"
        @action="view = ''"
      />
      <ListGroup v-else tag="ul">
        <li v-for="row in shown" :key="row.employee">
          <ListRow
            :title="row.employee_name"
            :meta="hoursWords(total(row))"
            :data-prenomina-employee="row.employee"
          >
            <template #subtitle>
              <span class="block whitespace-normal break-words">{{
                plain(row)
              }}</span>
              <span
                v-if="flags(row)"
                class="block whitespace-normal break-words text-ink-amber-8"
                data-avisos
                >{{ flags(row) }}</span
              >
            </template>
          </ListRow>
        </li>
      </ListGroup>
    </template>
    <BottomSheet
      v-model:open="ruling"
      :title="__('Period and rules', null, 'Asistencia')"
    >
      <div class="space-y-3" data-testid="prenomina-params-form">
        <DateField
          v-model="draft.from_date"
          :label="__('From the day', null, 'Asistencia')"
          required
          data-testid="prenomina-from"
        />
        <DateField
          v-model="draft.to_date"
          :label="__('Until the day', null, 'Asistencia')"
          required
          data-testid="prenomina-to"
        />
        <Field
          v-model="draft.standard_daily_hours"
          type="number"
          :label="__('Hours in a working day', null, 'Asistencia')"
          min="1"
          max="24"
          step="0.5"
          data-testid="prenomina-daily-hours"
        />
        <Field
          v-model="draft.double_cap_weekly"
          type="number"
          :label="__('Double hours in a week, at most', null, 'Asistencia')"
          min="0"
          max="40"
          step="0.5"
          data-testid="prenomina-double-cap"
        />
        <Field
          v-model="draft.late_grace_mins"
          type="number"
          :label="__('Minutes late that do not count', null, 'Asistencia')"
          min="0"
          max="120"
          data-testid="prenomina-grace-mins"
        />
      </div>
      <template #actions>
        <Button
          :label="__('Cancel', null, 'Asistencia')"
          @click="ruling = false"
        />
        <Button
          variant="solid"
          :label="__('Add up', null, 'Asistencia')"
          :disabled="
            !draft.from_date ||
            !draft.to_date ||
            draft.to_date < draft.from_date
          "
          data-testid="prenomina-calc-btn"
          @click="apply"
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
  Field,
  FilterChips,
  ListGroup,
  ListRow,
} from '@/components/ui'
import { comprasApi } from '@/composables/useCompras'
import { errorText } from '@/utils/errorText'
import { matchTokens } from '@/vendor/muelle-shell/contracts'
import { hoursWords, weekRange } from '../semana'
import { downloadCsv } from './csv'
import { moveDay } from './equipoHoy'

const API = 'doco.workspaces.equipo_turnos_gastos.'
const props = defineProps({
  company: { type: String, default: '' },
  today: { type: String, required: true },
  search: { type: String, default: '' },
})
const emit = defineEmits(['exportable'])
const [y, m, d] = props.today.split('-').map(Number)
const first = moveDay(props.today, -((new Date(y, m - 1, d).getDay() + 6) % 7))
const rules = reactive({
  from_date: first,
  to_date: moveDay(first, 6),
  standard_daily_hours: 8,
  double_cap_weekly: 9,
  late_grace_mins: 10,
})
const data = ref(null)
const problem = ref('')
const view = ref('')

const extra = (row) =>
  Number(row.double_overtime_hours || 0) +
  Number(row.triple_overtime_hours || 0)
const total = (row) => Number(row.regular_hours || 0) + extra(row)
const VISTAS = {
  '': () => true,
  extra: (row) => extra(row) > 0,
  retardos: (row) => Number(row.late_count || 0) > 0,
  faltas: (row) => Number(row.absences || 0) > 0,
}
const viewChips = computed(() => {
  const rows = data.value?.rows || []
  const labels = {
    '': __('Everyone', null, 'Equipo'),
    extra: __('Extra hours', null, 'Asistencia'),
    retardos: __('Late', null, 'Equipo'),
    faltas: __('Absences', null, 'Asistencia'),
  }
  return Object.entries(VISTAS)
    .map(([value, holds]) => ({
      value,
      label: labels[value],
      count: rows.filter(holds).length,
    }))
    .filter((chip) => !chip.value || chip.count || chip.value === view.value)
})
const shown = computed(() =>
  (data.value?.rows || []).filter(
    (row) =>
      VISTAS[view.value](row) && matchTokens(props.search, row.employee_name),
  ),
)
const headline = computed(() => {
  const k = data.value?.kpis
  if (!k) return __('Hours of the period', null, 'Asistencia')
  const more =
    Number(k.double_overtime_hours || 0) + Number(k.triple_overtime_hours || 0)
  return more
    ? __('{0} extra', [hoursWords(more)], 'Asistencia')
    : __('{0} worked', [hoursWords(k.regular_hours)], 'Asistencia')
})
function plain(row) {
  return [
    row.days_worked === 1
      ? __('1 day', null, 'Asistencia')
      : __('{0} days', [row.days_worked], 'Asistencia'),
    __('{0} ordinary', [hoursWords(row.regular_hours)], 'Asistencia'),
  ].join(', ')
}
function flags(row) {
  return [
    row.double_overtime_hours > 0
      ? __('{0} double', [hoursWords(row.double_overtime_hours)], 'Asistencia')
      : '',
    row.triple_overtime_hours > 0
      ? __('{0} triple', [hoursWords(row.triple_overtime_hours)], 'Asistencia')
      : '',
    row.overtime_pay_units > 0
      ? __('paid as {0}', [hoursWords(row.overtime_pay_units)], 'Asistencia')
      : '',
    row.late_count > 0
      ? __(
          'late {0} times, {1} min',
          [row.late_count, row.late_minutes],
          'Asistencia',
        )
      : '',
    row.absences > 0
      ? row.absences === 1
        ? __('1 absence', null, 'Asistencia')
        : __('{0} absences', [row.absences], 'Asistencia')
      : '',
  ]
    .filter(Boolean)
    .join(', ')
}

let ticket = 0
async function load() {
  const mine = ++ticket
  problem.value = ''
  const args = { ...rules }
  if (props.company) args.company = props.company
  try {
    const got = await comprasApi(`${API}resumen_prenomina_asistencia`, args)
    if (mine === ticket) data.value = got
  } catch (error) {
    if (mine !== ticket) return
    problem.value = errorText(
      error,
      __('The server did not answer.', null, 'Asistencia'),
    )
    if (data.value) toast.error(problem.value)
  }
}
const ruling = ref(false)
const draft = reactive({ ...rules })
function openRules() {
  Object.assign(draft, rules)
  ruling.value = true
}
function apply() {
  Object.assign(rules, {
    ...draft,
    standard_daily_hours: Number(draft.standard_daily_hours),
    double_cap_weekly: Number(draft.double_cap_weekly),
    late_grace_mins: Number(draft.late_grace_mins),
  })
  ruling.value = false
  load()
}
function exportCsv() {
  downloadCsv(
    data.value.filename || `horas_${rules.from_date}_${rules.to_date}.csv`,
    data.value.csv,
  )
}
watch(
  () => Boolean(data.value?.csv && data.value.rows?.length),
  (on) => emit('exportable', on),
  { immediate: true },
)
watch(() => props.company, load)
onMounted(load)
defineExpose({ exportCsv })
</script>
