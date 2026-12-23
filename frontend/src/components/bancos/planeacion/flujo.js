// The cash forecast in words and shapes. The server sends the weeks
// (doco.workspaces.flujo_13_semanas); everything here is arithmetic on them.
import { day, whole } from './lectura'

const num = (value) => Number(value) || 0

/** The weeks with their totals, judged against the shop's cushion. */
export function judge(weeks, cushion = 0) {
  return (weeks || []).map((week) => {
    const closing = num(week.closing_balance)
    return {
      ...week,
      closing,
      ins: num(
        week.inflows_total ??
          num(week.inflows_ar) + num(week.inflows_recurring),
      ),
      outs: num(
        week.outflows_total ??
          num(week.outflows_ap) + num(week.outflows_recurring),
      ),
      state: closing < 0 ? 'short' : closing < cushion ? 'low' : 'ok',
    }
  })
}

export function lowest(weeks) {
  return weeks.reduce(
    (low, week) => (!low || week.closing < low.closing ? week : low),
    null,
  )
}

/** Nothing to forecast: no money in any account and nothing owed either way. */
export function isBlank(data, weeks) {
  return !num(data?.saldo_inicial) && weeks.every((w) => !w.ins && !w.outs)
}

/** The page's answer: will the money last? `{ tone, title, detail }`. */
export function answer(data, weeks, currency) {
  const low = lowest(weeks)
  if (!low) return null
  const first = weeks.find((week) => week.state === 'short')
  const at = (week) => day(week.week_start)
  const lowLine = __(
    'Lowest point: {0}, week of {1}',
    [whole(low.closing, currency), at(low)],
    'Planeación',
  )
  if (first) {
    const missing = whole(Math.abs(low.closing), currency)
    return {
      tone: 'danger',
      title: __('The money runs out: {0} short', [missing], 'Planeación'),
      detail:
        first.week_index === low.week_index
          ? __('Week of {0}', [at(first)], 'Planeación')
          : __(
              'It runs out the week of {0} and the worst is the week of {1}',
              [at(first), at(low)],
              'Planeación',
            ),
    }
  }
  if (low.state === 'low')
    return {
      tone: 'warning',
      title: __('The money lasts, below your cushion', null, 'Planeación'),
      detail: lowLine,
    }
  // A forecast that rests on a few invoices says so instead of promising.
  const last = weeks.findLast((week) => week.ins || week.outs)
  const thin = (last?.week_index || 0) * 2 < weeks.length
  return {
    tone: 'ok',
    title: __('The money lasts {0} weeks', [weeks.length], 'Planeación'),
    detail: thin
      ? __(
          'With what is recorded: nothing falls due after {0}',
          [day(last?.week_end || weeks[0].week_start)],
          'Planeación',
        )
      : lowLine,
  }
}

/** Rows of the week table: weeks with nothing due that follow each other are one row. */
export function weekRows(weeks) {
  const rows = []
  for (const week of weeks) {
    const last = rows[rows.length - 1]
    if (week.ins || week.outs || week.state === 'short') rows.push({ week })
    else if (last?.quiet) {
      last.to = week.week_end
      last.count += 1
    } else
      rows.push({
        quiet: true,
        count: 1,
        from: week.week_start,
        to: week.week_end,
        week,
      })
  }
  return rows
}

/** The chart's axis: the zero line and each bar as percentages of the plot. */
export function plot(weeks, cushion = 0) {
  const values = weeks.map((week) => week.closing)
  const top = Math.max(0, cushion, ...values)
  const bottom = Math.min(0, ...values)
  const span = top - bottom || 1
  const y = (value) => ((top - value) / span) * 100
  return {
    top,
    bottom,
    zero: y(0),
    cushion: cushion > 0 ? y(cushion) : null,
    bars: weeks.map((week) => {
      const height = Math.max((Math.abs(week.closing) / span) * 100, 1.5)
      return { top: week.closing < 0 ? y(0) : y(0) - height, height }
    }),
  }
}

/** Quick cushions a shop can pick: a week and a month of what it pays out. */
export function cushionChoices(data, currency) {
  const weekly = num(data?.salidas_13s) / (num(data?.weeks_count) || 13)
  const step = weekly >= 10000 ? 1000 : 100
  const round = (n) => Math.ceil(n / step) * step
  const out = [{ value: 0, label: __('No cushion', null, 'Planeación') }]
  if (weekly > 0)
    out.push(
      {
        value: round(weekly),
        label: __(
          'One week, {0}',
          [whole(round(weekly), currency)],
          'Planeación',
        ),
      },
      {
        value: round(weekly * 4),
        label: __(
          'One month, {0}',
          [whole(round(weekly * 4), currency)],
          'Planeación',
        ),
      },
    )
  return out
}

const KEY = 'muelle:colchon:'

/** The cushion this browser keeps for a company. */
export function keptCushion(company) {
  try {
    return Math.max(0, num(localStorage.getItem(KEY + company)))
  } catch {
    return 0
  }
}

export function keepCushion(company, amount) {
  try {
    if (amount > 0) localStorage.setItem(KEY + company, String(amount))
    else localStorage.removeItem(KEY + company)
  } catch {
    // storage off: the cushion lasts this visit
  }
}
