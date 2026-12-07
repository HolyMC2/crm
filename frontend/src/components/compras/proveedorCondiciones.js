import { call } from 'frappe-ui'
import { money } from '@/composables/useCompras'

// A supplier's terms on its page (Contacto › ProveedorCondiciones): its credit,
// its newest price list and its delivery days. Server: doco
// workspaces/proveedor_condiciones.py over books/credito_proveedor.py. Pure
// helpers, shared with the tests.

const SERVICE = 'doco.workspaces.proveedor_condiciones'

export function condicionesApi(method, args = {}) {
  const params = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined) continue
    params[key] =
      value !== null && typeof value === 'object'
        ? JSON.stringify(value)
        : value
  }
  return call(`${SERVICE}.${method}`, params)
}

export const LINE = 'Supplier credit'
export const BALANCE = 'Supplier balance'

export const KINDS = Object.freeze([
  { value: 'linea', label: 'Línea de crédito' },
  { value: 'saldo', label: 'Saldo con el proveedor' },
])

/** The sheet's word for a stored kind. */
export function kindKey(kind) {
  return kind === BALANCE ? 'saldo' : 'linea'
}

const has = (value) => value !== null && value !== undefined

/**
 * The credit's main figure: what is left of it, or why there is none.
 * → { label, value, warn }
 */
export function heroOf(credit) {
  if (!credit) return null
  const currency = credit.currency
  if (credit.amounts_hidden)
    return { label: 'Disponible', value: '', warn: false }
  if (has(credit.available_amount))
    return {
      label: 'Disponible',
      value: money(credit.available_amount, currency),
      warn: Number(credit.available_amount) < 0 || !credit.reconciled,
    }
  if (credit.negative_balance)
    return { label: 'Disponible', value: 'Por cuadrar', warn: true }
  if (has(credit.used_amount))
    return {
      label: 'Usado',
      value: money(credit.used_amount, currency),
      warn: false,
    }
  return { label: 'Disponible', value: '—', warn: false }
}

/** The figures under the hero: «Límite», «Usado», «En facturas». */
export function figuresOf(credit) {
  if (!credit || credit.amounts_hidden) return []
  const currency = credit.currency
  const out = []
  if (has(credit.limit_amount))
    out.push({
      key: 'limite',
      label: 'Límite',
      value: money(credit.limit_amount, currency),
    })
  if (has(credit.used_amount) && has(credit.available_amount))
    out.push({
      key: 'usado',
      label: 'Usado',
      value: money(credit.used_amount, currency),
    })
  if (Number(credit.bills_amount) > 0)
    out.push({
      key: 'facturas',
      label: 'En facturas',
      value: money(credit.bills_amount, currency),
    })
  if (Number(credit.receipts_count) > 0)
    out.push({
      key: 'sin_factura',
      label: 'Recibido sin factura',
      value: money(credit.receipts_amount, currency),
    })
  return out
}

/** Whether the books agree with the supplier: { label, tone } for StatusChip. */
export function standingOf(credit) {
  if (!credit) return null
  if (credit.reconciled) return { label: 'Cuadra', tone: 'success' }
  if (credit.negative_balance)
    return { label: 'Abajo de cero', tone: 'warning' }
  if (!credit.confirmed_on) return { label: 'Sin confirmar', tone: 'warning' }
  return { label: 'Por cuadrar', tone: 'warning' }
}

/** The edit sheet's draft from the stored credit (or a new one). */
export function draftOf(credit) {
  return {
    kind: kindKey(credit?.kind),
    credit_limit: has(credit?.limit_amount) ? String(credit.limit_amount) : '',
    account: credit?.account || '',
    lender: credit?.lender || '',
    lender_label: credit?.lender_name || '',
    credit_only: Boolean(credit?.credit_only),
  }
}

/** What the sheet sends: «ninguna» is no account (a line kept on its bills). */
export function valuesOf(draft) {
  return {
    kind: draft.kind,
    credit_limit: draft.credit_limit === '' ? null : Number(draft.credit_limit),
    account: draft.account || null,
    lender: draft.lender || null,
    credit_only: draft.credit_only ? 1 : 0,
  }
}

/** What stops the sheet from saving, or ''. */
export function draftProblem(draft) {
  if (draft.kind === 'saldo' && !draft.account)
    return 'Elige la cuenta donde llevas ese saldo.'
  if (draft.credit_limit !== '' && !(Number(draft.credit_limit) >= 0))
    return 'El límite va en positivo.'
  return ''
}

/** The account choices of the sheet: a line may have none. */
export function accountOptions(accounts, kind) {
  const rows = (accounts || []).map((a) => ({
    value: a.account,
    label: a.label,
  }))
  if (kind === 'saldo') return rows
  return [{ value: '', label: 'Ninguna: queda en sus facturas' }, ...rows]
}

/** The adjusting entry the confirmation proposes, in words. */
export function proposalText(proposal, currency) {
  if (!proposal) return ''
  const amount = money(proposal.adjust_amount, currency)
  return proposal.sense === 'abono'
    ? `Abono que no se registró: ${amount}`
    : `Cargo que no se registró: ${amount}`
}

/** The counter accounts, the bank and cash ones first. */
export function contraOptions(contras) {
  const rank = { dinero: 0, capital: 1, ajuste: 2 }
  return [...(contras || [])]
    .sort((a, b) => (rank[a.kind] ?? 3) - (rank[b.kind] ?? 3))
    .map((c) => ({ value: c.account, label: c.label }))
}
