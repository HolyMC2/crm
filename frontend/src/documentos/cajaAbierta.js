import { call } from 'frappe-ui'

// Confirming or cancelling a document whose cash sits in a register with an
// open turn, or in a safe (posawesome cash_resources): the cash guard asks for
// a signature. This module reads where the document stands and says what the
// sheet offers next: sign and act, ask a supervisor, wait for one, or the plain
// button.
const CASH = 'posawesome.posawesome.api.cash_resources'

/** The doctypes the cash guard watches (cash_resources.HOOKED). */
export const CASH_GUARDED = new Set([
  'Journal Entry',
  'Payment Entry',
  'Sales Invoice',
  'Purchase Invoice',
])

/** What the guard decides for this document now; null when there is no guard here. */
export async function cashStatus(doctype, name) {
  if (!CASH_GUARDED.has(doctype)) return null
  try {
    return await call(`${CASH}.posting_status`, { doctype, name })
  } catch {
    return null // POS Awesome is not installed on this site, or the read failed: plain cancel
  }
}

/** One-hour, one-use signature; the password goes to the server and nowhere else. */
export const signPosting = (doctype, name, event, reason, password) =>
  call(`${CASH}.authorize_posting`, {
    document_type: doctype,
    document_name: name,
    event,
    reason,
    password,
  })

export const askCancellation = (doctype, name, reason) =>
  call(`${CASH}.request_cancellation`, {
    document_type: doctype,
    document_name: name,
    reason,
  })

/** «la caja Caja Tienda - GD, con turno abierto», «la caja fuerte Caja fuerte centro». */
export function cashWhere(legs = []) {
  const blocked = legs.filter((leg) => leg.state === 'blocked')
  const named = (leg) =>
    leg.kind === 'Safe' || leg.kind === 'Clearing'
      ? `la caja fuerte ${leg.safe || leg.account}`
      : `la caja ${leg.account}, con turno abierto`
  const places = [...new Set(blocked.map(named))]
  if (!places.length) return 'una caja con turno abierto'
  if (places.length === 1) return places[0]
  return `${places.slice(0, -1).join(', ')} y ${places.at(-1)}`
}

const firstName = (name) => String(name || '').split(/\s+/)[0]

/**
 * The confirm or cancel sheet's next step for a guarded document.
 *
 * `kind` is the sheet's action ('submit' or 'cancel'). Returns null when
 * nothing blocks it (the plain button), else `{ mode, message, confirm, back,
 * fields, tone }` where `mode` is 'firmar' (sign with reason and password, then
 * act), 'firmada' (signed already), 'pedir' (ask the supervisors), 'espera'
 * (asked already) or 'nadie' (nobody here can).
 */
export function cashPlan(status, me = '', kind = 'cancel') {
  if (!status || status.event !== kind || !status.blocked) return null
  const where = cashWhere(status.legs)
  if (kind === 'submit') return postingPlan(status, where)
  const auth = status.authorization
  const request = status.cancellation_request
  if (auth?.state === 'Issued')
    return {
      mode: 'firmada',
      message: `${firstName(auth.issued_by_name) || 'Un supervisor'} ya firmó la cancelación; vale una hora. Cancelar mueve efectivo de ${where}.`,
      confirm: 'Cancelar documento',
      back: 'No cancelar',
      tone: 'danger',
      fields: [],
    }
  const asked =
    request && !request.stale
      ? `${request.requested_by === me ? 'Pediste' : `${firstName(request.requested_by_name)} pidió`} la cancelación: «${request.request_reason || 'sin motivo'}». `
      : ''
  if (status.can_authorize)
    return {
      mode: 'firmar',
      message: `${asked}Cancelar mueve efectivo de ${where}, por eso se firma: escribe el motivo y tu contraseña. Queda registrado quién firmó y por qué.`,
      confirm: 'Firmar y cancelar',
      back: 'No cancelar',
      tone: 'danger',
      fields: ['reason', 'password'],
    }
  if (request && !request.stale)
    return {
      mode: 'espera',
      message: `${asked}Un supervisor la firma en Control de efectivo y te avisamos.`,
      confirm: 'Entendido',
      back: 'Cerrar',
      tone: 'primary',
      fields: [],
    }
  if (status.can_request)
    return {
      mode: 'pedir',
      message: `Cancelar mueve efectivo de ${where}, por eso lo firma un supervisor. Escribe el motivo y le avisamos; la firma le aparece en Control de efectivo.`,
      confirm: 'Pedir la firma',
      back: 'No cancelar',
      tone: 'primary',
      fields: ['reason'],
    }
  return {
    mode: 'nadie',
    message: `Cancelar mueve efectivo de ${where}. Pide a un supervisor o a quien lo registró que solicite la cancelación.`,
    confirm: 'Entendido',
    back: 'Cerrar',
    tone: 'primary',
    fields: [],
  }
}

// Confirming a draft into an open drawer: the owner or a supervisor signs it;
// anyone else records the movement at the register (there is no request).
function postingPlan(status, where) {
  const auth = status.authorization
  if (auth?.state === 'Issued')
    return {
      mode: 'firmada',
      message: `${firstName(auth.issued_by_name) || 'Un supervisor'} ya lo firmó; vale una hora. Confirmar mueve efectivo de ${where}.`,
      confirm: 'Confirmar',
      back: 'Volver',
      tone: 'primary',
      fields: [],
    }
  if (status.can_authorize)
    return {
      mode: 'firmar',
      message: `Confirmar mueve efectivo de ${where}, fuera del punto de venta, por eso se firma: escribe el motivo y tu contraseña. Queda registrado quién firmó y por qué.`,
      confirm: 'Firmar y confirmar',
      back: 'Volver',
      tone: 'primary',
      fields: ['reason', 'password'],
    }
  return {
    mode: 'nadie',
    message: `Confirmar mueve efectivo de ${where}. Regístralo desde el punto de venta, o pide a un supervisor que abra este documento y lo firme.`,
    confirm: 'Entendido',
    back: 'Cerrar',
    tone: 'primary',
    fields: [],
  }
}

/** What a plan still needs before its button may act («» when ready). */
export function planMissing(plan, values = {}) {
  if (!plan) return ''
  if (
    plan.fields.includes('reason') &&
    String(values.reason || '').trim().length < 8
  )
    return 'Escribe el motivo, con ocho letras o más.'
  if (plan.fields.includes('password') && !values.password)
    return 'Escribe tu contraseña para firmar.'
  return ''
}
