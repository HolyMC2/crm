import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  push: vi.fn(),
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => state.call(...args),
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: state.push }),
}))

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    AppBar: {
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
        (p, { slots }) =>
        () =>
          h('header', [h('h1', p.title), slots.actions?.()]),
    },
    BottomSheet: {
      props: ['open', 'title', 'subtitle'],
      emits: ['update:open'],
      setup:
        (p, { slots, attrs }) =>
        () =>
          p.open
            ? h('div', { ...attrs, role: 'dialog' }, [
                h('h2', p.title),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
    Button: {
      props: ['label', 'variant', 'size', 'loading', 'disabled'],
      emits: ['click'],
      setup:
        (p, { emit, attrs }) =>
        () =>
          h(
            'button',
            {
              ...attrs,
              type: 'button',
              disabled: p.disabled,
              onClick: () => emit('click'),
            },
            p.label,
          ),
    },
    EmptyState: {
      props: ['title', 'message', 'state', 'action'],
      emits: ['action'],
      setup:
        (p, { emit, attrs }) =>
        () =>
          h('div', { ...attrs, 'data-empty': '' }, [
            h('p', p.title),
            h('p', p.message),
            p.action
              ? h(
                  'button',
                  { type: 'button', onClick: () => emit('action') },
                  p.action,
                )
              : null,
          ]),
    },
    FilterChips: {
      props: ['modelValue', 'chips', 'label', 'deselectable'],
      emits: ['update:modelValue'],
      setup:
        (p, { emit, attrs }) =>
        () =>
          h(
            'div',
            { ...attrs, role: 'group' },
            p.chips.map((chip) =>
              h(
                'button',
                {
                  type: 'button',
                  'data-chip': chip.value,
                  'aria-pressed': String(chip.value === p.modelValue),
                  onClick: () => emit('update:modelValue', chip.value),
                },
                chip.label,
              ),
            ),
          ),
    },
    KpiGrid: {
      setup:
        (_p, { slots, attrs }) =>
        () =>
          h('div', attrs, slots.default?.()),
    },
    KpiTile: {
      props: ['label', 'value', 'hint', 'tone'],
      setup: (p) => () =>
        h('div', { 'data-kpi-tile': p.label, 'data-tone': p.tone }, [
          h('span', p.label),
          h('strong', p.value),
          h('small', p.hint),
        ]),
    },
    Segmented: {
      props: ['modelValue', 'options', 'label'],
      emits: ['update:modelValue'],
      setup:
        (p, { emit, attrs }) =>
        () =>
          h(
            'div',
            { ...attrs, role: 'radiogroup' },
            p.options.map((opt) =>
              h(
                'button',
                {
                  type: 'button',
                  role: 'radio',
                  'aria-checked': String(opt.value === p.modelValue),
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
      setup: (p) => () => h('span', { 'data-chip-tone': p.tone }, p.label),
    },
  }
})

import VentasPrecios from '@/pages/VentasPrecios.vue'
import SuscripcionesVentas from '@/pages/SuscripcionesVentas.vue'
import { tenantCurrency } from '@/utils/tenantFormat'

const CURRENCY = tenantCurrency()

const flush = async () => {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

function samplePricingResponse() {
  return {
    company: 'Doco MX',
    currency: CURRENCY,
    companies: [{ value: 'Doco MX', label: 'Doco MX', currency: CURRENCY }],
    price_lists: [
      {
        name: 'Venta General',
        price_list_name: 'Venta General',
        currency: CURRENCY,
        enabled: true,
        selling: true,
      },
    ],
    pricing_rules: [
      {
        name: 'PR-10',
        title: 'Mayoreo 10+',
        apply_on: 'Item Code',
        apply_on_label: 'Producto',
        item_or_group: 'CAFE-1KG',
        discount_percentage: 15,
        min_qty: 10,
        max_qty: 50,
        customer: '',
        customer_group: 'Mayoreo',
        valid_from: '2026-12-01',
        valid_upto: '2027-01-31',
        disable: false,
        status_key: 'active',
        status_label: 'Activa',
      },
    ],
    item_prices: [
      {
        name: 'IP-1',
        item_code: 'CAFE-1KG',
        item_name: 'Café de Altura 1kg',
        price_list: 'Venta General',
        price_list_rate: 240,
        valuation_rate: 180,
        margin_amount: 60,
        margin_pct: 25,
        below_cost: false,
        low_margin: false,
        currency: CURRENCY,
      },
    ],
    customers: [
      {
        name: 'CAF-01',
        customer_name: 'Cafetería Sur',
        customer_group: 'Mayoreo',
      },
    ],
    customer_groups: ['Mayoreo', 'Menudeo'],
    kpis: {
      active_price_lists: 1,
      active_rules: 1,
      draft_rules: 0,
      below_cost_items: 0,
      total_item_prices: 1,
    },
    permissions: { can_create_rule: true },
  }
}

function sampleTimelineResponse() {
  return {
    mode: 'list',
    currency: CURRENCY,
    summary: {
      total_chains: 1,
      complete_chains: 0,
      with_gaps: 1,
      pending_delivery_count: 1,
      pending_billing_count: 1,
      pending_payment_count: 0,
      total_ordered_amount: 1500,
      total_collected_amount: 0,
    },
    chains: [
      {
        reference_doctype: 'Sales Order',
        reference_name: 'SO-2026-009',
        customer: 'CAF-01',
        customer_name: 'Cafetería Sur',
        currency: CURRENCY,
        date: '2026-12-18',
        order_amount: 1500,
        pct_delivered: 0,
        pct_billed: 0,
        pct_paid: 0,
        is_complete: false,
        has_gaps: true,
        gaps: ['Pedido pendiente de entrega.', 'Pendiente emitir factura.'],
        next_action: 'crear_entrega_borrador',
        next_action_label: 'Crear entrega borrador',
        stages: [
          {
            key: 'cotizacion',
            label: 'Cotización',
            status: 'completado',
            reference: 'QTN-009',
            amount: 1500,
            date: '2026-12-17',
          },
          {
            key: 'orden_venta',
            label: 'Pedido',
            status: 'completado',
            reference: 'SO-2026-009',
            amount: 1500,
            date: '2026-12-18',
          },
          {
            key: 'entrega',
            label: 'Entrega',
            status: 'pendiente',
            reference: '',
            amount: 0,
            date: '',
          },
          {
            key: 'factura',
            label: 'Factura',
            status: 'pendiente',
            reference: '',
            amount: 0,
            date: '',
          },
          {
            key: 'cobro',
            label: 'Cobro',
            status: 'pendiente',
            reference: '',
            amount: 0,
            date: '',
          },
        ],
      },
    ],
  }
}

describe('VentasPrecios.vue', () => {
  let root
  let app

  beforeEach(() => {
    state.call.mockReset()
    state.push.mockReset()
    root = document.createElement('div')
    document.body.appendChild(root)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  it('loads pricing lists/rules, simulates below-cost warning, creates draft rule, and renders Quote-to-Cash timeline', async () => {
    state.call.mockImplementation(async (method) => {
      if (
        method ===
        'doco.workspaces.ventas_precios_ciclo.listar_listas_y_reglas_precio'
      ) {
        return samplePricingResponse()
      }
      if (
        method === 'doco.workspaces.ventas_precios_ciclo.simular_precio_cliente'
      ) {
        return {
          item_code: 'CAFE-1KG',
          base_unit_price: 240,
          final_unit_price: 150,
          qty: 12,
          total: 1800,
          discount_pct: 37.5,
          valuation_rate: 180,
          gross_margin_pct: -20,
          below_cost: true,
          margin_warning:
            'El precio final queda por debajo del costo de inventario.',
          currency: CURRENCY,
          applied_rule: { name: 'PR-VIP', title: 'VIP Especial' },
        }
      }
      if (
        method ===
        'doco.workspaces.ventas_precios_ciclo.guardar_regla_precio_borrador'
      ) {
        return {
          name: 'PR-DRAFT-01',
          draft: true,
          disabled: true,
          message: 'Regla guardada como borrador desactivado.',
        }
      }
      if (
        method === 'doco.workspaces.ventas_precios_ciclo.ciclo_venta_timeline'
      ) {
        return sampleTimelineResponse()
      }
      return {}
    })

    app = createApp({ render: () => h(VentasPrecios) })
    app.mount(root)
    await flush()

    expect(root.querySelector('[data-rule="PR-10"]')).toBeTruthy()
    expect(root.querySelector('[data-item-price="CAFE-1KG"]')).toBeTruthy()

    root.querySelector('[data-testid="sim-run"]').click()
    await flush()

    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.ventas_precios_ciclo.simular_precio_cliente',
      expect.objectContaining({ item_code: 'CAFE-1KG' }),
    )
    expect(
      root.querySelector('[data-testid="sim-below-cost-alert"]')?.textContent,
    ).toContain('debajo del costo')

    root.querySelector('[data-testid="precios-new-rule"]').click()
    await flush()

    const titleInput = root.querySelector('[data-testid="rule-title"]')
    titleInput.value = 'Promo Invierno'
    titleInput.dispatchEvent(new Event('input'))
    await flush()

    root.querySelector('[data-testid="rule-submit"]').click()
    await flush()

    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.ventas_precios_ciclo.guardar_regla_precio_borrador',
      expect.objectContaining({ titulo: 'Promo Invierno', discount_pct: 10 }),
    )

    root.querySelector('[data-segment="ciclo"]').click()
    await flush()

    expect(root.querySelector('[data-chain="SO-2026-009"]')).toBeTruthy()
    expect(root.querySelectorAll('[data-stage]').length).toBe(5)
    expect(
      root.querySelector('[data-testid="chain-next-action"]')?.textContent,
    ).toContain('Crear entrega borrador')
    expect(
      root.querySelector('[data-testid="chain-gaps"]')?.textContent,
    ).toContain('Pedido pendiente de entrega')
  })

  it('leaves out the cost and the margin the server keeps from this person', async () => {
    const cost = [
      'valuation_rate',
      'margin_amount',
      'margin_pct',
      'below_cost',
      'low_margin',
      'below_cost_items',
    ]
    const hidden = JSON.parse(
      JSON.stringify(samplePricingResponse(), (key, value) =>
        cost.includes(key) ? undefined : value,
      ),
    )
    state.call.mockImplementation(async (method) =>
      method.endsWith('.simular_precio_cliente')
        ? {
            item_code: 'CAFE-1KG',
            base_unit_price: 240,
            final_unit_price: 150,
            qty: 12,
            total: 1800,
            discount_pct: 37.5,
            currency: CURRENCY,
          }
        : hidden,
    )
    app = createApp({ render: () => h(VentasPrecios) })
    app.mount(root)
    await flush()
    root.querySelector('[data-testid="sim-run"]').click()
    await flush()

    const price = root.querySelector('[data-item-price="CAFE-1KG"]').textContent
    expect(price).toContain('Lista')
    expect(price).not.toMatch(/Costo|Margen/)
    const result = root.querySelector('[data-testid="sim-result"]').textContent
    expect(result).toContain('Precio final unitario')
    expect(result).not.toMatch(/Costo|Margen/)
    expect(root.textContent).not.toContain('Bajo costo')
  })
})

describe('SuscripcionesVentas.vue depth', () => {
  let root
  let app

  beforeEach(() => {
    state.call.mockReset()
    state.push.mockReset()
    root = document.createElement('div')
    document.body.appendChild(root)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  it('links to /ventas/precios, runs proration simulator, and opens NUNCA_SOLO dunning draft', async () => {
    state.call.mockImplementation(async (method) => {
      if (
        method ===
        'doco.workspaces.suscripciones_ventas.resumen_suscripciones_ventas'
      ) {
        return {
          available: true,
          company: 'Doco MX',
          currency: CURRENCY,
          companies: [
            { value: 'Doco MX', label: 'Doco MX', currency: CURRENCY },
          ],
          metrics: {
            mrr: 600,
            arr: 7200,
            active_count: 1,
            trial_count: 0,
            paused_count: 0,
            at_risk_count: 1,
            total_count: 1,
            renewal_30d_count: 1,
            renewal_30d_revenue: 600,
            monthly_churn_rate: 0,
          },
          subscriptions: [
            {
              name: 'SUB-001',
              customer: 'CLI-1',
              customer_name: 'Clínica del Valle',
              plan: 'Plan Pro',
              plan_label: 'Plan Pro',
              billing_cycle: 'monthly',
              billing_cycle_label: 'Mensual',
              status_key: 'active',
              status_label: 'Activa',
              amount: 600,
              mrr_amount: 600,
              currency: CURRENCY,
              next_renewal_date: '2026-12-31',
              days_to_renewal: 11,
              cycle_days: 30,
              remaining_days: 15,
              can_pause: true,
              can_resume: false,
              can_cancel: true,
              can_upgrade: true,
            },
          ],
          plans: [
            {
              name: 'Plan Pro',
              plan_name: 'Plan Pro',
              cost: 600,
              billing_cycle: 'monthly',
              billing_cycle_label: 'Mensual',
              currency: CURRENCY,
            },
          ],
          customers: [],
          permissions: { can_create: true, can_write: true },
        }
      }
      if (
        method ===
        'doco.workspaces.suscripciones_ventas.previsualizar_cambio_plan'
      ) {
        return {
          subscription_name: 'SUB-001',
          currency: CURRENCY,
          cycle_days: 30,
          remaining_days: 15,
          unused_credit: 300,
          prorated_new_charge: 450,
          net_delta: 150,
          next_cycle_invoice: {
            billing_date: '2026-12-31',
            base_amount: 900,
            applied_credit: 0,
            estimated_total: 900,
          },
        }
      }
      if (
        method ===
        'doco.workspaces.suscripciones_ventas.cobros_renovacion_fallidos'
      ) {
        return {
          company: 'Doco MX',
          currency: CURRENCY,
          summary: {
            total_count: 1,
            total_overdue_amount: 1200,
            primer_aviso_count: 0,
            segundo_aviso_count: 0,
            riesgo_cancelacion_count: 1,
          },
          items: [
            {
              subscription_name: 'SUB-001',
              invoice_name: 'SINV-99',
              customer: 'CLI-1',
              customer_name: 'Clínica del Valle',
              plan_label: 'Plan Pro',
              due_date: '2026-12-01',
              days_overdue: 19,
              outstanding_amount: 1200,
              currency: CURRENCY,
              dunning_stage: 'riesgo_cancelacion',
              dunning_stage_label: 'Riesgo de cancelación',
              tone: 'danger',
            },
          ],
        }
      }
      if (
        method ===
        'doco.workspaces.suscripciones_ventas.preparar_aviso_renovacion'
      ) {
        return {
          subscription_name: 'SUB-001',
          channel: 'whatsapp',
          channel_label: 'WhatsApp',
          draft: true,
          sent: false,
          dunning_stage_label: 'Riesgo de cancelación',
          recipient_name: 'Clínica del Valle',
          recipient_contact: '5511223344',
          subject: 'Aviso importante',
          message: 'Hola Clínica del Valle, tu factura SINV-99 está vencida.',
          notice:
            'Borrador listo para revisar. Este aviso no se envió automáticamente.',
        }
      }
      return {}
    })

    app = createApp({ render: () => h(SuscripcionesVentas) })
    app.mount(root)
    await flush()

    root.querySelector('[data-testid="suscripciones-go-precios"]').click()
    expect(state.push).toHaveBeenCalledWith({ name: 'VentasPrecios' })

    root.querySelector('[data-simulate="SUB-001"]').click()
    await flush()

    const rateInput = root.querySelector('[data-testid="sim-plan-rate"]')
    rateInput.value = '900'
    rateInput.dispatchEvent(new Event('input'))
    await flush()

    root.querySelector('[data-testid="sim-plan-run"]').click()
    await flush()

    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.suscripciones_ventas.previsualizar_cambio_plan',
      expect.objectContaining({
        subscription_name: 'SUB-001',
        new_plan_rate: 900,
      }),
    )
    expect(root.querySelector('[data-testid="sim-plan-result"]')).toBeTruthy()
    expect(
      root.querySelector('[data-testid="sim-plan-next-invoice"]'),
    ).toBeTruthy()

    root.querySelector('[data-segment="renovaciones"]').click()
    await flush()

    expect(root.querySelector('[data-dunning="SUB-001"]')).toBeTruthy()
    root.querySelector('[data-dunning-wa="SUB-001"]').click()
    await flush()

    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.suscripciones_ventas.preparar_aviso_renovacion',
      { subscription_name: 'SUB-001', canal: 'whatsapp' },
    )
    expect(
      root.querySelector('[data-testid="dunning-draft-body"]')?.textContent,
    ).toContain('no se envió automáticamente')
  })
})
