// Equipo › persona, the week (doco erp_experience.equipo_semana): the planned
// shift and the clocked hours as positions on one time axis, and their words.
// Minutes count from the day's midnight; an overnight shift ends past 24:00.
import { tenantLocale } from '@/utils/tenantFormat'

export const WEEK = 'doco.erp_experience.equipo_semana.get_week'
export const WORK = 'doco.erp_experience.equipo_semana.get_work'

const CTX = 'Equipo'
const t = (text, replace, context = CTX) =>
  globalThis.window?.__
    ? globalThis.window.__(text, replace, context)
    : replace
      ? text.replace(/{(\d+)}/g, (match, index) => replace[index] ?? match)
      : text

const DAY = 24 * 60
const HOUR = 60
// A week with no plan and no marks still draws a working day.
const REST_AXIS = [9 * HOUR, 18 * HOUR]

function localDay(iso) {
  const [y, m, d] = String(iso).split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** «9:04» (or «9:04 a. m.», as the tenant writes the time). */
export function clock(minute) {
  if (minute === null || minute === undefined) return ''
  const at = new Date(2000, 0, 1, 0, minute % DAY)
  return at.toLocaleTimeString(tenantLocale(), {
    hour: 'numeric',
    minute: '2-digit',
  })
}

/** «7.5 h», «45 min». */
export function hoursWords(hours) {
  const value = Number(hours) || 0
  if (value > 0 && value < 1) return t('{0} min', [Math.round(value * 60)])
  const text = value.toLocaleString(tenantLocale(), {
    maximumFractionDigits: 1,
  })
  return t('{0} h', [text])
}

export function weekday(iso, width = 'narrow') {
  return localDay(iso).toLocaleDateString(tenantLocale(), { weekday: width })
}

/** «21–27 dic»: the week in the stepper. */
export function weekRange(period) {
  if (!period) return ''
  const format = new Intl.DateTimeFormat(tenantLocale(), {
    day: 'numeric',
    month: 'short',
  })
  const [from, to] = [localDay(period.start), localDay(period.end)]
  return format.formatRange
    ? format.formatRange(from, to)
    : `${format.format(from)} – ${format.format(to)}`
}

/** The axis every column shares: whole hours around all plans and marks. */
export function weekAxis(days, minute = null) {
  const points = []
  for (const day of days || []) {
    if (day.plan) points.push(...day.plan)
    for (const [from, to] of day.work || []) points.push(from, to ?? minute)
  }
  const known = points.filter((point) => point !== null && point !== undefined)
  if (!known.length) return { from: REST_AXIS[0], to: REST_AXIS[1] }
  const from = Math.floor(Math.min(...known) / HOUR) * HOUR
  const to = Math.ceil(Math.max(...known) / HOUR) * HOUR
  return { from, to: Math.max(to, from + HOUR) }
}

/** Where [from, to] sits on the axis, in percent; never thinner than 2 %. */
export function span([from, to], axis) {
  const size = axis.to - axis.from
  const place = (minute) =>
    Math.min(Math.max(((minute - axis.from) / size) * 100, 0), 100)
  const top = place(from)
  return { top: `${top}%`, height: `${Math.max(place(to) - top, 2)}%` }
}

/** The day's clocked stretches ready to draw; one still open runs to now (today) or is left at its entrada. */
export function stretches(day, { today, minute }) {
  return (day.work || []).map(([from, to]) => {
    const open = to === null || to === undefined
    const live = open && !day.missing && day.date <= today
    const until = open
      ? live
        ? minute + (day.date < today ? DAY : 0)
        : from
      : to
    return { from, to: Math.max(until, from), open, live }
  })
}

const NOW_WORDS = {
  dentro: (now) =>
    now.until
      ? t('In since {0}, until {1}', [clock(now.since), clock(now.until)])
      : t('In since {0}', [clock(now.since)]),
  salio: (now) => t('Left at {0}', [clock(now.since)]),
  por_llegar: (now) => t('Comes in at {0}', [clock(now.since)]),
  sin_entrada: (now) => t('Not in yet, expected at {0}', [clock(now.since)]),
  descansa: () => t('Off today'),
  ausente: () => t('Away with leave today'),
}
/** Where the person is right now, in one line; '' when nothing says it. */
export function nowWords(now) {
  return now && NOW_WORDS[now.status] ? NOW_WORDS[now.status](now) : ''
}
export function nowTone(now) {
  return (
    { dentro: 'success', sin_entrada: 'warning', ausente: 'info' }[
      now?.status
    ] || 'neutral'
  )
}

/** The picked day in words: its title, its facts, and whether it still needs a shift. */
export function dayFacts(day, { today }) {
  const facts = []
  if (day.holiday) facts.push(day.holiday)
  if (day.status === 'descansa') facts.push(t('Day off'))
  if (day.status === 'falto') facts.push(t('Did not come'))
  if (day.status === 'ausente') facts.push(t('Away with leave'))
  if (day.plan)
    facts.push(t('Shift {0} to {1}', [clock(day.plan[0]), clock(day.plan[1])]))
  for (const [from, to] of day.work || []) {
    const open = to === null || to === undefined
    facts.push(
      open
        ? t('In at {0}', [clock(from)])
        : t('Worked {0} to {1}', [clock(from), clock(to)]),
    )
  }
  if (day.late) facts.push(t('{0} min late', [day.late]))
  if (day.missing) facts.push(t('A mark is missing'))
  const worked = (day.work || []).length > 0
  // One sentence: the first fact opens it, whatever it is.
  if (facts[0]) facts[0] = facts[0][0].toUpperCase() + facts[0].slice(1)
  return {
    title: localDay(day.date).toLocaleDateString(tenantLocale(), {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }),
    facts,
    hours: day.hours ? hoursWords(day.hours) : '',
    needsShift: day.status === 'sin_confirmar' && !worked && day.date >= today,
  }
}

/** The day the strip opens on: today, else the last one with something to say. */
export function openingDay(days, today) {
  if (!days?.length) return ''
  if (days.some((day) => day.date === today)) return today
  const told = days.filter((day) => day.plan || day.work?.length)
  return (told.at(-1) || days[0]).date
}
