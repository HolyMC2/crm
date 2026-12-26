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
vi.mock('@/components/Controls/Link.vue', () => ({
  default: { props: ['modelValue', 'doctype'], render: () => null },
}))

import ManufacturaPiso from './ManufacturaPiso.vue'

const order = (n, over = {}) => ({
  name: `MFG-WO-2026-0000${n}`,
  item_name: `Kit ${n}`,
  status: 'Not Started',
  stock_uom: 'Nos',
  bom_no: `BOM-${n}`,
  qty: 10,
  produced_qty: 0,
  remaining_qty: 10,
  progress_pct: 0,
  shortfalls: [],
  ...over,
})
const NEED = {
  item_code: 'PAÑO',
  item_name: 'Paño',
  warehouse: 'Norte - MT',
  stock_uom: 'Nos',
  required_qty: 100,
  available_qty: 40,
  shortfall_qty: 60,
  estimated_cost: 300,
  work_order_count: 2,
}
const BOARD = {
  company: 'Mi Tienda',
  as_of_date: '2026-12-22',
  can_record_progress: true,
  can_request_materials: true,
  kpis: { produced_today: 26, avg_progress_pct: 30 },
  work_orders: [
    order(1, { shortfalls: [NEED] }),
    order(2, {
      status: 'In Process',
      produced_qty: 4,
      remaining_qty: 6,
      progress_pct: 40,
    }),
  ],
  shortfalls: [NEED],
}
const LOT = {
  uom: 'Nos',
  target_qty: 10,
  max_buildable_qty: 4,
  can_build_full_qty: false,
  limiting_item_name: 'Tela',
  unit_cost: 38.4,
  total_production_cost: 384,
  estimated_purchase_cost: 468,
  materials: [
    {
      item_code: 'HILO',
      item_name: 'Hilo',
      qty_required: 1,
      available_qty: 9,
      shortage_qty: 0,
    },
    {
      item_code: 'TELA',
      item_name: 'Tela',
      qty_required: 6,
      available_qty: 2,
      shortage_qty: 4,
    },
  ],
  shortages: [
    { item_code: 'TELA', shortage_qty: 4, uom: 'Meter', unit_cost: 80 },
  ],
  explosion: {
    nodes: [
      {
        id: '1',
        parent_id: '',
        level: 1,
        item_code: 'EST',
        item_name: 'Estuche',
        qty_required: 10,
      },
      {
        id: '1.1',
        parent_id: '1',
        level: 2,
        item_code: 'TELA',
        item_name: 'Tela',
        qty_required: 6,
      },
    ],
  },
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
      { path: '/up', name: 'Inventario', component: { render: () => null } },
      { path: '/doc/:rest(.*)*', component: { render: () => null } },
    ],
  })
  await router.push(path)
  app = createApp({ render: () => h(ManufacturaPiso) })
  app.config.globalProperties.__ = globalThis.__
  app.use(router).mount(root)
  await flush()
}
const press = async (css) => {
  await vi.waitFor(() => expect(one(css)).not.toBeNull())
  one(css).click()
  await flush()
}
const type = async (css, value) => {
  const input = one(css)
  input.value = value
  input.dispatchEvent(new Event('input'))
  await flush()
}

beforeEach(() => {
  Object.assign(state, {
    calls: [],
    toasts: [],
    answers: {
      tablero_produccion: structuredClone(BOARD),
      listar_boms_activas: { boms: [{ name: 'BOM-9', item_name: 'Kit 9' }] },
      simular_faltantes_mrp: LOT,
      rendimiento_ordenes_produccion: { kpis: {}, orders: [] },
    },
  })
  root = document.createElement('div')
  document.body.appendChild(root)
})
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
})

const rows = () => all('[data-work-order]').map((el) => el.textContent)

describe('what to make', () => {
  it('leads with the order that is started and has its material', async () => {
    await open()
    expect(all('[data-work-order]').map((el) => el.dataset.workOrder)).toEqual([
      'MFG-WO-2026-00002',
      'MFG-WO-2026-00001',
    ])
    expect(rows()[1]).toContain('Missing material')
  })

  it('counts the pieces with a tap, moves the order at once and says each one cost', async () => {
    await open()
    await press('[data-work-order]')
    await press('[data-quick-plus-one]')
    let answer
    state.answers.registrar_avance_produccion = () =>
      new Promise((resolve) => (answer = resolve))
    await press('[data-submit-progress]')
    expect(state.calls.at(-1)[1]).toMatchObject({
      work_order: 'MFG-WO-2026-00002',
      produced_qty: 2,
      scrap_qty: 0,
    })
    expect(rows()[0]).toContain('6 / 10 pzas')
    answer({ submitted: true, cost: { unit_cost: 38.4 } })
    await flush()
    expect(state.toasts).toEqual(['Recorded: 2 pzas, at $38.40 each'])
  })

  it('never records more than what is left', async () => {
    await open()
    await press('[data-work-order]')
    await press('[data-quick-complete]')
    expect(one('[data-submit-progress]').textContent).toContain('6 pzas')
    expect(one('[data-quick-plus-one]').disabled).toBe(true)
    await type('[data-input-produced] input, input[data-input-produced]', '7')
    expect(words()).toContain('There are only 6 pzas left to make.')
    expect(one('[data-submit-progress]').disabled).toBe(true)
  })

  it('puts the order back when refused, and a lost answer sent again is the same run', async () => {
    await open()
    await press('[data-work-order]')
    state.answers.registrar_avance_produccion = () =>
      Promise.reject({ messages: ['No hay tela en la bodega.'] })
    await press('[data-submit-progress]')
    await vi.waitFor(() => expect(one('[data-progress-error]')).not.toBeNull())
    expect(one('[data-progress-error]').textContent).toContain('No hay tela')
    expect(rows()[0]).toContain('4 / 10 pzas')
    await press('[data-submit-progress]')
    const sent = state.calls.filter(
      ([name]) => name === 'registrar_avance_produccion',
    )
    expect(sent).toHaveLength(2)
    expect(sent[1][1].request_id).toBe(sent[0][1].request_id)
  })

  it('does not count pieces that only stayed in draft', async () => {
    state.answers.registrar_avance_produccion = { submitted: false }
    await open()
    await press('[data-work-order]')
    await press('[data-submit-progress]')
    expect(rows()[0]).toContain('4 / 10 pzas')
    expect(state.toasts).toEqual(['1 pza saved as a draft for review'])
  })

  it('opens the finished ones only when asked', async () => {
    await open()
    state.answers.tablero_produccion = {
      ...BOARD,
      work_orders: [
        order(7, {
          status: 'Completed',
          produced_qty: 10,
          remaining_qty: 0,
          progress_pct: 100,
        }),
      ],
    }
    await press('[data-chip="done"]')
    expect(state.calls.at(-1)).toEqual([
      'tablero_produccion',
      { status: 'Completed' },
    ])
    expect(rows()).toHaveLength(1)
    await press('[data-work-order]')
    await vi.waitFor(() => expect(words()).toContain('See the order'))
    expect(one('[data-submit-progress]')).toBeNull()
  })
})

describe('what is missing', () => {
  it('asks for all of it at the tap, and gives the button back when refused', async () => {
    await open('/?vista=falta')
    let refuse
    state.answers.solicitar_faltantes_borrador = () =>
      new Promise((_, reject) => (refuse = reject))
    await press('[data-create-purchase-request]')
    expect(state.calls.at(-1)[1].items).toEqual([
      { item_code: 'PAÑO', qty: 60, warehouse: 'Norte - MT', stock_uom: 'Nos' },
    ])
    expect(one('[data-draft-request]').textContent).toContain('in draft')
    expect(one('[data-create-purchase-request]')).toBeNull()
    refuse({ messages: ['Falta el proveedor.'] })
    await flush()
    expect(one('[data-create-purchase-request]')).not.toBeNull()
    expect(state.toasts).toEqual(['Falta el proveedor.'])
  })

  it('shows no amount to who the server keeps the cost from', async () => {
    const { estimated_cost: _cost, ...bare } = NEED
    state.answers.tablero_produccion = { ...BOARD, shortfalls: [bare] }
    await open('/?vista=falta')
    await vi.waitFor(() =>
      expect(one('[data-create-purchase-request]')).not.toBeNull(),
    )
    expect(words()).not.toContain('$')
  })
})

describe('working out a lot', () => {
  it('answers without being asked, what is missing first, and follows the amount', async () => {
    await open('/?vista=calcular')
    await vi.waitFor(() => expect(one('[data-mrp-answer]')).not.toBeNull())
    expect(one('[data-mrp-answer]').textContent).toContain('4 pzas')
    expect(one('[data-mrp-answer]').textContent).toContain(
      'Tela runs out first',
    )
    expect(
      all('[data-mrp-material]').map((el) => el.dataset.mrpMaterial),
    ).toEqual(['TELA', 'HILO'])
    await type('[data-mrp-qty-input] input, input[data-mrp-qty-input]', '25')
    await vi.waitFor(() =>
      expect(state.calls.at(-1)).toEqual([
        'simular_faltantes_mrp',
        {
          bom_no: 'BOM-9',
          target_qty: 25,
          warehouse: '',
          company: 'Mi Tienda',
        },
      ]),
    )
  })
})
