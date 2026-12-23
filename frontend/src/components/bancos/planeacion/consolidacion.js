// The statement of several companies (or branches) side by side, as one shape
// the page draws: columns, sections with their totals, and the closing line.
import { whole } from './lectura'

const num = (value) => Number(value) || 0
const some = (row) =>
  row.total || row.between || Object.values(row.values).some(Boolean)

const figure = (row) => ({
  values: Object.fromEntries(
    Object.entries(row?.by_company || {}).map(([key, value]) => [
      key,
      num(value),
    ]),
  ),
  between: num(row?.elimination),
  total: num(row?.net),
})

function section(key, title, totalLabel, rows, total) {
  return {
    key,
    title,
    totalLabel,
    rows: (rows || [])
      .map((row) => ({ key: row.key, label: row.account_name, ...figure(row) }))
      .filter(some)
      .sort((a, b) => Math.abs(b.total) - Math.abs(a.total)),
    total: figure(total),
  }
}

/** The companies with anything recorded, in the period or in the balance: an empty one is not a column, a line or part of «your companies». */
export function busyCompanies(data) {
  const totals = [
    ...Object.values(data?.pnl?.totals || {}),
    ...Object.values(data?.balance_sheet?.totals || {}),
  ]
  const busy = (data?.companies || []).filter((company) =>
    totals.some((total) => num(total?.by_company?.[company.name])),
  )
  return busy.length ? busy : (data?.companies || []).slice(0, 1)
}

/** The company columns; the short name heads a column, the whole one its tooltip. */
export function companyColumns(data) {
  return busyCompanies(data).map((company) => ({
    key: company.name,
    label: company.company_name || company.name,
    short: company.abbr || company.company_name || company.name,
  }))
}

export function resultSections(data) {
  const pnl = data?.pnl || {}
  return {
    sections: [
      section(
        'income',
        __('Came in', null, 'Planeación'),
        __('Total in', null, 'Planeación'),
        pnl.income,
        pnl.totals?.income,
      ),
      section(
        'expense',
        __('Went out', null, 'Planeación'),
        __('Total out', null, 'Planeación'),
        pnl.expense,
        pnl.totals?.expense,
      ),
    ],
    closing: {
      label: __('Profit', null, 'Planeación'),
      ...figure(pnl.totals?.net_profit),
    },
  }
}

export function balanceSections(data) {
  const sheet = data?.balance_sheet || {}
  return {
    sections: [
      section(
        'assets',
        __('What they have', null, 'Planeación'),
        __('Total assets', null, 'Planeación'),
        sheet.assets,
        sheet.totals?.assets,
      ),
      section(
        'liabilities',
        __('What they owe', null, 'Planeación'),
        __('Total liabilities', null, 'Planeación'),
        sheet.liabilities,
        sheet.totals?.liabilities,
      ),
      section(
        'equity',
        __('What is the owners’', null, 'Planeación'),
        __('Total equity', null, 'Planeación'),
        sheet.equity,
        sheet.totals?.equity,
      ),
    ],
    closing: {
      label: __('Liabilities and equity', null, 'Planeación'),
      ...figure(sheet.totals?.liabilities_and_equity),
    },
  }
}

/** One line per company, best first: what it made of what came in. */
export function companyLines(data, view, currency) {
  const pnl = data?.pnl?.totals || {}
  const sheet = data?.balance_sheet?.totals || {}
  const of = (total, key) => num(total?.by_company?.[key])
  return companyColumns(data)
    .map(({ key, label }) =>
      view === 'balance'
        ? {
            key,
            label,
            amount: of(sheet.equity, key),
            detail: __(
              'Has {0}, owes {1}',
              [
                whole(of(sheet.assets, key), currency),
                whole(of(sheet.liabilities, key), currency),
              ],
              'Planeación',
            ),
          }
        : {
            key,
            label,
            amount: of(pnl.net_profit, key),
            detail: __(
              '{0} came in, {1} went out',
              [
                whole(of(pnl.income, key), currency),
                whole(of(pnl.expense, key), currency),
              ],
              'Planeación',
            ),
          },
    )
    .sort((a, b) => b.amount - a.amount)
}

/** The branches of one company in the same shape (eliminaciones_cc.estado_resultados_centros_costo). */
export function branchStatement(data, currency) {
  const totals = data?.totals || {}
  const columns = (data?.cost_centers || []).map((row) => ({
    key: row.name,
    label: row.label,
    short: row.label,
  }))
  const part = (key, title, totalLabel) => ({
    key,
    title,
    totalLabel,
    rows: (data?.sections?.[key] || [])
      .map((row) => ({
        key: row.account,
        label: row.account_name,
        values: row.by_cost_center || {},
        between: 0,
        total: num(row.total),
      }))
      .filter(some)
      .sort((a, b) => Math.abs(b.total) - Math.abs(a.total)),
    total: {
      values: totals.by_cost_center?.[key] || {},
      between: 0,
      total: num(totals[key]),
    },
  })
  return {
    columns,
    sections: [
      part(
        'income',
        __('Came in', null, 'Planeación'),
        __('Total in', null, 'Planeación'),
      ),
      part(
        'cogs',
        __('Cost of what was sold', null, 'Planeación'),
        __('Total cost', null, 'Planeación'),
      ),
      part(
        'expenses',
        __('Expenses', null, 'Planeación'),
        __('Total expenses', null, 'Planeación'),
      ),
    ].filter((row) => row.rows.length),
    closing: {
      label: __('Profit', null, 'Planeación'),
      values: Object.fromEntries(
        (data?.cost_centers || []).map((row) => [
          row.name,
          num(row.net_margin),
        ]),
      ),
      between: 0,
      total: num(totals.net_margin),
    },
    lines: (data?.cost_centers || [])
      .map((row) => ({
        key: row.name,
        label: row.label,
        amount: num(row.net_margin),
        detail: __(
          '{0} came in, {1} % of the total',
          [
            whole(totals.by_cost_center?.income?.[row.name], currency),
            Math.round(num(row.income_share_pct)),
          ],
          'Planeación',
        ),
      }))
      .sort((a, b) => b.amount - a.amount),
  }
}

/** Currencies the server had no rate for, so it added them one to one; an empty company's changes nothing. */
export function missingRates(data) {
  const busy = new Set(busyCompanies(data).map((company) => company.name))
  return [
    ...new Set(
      (data?.exchange_rates || [])
        .filter(
          (rate) =>
            busy.has(rate.company) &&
            rate.source === 'fallback' &&
            rate.from_currency !== rate.to_currency,
        )
        .map((rate) => rate.from_currency),
    ),
  ]
}

export function usedRates(data) {
  return (data?.exchange_rates || []).filter(
    (rate) =>
      rate.from_currency !== rate.to_currency && rate.source !== 'fallback',
  )
}

const pad = (n) => String(n).padStart(2, '0')
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`
const lastDay = (y, m) => new Date(y, m, 0).getDate()

/** The dates of a period chip, from the shop's own today; {} is the server's own (this year). */
export function periodDates(key, today) {
  const [y, m] = String(today).split('-').map(Number)
  if (!y) return {}
  if (key === 'month') return { from: iso(y, m, 1), to: today }
  if (key === 'last-month') {
    const [py, pm] = m === 1 ? [y - 1, 12] : [y, m - 1]
    return { from: iso(py, pm, 1), to: iso(py, pm, lastDay(py, pm)) }
  }
  if (key === 'last-year')
    return { from: iso(y - 1, 1, 1), to: iso(y - 1, 12, 31) }
  return {}
}

const CSV_WORDS = {
  income: ['Resultados', 'Ingresos', 'Total ingresos'],
  expense: ['Resultados', 'Gastos', 'Total gastos'],
  assets: ['Balance', 'Activos', 'Total activos'],
  liabilities: ['Balance', 'Pasivos', 'Total pasivos'],
  equity: ['Balance', 'Capital', 'Total capital'],
}

/** Both statements with every account, for a spreadsheet. */
export function statementCsv(data) {
  const companies = data.companies || []
  const line = (report, part, label, row) => [
    report,
    part,
    label,
    ...companies.map((company) => row?.by_company?.[company.name] ?? 0),
    row?.elimination ?? 0,
    row?.net ?? 0,
  ]
  const block = (key, rows, total) => {
    const [report, part, totalLabel] = CSV_WORDS[key]
    return [
      ...(rows || []).map((row) => line(report, part, row.account_name, row)),
      line(report, part, totalLabel, total),
    ]
  }
  const { pnl = {}, balance_sheet: sheet = {} } = data
  return [
    [
      'Reporte',
      'Sección',
      'Concepto',
      ...companies.map((company) => company.company_name || company.name),
      'Eliminaciones',
      'Total consolidado',
    ],
    ...block('income', pnl.income, pnl.totals?.income),
    ...block('expense', pnl.expense, pnl.totals?.expense),
    line('Resultados', 'Total', 'Utilidad neta', pnl.totals?.net_profit),
    ...block('assets', sheet.assets, sheet.totals?.assets),
    ...block('liabilities', sheet.liabilities, sheet.totals?.liabilities),
    ...block('equity', sheet.equity, sheet.totals?.equity),
    line(
      'Balance',
      'Total',
      'Pasivo + Capital',
      sheet.totals?.liabilities_and_equity,
    ),
  ]
}

const cell = (value) => {
  const text = String(value ?? '')
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Hands the browser a file with these rows; the mark tells a spreadsheet the accents are UTF-8. */
export function downloadCsv(rows, name) {
  const text = `\ufeff${rows.map((row) => row.map(cell).join(',')).join('\n')}`
  const url = URL.createObjectURL(
    new Blob([text], { type: 'text/csv;charset=utf-8;' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
