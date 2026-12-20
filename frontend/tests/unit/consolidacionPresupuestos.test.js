import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import ConsolidacionPresupuestos from '@/pages/ConsolidacionPresupuestos.vue'

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  push: vi.fn(),
  toastSuccess: vi.fn(),
  route: {
    name: 'BancosConsolidacion',
    path: '/bancos/consolidacion',
    query: {},
  },
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => mocks.call(...args),
  toast: { success: (...args) => mocks.toastSuccess(...args), error: vi.fn() },
}))

vi.mock('vue-router', () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({ push: (...args) => mocks.push(...args) }),
}))

vi.mock('@/components/ui', () => {
  const AppBar = {
    props: ['title', 'context', 'back', 'backLabel', 'loading'],
    setup:
      (props, { slots }) =>
      () =>
        h('header', { 'data-appbar': true }, [
          h('h1', props.title),
          slots.actions?.(),
        ]),
  }
  const BottomSheet = {
    props: ['open', 'title', 'subtitle', 'dismissible'],
    emits: ['update:open'],
    setup:
      (props, { slots }) =>
      () =>
        props.open
          ? h('div', { 'data-sheet': true, role: 'dialog' }, [
              h('h2', props.title),
              slots.default?.(),
            ])
          : null,
  }
  const Button = {
    props: ['label', 'variant', 'loading', 'disabled', 'type'],
    emits: ['click'],
    setup:
      (props, { emit, attrs }) =>
      () =>
        h(
          'button',
          {
            ...attrs,
            type: props.type || 'button',
            disabled: props.disabled || props.loading,
            onClick: (e) => emit('click', e),
          },
          props.label,
        ),
  }
  const EmptyState = {
    props: ['title', 'message', 'action', 'state'],
    emits: ['action'],
    setup:
      (props, { emit, attrs }) =>
      () =>
        h('div', { ...attrs, 'data-empty-state': props.state || 'empty' }, [
          h('p', props.title),
          props.message ? h('p', props.message) : null,
          props.action
            ? h(
                'button',
                { type: 'button', onClick: () => emit('action') },
                props.action,
              )
            : null,
        ]),
  }
  const KpiGrid = {
    setup:
      (_, { slots, attrs }) =>
      () =>
        h('div', attrs, slots.default?.()),
  }
  const KpiTile = {
    props: ['label', 'value', 'hint', 'tone'],
    setup:
      (props, { attrs }) =>
      () =>
        h('div', { ...attrs, 'data-kpi-tone': props.tone || 'default' }, [
          h('span', props.label),
          h('strong', props.value),
          props.hint ? h('small', props.hint) : null,
        ]),
  }
  const Segmented = {
    props: ['modelValue', 'options', 'label'],
    emits: ['update:modelValue'],
    setup:
      (props, { emit, attrs }) =>
      () =>
        h(
          'div',
          attrs,
          (props.options || []).map((opt) =>
            h(
              'button',
              {
                type: 'button',
                'data-tab': opt.value,
                'aria-pressed': String(opt.value === props.modelValue),
                onClick: () => emit('update:modelValue', opt.value),
              },
              opt.label,
            ),
          ),
        ),
  }
  const StatusChip = {
    props: ['label', 'tone'],
    setup: (props) => () =>
      h(
        'span',
        { 'data-status-chip': true, 'data-tone': props.tone },
        props.label,
      ),
  }
  const Switch = {
    props: ['modelValue', 'label', 'description'],
    emits: ['update:modelValue'],
    setup:
      (props, { emit, attrs }) =>
      () =>
        h(
          'button',
          {
            ...attrs,
            type: 'button',
            role: 'switch',
            'aria-checked': String(Boolean(props.modelValue)),
            onClick: () => emit('update:modelValue', !props.modelValue),
          },
          props.label,
        ),
  }
  return {
    AppBar,
    BottomSheet,
    Button,
    EmptyState,
    KpiGrid,
    KpiTile,
    Segmented,
    StatusChip,
    Switch,
  }
})

function sampleConsolidado(eliminate = true) {
  return {
    companies: [
      {
        name: 'Alpha SA',
        company_name: 'Alpha SA',
        abbr: 'A',
        currency: 'MXN',
        pnl_rate: 1,
        bs_rate: 1,
      },
      {
        name: 'Beta US',
        company_name: 'Beta US',
        abbr: 'B',
        currency: 'USD',
        pnl_rate: 18,
        bs_rate: 20,
      },
    ],
    available_companies: [
      {
        name: 'Alpha SA',
        company_name: 'Alpha SA',
        abbr: 'A',
        currency: 'MXN',
      },
      { name: 'Beta US', company_name: 'Beta US', abbr: 'B', currency: 'USD' },
    ],
    available_currencies: ['MXN', 'USD'],
    target_currency: 'MXN',
    from_date: '2026-01-01',
    to_date: '2026-03-31',
    eliminate_intercompany: eliminate,
    exchange_rates: [
      {
        company: 'Alpha SA',
        from_currency: 'MXN',
        to_currency: 'MXN',
        pnl_rate: 1,
        bs_rate: 1,
        source: 'same_currency',
      },
      {
        company: 'Beta US',
        from_currency: 'USD',
        to_currency: 'MXN',
        pnl_rate: 18,
        bs_rate: 20,
        source: 'currency_exchange',
      },
    ],
    pnl: {
      income: [
        {
          key: 'Income::4010',
          account_name: 'Ventas',
          by_company: { 'Alpha SA': 10000, 'Beta US': 18000 },
          gross: 28000,
          elimination: eliminate ? -2000 : 0,
          net: eliminate ? 26000 : 28000,
        },
      ],
      expense: [
        {
          key: 'Expense::6010',
          account_name: 'Gastos operativos',
          by_company: { 'Alpha SA': 4000, 'Beta US': 7200 },
          gross: 11200,
          elimination: eliminate ? -2000 : 0,
          net: eliminate ? 9200 : 11200,
        },
      ],
      totals: {
        income: {
          by_company: { 'Alpha SA': 10000, 'Beta US': 18000 },
          gross: 28000,
          elimination: eliminate ? -2000 : 0,
          net: eliminate ? 26000 : 28000,
        },
        expense: {
          by_company: { 'Alpha SA': 4000, 'Beta US': 7200 },
          gross: 11200,
          elimination: eliminate ? -2000 : 0,
          net: eliminate ? 9200 : 11200,
        },
        net_profit: {
          by_company: { 'Alpha SA': 6000, 'Beta US': 10800 },
          gross: 16800,
          elimination: 0,
          net: 16800,
        },
      },
    },
    balance_sheet: {
      assets: [
        {
          key: 'Asset::1020',
          account_name: 'Bancos',
          by_company: { 'Alpha SA': 10000, 'Beta US': 12000 },
          gross: 22000,
          elimination: eliminate ? -1500 : 0,
          net: eliminate ? 20500 : 22000,
        },
      ],
      liabilities: [
        {
          key: 'Liability::2010',
          account_name: 'Proveedores',
          by_company: { 'Alpha SA': 4000, 'Beta US': 0 },
          gross: 4000,
          elimination: eliminate ? -1500 : 0,
          net: eliminate ? 2500 : 4000,
        },
      ],
      equity: [
        {
          key: 'Equity::__current_result__',
          account_name: 'Resultado del ejercicio',
          by_company: { 'Alpha SA': 6000, 'Beta US': 12000 },
          gross: 18000,
          elimination: 0,
          net: 18000,
        },
      ],
      totals: {
        assets: {
          by_company: { 'Alpha SA': 10000, 'Beta US': 12000 },
          gross: 22000,
          elimination: eliminate ? -1500 : 0,
          net: eliminate ? 20500 : 22000,
        },
        liabilities: {
          by_company: { 'Alpha SA': 4000, 'Beta US': 0 },
          gross: 4000,
          elimination: eliminate ? -1500 : 0,
          net: eliminate ? 2500 : 4000,
        },
        equity: {
          by_company: { 'Alpha SA': 6000, 'Beta US': 12000 },
          gross: 18000,
          elimination: 0,
          net: 18000,
        },
        liabilities_and_equity: {
          by_company: { 'Alpha SA': 10000, 'Beta US': 12000 },
          gross: 22000,
          elimination: eliminate ? -1500 : 0,
          net: eliminate ? 20500 : 22000,
        },
      },
      balance_check: { gross_diff: 0, net_diff: 0, is_balanced: true },
    },
    eliminations_summary: { enabled: eliminate, count: 4 },
  }
}

function samplePresupuestos() {
  return {
    company: 'Alpha SA',
    currency: 'MXN',
    fiscal_year: '2026',
    year_start_date: '2026-01-01',
    year_end_date: '2026-12-31',
    cost_center: null,
    can_edit: true,
    companies: [
      { name: 'Alpha SA', company_name: 'Alpha SA', currency: 'MXN' },
    ],
    fiscal_years: [
      {
        name: '2026',
        year_start_date: '2026-01-01',
        year_end_date: '2026-12-31',
      },
    ],
    cost_centers: [
      { name: 'Sucursal Norte - A', label: 'Sucursal Norte' },
      { name: 'Sucursal Sur - A', label: 'Sucursal Sur' },
    ],
    accounts_catalog: [
      { name: 'Renta - A', label: 'Renta', root_type: 'Expense' },
      { name: 'Marketing - A', label: 'Marketing', root_type: 'Expense' },
      { name: 'Papeleria - A', label: 'Papelería', root_type: 'Expense' },
    ],
    existing_budget: null,
    summary: {
      total_budget: 135000,
      total_actual: 75200,
      total_available: 59800,
      utilization_pct: 55.7,
      status: 'en_meta',
      counts: { total: 3, en_meta: 1, alerta: 1, excedido: 1, at_risk: 2 },
    },
    rows: [
      {
        budget_name: 'BUD-001',
        company: 'Alpha SA',
        cost_center: 'Sucursal Norte - A',
        cost_center_name: 'Sucursal Norte',
        account: 'Papeleria - A',
        account_name: 'Papelería',
        budget_amount: 5000,
        actual_amount: 6000,
        available_amount: -1000,
        utilization_pct: 120,
        status: 'excedido',
        months: [
          { month: '2026-01', label: 'Ene', budget: 416.67, actual: 6000 },
        ],
        drilldown: {
          params: {
            company: 'Alpha SA',
            account: 'Papeleria - A',
            cost_center: 'Sucursal Norte - A',
            from_date: '2026-01-01',
            to_date: '2026-12-31',
          },
        },
      },
      {
        budget_name: 'BUD-001',
        company: 'Alpha SA',
        cost_center: 'Sucursal Norte - A',
        cost_center_name: 'Sucursal Norte',
        account: 'Marketing - A',
        account_name: 'Marketing',
        budget_amount: 10000,
        actual_amount: 9200,
        available_amount: 800,
        utilization_pct: 92,
        status: 'alerta',
        months: [
          { month: '2026-01', label: 'Ene', budget: 833.33, actual: 9200 },
        ],
        drilldown: {
          params: { company: 'Alpha SA', account: 'Marketing - A' },
        },
      },
      {
        budget_name: 'BUD-001',
        company: 'Alpha SA',
        cost_center: 'Sucursal Norte - A',
        cost_center_name: 'Sucursal Norte',
        account: 'Renta - A',
        account_name: 'Renta',
        budget_amount: 120000,
        actual_amount: 60000,
        available_amount: 60000,
        utilization_pct: 50,
        status: 'en_meta',
        months: [
          { month: '2026-01', label: 'Ene', budget: 10000, actual: 10000 },
        ],
        drilldown: { params: { company: 'Alpha SA', account: 'Renta - A' } },
      },
    ],
  }
}

async function flush() {
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('ConsolidacionPresupuestos', () => {
  let host
  let app

  beforeEach(() => {
    mocks.call.mockReset()
    mocks.push.mockReset()
    mocks.toastSuccess.mockReset()
    Object.assign(
      mocks.route,
      reactive({
        name: 'BancosConsolidacion',
        path: '/bancos/consolidacion',
        query: {},
      }),
    )
    window.sysdefaults = { currency: 'MXN' }
    window.country_code = 'MX'
    host = document.createElement('div')
    document.body.appendChild(host)
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  function mountPage() {
    app = createApp(ConsolidacionPresupuestos)
    app.mount(host)
  }

  it('renders consolidated P&L, Balance Sheet, FX rates, and balance check badge', async () => {
    mocks.call.mockResolvedValueOnce(sampleConsolidado(true))
    mountPage()
    await flush()

    expect(mocks.call).toHaveBeenCalledWith(
      'doco.workspaces.consolidacion_presupuestos.consolidado_financiero',
      { eliminate_intercompany: true },
    )
    expect(
      host.querySelector('[data-testid="fx-rates-banner"]').textContent,
    ).toContain('Beta US')
    expect(
      host.querySelector('[data-testid="balance-check-bar"]').textContent,
    ).toContain('Balance cuadrado')
    expect(
      host.querySelector('[data-testid="pnl-income-net"]').textContent,
    ).toContain('26,000')
    expect(
      host.querySelector('[data-testid="bs-assets-net"]').textContent,
    ).toContain('20,500')
    expect(
      host.querySelector('[data-testid="bs-liab-eq-net"]').textContent,
    ).toContain('20,500')
  })

  it('toggles intercompany eliminations and reloads gross totals', async () => {
    mocks.call
      .mockResolvedValueOnce(sampleConsolidado(true))
      .mockResolvedValueOnce(sampleConsolidado(false))
    mountPage()
    await flush()

    expect(
      host.querySelector('[data-testid="pnl-income-net"]').textContent,
    ).toContain('26,000')
    const toggle = host.querySelector('[data-testid="toggle-intercompany"]')
    toggle.click()
    await flush()

    expect(mocks.call).toHaveBeenLastCalledWith(
      'doco.workspaces.consolidacion_presupuestos.consolidado_financiero',
      expect.objectContaining({ eliminate_intercompany: false }),
    )
    expect(
      host.querySelector('[data-testid="pnl-income-net"]').textContent,
    ).toContain('28,000')
  })

  it('toggles company pills and keeps at least one company selected', async () => {
    mocks.call
      .mockResolvedValueOnce(sampleConsolidado(true))
      .mockResolvedValueOnce(sampleConsolidado(true))
    mountPage()
    await flush()

    const betaPill = host.querySelector('[data-company-pill="Beta US"]')
    betaPill.click()
    await flush()

    expect(mocks.call).toHaveBeenLastCalledWith(
      'doco.workspaces.consolidacion_presupuestos.consolidado_financiero',
      expect.objectContaining({ companies: ['Alpha SA'] }),
    )

    // Clicking the last remaining company does not remove it or trigger a call.
    const alphaPill = host.querySelector('[data-company-pill="Alpha SA"]')
    alphaPill.click()
    await flush()
    expect(mocks.call).toHaveBeenCalledTimes(2)
  })

  it('downloads CSV with P&L and Balance Sheet data', async () => {
    mocks.call.mockResolvedValueOnce(sampleConsolidado(true))
    const createUrl = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:test-csv')
    const revokeUrl = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => {})
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})

    mountPage()
    await flush()
    host.querySelector('[data-testid="download-csv"]').click()

    expect(createUrl).toHaveBeenCalledTimes(1)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(revokeUrl).toHaveBeenCalledWith('blob:test-csv')
    createUrl.mockRestore()
    revokeUrl.mockRestore()
    clickSpy.mockRestore()
  })

  it('renders budget KPIs, traffic-light badges, monthly breakdown, and drilldown navigation', async () => {
    mocks.route.name = 'BancosPresupuestos'
    mocks.route.path = '/bancos/presupuestos'
    mocks.call.mockResolvedValueOnce(samplePresupuestos())

    mountPage()
    await flush()

    expect(mocks.call).toHaveBeenCalledWith(
      'doco.workspaces.consolidacion_presupuestos.presupuestos_vs_real',
      {},
    )
    expect(
      host.querySelector('[data-tile="presupuestado"]').textContent,
    ).toContain('135,000')
    expect(host.querySelector('[data-tile="ejercido"]').textContent).toContain(
      '75,200',
    )
    expect(
      host.querySelector('[data-tile="disponible"]').textContent,
    ).toContain('59,800')
    expect(host.querySelector('[data-tile="en-alerta"]').textContent).toContain(
      '2',
    )

    const chips = [...host.querySelectorAll('[data-status-chip]')].map(
      (el) => ({
        text: el.textContent,
        tone: el.getAttribute('data-tone'),
      }),
    )
    expect(chips).toEqual([
      { text: 'Excedido', tone: 'danger' },
      { text: 'En alerta', tone: 'warning' },
      { text: 'En meta', tone: 'success' },
    ])

    // Expand monthly breakdown
    host.querySelector('[data-toggle-months="Papeleria - A"]').click()
    await flush()
    expect(
      host.querySelector('[data-testid="monthly-breakdown"]').textContent,
    ).toContain('Ene')

    // Drill-down link navigates to account ledger with filters
    host.querySelector('[data-drilldown="Papeleria - A"]').click()
    expect(mocks.push).toHaveBeenCalledWith({
      name: 'CatalogoCuenta',
      params: { cuenta: 'Papeleria - A' },
      query: {
        empresa: 'Alpha SA',
        centro: 'Sucursal Norte - A',
        desde: '2026-01-01',
        hasta: '2026-12-31',
      },
    })
  })

  it('opens Definir presupuesto sheet and saves a budget via guardar_presupuesto', async () => {
    mocks.route.name = 'BancosPresupuestos'
    mocks.route.path = '/bancos/presupuestos'
    const initial = samplePresupuestos()
    const updated = samplePresupuestos()
    updated.summary.total_budget = 180000
    mocks.call.mockResolvedValueOnce(initial).mockResolvedValueOnce({
      name: 'BUD-002',
      status: 'created',
      board: updated,
    })

    mountPage()
    await flush()

    host.querySelector('[data-testid="btn-definir-presupuesto"]').click()
    await flush()
    expect(host.querySelector('[data-testid="budget-form"]')).toBeTruthy()

    const ccSelect = host.querySelector('[data-testid="form-cost-center"]')
    ccSelect.value = 'Sucursal Sur - A'
    ccSelect.dispatchEvent(new Event('change'))

    const amountInput = host.querySelector('[data-form-amount="0"]')
    amountInput.value = '180000'
    amountInput.dispatchEvent(new Event('input'))
    await flush()

    host
      .querySelector('[data-testid="budget-form"]')
      .dispatchEvent(new Event('submit'))
    await flush()

    expect(mocks.call).toHaveBeenLastCalledWith(
      'doco.workspaces.consolidacion_presupuestos.guardar_presupuesto',
      expect.objectContaining({
        company: 'Alpha SA',
        fiscal_year: '2026',
        cost_center: 'Sucursal Sur - A',
        action_if_annual_budget_exceeded: 'Warn',
        accounts: [{ account: 'Renta - A', budget_amount: 180000 }],
        request_id: expect.any(String),
      }),
    )
    expect(mocks.toastSuccess).toHaveBeenCalledWith('Presupuesto guardado')
    expect(host.querySelector('[data-testid="budget-form"]')).toBeNull()
    expect(
      host.querySelector('[data-tile="presupuestado"]').textContent,
    ).toContain('180,000')
  })

  it('shows friendly error state when API fails', async () => {
    mocks.call.mockRejectedValueOnce(new Error('Sin conexión'))
    mountPage()
    await flush()

    const alert = host.querySelector('[data-empty-state="error"]')
    expect(alert).toBeTruthy()
    expect(alert.textContent).toContain('No pudimos armar la consolidación')
  })

  it('switches tabs via Segmented control and pushes the matching route', async () => {
    mocks.call.mockResolvedValueOnce(sampleConsolidado(true))
    mountPage()
    await flush()

    host.querySelector('[data-tab="presupuestos"]').click()
    expect(mocks.push).toHaveBeenCalledWith({ name: 'BancosPresupuestos' })
  })

  it('adds extra account rows in Definir presupuesto sheet and surfaces save errors', async () => {
    mocks.route.name = 'BancosPresupuestos'
    mocks.route.path = '/bancos/presupuestos'
    mocks.call
      .mockResolvedValueOnce(samplePresupuestos())
      .mockRejectedValueOnce(new Error('Solo un responsable de contabilidad'))

    mountPage()
    await flush()

    host.querySelector('[data-testid="btn-definir-presupuesto"]').click()
    await flush()
    expect(
      host.querySelectorAll('[data-testid="form-account-row"]').length,
    ).toBe(1)

    host.querySelector('[data-testid="btn-add-account"]').click()
    await flush()
    expect(
      host.querySelectorAll('[data-testid="form-account-row"]').length,
    ).toBe(2)

    host
      .querySelector('[data-testid="budget-form"]')
      .dispatchEvent(new Event('submit'))
    await flush()

    expect(
      host.querySelector('[data-testid="form-error"]').textContent,
    ).toContain('Solo un responsable de contabilidad')
    expect(host.querySelector('[data-testid="budget-form"]')).toBeTruthy()
  })
})
