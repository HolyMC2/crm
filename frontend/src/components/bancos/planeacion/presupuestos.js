// A year's budget judged by account. The server sends each account's plan and
// what the ledger says (doco.workspaces.consolidacion_presupuestos).
import { whole } from './lectura'

const num = (value) => Number(value) || 0

/** A spending account that passed its plan, is close to it, or fits; an income account is a goal and never «over». */
export function stateOf(row) {
  if (row.root_type === 'Income') return 'goal'
  return { excedido: 'over', alerta: 'near' }[row.status] || 'within'
}

/** The rows as the page lists them: spending first, the worst on top; income goals after. */
export function budgetRows(rows) {
  return (rows || [])
    .map((row) => ({
      ...row,
      key: `${row.cost_center}::${row.account}`,
      state: stateOf(row),
      used: num(row.utilization_pct),
      // how much of the year's plan should be used by today
      pace: num(row.budget_amount)
        ? (num(row.ytd_budget) / num(row.budget_amount)) * 100
        : 0,
    }))
    .sort(
      (a, b) => (a.state === 'goal') - (b.state === 'goal') || b.used - a.used,
    )
}

/** The page's answer over the spending accounts: `{ tone, title, detail, used, pace }`. */
export function budgetAnswer(rows, currency) {
  const spend = rows.filter((row) => row.state !== 'goal')
  if (!spend.length) return null
  const sum = (list, field) =>
    list.reduce((all, row) => all + num(row[field]), 0)
  const plan = sum(spend, 'budget_amount')
  const actual = sum(spend, 'actual_amount')
  const due = sum(spend, 'ytd_budget')
  const over = spend.filter((row) => row.state === 'over')
  const ahead = sum(spend, 'ytd_actual') - due
  const bar = {
    used: plan ? (actual / plan) * 100 : 0,
    pace: plan ? (due / plan) * 100 : 0,
  }
  const spent = __(
    'You have spent {0} of {1}',
    [whole(actual, currency), whole(plan, currency)],
    'Planeación',
  )
  if (over.length) {
    const excess = whole(
      over.reduce((all, row) => all - num(row.available_amount), 0),
      currency,
    )
    return {
      ...bar,
      tone: 'danger',
      title:
        over.length === 1
          ? __(
              'You are {0} over in {1}',
              [excess, over[0].account_name],
              'Planeación',
            )
          : __(
              'You are {0} over in {1} accounts',
              [excess, over.length],
              'Planeación',
            ),
      detail: spent,
    }
  }
  if (ahead > 0.5 && bar.pace < 100)
    return {
      ...bar,
      tone: 'warning',
      title: __(
        'You are spending {0} ahead of the year',
        [whole(ahead, currency)],
        'Planeación',
      ),
      detail: spent,
    }
  return {
    ...bar,
    tone: 'ok',
    title: __(
      'Within budget: {0} left',
      [whole(plan - actual, currency)],
      'Planeación',
    ),
    detail: spent,
  }
}

/** The view chips: «Todas» and each state somebody is in; [] when there is nothing to choose. */
export function stateChips(rows) {
  const label = {
    over: __('Over', null, 'Planeación'),
    near: __('Close to the limit', null, 'Planeación'),
    within: __('Within', null, 'Planeación'),
    goal: __('Income', null, 'Planeación'),
  }
  const found = Object.keys(label)
    .map((value) => ({
      value,
      label: label[value],
      count: rows.filter((row) => row.state === value).length,
    }))
    .filter((chip) => chip.count)
  if (found.length < 2) return []
  return [
    { value: '', label: __('All', null, 'Planeación'), count: rows.length },
    ...found,
  ]
}

let lineId = 0
/** One line of the budget form; `saved` marks an account the books already plan. */
export function budgetLine(account = '', amount = '', saved = false) {
  lineId += 1
  return { id: lineId, account, amount: String(amount), saved }
}

/** What the form opens with for a cost center: the accounts it already plans, or one blank line. */
export function budgetLines(board, costCenter) {
  const own = (board?.rows || []).filter(
    (row) => row.cost_center === costCenter,
  )
  return own.length
    ? own.map((row) => budgetLine(row.account, row.budget_amount, true))
    : [budgetLine()]
}
