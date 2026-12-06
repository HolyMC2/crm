import { call } from 'frappe-ui'
import { formatMoney } from '@/utils/display'
import { dayLabel } from './bancos'

// Statements by mail and by upload, apart from how an account's movements
// arrive. Server: erpnext_mexico_compliance fiscal/banking/estados.py (its own
// permissions: the plan's bank automation and the bank operator).
const SERVICE = 'erpnext_mexico_compliance.fiscal.banking.estados'
const AVISOS = 'erpnext_mexico_compliance.fiscal.banking.avisos.api'

export function estadosApi(method, args = {}) {
  const params = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null || value === '') continue
    params[key] = value
  }
  return call(`${SERVICE}.${method}`, params)
}

/** «Sí, es esa fila» / «No es esa» on a near-amount pair of the Avisos page. */
export function parApi(method, company, aviso) {
  return call(`${AVISOS}.${method}`, { company, aviso })
}

/** The «Estado de cuenta por correo» row's line: who sends it, when, or what is wrong. */
export function canalLine(vista) {
  const canal = vista?.canal
  if (!canal?.activo) return 'Apagado'
  if (canal.rechazo) return canal.rechazo
  const dia = canal.dia_habitual ? ` · llega el día ${canal.dia_habitual}` : ''
  return `${canal.remitente || 'Sin remitente'}${dia}`
}

/** The last statement the account has: its period and balance, or that none arrived. */
export function ultimoEstadoLine(vista, currency) {
  const ultimo = vista?.ultimo_estado
  if (!ultimo) return 'Aún no llega ningún estado'
  const hasta = ultimo.hasta ? dayLabel(ultimo.hasta) : ''
  const saldo =
    ultimo.saldo !== null && ultimo.saldo !== undefined
      ? ` · saldo ${formatMoney(Number(ultimo.saldo), currency)}`
      : ''
  return `Corte ${hasta}${saldo}`
}

/** How the account's movements arrive, from its connection. */
export function avisosLine(vista) {
  const conexion = vista?.conexion
  if (conexion?.source === 'Avisos' && conexion.enabled) return 'Al momento'
  if (conexion?.source === 'Avisos') return 'En pausa'
  return 'Apagados'
}

/** What the file picker accepts: the formats the server reads today (a phone's
 *  picker greys out anything else). */
export function acceptFormats(formatos) {
  return (
    formatos || ['.pdf', '.csv', '.xlsx', '.zip', '.rar', '.7z', '.xml']
  ).join(',')
}

/** The values the sheet sends: only what the owner can set there. */
export function canalValues(form) {
  return {
    estado_correo: form.activo ? 1 : 0,
    buzon_tipo: form.buzonTipo || 'Email Account',
    buzon: form.buzon || '',
    remitente: (form.remitente || '').trim().toLowerCase(),
    asunto: (form.asunto || '').trim(),
    autenticador: (form.autenticador || '').trim().toLowerCase(),
    dia_habitual: Number(form.dia) || 0,
    aviso_dias: Number(form.avisoDias) || 5,
  }
}

/** A mailbox whose mail service Muelle does not know: the owner names the
 *  server that checks the signature of the mail it receives. */
export function needsServer(buzones, key) {
  const b = (buzones || []).find((x) => buzonKey(x) === key)
  return !!b && b.firma === false
}

/** A mailbox option keeps its kind: an Email Account or a mailbox another app registered. */
export function buzonKey(b) {
  return `${b.tipo}::${b.name}`
}

export function splitBuzon(key) {
  const at = String(key || '').indexOf('::')
  return at < 0
    ? { tipo: 'Email Account', name: String(key || '') }
    : { tipo: key.slice(0, at), name: key.slice(at + 2) }
}

/** A File as base64, for the upload endpoints (the server caps it at 10 MB). */
export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const text = String(reader.result || '')
      resolve(text.slice(text.indexOf(',') + 1))
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/** «El aviso de $500.00 es esta fila del estado: RESTAURANTE $575.00 (+$75.00)». */
export function parLine(par, currency) {
  const fila = par.fila || {}
  const filaMonto = Number(fila.withdrawal) || Number(fila.deposit)
  const diferencia = Number(par.par_diferencia) || 0
  const signo = diferencia > 0 ? '+' : diferencia < 0 ? '−' : ''
  return {
    title: `¿El aviso de ${formatMoney(Number(par.importe), currency)} es esta fila del estado?`,
    subtitle: `${fila.description || fila.reference_number || 'Fila del estado'} · ${formatMoney(filaMonto, currency)} (${signo}${formatMoney(Math.abs(diferencia), currency)})`,
  }
}
