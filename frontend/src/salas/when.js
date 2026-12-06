// When a room message happened, as a list or a thread reads it. The server's
// datetimes are the shop's wall clock («2026-12-05 17:40:12.1»); today, the
// day line and the weekday come from the shop's time zone and language (the
// shell boot), never from this device's.
import { shellBoot } from '@/composables/muelleShell'

function boot() {
  return shellBoot.value || {}
}

function locale() {
  return boot().locale || globalThis.window?.lang || undefined
}

/** «YYYY-MM-DD» of `date` in the shop's time zone. */
export function dayIn(date = new Date(), timeZone = boot().time_zone) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || undefined,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date)
  } catch {
    return new Intl.DateTimeFormat('en-CA').format(date)
  }
}

function asDate(day) {
  const [y, m, d] = String(day).split('-').map(Number)
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12))
}

function daysBetween(a, b) {
  return Math.round((asDate(b) - asDate(a)) / 86400000)
}

/** «17:40» of a server datetime. */
export function clockOf(at) {
  const match = String(at || '').match(/\d{2}:\d{2}/)
  return match ? match[0] : ''
}

/**
 * The list's word for `at`: the hour today, «ayer», the weekday this week,
 * else the day and month. `today` is injectable for tests.
 */
export function whenLabel(at, today = dayIn(), lang = locale()) {
  const day = String(at || '').slice(0, 10)
  if (!day) return ''
  const gap = daysBetween(day, today)
  if (gap <= 0) return clockOf(at)
  if (gap === 1) return relativeDay(-1, lang)
  const options =
    gap < 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' }
  try {
    return new Intl.DateTimeFormat(lang, { ...options, timeZone: 'UTC' })
      .format(asDate(day))
      .replace(/\.$/, '')
  } catch {
    return day
  }
}

/** The thread's day line: «Hoy», «Ayer» or the long date. */
export function dayLabel(day, today = dayIn(), lang = locale()) {
  const gap = daysBetween(day, today)
  if (gap === 0 || gap === 1) return capital(relativeDay(-gap, lang))
  try {
    const text = new Intl.DateTimeFormat(lang, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    }).format(asDate(day))
    return capital(text)
  } catch {
    return day
  }
}

/** «hoy», «ayer» in the shop's language (Intl's own words). */
function relativeDay(offset, lang) {
  try {
    return new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(
      offset,
      'day',
    )
  } catch {
    return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(
      offset,
      'day',
    )
  }
}

function capital(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text
}
