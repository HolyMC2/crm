// What the shop holds in other currencies, by currency: its accounts, today's
// rate and what that rate changes (doco.workspaces.activos_monedas).
import { dayDiff, parseServerDate, relativeTime } from '@/utils/display'
import { formatNumber } from '@/utils/tenantFormat'
import { whole } from './lectura'

const num = (value) => Number(value) || 0
/** A rate this old no longer says what the money is worth. */
const STALE_DAYS = 7

export function rateText(value) {
  return formatNumber(value, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  })
}

/** One entry per currency with a balance, biggest first, then the ones with only a rate. */
export function currencyGroups(data) {
  const rates = new Map(
    (data?.rates || []).map((rate) => [rate.from_currency, rate]),
  )
  const groups = new Map()
  const group = (code) => {
    if (!groups.has(code))
      groups.set(code, {
        code,
        rate: rates.get(code) || null,
        rows: [],
        balance: 0,
        worth: 0,
        change: 0,
      })
    return groups.get(code)
  }
  for (const row of data?.exposures || []) {
    const own = group(row.currency)
    own.rows.push(row)
    own.balance += num(row.foreign_balance)
    own.worth += num(row.revalued_base_balance)
    own.change += num(row.unrealized_gain_loss)
  }
  const held = [...groups.values()].sort(
    (a, b) => Math.abs(b.worth) - Math.abs(a.worth),
  )
  for (const code of rates.keys()) group(code)
  return [
    ...held,
    ...[...groups.values()].filter((entry) => !entry.rows.length),
  ]
}

/** When a currency's rate is from, and whether that is too long ago. */
export function rateAge(rate, now = new Date()) {
  const from = parseServerDate(rate?.date)
  if (!from) return { words: '', stale: false }
  const days = -dayDiff(from, now)
  return {
    words:
      days <= 0 ? __('today', null, 'Planeación') : relativeTime(from, { now }),
    stale: days > STALE_DAYS,
  }
}

/** The page's answer: `{ title, detail, change }`, null when nothing is held. */
export function currencyAnswer(groups, currency) {
  const held = groups.filter((entry) => entry.rows.length)
  if (!held.length) return null
  const worth = held.reduce((all, entry) => all + entry.worth, 0)
  const change = held.reduce((all, entry) => all + entry.change, 0)
  const amount = whole(Math.abs(worth), currency)
  return {
    change,
    title:
      worth < 0
        ? __('You owe {0} in other currencies', [amount], 'Planeación')
        : __('You hold {0} in other currencies', [amount], 'Planeación'),
    detail:
      Math.abs(change) < 0.005
        ? __('Your books already say so.', null, 'Planeación')
        : change > 0
          ? __(
              'That is {0} more than your books say',
              [whole(change, currency)],
              'Planeación',
            )
          : __(
              'That is {0} less than your books say',
              [whole(-change, currency)],
              'Planeación',
            ),
  }
}

/** The balances today's rate changes: what booking the difference touches. */
export function changedRows(data) {
  return (data?.exposures || []).filter(
    (row) => row.has_rate && Math.abs(num(row.unrealized_gain_loss)) > 0,
  )
}

export function accountKind(type) {
  return (
    {
      Bank: __('Bank', null, 'Planeación'),
      Cash: __('Cash', null, 'Planeación'),
      Receivable: __('They owe you', null, 'Planeación'),
      Payable: __('You owe', null, 'Planeación'),
    }[type] || ''
  )
}

/** The answer with one rate changed, worked out as the server does: what the screen shows while the rate is saved. */
export function withRate(data, code, rate, date) {
  const exposures = (data.exposures || []).map((row) => {
    if (row.currency !== code) return row
    const worth = Math.round(num(row.foreign_balance) * rate * 100) / 100
    return {
      ...row,
      has_rate: true,
      current_rate: rate,
      revalued_base_balance: worth,
      unrealized_gain_loss:
        Math.round((worth - num(row.booked_base_balance)) * 100) / 100,
    }
  })
  const own = {
    from_currency: code,
    to_currency: data.company_currency,
    exchange_rate: rate,
    date,
  }
  return {
    ...data,
    exposures,
    rates: [
      own,
      ...(data.rates || []).filter((row) => row.from_currency !== code),
    ],
  }
}
