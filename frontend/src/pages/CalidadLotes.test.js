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
      props: ['title', 'message', 'state'],
      setup:
        (p, { attrs }) =>
        () =>
          h('div', { ...attrs, 'data-empty': '' }, [
            h('p', p.title),
            h('p', p.message),
          ]),
    },
    FilterChips: {
      props: ['modelValue', 'chips', 'label', 'deselectable', 'inline'],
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

import CalidadLotes from '@/pages/CalidadLotes.vue'

const flush = async () => {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

function sampleListResponse(extra = {}) {
  return {
    can_create: true,
    kpis: {
      total: 4,
      aprobadas: 3,
      rechazadas: 1,
      borradores: 1,
      tasa_aprobacion: 75,
      lotes_con_alertas: 1,
      lotes_alerta_codigos: ['LOTE-2026-01'],
    },
    inspecciones: [
      {
        name: 'MAT-QA-2026-0001',
        item_code: 'SALSA-500',
        item_name: 'Salsa Artesanal 500ml',
        inspection_type: 'Incoming',
        inspection_type_label: 'Entrada',
        reference_type: 'Purchase Receipt',
        reference_name: 'PR-2026-010',
        batch_no: 'LOTE-2026-01',
        item_serial_no: '',
        status: 'Rejected',
        status_label: 'Rechazada',
        docstatus: 0,
        es_borrador: true,
        report_date: '2026-12-19',
        remarks: 'Sello defectuoso',
      },
      {
        name: 'MAT-QA-2026-0002',
        item_code: 'CAFE-1KG',
        item_name: 'Café Molido 1kg',
        inspection_type: 'Outgoing',
        inspection_type_label: 'Salida',
        reference_type: 'Delivery Note',
        reference_name: 'DN-2026-044',
        batch_no: 'LOTE-2026-02',
        item_serial_no: '',
        status: 'Accepted',
        status_label: 'Aprobada',
        docstatus: 1,
        es_borrador: false,
        report_date: '2026-12-20',
        remarks: '',
      },
    ],
    ...extra,
  }
}

function sampleTraceResponse(extra = {}) {
  return {
    found: true,
    query: 'LOTE-2026-01',
    tipo: 'batch',
    codigo: 'LOTE-2026-01',
    resumen: {
      codigo: 'LOTE-2026-01',
      tipo: 'batch',
      item_code: 'SALSA-500',
      item_name: 'Salsa Artesanal 500ml',
      batch_no: 'LOTE-2026-01',
      serial_no: '',
      fecha_fabricacion: '2026-12-01',
      fecha_caducidad: '2027-06-01',
      unidades_en_stock: 40,
    },
    origen: [
      {
        voucher_type: 'Purchase Receipt',
        voucher_no: 'PR-2026-010',
        fecha: '2026-12-02',
        proveedor: 'Productores del Valle',
        bodega: 'Recepción - M',
        cantidad: 100,
      },
    ],
    movimientos: [
      {
        voucher_type: 'Stock Entry',
        voucher_no: 'STE-2026-022',
        fecha: '2026-12-04',
        proposito: 'Manufacture',
        orden_produccion: 'MFG-WO-2026-007',
        bodega: 'Planta - M',
        cantidad: 100,
        direccion: 'entrada',
      },
    ],
    inspecciones: [
      {
        name: 'MAT-QA-2026-0001',
        inspection_type_label: 'Salida',
        status: 'Rejected',
        status_label: 'Rechazada',
        report_date: '2026-12-09',
        reference_name: 'DN-2026-044',
        remarks: 'Sello defectuoso',
      },
    ],
    clientes_afectados: [
      {
        voucher_type: 'Delivery Note',
        voucher_no: 'DN-2026-044',
        fecha: '2026-12-06',
        cliente: 'Supermercado La Estrella',
        bodega: 'Planta - M',
        cantidad: 35,
      },
    ],
    alerta_retiro: {
      clientes_unicos: 1,
      unidades_entregadas: 35,
      unidades_en_stock: 40,
      inspecciones_rechazadas: 1,
      requiere_retiro: true,
      nivel_riesgo: 'alto',
    },
    ...extra,
  }
}

describe('CalidadLotes page', () => {
  let root
  let app

  beforeEach(() => {
    state.call.mockReset()
    root = document.createElement('div')
    document.body.appendChild(root)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  async function mountPage() {
    app = createApp({ render: () => h(CalidadLotes) })
    app.mount(root)
    await flush()
  }

  it('renders KPIs, filter chips starting with Todas, and inspection rows', async () => {
    state.call.mockResolvedValueOnce(sampleListResponse())
    await mountPage()

    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.calidad_lotes.listar_inspecciones_calidad',
      { limit: 50 },
    )
    expect(root.querySelectorAll('[data-kpi-tile]').length).toBe(4)
    expect(
      root.querySelector('[data-status-chips] button').textContent.trim(),
    ).toBe('Todas')
    expect(
      root.querySelector('[data-type-chips] button').textContent.trim(),
    ).toBe('Todas')
    expect(root.textContent).toContain('Salsa Artesanal 500ml')
    expect(root.textContent).toContain('75%')
  })

  it('re-queries backend when status and type filter chips change', async () => {
    state.call
      .mockResolvedValueOnce(sampleListResponse())
      .mockResolvedValueOnce(
        sampleListResponse({
          inspecciones: [sampleListResponse().inspecciones[0]],
        }),
      )

    await mountPage()

    root.querySelector('[data-status-chips] [data-chip="Rejected"]').click()
    await flush()

    expect(state.call).toHaveBeenLastCalledWith(
      'doco.workspaces.calidad_lotes.listar_inspecciones_calidad',
      { limit: 50, status: 'Rejected' },
    )
  })

  it('opens draft inspection drawer and creates a draft inspection', async () => {
    state.call
      .mockResolvedValueOnce(sampleListResponse())
      .mockResolvedValueOnce({
        name: 'MAT-QA-2026-0009',
        docstatus: 0,
        item_code: 'CAFE-1KG',
        status: 'Rejected',
        status_label: 'Rechazada',
      })
      .mockResolvedValueOnce(sampleListResponse())

    await mountPage()

    root.querySelector('[data-open-draft-modal]').click()
    await flush()

    const itemInput = root.querySelector('[data-draft-item]')
    itemInput.value = 'CAFE-1KG'
    itemInput.dispatchEvent(new Event('input'))

    const statusSelect = root.querySelector('[data-draft-status]')
    statusSelect.value = 'Rejected'
    statusSelect.dispatchEvent(new Event('change'))

    const batchInput = root.querySelector('[data-draft-batch]')
    batchInput.value = 'LOTE-2026-01'
    batchInput.dispatchEvent(new Event('input'))

    const remarksInput = root.querySelector('[data-draft-remarks]')
    remarksInput.value = 'Empaque dañado'
    remarksInput.dispatchEvent(new Event('input'))
    await flush()

    root.querySelector('[data-submit-draft]').click()
    await flush()

    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.calidad_lotes.registrar_inspeccion_borrador',
      {
        item_code: 'CAFE-1KG',
        inspection_type: 'Incoming',
        reference_type: 'Purchase Receipt',
        reference_name: '',
        batch_no: 'LOTE-2026-01',
        status: 'Rejected',
        remarks: 'Empaque dañado',
      },
    )
    expect(root.querySelector('[data-draft-success]').textContent).toContain(
      'MAT-QA-2026-0009',
    )
  })

  it('traces a batch end to end across all four recall stages', async () => {
    state.call
      .mockResolvedValueOnce(sampleListResponse())
      .mockResolvedValueOnce(sampleTraceResponse())

    await mountPage()

    root.querySelector('[data-trace-from-row="LOTE-2026-01"]').click()
    await flush()

    expect(state.call).toHaveBeenLastCalledWith(
      'doco.workspaces.calidad_lotes.rastrear_lote_o_serie',
      { query: 'LOTE-2026-01' },
    )
    expect(root.querySelector('[data-recall-banner]').textContent).toContain(
      'Alerta de retiro: 1 cliente(s) afectados',
    )
    expect(root.querySelector('[data-stage-origen]').textContent).toContain(
      'Productores del Valle',
    )
    expect(
      root.querySelector('[data-stage-movimientos]').textContent,
    ).toContain('MFG-WO-2026-007')
    expect(
      root.querySelector('[data-stage-inspecciones]').textContent,
    ).toContain('MAT-QA-2026-0001')
    expect(root.querySelector('[data-stage-clientes]').textContent).toContain(
      'Supermercado La Estrella',
    )
  })

  it('shows clean Spanish error and empty state on invalid or missing trace', async () => {
    state.call
      .mockResolvedValueOnce(sampleListResponse())
      .mockResolvedValueOnce({
        found: false,
        query: 'LOTE-X',
        mensaje:
          'No encontramos ningún lote o número de serie con el código LOTE-X.',
      })

    await mountPage()
    root.querySelector('[data-segment="rastreo"]').click()
    await flush()

    // Empty submit shows inline validation without hitting API.
    root.querySelector('[data-trace-submit]').click()
    await flush()
    expect(root.querySelector('[data-trace-error]').textContent).toContain(
      'Escribe un código de lote o número de serie',
    )

    const input = root.querySelector('[data-trace-input]')
    input.value = 'LOTE-X'
    input.dispatchEvent(new Event('input'))
    await flush()

    root.querySelector('[data-trace-submit]').click()
    await flush()

    expect(root.querySelector('[data-trace-not-found]').textContent).toContain(
      'No encontramos ningún lote o número de serie con el código LOTE-X.',
    )
  })

  it('switches to Caducidad FEFO tab and loads FEFO expiry radar', async () => {
    state.call
      .mockResolvedValueOnce(sampleListResponse())
      .mockResolvedValueOnce({
        as_of_date: '2026-12-21',
        horizon_days: 90,
        company: 'Muelle Demo',
        currency: '',
        can_quarantine: true,
        warehouses: [],
        quarantine_warehouses: [],
        kpis: {
          total_batches: 1,
          total_qty: 12,
          total_value_at_risk: 600,
          vencidos: 1,
          vencidos_valor: 600,
          en_30d: 0,
          en_30d_valor: 0,
          en_60d: 0,
          en_60d_valor: 0,
          en_90d: 0,
          en_90d_valor: 0,
        },
        lotes: [
          {
            batch_no: 'LOTE-FEFO-1',
            item_code: 'SALSA-500',
            item_name: 'Salsa Artesanal 500ml',
            warehouse: 'Bodega - M',
            stock_uom: 'pza',
            expiry_date: '2026-12-19',
            days_to_expiry: -2,
            bucket: 'vencidos',
            bucket_label: 'Vencidos',
            qty: 12,
            valuation_rate: 50,
            value_at_risk: 600,
            is_expired: true,
          },
        ],
      })

    await mountPage()

    root.querySelector('[data-segment="fefo"]').click()
    await flush()

    expect(state.call).toHaveBeenLastCalledWith(
      'doco.workspaces.inventario_profundidad.radar_caducidad_fefo',
      { warehouse: '', horizon_days: 90, company: '' },
    )
    expect(root.querySelector('[data-fefo-radar-panel]').textContent).toContain(
      'LOTE-FEFO-1',
    )
  })
})
