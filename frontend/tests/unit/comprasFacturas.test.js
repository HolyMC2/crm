// Compras › Facturas: every purchase bill and what it waits for. The pure
// steps of each kind of row (keys O/R/F/P), the phone's trailing pill that
// runs the lit step, the desktop table, the chips and the bulk plans, mounted
// with the real page where a tap's call matters.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({
  api: vi.fn(),
  route: null,
  router: null,
  mobile: null,
  wide: null,
  hub: null,
  toast: null,
  register: vi.fn(),
  warehouse: vi.fn(),
}))
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  state.route = reactive({
    name: 'Compras',
    params: {},
    query: {},
    fullPath: '/compras',
  })
  state.router = {
    push: vi.fn(),
    replace: vi.fn(({ query }) => {
      state.route.query = { ...query }
    }),
    back: vi.fn(),
    beforeEach: vi.fn(() => () => {}),
  }
  return { useRoute: () => state.route, useRouter: () => state.router }
})
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  state.mobile = ref(false)
  state.wide = ref(false)
  return { isMobile: state.mobile, isWide: state.wide }
})
vi.mock('@/composables/useHoy', () => ({
  hoyLive: () => {
    state.hub = {
      watches: [],
      watch(doctypes, refetch, options) {
        this.watches.push({ doctypes, refetch, options })
        return () => {}
      },
    }
    return state.hub
  },
}))
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  const labelled = (tag) => ({
    props: ['label', 'theme', 'variant', 'loading', 'disabled'],
    setup: (props) => () => h(tag, props.label),
  })
  state.toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() })
  return {
    Badge: labelled('span'),
    Button: labelled('button'),
    BottomSheet: { render: () => null },
    Dialog: { render: () => null },
    FeatherIcon: { render: () => null },
    FormControl: { render: () => null },
    toast: state.toast,
  }
})
vi.mock('@/components/shell/ModuleLayout.vue', () => ({
  default: {
    setup:
      (_p, { slots }) =>
      () =>
        h('div', slots.default?.()),
  },
}))
// `__esModule`: the page loads these sheets with defineAsyncComponent, which
// reads the module's default export.
function sheet(name) {
  return {
    __esModule: true,
    default: {
      props: ['modelValue', 'name', 'rows', 'action', 'open'],
      emits: ['confirm'],
      setup:
        (props, { emit }) =>
        () =>
          props.modelValue || props.open
            ? h(
                'button',
                {
                  'data-sheet': name,
                  'data-name': props.name || '',
                  'data-rows': props.rows?.length ?? '',
                  'data-action': props.action || '',
                  onClick: () => emit('confirm'),
                },
                name,
              )
            : null,
    },
  }
}
vi.mock('@/components/compras/BulkConfirmSheet.vue', () => sheet('bulk'))
vi.mock('@/components/compras/HandoffDialog.vue', () => sheet('handoff'))
vi.mock('@/components/compras/BulkRegisterSheet.vue', () =>
  sheet('bulk-register'),
)
vi.mock('@/components/gastos/PayDialog.vue', () => sheet('pay'))
vi.mock('@/components/gastos/ApprovalDialog.vue', () => sheet('approval'))
vi.mock('@/components/gastos/BulkPaySheet.vue', () => sheet('bulk-pay'))
vi.mock('@/components/documentos/ConfirmSheet.vue', () => sheet('register'))
vi.mock('@/composables/useBillRegistrations', () => ({
  registerInBackground: (...args) => state.register(...args),
}))
vi.mock('@/components/gastos/billAlmacen', async (importOriginal) => ({
  ...(await importOriginal()),
  loadBillWarehouse: (...args) => state.warehouse(...args),
}))
vi.mock('@/composables/useCompras', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    comprasApi: (...args) => state.api(...args),
    loadComprasBoot: async () =>
      (actual.comprasBoot.value = {
        enabled: true,
        user: 'compras@example.test',
        today: '2026-12-05',
        capabilities: {
          orders: true,
          requests: true,
          create: true,
          confirm: true,
          receive: true,
        },
        scanner: { ready: true },
      }),
  }
})

import {
  bulkRegisterPlan,
  facturaChips,
  rowStep,
  stepPill,
} from '@/composables/useCompras'
import { bulkPayPlan } from '@/composables/useGastos'
import Compras from '@/pages/Compras.vue'

const step = (key, label, state = 'pending') => ({ key, label, state })
const bill = (name, extra = {}) => ({
  doctype: 'Purchase Invoice',
  kind: 'factura',
  name,
  title: name,
  party: `Proveedor ${name}`,
  company: 'Tienda',
  currency: 'MXN',
  owed_currency: 'MXN',
  docstatus: 1,
  total: 300,
  grand_total: 300,
  outstanding_amount: 300,
  due_date: '2026-12-01',
  date: '2026-11-20',
  bill_no: '6350',
  source: 'Captura',
  modified: '2026-12-01 10:00:00',
  steps: [step('registrar', 'Registrada', 'done'), step('pagar', 'Pagar')],
  next: { key: 'pagar', label: 'Pagar', verb: 'pagar' },
  ...extra,
})
const draft = (name) =>
  bill(name, {
    docstatus: 0,
    outstanding_amount: 0,
    steps: [step('registrar', 'Registrar'), step('pagar', 'Pagar', 'waiting')],
    next: { key: 'registrar', label: 'Registrar', verb: 'registrar' },
  })
const capture = (name) => ({
  doctype: 'Captura Contable',
  kind: 'captura',
  name,
  title: 'Tecnomaxx',
  party: 'Tecnomaxx',
  total: 206,
  currency: 'MXN',
  date: '2026-12-04',
  due_date: null,
  source: 'Captura',
  steps: [step('captura', 'Revisar captura')],
  next: { key: 'captura', label: 'Revisar captura', verb: 'revisar' },
})
const receipt = (name) => ({
  doctype: 'Purchase Receipt',
  kind: 'recepcion',
  name,
  title: name,
  party: 'Perfeccel',
  docstatus: 1,
  total: 36876.27,
  currency: 'MXN',
  date: '2026-10-09',
  due_date: null,
  source: 'Recepción',
  steps: [
    step('terminar_recepcion', 'Recibida', 'done'),
    step('facturar', 'Registrar factura del proveedor'),
  ],
  next: {
    key: 'facturar',
    label: 'Registrar factura del proveedor',
    verb: 'facturar',
  },
})
const stockBill = (name) =>
  bill(name, {
    steps: [step('recibir', 'Verificar y acomodar'), step('pagar', 'Pagar')],
    next: { key: 'recibir', label: 'Verificar y acomodar', verb: 'recibir' },
  })

let QUEUE
let app, root, assign
const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
const calls = (method) =>
  state.api.mock.calls.filter(([m]) => m === method).map(([, args]) => args)
function mount() {
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp({ render: () => h(Compras) })
  app.config.globalProperties.__ = globalThis.__
  app.component('RouterLink', {
    setup:
      (_p, { slots }) =>
      () =>
        h('a', slots.default?.()),
  })
  app.mount(root)
}
const pill = (key) =>
  root.querySelector(`[data-row-key="${key}"] [data-compras-pill]`)

beforeEach(() => {
  QUEUE = {
    segment: 'por-facturar',
    rows: [
      capture('CAP-60'),
      receipt('MAT-PRE-27'),
      draft('PINV-77'),
      bill('PINV-53'),
      stockBill('PINV-80'),
    ],
    has_more: false,
    counts: {
      'por-comprar': 2,
      'por-recibir': 1,
      'por-facturar': 5,
      capped: false,
      chips: { 'por-registrar': 3, 'por-pagar': 2, 'por-recibir': 1 },
    },
    facturas: {
      bills: true,
      fiscal: true,
      repair: false,
      books: true,
      pay: true,
    },
  }
  state.api.mockReset()
  state.api.mockImplementation(async (method, args) => {
    if (method === 'queue') return QUEUE
    if (method === 'doco.workspaces.compras_facturas.start_receipt_bill')
      return { bill: 'PINV-90', receipt: args.name, reused: false }
    return null
  })
  state.register.mockReset()
  state.register.mockResolvedValue({ queued: true })
  state.warehouse.mockReset()
  state.router.push.mockReset()
  state.router.replace.mockClear()
  state.route.query = { segment: 'por-facturar' }
  state.mobile.value = true
  state.wide.value = false
  state.toast.success.mockReset()
  state.toast.error.mockReset()
  sessionStorage.clear()
  assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
  window.__ = (text, values) =>
    String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  vi.unstubAllGlobals()
})

describe('the steps of each kind of row', () => {
  it('a key starts the row’s lit step when it names it, else says what comes first', () => {
    expect(rowStep(bill('A'), 'pay')).toMatchObject({
      kind: 'go',
      step: 'pagar',
    })
    expect(rowStep(draft('B'), 'bill')).toMatchObject({
      kind: 'go',
      step: 'registrar',
    })
    const early = rowStep(draft('B'), 'pay')
    expect(early).toMatchObject({ kind: 'next', step: 'registrar' })
    expect(early.text).toContain('Registrar')
    expect(rowStep(capture('C'), 'bill')).toMatchObject({
      kind: 'go',
      step: 'revisar',
    })
    expect(rowStep(receipt('R'), 'bill')).toMatchObject({
      kind: 'go',
      step: 'facturar',
    })
    expect(rowStep(stockBill('S'), 'receive')).toMatchObject({
      kind: 'go',
      step: 'recibir',
    })
    expect(rowStep({ ...bill('D'), next: null }, 'pay').kind).toBe('done')
    // Only an order is confirmed.
    expect(rowStep(bill('A'), 'confirm').kind).toBe('done')
  })

  it('asks instead when the person cannot pay or register', () => {
    const ask = bill('A', {
      next: { key: 'pagar', label: 'Pedir que la paguen', verb: 'pedir_pago' },
    })
    expect(rowStep(ask, 'pay')).toMatchObject({
      kind: 'go',
      step: 'pedir_pago',
    })
    expect(stepPill(ask)).toEqual({
      verb: 'pedir_pago',
      label: 'Pedir que la paguen',
    })
  })

  it('every Compras row has a pill: an order its first action, a bill its lit step', () => {
    const order = {
      kind: 'orden',
      doctype: 'Purchase Order',
      name: 'PO',
      docstatus: 0,
    }
    expect(stepPill(order).verb).toBe('confirm')
    expect(stepPill({ ...order, docstatus: 1, per_received: 0 }).verb).toBe(
      'receive',
    )
    expect(
      stepPill({ ...order, docstatus: 1, per_received: 100, per_billed: 0 })
        .verb,
    ).toBe('facturar')
    expect(stepPill({ kind: 'solicitud', name: 'MR' }).verb).toBe('open')
    expect(stepPill(capture('C')).verb).toBe('revisar')
    // A finished bill (History) has no step to light.
    expect(
      stepPill(bill('H', { next: null, outstanding_amount: 0 })),
    ).toBeNull()
  })

  it('shows the CFDI and repair chips only where they apply, «Todas» first', () => {
    const values = (caps) => facturaChips(caps).map((c) => c.value)
    expect(values({ bills: true, fiscal: true, repair: true })).toEqual([
      '',
      'por-registrar',
      'por-pagar',
      'por-recibir',
      'sin-cfdi',
      'para-reparacion',
    ])
    expect(values({ bills: true })).toEqual([
      '',
      'por-registrar',
      'por-pagar',
      'por-recibir',
    ])
    expect(values({ bills: false })).toEqual(['', 'por-registrar'])
  })

  it('bulk register takes drafts only; bulk pay groups by company and currency', () => {
    const plan = bulkRegisterPlan([draft('A'), bill('B'), capture('C')])
    expect(plan.ready.map((r) => r.name)).toEqual(['A'])
    expect(plan.skipped.map((s) => s.row.name)).toEqual(['B', 'C'])
    const pay = bulkPayPlan([
      bill('A'),
      bill('B', { owed_currency: 'USD', currency: 'USD' }),
      draft('C'),
    ])
    expect(pay.groups.map((g) => g.currency)).toEqual(['MXN', 'USD'])
    expect(pay.mixed).toBe(true)
    expect(pay.skipped.map((s) => s.row.name)).toEqual(['C'])
  })
})

describe('Facturas on the page', () => {
  it('lists with its chips and asks the server for the chosen one', async () => {
    state.mobile.value = false
    state.route.query = { segment: 'por-facturar', chip: 'por-pagar' }
    mount()
    await flush()
    expect(calls('queue')[0]).toMatchObject({
      segment: 'por-facturar',
      chip: 'por-pagar',
    })
    expect(root.querySelector('[data-compras-chips]')).toBeTruthy()
  })

  it('a phone row ends in its lit step; Pagar opens the payment for that bill', async () => {
    mount()
    await flush()
    expect(pill('Purchase Invoice:PINV-53').textContent).toContain('Pagar')
    pill('Purchase Invoice:PINV-53').click()
    await flush()
    const pay = root.querySelector('[data-sheet="pay"]')
    expect(pay).toBeTruthy()
    expect(pay.dataset.name).toBe('PINV-53')
  })

  it('Registrar asks once and registers in the background', async () => {
    mount()
    await flush()
    pill('Purchase Invoice:PINV-77').click()
    await flush()
    root.querySelector('[data-sheet="register"]').click()
    await flush()
    expect(state.register).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'PINV-77' }),
    )
  })

  it('a capture opens its review with the way back to this row', async () => {
    mount()
    await flush()
    pill('Captura Contable:CAP-60').click()
    await flush()
    expect(state.router.push).toHaveBeenCalledWith({
      name: 'CompraCaptura',
      params: { name: 'CAP-60' },
      query: {
        return_to: '/crm/compras?segment=por-facturar&foco=CAP-60',
        return_label: 'Compras',
      },
    })
  })

  it('a receipt without an order gets its bill drafted and opened inside Compras', async () => {
    mount()
    await flush()
    pill('Purchase Receipt:MAT-PRE-27').click()
    await flush()
    expect(
      calls('doco.workspaces.compras_facturas.start_receipt_bill')[0],
    ).toMatchObject({ name: 'MAT-PRE-27' })
    expect(state.router.push).toHaveBeenCalledWith({
      name: 'CompraFactura',
      params: { name: 'PINV-90' },
      query: { list: '/compras?segment=por-facturar&foco=MAT-PRE-27' },
    })
  })

  it('a stock bill starts its receiving in Escáner, coming back to this row', async () => {
    state.warehouse.mockResolvedValue({
      stock: true,
      update_stock: true,
      scanner: true,
      can_open: true,
      receipts: [],
      warehouses: ['Tienda - T'],
      receive: { allowed: true },
      inbounds: [],
      tasks: [],
    })
    mount()
    await flush()
    pill('Purchase Invoice:PINV-80').click()
    await flush()
    expect(state.warehouse).toHaveBeenCalledWith('PINV-80')
    const url = new URL(assign.mock.calls[0][0], 'https://x.test')
    expect(url.pathname).toBe('/scan/inbound')
    expect(url.searchParams.get('source_name')).toBe('PINV-80')
    expect(url.searchParams.get('return_to')).toBe(
      '/crm/compras?segment=por-facturar&foco=PINV-80',
    )
  })

  it('a desk reads Facturas as a table: supplier, step, due, balance, total', async () => {
    state.mobile.value = false
    state.wide.value = true
    mount()
    await flush()
    const header = root.querySelector('[data-compras-columnas]').textContent
    for (const word of ['Supplier', 'Step', 'Due', 'Balance', 'Total'])
      expect(header).toContain(word)
    const row = root.querySelector(
      '[data-row-key="Purchase Invoice:PINV-53"] [data-compras-fila]',
    )
    const cells = [...row.children].map((cell) => cell.textContent.trim())
    expect(cells[0]).toContain('Proveedor PINV-53')
    expect(cells[0]).toContain('6350')
    expect(cells[1]).toBe('Pagar')
    expect(cells[3]).not.toBe('')
    // No phone pill on a desk: the focused row's step answers its key.
    expect(pill('Purchase Invoice:PINV-53')).toBeNull()
  })

  it('bulk: the books register drafts and payers pay, each in its own sheet', async () => {
    state.mobile.value = false
    mount()
    await flush()
    const box = root.querySelector(
      '[data-row-key="Purchase Invoice:PINV-77"] input[type="checkbox"]',
    )
    box.click()
    await flush()
    root.querySelector('[data-bulk-registrar]').click()
    await flush()
    expect(
      root.querySelector('[data-sheet="bulk-register"]').dataset.rows,
    ).toBe('1')
  })

  it('a worker who keeps no books gets no bulk register door', async () => {
    QUEUE.facturas = { bills: true, books: false, pay: false }
    state.mobile.value = false
    mount()
    await flush()
    root
      .querySelector(
        '[data-row-key="Purchase Invoice:PINV-77"] input[type="checkbox"]',
      )
      .click()
    await flush()
    expect(root.querySelector('[data-bulk-registrar]')).toBeNull()
    expect(root.querySelector('[data-bulk-pagar]')).toBeNull()
  })
})
