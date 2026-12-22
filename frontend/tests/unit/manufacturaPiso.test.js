import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({
  call: vi.fn(),
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => state.call(...args),
}))

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    AppBar: {
      props: ['title', 'context', 'back', 'backLabel', 'loading'],
      setup: (p) => () => h('header', [h('h1', p.title)]),
    },
    BottomSheet: {
      props: ['open', 'title', 'subtitle'],
      emits: ['update:open'],
      setup:
        (p, { slots }) =>
        () =>
          p.open
            ? h('div', { 'data-mock-sheet': '' }, [
                h('h2', p.title),
                p.subtitle ? h('p', p.subtitle) : null,
                slots.default?.(),
              ])
            : null,
    },
    Button: {
      props: ['label', 'variant', 'loading', 'disabled'],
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
      props: ['title', 'message'],
      setup: (p) => () =>
        h('div', { 'data-empty': '' }, [h('p', p.title), h('p', p.message)]),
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
      setup: (p) => () => h('span', { 'data-chip': p.tone }, p.label),
    },
  }
})

import ManufacturaPiso, {
  computeProgressPreview,
  readinessTone,
} from '@/pages/ManufacturaPiso.vue'

const flush = async () => {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

function sampleBoard(extra = {}) {
  return {
    company: 'Planta Norte',
    currency: 'USD',
    as_of_date: '2026-04-20',
    status_filter: 'abiertas',
    kpis: {
      open_orders: 2,
      ready_orders: 1,
      partial_orders: 1,
      shortfall_orders: 1,
      produced_today: 4,
      avg_progress_pct: 20,
      total_shortfall_items: 2,
    },
    can_record_progress: true,
    can_submit_stock_entry: true,
    can_request_materials: true,
    work_orders: [
      {
        name: 'WO-0001',
        production_item: 'SILLA-ROBLE',
        item_name: 'Silla de Roble',
        stock_uom: 'Pza',
        status: 'In Process',
        status_label: 'En proceso',
        qty: 10,
        produced_qty: 4,
        remaining_qty: 6,
        progress_pct: 40,
        readiness: 'listo',
        readiness_label: 'Listo para fabricar',
        missing_materials_count: 0,
        shortfalls: [],
      },
      {
        name: 'WO-0002',
        production_item: 'MESA-ROBLE',
        item_name: 'Mesa de Roble',
        stock_uom: 'Pza',
        status: 'Not Started',
        status_label: 'Sin iniciar',
        qty: 5,
        produced_qty: 0,
        remaining_qty: 5,
        progress_pct: 0,
        readiness: 'parcial',
        readiness_label: 'Material parcial',
        missing_materials_count: 2,
        shortfalls: [
          {
            item_code: 'TABLA-ROBLE',
            item_name: 'Tabla de Roble',
            warehouse: 'Materia Prima - PN',
            stock_uom: 'Pza',
            required_qty: 20,
            available_qty: 18,
            shortfall_qty: 2,
            estimated_cost: 30,
          },
          {
            item_code: 'BARNIZ-MATE',
            item_name: 'Barniz Mate',
            warehouse: 'Materia Prima - PN',
            stock_uom: 'L',
            required_qty: 10,
            available_qty: 0,
            shortfall_qty: 10,
            estimated_cost: 80,
          },
        ],
      },
    ],
    shortfalls: [
      {
        item_code: 'TABLA-ROBLE',
        item_name: 'Tabla de Roble',
        warehouse: 'Materia Prima - PN',
        stock_uom: 'Pza',
        required_qty: 32,
        available_qty: 18,
        shortfall_qty: 14,
        work_order_count: 2,
        work_orders: ['WO-0001', 'WO-0002'],
        estimated_cost: 210,
      },
      {
        item_code: 'BARNIZ-MATE',
        item_name: 'Barniz Mate',
        warehouse: 'Materia Prima - PN',
        stock_uom: 'L',
        required_qty: 10,
        available_qty: 0,
        shortfall_qty: 10,
        work_order_count: 1,
        work_orders: ['WO-0002'],
        estimated_cost: 80,
      },
    ],
    ...extra,
  }
}

describe('ManufacturaPiso helpers', () => {
  it('computes remaining qty, progress pct, and scrap loss pct accurately', () => {
    const order = { qty: 10, produced_qty: 4, remaining_qty: 6 }
    expect(computeProgressPreview(order, 3, 1)).toEqual({
      produced: 3,
      scrap: 1,
      remainingAfter: 3,
      progressAfter: 70,
      scrapLossPct: 25,
    })
    expect(computeProgressPreview(order, 0, 0)).toBeNull()
    expect(computeProgressPreview(order, 7, 0)).toBeNull()
    expect(computeProgressPreview(order, 2, -1)).toBeNull()
  })

  it('maps readiness values to semantic chip tones', () => {
    expect(readinessTone('listo')).toBe('success')
    expect(readinessTone('parcial')).toBe('warning')
    expect(readinessTone('faltante')).toBe('danger')
  })
})

describe('ManufacturaPiso page', () => {
  let host
  let app

  beforeEach(() => {
    state.call.mockReset()
    host = document.createElement('div')
    document.body.appendChild(host)
  })

  afterEach(() => {
    if (app) app.unmount()
    if (host?.parentNode) host.parentNode.removeChild(host)
    app = null
  })

  function mountPage() {
    app = createApp({ render: () => h(ManufacturaPiso) })
    app.mount(host)
  }

  it('renders KPI strip, work order readiness cards, and expandable missing items', async () => {
    state.call.mockResolvedValueOnce(sampleBoard())
    mountPage()
    await flush()

    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.manufactura_piso.tablero_produccion',
      { status: 'abiertas' },
    )

    const kpiTiles = host.querySelectorAll('[data-kpi-tile]')
    expect(kpiTiles.length).toBe(4)
    expect(host.textContent).toContain('Órdenes activas')
    expect(host.textContent).toContain('Listas para fabricar')
    expect(host.textContent).toContain('Con faltantes')
    expect(host.textContent).toContain('Progreso promedio')

    expect(host.querySelector('[data-work-order="WO-0001"]')).toBeTruthy()
    expect(host.querySelector('[data-work-order="WO-0002"]')).toBeTruthy()
    expect(host.querySelector('[data-shortfalls-panel="WO-0002"]')).toBeNull()

    host.querySelector('[data-toggle-shortfalls="WO-0002"]').click()
    await flush()
    const panel = host.querySelector('[data-shortfalls-panel="WO-0002"]')
    expect(panel).toBeTruthy()
    expect(panel.textContent).toContain('Barniz Mate')
    expect(panel.textContent).toContain('Tabla de Roble')
  })

  it('opens 1-tap progress sheet, records produced + scrap qty, and refreshes board', async () => {
    const initial = sampleBoard()
    const refreshed = sampleBoard({
      kpis: { ...initial.kpis, produced_today: 7, avg_progress_pct: 35 },
    })

    state.call
      .mockResolvedValueOnce(initial)
      .mockResolvedValueOnce({
        stock_entry: 'MAT-STE-2026-0001',
        docstatus: 1,
        submitted: true,
        work_order: 'WO-0001',
        produced_qty: 3,
        scrap_qty: 1,
        total_produced_qty: 7,
        remaining_qty: 3,
        progress_pct: 70,
        cost: { unit_cost: 45.33, total_cost: 136, scrap_loss_pct: 25 },
      })
      .mockResolvedValueOnce(refreshed)

    mountPage()
    await flush()

    host.querySelector('[data-record-btn="WO-0001"]').click()
    await flush()
    expect(host.querySelector('[data-progress-sheet]')).toBeTruthy()

    const producedEl = host.querySelector('[data-input-produced]')
    const scrapEl = host.querySelector('[data-input-scrap]')
    producedEl.value = '3'
    producedEl.dispatchEvent(new Event('input'))
    scrapEl.value = '1'
    scrapEl.dispatchEvent(new Event('input'))
    await flush()

    expect(host.querySelector('[data-sheet-preview]').textContent).toContain(
      '25%',
    )

    host.querySelector('[data-submit-progress]').click()
    await flush()

    expect(state.call).toHaveBeenNthCalledWith(
      2,
      'doco.workspaces.manufactura_piso.registrar_avance_produccion',
      expect.objectContaining({
        work_order: 'WO-0001',
        produced_qty: 3,
        scrap_qty: 1,
        request_id: expect.stringMatching(/^avance-/),
      }),
    )
    expect(host.querySelector('[data-progress-sheet]')).toBeNull()
    expect(host.querySelector('[data-progress-banner]').textContent).toContain(
      'WO-0001',
    )
  })

  it('shows a dash, never zero, for the costs the server keeps from this person', async () => {
    const board = JSON.parse(
      JSON.stringify(sampleBoard(), (key, value) =>
        key === 'estimated_cost' ? undefined : value,
      ),
    )
    state.call
      .mockResolvedValueOnce(board)
      .mockResolvedValueOnce({
        stock_entry: 'MAT-STE-2026-0001',
        submitted: true,
        work_order: 'WO-0001',
        produced_qty: 3,
        scrap_qty: 0,
        cost: { scrap_loss_pct: 0 },
      })
      .mockResolvedValueOnce(board)
    mountPage()
    await flush()
    host.querySelector('[data-record-btn="WO-0001"]').click()
    await flush()
    const produced = host.querySelector('[data-input-produced]')
    produced.value = '3'
    produced.dispatchEvent(new Event('input'))
    await flush()
    host.querySelector('[data-submit-progress]').click()
    await flush()

    const banner = host.querySelector('[data-progress-banner]').textContent
    expect(banner).toMatch(/Costo por pieza:\s*—/)
    expect(host.textContent).not.toContain('$')
  })

  it('switches to Faltantes de material tab and creates a draft Material Request', async () => {
    state.call.mockResolvedValueOnce(sampleBoard()).mockResolvedValueOnce({
      material_request: 'MAT-MR-2026-0001',
      docstatus: 0,
      draft: true,
      items_count: 2,
    })

    mountPage()
    await flush()

    host.querySelector('[data-segment="faltantes"]').click()
    await flush()

    expect(host.querySelector('[data-shortfalls-table]')).toBeTruthy()
    expect(
      host.querySelector('[data-shortfall-row="TABLA-ROBLE"]'),
    ).toBeTruthy()
    expect(
      host.querySelector('[data-shortfall-row="BARNIZ-MATE"]'),
    ).toBeTruthy()

    host.querySelector('[data-create-purchase-request]').click()
    await flush()

    expect(state.call).toHaveBeenNthCalledWith(
      2,
      'doco.workspaces.manufactura_piso.solicitar_faltantes_borrador',
      expect.objectContaining({
        company: 'Planta Norte',
        request_id: expect.stringMatching(/^faltantes-/),
        items: [
          {
            item_code: 'TABLA-ROBLE',
            qty: 14,
            warehouse: 'Materia Prima - PN',
            stock_uom: 'Pza',
          },
          {
            item_code: 'BARNIZ-MATE',
            qty: 10,
            warehouse: 'Materia Prima - PN',
            stock_uom: 'L',
          },
        ],
      }),
    )
    expect(
      host.querySelector('[data-draft-request-banner]').textContent,
    ).toContain('MAT-MR-2026-0001')
  })

  it('reloads when status filter changes and displays server errors cleanly', async () => {
    state.call.mockResolvedValueOnce(sampleBoard()).mockRejectedValueOnce({
      messages: ['No tienes permiso para consultar órdenes de producción.'],
    })

    mountPage()
    await flush()

    const select = host.querySelector('[data-status-filter]')
    select.value = 'Completed'
    select.dispatchEvent(new Event('change'))
    await flush()

    expect(state.call).toHaveBeenNthCalledWith(
      2,
      'doco.workspaces.manufactura_piso.tablero_produccion',
      { status: 'Completed' },
    )
    expect(host.querySelector('[data-board-error]').textContent).toContain(
      'No tienes permiso para consultar órdenes de producción.',
    )
  })

  it('supports quick-fill buttons in progress sheet and shows draft status when unsubmitted', async () => {
    const initial = sampleBoard({ can_submit_stock_entry: false })
    state.call
      .mockResolvedValueOnce(initial)
      .mockResolvedValueOnce({
        stock_entry: 'MAT-STE-2026-0002',
        docstatus: 0,
        submitted: false,
        work_order: 'WO-0001',
        produced_qty: 6,
        scrap_qty: 0,
        total_produced_qty: 4,
        remaining_qty: 6,
        progress_pct: 40,
        cost: { unit_cost: 34, total_cost: 204, scrap_loss_pct: 0 },
      })
      .mockResolvedValueOnce(initial)

    mountPage()
    await flush()

    host.querySelector('[data-record-btn="WO-0001"]').click()
    await flush()

    host.querySelector('[data-quick-plus-one]').click()
    await flush()
    expect(host.querySelector('[data-input-produced]').value).toBe('2')

    host.querySelector('[data-quick-complete]').click()
    await flush()
    expect(host.querySelector('[data-input-produced]').value).toBe('6')

    host.querySelector('[data-submit-progress]').click()
    await flush()

    expect(host.querySelector('[data-progress-banner]').textContent).toContain(
      '(en borrador)',
    )
  })

  it('renders empty states and disables actions when permissions are absent', async () => {
    state.call.mockResolvedValueOnce(
      sampleBoard({
        can_record_progress: false,
        can_request_materials: false,
        work_orders: [],
        shortfalls: [],
        kpis: {
          open_orders: 0,
          ready_orders: 0,
          partial_orders: 0,
          shortfall_orders: 0,
          produced_today: 0,
          avg_progress_pct: 0,
          total_shortfall_items: 0,
        },
      }),
    )

    mountPage()
    await flush()

    expect(host.querySelector('[data-empty]').textContent).toContain(
      'Sin órdenes de producción',
    )

    host.querySelector('[data-segment="faltantes"]').click()
    await flush()
    expect(host.querySelector('[data-empty]').textContent).toContain(
      'Sin faltantes de material',
    )
    expect(host.querySelector('[data-create-purchase-request]').disabled).toBe(
      true,
    )
  })
})
