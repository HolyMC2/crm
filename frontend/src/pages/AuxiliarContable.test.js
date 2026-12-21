import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import AuxiliarContable from '@/pages/AuxiliarContable.vue'

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  replace: vi.fn(),
  route: null,
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => mocks.call(...args),
}))

vi.mock('vue-router', () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({ replace: (...args) => mocks.replace(...args) }),
  RouterLink: {
    props: ['to'],
    setup:
      (props, { slots, attrs }) =>
      () =>
        h(
          'a',
          {
            ...attrs,
            href:
              typeof props.to === 'string'
                ? props.to
                : props.to?.path || '#route',
          },
          slots.default?.(),
        ),
  },
}))

vi.mock('@/components/ui', () => {
  const AppBar = {
    props: [
      'title',
      'context',
      'back',
      'backLabel',
      'scopes',
      'scope',
      'loading',
    ],
    emits: ['update:scope'],
    setup:
      (props, { slots }) =>
      () =>
        h('header', { 'data-appbar': true }, [
          h('h1', props.title),
          slots.actions?.(),
        ]),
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
        h('div', { ...attrs, 'data-kpi-tone': props.tone || 'neutral' }, [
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
                'data-segment': opt.value,
                onClick: () => emit('update:modelValue', opt.value),
              },
              opt.label,
            ),
          ),
        ),
  }
  return { AppBar, EmptyState, KpiGrid, KpiTile, Segmented }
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

async function flush() {
  for (let i = 0; i < 4; i += 1) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

describe('AuxiliarContable.vue', () => {
  let app
  let host

  beforeEach(() => {
    mocks.call.mockReset()
    mocks.replace.mockReset()
    window.sysdefaults = { currency: 'COP' }
    window.country_code = 'CO'
    host = document.createElement('div')
    document.body.appendChild(host)
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  async function mountPage(query = {}) {
    mocks.route = reactive({
      name: 'AuxiliarContable',
      path: '/bancos/auxiliar',
      query: { ...query },
    })
    app = createApp({ render: () => h(AuxiliarContable) })
    app.mount(host)
    await flush()
  }

  it('auto-populates from query params and renders KPIs, budget bar, comparison, and ledger rows', async () => {
    mocks.call.mockResolvedValueOnce(samplePayload())
    await mountPage({
      account: '1110 - Bancos - GD',
      from_date: '2026-06-01',
      to_date: '2026-06-30',
      company: 'Grupo Demo',
    })

    expect(mocks.call).toHaveBeenCalledWith(
      'doco.workspaces.auxiliar_contable.listar_auxiliar_contable',
      {
        compare_mode: 'monthly',
        account: '1110 - Bancos - GD',
        company: 'Grupo Demo',
        from_date: '2026-06-01',
        to_date: '2026-06-30',
      },
    )

    expect(
      host.querySelector('[data-testid="kpi-saldo-inicial"]').textContent,
    ).toContain('Saldo inicial')
    expect(
      host.querySelector('[data-testid="kpi-saldo-final"]').textContent,
    ).toContain('Saldo final')
    expect(
      host.querySelector('[data-testid="auxiliar-budget-bar"]').textContent,
    ).toContain('75.0% ejercido')
    expect(
      host.querySelectorAll('[data-testid="auxiliar-comparison-row"]'),
    ).toHaveLength(2)
    expect(
      host.querySelectorAll('[data-testid="auxiliar-ledger-row"]'),
    ).toHaveLength(2)

    const voucherLinks = host.querySelectorAll(
      '[data-testid="auxiliar-voucher-link"]',
    )
    expect(voucherLinks[0].getAttribute('href')).toBe(
      '/documentos/tipo/Payment%20Entry/ACC-PAY-2026-0001',
    )
    expect(voucherLinks[1].getAttribute('href')).toBe(
      '/bancos/polizas?buscar=ACC-JV-2026-0009',
    )

    // Inline preview drawer toggles cleanly
    host.querySelector('[data-testid="auxiliar-row-preview"]').click()
    await nextTick()
    expect(
      host.querySelector('[data-testid="auxiliar-row-detail"]').textContent,
    ).toContain('Cobro factura 101')
  })

  it('switches comparison mode, exports CSV, and triggers print', async () => {
    mocks.call.mockResolvedValueOnce(samplePayload())
    await mountPage()

    host.querySelector('[data-segment="quarterly"]').click()
    expect(mocks.replace).toHaveBeenCalledWith({
      query: { compare_mode: 'quarterly' },
    })

    const createUrl = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:auxiliar')
    const revokeUrl = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => {})
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})
    const origPrint = window.print
    const printSpy = vi.fn()
    window.print = printSpy

    host.querySelector('[data-testid="auxiliar-export-csv"]').click()
    expect(createUrl).toHaveBeenCalledTimes(1)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(revokeUrl).toHaveBeenCalledWith('blob:auxiliar')

    host.querySelector('[data-testid="auxiliar-print"]').click()
    expect(printSpy).toHaveBeenCalledTimes(1)

    createUrl.mockRestore()
    revokeUrl.mockRestore()
    clickSpy.mockRestore()
    window.print = origPrint
  })

  it('shows a clean plain-Spanish error state when the backend call fails', async () => {
    mocks.call.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await mountPage()

    const empty = host.querySelector('[data-empty-state="error"]')
    expect(empty).not.toBeNull()
    expect(empty.textContent).toContain(
      'No pudimos cargar el auxiliar contable',
    )
  })
})
