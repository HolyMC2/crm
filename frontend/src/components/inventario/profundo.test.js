// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import {
  buildDeadStockCsv,
  clearance,
  previewLandedCost,
  queueCounts,
  waitsAt,
} from './profundo'
import { holders, lifeOf } from './calidad'

vi.mock('frappe-ui', async () =>
  (await import('../../../tests/unit/helpers/frappeUi.js')).frappeUi(['call']),
)

describe('previewLandedCost & buildDeadStockCsv', () => {
  it('conserves exact cents across equal and unequal lines', () => {
    const equalItems = [
      { item_code: 'A', item_name: 'A', qty: 10, rate: 10, amount: 100 },
      { item_code: 'B', item_name: 'B', qty: 10, rate: 10, amount: 100 },
      { item_code: 'C', item_name: 'C', qty: 10, rate: 10, amount: 100 },
    ]
    const res = previewLandedCost(
      equalItems,
      [{ description: 'Flete', amount: 100 }],
      'Amount',
    )
    expect(res.totalCharges).toBe(100)
    expect(res.items.map((i) => i.applicableCharges)).toEqual([
      33.34, 33.33, 33.33,
    ])
    const sum = res.items.reduce(
      (acc, i) => acc + Math.round(i.applicableCharges * 100),
      0,
    )
    expect(sum).toBe(10000)

    const unequal = [
      { item_code: 'S1', qty: 1, rate: 10, amount: 10 },
      { item_code: 'BIG', qty: 5, rate: 10, amount: 50 },
      { item_code: 'S2', qty: 1, rate: 10, amount: 10 },
    ]
    const res2 = previewLandedCost(
      unequal,
      [{ description: 'Seguro', amount: 1 }],
      'Amount',
    )
    expect(res2.items.map((i) => i.applicableCharges)).toEqual([
      0.14, 0.72, 0.14,
    ])
  })

  it('switches distribution between Amount and Qty accurately', () => {
    const items = [
      { item_code: 'AUD-1', qty: 10, rate: 40, amount: 400 },
      { item_code: 'CAR-1', qty: 30, rate: 20, amount: 600 },
    ]
    const byAmount = previewLandedCost(
      items,
      [
        { description: 'Flete', amount: 120 },
        { description: 'Aduana', amount: 80 },
      ],
      'Amount',
    )
    expect(byAmount.totalCharges).toBe(200)
    expect(byAmount.items[0].applicableCharges).toBe(80)
    expect(byAmount.items[0].newRate).toBe(48)
    expect(byAmount.items[1].applicableCharges).toBe(120)
    expect(byAmount.items[1].newRate).toBe(24)

    const byQty = previewLandedCost(
      items,
      [{ description: 'Flete', amount: 200 }],
      'Qty',
    )
    expect(byQty.items[0].applicableCharges).toBe(50)
    expect(byQty.items[0].newRate).toBe(45)
    expect(byQty.items[1].applicableCharges).toBe(150)
    expect(byQty.items[1].newRate).toBe(25)
  })

  it('returns null when items or positive charges are missing', () => {
    expect(previewLandedCost([], [{ amount: 50 }])).toBeNull()
    expect(
      previewLandedCost(
        [{ item_code: 'A', qty: 2, rate: 10 }],
        [{ amount: 0 }],
      ),
    ).toBeNull()
  })

  it('splits by pieces without inventing a cost the server left out', () => {
    const items = [
      { item_code: 'A', qty: 1 },
      { item_code: 'B', qty: 3 },
    ]
    const charges = [{ description: 'Flete', amount: 40 }]
    const byQty = previewLandedCost(items, charges, 'Qty')
    expect(byQty.items.map((i) => i.applicableCharges)).toEqual([10, 30])
    for (const key of ['originalRate', 'newRate', 'increasePct'])
      expect(byQty.items.map((i) => i[key])).toEqual([null, null])
    expect(byQty.totalNewAmount).toBeNull()
    expect(previewLandedCost(items, charges, 'Amount')).toBeNull()
  })

  it('builds a BOM CSV and neutralizes formula prefixes', () => {
    const csv = buildDeadStockCsv([
      {
        item_name: '=HYPERLINK("bad"), Funda',
        item_code: 'F-1',
        warehouse: 'Principal - MT',
        dead_stock_qty: 4,
        oldest_age_days: 120,
        dead_stock_value: 400,
        last_movement_date: '2026-03-01',
      },
    ])
    expect(csv.startsWith('\uFEFFProduct,')).toBe(true)
    expect(csv).toContain('Money tied up')
    // Who may not see cost gets no column for it.
    expect(buildDeadStockCsv([{ item_code: 'F-1' }])).not.toContain('Money')
    expect(csv).toContain('"\'=HYPERLINK(""bad""), Funda"')
  })
})

describe('clearance', () => {
  it('prices a discount as the server does, and says a loss', () => {
    expect(
      clearance({ current_price: 149, valuation_rate: 128.4 }, 20),
    ).toEqual({
      price: 149,
      cost: 128.4,
      suggested: 119.2,
      margin: -9.2,
      below: true,
    })
    expect(clearance({ current_price: 149, valuation_rate: 80 }, 15)).toEqual({
      price: 149,
      cost: 80,
      suggested: 126.65,
      margin: 46.65,
      below: false,
    })
  })

  it('says nothing of the cost when the server left it out', () => {
    expect(clearance({ current_price: 100 }, 50)).toEqual({
      price: 100,
      cost: null,
      suggested: 50,
      margin: null,
      below: false,
    })
    expect(clearance({ current_price: 0 }, 50)).toBeNull()
  })
})

describe('the queue', () => {
  const order = {
    source_doctype: 'Sales Order',
    source_warehouse: 'Norte',
    target_warehouse: '',
    stage: 'pick',
    urgent: true,
  }
  const transfer = {
    source_doctype: 'Material Request',
    source_warehouse: 'Norte',
    target_warehouse: 'Sur',
    stage: 'pack',
  }

  it('counts by what a document asks for', () => {
    expect(queueCounts([order, transfer])).toEqual({
      '': 2,
      urgent: 1,
      pick: 1,
      pack: 1,
      ship: 0,
    })
  })

  it('shows a transfer at both of its stores and an order at its own', () => {
    expect([order, transfer].map((row) => waitsAt(row, 'Sur'))).toEqual([
      false,
      true,
    ])
    expect([order, transfer].map((row) => waitsAt(row, 'Norte'))).toEqual([
      true,
      true,
    ])
  })
})

describe('the life of a lot', () => {
  const trace = {
    origen: [{ fecha: '2026-12-04', proveedor: 'Lácteos' }],
    movimientos: [{ fecha: '2026-12-06', proposito: 'Material Transfer' }],
    inspecciones: [{ report_date: '2026-12-04', status: 'Rejected' }],
    clientes_afectados: [
      { cliente_id: 'c1', cliente: 'Olga', cantidad: 2 },
      { cliente_id: 'c2', cliente: 'Mary', cantidad: 12 },
      { cliente_id: 'c1', cliente: 'Olga', cantidad: 1 },
    ],
  }

  it('reads in the order it happened, the arrival before its check', () => {
    expect(lifeOf(trace).map((event) => event.kind)).toEqual([
      'origin',
      'check',
      'move',
    ])
    expect(lifeOf(null)).toEqual([])
  })

  it('gives each customer one row with all their pieces, the most first', () => {
    expect(
      holders(trace).map((one) => [one.name, one.qty, one.papers.length]),
    ).toEqual([
      ['Mary', 12, 1],
      ['Olga', 3, 2],
    ])
  })
})
