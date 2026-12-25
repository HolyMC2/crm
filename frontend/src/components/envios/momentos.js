// Dates in the shop's time zone, whatever the zone of the phone that reads
// them: a parcel that must leave «hoy» leaves on the shop's day.
import { formatDate } from '@/utils/display'
import { tenantLocale } from '@/utils/tenantFormat'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const shopZone = () => globalThis.window?.timezone?.system || undefined

function parts(date, timeZone) {
  const found = {}
  for (const { type, value } of new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date))
    found[type] = value
  return found
}

const instant = (value) => {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/** The shop's calendar day of a moment, as YYYY-MM-DD; a plain day stays as it is. */
export function shopDate(value = new Date()) {
  if (DAY.test(value)) return value
  const date = value ? instant(value) : null
  if (!date) return ''
  const { year, month, day } = parts(date, shopZone())
  return `${year}-${month}-${day}`
}

const local = (day) => {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date)
}

/** «hoy», «mañana», «27 dic». */
export function dayText(value, { now = new Date() } = {}) {
  const day = shopDate(value)
  return day ? formatDate(day, { now: local(shopDate(now)) }) : ''
}

/** «14:05» on the shop's clock. */
export function hourText(value) {
  const date = value && !DAY.test(value) ? instant(value) : null
  if (!date) return ''
  return new Intl.DateTimeFormat(tenantLocale(), {
    timeZone: shopZone(),
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date)
}

/** «hoy 14:05». */
export const momentText = (value, options) =>
  [dayText(value, options), hourText(value)].filter(Boolean).join(' ')

/** The day after, as YYYY-MM-DD. */
export function nextDay(day) {
  const date = local(day)
  date.setDate(date.getDate() + 1)
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
