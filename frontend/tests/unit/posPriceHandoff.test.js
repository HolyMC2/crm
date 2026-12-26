import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import {
  PRICE_MSG_CHALLENGE,
  PRICE_MSG_PROOF,
  PRICE_MSG_READY,
  PRICE_MSG_RETURN,
  announcePriceHandoff,
  answerPriceChallenge,
  isPosPriceHandoff,
  retainedPriceOpener,
  returnPriceHandoff,
} from '@/utils/posPriceHandoff'
import { notifyPriceOpener, productosBoot } from '@/composables/useProductos'
import Producto from '@/pages/Producto.vue'
import Productos from '@/pages/Productos.vue'

vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Badge',
    'Button',
    'Dialog',
    'FormControl',
    'Popover',
    'call',
    'createResource',
    'dayjs',
    'dayjsLocal',
    'getConfig',
    'setConfig',
    'toast',
  ])),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}))

const TOKEN = 'ctx-test-00000001'
const NONCE = 'nonce-test-000001'

function fakeWindow({
  host = 'shop.test',
  origin = 'https://shop.test',
  openerOrigin = 'https://shop.test',
  openerPath = '/posapp/pos',
  openerClosed = false,
  opener = undefined,
} = {}) {
  const postMessage = vi.fn()
  const focus = vi.fn()
  const resolvedOpener =
    opener !== undefined
      ? opener
      : {
          closed: openerClosed,
          location: { origin: openerOrigin, pathname: openerPath },
          postMessage,
          focus,
        }
  return {
    win: {
      location: { host, origin },
      opener: resolvedOpener,
    },
    opener: resolvedOpener,
    postMessage,
    focus,
  }
}

describe('posPriceHandoff protocol helpers', () => {
  const baseQuery = () => ({
    source: 'pos',
    context: TOKEN,
    site: 'shop.test',
    user: 'ana@x.test',
  })

  it('completes the full 4-step POS handshake (ready → challenge → proof → return)', () => {
    const { win, opener, postMessage, focus } = fakeWindow({
      openerPath: '/posapp/pos',
    })
    const query = baseQuery()

    expect(isPosPriceHandoff(query)).toBe(true)
    expect(retainedPriceOpener(query, 'ana@x.test', 'SKU/1', win)).toBe(opener)

    // Step 1: ready
    expect(announcePriceHandoff(query, 'ana@x.test', 'SKU/1', win)).toBe(true)
    expect(postMessage).toHaveBeenNthCalledWith(
      1,
      {
        type: PRICE_MSG_READY,
        token: TOKEN,
        item_code: 'SKU/1',
        site: 'shop.test',
        user: 'ana@x.test',
      },
      'https://shop.test',
    )

    // Step 2 & 3: challenge → proof
    const challengeEvent = {
      origin: 'https://shop.test',
      source: opener,
      data: {
        type: PRICE_MSG_CHALLENGE,
        token: TOKEN,
        item_code: 'SKU/1',
        site: 'shop.test',
        user: 'ana@x.test',
        nonce: NONCE,
      },
    }
    expect(
      answerPriceChallenge(challengeEvent, query, 'ana@x.test', 'SKU/1', win),
    ).toBe(true)
    expect(postMessage).toHaveBeenNthCalledWith(
      2,
      {
        type: PRICE_MSG_PROOF,
        token: TOKEN,
        item_code: 'SKU/1',
        site: 'shop.test',
        user: 'ana@x.test',
        nonce: NONCE,
      },
      'https://shop.test',
    )

    // Step 4: return
    expect(returnPriceHandoff(query, 'ana@x.test', 'SKU/1', win)).toBe(true)
    expect(postMessage).toHaveBeenLastCalledWith(
      {
        type: PRICE_MSG_RETURN,
        token: TOKEN,
        item_code: 'SKU/1',
        site: 'shop.test',
        user: 'ana@x.test',
      },
      'https://shop.test',
    )
    expect(focus).toHaveBeenCalledOnce()
  })

  it('accepts /app/posapp openers for POS and keeps Desk openers working without ready/focus', () => {
    const posDeskPath = fakeWindow({ openerPath: '/app/posapp' })
    expect(
      retainedPriceOpener(baseQuery(), 'ana@x.test', 'SKU-1', posDeskPath.win),
    ).toBe(posDeskPath.opener)

    // Desk opener (no source or source='doco')
    const desk = fakeWindow({ openerPath: '/app/item/SKU-1' })
    const deskQuery = { context: TOKEN, site: 'shop.test', user: 'ana@x.test' }
    expect(isPosPriceHandoff(deskQuery)).toBe(false)
    expect(
      announcePriceHandoff(deskQuery, 'ana@x.test', 'SKU-1', desk.win),
    ).toBe(false)
    expect(notifyPriceOpener(deskQuery, 'ana@x.test', 'SKU-1', desk.win)).toBe(
      true,
    )
    expect(desk.postMessage).toHaveBeenCalledTimes(1)
    expect(desk.postMessage).toHaveBeenCalledWith(
      {
        type: PRICE_MSG_RETURN,
        token: TOKEN,
        item_code: 'SKU-1',
        site: 'shop.test',
        user: 'ana@x.test',
      },
      'https://shop.test',
    )
    expect(desk.focus).not.toHaveBeenCalled()

    // Desk handoff never talks to /posapp or /app/posapp
    const posPath = fakeWindow({ openerPath: '/posapp/pos' })
    expect(
      notifyPriceOpener(deskQuery, 'ana@x.test', 'SKU-1', posPath.win),
    ).toBe(false)
    const appPosPath = fakeWindow({ openerPath: '/app/posapp/pos' })
    expect(
      notifyPriceOpener(deskQuery, 'ana@x.test', 'SKU-1', appPosPath.win),
    ).toBe(false)
  })

  it('rejects cross-origin, closed, wrong-path, wrong-user, bad-token, and bad-ver openers', () => {
    const query = baseQuery()

    // Foreign opener origin
    expect(
      retainedPriceOpener(
        query,
        'ana@x.test',
        'SKU-1',
        fakeWindow({ openerOrigin: 'https://evil.invalid' }).win,
      ),
    ).toBeNull()

    // SecurityError when reading cross-origin opener.location
    const hostile = {
      closed: false,
      get location() {
        throw new DOMException('Blocked cross-origin frame', 'SecurityError')
      },
    }
    expect(
      retainedPriceOpener(
        query,
        'ana@x.test',
        'SKU-1',
        fakeWindow({ opener: hostile }).win,
      ),
    ).toBeNull()

    // Closed or null opener
    expect(
      retainedPriceOpener(
        query,
        'ana@x.test',
        'SKU-1',
        fakeWindow({ openerClosed: true }).win,
      ),
    ).toBeNull()
    expect(
      retainedPriceOpener(
        query,
        'ana@x.test',
        'SKU-1',
        fakeWindow({ opener: null }).win,
      ),
    ).toBeNull()

    // POS source refuses non-POS paths (including prefix-confused paths)
    for (const badPath of [
      '/app/item/SKU-1',
      '/crm/productos',
      '/posapp-evil',
    ]) {
      expect(
        retainedPriceOpener(
          query,
          'ana@x.test',
          'SKU-1',
          fakeWindow({ openerPath: badPath }).win,
        ),
      ).toBeNull()
    }

    // Unknown source
    expect(
      retainedPriceOpener(
        { ...query, source: 'external' },
        'ana@x.test',
        'SKU-1',
        fakeWindow().win,
      ),
    ).toBeNull()

    // Bad token, wrong site, wrong user, mismatched ver
    const { win } = fakeWindow()
    expect(
      retainedPriceOpener(
        { ...query, context: 'short' },
        'ana@x.test',
        'SKU-1',
        win,
      ),
    ).toBeNull()
    expect(
      retainedPriceOpener(
        { ...query, context: 'bad/token/with/slashes!' },
        'ana@x.test',
        'SKU-1',
        win,
      ),
    ).toBeNull()
    expect(
      retainedPriceOpener(
        { ...query, site: 'other.test' },
        'ana@x.test',
        'SKU-1',
        win,
      ),
    ).toBeNull()
    expect(retainedPriceOpener(query, 'otro@x.test', 'SKU-1', win)).toBeNull()
    expect(
      retainedPriceOpener(
        { ...query, ver: 'OTHER-ITEM' },
        'ana@x.test',
        'SKU-1',
        win,
      ),
    ).toBeNull()
    expect(
      retainedPriceOpener(
        { ...query, ver: 'SKU-1' },
        'ana@x.test',
        'SKU-1',
        win,
      ),
    ).not.toBeNull()
  })

  it('rejects challenges with foreign origin, wrong source, mismatched fields, or invalid nonce', () => {
    const { win, opener, postMessage } = fakeWindow()
    const query = baseQuery()
    const valid = {
      origin: 'https://shop.test',
      source: opener,
      data: {
        type: PRICE_MSG_CHALLENGE,
        token: TOKEN,
        item_code: 'SKU-1',
        site: 'shop.test',
        user: 'ana@x.test',
        nonce: NONCE,
      },
    }

    const rejectedCases = [
      { ...valid, origin: 'https://evil.invalid' },
      { ...valid, source: { postMessage: vi.fn() } },
      { ...valid, data: null },
      { ...valid, data: { ...valid.data, type: 'other:msg' } },
      { ...valid, data: { ...valid.data, token: 'z'.repeat(24) } },
      { ...valid, data: { ...valid.data, item_code: 'OTHER' } },
      { ...valid, data: { ...valid.data, site: 'other.test' } },
      { ...valid, data: { ...valid.data, user: 'other@x.test' } },
      { ...valid, data: { ...valid.data, nonce: '' } },
      { ...valid, data: { ...valid.data, nonce: 'too-short' } },
      { ...valid, data: { ...valid.data, nonce: 'bad nonce with spaces!!' } },
      { ...valid, data: { ...valid.data, nonce: 12345678901234567890 } },
    ]

    for (const event of rejectedCases) {
      expect(
        answerPriceChallenge(event, query, 'ana@x.test', 'SKU-1', win),
      ).toBe(false)
    }
    expect(postMessage).not.toHaveBeenCalled()
  })
})

describe('Producto and Productos POS price handshake integration', () => {
  let app
  let root
  let openerDescriptor
  let openerStub

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const productRecord = () => ({
    item: {
      name: 'SKU-1',
      item_name: 'Cable USB-C',
      item_group: 'Accesorios',
      item_group_path: ['Accesorios'],
      stock_uom: 'Nos',
      is_stock_item: 1,
      is_sales_item: 1,
      is_purchase_item: 1,
      has_serial_no: 0,
      has_batch_no: 0,
      barcodes: [],
      image: null,
      modified: '2026-12-25 10:00:00',
    },
    stock: { readable: true, rows: [], hidden: 0, total: 5, service: false },
    prices: {
      readable: true,
      default_price_list: 'Ventas',
      rows: [
        {
          price_list: 'Ventas',
          rate: 100,
          currency: 'MXN',
          uom: 'Nos',
          stock_uom: 'Nos',
          can_write: true,
          valid_from: null,
          valid_upto: null,
          updated: '2026-12-20 10:00:00',
          status: 'vigente',
        },
      ],
    },
    ledger: { readable: true, rows: [] },
    purchases: { readable: true, rows: [] },
    sales: { readable: true, rows: [] },
    price_history: { readable: true, source: 'mercado', rows: [] },
    actions: [
      { key: 'price', label: 'Cambiar precio', enabled: true, primary: false },
    ],
    can_edit: true,
    links: {},
    inventory: { scanner: false, scanner_user: false, stock_adjust: false },
  })

  async function mountAt(path) {
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        {
          path: '/productos',
          name: 'Productos',
          component: Productos,
          beforeEnter: (to) => {
            const item =
              typeof to.query.ver === 'string' ? to.query.ver.trim() : ''
            if (!item) return true
            const query = { ...to.query }
            delete query.ver
            return { name: 'Producto', params: { item }, query }
          },
        },
        {
          path: '/productos/:item',
          name: 'Producto',
          component: Producto,
          props: true,
        },
        {
          path: '/productos/:item/ajustes',
          name: 'ProductoAjustes',
          component: { render: () => null },
        },
        {
          path: '/productos/nuevo',
          name: 'ProductoNuevo',
          component: { render: () => null },
        },
        {
          path: '/inventario/movimientos',
          name: 'InventarioMovimientos',
          component: { render: () => null },
        },
        {
          path: '/compras/nueva',
          name: 'CompraNueva',
          component: { render: () => null },
        },
        {
          path: '/documentos/cotizaciones/nuevo',
          name: 'CotizacionNueva',
          component: { render: () => null },
        },
      ],
    })
    router.push(path)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(RouterView) })
    app.use(router)
    app.config.globalProperties.__ = window.__
    app.mount(root)
    await flush()
    return router
  }

  beforeEach(() => {
    window.__ = globalThis.__
    productosBoot.value = {
      enabled: true,
      user: 'ana@x.test',
      today: '2026-12-25',
      stores: [],
      capabilities: {},
    }
    openerDescriptor = Object.getOwnPropertyDescriptor(window, 'opener')
    openerStub = {
      closed: false,
      location: { origin: window.location.origin, pathname: '/posapp/pos' },
      postMessage: vi.fn(),
      focus: vi.fn(),
    }
    Object.defineProperty(window, 'opener', {
      configurable: true,
      writable: true,
      value: openerStub,
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const method = String(url).split('.').pop()
        const rec = productRecord()
        if (method === 'change_price') rec.prices.rows[0].rate = 120
        return {
          ok: method === 'record' || method === 'change_price',
          status: method === 'record' || method === 'change_price' ? 200 : 404,
          json: async () => ({ message: rec }),
          text: async () => JSON.stringify({ message: rec }),
        }
      }),
    )
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    if (openerDescriptor)
      Object.defineProperty(window, 'opener', openerDescriptor)
    else delete window.opener
    vi.unstubAllGlobals()
  })

  it('runs ready → challenge → proof → return when POS opens /productos/:item', async () => {
    const query = new URLSearchParams({
      accion: 'precio',
      lista: 'Ventas',
      source: 'pos',
      context: TOKEN,
      site: window.location.host,
      user: 'ana@x.test',
    })
    await mountAt(`/productos/SKU-1?${query.toString()}`)

    // Step 1: ready sent automatically on load
    expect(openerStub.postMessage).toHaveBeenCalledWith(
      {
        type: PRICE_MSG_READY,
        token: TOKEN,
        item_code: 'SKU-1',
        site: window.location.host,
        user: 'ana@x.test',
      },
      window.location.origin,
    )

    // Reject foreign origin and bad nonce challenges
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://evil.invalid',
        source: openerStub,
        data: {
          type: PRICE_MSG_CHALLENGE,
          token: TOKEN,
          item_code: 'SKU-1',
          site: window.location.host,
          user: 'ana@x.test',
          nonce: NONCE,
        },
      }),
    )
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: openerStub,
        data: {
          type: PRICE_MSG_CHALLENGE,
          token: TOKEN,
          item_code: 'SKU-1',
          site: window.location.host,
          user: 'ana@x.test',
          nonce: 'short',
        },
      }),
    )
    expect(
      openerStub.postMessage.mock.calls.some(
        ([msg]) => msg.type === PRICE_MSG_PROOF,
      ),
    ).toBe(false)

    // Step 2 & 3: valid same-origin challenge from opener gets matching proof
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: openerStub,
        data: {
          type: PRICE_MSG_CHALLENGE,
          token: TOKEN,
          item_code: 'SKU-1',
          site: window.location.host,
          user: 'ana@x.test',
          nonce: NONCE,
        },
      }),
    )
    expect(openerStub.postMessage).toHaveBeenCalledWith(
      {
        type: PRICE_MSG_PROOF,
        token: TOKEN,
        item_code: 'SKU-1',
        site: window.location.host,
        user: 'ana@x.test',
        nonce: NONCE,
      },
      window.location.origin,
    )

    // Step 4: clicking «Back to the sale» returns to POS and focuses opener
    const backBtn = root.querySelector('[data-pos-volver]')
    expect(backBtn).not.toBeNull()
    backBtn.click()
    await flush()
    expect(openerStub.postMessage).toHaveBeenCalledWith(
      {
        type: PRICE_MSG_RETURN,
        token: TOKEN,
        item_code: 'SKU-1',
        site: window.location.host,
        user: 'ana@x.test',
      },
      window.location.origin,
    )
    expect(openerStub.focus).toHaveBeenCalled()
  })

  it('sends return on tab close (pagehide) and supports /productos?ver=<item>&accion=precio', async () => {
    const query = new URLSearchParams({
      ver: 'SKU-1',
      accion: 'precio',
      price_list: 'Ventas',
      source: 'pos',
      context: TOKEN,
      site: window.location.host,
      user: 'ana@x.test',
    })
    const router = await mountAt(`/productos?${query.toString()}`)

    // Redirected in-SPA to /productos/SKU-1 without losing opener or handshake query
    expect(router.currentRoute.value.name).toBe('Producto')
    expect(router.currentRoute.value.params.item).toBe('SKU-1')
    expect(router.currentRoute.value.query.context).toBe(TOKEN)
    expect(router.currentRoute.value.query.source).toBe('pos')
    expect(router.currentRoute.value.query.ver).toBeUndefined()

    expect(openerStub.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: PRICE_MSG_READY, item_code: 'SKU-1' }),
      window.location.origin,
    )

    // Closing the tab sends return once
    window.dispatchEvent(new Event('pagehide'))
    const returns = openerStub.postMessage.mock.calls.filter(
      ([msg]) => msg.type === PRICE_MSG_RETURN,
    )
    expect(returns).toHaveLength(1)
    expect(returns[0][0]).toEqual({
      type: PRICE_MSG_RETURN,
      token: TOKEN,
      item_code: 'SKU-1',
      site: window.location.host,
      user: 'ana@x.test',
    })

    // Second pagehide does not duplicate return
    window.dispatchEvent(new Event('pagehide'))
    expect(
      openerStub.postMessage.mock.calls.filter(
        ([msg]) => msg.type === PRICE_MSG_RETURN,
      ),
    ).toHaveLength(1)
  })
})
