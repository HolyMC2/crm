import { call } from 'frappe-ui'
import { money } from '@/composables/useCompras'

// A supplier's terms on its page (Contacto › ProveedorCondiciones): its credit,
// its newest price list and its delivery days. Server: doco
// workspaces/proveedor_condiciones.py over books/credito_proveedor.py. Pure
// helpers, shared with the tests.

const SERVICE = 'doco.workspaces.proveedor_condiciones'

/** The catalog's words for this section (English source, es-MX in crm/locale/es.po). */
export function tr(message, replace, context = 'ProveedorCredito') {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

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

/** The sheet's kinds, labelled in the person's language. */
export function kinds() {
  return [
    { value: 'linea', label: tr('Credit line') },
    { value: 'saldo', label: tr('Balance with the supplier') },
  ]
}

/** The sheet's word for a stored kind. */
export function kindKey(kind) {
  return kind === BALANCE ? 'saldo' : 'linea'
}

/** A stored kind in words: «Línea de crédito», «Saldo con el proveedor». */
export function kindLabel(kind) {
  const key = kindKey(kind)
  return kinds().find((k) => k.value === key).label
}

/** What the supplier's figure is, by kind: the confirm sheet's label. */
export function confirmLabel(kind) {
  if (!kind) return tr('Supplier figure')
  return kind === BALANCE
    ? tr('Your balance according to the supplier')
    : tr('What you owe according to the supplier')
}

const has = (value) => value !== null && value !== undefined

/**
 * The credit's main figure: what is left of it, or why there is none.
 * → { label, value, warn }
 */
export function heroOf(credit) {
  if (!credit) return null
  const currency = credit.currency
  const available = tr('Available')
  if (credit.amounts_hidden) return { label: available, value: '', warn: false }
  if (has(credit.available_amount))
    return {
      label: available,
      value: money(credit.available_amount, currency),
      warn: Number(credit.available_amount) < 0 || !credit.reconciled,
    }
  if (credit.negative_balance)
    return { label: available, value: tr('To reconcile'), warn: true }
  if (has(credit.used_amount))
    return {
      label: tr('Used'),
      value: money(credit.used_amount, currency),
      warn: false,
    }
  return { label: available, value: '—', warn: false }
}

/** The figures under the hero: «Límite», «Usado», «En facturas». */
export function figuresOf(credit) {
  if (!credit || credit.amounts_hidden) return []
  const currency = credit.currency
  const out = []
  if (has(credit.limit_amount))
    out.push({
      key: 'limite',
      label: tr('Limit'),
      value: money(credit.limit_amount, currency),
    })
  if (has(credit.used_amount) && has(credit.available_amount))
    out.push({
      key: 'usado',
      label: tr('Used'),
      value: money(credit.used_amount, currency),
    })
  if (Number(credit.bills_amount) > 0)
    out.push({
      key: 'facturas',
      label: tr('In bills'),
      value: money(credit.bills_amount, currency),
    })
  if (Number(credit.receipts_count) > 0)
    out.push({
      key: 'sin_factura',
      label: tr('Received without a bill'),
      value: money(credit.receipts_amount, currency),
    })
  return out
}

/**
 * Whether the books agree with the supplier: { label, tone } for StatusChip.
 * Books the person cannot read are unknown, never «Cuadra».
 */
export function standingOf(credit) {
  if (!credit) return null
  if (credit.books_known === false)
    return { label: tr('No access to the books'), tone: 'neutral' }
  if (credit.reconciled) return { label: tr('Reconciled'), tone: 'success' }
  if (credit.negative_balance)
    return { label: tr('Below zero'), tone: 'warning' }
  if (!credit.confirmed_on)
    return { label: tr('Not confirmed'), tone: 'warning' }
  return { label: tr('To reconcile'), tone: 'warning' }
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
    return tr('Choose the account where you keep that balance.')
  if (draft.credit_limit !== '' && !(Number(draft.credit_limit) >= 0))
    return tr('The limit must be positive.')
  return ''
}

/** The account choices of the sheet: a line may have none. */
export function accountOptions(accounts, kind) {
  const rows = (accounts || []).map((a) => ({
    value: a.account,
    label: a.label,
  }))
  if (kind === 'saldo') return rows
  return [{ value: '', label: tr('None: it stays on their bills') }, ...rows]
}

/** What the entry posts: the whole gap when the owner includes what was left out. */
export function proposalAmount(proposal, include = false) {
  if (!proposal) return 0
  return include && Number(proposal.aside_amount) > 0
    ? Number(proposal.full_amount)
    : Number(proposal.adjust_amount)
}

/** The adjusting entry the confirmation proposes, in words; '' with nothing to post. */
export function proposalText(proposal, currency, include = false) {
  if (!proposal) return ''
  const value = proposalAmount(proposal, include)
  if (!value) return tr('Nothing to post: put those records right.')
  const amount = money(value, currency)
  return proposal.sense === 'abono'
    ? tr('Unbooked repayment: {0}', [amount])
    : tr('Unbooked charge: {0}', [amount])
}

/**
 * What the entry leaves out, put right on its own record: a receipt in draft,
 * a purchase paid from another account. → [{ key, text }]
 */
export function asideLines(proposal, currency) {
  return (proposal?.aside || []).map((a) => ({
    key: a.name,
    text:
      a.kind === 'otra_cuenta'
        ? tr('{0}, paid from {1}: {2}', [
            a.name,
            a.account || '',
            money(a.amount, currency),
          ])
        : tr('{0}, receipt in draft: {1}', [a.name, money(a.amount, currency)]),
  }))
}

/** The counter accounts, the bank and cash ones first. */
export function contraOptions(contras) {
  const rank = { dinero: 0, capital: 1, ajuste: 2 }
  return [...(contras || [])]
    .sort((a, b) => (rank[a.kind] ?? 3) - (rank[b.kind] ?? 3))
    .map((c) => ({ value: c.account, label: c.label }))
}
