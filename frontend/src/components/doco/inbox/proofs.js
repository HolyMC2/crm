// Payment proofs customers send by chat (doco comprobantes_pago): the words
// and choices of the check card, the thread's chip and the reading settings.
// The server decides and checks everything again; these only word it.
import { call } from 'frappe-ui'
import { formatMoney } from '@/utils/display'

const SERVICE = 'doco.docoutils.comprobantes_pago.api'

export function proofsApi(method, args = {}) {
  const params = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null || value === '') continue
    params[key] = typeof value === 'object' ? JSON.stringify(value) : value
  }
  return call(`${SERVICE}.${method}`, params)
}

/** Whether this site reads chat media at all (doco installed). */
export function proofsAvailable() {
  const apps = typeof window !== 'undefined' ? window.installed_apps : null
  return !Array.isArray(apps) || apps.includes('doco')
}

export const ESTADOS = Object.freeze({
  Leyendo: { label: 'Leyendo', tone: 'info' },
  'Por revisar': { label: 'Por revisar', tone: 'warning' },
  Confirmado: { label: 'Confirmado', tone: 'success' },
  'No coincide': { label: 'No coincide', tone: 'danger' },
  'No es comprobante': { label: 'No es comprobante', tone: 'neutral' },
  Duplicado: { label: 'Repetido', tone: 'neutral' },
  Error: { label: 'Sin leer', tone: 'neutral' },
})

export function estadoDe(estado) {
  return ESTADOS[estado] || { label: estado || '—', tone: 'neutral' }
}

// What the bank says, read from the check or the movement.
export const BANCO = Object.freeze({
  'Sin evidencia': { label: 'Sin evidencia del banco', tone: 'neutral' },
  'Banxico: llegó': { label: 'Banxico: llegó', tone: 'success' },
  Movimiento: { label: 'Está en el banco', tone: 'success' },
  'Aviso del banco': { label: 'El banco ya lo muestra', tone: 'success' },
  'No aparece': { label: 'No aparece en el banco', tone: 'danger' },
  'Otra cuenta': { label: 'Se envió a otra cuenta', tone: 'danger' },
})

export function bancoDe(estado) {
  return BANCO[estado] || BANCO['Sin evidencia']
}

export const COMO = Object.freeze({
  pago: 'Paga la factura',
  anticipo: 'Anticipo',
  solo_prueba: 'Prueba de la venta',
  saldo_a_favor: 'Queda para lo que compre después',
})

export const RAZONES = Object.freeze({
  monto_exacto: 'mismo monto',
  conversacion: 'de esta conversación',
  concepto: 'su folio está en el concepto',
  ordenante: 'mismo nombre',
})

export const MOTIVOS = Object.freeze([
  { value: 'no_en_banco', label: 'No está en el banco' },
  { value: 'otra_cuenta', label: 'Otra cuenta' },
  { value: 'otro_monto', label: 'Otro monto' },
  { value: 'no_es_del_cliente', label: 'No es de este cliente' },
])

/** The «Sí» button says what the person attests, and where the money goes when it stays with the customer. */
export function siLabel(proof, elegido = null) {
  const aFavor = elegido?.como === 'saldo_a_favor'
  if (proof?.banco?.prueba)
    return aFavor ? 'Sí, es su pago: queda a favor' : 'Sí, es su pago'
  return aFavor
    ? 'Ya lo vi en el banco: queda a favor'
    : 'Ya lo vi en el banco: es su pago'
}

/** «Saldo a favor»: the whole payment stays with the customer, offered once the proof has a customer and booked only when picked. */
export function saldoAFavor(proof) {
  const customer = proof?.cliente?.customer
  if (!customer) return null
  return {
    doctype: 'Customer',
    name: customer,
    label: 'Saldo a favor',
    como: 'saldo_a_favor',
    razones: [],
  }
}

/** One candidate in the worker's words: what it is, why it ranks there. */
export function candidatoTexto(c) {
  const como = COMO[c?.como] || ''
  const razones = (c?.razones || []).map((r) => RAZONES[r]).filter(Boolean)
  return [como, ...razones].filter(Boolean).join(', ')
}

export function candidatoKey(c) {
  return c ? `${c.doctype}|${c.name}|${c.como}` : ''
}

/** The candidate preselected: the first one whose amount matches, else none. */
export function preseleccion(proof) {
  const first = (proof?.candidatos || [])[0]
  return first && (first.razones || []).includes('monto_exacto')
    ? candidatoKey(first)
    : ''
}

/** Whether the account must be picked before «Sí». */
export function pideCuenta(proof, elegido) {
  if (!elegido || elegido.como === 'solo_prueba') return false
  if (proof?.banco?.transferencia || proof?.banco?.movimiento) return false
  return (proof?.cuentas || []).length > 1
}

/** What the thread shows under a picture or document doco read. */
export function lecturaChip(message) {
  const state = String(
    message?.doco_lectura_estado || message?.media_state || '',
  )
  const label = message?.doco_lectura || message?.media_label || ''
  const kind = message?.doco_lectura_tipo || message?.media_kind || ''
  if (!state) return null
  if (state === 'Pendiente') return { text: 'Leyendo…', proof: false }
  if (state.startsWith('Omitido') || state.startsWith('Error'))
    return { text: 'Sin leer', proof: false }
  if (!label) return null
  return {
    text: label,
    proof: kind === 'comprobante_pago',
    propuesta: kind !== 'comprobante_pago' && Boolean(message?.media_proposal),
  }
}

const MEDIOS = 'doco.docoutils.comprobantes_pago.propuestas'

/** What an app proposes with a customer's file (doco propuestas). */
export function mediosApi(method, args = {}) {
  return call(`${MEDIOS}.${method}`, args)
}

/** The customer's file of a proposal, for the people it is for. */
export function propuestaArchivo(name) {
  return `/api/method/${MEDIOS}.archivo?name=${encodeURIComponent(name)}`
}

export function proofMoney(proof) {
  const amount = Number(proof?.monto || 0)
  return amount ? formatMoney(amount, proof.moneda || undefined) : ''
}
