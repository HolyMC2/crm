import { reactive } from 'vue'
import { toast } from 'frappe-ui'
import { errorText } from '@/utils/errorText'
import { comprasApi, money, outcomeUnknown, requestId } from './useCompras'
import { offerUndo } from './powerUndo'
import { useTapWrites } from './useTapWrites'
import { claimsSegmentShown, defaultSegment } from './useGastosEmpleados'
import { errorKind } from '@/utils/contactos'
import { listKeys, pathWithQuery, textParam } from '@/utils/powerList'
import { createModuleBoot } from '@/utils/moduleBoot'

// Gastos: what the shop owes its suppliers, registered and paid from the bank.
// The native Purchase Invoice is the bill and the native Payment Entry the
// payment; Doco's payables service owns every read and write. Pure helpers
// live here so the pages and tests share them.

function tr(message, replace, context = null) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

const SERVICE = 'doco.workspaces.payables'
// Translation context: short generic words stay Gastos-only in the catalog.
export const CTX = 'Gastos'

export { money, outcomeUnknown, requestId }

/** POST to the Gastos service; a refusal keeps the server's message and type. */
export function gastosApi(method, args = {}) {
  return comprasApi(
    method.includes('.') ? method : `${SERVICE}.${method}`,
    args,
  )
}

const gastosBootCache = createModuleBoot('gastos', () =>
  gastosApi('crm.api.gastos.get_capabilities'),
)
export const gastosBoot = gastosBootCache.boot
/** Gastos capability, kept like the shell boot (utils/moduleBoot.js). */
export const loadGastosBoot = gastosBootCache.load

export const SEGMENTS = Object.freeze([
  { value: 'por-pagar', label: 'To pay', icon: 'credit-card' },
  { value: 'por-registrar', label: 'To register', icon: 'file-text' },
  // Employees' expenses: their own claims, approvals, reimbursements, advances.
  { value: 'empleados', label: 'From employees', icon: 'users' },
])
const BILL_SEGMENTS = ['por-pagar', 'por-registrar']
export const CHIPS = Object.freeze([
  { value: '', label: 'All' },
  { value: 'vencidas', label: 'Overdue' },
  { value: 'semana', label: 'This week' },
])
export function segmentLabel(value) {
  return tr(
    SEGMENTS.find((s) => s.value === value)?.label || 'To pay',
    null,
    CTX,
  )
}
/** The segments this worker sees: bills for bill readers, «De empleados» where claims work (or its guard explains why they do not). */
export function visibleSegments(boot) {
  const bills = !boot || Boolean(boot.capabilities?.read)
  return SEGMENTS.filter((s) =>
    BILL_SEGMENTS.includes(s.value) ? bills : claimsSegmentShown(boot),
  )
}
export function normalizeSegment(value, boot) {
  return visibleSegments(boot).some((s) => s.value === value)
    ? value
    : defaultSegment(boot)
}
export function normalizeChip(segment, value) {
  return segment === 'por-pagar' && CHIPS.some((c) => c.value === value)
    ? value
    : ''
}

/** Por registrar's one create door, for whom may create a bill: the engine's supplier-invoice form, with the way back to this queue. */
export function createTo(segment, capabilities) {
  if (segment !== 'por-registrar' || !capabilities?.create) return null
  return {
    path: '/documentos/facturas-proveedor/nuevo',
    query: {
      return_to: '/crm/gastos?segment=por-registrar',
      return_label: 'Gastos',
    },
  }
}

/** The query that reopens a queue exactly as it was (segment, chip, search, order). */
export function queueQuery({ segment, chip, q, po } = {}) {
  const query = {}
  if (po) query.po = po
  else {
    if (segment && segment !== 'por-pagar') query.segment = segment
    if (chip) query.chip = chip
  }
  if (q) query.q = q
  return query
}

/** «Paid 400 of 1,000» on a submitted bill; empty on a draft. */
export function paidLabel(doc) {
  if (!doc || Number(doc.docstatus) !== 1) return ''
  const total = money(doc.total, doc.currency)
  const paid = Number(doc.paid || 0)
  if (Number(doc.outstanding_amount || 0) <= 0)
    return tr('Paid in full · {0}', [total])
  return paid > 0
    ? tr('Paid {0} of {1}', [money(paid, doc.currency), total])
    : tr('Nothing paid of {0}', [total])
}

/** A submitted bill with some, but not all, of it paid. */
export function partlyPaid(doc) {
  return (
    Number(doc?.docstatus) === 1 &&
    Number(doc?.paid || 0) > 0 &&
    Number(doc?.outstanding_amount || 0) > 0
  )
}

/** Due-date wording relative to the site's today (both ISO dates). */
export function dueLabel(dueDate, today) {
  if (!dueDate) return ''
  if (!today) return tr('Due {0}', [dueDate])
  const days = Math.round(
    (Date.parse(`${dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) /
      86400000,
  )
  if (days < 0)
    return days === -1
      ? tr('Overdue since yesterday')
      : tr('Overdue {0} days', [-days])
  if (days === 0) return tr('Due today')
  if (days === 1) return tr('Due tomorrow')
  return tr('Due in {0} days', [days])
}

export function statusLabel(doc) {
  if (Number(doc?.docstatus) === 0) return tr('Draft', null, CTX)
  if (Number(doc?.docstatus) === 2) return tr('Cancelled', null, CTX)
  if (Number(doc?.outstanding_amount || 0) <= 0) return tr('Paid', null, CTX)
  if (doc?.on_hold) return tr('On hold', null, CTX)
  if (doc?.overdue) return tr('Overdue', null, CTX)
  return Number(doc?.paid || 0) > 0
    ? tr('Partly paid', null, CTX)
    : tr('To pay', null, CTX)
}

/** Bank side of a payment: matched in Contador, or still waiting for the bank. */
export function bankLabel(payment) {
  return payment?.reconciled
    ? tr('Reconciled')
    : tr('Waiting for the bank movement')
}

/** Contador's bank screen for this payment, with the way back to this bill. */
export function bankUrl(payment, bill) {
  const query = new URLSearchParams({
    review: payment,
    return_to: `/crm/gastos/factura/${encodeURIComponent(bill)}`,
    return_label: 'Gastos',
  })
  return `/contador/bancos?${query}`
}

/** Compras' order → its bills in Gastos. */
export function orderBillsRoute(order) {
  return { name: 'Gastos', query: { po: order } }
}

/** Whether a reference is required: bank transfers need one, cash does not. */
export function needsReference(account) {
  return account?.type === 'Bank'
}

/** Whether this account pays a bill owed in another currency, so the bank side needs an exchange rate. */
export function needsRate(account, options) {
  return Boolean(
    account && options?.exchange_rate && account.currency !== options.currency,
  )
}

/** What leaves the bank at the rate shown, in the account's currency. */
export function bankSide(form, options) {
  const account = options?.accounts?.find((a) => a.account === form.account)
  if (!needsRate(account, options)) return null
  const rate = Number(form.exchange_rate)
  const amount = Number(form.amount)
  if (!(rate > 0) || !(amount > 0)) return null
  return {
    amount: Math.round(amount * rate * 100) / 100,
    currency: account.currency,
  }
}

/** What still blocks «Pagar», as field keys, so the form can point at them. */
export function payMissing(form, options) {
  const missing = []
  const account = options?.accounts?.find((a) => a.account === form.account)
  if (!account) missing.push('account')
  const amount = Number(form.amount)
  if (!(amount > 0)) missing.push('amount')
  if (needsRate(account, options) && !(Number(form.exchange_rate) > 0))
    missing.push('exchange_rate')
  if (needsReference(account) && !String(form.reference_no || '').trim())
    missing.push('reference_no')
  if (!form.reference_date) missing.push('reference_date')
  if (!form.posting_date) missing.push('posting_date')
  return missing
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
      title: tr('Someone else changed this bill'),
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

const PENDING_PREFIX = 'muelle:gastos:pending:'
// Pending payments this page could not store (storage full or blocked): kept
// here, so «Comprobar resultado» still asks about the same one until a reload.
const pendingHere = new Map()
/** A payment sent but not yet confirmed: its request id and exact payload are stored BEFORE dispatch, so a reload or retry asks about the same payment instead of paying twice. */
export function pendingPayment(bill) {
  try {
    const value = JSON.parse(
      sessionStorage.getItem(PENDING_PREFIX + bill) || 'null',
    )
    if (value && value.request_id && value.data) return value
  } catch {
    /* storage refused: the copy kept here */
  }
  return pendingHere.get(bill) || null
}
function rememberPayment(bill, operation) {
  try {
    sessionStorage.setItem(PENDING_PREFIX + bill, JSON.stringify(operation))
    pendingHere.delete(bill)
  } catch {
    pendingHere.set(bill, operation)
  }
}
export function forgetPayment(bill) {
  pendingHere.delete(bill)
  try {
    sessionStorage.removeItem(PENDING_PREFIX + bill)
  } catch {
    /* ignore */
  }
}

/** The books date and how it was paid, sent only when set: an old pending payment replays with exactly what it first sent. */
export function booksFields(form) {
  const out = {}
  if (form.posting_date) out.posting_date = form.posting_date
  if (form.mode_of_payment) out.mode_of_payment = form.mode_of_payment
  return out
}

/** A mode of payment for an account: the bill's own, else the account's only one. */
export function defaultMode(options, account, fixed) {
  if (fixed) return fixed
  const modes = options?.modes?.[account] || []
  return modes.length === 1 ? modes[0] : ''
}

/** How far an amount lands from the balance, when the payer may close it by rounding (`options.rounding`, company currency only); 0 otherwise. */
export function roundingGap(amount, options) {
  const slack = Number(options?.rounding) || 0
  if (!slack || amount === '' || amount == null) return 0
  const gap = Math.abs(
    Math.round((Number(amount) - Number(options.outstanding_amount)) * 100) /
      100,
  )
  return gap > 0 && gap <= slack ? gap : 0
}

/** The payment a tap sends: the one this bill still has pending (sent, never answered), else a new request id with what was typed. */
export function paymentOperation(bill, form) {
  return (
    pendingPayment(bill) || {
      request_id: requestId(),
      data: {
        name: bill,
        account: form.account,
        amount: Number(form.amount),
        reference_no: String(form.reference_no || '').trim(),
        reference_date: form.reference_date,
        exchange_rate: Number(form.exchange_rate) || 0,
        ...booksFields(form),
        // «Cerrar la diferencia»: only when the payer marked it.
        ...(form.round_off ? { round_off: 1 } : {}),
      },
    }
  )
}

/** «Pagar»: one operation per payment until the server answers; an unknown outcome keeps the request id so the retry replays instead of paying again. `operation` is the caller's, kept in memory across its resends. */
export async function payBill(api, bill, form, extra = {}, operation = null) {
  operation ||= paymentOperation(bill, form)
  rememberPayment(bill, operation)
  try {
    const result = await api('pay', {
      request_id: operation.request_id,
      ...operation.data,
      ...extra,
    })
    forgetPayment(bill)
    return result
  } catch (error) {
    if (!outcomeUnknown(error)) forgetPayment(bill)
    throw error
  }
}

// «Pagar» answers at the tap: the sheet closes, the bill reads «Pagando…» and
// its payment queues behind the others (one at a time, in the order tapped).
// The answer patches what is on screen; nothing is read again for it.
const payWrites = useTapWrites()
/** Bills whose payment (or its undo) this tab is saving: bill → { kind, amount, currency, after }. */
export const paying = reactive(new Map())
// What a refused payment had typed, and why, until that bill is paid.
const keptPayments = new Map()
// A lost answer is asked again with the same request id, after these waits.
export const RESEND_MS = Object.freeze([1000, 3000, 8000])
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** The amount a payment leaves owing, to the cent and never below zero. */
export function owedAfter(owed, amount) {
  return Math.max(Math.round((Number(owed) - Number(amount)) * 100) / 100, 0)
}

/** What a refused payment of this bill had typed, with the reason, once: the sheet reopens on it. */
export function keptPayment(bill) {
  const kept = keptPayments.get(bill)
  if (!kept) return null
  const problem = kept.problem
  kept.problem = null
  return { form: kept.form, problem }
}

/** «Pagando…», «Aplicando…» or «Deshaciendo…»: what a bill saving here reads. */
export function savingWord(kind) {
  if (kind === 'undo') return tr('Undoing…')
  return kind === 'credit' ? tr('Applying…') : tr('Paying…')
}

// Names whose payment's answer a page painted (the bill, its payment): their
// realtime echo is not read again for a moment. A copy the answer did not
// paint still reads it.
const ownNames = new Map()
const OWN_MS = 3000
/** A page painted this payment's answer: its echo is skipped for a moment. */
export function markOwn(...names) {
  const now = Date.now()
  for (const [name, until] of ownNames) if (until <= now) ownNames.delete(name)
  for (const name of names) if (name) ownNames.set(name, now + OWN_MS)
}
const ownNow = (name, now) =>
  (ownNames.get(name) || 0) > now ||
  (paying.has(name) && paying.get(name).kind !== 'undo')
/** A live batch that only announces this tab's own payments (saving, or answered in the last seconds). */
export function isOwnPaymentEcho(batch) {
  if (!batch || batch.full || batch.reason !== 'change') return false
  const names = batch.names || []
  const now = Date.now()
  return names.length > 0 && names.every((n) => ownNow(n, now))
}

// bill → the write generation its last payment (or undo) ended at: a read that
// started before it shows the bill as it was. A refusal changed nothing.
const savedAt = new Map()
const SAVED_KEPT = 50
function noteSaved(bill) {
  savedAt.delete(bill)
  savedAt.set(bill, payWrites.readFrom() + 1)
  if (savedAt.size > SAVED_KEPT) savedAt.delete(savedAt.keys().next().value)
}
/** The generation a read starting now carries (pass it to `paidSince`). */
export function paymentReadFrom() {
  return payWrites.readFrom()
}
/** A read that started at `from` misses this bill's payment: one is saving, or one ended since. */
export function paidSince(bill, from) {
  return paying.has(bill) || (savedAt.get(bill) ?? -1) > from
}

/** One write asked until it answers: a lost answer is asked again after RESEND_MS (the caller keeps its request id; `resend: false` for a write the server cannot replay); resolves to `{ status: done, result }` or `{ status: refused | unknown, error, problem }`. */
export async function resendLost(send, { resend = true } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return { status: 'done', result: await send() }
    } catch (error) {
      const unknown = outcomeUnknown(error)
      if (!unknown || !resend || attempt >= RESEND_MS.length)
        return {
          status: unknown ? 'unknown' : 'refused',
          error,
          problem: problemOf(error),
        }
      await wait(RESEND_MS[attempt])
    }
  }
}

// «Pedir aprobación» answers at the tap: the ask queues here, one at a time in
// the order tapped, and outlives the sheet and the page that sent it.
const askWrites = useTapWrites()
/** One ask (`request_approval`) with the request id of the sheet that sent it, asked again with it while its answer is lost; resolves like resendLost. */
export function sendAsk(rid, args) {
  return askWrites.run(
    () =>
      resendLost(() =>
        gastosApi('request_approval', { request_id: rid, ...args }),
      ),
    { settle: false },
  )
}

// One payment in the queue, asked again while its answer is lost.
function queueWrite(bill, shown, send) {
  paying.set(bill, shown)
  return payWrites.run(
    async () => {
      let status = 'unknown'
      try {
        const answer = await resendLost(send)
        status = answer.status
        // What «Pagar» offered changed with it: read again before it opens.
        if (status === 'done') forgetPayOptions(bill)
        return { bill, ...answer }
      } finally {
        if (status !== 'refused') noteSaved(bill)
        paying.delete(bill)
      }
    },
    { settle: false },
  )
}

/** «Pagar» at the tap: queued with the request id rememberPayment keeps; resolves to `{ bill, status: done | refused | unknown, result, problem }`. A refusal keeps what was typed for this bill. */
export function sendPayment(api, bill, form, { owed, currency, extra } = {}) {
  const typed = { ...form }
  // Built once per tap: every resend carries this request id, stored or not.
  const operation = paymentOperation(bill, typed)
  const amount = Number(operation.data.amount)
  return queueWrite(
    bill,
    { kind: 'pay', amount, currency, after: owedAfter(owed, amount) },
    () => payBill(api, bill, typed, extra, operation),
  ).then((answer) => keepTyped(answer, typed))
}

function keepTyped(answer, form) {
  if (answer.status === 'done') keptPayments.delete(answer.bill)
  else keptPayments.set(answer.bill, { form, problem: answer.problem })
  return answer
}

// The other ways to settle a bill (a bank line, a credit, the safe): one request
// id per way and bill, kept while the answer is unknown.
const settleIds = new Map()
/** «Pagar con este», «Aplicar», «Pagar desde la caja fuerte» at the tap: `run(requestId)` asks the server. A refusal or a lost answer reopens the sheet with why (what was typed for «Pagar» stays). */
export function sendSettle(bill, key, run, shown) {
  const id = `${bill}\u0000${key}`
  if (!settleIds.has(id)) settleIds.set(id, requestId())
  const rid = settleIds.get(id)
  return queueWrite(bill, shown, () => run(rid)).then((answer) => {
    if (answer.status !== 'unknown') settleIds.delete(id)
    if (answer.status === 'done') keptPayments.delete(bill)
    else
      keptPayments.set(bill, {
        form: keptPayments.get(bill)?.form ?? null,
        problem: answer.problem,
      })
    return answer
  })
}

/** «Deshacer» at the tap: the bill reads «Deshaciendo…» until the server says; one request id per tap, kept across its resends. */
export function sendUndo(api, result) {
  const rid = requestId()
  return queueWrite(result.name, { kind: 'undo' }, () =>
    undoPaid(api, result, rid),
  )
}
/** The same, for `runUndo`: its answer, or the server's refusal thrown. */
export async function undoNow(api, result) {
  const answer = await sendUndo(api, result)
  if (answer.status !== 'done') throw answer.error
  return answer.result
}

/** «Pago … guardado» or «Factura … pagada»: what a payment's answer says. */
export function paidMessage(result) {
  return Number(result.outstanding_amount) > 0
    ? tr('Payment {0} saved. {1} still owed.', [
        result.payment_entry,
        money(result.outstanding_amount, result.currency),
      ])
    : tr('Bill {0} paid with {1}', [result.name, result.payment_entry])
}

/** A payment answered after its page moved on: a toast with «Deshacer», or the reason with «Abrir factura» (the bill keeps what was typed). */
export function answerElsewhere(answer, { who = '', open = null } = {}) {
  if (answer.status === 'done') {
    const result = answer.result
    const message = paidMessage(result)
    if (!result?.can_cancel) return toast.success(message)
    return offerUndo(message, () => undoMany([result]))
  }
  const name = who || answer.bill
  toast.error(
    answer.status === 'refused'
      ? tr('{0} was not paid. {1}', [name, answer.problem?.detail || ''])
      : tr('No answer yet about the payment of {0}.', [name]),
    { action: { label: tr('Open bill'), onClick: () => open?.(answer.bill) } },
  )
}

/** Several payments answered after their page moved on: one toast for those paid (one «Deshacer» over them), one per bill not paid. */
export function answersElsewhere(
  answers,
  { who = () => '', open = null } = {},
) {
  const made = answers
    .filter((answer) => answer.status === 'done')
    .map((answer) => answer.result)
  if (made.length === 1)
    answerElsewhere({ status: 'done', result: made[0] }, { open })
  else if (made.length) {
    const message = tr('{0} bills paid', [made.length])
    if (made.every((result) => result.can_cancel))
      offerUndo(message, () => undoMany(made))
    else toast.success(message)
  }
  for (const answer of answers)
    if (answer.status !== 'done')
      answerElsewhere(answer, { who: who(answer.bill), open })
}

/** «Deshacer» of one or more payments: each one is tried; the toast says how many were cancelled and, when one was not, why. */
export async function undoMany(payments, { reload } = {}) {
  try {
    const undone = await Promise.allSettled(
      payments.map((payment) => undoNow(gastosApi, payment)),
    )
    const refused = undone.filter((outcome) => outcome.status === 'rejected')
    const cancelled = undone.length - refused.length
    if (!refused.length)
      toast.success(
        payments.length === 1
          ? tr('Payment {0} cancelled', [payments[0].payment_entry])
          : tr('{0} payments cancelled', [payments.length]),
      )
    else {
      const why = problemOf(refused[0].reason).detail
      toast.error(
        cancelled
          ? tr('{0} of {1} payments cancelled. {2}', [
              cancelled,
              payments.length,
              why,
            ])
          : why,
      )
    }
  } finally {
    await reload?.()
  }
}

// «Pagar»'s options, read before the sheet opens (with the bill, or when its
// row is focused): bill → { version, at, value, promise }.
const optionsCache = new Map()
const OPTIONS_FRESH_MS = 120000
const OPTIONS_KEPT = 50
function freshOptions(bill, version) {
  const entry = optionsCache.get(bill)
  if (!entry || Date.now() - entry.at > OPTIONS_FRESH_MS) return null
  if (version && entry.version && version !== entry.version) return null
  return entry
}
/** Read `pay_options` for a bill once (a fresh copy is reused). */
export function loadPayOptions(bill, version = '') {
  const entry = freshOptions(bill, version)
  if (entry) return entry.promise
  const promise = gastosApi('pay_options', { name: bill })
  const next = { version, at: Date.now(), value: null, promise }
  optionsCache.delete(bill)
  optionsCache.set(bill, next)
  if (optionsCache.size > OPTIONS_KEPT)
    optionsCache.delete(optionsCache.keys().next().value)
  promise.then(
    (value) => (next.value = value),
    () => optionsCache.get(bill) === next && optionsCache.delete(bill),
  )
  return promise
}
/** The options already read for this version of the bill, or null. */
export function cachedPayOptions(bill, version = '') {
  return freshOptions(bill, version)?.value || null
}
/** Read them now (a press on «Pagar»): the sheet opening a moment later reuses this read. */
export function warmPayOptions(bill, version = '') {
  if (bill) loadPayOptions(bill, version).catch(() => {})
}
/** Read them when the page is idle, so «Pagar» opens filled. */
export function prefetchPayOptions(bill, version = '') {
  if (!bill || freshOptions(bill, version)) return
  const idle = globalThis.requestIdleCallback || ((run) => setTimeout(run, 200))
  idle(() => loadPayOptions(bill, version).catch(() => {}))
}
/** Forget one bill's options (or all of them). */
export function forgetPayOptions(bill = '') {
  if (bill) optionsCache.delete(bill)
  else optionsCache.clear()
}

/** The counts after a payment: what is owed in its currency, and the bill out of the counts once nothing is owed. */
export function countsAfterPayment(counts, row, owed) {
  if (!counts || !row) return counts
  const before = Number(row.outstanding_amount || 0)
  const currency = row.owed_currency || row.currency
  const out = {
    ...counts,
    totals: (counts.totals || []).map((t) =>
      t.currency === currency
        ? { ...t, amount: Math.round((t.amount - (before - owed)) * 100) / 100 }
        : t,
    ),
  }
  if (owed <= 0 && before > 0) {
    if (out['por-pagar'] > 0) out['por-pagar'] -= 1
    if (row.overdue && out.vencidas > 0) out.vencidas -= 1
  }
  return out
}

/** A list row as the payment's answer leaves it. */
export function rowAfterPayment(row, result) {
  const owed = Number(result.outstanding_amount || 0)
  return {
    ...row,
    outstanding_amount: owed,
    paid: Math.max(Number(row.total || 0) - owed, 0),
    status: result.status || row.status,
    overdue: Boolean(row.overdue && owed > 0),
  }
}

// Agenda/Cobranza standard: the URL is the list's state (list, chip, order,
// search, focused bill), the keyboard works the list, a payment can be undone
// by whom made it, and several bills are paid in one go with one result each.

export const ACTIONS = 'doco.workspaces.payables'
// A bill changes with its payments; a payment made from another tab or by
// someone else reloads the rows already shown.
export const LIVE_DOCTYPES = Object.freeze([
  'Purchase Invoice',
  'Payment Entry',
])

/** The bill queue's state, read from the URL (the URL is the state). */
export function queueState(query = {}, boot = null) {
  const segment = normalizeSegment(textParam(query.segment), boot)
  return {
    segment,
    chip: normalizeChip(segment, textParam(query.chip)),
    po: textParam(query.po),
    q: textParam(query.q),
    foco: textParam(query.foco),
  }
}

/** Scroll memory is per list (its filters), never per focused bill. */
export function listMemoryKey(query = {}) {
  const s = queueState(query)
  return `muelle:gastos:list:${s.segment}|${s.chip}|${s.po}|${s.q}`
}

/** `/gastos?…` for a query: the record keeps it to come back to the same row. */
export function listHref(query = {}) {
  return pathWithQuery('/gastos', query)
}

export const QUEUE_VERBS = Object.freeze({
  $: 'pay',
  r: 'register',
  a: 'ask',
})
export const QUEUE_KEYS = listKeys(QUEUE_VERBS)
export const RECORD_KEYS = Object.freeze({
  $: 'pay',
  r: 'register',
  a: 'ask',
  escape: 'back',
})

/** The queue's own keys for the Alt+H sheet: only what this worker may do. */
export function queueShortcuts(caps = {}) {
  return [
    {
      id: 'gastos.pay',
      keys: ['$'],
      description: caps.pay ? 'Pay the bill' : 'Ask someone to pay the bill',
    },
    caps.submit && {
      id: 'gastos.register',
      keys: ['r'],
      description: 'Review and register the bill',
    },
    { id: 'gastos.ask', keys: ['a'], description: 'Ask for approval' },
  ].filter(Boolean)
}

/** The bill record's keys. */
export function recordShortcuts(caps = {}) {
  return [
    ...queueShortcuts(caps),
    { id: 'gastos.back', keys: ['escape'], description: 'Back to the list' },
  ]
}

/** What `$` does on a row: pay it, or the reason and the way that resolves it. */
export function payStep(row, caps = {}) {
  if (!row) return { kind: 'none' }
  if (Number(row.docstatus) === 0)
    return {
      kind: 'register',
      text: tr('Register this bill first; then it can be paid.'),
    }
  if (Number(row.docstatus) !== 1 || Number(row.outstanding_amount || 0) <= 0)
    return { kind: 'paid', text: tr('This bill is already paid.') }
  if (row.on_hold)
    return {
      kind: 'held',
      text: tr('This bill is on hold. Open it to see why and release it.'),
    }
  if (!caps.pay)
    return {
      kind: 'ask',
      text: tr('Payments are made by an accounts manager. Ask one to pay it.'),
    }
  return { kind: 'pay' }
}

/** Which selected bills «Pagar» can pay in one go: registered, owing, not held, one company and one owed currency (each payment is the bill's own, in full). */
export function bulkPayPlan(rows = []) {
  const payable = []
  const skipped = []
  for (const row of rows) {
    const step = payStep(row, { pay: true })
    if (step.kind === 'pay') payable.push(row)
    else skipped.push({ row, reason: step.text })
  }
  const groups = new Map()
  for (const row of payable) {
    const key = `${row.company || ''}\u0000${row.owed_currency || row.currency || ''}`
    if (!groups.has(key))
      groups.set(key, {
        key,
        company: row.company || '',
        currency: row.owed_currency || row.currency || '',
        rows: [],
      })
    groups.get(key).rows.push(row)
  }
  const list = [...groups.values()]
  const total = payable.reduce(
    (sum, row) => sum + Math.round(Number(row.outstanding_amount || 0) * 100),
    0,
  )
  return {
    payable,
    skipped,
    groups: list,
    mixed: list.length > 1,
    total: total / 100,
    currency: list.length === 1 ? list[0].currency : '',
  }
}

/** Bulk «Pagar» pays from one account in the bills' own currency (no rate to type). */
export function bulkAccounts(options, currency) {
  return (options?.accounts || []).filter((a) => a.currency === currency)
}

/** What still blocks a bulk payment, as field keys. */
export function bulkPayMissing(form, accounts) {
  const missing = []
  const account = (accounts || []).find((a) => a.account === form.account)
  if (!account) missing.push('account')
  if (needsReference(account) && !String(form.reference_no || '').trim())
    missing.push('reference_no')
  if (!form.reference_date) missing.push('reference_date')
  if (!form.posting_date) missing.push('posting_date')
  return missing
}

/** «Deshacer» of a payment just made: ERPNext cancels it (author only); one made with a bank line is unlinked from that line first; one left in draft (`draft`) is discarded, never once someone confirmed it. */
export function cancelPayment(api, payment, movement = '', draft = false) {
  return api('cancel_payment', {
    request_id: `${payment}:undo`,
    payment_entry: payment,
    ...(movement ? { movement } : {}),
    ...(draft ? { draft: 1 } : {}),
  })
}

/** «Deshacer» of what «Pagar» did: a payment, or the supplier's debit applied to the bill (taken off again). `rid`: the tap's request id, the same on a resend. */
export function undoPaid(api, result, rid = requestId()) {
  if (result?.credit)
    return api('doco.workspaces.factura_compra.undo_credit', {
      request_id: rid,
      name: result.name,
      doctype: result.credit.doctype,
      voucher: result.credit.voucher,
    })
  return cancelPayment(api, result.payment_entry, result.movement || '')
}
