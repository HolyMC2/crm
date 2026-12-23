// Ventas › Suscripciones: the page's words and arithmetic, without a browser.
// The server is doco.workspaces.suscripciones_ventas.
import { formatMoney } from '@/utils/display'

/** The last answers of this session, painted at once on the way back. */
export const kept = { summary: null, unpaid: [] }

/** Each contract with what it owes: its unpaid invoices, their sum and the oldest one's days. */
export function contratos(subscriptions = [], unpaid = []) {
  const owed = new Map()
  for (const item of unpaid) {
    const list = owed.get(item.subscription_name) || []
    list.push(item)
    owed.set(item.subscription_name, list)
  }
  const rows = subscriptions.map((sub) => {
    const debts = owed.get(sub.name) || []
    return {
      ...sub,
      debts,
      owes: debts.length > 0 || sub.status_key === 'past_due',
      owed: debts.reduce(
        (sum, d) => sum + Number(d.outstanding_amount || 0),
        0,
      ),
      late: debts.length
        ? Math.max(...debts.map((d) => Number(d.days_overdue || 0)))
        : sub.status_key === 'past_due'
          ? Math.max(0, -Number(sub.days_to_renewal || 0))
          : 0,
    }
  })
  return rows.sort(
    (a, b) =>
      order(a) - order(b) ||
      b.late - a.late ||
      Number(a.days_to_renewal ?? 1e6) - Number(b.days_to_renewal ?? 1e6),
  )
}

// Who owes first, then what renews soonest, then what is not charging.
function order(row) {
  if (row.owes) return 0
  if (row.status_key === 'cancelled') return 3
  if (row.status_key === 'paused' || row.status_key === 'draft') return 2
  return 1
}

export const VISTAS = {
  '': () => true,
  deben: (row) => row.owes,
  renuevan: (row) => Boolean(row.renewing_soon),
  activas: (row) => row.status_key === 'active',
  prueba: (row) => row.status_key === 'trial',
  pausa: (row) => row.status_key === 'paused',
  borrador: (row) => row.status_key === 'draft',
  canceladas: (row) => row.status_key === 'cancelled',
}

/** The list's views that hold something, with their counts; the one that is on always shows. */
export function chips(rows, on = '') {
  const labels = {
    '': __('All', null, 'Ventas recurrentes'),
    deben: __('Owe', null, 'Ventas recurrentes'),
    renuevan: __('To renew', null, 'Ventas recurrentes'),
    activas: __('Active', null, 'Ventas recurrentes'),
    prueba: __('On trial', null, 'Ventas recurrentes'),
    pausa: __('Paused', null, 'Ventas recurrentes'),
    borrador: __('Drafts', null, 'Ventas recurrentes'),
    canceladas: __('Cancelled', null, 'Ventas recurrentes'),
  }
  return Object.entries(VISTAS)
    .map(([value, holds]) => ({
      value,
      label: labels[value],
      count: rows.filter(holds).length,
    }))
    .filter((chip) => !chip.value || chip.count || chip.value === on)
}

export function cycleWord(cycle) {
  return (
    {
      monthly: __('a month', null, 'Ventas recurrentes'),
      quarterly: __('every 3 months', null, 'Ventas recurrentes'),
      semiannual: __('every 6 months', null, 'Ventas recurrentes'),
      annual: __('a year', null, 'Ventas recurrentes'),
    }[cycle] || ''
  )
}

/** What the row says about its money: { text, danger }. */
export function stateLine(row, currency) {
  if (row.owes) {
    const days = row.late
    if (row.owed > 0)
      return {
        danger: true,
        text:
          days === 1
            ? __(
                'Owes {0}, 1 day late',
                [formatMoney(row.owed, currency)],
                'Ventas recurrentes',
              )
            : days > 1
              ? __(
                  'Owes {0}, {1} days late',
                  [formatMoney(row.owed, currency), days],
                  'Ventas recurrentes',
                )
              : __(
                  'Owes {0}, due today',
                  [formatMoney(row.owed, currency)],
                  'Ventas recurrentes',
                ),
      }
    return {
      danger: true,
      text: __('Payment pending', null, 'Ventas recurrentes'),
    }
  }
  if (row.status_key === 'paused')
    return {
      danger: false,
      text: __('Paused, nothing is charged', null, 'Ventas recurrentes'),
    }
  if (row.status_key === 'cancelled')
    return {
      danger: false,
      text: __('It was cancelled', null, 'Ventas recurrentes'),
    }
  if (row.status_key === 'draft')
    return {
      danger: false,
      text: __('Draft, it needs a plan', null, 'Ventas recurrentes'),
    }
  return { danger: false, text: renewal(row) }
}

function renewal(row) {
  const days = Number(row.days_to_renewal)
  if (!Number.isFinite(days))
    return __('No renewal date', null, 'Ventas recurrentes')
  if (days < 0)
    return __(
      'It should have renewed {0} days ago',
      [-days],
      'Ventas recurrentes',
    )
  if (days === 0) return __('Renews today', null, 'Ventas recurrentes')
  if (days === 1) return __('Renews tomorrow', null, 'Ventas recurrentes')
  return __('Renews in {0} days', [days], 'Ventas recurrentes')
}

/** What a plan change costs today, from the days left in the cycle: shown until the server's own answer arrives. */
export function proration(sub, plan) {
  if (!sub || !plan) return null
  const days = Math.max(Number(sub.cycle_days || 30), 1)
  const left = Math.min(Math.max(Number(sub.remaining_days || 0), 0), days)
  const cents = (value) => Math.round(value * 100) / 100
  const credit = cents((Number(sub.amount || 0) * left) / days)
  const charge = cents((Number(plan.cost || 0) * left) / days)
  return { credit, charge, net: cents(charge - credit) }
}
