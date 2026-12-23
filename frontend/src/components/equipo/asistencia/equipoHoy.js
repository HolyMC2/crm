// Equipo › Asistencia: each person's day in the words of their own page
// (components/equipo/semana.js), the order of the board and the shop's clock.
// The server is doco.workspaces.asistencia.
import { dayFacts, nowTone, nowWords } from '../semana'

const wall = (stamp) => {
  const [day, time = '00:00:00'] = String(stamp).split(/[ T]/u)
  const [y, m, d] = day.split('-').map(Number)
  const [h, i, s] = time.split(':').map(Number)
  return new Date(y, m - 1, d, h, i, s || 0).getTime()
}
const two = (value) => String(value).padStart(2, '0')

/** How far this device's clock is from the shop's, in ms. */
export function clockGap(shopNow, deviceNow = Date.now()) {
  return shopNow ? wall(shopNow) - deviceNow : 0
}
/** «2026-06-15 09:05:00», as the server keeps a mark. */
export function stamp(date) {
  return `${isoDay(date)} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`
}
export function isoDay(date) {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}
export function moveDay(iso, days) {
  const at = new Date(wall(iso))
  at.setDate(at.getDate() + days)
  return isoDay(at)
}
/** Minutes from its day's midnight of a mark. */
export function minuteOf(mark) {
  const at = new Date(wall(mark))
  return at.getHours() * 60 + at.getMinutes()
}

/** The row's day and now; a shop without shifts has only the marks, so they are told from those. */
function told(row) {
  if (row.day) return { day: row.day, now: row.now }
  const since = row.first_in ? minuteOf(row.first_in) : null
  const until = row.last_out ? minuteOf(row.last_out) : null
  const work =
    since === null
      ? []
      : [[since, row.open_shift || until === null ? null : until]]
  return {
    day: {
      date: row.date,
      status: 'sin_confirmar',
      plan: null,
      work,
      hours: row.worked_hours,
      late: 0,
      missing: (row.anomalies || []).includes('missing_out') && !row.open_shift,
    },
    now: row.open_shift
      ? { status: 'dentro', since, until: null }
      : work.length
        ? { status: 'salio', since: until ?? since, until: null }
        : null,
  }
}

const MARKS = {
  double_in: () => __('Two entries in a row', null, 'Asistencia'),
  out_without_in: () => __('An exit with no entry', null, 'Asistencia'),
}

/** A row of the server ready to show: who, one line that says where they are, its tone, and the queues it belongs to. */
export function person(row, today) {
  const { day, now } = told(row)
  const facts = dayFacts(day, { today })
  const isToday = row.date === today
  const status = isToday ? now?.status || 'nada' : ''
  // Today says where they are; another day, what happened.
  const words = isToday
    ? nowWords(now) || __('No shift today', null, 'Asistencia')
    : facts.facts.filter((fact) => fact !== undefined).join(', ') ||
      __('No marks', null, 'Asistencia')
  const extra = []
  if (isToday && day.late) extra.push(__('{0} min late', [day.late], 'Equipo'))
  if (isToday && day.missing)
    extra.push(__('A mark is missing', null, 'Equipo'))
  for (const code of row.anomalies || [])
    if (MARKS[code]) extra.push(MARKS[code]())
  if (row.overtime_hours > 0)
    extra.push(
      __(
        '{0} h extra',
        [Math.round(row.overtime_hours * 10) / 10],
        'Asistencia',
      ),
    )
  return {
    ...row,
    day,
    now,
    status,
    words: [words, ...extra].join(', '),
    tone: day.missing || day.late ? 'warning' : isToday ? nowTone(now) : '',
    late: day.late > 0,
    review: Boolean(
      day.missing || (row.anomalies || []).some((code) => MARKS[code]),
    ),
    came: day.work.length > 0,
  }
}

const RANK = [
  'sin_entrada',
  'dentro',
  'por_llegar',
  'salio',
  'nada',
  'ausente',
  'descansa',
]
/** Who should be in and is not leads; who is off closes. Another day keeps the names in order. */
export function ordered(people) {
  const rank = (p) => {
    const at = RANK.indexOf(p.status)
    return at < 0 ? RANK.length : at
  }
  return [...people].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      Number(b.review) - Number(a.review) ||
      String(a.employee_name).localeCompare(String(b.employee_name)),
  )
}

export const VISTAS = {
  '': () => true,
  faltan: (p) => p.status === 'sin_entrada' || (!p.status && !p.came),
  dentro: (p) => p.status === 'dentro',
  llegan: (p) => p.status === 'por_llegar',
  tarde: (p) => p.late,
  revisar: (p) => p.review,
  salieron: (p) => p.status === 'salio' || (!p.status && p.came),
  libres: (p) => p.status === 'descansa' || p.status === 'ausente',
}
export function chips(people, on = '') {
  const past = people.length > 0 && !people[0].status
  const labels = {
    '': __('Everyone', null, 'Equipo'),
    faltan: past
      ? __('Did not come', null, 'Asistencia')
      : __('Not in yet', null, 'Equipo'),
    dentro: __('In', null, 'Equipo'),
    llegan: __('Expected', null, 'Equipo'),
    tarde: __('Late', null, 'Equipo'),
    revisar: __('To review', null, 'Equipo'),
    salieron: past
      ? __('Came', null, 'Asistencia')
      : __('Left', null, 'Equipo'),
    libres: __('Off', null, 'Asistencia'),
  }
  return Object.entries(VISTAS)
    .map(([value, holds]) => ({
      value,
      label: labels[value],
      count: people.filter(holds).length,
    }))
    .filter((chip) => !chip.value || chip.count || chip.value === on)
}

/** The board in one line: who is missing, or how many are in. */
export function headline(people, isToday) {
  if (!isToday) {
    const came = people.filter((p) => p.came).length
    return came
      ? __('{0} of {1} came', [came, people.length], 'Asistencia')
      : __('Nobody marked', null, 'Asistencia')
  }
  const missing = people.filter(VISTAS.faltan).length
  const inside = people.filter(VISTAS.dentro).length
  if (missing)
    return missing === 1
      ? __('{0} in, 1 missing', [inside], 'Asistencia')
      : __('{0} in, {1} missing', [inside, missing], 'Asistencia')
  return inside
    ? __('{0} in, nobody missing', [inside], 'Asistencia')
    : __('Nobody is in now', null, 'Asistencia')
}

/** The row as it reads once this mark is on it; the server's own answer replaces it. */
export function withMark(row, mark) {
  const minute = minuteOf(mark.at)
  const { day, now } = told(row)
  if (row.last_log_type === mark.type && now && day.work.length) {
    const last = day.work.at(-1)
    if (minute === (mark.type === 'IN' ? last[0] : last[1])) return row
  }
  const work = day.work.map((stretch) => [...stretch])
  const open = work.length && work.at(-1)[1] === null
  if (mark.type === 'OUT' && open) work.at(-1)[1] = minute
  else if (mark.type === 'IN' && !open) work.push([minute, null])
  return {
    ...row,
    day: { ...day, work, missing: false },
    now:
      mark.type === 'IN'
        ? { status: 'dentro', since: minute, until: day.plan?.[1] ?? null }
        : { status: 'salio', since: minute, until: null },
    last_log_type: mark.type,
    next_log_type: mark.type === 'IN' ? 'OUT' : 'IN',
    open_shift: mark.type === 'IN',
  }
}
