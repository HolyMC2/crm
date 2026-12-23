import { CTX } from './profundo'

// The words and choices of a quality inspection, as ERPNext stores them.

/** When a thing is checked. */
export const stageWords = () => [
  { value: 'Incoming', label: __('On arrival', null, CTX) },
  { value: 'In Process', label: __('While making it', null, CTX) },
  { value: 'Outgoing', label: __('On its way out', null, CTX) },
]

/** The document each stage is checked against: its usual one first. */
export const referencesFor = (stage) =>
  ({
    Incoming: [
      { value: 'Purchase Receipt', label: __('Purchase receipt', null, CTX) },
      { value: 'Purchase Invoice', label: __('Purchase bill', null, CTX) },
    ],
    'In Process': [
      { value: 'Stock Entry', label: __('Stock movement', null, CTX) },
      { value: 'Job Card', label: __('Job card', null, CTX) },
    ],
    Outgoing: [
      { value: 'Delivery Note', label: __('Delivery', null, CTX) },
      { value: 'Sales Invoice', label: __('Sale', null, CTX) },
    ],
  })[stage] || []

/** The rows of a document that name its products, to offer only the ones with this product. */
export const linesOf = (doctype) =>
  ({
    'Purchase Receipt': 'Purchase Receipt Item',
    'Purchase Invoice': 'Purchase Invoice Item',
    'Stock Entry': 'Stock Entry Detail',
    'Delivery Note': 'Delivery Note Item',
    'Sales Invoice': 'Sales Invoice Item',
  })[doctype]

const MOVES = () => ({
  'Material Transfer': __('Moved between stores', null, CTX),
  'Material Issue': __('Taken out', null, CTX),
  'Material Receipt': __('Put in', null, CTX),
  'Material Transfer for Manufacture': __('Sent to be made', null, CTX),
  'Material Consumption for Manufacture': __('Used to make', null, CTX),
  Manufacture: __('Made', null, CTX),
  Repack: __('Repacked', null, CTX),
  'Stock Reconciliation': __('Counted', null, CTX),
})
export const moveWord = (purpose) => MOVES()[purpose] || purpose

/** The life of a lot in the order it happened: where it came from, its moves and its checks. */
export function lifeOf(trace) {
  const events = [
    ...(trace?.origen || []).map((row) => ({ ...row, kind: 'origin' })),
    ...(trace?.movimientos || []).map((row) => ({ ...row, kind: 'move' })),
    ...(trace?.inspecciones || []).map((row) => ({
      ...row,
      kind: 'check',
      fecha: row.report_date,
    })),
  ]
  const order = { origin: 0, move: 1, check: 2 }
  return events.sort(
    (a, b) =>
      String(a.fecha || '').localeCompare(String(b.fecha || '')) ||
      order[a.kind] - order[b.kind],
  )
}

/** Who has it: one row per customer with all their pieces, the most first. */
export function holders(trace) {
  const people = new Map()
  for (const row of trace?.clientes_afectados || []) {
    const key = row.cliente_id || row.cliente || row.voucher_no
    const one = people.get(key) || {
      key,
      id: row.cliente_id,
      name: row.cliente,
      qty: 0,
      papers: [],
    }
    one.qty += Number(row.cantidad) || 0
    one.papers.push(row)
    people.set(key, one)
  }
  return [...people.values()].sort((a, b) => b.qty - a.qty)
}
