// What the five planning pages share: one way to call the server, one way to
// say that a read failed, and whole-money figures for a sentence.
import { call } from 'frappe-ui'
import { formatDate } from '@/utils/display'
import { errorText, httpStatus } from '@/utils/errorText'
import {
  formatCurrency,
  formatLocaleDate,
  tenantCurrency,
} from '@/utils/tenantFormat'

/** A caller for one server module; empty arguments stay out of the request. */
export function planApi(module) {
  return (method, args = {}) => {
    const params = {}
    for (const [key, value] of Object.entries(args))
      if (value !== undefined && value !== null && value !== '')
        params[key] = value
    return call(`doco.workspaces.${module}.${method}`, params)
  }
}

/** Why a write did not go through, in the server's words. */
export function why(error) {
  return errorText(
    error,
    __('Check your connection and try again.', null, 'Planeación'),
  )
}

/** A failed first read as an EmptyState: a role that may not enter reads who to ask and gets no «Reintentar», which could not help. */
export function readFailure(error) {
  const denied =
    error?.exc_type === 'PermissionError' || httpStatus(error) === 403
  if (denied)
    return {
      state: 'denied',
      title: __('Your role does not open this page', null, 'Planeación'),
      message: errorText(
        error,
        __(
          'Ask whoever manages the shop for accounting access.',
          null,
          'Planeación',
        ),
      ),
      action: '',
    }
  return {
    state: 'error',
    title: __('This could not be loaded', null, 'Planeación'),
    message: why(error),
    action: __('Retry', null, 'Planeación'),
  }
}

/** Money with a real minus and no cents: for a sentence, an axis or a table of weeks. */
export function whole(amount, currency = tenantCurrency()) {
  const n = Math.round(Number(amount) || 0)
  const text = formatCurrency(Math.abs(n), currency, { decimals: 0 })
  return n < 0 ? `−${text}` : text
}

/** A day of the weeks ahead, where the year goes without saying: «26 ene». */
export function day(iso) {
  return formatLocaleDate(iso && `${String(iso).slice(0, 10)}T12:00:00`, {
    day: 'numeric',
    month: 'short',
  }).replace(/\s+de\s+|\./g, (found) => (found === '.' ? '' : ' '))
}

/** A day of any year: «26 ene», «26 ene 2024». */
export function date(iso) {
  return iso ? formatDate(iso, { relative: false }) : ''
}
