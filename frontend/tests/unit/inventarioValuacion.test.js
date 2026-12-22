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
      setup: (p) => () =>
        h('div', { 'data-empty': '' }, [h('p', p.title), h('p', p.message)]),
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
      setup: (p) => () => h('span', { 'data-chip': p.tone }, p.label),
    },
  }
})

import InventarioValuacion, {
  buildDeadStockCsv,
  previewLandedCost,
} from '@/pages/InventarioValuacion.vue'

const flush = async () => {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

function sampleAging(extra = {}) {
  return {
    company: 'Mi Tienda',
    warehouse: '',
    currency: 'USD',
    as_of_date: '2026-06-30',
    dead_stock_days: 90,
    total_qty: 25,
    total_value: 2000,
    weighted_avg_age: 64.5,
    dead_stock_qty: 8,
    dead_stock_value: 700,
    dead_stock_pct: 35,
    slow_moving_value: 1100,
    slow_moving_pct: 55,
    can_apply_landed_cost: true,
    warehouses: [
      { value: 'Principal - MT', label: 'Principal' },
      { value: 'Norte - MT', label: 'Sucursal Norte' },
    ],
    buckets: [
      { key: '0-30', label: '0 a 30 días', qty: 10, value: 500, pct: 25 },
      { key: '31-60', label: '31 a 60 días', qty: 4, value: 400, pct: 20 },
      { key: '61-90', label: '61 a 90 días', qty: 3, value: 400, pct: 20 },
      { key: '90+', label: 'Más de 90 días', qty: 8, value: 700, pct: 35 },
    ],
    items: [
      {
        item_code: 'FUNDA-OLD',
        item_name: 'Funda Modelo Anterior',
        warehouse: 'Principal - MT',
        stock_uom: 'Pza',
        qty: 5,
        total_value: 500,
        weighted_avg_age: 120,
        oldest_age_days: 120,
        last_movement_date: '2026-03-02',
        dead_stock_qty: 5,
        dead_stock_value: 500,
        is_dead_stock: true,
      },
      {
        item_code: 'CABLE-OLD',
        item_name: 'Cable Micro USB',
        warehouse: 'Norte - MT',
        stock_uom: 'Pza',
        qty: 3,
        total_value: 200,
        weighted_avg_age: 105,
        oldest_age_days: 105,
        last_movement_date: '2026-03-17',
        dead_stock_qty: 3,
        dead_stock_value: 200,
        is_dead_stock: true,
      },
    ],
    dead_stock_items: [
      {
        item_code: 'FUNDA-OLD',
        item_name: 'Funda Modelo Anterior',
        warehouse: 'Principal - MT',
        stock_uom: 'Pza',
        qty: 5,
        total_value: 500,
        weighted_avg_age: 120,
        oldest_age_days: 120,
        last_movement_date: '2026-03-02',
        dead_stock_qty: 5,
        dead_stock_value: 500,
        is_dead_stock: true,
      },
      {
        item_code: 'CABLE-OLD',
        item_name: 'Cable Micro USB',
        warehouse: 'Norte - MT',
        stock_uom: 'Pza',
        qty: 3,
        total_value: 200,
        weighted_avg_age: 105,
        oldest_age_days: 105,
        last_movement_date: '2026-03-17',
        dead_stock_qty: 3,
        dead_stock_value: 200,
        is_dead_stock: true,
      },
    ],
    ...extra,
  }
}

function sampleReceipts(extra = {}) {
  return {
    company: 'Mi Tienda',
    currency: 'USD',
    can_apply_landed_cost: true,
    expense_accounts: [
      { value: 'Fletes - MT', label: 'Fletes y acarreos', default: true },
      { value: 'Aduana - MT', label: 'Gastos de aduana', default: false },
    ],
    receipts: [
      {
        name: 'MAT-PRE-2026-0010',
        supplier: 'SUP-1',
        supplier_name: 'Importadora Pacífico',
        posting_date: '2026-06-25',
        grand_total: 1000,
        currency: 'USD',
        item_count: 2,
        items: [
          {
            receipt_document_item: 'PRI-1',
            purchase_receipt: 'MAT-PRE-2026-0010',
            item_code: 'AUD-1',
            item_name: 'Audífonos Bluetooth',
            qty: 10,
            rate: 40,
            amount: 400,
            warehouse: 'Principal - MT',
            stock_uom: 'Pza',
          },
          {
            receipt_document_item: 'PRI-2',
            purchase_receipt: 'MAT-PRE-2026-0010',
            item_code: 'CAR-1',
            item_name: 'Cargador 65W',
            qty: 30,
            rate: 20,
            amount: 600,
            warehouse: 'Principal - MT',
            stock_uom: 'Pza',
          },
        ],
      },
    ],
    ...extra,
  }
}

describe('previewLandedCost & buildDeadStockCsv', () => {
  it('conserves exact cents across equal and unequal lines', () => {
    const equalItems = [
      { item_code: 'A', item_name: 'A', qty: 10, rate: 10, amount: 100 },
      { item_code: 'B', item_name: 'B', qty: 10, rate: 10, amount: 100 },
      { item_code: 'C', item_name: 'C', qty: 10, rate: 10, amount: 100 },
    ]
    const res = previewLandedCost(
      equalItems,
      [{ description: 'Flete', amount: 100 }],
      'Amount',
    )
    expect(res.totalCharges).toBe(100)
    expect(res.items.map((i) => i.applicableCharges)).toEqual([
      33.34, 33.33, 33.33,
    ])
    const sum = res.items.reduce(
      (acc, i) => acc + Math.round(i.applicableCharges * 100),
      0,
    )
    expect(sum).toBe(10000)

    const unequal = [
      { item_code: 'S1', qty: 1, rate: 10, amount: 10 },
      { item_code: 'BIG', qty: 5, rate: 10, amount: 50 },
      { item_code: 'S2', qty: 1, rate: 10, amount: 10 },
    ]
    const res2 = previewLandedCost(
      unequal,
      [{ description: 'Seguro', amount: 1 }],
      'Amount',
    )
    expect(res2.items.map((i) => i.applicableCharges)).toEqual([
      0.14, 0.72, 0.14,
    ])
  })

  it('switches distribution between Amount and Qty accurately', () => {
    const items = sampleReceipts().receipts[0].items
    const byAmount = previewLandedCost(
      items,
      [
        { description: 'Flete', amount: 120 },
        { description: 'Aduana', amount: 80 },
      ],
      'Amount',
    )
    expect(byAmount.totalCharges).toBe(200)
    expect(byAmount.items[0].applicableCharges).toBe(80)
    expect(byAmount.items[0].newRate).toBe(48)
    expect(byAmount.items[1].applicableCharges).toBe(120)
    expect(byAmount.items[1].newRate).toBe(24)

    const byQty = previewLandedCost(
      items,
      [{ description: 'Flete', amount: 200 }],
      'Qty',
    )
    expect(byQty.items[0].applicableCharges).toBe(50)
    expect(byQty.items[0].newRate).toBe(45)
    expect(byQty.items[1].applicableCharges).toBe(150)
    expect(byQty.items[1].newRate).toBe(25)
  })

  it('returns null when items or positive charges are missing', () => {
    expect(previewLandedCost([], [{ amount: 50 }])).toBeNull()
    expect(
      previewLandedCost(
        [{ item_code: 'A', qty: 2, rate: 10 }],
        [{ amount: 0 }],
      ),
    ).toBeNull()
  })

  it('splits by pieces without inventing a cost the server left out', () => {
    const items = [
      { item_code: 'A', qty: 1 },
      { item_code: 'B', qty: 3 },
    ]
    const charges = [{ description: 'Flete', amount: 40 }]
    const byQty = previewLandedCost(items, charges, 'Qty')
    expect(byQty.items.map((i) => i.applicableCharges)).toEqual([10, 30])
    for (const key of ['originalRate', 'newRate', 'newAmount', 'increasePct'])
      expect(byQty.items.map((i) => i[key])).toEqual([null, null])
    expect(byQty.totalNewAmount).toBeNull()
    expect(previewLandedCost(items, charges, 'Amount')).toBeNull()
  })

  it('builds a BOM CSV and neutralizes formula prefixes', () => {
    const csv = buildDeadStockCsv([
      {
        item_name: '=HYPERLINK("bad"), Funda',
        item_code: 'F-1',
        warehouse: 'Principal - MT',
        dead_stock_qty: 4,
        oldest_age_days: 120,
        dead_stock_value: 400,
        last_movement_date: '2026-03-01',
      },
    ])
    expect(csv.startsWith('\uFEFFProducto,')).toBe(true)
    expect(csv).toContain('"\'=HYPERLINK(""bad""), Funda"')
  })
})

describe('InventarioValuacion page', () => {
  let root
  let app

  beforeEach(() => {
    state.call.mockReset()
    globalThis.window.sysdefaults = { currency: 'USD' }
    globalThis.window.country_code = 'US'
    root = document.createElement('div')
    document.body.appendChild(root)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  async function mountPage() {
    app = createApp({ render: () => h(InventarioValuacion) })
    app.mount(root)
    await flush()
  }

  it('renders aging KPIs, all four buckets, and dead-stock table', async () => {
    state.call.mockResolvedValueOnce(sampleAging())
    await mountPage()

    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.valuacion_landed_cost.antiguedad_inventario',
      { dead_stock_days: 90 },
    )
    expect(root.querySelectorAll('[data-kpi-tile]').length).toBe(4)
    expect(root.querySelectorAll('[data-bucket]').length).toBe(4)
    expect(root.textContent).toContain('Valor en inventario')
    expect(root.textContent).toContain('+90 días quieto')
    expect(root.textContent).toContain('Rotación lenta')
    expect(root.textContent).toContain('Funda Modelo Anterior')
    expect(root.textContent).toContain('Cable Micro USB')
  })

  it('filters dead-stock by warehouse and dead-stock days threshold', async () => {
    state.call
      .mockResolvedValueOnce(sampleAging())
      .mockResolvedValueOnce(
        sampleAging({
          warehouse: 'Norte - MT',
          dead_stock_items: [sampleAging().dead_stock_items[1]],
        }),
      )
      .mockResolvedValueOnce(
        sampleAging({
          warehouse: 'Norte - MT',
          dead_stock_days: 60,
          dead_stock_items: [sampleAging().dead_stock_items[1]],
        }),
      )

    await mountPage()

    const whSelect = root.querySelector('[data-warehouse-filter]')
    whSelect.value = 'Norte - MT'
    whSelect.dispatchEvent(new Event('change'))
    await flush()

    expect(state.call).toHaveBeenLastCalledWith(
      'doco.workspaces.valuacion_landed_cost.antiguedad_inventario',
      { dead_stock_days: 90, warehouse: 'Norte - MT' },
    )
    expect(root.textContent).toContain('Cable Micro USB')
    expect(root.textContent).not.toContain('Funda Modelo Anterior')

    const daysSelect = root.querySelector('[data-dead-days-filter]')
    daysSelect.value = '60'
    daysSelect.dispatchEvent(new Event('change'))
    await flush()

    expect(state.call).toHaveBeenLastCalledWith(
      'doco.workspaces.valuacion_landed_cost.antiguedad_inventario',
      { dead_stock_days: 60, warehouse: 'Norte - MT' },
    )
  })

  it('exports dead-stock rows as CSV on click', async () => {
    state.call.mockResolvedValueOnce(sampleAging())
    const createUrl = vi.fn(() => 'blob:mock-csv')
    const revokeUrl = vi.fn()
    const origCreate = URL.createObjectURL
    const origRevoke = URL.revokeObjectURL
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl

    try {
      await mountPage()
      const btn = root.querySelector('[data-export-csv]')
      btn.click()
      await flush()
      expect(createUrl).toHaveBeenCalledTimes(1)
      expect(revokeUrl).toHaveBeenCalledWith('blob:mock-csv')
    } finally {
      URL.createObjectURL = origCreate
      URL.revokeObjectURL = origRevoke
    }
  })

  it('previews landed cost math live and submits voucher idempotently', async () => {
    state.call
      .mockResolvedValueOnce(sampleAging())
      .mockResolvedValueOnce(sampleReceipts())
      .mockResolvedValueOnce({
        voucher: 'MAT-LCV-2026-0009',
        company: 'Mi Tienda',
        currency: 'USD',
        distribute_by: 'Qty',
        total_charges: 200,
        items: [
          { item_code: 'AUD-1', applicable_charges: 50, new_rate: 45 },
          { item_code: 'CAR-1', applicable_charges: 150, new_rate: 25 },
        ],
      })
      .mockResolvedValueOnce(sampleAging({ total_value: 2200 }))

    await mountPage()

    // Switch to landed cost tab.
    root.querySelector('[data-segment="gastos"]').click()
    await flush()

    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.valuacion_landed_cost.recibos_para_gastos_importacion',
      { limit: 30 },
    )

    // Select purchase receipt.
    const checkbox = root.querySelector(
      '[data-receipt-option="MAT-PRE-2026-0010"] input',
    )
    checkbox.checked = true
    checkbox.dispatchEvent(new Event('change'))
    await flush()

    // Enter freight charge.
    const amountInput = root.querySelector('[data-charge-amount="0"]')
    amountInput.value = '200'
    amountInput.dispatchEvent(new Event('input'))
    await flush()

    expect(root.querySelector('[data-lcv-preview]')).not.toBeNull()
    expect(root.querySelectorAll('[data-preview-row]').length).toBe(2)
    // By Amount: AUD-1 gets $80 ($48/unit), CAR-1 gets $120 ($24/unit).
    expect(root.querySelector('[data-lcv-preview]').textContent).toContain(
      '$48.00',
    )
    expect(root.querySelector('[data-lcv-preview]').textContent).toContain(
      '$24.00',
    )

    // Switch distribution mode to Qty: AUD-1 gets $50 ($45/unit), CAR-1 gets $150 ($25/unit).
    root.querySelector('[data-segment="Qty"]').click()
    await flush()
    expect(root.querySelector('[data-lcv-preview]').textContent).toContain(
      '$45.00',
    )
    expect(root.querySelector('[data-lcv-preview]').textContent).toContain(
      '$25.00',
    )

    // Submit 1-tap landed cost voucher.
    root.querySelector('[data-submit-lcv]').click()
    await flush()

    const submitCall = state.call.mock.calls.find(
      ([method]) =>
        method ===
        'doco.workspaces.valuacion_landed_cost.aplicar_gastos_adicionales',
    )
    expect(submitCall).toBeTruthy()
    expect(submitCall[1].company).toBe('Mi Tienda')
    expect(JSON.parse(submitCall[1].purchase_receipts)).toEqual([
      'MAT-PRE-2026-0010',
    ])
    expect(JSON.parse(submitCall[1].charges)).toEqual([
      {
        description: 'Flete',
        amount: 200,
        expense_account: 'Fletes - MT',
      },
    ])
    expect(submitCall[1].distribute_by).toBe('Qty')
    expect(submitCall[1].request_id).toMatch(/^lcv-/)

    expect(root.querySelector('[data-lcv-success]').textContent).toContain(
      'MAT-LCV-2026-0009',
    )
  })

  it('disables submission and explains when user lacks landed cost permission', async () => {
    state.call
      .mockResolvedValueOnce(sampleAging({ can_apply_landed_cost: false }))
      .mockResolvedValueOnce(sampleReceipts({ can_apply_landed_cost: false }))

    await mountPage()
    root.querySelector('[data-segment="gastos"]').click()
    await flush()

    expect(root.querySelector('[data-lcv-readonly]')).not.toBeNull()

    const checkbox = root.querySelector(
      '[data-receipt-option="MAT-PRE-2026-0010"] input',
    )
    checkbox.checked = true
    checkbox.dispatchEvent(new Event('change'))
    const amountInput = root.querySelector('[data-charge-amount="0"]')
    amountInput.value = '100'
    amountInput.dispatchEvent(new Event('input'))
    await flush()

    expect(root.querySelector('[data-submit-lcv]').disabled).toBe(true)
  })

  it('shows a dash, never zero, for the value the server keeps from this person', async () => {
    const cost = [
      'total_value',
      'value',
      'pct',
      'dead_stock_value',
      'dead_stock_pct',
      'slow_moving_value',
      'slow_moving_pct',
    ]
    state.call.mockResolvedValueOnce(
      JSON.parse(
        JSON.stringify(sampleAging(), (key, value) =>
          cost.includes(key) && typeof value === 'number' ? undefined : value,
        ),
      ),
    )
    await mountPage()

    const tile = root.querySelector('[data-kpi-tile="Valor en inventario"]')
    expect(tile.querySelector('strong').textContent).toBe('—')
    expect(root.textContent).not.toContain('$')
    expect(root.textContent).not.toMatch(/(^|[^\d.])0%/)
    expect(root.textContent).toContain('Funda Modelo Anterior')
  })

  it('shows a clean error alert if aging endpoint fails', async () => {
    state.call.mockRejectedValueOnce({
      messages: [
        'Pide al encargado permiso para consultar el valor del inventario.',
      ],
    })
    await mountPage()
    expect(root.querySelector('[data-aging-error]').textContent).toContain(
      'Pide al encargado permiso',
    )
  })
})
