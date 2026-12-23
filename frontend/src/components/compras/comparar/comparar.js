import { formatNumber } from '@/utils/tenantFormat'

// Comparing suppliers' quotes, pure: who covers what, how far each price is
// from the best one, and what a bad list leaves out. The server ranks in the
// shop's currency; every quote keeps the price its supplier wrote.

export const CTX = 'Cotizaciones'
export const API = 'doco.workspaces.compras_comparar'

/** «PUR-RFQ-2026-00009» → «9»: what people call it. */
export const shortNumber = (name) =>
  String(name || '').match(/0*(\d+)$/u)?.[1] || String(name || '')

export const unitPrice = (bid) => bid.base_unit_rate ?? bid.landed_unit_rate
export const total = (quote) => quote.base_total ?? quote.landed_total

/** A price to compare: the supplier wrote one, it is still good, and it reads in the shop's currency. */
export const priced = (bid) => unitPrice(bid) > 0
export const wrote = (bid) => Number(bid.landed_unit_rate) > 0

/** How much dearer than the best live price, in percent; null when there is nothing to compare. */
export function over(bid, group) {
  const best = Number(group.lowest_unit_rate)
  if (!(best > 0) || !priced(bid) || bid.is_lowest_price) return null
  return ((unitPrice(bid) - best) / best) * 100
}

export const signedPercent = (value) =>
  `${value > 0 ? '+' : ''}${formatNumber(value, {
    maximumFractionDigits: Math.abs(value) < 10 ? 1 : 0,
  })} %`

/** The requests that got quotes, newest first; '' gathers the quotes nobody asked for. */
export function requestsOf(groups) {
  const names = new Set(groups.map((group) => group.request_for_quotation))
  return [...names].sort((a, b) => b.localeCompare(a))
}

/** The quotes that answer `request`, as the server ranked them. */
export const answering = (quotes, groups, request) => {
  const names = new Set(
    groups
      .filter((group) => group.request_for_quotation === request)
      .flatMap((group) => group.bids.map((bid) => bid.quotation)),
  )
  return quotes.filter((quote) => names.has(quote.quotation))
}

/** The lines of one quote, each with the group it competes in. */
export const linesOf = (groups, quotation) =>
  groups.flatMap((group) =>
    group.bids
      .filter((bid) => bid.quotation === quotation)
      .map((bid) => ({ group, bid })),
  )

/** What a match asks for first. */
export const MATCHES = [
  'diferencia_precio',
  'diferencia_cantidad',
  'pendiente_recepcion',
  'pendiente_factura',
  'coincide',
]

const LOW_IS_BETTER = new Set(['price_variance_pct'])
/** Suppliers by one of their marks; the ones without it last, whatever the order. */
export function rankSuppliers(suppliers, key) {
  const mark = (row) => {
    const value = row[key]
    if (value === null || value === undefined) return null
    return LOW_IS_BETTER.has(key) ? -Math.abs(value) : Number(value)
  }
  return [...suppliers].sort((a, b) => {
    const [left, right] = [mark(a), mark(b)]
    if (left === null || right === null)
      return (left === null) - (right === null)
    return (
      right - left ||
      String(a.supplier_name).localeCompare(String(b.supplier_name))
    )
  })
}
