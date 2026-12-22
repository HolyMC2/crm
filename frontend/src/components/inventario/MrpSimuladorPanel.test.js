import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import MrpSimuladorPanel from '@/components/inventario/MrpSimuladorPanel.vue'

const state = vi.hoisted(() => ({
  call: vi.fn(),
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => state.call(...args),
}))

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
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
    StatusChip: {
      props: ['label', 'tone'],
      setup:
        (props, { attrs }) =>
        () =>
          h('span', { ...attrs, 'data-status-tone': props.tone }, props.label),
    },
  }
})

const API = 'doco.workspaces.manufactura_piso'

function bomsPayload() {
  return {
    company: 'Planta Norte',
    currency: 'USD',
    boms: [
      {
        name: 'BOM-MESA-001',
        item_code: 'MESA-ROBLE',
        item_name: 'Mesa de Roble',
        quantity: 1,
        uom: 'Pza',
        is_default: true,
        total_cost: 232,
      },
    ],
  }
}

function yieldPayload() {
  return {
    company: 'Planta Norte',
    currency: 'USD',
    kpis: {
      orders_analyzed: 2,
      total_produced_qty: 28,
      total_scrap_qty: 2,
      avg_yield_pct: 93.3,
      avg_scrap_pct: 6.7,
      total_time_mins: 330,
      avg_cycle_time_mins_per_unit: 12.5,
    },
    orders: [
      {
        work_order: 'WO-10',
        production_item: 'MESA-ROBLE',
        item_name: 'Mesa de Roble',
        stock_uom: 'Pza',
        status: 'Completed',
        status_label: 'Terminada',
        planned_qty: 20,
        produced_qty: 18,
        scrap_qty: 2,
        yield_pct: 90.0,
        scrap_pct: 10.0,
        has_output: true,
        total_time_mins: 180,
        cycle_time_mins_per_unit: 10.0,
      },
    ],
  }
}

function simulationPayload() {
  return {
    company: 'Planta Norte',
    currency: 'USD',
    bom_no: 'BOM-MESA-001',
    item_code: 'MESA-ROBLE',
    item_name: 'Mesa de Roble',
    uom: 'Pza',
    target_qty: 10,
    unit_cost: 232,
    total_production_cost: 2320,
    cycle_detected: false,
    max_buildable_qty: 5,
    limiting_item: 'TABLA-ROBLE',
    limiting_item_name: 'Tabla de Roble',
    can_build_full_qty: false,
    total_leaf_items: 2,
    shortage_items_count: 1,
    ready_items_count: 1,
    estimated_purchase_cost: 500,
    capabilities: {
      create_material_request: true,
      create_purchase_order: true,
    },
    explosion: {
      bom_no: 'BOM-MESA-001',
      nodes: [
        {
          id: 'n-1',
          parent_id: '',
          level: 1,
          item_code: 'CUBIERTA',
          item_name: 'Cubierta Ensamblada',
          qty_required: 10,
          uom: 'Pza',
          unit_cost: 116,
          line_cost: 1160,
          has_sub_bom: true,
          sub_bom_no: 'BOM-CUB-001',
          cycle_detected: false,
        },
        {
          id: 'n-2',
          parent_id: 'n-1',
          level: 2,
          item_code: 'TABLA-ROBLE',
          item_name: 'Tabla de Roble',
          qty_required: 20,
          uom: 'Pza',
          unit_cost: 50,
          line_cost: 1000,
          has_sub_bom: false,
          sub_bom_no: '',
          cycle_detected: false,
        },
      ],
    },
    materials: [
      {
        item_code: 'TABLA-ROBLE',
        item_name: 'Tabla de Roble',
        uom: 'Pza',
        qty_required: 20,
        actual_qty: 10,
        reserved_qty: 0,
        ordered_qty: 5,
        available_qty: 10,
        shortage_qty: 10,
        unit_cost: 50,
        estimated_purchase_cost: 500,
        status: 'faltante',
      },
      {
        item_code: 'TORNILLO-M6',
        item_name: 'Tornillo M6',
        uom: 'Pza',
        qty_required: 80,
        actual_qty: 200,
        reserved_qty: 0,
        ordered_qty: 0,
        available_qty: 200,
        shortage_qty: 0,
        unit_cost: 2,
        estimated_purchase_cost: 0,
        status: 'disponible',
      },
    ],
    shortages: [
      {
        item_code: 'TABLA-ROBLE',
        item_name: 'Tabla de Roble',
        uom: 'Pza',
        shortage_qty: 10,
        unit_cost: 50,
        estimated_purchase_cost: 500,
      },
    ],
  }
}

describe('MrpSimuladorPanel', () => {
  let app, root

  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  async function mountPanel(
    props = { company: 'Planta Norte', currency: 'USD' },
  ) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(MrpSimuladorPanel, props) })
    app.mount(root)
    await flush()
  }

  beforeEach(() => {
    state.call.mockReset()
    window.sysdefaults = { currency: 'USD' }
    window.country_code = 'CO'
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  it('loads active BOMs and Work Order yield cards, simulates MRP, toggles tree, filters shortages, and creates draft MR', async () => {
    state.call.mockImplementation(async (method) => {
      if (method === `${API}.listar_boms_activas`) return bomsPayload()
      if (method === `${API}.rendimiento_ordenes_produccion`)
        return yieldPayload()
      if (method === `${API}.simular_faltantes_mrp`) return simulationPayload()
      if (method === `${API}.crear_borrador_abasto_mrp`)
        return {
          doc_kind: 'material_request',
          doctype: 'Material Request',
          name: 'MAT-MR-DRAFT-001',
          docstatus: 0,
          draft: true,
          items_count: 1,
          route: '/crm/compras/solicitud/MAT-MR-DRAFT-001',
        }
      return {}
    })

    await mountPanel()

    expect(state.call).toHaveBeenCalledWith(`${API}.listar_boms_activas`, {
      company: 'Planta Norte',
    })
    expect(state.call).toHaveBeenCalledWith(
      `${API}.rendimiento_ordenes_produccion`,
      { company: 'Planta Norte', limit: 30 },
    )

    // Work Order yield card rendered
    const yieldCard = root.querySelector('[data-yield-card="WO-10"]')
    expect(yieldCard?.textContent).toContain('Mesa de Roble')
    expect(yieldCard?.textContent).toContain('90%')
    expect(yieldCard?.textContent).toContain('10 min')

    // Run MRP simulation
    root.querySelector('[data-mrp-run-btn]').click()
    await flush()

    expect(state.call).toHaveBeenCalledWith(`${API}.simular_faltantes_mrp`, {
      bom_no: 'BOM-MESA-001',
      target_qty: 10,
      warehouse: '',
      company: 'Planta Norte',
    })

    // Multi-level BOM tree shows both parent and child, and collapse hides child
    expect(root.querySelectorAll('tr[data-bom-node]')).toHaveLength(2)
    root.querySelector('[data-toggle-bom-node="n-1"]').click()
    await flush()
    expect(root.querySelectorAll('tr[data-bom-node]')).toHaveLength(1)

    // Material filter chips lead with Todos
    const chips = [
      ...root.querySelectorAll('[data-testid="mrp-material-chips"] button'),
    ]
    expect(chips[0].textContent).toContain('Todos')
    expect(root.querySelectorAll('tr[data-mrp-material]')).toHaveLength(2)

    root
      .querySelector(
        '[data-testid="mrp-material-chips"] [data-chip="faltante"]',
      )
      .click()
    await flush()
    expect(root.querySelectorAll('tr[data-mrp-material]')).toHaveLength(1)
    expect(
      root.querySelector('[data-mrp-material="TABLA-ROBLE"]'),
    ).not.toBeNull()

    // 1-tap draft Material Request creation
    root.querySelector('[data-mrp-create-mr]').click()
    await flush()

    expect(state.call).toHaveBeenCalledWith(
      `${API}.crear_borrador_abasto_mrp`,
      {
        items: [
          {
            item_code: 'TABLA-ROBLE',
            qty: 10,
            uom: 'Pza',
            warehouse: '',
            rate: 50,
          },
        ],
        doc_kind: 'material_request',
        company: 'Planta Norte',
      },
    )
    expect(
      root.querySelector('[data-mrp-draft-banner]')?.textContent,
    ).toContain('MAT-MR-DRAFT-001')
  })

  it('shows a dash, never zero, for the costs the server keeps from this person', async () => {
    const cost = [
      'unit_cost',
      'line_cost',
      'total_production_cost',
      'estimated_purchase_cost',
    ]
    const hidden = JSON.parse(
      JSON.stringify(simulationPayload(), (key, value) =>
        cost.includes(key) ? undefined : value,
      ),
    )
    state.call.mockImplementation(async (method) => {
      if (method === `${API}.listar_boms_activas`) return bomsPayload()
      if (method === `${API}.rendimiento_ordenes_produccion`)
        return yieldPayload()
      if (method === `${API}.simular_faltantes_mrp`) return hidden
      return {}
    })
    await mountPanel()
    root.querySelector('[data-mrp-run-btn]').click()
    await flush()

    const purchase = root.querySelector('[data-kpi="mrp-purchase-cost"]')
    expect(purchase.querySelector('strong').textContent).toBe('—')
    expect(purchase.dataset.tone).toBe('neutral')
    expect(
      root.querySelector('[data-kpi="mrp-unit-cost"]').textContent,
    ).toContain('Total lote: —')
    expect(root.textContent).not.toContain('$')
    expect(root.querySelectorAll('tr[data-bom-node]')).toHaveLength(2)
  })

  it('shows server error via errorText when simulation fails', async () => {
    state.call.mockImplementation(async (method) => {
      if (method === `${API}.listar_boms_activas`) return bomsPayload()
      if (method === `${API}.rendimiento_ordenes_produccion`)
        return yieldPayload()
      if (method === `${API}.simular_faltantes_mrp`) {
        throw Object.assign(new Error('doco.workspaces.manufactura_piso'), {
          exc_type: 'ValidationError',
          messages: ['La lista de materiales no está activa.'],
        })
      }
      return {}
    })

    await mountPanel()

    root.querySelector('[data-mrp-run-btn]').click()
    await flush()

    expect(
      root.querySelector('[data-testid="mrp-sim-error"]')?.textContent,
    ).toContain('La lista de materiales no está activa.')
  })
})
