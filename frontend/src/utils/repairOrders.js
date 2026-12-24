import { errorText } from '@/utils/errorText'
import { withReturn } from '@/vendor/muelle-shell/contracts'
import { formatMoney } from '@/composables/crmFormat'
import { tenantCurrency } from '@/utils/tenantFormat'

/** An order's amount: as every other amount in the shop's currency, with its code in another. */
export function repairMoney(value, currency) {
  if (value === null || value === undefined || value === '') return '—'
  const amount = Number(value)
  if (!Number.isFinite(amount)) return '—'
  if (!/^[A-Z]{3}$/.test(currency || ''))
    return new Intl.NumberFormat(undefined, {
      maximumFractionDigits: 6,
    }).format(amount)
  if (currency === tenantCurrency()) return formatMoney(amount, currency)
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
  }).format(amount)
}

// Taller's order statuses. Colour only where the seller acts: get the
// customer's answer, or tell them it is ready.
const REPAIR_TONES = {
  'Esperando Cliente': 'warning',
  'Listo para Entregar': 'success',
}
export function repairTone(status) {
  return REPAIR_TONES[status] || 'neutral'
}
// The way a device goes through the shop. Waiting for the customer or for a part
// happens while it is being worked on.
const PATH = ['Recibido', 'En Trabajo', 'Listo para Entregar', 'Entregado']
const WAITS = ['Esperando Cliente', 'Esperando Pieza']
/** `{ steps, at, waiting }` of a status, or null when it is not on the way (cancelled, a shop's own). */
export function repairPath(status) {
  const waiting = WAITS.includes(status)
  const at = waiting ? 1 : PATH.indexOf(status)
  return at < 0 ? null : { steps: PATH, at, waiting }
}
/** Taller's notes carry some HTML (`<br>`): their words, line by line. */
export function repairText(text) {
  return String(text || '')
    .replace(/<br\s*\/?>|<\/(?:p|div|li)>/gi, '\n')
    .replace(/<[a-z/][^>]*>/gi, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
export function repairClosed(status) {
  return status === 'Entregado' || status === 'Cancelado'
}

export function repairReturnPath(deal, fullPath) {
  const fallback = `/crm/deals/${encodeURIComponent(deal)}`
  if (
    typeof fullPath !== 'string' ||
    fullPath.length > 2048 ||
    [...fullPath].some((char) => char === '\\' || char.charCodeAt(0) < 32)
  )
    return fallback
  const publicPath = fullPath.startsWith('/crm/') ? fullPath : `/crm${fullPath}`
  try {
    const url = new URL(publicPath, 'https://crm.invalid')
    if (url.origin !== 'https://crm.invalid') return fallback
    const boundPaths = [
      fallback,
      `/crm/deal/${encodeURIComponent(deal)}`,
      `/crm/ventas/deal/${encodeURIComponent(deal)}`,
    ]
    if (url.pathname === '/crm/inbox') {
      // This producer runs only inside a mounted Deal repair panel. The legacy
      // queue keeps its actual selection in memory, so pin that verified context
      // rather than carrying an absent/stale selection or a conversation workspace.
      url.searchParams.set('deal', deal)
      url.searchParams.set('doctype', 'CRM Deal')
      url.searchParams.set('workspace', 'activity')
      url.searchParams.delete('conversation')
    } else if (!boundPaths.includes(url.pathname)) return fallback
    const result = url.pathname + url.search + url.hash
    return result.length <= 2048 ? result : fallback
  } catch {
    return fallback
  }
}

export function repairOrderHref(name, deal, fullPath) {
  const query = new URLSearchParams({
    crm_return_to: repairReturnPath(deal, fullPath),
  })
  return `/taller/orders/${encodeURIComponent(name)}?${query}`
}

// The one Taller order record, opened from a CRM summary (Contact, Deal overview,
// inbox documents, message review). Taller shows «Volver a {label}» and returns
// here; it validates the target again (return protocol, spec-muelle-shell §8.3).
export function tallerOrderHref(name, label, here = window.location) {
  const href = `/taller/orders/${encodeURIComponent(name)}`
  const back = `${here.pathname}${here.search}`
  if (
    !back.startsWith('/crm/') ||
    back.length > 2048 ||
    [...back].some((char) => char === '\\' || char.charCodeAt(0) < 32)
  )
    return href
  const query = new URLSearchParams({ return_to: back })
  const text = typeof label === 'string' ? label.trim().slice(0, 40) : ''
  if (text) query.set('return_label', text)
  return `${href}?${query}`
}

export function repairError(error) {
  return errorText(error, 'No se pudo completar la solicitud.', '\n')
}

// Taller owns repair intake. The CRM hands the operator to /taller/intake with the
// Deal and a CRM-only return path (the shell's `return_to`); taller prefills from the
// Deal server-side, links the new Repair Order and offers «Volver al trato».
export function tallerIntakeHref(deal, fullPath) {
  if (typeof deal !== 'string' || !deal) return null
  const back = repairReturnPath(deal, fullPath)
  return withReturn(`/taller/intake?deal=${encodeURIComponent(deal)}`, {
    to: back,
  })
}

// Same tab (assign keeps the CRM page in history so Back returns to it).
export function goToTallerIntake(href) {
  if (href) window.location.assign(href)
}
