import { call } from 'frappe-ui'
import { formatMoney, relativeTime, parseServerDate } from '@/utils/display'
import { tenantCurrency } from '@/utils/tenantFormat'

// Avisos del banco: the phone's bank apps and the bank's alert mails feed the
// accounts at the moment; the statement confirms them later. Server:
// erpnext_mexico_compliance fiscal/banking/avisos/api.py (its own permissions).
const SERVICE = 'erpnext_mexico_compliance.fiscal.banking.avisos.api'

/** What changes the section: a new notice, a phone that pairs or reports in. */
export const LIVE_AVISOS = Object.freeze([
  'Aviso Bancario',
  'Dispositivo de Avisos',
])

export function avisosApi(method, args = {}) {
  const params = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null || value === '') continue
    params[key] = value
  }
  return call(`${SERVICE}.${method}`, params)
}

const ESTADOS = {
  'Por asignar': { label: '¿De qué cuenta?', tone: 'warning' },
  'Sin leer': { label: 'Sin leer', tone: 'warning' },
  'Posible duplicado': { label: '¿Es nuevo?', tone: 'warning' },
  Pendiente: { label: 'Llegando', tone: 'info' },
  'En proceso': { label: 'Llegando', tone: 'info' },
  Registrado: { label: 'En Bancos', tone: 'success' },
  'Ya estaba': { label: 'Ya estaba', tone: 'neutral' },
  Ignorado: { label: 'No es movimiento', tone: 'neutral' },
  Descartado: { label: 'Descartado', tone: 'neutral' },
}

/** The worker's word and tone for a notice's state. */
export function estadoWord(estado) {
  return ESTADOS[estado] || { label: estado || '', tone: 'neutral' }
}

const DIA = 24 * 60 * 60 * 1000

/** One line under a phone: what is wrong first, else when it last reported and what it reads. */
export function telefonoLine(t, now = new Date()) {
  if (!t) return ''
  if (t.estado === 'Esperando') return 'Esperando que escanees el QR'
  if (!t.permiso) return 'Falta darle permiso de leer avisos'
  const apps = (t.apps || []).map((a) => a.nombre || a.app).filter(Boolean)
  if (!apps.length) return 'Elige en el teléfono las apps de tu banco'
  const last = parseServerDate(t.ultimo_contacto)
  const when = last
    ? `Último contacto ${relativeTime(t.ultimo_contacto, { now })}`
    : 'Sin contacto aún'
  return `${when} · ${apps.join(', ')}`
}

/** A phone that needs the owner: no permission, no apps, or silent for a day. */
export function telefonoNeeds(t, now = new Date()) {
  if (!t || t.estado !== 'Activo') return false
  if (!t.permiso || !(t.apps || []).length) return true
  const last = parseServerDate(t.ultimo_contacto)
  return !last || now - last > DIA
}

/** How an account's movements arrive by notices, in words. */
export function cuentaLine(c, apps = {}) {
  const x = c?.conexion
  if (!c?.avisos || !x) {
    const source = x?.enabled ? x.source : ''
    if (source === 'Syncfy') return 'Hoy llega por Syncfy'
    if (source === 'MercadoPago') return 'Llega por Mercado Pago'
    if (source === 'Correo') return 'Estados de cuenta por correo'
    if (source === 'Archivo') return 'Estados de cuenta que subes'
    return 'Sin avisos'
  }
  if (!x.enabled) return 'Avisos en pausa'
  const parts = []
  if (x.aviso_app)
    parts.push(`App ${apps[x.aviso_app] || c.banco_conocido || x.aviso_app}`)
  if (x.sender_filter) parts.push(`correos ${x.sender_filter}`)
  if (x.aviso_terminacion) parts.push(`••${x.aviso_terminacion}`)
  return parts.join(' · ') || 'Recibe avisos'
}

/** «Cargo $45.00 · CAFETERIA» or the notice's own text when it was not read. */
export function avisoLine(a, currency = tenantCurrency()) {
  if (!a) return ''
  if (a.tipo && Number(a.importe)) {
    const who = a.contraparte ? ` · ${a.contraparte}` : ''
    return `${a.tipo === 'Abono' ? 'Entró' : 'Salió'} ${formatMoney(Math.abs(Number(a.importe)), currency)}${who}`
  }
  // The stored text starts with the notice's title, often the app's own name.
  const prefix = a.app_nombre ? `${a.app_nombre}. ` : ''
  const text = a.texto || ''
  return (
    prefix && text.startsWith(prefix) ? text.slice(prefix.length) : text
  ).slice(0, 140)
}

/** Where a notice came from and when: «BBVA · hace 5 min». */
export function avisoOrigen(a, now = new Date()) {
  if (!a) return ''
  const source = a.canal === 'Correo' ? 'Correo' : a.app_nombre || 'Teléfono'
  const when = a.recibido_en ? relativeTime(a.recibido_en, { now }) : ''
  return [source, when].filter(Boolean).join(' · ')
}

/** The section's summary row on the Bancos cards. */
export function resumenLine(r) {
  if (!r) return ''
  const phones = (r.telefonos || []).filter((t) => t.estado === 'Activo').length
  const accounts = (r.cuentas || []).filter(
    (c) => c.avisos && c.conexion?.enabled,
  ).length
  if (!phones && !accounts)
    return 'Cada compra o depósito llega a Bancos al momento, desde tu teléfono o tus correos'
  const parts = []
  parts.push(accounts === 1 ? '1 cuenta' : `${accounts} cuentas`)
  if (phones) parts.push(phones === 1 ? '1 teléfono' : `${phones} teléfonos`)
  return parts.join(' · ')
}

/** How many things wait for the owner: notices to decide, movements the statement did not bring, phones that need them. */
export function pendientes(r, now = new Date()) {
  if (!r) return 0
  return (
    (r.por_revisar || []).length +
    (r.no_aparecen || []).length +
    (r.telefonos || []).filter((t) => telefonoNeeds(t, now)).length
  )
}

/** The app choices for an account: the phone's own apps first, then the bank's known apps. */
export function appOptions(cuenta, telefonos = []) {
  const seen = new Map()
  for (const t of telefonos)
    for (const a of t.apps || [])
      if (a.app && !seen.has(a.app)) seen.set(a.app, a.nombre || a.app)
  for (const app of cuenta?.apps_sugeridas || [])
    if (!seen.has(app))
      seen.set(
        app,
        `App de ${cuenta.banco_conocido || cuenta.banco || 'tu banco'}`,
      )
  const current = cuenta?.conexion?.aviso_app
  if (current && !seen.has(current)) seen.set(current, current)
  return [...seen].map(([value, label]) => ({ value, label }))
}

/** {package: label} of the apps the phones report, for the account lines. */
export function appLabels(telefonos = []) {
  const out = {}
  for (const t of telefonos)
    for (const a of t.apps || []) if (a.app) out[a.app] = a.nombre || a.app
  return out
}

/** A WhatsApp link that sends the pairing link to the phone itself. */
export function whatsappLink(url) {
  return `https://wa.me/?text=${encodeURIComponent(`Abre este enlace en el teléfono que enviará los avisos del banco: ${url}`)}`
}
