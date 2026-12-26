import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

const state = vi.hoisted(() => ({ answers: {}, calls: [], toasts: [] }))
vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('../../tests/unit/helpers/frappeUi.js')
  ).frappeUi(['call', 'toast'])),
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
// The record picker reads the server as it opens; here it is its value.
vi.mock('@/components/Controls/Link.vue', () => ({
  default: {
    props: ['modelValue', 'doctype', 'filters', 'label'],
    emits: ['update:modelValue'],
    setup:
      (p, { emit }) =>
      () =>
        h('input', {
          'data-link': p.doctype,
          value: p.modelValue,
          onInput: (event) => emit('update:modelValue', event.target.value),
        }),
  },
}))

import CalidadLotes from './CalidadLotes.vue'
import { shellBoot } from '@/composables/muelleShell'
import { scanClaim } from '@/components/escaneo/scanDoor'

const check = (over = {}) => ({
  name: 'QA-1',
  item_code: 'JAM',
  item_name: 'Jamón',
  inspection_type: 'Incoming',
  status: 'Accepted',
  es_borrador: false,
  batch_no: 'L-1',
  report_date: '2026-12-20',
  ...over,
})
const CHECKS = {
  can_create: true,
  kpis: { total: 2, tasa_aprobacion: 50, lotes_alerta_codigos: ['L-2'] },
  inspecciones: [
    check({
      name: 'QA-2',
      item_name: 'Queso',
      batch_no: 'L-2',
      status: 'Rejected',
    }),
    check(),
  ],
}
const lot = (over = {}) => ({
  batch_no: 'L-9',
  item_code: 'YOG',
  item_name: 'Yogur',
  warehouse: 'Norte - MT',
  stock_uom: 'Nos',
  expiry_date: '2026-12-25',
  days_to_expiry: 3,
  bucket: '30d',
  qty: 6,
  value_at_risk: 120,
  ...over,
})
const RADAR = {
  company: 'Mi Tienda',
  can_quarantine: true,
  kpis: { total_value_at_risk: 420 },
  lotes: [
    lot({
      batch_no: 'L-8',
      item_name: 'Crema',
      days_to_expiry: -2,
      bucket: 'vencidos',
      value_at_risk: 300,
    }),
    lot(),
  ],
  warehouses: [{ value: 'Norte - MT', label: 'Norte' }],
  quarantine_warehouses: [
    { value: 'Cuarentena - MT', label: 'Cuarentena', recommended: true },
    { value: 'Sur - MT', label: 'Sur' },
  ],
}
const TRACE = {
  found: true,
  query: 'L-2',
  resumen: { item_code: 'QUE', item_name: 'Queso', batch_no: 'L-2' },
  origen: [
    {
      voucher_type: 'Purchase Receipt',
      voucher_no: 'PRE-1',
      fecha: '2026-12-04',
      proveedor: 'Lácteos',
      cantidad: 48,
    },
  ],
  movimientos: [],
  inspecciones: [check({ name: 'QA-2', status: 'Rejected' })],
  clientes_afectados: [
    { cliente_id: 'c1', cliente: 'Olga', cantidad: 2, fecha: '2026-12-12' },
    { cliente_id: 'c1', cliente: 'Olga', cantidad: 1, fecha: '2026-12-16' },
  ],
  alerta_retiro: {
    nivel_riesgo: 'alto',
    requiere_retiro: true,
    inspecciones_rechazadas: 1,
    unidades_en_stock: 9,
    unidades_entregadas: 3,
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
const there = (css) => vi.waitFor(() => expect(one(css)).not.toBeNull())
const press = async (css) => {
  await there(css)
  one(css).click()
  await flush()
}
async function open(
  path = '/',
  uses = ['lots', 'serials', 'quality', 'makes'],
) {
  shellBoot.value = { uses }
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { render: () => null } },
      {
        path: '/inventario',
        name: 'Inventario',
        component: { render: () => null },
      },
      { path: '/doc/:rest(.*)*', component: { render: () => null } },
    ],
  })
  await router.push(path)
  app = createApp({ render: () => h(CalidadLotes) })
  app.config.globalProperties.__ = globalThis.__
  app.use(router).mount(root)
  await flush()
}

beforeEach(() => {
  Object.assign(state, {
    calls: [],
    toasts: [],
    answers: {
      listar_inspecciones_calidad: CHECKS,
      radar_caducidad_fefo: structuredClone(RADAR),
      rastrear_lote_o_serie: TRACE,
      get_value: { item_name: 'Jamón serrano' },
    },
  })
  root = document.createElement('div')
  document.body.appendChild(root)
})
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
  shellBoot.value = null
})

describe('a shop without lots', () => {
  it('sees its inspections only: no expiry, no lot to follow, no read of either', async () => {
    await open('/', ['quality'])
    expect(all('[data-inspection-row]')).toHaveLength(2)
    expect(one('[data-calidad-tabs]')).toBeNull()
    expect(words()).not.toContain('Follow a lot or serial')
    expect(state.calls.map(([name]) => name)).toEqual([
      'listar_inspecciones_calidad',
    ])
    expect(scanClaim()).toBeNull()
    await press('[data-open-draft]')
    await there('[data-submit-draft]')
    expect(one('[data-link="Batch"]')).toBeNull()
    expect(one('[data-testid="etapa-nueva-In Process"]')).toBeNull()
  })
})

describe('a refusal the server gives without a sentence', () => {
  it('says who to ask, and does not offer to try again', async () => {
    state.answers.radar_caducidad_fefo = () =>
      Promise.reject({ httpStatus: 403, exc_type: 'PermissionError' })
    await open()
    const pane = one('[data-pane-state="denied"]').textContent
    expect(pane).toContain('Ask whoever runs the business for access.')
    expect(words()).not.toContain('Try again')
    expect(words()).not.toContain('Retry')
  })
})

describe('expiry', () => {
  it('leads with what is at risk and lists the first to expire first', async () => {
    await open()
    expect(one('[data-fefo-answer]').textContent).toContain('$420')
    expect(all('[data-fefo-row]').map((el) => el.textContent)[0]).toContain(
      '2 days ago',
    )
    await press('[data-chip="30d"]')
    expect(all('[data-fefo-row]')).toHaveLength(1)
    expect(one('[data-fefo-answer]').textContent).toContain('$120')
  })

  it('shows pieces, never $0, to who the server keeps the cost from', async () => {
    const { value_at_risk: _value, ...bare } = lot()
    state.answers.radar_caducidad_fefo = { ...RADAR, kpis: {}, lotes: [bare] }
    await open()
    expect(one('[data-fefo-answer]').textContent).toContain('6 pzas')
    expect(words()).not.toContain('$')
  })

  it('sets a lot aside at the tap in the quarantine of the shop, and undoes it when refused', async () => {
    await open()
    await press('[data-fefo-row]')
    await there('[data-submit-quarantine]')
    state.answers.crear_borrador_cuarentena_lote = { name: 'MAT-STE-1' }
    await press('[data-submit-quarantine]')
    expect(state.calls.at(-1)).toEqual([
      'crear_borrador_cuarentena_lote',
      {
        item_code: 'YOG',
        batch_no: 'L-8',
        source_warehouse: 'Norte - MT',
        quarantine_warehouse: 'Cuarentena - MT',
        qty: 6,
        company: 'Mi Tienda',
      },
    ])
    expect(all('[data-fefo-row]')[0].textContent).toContain(
      'Set aside, in draft',
    )

    state.answers.crear_borrador_cuarentena_lote = () =>
      Promise.reject({ messages: ['El lote ya salió.'] })
    all('[data-fefo-row]')[1].click()
    await flush()
    await press('[data-submit-quarantine]')
    await there('[data-quarantine-error]')
    expect(one('[data-quarantine-error]').textContent).toContain(
      'El lote ya salió.',
    )
    expect(all('[data-fefo-row]')[1].textContent).toContain('In 3 days')
  })
})

describe('following a lot', () => {
  it('says what to do first, gives each customer one row, and Back returns to the list', async () => {
    await open('/?vista=inspecciones')
    await press('[data-trace-from-row="L-2"]')
    await there('[data-recall-banner]')
    expect(router.currentRoute.value.query.lote).toBe('L-2')
    expect(one('[data-recall-banner]').textContent).toContain(
      'Take it back: 1 customer has it',
    )
    expect(all('[data-stage-clientes] li')).toHaveLength(1)
    expect(one('[data-stage-clientes] li').textContent).toContain('3 pzas')
    expect(all('[data-recall-timeline] li')).toHaveLength(2)
    router.back()
    await vi.waitFor(() => expect(all('[data-inspection-row]')).toHaveLength(2))
  })

  it('takes a code read by the shell scanner', async () => {
    await open()
    scanClaim()('L-2')
    await there('[data-recall-banner]')
    expect(state.calls.at(-1)).toEqual([
      'rastrear_lote_o_serie',
      { query: 'L-2' },
    ])
  })

  it('names the code it did not find', async () => {
    state.answers.rastrear_lote_o_serie = { found: false, query: 'XX-1' }
    await open('/?lote=XX-1')
    await there('[data-trace-not-found]')
    expect(one('[data-trace-not-found]').textContent).toContain('XX-1')
  })
})

describe('a new inspection', () => {
  const put = async (css, value) => {
    const input = one(css)
    input.value = value
    input.dispatchEvent(new Event('input'))
    await flush()
  }

  it('asks for the document, which the server needs, before it can be saved', async () => {
    await open('/?vista=inspecciones')
    await press('[data-open-draft]')
    await there('[data-submit-draft]')
    expect(one('[data-submit-draft]').textContent).toContain(
      'Choose the product',
    )
    await put('[data-link="Item"]', 'JAM')
    expect(one('[data-submit-draft]').textContent).toContain(
      'Choose the document',
    )
    expect(one('[data-submit-draft]').disabled).toBe(true)
    // The stage brings its own document.
    await press('[data-testid="etapa-nueva-Outgoing"]')
    expect(one('[data-link="Delivery Note"]')).not.toBeNull()
  })

  it('is the first row at the tap, by its name, and leaves when refused', async () => {
    await open('/?vista=inspecciones')
    await press('[data-open-draft]')
    await there('[data-submit-draft]')
    await put('[data-link="Item"]', 'JAM')
    await put('[data-link="Purchase Receipt"]', 'PRE-1')
    let refuse
    state.answers.registrar_inspeccion_borrador = () =>
      new Promise((_, reject) => (refuse = reject))
    await press('[data-submit-draft]')
    expect(state.calls.at(-1)[1]).toMatchObject({
      item_code: 'JAM',
      reference_type: 'Purchase Receipt',
      reference_name: 'PRE-1',
      status: 'Accepted',
    })
    expect(all('[data-inspection-row]')).toHaveLength(3)
    expect(one('[data-inspection-row]').textContent).toContain('Jamón serrano')
    refuse({ messages: ['Ese producto no está en la recepción.'] })
    await flush()
    await there('[data-draft-error]')
    expect(all('[data-inspection-row]')).toHaveLength(2)
    expect(one('[data-link="Purchase Receipt"]').value).toBe('PRE-1')
  })
})
