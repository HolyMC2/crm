import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick } from 'vue'
import {
  bulkConfirmPlan,
  bulkRegisterPlan,
  facturaChips,
  listMemoryKey,
  money,
  QUEUE_KEYS,
  queueShortcuts,
  RECORD_KEYS,
  recordShortcuts,
  rowStep,
  scannerReceiptUrl,
  stepPill,
} from '@/composables/useCompras'
import { bulkPayPlan } from '@/composables/useGastos'
import Compras from '@/pages/Compras.vue'
import { pageShortcuts } from '@/composables/shellKeyboard'
import { KEYMAP, RESERVED_COMBOS } from '@/vendor/muelle-shell/contracts'
import { useStubs } from './helpers/mockSwitch.js'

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

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      comprasFacturas: async () => {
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
      },
      comprasPower: async () => {
        const { reactive } = await import('vue')
        state2.route = reactive({
          name: 'Compras',
          params: {},
          query: {},
          fullPath: '/compras',
        })
        state2.router = {
          push: vi.fn(),
          replace: vi.fn(({ query }) => {
            state2.route.query = { ...query }
          }),
          back: vi.fn(),
          // The sheets' back-button history (ui/sheetHistory) hooks the router.
          beforeEach: vi.fn(() => () => {}),
        }
        return { useRoute: () => state2.route, useRouter: () => state2.router }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/composables/breakpoint', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      comprasFacturas: async () => {
        const { ref } = await import('vue')
        state.mobile = ref(false)
        state.wide = ref(false)
        return { isMobile: state.mobile, isWide: state.wide }
      },
      comprasPower: async () => {
        const { ref } = await import('vue')
        state2.mobile = ref(false)
        state2.wide = ref(false)
        return { isMobile: state2.mobile, isWide: state2.wide }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/composables/useHoy', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      comprasFacturas: () => ({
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
      }),
      comprasPower: () => ({
        hoyLive: () => {
          state2.hub = {
            watches: [],
            watch(doctypes, refetch, options) {
              this.watches.push({ doctypes, refetch, options })
              return () => {}
            },
          }
          return state2.hub
        },
      }),
    },
    importOriginal,
  ),
)

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Button',
    'Dialog',
    'Dropdown',
    'FormControl',
    'call',
    'getConfig',
    'setConfig',
    'toast',
  ])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      comprasFacturas: async () => {
        const { h } = await import('vue')
        const labelled = (tag) => ({
          props: ['label', 'theme', 'variant', 'loading', 'disabled'],
          setup: (props) => () => h(tag, props.label),
        })
        state.toast = Object.assign(vi.fn(), {
          success: vi.fn(),
          error: vi.fn(),
        })
        return {
          Badge: labelled('span'),
          Button: labelled('button'),
          BottomSheet: { render: () => null },
          Dialog: { render: () => null },
          Dropdown: {
            props: ['options', 'align'],
            setup:
              (_p, { slots }) =>
              () =>
                h('div', slots.default?.()),
          },
          FeatherIcon: { render: () => null },
          FormControl: { render: () => null },
          toast: state.toast,
        }
      },
      comprasPower: async () => {
        const { h } = await import('vue')
        const labelled = (tag) => ({
          props: ['label', 'theme', 'variant', 'loading', 'disabled'],
          setup: (props) => () => h(tag, props.label),
        })
        state2.toast = Object.assign(vi.fn(), {
          success: vi.fn(),
          error: vi.fn(),
        })
        return {
          Badge: labelled('span'),
          Button: labelled('button'),
          BottomSheet: { render: () => null },
          Dialog: { render: () => null },
          Dropdown: {
            props: ['options', 'align'],
            setup:
              (_p, { slots }) =>
              () =>
                h('div', slots.default?.()),
          },
          FeatherIcon: { render: () => null },
          FormControl: { render: () => null },
          toast: state2.toast,
        }
      },
    },
    () => base,
  )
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

vi.mock('@/components/compras/BulkConfirmSheet.vue', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      comprasFacturas: () => sheet('bulk'),
      comprasPower: () => sheet2('bulk'),
    },
    importOriginal,
  ),
)

vi.mock('@/components/compras/HandoffDialog.vue', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      comprasFacturas: () => sheet('handoff'),
      comprasPower: () => sheet2('handoff'),
    },
    importOriginal,
  ),
)

vi.mock('@/components/compras/BulkRegisterSheet.vue', () =>
  sheet('bulk-register'),
)

vi.mock('@/components/gastos/PayDialog.vue', () => sheet('pay'))

vi.mock('@/components/gastos/ApprovalDialog.vue', () => sheet('approval'))

vi.mock('@/components/gastos/BulkPaySheet.vue', () => sheet('bulk-pay'))

vi.mock('@/components/documentos/ConfirmSheet.vue', () => sheet('register'))

vi.mock('@/composables/useBillRegistrations', async (importOriginal) => ({
  ...(await importOriginal()),
  registerInBackground: (...args) => state.register(...args),
}))

vi.mock('@/components/gastos/billAlmacen', async (importOriginal) => ({
  ...(await importOriginal()),
  loadBillWarehouse: (...args) => state.warehouse(...args),
}))

vi.mock('@/composables/useCompras', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      comprasFacturas: async (importOriginal) => {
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
      },
      comprasPower: async (importOriginal) => {
        const actual = await importOriginal()
        return {
          ...actual,
          comprasApi: (...args) => state2.api(...args),
          loadComprasBoot: async () =>
            (actual.comprasBoot.value = {
              enabled: true,
              user: 'compras@example.test',
              today: '2026-10-14',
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
      },
    },
    importOriginal,
  ),
)

const state2 = vi.hoisted(() => ({
  api: vi.fn(),
  route: null,
  router: null,
  mobile: null,
  wide: null,
  hub: null,
  toast: null,
}))

// Por comprar's queue listens through the live lists, whose stores need the
// real router; the page's own live reloads are the hub above.
vi.mock('@/composables/liveList', () => ({ useLiveList: () => ({}) }))

function sheet2(name) {
  return {
    default: {
      props: ['modelValue', 'name', 'rows', 'action'],
      setup: (props) => () =>
        props.modelValue
          ? h('div', {
              'data-sheet': name,
              'data-name': props.name || '',
              'data-rows': props.rows?.length ?? '',
              'data-action': props.action || '',
            })
          : null,
    },
  }
}

// Compras › Facturas: every purchase bill and what it waits for. The pure
// steps of each kind of row (keys O/R/F/P), the phone's trailing pill that
// runs the lit step, the desktop table, the chips and the bulk plans, mounted
// with the real page where a tap's call matters.
describe('comprasFacturas', () => {
  beforeAll(() => useStubs('comprasFacturas'))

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
      steps: [
        step('registrar', 'Registrar'),
        step('pagar', 'Pagar', 'waiting'),
      ],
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
        next: {
          key: 'pagar',
          label: 'Pedir que la paguen',
          verb: 'pedir_pago',
        },
      })
      expect(rowStep(ask, 'pay')).toMatchObject({
        kind: 'go',
        step: 'pedir_pago',
      })
      expect(stepPill(ask)).toMatchObject({
        verb: 'pedir_pago',
        label: 'Pedir que la paguen',
        short: 'Ask to pay',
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
      // The pill says one word; the label the screen reader reads says the whole step.
      expect(pill('Purchase Invoice:PINV-53').textContent).toContain('Pay')
      expect(
        pill('Purchase Invoice:PINV-53').getAttribute('aria-label'),
      ).toContain('Pagar')
      pill('Purchase Invoice:PINV-53').click()
      await flush()
      const pay = root.querySelector('[data-sheet="pay"]')
      expect(pay).toBeTruthy()
      expect(pay.dataset.name).toBe('PINV-53')
    })

    it('Registrar asks once, closes at the tap and registers in the background', async () => {
      // The quick checks have not answered yet: the sheet is gone anyway.
      state.register.mockReturnValue(new Promise(() => {}))
      mount()
      await flush()
      pill('Purchase Invoice:PINV-77').click()
      await flush()
      root.querySelector('[data-sheet="register"]').click()
      await flush()
      expect(state.register).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'PINV-77' }),
        { atTap: true },
      )
      expect(root.querySelector('[data-sheet="register"]')).toBeNull()
      // Nothing is read again for it: the row follows the registration.
      expect(calls('queue')).toHaveLength(1)
    })

    it('a bill registering spins in its step’s pill, at that pill’s width; refused, why and «Resolve», which opens the bill', async () => {
      const { upsertRegistration, dismissRegistration } = await import(
        '@/composables/gastosRegistrations'
      )
      const entry = {
        name: 'PINV-77',
        party: 'Proveedor PINV-77',
        total: 300,
        currency: 'MXN',
        startedAt: Date.now(),
        state: 'queued',
        message: '',
        fix: null,
      }
      upsertRegistration(entry)
      mount()
      await flush()
      const row = root.querySelector(
        '[data-row-key="Purchase Invoice:PINV-77"]',
      )
      // The step's own pill, its word hidden under a spinner: the amount does
      // not move, and the tray says it in words.
      const busy = pill('Purchase Invoice:PINV-77')
      expect(busy.disabled).toBe(true)
      expect(busy.getAttribute('aria-label')).toContain('Registering…')
      expect(busy.querySelector('.animate-spin')).toBeTruthy()
      expect(busy.querySelector('.invisible').textContent).toBe('Register')
      expect(row.textContent).not.toContain('Registering…')
      upsertRegistration({
        ...entry,
        state: 'failed',
        message: 'El periodo de noviembre está cerrado.',
      })
      await flush()
      expect(row.querySelector('[data-compras-registro]').textContent).toBe(
        'El periodo de noviembre está cerrado.',
      )
      expect(pill('Purchase Invoice:PINV-77').textContent).toContain('Resolve')
      pill('Purchase Invoice:PINV-77').click()
      await flush()
      expect(state.router.push).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'CompraFactura',
          params: { name: 'PINV-77' },
        }),
      )
      dismissRegistration('PINV-77')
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

    it('a receipt without an order opens its bill at the tap, «Preparando» while it is drafted inside Compras', async () => {
      state.api.mockImplementation(async (method) => {
        if (method === 'queue') return QUEUE
        // The draft is still being made when the bill opens.
        return new Promise(() => {})
      })
      mount()
      await flush()
      pill('Purchase Receipt:MAT-PRE-27').click()
      await flush()
      expect(
        calls('doco.workspaces.compras_facturas.start_receipt_bill')[0],
      ).toMatchObject({ name: 'MAT-PRE-27' })
      expect(state.router.push).toHaveBeenCalledWith({
        name: 'CompraFactura',
        params: { name: 'nueva' },
        query: {
          list: '/compras?segment=por-facturar&foco=MAT-PRE-27',
          desde: 'MAT-PRE-27',
          de: 'recepcion',
        },
      })
    })

    it('a draft bill refused after its page opened is said on its row, not in the banner above the list; not the worker’s, it asks who can', async () => {
      const { refuseBilling, billRefusals } = await import(
        '@/composables/useBillRegistrations'
      )
      mount()
      await flush()
      refuseBilling('MAT-PRE-27', {
        kind: 'error',
        title: 'Could not finish',
        detail: 'No queda nada por facturar de lo recibido.',
      })
      await flush()
      const row = root.querySelector(
        '[data-row-key="Purchase Receipt:MAT-PRE-27"]',
      )
      expect(row.querySelector('[data-compras-registro]').textContent).toBe(
        'No queda nada por facturar de lo recibido.',
      )
      expect(root.querySelector('[role="alert"]')).toBeNull()
      expect(billRefusals.has('MAT-PRE-27')).toBe(false)
      // The next «Facturar» on that row starts clean.
      state.api.mockImplementation(async (method) => {
        if (method === 'queue') return QUEUE
        return new Promise(() => {})
      })
      pill('Purchase Receipt:MAT-PRE-27').click()
      await flush()
      expect(row.querySelector('[data-compras-registro]')).toBeNull()
      refuseBilling('MAT-PRE-27', {
        kind: 'permission',
        title: 'Not allowed',
        detail:
          'Registrar facturas de proveedor le toca a quien puede crearlas en Gastos.',
      })
      await flush()
      expect(root.querySelector('[data-sheet="handoff"]')).toBeTruthy()
    })

    it('a desk says a refused draft bill in its row’s step column', async () => {
      const { refuseBilling } = await import(
        '@/composables/useBillRegistrations'
      )
      state.mobile.value = false
      state.wide.value = true
      mount()
      await flush()
      refuseBilling('MAT-PRE-27', {
        kind: 'error',
        title: 'Could not finish',
        detail: 'No queda nada por facturar de lo recibido.',
      })
      await flush()
      const step = root.querySelector(
        '[data-row-key="Purchase Receipt:MAT-PRE-27"] [data-compras-paso]',
      )
      expect(step.textContent).toBe(
        'No queda nada por facturar de lo recibido.',
      )
      expect(step.className).toContain('text-ink-red-7')
      expect(root.querySelector('[role="alert"]')).toBeNull()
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

    it('a desk reads Facturas as a table: supplier, step pill, due, balance, total', async () => {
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
      expect(cells[1]).toBe('Pay')
      expect(cells[3]).not.toBe('')
      // Desktop Paso column holds a one-click tonal pill that runs the step without opening the bill.
      const desktopPill = row.querySelector('[data-compras-paso-pill]')
      expect(desktopPill).toBeTruthy()
      desktopPill.click()
      await flush()
      expect(root.querySelector('[data-sheet="pay"]').dataset.name).toBe(
        'PINV-53',
      )
      expect(state.router.push).not.toHaveBeenCalled()
      // No phone pill on a desk.
      expect(pill('Purchase Invoice:PINV-53')).toBeNull()
    })

    it('a selected row takes the secondary container, never blue', async () => {
      state.mobile.value = false
      mount()
      await flush()
      const row = root.querySelector(
        '[data-row-key="Purchase Invoice:PINV-77"]',
      )
      row.querySelector('input[type="checkbox"]').click()
      await flush()
      expect(row.className).toContain('bg-[var(--muelle-secondary-container)]')
      expect(row.className).toContain(
        'text-[var(--muelle-on-secondary-container)]',
      )
      expect(row.className).not.toContain('bg-surface-blue-1')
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
})

// Compras as a power app, mounted with the real page: the URL keeps list and
// focus, the keyboard starts each step of the chain from the list (confirm →
// receive in Escáner → register the supplier's bill) and says what comes first
// when a step is early, several prepared purchases are confirmed in one go,
// a bill registered in Gastos comes back to the same row, live changes reload
// quietly, and a phone gets its own app bar with the queues in sight.
describe('comprasPower', () => {
  beforeAll(() => useStubs('comprasPower'))

  const order = (name, extra = {}) => ({
    doctype: 'Purchase Order',
    kind: 'orden',
    name,
    title: name,
    party: `Proveedor ${name}`,
    company: 'Tienda',
    currency: 'MXN',
    grand_total: 500,
    docstatus: 1,
    status: 'To Receive and Bill',
    per_received: 0,
    per_billed: 0,
    modified: '2026-10-01 10:00:00',
    due_date: '2026-10-20',
    ...extra,
  })

  const request = (name) => ({
    doctype: 'Material Request',
    kind: 'solicitud',
    name,
    title: name,
    party: null,
    docstatus: 1,
    modified: '2026-10-01 09:00:00',
  })

  let QUEUE

  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const press = (key, extra = {}, target = window) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...extra,
      }),
    )

  const calls = (method) =>
    state2.api.mock.calls.filter(([m]) => m === method).map(([, args]) => args)

  let app, root, assign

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

  beforeEach(() => {
    QUEUE = {
      rows: [
        order('PO-1', { docstatus: 0, status: 'Draft' }),
        order('PO-2', { per_received: 100, status: 'To Bill' }),
        order('PO-3'),
        request('MR-1'),
      ],
      has_more: false,
      counts: {
        'por-comprar': 2,
        'por-recibir': 1,
        'por-facturar': 1,
        capped: false,
      },
    }
    state2.api.mockReset()
    state2.api.mockImplementation(async (method, args) => {
      if (method === 'queue') return QUEUE
      if (method === 'start_receipt')
        return { receipt: 'PR-9', order: args.name }
      if (method === 'start_bill')
        return { bill: 'PINV-7', order: args.name, reused: false }
      return null
    })
    state2.router.push.mockReset()
    state2.router.replace.mockClear()
    state2.route.name = 'Compras'
    state2.route.query = {}
    state2.mobile.value = false
    state2.wide.value = false
    state2.toast.success.mockReset()
    state2.toast.error.mockReset()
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

  describe('Compras list as a power app', () => {
    it('reads as a table on a wide screen using the Facturas grid: supplier + item count, Paso pill, Delivery, Progress, Total (no Status, folio on hover)', async () => {
      state2.wide.value = true
      state2.route.query = { segment: 'por-recibir' }
      QUEUE.rows = [
        order('PUR-ORD-2026-00025', {
          party: 'Refacciones Ficticias S26',
          due_date: '2020-01-02',
          total: 6285,
          grand_total: 6534,
          item_count: 7,
          ordered_qty: 7,
          received_qty: 1,
          uom: 'Nos',
        }),
      ]
      mount()
      await flush()
      const header = root.querySelector('[data-compras-columnas]')
      expect(header.textContent).toContain('Supplier')
      expect(header.textContent).toContain('Step')
      expect(header.textContent).toContain('Delivery')
      expect(header.textContent).toContain('Progress')
      expect(header.textContent).toContain('Total')
      expect(header.textContent).not.toContain('Status')
      const row = root.querySelector('[data-compras-fila]')
      expect(row.getAttribute('title')).toBe('PUR-ORD-2026-00025')
      const cells = [...row.children].map((cell) => cell.textContent.trim())
      expect(cells[0]).toContain('Refacciones Ficticias S26')
      expect(cells[0]).toContain('7 items')
      expect(cells[0]).not.toContain('PUR-ORD-2026-00025')
      expect(cells[1]).toBe('Receive')
      // Overdue: «Late» is marked in red ink only inside Delivery.
      expect(cells[2]).toContain('Late')
      expect(cells[3]).toContain('Received 1 of 7 pzas, 6 missing')
      expect(cells[4]).toBe(money(6534, 'MXN'))
      // One click on the desktop Paso pill runs the step directly.
      row.querySelector('[data-compras-paso-pill]').click()
      await flush()
      expect(calls('start_receipt')[0]).toMatchObject({
        name: 'PUR-ORD-2026-00025',
      })
    })

    it('drops the empty Progress column on desktop when no row has progress (Por comprar drafts)', async () => {
      state2.wide.value = true
      state2.route.query = { segment: 'por-comprar' }
      QUEUE.rows = [
        order('PUR-ORD-2026-00024', {
          docstatus: 0,
          status: 'Draft',
          item_count: 1,
        }),
      ]
      mount()
      await flush()
      const header = root.querySelector('[data-compras-columnas]')
      expect(header.textContent).toContain('Step')
      expect(header.textContent).toContain('Delivery')
      expect(header.textContent).toContain('Total')
      expect(header.textContent).not.toContain('Progress')
      expect(header.textContent).not.toContain('Status')
      const row = root.querySelector('[data-compras-fila]')
      expect(row.children).toHaveLength(4)
      expect(row.children[0].textContent).toContain('1 item')
      expect(row.children[1].textContent.trim()).toBe('Review')
    })

    it('prints the exact same payable figure on phone and desktop for an order with IVA', async () => {
      const ivaOrder = order('PUR-ORD-2026-00025', {
        docstatus: 0,
        status: 'Draft',
        total: 6285,
        grand_total: 6534,
        due_date: '2026-09-13',
      })
      QUEUE.rows = [ivaOrder]
      state2.mobile.value = true
      state2.wide.value = false
      mount()
      await flush()
      const phoneTotal = root
        .querySelector('[data-compras-total]')
        .textContent.trim()
      expect(phoneTotal).toBe(money(6534, 'MXN'))
      app.unmount()
      root.remove()

      state2.mobile.value = false
      state2.wide.value = true
      mount()
      await flush()
      const desktopTotal = root
        .querySelector('[data-compras-total]')
        .textContent.trim()
      expect(desktopTotal).toBe(phoneTotal)
    })

    it('phone rows stay compact (two lines): no redundant state, no unarrived progress, request titled by first item, red ink only on late', async () => {
      state2.mobile.value = true
      state2.wide.value = false
      state2.route.query = { segment: 'por-comprar' }
      QUEUE.rows = [
        order('PO-DRAFT', {
          docstatus: 0,
          status: 'Draft',
          due_date: '2026-09-13',
          total: 1000,
          grand_total: 1170,
        }),
        {
          ...request('MAT-MR-2026-00006'),
          title: 'Purchase Request for Pantalla iPhone 8 PLUS AAA Negro',
          due_date: '2026-09-30',
        },
      ]
      mount()
      await flush()
      const draftRow = root.querySelector(
        '[data-row-key="Purchase Order:PO-DRAFT"]',
      )
      expect(draftRow.textContent).not.toContain('Draft')
      expect(draftRow.textContent).toContain(money(1170, 'MXN'))
      const reqRow = root.querySelector(
        '[data-row-key="Material Request:MAT-MR-2026-00006"]',
      )
      expect(
        reqRow.querySelector('[data-compras-nombre]').textContent.trim(),
      ).toBe('Pantalla iPhone 8 PLUS AAA Negro')
      expect(reqRow.textContent).toContain('Request, delivery')
      app.unmount()
      root.remove()

      state2.route.query = { segment: 'por-recibir' }
      QUEUE.rows = [
        order('PO-UNRECEIVED', {
          docstatus: 1,
          status: 'To Receive and Bill',
          due_date: '2020-01-02',
          ordered_qty: 2,
          received_qty: 0,
          uom: 'Nos',
        }),
        order('PO-PARTIAL', {
          docstatus: 1,
          status: 'To Receive and Bill',
          due_date: '2026-10-20',
          ordered_qty: 3,
          received_qty: 1,
          uom: 'Nos',
        }),
      ]
      mount()
      await flush()
      const unreceived = root.querySelector(
        '[data-row-key="Purchase Order:PO-UNRECEIVED"]',
      )
      expect(unreceived.textContent).not.toContain('To receive')
      expect(unreceived.textContent).not.toContain('Nothing received')
      const entrega = unreceived.querySelector(
        '[data-testid="compras-entrega"]',
      )
      expect(entrega.className).not.toContain('text-ink-red-7')
      const lateSpan = entrega.querySelector('.text-ink-red-7')
      expect(lateSpan).toBeTruthy()
      expect(lateSpan.textContent).toContain('late')
      const partial = root.querySelector(
        '[data-row-key="Purchase Order:PO-PARTIAL"]',
      )
      expect(partial.textContent).toContain('Received 1 of 3 pzas, 2 missing')
    })

    it('keeps the Por comprar count to documents only regardless of which queue is open', async () => {
      QUEUE.counts = {
        'por-comprar': 20,
        'por-recibir': 3,
        'por-facturar': 58,
        capped: false,
      }
      state2.route.query = { segment: 'por-comprar' }
      mount()
      await flush()
      const buyTabText = () =>
        [
          ...root.querySelectorAll('[data-compras-colas] [role="radio"]')[0]
            .children,
        ]
          .map((part) => part.textContent.trim())
          .join(' ')
      expect(buyTabText()).toBe('To buy 20')
      state2.route.query = { segment: 'por-facturar' }
      await flush()
      expect(buyTabText()).toBe('To buy 20')
    })

    it('a desk shows the queues as tabs with their counts beside the search, no section column', async () => {
      mount()
      await flush()
      const tabs = root.querySelector('[data-compras-colas]')
      expect(
        [...tabs.querySelectorAll('[role="radio"]')].map((b) =>
          [...b.children].map((part) => part.textContent.trim()).join(' '),
        ),
      ).toEqual(['To buy 2', 'To receive 1', 'Bills 1', 'History'])
      expect(root.querySelector('[data-power-search]')).toBeTruthy()
      tabs.querySelectorAll('[role="radio"]')[1].click()
      await flush()
      expect(state2.router.push).toHaveBeenCalledWith({
        query: expect.objectContaining({ segment: 'por-recibir' }),
      })
    })

    it('j/k move a focus the URL keeps; Enter opens the purchase with a return to the same row', async () => {
      mount()
      await flush()
      press('j')
      press('j')
      await flush()
      expect(state2.route.query).toEqual({ foco: 'PO-2' })
      expect(
        root.querySelector('[data-row-key="Purchase Order:PO-2"]').className,
      ).toContain('bg-surface-gray-2')
      press('Enter')
      await flush()
      expect(state2.router.push).toHaveBeenCalledWith({
        name: 'CompraOrden',
        params: { name: 'PO-2' },
        query: { list: '/compras?foco=PO-2' },
      })
    })

    it('r opens Recepción at the tap while start_receipt prepares the receipt, with the way back to the order and this row', async () => {
      let answer
      state2.api.mockImplementation(async (method) => {
        if (method === 'queue') return QUEUE
        if (method === 'start_receipt')
          return new Promise((resolve) => (answer = resolve))
        return null
      })
      state2.route.query = { segment: 'por-recibir', foco: 'PO-3' }
      mount()
      await flush()
      press('r')
      await flush()
      expect(calls('start_receipt')[0]).toMatchObject({ name: 'PO-3' })
      expect(assign).not.toHaveBeenCalled()
      // Before start_receipt answers: Recepción prepares it from the order.
      expect(state2.router.push).toHaveBeenCalledWith({
        name: 'CompraRecepcion',
        params: { name: 'nueva' },
        query: {
          orden: 'PO-3',
          list: '/compras?segment=por-recibir&foco=PO-3',
        },
      })
      answer({ receipt: 'PR-9', order: 'PO-3' })
    })

    it('a «Recibir» refused after Recepción opened shows on this row with its reason', async () => {
      const { refuseReceiving } = await import('@/composables/useRecepcion')
      refuseReceiving('PO-3', {
        kind: 'permission',
        title: 'Not allowed',
        detail: 'Escáner no está listo en esta tienda.',
      })
      state2.route.query = { segment: 'por-recibir' }
      mount()
      await flush()
      const alert = root.querySelector('[role="alert"]')
      expect(alert.textContent).toContain(
        'Escáner no está listo en esta tienda.',
      )
      expect(alert.textContent).toContain('Open purchase')
    })

    it('a «Recibir» refused after the worker came back to the list shows on its row', async () => {
      const { refuseReceiving } = await import('@/composables/useRecepcion')
      state2.route.query = { segment: 'por-recibir' }
      mount()
      await flush()
      expect(root.querySelector('[role="alert"]')).toBeNull()
      refuseReceiving('PO-3', {
        kind: 'permission',
        title: 'Not allowed',
        detail: 'Escáner no está listo en esta tienda.',
      })
      await flush()
      expect(root.querySelector('[role="alert"]').textContent).toContain(
        'Escáner no está listo en esta tienda.',
      )
    })

    it('a refusal for an order not in this list waits for its order page; one for a listed order still shows', async () => {
      const { refuseReceiving, refusals } = await import(
        '@/composables/useRecepcion'
      )
      refuseReceiving('PO-404', {
        kind: 'error',
        title: 'Could not finish',
        detail: 'La orden PO-404 está cerrada.',
      })
      state2.route.query = { segment: 'por-recibir' }
      mount()
      await flush()
      expect(root.querySelector('[role="alert"]')).toBeNull()
      expect(refusals.has('PO-404')).toBe(true)
      refuseReceiving('PO-3', {
        kind: 'permission',
        title: 'Not allowed',
        detail: 'Escáner no está listo en esta tienda.',
      })
      await flush()
      const alert = root.querySelector('[role="alert"]')
      expect(alert.textContent).toContain(
        'Escáner no está listo en esta tienda.',
      )
      expect(alert.textContent).toContain('Open purchase')
      expect(refusals.has('PO-3')).toBe(false)
      expect(refusals.has('PO-404')).toBe(true)
      refusals.clear()
    })

    it('f opens the bill of what arrived at the tap inside Compras, start_bill behind it; back lands on the same row', async () => {
      state2.api.mockImplementation(async (method) => {
        if (method === 'queue') return QUEUE
        return new Promise(() => {})
      })
      state2.route.query = { segment: 'por-facturar', foco: 'PO-2' }
      mount()
      await flush()
      press('f')
      await flush()
      expect(calls('doco.workspaces.purchasing.start_bill')[0]).toMatchObject({
        name: 'PO-2',
        with_bill: 1,
      })
      expect(state2.router.push).toHaveBeenCalledWith({
        name: 'CompraFactura',
        params: { name: 'nueva' },
        query: {
          list: '/compras?segment=por-facturar&foco=PO-2',
          desde: 'PO-2',
          de: 'orden',
        },
      })
    })

    it('a step taken too early says what comes first and offers it', async () => {
      state2.route.query = { foco: 'PO-3' }
      mount()
      await flush()
      press('f')
      await flush()
      expect(calls('doco.workspaces.purchasing.start_bill')).toHaveLength(0)
      expect(state2.toast.error).toHaveBeenCalledWith(
        'Nothing has arrived yet. Receive it first.',
        expect.objectContaining({
          action: expect.objectContaining({ label: 'Receive' }),
        }),
      )
      // A request is prepared as a purchase first: the reason and «Open purchase».
      state2.route.query = { foco: 'MR-1' }
      await flush()
      press('r')
      expect(state2.toast.error).toHaveBeenLastCalledWith(
        'A purchase request becomes a purchase first. Open it to prepare one.',
        expect.objectContaining({
          action: expect.objectContaining({ label: 'Open purchase' }),
        }),
      )
    })

    it('o opens the order’s own review; with a selection, o confirms them in one go', async () => {
      state2.route.query = { foco: 'PO-1' }
      mount()
      await flush()
      press('o')
      await flush()
      expect(state2.router.push).toHaveBeenCalledWith({
        name: 'CompraOrden',
        params: { name: 'PO-1' },
        query: { list: '/compras?foco=PO-1', accion: 'confirmar' },
      })
      press('x')
      press('j')
      press('x')
      await flush()
      expect(root.querySelector('[data-power-bulkbar]')).toBeTruthy()
      press('o')
      await flush()
      expect(root.querySelector('[data-sheet="bulk"]').dataset.rows).toBe('2')
    })

    it('selects only where a bulk action exists («Por comprar»)', async () => {
      state2.route.query = { segment: 'por-recibir', foco: 'PO-3' }
      mount()
      await flush()
      press('x')
      await flush()
      expect(root.querySelector('[data-power-bulkbar]')).toBeNull()
      expect(root.querySelector('input[type="checkbox"]')).toBeNull()
    })

    it('back from Gastos paid in full says the bill is paid, and the URL forgets it', async () => {
      state2.route.query = {
        segment: 'por-facturar',
        foco: 'PO-2',
        done: 'Purchase Invoice:PINV-7',
      }
      mount()
      await flush()
      expect(root.textContent).toContain('Bill PINV-7 paid.')
      expect(state2.route.query).toEqual({
        segment: 'por-facturar',
        foco: 'PO-2',
      })
      expect(
        root.querySelector('[data-row-key="Purchase Order:PO-2"]').className,
      ).toContain('bg-surface-gray-2')
    })

    it('reloads quietly on a live change, and a visit back restores the loaded rows', async () => {
      sessionStorage.setItem(
        listMemoryKey({}),
        JSON.stringify({ top: 0, count: 45 }),
      )
      mount()
      await flush()
      expect(calls('queue')[0]).toMatchObject({ page_length: 45 })
      const live = state2.hub.watches.at(-1)
      expect(live.doctypes).toEqual([
        'Purchase Order',
        'Material Request',
        'Purchase Receipt',
        'Purchase Invoice',
        'Captura Contable',
      ])
      expect(live.options.minIntervalMs).toBeGreaterThanOrEqual(5000)
      live.refetch({ full: true, reason: 'change' })
      await flush()
      expect(calls('queue')).toHaveLength(2)
    })

    it('a live refresh during the first read lets that read paint, then follows it', async () => {
      // The first queue read waits for `answer`; later reads answer at once.
      let answer = null
      const base = state2.api.getMockImplementation()
      state2.api.mockImplementation((method, args) =>
        method === 'queue' && !answer
          ? new Promise((resolve) => (answer = resolve))
          : base(method, args),
      )
      mount()
      await flush()
      expect(calls('queue')).toHaveLength(1)
      // The socket's first connect resyncs while the read is in flight.
      state2.hub.watches.at(-1).refetch({ full: true, reason: 'resync' })
      await flush()
      expect(calls('queue')).toHaveLength(1)
      answer(QUEUE)
      await flush()
      expect(
        root.querySelector('[data-row-key="Purchase Order:PO-1"]'),
      ).not.toBeNull()
      expect(calls('queue')).toHaveLength(2)
    })

    it('lists its keys in the Alt+H sheet; a phone gets its app bar with the queues in sight', async () => {
      state2.mobile.value = true
      mount()
      await flush()
      expect(pageShortcuts.value.extra.map((s) => s.id)).toEqual(
        expect.arrayContaining([
          'compras.confirm',
          'compras.receive',
          'compras.bill',
          'compras.pay',
        ]),
      )
      expect(root.querySelector('[data-power-appbar]').textContent).toContain(
        'To buy',
      )
      const summary = root.querySelector('[data-power-summary]').textContent
      expect(summary).toContain('To receive')
      expect(summary).toContain('Bills')
    })
  })

  describe('Compras chain, pure parts', () => {
    it('says what each step needs first', () => {
      const caps = { confirm: true, receive: true }
      expect(
        rowStep(order('A', { docstatus: 0 }), 'confirm', { caps }).kind,
      ).toBe('go')
      expect(rowStep(order('A'), 'confirm', { caps }).kind).toBe('done')
      expect(
        rowStep(order('A', { docstatus: 0 }), 'receive', { caps }).kind,
      ).toBe('confirm')
      expect(rowStep(order('A'), 'receive', { caps }).kind).toBe('go')
      expect(
        rowStep(order('A'), 'receive', {
          caps,
          scanner: { ready: false, reason: 'El Escáner está desactivado.' },
        }),
      ).toMatchObject({ kind: 'handoff', text: 'El Escáner está desactivado.' })
      expect(rowStep(order('A'), 'receive', { caps: {} }).kind).toBe('handoff')
      expect(rowStep(order('A'), 'bill', { caps }).kind).toBe('receive')
      expect(
        rowStep(order('A', { per_received: 40 }), 'bill', { caps }).kind,
      ).toBe('go')
      expect(
        rowStep(order('A', { per_received: 100, per_billed: 100 }), 'bill', {
          caps,
        }).kind,
      ).toBe('bills')
      expect(rowStep(request('MR'), 'bill', { caps }).kind).toBe('open')
    })

    it('confirms only prepared purchases and says why the rest are left out', () => {
      const plan = bulkConfirmPlan([
        order('A', { docstatus: 0 }),
        order('B'),
        request('MR'),
      ])
      expect(plan.ready.map((r) => r.name)).toEqual(['A'])
      expect(plan.skipped.map((s) => s.row.name)).toEqual(['B', 'MR'])
    })

    it('Escáner returns to the order and the queue it came from', () => {
      const url = new URL(
        scannerReceiptUrl('PR 1', 'PO/1', '/compras?segment=por-recibir'),
        'https://x.test',
      )
      expect(url.pathname).toBe('/scan/docs/PR/PR%201')
      expect(url.searchParams.get('return_to')).toBe(
        '/crm/compras/orden/PO%2F1?list=%2Fcompras%3Fsegment%3Dpor-recibir',
      )
      // A list from elsewhere is never carried.
      expect(
        new URL(
          scannerReceiptUrl('PR', 'PO', '//evil'),
          'https://x.test',
        ).searchParams.get('return_to'),
      ).toBe('/crm/compras/orden/PO')
    })

    it('never claims a reserved combo or a global key', () => {
      const globalKeys = new Set(
        KEYMAP.filter((s) => s.context === 'global').flatMap((s) => s.keys),
      )
      const listKeys = new Set(
        KEYMAP.filter((s) => s.context === 'list').flatMap((s) => s.keys),
      )
      const all = { confirm: true, receive: true }
      const own = [...queueShortcuts(all), ...recordShortcuts(all)]
        .filter((s) => s.id !== 'compras.back')
        .flatMap((s) => s.keys)
      for (const combo of own) {
        expect(RESERVED_COMBOS).not.toContain(combo)
        expect(globalKeys.has(combo)).toBe(false)
        expect(listKeys.has(combo)).toBe(false)
        expect(combo.startsWith('g')).toBe(false)
      }
      for (const s of queueShortcuts(all))
        for (const combo of s.keys) expect(QUEUE_KEYS[combo]).toBeTruthy()
      for (const s of recordShortcuts(all))
        for (const combo of s.keys) expect(RECORD_KEYS[combo]).toBeTruthy()
    })
  })
})
