// Recepción in the shell: the draft receipt of a purchase order, counted
// against the order. The same server Escáner uses (scanner_kit documents: the
// code resolves there, a rescan replays by uuid), so nothing of the catalog is
// downloaded and the order page opens it as a route, not a new app.
import { reactive } from 'vue'
import { toast } from 'frappe-ui'
import { matchTokens } from '@/vendor/muelle-shell/contracts/search'
import {
  comprasApi,
  outcomeUnknown,
  problemOf,
  receiptRoute,
  requestId,
} from '@/composables/useCompras'

const NS = 'scanner_kit.api.documents'
const CTX = 'Recepción'
function tr(message, replace, context = null) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

/** One call on the receipt; every answer is the whole receipt (or a scan outcome). */
export function recepcionApi(method, args = {}) {
  return comprasApi(`${NS}.${method}`, { kind: 'PR', ...args })
}

export const loadReceipt = (name) => recepcionApi('doc_detail', { name })
export const setLineQty = (name, row, qty) =>
  recepcionApi('set_line_qty', { name, row, qty })
export const confirmReceipt = (name) => recepcionApi('submit_doc', { name })
/** A scan or a typed code; the uuid makes a lost answer safe to send again. */
export const scanCode = (name, code, { row = null, uuid = requestId() } = {}) =>
  recepcionApi('scan_add_line', {
    name,
    code,
    qty: 1,
    uuid,
    ...(row ? { row } : {}),
  })

const num = (value) => Number(value) || 0

/** The one order line a plain code counts on, answered on the device; null when only the server can tell (a lote or serie, another unit, two rows, not on the order, a code it does not know). */
export function localLine(lines = [], code = '', codes = new Map()) {
  const text = String(code || '').trim()
  if (!text) return null
  const named = (line) => {
    const item = codes.get(line.item_code)
    return (
      Boolean(item) &&
      (line.item_code === text ||
        item.barcodes.some((entry) => entry.barcode === text))
    )
  }
  const found = lines.filter(named)
  if (found.length !== 1) return null
  const [line] = found
  const item = codes.get(line.item_code)
  if (item.batch || item.serial || line.batch_no || line.serials?.length)
    return null
  if (owed(line) === null) return null
  if (line.item_code === text) return line
  const unit = item.barcodes.find((entry) => entry.barcode === text).uom
  return unit && unit !== line.uom ? null : line
}

/** What doc_detail says of each line's item: its barcodes (with their unit) and whether it takes a lote or a serie. */
export function learnCodes(codes, lines = []) {
  for (const line of lines)
    if (Array.isArray(line.barcodes))
      codes.set(line.item_code, {
        barcodes: line.barcodes,
        batch: Boolean(line.has_batch_no),
        serial: Boolean(line.has_serial_no),
      })
  return codes
}

/** What is still owed on the line before this receipt: ordered less earlier receipts. */
export function owed(line) {
  if (line.ordered_qty === undefined || line.ordered_qty === null) return null
  return Math.max(num(line.ordered_qty) - num(line.already_received), 0)
}

/** The line against its order row: missing, complete, over, or not ordered. */
export function lineState(line) {
  const want = owed(line)
  const got = num(line.qty)
  if (want === null)
    return {
      key: 'extra',
      tone: 'neutral',
      text: tr('Not on the order', null, CTX),
    }
  if (got < want)
    return {
      key: 'missing',
      tone: 'neutral',
      text: tr('{0} missing', [fmt(want - got)], CTX),
    }
  if (got === want)
    return { key: 'complete', tone: 'success', text: tr('Complete', null, CTX) }
  return {
    key: 'over',
    tone: 'warning',
    text: tr('{0} more than ordered', [fmt(got - want)], CTX),
  }
}

function fmt(value) {
  return Number.isInteger(value) ? String(value) : String(+value.toFixed(3))
}

/** The page's tally: `counted` goes into stock; `toward` of `expected` fills the order. */
export function tally(lines = []) {
  let counted = 0
  let toward = 0
  let expected = 0
  let missing = 0
  let over = 0
  for (const line of lines) {
    const got = num(line.qty)
    counted += got
    const want = owed(line)
    if (want === null) continue
    expected += want
    toward += Math.min(got, want)
    if (got < want) missing += want - got
    if (got > want) over += got - want
  }
  // The hero counts toward the order: an extra piece is no missing one found.
  if (!expected) toward = counted
  const ratio = expected > 0 ? toward / expected : counted ? 1 : 0
  return {
    counted,
    toward,
    expected,
    missing,
    over,
    ratio,
    complete: expected > 0 && !missing,
  }
}

/** Lines first by what is left to count, then as on the order. */
export function orderedLines(lines = []) {
  const rank = { missing: 0, extra: 1, over: 2, complete: 3 }
  return lines
    .map((line, index) => ({ line, index, state: lineState(line) }))
    .sort(
      (a, b) =>
        (rank[a.state.key] ?? 9) - (rank[b.state.key] ?? 9) ||
        a.index - b.index,
    )
}

/** The field filters the lines as the worker types (name or code, any order). */
export function filterLines(rows, query) {
  const text = String(query || '').trim()
  if (!text) return rows
  return rows.filter(({ line }) =>
    matchTokens(
      text,
      String(line.item_name || ''),
      String(line.item_code || ''),
    ),
  )
}

/** What a scan answer means for the worker. */
export function scanOutcome(result, code) {
  if (!result) return { kind: 'error' }
  if ('unknown_code' in result)
    return {
      kind: 'unknown',
      text: tr(
        'No product has the code «{0}».',
        [result.unknown_code || code],
        CTX,
      ),
    }
  if (result.ambiguous)
    return { kind: 'ambiguous', rows: result.rows || [], code }
  if (result.not_ordered)
    return {
      kind: 'refused',
      text: tr(
        '{0} is not on this order. Nothing was added.',
        [result.not_ordered],
        CTX,
      ),
    }
  if (result.unit_mismatch)
    return {
      kind: 'refused',
      escaner: true,
      text: tr(
        'That label counts in {0} and the order in {1}. Open it in Escáner to count it.',
        [result.code_uom || '', result.row_uom || ''],
        CTX,
      ),
    }
  if (result.serial_conflict)
    return {
      kind: 'refused',
      escaner: true,
      text: tr(
        'Serial {0} is already on another line.',
        [result.serial_conflict],
        CTX,
      ),
    }
  if (result.needs_review || result.review_only)
    return {
      kind: 'refused',
      escaner: true,
      text: tr(
        'This label needs a review in Escáner before it counts.',
        null,
        CTX,
      ),
    }
  return {
    kind: 'applied',
    row: result.touched_row || null,
    replay: Boolean(result.replay),
    counted: result.counted_from || null,
  }
}

// «Recibir»: Recepción opens at the tap and start_receipt prepares the draft
// behind it (the order's open draft is reused, so a retry makes no second
// receipt). The page shows the order from what was on screen until then.
export const NEW_RECEIPT = 'nueva'
const receiving = new Map()

/** Recepción of an order whose receipt is still on its way. */
export function newReceiptRoute(order, list = '') {
  return receiptRoute(NEW_RECEIPT, order, list)
}

/** start_receipt for the order, once: a second caller (the page) gets the same call; `fresh` starts again when the last one already answered. */
export function startReceiving(order, seed = null, { fresh = false } = {}) {
  const known = receiving.get(order)
  if (known?.promise && !(fresh && known.settled)) {
    if (seed) known.seed = seed
    return known
  }
  const entry = {
    // Same id after a lost answer; a definite one frees it.
    request: known?.promise === null ? known.request : requestId(),
    seed: seed || known?.seed || null,
    settled: false,
    promise: null,
  }
  entry.promise = comprasApi('start_receipt', {
    request_id: entry.request,
    name: order,
  }).then(
    (result) => {
      entry.settled = true
      return result
    },
    (error) => {
      entry.settled = true
      if (outcomeUnknown(error)) entry.promise = null
      else receiving.delete(order)
      throw error
    },
  )
  // Recepción awaits it and says why it failed; a refusal that comes before
  // the page is up is not an unhandled one.
  entry.promise.catch(() => {})
  receiving.set(order, entry)
  return entry
}

/** The page took its receipt: the next «Recibir» asks again. */
export function receivedFor(order) {
  receiving.delete(order)
}

// Reactive: a refusal that arrives after the worker went back shows on the screen already open.
export const refusals = reactive(new Map())

/** start_receipt refused: the page goes back and the list or the order shows why. */
export function refuseReceiving(order, problem) {
  receiving.delete(order)
  refusals.set(order, { order, problem })
}

/** The refusal waiting for this order, once. */
export function takeRefusal(order) {
  const found = refusals.get(order) || null
  if (found) refusals.delete(order)
  return found
}

/** What Recepción shows before the receipt arrives: the supplier, and from the order page its lines (ordered against received), keyed by their order row. */
export function seededReceipt(seed = {}, order = '') {
  return {
    name: '',
    preparing: true,
    docstatus: 0,
    party_label: seed?.party_label || '',
    currency: seed?.currency || '',
    grand_total: 0,
    lines: (seed?.lines || []).map((line) => ({ ...line })),
    purchase_order: order,
  }
}

/** The order page's rows as the receipt's lines will be: what is left to receive, at what a draft already counted. */
export function orderSeedLines(rows = [], order = '') {
  return rows
    .filter((row) => num(row.remaining_qty) > 0 || num(row.in_receipt_qty) > 0)
    .map((row) => ({
      row: `seed:${row.name}`,
      source_row: row.name,
      purchase_order: order,
      item_code: row.item_code,
      item_name: row.item_name,
      qty: num(row.in_receipt_qty),
      uom: row.uom,
      stock_uom: row.stock_uom,
      conversion_factor: num(row.conversion_factor) || 1,
      ordered_qty: num(row.qty),
      already_received: num(row.received_qty),
    }))
}

// «Confirmar recepción»: the sheet closes at the tap and the order shows the
// receipt «registrando» while submit_doc posts it behind (stock and GL).
// submit_doc has no request id: after a lost answer or a refusal the
// receipt's own docstatus says whether it posted, so nothing posts twice.
export const registrations = reactive(new Map())
// The app's router, from the pages that show a receipt or its order: an
// outcome the screen shows in place needs no toast.
let appRouter = null
export function followRegistrations(router) {
  appRouter = router || appRouter
}
const LOST_CHECKS = 5
const LOST_WAIT_MS = 3000
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Queue the receipt's confirmation behind `after` (the line writes still on their way). */
export function registerReceipt({
  name,
  order = '',
  party = '',
  after = null,
}) {
  registrations.set(name, {
    name,
    order,
    party,
    state: 'registering',
    message: '',
  })
  run(name, after)
  return registrations.get(name)
}

/** «Volver a intentar»: the receipt's docstatus first, then submit again. A confirmation held by a count that did not save is never sent from here: the worker counts again on the receipt. */
export function retryRegistration(name) {
  const entry = registrations.get(name)
  if (!entry || entry.recount) return
  entry.state = 'registering'
  entry.message = ''
  run(name, null, { check: true })
}

export function dismissRegistration(name) {
  registrations.delete(name)
}

async function posted(name) {
  try {
    return Number((await loadReceipt(name))?.docstatus) === 1
  } catch {
    // A read that fails is no sign of a post: the submit's own answer decides.
    return false
  }
}

async function run(name, after, { check = false } = {}) {
  try {
    if (after) await after
  } catch (error) {
    // A count that did not save: nothing is confirmed over numbers the worker
    // did not see, so only the receipt, read again, confirms it.
    const why = outcomeUnknown(error)
      ? tr(
          'A count got no answer. Check the receipt before confirming.',
          null,
          CTX,
        )
      : said(error)
    return settle(name, 'failed', why, { recount: true })
  }
  if (check && (await posted(name))) return settle(name, 'done')
  try {
    await confirmReceipt(name)
    return settle(name, 'done')
  } catch (error) {
    if (await posted(name)) return settle(name, 'done')
    if (outcomeUnknown(error))
      for (let i = 0; i < LOST_CHECKS; i++) {
        await wait(LOST_WAIT_MS)
        if (await posted(name)) return settle(name, 'done')
      }
    return settle(name, 'failed', said(error))
  }
}

function said(error) {
  const found = problemOf(error)
  return found.detail || found.title
}

function settle(name, state, message = '', { recount = false } = {}) {
  const entry = registrations.get(name)
  if (!entry) return
  entry.state = state
  entry.message = message
  entry.recount = recount
  // The order or the receipt on screen shows it in place.
  const router = appRouter
  const route = router?.currentRoute?.value
  const at = route?.params?.name
  if (
    (route?.name === 'CompraOrden' && entry.order && at === entry.order) ||
    (route?.name === 'CompraRecepcion' && at === name)
  )
    return
  if (state === 'done') {
    dismissRegistration(name)
    return toast.success(
      tr('Receipt from {0} confirmed.', [entry.party], CTX),
      {
        action: entry.order
          ? {
              label: tr('Open purchase'),
              onClick: () =>
                router?.push({
                  name: 'CompraOrden',
                  params: { name: entry.order },
                }),
            }
          : undefined,
      },
    )
  }
  toast.error(
    tr(
      'The receipt from {0} was not confirmed. {1}',
      [entry.party, message],
      CTX,
    ),
    {
      action: {
        label: tr('Open receipt', null, CTX),
        onClick: () => router?.push(receiptRoute(name, entry.order)),
      },
      duration: 12000,
    },
  )
}
