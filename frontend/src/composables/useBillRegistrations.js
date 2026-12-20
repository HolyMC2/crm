import { reactive } from 'vue'
import { toast } from 'frappe-ui'
import {
  gastosApi,
  money,
  outcomeUnknown,
  problemOf,
  requestId,
  resendLost,
} from '@/composables/useGastos'
import {
  dismissRegistration,
  registrationOf,
  registrations,
  upsertRegistration,
} from '@/composables/gastosRegistrations'

// «Registrar» in the background: the request answers after the quick checks
// (doco payables.submit_bill background=1), the worker keeps working, and the
// outcome arrives on `gastos_bill_registration` (realtime) or, when the socket
// missed it, from `payables.registration` (polled while one is pending).

export const REGISTRATION_EVENT = 'gastos_bill_registration'
// Pages that show a bill reload on this window event (detail: the outcome).
export const REGISTRATION_CHANGED = 'gastos:registration'
const POLL_MS = 8000
const DONE_LINGER_MS = 6000

function tr(message, replace) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

// Same id on a retry after an unknown outcome: one registration, never two.
const requests = new Map()
// Bills shown «Registrando…» from the tap whose quick checks have not answered
// in this page: the server knows nothing of them yet, so nobody asks it.
const sending = new Set()

/** Queue the bill's registration. `atTap`: the tray and the bill's row say «Registrando…» before the quick checks answer, and their refusal settles it there with the reason and «Resolver». */
export function registerInBackground(doc, { atTap = false } = {}) {
  return queue(doc, 'submit_bill', { background: 1 }, { atTap })
}

/** «Resolver»: apply the fix a refused registration named (activate the supplier, move the date out of a closed period), then register again. */
export function fixAndRegister(doc, fix, { postingDate = '' } = {}) {
  return queue(doc, 'fix_and_register', { fix, posting_date: postingDate })
}

async function queue(doc, method, args, { atTap = false } = {}) {
  const name = doc.name
  const key = `${method}:${name}:${JSON.stringify(args)}`
  const request = requests.get(key) || requestId()
  requests.set(key, request)
  const entry = {
    name,
    party: doc.party || name,
    total: doc.total,
    currency: doc.currency,
    startedAt: Date.now(),
    state: 'queued',
    message: '',
    fix: null,
  }
  if (atTap) {
    sending.add(name)
    upsertRegistration(entry)
  }
  let result
  try {
    result = await gastosApi(method, {
      request_id: request,
      name,
      modified: doc.modified,
      ...args,
    })
  } catch (error) {
    sending.delete(name)
    const lost = outcomeUnknown(error)
    if (!lost) requests.delete(key)
    // Shown since the tap: a refusal settles it on the row and in the tray,
    // with no toast; a lost answer is decided by the bill's registration state
    // (none: it did not run).
    if (atTap && lost) ensurePolling()
    else if (atTap)
      settle(
        { ...entry, state: 'failed', message: problemOf(error).detail },
        { quiet: true },
      )
    throw error
  }
  sending.delete(name)
  requests.delete(key)
  upsertRegistration(entry)
  if (Number(result?.docstatus) === 1) settle({ ...entry, state: 'done' })
  else ensurePolling()
  return result
}

/** Bills another call queued for registration (Compras' bulk «Registrar»): the tray follows each one like a bill registered from its own page. */
export function trackRegistrations(bills = []) {
  for (const bill of bills)
    upsertRegistration({
      name: bill.name,
      party: bill.party || bill.name,
      total: bill.total,
      currency: bill.currency,
      startedAt: Date.now(),
      state: 'queued',
      message: '',
      fix: null,
    })
  ensurePolling()
}

// «Facturar»: the bill opens at the tap in «Preparando» while its draft is
// made behind it (start_bill for an order, start_receipt_bill for a receipt
// without one; both continue the draft already started, so a resend makes no
// second bill). A lost answer is asked again with the same request id; a
// refusal goes back to where «Facturar» was tapped, which says why.
export const NEW_BILL = 'nueva'
const BILL_FROM = Object.freeze({
  orden: 'doco.workspaces.purchasing.start_bill',
  recepcion: 'doco.workspaces.compras_facturas.start_receipt_bill',
})
const billing = new Map()

/** The bill route's query of a draft still on its way: where it comes from. */
export function newBillQuery(source, kind = 'orden') {
  return { desde: source, de: kind }
}

/** The draft bill of `source` (an order, or a receipt with `kind` «recepcion»), asked once: the bill page gets the same call; `fresh` starts again when the last one already answered. `seed` is what the page shows while it prepares (party_label, currency). */
export function startBilling(
  source,
  kind = 'orden',
  seed = null,
  { fresh = false } = {},
) {
  const known = billing.get(source)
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
  entry.promise = resendLost(() =>
    gastosApi(BILL_FROM[kind] || BILL_FROM.orden, {
      request_id: entry.request,
      name: source,
      ...(kind === 'recepcion' ? {} : { with_bill: 1 }),
    }),
  ).then((answer) => {
    entry.settled = true
    if (answer.status === 'done') return answer.result
    if (answer.status === 'unknown') entry.promise = null
    else billing.delete(source)
    throw answer.error
  })
  // The bill page awaits it and says why it failed; a refusal that comes
  // before the page is up is not an unhandled one.
  entry.promise.catch(() => {})
  billing.set(source, entry)
  return entry
}

/** The page took its bill: the next «Facturar» asks again. */
export function billedFor(source) {
  billing.delete(source)
}

// Reactive: a refusal that arrives after the worker went back shows on the screen already open.
export const billRefusals = reactive(new Map())

/** The draft bill was refused: the page goes back and the list or the order shows why. */
export function refuseBilling(source, problem) {
  billing.delete(source)
  billRefusals.set(source, { source, problem })
}

/** The refusal waiting for this order or receipt, once. */
export function takeBillRefusal(source) {
  const found = billRefusals.get(source) || null
  if (found) billRefusals.delete(source)
  return found
}

let router = null
let listening = null
let pollTimer = null

/** Once per page, from the tray: realtime, the poll fallback, reconnects. */
export function watchRegistrations({ socket, router: appRouter } = {}) {
  router = appRouter || router
  if (socket && socket !== listening) {
    listening = socket
    socket.on(REGISTRATION_EVENT, (payload) => {
      if (registrationOf(payload?.name)) settle(payload)
      else announce(payload)
    })
  }
  if (typeof window !== 'undefined' && !watchRegistrations.wired) {
    watchRegistrations.wired = true
    window.addEventListener('socket:reconnected', poll)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'hidden') poll()
    })
  }
  poll()
  ensurePolling()
}

function pending() {
  return registrations.value.filter(
    (row) => row.state === 'queued' && !sending.has(row.name),
  )
}

function ensurePolling() {
  if (pollTimer || !pending().length) return
  pollTimer = setInterval(() => {
    if (!pending().length) {
      clearInterval(pollTimer)
      pollTimer = null
      return
    }
    if (document.visibilityState !== 'hidden') poll()
  }, POLL_MS)
}

async function poll() {
  for (const row of pending()) {
    try {
      const status = await gastosApi('registration', { name: row.name })
      if (status.state === 'done' || status.state === 'failed')
        settle({ ...row, ...status })
      else if (status.state === 'none')
        // Lost: no job holds it and nothing was recorded (a worker restart).
        settle({
          ...row,
          state: 'failed',
          message: tr('The registration did not run. Try again.'),
        })
    } catch (error) {
      const problem = problemOf(error)
      // Offline: ask again on the next round. Gone or not readable: say so.
      if (problem.kind !== 'offline')
        settle({ ...row, state: 'failed', message: problem.detail })
    }
  }
}

function settle(payload, { quiet = false } = {}) {
  const row = registrationOf(payload?.name)
  if (!row || row.state !== 'queued') return
  const outcome = {
    ...row,
    party: payload.party || row.party,
    total: payload.total ?? row.total,
    currency: payload.currency || row.currency,
    state: payload.state,
    message: payload.message || '',
    fix: payload.fix || null,
    endedAt: Date.now(),
  }
  upsertRegistration(outcome)
  announce(outcome)
  if (!quiet) say(outcome)
  if (outcome.state === 'done')
    setTimeout(() => {
      if (registrationOf(outcome.name)?.state === 'done')
        dismissRegistration(outcome.name)
    }, DONE_LINGER_MS)
}

function announce(outcome) {
  if (typeof window === 'undefined' || !outcome?.name) return
  window.dispatchEvent(
    new CustomEvent(REGISTRATION_CHANGED, { detail: outcome }),
  )
}

/** Is the worker on this bill already? Then the page itself shows it. */
function onBill(name) {
  const route = router?.currentRoute?.value
  return route?.name === 'GastoFactura' && route.params?.name === name
}

export function openBill(name) {
  router?.push({ name: 'GastoFactura', params: { name } })
}

function say(outcome) {
  const what = [
    outcome.party,
    outcome.total ? money(outcome.total, outcome.currency) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const open = onBill(outcome.name)
    ? undefined
    : { label: tr('Open bill'), onClick: () => openBill(outcome.name) }
  if (outcome.state === 'done')
    toast.success(tr('Bill registered: {0}. It is now in To pay.', [what]), {
      action: open,
    })
  else
    toast.error(
      tr('Could not register {0}: {1}', [what, outcome.message || '']),
      { action: open, duration: 12000 },
    )
}
