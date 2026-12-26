import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import CompraOrden from '@/pages/CompraOrden.vue'
import CompraSolicitud from '@/pages/CompraSolicitud.vue'
import CompraEnLineaDetalle from '@/pages/CompraEnLineaDetalle.vue'
import CompraEnLinea from '@/pages/CompraEnLinea.vue'
import { pull as enLineaPull } from '@/composables/useComprasEnLinea'
import OrdenMasDatos from '@/components/compras/OrdenMasDatos.vue'
import {
  comprasBoot,
  forgetCompanyData,
  forgetSupplierData,
  money,
  moreFrom,
  morePayload,
  moreValues,
} from '@/composables/useCompras'
import { formatDay } from '@/utils/contactos'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ApprovalAsk from '@/components/pendientes/ApprovalAsk.vue'
import ApprovalList from '@/components/pendientes/ApprovalList.vue'
import GastoFactura from '@/pages/GastoFactura.vue'
import { gastosBoot } from '@/composables/useGastos'
import {
  parseQuery,
  referenceTarget,
  segmentEntries,
  toQuery,
} from '@/composables/usePendientes'
import {
  approvalTarget,
  completeTo,
  doneOf,
  listPath,
  ownerReturn,
  requestText,
  rowActions,
  decisionArgs,
} from '@/composables/useAprobaciones'
import CompraEnvio from '@/pages/CompraEnvio.vue'
import {
  addStep,
  blankRule,
  chargeFor,
  chargeRange,
  chargeSummary,
  currencySymbol,
  normalizeState,
  pickHint,
  rangeRows,
  removeStep,
  ruleForm,
  ruleMissing,
  rulePayload,
  ruleShape,
  stateChip,
  stateTitle,
  stepLines,
} from '@/composables/useEnvios'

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

// A confirmed purchase changes like Desk's Purchase Order does: its lines
// («Cambiar artículos», never under what arrived), the supplier's confirmation
// and the delivery date, and its state (hold with a reason, resume, close,
// re-open); a draft's «Más datos» takes Desk's order data (contact, addresses,
// currency, price list, project, cost center, incoterm).
describe('compraOrdenCambios', () => {
  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const ROWS = [
    {
      name: 'r1',
      item_code: 'FUNDA-A17',
      item_name: 'Funda A17',
      qty: 3,
      uom: 'Pza',
      stock_uom: 'Pza',
      rate: 100,
      price_list_rate: 100,
      discount_percentage: 0,
      amount: 300,
      received_qty: 1,
      remaining_qty: 2,
      billed_amt: 0,
      removable: false,
    },
    {
      name: 'r2',
      item_code: 'MICA-A17',
      item_name: 'Mica A17',
      qty: 2,
      uom: 'Pza',
      stock_uom: 'Pza',
      rate: 40,
      price_list_rate: 40,
      discount_percentage: 0,
      amount: 80,
      received_qty: 0,
      remaining_qty: 2,
      billed_amt: 0,
      removable: true,
    },
  ]

  const change = (key, label, extra = {}) => ({
    key,
    label,
    allowed: true,
    reason: null,
    resolve: null,
    ...extra,
  })

  const order = (extra = {}, changes = []) => ({
    document: {
      doctype: 'Purchase Order',
      name: 'PO-9',
      party: 'Perfeccel',
      supplier: 'PERFECCEL',
      company: 'Tienda',
      schedule_date: '2026-11-20',
      docstatus: 1,
      status: 'To Receive and Bill',
      per_received: 20,
      per_billed: 0,
      grand_total: 380,
      currency: 'MXN',
      company_currency: 'MXN',
      modified: '2026-11-11 10:00:00',
      labels: {},
      restricted: [],
      ...extra,
    },
    rows: ROWS,
    rows_scope: { total: 2, has_more: false },
    receipts: { rows: [] },
    bills: [],
    actions: [],
    changes,
    followups: { rows: [] },
  })

  let answers, calls, app, root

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
      order: order({}, [
        change('lines', 'Cambiar artículos'),
        change('details', 'Confirmación y entrega'),
        change('hold', 'Poner en espera'),
        change('close', 'Cerrar compra'),
      ]),
      companies: [],
      update_lines: { name: 'PO-9', docstatus: 1, modified: 'x' },
      change_status: { name: 'PO-9', docstatus: 1, modified: 'x' },
      save_confirmed: { name: 'PO-9', docstatus: 1, modified: 'x' },
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = String(url).split('.').pop()
        calls.push([method, init?.body ? JSON.parse(init.body) : {}])
        return {
          ok: true,
          status: 200,
          json: async () => ({ message: answers[method] ?? [] }),
        }
      }),
    )
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
  })

  async function mountOrder() {
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        {
          path: '/compras/orden/:name',
          name: 'CompraOrden',
          component: CompraOrden,
          props: true,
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
    router.push('/compras/orden/PO-9')
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ template: '<RouterView />' })
    app.use(router)
    app.config.globalProperties.__ = window.__
    app.mount(root)
    await flush()
  }

  const sent = (method) => calls.filter(([name]) => name === method)

  function type(input, value) {
    input.value = String(value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }

  async function openBolt() {
    const bolt = root.querySelector('[data-testid="documentos-acciones"]')
    bolt.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    bolt.click()
    for (let i = 0; i < 50; i++) {
      await flush()
      if (document.querySelector('[data-testid="acciones"]')) return
    }
  }

  const boltItem = (text) =>
    [...document.querySelectorAll('[data-accion^="paso:"]')].find((el) =>
      el.textContent.includes(text),
    )

  describe('a confirmed purchase', () => {
    it('changes its lines from the hero, never under what arrived', async () => {
      await mountOrder()
      const button = root.querySelector('[data-testid="orden-cambiar-lineas"]')
      expect(button.textContent).toContain('Cambiar artículos')
      button.click()
      await flush()
      const sheet = document.querySelector('[data-testid="cambiar-lineas"]')
      expect(sheet).not.toBeNull()
      const save = document.querySelector('[data-testid="cambiar-guardar"]')
      // Nothing changed yet.
      expect(save.disabled).toBe(true)
      // Only the line nothing arrived for can go.
      expect(
        document.querySelectorAll(
          '[data-testid="cambiar-lineas"] [aria-label^="Remove"]',
        ),
      ).toHaveLength(1)
      expect(sheet.textContent).toContain(
        '1 pza arrived: it cannot go under that.',
      )

      const funda = sheet.querySelector('[data-linea="FUNDA-A17"]')
      const [amount] = funda.querySelectorAll('input')
      type(amount, 0.5)
      await flush()
      expect(funda.textContent).toContain(
        '1 already arrived: put at least that.',
      )
      expect(save.disabled).toBe(true)

      type(amount, 5)
      await flush()
      expect(save.disabled).toBe(false)
      expect(
        document.querySelector('[data-testid="cambiar-total"]').textContent,
      ).toContain('580')
      const before = sent('order').length
      save.click()
      await flush()
      const [, body] = sent('update_lines')[0]
      expect(body.name).toBe('PO-9')
      expect(body.modified).toBe('2026-11-11 10:00:00')
      expect(body.items).toEqual([
        {
          name: 'r1',
          item_code: 'FUNDA-A17',
          qty: 5,
          uom: 'Pza',
          rate: 100,
          discount_percentage: 0,
        },
        {
          name: 'r2',
          item_code: 'MICA-A17',
          qty: 2,
          uom: 'Pza',
          rate: 40,
          discount_percentage: 0,
        },
      ])
      // Saved: the sheet closes and the purchase reads again.
      expect(
        document.querySelector('[data-testid="cambiar-lineas"]'),
      ).toBeNull()
      expect(sent('order').length).toBeGreaterThan(before)
    })

    it('a refusal shows in the sheet, beside what was typed', async () => {
      answers.update_lines = undefined
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url, init) => {
          const method = String(url).split('.').pop()
          calls.push([method, init?.body ? JSON.parse(init.body) : {}])
          if (method === 'update_lines')
            return {
              ok: false,
              status: 417,
              json: async () => ({
                exc_type: 'ValidationError',
                _server_messages: JSON.stringify([
                  JSON.stringify({
                    message: 'No se puede bajar de lo recibido.',
                  }),
                ]),
              }),
            }
          return {
            ok: true,
            status: 200,
            json: async () => ({ message: answers[method] ?? [] }),
          }
        }),
      )
      await mountOrder()
      root.querySelector('[data-testid="orden-cambiar-lineas"]').click()
      await flush()
      const mica = document.querySelector('[data-linea="MICA-A17"]')
      type(mica.querySelectorAll('input')[0], 4)
      await flush()
      document.querySelector('[data-testid="cambiar-guardar"]').click()
      await flush()
      const sheet = document.querySelector('[data-testid="cambiar-lineas"]')
      expect(sheet).not.toBeNull()
      expect(
        sheet.closest('[role="dialog"]')?.textContent ||
          document.body.textContent,
      ).toContain('No se puede bajar de lo recibido.')
    })

    it('goes on hold with its reason from the bolt; resume is one tap', async () => {
      await mountOrder()
      await openBolt()
      boltItem('Poner en espera').click()
      await flush()
      const confirm = document.querySelector('[data-testid="estado-confirmar"]')
      expect(confirm.textContent).toContain('Put on hold')
      expect(confirm.disabled).toBe(true)
      type(document.querySelector('.estado-motivo textarea'), 'Sin existencias')
      await flush()
      expect(confirm.disabled).toBe(false)
      confirm.click()
      await flush()
      const [, body] = sent('change_status')[0]
      expect(body).toMatchObject({
        name: 'PO-9',
        modified: '2026-11-11 10:00:00',
        change: 'hold',
        reason: 'Sin existencias',
      })

      answers.order = order({ status: 'On Hold' }, [
        change('resume', 'Reanudar'),
      ])
      await mountOrder()
      await openBolt()
      boltItem('Reanudar').click()
      await flush()
      expect(sent('change_status').at(-1)[1]).toMatchObject({
        change: 'resume',
        reason: '',
      })
      expect(
        document.querySelector('[data-testid="estado-confirmar"]'),
      ).toBeNull()
    })

    it('a change that is not the worker’s asks someone instead', async () => {
      answers.order = order({}, [
        change('close', 'Cerrar compra', {
          allowed: false,
          reason: 'Solo quien confirma compras cambia su estado.',
          resolve: {
            kind: 'handoff',
            action: 'review',
            label: 'Pedir revisión',
          },
        }),
      ])
      answers.handoff_options = {
        candidates: [{ user: 'gerente@example.test', full_name: 'Gerente' }],
      }
      await mountOrder()
      expect(
        root.querySelector('[data-testid="orden-cambiar-lineas"]'),
      ).toBeNull()
      await openBolt()
      expect(boltItem('Cerrar compra')).toBeUndefined()
      boltItem('Pedir revisión').click()
      await flush()
      expect(sent('change_status')).toHaveLength(0)
      expect(sent('handoff_options').at(-1)[1]).toMatchObject({
        action: 'review',
      })
      expect(document.body.textContent).toContain(
        'Solo quien confirma compras cambia su estado.',
      )
    })

    it('reads the supplier’s confirmation and Desk’s order data in its details', async () => {
      answers.order = order({
        order_confirmation_no: 'PERF-2231',
        order_confirmation_date: '2026-11-11',
        contact_person: 'Ana-PERFECCEL',
        cost_center: 'Tienda - TD',
        currency: 'USD',
        company_currency: 'MXN',
        conversion_rate: 18.5,
        incoterm: 'FOB',
        named_place: 'Manzanillo',
        project: null,
        labels: { contact_person: 'Ana Ruiz', cost_center: 'Tienda' },
        restricted: ['project'],
      })
      await mountOrder()
      const details = root.querySelector('[aria-labelledby="orden-datos"]')
      const text = details.textContent
      expect(text).toContain('PERF-2231')
      expect(text).toContain('Ana Ruiz')
      expect(text).not.toContain('Ana-PERFECCEL')
      expect(text).toContain('FOB, Manzanillo')
      expect(text).toContain('USD, 1 USD =')
      expect(text).toContain('one you cannot see')
    })
  })

  describe('«Más datos» on a draft', () => {
    async function mountMas(props) {
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ render: () => h(OrdenMasDatos, props) })
      app.config.globalProperties.__ = window.__
      app.mount(root)
      await flush()
      root.querySelector('[data-testid="compra-mas-datos"] button').click()
      await flush()
    }

    it('the supplier’s contact waits for the supplier; a hidden value stays', async () => {
      await mountMas({
        values: { ...moreFrom({}), restricted: ['cost_center'] },
        company: 'Tienda',
        supplier: '',
      })
      const contact = root.querySelector('[data-mas-campo="contact_person"]')
      expect(contact.querySelector('input').disabled).toBe(true)
      expect(contact.textContent).toContain('Choose the supplier first.')
      expect(
        root.querySelector('[data-mas-campo="cost_center"]').textContent,
      ).toContain('Set to one you cannot see; it stays as it is.')
      // A currency like the company's asks no rate.
      expect(root.textContent).not.toContain('Exchange rate')
    })

    it('a foreign currency asks its rate', async () => {
      await mountMas({
        values: {
          ...moreFrom({ currency: 'USD', company_currency: 'MXN' }),
        },
        company: 'Tienda',
        supplier: 'PERFECCEL',
      })
      expect(root.textContent).toContain('Exchange rate')
      expect(
        root.querySelector('[data-mas-campo="contact_person"] input').disabled,
      ).toBe(false)
    })
  })

  describe('order data on the wire', () => {
    it('only what the worker changed travels; a hidden value never does', () => {
      const document = {
        contact_person: 'Ana-PERFECCEL',
        cost_center: 'Tienda - TD',
        currency: 'MXN',
        company_currency: 'MXN',
        conversion_rate: 1,
        labels: { contact_person: 'Ana Ruiz' },
        restricted: ['project'],
      }
      const form = {
        ...moreFrom(document),
        more_base: moreValues(moreFrom(document)),
      }
      expect(form.contact_person_label).toBe('Ana Ruiz')
      expect(morePayload(form)).toEqual({})
      form.project = 'PROJ-1'
      form.incoterm = 'FOB'
      expect(morePayload(form)).toEqual({ incoterm: 'FOB' })
      // Another currency drops the old rate: the day's is looked up.
      form.currency = 'USD'
      form.conversion_rate = ''
      expect(morePayload(form)).toMatchObject({
        currency: 'USD',
        conversion_rate: null,
      })
    })

    it('a new supplier drops the old contact without sending it; a new company clears its data', () => {
      const document = {
        contact_person: 'Ana-PERFECCEL',
        supplier_address: 'Bodega-Billing',
        shipping_address: 'Tienda-Shipping',
        cost_center: 'Tienda - TD',
      }
      const form = {
        ...moreFrom(document),
        more_base: moreValues(moreFrom(document)),
      }
      forgetSupplierData(form)
      expect([form.contact_person, form.supplier_address]).toEqual(['', ''])
      expect(morePayload(form)).toEqual({})
      forgetCompanyData(form)
      expect(morePayload(form)).toEqual({
        shipping_address: null,
        cost_center: null,
      })
    })
  })
})

// «Guardar cambios» and «Confirmar compra» answer at the tap: the editor or
// the review closes, the order shows what was asked with «Guardando…» or
// «Confirmando…», and the write's own answer (with_order) paints the order,
// with no read after it. A refusal brings back what was typed, or the review,
// with the server's words.
describe('compraOrdenAlToque', () => {
  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }
  const later = () => {
    let resolve
    const promise = new Promise((done) => (resolve = done))
    return { promise, resolve }
  }
  const line = (extra = {}) => ({
    name: 'r1',
    item_code: 'FUNDA-A17',
    item_name: 'Funda A17',
    qty: 3,
    uom: 'Pza',
    stock_uom: 'Pza',
    conversion_factor: 1,
    rate: 100,
    price_list_rate: 100,
    discount_percentage: 0,
    amount: 300,
    warehouse: 'Tienda - T',
    ...extra,
  })
  const CONFIRM = {
    key: 'confirm',
    label: 'Revisar y confirmar',
    allowed: true,
    primary: true,
  }
  const order = (extra = {}, rows = [line()], actions = [CONFIRM]) => ({
    document: {
      doctype: 'Purchase Order',
      name: 'PO-7',
      party: 'Perfeccel',
      supplier: 'PERFECCEL',
      company: 'Tienda',
      schedule_date: '2026-12-24',
      set_warehouse: 'Tienda - T',
      docstatus: 0,
      status: 'Draft',
      grand_total: 348,
      currency: 'MXN',
      company_currency: 'MXN',
      modified: '2026-12-19 10:00:00',
      can_write: true,
      labels: {},
      restricted: [],
      ...extra,
    },
    rows,
    rows_scope: { total: rows.length, has_more: false },
    receipts: { rows: [] },
    bills: [],
    actions,
    changes: [],
    followups: { rows: [] },
  })
  const confirmed = (extra = {}) =>
    order(
      {
        docstatus: 1,
        status: 'To Receive and Bill',
        modified: '2026-12-19 10:09:00',
        ...extra,
      },
      [line({ received_qty: 0, remaining_qty: 3 })],
      [{ key: 'receive', label: 'Recibir', allowed: true, primary: true }],
    )
  const refusal = (said, exc = 'ValidationError') => ({
    httpStatus: 417,
    exc,
    said,
  })

  let answers, calls, app, root, router

  beforeEach(() => {
    comprasBoot.value = null
    calls = []
    toast.success.mockClear()
    toast.error.mockClear()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
    answers = {
      get_capabilities: {
        enabled: true,
        user: 'compras@example.test',
        capabilities: { confirm: true, receive: true },
        scanner: { ready: true },
      },
      order: order(),
      companies: [],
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
              exc_type: answer.exc,
              _server_messages: answer.said
                ? JSON.stringify([JSON.stringify({ message: answer.said })])
                : undefined,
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
    sessionStorage.clear()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  async function mountAt(path = '/compras/orden/PO-7') {
    router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        {
          path: '/compras/orden/:name',
          name: 'CompraOrden',
          component: CompraOrden,
          props: true,
        },
        {
          path: '/pendientes',
          name: 'Pendientes',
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

  const sent = (method) => calls.filter(([name]) => name === method)
  const status = () =>
    root.querySelector('[data-testid="orden-status"]').textContent.trim()
  const step = (key) => root.querySelector(`[data-step="${key}"]`)

  async function editQty(qty) {
    step('edit').click()
    await flush()
    const input = root.querySelector('[data-compra-linea] input[type="number"]')
    input.value = String(qty)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()
    root.querySelector('[data-testid="compra-guardar"]').click()
    await flush()
  }

  // The review's «Confirmar compra» (ConfirmSheet), once its sheet is up.
  const confirmButton = () =>
    document.querySelector('[data-testid="documentos-confirm"]')
  async function sheetUp() {
    for (let i = 0; i < 20; i++) {
      await flush()
      if (confirmButton()) return confirmButton()
    }
    return null
  }
  async function review() {
    step('confirm').click()
    return sheetUp()
  }

  it('«Guardar cambios» closes the editor at the tap: the order as typed, «Saving…», its device total quiet and no review until save_order answers', async () => {
    const saved = later()
    answers.save_order = async () => {
      await saved.promise
      return {
        name: 'PO-7',
        docstatus: 0,
        modified: '2026-12-19 10:05:00',
        order: order({ grand_total: 464, modified: '2026-12-19 10:05:00' }, [
          line({ qty: 4, amount: 400 }),
        ]),
      }
    }
    await mountAt()
    const reads = sent('order').length
    await editQty(4)
    expect(root.querySelector('[data-testid="compra-guardar"]')).toBeNull()
    expect(status()).toBe('Saving…')
    expect(
      root.querySelector('[data-orden-escribiendo]').textContent,
    ).toContain('Saving…')
    // No purchase is confirmed from a device total.
    expect(step('confirm')).toBeNull()
    const total = root.querySelector('[data-testid="orden-total"]')
    expect(total.hasAttribute('data-provisional')).toBe(true)
    // The last total moved by what the line changed: 348 + (400 − 300).
    expect(total.textContent).toContain(money(448, 'MXN'))
    expect(
      root.querySelector('#orden-items').parentElement.textContent,
    ).toContain('Funda A17')
    saved.resolve()
    await flush()
    expect(sent('save_order')[0][1]).toMatchObject({
      with_order: 1,
      data: expect.objectContaining({ name: 'PO-7' }),
    })
    // The answer is the order: nothing reads it again.
    expect(sent('order')).toHaveLength(reads)
    expect(total.hasAttribute('data-provisional')).toBe(false)
    expect(total.textContent).toContain(money(464, 'MXN'))
    expect(status()).not.toBe('Saving…')
    expect(step('confirm')).toBeTruthy()
    expect(toast.success).toHaveBeenCalledWith('Purchase saved')
  })

  it('a refused save opens the editor again as typed, with the server’s words', async () => {
    const said = later()
    answers.save_order = async () => {
      await said.promise
      return refusal('El periodo de diciembre está cerrado.')
    }
    await mountAt()
    await editQty(4)
    // Closed at the tap; the refusal brings it back.
    expect(root.querySelector('[data-testid="compra-guardar"]')).toBeNull()
    said.resolve()
    await flush()
    expect(root.querySelector('[data-testid="compra-guardar"]')).toBeTruthy()
    expect(
      root.querySelector('[data-compra-linea] input[type="number"]').value,
    ).toBe('4')
    expect(root.querySelector('[role="alert"]').textContent).toContain(
      'El periodo de diciembre está cerrado.',
    )
    expect(status()).not.toBe('Saving…')
  })

  it('a save refused because someone changed the order shows the compare beside what was typed', async () => {
    answers.save_order = refusal(
      'Otro usuario cambió esta compra.',
      'TimestampMismatchError',
    )
    await mountAt()
    answers.order = order({ modified: '2026-12-19 10:07:00' }, [
      line({ qty: 5, amount: 500 }),
    ])
    await editQty(4)
    const compare = root.querySelector('[aria-label="Compare versions"]')
    expect(compare.textContent).toContain('FUNDA-A17×4')
    expect(compare.textContent).toContain('FUNDA-A17×5')
    expect(root.querySelector('[data-testid="compra-guardar"]')).toBeTruthy()
  })

  it('«Confirmar compra» closes the review at the tap, «Confirming…» until confirm_order answers with the order, read no second time', async () => {
    const done = later()
    answers.confirm_order = async () => {
      await done.promise
      return {
        name: 'PO-7',
        docstatus: 1,
        modified: '2026-12-19 10:09:00',
        order: confirmed(),
      }
    }
    await mountAt()
    const reads = sent('order').length
    const confirmNow = await review()
    confirmNow.click()
    await flush()
    expect(confirmButton()).toBeNull()
    expect(status()).toBe('Confirming…')
    expect(
      root.querySelector('[data-orden-escribiendo]').textContent,
    ).toContain('Confirming…')
    expect(step('edit')).toBeNull()
    done.resolve()
    await flush()
    expect(sent('confirm_order')[0][1]).toMatchObject({
      name: 'PO-7',
      modified: '2026-12-19 10:00:00',
      with_order: 1,
    })
    expect(sent('order')).toHaveLength(reads)
    expect(step('receive')).toBeTruthy()
    expect(toast.success).toHaveBeenCalledWith(
      'Purchase confirmed. It now waits in To receive.',
    )
  })

  it('a refused confirmation puts the step back and opens the review again with the server’s words', async () => {
    answers.confirm_order = refusal('Falta almacén destino para confirmar.')
    await mountAt()
    const confirmNow = await review()
    confirmNow.click()
    const again = await sheetUp()
    expect(again.textContent).toContain('Confirm purchase')
    expect(
      document.querySelector('[role="dialog"] [role="alert"]').textContent,
    ).toContain('Falta almacén destino para confirmar.')
    expect(status()).not.toBe('Confirming…')
    expect(step('confirm')).toBeTruthy()
  })

  it('a lost confirmation goes again with its request id, then the order read once says it was confirmed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    answers.confirm_order = { httpStatus: 503 }
    await mountAt()
    const confirmNow = await review()
    confirmNow.click()
    answers.order = confirmed()
    await vi.advanceTimersByTimeAsync(13000)
    await flush()
    const ids = sent('confirm_order').map(([, args]) => args.request_id)
    expect(ids.length).toBeGreaterThan(1)
    expect(new Set(ids).size).toBe(1)
    expect(toast.success).toHaveBeenCalledWith(
      'Purchase confirmed. It now waits in To receive.',
    )
    expect(confirmButton()).toBeNull()
    expect(step('receive')).toBeTruthy()
  })

  it('from Pendientes «Por aprobar» it goes back at the tap; a refusal then says why in a toast that opens the purchase', async () => {
    answers.confirm_order = refusal('No te toca confirmar esta compra.')
    await mountAt(
      '/compras/orden/PO-7?return_to=%2Fcrm%2Fpendientes%3Fvista%3Daprobar',
    )
    const confirmNow = await review()
    confirmNow.click()
    await flush()
    expect(router.currentRoute.value.name).toBe('Pendientes')
    await flush()
    expect(toast.error).toHaveBeenCalledWith(
      'No te toca confirmar esta compra.',
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Open purchase' }),
      }),
    )
  })
})

// Compras' record pages show one record at a time: a late read of the record
// left never paints over the one open, the request's step says what it waits
// for, and an online purchase registers for the shop and undoes.
describe('comprasRegistros', () => {
  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }
  let app, root, router, calls, answers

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
      },
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = String(url).split('.').pop()
        const args = init?.body ? JSON.parse(init.body) : {}
        calls.push([method, args])
        const answer = answers[method]
        const message =
          typeof answer === 'function' ? await answer(args) : answer ?? []
        return { ok: true, status: 200, json: async () => ({ message }) }
      }),
    )
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
  })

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
        {
          path: '/compras/solicitud/:name',
          name: 'CompraSolicitud',
          component: CompraSolicitud,
          props: true,
        },
        {
          path: '/compras/en-linea/:name',
          name: 'CompraEnLineaDetalle',
          component: CompraEnLineaDetalle,
        },
        {
          path: '/compras/en-linea',
          name: 'EnLineaLista',
          component: CompraEnLinea,
        },
        ...[
          'Compras',
          'CompraRecepcion',
          'CompraEnLinea',
          'CompraFactura',
          'Contactos',
          'Gastos',
        ].map((name) => ({
          path: `/${name}/:name?`,
          name,
          component: { render: () => null },
        })),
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
  const sent = (method) => calls.filter(([name]) => name === method)

  const order = (name, item) => ({
    document: {
      doctype: 'Purchase Order',
      name,
      party: 'Perfeccel',
      supplier: 'PERFECCEL',
      company: 'Tienda',
      docstatus: 1,
      status: 'To Receive and Bill',
      per_received: 0,
      per_billed: 0,
      grand_total: 100,
      currency: 'MXN',
      modified: '2026-11-11 10:00:00',
      labels: {},
      restricted: [],
    },
    rows: [
      {
        name: `${name}-r1`,
        item_code: item,
        item_name: item,
        qty: 1,
        uom: 'Pza',
        stock_uom: 'Pza',
        rate: 100,
        amount: 100,
        received_qty: 0,
        remaining_qty: 1,
      },
    ],
    rows_scope: { total: 1, has_more: false },
    receipts: { rows: [] },
    bills: [],
    actions: [],
    changes: [],
    followups: { rows: [] },
  })

  it('an order never shows the lines of the one opened before it', async () => {
    let answerFirst
    answers.order = ({ name }) =>
      name === 'PO-1'
        ? new Promise((resolve) => (answerFirst = resolve))
        : order('PO-2', 'MICA-X')
    await mountAt('/compras/orden/PO-1')
    await router.push('/compras/orden/PO-2')
    await flush()
    expect(root.textContent).toContain('MICA-X')
    answerFirst(order('PO-1', 'FUNDA-A17'))
    await flush()
    expect(root.textContent).toContain('MICA-X')
    expect(root.textContent).not.toContain('FUNDA-A17')
  })

  const request = (over = {}) => ({
    document: {
      doctype: 'Material Request',
      name: 'MR-1',
      title: 'Pantalla Moto G15',
      docstatus: 1,
      per_ordered: 0,
      per_received: 0,
      schedule_date: '2026-12-30',
      modified: '2026-12-01 10:00:00',
    },
    actions: [{ key: 'prepare', allowed: true, label: 'Prepare purchase' }],
    rows: [
      {
        name: 'mr-r1',
        item_code: 'PANT-G15',
        item_name: 'Pantalla Moto G15',
        warehouse: 'Centro',
        qty: 5,
        uom: 'Nos',
        stock_qty: 5,
        stock_uom: 'Nos',
        ordered_qty: 0,
        received_qty: 0,
      },
    ],
    rows_scope: { total: 1 },
    orders: [],
    ...over,
  })
  const step = () =>
    root.querySelector('[data-testid="solicitud-next"] [data-step="prepare"]')

  it('a request without a supplier says so on its step, which takes the worker to the field', async () => {
    answers.request = request()
    answers.suppliers = [{ value: 'SUP-1', label: 'Perfeccel' }]
    await mountAt('/compras/solicitud/MR-1')
    // the line reads in the worker's units, no stored key
    expect(root.textContent).toContain('Ordered 0, received 0 of 5 pzas')
    expect(root.textContent).not.toContain('Nos')
    expect(step().textContent.trim()).toBe('Choose supplier')
    // where the bar leaves room for its icon only, the icon still says supplier
    expect(step().querySelector('.lucide-truck')).not.toBeNull()
    expect(step().disabled).toBe(false)
    // print waits in the bolt, not beside the step
    expect(root.querySelector('[data-step="print"]')).toBeNull()
    step().click()
    await flush()
    const field = root.querySelector('[data-solicitud-proveedor] input')
    expect(document.activeElement).toBe(field)
    const option = root.querySelector('[role="option"]')
    option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await flush()
    expect(step().textContent.trim()).toBe('Prepare purchase')
    expect(step().querySelector('.lucide-shopping-cart')).not.toBeNull()
    expect(sent('prepare_from_request')).toHaveLength(0)
  })

  it('preparing again after a lost answer reuses its request id', async () => {
    answers.request = request()
    answers.suppliers = [{ value: 'SUP-1', label: 'Perfeccel' }]
    let lost = true
    await mountAt('/compras/solicitud/MR-1')
    step().click()
    await flush()
    root
      .querySelector('[role="option"]')
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await flush()
    const fetchOk = globalThis.fetch
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        if (lost && String(url).endsWith('.prepare_from_request')) {
          calls.push(['prepare_from_request', JSON.parse(init.body)])
          throw new TypeError('Failed to fetch')
        }
        return fetchOk(url, init)
      }),
    )
    answers.prepare_from_request = { name: 'PO-9', reused: false }
    step().click()
    await flush()
    expect(root.querySelector('[role="alert"]').textContent).toContain(
      'Check result',
    )
    lost = false
    step().click()
    await flush()
    const [first, second] = sent('prepare_from_request').map(([, a]) => a)
    expect(first).toMatchObject({ material_request: 'MR-1', supplier: 'SUP-1' })
    expect(second.request_id).toBe(first.request_id)
    expect(router.currentRoute.value.name).toBe('CompraOrden')
  })

  it('a request never shows the lines of the one opened before it', async () => {
    let answerFirst
    answers.request = ({ name }) =>
      name === 'MR-1'
        ? new Promise((resolve) => (answerFirst = resolve))
        : request({
            document: { ...request().document, name: 'MR-2', title: 'Mica' },
            rows: [{ ...request().rows[0], item_name: 'Mica A05' }],
          })
    await mountAt('/compras/solicitud/MR-1')
    await router.push('/compras/solicitud/MR-2')
    await flush()
    expect(root.textContent).toContain('Mica A05')
    answerFirst(request())
    await flush()
    expect(root.textContent).toContain('Mica A05')
    expect(root.textContent).not.toContain('Pantalla Moto G15')
  })

  const purchase = (name, item, over = {}) => ({
    compra_mp: name,
    tienda: 'mercadolibre',
    estado_compra: 'por revisar',
    total: 250,
    moneda: 'MXN',
    fecha: '2026-12-10',
    pago: { medio: 'Tarjeta' },
    articulos: [{ nombre: item, cantidad: 1, precio: 250 }],
    ...over,
  })

  it('an online purchase registers for the shop and undoes from its receipt', async () => {
    answers.purchase = ({ name }) =>
      purchase(
        name,
        'Cable USB-C',
        calls.some(([m]) => m === 'apply')
          ? { estado_compra: 'registrada' }
          : {},
      )
    answers.preview = { lines: [{ n: 1, label: 'Cable USB-C, 1 pza' }] }
    answers.apply = {
      receipt: 'Compra registrada',
      action: 'ACT-1',
      state: 'Aplicada',
    }
    answers.undo = { receipt: 'Compra deshecha' }
    await mountAt('/compras/en-linea/MP-1')
    root.querySelector('[data-en-linea-revisar]').click()
    await flush()
    expect(sent('preview')[0][1].tool).toBe('registrar_compra_en_linea')
    document.querySelector('[data-en-linea-aplicar]').click()
    await flush()
    const [apply] = sent('apply')
    expect(apply[1]).toMatchObject({ tool: 'registrar_compra_en_linea' })
    expect(apply[1].request_id).toBeTruthy()
    expect(root.textContent).toContain('Compra registrada')
    root.querySelector('[data-en-linea-deshacer]').click()
    await flush()
    expect(sent('undo')[0][1]).toEqual({ action: 'ACT-1' })
    expect(root.textContent).toContain('Compra deshecha')
  })

  describe('an online purchase registered at the tap', () => {
    const card = () => document.querySelector('[data-en-linea-aplicar]')
    let registered = false
    beforeEach(() => (registered = false))
    async function review() {
      answers.purchase = ({ name }) =>
        purchase(
          name,
          'Cable USB-C',
          registered ? { estado_compra: 'registrada' } : {},
        )
      answers.preview = { lines: [{ n: 1, label: 'Cable USB-C, 1 pza' }] }
      await mountAt('/compras/en-linea/MP-1')
      root.querySelector('[data-en-linea-revisar]').click()
      await flush()
    }

    it('the card closes and the purchase says «guardando» until its receipt', async () => {
      let answer
      answers.apply = () => new Promise((resolve) => (answer = resolve))
      await review()
      card().click()
      await nextTick()
      await vi.waitFor(() => expect(card()).toBeNull())
      expect(
        root.querySelector('[data-en-linea-estado]').textContent.trim(),
      ).toBe('Saving…')
      expect(
        root.querySelector('[data-en-linea-recibo]').textContent,
      ).toContain('Cable USB-C, 1 pza')
      expect(root.querySelector('[data-en-linea-tienda]')).toBeNull()
      registered = true
      answer({
        receipt: 'Compra registrada',
        action: 'ACT-1',
        state: 'Aplicada',
      })
      await flush()
      expect(root.textContent).toContain('Compra registrada')
      // what the purchase became comes from the server: one read after
      expect(sent('purchase')).toHaveLength(2)
      expect(
        root.querySelector('[data-en-linea-estado]').textContent.trim(),
      ).toBe('Registered')
    })

    it('a lost answer sends the card again with the same request id', async () => {
      let lost = true
      const fetch = globalThis.fetch
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url, init) => {
          if (String(url).endsWith('.apply') && lost) {
            lost = false
            calls.push(['apply', JSON.parse(init.body)])
            throw new TypeError('Failed to fetch')
          }
          return fetch(url, init)
        }),
      )
      answers.apply = () => {
        registered = true
        return {
          receipt: 'Compra registrada',
          action: 'ACT-1',
          state: 'Aplicada',
        }
      }
      await review()
      card().click()
      await vi.waitFor(() => expect(sent('apply')).toHaveLength(2), {
        timeout: 4000,
      })
      const [first, second] = sent('apply').map(([, a]) => a.request_id)
      expect(second).toBe(first)
      await vi.waitFor(() =>
        expect(root.textContent).toContain('Compra registrada'),
      )
    })

    it('a refusal opens the card again with the reason', async () => {
      let refuse
      const fetch = globalThis.fetch
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url, init) => {
          if (!String(url).endsWith('.apply')) return fetch(url, init)
          calls.push(['apply', JSON.parse(init.body)])
          await new Promise((resolve) => (refuse = resolve))
          return {
            ok: false,
            status: 417,
            json: async () => ({
              exc_type: 'ValidationError',
              _server_messages: JSON.stringify([
                JSON.stringify({ message: 'La compra ya está registrada.' }),
              ]),
            }),
          }
        }),
      )
      await review()
      card().click()
      await vi.waitFor(() => expect(card()).toBeNull())
      refuse()
      await vi.waitFor(() => expect(card()).not.toBeNull())
      expect(document.body.textContent).toContain(
        'La compra ya está registrada.',
      )
      expect(root.querySelector('[data-en-linea-tienda]')).not.toBeNull()
      expect(
        root.querySelector('[data-en-linea-estado]').textContent.trim(),
      ).toBe('To register')
    })

    // a refusal answered 417 with this reason, once the test lets it go
    function refuseApply(reason) {
      const fetch = globalThis.fetch
      const gate = {}
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url, init) => {
          if (!String(url).endsWith('.apply')) return fetch(url, init)
          calls.push(['apply', JSON.parse(init.body)])
          await new Promise((resolve) => (gate.release = resolve))
          return {
            ok: false,
            status: 417,
            json: async () => ({
              exc_type: 'ValidationError',
              _server_messages: JSON.stringify([
                JSON.stringify({ message: reason }),
              ]),
            }),
          }
        }),
      )
      return gate
    }
    const field = (label) =>
      document.getElementById(
        [...root.querySelectorAll('label')].find(
          (l) => l.textContent.trim() === label,
        ).htmlFor,
      )
    async function pick(label, option) {
      field(label).dispatchEvent(new Event('focus'))
      await flush()
      ;[...document.querySelectorAll('[role="option"]')]
        .find((o) => o.textContent.includes(option))
        .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      await flush()
    }

    it('a refused card keeps the store and the products the worker picked', async () => {
      answers.purchase = ({ name }) => ({
        ...purchase(name, 'Cable USB-C'),
        articulos: [
          {
            nombre: 'Cable USB-C',
            cantidad: 1,
            precio: 250,
            catalogo: { articulo: 'CAB-0', nombre: 'Cable genérico' },
          },
        ],
      })
      answers.preview = { lines: [{ n: 1, label: 'Cable USB-C, 1 pza' }] }
      answers.warehouses = [{ value: 'WH-1', label: 'Centro' }]
      answers.items = [{ value: 'CAB-1', label: 'Cable USB-C negro' }]
      const gate = refuseApply('El almacén no recibe compras.')
      await mountAt('/compras/en-linea/MP-1')
      await pick('Arrives at', 'Centro')
      await pick('Catalog item', 'Cable USB-C negro')
      root.querySelector('[data-en-linea-revisar]').click()
      await flush()
      card().click()
      await vi.waitFor(() => expect(card()).toBeNull())
      gate.release()
      await vi.waitFor(() => expect(card()).not.toBeNull())
      // the read after the refused card has come
      await vi.waitFor(() => expect(sent('purchase')).toHaveLength(2))
      ;[...document.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Cancel')
        .click()
      await flush()
      expect(field('Arrives at').value).toBe('Centro')
      expect(field('Catalog item').value).toBe('Cable USB-C negro')
      root.querySelector('[data-en-linea-revisar]').click()
      await flush()
      expect(sent('preview')[1][1].args).toMatchObject({
        almacen: 'WH-1',
        lineas: [{ articulo: 'CAB-1' }],
      })
    })

    it('a refusal after the worker left the purchase still says why', async () => {
      toast.error.mockClear()
      const gate = refuseApply('La compra ya está registrada.')
      await review()
      card().click()
      await vi.waitFor(() => expect(card()).toBeNull())
      await router.push('/compras/en-linea/MP-2')
      await flush()
      gate.release()
      await vi.waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          'Cable USB-C: La compra ya está registrada.',
        ),
      )
      // the purchase on screen is the other one: no card of MP-1 over it
      expect(card()).toBeNull()
    })

    it('a card that applied nothing says why and gives the form back', async () => {
      answers.apply = {
        receipt:
          'No se registró: el periodo contable de diciembre está cerrado.',
        action: 'ACT-2',
        state: 'Fallida',
      }
      await review()
      card().click()
      // the read after the card
      await vi.waitFor(() => expect(sent('purchase')).toHaveLength(2))
      await flush()
      expect(root.querySelector('[data-en-linea-tienda]')).not.toBeNull()
      expect(
        root.querySelector('[data-en-linea-recibo]').textContent,
      ).toContain('el periodo contable de diciembre está cerrado')
      // nothing was applied: nothing to undo, and the purchase is still to register
      expect(root.querySelector('[data-en-linea-deshacer]')).toBeNull()
      expect(
        root.querySelector('[data-en-linea-estado]').textContent.trim(),
      ).toBe('To register')
    })

    describe('an answer lost through every resend', () => {
      afterEach(() => vi.useRealTimers())
      function loseEveryApply() {
        const fetch = globalThis.fetch
        vi.stubGlobal(
          'fetch',
          vi.fn(async (url, init) => {
            if (!String(url).endsWith('.apply')) return fetch(url, init)
            calls.push(['apply', JSON.parse(init.body)])
            throw new TypeError('Failed to fetch')
          }),
        )
      }
      async function tapAndWait() {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        card().click()
        for (const wait of [0, 1500, 3000, 6000, 0, 0])
          await vi.advanceTimersByTimeAsync(wait)
        vi.useRealTimers()
        await flush()
      }

      it('is decided by a read of the purchase: one that went through is not refused', async () => {
        await review()
        loseEveryApply()
        // the first send went through; only its answer was lost
        registered = true
        await tapAndWait()
        const [first, ...again] = sent('apply').map(([, a]) => a.request_id)
        expect(again).toEqual([first, first, first])
        expect(card()).toBeNull()
        expect(
          root.querySelector('[data-en-linea-estado]').textContent.trim(),
        ).toBe('Registered')
      })

      it('a purchase still to register opens the card again with the same request id', async () => {
        await review()
        loseEveryApply()
        await tapAndWait()
        expect(card()).not.toBeNull()
        expect(
          root.querySelector('[data-en-linea-estado]').textContent.trim(),
        ).toBe('To register')
        const rid = sent('apply')[0][1].request_id
        card().click()
        await flush()
        expect(sent('apply').at(-1)[1].request_id).toBe(rid)
      })
    })

    it('a refused «Deshacer» comes back with the reason', async () => {
      answers.apply = {
        receipt: 'Compra registrada',
        action: 'ACT-1',
        state: 'Aplicada',
      }
      let refuse
      const fetch = globalThis.fetch
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url, init) => {
          if (!String(url).endsWith('.undo')) return fetch(url, init)
          calls.push(['undo', JSON.parse(init.body)])
          await new Promise((resolve) => (refuse = resolve))
          return {
            ok: false,
            status: 417,
            json: async () => ({
              exc_type: 'ValidationError',
              _server_messages: JSON.stringify([
                JSON.stringify({ message: 'La factura ya está pagada.' }),
              ]),
            }),
          }
        }),
      )
      await review()
      registered = true
      card().click()
      const undoButton = () => root.querySelector('[data-en-linea-deshacer]')
      await vi.waitFor(() => expect(undoButton()).not.toBeNull())
      undoButton().click()
      await nextTick()
      // at the tap: the receipt stays, its «Deshacer» goes while it is asked
      expect(undoButton()).toBeNull()
      expect(
        root.querySelector('[data-en-linea-estado]').textContent.trim(),
      ).toBe('Saving…')
      refuse()
      await vi.waitFor(() => expect(undoButton()).not.toBeNull())
      expect(
        root.querySelector('[data-en-linea-recibo] [role=alert]').textContent,
      ).toContain('La factura ya está pagada.')
      expect(
        root.querySelector('[data-en-linea-estado]').textContent.trim(),
      ).toBe('Registered')
    })

    it('a card answered after another purchase opened leaves that purchase’s form alone', async () => {
      let answerApply, answerSecond
      answers.apply = () => new Promise((resolve) => (answerApply = resolve))
      await review()
      card().click()
      await vi.waitFor(() => expect(card()).toBeNull())
      answers.purchase = ({ name }) =>
        name === 'MP-2' && !answerSecond
          ? new Promise((resolve) => (answerSecond = resolve))
          : purchase(name, name === 'MP-2' ? 'Funda A05' : 'Cable USB-C')
      await router.push('/compras/en-linea/MP-2')
      await flush()
      answerApply({
        receipt: 'Compra registrada',
        action: 'ACT-1',
        state: 'Aplicada',
      })
      await flush()
      answerSecond(purchase('MP-2', 'Funda A05'))
      await flush()
      const form = root.querySelector('[data-en-linea-tienda]')
      expect(form.textContent).toContain('Funda A05')
      expect(form.textContent).not.toContain('Cable USB-C')
    })
  })

  describe('«Traer compras» at the tap', () => {
    const bring = () => document.querySelector('[data-en-linea-traer-ahora]')
    const line = () => root.querySelector('[data-en-linea-trayendo]')
    let release
    beforeEach(() => {
      Object.assign(enLineaPull, { state: '', problem: '', runs: 0 })
      answers.bootstrap = { available: true, can_read: true, can_book: true }
      answers.queue = { rows: [], has_more: false }
      answers.preview = { lines: [{ n: 1, label: 'Traer 7 días' }] }
    })
    async function pullNow() {
      await mountAt('/compras/en-linea')
      document.querySelector('[data-en-linea-traer]').click()
      await vi.waitFor(() => expect(bring()?.disabled).toBe(false))
      bring().click()
      await nextTick()
    }

    it('closes the sheet and says what it brings until it ends', async () => {
      answers.apply = () => new Promise((resolve) => (release = resolve))
      await pullNow()
      await vi.waitFor(() => expect(bring()).toBeNull())
      expect(line().textContent).toContain(
        'Bringing purchases from the last 7 days',
      )
      answers.queue = {
        rows: [{ compra: 'MP-9', monto: 120, concepto: 'Funda A05' }],
        has_more: false,
      }
      // the line shows at the tap, before the request it stands for has gone
      await vi.waitFor(() => expect(sent('apply')).toHaveLength(1))
      release({ receipt: 'Se trajeron 1 compras.' })
      await vi.waitFor(() => expect(root.textContent).toContain('Funda A05'))
      expect(line()).toBeNull()
      const [apply] = sent('apply')
      expect(apply[1]).toMatchObject({ tool: 'traer_compras_mercado_libre' })
    })

    it('a refusal stays on that line with «Volver a intentar»', async () => {
      const fetch = globalThis.fetch
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url, init) => {
          if (!String(url).endsWith('.apply')) return fetch(url, init)
          calls.push(['apply', JSON.parse(init.body)])
          return {
            ok: false,
            status: 417,
            json: async () => ({
              exc_type: 'ValidationError',
              _server_messages: JSON.stringify([
                JSON.stringify({ message: 'Mercado Libre no está conectado.' }),
              ]),
            }),
          }
        }),
      )
      await pullNow()
      await vi.waitFor(() =>
        expect(line()?.textContent).toContain(
          'Mercado Libre no está conectado.',
        ),
      )
      line().querySelector('[data-en-linea-reintentar]').click()
      await vi.waitFor(() => expect(sent('apply')).toHaveLength(2))
      const [first, second] = sent('apply').map(([, a]) => a.request_id)
      // a refused pull is asked again as a new request
      expect(second).not.toBe(first)
    })

    it('a refusal is said once, wherever the worker is', async () => {
      toast.error.mockClear()
      let refuse
      const fetch = globalThis.fetch
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url, init) => {
          if (!String(url).endsWith('.apply')) return fetch(url, init)
          calls.push(['apply', JSON.parse(init.body)])
          await new Promise((resolve) => (refuse = resolve))
          return {
            ok: false,
            status: 417,
            json: async () => ({
              exc_type: 'ValidationError',
              _server_messages: JSON.stringify([
                JSON.stringify({ message: 'Mercado Libre no está conectado.' }),
              ]),
            }),
          }
        }),
      )
      await pullNow()
      await vi.waitFor(() => expect(bring()).toBeNull())
      // the list closes before the answer: a toast says it
      await vi.waitFor(() => expect(refuse).toBeTypeOf('function'))
      await router.push('/Compras')
      await flush()
      // on a busy machine the list leaves a few turns later
      await vi.waitFor(() => expect(line()).toBeNull())
      refuse()
      await vi.waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          'Mercado Libre no está conectado.',
        ),
      )
      await router.push('/compras/en-linea')
      await flush()
      expect(line()).toBeNull()
    })

    it('a refusal the list said leaves with it', async () => {
      Object.assign(enLineaPull, {
        state: 'rechazado',
        problem: 'Mercado Libre no está conectado.',
      })
      await mountAt('/compras/en-linea')
      expect(line().textContent).toContain('Mercado Libre no está conectado.')
      await router.push('/Compras')
      await flush()
      await router.push('/compras/en-linea')
      await flush()
      expect(line()).toBeNull()
    })
  })

  it('another online purchase opened on the page reads that one', async () => {
    answers.purchase = ({ name }) =>
      purchase(name, name === 'MP-2' ? 'Funda A05' : 'Cable USB-C')
    await mountAt('/compras/en-linea/MP-1')
    expect(root.textContent).toContain('Cable USB-C')
    await router.push('/compras/en-linea/MP-2')
    await flush()
    expect(sent('purchase').map(([, a]) => a.name)).toEqual(['MP-1', 'MP-2'])
    expect(root.textContent).toContain('Funda A05')
    expect(root.textContent).not.toContain('Cable USB-C')
  })

  it('on a phone the step docks at the thumb and the hero keeps no copy of it', async () => {
    window.innerWidth = 412
    window.dispatchEvent(new Event('resize'))
    try {
      answers.request = request()
      await mountAt('/compras/solicitud/MR-1')
      expect(root.querySelector('[data-testid="solicitud-next"]')).toBeNull()
      const fab = document.querySelector('[data-testid="solicitud-paso"]')
      expect(fab.textContent.trim()).toBe('Choose supplier')
    } finally {
      // back to a desk while mounted, so the phone's parts leave cleanly
      window.innerWidth = 1024
      window.dispatchEvent(new Event('resize'))
      await flush()
    }
  })
})

// A purchase order reads its dates like the rest of the shell («jue, 15 oct»),
// never as raw ISO («entrega 2026-10-15»).
describe('compraOrdenDates', () => {
  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const ORDER = {
    document: {
      doctype: 'Purchase Order',
      name: 'PUR-ORD-2026-00001',
      party: 'Distribuidora Celular del Pacífico',
      company: '_Test Retail MX',
      set_warehouse: 'Stores - _TRMX',
      schedule_date: '2026-10-15',
      docstatus: 1,
      status: 'To Receive and Bill',
      grand_total: 2850,
      currency: 'MXN',
      modified: '2026-10-13 07:00:00',
    },
    rows: [],
    rows_scope: { total: 0, has_more: false },
    receipts: {
      rows: [
        {
          name: 'MAT-PRE-2026-00001',
          docstatus: 1,
          posting_date: '2026-10-14',
        },
      ],
    },
    followups: {
      rows: [
        {
          name: 'TD-1',
          description: 'Llamar al proveedor',
          date: '2026-10-16',
        },
      ],
    },
  }

  let app, root

  beforeEach(() => {
    comprasBoot.value = null
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const method = String(url).split('.').pop()
        const message =
          method === 'get_capabilities'
            ? { enabled: true, user: 'compras@example.test', capabilities: {} }
            : method === 'order'
              ? ORDER
              : []
        return { ok: true, status: 200, json: async () => ({ message }) }
      }),
    )
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    vi.unstubAllGlobals()
  })

  describe('purchase order dates', () => {
    it('shows delivery, receipt and follow-up days in words', async () => {
      const router = createRouter({
        history: createMemoryHistory('/crm'),
        routes: [
          {
            path: '/compras/orden/:name',
            name: 'CompraOrden',
            component: CompraOrden,
            props: true,
          },
          ...[
            'Compras',
            'CompraSolicitud',
            'CompraRecepcion',
            'Contactos',
            'Gastos',
          ].map((name) => ({
            path: `/${name}/:name?`,
            name,
            component: { render: () => null },
          })),
        ],
      })
      router.push('/compras/orden/PUR-ORD-2026-00001')
      await router.isReady()
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ template: '<RouterView />' })
      app.use(router)
      app.config.globalProperties.__ = window.__
      app.mount(root)
      await flush()
      const text = root.textContent
      expect(text).toContain(`delivery ${formatDay('2026-10-15')}`)
      expect(text).toContain(formatDay('2026-10-14'))
      expect(text).toContain(formatDay('2026-10-16'))
      expect(text).not.toMatch(/2026-10-1[456]/)
    })
  })
})

// Pendientes «Por aprobar» / «Esperando respuesta»: URL state, the way into an
// owner screen and back with `done`, and the list and bill screens against a
// mocked doco.pendientes.aprobaciones / doco.workspaces.payables transport.
describe('aprobaciones', () => {
  describe('Aprobaciones URL state', () => {
    it('keeps the approval lists and their kind chip in the URL', () => {
      const state = parseQuery({
        segment: 'approve',
        kind: 'gastos',
        q: 'renta',
      })
      expect(state).toMatchObject({
        segment: 'approve',
        kind: 'gastos',
        q: 'renta',
      })
      expect(toQuery(state)).toEqual({
        segment: 'approve',
        kind: 'gastos',
        q: 'renta',
      })
      expect(parseQuery({ segment: 'waiting' }).segment).toBe('waiting')
      // A kind means nothing outside the approval lists, and junk is dropped.
      expect(
        parseQuery({ segment: 'today', kind: 'gastos' }).kind,
      ).toBeUndefined()
      expect(
        parseQuery({ segment: 'approve', kind: '<script>' }).kind,
      ).toBeUndefined()
    })
    it('shows «Por aprobar» only to possible deciders', () => {
      const values = (caps) => segmentEntries(caps).map((entry) => entry.value)
      expect(values()).not.toContain('approve')
      expect(values()).not.toContain('waiting')
      expect(values({ approve: true, waiting: true }).slice(0, 3)).toEqual([
        'mine',
        'approve',
        'waiting',
      ])
    })
    it('opens bills and purchases in their modules, vacations in Asistencia', () => {
      expect(
        referenceTarget({
          reference_type: 'Purchase Invoice',
          reference_name: 'PI-1',
        }),
      ).toEqual({ to: { name: 'GastoFactura', params: { name: 'PI-1' } } })
      expect(
        referenceTarget({
          reference_type: 'Leave Application',
          reference_name: 'HR-LAP-1',
        }),
      ).toEqual({ href: '/app/asistencia?v=ausencias&request=HR-LAP-1' })
    })
  })

  describe('Into the owner screen and back', () => {
    const state = parseQuery({ segment: 'approve', kind: 'gastos' })
    it('a row opens its owner with the way back to this exact list', () => {
      const target = approvalTarget(
        { url: '/crm/gastos/factura/ACC-PINV-1' },
        state,
      )
      const url = new URL(target.to, 'https://x.invalid')
      expect(url.pathname).toBe('/gastos/factura/ACC-PINV-1')
      expect(url.searchParams.get('return_to')).toBe(
        '/crm/pendientes?segment=approve&kind=gastos',
      )
      expect(url.searchParams.get('return_label')).toBe('To decide')
      const desk = approvalTarget(
        { url: '/app/asistencia?v=ausencias&request=HR-LAP-1' },
        state,
      )
      expect(desk.href).toMatch(
        /^\/app\/asistencia\?v=ausencias&request=HR-LAP-1&/,
      )
      expect(
        new URL(desk.href, 'https://x.invalid').searchParams.get('return_to'),
      ).toBe(listPath(state))
    })
    it('never opens an unsafe or missing target', () => {
      for (const url of [
        'https://evil.invalid/crm/',
        '//evil.invalid/crm/x',
        '/crm/../api/method/x',
        '/api/method/frappe.client.delete',
        '',
        null,
      ])
        expect(approvalTarget({ url }, state), String(url)).toBeNull()
    })
    it('comes back with done, replacing an older one', () => {
      expect(
        completeTo(
          '/crm/pendientes?segment=approve&done=X%3AY',
          'Purchase Invoice',
          'PI 1',
        ),
      ).toBe('/crm/pendientes?segment=approve&done=Purchase+Invoice%3API+1')
      expect(completeTo('https://evil.invalid/crm/', 'A', 'B')).toBeNull()
      expect(doneOf({ done: 'Purchase Invoice:PI 1' })).toEqual({
        doctype: 'Purchase Invoice',
        name: 'PI 1',
      })
      expect(doneOf({ done: 'nothing' })).toBeNull()
    })
    it('reads the way back only inside Muelle, with a short label', () => {
      expect(
        ownerReturn({
          return_to: '/crm/pendientes?segment=approve',
          return_label: 'Por aprobar',
        }),
      ).toEqual({ to: '/crm/pendientes?segment=approve', label: 'Por aprobar' })
      expect(ownerReturn({ return_to: '/crm/hoy' }).label).toBe('Hoy')
      expect(ownerReturn({ return_to: '//evil.invalid/crm/' })).toBeNull()
      expect(ownerReturn({ return_to: '/app/user' })).toBeNull()
    })
    it('says who asked or who decides', () => {
      const row = {
        requested_by_name: 'Ana',
        decider: 'Juan y Pedro',
        requested_at: '',
      }
      expect(requestText(row, 'approve')).toBe('Asked by Ana')
      expect(requestText(row, 'waiting')).toBe('Waiting for Juan y Pedro')
    })
    it('offers «No aprobar» only on a pending ask of mine', () => {
      const keys = (row, segment = 'approve') =>
        rowActions(row, segment).map((action) => action.key)
      expect(keys({ ask: 'T1', state: 'pending' })).toEqual(['decline'])
      expect(keys({ ask: 'T1', state: 'pending', settle: true })).toEqual([
        'settle',
        'decline',
      ])
      expect(keys({ ask: 'T1', state: 'resolved' })).toEqual([])
      expect(keys({ state: 'pending' })).toEqual([])
      expect(
        keys({ ask: 'T1', state: 'pending', guard: { code: 'no_access' } }),
      ).toEqual([])
      expect(keys({ ask: 'T1', state: 'pending' }, 'waiting')).toEqual([])
      // A row its owner decides: approve there, or say no here with a reason.
      const bill = {
        ask: 'T1',
        state: 'pending',
        url: '/crm/gastos/x',
        where: 'Gastos',
      }
      expect(keys(bill)).toEqual(['open', 'decline'])
      expect(rowActions(bill, 'approve')[0].label).toBe('Approve in Gastos')
      expect(keys({ ...bill, guard: { code: 'busy' } })).toEqual(['decline'])
    })
    it('decides a card in place: its options, the recommended first, then «Después»', () => {
      const card = {
        id: 'gastos:Purchase Invoice:F-1:T1',
        act: true,
        state: 'pending',
        ask: 'T1',
        url: '/crm/gastos/x',
        card: {
          snapshot_hash: 'h1',
          options: [
            { key: 'no', label: 'No aprobar', needs: 'reason' },
            { key: 'registrar', label: 'Registrar', recommended: true },
          ],
        },
      }
      const actions = rowActions(card, 'approve')
      expect(actions.map((a) => a.option || a.key)).toEqual([
        'registrar',
        'no',
        'later',
      ])
      expect(actions[0].solid).toBe(true)
      expect(actions[1].needs).toBe('reason')
      // a guarded or settled card goes back to the screen's own actions
      expect(
        rowActions({ ...card, guard: { code: 'busy' } }, 'approve').map(
          (a) => a.key,
        ),
      ).toEqual(['decline'])
      expect(rowActions(card, 'waiting')).toEqual([])
      const args = decisionArgs(card, 'no', 'falta la nota')
      expect(args).toMatchObject({
        card: card.id,
        opcion: 'no',
        nota: 'falta la nota',
        huella: 'h1',
      })
      expect(args.request_id).toBeTruthy()
    })
  })

  const calls = []

  let answers

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((done) => setTimeout(done, 0))
      await nextTick()
    }
  }

  let app, root

  async function mount(path, component, routes = [], socket = null) {
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/pendientes', name: 'Pendientes', component },
        {
          path: '/gastos/factura/:name',
          name: 'GastoFactura',
          component: GastoFactura,
          props: true,
        },
        { path: '/gastos', name: 'Gastos', component: { template: '<div />' } },
        {
          path: '/compras/orden/:name',
          name: 'CompraOrden',
          component: { template: '<div />' },
        },
        ...routes,
      ],
    })
    router.push(path)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ template: '<RouterView />' })
    app.use(router)
    app.config.globalProperties.__ = window.__
    if (socket) app.config.globalProperties.$socket = socket
    app.mount(root)
    await flush()
    return router
  }

  beforeEach(() => {
    calls.length = 0
    gastosBoot.value = null
    sessionStorage.clear()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
    answers = {}
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = String(url).split('.').pop()
        calls.push([method, JSON.parse(init.body)])
        const answer = answers[method]
        return {
          ok: answer !== undefined,
          status: answer !== undefined ? 200 : 417,
          json: async () =>
            answer !== undefined ? { message: answer } : { exc_type: 'x' },
        }
      }),
    )
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    vi.unstubAllGlobals()
  })

  const bill = {
    doctype: 'Purchase Invoice',
    name: 'PI-1',
    title: 'Renta Local · F-77',
    detail: 'Pagar · $1,000.00',
    requested_by: 'ana@example.test',
    requested_by_name: 'Ana',
    requested_at: '2026-10-13 09:00:00',
    url: '/crm/gastos/factura/PI-1',
    state: 'pending',
    guard: null,
    ask: 'TODO-1',
    settle: false,
    kind: 'gastos',
    kind_label: 'Facturas',
  }

  function page(
    rows,
    kinds = [{ key: 'gastos', label: 'Facturas', count: rows.length }],
  ) {
    return {
      view: 'decide',
      kinds,
      rows,
      has_more: false,
      count: { value: rows.length, capped: false },
    }
  }

  const List = {
    components: { ApprovalList },
    template: '<ApprovalList :state="state" />',
    computed: {
      state() {
        return parseQuery(this.$route.query)
      },
    },
  }

  describe('Por aprobar list', () => {
    it('lists what waits on me and opens it with the way back', async () => {
      answers.queue = page([bill])
      await mount('/pendientes?segment=approve', List)
      expect(calls.find(([m]) => m === 'queue')[1]).toMatchObject({
        view: 'decide',
      })
      expect(root.textContent).toContain('Renta Local · F-77')
      expect(root.textContent).toContain('Asked by Ana')
      const link = root.querySelector('a[href*="/gastos/factura/PI-1"]')
      const url = new URL(link.getAttribute('href'), 'https://x.invalid')
      expect(url.searchParams.get('return_to')).toBe(
        '/crm/pendientes?segment=approve',
      )
      const labels = [...root.querySelectorAll('button')].map((b) =>
        b.textContent.trim(),
      )
      expect(labels).toContain("Don't approve")
    })
    it('back from a decided bill: «Listo», the next row and no `done` left in the URL', async () => {
      sessionStorage.setItem(
        'muelle:aprobaciones:opened',
        JSON.stringify({
          key: 'Purchase Invoice:PI-1',
          index: 0,
          title: bill.title,
        }),
      )
      answers.queue = page([{ ...bill, name: 'PI-2', title: 'Luz · F-2' }])
      const router = await mount(
        '/pendientes?segment=approve&done=Purchase%20Invoice%3API-1',
        List,
      )
      expect(root.textContent).toContain(`Done: ${bill.title}`)
      expect(router.currentRoute.value.query).toEqual({ segment: 'approve' })
    })
    it('a kind that failed says so and keeps the rest', async () => {
      answers.queue = page(
        [bill],
        [
          { key: 'gastos', label: 'Facturas', count: 1 },
          { key: 'x', label: 'Vacaciones', count: 0, failed: true },
        ],
      )
      await mount('/pendientes?segment=approve', List)
      expect(root.textContent).toContain('We could not check Vacaciones.')
      expect(root.textContent).toContain('Renta Local · F-77')
    })
    it('an empty list says so and points to what I asked for', async () => {
      answers.queue = page([], [])
      // Its own definition: a spread of List would copy List's compiled render.
      const router = await mount('/pendientes?segment=approve', {
        components: { ApprovalList },
        template: '<ApprovalList :state="state" @segment="go" />',
        computed: {
          state() {
            return parseQuery(this.$route.query)
          },
        },
        methods: {
          go(segment) {
            this.$router.push({ name: 'Pendientes', query: { segment } })
          },
        },
      })
      expect(root.textContent).toContain('You have nothing to approve')
      ;[...root.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'See what you asked for')
        .click()
      await flush()
      expect(router.currentRoute.value.query).toEqual({ segment: 'waiting' })
    })
    it('a settled ask leaves my list with «Quitar de la lista»', async () => {
      answers.queue = page([
        {
          ...bill,
          state: 'resolved',
          guard: {
            code: 'settled',
            message: 'Ya la pagó Pedro.',
            actions: [
              {
                label: 'Quitar de la lista',
                kind: 'call',
                target: 'doco.pendientes.aprobaciones.dismiss',
                args: { todo: 'TODO-1' },
              },
            ],
          },
        },
      ])
      answers.dismiss = { todo: 'TODO-1', status: 'Closed' }
      await mount('/pendientes?segment=approve', List)
      expect(root.textContent).toContain('Ya la pagó Pedro.')
      ;[...root.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Quitar de la lista')
        .click()
      await flush()
      const dismiss = calls.find(([m]) => m === 'dismiss')[1]
      expect(dismiss.todo).toBe('TODO-1')
      expect(dismiss.request_id).toBeTruthy()
    })
  })

  // A decision answers at the tap: the row gives way to what was asked, the
  // write queues behind the others, the line takes the door's answer, and one
  // quiet read follows a run of taps.
  describe('Por aprobar at the tap', () => {
    // every write waits until the test answers it; the queue read answers at once
    let waiting
    const answered = (message) => ({
      ok: true,
      status: 200,
      json: async () => ({ message }),
    })
    const refused = (message, extra = {}) => ({
      ok: false,
      status: 417,
      json: async () => ({
        exc_type: 'ValidationError',
        _server_messages: JSON.stringify([JSON.stringify({ message })]),
        ...extra,
      }),
    })
    const next = (method) => {
      const at = waiting.findIndex((call) => call.method === method)
      expect(at, method).toBeGreaterThanOrEqual(0)
      return waiting.splice(at, 1)[0]
    }
    const sent = (method) => calls.filter(([m]) => m === method)
    // the door's writes, in the order they went (a late call of an earlier screen is not one)
    const DOOR = ['decidir', 'posponer', 'cancelar', 'deshacer', 'decline']
    const writes = (list) => list.filter((m) => DOOR.includes(m))

    beforeEach(() => {
      waiting = []
      vi.stubGlobal(
        'fetch',
        vi.fn((url, init) => {
          const method = String(url).split('.').pop()
          const args = JSON.parse(init.body)
          calls.push([method, args])
          if (method === 'queue' || method === 'counts')
            return Promise.resolve(answered(answers[method]))
          return new Promise((resolve, reject) =>
            waiting.push({ method, args, resolve, reject }),
          )
        }),
      )
    })
    afterEach(() => vi.useRealTimers())

    const card = (n) => ({
      id: `whatsapp:WhatsApp Send Review:W-${n}`,
      doctype: 'WhatsApp Send Review',
      name: `W-${n}`,
      title: `WhatsApp a Cliente ${n}`,
      kind: 'whatsapp',
      kind_label: 'Mensajes',
      requested_by_name: 'Ana',
      requested_at: '2026-12-18 09:00:00',
      url: '/crm/bandeja',
      state: 'pending',
      guard: null,
      act: true,
      card: {
        snapshot_hash: `h${n}`,
        options: [
          { key: 'enviar', label: 'Enviar', effect: 'send', recommended: true },
          { key: 'no', label: 'No enviar', effect: 'write' },
        ],
      },
    })
    const row = (n) =>
      root.querySelector(`[data-row="WhatsApp Send Review:W-${n}"]`)
    const tap = async (n, way = 'yes') => {
      row(n).querySelector(`[data-decide="${way}"]`).click()
      await nextTick()
    }
    // what the line says (its first sentence); the row's whole text has the rest
    const lineText = (n) => row(n).querySelector('p').textContent.trim()
    const rowText = (n) => row(n).textContent.replace(/\s+/g, ' ')
    const order = () =>
      [...root.querySelectorAll('[data-row]')].map((el) => el.dataset.row)

    it('the row gives way to what was asked before the door answers, then takes its answer', async () => {
      answers.queue = page([card(1), card(2)])
      await mount('/pendientes?segment=approve', List)
      await tap(1)
      expect(row(1).hasAttribute('data-approval-recibo')).toBe(true)
      expect(lineText(1)).toBe('Sending: WhatsApp a Cliente 1')
      expect(row(1).querySelector('[data-approval-deshacer]')).toBeNull()
      // the other cards stay live while it saves
      expect(row(2).querySelector('[data-decide="yes"]').disabled).toBe(false)
      const decision = next('decidir')
      expect(decision.args).toMatchObject({
        card: 'whatsapp:WhatsApp Send Review:W-1',
        opcion: 'enviar',
        huella: 'h1',
      })
      expect(decision.args.request_id).toBeTruthy()
      decision.resolve(
        answered({
          accion: 'ACC-1',
          estado: 'En espera',
          recibo: 'Enviar: WhatsApp a Cliente 1',
          ejecutar_en: '2026-12-19 10:00:08',
        }),
      )
      await flush()
      expect(lineText(1)).toContain(
        'It goes out in a moment: WhatsApp a Cliente 1',
      )
      expect(row(1).querySelector('[data-approval-deshacer]')).not.toBeNull()
    })

    it('a run of taps writes in tap order, «Después» included, and reads the list once after it', async () => {
      answers.queue = page([card(1), card(2), card(3)])
      answers.counts = { approve: { value: 3, capped: false } }
      await mount('/pendientes?segment=approve', List)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const reads = sent('queue').length
      await tap(1)
      await tap(2, 'later')
      await tap(3)
      expect(order()).toEqual([
        'WhatsApp Send Review:W-1',
        'WhatsApp Send Review:W-2',
        'WhatsApp Send Review:W-3',
      ])
      expect(lineText(2)).toBe('It comes back tomorrow: WhatsApp a Cliente 2')
      // one write at a time, in the order of the taps
      expect(writes(waiting.map((call) => call.method))).toEqual(['decidir'])
      next('decidir').resolve(answered({ accion: 'A1', estado: 'Aplicada' }))
      await vi.advanceTimersByTimeAsync(0)
      next('posponer').resolve(answered({ card: 'x', hasta: 'manana' }))
      await vi.advanceTimersByTimeAsync(0)
      next('decidir').resolve(answered({ accion: 'A3', estado: 'Aplicada' }))
      await vi.advanceTimersByTimeAsync(0)
      expect(sent('queue').length).toBe(reads)
      await vi.advanceTimersByTimeAsync(800)
      expect(sent('queue').length).toBe(reads + 1)
      expect(sent('queue').at(-1)[1]).toMatchObject({
        start: 0,
        page_length: 30,
      })
      expect(sent('counts')).toEqual([])
      expect(sent('decidir').map(([, args]) => args.card)).toEqual([
        'whatsapp:WhatsApp Send Review:W-1',
        'whatsapp:WhatsApp Send Review:W-3',
      ])
    })

    it('«Deshacer» of a waiting send goes before the taps queued after it', async () => {
      answers.queue = page([card(1), card(2), card(3)])
      await mount('/pendientes?segment=approve', List)
      await tap(1)
      next('decidir').resolve(
        answered({
          accion: 'ACC-1',
          estado: 'En espera',
          ejecutar_en: '2026-12-19 10:00:08',
        }),
      )
      await flush()
      await tap(2)
      await tap(3)
      row(1).querySelector('[data-approval-deshacer]').click()
      await nextTick()
      expect(lineText(1)).toContain('Undoing: WhatsApp a Cliente 1')
      // W-2 is still deciding and W-3 waits behind it: the cancel did not wait
      expect(writes(calls.map(([m]) => m))).toEqual([
        'decidir',
        'decidir',
        'cancelar',
      ])
      const cancel = next('cancelar')
      expect(cancel.args).toEqual({ accion: 'ACC-1' })
      cancel.resolve(answered({ accion: 'ACC-1', estado: 'Cancelada' }))
      await flush()
      // back on the list, live
      expect(row(1).querySelector('[data-approval-card]')).not.toBeNull()
    })

    // a waiting send on W-1, its «Deshacer» tapped
    const waitingSend = async (cards = [card(1)]) => {
      answers.queue = page(cards)
      await mount('/pendientes?segment=approve', List)
      await tap(1)
      next('decidir').resolve(
        answered({
          accion: 'ACC-1',
          estado: 'En espera',
          ejecutar_en: '2026-12-19 10:00:08',
        }),
      )
      await flush()
      row(1).querySelector('[data-approval-deshacer]').click()
      await flush()
    }
    const ALREADY = 'Ya se hizo: usa «Deshacer» en su recibo.'

    it('a cancel that lost the race says it went out, and only that', async () => {
      await waitingSend()
      next('cancelar').resolve(refused(ALREADY))
      await flush()
      expect(lineText(1)).toBe('Already sent: WhatsApp a Cliente 1')
      // the door's sentence points to a «Deshacer» the line does not have
      expect(rowText(1)).not.toContain(ALREADY)
      expect(row(1).querySelector('[data-approval-deshacer]')).toBeNull()
      // not the green check of the worker's own decision: the undo lost
      expect(row(1).querySelector('.lucide-check-circle-2')).toBeNull()
      expect(row(1).querySelector('.lucide-check')).not.toBeNull()
    })

    it('a lost cancel goes once more and stops the send when it answers', async () => {
      await waitingSend()
      next('cancelar').reject(new TypeError('Failed to fetch'))
      await flush()
      // never back to «It goes out in a moment» with «Deshacer» while unsure
      expect(lineText(1)).toBe('Undoing: WhatsApp a Cliente 1')
      expect(row(1).querySelector('[data-approval-deshacer]')).toBeNull()
      next('cancelar').resolve(
        answered({ accion: 'ACC-1', estado: 'Cancelada' }),
      )
      await flush()
      expect(row(1).querySelector('[data-approval-card]')).not.toBeNull()
    })

    it('«Ya se hizo» after a lost cancel waits for the read: listed again, the lost one stopped it', async () => {
      await waitingSend([card(1), card(2)])
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      next('cancelar').reject(new TypeError('Failed to fetch'))
      await vi.advanceTimersByTimeAsync(0)
      next('cancelar').resolve(refused(ALREADY))
      await vi.advanceTimersByTimeAsync(0)
      // no claim before the read: neither «Ya salió» nor the send's line
      expect(lineText(1)).toBe('Undoing: WhatsApp a Cliente 1')
      expect(rowText(1)).not.toContain('Already sent')
      // the read lists W-1 again: the first cancel went through
      await vi.advanceTimersByTimeAsync(800)
      await vi.advanceTimersByTimeAsync(0)
      expect(row(1).querySelector('[data-approval-card]')).not.toBeNull()
    })

    it('«Ya se hizo» after a lost cancel, and the read no longer lists it: it went out', async () => {
      await waitingSend([card(1), card(2)])
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      next('cancelar').reject(new TypeError('Failed to fetch'))
      await vi.advanceTimersByTimeAsync(0)
      next('cancelar').resolve(refused(ALREADY))
      await vi.advanceTimersByTimeAsync(0)
      answers.queue = page([card(2)])
      await vi.advanceTimersByTimeAsync(800)
      await vi.advanceTimersByTimeAsync(0)
      expect(lineText(1)).toBe('Already sent: WhatsApp a Cliente 1')
    })

    it('a cancel lost twice claims nothing and asks again with «Reintentar»', async () => {
      await waitingSend()
      next('cancelar').reject(new TypeError('Failed to fetch'))
      await flush()
      next('cancelar').reject(new TypeError('Failed to fetch'))
      await flush()
      expect(lineText(1)).toBe('Undoing: WhatsApp a Cliente 1')
      expect(rowText(1)).toContain('No answer came back.')
      expect(row(1).querySelector('[data-approval-deshacer]')).toBeNull()
      row(1).querySelector('[data-approval-reintentar]').click()
      await flush()
      const again = next('cancelar')
      expect(again.args).toEqual({ accion: 'ACC-1' })
      again.resolve(answered({ accion: 'ACC-1', estado: 'Cancelada' }))
      await flush()
      expect(row(1).querySelector('[data-approval-card]')).not.toBeNull()
    })

    it('a money «Aprobar» (submit) reads «Approving», only a send reads «Sending»', async () => {
      const pago = card(1)
      pago.card = {
        snapshot_hash: 'h1',
        options: [
          {
            key: 'pagar',
            label: 'Aprobar',
            effect: 'submit',
            money: true,
            recommended: true,
          },
          { key: 'no', label: 'No', effect: 'write' },
        ],
      }
      answers.queue = page([pago, card(2)])
      await mount('/pendientes?segment=approve', List)
      await tap(1)
      expect(lineText(1)).toBe('Approving: WhatsApp a Cliente 1')
      await tap(2)
      expect(lineText(2)).toBe('Sending: WhatsApp a Cliente 2')
    })

    it('the focus on a tapped card moves to its line', async () => {
      answers.queue = page([card(1), card(2)])
      await mount('/pendientes?segment=approve', List)
      const button = row(1).querySelector('[data-decide="yes"]')
      button.focus()
      button.click()
      await flush()
      expect(document.activeElement).toBe(row(1))
      expect(row(1).hasAttribute('data-approval-recibo')).toBe(true)
    })

    it('a refusal puts the row back in its place with the door’s sentence', async () => {
      answers.queue = page([card(1), card(2), card(3)])
      await mount('/pendientes?segment=approve', List)
      await tap(2)
      next('decidir').resolve(
        refused('Vuelve a abrir la tarjeta para decidirla.'),
      )
      await flush()
      expect(order()).toEqual([
        'WhatsApp Send Review:W-1',
        'WhatsApp Send Review:W-2',
        'WhatsApp Send Review:W-3',
      ])
      expect(row(2).querySelector('[data-approval-card]')).not.toBeNull()
      expect(
        row(2).querySelector('[data-approval-motivo]').textContent.trim(),
      ).toBe('Vuelve a abrir la tarjeta para decidirla.')
    })

    // the door's row as mesa answers it after a change: no list fields such as `state`
    const changed = (base) => {
      const door = { ...base, title: `${base.title}, otra versión` }
      delete door.state
      door.card = { ...door.card, snapshot_hash: 'h9' }
      return door
    }
    const CHANGED = 'La tarjeta cambió desde que la viste.'

    it('a card that changed under its filled option comes back as it is now, and «Aplicar así» applies that option', async () => {
      answers.queue = page([card(1)])
      await mount('/pendientes?segment=approve', List)
      await tap(1)
      next('decidir').resolve(refused(CHANGED, { tarjeta: changed(card(1)) }))
      await flush()
      expect(row(1).querySelector('[data-decide-diff]')).not.toBeNull()
      expect(row(1).textContent).toContain('otra versión')
      row(1).querySelector('[data-decide="apply-changed"]').click()
      await flush()
      expect(next('decidir').args).toMatchObject({
        opcion: 'enviar',
        huella: 'h9',
      })
    })

    it('a card that changed under «No» comes back live with the door’s sentence, never with a filled «Aplicar así»', async () => {
      answers.queue = page([card(1)])
      await mount('/pendientes?segment=approve', List)
      await tap(1, 'no')
      const decision = next('decidir')
      expect(decision.args.opcion).toBe('no')
      decision.resolve(refused(CHANGED, { tarjeta: changed(card(1)) }))
      await flush()
      expect(row(1).querySelector('[data-decide-diff]')).toBeNull()
      expect(row(1).querySelector('[data-decide="apply-changed"]')).toBeNull()
      expect(row(1).querySelector('[data-decide="yes"]')).not.toBeNull()
      expect(row(1).textContent).toContain('otra versión')
      expect(
        row(1).querySelector('[data-approval-motivo]').textContent.trim(),
      ).toBe(CHANGED)
    })

    it('a card that changed under a reason comes back live and the reason opens again with the words', async () => {
      const ask = card(1)
      ask.card = {
        snapshot_hash: 'h1',
        options: [
          { key: 'enviar', label: 'Enviar', effect: 'send', recommended: true },
          {
            key: 'rechazar',
            label: 'Rechazar',
            effect: 'write',
            needs: 'reason',
          },
        ],
      }
      answers.queue = page([ask])
      await mount('/pendientes?segment=approve', List)
      await tap(1, 'no')
      await flush()
      const reason = document.body.querySelector('textarea')
      reason.value = 'No es la foto'
      reason.dispatchEvent(new Event('input'))
      await flush()
      ;[...document.body.querySelectorAll('button')]
        .filter((b) => b.textContent.trim() === "Don't approve")
        .at(-1)
        .click()
      await flush()
      const decision = next('decidir')
      expect(decision.args).toMatchObject({
        opcion: 'rechazar',
        nota: 'No es la foto',
      })
      decision.resolve(refused(CHANGED, { tarjeta: changed(ask) }))
      await flush()
      expect(row(1).querySelector('[data-decide="apply-changed"]')).toBeNull()
      expect(row(1).textContent).toContain('otra versión')
      expect(document.body.querySelector('textarea').value).toBe(
        'No es la foto',
      )
      expect(document.body.textContent).toContain(CHANGED)
    })

    describe('after the list has left', () => {
      beforeEach(() => {
        toast.error.mockClear()
        toast.success.mockClear()
      })
      const leave = () => {
        app.unmount()
        app = null
      }
      // the undo toast offered last: its text, and its «Deshacer» tapped
      const undoToast = async () => {
        const [message, options] = toast.success.mock.calls.at(-1)
        expect(options.action.label).toBe('Undo')
        options.action.onClick()
        await flush()
        return message
      }

      it('a waiting send’s «Deshacer» goes on in the undo toast when the list changes', async () => {
        answers.queue = page([card(1), card(2)])
        const router = await mount('/pendientes?segment=approve', List)
        await tap(1)
        next('decidir').resolve(
          answered({
            accion: 'ACC-1',
            estado: 'En espera',
            ejecutar_en: '2026-12-19 10:00:08',
          }),
        )
        await flush()
        await router.replace('/pendientes?segment=approve&q=cliente')
        await flush()
        expect(row(1).hasAttribute('data-approval-recibo')).toBe(false)
        expect(await undoToast()).toBe(
          'It goes out in a moment: WhatsApp a Cliente 1',
        )
        expect(next('cancelar').args).toEqual({ accion: 'ACC-1' })
      })

      it('a send that answers «En espera» after the list left offers its «Deshacer» in a toast', async () => {
        answers.queue = page([card(1)])
        await mount('/pendientes?segment=approve', List)
        await tap(1)
        leave()
        next('decidir').resolve(
          answered({
            accion: 'ACC-1',
            estado: 'En espera',
            ejecutar_en: '2026-12-19 10:00:08',
          }),
        )
        await flush()
        expect(await undoToast()).toBe(
          'It goes out in a moment: WhatsApp a Cliente 1',
        )
        const cancel = next('cancelar')
        expect(cancel.args).toEqual({ accion: 'ACC-1' })
        cancel.resolve(refused(ALREADY))
        await flush()
        expect(toast.error).toHaveBeenCalledWith(
          'Already sent: WhatsApp a Cliente 1',
        )
      })

      it('a refusal says so in a toast', async () => {
        answers.queue = page([card(1)])
        await mount('/pendientes?segment=approve', List)
        await tap(1)
        leave()
        next('decidir').resolve(
          refused('Vuelve a abrir la tarjeta para decidirla.'),
        )
        await flush()
        expect(toast.error).toHaveBeenCalledWith(
          'Vuelve a abrir la tarjeta para decidirla.',
        )
      })

      it('a decision that did not go through says so in a toast', async () => {
        answers.queue = page([card(1)])
        await mount('/pendientes?segment=approve', List)
        await tap(1)
        leave()
        next('decidir').resolve(
          answered({
            accion: 'ACC-1',
            estado: 'Fallida',
            recibo: 'El cliente bloqueó el número',
          }),
        )
        await flush()
        expect(toast.error).toHaveBeenCalledWith(
          'It did not go through: El cliente bloqueó el número',
        )
      })

      it('a lost answer says so in a toast whose «Reintentar» sends the same request', async () => {
        answers.queue = page([card(1)])
        await mount('/pendientes?segment=approve', List)
        await tap(1)
        leave()
        next('decidir').reject(new TypeError('Failed to fetch'))
        await flush()
        next('decidir').reject(new TypeError('Failed to fetch'))
        await flush()
        const [message, options] = toast.error.mock.calls.at(-1)
        expect(message).toBe('No answer came back: WhatsApp a Cliente 1')
        expect(options.action.label).toBe('Retry')
        options.action.onClick()
        await flush()
        next('decidir').resolve(
          answered({ accion: 'ACC-1', estado: 'Aplicada' }),
        )
        await flush()
        const ids = new Set(sent('decidir').map(([, args]) => args.request_id))
        expect(sent('decidir').length).toBe(3)
        expect(ids.size).toBe(1)
      })
    })

    it('a lost answer goes again with the same request id, then waits for «Reintentar» with it', async () => {
      answers.queue = page([card(1)])
      await mount('/pendientes?segment=approve', List)
      await tap(1)
      next('decidir').reject(new TypeError('Failed to fetch'))
      await flush()
      next('decidir').reject(new TypeError('Failed to fetch'))
      await flush()
      // never put back as if refused: the decision may have gone through
      expect(row(1).hasAttribute('data-approval-recibo')).toBe(true)
      expect(rowText(1)).toContain('No answer came back.')
      row(1).querySelector('[data-approval-reintentar]').click()
      await flush()
      next('decidir').resolve(
        answered({ accion: 'ACC-1', estado: 'Aplicada', recibo: 'Enviado' }),
      )
      await flush()
      const ids = new Set(sent('decidir').map(([, args]) => args.request_id))
      expect(sent('decidir').length).toBe(3)
      expect(ids.size).toBe(1)
      expect(lineText(1)).toBe('Enviado')
    })

    it('a replayed receipt still «Aplicando» keeps what was asked until the event says how it ended', async () => {
      const handlers = {}
      answers.queue = page([card(1)])
      await mount('/pendientes?segment=approve', List, [], {
        on: (event, run) => (handlers[event] = run),
        off: () => {},
      })
      await tap(1)
      next('decidir').reject(new TypeError('Failed to fetch'))
      await flush()
      next('decidir').resolve(
        answered({
          accion: 'ACC-1',
          estado: 'Aplicando',
          recibo: 'Enviar: WhatsApp a Cliente 1',
        }),
      )
      await flush()
      expect(lineText(1)).toBe('Sending: WhatsApp a Cliente 1')
      expect(row(1).querySelector('.lucide-loader-circle')).not.toBeNull()
      expect(row(1).querySelector('[data-approval-deshacer]')).toBeNull()
      handlers.mesa_decision({
        accion: 'ACC-1',
        estado: 'Aplicada',
        recibo: 'Enviado: WhatsApp a Cliente 1',
      })
      await flush()
      expect(lineText(1)).toBe('Enviado: WhatsApp a Cliente 1')
      expect(row(1).querySelector('.lucide-loader-circle')).toBeNull()
    })

    it('«No aprobar» closes at the tap and opens again with the words and why when refused', async () => {
      answers.queue = page([bill])
      await mount('/pendientes?segment=approve', List)
      const find = (text) =>
        [...document.body.querySelectorAll('button')].filter(
          (b) => b.textContent.trim() === text,
        )
      find("Don't approve")[0].click()
      await flush()
      const reason = document.body.querySelector('textarea')
      reason.value = 'Falta el XML'
      reason.dispatchEvent(new Event('input'))
      await flush()
      find("Don't approve").at(-1).click()
      await nextTick()
      await nextTick()
      // closed before the door answers (it leaves with its transition)
      const dialogs = () =>
        [...document.body.querySelectorAll('[role="dialog"]')].map((d) =>
          d.getAttribute('data-state'),
        )
      expect(dialogs()).not.toContain('open')
      // while it leaves it looks as it did at the tap: the title and the words stay
      const leaving = document.body.querySelector('[role="dialog"]')
      expect(leaving.textContent).toContain('Renta Local · F-77')
      expect(leaving.querySelector('textarea').value).toBe('Falta el XML')
      expect(
        root.querySelector('[data-row="Purchase Invoice:PI-1"]').textContent,
      ).toContain('Declining: Renta Local · F-77')
      const decline = next('decline')
      expect(decline.args).toMatchObject({
        todo: 'TODO-1',
        reason: 'Falta el XML',
      })
      decline.resolve(refused('Esta solicitud ya se contestó.'))
      await flush()
      expect(dialogs()).toContain('open')
      expect(document.body.querySelector('textarea').value).toBe('Falta el XML')
      expect(document.body.textContent).toContain(
        'Esta solicitud ya se contestó.',
      )
    })
  })

  describe('Por aprobar at the tap: two reasons', () => {
    let waiting
    beforeEach(() => {
      waiting = []
      vi.stubGlobal(
        'fetch',
        vi.fn((url, init) => {
          const method = String(url).split('.').pop()
          calls.push([method, JSON.parse(init.body)])
          if (method === 'queue' || method === 'counts')
            return Promise.resolve({
              ok: true,
              status: 200,
              json: async () => ({ message: answers[method] }),
            })
          return new Promise((resolve) =>
            waiting.push({ method, args: JSON.parse(init.body), resolve }),
          )
        }),
      )
    })

    it('a refused «No aprobar» never takes over another row’s open dialog: its words wait on its row', async () => {
      const other = {
        ...bill,
        name: 'PI-2',
        title: 'Luz · F-78',
        ask: 'TODO-2',
      }
      answers.queue = page([bill, other])
      await mount('/pendientes?segment=approve', List)
      const decline = (name) =>
        [
          ...root
            .querySelector(`[data-row="Purchase Invoice:${name}"]`)
            .querySelectorAll('button'),
        ]
          .find((b) => b.textContent.trim() === "Don't approve")
          .click()
      const dialog = () => document.body.querySelector('[role="dialog"]')
      const write = async (text) => {
        const reason = document.body.querySelector('textarea')
        reason.value = text
        reason.dispatchEvent(new Event('input'))
        await flush()
      }
      const submit = async () => {
        ;[...document.body.querySelectorAll('button')]
          .filter((b) => b.textContent.trim() === "Don't approve")
          .at(-1)
          .click()
        await flush()
      }
      decline('PI-1')
      await flush()
      await write('Falta el XML')
      await submit()
      decline('PI-2')
      await flush()
      await write('No es de este mes')
      // PI-1's decline is refused while PI-2's dialog is open
      waiting.shift().resolve({
        ok: false,
        status: 417,
        json: async () => ({
          exc_type: 'ValidationError',
          _server_messages: JSON.stringify([
            JSON.stringify({ message: 'Esta solicitud ya se contestó.' }),
          ]),
        }),
      })
      await flush()
      expect(dialog().getAttribute('data-state')).toBe('open')
      expect(dialog().textContent).toContain('Luz · F-78')
      expect(dialog().textContent).not.toContain(
        'Esta solicitud ya se contestó.',
      )
      expect(document.body.querySelector('textarea').value).toBe(
        'No es de este mes',
      )
      expect(
        root
          .querySelector(
            '[data-row="Purchase Invoice:PI-1"] [data-approval-motivo]',
          )
          .textContent.trim(),
      ).toBe('Esta solicitud ya se contestó.')
      await submit()
      expect(waiting.at(-1).args).toMatchObject({
        todo: 'TODO-2',
        reason: 'No es de este mes',
      })
      // PI-1's next «No aprobar» opens with its words and why
      decline('PI-1')
      await flush()
      expect(document.body.querySelector('textarea').value).toBe('Falta el XML')
      expect(dialog().textContent).toContain('Renta Local · F-77')
      expect(dialog().textContent).toContain('Esta solicitud ya se contestó.')
    })
  })

  describe('A bill opened from Por aprobar', () => {
    beforeEach(() => {
      answers.get_capabilities = {
        enabled: true,
        user: 'juan@example.test',
        today: '2026-10-13',
        capabilities: { read: true, pay: true },
      }
      answers.invoice = {
        document: {
          doctype: 'Purchase Invoice',
          name: 'PI-1',
          party: 'Renta Local',
          currency: 'MXN',
          total: 1000,
          paid: 0,
          outstanding_amount: 1000,
          docstatus: 1,
          modified: '2026-10-13 10:00:00',
          items: [],
          item_count: 0,
        },
        schedule: [],
        orders: [],
        payments: [],
        assignments: [],
        actions: [{ key: 'pay', allowed: true }],
      }
      answers.asks = {
        asks: [
          {
            todo: 'TODO-1',
            kind: 'gastos.pay',
            requested_by_name: 'Ana',
            requested_at: '2026-10-13 09:00:00',
            text: 'Pagar la factura PI-1 de Renta Local',
            note: 'Vence mañana',
          },
        ],
      }
    })
    const opened =
      '/gastos/factura/PI-1?return_to=%2Fcrm%2Fpendientes%3Fsegment%3Dapprove&return_label=Por+aprobar'

    it('shows who asked, and «Volver a Por aprobar» goes back without deciding', async () => {
      const router = await mount(opened, List)
      expect(root.textContent).toContain(
        'Ana asked you: Pagar la factura PI-1 de Renta Local',
      )
      expect(root.textContent).toContain('Vence mañana')
      // The bill's bar: its back arrow names where it goes.
      const backButton = root.querySelector(
        '[data-appbar-back][aria-label="Back to Por aprobar"]',
      )
      backButton.click()
      await flush()
      expect(router.currentRoute.value.fullPath).toBe(
        '/pendientes?segment=approve',
      )
    })
    it('«No aprobar» needs a reason, then goes back with done', async () => {
      answers.decline = { todo: 'TODO-1', status: 'Cancelled' }
      const router = await mount(opened, List)
      const find = (text) =>
        [...document.body.querySelectorAll('button')].find(
          (b) => b.textContent.trim() === text,
        )
      find("Don't approve").click()
      await flush()
      const dialogButtons = [
        ...document.body.querySelectorAll('button'),
      ].filter((b) => b.textContent.trim() === "Don't approve")
      dialogButtons.at(-1).click()
      await flush()
      expect(calls.some(([m]) => m === 'decline')).toBe(false)
      expect(document.body.textContent).toContain(
        'Write why, so they know what to change.',
      )
      const reason = document.body.querySelector('textarea')
      reason.value = 'Falta el XML'
      reason.dispatchEvent(new Event('input'))
      await flush()
      ;[...document.body.querySelectorAll('button')]
        .filter((b) => b.textContent.trim() === "Don't approve")
        .at(-1)
        .click()
      await flush()
      const decline = calls.find(([m]) => m === 'decline')[1]
      expect(decline).toMatchObject({ todo: 'TODO-1', reason: 'Falta el XML' })
      expect(router.currentRoute.value.query).toEqual({
        segment: 'approve',
        done: 'Purchase Invoice:PI-1',
      })
    })
  })

  describe('A purchase to review (review F4)', () => {
    const review = {
      todo: 'TODO-9',
      kind: 'compras.review',
      requested_by_name: 'Ana',
      requested_at: '2026-10-13 09:00:00',
      text: 'Revisar la compra PO-1',
      note: 'No llegó completa',
    }
    async function banner(asks) {
      answers.asks = { asks }
      const settled = vi.fn()
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp(ApprovalAsk, {
        doctype: 'Purchase Order',
        name: 'PO-1',
        settleKinds: ['compras.review'],
        settleLabel: 'Reviewed',
        onSettled: settled,
      })
      app.config.globalProperties.__ = window.__
      app.mount(root)
      await flush()
      return settled
    }
    const find = (text) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === text,
      )

    it('«Revisada» answers the review without confirming the purchase', async () => {
      answers.settle = { todo: 'TODO-9', status: 'Closed' }
      const settled = await banner([review])
      expect(root.textContent).toContain(
        'Ana asked you: Revisar la compra PO-1',
      )
      find('Reviewed').click()
      await flush()
      const call = calls.find(([m]) => m === 'settle')[1]
      expect(call.todo).toBe('TODO-9')
      expect(call.request_id).toBeTruthy()
      expect(calls.some(([m]) => m === 'confirm_order')).toBe(false)
      expect(settled).toHaveBeenCalledWith(
        expect.objectContaining({ todo: 'TODO-9' }),
      )
      expect(root.querySelector('[data-approval-ask]')).toBeNull()
    })
    it('a refused answer stays on screen with the reason, and the ask with it', async () => {
      const settled = await banner([review])
      find('Reviewed').click()
      await flush()
      expect(settled).not.toHaveBeenCalled()
      expect(
        root.querySelector('[data-approval-ask] [role="alert"]'),
      ).not.toBeNull()
      expect(find('Reviewed')).toBeDefined()
    })
    it('an ask to confirm has no «Revisada»: confirming is the answer', async () => {
      await banner([{ ...review, kind: 'compras.confirm' }])
      expect(find('Reviewed')).toBeUndefined()
      expect(find("Don't approve")).toBeDefined()
    })
  })

  describe('es-MX catalog', () => {
    it('has an entry for every string the approval screens show', () => {
      const here = dirname(fileURLToPath(import.meta.url))
      const po = readFileSync(
        resolve(here, '../../../crm/locale/es.po'),
        'utf8',
      )
      const catalog = new Set(
        [
          ...po.matchAll(
            /^msgid "((?:[^"\\]|\\.)*)"\nmsgstr "(?:[^"\\]|\\.)+"/gm,
          ),
        ].map((m) => m[1]),
      )
      const files = [
        '../../src/components/pendientes/ApprovalList.vue',
        '../../src/components/pendientes/ApprovalAsk.vue',
        '../../src/components/pendientes/DeclineDialog.vue',
        '../../src/composables/useAprobaciones.js',
      ]
      const strings = files.flatMap((file) =>
        [
          ...readFileSync(resolve(here, file), 'utf8').matchAll(
            /\b(?:__|t)\(\s*(['"`])((?:(?!\1).)+)\1/gs,
          ),
        ].map((m) => m[2]),
      )
      expect(strings.length).toBeGreaterThan(20)
      for (const text of strings) expect(catalog.has(text), text).toBe(true)
    })
  })
})

// Compras «Reglas de envío»: what the worker reads and what a save sends.
describe('envios', () => {
  const LADDER = {
    name: 'Paquetería local',
    label: 'Paquetería local',
    state: 'activo',
    disabled: false,
    company: 'DC',
    currency: 'MXN',
    account: { name: 'Fletes - DC', label: 'Fletes y acarreos' },
    cost_center: null,
    based_on: 'net_total',
    amount: 0,
    steps: [
      { to: 1000, amount: 150 },
      { to: null, amount: 0 },
    ],
    ranges: [],
    extras: [],
    selling: false,
    desk_ranges: false,
    editable: true,
    modified: '2026-11-06 10:00:00',
  }

  describe('a shipping rule in words', () => {
    it('reads a fixed charge and a ladder of ranges', () => {
      expect(
        chargeSummary({ based_on: 'fixed', amount: 150, currency: 'MXN' }),
      ).toBe(`${money(150, 'MXN')} per purchase`)
      expect(stepLines(LADDER.steps, 'net_total', 'MXN')).toEqual([
        `Up to ${money(1000, 'MXN')}: ${money(150, 'MXN')}`,
        `More than ${money(1000, 'MXN')}: no charge`,
      ])
      expect(
        stepLines(
          [
            { to: 20, amount: 90 },
            { to: 50, amount: 140 },
            { to: null, amount: 200 },
          ],
          'net_weight',
          'MXN',
        )[1],
      ).toBe(`From 20 to 50: ${money(140, 'MXN')}`)
      expect(chargeSummary(LADDER)).toBe(
        `By the purchase amount: Up to ${money(1000, 'MXN')}: ${money(150, 'MXN')}; More than ${money(1000, 'MXN')}: no charge`,
      )
    })
    it('sums a rule up for its list row and the comparison table', () => {
      expect(ruleShape(LADDER)).toBe('2 ranges by amount, to Fletes y acarreos')
      expect(ruleShape({ based_on: 'fixed' })).toBe('Fixed per purchase')
      expect(chargeRange(LADDER)).toBe(
        `${money(0, 'MXN')}–${money(150, 'MXN')}`,
      )
      expect(
        chargeRange({ based_on: 'fixed', amount: 189, currency: 'MXN' }),
      ).toBe(money(189, 'MXN'))
      expect(rangeRows(LADDER)).toEqual([
        { label: `Up to ${money(1000, 'MXN')}`, charge: money(150, 'MXN') },
        { label: `More than ${money(1000, 'MXN')}`, charge: 'no charge' },
      ])
      // A shape Desk entered reads as ERPNext stores it.
      expect(
        rangeRows({
          ...LADDER,
          steps: [],
          ranges: [{ from: 500, to: 0, amount: 90 }],
        }),
      ).toEqual([
        {
          label: `From ${money(500, 'MXN')}, no limit`,
          charge: money(90, 'MXN'),
        },
      ])
    })
    it('works out what a purchase pays as ERPNext does: the first range it falls in', () => {
      const steps = [
        { to: 1000, amount: 150 },
        { to: 3000, amount: 80 },
        { to: null, amount: 0 },
      ]
      expect(chargeFor(steps, 0)).toBe(150)
      expect(chargeFor(steps, 1000)).toBe(150)
      expect(chargeFor(steps, 1000.5)).toBe(80)
      expect(chargeFor(steps, 9000)).toBe(0)
      expect(chargeFor(steps, -1)).toBeNull()
      expect(chargeFor(steps, 'x')).toBeNull()
    })
    it('lists a rule for the purchase picker with what it charges', () => {
      expect(pickHint({ based_on: 'fixed', amount: 99, currency: 'MXN' })).toBe(
        `${money(99, 'MXN')} per purchase`,
      )
      expect(pickHint({ based_on: 'net_weight' })).toBe(
        'By the purchase’s net weight',
      )
    })
    it("prefixes an amount field as amounts read: the shop's symbol, another currency's code", () => {
      expect(currencySymbol('MXN')).toBe('$')
      expect(currencySymbol()).toBe('$')
      expect(currencySymbol('')).toBe('$')
      expect(currencySymbol('usd')).toBe('USD')
    })
    it('titles each state', () => {
      expect(normalizeState('nope')).toBe('activo')
      expect(stateTitle('desactivado')).toBe('Turned-off shipping rules')
      expect(stateChip('activo').tone).toBe('success')
    })
  })

  describe('the editor form', () => {
    it('sends a fixed charge without ranges', () => {
      const form = blankRule({ company: 'DC' })
      Object.assign(form, {
        label: ' Flete ',
        account: 'Fletes - DC',
        amount: '120',
      })
      expect(rulePayload(form)).toEqual({
        label: 'Flete',
        disabled: false,
        company: 'DC',
        account: 'Fletes - DC',
        cost_center: null,
        based_on: 'fixed',
        amount: 120,
      })
    })
    it('sends a ladder whose last range has no limit', () => {
      const form = ruleForm(LADDER)
      form.steps = addStep(form.steps)
      expect(form.steps).toHaveLength(3)
      form.steps[1].to = '3000'
      form.steps[1].amount = '80'
      const sent = rulePayload(form)
      expect(sent.conditions).toEqual([
        { to: 1000, amount: 150 },
        { to: 3000, amount: 80 },
        { amount: 0 },
      ])
      expect(sent).toMatchObject({
        name: 'Paquetería local',
        modified: '2026-11-06 10:00:00',
      })
      // The open range at the end never goes.
      expect(removeStep(form.steps, 2)).toBe(form.steps)
      expect(removeStep(form.steps, 0).map((s) => s.to)).toEqual(['3000', null])
    })
    it('names what blocks a save', () => {
      expect(ruleMissing(blankRule())).toEqual([
        'the name',
        'the company',
        'the account it charges to',
        'what it charges',
      ])
      const form = ruleForm(LADDER)
      form.steps = addStep(form.steps)
      form.steps[1].to = '500'
      expect(ruleMissing(form)).toEqual([
        'where each range ends, from low to high',
        'what each range charges',
      ])
    })
  })

  describe('the purchase carries the rule', () => {
    const document = {
      taxes_and_charges: '',
      shipping_rule: 'Paquetería local',
      shipping_rule_label: 'Paquetería local',
      shipping_charge: 150,
    }
    it('sends the rule only when the worker changes it, and clears it', () => {
      const more = moreFrom(document)
      const form = { ...more, more_base: moreValues(more) }
      expect(morePayload(form)).toEqual({})
      form.shipping_rule = ''
      expect(morePayload(form)).toEqual({ shipping_rule: null })
    })
  })

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  let app, root, calls

  beforeEach(() => {
    calls = []
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    vi.unstubAllGlobals()
  })

  function answer(replies) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = String(url).split('.').pop()
        calls.push({ method, args: JSON.parse(init?.body || '{}') })
        const message = replies[method] ?? []
        return { ok: true, status: 200, json: async () => ({ message }) }
      }),
    )
  }

  async function open(name, { pane = false } = {}) {
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        {
          path: '/compras/envio/:name',
          name: 'CompraEnvio',
          component: CompraEnvio,
          props: (r) => ({ name: r.params.name, pane }),
        },
        {
          path: '/compras/envios',
          name: 'CompraEnvios',
          component: { render: () => null },
        },
      ],
    })
    router.push(`/compras/envio/${encodeURIComponent(name)}`)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ template: '<RouterView />' })
    app.use(router)
    app.config.globalProperties.__ = window.__
    app.mount(root)
    await flush()
    return router
  }

  describe('the shipping rule page', () => {
    it('draws a ladder, adds a range and saves it', async () => {
      answer({
        rule: { rule: LADDER, can_write: true, companies: [] },
        save_rule: { name: LADDER.name, modified: 'v2', drafts: 2 },
      })
      const router = await open(LADDER.name)
      const text = root.textContent
      expect(
        root.querySelector('[data-envio-rango="1"]').textContent,
      ).toContain(money(1000, 'MXN'))
      expect(text).toContain(`More than ${money(1000, 'MXN')}`)
      expect(text).toContain('Fletes y acarreos')
      // The try-out line reads the ladder as ERPNext will.
      const probe =
        root.querySelector('[data-testid="envio-prueba"] input') ||
        root.querySelector('[data-testid="envio-prueba"]')
      probe.value = '2500'
      probe.dispatchEvent(new Event('input'))
      await flush()
      expect(
        root.querySelector('[data-testid="envio-prueba-cobra"]').textContent,
      ).toContain('It pays no shipping.')
      root.querySelector('[data-testid="envio-agregar-rango"]').click()
      await flush()
      const ranges = root.querySelectorAll('[data-testid="envio-rangos"] > li')
      expect(ranges).toHaveLength(3)
      const set = (selector, value) => {
        const input =
          root.querySelector(`${selector} input`) ||
          root.querySelector(selector)
        input.value = value
        input.dispatchEvent(new Event('input'))
      }
      set('[data-envio-hasta="1"]', '3000')
      set('[data-envio-cobra="1"]', '80')
      await flush()
      root.querySelector('[data-testid="envio-guardar"]').click()
      await flush()
      const saved = calls.find((c) => c.method === 'save_rule')
      expect(saved.args.data.conditions).toEqual([
        { to: 1000, amount: 150 },
        { to: 3000, amount: 80 },
        { amount: 0 },
      ])
      expect(router.currentRoute.value.name).toBe('CompraEnvios')
    })
    it('makes room for a currency code before the amounts, not for a symbol', async () => {
      const widened = () =>
        [
          '[data-envio-hasta="0"]',
          '[data-envio-cobra="0"]',
          '[data-testid="envio-prueba"]',
        ].map((selector) =>
          Boolean(root.querySelector(selector).closest('.prefijo-ancho')),
        )
      answer({ rule: { rule: LADDER, can_write: true, companies: [] } })
      await open(LADDER.name)
      expect(widened()).toEqual([false, false, false])
      app.unmount()
      root.remove()
      answer({
        rule: {
          rule: { ...LADDER, currency: 'USD' },
          can_write: true,
          companies: [],
        },
      })
      await open(LADDER.name)
      expect(root.textContent).toContain('USD')
      expect(widened()).toEqual([true, true, true])
    })
    it('beside the list, a save stays on the rule and reads it again', async () => {
      answer({
        rule: { rule: LADDER, can_write: true, companies: [] },
        save_rule: { name: LADDER.name, modified: 'v2', drafts: 0 },
      })
      const router = await open(LADDER.name, { pane: true })
      expect(root.querySelector('[data-testid="envio-cerrar"]')).not.toBeNull()
      root.querySelector('[data-testid="envio-guardar"]').click()
      await flush()
      // the record kit's own read (documentos `record`, by doctype) comes on its time
      const ruleCalls = calls.filter((c) => !c.args.doctype)
      expect(ruleCalls.map((c) => c.method)).toEqual([
        'rule',
        'save_rule',
        'rule',
      ])
      expect(router.currentRoute.value.name).toBe('CompraEnvio')
      root.querySelector('[data-testid="envio-cerrar"]').click()
      await flush()
      expect(router.currentRoute.value.name).toBe('CompraEnvios')
    })
    it('reads a selling rule and sends the worker to the full form', async () => {
      answer({
        rule: {
          rule: { ...LADDER, selling: true, editable: false },
          can_write: true,
          companies: [],
        },
      })
      await open(LADDER.name)
      expect(
        root.querySelector('[data-testid="envio-solo-lectura"]').textContent,
      ).toContain('This shipping rule is for sales')
      expect(root.querySelector('[data-testid="envio-guardar"]')).toBeNull()
      expect(
        root.querySelector('a[href^="/app/shipping-rule/"]'),
      ).not.toBeNull()
    })
  })

  describe('«Más datos» on a purchase', () => {
    it('says what the saved rule charges, and when a new one is worked out', async () => {
      root = document.createElement('div')
      document.body.appendChild(root)
      const values = moreFrom({
        shipping_rule: 'Paquetería local',
        shipping_rule_label: 'Paquetería local',
        shipping_charge: 150,
      })
      app = createApp(OrdenMasDatos, {
        values,
        company: 'DC',
        canShip: true,
      })
      app.config.globalProperties.__ = window.__
      app.mount(root)
      root.querySelector('button[aria-expanded]').click()
      await flush()
      expect(root.textContent).toContain('shipping Paquetería local')
      expect(
        root.querySelector('[data-testid="compra-envio"]').textContent,
      ).toContain(`It charges ${money(150, 'MXN')} on this purchase.`)
      app.unmount()
      root.innerHTML = ''
      app = createApp(OrdenMasDatos, {
        values: { ...values, shipping_rule: 'Flete', shipping_label: 'Flete' },
        company: 'DC',
        canShip: true,
      })
      app.config.globalProperties.__ = window.__
      app.mount(root)
      root.querySelector('button[aria-expanded]').click()
      await flush()
      expect(
        root.querySelector('[data-testid="compra-envio"]').textContent,
      ).toContain('The charge is worked out when you save.')
    })
  })
})
