import { saveWithRoom } from '@/utils/listCache'

// Hoy's last answer for this site, user and roles scope. A return visit paints it
// at once while the day's read runs, and the fresh answer replaces it. Keyed and
// swept like the shell boot copy (composables/muelleShell.js, stores/session.js).
export const HOY_CACHE_PREFIX = 'muelle:hoy:'
// Bump when the answer's shape changes, so an old copy is never painted.
const VERSION = 'v1:'
// Yesterday's copy still paints the morning's first open at once (the shell,
// the avisos, what is in progress); older than this it is not worth a flash.
export const HOY_CACHE_MAX_AGE_MS = 36 * 3600 * 1000
// Today's money moves with every ticket: from an older copy the sales cards wait
// for the read (a skeleton) instead of showing an earlier total as today's.
export const HOY_MONEY_FRESH_MS = 2 * 60 * 1000
const MONEY_SECTIONS = ['ventas', 'credito', 'factura_global']
// What is due and on the agenda belongs to the copy's day: from an earlier day
// those sections wait for the read the same way.
const DAY_SECTIONS = ['pendientes', 'agenda']

function keyOf(scope) {
  return HOY_CACHE_PREFIX + VERSION + scope
}

/** A section from an older copy: on, without its figures or rows. */
function held(section) {
  return section?.available
    ? { available: true, held: true, label: section.label }
    : section
}

/** «YYYY-MM-DD» of `now` in the shop's time zone, or '' when it cannot be told. */
export function shopDay(now, timeZone) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || undefined,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(now))
  } catch {
    return ''
  }
}

/** The answer saved for this scope, or null when there is none worth showing. */
export function readCachedHoy(scope, now = Date.now()) {
  try {
    const saved = JSON.parse(localStorage.getItem(keyOf(scope)))
    if (
      saved?.answer &&
      typeof saved.at === 'number' &&
      now - saved.at < HOY_CACHE_MAX_AGE_MS
    ) {
      const answer = { ...saved.answer }
      if (now - saved.at >= HOY_MONEY_FRESH_MS)
        for (const name of MONEY_SECTIONS)
          if (name in answer) answer[name] = held(answer[name])
      const day = answer.today ? shopDay(now, answer.time_zone) : ''
      if (answer.today && day !== answer.today) {
        for (const name of DAY_SECTIONS)
          if (name in answer) answer[name] = held(answer[name])
        // The header names the day it is, not the copy's.
        if (day) answer.today = day
      }
      return answer
    }
  } catch {
    // Unreadable or private mode: wait for the read.
  }
  return null
}

/** Saves the answer; this user's copies under older roles scopes are dead and go. */
export function writeCachedHoy(scope, answer) {
  try {
    const mine = keyOf(scope.slice(0, scope.lastIndexOf(':') + 1))
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const stored = localStorage.key(i)
      if (stored?.startsWith(mine) && stored !== keyOf(scope))
        localStorage.removeItem(stored)
    }
    const value = JSON.stringify({ at: Date.now(), answer })
    if (!saveWithRoom(keyOf(scope), value))
      localStorage.removeItem(keyOf(scope))
  } catch {
    // Storage unavailable: the next visit waits for the read.
  }
}

// «Resumen de ayer» is fixed for the day (the server keeps one per person and
// day): the device keeps it beside Hoy's copy, so the sheet opens filled.
const SUMMARY_PREFIX = HOY_CACHE_PREFIX + 'resumen:' + VERSION

/** The day before «YYYY-MM-DD». */
function dayBefore(day) {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, date - 1))
    .toISOString()
    .slice(0, 10)
}

/** The summary saved for this scope ({ answer, at }) while it is still the shop's yesterday's, else null. */
export function readCachedSummary(scope, timeZone, now = Date.now()) {
  try {
    const saved = JSON.parse(localStorage.getItem(SUMMARY_PREFIX + scope))
    const today = shopDay(now, timeZone)
    if (
      saved?.answer?.day &&
      typeof saved.at === 'number' &&
      today &&
      saved.answer.day === dayBefore(today)
    )
      return saved
  } catch {
    // Unreadable or private mode: the sheet reads it.
  }
  return null
}

/** Saves the summary; this user's copies under older roles scopes go. */
export function writeCachedSummary(scope, answer) {
  try {
    const key = SUMMARY_PREFIX + scope
    const mine = SUMMARY_PREFIX + scope.slice(0, scope.lastIndexOf(':') + 1)
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const stored = localStorage.key(i)
      if (stored?.startsWith(mine) && stored !== key)
        localStorage.removeItem(stored)
    }
    if (!saveWithRoom(key, JSON.stringify({ at: Date.now(), answer })))
      localStorage.removeItem(key)
  } catch {
    // Storage unavailable: the next open reads it.
  }
}
