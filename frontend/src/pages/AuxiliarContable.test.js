import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import AuxiliarContable from '@/pages/AuxiliarContable.vue'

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

function samplePayload(overrides = {}) {
  return {
    company: 'Grupo Demo',
    currency: 'COP',
    account: '1110 - Bancos - GD',
    account_label: 'Bancos',
    account_number: '1110',
    root_type: 'Asset',
    account_type: 'Bank',
    is_group: false,
    from_date: '2026-06-01',
    to_date: '2026-06-30',
    cost_center: '',
    party_type: '',
    party: '',
    compare_mode: 'monthly',
    opening_balance: 10000,
    total_debit: 5000,
    total_credit: 1250,
    period_net: 3750,
    closing_balance: 13750,
    total_entries: 2,
    truncated: false,
    rows: [
      {
        name: 'GL-001',
        posting_date: '2026-06-02',
        account: '1110 - Bancos - GD',
        account_label: 'Bancos',
        voucher_type: 'Payment Entry',
        voucher_type_label: 'Pago',
        voucher_no: 'ACC-PAY-2026-0001',
        voucher_route: '/documentos/tipo/Payment%20Entry/ACC-PAY-2026-0001',
        against: 'Clientes',
        party_type: 'Customer',
        party: 'Cliente Uno',
        cost_center: 'Matriz',
        remarks: 'Cobro factura 101',
        debit: 5000,
        credit: 0,
        net_change: 5000,
        balance: 15000,
      },
      {
        name: 'GL-002',
        posting_date: '2026-06-05',
        account: '1110 - Bancos - GD',
        account_label: 'Bancos',
        voucher_type: 'Journal Entry',
        voucher_type_label: 'Póliza contable',
        voucher_no: 'ACC-JV-2026-0009',
        voucher_route: '/bancos/polizas?buscar=ACC-JV-2026-0009',
        against: 'Renta',
        party_type: '',
        party: '',
        cost_center: 'Matriz',
        remarks: 'Pago renta junio',
        debit: 0,
        credit: 1250,
        net_change: -1250,
        balance: 13750,
      },
    ],
    comparison: [
      {
        key: '2026-05',
        label: 'may 2026',
        from_date: '2026-05-01',
        to_date: '2026-05-31',
        debit: 3000,
        credit: 1000,
        net: 2000,
        delta_prev: null,
        delta_pct: null,
      },
      {
        key: '2026-06',
        label: 'jun 2026',
        from_date: '2026-06-01',
        to_date: '2026-06-30',
        debit: 5000,
        credit: 1250,
        net: 3750,
        delta_prev: 1750,
        delta_pct: 87.5,
      },
    ],
    budget: {
      available: true,
      fiscal_year: '2026',
      budget_annual: 60000,
      budget_period: 5000,
      actual_period: 3750,
      variance: 1250,
      execution_pct: 75.0,
      status: 'ok',
    },
    filters: {
      companies: ['Grupo Demo'],
      accounts: [
        {
          value: '1110 - Bancos - GD',
          label: 'Bancos',
          display: '1110 · Bancos',
          root_type: 'Asset',
          is_group: false,
        },
        {
          value: '4000 - Ingresos - GD',
          label: 'Ingresos',
          display: '4000 · Ingresos',
          root_type: 'Income',
          is_group: true,
        },
        {
          value: '4110 - Ventas - GD',
          label: 'Ventas',
          display: '4110 · Ventas',
          root_type: 'Income',
          is_group: false,
        },
      ],
      cost_centers: [
        { value: 'Matriz - GD', label: 'Matriz', is_group: false },
      ],
      party_types: ['Customer'],
      parties: [{ party_type: 'Customer', party: 'Cliente Uno' }],
    },
    export: {
      filename: 'auxiliar-bancos-2026-06-01-a-2026-06-30.csv',
      content_type: 'text/csv; charset=utf-8',
      csv: 'Fecha,Tipo,Comprobante\n2026-06-02,Pago,ACC-PAY-2026-0001\n',
    },
    ...overrides,
  }
}

const METHOD = 'doco.workspaces.auxiliar_contable.listar_auxiliar_contable'

describe('AuxiliarContable.vue', () => {
  let app
  let host
  let router

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-22T12:00:00') })
    api.call.mockReset()
    api.call.mockImplementation(() => Promise.resolve(samplePayload()))
  })
  afterEach(() => {
    app?.unmount()
    host?.remove()
    vi.useRealTimers()
  })

  async function settle() {
    for (let i = 0; i < 6; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }
  async function open(query = {}) {
    const page = { render: () => null }
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        {
          path: '/bancos/estados',
          name: 'EstadosFinancieros',
          component: page,
        },
        {
          path: '/bancos/auxiliar',
          name: 'AuxiliarContable',
          component: AuxiliarContable,
        },
        {
          path: '/bancos/catalogo/:cuenta',
          name: 'CatalogoCuenta',
          component: page,
        },
        { path: '/:rest(.*)*', component: page },
      ],
    })
    await router.push({ path: '/bancos/auxiliar', query })
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(AuxiliarContable) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(host)
    await settle()
  }
  const $ = (id) => host.querySelector(`[data-testid="${id}"]`)
  const $$ = (id) => host.querySelectorAll(`[data-testid="${id}"]`)
  const tap = async (el) => {
    el.click()
    await settle()
  }
  const query = () => router.currentRoute.value.query
  const asked = () => api.call.mock.lastCall[1]

  it('reads what the address asks and shows the sum, the budget and the movements', async () => {
    await open({
      account: '1110 - Bancos - GD',
      from_date: '2026-06-01',
      to_date: '2026-06-30',
      company: 'Grupo Demo',
    })
    expect(api.call).toHaveBeenCalledWith(METHOD, {
      compare_mode: 'monthly',
      account: '1110 - Bancos - GD',
      from_date: '2026-06-01',
      to_date: '2026-06-30',
      company: 'Grupo Demo',
    })
    expect(host.querySelector('[data-appbar-title]').textContent).toContain(
      '1110 · Bancos',
    )
    expect($('kpi-saldo-inicial').textContent).toContain('10,000')
    expect($('kpi-saldo-final').textContent).toContain('13,750')
    expect($('auxiliar-budget-pct').textContent).toContain('75.0%')
    expect($('auxiliar-budget-pct').textContent).toContain('left')
    expect($$('auxiliar-ledger-row')).toHaveLength(2)
  })

  it('opens a document from its folio and unfolds the rest of a line in place', async () => {
    await open()
    expect($('auxiliar-voucher-link').getAttribute('href')).toBe(
      '/documentos/tipo/Payment%20Entry/ACC-PAY-2026-0001',
    )
    await tap($('auxiliar-row-preview'))
    expect($('auxiliar-row-detail').textContent).toContain('Cobro factura 101')
    expect($('auxiliar-row-detail').textContent).toContain('Matriz')
    // The second line has no party: the fact is left out, not said to be empty.
    await tap($$('auxiliar-row-preview')[1])
    expect($$('auxiliar-row-detail')).toHaveLength(1)
    expect($('auxiliar-row-detail').textContent).not.toContain('Party')
  })

  it('goes to another account by typing part of its name', async () => {
    await open()
    await tap(host.querySelector('[data-appbar-title]').closest('button'))
    await vi.waitFor(() =>
      expect(host.querySelector('[data-cuenta]')).toBeTruthy(),
    )
    const field = $('cuenta-buscar').matches('input')
      ? $('cuenta-buscar')
      : $('cuenta-buscar').querySelector('input')
    field.value = 'vent 41'
    field.dispatchEvent(new Event('input'))
    await settle()
    const found = host.querySelectorAll('[data-cuenta]')
    expect(found).toHaveLength(1)
    await tap(found[0])
    expect(query().account).toBe('4110 - Ventas - GD')
  })

  it('walks from account to account past the ones that only group', async () => {
    await open({ account: '1110 - Bancos - GD' })
    expect($('auxiliar-account-prev').disabled).toBe(true)
    await tap($('auxiliar-account-next'))
    expect(query().account).toBe('4110 - Ventas - GD')
    expect($('auxiliar-account-next').disabled).toBe(true)
  })

  it('leads to the same account in the chart of accounts', async () => {
    await open({ account: '1110 - Bancos - GD' })
    await tap($('auxiliar-catalogo'))
    expect(router.currentRoute.value.params.cuenta).toBe('1110 - Bancos - GD')
  })

  it('compares quarters while a year is on screen and opens a period from its bar', async () => {
    await open()
    await tap(host.querySelector('[data-chip="anio"]'))
    expect(asked()).toMatchObject({
      to_period: 'anio',
      compare_mode: 'quarterly',
    })
    await tap($$('auxiliar-comparison-row')[0])
    expect(query()).toEqual({ from_date: '2026-05-01', to_date: '2026-05-31' })
    expect(asked().compare_mode).toBe('monthly')
  })

  it('keeps the two days in order when one passes the other', async () => {
    await open({ from_date: '2026-06-01', to_date: '2026-06-30' })
    await tap(host.querySelector('[data-ui-filters-chip]'))
    const from = $('auxiliar-from-date').querySelector('input')
    from.value = '10/07/2026'
    from.dispatchEvent(new Event('input'))
    from.dispatchEvent(new Event('change'))
    await settle()
    expect(query()).toEqual({ from_date: '2026-07-10', to_date: '2026-07-10' })
  })

  it('downloads the file and prints', async () => {
    const url = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const print = window.print
    window.print = vi.fn()
    await open()
    await tap($('auxiliar-export-csv'))
    expect(url).toHaveBeenCalledTimes(1)
    await tap($('auxiliar-print'))
    expect(window.print).toHaveBeenCalledTimes(1)
    window.print = print
    vi.restoreAllMocks()
  })

  it('says it could not be read and reads it again', async () => {
    api.call.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await open()
    expect($('auxiliar-problema').dataset.paneState).toBe('error')
    await tap($('auxiliar-problema').querySelector('button'))
    expect($$('auxiliar-ledger-row')).toHaveLength(2)
  })
})
