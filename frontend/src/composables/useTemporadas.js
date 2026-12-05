import { call } from 'frappe-ui'

// Ventas › Temporadas: the shop's sales seasons (a yearly window, hashtags,
// picture hints, on/off) and how many days ahead the composer suggests one.
// A Mexican shop starts with Mexico's set, a shop elsewhere with none. Reads and
// writes go only through doco_marketing.api.seasons, which answers each call
// with the whole page; Frappe's permissions decide who changes what.

const SERVICE = 'doco_marketing.api.seasons'
export const CTX = 'Temporadas'

export function temporadasApi(method, args = {}) {
  return call(`${SERVICE}.${method}`, args)
}

function tr(message, replace, context = CTX) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

/** The reader's language for month names (the site's, else the browser's). */
export function seasonLocale() {
  if (typeof window === 'undefined') return undefined
  return window.lang || document.documentElement?.lang || undefined
}

// February keeps its 29th: a yearly window may start on it.
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

export function daysIn(month) {
  return DAYS[Number(month) - 1] || 31
}

const pad = (n) => String(n).padStart(2, '0')

/** «12-01» → { month: '12', day: '01' } ('' parts for a blank or broken value). */
export function splitMmdd(value) {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(String(value || '').trim())
  if (!m) return { month: '', day: '' }
  return { month: pad(m[1]), day: pad(m[2]) }
}

/** The MM-DD a month and a day make, or '' when the month never has that day. */
export function joinMmdd(month, day) {
  const mm = Number(month)
  const dd = Number(day)
  if (!mm || mm > 12 || !dd || dd > daysIn(mm)) return ''
  return `${pad(mm)}-${pad(dd)}`
}

function onDate(mmdd) {
  const { month, day } = splitMmdd(mmdd)
  if (!month) return null
  // 2000 is a leap year, so 02-29 has a date; UTC keeps the day the same everywhere.
  return new Date(Date.UTC(2000, Number(month) - 1, Number(day)))
}

/** «1 dic. – 25 dic.» in the reader's language. */
export function windowText(starts, ends, locale = seasonLocale()) {
  const fmt = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
  const a = onDate(starts)
  const b = onDate(ends)
  if (!a || !b) return [starts, ends].filter(Boolean).join(' – ')
  return `${fmt.format(a)} – ${fmt.format(b)}`
}

export function monthOptions(locale = seasonLocale()) {
  const fmt = new Intl.DateTimeFormat(locale, {
    month: 'long',
    timeZone: 'UTC',
  })
  return Array.from({ length: 12 }, (_, i) => {
    const label = fmt.format(new Date(Date.UTC(2000, i, 1)))
    return {
      value: pad(i + 1),
      label: label.charAt(0).toUpperCase() + label.slice(1),
    }
  })
}

export function dayOptions(month) {
  return Array.from({ length: daysIn(month || 1) }, (_, i) => ({
    value: pad(i + 1),
    label: String(i + 1),
  }))
}

/** A row's second line: its window, then its hashtags. */
export function rowSubtitle(row, locale = seasonLocale()) {
  const when = windowText(row?.starts_mmdd, row?.ends_mmdd, locale)
  return row?.hashtags ? `${when}, ${row.hashtags}` : when
}

export function rowTitle(row) {
  return `${String(row?.emoji || '').trim()} ${row?.season_name || ''}`.trim()
}

/** The lead-time chips: the page's choices plus the stored value when it is
 *  not one of them, in order. */
export function leadOptions(page) {
  const values = new Set((page?.lead_choices || []).map(Number))
  if (page?.lead_days) values.add(Number(page.lead_days))
  return [...values]
    .filter((n) => n > 0)
    .sort((a, b) => a - b)
    .map((n) => ({ value: n, label: tr('{0} days', [n]) }))
}

export function blankForm() {
  return {
    open: false,
    name: '',
    season_name: '',
    emoji: '',
    startMonth: '',
    startDay: '',
    endMonth: '',
    endDay: '',
    hashtags: '',
    visual_hints: '',
    enabled: true,
    busy: false,
    problem: '',
    confirmDelete: false,
  }
}

/** The sheet's fields for a stored season. */
export function formFor(row) {
  const start = splitMmdd(row?.starts_mmdd)
  const end = splitMmdd(row?.ends_mmdd)
  return {
    ...blankForm(),
    open: true,
    name: row?.name || '',
    season_name: row?.season_name || '',
    emoji: row?.emoji || '',
    startMonth: start.month,
    startDay: start.day,
    endMonth: end.month,
    endDay: end.day,
    hashtags: row?.hashtags || '',
    visual_hints: row?.visual_hints || '',
    enabled: row ? Boolean(row.enabled) : true,
  }
}

/** What keeps the sheet from saving, in the person's words ('' when it can). */
export function formProblem(form) {
  if (!String(form?.season_name || '').trim())
    return tr('Give the season a name.')
  if (!joinMmdd(form.startMonth, form.startDay))
    return tr('Pick the day it starts.')
  if (!joinMmdd(form.endMonth, form.endDay)) return tr('Pick the day it ends.')
  return ''
}

/** The season as the server saves it. */
export function seasonPayload(form) {
  return {
    season_name: String(form.season_name || '').trim(),
    emoji: String(form.emoji || '').trim(),
    starts_mmdd: joinMmdd(form.startMonth, form.startDay),
    ends_mmdd: joinMmdd(form.endMonth, form.endDay),
    hashtags: String(form.hashtags || '').trim(),
    visual_hints: String(form.visual_hints || '').trim(),
    enabled: form.enabled ? 1 : 0,
  }
}

/** A month change keeps the day only while the new month has it. */
export function fitDay(month, day) {
  return day && Number(day) <= daysIn(month) ? day : ''
}
