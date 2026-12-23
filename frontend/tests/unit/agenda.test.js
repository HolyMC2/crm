import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { call } from 'frappe-ui'
import {
  calendarKey,
  constraintActions,
  createRangeCache,
  instantToWall,
  isFresh,
  isWarningOnly,
  moveToDateTimes,
  parseEventKey,
  parseState,
  querySources,
  queryTasks,
  rangeFor,
  recordLink,
  rescheduleTimes,
  safeReturn,
  sourcesFor,
  splitAllDay,
  stateQuery,
  step,
  TASKS,
  taskToEvent,
  toCalendarEvent,
  touchedSpan,
  visibleHours,
  WARM_MS,
  wallToInstant,
  weekStartsOn,
  withAgendaReturn,
  zoneName,
} from '@/composables/useAgenda'
import { cardPaint, kindIcon, timeSpan } from '@/components/agenda/agendaCard'
import {
  dayRange,
  daySegments,
  durationText,
  eventDates,
  isBar,
  layoutDay,
  monthWeeks,
  packBars,
  placeCard,
  snap,
  wallInstant,
  wallParts,
} from '@/components/agenda/agendaGrid'
import {
  defaultCalendarColor,
  eventColor,
  normalizeHex,
  textOn,
} from '@/components/agenda/agendaColors'
import { cleanPrefs, DEFAULT_PREFS } from '@/composables/useAgendaPrefs'
import { createApp, h, nextTick } from 'vue'
import AgendaTimeGrid from '@/components/agenda/AgendaTimeGrid.vue'
import AgendaCitaForm from '@/components/agenda/AgendaCitaForm.vue'
import AgendaCitaPanel from '@/components/agenda/AgendaCitaPanel.vue'
import AgendaCitasSettings from '@/components/agenda/AgendaCitasSettings.vue'
import {
  citaAction,
  CITAS_CALENDAR,
  doneCita,
  querySourceKeys,
  receiveUrl,
  SETUP_SECTIONS,
  slotsOn,
  telHref,
  validHours,
  visibleFor,
} from '@/composables/useCitas'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      agenda: () => ({ call: vi.fn() }),
      agendaGrid: () => ({ call: vi.fn() }),
      agendaTimeGridCompact: () => ({ call: vi.fn() }),
      agendaCitaGate: () => ({
        call: (...args) => call2(...args),
        toast: { success: vi.fn(), error: vi.fn() },
        Button: {
          props: [
            'label',
            'variant',
            'loading',
            'disabled',
            'icon',
            'iconLeft',
          ],
          emits: ['click'],
          template:
            '<button type="button" :data-variant="variant" @click="$emit(\'click\')">{{ label }}</button>',
        },
      }),
      agendaCitaPanel: () => ({
        call: vi.fn(() =>
          Promise.resolve({
            days: [
              {
                date: '2026-10-09',
                slots: [
                  {
                    start: '2026-10-09T16:00:00Z',
                    end: '2026-10-09T17:00:00Z',
                  },
                ],
              },
            ],
          }),
        ),
        Button: {
          props: ['label', 'variant', 'loading', 'theme', 'iconLeft'],
          emits: ['click'],
          template:
            '<button :data-variant="variant" @click="$emit(\'click\')">{{ label }}</button>',
        },
      }),
      agendaCitasSettings: () => ({
        call: (...args) => call3(...args),
        toast: { success: vi.fn(), error: vi.fn() },
        Button: {
          props: [
            'label',
            'variant',
            'loading',
            'disabled',
            'icon',
            'iconLeft',
          ],
          emits: ['click'],
          template:
            '<button type="button" :data-variant="variant" @click="$emit(\'click\')">{{ label }}</button>',
        },
      }),
      citas: () => ({ call: vi.fn(() => Promise.resolve({})) }),
    },
    importOriginal,
  ),
)

const call2 = vi.fn()

vi.mock('vue-router', () => ({
  RouterLink: { props: ['to'], template: '<a><slot /></a>' },
}))

const call3 = vi.fn()

describe('agenda', () => {
  beforeAll(() => useStubs('agenda'))

  const MX = 'America/Mexico_City'

  describe('URL state', () => {
    it('defaults to the agenda list on phones and the week on desktop', () => {
      expect(parseState({}, { phone: true, timeZone: MX }).view).toBe('list')
      expect(parseState({}, { phone: false, timeZone: MX }).view).toBe('week')
    })

    it("opens in the worker's chosen view; a phone shows 3 days instead of 4", () => {
      const options = { timeZone: MX, defaultView: 'month' }
      expect(parseState({}, { ...options, phone: false }).view).toBe('month')
      expect(
        parseState({}, { ...options, defaultView: 'week', phone: true }).view,
      ).toBe('week')
      expect(
        parseState({}, { ...options, defaultView: '4day', phone: true }).view,
      ).toBe('3day')
      expect(
        parseState({ view: '4day' }, { ...options, phone: false }).view,
      ).toBe('4day')
      expect(
        parseState({}, { phone: false, timeZone: MX }).calendars,
      ).toBeNull()
    })

    it('pages three days at a time in the 3-day view and grows the list', () => {
      const state = { view: '3day', date: '2026-10-05' }
      expect(rangeFor(state, MX).dates).toEqual([
        '2026-10-05',
        '2026-10-06',
        '2026-10-07',
      ])
      expect(step(state, 1)).toBe('2026-10-08')
      const list = { view: 'list', date: '2026-10-05' }
      expect(rangeFor(list, MX, 1, 14).dates).toHaveLength(14)
      expect(rangeFor(list, MX, 1, 99).dates).toHaveLength(42)
    })

    it('pages four days at a time in the 4-day view', () => {
      const state = { view: '4day', date: '2026-10-05' }
      expect(rangeFor(state, MX).dates).toEqual([
        '2026-10-05',
        '2026-10-06',
        '2026-10-07',
        '2026-10-08',
      ])
      expect(step(state, 1)).toBe('2026-10-09')
      expect(step(state, -1)).toBe('2026-10-01')
    })

    it('rejects unknown views and malformed dates', () => {
      const state = parseState(
        { view: 'year', date: '2026-13-99x', cal: 'Event,Turno' },
        { phone: false, timeZone: MX },
      )
      expect(state.view).toBe('week')
      expect(state.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(state.calendars).toEqual(['Event', 'Turno'])
    })

    it('round-trips through the query without default noise', () => {
      const query = stateQuery(
        {
          view: 'day',
          date: '2026-10-05',
          event: 'Event:EV-1',
          calendars: null,
        },
        { return_to: '/crm/contactos' },
      )
      expect(query).toEqual({
        return_to: '/crm/contactos',
        view: 'day',
        date: '2026-10-05',
        event: 'Event:EV-1',
      })
      expect(
        stateQuery({
          view: 'week',
          date: '2026-10-05',
          event: '',
          calendars: ['Event', 'Turno'],
        }).cal,
      ).toBe('Event,Turno')
    })

    it('steps one week in the list and week views, one day in the day view', () => {
      expect(step({ view: 'list', date: '2026-10-05' }, 1)).toBe('2026-10-12')
      expect(step({ view: 'day', date: '2026-10-05' }, -1)).toBe('2026-10-04')
    })

    it('keeps the month view in the URL and steps whole months, clamping the day', () => {
      expect(
        parseState({ view: 'month' }, { phone: true, timeZone: MX }).view,
      ).toBe('month')
      expect(step({ view: 'month', date: '2026-10-31' }, 1)).toBe('2026-11-30')
      expect(step({ view: 'month', date: '2026-10-08' }, -1)).toBe('2026-09-08')
    })

    it('starts the list at its date (today by default), never at past days', () => {
      const range = rangeFor({ view: 'list', date: '2026-10-08' }, MX)
      expect(range.dates[0]).toBe('2026-10-08')
      expect(range.dates).toHaveLength(7)
      expect(range.start).toBe('2026-10-08T06:00:00.000Z')
      expect(range.end).toBe('2026-10-15T06:00:00.000Z')
    })

    it('fetches one six-week range per month from the site week start', () => {
      const monday = rangeFor({ view: 'month', date: '2026-10-08' }, MX, 1)
      expect(monday.dates[0]).toBe('2026-09-28')
      expect(monday.dates).toHaveLength(42)
      const sunday = rangeFor({ view: 'month', date: '2026-10-08' }, MX, 0)
      expect(sunday.dates[0]).toBe('2026-09-27')
      expect(
        rangeFor({ view: 'week', date: '2026-10-08' }, MX, 0).dates[0],
      ).toBe('2026-10-04')
    })

    it('reads the first weekday from boot sysdefaults, Monday when unset', () => {
      expect(weekStartsOn({ first_day_of_the_week: 'Sunday' })).toBe(0)
      expect(weekStartsOn({ first_day_of_the_week: 'Saturday' })).toBe(6)
      expect(weekStartsOn({})).toBe(1)
      expect(weekStartsOn(undefined)).toBe(1)
    })

    it('parses event keys whose ids contain colons or occurrence dates', () => {
      expect(parseEventKey('Event:EV-1@2026-10-07')).toEqual({
        source: 'Event',
        id: 'EV-1@2026-10-07',
      })
      expect(parseEventKey('nonsense')).toBeNull()
    })
  })

  describe('reading the calendars of a range', () => {
    const range = { start: '2026-11-09T06:00:00Z', end: '2026-11-16T06:00:00Z' }
    const refused = {
      constraints: [
        { code: 'read_only', message: 'Turnos', severity: 'block' },
      ],
    }

    it('asks once for every calendar where the server batches them', async () => {
      call.mockReset()
      call.mockResolvedValueOnce({
        results: {
          Event: {
            events: [{ id: 'EV-1', source: 'Event' }],
            timeZone: MX,
            resources: [{ id: 'r1' }],
          },
          Turno: refused,
        },
      })
      const out = await querySources(['Event', 'Turno', 'Nope'], range, {
        batch: true,
      })
      expect(call).toHaveBeenCalledTimes(1)
      expect(call).toHaveBeenCalledWith('doco.agenda.api.query_many', {
        sources: ['Event', 'Turno', 'Nope'],
        ...range,
      })
      expect(out.events.map((event) => event.id)).toEqual(['EV-1'])
      expect(out.timeZone).toBe(MX)
      expect(out.resources).toEqual({ Event: [{ id: 'r1' }] })
      // A refused calendar and one the answer lacks are problems of their own, not of the others.
      expect(
        out.problems.map((problem) => [
          problem.source,
          problem.constraint.code,
        ]),
      ).toEqual([
        ['Turno', 'read_only'],
        ['Nope', 'unavailable'],
      ])
    })

    it('asks per calendar without the batch, and for a single one', async () => {
      call.mockReset()
      call.mockImplementation(async (method, args) =>
        args.source === 'Turno' ? refused : { events: [], timeZone: MX },
      )
      const out = await querySources(['Event', 'Turno'], range)
      expect(call).toHaveBeenCalledTimes(2)
      expect(call).toHaveBeenCalledWith('doco.agenda.api.query', {
        source: 'Event',
        ...range,
      })
      expect(out.problems.map((problem) => problem.source)).toEqual(['Turno'])
      call.mockClear()
      await querySources(['Event'], range, { batch: true })
      expect(call).toHaveBeenCalledWith('doco.agenda.api.query', {
        source: 'Event',
        ...range,
      })
    })

    it('reports every calendar unavailable when the batched request itself fails', async () => {
      call.mockReset()
      call.mockRejectedValueOnce(new Error('offline'))
      const out = await querySources(['Event', 'Turno'], range, { batch: true })
      expect(out.events).toEqual([])
      expect(out.problems.map((problem) => problem.constraint.message)).toEqual(
        ['offline', 'offline'],
      )
    })
  })

  describe('business time zone', () => {
    it('converts wall time to the instant of the business zone', () => {
      expect(wallToInstant('2026-10-05', '10:30', MX)).toBe(
        '2026-10-05T16:30:00.000Z',
      )
      expect(instantToWall('2026-10-05T16:30:00.000Z', MX)).toEqual({
        date: '2026-10-05',
        time: '10:30',
      })
    })

    it('handles a DST zone on both sides of the change', () => {
      const zone = 'America/New_York'
      expect(wallToInstant('2026-03-07', '09:00', zone)).toBe(
        '2026-03-07T14:00:00.000Z',
      )
      expect(wallToInstant('2026-03-09', '09:00', zone)).toBe(
        '2026-03-09T13:00:00.000Z',
      )
    })

    it('rejects malformed wall times', () => {
      expect(wallToInstant('2026-10-05', '9:00', MX)).toBeNull()
    })

    it('names the business zone in words, never by its zone id', () => {
      const at = new Date('2026-10-13T12:00:00Z')
      const spanish = zoneName(MX, 'es-MX', at)
      expect(spanish).toMatch(/^hora /)
      expect(spanish).not.toMatch(/America|_|\/|GMT/)
      expect(zoneName(MX, 'en', at)).toMatch(/Central/)
      // the generic name: a zone with daylight saving reads the same all year
      expect(zoneName('America/Tijuana', 'es-MX', at)).toBe(
        zoneName('America/Tijuana', 'es-MX', new Date('2026-01-13T12:00:00Z')),
      )
      expect(zoneName('', 'es-MX')).toBe('')
    })

    it('falls back to the city of the zone when the platform has no name', () => {
      const spy = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => {
        throw new RangeError('no zone names')
      })
      try {
        expect(zoneName(MX, 'es-MX')).toBe('Mexico City')
      } finally {
        spy.mockRestore()
      }
    })
  })

  describe('calendar shaping', () => {
    const event = {
      id: 'EV-1',
      source: 'Event',
      start: '2026-10-05T12:00:00Z',
      end: '2026-10-05T13:30:00Z',
      resourceIds: ['ana@example.test'],
    }

    it('renders every source in one column and keeps the source resource', () => {
      const mapped = toCalendarEvent(event)
      expect(mapped.resourceIds).toEqual(['agenda'])
      expect(mapped.sourceResourceIds).toEqual(['ana@example.test'])
    })

    it('splits all-day events out of the timed grid', () => {
      const { timed, allDay } = splitAllDay([
        event,
        { ...event, id: 'EV-2', allDay: true },
      ])
      expect(timed.map((row) => row.id)).toEqual(['EV-1'])
      expect(allDay.map((row) => row.id)).toEqual(['EV-2'])
    })

    it('widens visible hours to early starts and overnight shifts', () => {
      expect(visibleHours([], MX)).toEqual({ start: 7, end: 21 })
      const early = {
        ...event,
        start: '2026-10-05T11:00:00Z',
        end: '2026-10-05T12:15:00Z',
      }
      expect(visibleHours([early], MX).start).toBe(5)
      const overnight = {
        ...event,
        start: '2026-10-06T03:00:00Z',
        end: '2026-10-06T09:00:00Z',
      }
      expect(visibleHours([overnight], MX).end).toBe(24)
    })

    it('drops keep the duration and land on the slot instant', () => {
      const times = rescheduleTimes(event, '2026-10-07', 4, {
        timeZone: MX,
        slotMinutes: 30,
        startHour: 7,
        endHour: 21,
      })
      // Slot 4 of 7:00 is 9:00 local = 15:00Z; 90 minutes long.
      expect(times).toEqual({
        start: '2026-10-07T15:00:00.000Z',
        end: '2026-10-07T16:30:00.000Z',
      })
      expect(
        rescheduleTimes(event, '2026-10-07', 999, {
          timeZone: MX,
          slotMinutes: 30,
          startHour: 7,
          endHour: 21,
        }),
      ).toBeNull()
    })

    it('a month move keeps the wall time and duration', () => {
      const event = {
        start: '2026-10-07T16:00:00Z',
        end: '2026-10-07T17:30:00Z',
      }
      expect(moveToDateTimes(event, '2026-10-20', MX)).toEqual({
        start: '2026-10-20T16:00:00.000Z',
        end: '2026-10-20T17:30:00.000Z',
      })
      expect(moveToDateTimes(event, '2026-10-07', MX)).toBeNull()
    })
  })

  describe('guards always offer a way forward', () => {
    it('maps every refusal to resolve actions', () => {
      expect(constraintActions({ code: 'stale_version' })).toEqual(['retry'])
      expect(constraintActions({ code: 'recurring_occurrence' })[0]).toBe(
        'move_series',
      )
      expect(constraintActions({ code: 'overlap' })).toEqual([
        'confirm',
        'pick_time',
      ])
      expect(constraintActions({ code: 'organizer_only' })).toEqual([
        'request_change',
      ])
      expect(constraintActions({ code: 'read_only' })).toEqual(['open_turnos'])
      expect(constraintActions({ code: 'something_new' })).toEqual(['retry'])
    })

    it('treats a response as overridable only when every constraint is a warning', () => {
      expect(isWarningOnly([{ severity: 'warn' }, { severity: 'warn' }])).toBe(
        true,
      )
      expect(isWarningOnly([{ severity: 'warn' }, { severity: 'block' }])).toBe(
        false,
      )
      expect(isWarningOnly([])).toBe(false)
    })
  })

  describe('return protocol and record links', () => {
    it('accepts only local app paths', () => {
      expect(safeReturn('/crm/contactos/contact/C-1')).toBe(
        '/crm/contactos/contact/C-1',
      )
      for (const bad of [
        '//evil.invalid/crm/',
        'https://evil.invalid/crm/',
        '/crm/../app/user',
        '/crm/%2e%2e/app',
        '/desk/event',
        '/crm\\x',
        'javascript:alert(1)',
      ])
        expect(safeReturn(bad)).toBe('')
    })

    it('links shell-owned records in the shell, Taller orders in Taller, others to Desk', () => {
      expect(recordLink('Contact', 'Ana P')).toEqual({
        to: '/contactos/contact/Ana%20P',
      })
      expect(recordLink('CRM Deal', 'D-1')).toEqual({ to: '/deals/D-1' })
      expect(recordLink('Repair Order', 'RO-1')).toEqual({
        href: '/taller/orders/RO-1',
      })
      expect(recordLink('Sales Invoice', 'SINV-1')).toEqual({
        href: '/app/sales-invoice/SINV-1',
      })
    })

    it('opens a clinic appointment in Clínica with the way back to this agenda view', () => {
      const { href } = recordLink('Patient Appointment', 'HLC-APP 1')
      expect(href).toBe('/clinica/agenda?appointment=HLC-APP+1&dialog=details')
      const back = withAgendaReturn(
        href,
        '/crm/agenda?view=day&date=2026-10-15',
      )
      const url = new URL(back, 'https://crm.invalid')
      expect(url.pathname).toBe('/clinica/agenda')
      expect(url.searchParams.get('appointment')).toBe('HLC-APP 1')
      expect(url.searchParams.get('return_to')).toBe(
        '/crm/agenda?view=day&date=2026-10-15',
      )
      expect(url.searchParams.get('return_label')).toBe('Agenda')
      // An unsafe way back is dropped, never forwarded.
      expect(withAgendaReturn(href, '//evil.invalid/crm/agenda')).toBe(href)
    })
  })
})

describe('agendaCard', () => {
  beforeAll(() => useStubs('agendaCard'))

  const MZ = { locale: 'es-MX', timeZone: 'America/Mazatlan', hour12: true }

  describe('agenda cards', () => {
    it('says the day period once when both ends share it', () => {
      expect(
        timeSpan('2026-10-28T16:00:00Z', '2026-10-28T16:30:00Z', MZ),
      ).toMatch(/^9:00\s?–\s?9:30\sa\.\s?m\.$/u)
      expect(
        timeSpan('2026-10-28T18:00:00Z', '2026-10-28T20:30:00Z', MZ),
      ).toMatch(/^11:00\sa\.\s?m\.\s?–\s?1:30\sp\.\s?m\.$/u)
    })

    it('keeps an ended event readable: a tint with full ink, not a washed fill', () => {
      const coming = cardPaint({ status: 'Scheduled' }, '#039be5')
      expect(coming.background).toBe('#039be5')
      const past = cardPaint({ status: 'Scheduled' }, '#039be5', { past: true })
      expect(past.background).toContain('color-mix')
      expect(past.color).toBe('var(--ink-gray-8)')
      expect(past.boxShadow).toContain('inset 3px 0 0 #039be5')
      const done = cardPaint({ status: 'Done' }, '#039be5')
      expect(done.color).toBe('var(--ink-gray-8)')
      const cancelled = cardPaint({ status: 'Cancelled' }, '#039be5', {
        ring: '0 0 0 1px red',
      })
      expect(cancelled.boxShadow).toBe('inset 0 0 0 1px #039be5, 0 0 0 1px red')
    })

    it('marks done, citas and calls with a small icon', () => {
      expect(kindIcon({ status: 'Done' })).toBe('lucide-check')
      expect(kindIcon({ kind: 'cita', status: 'Scheduled' })).toBe(
        'lucide-calendar-check',
      )
      expect(kindIcon({ category: 'Call' })).toBe('lucide-phone')
      expect(kindIcon({ category: 'Meeting' })).toBe('')
    })
  })
})

describe('agendaGrid', () => {
  beforeAll(() => useStubs('agendaGrid'))

  const MX = 'America/Mexico_City'

  const ev = (id, start, end, extra = {}) => ({
    id,
    source: 'Event',
    title: id,
    start,
    end,
    ...extra,
  })

  describe('wall time in the business zone', () => {
    it('reads date and minutes and builds instants back, midnight included', () => {
      expect(wallParts('2026-10-07T15:30:00Z', MX)).toEqual({
        date: '2026-10-07',
        minutes: 570,
      })
      expect(wallInstant('2026-10-07', 570, MX)).toBe(
        '2026-10-07T15:30:00.000Z',
      )
      expect(wallInstant('2026-10-07', 1440, MX)).toBe(
        '2026-10-08T06:00:00.000Z',
      )
    })

    it('treats a midnight end as exclusive and long events as bars', () => {
      const allDay = ev('A', '2026-10-07T06:00:00Z', '2026-10-09T06:00:00Z', {
        allDay: true,
      })
      expect(eventDates(allDay, MX)).toMatchObject({
        first: '2026-10-07',
        last: '2026-10-08',
      })
      expect(isBar(allDay)).toBe(true)
      expect(
        isBar(ev('B', '2026-10-07T15:00:00Z', '2026-10-07T16:00:00Z')),
      ).toBe(false)
      expect(
        isBar(ev('C', '2026-10-07T15:00:00Z', '2026-10-08T16:00:00Z')),
      ).toBe(true)
    })
  })

  describe('time grid layout', () => {
    const dates = ['2026-10-07', '2026-10-08']

    it('splits an overnight event into one segment per day', () => {
      const night = ev('N', '2026-10-08T03:00:00Z', '2026-10-08T08:00:00Z') // 21:00 → 02:00
      const segments = daySegments([night], dates, MX)
      expect(segments['2026-10-07']).toMatchObject([
        { start: 1260, end: 1440, after: true },
      ])
      expect(segments['2026-10-08']).toMatchObject([
        { start: 0, end: 120, before: true },
      ])
    })

    it('shares the width between events that start together', () => {
      const rows = layoutDay([
        { event: ev('A', '', ''), start: 540, end: 660 },
        { event: ev('B', '', ''), start: 550, end: 600 },
        { event: ev('C', '', ''), start: 610, end: 640 },
        { event: ev('D', '', ''), start: 700, end: 760 },
      ])
      const by = Object.fromEntries(rows.map((row) => [row.event.id, row]))
      expect(by.A).toMatchObject({ col: 0, cols: 2, span: 1, depth: 0 })
      expect(by.B).toMatchObject({ col: 1, cols: 2, depth: 0 })
      // C starts long after A: it stacks on top of A, one step in, full width.
      expect(by.C).toMatchObject({ col: 0, cols: 1, span: 1, depth: 1 })
      expect(by.D).toMatchObject({ col: 0, cols: 1, span: 1, depth: 0 })
    })

    it('stacks a later event over the one still on instead of a sliver', () => {
      // 10:00 visit, 10:30 appointment and delivery, 11:00 call: three, not four, slivers.
      const rows = layoutDay([
        { event: ev('Visit', '', ''), start: 600, end: 660 },
        { event: ev('Cita', '', ''), start: 630, end: 690 },
        { event: ev('Entrega', '', ''), start: 630, end: 660 },
        { event: ev('Call', '', ''), start: 665, end: 680 },
      ])
      const by = Object.fromEntries(rows.map((row) => [row.event.id, row]))
      expect(by.Visit).toMatchObject({ depth: 0, cols: 1 })
      expect(by.Cita).toMatchObject({ depth: 1, cols: 2, col: 0 })
      expect(by.Entrega).toMatchObject({ depth: 1, cols: 2, col: 1 })
      // Visit ended at 11:00; the call stacks over the 10:30 pair only.
      expect(by.Call).toMatchObject({ depth: 2, cols: 1 })
    })

    it('packs multi-day bars into the first free lane', () => {
      const week = [
        '2026-10-05',
        '2026-10-06',
        '2026-10-07',
        '2026-10-08',
        '2026-10-09',
        '2026-10-10',
        '2026-10-11',
      ]
      const day = (d) => `2026-10-${d}T06:00:00Z`
      const { bars, lanes } = packBars(
        [
          ev('Long', day('04'), day('08'), { allDay: true }),
          ev('Short', day('07'), day('08'), { allDay: true }),
          ev('Late', day('09'), day('10'), { allDay: true }),
          {
            id: 'T',
            source: 'tasks',
            kind: 'task',
            date: '2026-10-06',
            title: 'Task',
          },
        ],
        week,
        MX,
      )
      const by = Object.fromEntries(bars.map((bar) => [bar.event.id, bar]))
      expect(by.Long).toMatchObject({ from: 0, to: 2, before: true, lane: 0 })
      expect(by.Late).toMatchObject({ from: 4, to: 4, lane: 0 })
      expect(by.Short.lane).toBe(1)
      expect(by.T.lane).toBe(1)
      expect(lanes).toBe(2)
    })

    it('snaps to quarter hours inside the day', () => {
      expect(snap(52)).toBe(45)
      expect(snap(-20)).toBe(0)
      expect(snap(1500)).toBe(1440)
      expect(durationText(90)).toBe('1 h 30 min')
      expect(durationText(45)).toBe('45 min')
    })
  })

  describe('a week with its weekend hidden', () => {
    const day = (d) => `2026-10-${d}T06:00:00Z`
    const task = (id, date, extra = {}) => ({
      id,
      source: 'tasks',
      kind: 'task',
      date,
      title: id,
      ...extra,
    })
    const pack = (dates, events, options) =>
      Object.fromEntries(
        packBars(events, dates, MX, options).bars.map((bar) => [
          bar.event.id,
          bar,
        ]),
      )

    it('spans the days that show, wherever the weekend falls in the row', () => {
      // A week that starts on Wednesday: Saturday 10 and Sunday 11 are hidden.
      const dates = [
        '2026-10-07',
        '2026-10-08',
        '2026-10-09',
        '2026-10-12',
        '2026-10-13',
      ]
      const by = pack(dates, [
        ev('Over', day('09'), day('13'), { allDay: true }),
        ev('Weekend', day('10'), day('12'), { allDay: true }),
        ev('From', day('10'), day('14'), { allDay: true }),
        task('Saturday', '2026-10-10'),
        task('Monday', '2026-10-12'),
      ])
      expect(by.Over).toMatchObject({
        from: 2,
        to: 3,
        before: false,
        after: false,
      })
      expect(by.From).toMatchObject({ from: 3, to: 4, before: true })
      expect(by.Monday).toMatchObject({ from: 3, to: 3 })
      expect(Object.keys(by).sort()).toEqual(['From', 'Monday', 'Over'])
    })

    it('the month draws bars first, then the timed ones by hour, pendientes among them', () => {
      const at = (hour) => `2026-10-07T${hour}:00:00Z`
      const events = [
        ev('Late', at('22'), at('23')),
        task('Untimed', '2026-10-07', { start: at('06') }),
        task('Timed', '2026-10-07', { timed: true, start: at('16') }),
        ev('Early', at('15'), at('16')),
        ev('Whole', day('07'), day('08'), { allDay: true }),
      ]
      const by = pack(['2026-10-07'], events, { onlyBars: false })
      expect(
        Object.values(by)
          .sort((a, b) => a.lane - b.lane)
          .map((row) => [row.event.id, row.bar]),
      ).toEqual([
        ['Whole', true],
        ['Untimed', true],
        ['Early', false],
        ['Timed', false],
        ['Late', false],
      ])
    })
  })

  describe('month and selections', () => {
    it('draws only the weeks that hold the month, from the chosen week start', () => {
      const weeks = monthWeeks('2026-10-14', 1)
      expect(weeks[0][0]).toBe('2026-09-28')
      expect(weeks.at(-1).at(-1)).toBe('2026-11-01')
      expect(weeks).toHaveLength(5)
      expect(monthWeeks('2026-10-14', 0)[0][0]).toBe('2026-09-27')
    })

    it('selects every day between two dragged days in either direction', () => {
      expect(dayRange('2026-10-09', '2026-10-07')).toEqual([
        '2026-10-07',
        '2026-10-08',
        '2026-10-09',
      ])
    })

    it('places a card right of its anchor, else left, always on screen', () => {
      const viewport = { width: 1200, height: 800 }
      const size = { width: 400, height: 300 }
      expect(
        placeCard(
          { left: 100, right: 300, top: 100, width: 200 },
          size,
          viewport,
        ),
      ).toEqual({ left: 312, top: 100 })
      expect(
        placeCard(
          { left: 900, right: 1100, top: 700, width: 200 },
          size,
          viewport,
        ),
      ).toEqual({ left: 488, top: 492 })
      expect(placeCard(null, size, viewport).left).toBe(400)
    })
  })

  describe('colors and calendars', () => {
    it('normalizes colors and picks a readable text color', () => {
      expect(normalizeHex('#ABC')).toBe('#aabbcc')
      expect(normalizeHex('red')).toBe('')
      expect(textOn('#f6bf26')).toBe('#1f1f1f')
      expect(textOn('#3f51b5')).toBe('#ffffff')
    })

    it('an event color beats its type color, which beats its calendar', () => {
      expect(eventColor({ color: '#d50000' }, '#039be5')).toBe('#d50000')
      expect(eventColor({ appointmentTypeColor: '#33b679' }, '#039be5')).toBe(
        '#33b679',
      )
      expect(eventColor({}, '#8e24aa')).toBe('#8e24aa')
      expect(defaultCalendarColor('Turno')).toBe('#616161')
    })

    it('maps events to calendars and calendars to the sources to load', () => {
      expect(calendarKey({ source: 'Event', kind: 'cita' })).toBe('Event:cita')
      expect(calendarKey({ source: 'Turno' })).toBe('Turno')
      expect(calendarKey({ kind: 'task', source: 'tasks' })).toBe('tasks')
      expect(
        sourcesFor(
          ['Event:cita', 'tasks', 'Turno', 'Nope'],
          ['Event', 'Turno'],
        ),
      ).toEqual(['Event', 'Turno'])
    })

    it('turns a pendiente into an all-day calendar task', () => {
      const task = taskToEvent(
        {
          doctype: 'CRM Task',
          name: 12,
          date: '2026-10-07',
          description: 'Call',
          status: 'Open',
          modified: 'x',
        },
        MX,
      )
      expect(task).toMatchObject({
        id: 'CRM Task:12',
        kind: 'task',
        allDay: true,
        status: 'Scheduled',
        draggable: true,
      })
      expect(task.start).toBe('2026-10-07T06:00:00.000Z')
    })

    it('keeps only valid preferences from storage', () => {
      const prefs = cleanPrefs({
        view: 'year',
        density: 'spacious',
        colors: { Event: '#ABC', bad: 'nope' },
        hidden: ['Turno', 3],
        weekStart: 9,
      })
      expect(prefs.view).toBe(DEFAULT_PREFS.view)
      expect(prefs.density).toBe('spacious')
      expect(prefs.colors).toEqual({ Event: '#aabbcc' })
      expect(prefs.hidden).toEqual(['Turno'])
      expect(prefs.weekStart).toBeNull()
      expect(cleanPrefs(null).hidden).toContain('Turno')
    })
  })

  describe('the kept ranges', () => {
    const week = (day) => ({
      start: `2026-10-${day}T06:00:00Z`,
      end: new Date(
        Date.parse(`2026-10-${day}T06:00:00Z`) + 7 * 86400000,
      ).toISOString(),
    })
    const [one, two] = [week('05'), week('12')]
    const keep = (cache, source, range, value = [source]) =>
      cache.begin(source, range, { heard: true })(value)
    const on = (day, hours = 1) => {
      const start = Date.parse(`2026-10-${day}T16:00:00Z`)
      return { start, end: start + hours * 3600000 }
    }

    it('keeps the newest reads and lets the oldest go', () => {
      const cache = createRangeCache(2)
      for (const day of ['05', '12', '19'])
        keep(cache, 'Event', week(day), [day])
      expect(cache.get('Event', one)).toBeUndefined()
      expect(cache.get('Event', week('19')).value).toEqual(['19'])
    })

    it('a change by someone else leaves the weeks to paint and marks that calendar alone', () => {
      const cache = createRangeCache()
      for (const source of ['Event', TASKS])
        for (const range of [one, two]) keep(cache, source, range)
      cache.stale('Event')
      expect(cache.get('Event', one)).toMatchObject({
        value: ['Event'],
        stale: true,
      })
      expect(cache.get('Event', two).stale).toBe(true)
      expect(cache.get(TASKS, one).stale).toBe(false)
      cache.stale()
      expect(cache.get(TASKS, two).stale).toBe(true)
    })

    it('a change with its days takes only the weeks that hold them', () => {
      const cache = createRangeCache()
      for (const source of ['Event', TASKS])
        for (const range of [one, two]) keep(cache, source, range)
      cache.forget('Event', [on('07')])
      expect(cache.get('Event', one)).toBeUndefined()
      expect(cache.get('Event', two)).toBeDefined()
      expect(cache.get(TASKS, one)).toBeDefined()
      // Sunday night to Monday: both weeks held it.
      keep(cache, 'Event', one)
      cache.forget('Event', [on('11', 24)])
      expect(cache.get('Event', one)).toBeUndefined()
      expect(cache.get('Event', two)).toBeUndefined()
    })

    it('a change while a read is on its way counts for that read', () => {
      const cache = createRangeCache()
      const answers = cache.begin('Event', one, { heard: true })
      expect(cache.has('Event', one)).toBe(true)
      cache.stale('Event')
      answers(['before the change'])
      expect(cache.get('Event', one).stale).toBe(true)
      const late = cache.begin('Event', one, { heard: true })
      cache.forget('Event', [on('07')])
      late(['before the move'])
      expect(cache.get('Event', one)).toBeUndefined()
    })

    it('a read that failed keeps nothing', () => {
      const cache = createRangeCache()
      keep(cache, 'Event', one)
      cache.begin('Event', one)(null)
      expect(cache.has('Event', one)).toBe(false)
    })

    it('knows the weeks a write reaches: both ends of a move, every week of a series', () => {
      const cache = createRangeCache()
      const start = '2026-10-07T16:00:00Z'
      const end = '2026-10-07T17:00:00Z'
      const touched = (event) => {
        for (const range of [one, two]) keep(cache, 'Event', range)
        cache.forget('Event', [touchedSpan(event)])
        return [one, two].map((range) => !cache.get('Event', range))
      }
      expect(touched({ start, end })).toEqual([true, false])
      expect(touched({ start })).toEqual([true, false])
      expect(touched({ start, end, repeat: { on: '' } })).toEqual([true, false])
      expect(touched({ start, end, seriesId: 'EV-1' })).toEqual([true, true])
      expect(touched({ start, end, repeat: 'weekly' })).toEqual([true, true])
    })

    it('a kept week is fresh only when a change would have been heard and none was', () => {
      const now = 1_000_000
      const entry = { at: now - 5000, heard: true, stale: false }
      const fresh = (patch = {}, where = {}) =>
        isFresh(
          { ...entry, ...patch },
          { source: 'Event', listening: true, now, ...where },
        )
      expect(fresh()).toBe(true)
      expect(fresh({}, { source: TASKS })).toBe(true)
      expect(fresh({}, { source: 'Taller' })).toBe(true)
      // Nothing kept, someone changed it, or read before the page was listening.
      expect(isFresh(undefined, { source: 'Event', listening: true })).toBe(
        false,
      )
      expect(fresh({ stale: true })).toBe(false)
      expect(fresh({ heard: false })).toBe(false)
      // Nobody is listening now, or the read is a minute old.
      expect(fresh({}, { listening: false })).toBe(false)
      expect(fresh({ at: now - WARM_MS + 1 })).toBe(true)
      expect(fresh({ at: now - WARM_MS })).toBe(false)
      // Calendars whose changes are not all announced are read each time.
      for (const source of [
        'Turno',
        'Ausencias',
        'Patient Appointment',
        'Personal',
        'Redes',
      ])
        expect(fresh({}, { source })).toBe(false)
    })
  })

  describe('the pendientes of a range', () => {
    const range = {
      start: '2026-10-05T06:00:00Z',
      end: '2026-10-12T06:00:00Z',
      startDate: '2026-10-05',
      endDate: '2026-10-12',
    }
    const due = (name, extra = {}) => ({
      doctype: 'ToDo',
      name,
      date: '2026-10-07',
      status: 'Open',
      ...extra,
    })
    const names = (events) => events.map((event) => event.task.name)

    it('asks once for the open and the done ones', async () => {
      call.mockReset().mockResolvedValue({
        rows: [due('A'), due('B', { status: 'Closed' })],
        has_more: false,
      })
      const events = await queryTasks(range, 'America/Mexico_City')
      expect(call.mock.calls).toEqual([
        [
          'doco.pendientes.api.queue',
          {
            segment: 'range',
            date_from: '2026-10-05',
            date_to: '2026-10-11',
            page_length: 100,
            start: 0,
          },
        ],
      ])
      expect(events.map((event) => event.status)).toEqual(['Scheduled', 'Done'])
    })

    it('goes on past a page of a hundred', async () => {
      const first = Array.from({ length: 100 }, (_, n) => due(`P${n}`))
      call
        .mockReset()
        .mockResolvedValueOnce({ rows: first, has_more: true })
        .mockResolvedValueOnce({ rows: [due('LAST')], has_more: false })
      const events = await queryTasks(range, 'America/Mexico_City')
      expect(call.mock.calls[1][1].start).toBe(100)
      expect(names(events)).toHaveLength(101)
    })

    it('keeps the open ones when a done one cannot be read', async () => {
      call
        .mockReset()
        .mockImplementation((method, args) =>
          args.segment === 'range'
            ? Promise.reject(new Error('CRM Deal not found'))
            : Promise.resolve({ sections: { today: { rows: [due('A')] } } }),
        )
      expect(names(await queryTasks(range, 'America/Mexico_City'))).toEqual([
        'A',
      ])
    })
  })

  describe('phone swipe paging', () => {
    it('commits a long or quick horizontal swipe, springs back a short one', async () => {
      const { swipeOutcome, swipeAxis } = await import(
        '@/components/agenda/agendaSwipe'
      )
      expect(swipeOutcome(-120, 400, 390)).toBe(1)
      expect(swipeOutcome(120, 400, 390)).toBe(-1)
      expect(swipeOutcome(-50, 400, 390)).toBe(0)
      expect(swipeOutcome(-50, 60, 390)).toBe(1)
      expect(swipeAxis(4, 3)).toBe('')
      expect(swipeAxis(30, 5)).toBe('x')
      expect(swipeAxis(12, 30)).toBe('y')
    })

    it('keys a doctor or technician calendar by source and person', async () => {
      const { calendarKey, splitCalendarKey, sourcesFor } = await import(
        '@/composables/useAgenda'
      )
      expect(
        calendarKey({ source: 'Patient Appointment', resourceIds: ['DR-1'] }),
      ).toBe('Patient Appointment/DR-1')
      expect(
        calendarKey({ source: 'Taller', resourceIds: ['beto@example.test'] }),
      ).toBe('Taller/beto@example.test')
      expect(splitCalendarKey('Taller/beto@example.test')).toEqual({
        source: 'Taller',
        resource: 'beto@example.test',
      })
      expect(splitCalendarKey('Event:cita').resource).toBeNull()
      expect(
        sourcesFor(
          ['Patient Appointment/DR-1', 'Taller/x', 'Event'],
          ['Event', 'Patient Appointment', 'Taller'],
        ),
      ).toEqual(['Patient Appointment', 'Taller', 'Event'])
    })
  })
})

// Phone all-day lanes: task bars were 20 px tall at 390 px. With `compact` they
// are 44 px tap targets in 46 px lanes; desktop keeps its 24 px lanes.
describe('agendaTimeGridCompact', () => {
  beforeAll(() => useStubs('agendaTimeGridCompact'))

  const MX = 'America/Mexico_City'

  const task = (id, date) => ({
    id,
    source: 'ToDo',
    kind: 'task',
    title: `Tarea ${id}`,
    date,
    start: `${date}T06:00:00.000Z`,
    end: `${date}T06:00:00.000Z`,
    allDay: true,
    status: 'Scheduled',
    draggable: true,
  })

  let app, root

  function mount(props) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(AgendaTimeGrid, props) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  describe('AgendaTimeGrid all-day lanes', () => {
    for (const [compact, lane] of [
      [true, 46],
      [false, 24],
    ]) {
      it(`stacks two tasks in ${lane} px lanes when compact is ${compact}`, async () => {
        mount({
          dates: ['2026-10-13', '2026-10-14'],
          events: [task('A', '2026-10-13'), task('B', '2026-10-13')],
          colorOf: () => '#039be5',
          timeZone: MX,
          today: '2026-10-13',
          compact,
        })
        await nextTick()
        expect(
          root.querySelector('.ag-tg').classList.contains('is-compact'),
        ).toBe(compact)
        expect(root.querySelector('.ag-tg__alldayarea').style.height).toBe(
          `${2 * lane + 6}px`,
        )
        const tops = [...root.querySelectorAll('.ag-bar')].map(
          (bar) => bar.style.top,
        )
        expect(tops).toEqual(['2px', `${lane + 2}px`])
      })
    }
  })
})

// The «Nueva cita» gate: one action per setup problem, and who can fix it otherwise.
describe('agendaCitaGate', () => {
  beforeAll(() => useStubs('agendaCitaGate'))

  const SERVICES = {
    code: 'services',
    message: 'Publish at least one service.',
    section: 'services',
    can_fix: true,
  }

  const flush = () => new Promise((done) => setTimeout(done, 0))

  let app

  let root

  function mount(component, props) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp(component, props)
    app.config.globalProperties.__ = globalThis.__
    return app.mount(root)
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
    call2.mockReset()
  })

  const buttons = () =>
    [...root.querySelectorAll('button')].map((b) => b.textContent.trim())

  describe('the «Nueva cita» gate', () => {
    it('offers one button per problem the user can fix, opening its section', async () => {
      call2.mockResolvedValue({ problems: [SERVICES], fixers: [], days: [] })
      const opened = []
      mount(AgendaCitaForm, {
        timeZone: 'America/Mexico_City',
        onOpenSettings: (section) => opened.push(section),
      })
      await flush()
      await nextTick()
      expect(root.textContent).toContain('Publish at least one service.')
      expect(buttons()).toEqual(['Publish services'])
      root.querySelector('button').click()
      expect(opened).toEqual(['services'])
    })

    it('names who can fix it and offers the setup request to everyone else', async () => {
      call2.mockResolvedValue({
        problems: [{ ...SERVICES, can_fix: false }],
        fixers: ['Marco Dueño'],
        days: [],
      })
      mount(AgendaCitaForm, { timeZone: 'America/Mexico_City' })
      await flush()
      await nextTick()
      expect(root.textContent).toContain('Marco Dueño can set this up.')
      expect(buttons()).toEqual(['Ask for it to be set up'])
    })

    it('keeps «Try again» only for a problem nothing in the shell fixes', async () => {
      call2.mockResolvedValue({
        problems: [
          {
            code: 'not_installed',
            message: 'Being set up.',
            section: null,
            can_fix: false,
          },
        ],
        fixers: [],
        days: [],
      })
      mount(AgendaCitaForm, { timeZone: 'America/Mexico_City' })
      await flush()
      await nextTick()
      expect(buttons()).toEqual(['Try again'])
    })

    it('asks to choose a service once services are published', async () => {
      call2.mockResolvedValue({
        problems: [],
        fixers: [],
        services: [{ id: 'SVC-1', label: 'Corte' }],
        days: [],
      })
      mount(AgendaCitaForm, { timeZone: 'America/Mexico_City' })
      await flush()
      await nextTick()
      const options = [...root.querySelectorAll('select option')].map((o) =>
        o.textContent.trim(),
      )
      expect(options).toEqual(['Choose a service', 'Corte'])
      expect(root.textContent).not.toContain('No service yet')
    })
    it('shows a failed load with a way to retry', async () => {
      call2.mockRejectedValue(new Error('offline'))
      mount(AgendaCitaForm, { timeZone: 'America/Mexico_City' })
      await flush()
      await nextTick()
      expect(root.textContent).toContain('offline')
      expect(buttons()).toEqual(['Try again'])
    })
  })
})

// The cita block of the Agenda panel: one primary action per state, the Taller hand-off,
// and «Reagendar por WhatsApp» after a no-show.
describe('agendaCitaPanel', () => {
  beforeAll(() => useStubs('agendaCitaPanel'))

  const TZ = 'America/Mexico_City'

  const CITA = {
    name: 'APMT-Ana-0001',
    folio: 'C-ABC123',
    version: 'v1',
    service: 'Cambio de pantalla',
    customer: 'Ana Pérez',
    state: 'scheduled',
    phone: '+52 668 123 4567',
    notes: 'No enciende',
    party: { doctype: 'Contact', name: 'CON-ANA' },
    actions: [
      { id: 'receive', label: 'Receive device' },
      { id: 'arrived', label: 'Arrived' },
      { id: 'no_show', label: 'Did not come' },
      { id: 'cancel', label: 'Cancel appointment' },
    ],
    whatsapp: { mode: 'manual', url: 'https://wa.me/526681234567?text=hola' },
  }

  let app

  let root

  function mountPanel(cita, events = []) {
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp(AgendaCitaPanel, {
      cita,
      timeZone: TZ,
      returnTo: '/crm/agenda?view=day',
      onAction: (id) => events.push(['action', id]),
      onMove: (slot) => events.push(['move', slot]),
    })
    app.config.globalProperties.__ = window.__
    app.mount(root)
    return events
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  const buttons = () =>
    [...root.querySelectorAll('button')].map((b) => b.textContent.trim())

  describe('Agenda cita panel', () => {
    it('makes «Recibir equipo» the one primary action when Taller can receive it', () => {
      mountPanel(CITA)
      const receive = [...root.querySelectorAll('a')].find((a) =>
        a.textContent.includes('Receive device'),
      )
      expect(new URL(receive.href).pathname).toBe('/taller/intake')
      expect(new URL(receive.href).searchParams.get('cita')).toBe(
        'APMT-Ana-0001',
      )
      const arrived = [...root.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Arrived'),
      )
      expect(arrived.dataset.variant).toBe('subtle')
    })

    it('makes «Llegó» primary without Taller', () => {
      mountPanel({
        ...CITA,
        actions: CITA.actions.filter((a) => a.id !== 'receive'),
      })
      const arrived = [...root.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Arrived'),
      )
      expect(arrived.dataset.variant).toBe('solid')
    })

    it('asks before cancelling', async () => {
      const events = mountPanel(CITA)
      ;[...root.querySelectorAll('button')]
        .find((b) => b.textContent === 'Cancel appointment')
        .click()
      await nextTick()
      expect(events).toEqual([])
      const confirm = [
        ...root.querySelectorAll('[role=alertdialog] button'),
      ].find((b) => b.textContent === 'Cancel appointment')
      confirm.click()
      expect(events).toEqual([['action', 'cancel']])
    })

    it('offers free times and moves to the chosen one', async () => {
      const events = mountPanel(CITA)
      ;[...root.querySelectorAll('button')]
        .find((b) => b.textContent === 'Reschedule')
        .click()
      await new Promise((r) => setTimeout(r))
      await nextTick()
      const slot = [...root.querySelectorAll('button')].find((b) =>
        /\d:\d\d/.test(b.textContent),
      )
      slot.click()
      expect(events[0][0]).toBe('move')
      expect(events[0][1].start).toBe('2026-10-09T16:00:00Z')
    })

    it('after a no-show offers rebooking on WhatsApp and no actions', () => {
      mountPanel({ ...CITA, state: 'missed', outcome: 'No vino', actions: [] })
      const link = [...root.querySelectorAll('a')].find((a) =>
        a.textContent.includes('Rebook on WhatsApp'),
      )
      expect(link.href).toContain('https://wa.me/')
      expect(buttons()).not.toContain('Arrived')
    })

    it('tells a reader without rights who to ask', () => {
      mountPanel({ ...CITA, actions: [] })
      expect(root.textContent).toContain(
        'Ask your manager for access to change appointments.',
      )
    })
  })
})

// The settings sheet opens at the fieldset that fixes a problem and publishes services.
describe('agendaCitasSettings', () => {
  beforeAll(() => useStubs('agendaCitasSettings'))

  const SERVICES = {
    code: 'services',
    message: 'Publish at least one service.',
    section: 'services',
    can_fix: true,
  }

  const flush = () => new Promise((done) => setTimeout(done, 0))

  let app

  let root

  function mount(component, props) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp(component, props)
    app.config.globalProperties.__ = globalThis.__
    return app.mount(root)
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
    call3.mockReset()
  })

  describe('the settings sheet', () => {
    const settings = {
      version: 'v1',
      durationMinutes: 30,
      daysAhead: 14,
      holidayList: '',
      suggestedHolidayList: '',
      holidayLists: [],
      hours: [{ day: 'Monday', from: '09:00', to: '18:00' }],
      agents: [],
      users: [],
      autoMessages: false,
      profiles: [{ name: 'docomexico', label: 'docomexico', on: true }],
      problems: [SERVICES],
      fixers: [],
      channel: { mode: 'manual', reason: '', templates: {} },
      flow: { account: '', flow: '', status: '', ready: false },
      bookingUrl: '',
    }
    const services = {
      profile: { name: 'docomexico', label: 'docomexico', on: true },
      group: '',
      groups: [{ name: 'Servicios', label: 'Servicios' }],
      items: [],
      can_fix: true,
    }

    it('opens at the «Services» fieldset and lists the group and its switches', async () => {
      call3.mockImplementation((method, args) => {
        if (method.endsWith('.settings_get')) return Promise.resolve(settings)
        if (method.endsWith('.services_get'))
          return Promise.resolve(
            args?.group
              ? {
                  ...services,
                  group: args.group,
                  items: [
                    { id: 'SVC-1', label: 'Pantalla', published: false },
                    { id: 'SVC-2', label: 'Batería', published: true },
                  ],
                }
              : services,
          )
        return Promise.resolve({})
      })
      const scrolled = []
      Element.prototype.scrollIntoView = function () {
        scrolled.push(this.getAttribute('data-section'))
      }
      mount(AgendaCitasSettings, { section: 'services' })
      await flush()
      await nextTick()
      await flush()
      expect(scrolled).toEqual(['services'])
      const fieldset = root.querySelector('[data-section~="services"]')
      expect(fieldset.textContent).toContain('Your online shop: docomexico')
      const select = fieldset.querySelector('select')
      select.value = 'Servicios'
      select.dispatchEvent(new Event('change'))
      await flush()
      await nextTick()
      const labels = [...fieldset.querySelectorAll('label')].map((l) =>
        l.textContent.trim(),
      )
      expect(labels).toEqual(expect.arrayContaining(['Pantalla', 'Batería']))
      expect(
        [...fieldset.querySelectorAll('input[type=checkbox]')].map(
          (box) => box.checked,
        ),
      ).toEqual([false, true])
    })
  })
})

describe('citas', () => {
  beforeAll(() => useStubs('citas'))

  const events = [
    { source: 'Event', id: 'EV-1', kind: 'event' },
    { source: 'Event', id: 'EV-2', kind: 'cita' },
    { source: 'Turno', id: 'T-1', kind: 'shift' },
  ]

  describe('the «Citas» calendar', () => {
    it('asks the Event source once, whichever of the two is on', () => {
      expect(querySourceKeys([CITAS_CALENDAR])).toEqual(['Event'])
      expect(querySourceKeys(['Event', CITAS_CALENDAR, 'Turno'])).toEqual([
        'Event',
        'Turno',
      ])
    })

    it('shows only citas when it is the only Event calendar on', () => {
      expect(visibleFor(events, [CITAS_CALENDAR]).map((e) => e.id)).toEqual([
        'EV-2',
      ])
      expect(visibleFor(events, ['Event']).map((e) => e.id)).toEqual([
        'EV-1',
        'EV-2',
      ])
      expect(
        visibleFor(events, ['Turno', CITAS_CALENDAR]).map((e) => e.id),
      ).toEqual(['EV-2', 'T-1'])
    })
  })

  describe('«Recibir equipo» hand-off', () => {
    it('opens Taller Intake with the cita and a safe way back', () => {
      const url = receiveUrl(
        { name: 'APMT-Ana-0001' },
        '/crm/agenda?view=day&event=Event:EV-2',
      )
      const parsed = new URL(url, 'https://shop.example')
      expect(parsed.pathname).toBe('/taller/intake')
      expect(parsed.searchParams.get('cita')).toBe('APMT-Ana-0001')
      expect(parsed.searchParams.get('return_to')).toBe(
        '/crm/agenda?view=day&event=Event:EV-2',
      )
      expect(parsed.searchParams.has('return')).toBe(false)
    })

    it('never returns to a foreign address', () => {
      const url = receiveUrl({ name: 'A' }, 'https://evil.example/x')
      expect(
        new URL(url, 'https://shop.example').searchParams.get('return_to'),
      ).toBe('/crm/agenda?view=list&cal=citas')
    })

    it('reads Taller’s return marker', () => {
      expect(doneCita({ done: 'Appointment:APMT-1' })).toBe('APMT-1')
      expect(doneCita({ done: 'Event:EV-1' })).toBe('')
      expect(doneCita({})).toBe('')
    })
  })

  describe('cita actions', () => {
    it('send the version the panel showed', async () => {
      await citaAction(
        { name: 'APMT-1', version: '2026-10-08 10:00:00' },
        'no_show',
      )
      expect(call).toHaveBeenCalledWith('doco.citas.api.no_show', {
        name: 'APMT-1',
        version: '2026-10-08 10:00:00',
      })
    })

    it('refuse an unknown action', () => {
      expect(() => citaAction({ name: 'A', version: 'v' }, 'delete')).toThrow()
    })

    it('offer another time when the slot was just taken', () => {
      expect(constraintActions({ code: 'slot_taken' })).toEqual(['pick_time'])
      expect(constraintActions({ code: 'native' })).toEqual(['pick_time'])
      expect(constraintActions({ code: 'closed' })).toEqual(['refresh'])
    })
  })

  describe('setup problems', () => {
    it('map every fixable code to a button and the fieldset that fixes it', () => {
      expect(Object.keys(SETUP_SECTIONS)).toEqual([
        'hours',
        'rest_days',
        'scheduling',
        'services',
      ])
      expect(SETUP_SECTIONS.services).toEqual({
        label: 'Publish services',
        section: 'services',
      })
      for (const row of Object.values(SETUP_SECTIONS))
        expect(row.label && row.section).toBeTruthy()
      expect(SETUP_SECTIONS.not_installed).toBeUndefined()
    })

    it('offer «set up» for a fixable refusal and only a retry when nothing fixes it', () => {
      for (const code of Object.keys(SETUP_SECTIONS))
        expect(constraintActions({ code })).toEqual(['set_up'])
      expect(constraintActions({ code: 'not_installed' })).toEqual(['retry'])
    })
  })

  describe('helpers', () => {
    it('lists the free times of one day', () => {
      const days = [{ date: '2026-10-09', slots: [{ start: 'a', end: 'b' }] }]
      expect(slotsOn(days, '2026-10-09')).toHaveLength(1)
      expect(slotsOn(days, '2026-10-10')).toEqual([])
    })

    it('dials the number as written', () => {
      expect(telHref('+52 668 123 4567')).toBe('tel:+526681234567')
      expect(telHref('')).toBe('')
    })

    it('accepts only hours that open before they close', () => {
      expect(validHours([{ day: 'Monday', from: '09:00', to: '18:00' }])).toBe(
        true,
      )
      expect(validHours([{ day: 'Monday', from: '18:00', to: '09:00' }])).toBe(
        false,
      )
      expect(validHours([{ day: 'Lunes', from: '09:00', to: '18:00' }])).toBe(
        false,
      )
      expect(validHours([])).toBe(false)
    })
  })
})
