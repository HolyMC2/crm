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
    StatusChip: {
      props: ['label', 'tone'],
      setup: (p) => () => h('span', { 'data-chip-tone': p.tone }, p.label),
    },
  }
})

import FefoRadarPanel from '@/components/inventario/FefoRadarPanel.vue'

const flush = async () => {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

function sampleRadarResponse(extra = {}) {
  return {
    as_of_date: '2026-12-21',
    horizon_days: 90,
    company: 'Muelle Demo',
    currency: '',
    can_quarantine: true,
    warehouses: [
      { value: 'Cámara Fría - M', label: 'Cámara Fría' },
      { value: 'Cuarentena - M', label: 'Cuarentena' },
    ],
    quarantine_warehouses: [
      { value: 'Cuarentena - M', label: 'Cuarentena', recommended: true },
      { value: 'Cámara Fría - M', label: 'Cámara Fría', recommended: false },
    ],
    kpis: {
      total_batches: 3,
      total_qty: 45,
      total_value_at_risk: 2200,
      vencidos: 1,
      vencidos_valor: 250,
      en_30d: 1,
      en_30d_valor: 1200,
      en_60d: 1,
      en_60d_valor: 750,
      en_90d: 0,
      en_90d_valor: 0,
    },
    lotes: [
      {
        batch_no: 'LOTE-VENCIDO',
        item_code: 'LECHE-1L',
        item_name: 'Leche Entera 1L',
        warehouse: 'Cámara Fría - M',
        stock_uom: 'pza',
        expiry_date: '2026-12-18',
        days_to_expiry: -3,
        bucket: 'vencidos',
        bucket_label: 'Vencidos',
        qty: 10,
        valuation_rate: 25,
        value_at_risk: 250,
        is_expired: true,
      },
      {
        batch_no: 'LOTE-30D',
        item_code: 'QUESO-500',
        item_name: 'Queso Fresco 500g',
        warehouse: 'Cámara Fría - M',
        stock_uom: 'pza',
        expiry_date: '2027-01-05',
        days_to_expiry: 15,
        bucket: '30d',
        bucket_label: '1 a 30 días',
        qty: 20,
        valuation_rate: 60,
        value_at_risk: 1200,
        is_expired: false,
      },
      {
        batch_no: 'LOTE-60D',
        item_code: 'CREMA-250',
        item_name: 'Crema 250ml',
        warehouse: 'Cámara Fría - M',
        stock_uom: 'pza',
        expiry_date: '2027-02-10',
        days_to_expiry: 51,
        bucket: '60d',
        bucket_label: '31 a 60 días',
        qty: 15,
        valuation_rate: 50,
        value_at_risk: 750,
        is_expired: false,
      },
    ],
    ...extra,
  }
}

describe('FefoRadarPanel', () => {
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

  async function mountPanel(props = {}) {
    app = createApp({ render: () => h(FefoRadarPanel, props) })
    app.mount(root)
    await flush()
  }

  it('renders 4 bucket KPI tiles, filter chips starting with Todos, and FEFO rows', async () => {
    state.call.mockResolvedValueOnce(sampleRadarResponse())
    await mountPanel()

    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.inventario_profundidad.radar_caducidad_fefo',
      { warehouse: '', horizon_days: 90, company: '' },
    )
    expect(root.querySelectorAll('[data-kpi-tile]').length).toBe(4)
    expect(
      root.querySelector('[data-fefo-bucket-chips] button').textContent.trim(),
    ).toBe('Todos')
    const tableRows = root.querySelectorAll('[data-fefo-table] [data-fefo-row]')
    expect(tableRows.length).toBe(3)
    expect(tableRows[0].textContent).toContain('LOTE-VENCIDO')
    expect(tableRows[1].textContent).toContain('LOTE-30D')
    expect(tableRows[2].textContent).toContain('LOTE-60D')
  })

  it('filters displayed batches when selecting a bucket chip', async () => {
    state.call.mockResolvedValueOnce(sampleRadarResponse())
    await mountPanel()

    root
      .querySelector('[data-fefo-bucket-chips] [data-chip="vencidos"]')
      .click()
    await flush()

    const tableRows = root.querySelectorAll('[data-fefo-table] [data-fefo-row]')
    expect(tableRows.length).toBe(1)
    expect(tableRows[0].textContent).toContain('LOTE-VENCIDO')
  })

  it('opens quarantine sheet prefilled and submits a draft quarantine transfer', async () => {
    state.call
      .mockResolvedValueOnce(sampleRadarResponse())
      .mockResolvedValueOnce({
        name: 'MAT-STE-2026-0042',
        doctype: 'Stock Entry',
        docstatus: 0,
        es_borrador: true,
        item_code: 'LECHE-1L',
        batch_no: 'LOTE-VENCIDO',
        source_warehouse: 'Cámara Fría - M',
        quarantine_warehouse: 'Cuarentena - M',
        qty: 10,
      })
      .mockResolvedValueOnce(sampleRadarResponse())

    await mountPanel()

    root
      .querySelector('[data-fefo-table] [data-quarantine-btn="LOTE-VENCIDO"]')
      .click()
    await flush()

    expect(root.querySelector('[data-quarantine-sheet]')).not.toBeNull()
    expect(root.querySelector('[data-quarantine-warehouse]').value).toBe(
      'Cuarentena - M',
    )

    root.querySelector('[data-submit-quarantine]').click()
    await flush()

    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.inventario_profundidad.crear_borrador_cuarentena_lote',
      {
        item_code: 'LECHE-1L',
        batch_no: 'LOTE-VENCIDO',
        source_warehouse: 'Cámara Fría - M',
        quarantine_warehouse: 'Cuarentena - M',
        qty: 10,
        company: 'Muelle Demo',
      },
    )
    expect(
      root.querySelector('[data-quarantine-success]').textContent,
    ).toContain('MAT-STE-2026-0042')
  })

  it('emits trace event when clicking Rastrear on a batch row', async () => {
    const onTrace = vi.fn()
    state.call.mockResolvedValueOnce(sampleRadarResponse())
    await mountPanel({ onTrace })

    root
      .querySelector('[data-fefo-table] [data-fefo-trace-btn="LOTE-30D"]')
      .click()
    await flush()

    expect(onTrace).toHaveBeenCalledWith('LOTE-30D')
  })
})
