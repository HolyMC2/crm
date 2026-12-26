// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { after, byTurn, duration, openRows, trouble } from './piso'

const order = (name, over = {}) => ({
  name,
  status: 'Not Started',
  qty: 10,
  produced_qty: 0,
  remaining_qty: 10,
  shortfalls: [],
  ...over,
})

describe('what to make next', () => {
  it('puts what is started with its material first, what waits for material last, the late ones ahead', () => {
    const turn = byTurn(
      [
        order('sin material', { shortfalls: [{}] }),
        order('lista'),
        order('lista y tarde', { expected_delivery_date: '2026-12-20' }),
        order('empezada', { status: 'In Process' }),
      ],
      '2026-12-22',
    )
    expect(turn.map((one) => one.name)).toEqual([
      'empezada',
      'lista y tarde',
      'lista',
      'sin material',
    ])
  })
})

describe('a run of pieces', () => {
  it('moves the order and finishes it with the last one', () => {
    expect(after(order('a'), 4)).toMatchObject({
      status: 'In Process',
      produced_qty: 4,
      remaining_qty: 6,
      progress_pct: 40,
    })
    expect(
      after(order('a', { qty: 0.3, remaining_qty: 0.3 }), 0.3),
    ).toMatchObject({
      status: 'Completed',
      remaining_qty: 0,
      progress_pct: 100,
    })
  })

  it('cannot be nothing, nor more than what is left, nor lose less than none', () => {
    expect(trouble(order('a'), '', 0)).toBe('none')
    expect(trouble(order('a'), 11, 0)).toBe('over')
    expect(trouble(order('a'), 1, -1)).toBe('scrap')
    expect(trouble(order('a'), 10, 2)).toBe('')
  })
})

describe('a recipe', () => {
  const nodes = [
    { id: '1', parent_id: '' },
    { id: '1.1', parent_id: '1' },
    { id: '1.1.1', parent_id: '1.1' },
    { id: '2', parent_id: '' },
  ]
  it('opens in reading order and hides everything under a closed part', () => {
    const ids = (closed) => openRows(nodes, new Set(closed)).map((n) => n.id)
    expect(ids([])).toEqual(['1', '1.1', '1.1.1', '2'])
    expect(ids(['1'])).toEqual(['1', '2'])
    expect(openRows(nodes, new Set()).map((n) => n.holds)).toEqual([
      true,
      true,
      false,
      false,
    ])
  })
})

it('reads a time as people say it', () => {
  expect([0, 45, 60, 332].map(duration)).toEqual([
    '',
    '45 min',
    '1 h',
    '5 h 32 min',
  ])
})
