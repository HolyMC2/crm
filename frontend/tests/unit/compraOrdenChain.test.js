// The purchase order record continues the chain: billing beside receiving
// while goods arrive (and as the next step once they did), the keys of each
// step, the bill made in Gastos with the way back to this order and its
// queue, and the review a list's «O» hands over.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Badge',
    'Button',
    'Dialog',
    'FormControl',
    'call',
    'createResource',
    'getConfig',
    'setConfig',
    'toast',
  ])),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}))

import CompraOrden from '@/pages/CompraOrden.vue'
import { comprasBoot } from '@/composables/useCompras'
import {
  dismissRegistration,
  refuseReceiving,
  registerReceipt,
  registrations,
  retryRegistration,
} from '@/composables/useRecepcion'

const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
const press = (key, extra = {}) =>
  window.dispatchEvent(
    new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...extra,
    }),
  )
const order = (extra = {}, actions = []) => ({
  document: {
    doctype: 'Purchase Order',
    name: 'PO-2',
    party: 'Distribuidora del Pacífico',
    company: 'Tienda',
    schedule_date: '2026-10-15',
    docstatus: 1,
    status: 'To Receive and Bill',
    per_received: 40,
    per_billed: 0,
    billing_pending: true,
    grand_total: 2850,
    currency: 'MXN',
    modified: '2026-10-13 07:00:00',
    ...extra,
  },
  rows: [],
  rows_scope: { total: 0, has_more: false },
  receipts: { rows: [] },
  bills: [],
  actions,
  followups: { rows: [] },
})
const RECEIVE = {
  key: 'receive',
  label: 'Recibir en Escáner',
  allowed: true,
  primary: true,
}
const BILL = {
  key: 'bill',
  label: 'Registrar factura del proveedor',
  allowed: true,
  primary: false,
}
let answers, calls, app, root, router
beforeEach(() => {
  comprasBoot.value = null
  calls = []
  window.__ = (text, values) =>
    String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
  answers = {
    get_capabilities: {
      enabled: true,
      user: 'compras@example.test',
      capabilities: { confirm: true, receive: true },
      scanner: { ready: true },
    },
    order: order({}, [RECEIVE, BILL]),
    companies: [],
    start_bill: { bill: 'PINV-7', order: 'PO-2', reused: false },
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      const method = String(url).split('.').pop()
      const args = init?.body ? JSON.parse(init.body) : {}
      calls.push([method, args])
      const answer =
        typeof answers[method] === 'function'
          ? await answers[method](args)
          : answers[method]
      if (answer?.httpStatus)
        return {
          ok: false,
          status: answer.httpStatus,
          json: async () => ({
            exc_type: 'ValidationError',
            _server_messages: JSON.stringify([
              JSON.stringify({ message: answer.said }),
            ]),
          }),
        }
      return {
        ok: true,
        status: 200,
        json: async () => ({ message: answer ?? [] }),
      }
    }),
  )
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  for (const name of [...registrations.keys()]) dismissRegistration(name)
})

// The server answers when the test says so.
function later() {
  let resolve
  const promise = new Promise((done) => (resolve = done))
  return { promise, resolve }
}

async function mountAt(path) {
  router = createRouter({
    history: createMemoryHistory('/crm'),
    routes: [
      {
        path: '/compras/orden/:name',
        name: 'CompraOrden',
        component: CompraOrden,
        props: true,
      },
      { path: '/compras/nueva', name: 'CompraNueva', component: CompraOrden },
      {
        path: '/contactos',
        name: 'Contactos',
        component: { render: () => null },
      },
      {
        path: '/gastos/factura/:name',
        name: 'GastoFactura',
        component: { render: () => null },
      },
      ...['Compras', 'CompraSolicitud', 'CompraRecepcion', 'Gastos'].map(
        (name) => ({
          path: `/${name}/:name?`,
          name,
          component: { render: () => null },
        }),
      ),
    ],
  })
  router.push(path)
  await router.isReady()
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp({ template: '<RouterView />' })
  app.use(router)
  app.config.globalProperties.__ = window.__
  app.mount(root)
  await flush()
}

describe('purchase order chain', () => {
  it('offers the bill beside receiving; F opens it at the tap while start_bill makes it, and Gastos returns to this order and its queue', async () => {
    const made = later()
    answers.start_bill = async () => {
      await made.promise
      return { bill: 'PINV-7', order: 'PO-2', reused: false }
    }
    await mountAt(
      '/compras/orden/PO-2?list=%2Fcompras%3Fsegment%3Dpor-recibir%26foco%3DPO-2',
    )
    const buttons = [...root.querySelectorAll('button')].map((b) =>
      b.textContent.trim(),
    )
    expect(buttons).toEqual(
      expect.arrayContaining([
        'Recibir en Escáner',
        'Registrar factura del proveedor',
      ]),
    )
    press('f')
    await flush()
    expect(calls.find(([m]) => m === 'start_bill')[1]).toMatchObject({
      name: 'PO-2',
      with_bill: 1,
    })
    // Before start_bill answers: the bill page prepares it from this order.
    expect(router.currentRoute.value.name).toBe('GastoFactura')
    expect(router.currentRoute.value.params.name).toBe('nueva')
    expect(router.currentRoute.value.query).toEqual({
      return_to:
        '/crm/compras/orden/PO-2?list=%2Fcompras%3Fsegment%3Dpor-recibir%26foco%3DPO-2',
      return_label: 'Compras',
      desde: 'PO-2',
      de: 'orden',
    })
    made.resolve()
    await flush()
    const { billedFor } = await import('@/composables/useBillRegistrations')
    billedFor('PO-2')
  })

  it('«Continuar factura» opens the draft already started, with no call', async () => {
    answers.order = order({}, [RECEIVE, { ...BILL, bill: 'PINV-3' }])
    await mountAt('/compras/orden/PO-2')
    press('f')
    await flush()
    expect(calls.some(([m]) => m === 'start_bill')).toBe(false)
    expect(router.currentRoute.value.name).toBe('GastoFactura')
    expect(router.currentRoute.value.params.name).toBe('PINV-3')
  })

  it('a «Facturar» refused after the bill opened says why on the order', async () => {
    const { refuseBilling } = await import('@/composables/useBillRegistrations')
    refuseBilling('PO-2', {
      kind: 'error',
      title: 'Could not finish',
      detail: 'No queda nada por facturar de lo recibido.',
    })
    await mountAt('/compras/orden/PO-2')
    expect(root.querySelector('[role="alert"]').textContent).toContain(
      'No queda nada por facturar de lo recibido.',
    )
  })

  it('back from Gastos paid in full says the bill is paid and links it', async () => {
    answers.order = order({ per_received: 100, per_billed: 100 }, [])
    answers.order.bills = [
      {
        name: 'PINV-7',
        bill_no: 'F-1',
        docstatus: 1,
        outstanding_amount: 2850,
        currency: 'MXN',
      },
    ]
    await mountAt('/compras/orden/PO-2?done=Purchase%20Invoice%3APINV-7')
    expect(root.textContent).toContain('Bill PINV-7 paid.')
    expect(router.currentRoute.value.query.done).toBeUndefined()
    expect(root.querySelector('[data-order-bills]').textContent).toContain(
      'F-1',
    )
  })

  it('the list’s O opens the review of a prepared purchase once', async () => {
    answers.order = order({ docstatus: 0, status: 'Draft' }, [
      {
        key: 'confirm',
        label: 'Revisar y confirmar',
        allowed: true,
        primary: true,
      },
    ])
    await mountAt('/compras/orden/PO-2?accion=confirmar')
    // The review is a sheet (ConfirmSheet): it portals in a few ticks later.
    await flush()
    expect(router.currentRoute.value.query.accion).toBeUndefined()
    expect(
      document.querySelector('[data-testid="documentos-confirm"]')?.textContent,
    ).toContain('Confirm purchase')
  })

  it('«Recibir» opens Recepción at the tap; start_receipt prepares the receipt behind it', async () => {
    const started = later()
    answers.start_receipt = async () => {
      await started.promise
      return { receipt: 'PR-1', order: 'PO-2' }
    }
    answers.order.rows = [
      {
        name: 'poi-1',
        item_code: 'IT-1',
        item_name: 'Pantalla',
        qty: 3,
        received_qty: 1,
        remaining_qty: 2,
        in_receipt_qty: 0,
        uom: 'Nos',
      },
    ]
    await mountAt('/compras/orden/PO-2?list=%2Fcompras%3Fforo%3DPO-2')
    ;[...root.querySelectorAll('button')]
      .find((b) => b.textContent.trim() === 'Recibir en Escáner')
      .click()
    await flush()
    expect(router.currentRoute.value.name).toBe('CompraRecepcion')
    expect(router.currentRoute.value.params.name).toBe('nueva')
    expect(router.currentRoute.value.query).toEqual({
      orden: 'PO-2',
      list: '/compras?foro=PO-2',
    })
    expect(calls.find(([m]) => m === 'start_receipt')[1]).toMatchObject({
      name: 'PO-2',
    })
    started.resolve()
  })

  it('a refused «Recibir» comes back here with the reason', async () => {
    refuseReceiving('PO-2', {
      kind: 'permission',
      title: 'Not allowed',
      detail: 'Escáner no está listo en esta tienda.',
    })
    await mountAt('/compras/orden/PO-2')
    expect(root.querySelector('[role="alert"]').textContent).toContain(
      'Escáner no está listo en esta tienda.',
    )
  })

  it('a receipt confirmed from Recepción reads «registering» here until it posts, then says so', async () => {
    const posting = later()
    answers.submit_doc = async () => {
      await posting.promise
      return { name: 'PR-1', docstatus: 1 }
    }
    answers.order.receipts = {
      rows: [{ name: 'PR-1', docstatus: 0, posting_date: '2026-12-19' }],
    }
    const reading = later()
    const read = answers.order
    answers.order = async () => {
      await reading.promise
      return read
    }
    registerReceipt({ name: 'PR-1', order: 'PO-2' })
    await mountAt('/compras/orden/PO-2')
    // While the order is read, its loading state already says it.
    expect(root.querySelector('[role="status"]').textContent).toContain(
      'Registering the receipt…',
    )
    reading.resolve()
    await flush()
    answers.order = read
    expect(
      root.querySelector('[data-testid="orden-registrando"]').textContent,
    ).toContain('Registering the receipt…')
    expect(root.textContent).toContain('registering')
    const reads = calls.filter(([m]) => m === 'order').length
    posting.resolve()
    await flush()
    expect(root.querySelector('[data-testid="orden-registrando"]')).toBeNull()
    expect(root.textContent).toContain(
      'Receipt PR-1 confirmed. Stock is updated; see what is still missing below.',
    )
    expect(calls.filter(([m]) => m === 'order').length).toBeGreaterThan(reads)
    expect(registrations.has('PR-1')).toBe(false)
  })

  it('a refused receipt says why here and «Try again» sends it again', async () => {
    let tries = 0
    answers.submit_doc = () =>
      ++tries === 1
        ? { httpStatus: 417, said: 'La orden PO-2 ya no admite recepciones.' }
        : { name: 'PR-1', docstatus: 1 }
    answers.doc_detail = { name: 'PR-1', docstatus: 0, lines: [] }
    registerReceipt({ name: 'PR-1', order: 'PO-2' })
    await mountAt('/compras/orden/PO-2')
    const refused = root.querySelector(
      '[data-testid="orden-recepcion-rechazada"]',
    )
    expect(refused.textContent).toContain(
      'The receipt was not confirmed. La orden PO-2 ya no admite recepciones.',
    )
    // «Recibir» already opens that draft: no second way to it.
    expect(refused.querySelector('a')).toBeNull()
    root.querySelector('[data-testid="orden-recepcion-reintentar"]').click()
    await flush()
    expect(calls.filter(([m]) => m === 'submit_doc')).toHaveLength(2)
    expect(root.textContent).toContain('Receipt PR-1 confirmed.')
  })

  it('a refused receipt on an order that takes no more receipts offers to open it', async () => {
    answers.order = order({}, [BILL])
    answers.submit_doc = {
      httpStatus: 417,
      said: 'La orden PO-2 ya no admite recepciones.',
    }
    answers.doc_detail = { name: 'PR-1', docstatus: 0, lines: [] }
    registerReceipt({ name: 'PR-1', order: 'PO-2' })
    await mountAt('/compras/orden/PO-2')
    const link = root.querySelector(
      '[data-testid="orden-recepcion-rechazada"] a',
    )
    expect(link.textContent).toBe('Open receipt')
    expect(link.getAttribute('href')).toContain('PR-1')
  })

  it('a confirmation held by a count that did not save offers no «Try again»; nothing here posts it', async () => {
    answers.doc_detail = { name: 'PR-1', docstatus: 0, lines: [] }
    registerReceipt({
      name: 'PR-1',
      order: 'PO-2',
      after: Promise.reject(new Error('«750A» did not count on Pantalla.')),
    })
    await mountAt('/compras/orden/PO-2')
    const refused = root.querySelector(
      '[data-testid="orden-recepcion-rechazada"]',
    )
    expect(refused.textContent).toContain(
      'The receipt was not confirmed. «750A» did not count on Pantalla.',
    )
    expect(
      root.querySelector('[data-testid="orden-recepcion-reintentar"]'),
    ).toBeNull()
    // «Continuar recepción» opens the draft, read again: no second way to it.
    expect(refused.querySelector('a')).toBeNull()
    retryRegistration('PR-1')
    await flush()
    expect(calls.some(([m]) => m === 'submit_doc')).toBe(false)
    expect(registrations.get('PR-1').state).toBe('failed')
  })

  it('a held confirmation on an order that takes no more receipts opens the receipt to count again', async () => {
    answers.order = order({}, [BILL])
    registerReceipt({
      name: 'PR-1',
      order: 'PO-2',
      after: Promise.reject(new Error('«750A» did not count on Pantalla.')),
    })
    await mountAt('/compras/orden/PO-2')
    const refused = root.querySelector(
      '[data-testid="orden-recepcion-rechazada"]',
    )
    expect(
      root.querySelector('[data-testid="orden-recepcion-reintentar"]'),
    ).toBeNull()
    const link = refused.querySelector('a')
    expect(link.textContent).toBe('Open receipt')
    expect(link.getAttribute('href')).toContain('PR-1')
    expect(calls.some(([m]) => m === 'submit_doc')).toBe(false)
  })

  it('a refused receipt confirmed since (Escáner, Desk) leaves the order', async () => {
    answers.submit_doc = {
      httpStatus: 417,
      said: 'La orden PO-2 ya no admite recepciones.',
    }
    answers.doc_detail = { name: 'PR-1', docstatus: 0, lines: [] }
    registerReceipt({ name: 'PR-1', order: 'PO-2' })
    await flush()
    expect(registrations.get('PR-1').state).toBe('failed')
    answers.order.receipts = {
      rows: [{ name: 'PR-1', docstatus: 1, posting_date: '2026-12-19' }],
    }
    await mountAt('/compras/orden/PO-2')
    expect(
      root.querySelector('[data-testid="orden-recepcion-rechazada"]'),
    ).toBeNull()
    expect(registrations.has('PR-1')).toBe(false)
  })

  it('a «Recibir» refused once the order is already open again shows its reason here', async () => {
    await mountAt('/compras/orden/PO-2')
    expect(root.querySelector('[role="alert"]')).toBeNull()
    refuseReceiving('PO-2', {
      kind: 'permission',
      title: 'Not allowed',
      detail: 'Escáner no está listo en esta tienda.',
    })
    await flush()
    expect(root.querySelector('[role="alert"]').textContent).toContain(
      'Escáner no está listo en esta tienda.',
    )
  })

  it('a step not available here says so instead of doing nothing', async () => {
    const { toast } = await import('frappe-ui')
    answers.order = order({ per_received: 100 }, [])
    await mountAt('/compras/orden/PO-2')
    press('r')
    await flush()
    expect(toast.success).toHaveBeenCalledWith(
      'Nothing left to receive on this purchase.',
    )
    expect(calls.some(([m]) => m === 'start_receipt')).toBe(false)
  })

  it('a purchase received directly on its bill shows the bill in the warehouse instead of Nothing received yet', async () => {
    answers.order = {
      ...order(
        {
          status: 'Completed',
          per_received: 100,
          per_billed: 100,
          billing_pending: false,
        },
        [],
      ),
      summary: {
        per_received: 100,
        ordered_qty: 2,
        received_qty: 2,
        remaining_qty: 0,
      },
      receipts: { rows: [] },
      bills: [
        {
          name: 'ACC-PINV-2026-00084',
          bill_no: 'TI146020581',
          docstatus: 1,
          status: 'Paid',
          posting_date: '2026-12-12',
          update_stock: 1,
          outstanding_amount: 0,
          grand_total: 26569.05,
          currency: 'MXN',
        },
      ],
    }
    await mountAt('/compras/orden/PO-2')
    const almacen = root.querySelector('[data-testid="bill-almacen"]')
    expect(almacen).not.toBeNull()
    expect(almacen.textContent).toContain('TI146020581')
    expect(almacen.textContent).toContain('Received on bill')
    expect(almacen.textContent).not.toContain('Nothing received yet.')
  })

  it('a new purchase asks no company when there is one, and its lines add up as they are typed', async () => {
    answers.get_capabilities = {
      ...answers.get_capabilities,
      default_company: 'Tienda',
      capabilities: { create: true },
    }
    answers.companies = [{ label: 'Tienda', value: 'Tienda' }]
    answers.items = [
      {
        value: 'FUN-A16',
        label: 'Funda A16',
        uom: 'Pieza',
        uoms: [{ uom: 'Pieza', factor: 1 }],
      },
    ]
    await mountAt('/compras/nueva')
    expect(root.querySelector('[data-testid="compra-empresa"]')).toBeNull()
    const add = root.querySelector(
      'input[placeholder="Search item, code or barcode"]',
    )
    add.dispatchEvent(new Event('focus'))
    await flush()
    root
      .querySelector('[role="option"]')
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await flush()
    const line = root.querySelector('[data-compra-linea="FUN-A16"]')
    const [qty, rate] = line.querySelectorAll('input[type="number"]')
    qty.value = '12'
    qty.dispatchEvent(new Event('input'))
    rate.value = '35.5'
    rate.dispatchEvent(new Event('input'))
    await flush()
    expect(line.textContent).toContain('$426.00')
    expect(
      root.querySelector('[data-testid="compra-total"]').textContent,
    ).toContain('$426.00')
    expect(
      root.querySelector('[data-testid="compra-resumen"]').textContent,
    ).toContain('12 pieces')
  })
})
