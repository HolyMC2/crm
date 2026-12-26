// @vitest-environment node
// The period's name changes at the tap and its figures come in after; a figure
// never shows under another period's name (composables/usePeriodRead.js).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { periodFrom, usePeriodRead } from '@/composables/usePeriodRead'

const span = ({ start, end, previous, next }) => [start, end, previous, next]

describe('the cut of a period, as the server makes it', () => {
  it.each([
    ['day', '2026-03-01', '2026-03-01', '2026-02-28', '2026-03-02'],
    // A shop whose week ends on Saturday: seven days from the day it was given.
    ['week', '2026-12-27', '2027-01-02', '2026-12-20', '2027-01-03'],
    ['fortnight', '2026-03-01', '2026-03-15', '2026-02-16', '2026-03-16'],
    ['fortnight', '2024-02-16', '2024-02-29', '2024-02-01', '2024-03-01'],
    ['fortnight', '2026-01-01', '2026-01-15', '2025-12-16', '2026-01-16'],
    ['month', '2026-12-01', '2026-12-31', '2026-11-01', '2027-01-01'],
  ])('%s from %s', (kind, start, end, previous, next) => {
    expect(span(periodFrom(kind, start))).toEqual([start, end, previous, next])
  })
  it('knows no other kind', () => {
    expect(periodFrom('range', '2026-01-01')).toBeNull()
  })
})

describe('reading a period', () => {
  let scope, wanted, page, answers
  const week = (start, amount) => ({
    amount,
    period: periodFrom('week', start),
  })
  // The server answers when the spec says so.
  const read = vi.fn(
    (asked) =>
      new Promise((resolve, reject) =>
        answers.push({ asked, resolve, reject }),
      ),
  )
  const go = async (period, start) => {
    wanted.value = { period, start }
    const done = page.load()
    await nextTick()
    return done
  }
  beforeEach(() => {
    answers = []
    read.mockClear()
    wanted = ref({ period: 'week', start: null })
    scope = effectScope()
    page = scope.run(() => usePeriodRead({ wanted, read }))
  })
  afterEach(() => scope.stop())

  async function opened() {
    const first = page.load()
    answers[0].resolve(week('2026-12-20', 100))
    await first
  }

  it('names the previous week at the tap, without the figures of the one before', async () => {
    await opened()
    expect(page.answer.value.amount).toBe(100)
    const done = go('week', page.step('previous'))
    expect(span(page.period.value).slice(0, 2)).toEqual([
      '2026-12-13',
      '2026-12-19',
    ])
    expect(page.answer.value).toBeNull()
    // Twice more before any answer: three weeks back, not one.
    go('week', page.step('previous'))
    go('week', page.step('previous'))
    expect(page.period.value.start).toBe('2026-11-29')
    answers[1].resolve(week('2026-12-13', 200))
    await done
    // Late, and of another week: kept for it, never shown here.
    expect(page.answer.value).toBeNull()
    expect(page.loading.value).toBe(true)
  })

  it('has a week already read at once, and reads it again', async () => {
    await opened()
    const back = go('week', page.step('previous'))
    answers[1].resolve(week('2026-12-13', 200))
    await back
    const again = go('week', page.step('next'))
    expect(page.answer.value.amount).toBe(100)
    answers[2].resolve(week('2026-12-20', 150))
    await again
    expect(page.answer.value.amount).toBe(150)
  })

  it('does not guess the shop’s week from a day in the middle of it', async () => {
    go('week', '2026-12-23')
    expect(page.period.value).toBeNull()
    expect(page.step('next')).toBeNull()
    answers[0].resolve(week('2026-12-20', 100))
    await vi.waitFor(() => expect(page.answer.value.amount).toBe(100))
    expect(page.period.value.start).toBe('2026-12-20')
  })

  it('a refusal belongs to the period on screen only', async () => {
    await opened()
    const refused = go('week', page.step('previous'))
    const next = go('week', '2026-12-20')
    answers[1].reject(new Error('no'))
    await refused
    expect(page.failure.value).toBeNull()
    answers[2].reject(new Error('down'))
    await next
    expect(page.failure.value.message).toBe('down')
  })

  it('after a write only the period on screen is remembered', async () => {
    await opened()
    const back = go('week', page.step('previous'))
    answers[1].resolve(week('2026-12-13', 200))
    await back
    page.forgetOthers()
    expect(page.answer.value.amount).toBe(200)
    go('week', '2026-12-20')
    expect(page.answer.value).toBeNull()
    expect(page.period.value.end).toBe('2026-12-26')
  })
})
