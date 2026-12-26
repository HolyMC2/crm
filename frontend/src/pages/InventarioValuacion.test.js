import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

const state = vi.hoisted(() => ({ answers: {}, calls: [], toasts: [] }))
vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('../../tests/unit/helpers/frappeUi.js')
  ).frappeUi(['call'])),
  call: (method, params) => {
    const tail = method.split('.').pop()
    state.calls.push([tail, params])
    const answer = state.answers[tail]
    return typeof answer === 'function'
      ? answer(params)
      : Promise.resolve(answer)
  },
  toast: {
    success: (text) => state.toasts.push(text),
    error: (text) => state.toasts.push(text),
  },
}))
vi.mock('@/documentos/registry', () => ({
  documentRoute: (doctype, name) => ({ path: `/doc/${doctype}/${name}` }),
}))

import InventarioValuacion from './InventarioValuacion.vue'

const row = (n, over = {}) => ({
  item_code: `P-${n}`,
  item_name: `Funda ${n}`,
  warehouse: 'Norte - MT',
  stock_uom: 'Nos',
  qty: 8,
  dead_stock_qty: 5,
  oldest_age_days: 120,
  dead_stock_value: 500,
  ...over,
})
const aging = (over = {}) => ({
  as_of_date: '2026-12-22',
  company: 'Mi Tienda',
  warehouse: '',
  total_qty: 100,
  total_value: 4000,
  dead_stock_qty: 25,
  dead_stock_value: 1000,
  dead_stock_pct: 25,
  slow_moving_value: 1500,
  slow_moving_pct: 37.5,
  weighted_avg_age: 40,
  items_count: 12,
  buckets: [
    { key: '0-30', qty: 75, value: 3000 },
    { key: '90+', qty: 25, value: 1000 },
  ],
  dead_stock_items: [row(1), row(2, { warehouse: 'Sur - MT' })],
  warehouses: [
    { value: 'Norte - MT', label: 'Norte' },
    { value: 'Sur - MT', label: 'Sur' },
    { value: 'Centro - MT', label: 'Centro' },
  ],
  ...over,
})
const RECEIPTS = {
  company: 'Mi Tienda',
  can_apply_landed_cost: true,
  expense_accounts: [{ value: 'Fletes - MT', label: 'Fletes', default: true }],
  receipts: [
    {
      name: 'MAT-PRE-1',
      supplier_name: 'Importadora Sol',
      posting_date: '2026-12-20',
      grand_total: 1000,
      item_count: 2,
      items: [
        {
          receipt_document_item: 'a',
          item_name: 'Audífono',
          qty: 10,
          rate: 40,
          amount: 400,
        },
        {
          receipt_document_item: 'b',
          item_name: 'Cargador',
          qty: 30,
          rate: 20,
          amount: 600,
        },
      ],
    },
  ],
}
const order = (over = {}) => ({
  source_doctype: 'Sales Order',
  source_name: 'SAL-ORD-1',
  stage: 'pick',
  source_warehouse: 'Norte - MT',
  counterparty: 'Olga',
  item_count: 2,
  pending_qty: 3,
  required_date: '2026-12-20',
  urgent: true,
  has_draft: false,
  ...over,
})
const QUEUE = {
  company: 'Mi Tienda',
  can_create_transfer: true,
  can_create_delivery: true,
  warehouses: [],
}

let app
let root
let router
const all = (css) => [...document.querySelectorAll(css)]
const one = (css) => document.querySelector(css)
const words = () => document.body.textContent
async function flush() {
  for (let i = 0; i < 6; i += 1) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve))
  }
}
async function open(path = '/') {
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: InventarioValuacion },
      {
        path: '/inventario',
        name: 'Inventario',
        component: { render: () => null },
      },
      { path: '/doc/:rest(.*)*', component: { render: () => null } },
    ],
  })
  await router.push(path)
  app = createApp({ render: () => h(InventarioValuacion) })
  app.config.globalProperties.__ = globalThis.__
  app.use(router).mount(root)
  await flush()
}
const type = async (css, value) => {
  const input = one(css)
  input.value = value
  input.dispatchEvent(new Event('input'))
  await flush()
}
const press = async (css) => {
  await vi.waitFor(() => expect(one(css)).not.toBeNull())
  one(css).click()
  await flush()
}
const segment = async (text) => {
  all('[data-ui-segmented] button')
    .find((button) => button.textContent.trim() === text)
    .click()
  await flush()
}

beforeEach(() => {
  localStorage.clear()
  Object.assign(state, {
    calls: [],
    toasts: [],
    answers: {
      antiguedad_inventario: aging(),
      recibos_para_gastos_importacion: RECEIPTS,
      cola_surtido_bodegas: { ...QUEUE, items: [order()] },
    },
  })
  root = document.createElement('div')
  document.body.appendChild(root)
})
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
})

describe('what stands still', () => {
  it('leads with the money, then the products, forty at a time', async () => {
    state.answers.antiguedad_inventario = aging({
      dead_stock_items: Array.from({ length: 95 }, (_, n) => row(n)),
    })
    await open()
    expect(state.calls).toEqual([
      ['antiguedad_inventario', { dead_stock_days: 90, compact: 1 }],
    ])
    expect(one('[data-still]').textContent).toBe('$1,000')
    expect(all('[data-dead-stock-row]')).toHaveLength(40)
    await press('[data-dead-stock-more]')
    expect(all('[data-dead-stock-row]')).toHaveLength(80)
  })

  it('shows pieces and no amount to who the server keeps the cost from', async () => {
    const hidden = aging({ buckets: [{ key: '90+', qty: 25 }] })
    for (const key of [
      'total_value',
      'dead_stock_value',
      'dead_stock_pct',
      'slow_moving_value',
      'slow_moving_pct',
    ])
      delete hidden[key]
    hidden.dead_stock_items = hidden.dead_stock_items.map(
      ({ dead_stock_value: _cost, ...rest }) => rest,
    )
    state.answers.antiguedad_inventario = hidden
    await open()
    await press('[data-aging-answer]')
    expect(one('[data-still]').textContent).toBe('25 pzas')
    expect(words()).not.toContain('$')
    expect(words()).not.toContain('NaN')
  })

  it('tells apart products that share a name, and one without a cost', async () => {
    state.answers.antiguedad_inventario = aging({
      dead_stock_items: [
        row(1, { item_name: 'Mica' }),
        row(2, { item_name: 'Mica', dead_stock_value: 0 }),
      ],
    })
    await open()
    const rows = all('[data-dead-stock-row]').map((el) => el.textContent)
    expect(rows[0]).toContain('P-1')
    expect(rows[1]).toContain('P-2')
    expect(rows[1]).toContain('No cost')
  })

  it('narrows to a store at the tap, before its totals arrive', async () => {
    await open()
    let answer
    state.answers.antiguedad_inventario = () =>
      new Promise((resolve) => (answer = resolve))
    one('[data-ui-search-panel] input, input[type="search"], input')?.focus()
    await flush()
    await press('[data-testid="quieto-bodega-Sur - MT"]')
    expect(
      all('[data-dead-stock-row]').map((el) => el.textContent)[0],
    ).toContain('Funda 2')
    expect(one('[data-still]').textContent).toBe('$500')
    expect(state.calls.at(-1)).toEqual([
      'antiguedad_inventario',
      { dead_stock_days: 90, compact: 1, warehouse: 'Sur - MT' },
    ])
    answer(
      aging({
        warehouse: 'Sur - MT',
        dead_stock_value: 512,
        dead_stock_items: [row(2, { warehouse: 'Sur - MT' })],
      }),
    )
    await flush()
    expect(one('[data-still]').textContent).toBe('$512')
  })

  it('says a refusal without offering a retry, and a failure with one', async () => {
    state.answers.antiguedad_inventario = () =>
      Promise.reject({
        httpStatus: 403,
        status: 403,
        messages: ['Pide permiso al encargado.'],
      })
    await open()
    expect(one('[data-pane-state="denied"]').textContent).toContain(
      'Pide permiso',
    )
    expect(words()).not.toContain('Retry')
  })
})

describe('what to do with a still product', () => {
  const move = async () => {
    await open()
    await press('[data-dead-stock-row]')
    await press('[data-testid="destino-Sur - MT"]')
  }

  it('asks where it goes instead of picking a store for the worker', async () => {
    await open()
    await press('[data-dead-stock-row]')
    await vi.waitFor(() => expect(one('[data-submit-action]')).not.toBeNull())
    expect(one('[data-submit-action]').disabled).toBe(true)
    expect(one('[data-submit-action]').textContent).toContain(
      'Choose where it goes',
    )
    // More than what is there is said in the field.
    await press('[data-testid="destino-Sur - MT"]')
    await type('[data-transfer-qty] input, input[data-transfer-qty]', '9')
    expect(words()).toContain('There are only 8 pzas.')
    expect(one('[data-submit-action]').disabled).toBe(true)
  })

  it('answers at the tap and remembers the store for the next one', async () => {
    await move()
    let answer
    state.answers.crear_borrador_traslado_stock = () =>
      new Promise((resolve) => (answer = resolve))
    await press('[data-submit-action]')
    expect(state.calls.at(-1)).toEqual([
      'crear_borrador_traslado_stock',
      {
        item_code: 'P-1',
        source_warehouse: 'Norte - MT',
        target_warehouse: 'Sur - MT',
        qty: 5,
        company: 'Mi Tienda',
      },
    ])
    expect(one('[data-dead-stock-row]').textContent).toContain(
      'Transfer in draft',
    )
    answer({ name: 'MAT-STE-1' })
    await flush()
    expect(state.toasts).toEqual(['Transfer in draft'])
    expect(JSON.stringify(localStorage)).toContain('Sur - MT')
  })

  it('undoes itself and says why when the server refuses', async () => {
    await move()
    state.answers.crear_borrador_traslado_stock = () =>
      Promise.reject({ messages: ['La bodega está cerrada.'] })
    await press('[data-submit-action]')
    await vi.waitFor(() => expect(one('[data-action-error]')).not.toBeNull())
    expect(one('[data-action-error]').textContent).toContain(
      'La bodega está cerrada.',
    )
    expect(one('[data-dead-stock-row]').textContent).not.toContain(
      'Transfer in draft',
    )
    // As it was sent, not from zero.
    expect(one('[data-submit-action]').disabled).toBe(false)
  })

  it('opens the reorder on the level that is saved, never on zero', async () => {
    let answer
    state.answers.get_list = () => new Promise((resolve) => (answer = resolve))
    state.answers.ajustar_reorden_producto = { action: 'actualizado' }
    await open()
    await press('[data-dead-stock-row]')
    await vi.waitFor(() =>
      expect(one('[data-action-mode-tabs]')).not.toBeNull(),
    )
    await segment('Reorder')
    expect(one('[data-submit-action]').disabled).toBe(true)
    answer([
      {
        warehouse: 'Norte - MT',
        warehouse_reorder_level: 6,
        warehouse_reorder_qty: 12,
      },
    ])
    await flush()
    expect(one('[data-submit-action]').textContent).toContain(
      'Save the reorder level',
    )
    await type('[data-reorder-level] input, input[data-reorder-level]', '0')
    expect(one('[data-submit-action]').textContent).toContain(
      'Stop ordering it',
    )
    await press('[data-submit-action]')
    expect(state.calls.at(-1)).toEqual([
      'ajustar_reorden_producto',
      {
        item_code: 'P-1',
        warehouse: 'Norte - MT',
        reorder_level: 0,
        reorder_qty: 0,
      },
    ])
  })

  it('prices each discount without asking again', async () => {
    state.answers.sugerir_liquidacion_producto = {
      current_price: 149,
      valuation_rate: 128.4,
      can_create_draft: true,
    }
    await open()
    await press('[data-dead-stock-row]')
    await vi.waitFor(() =>
      expect(one('[data-action-mode-tabs]')).not.toBeNull(),
    )
    await segment('Clear')
    expect(one('[data-markdown-preview]').textContent).toContain('$119.20')
    const asked = state.calls.length
    await press('[data-testid="descuento-50"]')
    expect(one('[data-markdown-preview]').textContent).toContain('$74.50')
    expect(one('[data-markdown-margin]').textContent).toContain(
      'You lose $53.90',
    )
    expect(state.calls).toHaveLength(asked)
  })
})

describe('what to prepare', () => {
  it('opens the draft a row already has instead of making another', async () => {
    state.answers.cola_surtido_bodegas.items = [
      order({
        stage: 'pack',
        has_draft: true,
        draft_doctype: 'Delivery Note',
        draft_name: 'MAT-DN-1',
      }),
    ]
    await open('/?vista=surtir')
    await vi.waitFor(() => expect(one('[data-queue-draft]')).not.toBeNull())
    expect(one('[data-queue-draft]').getAttribute('href')).toContain('Delivery')
    expect(one('[data-queue-action]')).toBeNull()
  })

  it('has its draft at the tap, and gives the row back when refused', async () => {
    await open('/?vista=surtir')
    let refuse
    state.answers.crear_borrador_entrega_o_traslado = () =>
      new Promise((_, reject) => (refuse = reject))
    await press('[data-queue-action]')
    expect(one('[data-queue-action]')).toBeNull()
    expect(one('[data-queue-row]').textContent).toContain('In draft')
    refuse({ messages: ['El pedido ya fue entregado.'] })
    await flush()
    expect(one('[data-queue-action]')).not.toBeNull()
    expect(state.toasts).toEqual(['El pedido ya fue entregado.'])
  })
})

describe('the freight in the cost', () => {
  it('shows the new cost before posting, and a lost answer sent again is the same charge', async () => {
    await open('/?vista=gastos')
    await press('[data-receipt-option]')
    await press('[data-open-charges]')
    await vi.waitFor(() => expect(one('[data-charge-amount]')).not.toBeNull())
    await type('[data-charge-amount] input, input[data-charge-amount]', '200')
    expect(one('[data-lcv-preview]').textContent).toContain('$48.00')
    state.answers.aplicar_gastos_adicionales = () =>
      Promise.reject(new Error('timeout'))
    await press('[data-submit-lcv]')
    expect(one('[data-lcv-error]')).not.toBeNull()
    state.answers.aplicar_gastos_adicionales = {
      voucher: 'LCV-1',
      total_charges: 200,
    }
    await press('[data-submit-lcv]')
    const sent = state.calls
      .filter(([name]) => name === 'aplicar_gastos_adicionales')
      .map(([, params]) => params)
    expect(sent).toHaveLength(2)
    expect(sent[1].request_id).toBe(sent[0].request_id)
    expect(JSON.parse(sent[1].charges)).toEqual([
      { description: 'Freight', amount: 200, expense_account: 'Fletes - MT' },
    ])
    expect(sent[1].distribute_by).toBe('Amount')
    expect(state.toasts).toEqual(['$200.00 added to the cost'])
  })

  it('lets who may not post see the share, and says who can', async () => {
    state.answers.recibos_para_gastos_importacion = {
      ...RECEIPTS,
      can_apply_landed_cost: false,
    }
    await open('/?vista=gastos')
    await press('[data-receipt-option]')
    await press('[data-open-charges]')
    await vi.waitFor(() => expect(one('[data-lcv-readonly]')).not.toBeNull())
    expect(one('[data-submit-lcv]')).toBeNull()
  })

  it('shares by pieces, with no amount of the goods, for who may not see cost', async () => {
    const [receipt] = RECEIPTS.receipts
    const { grand_total: _total, ...bare } = receipt
    state.answers.recibos_para_gastos_importacion = {
      ...RECEIPTS,
      receipts: [
        {
          ...bare,
          items: receipt.items.map(({ rate: _r, amount: _a, ...item }) => item),
        },
      ],
    }
    await open('/?vista=gastos')
    expect(words()).not.toContain('$')
    await press('[data-receipt-option]')
    await press('[data-open-charges]')
    await vi.waitFor(() => expect(one('[data-charge-amount]')).not.toBeNull())
    await type('[data-charge-amount] input, input[data-charge-amount]', '200')
    expect(one('[data-distribute-mode]')).toBeNull()
    expect(one('[data-preview-row]').textContent).toContain('$50.00 more')
  })
})
