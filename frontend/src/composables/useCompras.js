import { errorText } from '@/utils/errorText'
import { callError, errorKind } from '@/utils/contactos'
import { listKeys, pathWithQuery, textParam } from '@/utils/powerList'
import {
  RETURN_PREFIXES as SHELL_RETURN_PREFIXES,
  completeReturn,
} from '@/vendor/muelle-shell/contracts'
import { createModuleBoot } from '@/utils/moduleBoot'
import { unitLabel } from '@/utils/display'
import { formatCurrency, formatNumber } from '@/utils/tenantFormat'

// Compras: prepare a purchase, receive what arrived (Escáner), come back to
// the same order. Native Material Request / Purchase Order / Purchase Receipt
// stay the records; Doco's purchasing service owns every read and write.
// Pure helpers live here so the pages and tests share them.

function tr(message, replace, context = null) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

const SERVICE = 'doco.workspaces.purchasing'
// Translation context: short generic words stay Compras-only in the catalog.
export const CTX = 'Compras'

/** POST to the Compras service; a refusal keeps the server's message and type. */
export async function comprasApi(method, args = {}, { keepalive } = {}) {
  const path = method.includes('.') ? method : `${SERVICE}.${method}`
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Frappe-Site-Name': window.location.hostname,
  }
  if (window.csrf_token && window.csrf_token !== '{{ csrf_token }}')
    headers['X-Frappe-CSRF-Token'] = window.csrf_token
  let response
  try {
    response = await fetch(`/api/method/${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(args),
      // a write sent as the page goes away outlives it
      ...(keepalive && { keepalive: true }),
    })
  } catch {
    const error = new Error(path)
    error.offline = true
    error.messages = [
      tr(
        'No connection. Your changes stay on screen; reconnect and check the result.',
      ),
    ]
    throw error
  }
  let data
  try {
    data = await response.json()
  } catch {
    data = {}
  }
  if (response.ok) return data.message
  throw callError(path, response.status, data)
}

const comprasBootCache = createModuleBoot('compras', () =>
  comprasApi('crm.api.compras.get_capabilities'),
)
export const comprasBoot = comprasBootCache.boot
/** Compras capability, kept like the shell boot (utils/moduleBoot.js). */
export const loadComprasBoot = comprasBootCache.load

export const SEGMENTS = Object.freeze([
  { value: 'por-comprar', label: 'To buy', icon: 'shopping-cart' },
  { value: 'por-recibir', label: 'To receive', icon: 'truck' },
  // Every purchase bill and what it waits for: orders to bill, receipts without
  // an order, bill captures and bills to register, receive, pay or get their CFDI.
  // The key stays «por-facturar» so saved links and scroll memory keep working.
  { value: 'por-facturar', label: 'Bills', icon: 'receipt' },
  { value: 'historial', label: 'History', icon: 'archive' },
])
export function segmentLabel(value) {
  return tr(
    SEGMENTS.find((s) => s.value === value)?.label || 'To buy',
    null,
    CTX,
  )
}
export function normalizeSegment(value) {
  return SEGMENTS.some((s) => s.value === value) ? value : 'por-comprar'
}

/** A stable id per user action: retries of the SAME action reuse it. */
export function requestId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID)
    return crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

const RECORD_ROUTES = Object.freeze({
  solicitud: 'CompraSolicitud',
  factura: 'CompraFactura',
  captura: 'CompraCaptura',
  recepcion: 'CompraRecepcion',
})
/** The row's own page under Compras: the order, request, bill, capture or receipt. */
export function recordRoute(row) {
  const kind =
    row.doctype === 'Material Request'
      ? 'solicitud'
      : row.doctype === 'Purchase Invoice'
        ? 'factura'
        : row.kind
  return {
    name: RECORD_ROUTES[kind] || 'CompraOrden',
    params: { name: row.name },
  }
}

/** Compras › Facturas' chips: «Todas» first, then one per step; the CFDI and repair chips only where the server says they apply (`facturas` capabilities). */
export const FACTURA_CHIPS = Object.freeze([
  { value: '', label: 'All' },
  { value: 'por-registrar', label: 'To register' },
  { value: 'por-pagar', label: 'To pay' },
  { value: 'por-recibir', label: 'To receive' },
  { value: 'sin-cfdi', label: 'Without CFDI', needs: 'fiscal' },
  { value: 'para-reparacion', label: 'For a repair', needs: 'repair' },
])
export function facturaChips(caps = {}) {
  if (caps && caps.bills === false)
    return FACTURA_CHIPS.filter((c) => ['', 'por-registrar'].includes(c.value))
  return FACTURA_CHIPS.filter((c) => !c.needs || caps?.[c.needs])
}
export function normalizeChip(segment, value) {
  return segment === 'por-facturar' &&
    FACTURA_CHIPS.some((c) => c.value === value)
    ? value
    : ''
}

/** A quantity in the shop's locale: «1,234.5» in Mexico, «1.234,5» in Colombia. */
export function qty(value) {
  return formatNumber(Number(value || 0), { maximumFractionDigits: 3 })
}

/** An amount in the shop's currency and locale («$1,500.00»); a record in another currency keeps its code. '' for no amount. */
export function money(value, currency) {
  if (value === null || value === undefined) return ''
  return formatCurrency(value, currency)
}

/** «Recibido 1 de 3 · faltan 2» when the order has one unit; % otherwise. */
export function progressLabel(row) {
  if (row.ordered_qty !== null && row.ordered_qty !== undefined) {
    const ordered = Number(row.ordered_qty)
    const received = Number(row.received_qty || 0)
    const unit = row.uom ? ` ${unitLabel(row.uom, ordered)}` : ''
    if (received <= 0)
      return tr('Nothing received of {0}', [qty(ordered) + unit])
    const missing = Math.max(ordered - received, 0)
    return missing > 0
      ? tr('Received {0} of {1} · {2} missing', [
          qty(received),
          qty(ordered) + unit,
          qty(missing),
        ])
      : tr('Received {0} of {1}', [qty(received), qty(ordered) + unit])
  }
  if (row.per_received !== undefined && row.per_received !== null)
    return tr('{0}% received', [qty(row.per_received)])
  return ''
}

export function statusLabel(row) {
  if (row.kind === 'solicitud' || row.doctype === 'Material Request') {
    return Number(row.per_ordered || 0) > 0
      ? tr('Request · {0}% ordered', [qty(row.per_ordered)])
      : tr('Request · to order')
  }
  if (Number(row.docstatus) === 0) return tr('Draft', null, CTX)
  if (Number(row.docstatus) === 2) return tr('Cancelled', null, CTX)
  const map = {
    'To Receive and Bill': 'To receive',
    'To Receive': 'To receive',
    'To Bill': 'Received',
    Completed: 'Completed',
    Closed: 'Closed',
    'On Hold': 'On hold',
    Delivered: 'Delivered',
  }
  return tr(map[row.status] || row.status || '', null, CTX)
}

// Return-to protocol (shell §8.3): local path, allowed prefix, ≤ 2048 chars.
const RETURN_PREFIXES = ['/crm/', '/posapp/', '/scan/', '/taller/', '/app/']
export function safeReturn(value) {
  if (typeof value !== 'string' || !value || value.length > 2048) return null
  if (
    value.startsWith('//') ||
    [...value].some(
      (ch) => ch === '\\' || ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127,
    )
  )
    return null
  let url
  try {
    url = new URL(value, 'https://muelle.invalid')
  } catch {
    return null
  }
  if (url.origin !== 'https://muelle.invalid') return null
  let decoded
  try {
    decoded = decodeURIComponent(url.pathname)
  } catch {
    return null
  }
  if (decoded.split('/').some((part) => part === '.' || part === '..'))
    return null
  if (!RETURN_PREFIXES.some((prefix) => url.pathname.startsWith(prefix)))
    return null
  return url.pathname + url.search + url.hash
}

/** A new purchase opened from another module (Productos «Pedir»): the product, destination store and quantity it carries, validated. */
export function prefillFromQuery(query) {
  const text = (value) =>
    typeof value === 'string' && value.trim() && value.length <= 140
      ? value.trim()
      : ''
  const amount = Number(query?.qty)
  return {
    item: text(query?.item),
    warehouse: text(query?.warehouse),
    qty: Number.isFinite(amount) && amount > 0 && amount <= 1e6 ? amount : 1,
  }
}

/** «Pedir» carries a quantity in the stock unit. */
export function prefillLine(option, stockQty) {
  const stock = option.stock_uom || option.uom
  const purchase = option.uom || stock
  const amount = Number(stockQty)
  const uoms = option.uoms || []
  const factor = Number(uoms.find((row) => row.uom === purchase)?.factor)
  if (purchase === stock) return { uom: stock, qty: amount, uoms, note: '' }
  if (Number.isFinite(factor) && factor > 0) {
    const units = Math.ceil(amount / factor - 1e-9)
    const exact = Math.abs(units * factor - amount) < 1e-9
    return {
      uom: purchase,
      qty: units,
      uoms,
      note: exact
        ? tr('{0} {1} = {2} {3}', [qty(amount), stock, qty(units), purchase])
        : tr('{0} {1}, rounded up to {2} {3} ({4} {5})', [
            qty(amount),
            stock,
            qty(units),
            purchase,
            qty(units * factor),
            stock,
          ]),
    }
  }
  return {
    uom: stock,
    qty: amount,
    uoms: uoms.some((row) => row.uom === stock)
      ? uoms
      : [...uoms, { uom: stock, factor: 1 }],
    note: '',
  }
}

/** The way back to the module that started this purchase, saying what was saved. */
export function returnWithDone(target, doctype, name) {
  if (!target || !name) return target
  try {
    return completeReturn(target, { doctype, name }, [
      ...SHELL_RETURN_PREFIXES,
      '/app/',
    ])
  } catch {
    return target
  }
}

/** `done=<doctype>:<name>` from a hand-off we started (Escáner receipt). */
export function parseDone(value) {
  if (typeof value !== 'string') return null
  const index = value.indexOf(':')
  if (index < 1) return null
  const doctype = value.slice(0, index)
  const name = value.slice(index + 1)
  return [
    'Purchase Receipt',
    'Purchase Order',
    'Purchase Invoice',
    'Pricing Rule',
  ].includes(doctype) && name
    ? { doctype, name }
    : null
}

/** The order's record path under the shell; `list` keeps the queue to return to. */
export function orderPath(order, list = '') {
  const path = `/crm/compras/orden/${encodeURIComponent(order)}`
  return list && list.startsWith('/compras')
    ? `${path}?${new URLSearchParams({ list })}`
    : path
}

/** The receipt counted in the shell (Recepción), with the way back to this order. */
export function receiptRoute(receipt, order, list = '') {
  return {
    name: 'CompraRecepcion',
    params: { name: receipt },
    query: {
      ...(order ? { orden: order } : {}),
      ...(list && list.startsWith('/compras') ? { list } : {}),
    },
  }
}

/** Escáner's receipt editor, with the way back to this order (and its queue). */
export function scannerReceiptUrl(receipt, order, list = '') {
  const query = new URLSearchParams({
    return_to: orderPath(order, list),
    return_label: 'Compras',
  })
  return `/scan/docs/PR/${encodeURIComponent(receipt)}?${query}`
}

/** The supplier bill in Gastos, with the way back here (`/crm/…`). */
export function billRoute(bill, returnTo) {
  return {
    name: 'GastoFactura',
    params: { name: bill },
    query: { return_to: returnTo, return_label: 'Compras' },
  }
}

/** The request may have committed without us hearing back: no connection, a gateway timeout, or the same request still being saved. */
export function outcomeUnknown(error) {
  return Boolean(
    error?.offline || [429, 502, 503, 504].includes(Number(error?.status)),
  )
}

/** Plain, actionable es-MX recovery for a failed call. */
export function problemOf(error) {
  const kind = errorKind(error)
  const detail = errorText(error, tr('Something went wrong.'))
  if (outcomeUnknown(error))
    return {
      kind: 'offline',
      title: tr('No connection', null, CTX),
      detail,
      action: tr('Check result'),
    }
  if (kind === 'conflict')
    return {
      kind,
      title: tr('Someone else changed this purchase'),
      detail,
      action: tr('Refresh and compare'),
    }
  if (kind === 'permission')
    return {
      kind,
      title: tr('Not allowed', null, CTX),
      detail,
      action: tr('Ask for help'),
    }
  return { kind: 'error', title: tr('Could not finish'), detail, action: null }
}

const given = (value) => value !== '' && value !== null && value !== undefined

/** The price a line shows: the one before its discount (Desk's «Precio de lista»), so «% desc.» reads on top of it; without a discount, the rate. */
export function rowPrice(row) {
  return Number(row.discount_percentage) > 0 && Number(row.price_list_rate) > 0
    ? row.price_list_rate
    : row.rate
}

/** What a line costs per unit after its discount, as the server computes it. */
export function netRate(price, discount) {
  const base = Number(price) || 0
  const off = Math.min(Math.max(Number(discount) || 0, 0), 100)
  return Math.round(base * (1 - off / 100) * 100) / 100
}

/** «Más datos» on the editor form, from the order the service read. */
export function moreFrom(document = {}) {
  const percent = Number(document.additional_discount_percentage) || 0
  const amount = Number(document.discount_amount) || 0
  return {
    transaction_date: document.transaction_date || '',
    taxes_and_charges: document.taxes_and_charges || '',
    taxes_label: document.taxes_and_charges_label || '',
    taxes_restricted: Boolean(document.taxes_restricted),
    shipping_rule: document.shipping_rule || '',
    shipping_label: document.shipping_rule_label || '',
    shipping_restricted: Boolean(document.shipping_restricted),
    // What the last save charged, while the rule is the saved one.
    shipping_saved: document.shipping_rule || '',
    shipping_charge: Number(document.shipping_charge) || 0,
    discount_kind: !percent && amount ? 'amount' : 'percent',
    discount_value: percent || amount || '',
    apply_discount_on: document.apply_discount_on || 'Grand Total',
    payment_terms_template: document.payment_terms_template || '',
    payment_terms_label: document.payment_terms_template || '',
    payment_terms_restricted: Boolean(document.payment_terms_restricted),
    terms: document.terms || '',
    terms_rich: Boolean(document.terms_rich),
    ignore_pricing_rule: Boolean(document.ignore_pricing_rule),
    ...orderDataFrom(document),
  }
}

/** Desk's order data the shell picks from a list: the field and what the worker reads. */
export const ORDER_PICKS = [
  'contact_person',
  'supplier_address',
  'shipping_address',
  'billing_address',
  'buying_price_list',
  'project',
  'cost_center',
  'incoterm',
]

function orderDataFrom(document = {}) {
  const labels = document.labels || {}
  const out = {}
  for (const key of ORDER_PICKS) {
    out[key] = document[key] || ''
    out[`${key}_label`] = labels[key] || document[key] || ''
  }
  return {
    ...out,
    currency: document.currency || '',
    company_currency: document.company_currency || '',
    conversion_rate: Number(document.conversion_rate) || '',
    named_place: document.named_place || '',
    // Set to something this worker cannot open: shown as restricted, never sent.
    restricted: [...(document.restricted || [])],
  }
}

/** The order data the service takes, for what the form holds. */
function orderDataValues(form) {
  const restricted = form.restricted || []
  const out = {}
  for (const key of ORDER_PICKS)
    out[key] = restricted.includes(key) ? undefined : form[key] || null
  return {
    ...out,
    currency: form.currency || null,
    conversion_rate: Number(form.conversion_rate) || null,
    named_place: String(form.named_place || '').trim() || null,
  }
}

/** The service's «Más datos» values for what the form holds. */
export function moreValues(form) {
  const value = Number(form.discount_value) || 0
  const percent = form.discount_kind !== 'amount'
  return {
    transaction_date: form.transaction_date || null,
    taxes_and_charges: form.taxes_and_charges || null,
    shipping_rule: form.shipping_rule || null,
    apply_discount_on: form.apply_discount_on || 'Grand Total',
    additional_discount_percentage: percent ? value : 0,
    discount_amount: percent ? null : value,
    payment_terms_template: form.payment_terms_template || null,
    // Formatted notes are Desk's: never sent from here.
    terms: form.terms_rich ? undefined : String(form.terms || '').trim(),
    ignore_pricing_rule: form.ignore_pricing_rule ? 1 : 0,
    ...orderDataValues(form),
  }
}

/** A new supplier brings its own contact and address when the purchase is saved: the previous supplier's are dropped from the form and never sent. */
export function forgetSupplierData(form) {
  for (const key of ['contact_person', 'supplier_address']) {
    form[key] = ''
    form[`${key}_label`] = ''
  }
  form.more_base = {
    ...(form.more_base || {}),
    contact_person: null,
    supplier_address: null,
  }
}

/** Another company: its addresses, project and cost center are the old company's, so they go (and the save clears them). */
export function forgetCompanyData(form) {
  for (const key of [
    'shipping_address',
    'billing_address',
    'project',
    'cost_center',
  ]) {
    if ((form.restricted || []).includes(key)) continue
    form[key] = ''
    form[`${key}_label`] = ''
  }
}

/** The hero and the bolt's changes of a confirmed purchase, from the service's `changes`. */
export const CHANGE_ICONS = {
  lines: 'lucide-pencil',
  details: 'lucide-calendar-check',
  hold: 'lucide-pause',
  resume: 'lucide-play',
  close: 'lucide-lock',
  reopen: 'lucide-lock-open',
}

/** Only the «Más datos» the worker changed travel, so a save never puts back what someone else set meanwhile, nor what a new supplier just brought. */
export function morePayload(form) {
  const now = moreValues(form)
  const base = form.more_base || moreValues(moreFrom())
  const out = {}
  for (const [key, value] of Object.entries(now)) {
    if (value === undefined) continue
    if (JSON.stringify(value) !== JSON.stringify(base[key])) out[key] = value
  }
  return out
}

/** Editor rows → the allowlisted payload the service accepts. */
export function orderPayload(form) {
  return {
    ...(form.name ? { name: form.name, modified: form.modified } : {}),
    ...(form.name && Number.isInteger(form.row_total)
      ? { row_total: form.row_total }
      : {}),
    supplier: form.supplier || null,
    company: form.company || null,
    schedule_date: form.schedule_date || null,
    set_warehouse: form.set_warehouse || null,
    ...morePayload(form),
    items: form.items.map((row) => ({
      ...(row.name ? { name: row.name } : {}),
      item_code: row.item_code,
      qty: Number(row.qty),
      ...(row.uom ? { uom: row.uom } : {}),
      ...(given(row.rate) ? { rate: Number(row.rate) } : {}),
      // A saved line whose «% desc.» was emptied goes back to no discount.
      ...(given(row.discount_percentage) ||
      (row.name && row.discount_percentage === '')
        ? { discount_percentage: Number(row.discount_percentage) || 0 }
        : {}),
      ...(row.warehouse ? { warehouse: row.warehouse } : {}),
    })),
  }
}

/** A line whose discount the supplier's automatic discount sets on every save (ERPNext Pricing Rules): its «% desc.» is not the worker's to type. */
export function ruleLocked(row, form) {
  return Boolean(row.rules?.length) && !form.ignore_pricing_rule
}

/** What still blocks a save, as field keys, so the editor can point at them. */
export function missingFields(form) {
  const missing = []
  if (!form.supplier) missing.push('supplier')
  if (!form.company) missing.push('company')
  if (!form.schedule_date) missing.push('schedule_date')
  if (!form.set_warehouse && form.items.some((row) => !row.warehouse))
    missing.push('warehouse')
  if (!form.items.length) missing.push('items')
  if (form.items.some((row) => !(Number(row.qty) > 0))) missing.push('qty')
  if (
    form.items.some(
      (row) =>
        given(row.discount_percentage) &&
        !(
          Number(row.discount_percentage) >= 0 &&
          Number(row.discount_percentage) <= 100
        ),
    )
  )
    missing.push('discount')
  return missing
}

export const MISSING_LABELS = Object.freeze({
  supplier: 'supplier',
  company: 'company',
  schedule_date: 'delivery date',
  warehouse: 'destination warehouse',
  items: 'items',
  qty: 'quantities above zero',
  discount: 'line discounts from 0 to 100 %',
})

const DRAFT_PREFIX = 'muelle:compras:draft:'
/** Unsaved editor input survives a reload of this tab (purged on logout with the other `muelle:` keys); it is never sent on its own. */
export function saveDraft(key, form) {
  try {
    sessionStorage.setItem(
      DRAFT_PREFIX + key,
      JSON.stringify({ at: Date.now(), form }),
    )
  } catch {
    /* storage is a convenience */
  }
}
export function loadDraft(key) {
  try {
    const value = JSON.parse(
      sessionStorage.getItem(DRAFT_PREFIX + key) || 'null',
    )
    return value && value.form ? value : null
  } catch {
    return null
  }
}
export function clearDraft(key) {
  try {
    sessionStorage.removeItem(DRAFT_PREFIX + key)
  } catch {
    /* ignore */
  }
}

/** Every row page of one order, so review, comparison and recovery never work from the first page alone. */
export async function loadWholeOrder(api, name, limit = 5000) {
  let payload = await api('order', { name })
  let rows = payload.rows || []
  while (payload.rows_scope?.has_more && rows.length < limit) {
    const next = await api('order', { name, row_start: rows.length })
    if (!next.rows?.length) break
    rows = rows.concat(next.rows)
    payload = { ...payload, rows_scope: next.rows_scope }
  }
  return { ...payload, rows, complete: !payload.rows_scope?.has_more }
}

/** The single destination applies to every row that followed the previous one (or had none); a row sent elsewhere on purpose keeps its warehouse. */
export function followDestination(items, previous, next) {
  for (const row of items) {
    if (!row.warehouse || row.warehouse === previous) row.warehouse = next || ''
  }
  return items
}

/** «Reapply my changes» on top of the current version. */
export function reapplyRows(items, currentRows) {
  const live = new Set(currentRows.map((row) => row.name))
  const kept = []
  const dropped = []
  for (const row of items) {
    if (!row.name || live.has(row.name)) kept.push(row)
    else if (row.material_request) dropped.push(row)
    else kept.push({ ...row, name: '' })
  }
  return { items: kept, dropped }
}

const PENDING_PREFIX = 'muelle:compras:pending:'
/** A creation sent but not yet confirmed: its request id and the exact payload are stored BEFORE dispatch, so a reload asks the server about the same operation instead of creating a second purchase. */
export function rememberPendingSave(key, operation) {
  try {
    sessionStorage.setItem(
      PENDING_PREFIX + key,
      JSON.stringify({ ...operation, at: operation.at || Date.now() }),
    )
  } catch {
    /* the in-memory id still covers retries in this page */
  }
}
export function pendingSave(key) {
  try {
    const value = JSON.parse(
      sessionStorage.getItem(PENDING_PREFIX + key) || 'null',
    )
    return value && value.request_id && value.data ? value : null
  } catch {
    return null
  }
}
export function forgetPendingSave(key) {
  try {
    sessionStorage.removeItem(PENDING_PREFIX + key)
  } catch {
    /* ignore */
  }
}

/** Create (or re-ask about) a new purchase: one operation per form until the server answers. */
export async function createOrder(api, key, form) {
  const operation = pendingSave(key) || {
    request_id: requestId(),
    data: orderPayload(form),
  }
  rememberPendingSave(key, operation)
  try {
    const result = await api('save_order', {
      request_id: operation.request_id,
      data: operation.data,
    })
    forgetPendingSave(key)
    return {
      ...result,
      resent:
        JSON.stringify(operation.data) !== JSON.stringify(orderPayload(form)),
    }
  } catch (error) {
    if (!outcomeUnknown(error)) forgetPendingSave(key)
    throw error
  }
}

// ── Power worklist: URL state, keyboard, the next step from the list, bulk ─
// Agenda/Cobranza standard: the URL is the list's state (list, search,
// focused purchase), the keyboard works the list and starts each step of the
// chain (confirm → receive in Escáner → register the supplier's bill), and
// several prepared purchases are confirmed in one go with one result each.

// Receiving (Escáner saves its draft receipt), billing and requests all change
// what each queue shows.
export const LIVE_DOCTYPES = Object.freeze([
  'Purchase Order',
  'Material Request',
  'Purchase Receipt',
  'Purchase Invoice',
])
// The Compras list also follows bill captures: they are rows of Facturas.
export const LIST_LIVE_DOCTYPES = Object.freeze([
  ...LIVE_DOCTYPES,
  'Captura Contable',
])

/** The queue's state, read from the URL (the URL is the state). */
export function queueState(query = {}) {
  const segment = normalizeSegment(textParam(query.segment))
  return {
    segment,
    chip: normalizeChip(segment, textParam(query.chip)),
    q: textParam(query.q),
    foco: textParam(query.foco),
  }
}

/** Scroll memory is per list (its filters), never per focused purchase. */
export function listMemoryKey(query = {}) {
  const s = queueState(query)
  return `muelle:compras:list:${s.segment}|${s.q}${s.chip ? `|${s.chip}` : ''}`
}

/** `/compras?…` for a query: the record keeps it to come back to the same row. */
export function listHref(query = {}) {
  return pathWithQuery('/compras', query)
}

/** A row's key in a mixed list (orders and requests; orders, receipts, captures and bills). */
export function rowKey(row) {
  return `${row.doctype || (row.kind === 'solicitud' ? 'Material Request' : 'Purchase Order')}:${row.name}`
}

export const QUEUE_VERBS = Object.freeze({
  o: 'confirm',
  r: 'receive',
  f: 'bill',
  p: 'pay',
})
export const QUEUE_KEYS = listKeys(QUEUE_VERBS)
export const RECORD_KEYS = Object.freeze({
  o: 'confirm',
  r: 'receive',
  f: 'bill',
  escape: 'back',
})

/** The queue's own keys for the Alt+H sheet: only what this worker may do. */
export function queueShortcuts(caps = {}) {
  return [
    caps.confirm && {
      id: 'compras.confirm',
      keys: ['o'],
      description: 'Review and confirm the purchase',
    },
    caps.receive && {
      id: 'compras.receive',
      keys: ['r'],
      description: 'Receive',
    },
    {
      id: 'compras.bill',
      keys: ['f'],
      description: "Register the supplier's bill",
    },
    {
      id: 'compras.pay',
      keys: ['p'],
      description: 'Pay the bill',
    },
  ].filter(Boolean)
}

/** The order's page keys: the queue's, less paying (an order is no bill). */
export function recordShortcuts(caps = {}) {
  return [
    ...queueShortcuts(caps).filter((s) => s.id !== 'compras.pay'),
    { id: 'compras.back', keys: ['escape'], description: 'Back to the list' },
  ]
}

const isOrder = (row) =>
  row?.kind !== 'solicitud' &&
  row?.doctype !== 'Material Request' &&
  !['factura', 'captura', 'recepcion'].includes(row?.kind)

/** What each key does on a Facturas row: the verbs of its own steps. */
const FACTURA_VERBS = Object.freeze({
  bill: ['registrar', 'pedir_registro', 'facturar', 'revisar'],
  receive: ['recibir', 'abrir_recepcion'],
  pay: ['pagar', 'pedir_pago'],
})

/** The step a key starts on a bill, receipt or capture row: its lit step when the key names it, else what comes first on that row. */
function facturaStep(row, verb) {
  const next = row.next
  if (!next)
    return { kind: 'done', text: tr('Nothing left to do on this bill.') }
  if ((FACTURA_VERBS[verb] || []).includes(next.verb))
    return { kind: 'go', step: next.verb, label: next.label }
  return {
    kind: 'next',
    step: next.verb,
    label: next.label,
    text: tr('First on this row: {0}', [next.label]),
  }
}

/** What a verb does on a row: go ahead (`kind: 'go'`) or the reason with the step that comes first (`kind` names it: open the request, confirm, receive). */
export function rowStep(row, verb, { caps = {}, scanner = null } = {}) {
  if (!row) return { kind: 'none' }
  if (['factura', 'captura', 'recepcion'].includes(row.kind)) {
    if (verb === 'confirm')
      return {
        kind: 'done',
        text: tr(
          'Only a purchase order is confirmed; this row waits for {0}.',
          [row.next?.label || tr('nothing')],
        ),
      }
    return facturaStep(row, verb)
  }
  if (verb === 'pay')
    return {
      kind: isOrder(row) ? 'bills' : 'open',
      text: tr('Purchases are paid through their bills.'),
    }
  if (!isOrder(row))
    return {
      kind: 'open',
      text: tr(
        'A purchase request becomes a purchase first. Open it to prepare one.',
      ),
    }
  const docstatus = Number(row.docstatus)
  if (verb === 'confirm') {
    if (docstatus !== 0)
      return { kind: 'done', text: tr('This purchase is already confirmed.') }
    if (!caps.confirm)
      return {
        kind: 'handoff',
        action: 'confirm',
        text: tr(
          'Confirming purchases is for whoever may confirm them. Ask for it.',
        ),
      }
    return { kind: 'go' }
  }
  if (docstatus === 0)
    return {
      kind: 'confirm',
      text: tr(
        'Confirm this purchase first; then it can be received and billed.',
      ),
    }
  if (docstatus === 2)
    return { kind: 'done', text: tr('This purchase is cancelled.') }
  if (verb === 'receive') {
    if (Number(row.per_received || 0) >= 100)
      return { kind: 'done', text: tr('Everything on this purchase arrived.') }
    if (['Closed', 'On Hold'].includes(row.status))
      return {
        kind: 'open',
        text: tr('This purchase is on hold or closed; it cannot be received.'),
      }
    if (!caps.receive)
      return {
        kind: 'handoff',
        action: 'receive_access',
        text: tr('You cannot register receipts yet. Ask for access.'),
      }
    if (scanner && !scanner.ready)
      return {
        kind: 'handoff',
        action: 'receive_access',
        text: scanner.reason || tr('Escáner is not ready for your user.'),
      }
    return { kind: 'go' }
  }
  if (verb === 'bill') {
    if (Number(row.per_billed || 0) >= 100)
      return {
        kind: 'bills',
        text: tr('This purchase is billed. Its bills are in Gastos.'),
      }
    if (Number(row.per_received || 0) <= 0)
      return {
        kind: 'receive',
        text: tr('Nothing has arrived yet. Receive it first.'),
      }
    return { kind: 'go' }
  }
  return { kind: 'none' }
}

/** Which selected rows «Confirmar» can confirm: prepared purchases (drafts). */
export function bulkConfirmPlan(rows = []) {
  const ready = []
  const skipped = []
  for (const row of rows) {
    const step = rowStep(row, 'confirm', { caps: { confirm: true } })
    if (step.kind === 'go') ready.push(row)
    else skipped.push({ row, reason: step.text })
  }
  return { ready, skipped }
}

/** The phone pill's one word for a step, so the row's name keeps its width: the verb decides, not the sentence the row says elsewhere. */
const PILL_WORD = Object.freeze({
  confirm: 'Review',
  receive: 'Receive',
  recibir: 'Receive',
  abrir_recepcion: 'Continue',
  facturar: 'Register',
  registrar: 'Register',
  pedir_registro: 'Ask',
  revisar: 'Review',
  pagar: 'Pay',
  pedir_pago: 'Ask',
  open: 'Prepare',
})

/** The lit step of a row as the phone's trailing pill (and the desktop «Paso»): a Facturas row's own next step; an order's or request's first action. `short` is the pill's one word. */
export function stepPill(row, caps = {}) {
  if (!row) return null
  if (row.next) return withShort(row.next.verb, row.next.label)
  // A bill, capture or receipt with nothing left to do (History) has no step.
  if (['factura', 'captura', 'recepcion'].includes(row.kind)) return null
  if (row.kind === 'solicitud' || row.doctype === 'Material Request')
    return withShort('open', tr('Prepare purchase'))
  const docstatus = Number(row.docstatus)
  if (docstatus === 0) return withShort('confirm', tr('Review and confirm'))
  if (
    docstatus === 1 &&
    Number(row.per_received || 0) < 100 &&
    !['Closed', 'On Hold'].includes(row.status)
  )
    return row.in_receipt
      ? {
          verb: 'receive',
          label: tr('Continue receiving'),
          short: tr('Continue'),
        }
      : withShort('receive', tr('Receive'))
  if (
    docstatus === 1 &&
    Number(row.per_received || 0) > 0 &&
    Number(row.per_billed || 0) < 100 &&
    caps.bills !== false
  )
    return withShort('facturar', tr("Register the supplier's bill"))
  return null
}

/** A step with the pill's word: the verb's own, else the sentence up to its first space. */
function withShort(verb, label) {
  const word = PILL_WORD[verb]
  return {
    verb,
    label,
    short: word ? tr(word, null, CTX) : label.split(' ')[0],
  }
}

/** The key a pill's verb answers to (the row's buttons and the phone pill share it). */
export const VERB_KEYS = Object.freeze({
  confirm: 'O',
  receive: 'R',
  recibir: 'R',
  abrir_recepcion: 'R',
  facturar: 'F',
  registrar: 'F',
  pedir_registro: 'F',
  revisar: 'F',
  pagar: 'P',
  pedir_pago: 'P',
})

/** Which selected Facturas rows bulk «Registrar» takes: draft bills only. */
export function bulkRegisterPlan(rows = []) {
  const ready = []
  const skipped = []
  for (const row of rows) {
    if (row.kind === 'factura' && Number(row.docstatus) === 0) ready.push(row)
    else
      skipped.push({
        row,
        reason: tr('Only draft bills are registered together.'),
      })
  }
  return { ready, skipped }
}
