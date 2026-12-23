import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  all,
  appears,
  at,
  button,
  click,
  mountPage,
  refusal,
  sent,
  serve,
  text,
  write,
} from './helpers/planeacion.js'
import Presupuestos from '@/pages/Presupuestos.vue'

const { call, toast } = vi.hoisted(() => ({
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('frappe-ui', () => ({ call: (...args) => call(...args), toast }))

const READ = 'presupuestos_vs_real'
const SAVE = 'guardar_presupuesto'

function line(account_name, budget, actual, over = {}) {
  const used = (actual / budget) * 100
  return {
    account: `${account_name} - X`,
    account_name,
    root_type: 'Expense',
    cost_center: 'Centro - X',
    cost_center_name: 'Centro',
    action_if_annual_budget_exceeded: 'Stop',
    budget_amount: budget,
    actual_amount: actual,
    available_amount: budget - actual,
    utilization_pct: used,
    ytd_budget: budget / 2,
    ytd_actual: actual,
    status: used > 100 ? 'excedido' : used >= 80 ? 'alerta' : 'en_meta',
    months: [
      { month: '2026-01', label: 'Ene', budget: 100, actual: 150 },
      { month: '2026-02', label: 'Feb', budget: 100, actual: 0 },
    ],
    drilldown: {
      params: {
        company: 'Grupo Demo',
        cost_center: 'Centro - X',
        from_date: '2026-01-01',
        to_date: '2026-12-31',
      },
    },
    ...over,
  }
}
function board(rows, over = {}) {
  return {
    company: 'Grupo Demo',
    currency: 'MXN',
    fiscal_year: '2026',
    cost_center: null,
    can_edit: true,
    companies: [{ name: 'Grupo Demo' }],
    fiscal_years: [{ name: '2026' }],
    cost_centers: [{ name: 'Centro - X', label: 'Centro' }],
    accounts_catalog: ['Renta', 'Luz', 'Agua', 'Ventas'].map((label) => ({
      name: `${label} - X`,
      label,
    })),
    rows,
    ...over,
  }
}

describe('Presupuesto anual', () => {
  let page
  const open = async (answers) => {
    serve(call, answers)
    page = await mountPage(Presupuestos, {
      name: 'BancosPresupuestos',
      path: '/bancos/presupuestos',
    })
  }
  beforeEach(() => {
    call.mockReset()
    toast.success.mockReset()
  })
  afterEach(() => page?.unmount())

  it('says how much and where it went over, the worst account first', async () => {
    await open({
      [READ]: board([
        line('Renta', 1000, 400),
        line('Luz', 1000, 1300),
        line('Agua', 1000, 1100),
      ]),
    })
    expect(text(at('budget-respuesta'))).toBe('You are $400 over in 2 accounts')
    expect(text(at('budget-detalle'))).toBe('You have spent $2,800 of $3,000')
    expect(
      [...document.querySelectorAll('[data-budget-row]')].map(
        (row) => row.dataset.budgetRow,
      ),
    ).toEqual(['Luz - X', 'Agua - X', 'Renta - X'])
  })

  it('warns when the spending runs ahead of the year, before any account is over', async () => {
    await open({ [READ]: board([line('Renta', 1000, 700)]) })
    expect(text(at('budget-respuesta'))).toBe(
      'You are spending $200 ahead of the year',
    )
    page.unmount()
    await open({ [READ]: board([line('Renta', 1000, 400)]) })
    expect(text(at('budget-respuesta'))).toBe('Within budget: $600 left')
  })

  it('reads an income account as a goal, never as money overspent', async () => {
    await open({
      [READ]: board([
        line('Renta', 1000, 400),
        line('Ventas', 1000, 1500, { root_type: 'Income' }),
      ]),
    })
    expect(text(at('budget-respuesta'))).toBe('Within budget: $600 left')
    const sales = document.querySelector('[data-budget-row="Ventas - X"]')
    expect(text(sales)).toContain('Goal met')
    expect(text(sales)).not.toContain('over')
  })

  it('shows no year, branch or company to a shop with one of each', async () => {
    await open({ [READ]: board([line('Renta', 1000, 400)]) })
    expect(document.querySelector('[data-ui-filters-chip]')).toBeNull()
    expect(
      text(document.querySelector('[data-budget-row="Renta - X"]')),
    ).not.toContain('Centro')
  })

  it('filters by state and by branch in a shop with several', async () => {
    const cost_centers = [
      { name: 'Centro - X', label: 'Centro' },
      { name: 'Sur - X', label: 'Sur' },
    ]
    await open({
      [READ]: board([line('Renta', 1000, 400), line('Luz', 1000, 1300)], {
        cost_centers,
      }),
    })
    await click(document.querySelector('[data-chip="over"]'))
    expect(document.querySelectorAll('[data-budget-row]')).toHaveLength(1)
    await click(document.querySelector('[data-ui-filters-chip]'))
    await write('budget-cost-center', 'Sur - X')
    expect(sent(call, READ).at(-1)).toEqual({ cost_center: 'Sur - X' })
  })

  it('opens an account by month and goes on to its entries', async () => {
    await open({ [READ]: board([line('Luz', 1000, 1300)]) })
    await click(document.querySelector('[data-toggle-months="Luz - X"]'))
    expect(text(await appears('monthly-breakdown'))).toContain('Ene')
    await click(document.querySelector('[data-drilldown="Luz - X"]'))
    const route = page.router.currentRoute.value
    expect(route.name).toBe('CatalogoCuenta')
    expect(route.params.cuenta).toBe('Luz - X')
    expect(route.query).toMatchObject({
      centro: 'Centro - X',
      desde: '2026-01-01',
    })
  })

  it('edits what is planned and adds an account, never one twice', async () => {
    const next = board([line('Luz', 2000, 1300)])
    let refuse = true
    await open({
      [READ]: board([line('Luz', 1000, 1300)]),
      [SAVE]: () =>
        refuse
          ? refusal('El año está cerrado.', { status: 417 })
          : { board: next, docstatus: 0 },
    })
    await click('btn-definir-presupuesto')
    await appears('budget-form')
    // one branch: nothing to choose
    expect(at('form-cost-center')).toBeNull()
    await write(document.querySelector('[data-form-saved="Luz - X"]'), '2,000')
    await click('btn-add-account')
    const select = document.querySelector('[data-form-account="0"]')
    expect([...select.options].map((o) => o.value)).not.toContain('Luz - X')
    await write(select, 'Agua - X')
    await write(document.querySelector('[data-form-amount="0"]'), '600')
    expect(text(at('form-total'))).toContain('$2,600')

    await click('btn-save-budget')
    expect(text(at('form-error'))).toBe('El año está cerrado.')
    refuse = false
    await click('btn-save-budget')
    const [first, second] = sent(call, SAVE)
    expect(second).toMatchObject({
      company: 'Grupo Demo',
      fiscal_year: '2026',
      cost_center: 'Centro - X',
      action_if_annual_budget_exceeded: 'Stop',
      accounts: [
        { account: 'Luz - X', budget_amount: 2000 },
        { account: 'Agua - X', budget_amount: 600 },
      ],
    })
    // the second try is the same write, so the server keeps one
    expect(second.request_id).toBe(first.request_id)
    // a draft neither warns nor blocks yet, so it is not called done
    expect(toast.success.mock.calls[0][0]).toContain('Saved as a draft')
    expect(text(at('budget-respuesta'))).toContain('ahead of the year')
  })

  it('lets someone who only reads see the budget without a way to change it', async () => {
    await open({
      [READ]: board([line('Renta', 1000, 400)], { can_edit: false }),
    })
    expect(at('btn-definir-presupuesto')).toBeNull()
    page.unmount()
    await open({ [READ]: board([], { can_edit: false }) })
    expect(text(at('budget-empty'))).toContain('Whoever keeps the books')
    expect(all('budget-empty')[0].querySelector('button')).toBeNull()
  })

  it('says whom to ask when the role may not enter', async () => {
    await open({ [READ]: refusal('Pide permiso al encargado.') })
    expect(
      text(document.querySelector('[data-pane-state="denied"]')),
    ).toContain('Pide permiso al encargado.')
    expect(() => button('Retry')).toThrow()
  })
})
