import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import ComprasComparar from '@/pages/ComprasComparar.vue'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  push: vi.fn(),
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => state.call(...args),
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({
    push: (target) => state.push(target),
  }),
}))

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    AppBar: {
      props: ['title', 'context', 'loading', 'back', 'backLabel'],
      setup: (props) => () =>
        h('header', { 'data-loading': props.loading || undefined }, [
          h('h1', props.title),
        ]),
    },
    Button: {
      props: ['label', 'variant', 'loading', 'disabled'],
      emits: ['click'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h(
            'button',
            {
              ...attrs,
              type: 'button',
              disabled: Boolean(props.disabled || props.loading),
              onClick: () => emit('click'),
            },
            props.label,
          ),
    },
    EmptyState: {
      props: ['state', 'title', 'message', 'action'],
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
    },
    FilterChips: {
      props: ['modelValue', 'chips', 'label'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h(
            'div',
            { ...attrs, role: 'group', 'aria-label': props.label },
            props.chips.map((chip) =>
              h(
                'button',
                {
                  type: 'button',
                  'data-chip': chip.value,
                  'aria-pressed': String(chip.value === props.modelValue),
                  onClick: () => emit('update:modelValue', chip.value),
                },
                `${chip.label}${chip.count !== undefined ? ` (${chip.count})` : ''}`,
              ),
            ),
          ),
    },
    KpiGrid: {
      setup:
        (_props, { slots, attrs }) =>
        () =>
          h('div', attrs, slots.default?.()),
    },
    KpiTile: {
      props: ['label', 'value', 'hint', 'tone'],
      setup:
        (props, { attrs }) =>
        () =>
          h('div', { ...attrs, 'data-tone': props.tone || 'neutral' }, [
            h('span', props.label),
            h('strong', props.value),
            props.hint ? h('small', props.hint) : null,
          ]),
    },
    Segmented: {
      props: ['modelValue', 'options', 'label'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h(
            'div',
            { ...attrs, role: 'radiogroup', 'aria-label': props.label },
            props.options.map((opt) =>
              h(
                'button',
                {
                  type: 'button',
                  role: 'radio',
                  'aria-checked': String(opt.value === props.modelValue),
                  'data-segment': opt.value,
                  onClick: () => emit('update:modelValue', opt.value),
                },
                opt.label,
              ),
            ),
          ),
    },
    StatusChip: {
      props: ['label', 'tone'],
      setup:
        (props, { attrs }) =>
        () =>
          h('span', { ...attrs, 'data-status-tone': props.tone }, props.label),
    },
  }
})

const API = 'doco.workspaces.compras_comparar'

function quotesPayload() {
  return {
    company: 'Muelle SA',
    currency: 'USD',
    capabilities: { create_po: true },
    kpis: {
      open_quotations: 2,
      items_compared: 1,
      comparable_items: 1,
      total_potential_savings: 200,
      avg_savings_pct: 14.3,
    },
    groups: [
      {
        group_key: 'RFQ-001::PANT-A54',
        request_for_quotation: 'RFQ-001',
        item_code: 'PANT-A54',
        item_name: 'Pantalla A54',
        stock_uom: 'Pza',
        bid_count: 2,
        supplier_count: 2,
        lowest_unit_rate: 120,
        highest_unit_rate: 140,
        savings_amount: 200,
        savings_pct: 14.3,
        best_price_quotation: 'SQ-A',
        best_price_supplier: 'Proveedor Norte',
        fastest_quotation: 'SQ-B',
        fastest_supplier: 'Distribuidora Sur',
        fastest_lead_time_days: 2,
        bids: [
          {
            rank: 1,
            quotation: 'SQ-A',
            supplier: 'SUP-A',
            supplier_name: 'Proveedor Norte',
            currency: 'USD',
            valid_till: '2026-10-30',
            expired: false,
            qty: 10,
            uom: 'Pza',
            unit_rate: 100,
            landed_unit_rate: 120,
            landed_total: 1200,
            lead_time_days: 5,
            is_lowest_price: true,
            is_fastest_delivery: false,
            savings_vs_highest_total: 200,
          },
          {
            rank: 2,
            quotation: 'SQ-B',
            supplier: 'SUP-B',
            supplier_name: 'Distribuidora Sur',
            currency: 'USD',
            valid_till: '2026-10-30',
            expired: false,
            qty: 10,
            uom: 'Pza',
            unit_rate: 140,
            landed_unit_rate: 140,
            landed_total: 1400,
            lead_time_days: 2,
            is_lowest_price: false,
            is_fastest_delivery: true,
            savings_vs_highest_total: 0,
          },
        ],
      },
    ],
    quotations: [],
  }
}

function matchPayload() {
  return {
    company: 'Muelle SA',
    currency: 'USD',
    tolerance_pct: 1.0,
    counts: {
      coincide: 1,
      diferencia_cantidad: 0,
      diferencia_precio: 1,
      pendiente_recepcion: 0,
      pendiente_factura: 0,
    },
    kpis: {
      total: 2,
      coincide: 1,
      discrepancy_count: 1,
      pending_count: 0,
      total_discrepancy_amount: 150,
    },
    rows: [
      {
        purchase_order: 'PO-PRICE',
        supplier_name: 'Proveedor Norte',
        currency: 'USD',
        transaction_date: '2026-10-12',
        route: '/compras/orden/PO-PRICE',
        ordered_qty: 10,
        received_qty: 10,
        billed_qty: 10,
        qty_variance_received: 0,
        ordered_amount: 1000,
        billed_amount: 1150,
        amount_variance: 150,
        price_variance_pct: 15.0,
        status: 'diferencia_precio',
        status_label: 'Diferencia de precio',
        lines: [
          {
            item_code: 'PANT-A54',
            item_name: 'Pantalla A54',
            ordered_qty: 10,
            received_qty: 10,
            billed_qty: 10,
            status: 'diferencia_precio',
            status_label: 'Diferencia de precio',
          },
        ],
      },
      {
        purchase_order: 'PO-OK',
        supplier_name: 'Distribuidora Sur',
        currency: 'USD',
        transaction_date: '2026-10-11',
        route: '/compras/orden/PO-OK',
        ordered_qty: 5,
        received_qty: 5,
        billed_qty: 5,
        qty_variance_received: 0,
        ordered_amount: 500,
        billed_amount: 500,
        amount_variance: 0,
        price_variance_pct: 0,
        status: 'coincide',
        status_label: 'Coincide',
        lines: [],
      },
    ],
  }
}

describe('ComprasComparar', () => {
  let app, root

  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  async function mountPage() {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(ComprasComparar) })
    app.mount(root)
    await flush()
  }

  beforeEach(() => {
    state.call.mockReset()
    state.push.mockReset()
    window.sysdefaults = { currency: 'USD' }
    window.country_code = 'CO'
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  it('renders quote comparison matrix, savings badges, and creates a draft PO in one tap', async () => {
    state.call.mockImplementation(async (method) => {
      if (method === `${API}.listar_comparativo_cotizaciones`)
        return quotesPayload()
      if (method === `${API}.crear_borrador_orden_desde_cotizacion`)
        return {
          purchase_order: 'PUR-ORD-DRAFT-001',
          docstatus: 0,
          status: 'Draft',
          supplier_name: 'Proveedor Norte',
          grand_total: 1200,
          currency: 'USD',
          route: '/compras/orden/PUR-ORD-DRAFT-001',
        }
      return {}
    })

    await mountPage()

    expect(state.call).toHaveBeenCalledWith(
      `${API}.listar_comparativo_cotizaciones`,
      {},
    )
    expect(root.textContent).toContain('Pantalla A54')
    expect(root.querySelector('[data-badge-lowest]')?.textContent).toContain(
      'Mejor precio',
    )
    expect(root.querySelector('[data-badge-fastest]')?.textContent).toContain(
      'Más rápido',
    )
    expect(root.querySelector('[data-group-savings]')?.textContent).toContain(
      'Ahorro',
    )

    root.querySelector('[data-create-draft-po="SQ-A"]').click()
    await flush()

    expect(state.call).toHaveBeenCalledWith(
      `${API}.crear_borrador_orden_desde_cotizacion`,
      { supplier_quotation: 'SQ-A' },
    )
    expect(root.querySelector('[data-draft-po-banner]')?.textContent).toContain(
      'PUR-ORD-DRAFT-001',
    )

    root.querySelector('[data-open-draft-po]').click()
    expect(state.push).toHaveBeenCalledWith('/compras/orden/PUR-ORD-DRAFT-001')
  })

  it('switches to 3-way match tab, leads filter chips with Todas, filters rows, and expands item lines', async () => {
    state.call.mockImplementation(async (method) => {
      if (method === `${API}.listar_comparativo_cotizaciones`)
        return quotesPayload()
      if (method === `${API}.verificar_tres_vias`) return matchPayload()
      return {}
    })

    await mountPage()

    root.querySelector('[data-segment="cotejo"]').click()
    await flush()

    expect(state.call).toHaveBeenCalledWith(`${API}.verificar_tres_vias`, {
      tolerance_pct: 1,
    })

    const chips = [
      ...root.querySelectorAll('[data-testid="match-status-chips"] button'),
    ]
    expect(chips[0].textContent).toContain('Todas')
    expect(root.querySelectorAll('tr[data-match-po]')).toHaveLength(2)

    root.querySelector('[data-chip="diferencia_precio"]').click()
    await flush()
    expect(root.querySelectorAll('tr[data-match-po]')).toHaveLength(1)
    expect(root.querySelector('[data-match-po="PO-PRICE"]')).not.toBeNull()

    root.querySelector('[data-toggle-lines="PO-PRICE"]').click()
    await flush()
    expect(
      root.querySelector('[data-match-lines="PO-PRICE"]')?.textContent,
    ).toContain('Pantalla A54')
  })

  it('shows server error via errorText when loading quotes fails', async () => {
    state.call.mockRejectedValue(
      Object.assign(new Error('doco.workspaces.compras_comparar'), {
        exc_type: 'PermissionError',
        messages: ['No tienes permiso para consultar cotizaciones.'],
      }),
    )

    await mountPage()

    expect(
      root.querySelector('[data-testid="quotes-error"]')?.textContent,
    ).toContain('No tienes permiso para consultar cotizaciones.')
  })

  it('switches to Proveedores y contratos tab, sorts scorecards, filters grades, and shows blanket agreements', async () => {
    state.call.mockImplementation(async (method) => {
      if (method === `${API}.listar_comparativo_cotizaciones`)
        return quotesPayload()
      if (method === `${API}.evaluacion_proveedores`)
        return {
          company: 'Muelle SA',
          currency: 'USD',
          months: 6,
          kpis: {
            total_suppliers: 2,
            grade_a_count: 1,
            grade_b_count: 0,
            grade_c_count: 1,
            grade_d_count: 0,
            avg_score: 86.5,
            avg_on_time_pct: 80.0,
            total_spend: 18000,
          },
          grade_counts: { A: 1, B: 0, C: 1, D: 0 },
          suppliers: [
            {
              supplier: 'SUP-A',
              supplier_name: 'Acero Exacto',
              currency: 'USD',
              order_count: 5,
              total_spend: 6000,
              deliveries_count: 5,
              on_time_deliveries: 5,
              on_time_pct: 100.0,
              price_variance_pct: 0.0,
              quality_pass_pct: 100.0,
              score: 100.0,
              grade: 'A',
            },
            {
              supplier: 'SUP-C',
              supplier_name: 'Tornillos Centro',
              currency: 'USD',
              order_count: 8,
              total_spend: 12000,
              deliveries_count: 5,
              on_time_deliveries: 3,
              on_time_pct: 60.0,
              price_variance_pct: 3.5,
              quality_pass_pct: null,
              score: 73.0,
              grade: 'C',
            },
          ],
        }
      if (method === `${API}.contratos_marco_proveedores`)
        return {
          company: 'Muelle SA',
          currency: 'USD',
          available: true,
          kpis: {
            total_contracts: 1,
            active_contracts: 1,
            expiring_soon_count: 1,
            expired_count: 0,
            avg_consumed_pct: 75.0,
            total_contracted_amount: 5000,
            total_ordered_amount: 3750,
          },
          contracts: [
            {
              name: 'BO-001',
              supplier: 'SUP-A',
              supplier_name: 'Acero Exacto',
              from_date: '2026-01-01',
              to_date: '2026-11-05',
              days_remaining: 15,
              expired: false,
              expiring_soon: true,
              status: 'por_vencer',
              status_label: 'Por vencer',
              contracted_qty: 100,
              ordered_qty: 75,
              remaining_qty: 25,
              consumed_pct: 75.0,
              contracted_amount: 5000,
              ordered_amount: 3750,
              items_count: 1,
            },
          ],
        }
      return {}
    })

    await mountPage()

    root.querySelector('[data-segment="proveedores"]').click()
    await flush()

    expect(state.call).toHaveBeenCalledWith(`${API}.evaluacion_proveedores`, {
      months: 6,
    })
    expect(state.call).toHaveBeenCalledWith(
      `${API}.contratos_marco_proveedores`,
      {},
    )

    const gradeChips = [
      ...root.querySelectorAll('[data-testid="grade-filter-chips"] button'),
    ]
    expect(gradeChips[0].textContent).toContain('Todos')

    // Default order is by score desc: SUP-A first, SUP-C second
    let rows = [...root.querySelectorAll('tr[data-supplier-row]')]
    expect(rows.map((r) => r.getAttribute('data-supplier-row'))).toEqual([
      'SUP-A',
      'SUP-C',
    ])

    // Sort by total_spend desc puts SUP-C ($12,000) first
    root.querySelector('[data-sort-col="total_spend"]').click()
    await flush()
    rows = [...root.querySelectorAll('tr[data-supplier-row]')]
    expect(rows.map((r) => r.getAttribute('data-supplier-row'))).toEqual([
      'SUP-C',
      'SUP-A',
    ])

    // Filter to Grade A only
    root
      .querySelector('[data-testid="grade-filter-chips"] [data-chip="A"]')
      .click()
    await flush()
    rows = [...root.querySelectorAll('tr[data-supplier-row]')]
    expect(rows).toHaveLength(1)
    expect(rows[0].getAttribute('data-supplier-row')).toBe('SUP-A')

    // Blanket agreement card & expiring alert
    expect(
      root.querySelector('[data-blanket-expiring-alert]')?.textContent,
    ).toContain('1 por vencer')
    const contractCard = root.querySelector('[data-blanket-order="BO-001"]')
    expect(contractCard?.textContent).toContain('Acero Exacto')
    expect(contractCard?.textContent).toContain('75%')
    expect(
      contractCard?.querySelector('[data-contract-expiring-chip]')?.textContent,
    ).toContain('Vence en 15 días')
  })
})
