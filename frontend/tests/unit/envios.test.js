import { createApp, h } from 'vue'
import { RouterView, createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  click,
  sent,
  serve,
  settle,
  text,
  write,
} from './helpers/planeacion.js'
import EnviosAjustes from '@/pages/EnviosAjustes.vue'
import EnviosBandeja from '@/pages/EnviosBandeja.vue'
import EnvioPaquete from '@/pages/EnvioPaquete.vue'
import Envio from '@/components/documentos/ventas/Envio.vue'
import { shellBoot } from '@/composables/muelleShell'
import { forgetShippingChoices } from '@/components/envios/api'
import {
  labelSizeKey,
  printLabels,
  rememberShippingPrinter,
  savedShippingPrinter,
} from '@/components/envios/impresion'
import {
  amountText,
  nextOf,
  stateOf,
  stepsOf,
  titleOf,
} from '@/components/envios/palabras'
import { resultView } from '@/components/envios/resultado'
import { bestQuote } from '@/components/envios/useCotizacion'
import { usePurchase } from '@/components/envios/useCompra'

const { call, printDirect, installedApps } = vi.hoisted(() => ({
  call: vi.fn(),
  printDirect: vi.fn(),
  installedApps: { value: new Set(['envia_connector']) },
}))
vi.mock('frappe-ui', () => ({
  call: (...args) => call(...args),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('@/composables/etiquetasDirecto', () => ({
  printDirect: (...args) => printDirect(...args),
  directProblem: () => 'printer error',
}))
vi.mock('@/utils/crmCapabilities', () => ({
  hasApp: (app) => installedApps.value.has(app),
  appState: (app) => (installedApps.value.has(app) ? 'present' : 'missing'),
}))

const blank = { render: () => h('div') }

function serveEnvios(answers) {
  serve(call, answers)
  const impl = call.getMockImplementation()
  call.mockImplementation(async (method, args) => {
    if (typeof method !== 'string') return {}
    return impl(method, args)
  })
}

async function mountEnvios(
  component,
  { name, path, routePath = path, props = {} },
) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: routePath, name, component, props: () => props },
      ...[
        'Inventario',
        'EnviosBandeja',
        'AjustesNegocio',
        'NegocioEnvios',
        'Cuenta',
      ]
        .filter((other) => other !== name)
        .map((other) => ({ path: `/${other}`, name: other, component: blank })),
      ...(name !== 'EnvioPaquete'
        ? [
            {
              path: '/inventario/envios/:name',
              name: 'EnvioPaquete',
              component: blank,
            },
          ]
        : []),
      { path: '/:rest(.*)*', name: 'Other', component: blank },
    ],
  })
  router.push(path)
  await router.isReady()
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({ render: () => h(RouterView) })
  app.config.globalProperties.__ = globalThis.__
  app.use(router)
  app.mount(host)
  await settle()
  return {
    router,
    unmount() {
      app.unmount()
      host.remove()
      document.body.innerHTML = ''
    },
  }
}

const ROW = {
  shipment: 'SHP-001',
  title: 'SO-001',
  direction: 'out',
  issued_by: 'shop',
  doctype: 'Sales Order',
  name: 'SO-001',
  to: { name: 'Ana Ruiz', city: 'Tepic', state: 'NAY', country: 'MX' },
  from: { name: 'Tienda', city: 'Culiacán', state: 'SIN', country: 'MX' },
  status: 'pending',
  purchase: 'none',
  carrier: { code: null, name: '' },
  service_name: '',
  delivery: 'door',
  tracking_number: null,
  label: { ready: false, files: 0, formats: [], version: 0, printed_at: null },
  amount: null,
  currency: null,
  amount_state: 'unknown',
  actions: ['quote', 'save_address', 'register', 'cancel'],
  orders: [{ order_id: 'SO-001', name: 'SO-001', doctype: 'Sales Order' }],
}

describe('Envíos helpers & printing', () => {
  beforeEach(() => {
    call.mockReset()
    printDirect.mockReset()
    globalThis.localStorage?.clear()
  })

  it('never renders unknown amounts as zero and labels estimated amounts', () => {
    expect(
      amountText({ amount: 0, currency: 'USD', amount_state: 'unknown' }),
    ).toBe('')
    expect(
      amountText({
        amount: '12.50',
        currency: 'USD',
        amount_state: 'confirmed',
      }),
    ).toContain('12.50')
    expect(
      amountText({
        amount: '12.50',
        currency: 'USD',
        amount_state: 'estimated',
      }),
    ).toContain('12.50')
  })

  it('chooses buyer_chose first and skips unbuyable quotes', () => {
    const quotes = [
      { quote_id: 'q1', can_buy: false, reason: 'branch_missing', amount: '5' },
      { quote_id: 'q2', can_buy: true, reason: null, amount: '15' },
      { quote_id: 'q3', can_buy: true, buyer_chose: true, amount: '20' },
    ]
    expect(bestQuote(quotes)?.quote_id).toBe('q3')
  })

  it('remembers shipping printer per label size separately and refuses void labels', async () => {
    const size = labelSizeKey({ width_mm: 102, height_mm: 152 })
    expect(size).toBe('102x152')
    rememberShippingPrinter(size, { name: 'Zebra-4x6', zpl: false })
    expect(savedShippingPrinter(size)).toEqual({
      name: 'Zebra-4x6',
      zpl: false,
    })

    serve(call, {
      'envia_connector.api.envios.print_jobs': {
        jobs: [
          { shipment: 'SHP-1', void: true, content: 'JVBERi0=', sha256: 'a' },
        ],
        missing: [],
      },
    })
    const voidOut = await printLabels(['SHP-1'], { phone: false })
    expect(voidOut.ok).toBe(false)
    expect(printDirect).not.toHaveBeenCalled()

    printDirect.mockResolvedValue({ ok: true })
    serve(call, {
      'envia_connector.api.envios.print_jobs': {
        jobs: [
          {
            shipment: 'SHP-1',
            void: false,
            format: 'PDF',
            width_mm: 102,
            height_mm: 152,
            content: 'JVBERi0=',
            sha256: 'abc',
          },
        ],
        missing: [],
      },
      'envia_connector.api.envios.mark_printed': { ok: true },
    })
    const okOut = await printLabels(['SHP-1'], { phone: false })
    expect(okOut.ok).toBe(true)
    expect(printDirect).toHaveBeenCalledWith(
      'JVBERi0=',
      expect.objectContaining({
        printer: 'Zebra-4x6',
        layout: { w_mm: 102, h_mm: 152 },
      }),
    )
    expect(sent(call, 'mark_printed')[0].printed).toEqual([
      { shipment: 'SHP-1', sha256: 'abc' },
    ])
  })

  it('keeps unknown purchase state free of re-buy actions and accepts price_changed in one tap', async () => {
    expect(resultView('unknown').action).toBeUndefined()
    expect(titleOf(ROW)).toBe('Ana Ruiz')
    expect(stateOf(ROW).tone).toBe('neutral')
    expect(nextOf(ROW)).toBe('quote')
    expect(stepsOf(ROW)).toHaveLength(5)

    const queue = [
      {
        result: 'price_changed',
        quote_id: 'B1:L2',
        amount: '150.00',
        currency: 'USD',
        message: 'Price changed',
      },
      {
        result: 'bought',
        shipment: 'SHP-001',
        amount: '150.00',
        currency: 'USD',
        row: {
          ...ROW,
          purchase: 'bought',
          status: 'created',
          label: { ready: true, files: 1 },
        },
      },
    ]
    serve(call, {
      'envia_connector.api.envios.buy': () => queue.shift(),
    })
    const compra = usePurchase({ reread: async () => [] })
    await compra.buy({ quote_id: 'B1:L1', amount: '130.00', currency: 'USD' }, [
      ROW,
    ])
    expect(compra.state.kind).toBe('price_changed')
    await compra.accept()
    expect(compra.state.kind).toBe('bought')
    const buyCalls = sent(call, 'buy')
    expect(buyCalls).toHaveLength(2)
    expect(buyCalls[0].max_price).toEqual({ amount: '130.00', currency: 'USD' })
    expect(buyCalls[1].max_price).toEqual({ amount: '150.00', currency: 'USD' })
    expect(buyCalls[0].request_id).not.toBe(buyCalls[1].request_id)
  })
})

describe('EnviosBandeja', () => {
  let page
  beforeEach(() => call.mockReset())
  afterEach(() => page?.unmount())

  it('fills counts and rows in one tray call and switches views', async () => {
    serveEnvios({
      'envia_connector.api.envios.tray': {
        counts: {
          to_ship: 2,
          late: 1,
          to_print: 0,
          in_transit: 3,
          problems: 0,
        },
        rows: [ROW],
        next: null,
      },
    })
    page = await mountEnvios(EnviosBandeja, {
      name: 'EnviosBandeja',
      path: '/inventario/envios',
    })
    await vi.waitFor(() => {
      expect(document.querySelector('[data-envio-fila="SHP-001"]')).toBeTruthy()
    })
    expect(sent(call, 'tray')).toHaveLength(1)
    expect(
      text(document.querySelector('[data-envios-vista="late"]')),
    ).toContain('1')

    await click(document.querySelector('[data-envios-vista="late"]'))
    await settle()
    expect(sent(call, 'tray').at(-1).view).toBe('late')
  })
  describe('on a shop without the shipping app', () => {
    beforeEach(() => {
      installedApps.value = new Set()
      shellBoot.value = { user: { is_admin: true } }
    })
    afterEach(() => {
      installedApps.value = new Set(['envia_connector'])
      shellBoot.value = null
    })
    const open = () =>
      mountEnvios(EnviosBandeja, {
        name: 'EnviosBandeja',
        path: '/inventario/envios',
      })
    const says = (who) =>
      vi.waitFor(() =>
        expect(
          document.querySelector(`[data-envios-falta="${who}"]`),
        ).toBeTruthy(),
      )

    it('says who adds it and asks the app nothing', async () => {
      serveEnvios({ 'crm.api.envios.page': { setup: 'me' } })
      page = await open()
      await says('me')
      expect(sent(call, 'envios.tray')).toHaveLength(0)
      expect(document.querySelector('[data-envios-vistas]')).toBeNull()
    })

    it('tells whoever may not change shipping whom to ask', async () => {
      shellBoot.value = { user: { is_admin: false } }
      serveEnvios({})
      page = await open()
      await says('owner')
      expect(sent(call, 'envios.page')).toHaveLength(0)
    })
  })
})

describe('EnvioPaquete', () => {
  let page
  beforeEach(() => call.mockReset())
  afterEach(() => page?.unmount())

  it('shows parcel detail, hides print on void labels, and retries failed notices', async () => {
    serveEnvios({
      'envia_connector.api.envios.draft': {
        direction: 'out',
        shipments: [
          {
            ...ROW,
            status: 'created',
            purchase: 'bought',
            actions: ['print', 'cancel'],
          },
        ],
        detail: {
          parcels: [
            {
              ref: '1',
              length: 20,
              width: 15,
              height: 10,
              weight: 1,
              size_unit: 'cm',
              weight_unit: 'kg',
            },
          ],
          labels: [
            {
              format: 'PDF',
              version: 1,
              sha256: 'v1',
              void: true,
              ready: true,
            },
            {
              format: 'PDF',
              version: 2,
              sha256: 'v2',
              void: false,
              ready: true,
            },
          ],
          charges: [],
          history: [
            { text: 'Created', place: 'Culiacán', at: '2026-12-24T12:00:00Z' },
          ],
          notices: [{ notice: 'N-1', event: 'label_ready', error: 'timeout' }],
        },
      },
      'envia_connector.api.envios.retry_notice': { result: 'ok' },
    })
    page = await mountEnvios(EnvioPaquete, {
      name: 'EnvioPaquete',
      routePath: '/inventario/envios/:name',
      path: '/inventario/envios/SHP-001',
    })
    await vi.waitFor(() => {
      expect(document.querySelector('[data-envio-etiqueta="v1"]')).toBeTruthy()
    })
    expect(
      document.querySelector('[data-envio-etiqueta="v1"] button'),
    ).toBeNull()
    expect(
      document.querySelector('[data-envio-etiqueta="v2"] button'),
    ).toBeTruthy()
    await click(document.querySelector('[data-envio-aviso-reintentar="N-1"]'))
    await settle()
    expect(sent(call, 'retry_notice')[0]).toEqual({
      shipment: 'SHP-001',
      notice: 'N-1',
    })
  })
})

describe('EnviosAjustes', () => {
  let page
  beforeEach(() => {
    call.mockReset()
    forgetShippingChoices()
  })
  afterEach(() => page?.unmount())

  it('shows setup screen when the shipping app is not installed', async () => {
    serve(call, { 'crm.api.envios.page': { setup: 'me' } })
    page = await mountEnvios(EnviosAjustes, {
      name: 'NegocioEnvios',
      path: '/negocio/envios',
    })
    await vi.waitFor(() => {
      expect(document.querySelector('[data-envios-falta="me"]')).toBeTruthy()
    })
  })

  it('lists origins and boxes, keeps accounts as placeholder, and saves an origin with request_id', async () => {
    serve(call, {
      'crm.api.envios.page': {
        enabled: true,
        can_manage: true,
        accounts: [],
        origins: [
          {
            name: 'OR-1',
            title: 'Centro',
            ready: true,
            address: {
              street: 'Av. 1',
              city: 'Culiacán',
              postal_code: '80000',
            },
          },
        ],
        boxes: [
          { name: 'Chica', length: 20, width: 15, height: 10, weight: 0.5 },
        ],
      },
      'envia_connector.api.cuentas.save_origin': { result: 'saved' },
    })
    page = await mountEnvios(EnviosAjustes, {
      name: 'NegocioEnvios',
      path: '/negocio/envios',
    })
    await vi.waitFor(() => {
      expect(document.querySelector('[data-envios-origen="OR-1"]')).toBeTruthy()
    })
    expect(document.querySelector('[data-envios-cuentas-espacio]')).toBeTruthy()
    await click(document.querySelector('[data-envios-agregar-origen]'))
    await vi.waitFor(() => {
      expect(document.querySelector('[data-envios-origen-titulo]')).toBeTruthy()
    })
    const el = document.querySelector('[data-envios-origen-titulo]')
    const input = el.tagName === 'INPUT' ? el : el.querySelector('input')
    await write(input, 'Norte')
    await click(document.querySelector('[data-envios-origen-guardar]'))
    await settle()
    const payload = sent(call, 'save_origin')[0]
    expect(payload.values.title).toBe('Norte')
    expect(payload.request_id).toBeTruthy()
  })
})

describe('Envio document card', () => {
  let page
  beforeEach(() => {
    call.mockReset()
    forgetShippingChoices()
    installedApps.value = new Set(['envia_connector'])
  })
  afterEach(() => page?.unmount())

  it('draws nothing when shipping is off', async () => {
    serve(call, {
      'envia_connector.api.envios.choices': {
        enabled: false,
        origins: [],
        carriers: [],
      },
    })
    page = await mountEnvios(Envio, {
      name: 'Doc',
      path: '/documentos/pedidos/SO-001',
      props: { record: { doctype: 'Sales Order', name: 'SO-001' } },
    })
    await settle()
    expect(document.querySelector('[data-testid="documento-envio"]')).toBeNull()
  })

  it('renders existing parcels when shipping is enabled', async () => {
    serve(call, {
      'envia_connector.api.envios.choices': {
        enabled: true,
        origins: [{ name: 'OR-1', title: 'Centro', ready: true }],
        carriers: [],
      },
      'envia_connector.api.envios.for_sources': {
        'Sales Order/SO-001': [ROW],
      },
    })
    page = await mountEnvios(Envio, {
      name: 'Doc',
      path: '/documentos/pedidos/SO-001',
      props: { record: { doctype: 'Sales Order', name: 'SO-001' } },
    })
    await vi.waitFor(() => {
      expect(
        document.querySelector('[data-envio-card-row="SHP-001"]'),
      ).toBeTruthy()
    })
  })
})
