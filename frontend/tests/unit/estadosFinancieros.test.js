import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import EstadosFinancieros from '@/pages/EstadosFinancieros.vue'
import { deltaText, deltaTone } from '@/components/bancos/contables/contable'

const api = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', () => ({ call: (...args) => api.call(...args) }))
// The sheet in place, so a spec reads its fields without following a Teleport.
vi.mock('@/components/ui/BottomSheet.vue', async () => {
  const { h } = await import('vue')
  return {
    __esModule: true,
    default: {
      props: ['open', 'title', 'subtitle', 'dismissible', 'flush'],
      emits: ['update:open'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('div', { role: 'dialog', 'aria-label': props.title }, [
                props.subtitle,
                slots.header?.(),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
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
    party_count: 30,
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

const SERVICE = 'doco.workspaces.estados_financieros'
const ANSWERS = {
  estado_resultados: PNL_RESPONSE,
  balance_general: BALANCE_RESPONSE,
  flujo_efectivo: FLUJO_RESPONSE,
  antiguedad: ANTIGUEDAD_RESPONSE,
}
const answer = (method) => ANSWERS[method.split('.').pop()]

describe('EstadosFinancieros.vue', () => {
  let app
  let host
  let router

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T12:00:00') })
    api.call.mockReset()
    api.call.mockImplementation((method) => Promise.resolve(answer(method)))
  })
  afterEach(() => {
    app?.unmount()
    host?.remove()
    vi.useRealTimers()
  })

  async function open(query = '') {
    const page = { render: () => null }
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/bancos', name: 'Bancos', component: page },
        {
          path: '/bancos/estados',
          name: 'EstadosFinancieros',
          component: EstadosFinancieros,
        },
        {
          path: '/bancos/auxiliar',
          name: 'AuxiliarContable',
          component: page,
        },
        {
          path: '/cobranza/cliente/:customer',
          name: 'CobranzaCliente',
          component: page,
        },
      ],
    })
    await router.push(`/bancos/estados${query}`)
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(EstadosFinancieros) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(host)
    await settle()
  }
  async function settle() {
    for (let i = 0; i < 6; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }
  const $ = (id) => host.querySelector(`[data-testid="${id}"]`)
  const row = (words) =>
    [...host.querySelectorAll('[data-row] > button')].find((el) =>
      el.textContent.includes(words),
    )
  const tap = async (el) => {
    el.click()
    await settle()
  }
  const tab = (words) =>
    [...$('estados-tabs').querySelectorAll('button')].find((el) =>
      el.textContent.includes(words),
    )
  const chip = (value) => host.querySelector(`[data-chip="${value}"]`)

  it('answers with the net profit, then the statement once, each result where the sum reaches it', async () => {
    await open()
    expect(api.call).toHaveBeenCalledWith(`${SERVICE}.estado_resultados`, {
      period: 'mes',
      detail: 0,
    })
    expect($('estados-hero').textContent).toContain('Net profit')
    expect($('estados-cifra').textContent).toContain('45,000')
    expect($('estados-nota').textContent).toContain('+50.0%')
    expect($('estados-nota').textContent).toContain('still running')
    const order = [...host.querySelectorAll('[data-row]')].map(
      (el) => el.dataset.row,
    )
    expect(order).toEqual([
      'ingresos',
      'ingresos:Ventas - GD',
      'utilidad_bruta',
      'utilidad_neta',
    ])
  })

  it('opens a group in place and an account in its ledger, on the same days and company', async () => {
    await open()
    expect(host.textContent).not.toContain('Ventas mostrador')
    expect(row('4100').getAttribute('aria-expanded')).toBe('false')
    await tap(row('4100'))
    expect(row('4100').getAttribute('aria-expanded')).toBe('true')
    expect(host.textContent).toContain('Ventas mostrador')
    await tap(row('Ventas mostrador'))
    expect(router.currentRoute.value.name).toBe('AuxiliarContable')
    expect(router.currentRoute.value.query).toEqual({
      account: '4110 - Ventas mostrador - GD',
      from_date: '2026-12-01',
      to_date: '2026-12-31',
      company: 'Grupo Doco',
    })
  })

  it('opens every account at once and asks for the detailed file with it', async () => {
    await open()
    await tap($('estados-detalle'))
    expect(host.textContent).toContain('Ventas en línea')
    expect(api.call).toHaveBeenLastCalledWith(`${SERVICE}.estado_resultados`, {
      period: 'mes',
      detail: 1,
    })
  })

  it('reaches last month in one tap and comes back to the running one with no dates in the address', async () => {
    await open()
    await tap(host.querySelector('[data-periodo-prev]'))
    expect(api.call).toHaveBeenLastCalledWith(`${SERVICE}.estado_resultados`, {
      period: 'mes',
      detail: 0,
      from_date: '2026-11-01',
      to_date: '2026-11-30',
    })
    expect($('estados-nota').textContent).not.toContain('still running')
    await tap(host.querySelector('[data-periodo-next]'))
    expect(router.currentRoute.value.query).toEqual({})
  })

  it('jumps to any month of any year from the period’s name', async () => {
    await open()
    await tap(host.querySelector('[data-periodo-abrir]'))
    await vi.waitFor(() =>
      expect(host.querySelector('[data-periodo-anio-prev]')).toBeTruthy(),
    )
    await tap(host.querySelector('[data-periodo-anio-prev]'))
    await tap(host.querySelector('[data-periodo-opcion="2025-02-01"]'))
    expect(api.call.mock.lastCall[1]).toMatchObject({
      from_date: '2025-02-01',
      to_date: '2025-02-28',
    })
    // The year that holds that month, not the running one.
    await tap(chip('anio'))
    expect(api.call.mock.lastCall[1]).toMatchObject({
      period: 'anio',
      from_date: '2025-01-01',
      to_date: '2025-12-31',
    })
  })

  it('says whether the books balance and by how much they do not', async () => {
    await open('?vista=balance')
    expect($('estados-hero').textContent).toContain('What is yours')
    expect($('estados-balance-check').textContent).toContain(
      'The books balance',
    )
    app.unmount()
    host.remove()
    api.call.mockResolvedValue({
      ...BALANCE_RESPONSE,
      totals: { ...BALANCE_RESPONSE.totals, balanced: false, difference: 500 },
    })
    await open('?vista=balance')
    expect($('estados-balance-check').getAttribute('role')).toBe('alert')
    expect($('estados-balance-check').textContent).toContain('500.00')
  })

  it('tells the cash story: what it started with, what came in, and that it matches', async () => {
    await open('?vista=flujo')
    expect($('estados-cifra').textContent).toContain('130,000')
    expect($('estados-nota').textContent).toContain('50,000')
    expect($('estados-nota').textContent).toContain('came in')
    expect($('estados-balance-check').textContent).toContain('Matches')
  })

  it('never says that nobody owes while the debts are still being read', async () => {
    let arrive
    await open()
    api.call.mockImplementationOnce(
      () => new Promise((resolve) => (arrive = resolve)),
    )
    await tap(tab('Debts'))
    expect(host.textContent).not.toContain('Nobody owes you')
    expect(host.querySelector('[data-pane-state="loading"]')).toBeTruthy()
    arrive(ANTIGUEDAD_RESPONSE)
    await settle()
    expect(host.textContent).toContain('Cliente Moroso SA')
    // Back on a tab already read: it is there before the server answers.
    api.call.mockImplementationOnce(() => new Promise(() => {}))
    await tap(tab('Results'))
    expect($('estados-cifra').textContent).toContain('45,000')
  })

  it('narrows the debts by how late they are and opens a customer where they are collected', async () => {
    await open('?vista=antiguedad')
    // the largest are listed; the page says where the other 29 are
    expect($('estados-aging-more').textContent).toContain('29 more')
    await tap(chip('d30'))
    expect($('estados-aging-row')).toBeNull()
    await tap(chip('d90_plus'))
    await tap($('estados-aging-row'))
    expect(router.currentRoute.value.name).toBe('CobranzaCliente')
    expect(router.currentRoute.value.params.customer).toBe('C1')
  })

  it('opens a supplier’s entries since their oldest open bill', async () => {
    api.call.mockResolvedValue({
      ...ANTIGUEDAD_RESPONSE,
      ap: {
        ...ANTIGUEDAD_RESPONSE.ap,
        top_parties: [
          {
            ...ANTIGUEDAD_RESPONSE.ap.top_parties[0],
            oldest_due_date: '2025-10-31',
          },
        ],
      },
    })
    await open('?vista=antiguedad')
    await tap(
      host.querySelectorAll('[data-testid="estados-aging-side"] button')[1],
    )
    await tap($('estados-aging-row'))
    expect(router.currentRoute.value.query).toMatchObject({
      account: '2110 - Proveedores - GD',
      party_type: 'Supplier',
      party: 'P1',
      from_date: '2025-01-01',
      to_date: '2026-12-22',
    })
  })

  it('offers a filter only where the shop has something to choose', async () => {
    await open()
    expect(host.querySelector('[data-ui-filters-chip]')).toBeNull()
    app.unmount()
    host.remove()
    api.call.mockResolvedValue({
      ...PNL_RESPONSE,
      filters: {
        ...FILTERS,
        cost_centers: [
          ...FILTERS.cost_centers,
          { value: 'Norte - GD', label: 'Norte', is_group: false },
        ],
      },
    })
    await open()
    await tap(host.querySelector('[data-ui-filters-chip]'))
    const select = host.querySelector('select')
    select.value = 'Norte - GD'
    select.dispatchEvent(new Event('change'))
    await settle()
    expect(api.call.mock.lastCall[1]).toMatchObject({
      cost_center: 'Norte - GD',
    })
  })

  it('downloads the server’s file', async () => {
    const url = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})
    await open()
    await tap($('estados-export-csv'))
    expect(url).toHaveBeenCalledTimes(1)
    expect(click).toHaveBeenCalledTimes(1)
    vi.restoreAllMocks()
  })

  it('offers to try again after a failure, and not after a refusal', async () => {
    api.call.mockRejectedValueOnce(new Error('Se cayó la conexión.'))
    await open()
    expect($('estados-problema').dataset.paneState).toBe('error')
    await tap($('estados-problema').querySelector('button'))
    expect($('estados-cifra').textContent).toContain('45,000')
    app.unmount()
    host.remove()
    api.call.mockRejectedValueOnce(
      Object.assign(new Error('x'), {
        exc_type: 'PermissionError',
        messages: ['Pide acceso de contabilidad.'],
      }),
    )
    await open()
    expect($('estados-problema').dataset.paneState).toBe('denied')
    expect($('estados-problema').textContent).toContain(
      'Pide acceso de contabilidad.',
    )
    expect($('estados-problema').querySelector('button')).toBeNull()
  })
})

describe('a change on a statement', () => {
  it('is good or bad by what the figure is, never by its sign', () => {
    expect(deltaTone(-20, -1)).toBe(deltaTone(20, 1))
    expect(deltaTone(20, -1)).toBe(deltaTone(-20, 1))
    expect(deltaTone(20, -1)).not.toBe(deltaTone(20, 1))
    expect(deltaTone(20)).toBe(deltaTone(-20))
  })
  it('stops counting where a percentage says nothing', () => {
    expect(deltaText(212784.5)).toBe('>+999%')
    expect(deltaText(-8)).toBe('−8.0%')
    expect(deltaText(null)).toBe('')
  })
})
