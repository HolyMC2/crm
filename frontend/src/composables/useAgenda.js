// Agenda data layer over doco.agenda (sources Event and Turno). Pure helpers are exported
// for unit tests; the page owns presentation.
import { errorText as sentenceOf } from '@/utils/errorText'
import { call } from 'frappe-ui'
import { currentScope } from '@/composables/muelleShell'
import { listKey, readCachedList, writeCachedList } from '@/utils/listCache'
import {
  calendarRange,
  dayBounds,
  daySlots,
  localDate,
  navigateCalendar,
  shiftCalendarDate,
} from '@/vendor/muelle-calendar/core'

export const API = 'doco.agenda.api'
export const VIEWS = ['list', 'day', '3day', '4day', 'week', 'month']
// Views a phone offers (Google Calendar's set); 4 days stays on wider screens.
export const PHONE_VIEWS = ['list', 'day', '3day', 'week', 'month']
export const LIST_MAX_DAYS = 42
export const LIST_DAYS = 7
export const CALENDAR_RESOURCE = 'agenda'
export const DEFAULT_CALENDARS = ['Event']
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Agenda's own keys for the Alt+H sheet («En esta página»): exactly the ones the page's key handler answers outside text fields. */
export function agendaShortcuts({ canCreate = false } = {}) {
  return [
    canCreate && { id: 'agenda.create', keys: ['c'], description: 'New event' },
    { id: 'agenda.today', keys: ['t'], description: 'Go to today' },
    { id: 'agenda.day', keys: ['d'], description: 'Day view' },
    { id: 'agenda.week', keys: ['w'], description: 'Week view' },
    { id: 'agenda.month', keys: ['m'], description: 'Month view' },
    { id: 'agenda.list', keys: ['l'], description: 'Agenda list view' },
    { id: 'agenda.next', keys: ['j'], description: 'Next period' },
    { id: 'agenda.prev', keys: ['k'], description: 'Previous period' },
  ].filter(Boolean)
}

export function agendaLocale() {
  return window.lang || document.documentElement.lang || undefined
}

// The business time zone in the reader's words («hora estándar central»), never
// its zone id. The generic name first, so a zone with daylight saving reads the
// same all year; then the long name; a platform without a name for the zone gets
// the city from the id («Mexico City»).
export function zoneName(timeZone, locale = agendaLocale(), at = new Date()) {
  if (!timeZone) return ''
  for (const timeZoneName of ['longGeneric', 'long']) {
    try {
      const name = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName })
        .formatToParts(at)
        .find((part) => part.type === 'timeZoneName')?.value
      if (name && !/^(GMT|UTC)([+\-\u2212]|$)/.test(name)) return name
    } catch {
      // this engine has no such style, or does not know the zone
    }
  }
  return String(timeZone).split('/').pop().replace(/_/g, ' ')
}

export function usesHour12(locale) {
  try {
    return Boolean(
      new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions()
        .hour12,
    )
  } catch {
    return true
  }
}

// The site's first weekday (System Settings «First Day of the Week», in boot sysdefaults);
// Monday when the site has not chosen one.
const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]
export function weekStartsOn(sysdefaults = window.sysdefaults) {
  const index = WEEKDAYS.indexOf(sysdefaults?.first_day_of_the_week)
  return index < 0 ? 1 : index
}

export function today(timeZone) {
  return localDate(new Date().toISOString(), timeZone)
}

// URL is state: ?view=list|day|3day|4day|week|month&date=YYYY-MM-DD&event=Source:id&cal=Event,Turno
// `cal` is an optional deep-link filter; without it the worker's own calendar choice applies.
export function parseState(query, { phone, timeZone, defaultView = '' }) {
  const fallback =
    defaultView && VIEWS.includes(defaultView)
      ? phone && defaultView === '4day'
        ? '3day'
        : defaultView
      : phone
        ? 'list'
        : 'week'
  const view = VIEWS.includes(query.view) ? query.view : fallback
  const date =
    typeof query.date === 'string' && DAY.test(query.date)
      ? query.date
      : today(timeZone)
  const cal = String(query.cal || '')
    .split(',')
    .filter(Boolean)
  return {
    view,
    date,
    event: typeof query.event === 'string' ? query.event : '',
    calendars: cal.length ? cal : null,
  }
}

export function stateQuery(state, query = {}) {
  const next = { ...query, view: state.view, date: state.date }
  if (state.event) next.event = state.event
  else delete next.event
  const cal = (state.calendars || []).join(',')
  if (cal) next.cal = cal
  else delete next.cal
  return next
}

export function rangeFor(
  state,
  timeZone,
  firstWeekday = 1,
  listDays = LIST_DAYS,
) {
  // The list runs forward from its date (today by default), never from past empty days.
  const days =
    state.view === 'list'
      ? Math.max(1, Math.min(LIST_MAX_DAYS, listDays))
      : DAY_SPANS[state.view]
  if (days) {
    const dates = Array.from({ length: days }, (_, index) =>
      shiftCalendarDate(state.date, index),
    )
    return {
      start: dayBounds(dates[0], timeZone).start,
      end: dayBounds(dates[dates.length - 1], timeZone).end,
      startDate: dates[0],
      endDate: shiftCalendarDate(state.date, days),
      dates,
    }
  }
  return calendarRange(state.date, state.view, timeZone, firstWeekday)
}
const DAY_SPANS = { '3day': 3, '4day': 4 }

export function step(state, direction) {
  if (state.view === 'list')
    return shiftCalendarDate(state.date, direction * LIST_DAYS)
  if (DAY_SPANS[state.view])
    return shiftCalendarDate(state.date, direction * DAY_SPANS[state.view])
  return navigateCalendar(state.date, state.view, direction)
}

export function eventKey(event) {
  return `${event.source}:${event.id}`
}

export function parseEventKey(value) {
  const index = String(value || '').indexOf(':')
  if (index <= 0) return null
  return { source: value.slice(0, index), id: value.slice(index + 1) }
}

// All calendars render in one column: keep the source resource for the panel.
export function toCalendarEvent(event) {
  return {
    ...event,
    sourceResourceIds: event.resourceIds,
    resourceIds: [CALENDAR_RESOURCE],
  }
}

export function splitAllDay(events) {
  const timed = []
  const allDay = []
  for (const event of events) (event.allDay ? allDay : timed).push(event)
  return { timed, allDay }
}

// Visible hours grow to include early/late events (and shifts) in the range.
export function visibleHours(events, timeZone, base = { start: 7, end: 21 }) {
  let start = base.start
  let end = base.end
  for (const event of events) {
    if (event.allDay) continue
    const from = hourIn(event.start, timeZone)
    const to = hourIn(event.end, timeZone, true)
    if (localDate(event.start, timeZone) === localDate(event.end, timeZone)) {
      start = Math.min(start, from)
      end = Math.max(end, to)
    } else {
      start = Math.min(start, from)
      end = 24
    }
  }
  return {
    start: Math.max(0, start),
    end: Math.min(24, Math.max(end, start + 1)),
  }
}

function hourIn(instant, timeZone, ceil = false) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant))
  const hour = Number(parts.find((part) => part.type === 'hour')?.value || 0)
  const minute = Number(
    parts.find((part) => part.type === 'minute')?.value || 0,
  )
  return ceil && minute ? hour + 1 : hour
}

// Drag-to-reschedule: the dropped slot keeps the event's duration.
export function rescheduleTimes(event, date, slotIndex, options) {
  const slots = daySlots(date, options.timeZone, {
    slotMinutes: options.slotMinutes,
    startHour: options.startHour,
    endHour: options.endHour,
  })
  const slot = slots[slotIndex]
  if (!slot) return null
  const duration = Date.parse(event.end) - Date.parse(event.start)
  const start = new Date(slot.start)
  return {
    start: start.toISOString(),
    end: new Date(slot.start + duration).toISOString(),
  }
}

// Month drag-to-reschedule: same wall-clock time on the dropped day, same duration.
export function moveToDateTimes(event, date, timeZone) {
  const wall = instantToWall(event.start, timeZone)
  if (wall.date === date) return null
  const start = wallToInstant(date, wall.time, timeZone)
  if (!start) return null
  const duration = Date.parse(event.end) - Date.parse(event.start)
  return {
    start,
    end: new Date(Date.parse(start) + duration).toISOString(),
  }
}

// Which resolve actions each refusal offers; the page wires ids to behavior.
export function constraintActions(constraint) {
  const byCode = {
    stale_version: ['retry'],
    recurring_occurrence: ['move_series', 'open'],
    series_weekday: ['edit'],
    overlap: ['confirm', 'pick_time'],
    off_shift: ['confirm', 'pick_time'],
    past_time: ['confirm', 'pick_time'],
    organizer_only: ['request_change'],
    google_synced: ['open_native'],
    read_only: ['open_turnos'],
    all_day: ['edit'],
    permission: ['request_access'],
    not_found: ['refresh'],
    // A pendiente someone saved first (its writer's conflict), one its writer
    // refused for lack of access (the reason stands alone), or another refusal
    changed: ['refresh'],
    forbidden: [],
    refused: ['refresh'],
    too_many_events: ['shorter_range'],
    invalid_range: ['pick_time'],
    // Citas en línea (doco.citas)
    slot_taken: ['pick_time'],
    native: ['pick_time'],
    cita: ['refresh'],
    closed: ['refresh'],
    // Setup problems (service.PROBLEMS): «set_up» opens the settings at the section.
    not_installed: ['retry'],
    hours: ['set_up'],
    rest_days: ['set_up'],
    scheduling: ['set_up'],
    services: ['set_up'],
  }
  return byCode[constraint?.code] || ['retry']
}

export function isWarningOnly(constraints) {
  return (
    Array.isArray(constraints) &&
    constraints.length > 0 &&
    constraints.every((row) => row.severity === 'warn')
  )
}

export function requestId() {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function loadCapabilities() {
  return call('crm.api.agenda.get_capabilities')
}

// One request for every calendar of the range where the server batches
// (capabilities.batch_query: doco.agenda.api.query_many); each calendar still
// answers on its own, constraints included.
async function queryBatch(keys, range) {
  try {
    const answer = await call(`${API}.query_many`, {
      sources: keys,
      start: range.start,
      end: range.end,
    })
    if (answer?.constraints)
      return keys.map((source) => ({ source, data: answer }))
    return keys.map((source) => ({ source, data: answer?.results?.[source] }))
  } catch (error) {
    return keys.map((source) => ({ source, error }))
  }
}

export async function querySources(keys, range, { batch = false } = {}) {
  const results =
    batch && keys.length > 1
      ? await queryBatch(keys, range)
      : await Promise.all(
          keys.map((source) =>
            call(`${API}.query`, { source, start: range.start, end: range.end })
              .then((data) => ({ source, data }))
              .catch((error) => ({ source, error })),
          ),
        )
  const events = []
  const problems = []
  const resources = {}
  let timeZone = null
  for (const { source, data, error } of results) {
    if (error || !data || data.constraints) {
      problems.push({
        source,
        constraint: data?.constraints?.[0] || {
          code: 'unavailable',
          message: errorText(error),
          severity: 'block',
        },
      })
      continue
    }
    timeZone = timeZone || data.timeZone
    events.push(...data.events)
    if (Array.isArray(data.resources)) resources[source] = data.resources
  }
  return { events, problems, timeZone, resources }
}

export const createEvent = (source, payload) =>
  call(`${API}.create`, { source, payload: JSON.stringify(payload) })

export const moveEvent = (
  event,
  times,
  { scope = 'single', confirm = 0 } = {},
) =>
  call(`${API}.move`, {
    source: event.source,
    name: event.id,
    start: times.start,
    end: times.end,
    resource_ids: JSON.stringify(
      (event.sourceResourceIds || event.resourceIds).slice(0, 1),
    ),
    version: String(event.version),
    scope,
    confirm,
  })

export const updateEvent = (event, payload, confirm = 0) =>
  call(`${API}.update`, {
    source: event.source,
    name: event.id,
    payload: JSON.stringify(payload),
    version: String(event.version),
    confirm,
  })

export const setStatus = (event, action) =>
  call(`${API}.set_status`, {
    source: event.source,
    name: event.id,
    action,
    version: String(event.version),
  })

export const eventDetail = (source, name) =>
  call(`${API}.detail`, { source, name })

export const requestChange = (event, times, note = '') =>
  call(`${API}.request_change`, {
    source: event.source,
    name: event.id,
    start: times.start,
    end: times.end,
    note,
  })

export function errorText(error) {
  return sentenceOf(
    error,
    __('We could not reach the server. Check your connection and try again.'),
  )
}

function zoneOffset(ms, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(new Date(ms))
      .map((part) => [part.type, part.value]),
  )
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour) % 24,
    Number(parts.minute),
    Number(parts.second),
  )
  return asUtc - Math.floor(ms / 1000) * 1000
}

// A wall time that does not exist (DST gap) resolves forward, like the server's fold=0.
export function wallToInstant(date, time, timeZone) {
  if (!DAY.test(date || '') || !/^\d{2}:\d{2}$/.test(time || '')) return null
  const [y, m, d] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  const wall = Date.UTC(y, m - 1, d, h, mi)
  let guess = wall - zoneOffset(wall, timeZone)
  guess = wall - zoneOffset(guess, timeZone)
  return new Date(guess).toISOString()
}

export function instantToWall(instant, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(new Date(instant))
      .map((part) => [part.type, part.value]),
  )
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${String(Number(parts.hour) % 24).padStart(2, '0')}:${parts.minute}`,
  }
}

export function formatWhen(instant, timeZone, locale, hour12) {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12,
  }).format(new Date(instant))
}

// Return protocol (shell spec §8.3): same-origin local paths under known app prefixes.
const RETURN_PREFIXES = [
  '/crm/',
  '/taller/',
  '/posapp/',
  '/clinica/',
  '/mercado/',
  '/scan/',
]
export function safeReturn(value) {
  if (typeof value !== 'string' || value.length > 2048) return ''
  if (
    [...value].some((char) => char.charCodeAt(0) < 32 || char === '\\') ||
    value.startsWith('//')
  )
    return ''
  let path
  try {
    path = decodeURIComponent(value.split(/[?#]/)[0])
  } catch {
    return ''
  }
  if (path.split('/').some((part) => part === '.' || part === '..')) return ''
  return RETURN_PREFIXES.some((prefix) => value.startsWith(prefix)) ? value : ''
}

const RECORD_ROUTES = {
  Contact: (name) => `/contactos/contact/${encodeURIComponent(name)}`,
  Customer: (name) => `/contactos/customer/${encodeURIComponent(name)}`,
  Supplier: (name) => `/contactos/supplier/${encodeURIComponent(name)}`,
  'CRM Organization': (name) =>
    `/contactos/organization/${encodeURIComponent(name)}`,
  'CRM Deal': (name) => `/deals/${encodeURIComponent(name)}`,
  'CRM Lead': (name) => `/leads/${encodeURIComponent(name)}`,
}

// In-shell route when the owner lives in the shell, else the native form (new tab).
// Records owned by a sibling app open in that app.
const APP_ROUTES = {
  'Repair Order': (name) => `/taller/orders/${encodeURIComponent(name)}`,
  'Patient Appointment': (name) =>
    `/clinica/agenda?${new URLSearchParams({ appointment: name, dialog: 'details' })}`,
}

/** A sibling-app link that brings the worker back to `back` («Volver a {label}»). */
export function withAgendaReturn(href, back, label = 'Agenda') {
  const to = safeReturn(back)
  if (!to || !safeReturn(href)) return href
  const url = new URL(href, 'https://crm.invalid')
  url.searchParams.set('return_to', to)
  url.searchParams.set('return_label', label)
  return url.pathname + url.search
}

export function recordLink(doctype, name) {
  const route = RECORD_ROUTES[doctype]
  if (route) return { to: route(name) }
  if (APP_ROUTES[doctype]) return { href: APP_ROUTES[doctype](name) }
  const slug = String(doctype).toLowerCase().replace(/ /g, '-')
  return { href: `/app/${slug}/${encodeURIComponent(name)}` }
}

export const searchPeople = (q) => call('crm.api.agenda.search_people', { q })

export const SEARCH_PAST_DAYS = 42
export const SEARCH_FUTURE_DAYS = 84

/** UTC window around `date` in `timeZone` for unified Agenda search. */
export function searchWindow(date, timeZone) {
  const anchor = DAY.test(date || '') ? date : today(timeZone)
  return {
    start: dayBounds(shiftCalendarDate(anchor, -SEARCH_PAST_DAYS), timeZone)
      .start,
    end: dayBounds(shiftCalendarDate(anchor, SEARCH_FUTURE_DAYS), timeZone).end,
  }
}

export function searchAgenda(q, { start, end, limit = 20 } = {}) {
  const params = { q, limit }
  if (start) params.start = start
  if (end) params.end = end
  return call('crm.api.agenda.search', params)
}

/** Format a search result date in the site time zone. */
export function formatSearchDate(row, timeZone, locale) {
  const raw = row?.start || row?.starts_on
  if (!raw) return ''
  const text = String(raw)
  const zone = timeZone || row?.timeZone || ''
  const value =
    text.includes('T') && /[zZ]|[+-]\d{2}:?\d{2}$/.test(text)
      ? new Date(text)
      : /^\d{4}-\d{2}-\d{2}/.test(text) && zone
        ? new Date(
            wallToInstant(
              text.slice(0, 10),
              /^\d{2}:\d{2}/.test(text.slice(11, 16))
                ? text.slice(11, 16)
                : '00:00',
              zone,
            ),
          )
        : new Date(text.replace(' ', 'T'))
  if (Number.isNaN(value.getTime())) return ''
  const options = { day: 'numeric', month: 'short', year: 'numeric' }
  if (zone) options.timeZone = zone
  return new Intl.DateTimeFormat(locale, options).format(value)
}

// A calendar is what the worker shows, hides and colors. Sources map to calendars one to
// one, except citas (Event rows of kind «cita») and pendientes (tasks from Pendientes).
export const TASKS = 'tasks'
export const CITAS = 'Event:cita'

// Sources whose people each get their own calendar: every doctor (Clínica) and every
// technician (Taller) shows, hides and colors on their own. Key: «Source/resource id».
export const PER_RESOURCE = Object.freeze({
  'Patient Appointment': { group: () => __('Doctors') },
  Taller: { group: () => __('Technicians') },
})
const SEP = '/'

export function resourceCalendarKey(source, resourceId) {
  return `${source}${SEP}${resourceId ?? ''}`
}

/** «Patient Appointment/HLC-PRAC-1» → { source, resource }; other keys → { source: key }. */
export function splitCalendarKey(key) {
  const text = String(key || '')
  const index = text.indexOf(SEP)
  if (index > 0 && PER_RESOURCE[text.slice(0, index)])
    return { source: text.slice(0, index), resource: text.slice(index + 1) }
  return { source: text, resource: null }
}

export function calendarKey(event) {
  if (event?.kind === 'task') return TASKS
  if (event?.source === 'Event' && event.kind === 'cita') return CITAS
  if (PER_RESOURCE[event?.source]) {
    const ids = event.sourceResourceIds || event.resourceIds || []
    return resourceCalendarKey(event.source, ids[0])
  }
  return event?.source || 'Event'
}

const CALENDAR_LABELS = {
  Event: () => __('My agenda'),
  [CITAS]: () => __('Appointments'),
  [TASKS]: () => __('Tasks'),
  Turno: () => __('Shifts'),
  Ausencias: () => __('Absences'),
  'Patient Appointment': () => __('Patient appointments'),
  Taller: () => __('Workshop'),
}
export function calendarLabel(key, fallback = '') {
  return CALENDAR_LABELS[key]?.() || (fallback ? __(fallback) : key)
}
// «My calendars» are the worker's own; the rest are team or business calendars.
export const MY_CALENDARS = ['Event', CITAS, TASKS]

/** Which loaded sources a set of visible calendars needs. */
export function sourcesFor(calendars, available) {
  const wanted = new Set()
  for (const key of calendars) {
    if (key === TASKS) continue
    const source = key === CITAS ? 'Event' : splitCalendarKey(key).source
    if (available.includes(source)) wanted.add(source)
  }
  return [...wanted]
}

// The people of each per-resource source, remembered on this device so the drawer lists
// every doctor and technician at once, before their calendars load.
function resourcesStorageKey() {
  const user = decodeURIComponent(
    globalThis.document?.cookie
      ?.split('; ')
      .find((part) => part.startsWith('user_id='))
      ?.slice(8) || '',
  )
  return `muelle.agenda.resources:${user || 'me'}`
}
export function readResourceCache() {
  try {
    const value = JSON.parse(
      localStorage.getItem(resourcesStorageKey()) || '{}',
    )
    const clean = {}
    for (const source of Object.keys(PER_RESOURCE))
      if (Array.isArray(value?.[source]))
        clean[source] = value[source]
          .filter((row) => row && typeof row.id === 'string')
          .slice(0, 100)
          .map((row) => ({
            id: row.id,
            title: String(row.title || row.id).slice(0, 140),
            active: row.active !== false,
          }))
    return clean
  } catch {
    return {}
  }
}
export function writeResourceCache(value) {
  try {
    localStorage.setItem(resourcesStorageKey(), JSON.stringify(value))
  } catch {
    // Private mode or full storage: the calendars still list after the first load.
  }
}

const TASK_SLUGS = { ToDo: 'todo', 'CRM Task': 'crm-task' }

/** A pendiente with a time takes this long on the calendar. */
export const TASK_MINUTES = 30

export function taskToEvent(row, timeZone) {
  const done = row.status === 'Closed'
  // A pendiente with a time sits at its hour; without one it is a chip of its day.
  const at = /^\d{2}:\d{2}/.test(row.time || '')
    ? wallToInstant(row.date, row.time.slice(0, 5), timeZone)
    : null
  const start = at || wallToInstant(row.date, '00:00', timeZone)
  const end = at
    ? new Date(Date.parse(at) + TASK_MINUTES * 60000).toISOString()
    : wallToInstant(shiftCalendarDate(row.date, 1), '00:00', timeZone)
  return {
    id: `${row.doctype}:${row.name}`,
    source: TASKS,
    kind: 'task',
    title: row.description || __('Task'),
    date: row.date,
    time: at ? row.time.slice(0, 5) : '',
    timed: Boolean(at),
    start,
    end,
    allDay: !at,
    status: row.cancelled ? 'Cancelled' : done ? 'Done' : 'Scheduled',
    draggable: !done,
    canEdit: true,
    version: row.modified,
    task: row,
    referenceDoctype: row.reference_type || undefined,
    referenceName: row.reference_name ? String(row.reference_name) : undefined,
    referenceLabel: row.reference_label || undefined,
    timeZone,
    resourceIds: [],
    actions: [],
  }
}

/** The pendiente behind a task chip (a native ToDo or CRM Task). */
export function taskRoute(event, back = '') {
  const row = event.task || {}
  const path = `/pendientes/${TASK_SLUGS[row.doctype] || 'todo'}/${encodeURIComponent(String(row.name))}`
  const returnTo = safeReturn(back)
  if (!returnTo) return path
  const query = new URLSearchParams({
    return_to: returnTo,
    return_label: 'Agenda',
  })
  return `${path}?${query.toString()}`
}

const PENDIENTES = 'doco.pendientes.api'
// Pages of 100 pendientes one range may take.
const TASK_PAGES = 5
/** My pendientes due in these days, open and done, in one read. */
async function tasksDue(args) {
  const rows = []
  for (let page = 0; page < TASK_PAGES; page++) {
    const answer = await call(`${PENDIENTES}.queue`, {
      ...args,
      segment: 'range',
      start: rows.length,
    })
    rows.push(...(answer?.rows || []))
    if (!answer?.has_more) break
  }
  return rows
}
/** The open ones alone: what is left when a done one cannot be read. */
async function openTasksDue(args) {
  const answer = await call(`${PENDIENTES}.queue`, { ...args, segment: 'mine' })
  return Object.values(answer?.sections || {}).flatMap(
    (section) => section.rows || [],
  )
}
export async function queryTasks(range, timeZone, { done = true } = {}) {
  const args = {
    date_from: range.startDate,
    date_to: shiftCalendarDate(range.endDate, -1),
    page_length: 100,
  }
  const rows = done
    ? await tasksDue(args).catch(() => openTasksDue(args))
    : await openTasksDue(args)
  const seen = new Set()
  return rows
    .filter(
      (row) =>
        row.date && row.date >= args.date_from && row.date <= args.date_to,
    )
    .filter((row) => {
      const id = `${row.doctype}:${row.name}`
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })
    .map((row) => taskToEvent(row, timeZone))
}

export const tasksAvailable = () =>
  call(`${PENDIENTES}.bootstrap`)
    .then((data) => Boolean(data?.enabled))
    .catch(() => false)

// A task is one native task, through the same writer «Nuevo pendiente» and the
// record pages use (doco.pendientes.api.create, on the page's write queue): on a
// Lead/Deal a CRM Task linked to the record, anywhere else an ERPNext ToDo.
// Agenda never keeps its own copy.
/** The quick card's pendiente as that writer takes it (its request id rides the queue). */
export const taskArgs = ({
  title,
  date,
  time = '',
  reference,
  assignedTo = '',
  priority = 'Medium',
  notes = '',
}) => ({
  description: title,
  date,
  time,
  priority,
  notes,
  assigned_to: assignedTo,
  reference_type: reference?.doctype || null,
  reference_name: reference?.name || null,
})

/** «Para»: the coworkers a task can go to; picked lazily by the quick card. */
export const taskPeople = (search = '') =>
  call(`${PENDIENTES}.people`, { search })

const SYNC = 'doco.agenda.sync'
export const syncStatus = () => call(`${SYNC}.status`)
export const connectGoogle = () => call(`${SYNC}.connect_google`)
export const disconnectGoogle = () => call(`${SYNC}.disconnect_google`)
export const syncGoogle = () => call(`${SYNC}.sync_google`)
export const icsSubscription = (rotate = 0) =>
  call('doco.agenda.ics.subscription', { rotate })
export const GOOGLE_RETURN_KEY = 'muelle_agenda_google_return'

// The doctypes whose saves the live hub announces for each calendar.
export const LIVE_DOCTYPES = Object.freeze({
  Event: ['Event'],
  [TASKS]: ['ToDo', 'CRM Task'],
  Turno: ['Shift Assignment'],
  'Patient Appointment': ['Patient Appointment'],
  Taller: ['Repair Order'],
})
// The calendars those saves tell whole. A shift also comes from absences and
// holidays, a clinic's day from its doctors' hours, and another app's calendar
// from records this page does not know.
const TOLD_WHOLE = new Set(['Event', TASKS, 'Taller'])
/** The hub looks for an announcement it missed once a minute: a kept range stands no longer than that. */
export const WARM_MS = 60_000

/**
 * The one rule of a kept range: shown as it is, or read again when it shows?
 * It is fresh only when a change would have reached this page and none did: its
 * calendar's changes are all announced, the page was listening when the read
 * began (`entry.heard`) and still is (`listening`), nothing was announced since
 * the read began (`entry.stale`), and the read is under a minute old. Anything
 * else may be old: it paints at once and is read again.
 */
export function isFresh(entry, { source, listening, now = Date.now() }) {
  return Boolean(
    entry &&
      TOLD_WHOLE.has(source) &&
      entry.heard &&
      listening &&
      !entry.stale &&
      now - entry.at < WARM_MS,
  )
}

const EVER = { start: -Infinity, end: Infinity }
/** The stretch of time a write to this event touches; a series reaches every week. */
export function touchedSpan(event) {
  if (event.seriesId || (event.repeat?.on ?? event.repeat)) return EVER
  const start = Date.parse(event.start)
  return { start, end: Date.parse(event.end) || start }
}

/** Each calendar's rows by range ({ value, at, heard, stale }), the oldest reads let go first. */
export function createRangeCache(limit = 120) {
  const entries = new Map()
  // Reads on their way: a change before they answer counts for them too.
  const reading = new Set()
  const keyOf = (source, range) => `${source}|${range.start}|${range.end}`
  const overlaps = (range, spans) =>
    spans.some(
      (span) =>
        span.start < Date.parse(range.end) &&
        span.end >= Date.parse(range.start),
    )
  return {
    get(source, range) {
      return entries.get(keyOf(source, range))
    },
    /** Kept, or being read now. */
    has(source, range) {
      const key = keyOf(source, range)
      return entries.has(key) || [...reading].some((read) => read.key === key)
    },
    /** A read starting now → what ends it with its rows (null: it failed, nothing is kept). */
    begin(source, range, { heard = false } = {}) {
      const key = keyOf(source, range)
      const read = { key, source, range, at: Date.now(), heard, stale: false }
      reading.add(read)
      return (value) => {
        if (!reading.delete(read)) return
        entries.delete(key)
        if (!value) return
        const { at, stale } = read
        entries.set(key, { source, range, value, at, heard, stale })
        while (entries.size > limit) entries.delete(entries.keys().next().value)
      }
    },
    /** Someone changed this calendar (every calendar without a name), who knows which days: its ranges stay to paint and are read again when shown. */
    stale(source = null) {
      for (const row of [...entries.values(), ...reading])
        if (!source || row.source === source) row.stale = true
    },
    /** This calendar changed on these days: the ranges that hold them go. */
    forget(source, spans) {
      const gone = (row) => row.source === source && overlaps(row.range, spans)
      for (const [key, entry] of entries) if (gone(entry)) entries.delete(key)
      for (const read of reading) if (gone(read)) reading.delete(read)
    },
    clear() {
      entries.clear()
      reading.clear()
    },
  }
}

// What the Agenda read in this page load, kept across its visits: the
// capabilities with whether pendientes show, the sync status, and the ranges
// it loaded. A revisit paints from them at once and refreshes the range
// quietly; another user or roles scope starts empty.
let memory = null
/** This page load's Agenda reads for the signed-in scope. */
export function agendaMemory(scope = currentScope()) {
  if (memory?.scope !== scope)
    memory = {
      scope,
      boot: null,
      answer: null,
      prefs: false,
      sync: null,
      cache: createRangeCache(),
    }
  return memory
}

/** The capabilities and whether pendientes show, read together once per page load (the list warm-up and every visit share the answer; `refresh` reads again); a failure is read again next time. */
export function loadAgendaBoot({ refresh = false } = {}) {
  const kept = agendaMemory()
  if (!kept.boot || refresh) {
    const pending = Promise.all([loadCapabilities(), tasksAvailable()]).then(
      ([caps, tasks]) => (kept.answer = { caps, tasks }),
    )
    kept.boot = pending
    pending.catch(() => {
      if (kept.boot === pending) kept.boot = null
    })
  }
  return kept.boot
}

/** Tests only. */
export function resetAgendaMemoryForTests() {
  memory = null
}

/** The range key the Agenda loads by: its bounds, the sources it reads and whether its pendientes show. */
export function rangeKey(range, sources, tasks) {
  return [range.start, range.end, sources.join(','), Boolean(tasks)].join('|')
}

/** One range: the calendars' events (one batched read where the server batches them) and the pendientes, read side by side; `tasks` is null when the pendientes failed. */
export async function readRange(target, { sources, batch, tasks, timeZone }) {
  const [parts, rows] = await Promise.all([
    batch
      ? querySources(sources, target, { batch: true }).then((part) => [part])
      : Promise.all(sources.map((source) => querySources([source], target))),
    tasks ? queryTasks(target, timeZone).catch(() => null) : [],
  ])
  return { parts, tasks: rows }
}

// The Agenda's copy on this device, kept with the lists (utils/listCache.js):
// the capabilities, the plan of its plain /agenda (default view, week start,
// list length, calendars) and that range's events, so the first visit of a
// page load paints at once and reads quietly.
export const AGENDA_COPY = listKey('agenda', 'today')

/** The saved copy: { caps, tasks, plan, key, events, problems }, or null. */
export function readAgendaCopy() {
  const copy = readCachedList(AGENDA_COPY)
  return copy?.caps ? copy : null
}

export function writeAgendaCopy(copy) {
  writeCachedList(AGENDA_COPY, copy)
}

/** The range a plain /agenda opens on today, for a saved plan. */
export function planRange(plan) {
  return rangeFor(
    { view: plan.view, date: today(plan.timeZone) },
    plan.timeZone,
    plan.weekStart,
    plan.listDays,
  )
}

/** listWarmup's Agenda: the capabilities, then today's range of the plan the last visit saved, read the way the page reads it. */
export function agendaWarmTarget() {
  return {
    list: AGENDA_COPY,
    async read() {
      const { caps, tasks } = await loadAgendaBoot()
      if (!caps?.enabled) return null
      const plan = readAgendaCopy()?.plan
      if (!plan) return { caps, tasks }
      const wanted = Boolean(tasks && plan.tasks)
      const range = planRange(plan)
      const read = await readRange(range, {
        sources: plan.sources,
        batch: caps.batch_query,
        tasks: wanted,
        timeZone: plan.timeZone,
      })
      const problems = read.parts.flatMap((part) => part.problems)
      // A copy with a calendar or the pendientes missing would paint a gap.
      if (problems.length || read.tasks === null) return { caps, tasks, plan }
      return {
        caps,
        tasks,
        plan,
        key: rangeKey(range, plan.sources, wanted),
        events: [...read.parts.flatMap((part) => part.events), ...read.tasks],
        problems,
      }
    },
  }
}

/** A link anyone signed in can open to land on this event (or view and date). */
export function shareLink(state, event) {
  const url = new URL('/crm/agenda', window.location.origin)
  url.searchParams.set('view', state.view)
  url.searchParams.set('date', state.date)
  if (event) url.searchParams.set('event', eventKey(event))
  return url.toString()
}

/** «Agendar» from any record: opens the Agenda's new-event form with the record linked, the person invited (a Contact or coworker) and a way back to the record. */
export function agendaCreateRoute({
  reference,
  attendee,
  title,
  returnTo,
  returnLabel,
} = {}) {
  const query = new URLSearchParams({ view: 'week', create: '1' })
  if (reference?.doctype && reference?.name) {
    query.set('ref_doctype', reference.doctype)
    query.set('ref_name', String(reference.name))
    if (reference.label)
      query.set('ref_label', String(reference.label).slice(0, 140))
  }
  if (
    attendee &&
    ['Contact', 'User'].includes(attendee.doctype) &&
    attendee.name
  ) {
    query.set('attendee_doctype', attendee.doctype)
    query.set('attendee_name', String(attendee.name))
    if (attendee.label)
      query.set('attendee_label', String(attendee.label).slice(0, 140))
  }
  if (title) query.set('title', String(title).slice(0, 140))
  if (returnTo) query.set('return_to', returnTo)
  if (returnLabel) query.set('return_label', String(returnLabel).slice(0, 40))
  return `/agenda?${query.toString()}`
}
