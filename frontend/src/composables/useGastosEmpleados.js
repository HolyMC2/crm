import { reactive, toRaw } from 'vue'
import { errorText } from '@/utils/errorText'
import { comprasApi, money, outcomeUnknown, requestId } from './useCompras'
import { resendLost } from './useGastos'
import { useTapWrites } from './useTapWrites'
import { errorKind } from '@/utils/contactos'
import { amountIn } from '@/utils/reparto'
import { safeReturn } from '@/vendor/muelle-shell/contracts'

// Gastos «De empleados»: money an employee spent for the shop — its receipt,
// its approval and how it was settled. HRMS's Expense Claim is the record and
// Doco's claims service owns every read and write; pure helpers live here so
// the pages and tests share them.

function tr(message, replace, context = null) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

const SERVICE = 'doco.workspaces.claims'
export const CLAIM = 'Expense Claim'
// Translation context shared with the bills screens.
export const CTX = 'Gastos'
// States of an employee's expense: «gasto» is masculine where a bill («factura») is not.
export const CLAIM_CTX = 'Gastos de empleados'

export { money, outcomeUnknown, requestId }

/** POST to the claims service; a refusal keeps the server's message and type. */
export function claimsApi(method, args = {}) {
  return comprasApi(
    method.includes('.') ? method : `${SERVICE}.${method}`,
    args,
  )
}

export const CLAIM_CHIPS = Object.freeze([
  // «Todos», masculine as its rows are: the bills' «Todas» is another word.
  { value: 'todos', label: 'All', context: CLAIM_CTX },
  { value: 'mios', label: 'Mine' },
  { value: 'por-enviar', label: 'To send' },
  { value: 'por-aprobar', label: 'To approve' },
  { value: 'por-reembolsar', label: 'To reimburse' },
  { value: 'adelantos', label: 'Advances' },
  { value: 'caja', label: 'Cash register' },
])
export const SCOPES = Object.freeze([
  { value: 'mine', label: 'Asked of you' },
  { value: 'all', label: 'Everyone' },
])
// What «Todos» narrows to, in the order an expense goes through them.
export const CLAIM_STATES = Object.freeze([
  { value: '', label: 'All' },
  { value: 'draft', label: 'Draft' },
  { value: 'to_approve', label: 'To approve' },
  { value: 'to_reimburse', label: 'To reimburse' },
  { value: 'paid', label: 'Paid' },
  { value: 'rejected', label: 'Rejected' },
])
// The states a chip works: «Siguiente» opens the next one still waiting.
const WORK_STATES = Object.freeze({
  'por-aprobar': ['to_approve'],
  'por-reembolsar': ['to_reimburse', 'partly_reimbursed'],
})

/** The chips this worker may open (from the service), in the queue's order. */
export function claimChips(claims) {
  const allowed = new Set(claims?.chips || [])
  return CLAIM_CHIPS.filter((chip) => allowed.has(chip.value))
}
export function chipLabel(value) {
  const chip = CLAIM_CHIPS.find((c) => c.value === value) || CLAIM_CHIPS[1]
  return tr(chip.label, null, chip.context || CTX)
}
/** A chip from the URL, or '' (the server opens the first with work for me). */
export function normalizeClaimChip(value, claims) {
  return claimChips(claims).some((chip) => chip.value === value) ? value : ''
}
export function normalizeScope(chip, value) {
  return chip === 'por-aprobar' && SCOPES.some((s) => s.value === value)
    ? value
    : ''
}
export function normalizeClaimState(chip, value) {
  return chip === 'todos' && CLAIM_STATES.some((s) => s.value === value)
    ? value
    : ''
}

/** Who may write an expense down: their own, or a colleague's. */
export function canFileClaim(claims) {
  return Boolean(claims?.file || claims?.file_for)
}

/** «Lo anotó Ana», when it was not the employee; '' otherwise. */
export function filedByLine(row) {
  if (!row?.filed_by) return ''
  return row.filed_by_me
    ? tr('You wrote it down')
    : tr('{0} wrote it down', [row.filed_by])
}

/** «De empleados» shows where claims work, or where its guard explains why not. */
export function claimsSegmentShown(boot) {
  const claims = boot?.claims
  return Boolean(claims?.enabled || claims?.code === 'no_hrms')
}
/** Bill readers keep «Por pagar»; a claim-only employee lands on «De empleados». */
export function defaultSegment(boot) {
  if (boot?.capabilities?.read) return 'por-pagar'
  return claimsSegmentShown(boot) ? 'empleados' : 'por-pagar'
}

/** What is still owed to the employee on an approved claim (after advances). */
export function owedTotal(row) {
  return Math.max(Number(row?.total || 0) - Number(row?.advance || 0), 0)
}

/** The state of a claim in shop words; «tu» when it is the reader's own. */
export function stateLabel(row) {
  switch (row?.state) {
    case 'draft':
      return tr('Draft', null, CTX)
    case 'to_fix':
      return tr('To correct')
    case 'to_approve':
      return row.approver_name
        ? tr('To approve · {0}', [row.approver_name])
        : tr('To approve', null, CTX)
    case 'to_reimburse':
      return tr('Approved · to reimburse')
    case 'partly_reimbursed':
      return tr('Reimbursed {0} of {1}', [
        money(row.reimbursed, row.currency),
        money(owedTotal(row), row.currency),
      ])
    case 'paid':
      return tr('Paid', null, CLAIM_CTX)
    case 'by_advance':
      return row.mine
        ? tr('Discounted from your advance')
        : tr('Discounted from the advance')
    case 'rejected':
      return tr('Rejected', null, CTX)
    case 'cancelled':
      return tr('Cancelled', null, CLAIM_CTX)
    default:
      return ''
  }
}

export function stateTheme(row) {
  return (
    {
      draft: 'orange',
      to_fix: 'orange',
      to_approve: 'blue',
      to_reimburse: 'blue',
      partly_reimbursed: 'blue',
      paid: 'green',
      by_advance: 'green',
      rejected: 'red',
      cancelled: 'gray',
    }[row?.state] || 'gray'
  )
}

/** The same state as a StatusChip tone (utils/display tones). */
export function stateChipTone(row) {
  return (
    {
      draft: 'warning',
      to_fix: 'warning',
      to_approve: 'info',
      to_reimburse: 'info',
      partly_reimbursed: 'info',
      paid: 'success',
      by_advance: 'success',
      rejected: 'danger',
      cancelled: 'neutral',
    }[row?.state] || 'neutral'
  )
}

/** The amount a queue row shows: what is still owed once approved, else the claim. */
export function rowAmount(row) {
  if (['to_reimburse', 'partly_reimbursed'].includes(row?.state))
    return Number(row.outstanding || 0)
  return Number(row?.total || 0)
}

/** «Se descuenta de tu adelanto · quedan $200». */
export function advanceText(advance, mine) {
  if (!advance) return ''
  const left = money(advance.remaining, advance.currency)
  return mine
    ? tr('Discounted from your advance · {0} left', [left])
    : tr('Discounted from the advance · {0} left', [left])
}

/** The query that reopens the queue exactly as it was. */
export function claimsQuery({ chip, scope, employee, q } = {}) {
  const query = { segment: 'empleados' }
  if (chip) query.chip = chip
  if (scope) query.scope = scope
  if (employee) query.employee = employee
  if (q) query.q = q
  return query
}

/** The record's way back: the caller's return_to (§8.3) or the list it came from. */
export function claimBack(query) {
  const to = safeReturn(query?.return_to)
  if (to)
    return {
      href: to,
      route: to.startsWith('/crm/') ? to.slice(4) : null,
      label: String(query.return_label || 'Gastos').slice(0, 40),
    }
  const list =
    typeof query?.list === 'string' && query.list.startsWith('/gastos')
      ? query.list
      : ''
  return {
    href: null,
    route: list || '/gastos?segment=empleados',
    label: 'Gastos',
  }
}

// Expenses decided or paid in full in this tab: «Siguiente» never opens one
// again, even while the list still holds it.
const doneHere = new Set()
/** This expense left its list here (a decision, a full reimbursement), or came back (refused). */
export function markDone(name, done = true) {
  if (done) doneHere.add(name)
  else doneHere.delete(name)
}

/** The next claim of the same list still waiting, else null; read when a claim opens, so «Siguiente» is ready at the tap. */
export async function nextClaim(api, listPath, current) {
  if (!listPath) return null
  const url = new URL(listPath, 'https://muelle.invalid')
  const params = Object.fromEntries(url.searchParams)
  if (params.segment !== 'empleados') return null
  // A list with no claims waiting on a step (Míos, advances) has no next one.
  if (params.chip && !WORK_STATES[params.chip]) return null
  try {
    const page = await api('queue', {
      chip: params.chip || '',
      scope: params.scope || '',
      employee: params.employee || '',
      search: params.q || '',
      start: 0,
      page_length: 10,
    })
    const waiting = WORK_STATES[page.chip] || []
    const row = page.rows.find(
      (r) =>
        r.name !== current &&
        !doneHere.has(r.name) &&
        r.doctype === CLAIM &&
        waiting.includes(r.state),
    )
    return row?.name || null
  } catch {
    return null
  }
}

/** What still blocks «Enviar a aprobar», as field keys, so the form points at them. */
export function claimMissing(
  form,
  { photos = 0, sending = false, person = false } = {},
) {
  const missing = []
  if (person && !form.employee) missing.push('employee')
  if (!form.expense_type) missing.push('expense_type')
  if (!(amountIn(form.amount) > 0)) missing.push('amount')
  if (!form.expense_date) missing.push('expense_date')
  if (sending && !form.approver) missing.push('approver')
  if (sending && !photos && !form.photo) missing.push('photo')
  return missing
}

/** The picker's choices for «Tipo de gasto»: only the types with their account in this company, never a dead end labelled «needs setup». */
export function claimTypeOptions(types) {
  return (types || [])
    .filter((type) => type?.ready)
    .map((type) => ({
      value: type.value,
      label: type.label,
      meta: type.description || '',
    }))
}

/** The types still missing their account: the sheet asks for them to be set up. */
export function claimTypesToSetUp(types) {
  return (types || []).filter((type) => type && !type.ready)
}

// The service never offers a bot as approver; the screen keeps the same names out
// as a last line of defense (a stale cached answer from before the filter).
const AUTOMATION =
  /(?:^|[\s._@-])(bot|bots|robot|automation|playwright|e2e|noreply|no-reply)(?:$|[\s._@-])/i

/** Whether an account is the workspace's automation, never a person to ask. */
export function isAutomationAccount(person) {
  const info = typeof person === 'string' ? { user: person } : person || {}
  return AUTOMATION.test(
    `${info.label || info.full_name || ''} ${info.user || ''}`,
  )
}

/** The picker's choices for «Quién lo aprueba»: the people the server offers; a bot or an account that cannot open the claim is never listed. */
export function claimApproverOptions(approvers) {
  return (approvers || [])
    .filter((person) => person && !isAutomationAccount(person))
    .map((person) => ({
      value: person.user,
      label: person.full_name || person.user,
      meta: person.puesto || '',
    }))
}

/** The lines `save_claim` takes: the one the sheet typed, and the expense's `others` as they were. */
export function claimRows(form, others = []) {
  const line = (expense_type, amount, expense_date, description, number) => ({
    expense_type,
    amount,
    expense_date,
    description: String(description || '').trim(),
    ...(String(number || '').trim()
      ? { receipt_no: String(number).trim() }
      : {}),
  })
  return [
    line(
      form.expense_type,
      amountIn(form.amount),
      form.expense_date,
      form.description,
      form.receipt_no,
    ),
    ...others.map((o) =>
      line(o.type, Number(o.amount), o.date, o.description, o.receipt_no),
    ),
  ]
}

/** «Reembolsar»: what still blocks it. Bank transfers need their reference. */
export function reimburseMissing(form, options) {
  const missing = []
  const account = options?.accounts?.find((a) => a.account === form.account)
  if (!account) missing.push('account')
  if (!(Number(form.amount) > 0)) missing.push('amount')
  if (account?.type === 'Bank' && !String(form.reference_no || '').trim())
    missing.push('reference_no')
  if (!form.reference_date) missing.push('reference_date')
  if (!form.posting_date) missing.push('posting_date')
  return missing
}

const PENDING_PREFIX = 'muelle:gastos:claim:'
/** An operation sent but not confirmed: its request id and exact payload are stored BEFORE dispatch, so a reload or a retry asks about the same one (one claim, one decision, one payment) instead of doing it twice. */
export function pendingOperation(key) {
  try {
    const value = JSON.parse(
      sessionStorage.getItem(PENDING_PREFIX + key) || 'null',
    )
    return value && value.request_id && value.data ? value : null
  } catch {
    return null
  }
}
function remember(key, operation) {
  try {
    sessionStorage.setItem(PENDING_PREFIX + key, JSON.stringify(operation))
  } catch {
    /* the in-memory id still covers retries in this page */
  }
}
export function forgetOperation(key) {
  try {
    sessionStorage.removeItem(PENDING_PREFIX + key)
  } catch {
    /* ignore */
  }
}

/** Whether a pending decision is the same kind as the one asked for now: approve, approve less, reject or return (a retry of «Aprobar menos» with another amount still checks the one that was sent). */
export function sameDecision(data) {
  return (pending) =>
    pending?.decision === data?.decision &&
    (pending?.sanctioned != null) === (data?.sanctioned != null)
}

/** The operation one tap sends, built once: the one still unconfirmed under `key` (its request id and payload), else a new one, stored before it is sent. Throws `pendingOther` when an unconfirmed one is of another kind (`same`). */
export function claimOperation(key, data, { same } = {}) {
  const pending = pendingOperation(key)
  if (pending && same && !same(pending.data))
    throw Object.assign(
      new Error(
        tr('An earlier decision on this expense is still unconfirmed.'),
      ),
      { pendingOther: pending },
    )
  const operation = pending || { request_id: requestId(), data }
  remember(key, operation)
  return operation
}

/** Sends `operation` (every resend carries its request id); forgotten once the server answered, kept while the answer is unknown. */
export async function sendOperation(api, method, key, operation) {
  try {
    const result = await api(method, {
      request_id: operation.request_id,
      ...operation.data,
    })
    forgetOperation(key)
    return result
  } catch (error) {
    if (!outcomeUnknown(error)) forgetOperation(key)
    throw error
  }
}

/** One call per operation until the server answers. */
export async function runOnce(api, method, key, data, options) {
  return sendOperation(api, method, key, claimOperation(key, data, options))
}

// Every write on an employee's expense answers at the tap: the screen shows
// what was asked, and the write queues here, one at a time in the order
// tapped. The queue outlives the page, so «Siguiente» never waits for it.
const claimWrites = useTapWrites()
/** What each expense is saving in this tab: its name (`new:<id>` for a new one, see newClaimKey) → { kind: decide | reimburse | send | save, … }. */
export const claimSaving = reactive(new Map())

const NEW = 'new:'
/** The key one opening of «Nuevo gasto» saves under, so two new expenses never share an operation. */
export function newClaimKey() {
  return `${NEW}${requestId()}`
}
/** The new expenses saving now, the latest first: «Míos» shows each until its answer. */
export function newClaimsSaving() {
  return [...claimSaving]
    .filter(([key]) => key.startsWith(NEW))
    .map(([key, shown]) => ({ key, ...shown }))
    .reverse()
}

/** A write asked until it answers: a lost answer is asked again with the same request id (`resend: false` for one the server cannot replay); `{ status: done, result }` or `{ status: refused | unknown, error, problem }` in the expense's words. A `{ ok: false }` result is the server's own refusal. */
export async function askClaims(send, options) {
  const answer = await resendLost(send, options)
  return answer.status === 'done'
    ? answer
    : { ...answer, problem: claimProblem(answer.error) }
}

/** Queue one write of expense `name`, shown as `shown` while it saves; `task` resolves to askClaims' answer. */
export function queueClaimWrite(name, shown, task) {
  claimSaving.set(name, shown)
  return claimWrites.run(
    async () => {
      try {
        return await task()
      } finally {
        if (toRaw(claimSaving.get(name)) === shown) claimSaving.delete(name)
      }
    },
    { settle: false },
  )
}

/** «Pagando…»-style word an expense reads while one of its writes saves. */
export function savingLabel(shown) {
  if (!shown) return ''
  if (shown.kind === 'reimburse') return tr('Reimbursing…')
  if (shown.kind === 'send') return tr('Sending…')
  if (shown.kind === 'discard') return tr('Discarding…')
  return tr('Saving…')
}

/** The decision as the done card says it at the tap, before the server answers. */
export function decidingLine(data) {
  if (data?.decision === 'reject') return tr('Rejected · saving')
  if (data?.decision === 'return')
    return tr('Returned for a correction · saving')
  return tr('Approved · saving')
}

// What a refused or unanswered send of the claim sheet kept (the typed form
// with its photo, and how far the chain got): the sheet opens on it again.
const keptClaims = new Map()
/** Keep what the claim sheet opened for `key` (a claim's name, or a new expense's key) had typed, and why it was not sent. */
export function keepClaim(key, kept) {
  keptClaims.set(key, kept)
}
/** What a refused send under `key` kept, once; a claim also takes a new expense's kept send that had saved it. */
export function takeKeptClaim(key) {
  let found = keptClaims.has(key) ? key : null
  if (!found && !key.startsWith(NEW))
    for (const [other, kept] of keptClaims)
      if (other.startsWith(NEW) && kept.progress?.claimName === key) {
        found = other
        break
      }
  const kept = found ? keptClaims.get(found) : null
  if (found) keptClaims.delete(found)
  return kept
}
/** What a «Nuevo gasto» opening continues, as `{ key, kept }`: a new expense refused after its sheet closed, else one whose save went unanswered and is no longer in the queue (after a reload), else a new key. */
export function resumeNewClaim() {
  for (const key of keptClaims.keys())
    if (key.startsWith(NEW)) return { key, kept: takeKeptClaim(key) }
  try {
    for (let i = 0; i < sessionStorage.length; i++) {
      const stored = sessionStorage.key(i) || ''
      if (!stored.startsWith(`${PENDING_PREFIX}save:${NEW}`)) continue
      const key = stored.slice(`${PENDING_PREFIX}save:`.length)
      if (pendingOperation(`save:${key}`) && !claimSaving.has(key))
        return { key }
    }
  } catch {
    /* no storage: a new one */
  }
  return { key: newClaimKey() }
}

/** «Guardar» or «Enviar a aprobar» of the claim sheet at the tap (for `employee`, whose expense it is; `another` says a receipt like one already written down is a different one): the save, the photo and the send run one after the other in the queue. `key` is the claim's name or the opening's new-expense key; `progress` ({ claimName, modified, uploaded, photos }) moves on with each step, so a retry continues where it stopped; resolves to the last step's answer with its `step`. */
export function sendClaim(
  key,
  {
    rows,
    employee = '',
    another = false,
    approver,
    photo,
    upload,
    sending,
    progress,
    shown,
  },
) {
  const saveKey = `save:${progress.claimName || key}`
  const saving = claimOperation(saveKey, {
    name: progress.claimName,
    modified: progress.modified,
    rows,
    ...(employee && !progress.claimName ? { employee } : {}),
    ...(another ? { another: 1 } : {}),
  })
  return queueClaimWrite(key, shown, async () => {
    const saved = await askClaims(() =>
      sendOperation(claimsApi, 'save_claim', saveKey, saving),
    )
    if (saved.status !== 'done' || !saved.result?.ok)
      return { ...saved, step: 'save' }
    progress.claimName = saved.result.name
    progress.modified = saved.result.modified
    if (photo && !progress.uploaded) {
      // A file is never uploaded twice: a lost answer is said, not resent.
      const sent = await askClaims(() => upload(saved.result.name), {
        resend: false,
      })
      if (sent.status !== 'done') return { ...sent, step: 'photo' }
      progress.uploaded = true
      progress.photos += 1
    }
    if (!sending) return { ...saved, step: 'save' }
    const sendKey = `send:${saved.result.name}`
    const operation = claimOperation(sendKey, {
      name: saved.result.name,
      approver,
    })
    const sent = await askClaims(() =>
      sendOperation(claimsApi, 'send', sendKey, operation),
    )
    return { ...sent, step: 'send' }
  })
}

/** Plain, actionable recovery for a failed call (the server's words kept). */
export function claimProblem(error) {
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
      title: tr('Someone else changed this expense'),
      detail,
      action: tr('Refresh and compare'),
    }
  if (kind === 'permission')
    return { kind, title: tr('Not allowed', null, CTX), detail, action: null }
  return { kind: 'error', title: tr('Could not finish'), detail, action: null }
}

/** The shop words for a guard's action key, when the server sent none. */
export function actionLabel(action) {
  if (action?.label) return action.label
  return (
    {
      take_photo: tr('Take the receipt photo'),
      ask_other: tr('Ask someone else'),
      ask_reimburse: tr('Ask for it to be reimbursed'),
      reimburse: tr('Reimburse now'),
      next: tr('Next', null, CTX),
      request_setup: tr('Ask for it to be set up'),
      bills: tr('Continue with bills'),
    }[action?.key] || tr('Continue')
  )
}
