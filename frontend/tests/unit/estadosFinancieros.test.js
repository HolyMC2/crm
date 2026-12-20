import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import EstadosFinancieros from '@/pages/EstadosFinancieros.vue'

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  route: null,
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => mocks.call(...args),
}))

vi.mock('vue-router', () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({
    push: mocks.push,
    replace: (loc) => {
      mocks.replace(loc)
      if (loc && 'query' in loc) {
        mocks.route.query = { ...(loc.query || {}) }
      }
    },
  }),
  RouterLink: {
    props: ['to'],
    setup:
      (props, { slots }) =>
      () =>
        h('a', { 'data-to': JSON.stringify(props.to) }, slots.default?.()),
  },
}))

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    AppBar: {
      props: ['title', 'context', 'back', 'scopes', 'scope', 'loading'],
      emits: ['update:scope'],
      setup:
        (props, { slots, emit }) =>
        () =>
          h('header', { 'data-testid': 'appbar' }, [
            h('h1', props.title),
            props.scopes?.length
              ? h(
                  'select',
                  {
                    'data-testid': 'appbar-company',
                    value: props.scope,
                    onChange: (e) => emit('update:scope', e.target.value),
                  },
                  props.scopes.map((s) =>
                    h('option', { value: s.value }, s.label),
                  ),
                )
              : null,
            slots.actions?.(),
          ]),
    },
    EmptyState: {
      props: ['title', 'message', 'state', 'action'],
      emits: ['action'],
      setup:
        (props, { emit }) =>
        () =>
          h('div', { 'data-testid': `empty-${props.state || 'empty'}` }, [
            h('p', props.title),
            props.message ? h('p', props.message) : null,
            props.action
              ? h(
                  'button',
                  {
                    type: 'button',
                    'data-testid': 'empty-action',
                    onClick: () => emit('action'),
                  },
                  props.action,
                )
              : null,
          ]),
    },
    FilterChips: {
      props: ['modelValue', 'chips', 'label'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h(
            'div',
            { 'data-testid': 'period-chips' },
            (props.chips || []).map((chip) =>
              h(
                'button',
                {
                  type: 'button',
                  'data-period': chip.value,
                  'aria-pressed': String(chip.value === props.modelValue),
                  onClick: () => emit('update:modelValue', chip.value),
                },
                chip.label,
              ),
            ),
          ),
    },
    KpiGrid: {
      setup:
        (_props, { slots }) =>
        () =>
          h('div', { 'data-ui-kpi-grid': '' }, slots.default?.()),
    },
    KpiTile: {
      props: ['label', 'value', 'hint', 'tone'],
      setup: (props) => () =>
        h(
          'div',
          { 'data-ui-kpi': props.label, 'data-tone': props.tone || 'neutral' },
          [
            h('span', props.label),
            h('strong', props.value),
            props.hint ? h('small', props.hint) : null,
          ],
        ),
    },
    Segmented: {
      props: ['modelValue', 'options', 'label'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h(
            'div',
            { role: 'radiogroup', 'aria-label': props.label },
            (props.options || []).map((opt) =>
              h(
                'button',
                {
                  type: 'button',
                  role: 'radio',
                  'data-segment': opt.value,
                  'aria-checked': String(opt.value === props.modelValue),
                  onClick: () => emit('update:modelValue', opt.value),
                },
                opt.label,
              ),
            ),
          ),
    },
    Switch: {
      props: ['modelValue', 'label'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h(
            'button',
            {
              type: 'button',
              role: 'switch',
              'aria-checked': String(Boolean(props.modelValue)),
              'data-testid': 'ver-detalle-switch',
              onClick: () => emit('update:modelValue', !props.modelValue),
            },
            props.label,
          ),
    },
  }
})

const FILTERS = {
  companies: ['Grupo Doco', 'Sucursal Norte'],
  cost_centers: [
    { value: 'Principal - GD', label: 'Principal', is_group: true },
    { value: 'Centro - GD', label: 'Centro', is_group: false },
  ],
  stores: [
    {
      value: 'Tienda Centro - GD',
      label: 'Tienda Centro',
      cost_center: 'Centro - GD',
    },
  ],
}

const PNL_RESPONSE = {
  statement: 'estado_resultados',
  company: 'Grupo Doco',
  currency: 'USD',
  period: 'mes',
  from_date: '2026-12-01',
  to_date: '2026-12-31',
  prior_from_date: '2026-11-01',
  prior_to_date: '2026-11-30',
  period_label: 'dic 2026',
  prior_label: 'nov 2026',
  cost_center: '',
  store: '',
  filter_note: '',
  detail: false,
  filters: FILTERS,
  kpis: [
    {
      key: 'ingresos',
      label: 'Ingresos',
      value: 150000,
      prior: 120000,
      delta: 30000,
      delta_pct: 25.0,
      tone: 'neutral',
      hint: '',
    },
    {
      key: 'costo_ventas',
      label: 'Costo de ventas',
      value: 60000,
      prior: 50000,
      delta: 10000,
      delta_pct: 20.0,
      tone: 'neutral',
      hint: '',
    },
    {
      key: 'utilidad_bruta',
      label: 'Utilidad bruta',
      value: 90000,
      prior: 70000,
      delta: 20000,
      delta_pct: 28.6,
      tone: 'success',
      hint: 'Margen 60.0%',
    },
    {
      key: 'gastos',
      label: 'Gastos',
      value: 45000,
      prior: 40000,
      delta: 5000,
      delta_pct: 12.5,
      tone: 'neutral',
      hint: '',
    },
    {
      key: 'utilidad_neta',
      label: 'Utilidad neta',
      value: 45000,
      prior: 30000,
      delta: 15000,
      delta_pct: 50.0,
      tone: 'success',
      hint: 'Margen 30.0%',
    },
  ],
  sections: [
    {
      key: 'ingresos',
      label: 'Ingresos',
      current: 150000,
      prior: 120000,
      delta: 30000,
      delta_pct: 25.0,
      rows: [
        {
          account: 'Ventas - GD',
          label: 'Ventas',
          account_number: '4100',
          is_group: true,
          depth: 0,
          current: 150000,
          prior: 120000,
          delta: 30000,
          delta_pct: 25.0,
          drill_to: '/crm/bancos/catalogo/Ventas%20-%20GD',
          children: [
            {
              account: '4110 - Ventas mostrador - GD',
              label: 'Ventas mostrador',
              account_number: '4110',
              is_group: false,
              depth: 1,
              current: 100000,
              prior: 80000,
              delta: 20000,
              delta_pct: 25.0,
              drill_to:
                '/crm/bancos/catalogo/4110%20-%20Ventas%20mostrador%20-%20GD',
              children: [],
            },
            {
              account: '4120 - Ventas en línea - GD',
              label: 'Ventas en línea',
              account_number: '4120',
              is_group: false,
              depth: 1,
              current: 50000,
              prior: 40000,
              delta: 10000,
              delta_pct: 25.0,
              drill_to:
                '/crm/bancos/catalogo/4120%20-%20Ventas%20en%20l%C3%ADnea%20-%20GD',
              children: [],
            },
          ],
        },
      ],
    },
  ],
  summary_rows: [
    {
      key: 'utilidad_bruta',
      label: 'Utilidad bruta',
      current: 90000,
      prior: 70000,
      delta: 20000,
      delta_pct: 28.6,
      margin_pct: 60.0,
    },
    {
      key: 'utilidad_neta',
      label: 'Utilidad neta',
      current: 45000,
      prior: 30000,
      delta: 15000,
      delta_pct: 50.0,
      margin_pct: 30.0,
    },
  ],
  export: {
    filename: 'estado-de-resultados-2026-12-31.csv',
    columns: ['Sección', 'Cuenta', 'Actual'],
    rows: [['Ingresos', 'Ventas', '150000.00']],
    csv: 'Sección,Cuenta,Actual\nIngresos,Ventas,150000.00\n',
  },
}

const BALANCE_RESPONSE = {
  ...PNL_RESPONSE,
  statement: 'balance_general',
  kpis: [
    {
      key: 'activo',
      label: 'Activo',
      value: 210000,
      prior: 100000,
      delta: 110000,
      delta_pct: 110.0,
      tone: 'neutral',
      hint: '',
    },
    {
      key: 'pasivo',
      label: 'Pasivo',
      value: 50000,
      prior: 0,
      delta: 50000,
      delta_pct: null,
      tone: 'neutral',
      hint: '',
    },
    {
      key: 'capital',
      label: 'Capital',
      value: 160000,
      prior: 100000,
      delta: 60000,
      delta_pct: 60.0,
      tone: 'success',
      hint: '',
    },
  ],
  totals: {
    activo: 210000,
    pasivo: 50000,
    capital: 160000,
    pasivo_mas_capital: 210000,
    balanced: true,
    difference: 0,
  },
  sections: [
    {
      key: 'activo',
      label: 'Activo',
      current: 210000,
      prior: 100000,
      delta: 110000,
      delta_pct: 110.0,
      rows: [
        {
          account: '1110 - Bancos BBVA - GD',
          label: 'Bancos BBVA',
          account_number: '1110',
          is_group: false,
          depth: 0,
          current: 210000,
          prior: 100000,
          delta: 110000,
          delta_pct: 110.0,
          children: [],
        },
      ],
    },
  ],
  summary_rows: [],
  export: {
    filename: 'balance-general-2026-12-31.csv',
    csv: 'Sección,Cuenta,Actual\nActivo,Bancos BBVA,210000.00\n',
  },
}

const FLUJO_RESPONSE = {
  ...PNL_RESPONSE,
  statement: 'flujo_efectivo',
  kpis: [
    {
      key: 'flujo_operativo',
      label: 'Flujo operativo',
      value: 55000,
      prior: 0,
      delta: 55000,
      delta_pct: null,
      tone: 'success',
      hint: '',
    },
    {
      key: 'flujo_inversion',
      label: 'Inversión',
      value: -15000,
      prior: 0,
      delta: -15000,
      delta_pct: null,
      tone: 'neutral',
      hint: '',
    },
    {
      key: 'flujo_financiamiento',
      label: 'Financiamiento',
      value: 40000,
      prior: 0,
      delta: 40000,
      delta_pct: null,
      tone: 'neutral',
      hint: '',
    },
    {
      key: 'flujo_neto',
      label: 'Flujo neto',
      value: 80000,
      prior: 0,
      delta: 80000,
      delta_pct: null,
      tone: 'success',
      hint: '',
    },
  ],
  totals: {
    flujo_operativo: 55000,
    flujo_inversion: -15000,
    flujo_financiamiento: 40000,
    flujo_neto: 80000,
    efectivo_inicial: 50000,
    efectivo_final: 130000,
    reconciled: true,
  },
  sections: [
    {
      key: 'operacion',
      label: 'Actividades de operación',
      current: 55000,
      prior: 0,
      delta: 55000,
      delta_pct: null,
      rows: [
        {
          account: '',
          label: 'Utilidad neta del periodo',
          is_group: false,
          depth: 0,
          current: 75000,
          prior: 0,
          delta: 75000,
          delta_pct: null,
          children: [],
        },
      ],
    },
  ],
  summary_rows: [],
}

const ANTIGUEDAD_RESPONSE = {
  statement: 'antiguedad',
  company: 'Grupo Doco',
  currency: 'USD',
  as_of_date: '2026-12-20',
  filter_note: '',
  filters: FILTERS,
  totals: {
    ar_total: 40000,
    ar_overdue: 35000,
    ap_total: 6500,
    ap_overdue: 6500,
    neto_por_cobrar: 33500,
  },
  ar: {
    party_type: 'Customer',
    total: 40000,
    overdue: 35000,
    party_count: 2,
    buckets: { corriente: 5000, d30: 8000, d60: 7000, d90: 0, d90_plus: 20000 },
    kpis: [
      {
        key: 'corriente',
        label: 'Corriente',
        value: 5000,
        tone: 'neutral',
        hint: '',
      },
      {
        key: 'd30',
        label: '1-30 días',
        value: 8000,
        tone: 'warning',
        hint: '',
      },
      {
        key: 'd60',
        label: '31-60 días',
        value: 7000,
        tone: 'warning',
        hint: '',
      },
      {
        key: 'd90_plus',
        label: '61-90 y 90+ días',
        value: 20000,
        tone: 'danger',
        hint: '',
      },
    ],
    top_parties: [
      {
        party: 'C1',
        party_name: 'Cliente Moroso SA',
        account: '1120 - Clientes - GD',
        invoice_count: 3,
        max_overdue_days: 120,
        corriente: 0,
        d30: 0,
        d60: 0,
        d90: 0,
        d90_plus: 20000,
        total: 20000,
        overdue: 20000,
      },
    ],
  },
  ap: {
    party_type: 'Supplier',
    total: 6500,
    overdue: 6500,
    party_count: 1,
    buckets: { corriente: 0, d30: 6500, d60: 0, d90: 0, d90_plus: 0 },
    kpis: [
      {
        key: 'corriente',
        label: 'Corriente',
        value: 0,
        tone: 'neutral',
        hint: '',
      },
      {
        key: 'd30',
        label: '1-30 días',
        value: 6500,
        tone: 'warning',
        hint: '',
      },
      { key: 'd60', label: '31-60 días', value: 0, tone: 'neutral', hint: '' },
      {
        key: 'd90_plus',
        label: '61-90 y 90+ días',
        value: 0,
        tone: 'neutral',
        hint: '',
      },
    ],
    top_parties: [
      {
        party: 'P1',
        party_name: 'Proveedor Mayorista',
        account: '2110 - Proveedores - GD',
        invoice_count: 1,
        max_overdue_days: 10,
        corriente: 0,
        d30: 6500,
        d60: 0,
        d90: 0,
        d90_plus: 0,
        total: 6500,
        overdue: 6500,
      },
    ],
  },
  export: {
    filename: 'antiguedad-saldos-2026-12-20.csv',
    csv: 'Tipo,Nombre,Total\nPor cobrar,Cliente Moroso SA,20000.00\n',
  },
}

async function flush() {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('EstadosFinancieros.vue', () => {
  let host
  let app

  function mount(query = {}) {
    mocks.route = reactive({ query: { ...query } })
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(EstadosFinancieros) })
    app.mount(host)
    return host
  }

  beforeEach(() => {
    mocks.call.mockReset()
    mocks.push.mockReset()
    mocks.replace.mockReset()
    mocks.call.mockImplementation((method) => {
      if (method.endsWith('.estado_resultados'))
        return Promise.resolve(PNL_RESPONSE)
      if (method.endsWith('.balance_general'))
        return Promise.resolve(BALANCE_RESPONSE)
      if (method.endsWith('.flujo_efectivo'))
        return Promise.resolve(FLUJO_RESPONSE)
      if (method.endsWith('.antiguedad'))
        return Promise.resolve(ANTIGUEDAD_RESPONSE)
      return Promise.resolve(PNL_RESPONSE)
    })
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  it('loads P&L, renders KPIs, expands tree via chevron or Ver detalle, and drills to ledger', async () => {
    mount()
    await flush()

    expect(mocks.call).toHaveBeenCalledWith(
      'doco.workspaces.estados_financieros.estado_resultados',
      { period: 'mes', detail: 0 },
    )
    expect(host.querySelectorAll('[data-ui-kpi]').length).toBe(5)
    expect(host.textContent).toContain('Utilidad neta')

    // Starter mode: children are collapsed initially
    expect(host.textContent).toContain('Ventas')
    expect(host.textContent).not.toContain('Ventas mostrador')

    // Expand group chevron
    host.querySelector('[data-testid="estados-row-toggle"]').click()
    await flush()
    expect(host.textContent).toContain('Ventas mostrador')
    expect(host.textContent).toContain('Ventas en línea')

    // Click account row to drill into CatalogoCuenta
    const links = host.querySelectorAll('[data-testid="estados-row-link"]')
    links[1].click()
    expect(mocks.push).toHaveBeenCalledWith({
      name: 'CatalogoCuenta',
      params: { cuenta: '4110 - Ventas mostrador - GD' },
      query: { periodo: 'mes' },
    })

    // Toggle Ver detalle (Accountant mode)
    host.querySelector('[data-testid="ver-detalle-switch"]').click()
    await flush()
    expect(mocks.call).toHaveBeenLastCalledWith(
      'doco.workspaces.estados_financieros.estado_resultados',
      { period: 'mes', detail: 1 },
    )
    expect(host.textContent).toContain('Ventas mostrador')
  })

  it('switches across Balance General, Flujo de Efectivo, and Antigüedad (AR/AP)', async () => {
    mount()
    await flush()

    // Balance
    host.querySelector('[data-segment="balance_general"]').click()
    await flush()
    expect(mocks.call).toHaveBeenLastCalledWith(
      'doco.workspaces.estados_financieros.balance_general',
      { period: 'mes', detail: 0 },
    )
    expect(
      host.querySelector('[data-testid="estados-balance-check"]').textContent,
    ).toContain('Cuadra')

    // Cash Flow
    host.querySelector('[data-segment="flujo_efectivo"]').click()
    await flush()
    expect(mocks.call).toHaveBeenLastCalledWith(
      'doco.workspaces.estados_financieros.flujo_efectivo',
      { period: 'mes', detail: 0 },
    )
    const recon = host.querySelector(
      '[data-testid="estados-cash-reconciliation"]',
    ).textContent
    expect(recon).toContain('Efectivo inicial')
    expect(recon).toContain('Conciliado')

    // Aging (AR -> AP)
    host.querySelector('[data-segment="antiguedad"]').click()
    await flush()
    expect(mocks.call).toHaveBeenLastCalledWith(
      'doco.workspaces.estados_financieros.antiguedad',
      {},
    )
    expect(host.textContent).toContain('Cliente Moroso SA')

    host.querySelector('[data-segment="ap"]').click()
    await flush()
    expect(host.textContent).toContain('Proveedor Mayorista')
  })

  it('changes period, cost center, and store filters', async () => {
    mount()
    await flush()

    host.querySelector('[data-period="trimestre"]').click()
    await flush()
    expect(mocks.call).toHaveBeenLastCalledWith(
      'doco.workspaces.estados_financieros.estado_resultados',
      { period: 'trimestre', detail: 0 },
    )

    const ccSelect = host.querySelector('[data-testid="estados-cost-center"]')
    ccSelect.value = 'Centro - GD'
    ccSelect.dispatchEvent(new Event('change'))
    await flush()
    expect(mocks.call).toHaveBeenLastCalledWith(
      'doco.workspaces.estados_financieros.estado_resultados',
      { period: 'trimestre', detail: 0, cost_center: 'Centro - GD' },
    )

    const storeSelect = host.querySelector('[data-testid="estados-store"]')
    storeSelect.value = 'Tienda Centro - GD'
    storeSelect.dispatchEvent(new Event('change'))
    await flush()
    expect(mocks.call).toHaveBeenLastCalledWith(
      'doco.workspaces.estados_financieros.estado_resultados',
      { period: 'trimestre', detail: 0, store: 'Tienda Centro - GD' },
    )
  })

  it('downloads CSV export and handles API errors gracefully', async () => {
    const createUrl = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:estados')
    const revokeUrl = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => {})
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})

    mount()
    await flush()
    host.querySelector('[data-testid="estados-export-csv"]').click()
    expect(createUrl).toHaveBeenCalledTimes(1)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(revokeUrl).toHaveBeenCalledWith('blob:estados')

    createUrl.mockRestore()
    revokeUrl.mockRestore()
    clickSpy.mockRestore()

    // Error state
    mocks.call.mockRejectedValueOnce(new Error('Sin permiso de contabilidad.'))
    host.querySelector('[data-testid="estados-refresh"]').click()
    await flush()
    expect(
      host.querySelector('[data-testid="empty-error"]').textContent,
    ).toContain('Sin permiso de contabilidad.')
  })
})
