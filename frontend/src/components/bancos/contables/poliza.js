// The journal entry's own words and calls (doco.workspaces.polizas_cierre).
import { call } from 'frappe-ui'

const SERVICE = 'doco.workspaces.polizas_cierre'

/** The server lists, and searches, only its newest entries. */
export const LISTED = 100

/** One endpoint of the service; empty arguments stay out of the request. */
export function polizasApi(method, args = {}) {
  const params = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null || value === '') continue
    params[key] = value
  }
  return call(`${SERVICE}.${method}`, params)
}

/** Names one write, so a second tap or a retry never makes a second entry. */
export function newRequestId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
    return `${prefix}-${crypto.randomUUID()}`
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function voucherTypeLabel(type) {
  return (
    {
      'Journal Entry': __('Journal', null, 'Contabilidad'),
      'Opening Entry': __('Opening', null, 'Contabilidad'),
      'Depreciation Entry': __('Depreciation', null, 'Contabilidad'),
      'Write Off Entry': __('Write-off', null, 'Contabilidad'),
      'Bank Entry': __('Bank', null, 'Contabilidad'),
      'Cash Entry': __('Cash', null, 'Contabilidad'),
      'Credit Card Entry': __('Credit card', null, 'Contabilidad'),
      'Debit Note': __('Debit note', null, 'Contabilidad'),
      'Credit Note': __('Credit note', null, 'Contabilidad'),
      'Contra Entry': __('Transfer between accounts', null, 'Contabilidad'),
      'Deferred Revenue': __('Deferred income', null, 'Contabilidad'),
      'Deferred Expense': __('Deferred expense', null, 'Contabilidad'),
    }[type] ||
    type ||
    __('Journal', null, 'Contabilidad')
  )
}

/** The entry's own record: its files, its history and, on a draft, its posting. */
export function polizaRecord(name) {
  return `/documentos/tipo/Journal%20Entry/${encodeURIComponent(name)}`
}
