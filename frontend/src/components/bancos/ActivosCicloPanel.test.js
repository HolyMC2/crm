import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { call } from 'frappe-ui'
import ActivosCicloPanel from './ActivosCicloPanel.vue'

vi.mock('frappe-ui', () => ({
  call: vi.fn(),
}))

vi.mock('@/components/ui', () => ({
  BottomSheet: {
    name: 'BottomSheet',
    props: ['open', 'title', 'subtitle'],
    emits: ['update:open'],
    render() {
      if (!this.open) return null
      return h('div', { 'data-mock-sheet': this.title }, [
        h('h3', this.title),
        this.$slots.default?.(),
        this.$slots.actions?.(),
      ])
    },
  },
  Button: {
    name: 'Button',
    props: ['label', 'disabled', 'loading', 'variant', 'type'],
    emits: ['click'],
    render() {
      return h(
        'button',
        {
          type: this.type || 'button',
          disabled: this.disabled || this.loading,
          onClick: (e) => this.$emit('click', e),
        },
        this.label,
      )
    },
  },
  EmptyState: {
    name: 'EmptyState',
    props: ['title', 'message', 'state'],
    render() {
      return h('div', { 'data-mock-empty': this.title }, [
        h('p', this.title),
        h('p', this.message),
      ])
    },
  },
  StatusChip: {
    name: 'StatusChip',
    props: ['label', 'tone'],
    render() {
      return h('span', { 'data-mock-chip': this.tone }, this.label)
    },
  },
}))

async function flush() {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('ActivosCicloPanel', () => {
  let app
  let host

  const sampleAssets = [
    {
      name: 'ACC-ASS-001',
      asset_name: 'Laptop Mostrador',
      gross_purchase_amount: 24000,
      accumulated_depreciation: 8000,
      value_after_depreciation: 16000,
      purchase_date: '2026-01-01',
      available_for_use_date: '2026-01-01',
    },
  ]

  function mountPanel(props = {}) {
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({
      render: () =>
        h(ActivosCicloPanel, {
          company: 'Tienda Centro',
          currency: '',
          assets: sampleAssets,
          asOfDate: '2026-06-30',
          canWrite: true,
          ...props,
        }),
    })
    app.mount(host)
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    app = null
    host = null
  })

  it('loads transfer history and puts "Todos" first in purpose filter chips', async () => {
    call.mockResolvedValueOnce({
      company: 'Tienda Centro',
      available: true,
      count: 2,
      transfers: [
        {
          movement: 'ACC-ASM-001',
          transaction_date: '2026-06-12',
          purpose: 'Transfer',
          purpose_label: 'Traslado',
          asset: 'ACC-ASS-001',
          asset_name: 'Laptop Mostrador',
          source_location: 'Bodega',
          target_location: 'Sucursal Sur',
          from_employee: 'EMP-1',
          to_employee: 'EMP-2',
        },
        {
          movement: 'ACC-ASM-002',
          transaction_date: '2026-06-15',
          purpose: 'Issue',
          purpose_label: 'Asignación',
          asset: 'ACC-ASS-001',
          asset_name: 'Laptop Mostrador',
          source_location: 'Sucursal Sur',
          target_location: '',
          from_employee: '',
          to_employee: 'EMP-3',
        },
      ],
    })

    mountPanel()
    await flush()

    host.querySelector('[data-testid="btn-refresh-transfers"]').click()
    await flush()

    expect(call).toHaveBeenCalledWith(
      'doco.workspaces.activos_ciclo.historial_traslados_activos',
      { company: 'Tienda Centro', limit: 50 },
    )

    const chips = [
      ...host.querySelectorAll('[data-testid="transfer-purpose-chips"] button'),
    ].map((el) => el.textContent.trim())
    expect(chips[0]).toBe('Todos')
    expect(chips).toEqual(['Todos', 'Traslado', 'Asignación'])
    expect(host.querySelectorAll('[data-transfer]')).toHaveLength(2)

    host.querySelector('[data-purpose-chip="Issue"]').click()
    await flush()
    expect(host.querySelectorAll('[data-transfer]')).toHaveLength(1)
  })

  it('previews depreciation schedule period by period inside the modal', async () => {
    call.mockResolvedValueOnce({
      method: 'double_declining',
      method_label: 'Doble saldo decreciente',
      total_depreciation: 20000,
      final_book_value: 4000,
      rows: [
        {
          period: 1,
          schedule_date: '2026-01-01',
          depreciation_amount: 4000,
          accumulated_depreciation: 4000,
          net_book_value: 20000,
        },
        {
          period: 2,
          schedule_date: '2026-02-01',
          depreciation_amount: 3333.33,
          accumulated_depreciation: 7333.33,
          net_book_value: 16666.67,
        },
      ],
    })

    mountPanel()
    await flush()

    host.querySelector('[data-testid="btn-open-schedule"]').click()
    await flush()

    const methodSelect = host.querySelector('[data-testid="schedule-method"]')
    methodSelect.value = 'double_declining'
    methodSelect.dispatchEvent(new Event('change'))
    await flush()

    host.querySelector('[data-testid="btn-calc-schedule"]').click()
    await flush()

    expect(call).toHaveBeenCalledWith(
      'doco.workspaces.activos_ciclo.previsualizar_depreciacion_activo',
      expect.objectContaining({
        asset_name: 'ACC-ASS-001',
        method: 'double_declining',
      }),
    )
    expect(
      host.querySelectorAll('[data-testid="schedule-table"] tbody tr'),
    ).toHaveLength(2)
  })

  it('creates one balanced monthly depreciation draft JE on 1-tap', async () => {
    call.mockResolvedValueOnce({
      journal_entry: 'ACC-JV-2026-0042',
      period_key: '2026-06',
      total_amount: 3500,
      asset_count: 3,
      replayed: false,
    })

    mountPanel()
    await flush()

    host.querySelector('[data-testid="btn-batch-dep-draft"]').click()
    await flush()

    expect(call).toHaveBeenCalledWith(
      'doco.workspaces.activos_ciclo.generar_borrador_depreciacion_mes',
      { company: 'Tienda Centro', posting_date: '2026-06-30' },
    )
    expect(
      host.querySelector('[data-testid="ciclo-notice"]').textContent,
    ).toContain('ACC-JV-2026-0042')
  })

  it('calculates disposal gain/loss and creates a balanced draft JE', async () => {
    call.mockResolvedValueOnce({
      gross_purchase_amount: 24000,
      accumulated_depreciation: 8000,
      net_book_value: 16000,
      sale_amount: 19500,
      gain_loss: 3500,
      result_type: 'gain',
      lines: [
        {
          label: 'Cancelación de depreciación acumulada',
          account: 'Dep Acumulada',
          debit_in_account_currency: 8000,
          credit_in_account_currency: 0,
        },
        {
          label: 'Ingreso por venta de activo',
          account: 'Clientes',
          debit_in_account_currency: 19500,
          credit_in_account_currency: 0,
        },
        {
          label: 'Baja del valor bruto del activo',
          account: 'Equipo',
          debit_in_account_currency: 0,
          credit_in_account_currency: 24000,
        },
        {
          label: 'Utilidad en venta de activo',
          account: 'Utilidad en venta',
          debit_in_account_currency: 0,
          credit_in_account_currency: 3500,
        },
      ],
      journal_entry: 'ACC-JV-2026-0099',
    })

    mountPanel()
    await flush()

    host.querySelector('[data-testid="btn-open-disposal"]').click()
    await flush()

    const saleInput = host.querySelector('[data-testid="disposal-sale-amount"]')
    saleInput.value = '19500'
    saleInput.dispatchEvent(new Event('input'))
    await flush()

    host.querySelector('[data-testid="btn-create-disposal-draft"]').click()
    await flush()

    expect(call).toHaveBeenCalledWith(
      'doco.workspaces.activos_ciclo.calcular_baja_activo',
      expect.objectContaining({
        asset_name: 'ACC-ASS-001',
        sale_amount: 19500,
        create_draft: 1,
      }),
    )
    expect(
      host.querySelector('[data-testid="disposal-je-created"]').textContent,
    ).toContain('ACC-JV-2026-0099')
  })

  it('shows empty state when there are no transfers and surfaces server errors via errorText', async () => {
    call
      .mockResolvedValueOnce({ transfers: [] })
      .mockRejectedValueOnce(new Error('Falta configurar cuenta contable'))

    mountPanel()
    await flush()

    host.querySelector('[data-testid="btn-refresh-transfers"]').click()
    await flush()

    expect(host.querySelector('[data-testid="transfers-empty"]')).not.toBeNull()

    host.querySelector('[data-testid="btn-batch-dep-draft"]').click()
    await flush()

    expect(
      host.querySelector('[data-testid="ciclo-error"]').textContent,
    ).toContain('Falta configurar cuenta contable')
  })
})
