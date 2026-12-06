// Compras as a power app, mounted with the real page: the URL keeps list and
// focus, the keyboard starts each step of the chain from the list (confirm →
// receive in Escáner → register the supplier's bill) and says what comes first
// when a step is early, several prepared purchases are confirmed in one go,
// a bill registered in Gastos comes back to the same row, live changes reload
// quietly, and a phone gets its own app bar with the queues in sight.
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
    // The sheets' back-button history (ui/sheetHistory) hooks the router.
    beforeEach: vi.fn(() => () => {}),
  }
  return { useRoute: () => state.route, useRouter: () => state.router }
})
// Por comprar's queue listens through the live lists, whose stores need the
// real router; the page's own live reloads are the hub above.
vi.mock('@/composables/liveList', () => ({ useLiveList: () => ({}) }))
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
function sheet(name) {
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
vi.mock('@/components/compras/BulkConfirmSheet.vue', () => sheet('bulk'))
vi.mock('@/components/compras/HandoffDialog.vue', () => sheet('handoff'))
vi.mock('@/composables/useCompras', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    comprasApi: (...args) => state.api(...args),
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
})

import {
  QUEUE_KEYS,
  RECORD_KEYS,
  bulkConfirmPlan,
  listMemoryKey,
  money,
  queueShortcuts,
  recordShortcuts,
  rowStep,
  scannerReceiptUrl,
} from '@/composables/useCompras'
import { pageShortcuts } from '@/composables/shellKeyboard'
import { KEYMAP, RESERVED_COMBOS } from '@/vendor/muelle-shell/contracts'
import Compras from '@/pages/Compras.vue'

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
  state.api.mock.calls.filter(([m]) => m === method).map(([, args]) => args)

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
  state.api.mockReset()
  state.api.mockImplementation(async (method, args) => {
    if (method === 'queue') return QUEUE
    if (method === 'start_receipt') return { receipt: 'PR-9', order: args.name }
    if (method === 'start_bill')
      return { bill: 'PINV-7', order: args.name, reused: false }
    return null
  })
  state.router.push.mockReset()
  state.router.replace.mockClear()
  state.route.name = 'Compras'
  state.route.query = {}
  state.mobile.value = false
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

describe('Compras list as a power app', () => {
  it('reads as a table on a wide screen: one header, a column per fact', async () => {
    state.wide.value = true
    state.route.query = { segment: 'por-recibir' }
    QUEUE.rows = [order('PO-3', { due_date: '2020-01-02' })]
    mount()
    await flush()
    const header = root.querySelector('[data-compras-columnas]')
    expect(header.textContent).toContain('Delivery')
    expect(header.textContent).toContain('Total')
    const row = root.querySelector('[data-compras-fila]')
    const cells = [...row.children].map((cell) => cell.textContent.trim())
    expect(cells[0]).toContain('Proveedor PO-3')
    expect(cells[0]).toContain('PO-3')
    expect(cells[1]).toBe('To receive')
    // Overdue: the delivery says so in its own column.
    expect(cells[2]).toContain('Late')
    expect(cells[4]).toBe(money(500, 'MXN'))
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
    expect(state.router.push).toHaveBeenCalledWith({
      query: expect.objectContaining({ segment: 'por-recibir' }),
    })
  })

  it('j/k move a focus the URL keeps; Enter opens the purchase with a return to the same row', async () => {
    mount()
    await flush()
    press('j')
    press('j')
    await flush()
    expect(state.route.query).toEqual({ foco: 'PO-2' })
    expect(
      root.querySelector('[data-row-key="Purchase Order:PO-2"]').className,
    ).toContain('bg-surface-gray-2')
    press('Enter')
    await flush()
    expect(state.router.push).toHaveBeenCalledWith({
      name: 'CompraOrden',
      params: { name: 'PO-2' },
      query: { list: '/compras?foco=PO-2' },
    })
  })

  it('r receives the focused order in the shell, with the way back to the order and this row', async () => {
    state.route.query = { segment: 'por-recibir', foco: 'PO-3' }
    mount()
    await flush()
    press('r')
    await flush()
    expect(calls('start_receipt')[0]).toMatchObject({ name: 'PO-3' })
    expect(assign).not.toHaveBeenCalled()
    expect(state.router.push).toHaveBeenCalledWith({
      name: 'CompraRecepcion',
      params: { name: 'PR-9' },
      query: {
        orden: 'PO-3',
        list: '/compras?segment=por-recibir&foco=PO-3',
      },
    })
  })

  it('f registers the bill of what arrived, opened inside Compras; back lands on the same row', async () => {
    state.route.query = { segment: 'por-facturar', foco: 'PO-2' }
    mount()
    await flush()
    press('f')
    await flush()
    expect(calls('start_bill')[0]).toMatchObject({ name: 'PO-2' })
    expect(state.router.push).toHaveBeenCalledWith({
      name: 'CompraFactura',
      params: { name: 'PINV-7' },
      query: { list: '/compras?segment=por-facturar&foco=PO-2' },
    })
  })

  it('a step taken too early says what comes first and offers it', async () => {
    state.route.query = { foco: 'PO-3' }
    mount()
    await flush()
    press('f')
    await flush()
    expect(calls('start_bill')).toHaveLength(0)
    expect(state.toast.error).toHaveBeenCalledWith(
      'Nothing has arrived yet. Receive it first.',
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Receive' }),
      }),
    )
    // A request is prepared as a purchase first: the reason and «Open purchase».
    state.route.query = { foco: 'MR-1' }
    await flush()
    press('r')
    expect(state.toast.error).toHaveBeenLastCalledWith(
      'A purchase request becomes a purchase first. Open it to prepare one.',
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Open purchase' }),
      }),
    )
  })

  it('o opens the order’s own review; with a selection, o confirms them in one go', async () => {
    state.route.query = { foco: 'PO-1' }
    mount()
    await flush()
    press('o')
    await flush()
    expect(state.router.push).toHaveBeenCalledWith({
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
    state.route.query = { segment: 'por-recibir', foco: 'PO-3' }
    mount()
    await flush()
    press('x')
    await flush()
    expect(root.querySelector('[data-power-bulkbar]')).toBeNull()
    expect(root.querySelector('input[type="checkbox"]')).toBeNull()
  })

  it('back from Gastos paid in full says the bill is paid, and the URL forgets it', async () => {
    state.route.query = {
      segment: 'por-facturar',
      foco: 'PO-2',
      done: 'Purchase Invoice:PINV-7',
    }
    mount()
    await flush()
    expect(root.textContent).toContain('Bill PINV-7 paid.')
    expect(state.route.query).toEqual({ segment: 'por-facturar', foco: 'PO-2' })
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
    const live = state.hub.watches.at(-1)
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
    const base = state.api.getMockImplementation()
    state.api.mockImplementation((method, args) =>
      method === 'queue' && !answer
        ? new Promise((resolve) => (answer = resolve))
        : base(method, args),
    )
    mount()
    await flush()
    expect(calls('queue')).toHaveLength(1)
    // The socket's first connect resyncs while the read is in flight.
    state.hub.watches.at(-1).refetch({ full: true, reason: 'resync' })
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
    state.mobile.value = true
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
