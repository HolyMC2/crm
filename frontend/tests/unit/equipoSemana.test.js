import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import SemanaPersona from '@/components/equipo/SemanaPersona.vue'
import {
  dayFacts,
  nowWords,
  openingDay,
  span,
  stretches,
  weekAxis,
} from '@/components/equipo/semana'

// Equipo › persona, the week: the shift planned each day against the hours
// clocked, on one axis, with the picked day in words.
const TODAY = '2026-12-22'
const day = (date, over = {}) => ({
  date,
  status: 'trabaja',
  shift_type: 'Completo',
  holiday: null,
  plan: [540, 1080],
  work: [],
  hours: 0,
  late: 0,
  missing: false,
  ...over,
})
const week = (over = {}) => ({
  employee: 'HR-EMP-1',
  period: {
    kind: 'week',
    start: '2026-12-21',
    end: '2026-12-27',
    previous: '2026-12-14',
    next: '2026-12-28',
  },
  today: TODAY,
  minute: 840,
  days: [
    day('2026-12-21', { work: [[545, 1085]], hours: 9 }),
    day(TODAY, { work: [[560, null]], late: 20 }),
    day('2026-12-23', { status: 'sin_confirmar', plan: null }),
    day('2026-12-24', { status: 'descansa', plan: null }),
  ],
  now: { status: 'dentro', since: 560, until: 1080 },
  hours: { worked: 9, planned: 18, late: 1 },
  pay: null,
  ...over,
})

describe('the week on its axis', () => {
  it('spans whole hours around every plan and mark', () => {
    expect(weekAxis(week().days, 840)).toEqual({ from: 540, to: 1140 })
    expect(weekAxis([], 0)).toEqual({ from: 540, to: 1080 })
  })

  it('places a stretch by percent and never draws it out of the column', () => {
    const axis = { from: 540, to: 1080 }
    expect(span([540, 810], axis)).toEqual({ top: '0%', height: '50%' })
    expect(span([400, 420], axis)).toEqual({ top: '0%', height: '2%' })
  })

  it('an open stretch runs to now; one that lacks its salida stays at its entrada', () => {
    const w = week()
    expect(stretches(w.days[1], w)).toEqual([
      { from: 560, to: 840, open: true, live: true },
    ])
    expect(
      stretches(day('2026-12-21', { work: [[545, null]], missing: true }), w),
    ).toEqual([{ from: 545, to: 545, open: true, live: false }])
  })
})

describe('the week in words', () => {
  it('says where they are', () => {
    expect(nowWords({ status: 'dentro', since: 560, until: 1080 })).toMatch(
      /^In since .*9:20.*until .*6:00/,
    )
    expect(nowWords({ status: 'descansa' })).toBe('Off today')
    expect(nowWords(null)).toBe('')
  })

  it('says a day’s facts, and which one still needs a shift', () => {
    const w = week()
    expect(dayFacts(w.days[1], w).facts.at(-1)).toBe('20 min late')
    expect(dayFacts(w.days[2], w).needsShift).toBe(true)
    expect(dayFacts(w.days[3], w)).toMatchObject({
      facts: ['Day off'],
      needsShift: false,
    })
    // absent on a day without a shift: they did not come, it was not a day off
    const absent = day('2026-12-21', { status: 'falto', plan: null })
    expect(dayFacts(absent, w).facts).toEqual(['Did not come'])
    // a past day with no shift is history, not a task
    const past = day('2026-12-21', { status: 'sin_confirmar', plan: null })
    expect(dayFacts(past, w).needsShift).toBe(false)
  })

  it('opens on today, else on the last day that says something', () => {
    const w = week()
    expect(openingDay(w.days, TODAY)).toBe(TODAY)
    expect(openingDay(w.days, '2027-01-05')).toBe(TODAY)
    expect(openingDay([], TODAY)).toBe('')
  })
})

describe('SemanaPersona', () => {
  let app
  let host
  const shown = ref(week())
  const on = { onMove: vi.fn(), onAssign: vi.fn() }

  beforeEach(async () => {
    shown.value = week()
    on.onMove.mockClear()
    on.onAssign.mockClear()
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({
      render: () =>
        h(SemanaPersona, { week: shown.value, canAssign: true, ...on }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(host)
    await nextTick()
  })
  afterEach(() => {
    app.unmount()
    host.remove()
  })
  const column = (date) => host.querySelector(`[data-dia="${date}"]`)
  const byTestId = (id) => host.querySelector(`[data-testid="${id}"]`)

  it('leads with where they are and draws plan, delay and work', () => {
    expect(byTestId('semana-ahora').textContent).toContain('In since')
    const today = column(TODAY)
    for (const mark of ['plan', 'tarde', 'trabajo', 'ahora'])
      expect(today.querySelector(`[data-${mark}]`)).not.toBeNull()
    expect(
      column('2026-12-23').querySelector('[data-sin-turno]'),
    ).not.toBeNull()
    expect(column('2026-12-24').querySelector('[data-sin-turno]')).toBeNull()
  })

  it('the day in words wraps, never cut short', () => {
    const line = byTestId('semana-dia').querySelector('.break-words')
    expect(line.textContent).toMatch(/^Shift .*, In at .*, 20 min late$/)
    expect(line.className).not.toMatch(/\btruncate\b|whitespace-nowrap/)
  })

  it('a tap on a day without a shift offers to assign it', async () => {
    expect(byTestId('semana-turno')).toBeNull()
    column('2026-12-23').click()
    await nextTick()
    expect(column('2026-12-23').getAttribute('aria-pressed')).toBe('true')
    byTestId('semana-turno').click()
    expect(on.onAssign).toHaveBeenCalledWith('2026-12-23')
  })

  it('moves by the shop’s pay week', () => {
    byTestId('semana-antes').click()
    byTestId('semana-despues').click()
    expect(on.onMove.mock.calls).toEqual([['2026-12-14'], ['2026-12-28']])
  })

  it('without the clock it still shows the hours or the week', async () => {
    shown.value = week({ now: null })
    await nextTick()
    expect(byTestId('semana-ahora').textContent).toContain('9 h worked')
    shown.value = week({ now: null, hours: null })
    await nextTick()
    expect(byTestId('semana-ahora').textContent).toContain('Their week')
  })
})
