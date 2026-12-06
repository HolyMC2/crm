import { describe, expect, it } from 'vitest'
import {
  entryLine,
  fixProblem,
  fixQty,
  groupSlots,
  holdLine,
  mermaRows,
  sinceText,
  totalsLine,
  viewCounts,
  viewSlots,
  wipRowLines,
} from '@/utils/piezasTaller'

const ro = (over = {}) => ({
  doctype: 'Repair Order',
  name: 'RO-00745',
  kind: 'Orden de reparación',
  title: 'Oppo A79',
  who: 'Carlos Praga',
  responsible_name: 'Karla',
  qty: 1,
  days: 3,
  old: false,
  readable: true,
  pending_confirm: false,
  pending_rows: [],
  ...over,
})
const deal = (over = {}) => ({
  doctype: 'CRM Deal',
  name: 'CRM-DEAL-0009',
  kind: 'Trato',
  title: 'Mayoreo Mazatlán',
  who: 'Ferretería Sol',
  responsible_name: 'Luis',
  qty: 2,
  days: 10,
  old: true,
  readable: true,
  ...over,
})
const slot = (over = {}) => ({
  warehouse: 'Taller WIP - GD',
  warehouse_label: 'Taller WIP',
  item: 'IPN004790',
  item_name: 'Batería Oppo A79',
  on_hand: 4,
  orphan: 1,
  over: 0,
  rate: 100,
  currency: 'MXN',
  orphan_value: 100,
  orphan_days: 5,
  entered: { doctype: 'Stock Entry', name: 'MAT-STE-0001', by: 'Karla' },
  holds: [ro(), deal()],
  ...over,
})

describe('the words of a hold', () => {
  it('names the order, the device, the customer and since when', () => {
    expect(holdLine(ro())).toBe(
      'Para RO-00745 · Oppo A79 · Carlos Praga · desde 3 d',
    )
  })
  it('never names an order the person cannot read', () => {
    expect(holdLine(ro({ readable: false, name: undefined }))).toBe(
      'Para una orden que no ves · desde 3 d',
    )
  })
  it('says today and yesterday in words', () => {
    expect(sinceText(0)).toBe('desde hoy')
    expect(sinceText(1)).toBe('desde ayer')
    expect(sinceText(null)).toBe('')
  })
  it('says how an orphan arrived', () => {
    expect(entryLine({ name: 'MAT-STE-0001', by: 'Karla' })).toBe(
      'Entró con MAT-STE-0001 de Karla',
    )
    expect(entryLine(null)).toBe('')
  })
})

describe('the views', () => {
  it('counts orphans, old holds and rows to confirm', () => {
    const slots = [
      slot(),
      slot({ item: 'B', orphan: 0, holds: [ro({ pending_confirm: true })] }),
    ]
    expect(viewCounts(slots)).toEqual({
      'sin-orden': 1,
      viejas: 1,
      'por-confirmar': 1,
    })
  })
  it('«Sin orden» keeps only the orphans, «Viejas» only the old holds', () => {
    const slots = [slot(), slot({ item: 'B', orphan: 0, holds: [ro()] })]
    const sin = viewSlots(slots, 'sin-orden')
    expect(sin.map((s) => s.item)).toEqual(['IPN004790'])
    expect(sin[0].holds).toEqual([])
    const viejas = viewSlots(slots, 'viejas')
    expect(viejas.map((s) => s.item)).toEqual(['IPN004790'])
    expect(viejas[0].holds.map((h) => h.name)).toEqual(['CRM-DEAL-0009'])
    expect(viejas[0].orphan).toBe(0)
  })
  it('the search reads the piece, the order and the customer', () => {
    const slots = [
      slot(),
      slot({ item: 'B', item_name: 'Pantalla', holds: [] }),
    ]
    expect(viewSlots(slots, '', 'carlos').map((s) => s.item)).toEqual([
      'IPN004790',
    ])
    expect(viewSlots(slots, '', 'pantalla').map((s) => s.item)).toEqual(['B'])
  })
})

describe('the groups', () => {
  it('puts the orphans first, then the orders, the old ones first', () => {
    const groups = groupSlots([slot()], 'orden')
    expect(groups.map((g) => g.kind)).toEqual(['orphans', 'order', 'order'])
    expect(groups[1].title).toBe('CRM-DEAL-0009')
    expect(groups[1].old).toBe(true)
    expect(groups[2].subtitle).toBe('Oppo A79 · Carlos Praga · Karla')
    expect(groups[0].units).toBe(1)
    expect(groups[1].money).not.toBe('')
  })
  it('groups by the person who answers for the order', () => {
    const groups = groupSlots([slot()], 'persona')
    expect(groups.map((g) => g.title)).toEqual(['Sin orden', 'Luis', 'Karla'])
  })
  it('keeps every order a person cannot read in one group, unnamed', () => {
    const hidden = ro({ readable: false, name: undefined })
    const groups = groupSlots(
      [slot({ orphan: 0, holds: [hidden, { ...hidden, qty: 2 }] })],
      'orden',
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].title).toBe('Órdenes que no ves')
    expect(groups[0].units).toBe(3)
  })
  it('shows no money where the person does not see cost', () => {
    const groups = groupSlots(
      [slot({ rate: null, orphan_value: null })],
      'orden',
    )
    expect(groups.every((g) => g.money === '')).toBe(true)
    expect(totalsLine({ units: 4, orphans: 1, value: null })).toBe(
      '4 piezas · 1 sin orden',
    )
  })
})

describe('the fix sheet', () => {
  it('takes from 1 to what has no order', () => {
    expect(fixQty('1', 2)).toBe(1)
    expect(fixQty('3', 2)).toBeNull()
    expect(fixQty('0', 2)).toBeNull()
    expect(fixQty('1,5', 2)).toBe(1.5)
  })
  it('asks for the order or the store before it sends', () => {
    expect(fixProblem({ mode: 'ligar', qty: 1, max: 2 })).toBe(
      'Elige la orden.',
    )
    expect(fixProblem({ mode: 'cajon', qty: 1, max: 2 })).toBe(
      'Elige la tienda.',
    )
    expect(fixProblem({ mode: 'ligar', qty: null, max: 2 })).toBe(
      'Escribe cuántas piezas, de 1 a 2.',
    )
    expect(
      fixProblem({ mode: 'ligar', qty: 1, max: 2, order: { name: 'RO-1' } }),
    ).toBe('')
  })
})

describe('the product page row', () => {
  it('lists the holders, then the orphans, then what is held beyond the stock', () => {
    const lines = wipRowLines({ ...slot(), over: 1 })
    expect(lines.map((l) => l.kind)).toEqual(['hold', 'hold', 'orphan', 'over'])
    expect(lines[0].text).toBe(
      'Para RO-00745 · Oppo A79 · Carlos Praga · desde 3 d',
    )
    expect(lines[2].text).toBe('1 sin orden')
    expect(lines[2].entered).toBe('Entró con MAT-STE-0001 de Karla')
  })
  it('merma from a WIP warehouse offers only what no order holds', () => {
    const rows = mermaRows([
      { warehouse: 'Tienda', actual_qty: 5 },
      { warehouse: 'Taller WIP - GD', actual_qty: 4, wip: { orphan: 1 } },
    ])
    expect(rows.map((r) => r.actual_qty)).toEqual([5, 1])
  })
})
