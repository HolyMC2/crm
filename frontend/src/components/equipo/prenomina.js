// Equipo › Pre-nómina: who has extra hours, came late or was missing, and the
// period's table as a file. Every figure is doco's own (erp_experience.prenomina):
// a cell doco could not read stays empty, never a zero.
import { csvCell } from '@/utils/csv'
import { overtimeLines } from '@/composables/useEquipo'

const has = (value) => value !== null && value !== undefined

/** What each view keeps; a planned day with nothing on record counts as missing until someone explains it. */
const VIEWS = {
  '': () => true,
  extra: (row) => Number(row.hours?.overtime) > 0,
  retardos: (row) => Number(row.late?.days) > 0,
  faltas: (row) =>
    Number(row.days_absent) > 0 || Number(row.days_unrecorded) > 0,
}
export const inView = (row, view) => (VIEWS[view] || VIEWS[''])(row)

/** The views that hold someone, and the one in use. */
export function viewChips(rows, view) {
  const labels = {
    '': __('Everyone', null, 'Equipo'),
    extra: __('Extra hours', null, 'Asistencia'),
    retardos: __('Late arrivals', null, 'Equipo'),
    faltas: __('Absences', null, 'Asistencia'),
  }
  return Object.keys(VIEWS)
    .map((value) => ({
      value,
      label: labels[value],
      count: rows.filter((row) => inView(row, value)).length,
    }))
    .filter((chip) => !chip.value || chip.count || chip.value === view)
}

const NBSP = '\u00a0'
/** «2 retardos» and «65 min», or nothing. */
export function lateLines(late) {
  const days = Number(late?.days)
  if (!days) return []
  return [
    days === 1
      ? __('1 late arrival', null, 'Equipo')
      : __('{0} late arrivals', [days], 'Equipo'),
    `${Number(late.minutes)}${NBSP}min`,
  ]
}
/** «Dobles ×2: 5 h», one per tier, and what they come to when no pay on the row says it. */
export function extraLines(hours, owed = false) {
  const lines = overtimeLines(hours)
  if (!owed && lines.length && Number(hours.paid_as))
    lines.push(
      __('paid as {0}', [`${Number(hours.paid_as)}${NBSP}h`], 'Asistencia'),
    )
  return lines
}
/** A phone row's own line for what sets the person apart this period. */
export function noticeText(row, owed = false) {
  const absent = Number(row.days_absent) || 0
  const [late, minutes] = lateLines(row.late)
  return [
    ...extraLines(row.hours, owed),
    late && `${late} (${minutes})`,
    absent === 1
      ? __('1 absence', null, 'Asistencia')
      : absent
        ? __('{0} absences', [absent], 'Asistencia')
        : '',
  ]
    .filter(Boolean)
    .join(', ')
}

/** The Jornada Policies behind the hours on screen, once each. */
export function policiesOf(rows) {
  const names = rows.map((row) => row.hours?.policy?.name).filter(Boolean)
  return [...new Set(names)]
}
/** A free range that cuts an hours week in two: its extra hours are those of the weeks that end inside it. */
export function cutsAWeek(answer) {
  return (
    answer?.period?.kind === 'range' &&
    answer.rows.some((row) => row.hours?.policy && !has(row.hours.ordinary))
  )
}

function columnsOf(rows) {
  const columns = [
    [__('Employee'), (row) => row.employee],
    [__('Name'), (row) => row.employee_name],
    [__('Branch', null, 'Asistencia'), (row) => row.branch],
    [__('Department', null, 'Equipo'), (row) => row.department],
    [__('Position', null, 'Equipo'), (row) => row.designation],
    [__('Days present'), (row) => row.days_present],
    [__('Absent days'), (row) => row.days_absent],
    [__('Days without a record', null, 'Equipo'), (row) => row.days_unrecorded],
    [__('Vacation days'), (row) => row.leave_days],
    [__('Unpaid days off', null, 'Equipo'), (row) => row.unpaid_leave_days],
    [__('Late arrivals', null, 'Equipo'), (row) => row.late?.days],
    [__('Minutes late', null, 'Equipo'), (row) => row.late?.minutes],
    [__('Hours worked'), (row) => row.hours?.worked],
    [__('Ordinary hours', null, 'Equipo'), (row) => row.hours?.ordinary],
  ]
  const tiers = new Map()
  for (const row of rows)
    for (const tier of row.hours?.tiers || [])
      tiers.set(`${tier.label} ×${Number(tier.multiplier)}`, tier)
  for (const [title, { label, multiplier }] of tiers)
    columns.push([
      title,
      (row) =>
        row.hours?.tiers?.find(
          (tier) => tier.label === label && tier.multiplier === multiplier,
        )?.hours,
    ])
  if (tiers.size)
    columns.push([
      __('Extra hours as paid', null, 'Equipo'),
      (row) => row.hours?.paid_as,
    ])
  if (rows.some((row) => Number(row.hours?.over_cap)))
    columns.push([
      __('Hours past the rules', null, 'Equipo'),
      (row) => row.hours?.over_cap,
    ])
  const currencies = new Set(
    rows.flatMap((row) => (row.advances || []).map((entry) => entry.currency)),
  )
  for (const currency of currencies)
    columns.push([
      `${__('Open advances')} (${currency})`,
      (row) =>
        row.advances &&
        (row.advances.find((entry) => entry.currency === currency)?.pending ??
          0),
    ])
  // Pay only as doco sent it: a shop that does not calculate, a free range or a
  // reader who may not see it has no such column.
  const pay = [
    [__('Bonuses'), (row) => row.bonus?.amount],
    [__('Le toca'), (row) => row.le_toca],
    [__('Ya se le dio'), (row) => row.pagado],
    [__('Le falta'), (row) => row.le_falta],
  ]
  columns.push(...pay.filter(([, cell]) => rows.some((row) => has(cell(row)))))
  columns.push([
    __('Por revisar'),
    (row) => (row.faltantes || []).map((item) => item.label).join('; '),
  ])
  return columns
}

/** The whole period as CSV, everyone in it whatever the view or the search. */
export function prenominaCsv({ rows }) {
  const columns = columnsOf(rows)
  return [
    columns.map(([title]) => title),
    ...rows.map((row) => columns.map(([, cell]) => cell(row))),
  ]
    .map((line) => `${line.map(csvCell).join(',')}\r\n`)
    .join('')
}
export const csvName = ({ start, end }) => `prenomina_${start}_${end}.csv`
