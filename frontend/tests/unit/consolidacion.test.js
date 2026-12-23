import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  all,
  appears,
  at,
  button,
  click,
  mountPage,
  sent,
  serve,
  text,
} from './helpers/planeacion.js'
import Consolidacion from '@/pages/Consolidacion.vue'
import {
  periodDates,
  statementCsv,
} from '@/components/bancos/planeacion/consolidacion'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', () => ({
  call: (...args) => call(...args),
  toast: { success: vi.fn(), error: vi.fn() },
}))

const READ = 'consolidado_financiero'
const NAMES = ['Tienda', 'Taller']

/** `rows` are [name, [per company], elimination]. */
function statement(names, { income, expense, ...over } = {}) {
  const row = ([account_name, values, elimination = 0]) => ({
    key: account_name,
    account_name,
    by_company: Object.fromEntries(names.map((n, i) => [n, values[i] || 0])),
    elimination,
    net: values.reduce((a, b) => a + b, 0) + elimination,
  })
  const total = (rows) => ({
    by_company: Object.fromEntries(
      names.map((n) => [n, rows.reduce((a, r) => a + r.by_company[n], 0)]),
    ),
    elimination: rows.reduce((a, r) => a + r.elimination, 0),
    net: rows.reduce((a, r) => a + r.net, 0),
  })
  const less = (a, b) => ({
    by_company: Object.fromEntries(
      names.map((n) => [n, a.by_company[n] - b.by_company[n]]),
    ),
    elimination: a.elimination - b.elimination,
    net: a.net - b.net,
  })
  const ins = income.map(row)
  const outs = expense.map(row)
  const zero = total([])
  return {
    companies: names.map((name) => ({ name, abbr: name.slice(0, 2) })),
    available_companies: names.map((name) => ({ name })),
    available_currencies: ['MXN'],
    target_currency: 'MXN',
    from_date: '2026-01-01',
    to_date: '2026-12-22',
    exchange_rates: [],
    pnl: {
      income: ins,
      expense: outs,
      totals: {
        income: total(ins),
        expense: total(outs),
        net_profit: less(total(ins), total(outs)),
      },
    },
    balance_sheet: {
      assets: [],
      liabilities: [],
      equity: [],
      totals: {
        assets: zero,
        liabilities: zero,
        equity: zero,
        liabilities_and_equity: zero,
      },
      balance_check: { is_balanced: true },
    },
    ...over,
  }
}
const two = (over) =>
  statement(NAMES, {
    income: [
      ['Ventas', [500, 900]],
      ['Rentas', [100, 0], -100],
      ['Sin uso', [0, 0]],
    ],
    expense: [
      ['Sueldos', [450, 200]],
      ['Renta', [0, 100], -100],
    ],
    ...over,
  })

describe('Consolidación', () => {
  let page
  const open = async (answers) => {
    serve(call, { 'client.get_count': 2, ...answers })
    page = await mountPage(Consolidacion, {
      name: 'BancosConsolidacion',
      path: '/bancos/consolidacion',
    })
  }
  const tabs = () =>
    [
      ...document.querySelectorAll(
        '[data-testid="consolidacion-vista"] button',
      ),
    ].map(text)
  beforeEach(() => {
    call.mockReset()
  })
  afterEach(() => page?.unmount())

  it('says what the companies made together and puts the best one first', async () => {
    await open({ [READ]: two() })
    expect(sent(call, READ)[0]).toMatchObject({ target_currency: 'MXN' })
    expect(text(at('consolidacion-respuesta'))).toBe(
      'Your 2 companies made $750',
    )
    expect(
      [...document.querySelectorAll('[data-linea]')].map(
        (row) => row.dataset.linea,
      ),
    ).toEqual(['Taller', 'Tienda'])
    // an account nobody used is not a row
    expect(text(at('table-pnl'))).not.toContain('Sin uso')
    expect(text(at('total-income'))).toBe('$1,400')
  })

  it('narrows the statement to the company that is tapped, and back', async () => {
    await open({ [READ]: two() })
    await click(document.querySelector('[data-linea="Tienda"]'))
    expect(text(at('total-cierre'))).toBe('$150')
    expect(text(at('compara-tabla'))).not.toContain('between them')
    await click('compara-todas')
    expect(text(at('total-cierre'))).toBe('$750')
  })

  it('leaves out everything about several companies when there is one', async () => {
    await open({
      'client.get_count': 1,
      [READ]: statement(['Tienda'], {
        income: [['Ventas', [500]]],
        expense: [['Sueldos', [700]]],
      }),
    })
    expect(text(at('consolidacion-respuesta'))).toBe('Tienda lost $200')
    expect(at('compara-lista')).toBeNull()
    expect(tabs()).toEqual(['Results', 'Balance'])
    await click(document.querySelector('[data-ui-filters-chip]'))
    expect(at('toggle-intercompany')).toBeNull()
    expect(all('company-Tienda')).toHaveLength(0)
    expect(all('currency-MXN')).toHaveLength(0)
  })

  it('counts and shows only the companies with something recorded', async () => {
    await open({
      [READ]: statement(['Tienda', 'Vieja', 'Dormida'], {
        income: [['Ventas', [500, 0, 0]]],
        expense: [['Sueldos', [200, 0, 0]]],
        exchange_rates: [
          {
            company: 'Vieja',
            from_currency: 'USD',
            to_currency: 'MXN',
            source: 'missing',
            has_entries: false,
          },
        ],
      }),
    })
    expect(text(at('consolidacion-respuesta'))).toBe('Tienda made $300')
    expect(at('compara-lista')).toBeNull()
    expect(text(at('consolidacion-vacias'))).toBe(
      '2 other companies have nothing recorded.',
    )
    // a rate that would change nothing is not asked for
    expect(at('fx-missing')).toBeNull()
  })

  it('offers the branches only where a company has more than one', async () => {
    await open({ [READ]: two() })
    expect(tabs()).not.toContain('By branch')
    page.unmount()
    await open({
      'client.get_count': 5,
      [READ]: two(),
      estado_resultados_centros_costo: {
        currency: 'MXN',
        cost_centers: [
          { name: 'C', label: 'Centro', net_margin: 60, income_share_pct: 100 },
          { name: 'S', label: 'Sur', net_margin: -10, income_share_pct: 0 },
        ],
        sections: {
          income: [
            {
              account: 'V',
              account_name: 'Ventas',
              by_cost_center: { C: 100 },
              total: 100,
            },
          ],
          cogs: [],
          expenses: [],
        },
        totals: { income: 100, net_margin: 50, by_cost_center: {} },
      },
    })
    expect(sent(call, 'estado_resultados_centros_costo')).toHaveLength(0)
    await click(button('By branch'))
    await appears('cc-pnl-table')
    expect(sent(call, 'estado_resultados_centros_costo')).toEqual([
      { company: 'Tienda', from_date: '2026-01-01', to_date: '2026-12-22' },
    ])
    expect(document.querySelector('[data-linea="S"]').textContent).toContain(
      '−$10',
    )
  })

  it('says which currency has no rate and is not in the total, and leads to its rate', async () => {
    await open({
      [READ]: two({
        exchange_rates: [
          {
            company: 'Taller',
            from_currency: 'USD',
            to_currency: 'MXN',
            source: 'missing',
            has_entries: true,
          },
        ],
      }),
    })
    expect(text(at('fx-missing'))).toContain('USD')
    await click(button('Set the rate'))
    expect(page.router.currentRoute.value.name).toBe('BancosMonedas')
  })

  it('reads again for a period, fewer companies and the sales between them', async () => {
    await open({ [READ]: two() })
    await click(document.querySelector('[data-chip="last-month"]'))
    expect(sent(call, READ).at(-1)).toMatchObject({
      from_date: '2026-11-01',
      to_date: '2026-11-30',
    })
    await click(document.querySelector('[data-ui-filters-chip]'))
    await click('company-Taller')
    expect(sent(call, READ).at(-1).companies).toEqual(['Tienda'])
    const row = at('toggle-intercompany')
    await click(
      row.matches('[role="switch"]')
        ? row
        : row.querySelector('[role="switch"]') || row,
    )
    expect(sent(call, READ).at(-1).eliminate_intercompany).toBe(false)
  })

  it('leaves the sales between companies as a draft and opens it', async () => {
    const pair = {
      pair_id: 'p',
      seller_company: 'Tienda',
      buyer_company: 'Taller',
      sales_total: 100,
      purchase_total: 100,
      matched_revenue_expense: 100,
      matched_ar_ap: 0,
      has_unmatched_diff: false,
    }
    const nothing = { ...pair, pair_id: 'q', matched_revenue_expense: 0 }
    await open({
      [READ]: two(),
      detectar_eliminaciones_intercompania: {
        currency: 'MXN',
        can_create_draft: true,
        pairs: [pair, nothing],
        summary: { total_eliminable_pnl: 100 },
      },
      crear_borrador_eliminacion: { journal_entry: 'JE-1', total_debit: 100 },
    })
    await click(button('Between them'))
    await appears('ic-pairs-list')
    expect(document.querySelector('[data-pair="p"]').textContent).toContain(
      'Tienda sold to Taller',
    )
    await click('btn-create-ic-draft')
    expect(sent(call, 'crear_borrador_eliminacion')).toEqual([
      { company: 'Tienda', posting_date: '2026-12-22', pairs: [pair] },
    ])
    expect(text(at('ic-draft-notice'))).toContain('JE-1')
    expect(at('ic-draft-notice').getAttribute('href')).toContain('JE-1')
    expect(at('btn-create-ic-draft')).toBeNull()
  })
})

describe('the consolidated spreadsheet and the period dates', () => {
  it('writes every account of both statements, the unused ones too', () => {
    const rows = statementCsv(two())
    expect(rows[0]).toEqual([
      'Reporte',
      'Sección',
      'Concepto',
      'Tienda',
      'Taller',
      'Eliminaciones',
      'Total consolidado',
    ])
    expect(rows).toContainEqual([
      'Resultados',
      'Ingresos',
      'Rentas',
      100,
      0,
      -100,
      0,
    ])
    expect(rows).toContainEqual([
      'Resultados',
      'Total',
      'Utilidad neta',
      150,
      600,
      0,
      750,
    ])
    expect(rows.some((row) => row[2] === 'Sin uso')).toBe(true)
  })

  it('counts a month back over the new year', () => {
    expect(periodDates('last-month', '2026-01-15')).toEqual({
      from: '2025-12-01',
      to: '2025-12-31',
    })
    expect(periodDates('month', '2026-02-10')).toEqual({
      from: '2026-02-01',
      to: '2026-02-10',
    })
    expect(periodDates('', '2026-02-10')).toEqual({})
  })
})
