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
import ComprasComparar from './ComprasComparar.vue'

const bid = (quotation, name, price, over = {}) => ({
  quotation,
  supplier_name: name,
  qty: 10,
  stock_qty: 10,
  uom: 'Nos',
  conversion_factor: 1,
  rate: price,
  landed_unit_rate: price,
  base_unit_rate: price,
  is_lowest_price: false,
  expired: false,
  lead_time_days: 2,
  ...over,
})
const QUOTES = {
  capabilities: { create_po: true },
  groups: [
    {
      group_key: 'R1::MICA',
      request_for_quotation: 'RFQ-1',
      item_code: 'MICA',
      item_name: 'Mica',
      stock_uom: 'Nos',
      lowest_unit_rate: 90,
      savings_amount: 180,
      bids: [
        bid('Q-SOL', 'Sol', 90, { is_lowest_price: true }),
        bid('Q-KAI', 'Kaiyuan', 6, {
          currency: 'USD',
          base_unit_rate: 108,
          lead_time_days: null,
        }),
      ],
    },
    {
      group_key: 'R1::FLEX',
      request_for_quotation: 'RFQ-1',
      item_code: 'FLEX',
      item_name: 'Flex',
      stock_uom: 'Nos',
      lowest_unit_rate: 0,
      savings_amount: 0,
      bids: [bid('Q-SOL', 'Sol', 0)],
    },
  ],
  quotations: [
    {
      quotation: 'Q-SOL',
      supplier_name: 'Sol',
      landed_total: 900,
      base_total: 900,
      items_quoted: 2,
      items_asked: 2,
      items_unpriced: 1,
      lowest_price_wins: 1,
    },
    {
      quotation: 'Q-KAI',
      supplier_name: 'Kaiyuan',
      currency: 'USD',
      landed_total: 60,
      base_total: 1080,
      items_quoted: 1,
      items_asked: 2,
      items_unpriced: 0,
      lowest_price_wins: 0,
    },
  ],
}
const MATCH = {
  rows: [
    {
      purchase_order: 'PO-2025-00006',
      route: '/doc/po',
      supplier_name: 'Sol',
      status: 'diferencia_cantidad',
      ordered_qty: 34,
      received_qty: 29,
      billed_qty: 34,
      ordered_amount: 340,
      received_amount: 290,
      billed_amount: 300,
      amount_variance: -40,
      lines: [
        {
          item_code: 'A',
          item_name: 'Mica',
          status: 'coincide',
          ordered_qty: 4,
          received_qty: 4,
          billed_qty: 4,
        },
        {
          item_code: 'B',
          item_name: 'Funda',
          status: 'diferencia_cantidad',
          ordered_qty: 30,
          received_qty: 25,
          billed_qty: 30,
        },
      ],
    },
    {
      purchase_order: 'PO-2025-00007',
      route: '/doc/po',
      supplier_name: 'Luna',
      status: 'coincide',
      ordered_qty: 5,
      received_qty: 5,
      billed_qty: 5,
      ordered_amount: 50,
      amount_variance: 0,
      lines: [],
    },
  ],
}
const SCORES = {
  suppliers: [
    {
      supplier: 'SOL',
      supplier_name: 'Sol',
      grade: 'A',
      score: 97.6,
      on_time_pct: 100,
      on_time_deliveries: 4,
      deliveries_count: 4,
      price_variance_pct: 0,
      quality_pass_pct: null,
      order_count: 4,
      total_spend: 900,
    },
    {
      supplier: 'NEW',
      supplier_name: 'Nuevo',
      grade: 'D',
      score: 0,
      on_time_pct: null,
      price_variance_pct: null,
      quality_pass_pct: null,
      order_count: 1,
      total_spend: 50,
    },
  ],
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
      { path: '/', component: { render: () => null } },
      { path: '/up', name: 'Compras', component: { render: () => null } },
      { path: '/doc/:rest(.*)*', component: { render: () => null } },
    ],
  })
  await router.push(path)
  app = createApp({ render: () => h(ComprasComparar) })
  app.config.globalProperties.__ = globalThis.__
  app.use(router).mount(root)
  await flush()
}
const press = async (css) => {
  await vi.waitFor(() => expect(one(css)).not.toBeNull())
  one(css).click()
  await flush()
}

beforeEach(() => {
  Object.assign(state, {
    calls: [],
    toasts: [],
    answers: {
      listar_comparativo_cotizaciones: QUOTES,
      verificar_tres_vias: MATCH,
      evaluacion_proveedores: SCORES,
      contratos_marco_proveedores: { contracts: [] },
    },
  })
  root = document.createElement('div')
  document.body.appendChild(root)
})
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
})

const group = (key) => one(`[data-group-key="${key}"]`).textContent

describe('comparing quotes', () => {
  it('says how much of the request each supplier covers, and what came without a price', async () => {
    await open()
    const [sol, kai] = all('[data-quote]').map((el) => el.textContent)
    expect(sol).toContain('1 without a price')
    expect(sol).toContain('cheapest in 1')
    expect(kai).toContain('only 1 of 2 products')
    expect(kai).toContain('USD')
    expect(state.calls).toHaveLength(1)
  })

  it('reads every price in the shop currency, the supplier own under it, and never $0', async () => {
    await open()
    expect(group('R1::MICA')).toContain('$108.00')
    expect(group('R1::MICA')).toContain('+20 %')
    expect(group('R1::MICA')).toContain('did not say when')
    expect(group('R1::FLEX')).toContain('No price')
    expect(group('R1::FLEX')).not.toContain('$0')
  })

  it('makes the order in draft from the whole quote at the tap, and undoes it when refused', async () => {
    await open()
    await press('[data-quote="Q-SOL"]')
    await vi.waitFor(() => expect(one('[data-create-draft-po]')).not.toBeNull())
    expect(one('[data-create-draft-po]').textContent).toContain('these 2')
    let refuse
    state.answers.crear_borrador_orden_desde_cotizacion = () =>
      new Promise((_, reject) => (refuse = reject))
    await press('[data-create-draft-po]')
    expect(one('[data-quote="Q-SOL"]').textContent).toContain('Order in draft')
    refuse({ messages: ['La cotización ya se usó.'] })
    await vi.waitFor(() => expect(one('[data-draft-po-error]')).not.toBeNull())
    expect(one('[data-draft-po-error]').textContent).toContain('ya se usó')
    expect(one('[data-quote="Q-SOL"]').textContent).not.toContain(
      'Order in draft',
    )
  })

  it('says why an expired quote cannot be ordered instead of a dead button', async () => {
    state.answers.listar_comparativo_cotizaciones = {
      ...QUOTES,
      quotations: [{ ...QUOTES.quotations[0], expired: true }],
    }
    await open()
    await press('[data-quote="Q-SOL"]')
    await vi.waitFor(() => expect(one('[data-why-not]')).not.toBeNull())
    expect(one('[data-create-draft-po]')).toBeNull()
  })

  it('shows no amount to who the server keeps the prices from', async () => {
    const drop = (value) =>
      JSON.parse(
        JSON.stringify(value, (key, inner) =>
          /rate|total|savings/u.test(key) ? undefined : inner,
        ),
      )
    state.answers.listar_comparativo_cotizaciones = drop(QUOTES)
    await open()
    expect(words()).not.toMatch(/\$|NaN|USD/u)
    expect(group('R1::MICA')).toContain('The cheapest')
  })
})

describe('the match', () => {
  it('says what is off, and finds an old order the list does not carry', async () => {
    await open('/?vista=cotejo')
    await vi.waitFor(() => expect(all('[data-match-po]')).toHaveLength(2))
    expect(one('[data-match-po]').textContent).toContain('-$40.00')
    await press('[data-chip="diferencia_cantidad"]')
    expect(all('[data-match-po]')).toHaveLength(1)
    await press('[data-match-po]')
    await vi.waitFor(() => expect(one('[data-match-amounts]')).not.toBeNull())
    expect(one('[data-match-amounts]').textContent).toContain('$290.00')
    // The line that is off leads.
    expect(one('[data-match-lines] li').textContent).toContain('Funda')
  })
})

describe('the suppliers', () => {
  it('does not call the worst who nobody measured, and leaves out agreements there are not', async () => {
    await open('/?vista=proveedores')
    await vi.waitFor(() => expect(all('[data-supplier-row]')).toHaveLength(2))
    expect(one('[data-supplier-row="NEW"]').textContent).toContain(
      'Nothing to go by',
    )
    expect(one('[data-chip="D"]')).toBeNull()
    expect(one('[data-supplier-row="SOL"]').textContent).toContain('A 98')
    expect(one('[data-blanket-list]')).toBeNull()
  })
})
