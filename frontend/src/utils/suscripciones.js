// Gastos › Suscripciones: the payments that repeat, as
// doco.workspaces.suscripciones serves them. The wording and the card
// arguments are pure so the page and its tests share them.
import { money } from '@/composables/useCompras'

function tr(message, replace, context = null) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

export const API = 'doco.workspaces.suscripciones.'
export const CTX = 'Suscripciones'
export const HOME = '/gastos/suscripciones'

const EVERY = {
  Mes: 'every month',
  Año: 'every year',
  Semana: 'every week',
}

/** «$49.90 every month · next 2026-12-29». */
export function rowMeta(row) {
  const parts = [
    `${money(row?.monto)} ${tr(EVERY[row?.cada] || EVERY.Mes, null, CTX)}`,
  ]
  if (row?.proximo && row?.activa)
    parts.push(tr('next {0}', [row.proximo], CTX))
  if (row && !row.activa) parts.push(tr('paused', null, CTX))
  return parts.join(' · ')
}

/** One charge's three marks: booked, in the bank, with its CFDI. */
export function chargeMarks(cargo) {
  return [
    {
      key: 'registrada',
      on: Boolean(cargo?.registrada ?? cargo?.registrada_en),
      label: tr('Booked', null, CTX),
    },
    {
      key: 'banco',
      on: Boolean(cargo?.banco),
      label: tr('In the bank', null, CTX),
    },
    { key: 'cfdi', on: Boolean(cargo?.cfdi), label: tr('CFDI', null, CTX) },
  ]
}

/** The chip a row wears: what is missing, else that it is in order. */
export function rowChip(row) {
  if (row && !row.activa)
    return { label: tr('Paused', null, CTX), tone: 'neutral' }
  const missing = (row?.falta || []).length
  if (missing)
    return {
      label: tr('{0} to check', [missing], CTX),
      tone: 'warning',
    }
  return { label: tr('In order', null, CTX), tone: 'success' }
}

/** The card's arguments to change one subscription. */
export function changeArgs(name, change) {
  const out = { suscripcion: name }
  for (const key of ['activa', 'registra_sola'])
    if (typeof change?.[key] === 'boolean') out[key] = change[key]
  return out
}
