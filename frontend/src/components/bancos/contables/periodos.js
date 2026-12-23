// Calendar periods of the accounting pages: a month, a quarter or a year, as
// the two days the server takes. Days are ISO text and months count from 0
// inside, so no time zone can move a period by a day.
import { formatLocaleDate } from '@/utils/tenantFormat'

export const KINDS = Object.freeze(['mes', 'trimestre', 'anio'])
const MONTHS = { mes: 1, trimestre: 3, anio: 12 }

const pad = (n) => String(n).padStart(2, '0')
const day = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`
const noon = (iso) => `${String(iso).slice(0, 10)}T12:00:00`

/** Today on this device's calendar. */
export function todayIso(now = new Date()) {
  return day(now.getFullYear(), now.getMonth(), now.getDate())
}

function parts(iso) {
  const [y, m, d] = String(iso || '')
    .slice(0, 10)
    .split('-')
    .map(Number)
  return { y, m: (m || 1) - 1, d: d || 1 }
}

function startingAt(y, m, size) {
  const first = new Date(Date.UTC(y, m, 1))
  const last = new Date(Date.UTC(y, m + size, 0))
  return {
    from: day(first.getUTCFullYear(), first.getUTCMonth(), 1),
    to: day(last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate()),
  }
}

/** The period of that kind that holds a day. */
export function periodOf(kind, iso = todayIso()) {
  const { y, m } = parts(iso)
  const size = MONTHS[kind] || 1
  return startingAt(y, Math.floor(m / size) * size, size)
}

/** The same kind of period, `steps` later (negative: earlier). */
export function shiftPeriod(kind, from, steps) {
  const size = MONTHS[kind] || 1
  const { y, m } = parts(periodOf(kind, from).from)
  return startingAt(y, m + steps * size, size)
}

/** Which kind two days are exactly, or '' for a range of one's own. */
export function kindOf(from, to) {
  return (
    KINDS.find((kind) => {
      const period = periodOf(kind, from)
      return period.from === from && period.to === to
    }) || ''
  )
}

const upper = (text) => text.charAt(0).toUpperCase() + text.slice(1)

/** «Noviembre 2026», «T4 2026», «2026», or the two days of any other range. */
export function periodLabel(from, to) {
  if (!from || !to) return ''
  const { y, m } = parts(from)
  const kind = kindOf(from, to)
  if (kind === 'anio') return String(y)
  if (kind === 'trimestre')
    return __('Q{0} {1}', [Math.floor(m / 3) + 1, y], 'Contabilidad')
  if (kind === 'mes') return `${monthName(m)} ${y}`
  return `${shortDay(from)} – ${shortDay(to)}`
}

/** A month's name in the shop's language, from 0. */
export function monthName(month, style = 'long') {
  return upper(formatLocaleDate(new Date(2026, month, 15), { month: style }))
}

/** «30 nov 2026», in the shop's language. */
export function shortDay(iso) {
  return formatLocaleDate(noon(iso), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

/** The period holds today, so its figures still move. */
export function isRunning(from, to, today = todayIso()) {
  return from <= today && today <= to
}

/** The last month that already ended: the one an accountant closes. */
export function lastEndedMonth(today = todayIso()) {
  return shiftPeriod('mes', today, -1)
}
