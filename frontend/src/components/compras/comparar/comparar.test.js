// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  answering,
  linesOf,
  over,
  rankSuppliers,
  requestsOf,
  shortNumber,
  signedPercent,
} from './comparar'

const bid = (quotation, price, more = {}) => ({
  quotation,
  landed_unit_rate: price,
  base_unit_rate: price,
  is_lowest_price: false,
  ...more,
})
const groups = [
  {
    request_for_quotation: 'RFQ-2026-00009',
    item_code: 'A',
    lowest_unit_rate: 100,
    bids: [
      bid('Q1', 100, { is_lowest_price: true }),
      bid('Q2', 127),
      bid('Q3', 0),
    ],
  },
  {
    request_for_quotation: 'RFQ-2026-00012',
    item_code: 'B',
    lowest_unit_rate: 5,
    bids: [bid('Q2', 5)],
  },
  {
    request_for_quotation: '',
    item_code: 'C',
    lowest_unit_rate: 0,
    bids: [bid('Q4', 0)],
  },
]

describe('comparing prices', () => {
  it('says how much dearer than the best, and nothing where there is no price', () => {
    const [group] = groups
    expect(group.bids.map((one) => over(one, group))).toEqual([null, 27, null])
    expect(over(groups[2].bids[0], groups[2])).toBeNull()
  })

  it('compares in the shop currency, not by the number the supplier wrote', () => {
    const dollars = bid('Q5', 6, { base_unit_rate: 108 })
    expect(over(dollars, { lowest_unit_rate: 90 })).toBeCloseTo(20)
  })

  it('reads a difference short', () => {
    expect([27.4, 7.32, -6.1].map(signedPercent)).toEqual([
      '+27 %',
      '+7.3 %',
      '-6.1 %',
    ])
  })
})

describe('a request', () => {
  it('leads with the newest and leaves the quotes nobody asked for last', () => {
    expect(requestsOf(groups)).toEqual(['RFQ-2026-00012', 'RFQ-2026-00009', ''])
    expect(shortNumber('PUR-RFQ-2026-00009')).toBe('9')
  })

  it('gathers who answered it and what each one quoted', () => {
    const quotes = ['Q1', 'Q2', 'Q3', 'Q4'].map((quotation) => ({ quotation }))
    expect(
      answering(quotes, groups, 'RFQ-2026-00009').map((one) => one.quotation),
    ).toEqual(['Q1', 'Q2', 'Q3'])
    expect(linesOf(groups, 'Q2').map(({ group }) => group.item_code)).toEqual([
      'A',
      'B',
    ])
  })
})

it('ranks suppliers by a mark, steadier prices first, the unmeasured last', () => {
  const rows = [
    { supplier_name: 'Sin dato', price_variance_pct: null },
    { supplier_name: 'Baja', price_variance_pct: -6 },
    { supplier_name: 'Igual', price_variance_pct: 0 },
    { supplier_name: 'Sube', price_variance_pct: 3 },
  ]
  expect(
    rankSuppliers(rows, 'price_variance_pct').map((row) => row.supplier_name),
  ).toEqual(['Igual', 'Sube', 'Baja', 'Sin dato'])
})
