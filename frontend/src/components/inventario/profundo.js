import { documentRoute } from '@/documentos/registry'
import { storeName } from '@/documentos/profiles/_generic'
import { shellBoot } from '@/composables/muelleShell'
import { formatQty } from '@/utils/display'
import { formatCurrency, formatNumber } from '@/utils/tenantFormat'

// What Inventario's deep pages (Valor, Calidad) share: the pure rules and the
// words. A figure the server keeps from this person is missing, never a zero.

export const CTX = 'Inventario'
export const API = 'doco.workspaces.inventario_profundidad'

export const known = (value) => value !== null && value !== undefined

/** «$199,817»: whole units, for the page's one big figure. */
export const bigMoney = (value, currency) =>
  formatCurrency(value, currency, { decimals: 0 })

export const percent = (value) =>
  `${formatNumber(Number(value) || 0, { maximumFractionDigits: 1 })} %`

/** Pieces of any product together carry no unit of their own. */
export const pieces = (value) => formatQty(value, 'Nos')

export const recordTo = (doctype, name) =>
  documentRoute(doctype, name, { boot: shellBoot.value })

/** A name for a sheet's title: three lines on a small phone at most, cut between words. */
export function shortName(name, most = 56) {
  const text = String(name || '')
  if (text.length <= most) return text
  return `${text.slice(0, most).replace(/\s+\S*$/u, '')}…`
}

/** The server's warehouse options without the company's abbreviation. */
export const stores = (list) =>
  (list || []).map((row) => ({
    value: row.value,
    label: storeName(row.label || row.value),
    recommended: row.recommended,
  }))

const cents = (value) => Math.round((Number(value) || 0) * 100)

/** A clearance price from what the server said of the product: the same rule as `calcular_sugerencia_liquidacion`, so a discount answers at the tap. */
export function clearance(facts, pct) {
  const price = Number(facts?.current_price) || 0
  const cost = known(facts?.valuation_rate)
    ? Number(facts.valuation_rate) || 0
    : null
  const from = price || cost || 0
  const discount = Number(pct) || 0
  if (!from || discount <= 0 || discount >= 100) return null
  const suggested = cents(from * (1 - discount / 100)) / 100
  return {
    price,
    cost,
    suggested,
    margin: cost === null ? null : cents(suggested - cost) / 100,
    below: cost !== null && cost > 0 && suggested < cost,
  }
}

/** Each product's share of the freight, customs or insurance, to the cent. */
export function previewLandedCost(items, charges, distributeBy = 'Amount') {
  const lines = (items || []).filter((item) => Number(item.qty) > 0)
  const total = (charges || []).reduce(
    (sum, charge) => sum + Math.max(0, cents(charge?.amount)),
    0,
  )
  if (!lines.length || total <= 0) return null
  // Without the cost the charge still splits by pieces, and every figure
  // that needs it stays missing.
  const costKnown = lines.every(
    (item) => known(item.rate) || known(item.amount),
  )
  const shown = (value) => (costKnown ? value : null)
  const rows = lines.map((item) => ({
    item,
    qty: Number(item.qty),
    was: cents(known(item.amount) ? item.amount : item.qty * (item.rate || 0)),
  }))
  const weights = rows.map((row) =>
    distributeBy === 'Qty' ? row.qty : row.was,
  )
  const weight = weights.reduce((sum, one) => sum + one, 0)
  if (weight <= 0) return null
  const shares = weights.map((one) => Math.round((total * one) / weight))
  // The odd cents go to the heaviest line, so the shares add up to the charge.
  shares[weights.indexOf(Math.max(...weights))] +=
    total - shares.reduce((sum, one) => sum + one, 0)
  const was = rows.reduce((sum, row) => sum + row.was, 0)
  return {
    distributeBy,
    totalCharges: total / 100,
    totalOriginalAmount: shown(was / 100),
    totalNewAmount: shown((was + total) / 100),
    items: rows.map(({ item, qty, was: before }, index) => {
      const share = shares[index]
      return {
        ...item,
        qty,
        applicableCharges: share / 100,
        unitDelta: share / 100 / qty,
        originalRate: shown(
          known(item.rate) ? Number(item.rate) : before / 100 / qty,
        ),
        newRate: shown((before + share) / 100 / qty),
        increasePct: shown(before > 0 ? (share / before) * 100 : 0),
      }
    }),
  }
}

const FORMULA = /^[=+\-@\t\r]/
function cell(value) {
  let text = String(value ?? '')
  if (typeof value !== 'number' && FORMULA.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** The still products as a sheet; the value only for who sees it. */
export function buildDeadStockCsv(items) {
  const rows = items || []
  const costs = rows.some((row) => known(row.dead_stock_value))
  const table = [
    [
      __('Product', null, CTX),
      __('Code', null, CTX),
      __('Store', null, CTX),
      __('Still pieces', null, CTX),
      __('Days without moving', null, CTX),
      ...(costs ? [__('Money tied up', null, CTX)] : []),
      __('Last movement', null, CTX),
    ],
    ...rows.map((row) => [
      row.item_name || row.item_code,
      row.item_code,
      row.warehouse,
      row.dead_stock_qty,
      row.oldest_age_days,
      ...(costs ? [row.dead_stock_value ?? ''] : []),
      row.last_movement_date || '',
    ]),
  ]
  return `\uFEFF${table.map((row) => row.map(cell).join(',')).join('\r\n')}`
}

/** What a waiting document asks for first. */
export const STAGES = ['pick', 'pack', 'ship']

export function queueCounts(rows) {
  const count = (test) => rows.filter(test).length
  return {
    '': rows.length,
    urgent: count((row) => row.urgent),
    ...Object.fromEntries(
      STAGES.map((stage) => [stage, count((row) => row.stage === stage)]),
    ),
  }
}

/** A document of the queue waits at `store`: it leaves it, or a transfer arrives there. */
export const waitsAt = (row, store) =>
  !store ||
  row.source_warehouse === store ||
  (row.source_doctype === 'Material Request' && row.target_warehouse === store)

/** The queue row once its draft exists. */
export const withDraft = (row, doctype = '', name = '') => ({
  ...row,
  stage: 'pack',
  has_draft: true,
  draft_doctype: doctype,
  draft_name: name,
})
