// «Escribiendo…» and «Visto» for the customer (crm.api.conversation_signals). Best
// effort and silent: the server decides whether the shop turned it on and whether
// this person may send it; a failure is never the worker's problem. `target` is
// `{ conversation }` (Conversaciones) or the Deal/Lead thread's
// `{ reference_doctype, reference_name, phone, whatsapp_account }`.
import { call } from 'frappe-ui'

const URL = 'crm.api.conversation_signals.signal'
// The server throttles too (15 s for typing); this keeps the requests down.
export const TYPING_EVERY = 10000
export const READ_EVERY = 5000
// A switch the shop has off stays quiet for a while instead of asking per keystroke.
export const OFF_FOR = 5 * 60000

const offUntil = { typing: 0, read: 0 }
const last = new Map()

function keyOf(kind, target) {
  return `${kind}\u0000${JSON.stringify(target)}`
}

function hasTarget(target) {
  return Boolean(
    target?.conversation ||
      (target?.reference_doctype && target?.reference_name && target?.phone),
  )
}

export function sendCustomerSignal(kind, target, now = Date.now()) {
  if (!['typing', 'read'].includes(kind) || !hasTarget(target)) return false
  if (typeof document !== 'undefined' && document.hidden) return false
  if (offUntil[kind] > now) return false
  const key = keyOf(kind, target)
  const spacing = kind === 'typing' ? TYPING_EVERY : READ_EVERY
  if (last.has(key) && now - last.get(key) < spacing) return false
  last.set(key, now)
  Promise.resolve()
    .then(() => call(URL, { kind, ...target }))
    .then((result) => {
      if (result?.reason === 'off') offUntil[kind] = Date.now() + OFF_FOR
    })
    .catch(() => {})
  return true
}

/** Tests only: forget what was sent. */
export function resetCustomerSignals() {
  last.clear()
  offUntil.typing = 0
  offUntil.read = 0
}
