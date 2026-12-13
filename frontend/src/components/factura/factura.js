// The invoice of a sale, from its ticket in Resultados: stamp it, correct it
// (the fiscal app issues the corrected one and cancels this one in one step),
// cancel it with a plain reason and send it again.
// The server is the fiscal app's (erpnext_mexico_compliance api.v1.factura):
// one read, `acciones`, fills every form; each change answers with the
// invoice's new state. Pure helpers and the calls; no state.
import { call } from 'frappe-ui'

export const CTX = 'Factura'
const t = (text, replace) =>
  globalThis.window?.__
    ? globalThis.window.__(text, replace, CTX)
    : replace
      ? text.replace(/{(\d+)}/g, (match, index) => replace[index] ?? match)
      : text

const API = 'erpnext_mexico_compliance.api.v1.factura.'
const STAMP =
  'erpnext_mexico_compliance.overrides.sales_invoice.stamp_with_review'

const SHAPE = /^[A-ZÑ&]{3,4}\d{6}[A-Z\d]{3}$/
const GENERIC = new Set(['XAXX010101000', 'XEXX010101000'])
const UNDEFINED_FORM = '99'
const FIELDS = [
  'tax_id',
  'customer_name',
  'tax_regime',
  'zip_code',
  'mx_cfdi_use',
  'mx_payment_mode',
]

/** The RFC as it is written on an invoice: capitals, no spaces or dashes. */
export function normRfc(value) {
  return String(value || '')
    .replace(/[\s-]/g, '')
    .toUpperCase()
}

/** 'PF' (13 characters), 'PM' (12) or ''. */
function persona(rfc) {
  const length = normRfc(rfc).length
  return length === 13 ? 'PF' : length === 12 ? 'PM' : ''
}

/** The form's starting values, from what the server read of the sale. */
export function startForm(ctx) {
  const r = ctx?.receptor || {}
  return {
    customer: r.customer || null,
    customer_name: r.customer_name || '',
    tax_id: normRfc(r.tax_id),
    tax_regime: r.tax_regime || '',
    zip_code: r.zip_code || '',
    mx_cfdi_use: r.mx_cfdi_use || '',
    mx_payment_mode: fixedForm(ctx) || '',
    mx_return_relationship: ctx?.relacion?.value || '',
  }
}

/** The régimen list for this RFC: a person's or a company's, when the catalog says. */
export function regimeOptions(ctx, rfc) {
  const who = persona(rfc)
  return (ctx?.regimenes || [])
    .filter(
      (r) => !who || !r.persona || r.persona === 'both' || r.persona === who,
    )
    .map((r) => ({ value: r.value, label: r.label }))
}

/** The uses the receptor's régimen allows; the general public takes one. */
export function useOptions(ctx, form) {
  const uses = ctx?.usos || []
  const allowed = GENERIC.has(normRfc(form.tax_id))
    ? uses.filter((u) => u.key === 'S01')
    : form.tax_regime
      ? uses.filter((u) => (u.regimes || []).includes(form.tax_regime))
      : []
  return allowed.map((u) => ({ value: u.key, label: `${u.key} · ${u.label}` }))
}

/** The way of payment the sale's own payments fix; '' when the person chooses. */
export function fixedForm(ctx) {
  const pay = ctx?.pago
  if (!pay) return ''
  if (pay.option === 'PPD') return UNDEFINED_FORM
  return (pay.choices || []).length ? '' : pay.form || ''
}

/** The ways of payment to choose from; none when the payments already say. */
export function paymentOptions(ctx) {
  const pay = ctx?.pago
  if (!pay || fixedForm(ctx)) return []
  const names = ctx.formas || {}
  const choices = pay.choices || []
  const keys = choices.includes('*')
    ? Object.keys(names).filter((key) => key !== UNDEFINED_FORM)
    : choices
  return keys
    .slice()
    .sort()
    .map((key) => ({
      value: key,
      label: names[key] ? `${key} · ${names[key]}` : key,
    }))
}

/** What each field still needs, in the person's words; '' where it is good. */
export function problems(form, ctx) {
  const rfc = normRfc(form.tax_id)
  const out = Object.fromEntries(FIELDS.map((field) => [field, '']))
  if (!SHAPE.test(rfc))
    out.tax_id = t(
      'The RFC has 13 characters for a person or 12 for a company.',
    )
  if (!String(form.customer_name || '').trim())
    out.customer_name = t('Type the name the invoice is issued to.')
  if (!form.tax_regime && !GENERIC.has(rfc))
    out.tax_regime = t('Choose the tax regime.')
  if (!/^\d{5}$/.test(String(form.zip_code || '').trim()))
    out.zip_code = t('The postal code has 5 digits.')
  if (!useOptions(ctx, form).some((u) => u.value === form.mx_cfdi_use))
    out.mx_cfdi_use = t('Choose what the invoice is for.')
  if (paymentOptions(ctx).length && !form.mx_payment_mode)
    out.mx_payment_mode = t('Choose how it was paid.')
  return out
}

export const hasProblems = (found) => Object.values(found).some(Boolean)

/** The customer the receptor's data belongs to. A generic RFC is nobody's: when the RFC leaves one, or a customer with an RFC of its own goes to one, the server finds or creates the customer of the typed data and the customer the sale had keeps its own. A customer with no RFC yet takes what is typed. */
export function customerFor(form, ctx) {
  const typed = normRfc(form.tax_id)
  const had = normRfc(ctx?.receptor?.tax_id)
  if (had && typed !== had && (GENERIC.has(typed) || GENERIC.has(had)))
    return null
  return form.customer || null
}

function receptor(form, ctx) {
  return {
    customer: customerFor(form, ctx),
    customer_name: String(form.customer_name || '').trim(),
    tax_id: normRfc(form.tax_id),
    tax_regime: form.tax_regime || null,
    zip_code: String(form.zip_code || '').trim(),
    mx_cfdi_use: form.mx_cfdi_use || null,
    mx_payment_mode: form.mx_payment_mode || null,
  }
}

/** What cancelling with this reason does to the sale, as the fiscal app says (`alcance`); '' when it does not say. */
export function cancelConsequence(reason) {
  if (reason?.alcance === 'venta')
    return t(
      'The sale is cancelled too: its goods go back to stock and its books are reversed.',
    )
  if (reason?.alcance === 'timbre')
    return t(
      'Only the invoice is cancelled in the SAT. The sale stays recorded, with its stock and its books.',
    )
  return ''
}

/** The cancel button says all it cancels. */
export function cancelLabel(reason) {
  return reason?.alcance === 'venta'
    ? t('Cancel the invoice and the sale')
    : t('Cancel the invoice')
}

/** A generic RFC has no customer of its own to look up. */
export const isGenericRfc = (rfc) => GENERIC.has(normRfc(rfc))

/** What a correction in progress lets the person ask for. */
export function correctionActions(correction) {
  const labels = {
    continuar: t('Ask for the cancellation again'),
    revisar: t('Check with the SAT'),
    deshacer: t('Undo the correction'),
  }
  return (correction?.acciones || [])
    .filter((key) => labels[key])
    .map((key) => ({ key, label: labels[key], undo: key === 'deshacer' }))
}

export const loadContext = (name) => call(`${API}acciones`, { name })
export const findByRfc = (rfc) =>
  call(`${API}receptor_por_rfc`, { rfc: normRfc(rfc) })
export const correct = (name, form, ctx) =>
  call(`${API}corregir`, { name, ...receptor(form, ctx) })
export const continueCorrection = (name) =>
  call(`${API}continuar_correccion`, { name })
export const undoCorrection = (name) =>
  call(`${API}deshacer_correccion`, { name })
export const cancelInvoice = (name, motivo) =>
  call(`${API}cancelar`, { name, motivo })
export const checkCancellation = (name) =>
  call(`${API}consultar_cancelacion`, { name })
export const resend = (name, email) =>
  call(`${API}enviar_por_correo`, { name, email: String(email || '').trim() })

/** Stamp the sale with the receptor's data; the payment's method comes from its own payments. */
export function stamp(name, form, ctx) {
  return call(STAMP, {
    invoice_name: name,
    ...receptor(form, ctx),
    mx_payment_option: ctx?.pago?.option || null,
    mx_return_relationship: ctx?.relacion
      ? form.mx_return_relationship || null
      : null,
  })
}
