// «Facturación electrónica» (Ajustes del negocio › ?hoja=facturacion): the
// owner turns on CFDI stamping without the Desk. Datos fiscales (from the
// constancia), the CSD, the Carta Manifiesto, «Probar», then «Timbrar al
// cobrar», «Autofactura para tus clientes» and the series. The server is the
// fiscal app's (erpnext_mexico_compliance.fiscal.facturacion_electronica): one
// read, `preparacion`, says which step is next; the CSD goes through the same
// upload as the Desk card (alta_timbrado.subir_csd), straight to the stamping
// service. Changing who the invoices are issued to asks for the owner's
// password again (fiscal.confirmacion). Pure helpers and the calls; no state.
import { call } from 'frappe-ui'

export const CTX = 'Facturación electrónica'
const t = (text, replace) =>
  globalThis.window?.__
    ? globalThis.window.__(text, replace, CTX)
    : replace
      ? text.replace(/{(\d+)}/g, (match, index) => replace[index] ?? match)
      : text

const FE = 'erpnext_mexico_compliance.fiscal.facturacion_electronica.'
const ALTA = 'erpnext_mexico_compliance.fiscal.alta_timbrado.'
const CONFIRMACION = 'erpnext_mexico_compliance.fiscal.confirmacion.'

/** `?hoja=` of Ajustes del negocio that opens this sheet. */
export const HOJA = 'facturacion'
export const STEPS = Object.freeze([
  'datos',
  'csd',
  'manifiesto',
  'probar',
  'ajustes',
])
/** The CSD files are ~1.5 KB; the server refuses anything over 64 KB. */
export const MAX_CSD_BYTES = 64 * 1024
export const MAX_CONSTANCIA_BYTES = 4 * 1024 * 1024

const ALPHABET = '0123456789ABCDEFGHIJKLMN&OPQRSTUVWXYZ Ñ'
const SHAPE = /^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/
const GENERIC = new Set(['XAXX010101000', 'XEXX010101000'])

/** The RFC as SAT writes it: capitals, no spaces or dashes. */
export function normRfc(value) {
  return String(value || '')
    .replace(/[\s-]/g, '')
    .toUpperCase()
}

/** 'PF' (13 characters), 'PM' (12) or ''. */
export function rfcKind(rfc) {
  const length = normRfc(rfc).length
  return length === 13 ? 'PF' : length === 12 ? 'PM' : ''
}

/** The SAT check digit of an RFC without its last character; '' when it cannot be one. */
export function checkDigit(base) {
  let padded = String(base || '').toUpperCase()
  if (padded.length === 11) padded = ` ${padded}`
  if (padded.length !== 12) return ''
  let total = 0
  for (let i = 0; i < 12; i++) {
    const value = ALPHABET.indexOf(padded[i])
    if (value < 0) return ''
    total += value * (13 - i)
  }
  const digit = 11 - (total % 11)
  return digit === 11 ? '0' : digit === 10 ? 'A' : String(digit)
}

/** What is wrong with the company's RFC, in the owner's words; '' when it is good. */
export function rfcProblem(value) {
  const rfc = normRfc(value)
  if (!rfc) return t('Type your company’s RFC.')
  if (GENERIC.has(rfc))
    return t('That is the general public RFC, not your company’s.')
  if (!rfcKind(rfc) || !SHAPE.test(rfc))
    return t('The RFC has 13 characters for a person or 12 for a company.')
  const month = Number(rfc.slice(-7, -5))
  const day = Number(rfc.slice(-5, -3))
  if (month < 1 || month > 12 || day < 1 || day > 31)
    return t('The date inside the RFC is not valid.')
  const expected = checkDigit(rfc.slice(0, -1))
  if (!expected || expected !== rfc.slice(-1))
    return t('The last character of the RFC should be {0}.', [expected || '?'])
  return ''
}

export const DATOS_FIELDS = Object.freeze([
  'rfc',
  'legal_name',
  'tax_system',
  'zip',
  'street',
  'city',
])

/** The form's first values: what the company already has. */
export function datosDraft(datos = {}) {
  return Object.fromEntries(
    DATOS_FIELDS.map((field) => [field, String(datos?.[field] ?? '')]),
  )
}

/** The régimenes for the RFC typed: those of its persona type once it has one. */
export function regimenChoices(regimenes = [], rfc = '') {
  const kind = rfcKind(rfc)
  return (Array.isArray(regimenes) ? regimenes : [])
    .filter((row) => row?.value)
    .filter(
      (row) =>
        !kind || !row.persona || row.persona === 'both' || row.persona === kind,
    )
    .map((row) => ({ value: row.value, label: row.label || row.value }))
}

/** What stops the save, by field; empty when it can go. The server checks again. */
export function datosProblems(
  form,
  { conDireccion = true, rfcEditable = true } = {},
) {
  const problems = {}
  if (rfcEditable) {
    const rfc = rfcProblem(form?.rfc)
    if (rfc) problems.rfc = rfc
  }
  if (!String(form?.legal_name || '').trim())
    problems.legal_name = t(
      'Type the business name as on your tax certificate.',
    )
  if (!/^\d{3}$/.test(String(form?.tax_system || '').trim()))
    problems.tax_system = t('Choose your tax regime.')
  if (!/^\d{5}$/.test(String(form?.zip || '').trim()))
    problems.zip = t('The postal code has five digits.')
  if (!conDireccion) {
    if (!String(form?.street || '').trim())
      problems.street = t('Type the street and number.')
    if (!String(form?.city || '').trim()) problems.city = t('Type the city.')
  }
  return problems
}

/** The save's arguments: the RFC as SAT writes it, the rest trimmed. */
export function datosPayload(company, form, { conDireccion = true } = {}) {
  const value = (field) => String(form?.[field] || '').trim()
  const out = {
    company,
    rfc: normRfc(form?.rfc),
    legal_name: value('legal_name'),
    tax_system: value('tax_system'),
    zip_code: value('zip'),
  }
  if (!conDireccion)
    Object.assign(out, { street: value('street'), city: value('city') })
  return out
}

/** The form after reading the constancia: what it brings replaces what was there. */
export function fromConstancia(form, leido = {}, { rfcEditable = true } = {}) {
  const next = { ...form }
  for (const field of ['rfc', 'legal_name', 'tax_system', 'zip']) {
    if (field === 'rfc' && !rfcEditable) continue
    const value = String(leido?.[field] || '').trim()
    if (value) next[field] = field === 'rfc' ? normRfc(value) : value
  }
  return next
}

const ends = (file, ext) =>
  String(file?.name || '')
    .toLowerCase()
    .endsWith(ext)

/** What stops the CSD upload, by field; empty when it can go. */
export function csdProblems({ cer, key, password } = {}) {
  const problems = {}
  if (!cer) problems.cer = t('Choose your .cer file.')
  else if (!ends(cer, '.cer')) problems.cer = t('This is not a .cer file.')
  else if (cer.size > MAX_CSD_BYTES)
    problems.cer = t('This file is too big to be a CSD.')
  if (!key) problems.key = t('Choose your .key file.')
  else if (!ends(key, '.key')) problems.key = t('This is not a .key file.')
  else if (key.size > MAX_CSD_BYTES)
    problems.key = t('This file is too big to be a CSD.')
  if (!password) problems.password = t('Type your CSD password.')
  return problems
}

const STEP_LABELS = {
  datos: () => t('Tax details'),
  csd: () => t('Digital seal certificate (CSD)'),
  manifiesto: () => t('Carta Manifiesto'),
  probar: () => t('Test'),
  ajustes: () => t('Stamping settings'),
}

/** The server's steps as the sheet shows them: label, state (`done`, `current`, `todo`, `blocked`, `skipped` when test mode does not ask for it) and whether the owner may open it. */
export function stepsView(prep) {
  const rows = Array.isArray(prep?.pasos) ? prep.pasos : []
  const testMode = prep?.modo === 'test'
  return rows
    .filter((row) => STEPS.includes(row?.clave))
    .map((row) => {
      let state = 'todo'
      if (testMode && !row.requerido && row.clave !== 'ajustes' && row.hecho)
        state = 'skipped'
      else if (row.actual) state = 'current'
      else if (row.hecho) state = 'done'
      else if (row.bloqueado) state = 'blocked'
      return {
        key: row.clave,
        label: STEP_LABELS[row.clave](),
        state,
        open: state !== 'blocked' && state !== 'skipped',
      }
    })
}

/** The whole road: «Activar» (crm's own step) and then the server's; before the business has its key the rest of them wait, so the owner sees every step from the first tap. */
export function roadView(prep) {
  const first = { key: 'activar', label: t('Turn on') }
  if (prep?.disponible)
    return [{ ...first, state: 'done', open: false }, ...stepsView(prep)]
  return [
    { ...first, state: 'current', open: true },
    ...STEPS.map((key) => ({
      key,
      label: STEP_LABELS[key](),
      state: 'blocked',
      open: false,
    })),
  ]
}

/** The step the sheet opens on: the server's current one, else the first. */
export function currentStep(prep) {
  return (
    (Array.isArray(prep?.pasos) ? prep.pasos : []).find((row) => row?.actual)
      ?.clave || 'datos'
  )
}

/** The chip a step carries. */
export function stepChip(state) {
  return {
    done: { label: t('Done'), tone: 'success' },
    current: { label: t('Next'), tone: 'info' },
    skipped: { label: t('Not needed in test mode'), tone: 'neutral' },
    blocked: { label: t('Waiting'), tone: 'neutral' },
    todo: { label: t('Pending'), tone: 'warning' },
  }[state]
}

/** The CSD's date: when it expires, or that it did (then nothing is stamped); null while the server knows no date. */
export function csdChip(estado, day) {
  if (!estado?.csd_vence) return null
  return estado.paso === 'csd_vencido'
    ? { label: t('Expired on {0}', [day]), tone: 'danger' }
    : { label: t('Expires {0}', [day]), tone: 'neutral' }
}

/** The mode chip of the header. */
export function modeChip(prep) {
  if (prep?.en_vivo) return { label: t('Live'), tone: 'success' }
  if (prep?.modo === 'test') return { label: t('Test mode'), tone: 'info' }
  if (prep?.modo === 'live') return { label: t('Live'), tone: 'warning' }
  return null
}

/** A refusal that waits for the owner's password (fiscal.confirmacion). */
export function asksPassword(answer) {
  return answer?.clave === 'confirmar'
}

/** «Probar»'s last result, as one line; null before the first try in this mode. */
export function pruebaLine(prueba, prep) {
  if (!prueba || prueba.modo !== prep?.modo) return null
  return prueba.ok
    ? { ok: true, text: t('It worked') }
    : { ok: false, text: t('It did not work') }
}

/** The series options with the series the CFDI carries as their name. */
export function serieOptions(ajustes) {
  return (Array.isArray(ajustes?.series) ? ajustes.series : []).map((row) => ({
    value: row.value,
    label: row.label || row.value,
  }))
}

export const loadPreparacion = (refresh = false) =>
  call(FE + 'preparacion', refresh ? { refresh: 1 } : {})
export const guardarDatos = (company, form, options) =>
  call(FE + 'guardar_datos', datosPayload(company, form, options))
export const probar = (company) => call(FE + 'probar', { company })
export const guardarAjuste = (company, clave, valor) =>
  call(FE + 'guardar_ajuste', { company, clave, valor })
export const confirmarIdentidad = (password) =>
  call(CONFIRMACION + 'confirmar_identidad', { password })
export const quitarCsd = (company) => call(ALTA + 'quitar_csd', { company })

async function multipart(method, fields) {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) {
    if (value instanceof Blob) body.append(name, value, value.name || name)
    else if (value != null) body.append(name, String(value))
  }
  const headers = { Accept: 'application/json' }
  const token = globalThis.window?.csrf_token
  if (token && token !== '{{ csrf_token }}')
    headers['X-Frappe-CSRF-Token'] = token
  const response = await fetch(`/api/method/${method}`, {
    method: 'POST',
    headers,
    body,
    credentials: 'same-origin',
  })
  const data = await response.json().catch(() => ({}))
  if (response.status === 403)
    return {
      ok: false,
      mensaje: t('Only the owner changes electronic invoicing.'),
    }
  if (!response.ok || !data?.message)
    return { ok: false, mensaje: t('It did not go through. Try again.') }
  return data.message
}

/** The CSD to the stamping service, as the Desk card sends it. Nothing is kept here. */
export const subirCsd = (company, { cer, key, password }) =>
  multipart(ALTA + 'subir_csd', { company, cer, key, password })

/** Reads the constancia (PDF) and answers what it says; nothing is stored. */
export const leerConstancia = (company, file) =>
  multipart(FE + 'leer_constancia', { company, constancia: file })
