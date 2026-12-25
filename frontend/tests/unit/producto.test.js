import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import Producto from '@/pages/Producto.vue'
import { scrollWithin } from '@/utils/scrollWithin'
import { openOnTheWay } from '@/components/productos/enCamino'
import { productosBoot } from '@/composables/useProductos'
import { shellBoot } from '@/composables/muelleShell'
import '@/components/ui/MediaViewer.vue'
import PhotoGallery from '@/components/productos/PhotoGallery.vue'
import { shootProducts, useProductPhotos } from '@/composables/useProductPhotos'
import {
  newItemDraft,
  newItemPayload,
  newItemPriceLabel,
  newItemProblems,
  newItemRefusal,
  parseRate,
} from '../../src/composables/useProductos'
import { isNeutralModule } from '../../src/composables/muelleShell.js'
import { recoveryModule } from '../../src/utils/shellRoutes.js'
import {
  prefillFromQuery,
  prefillLine,
  returnWithDone,
} from '../../src/composables/useCompras.js'
import {
  activeFilters,
  backTarget,
  catalogArgs,
  catalogChoice,
  conteoReviewUrl,
  countDay,
  decodeSelection,
  documentLink,
  editPayload,
  encodeSelection,
  escanerDone,
  groupFacets,
  groupLabel,
  groupOf,
  groupRoute,
  healthChips,
  initials,
  isInventoryView,
  lastCountedLabel,
  ledgerReportUrl,
  listReturn,
  listState,
  loadLayout,
  loadShownLists,
  missingAcks,
  normalizeDays,
  normalizeView,
  notifyPriceOpener,
  parseDone,
  plain,
  priceCheck,
  priceMargin,
  pricePayload,
  priceStatus,
  priceUnit,
  problemOf,
  productKind,
  productRoute,
  purchaseRoute,
  rebaseEdit,
  recentPrices,
  reconciliationUrl,
  relativeAge,
  requestedAction,
  requestedLabel,
  rowActions,
  salesReportUrl,
  saveLayout,
  saveShownLists,
  scannerBinUrl,
  scannerItemUrl,
  scannerMoveUrl,
  scrollKey,
  selectable,
  selectionGroups,
  stockBadge,
  stockLabel,
  tierLines,
  TILE_TONES,
  tileTone,
  variantsLabel,
  visibleRows,
} from '../../src/composables/useProductos.js'
import { readReturn } from '@/vendor/muelle-shell/contracts'
import { readReturn as readReturn2 } from '../../src/vendor/muelle-shell/contracts'
import PackDialog from '@/components/productos/PackDialog.vue'
import LabelDialog from '@/components/productos/LabelDialog.vue'
import { toast } from 'frappe-ui'
import Productos from '@/pages/Productos.vue'
import CountDialog from '@/components/productos/CountDialog.vue'
import { pageShortcuts } from '@/composables/shellKeyboard'
import { scan, settleScan } from '@/components/escaneo/scanDoor'
import {
  entryLine,
  fixProblem,
  fixQty,
  groupSlots,
  holdLine,
  mermaRows,
  sinceText,
  totalsLine,
  viewCounts,
  viewSlots,
  wipRowLines,
} from '@/utils/piezasTaller'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Badge',
    'Button',
    'Dialog',
    'Dropdown',
    'FormControl',
    'Popover',
    'call',
    'createResource',
    'dayjs',
    'dayjsLocal',
    'getConfig',
    'setConfig',
    'toast',
  ])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      productoRecord: async (importOriginal) => ({
        ...(await importOriginal()),
        toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
      }),
      productoFotos: async (importOriginal) => ({
        ...(await importOriginal()),
        toast: Object.assign(vi.fn(), {
          success: (...args) => sent.toast('success', ...args),
          error: (...args) => sent.toast('error', ...args),
        }),
      }),
      productosPack: async (importOriginal) => ({
        ...(await importOriginal()),
        toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
      }),
      productosPage: async (importOriginal) => ({
        ...(await importOriginal()),
        toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
      }),
    },
    () => base,
  )
})

const sent = vi.hoisted(() => ({ post: null, toast: null }))

vi.mock('@/utils/catalogUpload', () => ({
  postPicture: (...args) => sent.post(...args),
}))

vi.mock('@/utils/scrollWithin', async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, scrollWithin: vi.fn(real.scrollWithin) }
})

// Cutting a picture to size needs a canvas; here it travels as picked.
vi.mock('@/components/ui/imageFiles', async (original) => ({
  ...(await original()),
  prepareImage: async (file) => file,
}))

// The product page with a mocked doco transport: the hero (group path, kind,
// actions, «Imprimir etiqueta»), price lists with validity, age and status,
// a service says it carries no stock, and cost appears only when the server
// sent it.
describe('productoRecord', () => {
  beforeAll(() => useStubs('productoRecord'))

  let record

  const service = () => ({
    item: {
      name: 'ABIBMEX000130',
      item_name: 'Recarga ABIB $130',
      item_group: 'Recargas',
      item_group_path: ['Recargas y Tiempo Aire', 'Recargas'],
      stock_uom: 'Nos',
      is_stock_item: 0,
      is_sales_item: 1,
      is_purchase_item: 0,
      has_serial_no: 0,
      has_batch_no: 0,
      description: 'Vigencia 15 días',
      barcodes: [],
      image: null,
      modified: '2026-10-08 10:00:00',
    },
    stock: { readable: true, rows: [], hidden: 0, total: 0, service: true },
    prices: {
      readable: true,
      default_price_list: 'Standard Selling',
      rows: [
        {
          price_list: 'Standard Selling',
          rate: 130,
          currency: 'MXN',
          uom: 'Nos',
          stock_uom: 'Nos',
          can_write: true,
          valid_from: '2026-05-29',
          valid_upto: null,
          updated: '2026-10-08 22:03:05',
          status: 'vigente',
        },
        {
          price_list: 'Precios Payjoy',
          rate: null,
          currency: 'MXN',
          uom: 'Nos',
          stock_uom: 'Nos',
          can_write: true,
          valid_from: null,
          valid_upto: null,
          updated: null,
          status: 'sin-precio',
        },
      ],
    },
    ledger: { readable: true, rows: [] },
    purchases: { readable: true, rows: [] },
    sales: { readable: true, rows: [] },
    price_history: {
      readable: true,
      source: 'mercado',
      rows: [
        {
          price_list: 'Standard Selling',
          old_rate: 135,
          new_rate: 130,
          currency: 'MXN',
          by: 'Administrator',
          at: '2026-10-07 22:03:05',
          first_price: 0,
          buying: 0,
        },
      ],
    },
    actions: [
      { key: 'price', label: 'Cambiar precio', enabled: true, primary: false },
      { key: 'edit', label: 'Editar datos', enabled: true, primary: false },
    ],
    can_edit: true,
    links: { labels: '/mercado/etiquetas?codes=ABIBMEX000130' },
    inventory: { scanner: true, scanner_user: true, stock_adjust: false },
  })

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  // Doco behind fetch: the record, then what each test answers (a value, a
  // function of the body, or a promise the test settles); `refused()` answers
  // as Doco refuses, OFFLINE as a dropped line.
  const OFFLINE = Symbol('offline')
  const refused = (excType, message, status = 417) => ({
    refused: {
      status,
      data: {
        exc_type: excType,
        _server_messages: JSON.stringify([JSON.stringify({ message })]),
      },
    },
  })
  function serveAll(replies = {}) {
    const calls = []
    fetch.mockImplementation(async (url, init) => {
      const method = String(url).split('.').pop()
      const body = init?.body ? JSON.parse(init.body) : {}
      calls.push([method, body])
      const reply = await (method === 'record'
        ? record
        : typeof replies[method] === 'function'
          ? replies[method](body)
          : replies[method])
      if (reply === OFFLINE) throw new TypeError('Failed to fetch')
      if (reply?.refused) {
        const { status, data } = reply.refused
        return {
          ok: false,
          status,
          json: async () => data,
          text: async () => JSON.stringify(data),
        }
      }
      const ok = reply !== undefined
      // Over the wire: a fresh copy each time, as the browser parses it; a
      // frappe-ui resource (a Link's options) reads the bare answer.
      const bare = !String(url).includes('/api/method/')
      const payload = JSON.stringify(
        bare ? reply ?? null : { message: ok ? reply : null },
      )
      return {
        ok,
        status: ok ? 200 : 404,
        json: async () => JSON.parse(payload),
        text: async () => payload,
      }
    })
    return calls
  }
  const deferred = () => {
    let resolve
    const promise = new Promise((done) => (resolve = done))
    return { promise, resolve }
  }
  // The page's own record reads (the record kit reads documentos.record too).
  const recordReads = (calls) =>
    calls.filter(([method, body]) => method === 'record' && !body.doctype)
      .length
  const saving = (scope = document) => scope.querySelector('[data-guardando]')

  let app

  let root

  async function mountAt(path) {
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        {
          path: '/productos',
          name: 'Productos',
          component: { render: () => null },
        },
        {
          path: '/inventario/movimientos',
          name: 'InventarioMovimientos',
          component: { render: () => null },
        },
        {
          path: '/productos/nuevo',
          name: 'ProductoNuevo',
          component: { render: () => null },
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
    productosBoot.value = {
      enabled: true,
      user: 'ana@x.test',
      today: '2026-10-14',
      stores: [],
      capabilities: {},
    }
    record = service()
    window.__ = globalThis.__
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const method = String(url).split('.').pop()
        return {
          ok: method === 'record',
          status: method === 'record' ? 200 : 404,
          json: async () => ({ message: method === 'record' ? record : null }),
        }
      }),
    )
  })

  afterEach(() => {
    shellBoot.value = null
    app?.unmount()
    root?.remove()
    vi.unstubAllGlobals()
  })

  const openBolt = async () => {
    root.querySelector('[data-testid="documentos-acciones"]').click()
    await flush()
    return root.querySelector('[data-testid="acciones"]')
  }

  describe('Producto', () => {
    it('a service: open hero, details with group path, prices with status and no stock to count', async () => {
      await mountAt('/productos/ABIBMEX000130')
      const text = root.textContent
      expect(text).toContain('Recarga ABIB $130')
      expect(text).toContain('Recargas y Tiempo Aire › Recargas')
      // The hero drops the duplicate group breadcrumb, kind chip and photo buttons.
      expect(root.querySelector('[data-group-path]')).toBeNull()
      expect(
        root.querySelector('[data-testid="producto-elegir-foto"]'),
      ).toBeNull()
      expect(
        root.querySelector('[data-testid="producto-tomar-foto"]'),
      ).not.toBeNull()
      expect(text).toContain('Service, no stock')
      expect(text).toContain('Service item: it carries no stock.')
      expect(text).not.toContain('No stock in your stores')
      expect(text).toContain('6 days ago')
      expect(text).toContain('Current')
      expect(text).toContain('No price')
      expect(text).toContain('since 29 may')
      expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/)
      expect(text).toContain('Add photo')
      // «Listas de precios» drops the repeated age chip and uses a pencil icon button.
      expect(root.querySelector('[data-price-age]')).toBeNull()
      const editPrice = root.querySelector('[data-precios-editar]')
      expect(editPrice.getAttribute('aria-label')).toBe('Cambiar precio')
      expect(editPrice.getAttribute('title')).toBe('Cambiar precio')
      // «Print label» prints here; the shell's Etiquetas (templates, several
      // products, the print history) stays one link away with this product on it.
      const label = [...root.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Print label'),
      )
      label.click()
      await flush()
      const sheets = [...document.querySelectorAll('a')].find((a) =>
        a.textContent.includes('More sizes and sheets in Etiquetas'),
      )
      expect(sheets.getAttribute('href')).toBe(
        '/crm/productos/etiquetas?codigos=ABIBMEX000130',
      )
      // The price history: old struck through, new, the change.
      expect(text).toMatch(/-3\.7%/)
      // No cost key from the server: no cost panel at all.
      expect(text).not.toContain('Cost and margin')
    })

    it('on a phone: no in-page back link, tonal bar without rule/shadow, at most four hero pills', async () => {
      const width = window.innerWidth
      const setWidth = (value) => {
        Object.defineProperty(window, 'innerWidth', {
          configurable: true,
          writable: true,
          value,
        })
        window.dispatchEvent(new Event('resize'))
      }
      setWidth(400)
      try {
        await mountAt('/productos/ABIBMEX000130')
        // The shell app bar carries the back arrow (meta.listParent).
        expect(
          [...root.querySelectorAll('button')].some((b) =>
            b.textContent.includes('Productos'),
          ),
        ).toBe(false)
        expect(root.querySelector('[data-group-path]')).toBeNull()
        const pills = [
          ...root.querySelectorAll('[data-hero-pills] [data-action]'),
        ].map((el) => el.dataset.action)
        // Etiqueta · Conteo · Precios live in the bottom bar (Shell D4e), so
        // the pills keep the rest and each action shows once.
        expect(pills).toEqual(['edit'])
        // A plain button with its label under the icon, not a frappe-ui Button.
        const edit = root.querySelector(
          '[data-hero-pills] [data-action="edit"]',
        )
        expect(edit.tagName).toBe('BUTTON')
        expect(edit.className).not.toMatch(/\bh-7\b/)
        // The bar is its own lazy chunk: wait for it, however busy the runner.
        await vi.waitFor(
          () => expect(root.querySelector('[data-producto-bar]')).toBeTruthy(),
          { timeout: 5000 },
        )
        const barEl = root.querySelector('[data-producto-bar]')
        expect(barEl.className).toContain(
          'bg-[var(--muelle-surface-container)]',
        )
        expect(barEl.className).not.toContain('border-t')
        expect(barEl.className).not.toContain('shadow-lg')
        const bar = [...barEl.querySelectorAll('button')]
        expect(
          bar.map((b) => [b.dataset.action, b.textContent.trim()]),
        ).toEqual([
          ['labels', 'Etiqueta'],
          ['price', 'Precios'],
        ])
        // «Precios» is the solid pill; «Etiqueta» is tonal.
        expect(bar[1].className).toMatch(/bg-surface-gray-10/)
        expect(bar[1].className).toContain('rounded-full')
        expect(bar[0].className).toContain(
          'bg-[var(--muelle-secondary-container)]',
        )
        expect(bar[0].className).toContain('rounded-full')
      } finally {
        setWidth(width)
      }
    })

    it('template quotes «from» its cheapest variant instead of «No price», with variant count', async () => {
      record.item.is_stock_item = 1
      record.variants = { count: 4, attributes: [] }
      record.prices = {
        readable: true,
        default_price_list: 'Standard Selling',
        from: {
          rate: 450,
          from: true,
          price_list: 'Standard Selling',
          currency: 'MXN',
        },
        rows: [
          {
            price_list: 'Standard Selling',
            rate: null,
            currency: 'MXN',
            uom: 'Nos',
            stock_uom: 'Nos',
            can_write: true,
            status: 'sin-precio',
          },
        ],
      }
      record.actions = [
        {
          key: 'variants',
          label: 'Ver variantes',
          enabled: true,
          primary: true,
        },
        {
          key: 'price',
          label: 'Cambiar precio',
          enabled: true,
          primary: false,
        },
        { key: 'edit', label: 'Editar datos', enabled: true, primary: false },
      ]
      await mountAt('/productos/ABIBMEX000130')
      const priceTile = root.querySelector('[data-hero-price]')
      expect(priceTile.textContent).toContain('from $450.00')
      expect(priceTile.textContent).not.toContain('No price')
      expect(priceTile.querySelector('.num')).not.toBeNull()
      expect(
        priceTile
          .querySelector('[data-hero-price-variants]')
          .textContent.trim(),
      ).toBe('4 variants')

      // Foreign currency uses tenant currency formatting instead of hardcoded symbols.
      record.prices.from.currency = 'USD'
      app.unmount()
      root.remove()
      await mountAt('/productos/ABIBMEX000130')
      expect(root.querySelector('[data-hero-price]').textContent).toContain(
        'from USD 450.00',
      )

      // When no variant has a price, «No price» appears.
      delete record.prices.from
      app.unmount()
      root.remove()
      await mountAt('/productos/ABIBMEX000130')
      expect(root.querySelector('[data-hero-price]').textContent).toContain(
        'No price',
      )
    })

    it('desktop hero shows one lit step plus at most three tonal pills; overflow and disallowed steps live in the bolt', async () => {
      record.item.is_stock_item = 1
      record.stock = {
        readable: true,
        hidden: 0,
        total: 4,
        service: false,
        rows: [
          {
            warehouse: 'Centro - D',
            label: 'Centro',
            actual_qty: 4,
            reserved_qty: 0,
            projected_qty: 4,
            ordered_qty: 0,
            reorder_level: null,
            state: 'ok',
            cajones: [],
            last_counted: null,
            counts_pending: [],
            can_request_count: true,
            negative: false,
          },
        ],
      }
      shellBoot.value = {
        modules: {
          documentos: {
            enabled: true,
            capabilities: { doctypes: ['Quotation'], create: ['Quotation'] },
          },
        },
      }
      record.actions = [
        {
          key: 'price',
          label: 'Cambiar precio',
          enabled: true,
          primary: false,
        },
        { key: 'edit', label: 'Editar datos', enabled: true, primary: false },
        {
          key: 'purchase',
          label: 'Pedir',
          enabled: true,
          primary: false,
        },
        {
          key: 'count',
          label: 'Pedir conteo',
          enabled: true,
          primary: false,
        },
        {
          key: 'merma',
          label: 'Registrar merma',
          enabled: false,
          reason: 'Las mermas las registra quien lleva el inventario.',
          primary: false,
        },
        {
          key: 'equipo',
          label: 'Usar en la tienda',
          enabled: true,
          primary: false,
        },
        {
          key: 'scanner',
          label: 'Ver en Escáner',
          enabled: true,
          primary: false,
        },
      ]
      await mountAt('/productos/ABIBMEX000130')
      const heroButtons = [
        ...root.querySelectorAll('[data-hero-actions] [data-action]'),
      ]
      expect(heroButtons.map((b) => b.dataset.action)).toEqual([
        'price',
        'labels',
        'count',
        'purchase',
      ])
      expect(heroButtons[0].className).toContain('bg-surface-gray-10')
      for (const tonal of heroButtons.slice(1))
        expect(tonal.className).toContain(
          'bg-[var(--muelle-secondary-container)]',
        )
      // No faded pills in the hero, and no href="#…" anchors.
      expect(root.querySelector('header a[href^="#"]')).toBeNull()
      expect(root.querySelector('[data-hero-actions] .opacity-60')).toBeNull()

      const bolt = await openBolt()
      const boltItems = [...bolt.querySelectorAll('[data-accion]')]
      const labels = boltItems.map((el) => el.textContent)
      expect(labels.some((t) => t.includes('Editar datos'))).toBe(true)
      expect(labels.some((t) => t.includes('Quote'))).toBe(true)
      expect(labels.some((t) => t.includes('Avísame cuando baje'))).toBe(true)
      expect(labels.some((t) => t.includes('Usar en la tienda'))).toBe(true)
      expect(labels.some((t) => t.includes('Ver en Escáner'))).toBe(true)
      // The hero's four steps are not repeated in the bolt.
      expect(labels.some((t) => t.includes('Cambiar precio'))).toBe(false)
      expect(labels.some((t) => t.includes('Print label'))).toBe(false)
      // A disallowed step sits in the bolt with aria-disabled and its reason.
      const mermaRow = boltItems.find((el) =>
        el.textContent.includes('Registrar merma'),
      )
      expect(mermaRow.getAttribute('aria-disabled')).toBe('true')
      expect(mermaRow.textContent).toContain(
        'Las mermas las registra quien lleva el inventario.',
      )
    })

    it('hero tiles scroll within the container via scrollWithin instead of hash anchors', async () => {
      scrollWithin.mockClear()
      await mountAt('/productos/ABIBMEX000130')
      const priceTile = root.querySelector('[data-hero-price]')
      const stockTile = root.querySelector('[data-hero-stock]')
      expect(priceTile.tagName).toBe('BUTTON')
      expect(stockTile.tagName).toBe('BUTTON')
      expect(priceTile.className).not.toContain('ring-1')
      expect(stockTile.className).not.toContain('ring-1')
      priceTile.click()
      expect(scrollWithin).toHaveBeenCalledWith(
        root.querySelector('#precios'),
        { block: 'start' },
      )
      stockTile.click()
      expect(scrollWithin).toHaveBeenCalledWith(
        root.querySelector('#existencias'),
        { block: 'start' },
      )
    })

    it('«Cotizar» opens a new cotización with the product, only for who may create one', async () => {
      const quoteButton = () =>
        [...root.querySelectorAll('button')].find(
          (b) => b.textContent.trim() === 'Quote',
        )
      // No Quotation in the boot's create list: no «Cotizar».
      shellBoot.value = {
        modules: {
          documentos: {
            enabled: true,
            capabilities: { doctypes: ['Quotation'], create: [] },
          },
        },
      }
      await mountAt('/productos/ABIBMEX000130')
      expect(quoteButton()).toBeUndefined()
      app.unmount()
      root.remove()

      shellBoot.value.modules.documentos.capabilities.create = ['Quotation']
      const router = await mountAt('/productos/ABIBMEX000130')
      quoteButton().click()
      await flush()
      expect(router.currentRoute.value.path).toBe(
        '/documentos/cotizaciones/nuevo',
      )
      expect(router.currentRoute.value.query).toEqual({
        articulo: 'ABIBMEX000130',
      })
      app.unmount()
      root.remove()

      // Not for sale: nothing to quote.
      record.item.is_sales_item = 0
      await mountAt('/productos/ABIBMEX000130')
      expect(quoteButton()).toBeUndefined()
    })

    it('a worker with no store assigned is not told the product is sold out', async () => {
      record.item.is_stock_item = 1
      record.stock = {
        readable: true,
        rows: [],
        hidden: 0,
        total: 0,
        service: false,
        unassigned: true,
      }
      await mountAt('/productos/ABIBMEX000130')
      const text = root.textContent
      expect(text).toContain('You do not see it')
      expect(text).toContain('Ask your manager to assign you a store')
      expect(text).toContain('You have no store assigned')
      expect(text).toContain("You see no store's movements")
      expect(text).not.toContain('Sold out in your stores')
      expect(text).not.toContain('Total 0')
      // A shop list it cannot see: the price is unseen, not «No price».
      record.prices = { readable: true, default_price_list: null, rows: [] }
      app.unmount()
      root.remove()
      await mountAt('/productos/ABIBMEX000130')
      const tile = root.querySelector('[data-price-unassigned]')
      expect(tile?.textContent.trim()).toBe('You do not see it')
    })

    it('movements name who moved them and «See all» opens the kardex', async () => {
      record.item.is_stock_item = 1
      record.stock.service = false
      record.ledger.rows = Array.from({ length: 7 }, (_, n) => ({
        id: `sle-${n}`,
        kind: 'venta',
        verb: 'Venta',
        party: 'Juan Pérez',
        qty: -1,
        uom: 'Nos',
        balance: 6 - n,
        store: 'Centro',
        warehouse: 'Centro - D',
        by: 'Marco Ponce',
        date: '2026-10-14',
        time: '12:41',
        voucher: {
          doctype: 'Sales Invoice',
          name: `SINV-${n}`,
          readable: true,
        },
        voucher_type: 'Sales Invoice',
        voucher_no: `SINV-${n}`,
        actual_qty: -1,
        qty_after_transaction: 6 - n,
        posting_date: '2026-10-14',
      }))
      await mountAt('/productos/ABIBMEX000130')
      const list = root.querySelector('[data-producto-movements]')
      expect(list.querySelectorAll('[data-kardex-row]')).toHaveLength(5)
      expect(list.textContent).toContain('Venta · Juan Pérez')
      expect(list.textContent).toContain('Marco Ponce')
      expect(list.textContent).toContain('−1 pza')
      expect(list.querySelector('a[href^="/app/"]')).toBeNull()
      const all = root.querySelector('[data-producto-movements-all]')
      expect(all.getAttribute('href')).toBe(
        '/crm/inventario/movimientos?articulo=ABIBMEX000130',
      )
    })

    it('«How it sells»: velocity, last sale, days of stock and «Reorder» for what the store «Reordenar» buys', async () => {
      record.item.is_stock_item = 1
      record.item.is_purchase_item = 1
      record.stock = {
        readable: true,
        hidden: 0,
        total: 2,
        service: false,
        rows: [
          {
            warehouse: 'Centro - D',
            label: 'Centro',
            actual_qty: 11,
            projected_qty: 11,
            reorder_level: 0,
            state: 'ok',
            cajones: [],
          },
          {
            // An older minimum saved without its amount to order.
            warehouse: 'Bodega - D',
            label: 'Bodega',
            actual_qty: 0,
            projected_qty: 0,
            reorder_level: 10,
            reorder_qty: 0,
            state: 'faltan',
            cajones: [],
          },
        ],
      }
      record.actions.push({
        key: 'purchase',
        label: 'Pedir',
        enabled: true,
        primary: true,
        warehouse: 'Bodega - D',
        qty: null,
      })
      // Doco suggests what is missing there: 10.
      record.reorder = {
        modified: '2026-10-08 10:00:00',
        can_edit: false,
        stores: [
          {
            warehouse: 'Centro - D',
            label: 'Centro',
            actual_qty: 11,
            reorder_level: 0,
            reorder_qty: 0,
            suggested_qty: 0,
            state: 'sin_minimo',
            watch: null,
          },
          {
            warehouse: 'Bodega - D',
            label: 'Bodega',
            actual_qty: 0,
            reorder_level: 10,
            reorder_qty: 0,
            suggested_qty: 10,
            state: 'faltan',
            watch: null,
          },
        ],
      }
      record.insights = {
        readable: true,
        uom: 'Nos',
        sold_30: 9,
        sold_90: 9,
        per_day: 0.1,
        last_sale: {
          date: '2026-10-14',
          qty: 1,
          store: 'Centro',
          party: 'Juan Pérez',
          rate: 130,
          voucher: { doctype: 'Sales Invoice', name: 'SINV-1', readable: true },
        },
        last_purchase: null,
        cover: [
          { warehouse: 'Centro - D', label: 'Centro', days: 110, per_day: 0.1 },
          { warehouse: 'Bodega - D', label: 'Bodega', days: 0, per_day: 0 },
        ],
        channels: [{ key: 'web', label: 'Tienda en línea', on: true }],
      }
      const router = await mountAt('/productos/ABIBMEX000130')
      // A stocked item offers «Avísame cuando baje» (in hero or bolt); a service does not.
      const hasAvisame =
        [...root.querySelectorAll('button')].some((b) =>
          b.textContent.includes('Avísame cuando baje'),
        ) ||
        Boolean((await openBolt())?.textContent.includes('Avísame cuando baje'))
      expect(hasAvisame).toBe(true)
      const box = root.querySelector('[data-producto-insights]')
      expect(box.textContent).toContain('Sold in 30 days')
      expect(box.textContent).toContain('9 pzas')
      expect(box.textContent).toContain('1 every 10 days')
      // A narrow phone gets two columns; the pace takes the whole row.
      expect(box.querySelector('[data-insights-kpis]').className).toMatch(
        /\bgrid-cols-2\b.*\bsm:grid-cols-3\b/,
      )
      expect(
        box.querySelector('[data-insights-kpi="day"]').className,
      ).toContain('col-span-2')
      expect(box.textContent).toContain('Juan Pérez')
      expect(box.textContent).toContain('About 110 days')
      expect(box.textContent).toContain('Out of stock')
      expect(box.textContent).toContain('Tienda en línea')
      // Margin by month travels only with cost.
      expect(box.querySelector('[data-insights-trend]')).toBeNull()
      const buttons = box.querySelectorAll('[data-insights-reorder]')
      expect(buttons).toHaveLength(1)
      buttons[0].click()
      await flush()
      expect(router.currentRoute.value.name).toBe('CompraNueva')
      expect(router.currentRoute.value.query).toMatchObject({
        warehouse: 'Bodega - D',
        qty: '10',
      })
      // The store's «Reordenar» in «Mínimos por tienda» buys the same.
      await router.push('/productos/ABIBMEX000130')
      await flush()
      root
        .querySelector(
          '[data-minimos-store="Bodega - D"] [data-minimos-reorder]',
        )
        .click()
      await flush()
      expect(router.currentRoute.value.name).toBe('CompraNueva')
      expect(router.currentRoute.value.query).toMatchObject({
        warehouse: 'Bodega - D',
        qty: '10',
      })
    })

    it('«Ajustar» saves a draft ajuste for the store with the motivo, then opens it', async () => {
      record.item.is_stock_item = 1
      record.stock = {
        readable: true,
        hidden: 0,
        total: 4,
        service: false,
        rows: [
          {
            warehouse: 'Centro - D',
            label: 'Centro',
            actual_qty: 4,
            reserved_qty: 1,
            projected_qty: 3,
            ordered_qty: 0,
            reorder_level: null,
            state: 'ok',
            cajones: [],
            last_counted: null,
            counts_pending: [],
            can_request_count: true,
            negative: false,
          },
        ],
      }
      const adjustButton = () => root.querySelector('[data-producto-ajustar]')
      // Without the Stock Reconciliation rights: no «Ajustar».
      await mountAt('/productos/ABIBMEX000130')
      expect(adjustButton()).toBeNull()
      app.unmount()
      root.remove()

      record.inventory.stock_adjust = true
      const saved = []
      fetch.mockImplementation(async (url, init) => {
        const method = String(url).split('.').pop()
        if (method === 'save') saved.push(JSON.parse(init.body))
        const message =
          method === 'record'
            ? record
            : method === 'save'
              ? { name: 'MAT-RECO-0001', docstatus: 0 }
              : null
        return {
          ok: !!message,
          status: message ? 200 : 404,
          json: async () => ({ message }),
        }
      })
      const router = await mountAt('/productos/ABIBMEX000130')
      router.addRoute({
        path: '/inventario/ajustes/:name',
        name: 'Ajuste',
        component: { render: () => null },
      })
      adjustButton().click()
      // The sheet loads on first open.
      await vi.waitFor(() =>
        expect(document.querySelector('[data-ajustar-sheet]')).not.toBeNull(),
      )
      const sheet = document.querySelector('[data-ajustar-sheet]')
      expect(sheet.textContent).toContain('Original: 4')
      const qty = document.querySelector('[data-ajustar-qty]')
      expect(qty.value).toBe('4')
      // Unchanged: nothing to save.
      expect(document.querySelector('[data-ajustar-guardar]').disabled).toBe(
        true,
      )
      document.querySelector('[data-ajustar-mas]').click()
      await flush()
      expect(qty.value).toBe('5')
      expect(
        document.querySelector('[data-ajustar-diferencia]').textContent,
      ).toContain('+1')
      // Disponible = new count − reserved.
      expect(
        document.querySelector('[data-ajustar-resumen]').textContent,
      ).toMatch(/Disponible\s*4/)
      document.querySelector('[data-ajustar-motivo]').click()
      await flush()
      ;[...document.querySelectorAll('[role="radio"]')]
        .find((el) => el.textContent.includes('Dañado'))
        .click()
      await flush()
      document.querySelector('[data-ajustar-guardar]').click()
      await flush()
      expect(saved).toHaveLength(1)
      expect(saved[0].doctype).toBe('Stock Reconciliation')
      expect(JSON.parse(saved[0].values)).toEqual({
        purpose: 'Stock Reconciliation',
        set_warehouse: 'Centro - D',
        items: [
          { item_code: 'ABIBMEX000130', warehouse: 'Centro - D', qty: 5 },
        ],
      })
      expect(saved[0].comment).toBe('Motivo: Dañado')
      expect(router.currentRoute.value.path).toBe(
        '/inventario/ajustes/MAT-RECO-0001',
      )
    })

    it('«Ajustar» refused while its ajuste opened at the tap: back on the product, the sheet as typed with the reason', async () => {
      record.item.is_stock_item = 1
      record.item.stock_uom = 'Pieza'
      record.inventory.stock_adjust = true
      record.stock = {
        readable: true,
        hidden: 0,
        total: 4,
        service: false,
        rows: [
          {
            warehouse: 'Centro - D',
            label: 'Centro',
            actual_qty: 4,
            reserved_qty: 0,
            projected_qty: 4,
            ordered_qty: 0,
            reorder_level: null,
            state: 'ok',
            cajones: [],
            last_counted: null,
            counts_pending: [],
            can_request_count: true,
            negative: false,
          },
        ],
      }
      let refuse
      const refused = new Promise((resolve) => (refuse = resolve))
      fetch.mockImplementation(async (url) => {
        const method = String(url).split('.').pop()
        if (method === 'save') {
          await refused
          const body = JSON.stringify({
            exc_type: 'ValidationError',
            _server_messages: JSON.stringify([
              JSON.stringify({ message: 'El almacén está cerrado.' }),
            ]),
          })
          return { ok: false, status: 417, text: async () => body }
        }
        const message = method === 'record' ? record : null
        return {
          ok: !!message,
          status: message ? 200 : 404,
          json: async () => ({ message }),
        }
      })
      const router = await mountAt('/productos/ABIBMEX000130')
      // the ajuste's record page paints a stand-in while it saves
      router.addRoute({
        path: '/inventario/:slug/:name',
        name: 'InventarioDocumento',
        component: { render: () => null },
      })
      root.querySelector('[data-producto-ajustar]').click()
      await vi.waitFor(() =>
        expect(document.querySelector('[data-ajustar-sheet]')).not.toBeNull(),
      )
      document.querySelector('[data-ajustar-mas]').click()
      await flush()
      document.querySelector('[data-ajustar-motivo]').click()
      await flush()
      ;[...document.querySelectorAll('[role="radio"]')]
        .find((el) => el.textContent.includes('Dañado'))
        .click()
      await flush()
      document.querySelector('[data-ajustar-guardar]').click()
      await flush()
      expect(router.currentRoute.value.path).toMatch(
        /^\/inventario\/ajustes\/guardando-/,
      )
      const { documentOnTheWay, seedToday } = await import(
        '@/documentos/enCamino'
      )
      const standIn = documentOnTheWay(router.currentRoute.value.params.name)
      // dated today, as ERPNext dates the ajuste; the line in the product's unit
      expect(standIn.header.date).toBe(seedToday())
      expect(standIn.items.rows[0]).toMatchObject({
        qty: 5,
        current_qty: 4,
        stock_uom: 'Pieza',
      })
      refuse()
      await vi.waitFor(() =>
        expect(router.currentRoute.value.path).toBe('/productos/ABIBMEX000130'),
      )
      // the reason sits by «Guardar borrador», in sight
      await vi.waitFor(() =>
        expect(
          document.querySelector(
            '[data-ui-sheet][data-state="open"] [data-ui-sheet-actions] [role="alert"]',
          )?.textContent,
        ).toContain('El almacén está cerrado.'),
      )
      expect(document.querySelector('[data-ajustar-qty]').value).toBe('5')
      expect(
        document.querySelector('[data-ajustar-motivo]').textContent,
      ).toContain('Dañado')
    })

    it('«Registrar merma» sits with the actions and on the store; it writes the pieces off and says what is left', async () => {
      record.item.is_stock_item = 1
      record.stock = {
        readable: true,
        hidden: 0,
        total: 4,
        service: false,
        rows: [
          {
            warehouse: 'Centro - D',
            label: 'Centro',
            actual_qty: 4,
            reserved_qty: 0,
            projected_qty: 4,
            ordered_qty: 0,
            reorder_level: null,
            state: 'ok',
            cajones: [],
            last_counted: null,
            counts_pending: [],
            can_request_count: true,
            negative: false,
          },
        ],
      }
      const merma = {
        key: 'merma',
        label: 'Registrar merma',
        enabled: false,
        reason: 'Las mermas las registra quien lleva el inventario.',
        mode: 'draft',
        reasons: [{ key: 'danado', label: 'Dañado' }],
      }
      record.actions.push(merma)
      const heroButton = () => root.querySelector('[data-action="merma"]')
      const storeButton = () => root.querySelector('[data-producto-merma]')
      // Who cannot: the disallowed step leaves the hero and sits in the bolt with its reason; no button on the store.
      await mountAt('/productos/ABIBMEX000130')
      expect(heroButton()).toBeNull()
      expect(storeButton()).toBeNull()
      const bolt = await openBolt()
      const mermaBolt = [...bolt.querySelectorAll('[data-accion]')].find((el) =>
        el.textContent.includes('Registrar merma'),
      )
      expect(mermaBolt).not.toBeNull()
      expect(mermaBolt.getAttribute('aria-disabled')).toBe('true')
      expect(mermaBolt.textContent).toContain(merma.reason)
      app.unmount()
      root.remove()

      Object.assign(merma, { enabled: true, reason: null, mode: 'confirm' })
      const sent = []
      fetch.mockImplementation(async (url, init) => {
        const method = String(url).split('.').pop()
        if (method === 'register') sent.push(JSON.parse(init.body))
        const message =
          method === 'record'
            ? record
            : method === 'register'
              ? {
                  entry: 'MAT-STE-0009',
                  confirmed: true,
                  qty: 1,
                  uom: 'Nos',
                  warehouse: 'Centro - D',
                  store: 'Centro',
                  left: 3,
                }
              : null
        return {
          ok: !!message,
          status: message ? 200 : 404,
          json: async () => ({ message }),
        }
      })
      const router = await mountAt('/productos/ABIBMEX000130')
      router.addRoute({
        path: '/inventario/entradas/:name',
        name: 'Entrada',
        component: { render: () => null },
      })
      // When enabled, «Registrar merma» is available via the store button and bolt.
      expect(storeButton()).not.toBeNull()
      storeButton().click()
      // The sheet loads on first open.
      await vi.waitFor(() =>
        expect(document.querySelector('[data-merma-sheet]')).not.toBeNull(),
      )
      expect(
        document.querySelector('[data-merma-efecto]').textContent.trim(),
      ).toBe('Sale del inventario ahora. Quedan 3 pzas en Centro.')
      document.querySelector('[data-merma-guardar]').click()
      await flush()
      expect(sent).toHaveLength(1)
      expect(sent[0]).toMatchObject({
        item: 'ABIBMEX000130',
        warehouse: 'Centro - D',
        qty: 1,
        reason: 'danado',
      })
      const said = root.querySelector('[role="status"]')
      expect(said.textContent).toContain(
        'Merma registrada: 1 pza menos en Centro. Quedan 3.',
      )
      const link = said.querySelector('a')
      expect(link.textContent).toBe('Ver la salida')
      expect(link.getAttribute('href')).toBe(
        '/crm/inventario/entradas/MAT-STE-0009',
      )
    })

    it('cost and margin only when the server sends them', async () => {
      record.cost = {
        last_cost: 80,
        valuation_rate: 82,
        currency: 'MXN',
        basis_price_list: 'Standard Selling',
        basis_rate: 130,
        basis_cost: 'last_cost',
        margin: 50,
        margin_pct: 38.46,
      }
      await mountAt('/productos/ABIBMEX000130')
      const text = root.textContent
      expect(text).toContain('Cost and margin')
      expect(text).toContain('38.5%')
      // The figures carry the margin; a line only says why one is missing.
      expect(text).not.toContain('Margin over')
      expect(text).not.toContain('No margin')
      expect(text).not.toContain('Unit: Nos')
      // Open section split by a hairline rule, no outer card border.
      const costSection = root.querySelector(
        'section[aria-label="Cost and margin"]',
      )
      expect(costSection.classList).toContain('border-outline-gray-1')
      expect(costSection.classList).not.toContain('border-outline-gray-2')
    })

    it('a margin without its cost says why it reads «—»', async () => {
      record.cost = {
        last_cost: null,
        valuation_rate: null,
        currency: 'MXN',
        basis_price_list: 'Standard Selling',
        basis_rate: 130,
        basis_cost: 'last_cost',
        margin: null,
        margin_pct: null,
      }
      await mountAt('/productos/ABIBMEX000130')
      expect(root.textContent).toContain('No margin: the cost is missing.')
    })

    it('«All settings» opens every setting of the product', async () => {
      await mountAt('/productos/ABIBMEX000130')
      const link = root.querySelector('[data-producto-ajustes]')
      expect(link.textContent).toContain('All settings')
      expect(link.getAttribute('href')).toBe(
        '/crm/productos/ABIBMEX000130/ajustes',
      )
    })
  })

  // «Mínimos por tienda» (Shell SPEC §6 DD9): the stock section holds each
  // store's minimum from the record's `reorder` block, with «Reordenar»,
  // «Avísame» / «Quitar aviso» and «Poner mínimo» per store; a tap opens that
  // store's minimum (MinimoSheet, see reorderLevels.test.js).
  describe('Mínimos por tienda', () => {
    const MODIFIED = '2026-10-08 10:00:00'
    const stores = () => [
      {
        warehouse: 'Centro - D',
        label: 'Centro',
        actual_qty: 2,
        reorder_level: 5,
        reorder_qty: 10,
        suggested_qty: 10,
        state: 'bajo',
        watch: { name: 'AV-1', status: 'activo' },
      },
      {
        warehouse: 'Bodega - D',
        label: 'Bodega',
        actual_qty: 0,
        reorder_level: 0,
        reorder_qty: 0,
        suggested_qty: 0,
        state: 'sin_minimo',
        watch: null,
      },
      {
        warehouse: 'Norte - D',
        label: 'Norte',
        actual_qty: 0,
        reorder_level: 4,
        reorder_qty: 6,
        suggested_qty: 6,
        state: 'faltan',
        watch: null,
      },
    ]
    function stocked({ canEdit = true, list = stores() } = {}) {
      record.item.is_stock_item = 1
      record.item.is_purchase_item = 1
      record.stock = {
        readable: true,
        hidden: 0,
        total: 2,
        service: false,
        rows: [
          {
            warehouse: 'Centro - D',
            label: 'Centro',
            actual_qty: 2,
            reserved_qty: 0,
            projected_qty: 2,
            reorder_level: 5,
            reorder_qty: 10,
            state: 'bajo',
            cajones: [],
            last_counted: null,
            counts_pending: [],
            can_request_count: true,
            negative: false,
          },
        ],
      }
      record.actions.push({
        key: 'purchase',
        label: 'Pedir',
        enabled: true,
        primary: true,
      })
      record.reorder = { modified: MODIFIED, can_edit: canEdit, stores: list }
    }
    const serve = serveAll
    const row = (warehouse) =>
      root.querySelector(`[data-minimos-store="${warehouse}"]`)
    const words = (el) => el?.textContent.replace(/\s+/g, ' ').trim()
    const sheet = () => document.querySelector('[data-minimo-sheet]')
    // Bodega holds none and keeps no minimum: it waits under the fold.
    const openQuiet = async () => {
      root.querySelector('[data-quiet-stores]').click()
      await flush()
    }

    it('one row per store with its minimum, state and watch; «Reordenar» buys what Doco suggests', async () => {
      stocked()
      serve()
      const router = await mountAt('/productos/ABIBMEX000130')
      const section = root.querySelector('#existencias')
      expect(words(section.querySelector('h2'))).toBe('Minimums by store')
      // The rows say it: no sentence under the heading.
      expect(section.querySelector('header p')).toBeNull()
      // The stores with stock first, then those that hold none yet; a store
      // with nothing there and no minimum waits under one line.
      const listed = () =>
        [...section.querySelectorAll('[data-minimos-store]')].map(
          (el) => el.dataset.minimosStore,
        )
      expect(listed()).toEqual(['Centro - D', 'Norte - D'])
      const fold = section.querySelector('[data-quiet-stores]')
      expect(words(fold)).toBe('1 store with no stock or minimum')
      expect(fold.getAttribute('aria-expanded')).toBe('false')
      await openQuiet()
      expect(listed()).toEqual(['Centro - D', 'Norte - D', 'Bodega - D'])
      expect(words(fold)).toBe('Hide the stores with no stock or minimum')
      expect(fold.getAttribute('aria-expanded')).toBe('true')

      const centro = row('Centro - D')
      expect(words(centro.querySelector('[data-minimos-line]'))).toBe(
        'On hand 2 · Minimum 5 · Order 10',
      )
      // The minimum is said once, in its line.
      expect(centro.textContent).toContain('Reserved 0 · Projected 2')
      expect(centro.textContent).not.toContain('Projected 2 · Minimum 5')
      expect(words(centro.querySelector('[data-minimos-state]'))).toBe(
        'Below minimum',
      )
      expect(words(centro.querySelector('[data-minimos-watch]'))).toBe(
        'Alert on',
      )
      expect(centro.querySelector('[data-minimos-watch-off]')).not.toBeNull()
      expect(centro.querySelector('[data-minimos-watch-on]')).toBeNull()
      expect(centro.querySelector('[data-minimos-set]')).toBeNull()

      const bodega = row('Bodega - D')
      expect(words(bodega.querySelector('[data-minimos-line]'))).toBe(
        'On hand 0 · No minimum',
      )
      expect(words(bodega.querySelector('[data-minimos-state]'))).toBe(
        'No minimum',
      )
      expect(bodega.querySelector('[data-minimos-reorder]')).toBeNull()
      expect(bodega.querySelector('[data-minimos-watch-on]')).toBeNull()
      const set = bodega.querySelector('[data-minimos-set]')
      expect(words(set)).toBe('Set minimum')
      expect(set.getAttribute('aria-label')).toBe('Set minimum · Bodega')
      // A store with no stock of it shows no stock tools.
      expect(bodega.textContent).not.toContain('Count now')

      const norte = row('Norte - D')
      expect(words(norte.querySelector('[data-minimos-state]'))).toBe(
        'Without stock',
      )
      expect(norte.querySelector('[data-minimos-watch-on]')).not.toBeNull()
      const reorder = norte.querySelector('[data-minimos-reorder]')
      expect(reorder.getAttribute('aria-label')).toBe('Reorder · Norte')
      reorder.click()
      await flush()
      expect(router.currentRoute.value.name).toBe('CompraNueva')
      expect(router.currentRoute.value.query).toMatchObject({
        item: 'ABIBMEX000130',
        warehouse: 'Norte - D',
        qty: '6',
      })
    })

    it('«Avísame» and «Quitar aviso» turn at the tap; their answers patch the row, no record read', async () => {
      const { toast } = await import('frappe-ui')
      toast.success.mockClear()
      stocked()
      const avisame = deferred()
      const quitar = deferred()
      const calls = serve({
        avisame_stock: () => avisame.promise,
        quitar: () => quitar.promise,
      })
      await mountAt('/productos/ABIBMEX000130')
      const before = recordReads(calls)
      row('Norte - D').querySelector('[data-minimos-watch-on]').click()
      await nextTick()
      // At the tap: «Quitar aviso» and the store still saving.
      expect(
        row('Norte - D').querySelector('[data-minimos-watch-on]'),
      ).toBeNull()
      expect(
        row('Norte - D').querySelector('[data-minimos-watch-off]'),
      ).not.toBeNull()
      expect(saving(row('Norte - D'))).not.toBeNull()
      expect(calls.find(([method]) => method === 'avisame_stock')[1]).toEqual({
        item_code: 'ABIBMEX000130',
        warehouse: 'Norte - D',
      })
      avisame.resolve({
        name: 'AV-2',
        condition: 'Cuando baje de 4 en Norte',
        status: 'Activo',
        note: '',
      })
      await flush()
      expect(saving(row('Norte - D'))).toBeNull()
      expect(toast.success).toHaveBeenCalledWith(
        'Done. I will let you know: cuando baje de 4 en Norte.',
      )
      // «Quitar aviso» right after removes the aviso the answer named.
      row('Norte - D').querySelector('[data-minimos-watch-off]').click()
      await nextTick()
      expect(
        row('Norte - D').querySelector('[data-minimos-watch-on]'),
      ).not.toBeNull()
      expect(saving(row('Norte - D'))).not.toBeNull()
      quitar.resolve({ ok: true })
      await flush()
      expect(calls.find(([method]) => method === 'quitar')[1]).toEqual({
        name: 'AV-2',
      })
      expect(toast.success).toHaveBeenCalledWith('Alert removed.')
      expect(saving(row('Norte - D'))).toBeNull()
      expect(recordReads(calls)).toBe(before)
    })

    it('a refused «Avísame» turns back with Doco’s words', async () => {
      const { toast } = await import('frappe-ui')
      toast.error.mockClear()
      stocked()
      const answer = deferred()
      serve({ avisame_stock: () => answer.promise })
      await mountAt('/productos/ABIBMEX000130')
      row('Norte - D').querySelector('[data-minimos-watch-on]').click()
      await nextTick()
      expect(
        row('Norte - D').querySelector('[data-minimos-watch-off]'),
      ).not.toBeNull()
      answer.resolve(
        refused(
          'ValidationError',
          'Esta tienda no tiene mínimo. Pon uno primero y vuelve a pedir el aviso.',
        ),
      )
      await flush()
      expect(
        row('Norte - D').querySelector('[data-minimos-watch-on]'),
      ).not.toBeNull()
      expect(
        row('Norte - D').querySelector('[data-minimos-watch-off]'),
      ).toBeNull()
      expect(saving(row('Norte - D'))).toBeNull()
      expect(toast.error).toHaveBeenCalledWith(
        'Esta tienda no tiene mínimo. Pon uno primero y vuelve a pedir el aviso.',
      )
    })

    it('«Guardar» closes the sheet and shows the store’s new line at the tap; «Avísame» right after stays on', async () => {
      stocked()
      const saved = deferred()
      const calls = serve({
        save_reorder: () => saved.promise,
        avisame_stock: {
          name: 'AV-3',
          condition: 'Cuando baje de 2 en Bodega',
          status: 'Activo',
          note: '',
        },
      })
      await mountAt('/productos/ABIBMEX000130')
      const before = recordReads(calls)
      await openQuiet()
      row('Bodega - D').querySelector('[data-minimos-set]').click()
      await vi.waitFor(() => expect(sheet()).not.toBeNull())
      const level = document.querySelector('input[data-minimo-level]')
      level.value = '2'
      level.dispatchEvent(new Event('input'))
      const order = document.querySelector('input[data-minimo-qty]')
      order.value = '5'
      order.dispatchEvent(new Event('input'))
      await flush()
      document.querySelector('[data-minimo-save]').click()
      await nextTick()
      // At the tap: the sheet is closing and the line says what was typed.
      await vi.waitFor(() => expect(sheet()).toBeNull())
      expect(
        words(row('Bodega - D').querySelector('[data-minimos-line]')),
      ).toBe('On hand 0 · Minimum 2 · Order 5')
      expect(saving(row('Bodega - D'))).not.toBeNull()
      // Its state by Doco's rule from the stock on screen: none on hand, so
      // the chip keeps its place and the store's name does not wrap twice.
      expect(
        words(row('Bodega - D').querySelector('[data-minimos-state]')),
      ).toBe('Without stock')
      const MODIFIED_NOW = '2026-10-08 10:05:00'
      saved.resolve({
        item: 'ABIBMEX000130',
        modified: MODIFIED_NOW,
        prices: record.prices,
        reorder: {
          modified: MODIFIED_NOW,
          can_edit: true,
          stores: stores().map((store) =>
            store.warehouse === 'Bodega - D'
              ? {
                  ...store,
                  reorder_level: 2,
                  reorder_qty: 5,
                  suggested_qty: 2,
                  state: 'faltan',
                }
              : store,
          ),
        },
      })
      await flush()
      expect(saving(row('Bodega - D'))).toBeNull()
      expect(
        words(row('Bodega - D').querySelector('[data-minimos-line]')),
      ).toBe('On hand 0 · Minimum 2 · Order 2')
      expect(
        words(row('Bodega - D').querySelector('[data-minimos-state]')),
      ).toBe('Without stock')
      // A second write within seconds of the first: its answer stays on screen.
      row('Bodega - D').querySelector('[data-minimos-watch-on]').click()
      await flush()
      expect(
        row('Bodega - D').querySelector('[data-minimos-watch-off]'),
      ).not.toBeNull()
      await new Promise((resolve) => setTimeout(resolve, 50))
      await flush()
      expect(
        row('Bodega - D').querySelector('[data-minimos-watch-off]'),
      ).not.toBeNull()
      expect(recordReads(calls)).toBe(before)
      // The next save compares against the version the answer brought.
      row('Bodega - D').querySelector('[data-minimos-open]').click()
      await vi.waitFor(() => expect(sheet()).not.toBeNull())
      document.querySelector('[data-minimo-clear]').click()
      await flush()
      document.querySelector('[data-minimo-clear-confirm]').click()
      await flush()
      expect(
        calls.filter(([method]) => method === 'save_reorder')[1][1].modified,
      ).toBe(MODIFIED_NOW)
    })

    it('a refused minimum puts the line back and opens the sheet again as typed, with the reason', async () => {
      stocked()
      const answer = deferred()
      const calls = serve({ save_reorder: () => answer.promise })
      await mountAt('/productos/ABIBMEX000130')
      row('Centro - D').querySelector('[data-minimos-open]').click()
      await vi.waitFor(() => expect(sheet()).not.toBeNull())
      const level = document.querySelector('input[data-minimo-level]')
      level.value = '8'
      level.dispatchEvent(new Event('input'))
      await flush()
      document.querySelector('[data-minimo-save]').click()
      await vi.waitFor(() => expect(sheet()).toBeNull())
      expect(
        words(row('Centro - D').querySelector('[data-minimos-line]')),
      ).toBe('On hand 2 · Minimum 8 · Order 10')
      const reads = recordReads(calls)
      answer.resolve(
        refused(
          'PermissionError',
          'Los datos de este artículo los cambia quien mantiene el catálogo. Usa «Pedir cambio».',
          403,
        ),
      )
      await vi.waitFor(() => expect(sheet()).not.toBeNull())
      expect(
        words(row('Centro - D').querySelector('[data-minimos-line]')),
      ).toBe('On hand 2 · Minimum 5 · Order 10')
      expect(saving(row('Centro - D'))).toBeNull()
      expect(document.querySelector('input[data-minimo-level]').value).toBe('8')
      expect(words(document.querySelector('[data-minimo-error]'))).toBe(
        'Los datos de este artículo los cambia quien mantiene el catálogo. Usa «Pedir cambio».',
      )
      // The sheet's refresh reads the record again, never the copy the page
      // read seconds ago.
      await flush()
      expect(recordReads(calls)).toBe(reads + 1)
    })

    it('a store tapped while another’s minimum is saving opens after its answer; a refusal keeps the sheet on the store it names', async () => {
      stocked()
      const answer = deferred()
      serve({ save_reorder: () => answer.promise })
      await mountAt('/productos/ABIBMEX000130')
      row('Centro - D').querySelector('[data-minimos-open]').click()
      await vi.waitFor(() => expect(sheet()).not.toBeNull())
      const level = document.querySelector('input[data-minimo-level]')
      level.value = '8'
      level.dispatchEvent(new Event('input'))
      await flush()
      document.querySelector('[data-minimo-save]').click()
      await vi.waitFor(() => expect(sheet()).toBeNull())
      // Norte waits: Centro's answer moves the product's version.
      row('Norte - D').querySelector('[data-minimos-open]').click()
      await flush()
      expect(sheet()).toBeNull()
      answer.resolve(
        refused(
          'TimestampMismatchError',
          'Otro usuario cambió este artículo. Actualiza y compara; tus cambios siguen aquí.',
        ),
      )
      await vi.waitFor(() => expect(sheet()).not.toBeNull())
      await flush()
      expect(document.querySelectorAll('[data-minimo-sheet]')).toHaveLength(1)
      expect(words(document.querySelector('[role="dialog"]'))).toContain(
        'Centro',
      )
      expect(words(document.querySelector('[role="dialog"]'))).not.toContain(
        'Norte',
      )
      expect(document.querySelector('input[data-minimo-level]').value).toBe('8')
    })

    it('a lost «Avísame» answer is not sent again: the record says whether Doco has the aviso', async () => {
      stocked()
      // The gateway lost the answer: the outcome is not known.
      const calls = serve({ avisame_stock: refused('', 'Bad Gateway', 502) })
      await mountAt('/productos/ABIBMEX000130')
      const reads = recordReads(calls)
      // Doco kept it before the line dropped.
      record.reorder.stores = record.reorder.stores.map((store) =>
        store.warehouse === 'Norte - D'
          ? { ...store, watch: { name: 'AV-9', status: 'activo' } }
          : store,
      )
      vi.useFakeTimers()
      try {
        row('Norte - D').querySelector('[data-minimos-watch-on]').click()
        await vi.advanceTimersByTimeAsync(4100)
      } finally {
        vi.useRealTimers()
      }
      await flush()
      expect(
        calls.filter(([method]) => method === 'avisame_stock'),
      ).toHaveLength(1)
      expect(recordReads(calls)).toBe(reads + 1)
      expect(saving(row('Norte - D'))).toBeNull()
      expect(
        row('Norte - D').querySelector('[data-minimos-watch-off]'),
      ).not.toBeNull()
    })

    it('a change announced right after an «Avísame» is someone else’s: the record is read', async () => {
      const { hoyLive } = await import('@/composables/useHoy')
      stocked()
      const calls = serve({
        avisame_stock: {
          name: 'AV-2',
          condition: 'Cuando baje de 4 en Norte',
          status: 'Activo',
          note: '',
        },
      })
      await mountAt('/productos/ABIBMEX000130')
      row('Norte - D').querySelector('[data-minimos-watch-on]').click()
      await flush()
      const reads = recordReads(calls)
      // An aviso writes no product: this price is a teammate's.
      hoyLive(null).notify({ doctype: 'Item Price', name: 'IP-0001' })
      await new Promise((resolve) => setTimeout(resolve, 400))
      await flush()
      expect(recordReads(calls)).toBe(reads + 1)
    })

    it('a teammate’s change read while an «Avísame» starts and ends is read once more after it', async () => {
      const { hoyLive } = await import('@/composables/useHoy')
      stocked()
      const calls = serve({
        avisame_stock: {
          name: 'AV-2',
          condition: 'Cuando baje de 4 en Norte',
          status: 'Activo',
          note: '',
        },
      })
      await mountAt('/productos/ABIBMEX000130')
      const reads = recordReads(calls)
      // A teammate raised Centro's minimum; the live watch reads the record.
      const saved = record
      const held = deferred()
      record = held.promise
      hoyLive(null).notify({ doctype: 'Item', name: 'ABIBMEX000130' })
      await vi.waitFor(() => expect(recordReads(calls)).toBe(reads + 1))
      record = saved
      // The aviso starts and ends while that read runs.
      row('Norte - D').querySelector('[data-minimos-watch-on]').click()
      await flush()
      expect(saving(row('Norte - D'))).toBeNull()
      record.reorder.stores = record.reorder.stores.map((store) =>
        store.warehouse === 'Centro - D'
          ? { ...store, reorder_level: 7 }
          : store.warehouse === 'Norte - D'
            ? { ...store, watch: { name: 'AV-2', status: 'activo' } }
            : store,
      )
      held.resolve(record)
      await flush()
      expect(recordReads(calls)).toBe(reads + 2)
      expect(
        words(row('Centro - D').querySelector('[data-minimos-line]')),
      ).toBe('On hand 2 · Minimum 7 · Order 10')
      expect(
        row('Norte - D').querySelector('[data-minimos-watch-off]'),
      ).not.toBeNull()
    })

    it('«Avísame» on a store while another’s minimum is saving stays on through that answer', async () => {
      stocked()
      const minimum = deferred()
      const calls = serve({
        save_reorder: () => minimum.promise,
        avisame_stock: {
          name: 'AV-2',
          condition: 'Cuando baje de 4 en Norte',
          status: 'Activo',
          note: '',
        },
        quitar: { ok: true },
      })
      await mountAt('/productos/ABIBMEX000130')
      const reads = recordReads(calls)
      row('Centro - D').querySelector('[data-minimos-open]').click()
      await vi.waitFor(() => expect(sheet()).not.toBeNull())
      const level = document.querySelector('input[data-minimo-level]')
      level.value = '8'
      level.dispatchEvent(new Event('input'))
      await flush()
      document.querySelector('[data-minimo-save]').click()
      await vi.waitFor(() => expect(sheet()).toBeNull())
      row('Norte - D').querySelector('[data-minimos-watch-on]').click()
      await flush()
      expect(
        row('Norte - D').querySelector('[data-minimos-watch-off]'),
      ).not.toBeNull()
      // Centro's answer was read before the aviso reached Doco.
      minimum.resolve({
        item: 'ABIBMEX000130',
        modified: '2026-10-08 10:05:00',
        prices: record.prices,
        reorder: {
          modified: '2026-10-08 10:05:00',
          can_edit: true,
          stores: stores().map((store) =>
            store.warehouse === 'Centro - D'
              ? { ...store, reorder_level: 8 }
              : store,
          ),
        },
      })
      await flush()
      expect(
        words(row('Centro - D').querySelector('[data-minimos-line]')),
      ).toBe('On hand 2 · Minimum 8 · Order 10')
      expect(
        row('Norte - D').querySelector('[data-minimos-watch-off]'),
      ).not.toBeNull()
      expect(saving(row('Norte - D'))).toBeNull()
      // «Quitar aviso» removes the aviso the answer named.
      row('Norte - D').querySelector('[data-minimos-watch-off]').click()
      await flush()
      expect(calls.find(([method]) => method === 'quitar')[1]).toEqual({
        name: 'AV-2',
      })
      expect(recordReads(calls)).toBe(reads)
    })

    it('a tap on a store opens its minimum; «Guardar» sends that row with the modified', async () => {
      stocked()
      const calls = serve({
        // Doco saves it: the record read next brings the new minimum.
        save_reorder: (body) => {
          record.reorder = {
            ...record.reorder,
            modified: '2026-10-08 10:05:00',
            stores: stores().map((store) =>
              store.warehouse === 'Centro - D'
                ? { ...store, reorder_level: 8 }
                : store,
            ),
          }
          return {
            item: body.item,
            modified: '2026-10-08 10:05:00',
            reorder: record.reorder,
          }
        },
      })
      await mountAt('/productos/ABIBMEX000130')
      const open = row('Centro - D').querySelector('[data-minimos-open]')
      expect(open.getAttribute('aria-haspopup')).toBe('dialog')
      open.click()
      await vi.waitFor(() => expect(sheet()).not.toBeNull())
      expect(sheet().dataset.minimoMode).toBe('edit')
      const level = document.querySelector('input[data-minimo-level]')
      expect(level.value).toBe('5')
      // «Quitar mínimo» asks first, with the safe answer focused.
      document.querySelector('[data-minimo-clear]').click()
      await flush()
      expect(document.activeElement).toBe(
        document.querySelector('[data-minimo-cancel]'),
      )
      document.querySelector('[data-minimo-cancel]').click()
      await flush()
      const input = document.querySelector('input[data-minimo-level]')
      input.value = '8'
      input.dispatchEvent(new Event('input'))
      await flush()
      document.querySelector('[data-minimo-save]').click()
      await flush()
      const saved = calls.filter(([method]) => method === 'save_reorder')
      expect(saved).toHaveLength(1)
      expect(saved[0][1]).toMatchObject({
        item: 'ABIBMEX000130',
        modified: MODIFIED,
        rows: '[{"warehouse":"Centro - D","level":8,"qty":10}]',
      })
      expect(
        words(row('Centro - D').querySelector('[data-minimos-line]')),
      ).toBe('On hand 2 · Minimum 8 · Order 10')
    })

    it('who does not keep the catalog reads who sets it, and may ask for the change', async () => {
      stocked({ canEdit: false })
      record.actions = record.actions.map((entry) =>
        entry.key === 'edit'
          ? {
              key: 'edit',
              label: 'Pedir cambio',
              enabled: false,
              reason: 'Los datos los cambia quien mantiene el catálogo.',
              resolve: { kind: 'request', request: 'data' },
            }
          : entry,
      )
      serve({ request_options: { candidates: [] } })
      await mountAt('/productos/ABIBMEX000130')
      await openQuiet()
      // Nothing to set; the store still opens to read.
      expect(row('Bodega - D').querySelector('[data-minimos-set]')).toBeNull()
      row('Bodega - D').querySelector('[data-minimos-open]').click()
      await vi.waitFor(() => expect(sheet()).not.toBeNull())
      expect(sheet().dataset.minimoMode).toBe('read')
      expect(document.querySelector('input[data-minimo-level]')).toBeNull()
      expect(words(document.querySelector('[data-minimo-readonly]'))).toBe(
        'The minimum is set by whoever keeps the catalog.',
      )
      const ask = document.querySelector('[data-minimo-request]')
      expect(words(ask)).toBe('Pedir cambio')
      ask.click()
      // The catalog request opens with the store written in the note.
      await vi.waitFor(
        () =>
          expect(
            [...document.querySelectorAll('textarea')].map(
              (area) => area.value,
            ),
          ).toContain('Minimum for Bodega:'),
        { timeout: 3000 },
      )
      expect(document.body.textContent).toContain(
        'The minimum is set by whoever keeps the catalog.',
      )
    })

    it('held nowhere: says so, and the stores wait under the fold to set a minimum', async () => {
      const list = stores().map((store) => ({
        ...store,
        actual_qty: 0,
        reorder_level: 0,
        reorder_qty: 0,
        suggested_qty: 0,
        state: 'sin_minimo',
        watch: null,
      }))
      stocked({ list })
      record.stock.rows = []
      record.stock.total = 0
      serve()
      await mountAt('/productos/ABIBMEX000130')
      const section = root.querySelector('#existencias')
      expect(section.textContent).toContain('None in your stores yet.')
      expect(section.querySelector('[data-minimos-empty]')).toBeNull()
      expect(section.querySelector('[data-minimos-store]')).toBeNull()
      expect(words(section.querySelector('[data-quiet-stores]'))).toBe(
        '3 stores with no stock or minimum',
      )
      await openQuiet()
      expect(section.querySelectorAll('[data-minimos-set]')).toHaveLength(3)
    })

    it('says so when no store is in sight', async () => {
      stocked({ list: [] })
      record.stock.rows = []
      serve()
      await mountAt('/productos/ABIBMEX000130')
      expect(words(root.querySelector('[data-minimos-empty]'))).toBe(
        'No stores in sight for this item.',
      )
    })

    it('a product on its way shows the typed name over its loading shape and reads nothing until it is created', async () => {
      const router = await mountAt('/productos')
      const held = {}
      openOnTheWay(router, {
        seed: { item_name: 'Recarga nueva' },
        create: () => new Promise((resolve) => (held.resolve = resolve)),
        query: { creado: '1' },
      })
      await flush()
      expect(router.currentRoute.value.path).toMatch(/^\/productos\/nuevo-/)
      expect(root.textContent).toContain('Recarga nueva')
      expect(root.querySelector('[role="status"]')).not.toBeNull()
      // nothing about a product that does not exist yet is read
      expect(
        fetch.mock.calls.filter(([url]) => /\.record$|photos$/.test(url)),
      ).toEqual([])
      held.resolve({ name: 'ABIBMEX000130' })
      await vi.waitFor(() =>
        expect(root.textContent).toContain('Recarga ABIB $130'),
      )
      expect(router.currentRoute.value.path).toBe('/productos/ABIBMEX000130')
      expect(root.textContent).toContain('Product created.')
    })

    it('just created: «Poner mínimo» comes first; one store opens it, several lead to them', async () => {
      stocked({ list: [stores()[1]] })
      record.stock.rows = []
      serve()
      await mountAt('/productos/ABIBMEX000130?creado=1')
      const next = root.querySelector('[data-notice-action]')
      expect(words(next)).toBe('Set minimum')
      next.click()
      await vi.waitFor(() => expect(sheet()).not.toBeNull())
      expect(document.querySelector('[data-ui-sheet]').textContent).toContain(
        'Bodega',
      )
      app.unmount()
      root.remove()
      document.body.innerHTML = ''

      scrollWithin.mockClear()
      stocked()
      serve()
      await mountAt('/productos/ABIBMEX000130?creado=1')
      root.querySelector('[data-notice-action]').click()
      await flush()
      expect(scrollWithin.mock.calls.map(([el]) => el.id)).toContain(
        'existencias',
      )
      expect(sheet()).toBeNull()
      app.unmount()
      root.remove()

      // Who does not keep the catalog is not offered it.
      stocked({ canEdit: false })
      serve()
      await mountAt('/productos/ABIBMEX000130?creado=1')
      expect(root.querySelector('[data-notice-action]')).toBeNull()
    })

    it('without the stock read, the stores still list under the sentence: a minimum can be changed or cleared', async () => {
      // No Bin read: Doco sends no stock, state or suggestion for the stores.
      const unread = () =>
        stores().map((store) => ({
          ...store,
          actual_qty: null,
          projected_qty: null,
          suggested_qty: null,
          state: null,
        }))
      stocked({ list: unread() })
      record.stock = { readable: false, rows: [], hidden: 0 }
      serve()
      await mountAt('/productos/ABIBMEX000130')
      let section = root.querySelector('#existencias')
      const said = section.querySelector('[data-stock-unreadable]')
      expect(words(said)).toBe(
        'You cannot see stock. Ask your manager for access.',
      )
      expect(
        [...section.querySelectorAll('[data-minimos-store]')].map(
          (el) => el.dataset.minimosStore,
        ),
      ).toEqual(['Centro - D', 'Bodega - D', 'Norte - D'])
      // The sentence first, then the stores.
      expect(
        said.compareDocumentPosition(row('Centro - D')) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(
        words(row('Centro - D').querySelector('[data-minimos-line]')),
      ).toBe('Minimum 5 · Order 10')
      expect(
        row('Centro - D').querySelector('[data-minimos-projection]'),
      ).toBeNull()
      expect(
        row('Norte - D').querySelector('[data-minimos-reorder]'),
      ).toBeNull()
      expect(
        row('Bodega - D').querySelector('[data-minimos-set]'),
      ).not.toBeNull()
      expect(section.querySelector('[data-minimos-empty]')).toBeNull()
      // Who keeps the catalog opens the store to change or clear its minimum.
      row('Centro - D').querySelector('[data-minimos-open]').click()
      await vi.waitFor(() => expect(sheet()).not.toBeNull())
      expect(sheet().dataset.minimoMode).toBe('edit')
      expect(document.querySelector('[data-minimo-clear]')).not.toBeNull()
      app.unmount()
      root.remove()
      document.body.innerHTML = ''

      // No store assigned: the same, under its own sentence.
      stocked({ list: unread() })
      record.stock = {
        readable: true,
        unassigned: true,
        rows: [],
        hidden: 0,
        total: 0,
        service: false,
      }
      serve()
      await mountAt('/productos/ABIBMEX000130')
      section = root.querySelector('#existencias')
      expect(words(section.querySelector('[data-stock-unassigned]'))).toBe(
        'You have no store assigned, so you do not see its stock. Ask your manager to assign you one.',
      )
      expect(section.querySelectorAll('[data-minimos-store]')).toHaveLength(3)
      expect(section.querySelector('[data-minimos-empty]')).toBeNull()
    })

    it('a row says what its minimum is compared with, and the store’s other ERPNext rules', async () => {
      const list = stores()
      // 4 on their way to Centro: the minimum is compared with 6.
      list[0].projected_qty = 6
      list[0].request_type = 'Purchase'
      list[0].other_rows = [
        { request_type: 'Transfer', reorder_level: 3, reorder_qty: 6 },
      ]
      list[2].projected_qty = 0
      list[2].other_rows = []
      stocked({ list })
      serve()
      await mountAt('/productos/ABIBMEX000130')
      await openQuiet()
      const centro = row('Centro - D')
      // The main line stays as it is.
      expect(words(centro.querySelector('[data-minimos-line]'))).toBe(
        'On hand 2 · Minimum 5 · Order 10',
      )
      expect(words(centro.querySelector('[data-minimos-projection]'))).toBe(
        '6 left counting what is reserved and what is on its way.',
      )
      expect(words(centro.querySelector('[data-minimos-other-rules]'))).toBe(
        'This store also has other rules: Transfer (min. 3, order 6).',
      )
      // The same number, or none sent: nothing more.
      const norte = row('Norte - D')
      expect(norte.querySelector('[data-minimos-projection]')).toBeNull()
      expect(norte.querySelector('[data-minimos-other-rules]')).toBeNull()
      expect(
        row('Bodega - D').querySelector('[data-minimos-projection]'),
      ).toBeNull()
    })

    it('«How it sells» offers «Reorder» where the section does, with the same number and state', async () => {
      const outside = (warehouse, label, state) => ({
        warehouse,
        label,
        actual_qty: 1,
        reserved_qty: 0,
        projected_qty: 1,
        reorder_level: 5,
        reorder_qty: 5,
        state,
        cajones: [],
        last_counted: null,
        counts_pending: [],
        can_request_count: true,
        negative: false,
      })
      stocked({
        list: [
          // Short, with Doco's suggestion: «Reordenar» for 10.
          stores()[0],
          // Short with nothing suggested: none.
          { ...stores()[2], suggested_qty: 0 },
          // In order for Doco, whatever its stock row says.
          {
            warehouse: 'Sur - D',
            label: 'Sur',
            actual_qty: 1,
            projected_qty: 9,
            reorder_level: 5,
            reorder_qty: 5,
            suggested_qty: 0,
            state: 'ok',
            watch: null,
          },
        ],
      })
      // The stock rows' own states decide nothing; Oeste is not in the block.
      record.stock.rows = [
        { ...record.stock.rows[0], state: 'ok' },
        outside('Sur - D', 'Sur', 'bajo'),
        outside('Oeste - D', 'Oeste', 'faltan'),
      ]
      record.insights = {
        readable: true,
        uom: 'Nos',
        sold_30: 3,
        sold_90: 9,
        per_day: 0.1,
        last_sale: null,
        last_purchase: null,
        cover: [
          { warehouse: 'Centro - D', label: 'Centro', days: 20, per_day: 0.1 },
          { warehouse: 'Norte - D', label: 'Norte', days: 0, per_day: 0.1 },
          { warehouse: 'Sur - D', label: 'Sur', days: 10, per_day: 0.1 },
          { warehouse: 'Oeste - D', label: 'Oeste', days: 30, per_day: 0.1 },
        ],
        channels: [],
      }
      serve()
      const router = await mountAt('/productos/ABIBMEX000130')
      const cover = [
        ...root.querySelectorAll(
          '[data-producto-insights] [data-insights-cover] li',
        ),
      ]
      expect(
        cover.map((li) => Boolean(li.querySelector('[data-insights-reorder]'))),
      ).toEqual([true, false, false, false])
      expect(
        [...root.querySelectorAll('#existencias [data-minimos-reorder]')].map(
          (button) =>
            button.closest('[data-minimos-store]').dataset.minimosStore,
        ),
      ).toEqual(['Centro - D'])
      // The same states: Centro short, Sur in order as its chip says.
      const shortLine = (li) =>
        li.querySelector('.text-sm').className.includes('text-ink-red-7')
      expect(shortLine(cover[0])).toBe(true)
      expect(shortLine(cover[2])).toBe(false)
      expect(words(row('Sur - D').querySelector('[data-minimos-state]'))).toBe(
        'In order',
      )
      expect(cover[2].textContent).toContain('minimum 5')
      cover[0].querySelector('[data-insights-reorder]').click()
      await flush()
      expect(router.currentRoute.value.name).toBe('CompraNueva')
      expect(router.currentRoute.value.query).toMatchObject({
        warehouse: 'Centro - D',
        qty: '10',
      })
      app.unmount()
      root.remove()

      // Who may not buy gets «Reorder» in neither.
      record.actions = record.actions.map((entry) =>
        entry.key === 'purchase' ? { ...entry, enabled: false } : entry,
      )
      await mountAt('/productos/ABIBMEX000130')
      expect(root.querySelector('[data-insights-reorder]')).toBeNull()
      expect(root.querySelector('[data-minimos-reorder]')).toBeNull()
    })

    it('«Poner mínimo» in «Avísame…» opens that store’s minimum, and «Avísame…» comes back on it once saved', async () => {
      stocked()
      const calls = serve({
        mis_avisos: [],
        // Doco saves it: Bodega now has its minimum.
        save_reorder: (body) => {
          record.reorder = {
            ...record.reorder,
            modified: '2026-10-08 10:05:00',
            stores: stores().map((store) =>
              store.warehouse === 'Bodega - D'
                ? {
                    ...store,
                    reorder_level: 3,
                    reorder_qty: 6,
                    state: 'faltan',
                  }
                : store,
            ),
          }
          return {
            item: body.item,
            modified: '2026-10-08 10:05:00',
            reorder: record.reorder,
          }
        },
      })
      await mountAt('/productos/ABIBMEX000130')
      const bolt = await openBolt()
      ;[...bolt.querySelectorAll('[data-accion]')]
        .find((el) => el.textContent.includes('Avísame cuando baje'))
        .click()
      await vi.waitFor(
        () =>
          expect(document.querySelectorAll('[role="radio"]').length).toBe(3),
        { timeout: 3000 },
      )
      ;[...document.querySelectorAll('[role="radio"]')]
        .find((el) => el.textContent.includes('Bodega'))
        .click()
      await flush()
      document.querySelector('[data-avisame-set-minimum]').click()
      await vi.waitFor(() => expect(sheet()).not.toBeNull(), { timeout: 3000 })
      expect(sheet().dataset.minimoMode).toBe('edit')
      expect(document.querySelector('input[data-minimo-level]').value).toBe('')
      expect(document.querySelector('[data-avisame-set-minimum]')).toBeNull()
      for (const [selector, value] of [
        ['input[data-minimo-level]', '3'],
        ['input[data-minimo-qty]', '6'],
      ]) {
        const input = document.querySelector(selector)
        input.value = value
        input.dispatchEvent(new Event('input'))
      }
      await flush()
      document.querySelector('[data-minimo-save]').click()
      // Back in «Avísame…», on Bodega, with its new minimum to follow.
      await vi.waitFor(
        () =>
          expect(
            document.querySelector('[data-avisame-minimum]'),
          ).not.toBeNull(),
        { timeout: 3000 },
      )
      expect(sheet()).toBeNull()
      expect(
        calls.filter(([method]) => method === 'save_reorder')[0][1],
      ).toMatchObject({
        rows: '[{"warehouse":"Bodega - D","level":3,"qty":6}]',
      })
      const chosen = [...document.querySelectorAll('[role="radio"]')].find(
        (el) => el.getAttribute('aria-checked') === 'true',
      )
      expect(chosen.textContent).toContain('Bodega')
      expect(words(document.querySelector('[data-avisame-minimum]'))).toBe(
        'Te aviso una vez cada vez que baje de 3 en Bodega. El mínimo se cambia en «Mínimos por tienda».',
      )
      const avisame = [...document.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === 'Avísame',
      )
      expect(avisame.disabled).toBe(false)
    })

    it('in «Avísame…», who does not keep the catalog is told who sets a minimum', async () => {
      stocked({ canEdit: false })
      serve({ mis_avisos: [] })
      await mountAt('/productos/ABIBMEX000130')
      const bolt = await openBolt()
      ;[...bolt.querySelectorAll('[data-accion]')]
        .find((el) => el.textContent.includes('Avísame cuando baje'))
        .click()
      await vi.waitFor(
        () =>
          expect(document.querySelectorAll('[role="radio"]').length).toBe(3),
        { timeout: 3000 },
      )
      ;[...document.querySelectorAll('[role="radio"]')]
        .find((el) => el.textContent.includes('Bodega'))
        .click()
      await flush()
      expect(words(document.querySelector('[data-avisame-no-minimum]'))).toBe(
        'Esta tienda no tiene mínimo. Pide a quien mantiene el catálogo que lo ponga.',
      )
      expect(document.querySelector('[data-avisame-set-minimum]')).toBeNull()
    })
  })

  // «Confirmar precio» and «Editar datos» › «Guardar» answer at the tap: the
  // dialog closes and the page shows what was typed while Doco saves it; the
  // answer patches the record (no record read), a refusal puts it back and
  // opens the dialog again as typed, with the reason.
  describe('al toque', () => {
    const dialog = () => document.querySelector('[role="dialog"]')
    const button = (label) =>
      [...document.querySelectorAll('[role="dialog"] button')].find(
        (b) => b.textContent.trim() === label,
      )
    // The default list's row («Standard Selling» reads «Precio de venta»).
    const priceRow = () =>
      root.querySelector('[data-price-row]').textContent.replace(/\s+/g, ' ')
    const title = () =>
      root.querySelector('[data-appbar-title]').textContent.trim()
    const priced = (rate, revision) => ({
      ...record.prices,
      rows: record.prices.rows.map((row, i) =>
        i ? row : { ...row, rate, revision, updated: '2026-10-14 09:00:00' },
      ),
    })
    async function typePrice(value) {
      root.querySelector('[data-action="price"]').click()
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      const input = dialog().querySelector('input[type="number"]')
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
    }
    async function typeName(value) {
      root.querySelector('[data-action="edit"]').click()
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      const input = dialog().querySelector('input[type="text"]')
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
    }

    // The dialog's group and brand pickers ask for their options.
    const serveEdit = (replies) => serveAll({ search_link: [], ...replies })

    beforeEach(() => {
      record.prices.rows[0].revision = 'r1'
    })

    it('«Confirmar precio» closes and shows the new price at the tap; the answer patches the rows, no record read', async () => {
      const { toast } = await import('frappe-ui')
      toast.success.mockClear()
      const answer = deferred()
      const calls = serveAll({ change_price: () => answer.promise })
      await mountAt('/productos/ABIBMEX000130')
      const reads = recordReads(calls)
      await typePrice('140')
      button('Confirm price').click()
      await nextTick()
      // At the tap: the new price in its row and on the hero, still saving.
      expect(priceRow()).toContain('$140.00')
      expect(
        saving(root.querySelector('[data-producto-prices]')),
      ).not.toBeNull()
      // The hero's spinner sits in its tile's corner, never in the price line.
      const hero = root.querySelector('[data-hero-price]')
      expect(hero.textContent).toContain('$140.00')
      expect(saving(hero)?.parentElement).toBe(hero)
      await vi.waitFor(() => expect(dialog()).toBeNull())
      const [, sent] = calls.find(([method]) => method === 'change_price')
      expect(sent).toMatchObject({
        item: 'ABIBMEX000130',
        prices: { 'Standard Selling': 140 },
        expected: { 'Standard Selling': 'r1' },
      })
      answer.resolve({
        item: 'ABIBMEX000130',
        updated: 1,
        inserted: 0,
        price_lists: ['Standard Selling'],
        prices: priced(140, 'r2'),
        price_history: {
          ...record.price_history,
          rows: [
            {
              price_list: 'Standard Selling',
              old_rate: 130,
              new_rate: 140,
              currency: 'MXN',
              by: 'Ana',
              at: '2026-10-14 09:00:00',
              first_price: 0,
              buying: 0,
            },
            ...record.price_history.rows,
          ],
        },
      })
      await flush()
      expect(saving()).toBeNull()
      expect(priceRow()).toContain('$140.00')
      expect(toast.success).toHaveBeenCalledWith('Price saved')
      expect(root.textContent).toContain('New price saved in Precio de venta.')
      expect(recordReads(calls)).toBe(reads)
      // The next change goes against the revision the answer brought.
      await typePrice('150')
      button('Confirm price').click()
      await flush()
      expect(
        calls.filter(([method]) => method === 'change_price')[1][1].expected,
      ).toEqual({ 'Standard Selling': 'r2' })
    })

    it('on a template, a saved price reads its variants again, never the product', async () => {
      // A variant with no price of its own shows the template's.
      record.variants = { count: 2, attributes: [] }
      const calls = serveAll({
        variant_list: { rows: [], has_more: false, total: 0 },
        change_price: {
          item: 'ABIBMEX000130',
          updated: 1,
          inserted: 0,
          price_lists: ['Standard Selling'],
          prices: priced(140, 'r2'),
        },
      })
      await mountAt('/productos/ABIBMEX000130')
      const variantReads = () =>
        calls.filter(([method]) => method === 'variant_list').length
      await vi.waitFor(() => expect(variantReads()).toBe(1))
      const reads = recordReads(calls)
      await typePrice('140')
      button('Confirm price').click()
      await flush()
      expect(variantReads()).toBe(2)
      expect(recordReads(calls)).toBe(reads)
    })

    it('«Editar datos» tapped while a price is saving opens on the version the price’s answer brings', async () => {
      const price = deferred()
      const calls = serveEdit({
        change_price: () => price.promise,
        save_item: (body) => ({
          item: 'ABIBMEX000130',
          modified: '2026-10-14 09:05:00',
          header: {
            ...record.item,
            ...body.data,
            modified: '2026-10-14 09:05:00',
          },
        }),
      })
      await mountAt('/productos/ABIBMEX000130')
      await typePrice('140')
      button('Confirm price').click()
      await vi.waitFor(() => expect(dialog()).toBeNull())
      root.querySelector('[data-action="edit"]').click()
      await flush()
      expect(dialog()).toBeNull()
      price.resolve({
        item: 'ABIBMEX000130',
        updated: 1,
        inserted: 0,
        price_lists: ['Standard Selling'],
        modified: '2026-10-14 09:00:00',
        prices: priced(140, 'r2'),
      })
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      const input = dialog().querySelector('input[type="text"]')
      input.value = 'Recarga ABIB $150'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
      button('Save').click()
      await flush()
      expect(calls.find(([method]) => method === 'save_item')[1].modified).toBe(
        '2026-10-14 09:00:00',
      )
    })

    it('a price refused while «Editar datos» waits opens the price again, and only it', async () => {
      const price = deferred()
      serveEdit({ change_price: () => price.promise })
      await mountAt('/productos/ABIBMEX000130')
      await typePrice('140')
      button('Confirm price').click()
      await vi.waitFor(() => expect(dialog()).toBeNull())
      root.querySelector('[data-action="edit"]').click()
      await flush()
      price.resolve(
        refused(
          'TimestampMismatchError',
          'El precio cambió en otro equipo. Actualiza y compara antes de guardar; lo que escribiste se queda aquí.',
        ),
      )
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      await flush()
      expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1)
      expect(dialog().querySelector('input[type="number"]').value).toBe('140')
    })

    it('another product opened while a price is saving shows none of it, and its «Cambiar precio» opens at once', async () => {
      const price = deferred()
      serveAll({ change_price: () => price.promise })
      const router = await mountAt('/productos/ABIBMEX000130')
      await typePrice('140')
      button('Confirm price').click()
      await vi.waitFor(() => expect(dialog()).toBeNull())
      expect(saving(root)).not.toBeNull()
      await router.push('/productos/ABIBMEX000131')
      await flush()
      expect(saving(root)).toBeNull()
      root.querySelector('[data-action="price"]').click()
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      price.resolve({
        item: 'ABIBMEX000130',
        updated: 1,
        inserted: 0,
        price_lists: ['Standard Selling'],
        prices: priced(140, 'r2'),
      })
      await flush()
    })

    it('a price answer moves the product’s version: the next edit sends it', async () => {
      const calls = serveEdit({
        change_price: {
          item: 'ABIBMEX000130',
          updated: 1,
          inserted: 0,
          price_lists: ['Standard Selling'],
          modified: '2026-10-14 09:00:00',
          prices: priced(140, 'r2'),
        },
        save_item: (body) => ({
          item: 'ABIBMEX000130',
          modified: '2026-10-14 09:05:00',
          header: {
            ...record.item,
            ...body.data,
            modified: '2026-10-14 09:05:00',
          },
        }),
      })
      await mountAt('/productos/ABIBMEX000130')
      await typePrice('140')
      button('Confirm price').click()
      await flush()
      await typeName('Recarga ABIB $150')
      button('Save').click()
      await flush()
      expect(calls.find(([method]) => method === 'save_item')[1].modified).toBe(
        '2026-10-14 09:00:00',
      )
    })

    it('the change announced right after its own write reads nothing more', async () => {
      const { hoyLive } = await import('@/composables/useHoy')
      const calls = serveAll({
        change_price: {
          item: 'ABIBMEX000130',
          updated: 1,
          inserted: 0,
          price_lists: ['Standard Selling'],
          prices: priced(140, 'r2'),
        },
      })
      await mountAt('/productos/ABIBMEX000130')
      await typePrice('140')
      button('Confirm price').click()
      await flush()
      const reads = recordReads(calls)
      // The socket's echo of that price.
      hoyLive(null).notify({ doctype: 'Item Price', name: 'IP-0001' })
      await new Promise((resolve) => setTimeout(resolve, 400))
      await flush()
      expect(recordReads(calls)).toBe(reads)
      expect(priceRow()).toContain('$140.00')
    })

    it('a refused price puts the old one back and opens the dialog again as typed, with the reason', async () => {
      const answer = deferred()
      serveAll({ change_price: () => answer.promise })
      await mountAt('/productos/ABIBMEX000130')
      await typePrice('140')
      button('Confirm price').click()
      await vi.waitFor(() => expect(dialog()).toBeNull())
      expect(priceRow()).toContain('$140.00')
      answer.resolve(
        refused(
          'TimestampMismatchError',
          'El precio cambió en otro equipo. Actualiza y compara antes de guardar; lo que escribiste se queda aquí.',
        ),
      )
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      expect(priceRow()).toContain('$130.00')
      expect(saving()).toBeNull()
      expect(dialog().querySelector('input[type="number"]').value).toBe('140')
      expect(dialog().querySelector('[role="alert"]').textContent).toContain(
        'El precio cambió en otro equipo.',
      )
      expect(button('Refresh and compare')).toBeTruthy()
    })

    it('a lost answer goes again as the same request while the price stays saving', async () => {
      let sends = 0
      const calls = serveAll({
        change_price: () =>
          ++sends === 1
            ? OFFLINE
            : {
                item: 'ABIBMEX000130',
                updated: 1,
                inserted: 0,
                price_lists: ['Standard Selling'],
                prices: priced(140, 'r2'),
              },
      })
      await mountAt('/productos/ABIBMEX000130')
      await typePrice('140')
      vi.useFakeTimers()
      try {
        button('Confirm price').click()
        await vi.advanceTimersByTimeAsync(10)
        expect(sends).toBe(1)
        expect(saving()).not.toBeNull()
        expect(priceRow()).toContain('$140.00')
        await vi.advanceTimersByTimeAsync(1000)
        expect(sends).toBe(2)
        const sent = calls.filter(([method]) => method === 'change_price')
        expect(sent[1][1].request_id).toBe(sent[0][1].request_id)
        expect(saving()).toBeNull()
        expect(priceRow()).toContain('$140.00')
        expect(dialog()).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it('an answer lost for good: the record says what Doco kept, and «Check result» asks with the same request', async () => {
      const replies = { change_price: OFFLINE }
      const calls = serveAll(replies)
      await mountAt('/productos/ABIBMEX000130')
      const reads = recordReads(calls)
      await typePrice('140')
      vi.useFakeTimers()
      try {
        button('Confirm price').click()
        await vi.advanceTimersByTimeAsync(4100)
      } finally {
        vi.useRealTimers()
      }
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      // Sent three times as one request, then the record read once.
      const sent = calls.filter(([method]) => method === 'change_price')
      expect(sent).toHaveLength(3)
      expect(new Set(sent.map(([, body]) => body.request_id)).size).toBe(1)
      expect(recordReads(calls)).toBe(reads + 1)
      // Doco has the old price: it shows, and the dialog keeps what was typed.
      expect(priceRow()).toContain('$130.00')
      expect(dialog().querySelector('[role="alert"]').textContent).toContain(
        'We do not know if it was saved',
      )
      expect(dialog().querySelector('input[type="number"]').value).toBe('140')
      // Doco answers this time: no resend outlives the test.
      replies.change_price = refused('ValidationError', 'Ya cambió.')
      button('Check result').click()
      await flush()
      const again = calls.filter(([method]) => method === 'change_price')
      expect(again[3][1].request_id).toBe(sent[0][1].request_id)
    })

    it('«Editar datos» › «Guardar» shows the typed name at the tap; the answer is the saved product', async () => {
      const { toast } = await import('frappe-ui')
      toast.success.mockClear()
      const answer = deferred()
      const calls = serveEdit({ save_item: () => answer.promise })
      await mountAt('/productos/ABIBMEX000130')
      const reads = recordReads(calls)
      await typeName('Recarga ABIB $150')
      button('Save').click()
      await nextTick()
      expect(title()).toBe('Recarga ABIB $150')
      expect(saving(root)).not.toBeNull()
      await vi.waitFor(() => expect(dialog()).toBeNull())
      expect(calls.find(([method]) => method === 'save_item')[1]).toMatchObject(
        {
          item: 'ABIBMEX000130',
          modified: '2026-10-08 10:00:00',
          data: { item_name: 'Recarga ABIB $150' },
        },
      )
      answer.resolve({
        item: 'ABIBMEX000130',
        modified: '2026-10-14 09:00:00',
        header: {
          ...record.item,
          item_name: 'Recarga ABIB $150',
          modified: '2026-10-14 09:00:00',
        },
        // Their revision follows the product's version.
        prices: priced(130, 'r1b'),
      })
      await flush()
      expect(saving(root)).toBeNull()
      expect(title()).toBe('Recarga ABIB $150')
      expect(toast.success).toHaveBeenCalledWith('Product saved')
      expect(recordReads(calls)).toBe(reads)
      // The next save compares against the version the answer brought.
      await typeName('Recarga ABIB $160')
      button('Save').click()
      await flush()
      expect(
        calls.filter(([method]) => method === 'save_item')[1][1].modified,
      ).toBe('2026-10-14 09:00:00')
      // A price's revision follows the product's version: the next change
      // goes against the one the edit's answer brought.
      await typePrice('140')
      button('Confirm price').click()
      await flush()
      expect(
        calls.find(([method]) => method === 'change_price')[1].expected,
      ).toEqual({ 'Standard Selling': 'r1b' })
    })

    it('a refused edit puts the name back and opens the dialog again; «Refresh and compare» reads the product anew, seconds after the page did', async () => {
      const answer = deferred()
      const calls = serveEdit({ save_item: () => answer.promise })
      await mountAt('/productos/ABIBMEX000130')
      await typeName('Recarga ABIB $150')
      button('Save').click()
      await vi.waitFor(() => expect(dialog()).toBeNull())
      expect(title()).toBe('Recarga ABIB $150')
      answer.resolve(
        refused(
          'TimestampMismatchError',
          'Otro usuario cambió este artículo. Actualiza y compara; tus cambios siguen aquí.',
        ),
      )
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      expect(title()).toBe('Recarga ABIB $130')
      expect(saving(root)).toBeNull()
      expect(dialog().querySelector('input[type="text"]').value).toBe(
        'Recarga ABIB $150',
      )
      expect(dialog().querySelector('[role="alert"]').textContent).toContain(
        'Otro usuario cambió este artículo.',
      )
      // Someone else renamed it: the newer version is read, not the page's copy.
      record = {
        ...record,
        item: {
          ...record.item,
          item_name: 'Recarga ABIB 130 pesos',
          modified: '2026-10-14 08:00:00',
        },
      }
      const reads = recordReads(calls)
      button('Refresh and compare').click()
      await flush()
      expect(recordReads(calls)).toBe(reads + 1)
      expect(dialog().textContent).toContain(
        'Name: now «Recarga ABIB 130 pesos», yours «Recarga ABIB $150»',
      )
      expect(button('Keep mine')).toBeTruthy()
      expect(button('Use theirs')).toBeTruthy()
    })
  })

  // «Registrar merma», «Usar en la tienda» and «Pedir conteo» answer at the
  // tap: the sheet or dialog closes, the store shows what will be left
  // («Registrando…») or the notice who was asked, and the answer patches the
  // record; a refusal puts the store back and opens the sheet or dialog again.
  describe('existencia al toque', () => {
    const W = 'Centro - D'
    const storeRow = (qty, extra = {}) => ({
      warehouse: W,
      label: 'Centro',
      actual_qty: qty,
      reserved_qty: 0,
      projected_qty: qty,
      ordered_qty: 0,
      reorder_level: null,
      state: 'sin_minimo',
      cajones: [],
      last_counted: null,
      counts_pending: [],
      can_request_count: true,
      negative: false,
      ...extra,
    })
    const stockOf = (qty, extra) => ({
      readable: true,
      hidden: 0,
      total: qty,
      service: false,
      rows: [storeRow(qty, extra)],
    })
    const MERMA = {
      key: 'merma',
      label: 'Registrar merma',
      enabled: true,
      reason: null,
      mode: 'confirm',
      reasons: [{ key: 'danado', label: 'Dañado' }],
    }
    const EQUIPO = {
      key: 'equipo',
      label: 'Usar en la tienda',
      enabled: true,
      reason: null,
      people: [],
    }
    const COUNT = { key: 'count', label: 'Pedir conteo', enabled: true }
    const moved = {
      id: 'sle-1',
      warehouse: W,
      store: 'Centro',
      kind: 'salida',
      verb: 'Merma',
      qty: -1,
      uom: 'Nos',
      balance: 3,
      date: '2026-10-14',
      time: '09:00',
      by: 'Ana',
      voucher: { doctype: 'Stock Entry', name: 'MAT-STE-0009', readable: true },
    }
    beforeEach(() => {
      record.item.is_stock_item = 1
      record.stock = stockOf(4)
      record.actions.push(MERMA, EQUIPO, COUNT)
    })
    const sheetOpen = (name) =>
      document.querySelector(
        `[data-ui-sheet][data-state="open"] [data-${name}-sheet]`,
      )
    const store = () =>
      root
        .querySelector('#existencias ul > li')
        .textContent.replace(/\s+/g, ' ')
    const hero = () =>
      root.querySelector('[data-hero-stock]').textContent.replace(/\s+/g, ' ')
    const registering = () => root.querySelector('[data-registrando]')
    async function mermaOf(qty = 1) {
      root.querySelector('[data-producto-merma]').click()
      await vi.waitFor(() => expect(sheetOpen('merma')).not.toBeNull())
      for (let n = 1; n < qty; n++)
        document.querySelector('[data-merma-mas]').click()
      await nextTick()
      document.querySelector('[data-merma-guardar]').click()
      await nextTick()
    }
    const mermaAnswer = (left) => ({
      item: 'ABIBMEX000130',
      entry: 'MAT-STE-0009',
      confirmed: true,
      qty: 4 - left,
      uom: 'Nos',
      warehouse: W,
      store: 'Centro',
      left,
      stock: stockOf(left),
      ledger: { readable: true, rows: [{ ...moved, qty: left - 4 }] },
      actions: record.actions,
    })

    it('«Registrar merma» closes at the tap with what will be left, «Registering…» until the answer patches the store; no record read', async () => {
      const { toast } = await import('frappe-ui')
      toast.success.mockClear()
      const answer = deferred()
      const coverOf = (days) => ({
        readable: true,
        uom: 'Nos',
        sold_30: 3,
        sold_90: 9,
        per_day: 0.1,
        last_sale: null,
        last_purchase: null,
        cover: [{ warehouse: W, label: 'Centro', days, per_day: 0.1 }],
        channels: [],
      })
      record.insights = coverOf(40)
      const calls = serveAll({ register: () => answer.promise })
      const router = await mountAt('/productos/ABIBMEX000130')
      router.addRoute({
        path: '/inventario/entradas/:name',
        name: 'Entrada',
        component: { render: () => null },
      })
      const cover = () =>
        root.querySelector('[data-insights-cover]').textContent
      expect(cover()).toContain('About 40 days')
      const reads = recordReads(calls)
      await mermaOf(2)
      // At the tap: the sheet leaves; the store and the hero read 2.
      expect(sheetOpen('merma')).toBeNull()
      expect(store()).toContain('2 pza')
      expect(registering().textContent).toBe('Registering…')
      expect(saving(root.querySelector('[data-hero-stock]'))).not.toBeNull()
      expect(hero()).toContain('2')
      const [, sent] = calls.find(([method]) => method === 'register')
      expect(sent).toMatchObject({ warehouse: W, qty: 2, reason: 'danado' })
      answer.resolve({ ...mermaAnswer(2), insights: coverOf(20) })
      await flush()
      expect(registering()).toBeNull()
      expect(saving()).toBeNull()
      expect(store()).toContain('2 pza')
      // How it sells reads the stock left, as the store does.
      expect(cover()).toContain('About 20 days')
      expect(root.querySelector('#movimientos').textContent).toContain('Merma')
      expect(toast.success).toHaveBeenCalledWith('Merma registrada')
      const said = root.querySelector('[role="status"]')
      expect(said.textContent).toContain(
        'Merma registrada: 2 pzas menos en Centro.',
      )
      expect(said.querySelector('a').getAttribute('href')).toBe(
        '/crm/inventario/entradas/MAT-STE-0009',
      )
      expect(recordReads(calls)).toBe(reads)
    })

    it('a refused merma puts the pieces back and opens the sheet again as typed, with the reason', async () => {
      const answer = deferred()
      serveAll({ register: () => answer.promise })
      await mountAt('/productos/ABIBMEX000130')
      await mermaOf(3)
      expect(store()).toContain('1 pza')
      answer.resolve(
        refused('ValidationError', 'En Centro hay 2: no puedes dar de baja 3.'),
      )
      await flush()
      await vi.waitFor(() => expect(sheetOpen('merma')).not.toBeNull())
      expect(store()).toContain('4 pza')
      expect(registering()).toBeNull()
      expect(document.querySelector('[data-merma-qty]').value).toBe('3')
      expect(
        document.querySelector('[data-merma-error]').textContent,
      ).toContain('En Centro hay 2: no puedes dar de baja 3.')
    })

    it('a merma whose answer is lost goes again as the same request; lost for good, the sheet comes back over the record as Doco has it, and sending again keeps the request', async () => {
      const replies = { register: OFFLINE }
      const calls = serveAll(replies)
      await mountAt('/productos/ABIBMEX000130')
      const reads = recordReads(calls)
      vi.useFakeTimers()
      try {
        await mermaOf(2)
        expect(registering()).not.toBeNull()
        await vi.advanceTimersByTimeAsync(4100)
      } finally {
        vi.useRealTimers()
      }
      await vi.waitFor(() => expect(sheetOpen('merma')).not.toBeNull())
      const sent = calls.filter(([method]) => method === 'register')
      expect(sent).toHaveLength(3)
      expect(new Set(sent.map(([, body]) => body.request_id)).size).toBe(1)
      // The record as Doco has it (here, untouched), read once.
      expect(recordReads(calls)).toBeGreaterThan(reads)
      expect(store()).toContain('4 pza')
      expect(registering()).toBeNull()
      expect(
        document.querySelector('[data-merma-error]').textContent,
      ).toContain('We do not know if it was saved')
      expect(document.querySelector('[data-merma-qty]').value).toBe('2')
      // Doco answers this time: no resend outlives the test.
      replies.register = refused('ValidationError', 'Ya se registró.')
      document.querySelector('[data-merma-guardar]').click()
      await flush()
      const again = calls.filter(([method]) => method === 'register')
      expect(again[3][1].request_id).toBe(sent[0][1].request_id)
    })

    it('a merma refused while the sheet is open again puts the pieces back and says why in a toast; the open sheet stays as it is', async () => {
      const { toast } = await import('frappe-ui')
      toast.error.mockClear()
      const answer = deferred()
      serveAll({ register: () => answer.promise })
      await mountAt('/productos/ABIBMEX000130')
      await mermaOf(3)
      expect(store()).toContain('1 pza')
      root.querySelector('[data-producto-merma]').click()
      await vi.waitFor(() => expect(sheetOpen('merma')).not.toBeNull())
      answer.resolve(
        refused('ValidationError', 'En Centro hay 2: no puedes dar de baja 3.'),
      )
      await flush()
      expect(store()).toContain('4 pza')
      expect(registering()).toBeNull()
      expect(toast.error).toHaveBeenCalledWith('La merma no se registró', {
        description: 'En Centro hay 2: no puedes dar de baja 3.',
      })
      expect(sheetOpen('merma')).not.toBeNull()
      expect(document.querySelector('[data-merma-qty]').value).toBe('1')
      expect(document.querySelector('[data-merma-error]')).toBeNull()
    })

    it('a merma lost while the sheet is open again says so, and the same merma sent from that sheet goes as the same request', async () => {
      const { toast } = await import('frappe-ui')
      toast.error.mockClear()
      const replies = { register: OFFLINE }
      const calls = serveAll(replies)
      await mountAt('/productos/ABIBMEX000130')
      vi.useFakeTimers()
      try {
        await mermaOf(2)
        root.querySelector('[data-producto-merma]').click()
        await vi.advanceTimersByTimeAsync(4100)
      } finally {
        vi.useRealTimers()
      }
      await vi.waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          'We do not know if it was saved',
          expect.objectContaining({ description: expect.any(String) }),
        ),
      )
      expect(sheetOpen('merma')).not.toBeNull()
      expect(store()).toContain('4 pza')
      const sent = calls.filter(([method]) => method === 'register')
      expect(sent).toHaveLength(3)
      document.querySelector('[data-merma-mas]').click()
      await nextTick()
      // Doco answers this time: no resend outlives the test.
      replies.register = refused('ValidationError', 'Ya se registró.')
      document.querySelector('[data-merma-guardar]').click()
      await flush()
      const again = calls.filter(([method]) => method === 'register')
      expect(again).toHaveLength(4)
      expect(again[3][1].request_id).toBe(sent[0][1].request_id)
    })

    it('«Usar en la tienda» closes at the tap and the answer patches the store', async () => {
      const { toast } = await import('frappe-ui')
      toast.success.mockClear()
      const answer = deferred()
      const calls = serveAll({ register: () => answer.promise })
      await mountAt('/productos/ABIBMEX000130')
      const reads = recordReads(calls)
      const bolt = await openBolt()
      ;[...bolt.querySelectorAll('[data-accion]')]
        .find((el) => el.textContent.includes('Usar en la tienda'))
        .click()
      await vi.waitFor(() => expect(sheetOpen('equipo')).not.toBeNull())
      document.querySelector('[data-equipo-guardar]').click()
      await nextTick()
      expect(sheetOpen('equipo')).toBeNull()
      expect(store()).toContain('3 pza')
      expect(registering()).not.toBeNull()
      answer.resolve({
        item: 'ABIBMEX000130',
        qty: 1,
        uom: 'Nos',
        warehouse: W,
        store: 'Centro',
        left: 3,
        custodian: null,
        assets: [{ asset: 'ACC-ASS-0001', serial: null }],
        stock: stockOf(3),
        ledger: { readable: true, rows: [] },
        actions: record.actions,
      })
      await flush()
      expect(registering()).toBeNull()
      expect(store()).toContain('3 pza')
      expect(toast.success).toHaveBeenCalledWith('Ya es equipo de la tienda')
      expect(recordReads(calls)).toBe(reads)
    })

    async function askCount() {
      root.querySelector('[data-action="count"]').click()
      await flush()
      const label = [...document.querySelectorAll('label')].find(
        (l) => l.textContent.trim() === 'Who counts',
      )
      const trigger = document.getElementById(label.getAttribute('for'))
      trigger.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          button: 0,
          pointerType: 'mouse',
        }),
      )
      trigger.click()
      await flush()
      const option = [...document.querySelectorAll('[role="option"]')].find(
        (o) => o.textContent.includes('Teresa'),
      )
      option.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse' }),
      )
      option.click()
      await flush()
      const note = document.querySelector('[role="dialog"] textarea')
      note.value = 'Revisa la vitrina'
      note.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
      ;[...document.querySelectorAll('[role="dialog"] button')]
        .find((b) => b.textContent.trim() === 'Ask for the count')
        .click()
      await nextTick()
    }
    const options = (args) => ({
      mode: 'assign',
      warehouse: args.warehouse,
      items: args.items,
      workers: [{ user: 'teresa@x.test', full_name: 'Teresa', conflicts: [] }],
      excluded: [],
      today: '2026-10-14',
      max_date: '2026-11-13',
    })

    it('«Pedir conteo» closes at the tap with «Asked of …»; the answer says it on the store, with one read of who can count and none of the record', async () => {
      const answer = deferred()
      const calls = serveAll({
        count_options: options,
        request_counts: () => answer.promise,
      })
      await mountAt('/productos/ABIBMEX000130')
      const reads = recordReads(calls)
      await askCount()
      expect(calls.filter(([m]) => m === 'count_options')).toHaveLength(1)
      expect(document.querySelector('[role="dialog"]')?.dataset.state).not.toBe(
        'open',
      )
      expect(root.querySelector('[role="status"]').textContent).toContain(
        'Asked of Teresa.',
      )
      const [, sent] = calls.find(([m]) => m === 'request_counts')
      expect(sent).toMatchObject({
        warehouse: W,
        items: ['ABIBMEX000130'],
        assignee: 'teresa@x.test',
        note: 'Revisa la vitrina',
      })
      answer.resolve({
        tasks: ['CC-1'],
        done: ['ABIBMEX000130'],
        skipped: [],
        warehouse: W,
        assigned_to: 'teresa@x.test',
        assigned_to_name: 'Teresa',
        date: '2026-10-14',
        requested: {
          ABIBMEX000130: [
            {
              task: 'CC-1',
              assigned_to: 'teresa@x.test',
              assigned_to_name: 'Teresa',
              assigned_date: '2026-10-14',
            },
          ],
        },
      })
      await flush()
      // The day in one piece (store() reads every space as one).
      const day = countDay('2026-10-14').replace(/\s/g, ' ')
      expect(store()).toContain(`Count asked of Teresa · ${day}`)
      expect(root.querySelector('[role="status"]').textContent).toContain(
        'Asked of Teresa.',
      )
      expect(recordReads(calls)).toBe(reads)
    })

    it('a refused count opens the dialog again with the person and the note as typed, and the reason', async () => {
      const answer = deferred()
      const calls = serveAll({
        count_options: options,
        request_counts: () => answer.promise,
      })
      await mountAt('/productos/ABIBMEX000130')
      await askCount()
      expect(root.querySelector('[role="status"]').textContent).toContain(
        'Asked of Teresa.',
      )
      answer.resolve(
        refused(
          'ValidationError',
          'Ninguno de esos artículos se puede contar: ya no existen o no los puedes ver.',
        ),
      )
      await flush()
      const dialog = await vi.waitFor(() => {
        const open = document.querySelector(
          '[role="dialog"][data-state="open"]',
        )
        expect(open).not.toBeNull()
        return open
      })
      expect(dialog.textContent).toContain(
        'Ninguno de esos artículos se puede contar',
      )
      expect(dialog.textContent).toContain('Teresa')
      expect(dialog.querySelector('textarea').value).toBe('Revisa la vitrina')
      expect(root.textContent).not.toContain('Asked of Teresa.')
      expect(store()).not.toContain('Count asked of')
      // Who can count is not read again.
      expect(calls.filter(([m]) => m === 'count_options')).toHaveLength(1)
    })

    it('a count Doco answers without asking the product is a refusal: the store loses the line and the dialog comes back with the product and the reason', async () => {
      const answer = deferred()
      serveAll({
        count_options: options,
        request_counts: () => answer.promise,
      })
      await mountAt('/productos/ABIBMEX000130')
      await askCount()
      expect(store()).toContain('Count asked of Teresa')
      answer.resolve({
        tasks: [],
        done: [],
        skipped: [
          {
            item: 'ABIBMEX000130',
            reason: 'contó la última diferencia de este producto',
          },
        ],
        warehouse: W,
        assigned_to: 'teresa@x.test',
        assigned_to_name: 'Teresa',
        date: '2026-10-14',
        requested: {},
      })
      await flush()
      const dialog = await vi.waitFor(() => {
        const open = document.querySelector(
          '[role="dialog"][data-state="open"]',
        )
        expect(open).not.toBeNull()
        return open
      })
      expect(dialog.querySelector('[role="alert"]').textContent).toContain(
        'Recarga ABIB $130: contó la última diferencia de este producto',
      )
      expect(dialog.textContent).toContain('Teresa')
      expect(store()).not.toContain('Count asked of')
      expect(root.textContent).not.toContain('Asked of Teresa.')
    })
  })

  describe('Dónde está', () => {
    const words = (el) => el?.textContent.replace(/\s+/g, ' ').trim()
    const bin = (n, path = ['Bodega', 'Anaquel C']) => ({
      ubicacion: `UBI-${n}`,
      label: `Caja ${n}`,
      path,
      qty: n,
    })
    const filed = (cajones, more = []) => {
      record.item.is_stock_item = 1
      record.stock = {
        readable: true,
        hidden: 0,
        total: 11,
        service: false,
        rows: [
          {
            warehouse: 'Centro - D',
            label: 'Centro',
            actual_qty: 8,
            projected_qty: 8,
            reorder_level: null,
            state: 'ok',
            cajones,
          },
          ...more,
        ],
      }
    }
    const unfiledStore = {
      warehouse: 'Norte - D',
      label: 'Norte',
      actual_qty: 3,
      projected_qty: 3,
      reorder_level: null,
      state: 'ok',
      cajones: [],
    }

    it('names the cajón under the shelf it sits on, and how many are in it', async () => {
      filed([bin(5)])
      await mountAt('/productos/ABIBMEX000130')
      const tile = root.querySelector('[data-places]')
      expect(words(tile.querySelector('dt'))).toBe('Where it is')
      const line = tile.querySelector('[data-place-bin]')
      expect(words(line.querySelector('[data-place-trail]'))).toBe(
        'Bodega › Anaquel C',
      )
      expect(words(line)).toContain('Caja 5')
      expect(words(line)).toContain('5 ')
      // One store: no store name over the cajón.
      expect(tile.querySelector('[data-place-store]')).toBeNull()
      // An Escáner worker opens the cajón there, with the way back.
      expect(line.tagName).toBe('A')
      expect(line.getAttribute('href')).toContain('/scan/bins/UBI-5')
      // The stock by store says the same place.
      expect(words(root.querySelector('[data-store-bin]'))).toContain(
        'Bodega › Anaquel C › Caja 5',
      )
    })

    it('a store holding it in no cajón says so, and an Escáner worker files it there', async () => {
      filed([bin(2)], [unfiledStore])
      await mountAt('/productos/ABIBMEX000130')
      const tile = root.querySelector('[data-places]')
      expect(
        [...tile.querySelectorAll('[data-place-store]')].map(words),
      ).toEqual(['Centro', 'Norte'])
      const unfiled = tile.querySelector('[data-place-unfiled]')
      expect(words(unfiled)).toContain('Not filed in a bin here')
      const assign = unfiled.querySelector('a')
      expect(words(assign)).toBe('Assign bin')
      expect(assign.getAttribute('href')).toContain('/scan/item/ABIBMEX000130')
      expect(assign.getAttribute('href')).toContain('warehouse=Norte+-+D')
      expect(assign.getAttribute('href')).toContain('accion=asignar')
    })

    it('who cannot use Escáner reads the place but gets no door to it', async () => {
      filed([bin(2)], [unfiledStore])
      record.inventory = {
        scanner: true,
        scanner_user: false,
        stock_adjust: false,
      }
      await mountAt('/productos/ABIBMEX000130')
      const tile = root.querySelector('[data-places]')
      expect(tile.querySelector('[data-place-bin]').tagName).toBe('SPAN')
      expect(tile.querySelector('[data-place-unfiled] a')).toBeNull()
      expect(root.querySelector('[data-store-bin]').tagName).toBe('SPAN')
    })

    it('shows four lines and points to the rest', async () => {
      filed(
        [1, 2, 3, 4, 5].map((n) => bin(n)),
        [unfiledStore],
      )
      await mountAt('/productos/ABIBMEX000130')
      const tile = root.querySelector('[data-places]')
      expect(tile.querySelectorAll('[data-place-bin]')).toHaveLength(4)
      expect(tile.querySelector('[data-place-unfiled]')).toBeNull()
      scrollWithin.mockClear()
      const more = tile.querySelector('[data-places-more]')
      expect(more.tagName).toBe('BUTTON')
      expect(words(more)).toBe('2 more')
      more.click()
      expect(scrollWithin).toHaveBeenCalledWith(
        root.querySelector('#existencias'),
        { block: 'start' },
      )
    })

    it('no tile on a site without cajones, nor for a product held nowhere', async () => {
      filed([bin(2)])
      record.inventory = {
        scanner: false,
        scanner_user: false,
        stock_adjust: true,
      }
      await mountAt('/productos/ABIBMEX000130')
      expect(root.querySelector('[data-places]')).toBeNull()
      app.unmount()
      root.remove()
      record = service()
      filed([])
      record.stock.rows[0].actual_qty = 0
      record.stock.total = 0
      await mountAt('/productos/ABIBMEX000130')
      expect(root.querySelector('[data-places]')).toBeNull()
    })
  })
})

// A product's photos as the worker handles them, with a mocked transport: the
// principal first and only the tools the worker has; a picked file is a tile
// before it has left the device and one request files it; the star and the
// bin answer on the tap and go back, saying why, when the server refuses.
describe('productoFotos', () => {
  beforeAll(() => useStubs('productoFotos'))

  const PHOTOS = 'doco.workspaces.product_media.photos'

  const ADD = 'doco.workspaces.product_media.add_photo'

  const DELETE = 'doco.workspaces.product_media.delete_photo'

  const SET = 'doco.workspaces.products.set_photo'

  const STORE = 'doco.workspaces.product_media.set_store'

  let app, root, calls, answers, changes, uploads, held

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const gallery = (over = {}) => ({
    item: 'IPN1',
    rows: [
      {
        file_url: '/files/a.jpg',
        media: {
          original: { url: '/files/a.jpg' },
          variants: {
            card: { url: '/files/a-s.webp' },
            detail: { url: '/files/a-m.webp' },
          },
          version: 'v1',
        },
        kind: 'image',
        principal: true,
      },
      { file_url: '/files/b.jpg', kind: 'image', principal: false },
    ],
    can_manage: true,
    can_edit: true,
    can_share: false,
    limits: { photo_bytes: 15 << 20, video_bytes: 64 << 20, count: 60 },
    reason: null,
    ...over,
  })

  async function mount() {
    root = document.createElement('div')
    document.body.appendChild(root)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:any(.*)*', component: { render: () => null } }],
    })
    router.push('/')
    await router.isReady()
    app = createApp({
      setup() {
        const photos = useProductPhotos(() => 'IPN1', {
          onChange: (change) => changes.push(change),
          say: (text) => sent.toast('success', text),
        })
        held = photos
        return () => h(PhotoGallery, { photos, item: 'IPN1', title: 'Funda' })
      },
    })
    app.use(router)
    app.config.globalProperties.__ = window.__
    app.mount(root)
    await flush()
  }

  const one = (selector) => document.querySelector(selector)

  const all = (selector) => [...document.querySelectorAll(selector)]

  const tiles = () => all('[data-foto]')

  const shown = () =>
    tiles().map((tile) => tile.querySelector('img')?.getAttribute('src'))

  const principal = () =>
    one('[data-testid="foto-principal"]')?.closest('[data-foto]').dataset.foto

  function pick(...files) {
    const input = one('[data-testid="fotos-input"]')
    Object.defineProperty(input, 'files', { value: files, configurable: true })
    input.dispatchEvent(new Event('change'))
  }

  const refused = (sentence, status = 417) => {
    const error = new Error('refused')
    error.status = status
    error.messages = [sentence]
    return error
  }

  beforeEach(() => {
    calls = []
    changes = []
    uploads = []
    answers = { [PHOTOS]: () => gallery() }
    window.__ = globalThis.__
    sent.toast = vi.fn()
    sent.post = vi.fn(async (method, args, file, options) => {
      uploads.push({ method, args, file })
      options?.onProgress?.(40)
      const answer = answers[method]
      if (!answer) throw refused('No se pudo.')
      return answer(args, file)
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = String(url).split('/api/method/').pop()
        const args = JSON.parse(init?.body || '{}')
        calls.push([method, args])
        const answer = answers[method]
        if (!answer) return { ok: false, status: 404, json: async () => ({}) }
        let message
        try {
          message = await answer(args)
        } catch (sentence) {
          return {
            ok: false,
            status: 417,
            json: async () => ({
              exc_type: 'ValidationError',
              _server_messages: JSON.stringify([
                JSON.stringify({ message: sentence }),
              ]),
            }),
          }
        }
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

  describe('Producto › fotos', () => {
    it('shows the principal first, from the small copy, with the tools of whoever keeps the catalogue', async () => {
      await mount()
      expect(shown()).toEqual(['/files/a-s.webp', '/files/b.jpg'])
      expect(principal()).toBe('/files/a.jpg')
      // The principal has no star; the other has one. Both can be deleted.
      expect(all('[data-testid="foto-hacer-principal"]')).toHaveLength(1)
      expect(all('[data-testid="foto-borrar"]')).toHaveLength(2)
      expect(one('[data-testid="fotos-agregar"]').textContent).toContain(
        'Add photos or videos',
      )
      // A drop or a paste works without a line saying so.
      expect(root.textContent).not.toContain('drop them here')
    })

    it('shows a reader the pictures and why they cannot change them, and no tools', async () => {
      answers[PHOTOS] = () =>
        gallery({
          can_manage: false,
          can_edit: false,
          reason: 'Ask whoever keeps the catalogue.',
        })
      await mount()
      expect(shown()).toHaveLength(2)
      expect(root.textContent).toContain('Ask whoever keeps the catalogue.')
      expect(one('[data-testid="foto-hacer-principal"]')).toBeNull()
      expect(one('[data-testid="foto-borrar"]')).toBeNull()
      expect(one('[data-testid="fotos-agregar"]')).toBeNull()
    })

    it('moves the principal on the tap, and tells the page', async () => {
      let answer
      answers[SET] = () => new Promise((resolve) => (answer = resolve))
      await mount()
      one('[data-testid="foto-hacer-principal"]').click()
      await vi.waitFor(() => expect(answer).toBeTypeOf('function'), {
        timeout: 10000,
      })
      // The server has been asked and has not said anything yet.
      expect(principal()).toBe('/files/b.jpg')
      expect(shown()[0]).toBe('/files/b.jpg')
      answer({
        item: 'IPN1',
        image: '/files/b.jpg',
        modified: '2026-11-10 14:00:00',
      })
      await flush()
      expect(calls.find(([method]) => method === SET)[1].file_url).toBe(
        '/files/b.jpg',
      )
      expect(changes).toEqual([
        { image: '/files/b.jpg', modified: '2026-11-10 14:00:00' },
      ])
    })

    it('puts the principal back and says why when the server refuses', async () => {
      answers[SET] = () => {
        throw 'La foto de este artículo la cambia quien mantiene el catálogo.'
      }
      await mount()
      one('[data-testid="foto-hacer-principal"]').click()
      await flush()
      expect(principal()).toBe('/files/a.jpg')
      expect(shown()[0]).toBe('/files/a-s.webp')
      expect(one('[role="alert"]').textContent).toContain(
        'la cambia quien mantiene el catálogo',
      )
      expect(changes).toEqual([])
    })

    it('deletes in two taps in place, at once, and promotes what the server says', async () => {
      answers[DELETE] = () => ({
        item: 'IPN1',
        image: '/files/b.jpg',
        modified: 'm2',
      })
      await mount()
      all('[data-testid="foto-borrar"]')[0].click()
      await nextTick()
      // Nothing is deleted on the first tap.
      expect(calls.some(([method]) => method === DELETE)).toBe(false)
      one('[data-testid="foto-borrar-si"]').click()
      await nextTick()
      expect(shown()).toEqual(['/files/b.jpg'])
      await flush()
      expect(calls.find(([method]) => method === DELETE)[1].file_url).toBe(
        '/files/a.jpg',
      )
      expect(principal()).toBe('/files/b.jpg')
      expect(changes).toEqual([{ image: '/files/b.jpg', modified: 'm2' }])
    })

    it('puts a deleted picture back where it was when the server refuses', async () => {
      answers[DELETE] = () => {
        throw 'Esa foto ya no está en este artículo. Vuelve a cargar la página.'
      }
      await mount()
      all('[data-testid="foto-borrar"]')[1].click()
      await nextTick()
      one('[data-testid="foto-borrar-si"]').click()
      await flush()
      expect(shown()).toEqual(['/files/a-s.webp', '/files/b.jpg'])
      expect(one('[role="alert"]').textContent).toContain('Vuelve a cargar')
    })

    it('shows picked pictures at once and files each with one request', async () => {
      let n = 0
      answers[ADD] = (args, file) => ({
        item: 'IPN1',
        image: '/files/a.jpg',
        modified: `m${++n}`,
        row: {
          file_url: `/files/${file.name}`,
          file_name: file.name,
          kind: 'image',
          principal: false,
        },
      })
      await mount()
      pick(
        new File(['1'], 'uno.jpg', { type: 'image/jpeg' }),
        new File(['2'], 'dos.jpg', { type: 'image/jpeg' }),
      )
      await nextTick()
      // Four tiles before any answer: the principal stays first.
      expect(tiles()).toHaveLength(4)
      expect(tiles().map((tile) => tile.dataset.estado)).toEqual([
        'saved',
        'sending',
        'sending',
        'saved',
      ])
      expect(root.textContent).toContain('Uploading')
      await flush()
      expect(uploads.map((upload) => upload.method)).toEqual([ADD, ADD])
      expect(uploads.map((upload) => upload.args.item)).toEqual([
        'IPN1',
        'IPN1',
      ])
      // A picture that joins the gallery does not ask to be the principal.
      expect(uploads.every((upload) => !('principal' in upload.args))).toBe(
        true,
      )
      expect(tiles().map((tile) => tile.dataset.foto)).toEqual([
        '/files/a.jpg',
        '/files/uno.jpg',
        '/files/dos.jpg',
        '/files/b.jpg',
      ])
      expect(tiles().every((tile) => tile.dataset.estado === 'saved')).toBe(
        true,
      )
      // Only one read of the gallery: adding never reloads it.
      expect(calls.filter(([method]) => method === PHOTOS)).toHaveLength(1)
    })

    it('makes the first picture of a product its principal, as the server answers', async () => {
      answers[PHOTOS] = () => gallery({ rows: [] })
      answers[ADD] = (args, file) => ({
        item: 'IPN1',
        image: `/files/${file.name}`,
        modified: 'm1',
        row: {
          file_url: `/files/${file.name}`,
          kind: 'image',
          principal: true,
        },
      })
      await mount()
      expect(tiles()).toHaveLength(0)
      pick(new File(['1'], 'frente.jpg', { type: 'image/jpeg' }))
      await flush()
      expect(principal()).toBe('/files/frente.jpg')
      expect(changes).toEqual([{ image: '/files/frente.jpg', modified: 'm1' }])
    })

    it('keeps a picture that did not go up, with the reason and a way to try again', async () => {
      answers[ADD] = () => {
        throw refused('La foto pesa más de 15 MB. Elige una más ligera.')
      }
      await mount()
      pick(new File(['1'], 'pesada.jpg', { type: 'image/jpeg' }))
      await flush()
      const failed = tiles().find((tile) => tile.dataset.estado === 'failed')
      expect(failed.textContent).toContain('La foto pesa más de 15 MB')
      expect(failed.textContent).toContain('Retry')
      // The same file goes again, with the same request id (no second copy).
      answers[ADD] = (args, file) => ({
        item: 'IPN1',
        image: '/files/a.jpg',
        modified: 'm1',
        row: {
          file_url: `/files/${file.name}`,
          kind: 'image',
          principal: false,
        },
      })
      ;[...failed.querySelectorAll('button')]
        .find((button) => button.textContent.includes('Retry'))
        .click()
      await flush()
      expect(uploads).toHaveLength(2)
      expect(uploads[1].args.request_id).toBe(uploads[0].args.request_id)
      expect(tiles().every((tile) => tile.dataset.estado === 'saved')).toBe(
        true,
      )
    })

    it('refuses a video over the limit, and a file that is neither, before sending anything', async () => {
      answers[PHOTOS] = () =>
        gallery({
          limits: { photo_bytes: 100, video_bytes: 2 << 20, count: 60 },
        })
      await mount()
      const heavy = new File([new Uint8Array(3 << 20)], 'largo.mp4', {
        type: 'video/mp4',
      })
      pick(heavy)
      await flush()
      expect(one('[role="alert"]').textContent).toContain('over 2 MB')
      pick(new File(['x'], 'lista.pdf', { type: 'application/pdf' }))
      await flush()
      expect(one('[role="alert"]').textContent).toContain(
        'Only photos and videos go here.',
      )
      expect(uploads).toEqual([])
      expect(tiles()).toHaveLength(2)
    })

    it('says a picture was already there instead of showing it twice', async () => {
      answers[ADD] = () => ({
        item: 'IPN1',
        image: '/files/a.jpg',
        modified: 'm1',
        duplicate: true,
        row: { file_url: '/files/b.jpg', kind: 'image', principal: false },
      })
      await mount()
      pick(new File(['1'], 'otra-vez.jpg', { type: 'image/jpeg' }))
      await flush()
      expect(tiles().map((tile) => tile.dataset.foto)).toEqual([
        '/files/a.jpg',
        '/files/b.jpg',
      ])
      expect(sent.toast).toHaveBeenCalledWith(
        'success',
        'That photo was already on this product.',
      )
    })

    it('paints a list row from the small copy, and from the original while there is none', async () => {
      const { photoOf } = await import('@/composables/useProductos')
      const row = {
        name: 'IPN1',
        image: '/files/a.jpg',
        media: { variants: { card: { url: '/files/a-s.webp' } } },
      }
      expect(photoOf(row)).toBe('/files/a-s.webp')
      // A hero asks for the larger copy and takes the nearest one there is.
      expect(photoOf(row, 'detail')).toBe('/files/a-s.webp')
      expect(photoOf({ image: '/files/b.jpg', media: { variants: {} } })).toBe(
        '/files/b.jpg',
      )
      expect(photoOf({ image: '/files/c.jpg' })).toBe('/files/c.jpg')
      expect(photoOf({})).toBe('')
    })

    it('opens a tile full screen with the same tools at the thumb', async () => {
      answers[SET] = () => ({
        item: 'IPN1',
        image: '/files/b.jpg',
        modified: 'm1',
      })
      await mount()
      tiles()[1].querySelector('button').click()
      // The viewer is its own chunk: it arrives on the first picture opened.
      await vi.waitFor(() => expect(one('[data-ui-viewer]')).not.toBeNull(), {
        timeout: 10000,
      })
      await flush()
      const viewer = one('[data-ui-viewer]')
      expect(one('[data-ui-viewer-count]').textContent).toBe('2 of 2')
      expect(viewer.textContent).toContain('Funda')
      for (const name of ['principal', 'editar', 'girar', 'borrar'])
        expect(one(`[data-testid="visor-${name}"]`)).not.toBeNull()
      one('[data-testid="visor-principal"]').click()
      await flush()
      // It is the principal now, and it is the first of the set.
      expect(one('[data-ui-viewer-count]').textContent).toBe('1 of 2')
      expect(one('[data-testid="visor-principal"]').disabled).toBe(true)
      expect(one('[data-testid="visor-principal"]').textContent).toContain(
        'Main',
      )
    })
  })

  // A shop that sells online: the principal, the store's photos in their order,
  // then what stays in Muelle (dimmed, the eye crossed).
  const storeGallery = () =>
    gallery({
      store: true,
      rows: [
        {
          file_url: '/files/a.jpg',
          kind: 'image',
          principal: true,
          in_store: true,
        },
        { file_url: '/files/c.jpg', kind: 'image', in_store: true },
        { file_url: '/files/d.jpg', kind: 'image', in_store: true },
        { file_url: '/files/b.jpg', kind: 'image', in_store: false },
        { file_url: '/files/v.mp4', kind: 'video', in_store: false },
      ],
    })

  const order = () => tiles().map((tile) => tile.dataset.foto)

  const inStore = () =>
    Object.fromEntries(
      tiles().map((tile) => [tile.dataset.foto, tile.dataset.tienda]),
    )

  const eye = (url) => one(`[data-foto="${url}"] [data-testid="foto-tienda"]`)

  describe('Producto › fotos en la tienda', () => {
    it('reads as the store shows it, with the count, and an eye on each photo that may go there', async () => {
      answers[PHOTOS] = storeGallery
      await mount()
      expect(order()).toEqual([
        '/files/a.jpg',
        '/files/c.jpg',
        '/files/d.jpg',
        '/files/b.jpg',
        '/files/v.mp4',
      ])
      expect(inStore()).toMatchObject({
        '/files/b.jpg': '0',
        '/files/c.jpg': '1',
      })
      expect(one('[data-testid="fotos-en-tienda"]').textContent).toBe(
        '3 in the store',
      )
      // The principal is always the store's cover, and a video never goes.
      expect(eye('/files/a.jpg')).toBeNull()
      expect(eye('/files/v.mp4')).toBeNull()
      expect(eye('/files/c.jpg').getAttribute('aria-pressed')).toBe('true')
      expect(eye('/files/b.jpg').getAttribute('aria-label')).toBe(
        'Show in the store',
      )
      // The store's photos move by drag; the rest does not.
      expect(one('[data-foto="/files/c.jpg"]').dataset.reorderKey).toBeTruthy()
      expect(
        one('[data-foto="/files/b.jpg"]').dataset.reorderKey,
      ).toBeUndefined()
      expect(
        one('[data-foto="/files/a.jpg"]').dataset.reorderKey,
      ).toBeUndefined()
    })

    it('shows a photo in the store at the end of its photos, and takes one out to the head of the rest', async () => {
      answers[PHOTOS] = storeGallery
      answers[STORE] = ({ urls }) => ({
        item: 'IPN1',
        image: '/files/a.jpg',
        modified: 'm3',
        store: urls,
      })
      await mount()
      eye('/files/b.jpg').click()
      await nextTick()
      expect(order().slice(0, 4)).toEqual([
        '/files/a.jpg',
        '/files/c.jpg',
        '/files/d.jpg',
        '/files/b.jpg',
      ])
      expect(inStore()['/files/b.jpg']).toBe('1')
      await flush()
      expect(calls.filter(([m]) => m === STORE).at(-1)[1].urls).toEqual([
        '/files/c.jpg',
        '/files/d.jpg',
        '/files/b.jpg',
      ])
      eye('/files/c.jpg').click()
      await flush()
      expect(order()).toEqual([
        '/files/a.jpg',
        '/files/d.jpg',
        '/files/b.jpg',
        '/files/c.jpg',
        '/files/v.mp4',
      ])
      expect(calls.filter(([m]) => m === STORE).at(-1)[1].urls).toEqual([
        '/files/d.jpg',
        '/files/b.jpg',
      ])
      expect(one('[data-testid="fotos-en-tienda"]').textContent).toBe(
        '3 in the store',
      )
    })

    it("sends a new order of the store's photos as dragged", async () => {
      answers[PHOTOS] = storeGallery
      answers[STORE] = ({ urls }) => ({
        item: 'IPN1',
        image: '/files/a.jpg',
        modified: 'm4',
        store: urls,
      })
      await mount()
      const keys = (urls) =>
        urls.map((url) => held.tiles.value.find((t) => t.file_url === url).key)
      held.arrange(keys(['/files/d.jpg', '/files/c.jpg']))
      await flush()
      expect(order().slice(0, 3)).toEqual([
        '/files/a.jpg',
        '/files/d.jpg',
        '/files/c.jpg',
      ])
      expect(calls.find(([m]) => m === STORE)[1].urls).toEqual([
        '/files/d.jpg',
        '/files/c.jpg',
      ])
    })

    it("keeps the old cover in the store, in the new one's place", async () => {
      answers[PHOTOS] = storeGallery
      let answer
      answers[SET] = () => new Promise((resolve) => (answer = resolve))
      await mount()
      one(
        '[data-foto="/files/d.jpg"] [data-testid="foto-hacer-principal"]',
      ).click()
      await vi.waitFor(() => expect(answer).toBeTypeOf('function'), {
        timeout: 10000,
      })
      expect(principal()).toBe('/files/d.jpg')
      expect(order().slice(0, 3)).toEqual([
        '/files/d.jpg',
        '/files/c.jpg',
        '/files/a.jpg',
      ])
      expect(inStore()['/files/a.jpg']).toBe('1')
      answer({
        item: 'IPN1',
        image: '/files/d.jpg',
        modified: 'm5',
        store: ['/files/c.jpg', '/files/a.jpg'],
      })
      await flush()
      expect(order().slice(0, 3)).toEqual([
        '/files/d.jpg',
        '/files/c.jpg',
        '/files/a.jpg',
      ])
    })

    it('reads the gallery again and says why when the store refuses', async () => {
      let reads = 0
      answers[PHOTOS] = () => (reads++, storeGallery())
      answers[STORE] = () => {
        throw 'Esa foto ya no está en este artículo. Vuelve a cargar la página.'
      }
      await mount()
      eye('/files/b.jpg').click()
      await flush()
      expect(reads).toBe(2)
      expect(inStore()['/files/b.jpg']).toBe('0')
      expect(one('[role="alert"]').textContent).toContain('Esa foto ya no está')
    })

    it('switches a photo in the viewer and stays on it while the grid moves', async () => {
      answers[PHOTOS] = storeGallery
      answers[STORE] = ({ urls }) => ({
        item: 'IPN1',
        image: '/files/a.jpg',
        modified: 'm6',
        store: urls,
      })
      await mount()
      one('[data-foto="/files/b.jpg"] button').click()
      await flush()
      // Four actions at most: the store's switch takes the place of «Girar».
      expect(one('[data-testid="visor-girar"]')).toBeNull()
      expect(one('[data-testid="visor-tienda"]').textContent).toContain(
        'Show in the store',
      )
      one('[data-testid="visor-tienda"]').click()
      await flush()
      expect(one('[data-testid="visor-tienda"]').textContent).toContain(
        'In the store',
      )
      expect(
        one('[data-testid="visor-tienda"]').getAttribute('aria-pressed'),
      ).toBe('true')
    })

    it('has no store switch where the shop does not sell online', async () => {
      await mount()
      expect(one('[data-testid="foto-tienda"]')).toBeNull()
      expect(one('[data-testid="fotos-en-tienda"]')).toBeNull()
      expect(tiles().some((tile) => tile.dataset.tienda)).toBe(false)
      one('[data-foto="/files/b.jpg"] button').click()
      await flush()
      expect(one('[data-testid="visor-girar"]')).not.toBeNull()
      expect(one('[data-testid="visor-tienda"]')).toBeNull()
    })
  })
})

describe('productoNuevo', () => {
  beforeAll(() => useStubs('productoNuevo'))

  const ready = {
    item_name: 'Funda silicón rosa',
    item_group: 'Fundas y cases',
    rate: '150',
    barcode: '',
    brand: '',
    description: '',
  }

  describe('Nuevo producto: first values from the URL', () => {
    it('a search that found nothing becomes the name', () => {
      expect(newItemDraft({ nombre: '  Funda rosa ' })).toMatchObject({
        item_name: 'Funda rosa',
        barcode: '',
      })
    })

    it('an all-digit search is a barcode, not a name', () => {
      expect(newItemDraft({ nombre: '7501234567890' })).toMatchObject({
        item_name: '',
        barcode: '7501234567890',
      })
    })

    it('keeps the group of the product just created, and a scanned code', () => {
      expect(newItemDraft({ grupo: 'Micas', codigo: 'ABC-123' })).toMatchObject(
        {
          item_group: 'Micas',
          barcode: 'ABC-123',
        },
      )
    })

    it('starts empty without a query, and ignores non-text values', () => {
      expect(newItemDraft()).toEqual({
        item_name: '',
        item_group: '',
        rate: '',
        barcode: '',
        brand: '',
        description: '',
      })
      expect(newItemDraft({ nombre: ['a', 'b'] }).item_name).toBe('')
    })
  })

  describe('Nuevo producto: typed prices', () => {
    it.each([
      ['1250', 1250],
      ['1250,50', 1250.5],
      ['150.5', 150.5],
      ['1,250.50', 1250.5],
      ['1.250,5', 1250.5],
      ['1.250', 1250],
      ['1,250', 1250],
      [' 12 500 ', 12500],
      ['0', 0],
    ])('reads %j as %d', (typed, expected) => {
      expect(parseRate(typed)).toBe(expected)
    })

    it.each(['', '   ', 'abc', '12,', ',5', '-3', '1e3'])(
      'refuses %j: it is not a price',
      (typed) => {
        expect(parseRate(typed)).toBeNull()
      },
    )
  })

  describe('Nuevo producto: what stops saving', () => {
    it('a complete form has no problems', () => {
      expect(newItemProblems(ready)).toEqual({})
    })

    it('names the empty required fields, in form order', () => {
      expect(
        Object.keys(newItemProblems({ ...ready, item_name: ' ' })),
      ).toEqual(['item_name'])
      const empty = newItemProblems({
        ...ready,
        item_name: '',
        item_group: '',
        rate: '',
      })
      expect(Object.keys(empty)).toEqual(['item_name', 'item_group', 'rate'])
    })

    it('a price of zero or more than ten million is not a price', () => {
      expect(newItemProblems({ ...ready, rate: '0' })).toHaveProperty('rate')
      expect(newItemProblems({ ...ready, rate: '10000001' })).toHaveProperty(
        'rate',
      )
      expect(newItemProblems({ ...ready, rate: '10000000' })).toEqual({})
    })

    it('a barcode is letters and numbers, optional', () => {
      expect(newItemProblems({ ...ready, barcode: '75 01' })).toHaveProperty(
        'barcode',
      )
      expect(newItemProblems({ ...ready, barcode: '7501234567890' })).toEqual(
        {},
      )
      expect(newItemProblems({ ...ready, barcode: '' })).toEqual({})
    })
  })

  describe('Nuevo producto: the create call', () => {
    it('sends the trimmed form, the price as a number and the request id', () => {
      const payload = newItemPayload(
        {
          ...ready,
          item_name: '  Funda silicón rosa  ',
          rate: '1.250,5',
          brand: ' Genérica ',
          description: '',
        },
        'req-1',
      )
      expect(payload).toEqual({
        request_id: 'req-1',
        data: {
          item_name: 'Funda silicón rosa',
          item_group: 'Fundas y cases',
          rate: 1250.5,
          brand: 'Genérica',
        },
      })
    })

    it('leaves out the optional fields that are empty', () => {
      const { data } = newItemPayload(ready, 'req-2')
      expect(Object.keys(data).sort()).toEqual([
        'item_group',
        'item_name',
        'rate',
      ])
    })
  })

  describe('Nuevo producto: what the worker reads', () => {
    it('asks the price in the currency of the shop’s default list', () => {
      expect(newItemPriceLabel('MXN')).toBe('Selling price (MXN)')
      expect(newItemPriceLabel('USD')).toBe('Selling price (USD)')
      expect(newItemPriceLabel('')).toBe('Selling price')
      expect(newItemPriceLabel(undefined)).toBe('Selling price')
    })

    it('a closed page says the server’s reason and whom to ask', () => {
      const reason =
        'Tu puesto no cambia precios de venta. Pídeselo a Ana: puede cambiarlo o darte el permiso «cambiar precios de venta».'
      expect(newItemRefusal({ create_reason: reason })).toBe(reason)
      // The page shows text, never the server's markup.
      expect(newItemRefusal({ create_reason: '<b>Ana</b> lo cambia' })).toBe(
        'Ana lo cambia',
      )
    })

    it('without a reason from the server, it asks for permission to add products', () => {
      expect(newItemRefusal({ create_reason: null })).toBe(
        'Ask your manager for permission to add products.',
      )
      expect(newItemRefusal(null)).toBe(
        'Ask your manager for permission to add products.',
      )
    })
  })
})

describe('productos', () => {
  beforeAll(() => useStubs('productos'))

  describe('Productos boot and routes', () => {
    it('boots without the sales runtime and recovers as itself', () => {
      expect(isNeutralModule('productos')).toBe(true)
      expect(recoveryModule('/productos?vista=faltan')).toBe('productos')
    })
    it('keeps unknown views on Todos', () => {
      expect(normalizeView('sin-precio')).toBe('sin-precio')
      expect(normalizeView('bajo-minimo')).toBe('bajo-minimo')
      expect(normalizeView('nope')).toBe('todos')
      expect(normalizeView(undefined)).toBe('todos')
    })
    it('opens the product remembering the list', () => {
      expect(
        productRoute({ name: 'SKU 1' }, '/productos?vista=faltan'),
      ).toEqual({
        name: 'Producto',
        params: { item: 'SKU 1' },
        query: { list: '/productos?vista=faltan' },
      })
    })
    it('opens only the actions a link may ask for', () => {
      expect(requestedAction({ accion: 'precio' })).toBe('precio')
      expect(requestedAction({ accion: 'borrar' })).toBeNull()
    })
  })

  describe('list rows', () => {
    it('says stock in the chosen stores, or the store of a shortage', () => {
      expect(stockLabel({ uom: 'Pza', stock: { qty: 5, stores: 2 } })).toBe(
        '5 pzas in 2 stores',
      )
      expect(stockLabel({ uom: 'Pza', stock: { qty: 3, stores: 1 } })).toBe(
        '3 pzas',
      )
      expect(stockLabel({ stock: { qty: 0, stores: 0 } })).toBe('No stock')
      expect(
        stockLabel({
          uom: 'Pza',
          warehouse: 'Centro',
          actual_qty: 0,
          reorder_level: 10,
        }),
      ).toBe('0 pzas on hand in Centro · minimum 10')
    })
  })

  describe('Cambiar precio', () => {
    const row = {
      price_list: 'Venta',
      rate: 100,
      revision: 'r'.repeat(64),
      can_write: true,
      warning_percent: 30,
      requires_ack: false,
    }
    it('measures the change and asks for an OK on large ones', () => {
      expect(priceCheck(row, '110')).toMatchObject({
        changed: true,
        percent: 10,
        needsAck: false,
      })
      expect(priceCheck(row, '150')).toMatchObject({
        large: true,
        needsAck: true,
      })
      expect(priceCheck(row, '100').changed).toBe(false)
      expect(priceCheck(row, '0').valid).toBe(false)
      expect(priceCheck({ ...row, rate: null }, '20')).toMatchObject({
        first: true,
        needsAck: false,
      })
    })
    it('sends only changed writable lists against their reviewed revision', () => {
      const rows = [
        row,
        { ...row, price_list: 'Mayoreo', rate: null, revision: null },
        { ...row, price_list: 'Ajena', can_write: false },
      ]
      const drafts = { Venta: '150', Mayoreo: '80', Ajena: '5' }
      expect(missingAcks(rows, drafts, {})).toEqual(['Venta'])
      expect(pricePayload(rows, drafts, { Venta: true })).toEqual({
        prices: { Venta: 150, Mayoreo: 80 },
        expected: { Venta: 'r'.repeat(64), Mayoreo: null },
        acknowledged: ['Venta'],
      })
      expect(missingAcks(rows, drafts, { Venta: true })).toEqual([])
    })
    it('a unit-wide base price always needs the OK', () => {
      expect(
        missingAcks([{ ...row, requires_ack: true }], { Venta: '101' }, {}),
      ).toEqual(['Venta'])
    })
  })

  describe('Cambiar precio shows cost and recent prices', () => {
    const row = { price_list: 'Venta', uom: 'Nos', stock_uom: 'Nos' }
    it('margins a price over the last cost, else the valuation', () => {
      expect(priceMargin(row, '800', { last_cost: 600 })).toEqual({
        amount: 200,
        percent: 25,
        basis: 'last_cost',
      })
      expect(priceMargin(row, 500, { valuation_rate: 550 })).toMatchObject({
        amount: -50,
        basis: 'valuation',
      })
    })
    it('gives no margin without a cost, a price, or in another unit', () => {
      expect(priceMargin(row, '800', null)).toBe(null)
      expect(priceMargin(row, '', { last_cost: 600 })).toBe(null)
      expect(
        priceMargin({ ...row, uom: 'Caja' }, '800', { last_cost: 600 }),
      ).toBe(null)
    })
    it('lists the newest selling changes of that list and unit', () => {
      const history = [
        { price_list: 'Venta', new_rate: 850, uom: 'Nos' },
        { price_list: 'Compra', new_rate: 600, buying: 1 },
        { price_list: 'Venta', new_rate: 90, uom: 'Caja' },
        { price_list: 'Mayoreo', new_rate: 700 },
        { price_list: 'Venta', new_rate: 820 },
        { price_list: 'Venta', new_rate: 800 },
        { price_list: 'Venta', new_rate: 780 },
      ]
      expect(recentPrices(history, row).map((h) => h.new_rate)).toEqual([
        850, 820, 800,
      ])
      expect(recentPrices([], row)).toEqual([])
    })

    it("reads the unit in the shop's words and names a currency only when it is not the shop's", async () => {
      const { default: PriceDialog } = await import(
        '@/components/productos/PriceDialog.vue'
      )
      const base = {
        uom: 'Nos',
        stock_uom: 'Nos',
        can_write: true,
        warning_percent: 50,
      }
      const host = document.createElement('div')
      document.body.append(host)
      const app = createApp({
        render: () =>
          h(PriceDialog, {
            item: 'MOD00485',
            rows: [
              { ...base, price_list: 'Venta', rate: 90, currency: 'MXN' },
              { ...base, price_list: 'Dólares', rate: null, currency: 'USD' },
            ],
            cost: { last_cost: 60, currency: 'MXN' },
            modelValue: true,
            send: async () => ({}),
          }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(host)
      try {
        await vi.waitFor(() =>
          expect(document.querySelector('[role="dialog"]')).not.toBe(null),
        )
        const text = document.querySelector('[role="dialog"]').textContent
        expect(text).toContain('Now $90.00 per pza')
        expect(text).toContain('No price yet per pza')
        expect(text).toContain('Last cost $60.00 per pza')
        expect(text).toMatch(/New price per pza(?! \()/)
        expect(text).toContain('New price per pza (USD)')
        expect(text).not.toContain('(MXN)')
        expect(text).not.toMatch(/\bNos\b/)
      } finally {
        app.unmount()
        host.remove()
      }
    })

    it("names a list's currency on the product only when it is not the shop's", async () => {
      const { default: ProductPrices } = await import(
        '@/components/productos/ProductPrices.vue'
      )
      const host = document.createElement('div')
      document.body.append(host)
      const app = createApp({
        render: () =>
          h(ProductPrices, {
            rows: [
              { price_list: 'Venta', rate: 90, currency: 'MXN', uom: 'Nos' },
              { price_list: 'Dólares', rate: 5, currency: 'USD', uom: 'Nos' },
            ],
          }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(host)
      try {
        const facts = [...host.querySelectorAll('[data-price-row]')].map(
          (row) => row.querySelector('.text-sm').textContent.trim(),
        )
        expect(facts).toEqual(['pza', 'USD · pza'])
      } finally {
        app.unmount()
        host.remove()
      }
    })
  })

  describe('Editar datos', () => {
    const original = {
      item_name: 'Cable',
      item_group: 'Accesorios',
      brand: '',
      description: 'USB',
      disabled: 0,
      barcodes: [{ barcode: '750', barcode_type: '' }],
    }
    it('sends only what changed', () => {
      expect(editPayload(original, { ...original })).toEqual({})
      expect(
        editPayload(original, { ...original, item_name: ' Cable USB-C ' }),
      ).toEqual({ item_name: 'Cable USB-C' })
      expect(editPayload(original, { ...original, disabled: 1 })).toEqual({
        disabled: 1,
      })
    })
    it('sends the whole visible barcode list when it changed', () => {
      expect(
        editPayload(original, {
          ...original,
          barcodes: [{ barcode: '750' }, { barcode: ' 751 ' }, { barcode: '' }],
        }),
      ).toEqual({
        barcodes: [
          { barcode: '750', barcode_type: '' },
          { barcode: '751', barcode_type: '' },
        ],
      })
    })
  })

  describe('Editar datos after «Refresh and compare»', () => {
    const before = {
      item_name: 'Cable',
      item_group: 'Accesorios',
      brand: '',
      description: 'USB',
      disabled: 0,
      barcodes: [{ barcode: '750', barcode_type: '' }],
      modified: 'v1',
    }
    // Another user added a barcode and disabled the product meanwhile.
    const latest = {
      ...before,
      disabled: 1,
      barcodes: [
        { barcode: '750', barcode_type: '' },
        { barcode: '760', barcode_type: 'EAN' },
      ],
      modified: 'v2',
    }
    it('saves my edit on top of the newer version; their barcode and status survive', () => {
      const mine = {
        ...before,
        disabled: false,
        description: 'USB-C',
        barcodes: before.barcodes.map((row) => ({ ...row })),
      }
      const { form, changes } = rebaseEdit(before, mine, latest)
      expect(
        editPayload(latest, { ...form, disabled: form.disabled ? 1 : 0 }),
      ).toEqual({ description: 'USB-C' })
      expect(form.disabled).toBe(true)
      expect(form.barcodes.map((row) => row.barcode)).toEqual(['750', '760'])
      expect(changes.map((line) => [line.field, line.conflict])).toEqual([
        ['disabled', false],
        ['barcodes', false],
      ])
    })
    it('keeps my barcode additions and removals, never drops theirs', () => {
      const mine = {
        ...before,
        barcodes: [{ barcode: '751', barcode_type: '' }],
      }
      const { form } = rebaseEdit(before, mine, latest)
      expect(form.barcodes.map((row) => row.barcode)).toEqual(['760', '751'])
    })
    it('a field we both changed is a conflict: mine by default, theirs on request', () => {
      const mine = { ...before, item_name: 'Cable corto' }
      const theirs = { ...before, item_name: 'Cable largo', modified: 'v2' }
      const { form, changes } = rebaseEdit(before, mine, theirs)
      expect(form.item_name).toBe('Cable corto')
      expect(changes).toEqual([
        {
          field: 'item_name',
          current: 'Cable largo',
          mine: 'Cable corto',
          conflict: true,
        },
      ])
      // Their name only changed: it is not mine to send.
      const untouched = rebaseEdit(before, { ...before }, theirs)
      expect(untouched.form.item_name).toBe('Cable largo')
      expect(editPayload(theirs, untouched.form)).toEqual({})
    })
  })

  describe('price unit from a link', () => {
    const item = { stock_uom: 'Pza' }
    it('an alternate source unit never auto-opens a stock-unit editor', () => {
      expect(priceUnit({ uom: 'Caja' }, item)).toEqual({
        requested: 'Caja',
        stock: 'Pza',
        mismatch: true,
      })
      expect(priceUnit({ uom: 'Pza' }, item).mismatch).toBe(false)
      expect(priceUnit({}, item)).toEqual({
        requested: '',
        stock: 'Pza',
        mismatch: false,
      })
      expect(priceUnit({ uom: ['Caja'] }, item).mismatch).toBe(false)
    })
  })

  describe('«Pedir» quantity and unit', () => {
    const option = {
      value: 'SKU 1',
      stock_uom: 'Pza',
      uom: 'Caja',
      uoms: [
        { uom: 'Pza', factor: 1 },
        { uom: 'Caja', factor: 12 },
      ],
    }
    it('converts the stock quantity to whole purchase units', () => {
      expect(prefillLine(option, 24)).toEqual({
        uom: 'Caja',
        qty: 2,
        uoms: option.uoms,
        note: '24 Pza = 2 Caja',
      })
      expect(prefillLine(option, 30)).toMatchObject({
        uom: 'Caja',
        qty: 3,
        note: '30 Pza, rounded up to 3 Caja (36 Pza)',
      })
    })
    it('stays in the stock unit when the purchase unit has no conversion', () => {
      const bare = { ...option, uoms: [{ uom: 'Pza', factor: 1 }] }
      expect(prefillLine(bare, 24)).toEqual({
        uom: 'Pza',
        qty: 24,
        uoms: bare.uoms,
        note: '',
      })
      const none = { ...option, uoms: [{ uom: 'Caja', factor: 0 }] }
      expect(prefillLine(none, 24)).toMatchObject({
        uom: 'Pza',
        qty: 24,
        uoms: [
          { uom: 'Caja', factor: 0 },
          { uom: 'Pza', factor: 1 },
        ],
      })
      expect(prefillLine({ ...option, uom: 'Pza' }, 24)).toMatchObject({
        uom: 'Pza',
        qty: 24,
        note: '',
      })
    })
  })

  describe('chain and return', () => {
    it('«Pedir» opens a prefilled purchase that comes back here', () => {
      expect(purchaseRoute('SKU 1', { warehouse: 'Centro', qty: 24 })).toEqual({
        name: 'CompraNueva',
        query: {
          item: 'SKU 1',
          warehouse: 'Centro',
          qty: '24',
          return_to: '/crm/productos/SKU%201',
          return_label: 'Productos',
        },
      })
      expect(
        prefillFromQuery({ item: 'SKU 1', warehouse: 'Centro', qty: '24' }),
      ).toEqual({
        item: 'SKU 1',
        warehouse: 'Centro',
        qty: 24,
      })
      expect(prefillFromQuery({ qty: '-3' }).qty).toBe(1)
      expect(
        returnWithDone('/crm/productos/SKU%201', 'Purchase Order', 'PO-1'),
      ).toBe('/crm/productos/SKU%201?done=Purchase+Order%3APO-1')
      expect(parseDone('Purchase Order:PO-1')).toEqual({
        doctype: 'Purchase Order',
        name: 'PO-1',
      })
      expect(parseDone('User:x')).toBeNull()
    })
    it('Escáner returns to this product', () => {
      expect(scannerItemUrl('SKU 1')).toBe(
        '/scan/item/SKU%201?return_to=%2Fcrm%2Fproductos%2FSKU%25201&return_label=Productos',
      )
    })
    it('goes back to an allowed origin, the list, or Productos', () => {
      expect(backTarget({ return_to: '/app/muelle-inventario' })).toEqual({
        href: '/app/muelle-inventario',
      })
      expect(backTarget({ return_to: 'https://evil.invalid/x' })).toEqual({
        to: { name: 'Productos' },
      })
      expect(backTarget({ list: '/productos?vista=sin-precio' })).toEqual({
        to: '/productos?vista=sin-precio',
      })
      expect(backTarget({ list: '/deals' })).toEqual({
        to: { name: 'Productos' },
      })
    })
    it('tells a Desk opener the price is saved, never another page', () => {
      const postMessage = vi.fn()
      const win = {
        location: { host: 'shop.test', origin: 'https://shop.test' },
        opener: {
          closed: false,
          location: {
            origin: 'https://shop.test',
            pathname: '/app/item/SKU-1',
          },
          postMessage,
        },
      }
      const query = {
        context: 'a'.repeat(20),
        site: 'shop.test',
        user: 'ana@x',
      }
      expect(notifyPriceOpener(query, 'ana@x', 'SKU-1', win)).toBe(true)
      expect(postMessage).toHaveBeenCalledWith(
        {
          type: 'mercado:price-return',
          token: 'a'.repeat(20),
          item_code: 'SKU-1',
          site: 'shop.test',
          user: 'ana@x',
        },
        'https://shop.test',
      )
      expect(notifyPriceOpener(query, 'otro@x', 'SKU-1', win)).toBe(false)
      win.opener.location.pathname = '/posapp/pos'
      expect(notifyPriceOpener(query, 'ana@x', 'SKU-1', win)).toBe(false)
    })
  })

  describe('refusals', () => {
    it('turns server refusals into plain, actionable text', () => {
      expect(
        plain('Este precio lo cambia el encargado. <a href="/x">Pedir</a> ya.'),
      ).toBe('Este precio lo cambia el encargado. Pedir ya.')
      expect(
        problemOf({ exc_type: 'PermissionError', messages: ['No'] }).kind,
      ).toBe('permission')
      expect(
        problemOf({ exc_type: 'TimestampMismatchError', messages: ['Otro'] })
          .kind,
      ).toBe('conflict')
      expect(problemOf({ offline: true, messages: ['Sin red'] }).kind).toBe(
        'offline',
      )
    })
  })
})

// Productos as a catálogo: filters in the URL, the remembered layout, the
// initials tile, the stock and price words, and how old a price is.
describe('productosCatalogo', () => {
  beforeAll(() => useStubs('productosCatalogo'))

  function memoryStorage() {
    const data = new Map()
    return {
      getItem: (key) => (data.has(key) ? data.get(key) : null),
      setItem: (key, value) => data.set(key, String(value)),
    }
  }

  describe('catálogo filters', () => {
    it('reads existencias and foto from the URL, only con or sin', () => {
      const state = listState({
        grupo: 'Fundas',
        existencias: 'con',
        foto: 'sin',
      })
      expect(catalogArgs(state)).toEqual({
        group: 'Fundas',
        stock: 'con',
        photo: 'sin',
      })
      expect(listState({ existencias: 'todo', foto: ['con'] })).toMatchObject({
        stock: '',
        photo: '',
      })
      expect(catalogChoice('sin')).toBe('sin')
      expect(catalogChoice('SIN')).toBe('')
    })

    it('lists the active filters as chips that clear themselves', () => {
      const chips = activeFilters({
        group: 'Recargas',
        stock: 'sin',
        photo: '',
      })
      expect(chips.map((c) => [c.key, c.label, c.query])).toEqual([
        ['grupo', 'Recargas', { grupo: '' }],
        ['existencias', 'Without stock', { existencias: '' }],
      ])
      expect(activeFilters({})).toEqual([])
    })

    it('ERPNext’s root item group names no group; as a filter it is «Todos los grupos»', () => {
      expect(groupOf({ item_group: 'All Item Groups' })).toBe('')
      expect(groupOf({ item_group: 'Todos los grupos de artículos' })).toBe('')
      expect(groupOf({ item_group: 'Fundas' })).toBe('Fundas')
      expect(groupOf({})).toBe('')
      expect(
        groupFacets([
          { value: 'All Item Groups', count: 12 },
          { value: 'Fundas', count: 3 },
        ]),
      ).toEqual([{ value: 'Fundas', count: 3 }])
      expect(groupLabel('All Item Groups')).toBe('All groups')
      expect(groupLabel('Fundas')).toBe('Fundas')
      expect(activeFilters({ group: 'All Item Groups' })[0].label).toBe(
        'All groups',
      )
    })

    it('opens Todos on a group from the product page', () => {
      expect(groupRoute('Recargas')).toEqual({
        name: 'Productos',
        query: { grupo: 'Recargas' },
      })
    })
  })

  describe('layout memory', () => {
    it('keeps Lista or Tarjetas per user and ignores anything else', () => {
      const storage = memoryStorage()
      expect(loadLayout('ana@x', storage)).toBe('lista')
      saveLayout('ana@x', 'tarjetas', storage)
      saveLayout('ana@x', 'mosaico', storage)
      expect(loadLayout('ana@x', storage)).toBe('tarjetas')
      expect(loadLayout('beto@x', storage)).toBe('lista')
      const broken = {
        getItem() {
          throw new Error('blocked')
        },
      }
      expect(loadLayout('ana@x', broken)).toBe('lista')
    })
  })

  describe('product tile', () => {
    it('takes two initials, accents and symbols aside', () => {
      expect(initials('Recarga ABIB $130')).toBe('RA')
      expect(initials('Batería')).toBe('BA')
      expect(initials('_Test Extra Item 1')).toBe('TE')
      expect(initials('  ')).toBe('?')
    })

    it('gives a group always the same tone', () => {
      expect(tileTone('Fundas')).toBe(tileTone('Fundas'))
      expect(TILE_TONES).toContain(tileTone('Recargas'))
    })
  })

  describe('stock and price words', () => {
    it('says service, sold out or how many are on hand', () => {
      expect(stockBadge({ stock_item: false, stock: { qty: 0 } }).kind).toBe(
        'service',
      )
      expect(stockBadge({ stock_item: true, stock: { qty: 0 } })).toMatchObject(
        {
          kind: 'out',
          theme: 'red',
        },
      )
      expect(
        stockBadge({ stock_item: true, stock: { qty: 12 } }),
      ).toMatchObject({
        kind: 'in',
        text: '12 in stock',
      })
      expect(stockBadge({ stock_item: true, stock: { qty: -2 } }).kind).toBe(
        'negative',
      )
      // A store row (Faltan, Bajo mínimo) counts that store.
      expect(stockBadge({ warehouse: 'Centro', actual_qty: 0 }).kind).toBe(
        'out',
      )
      // Who cannot read stock is never told «agotado».
      expect(stockBadge({ stock_item: true, stock: null })).toBeNull()
    })

    it('names the price status of each list', () => {
      expect(priceStatus({ rate: null }).text).toBe('No price')
      expect(priceStatus({ rate: 10, status: 'vigente' }).theme).toBe('green')
      expect(priceStatus({ rate: 10, status: 'por-revisar' }).theme).toBe(
        'orange',
      )
      expect(priceStatus({ rate: 10, status: 'vence' }).text).toBe('Ends soon')
    })

    it('says how old a price is and how fresh that is', () => {
      const today = '2026-10-14'
      expect(relativeAge('2026-10-14 08:00:00', today)).toMatchObject({
        text: 'today',
        tone: 'fresh',
      })
      expect(relativeAge('2026-10-13', today).text).toBe('yesterday')
      expect(relativeAge('2026-10-08 22:03:05', today)).toMatchObject({
        text: '6 days ago',
        tone: 'fresh',
      })
      expect(relativeAge('2026-08-01', today)).toMatchObject({
        text: '2 months ago',
        tone: 'old',
      })
      expect(relativeAge('2024-10-01', today)).toMatchObject({
        text: '2 years ago',
        tone: 'stale',
      })
      expect(relativeAge(null, today).tone).toBe('never')
    })

    it('names the kind of product', () => {
      expect(productKind({ is_stock_item: 0 }).kind).toBe('service')
      expect(productKind({ is_stock_item: 1, has_serial_no: 1 }).kind).toBe(
        'serial',
      )
      expect(productKind({ is_stock_item: 1, has_batch_no: 1 }).kind).toBe(
        'batch',
      )
      expect(productKind({ is_stock_item: 1 }).kind).toBe('stock')
    })
  })
})

describe('productosDepth', () => {
  beforeAll(() => useStubs('productosDepth'))

  function memory() {
    const data = new Map()
    return {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, String(value)),
    }
  }

  describe('Productos in depth', () => {
    it('shows the chosen price lists under the default one, in order', () => {
      const row = {
        price: { rate: 100, currency: 'MXN', price_list: 'Standard Selling' },
        tiers: { 'Standard Selling': 100, Payjoy: 150 },
      }
      const lines = tierLines(row, ['Standard Selling', 'Payjoy', 'Mayoreo'])
      expect(lines.map((line) => line.list)).toEqual(['Payjoy', 'Mayoreo'])
      expect(lines[0].rate).toBe(150)
      expect(lines[0].text).toMatch(/150/)
      expect(lines[1].text).toBe('No price')
      expect(tierLines({ price: null }, ['Payjoy'])).toEqual([])
    })

    it('remembers the shown lists per user', () => {
      const storage = memory()
      expect(loadShownLists('ana@x.test', storage)).toEqual([])
      saveShownLists('ana@x.test', ['Payjoy'], storage)
      expect(loadShownLists('ana@x.test', storage)).toEqual(['Payjoy'])
      expect(loadShownLists('beto@x.test', storage)).toEqual([])
      storage.setItem('muelle:productos:lists:ana@x.test', '{broken')
      expect(loadShownLists('ana@x.test', storage)).toEqual([])
    })

    it('opens a cajón in Escáner and comes back to the product', () => {
      const url = new URL(
        scannerBinUrl('CAJ 1', {
          to: '/crm/productos/IPN1',
          label: 'Productos',
        }),
        'https://x.invalid',
      )
      expect(url.pathname).toBe('/scan/bins/CAJ%201')
      expect(readReturn(url.search).to).toBe('/crm/productos/IPN1')
    })
  })
})

describe('productosInventario', () => {
  beforeAll(() => useStubs('productosInventario'))

  const W = 'Escuinapa, Hidalgo #1 DOCO - GD'

  const stock = (extra = {}) => ({
    kind: 'stock',
    key: `IPN 1|${W}`,
    name: 'IPN 1',
    title: 'Funda',
    warehouse: W,
    warehouse_label: 'Escuinapa',
    actual_qty: 3,
    cajones: [],
    requested: [],
    can_request_count: true,
    ...extra,
  })

  describe('Inventario views', () => {
    it('are Productos views with their own group', () => {
      for (const view of [
        'sin-cajon',
        'sin-contar',
        'negativo',
        'por-revisar',
        'conteos-abiertos',
      ]) {
        expect(normalizeView(view)).toBe(view)
        expect(isInventoryView(view)).toBe(true)
      }
      expect(isInventoryView('faltan')).toBe(false)
      expect(normalizeDays('180')).toBe(180)
      expect(normalizeDays('7')).toBe(90)
    })
  })

  describe('list state in the URL', () => {
    it('reads view, store, filters, selection and focus', () => {
      const state = listState({
        vista: 'sin-contar',
        tienda: W,
        q: 'funda',
        dias: '30',
        grupo: 'Fundas',
        marca: 'Generico',
        sel: `IPN 1~IPN 2~OTRO|Centro - GD`,
        fila: 'IPN 2',
      })
      expect(state).toEqual({
        view: 'sin-contar',
        store: W,
        search: 'funda',
        days: 30,
        group: 'Fundas',
        brand: 'Generico',
        stock: '',
        photo: '',
        selected: [`IPN 1|${W}`, `IPN 2|${W}`, 'OTRO|Centro - GD'],
        focus: `IPN 2|${W}`,
      })
      expect(listState({ vista: 'nope', dias: 'x' })).toMatchObject({
        view: 'todos',
        days: 90,
        selected: [],
        focus: '',
      })
    })
    it('keeps the selection short when a store is chosen', () => {
      const keys = [`IPN 1|${W}`, 'OTRO|Centro - GD']
      expect(encodeSelection(keys, W)).toBe('IPN 1~OTRO|Centro - GD')
      expect(decodeSelection(encodeSelection(keys, W), W)).toEqual(keys)
      expect(encodeSelection(keys, '')).toBe(keys.join('~'))
      const many = Array.from({ length: 150 }, (_, i) => `I${i}`).join('~')
      expect(decodeSelection(many, W)).toHaveLength(100)
    })
    it('comes back to the same row, without a consumed done', () => {
      const back = listReturn(
        `/productos?vista=sin-cajon&tienda=${encodeURIComponent(W)}&done=Taller+Item+Ubicacion%3ATIU-1`,
        stock(),
        W,
      )
      expect(back.label).toBe('Productos')
      const url = new URL(back.to, 'https://x.invalid')
      expect(url.pathname).toBe('/crm/productos')
      expect(Object.fromEntries(url.searchParams)).toEqual({
        vista: 'sin-cajon',
        tienda: W,
        fila: 'IPN 1',
      })
    })
    it('remembers the scroll of the list, whatever row is focused', () => {
      expect(scrollKey('/productos?vista=negativo&fila=A&done=x:y&sel=A')).toBe(
        scrollKey('/productos?vista=negativo'),
      )
      expect(scrollKey('/productos?vista=negativo')).not.toBe(
        scrollKey('/productos?vista=sin-cajon'),
      )
    })
  })

  describe('Escáner links carry the way back', () => {
    const back = listReturn('/productos?vista=sin-cajon', stock(), '')
    it('opens the product to file or count it, back to this row', () => {
      const href = scannerItemUrl('IPN 1', {
        back,
        warehouse: W,
        action: 'asignar',
      })
      const url = new URL(href, 'https://x.invalid')
      expect(url.pathname).toBe('/scan/item/IPN%201')
      expect(url.searchParams.get('warehouse')).toBe(W)
      expect(url.searchParams.get('accion')).toBe('asignar')
      // The receiver reads it with the shared contract.
      expect(readReturn2(url.search)).toEqual({
        to: `/crm/productos?vista=sin-cajon&fila=${encodeURIComponent(`IPN 1|${W}`).replace(/%20/g, '+')}`,
        label: 'Productos',
        legacy: false,
      })
    })
    it('opens the mover with product, cajón and store', () => {
      const url = new URL(
        scannerMoveUrl({ item: 'IPN 1', from: 'CAJ-1', warehouse: W }, back),
        'https://x.invalid',
      )
      expect(url.pathname).toBe('/scan/bins/move')
      expect(url.searchParams.get('item')).toBe('IPN 1')
      expect(url.searchParams.get('from')).toBe('CAJ-1')
      expect(url.searchParams.get('warehouse')).toBe(W)
      expect(readReturn2(url.search)?.to).toBe(back.to)
    })
    it('opens the review on the row with the difference', () => {
      const url = new URL(
        conteoReviewUrl({ task: 'CC-1', warehouse: W, row: 'r1' }, back),
        'https://x.invalid',
      )
      expect(url.pathname).toBe('/scan/conteo/revision/CC-1')
      expect(url.searchParams.get('row')).toBe('r1')
      expect(url.searchParams.get('wh')).toBe(W)
      expect(reconciliationUrl('MAT-RECO-1')).toBe(
        '/crm/inventario/ajustes/MAT-RECO-1',
      )
    })
    it('says what came back from Escáner', () => {
      expect(escanerDone('Taller Item Ubicacion:TIU-9')).toMatchObject({
        doctype: 'Taller Item Ubicacion',
        name: 'TIU-9',
        text: 'Bin assigned (TIU-9).',
      })
      expect(escanerDone('Item:IPN 1').text).toBe('Product IPN 1 updated.')
      expect(escanerDone('Scan Task:SCT-1').text).toBe('Task SCT-1 done.')
      expect(escanerDone('Purchase Receipt:MAT-PRE-1').text).toBe(
        'Receipt MAT-PRE-1 saved.',
      )
      expect(escanerDone('Serial No:SN-1').text).toBe('Serial No SN-1 saved.')
      expect(escanerDone('sin-dos-puntos')).toBeNull()
      expect(escanerDone(undefined)).toBeNull()
    })
  })

  describe('row actions', () => {
    const back = { to: '/crm/productos?vista=sin-cajon', label: 'Productos' }
    const keys = (row, caps = { scanner: true }) =>
      rowActions(row, { back, caps }).map((a) => a.key)
    it('a product without a bin: count, assign a bin, count now', () => {
      expect(keys(stock())).toEqual(['count', 'assign', 'count-now'])
      expect(keys(stock(), { scanner: false })).toEqual(['count'])
      const assign = rowActions(stock(), { back, caps: { scanner: true } })[1]
      expect(
        readReturn2(new URL(assign.href, 'https://x.invalid').search)?.to,
      ).toBe(back.to)
    })
    it('a filed product moves from its first bin; a non-manager asks', () => {
      const filed = stock({
        cajones: [{ ubicacion: 'CAJ-1', label: 'A-1' }],
        can_request_count: false,
      })
      expect(keys(filed)).toEqual(['ask', 'move', 'count-now'])
      const move = rowActions(filed, { back, caps: { scanner: true } })[1]
      expect(
        new URL(move.href, 'https://x.invalid').searchParams.get('from'),
      ).toBe('CAJ-1')
    })
    it('a difference opens its review, or says who reviews it', () => {
      const conteo = {
        kind: 'conteo',
        key: 'conteo|r1',
        name: 'IPN 1',
        warehouse: W,
        warehouse_label: 'Escuinapa',
        task: 'CC-1',
        row: 'r1',
        can_review: true,
      }
      expect(
        rowActions(conteo, { back, caps: { scanner: true } })[0].href,
      ).toMatch(/^\/scan\/conteo\/revision\/CC-1\?/)
      const refused = rowActions(
        { ...conteo, can_review: false },
        { back, caps: { scanner: true } },
      )[0]
      expect(refused.disabled).toBe(true)
      expect(refused.reason).toContain('Escuinapa')
    })
    it('open counts can be reassigned by their manager', () => {
      const task = {
        kind: 'task',
        key: 'task|CC-1',
        task: 'CC-1',
        warehouse: W,
      }
      expect(keys({ ...task, can_manage: true })).toEqual([
        'open-task',
        'reassign',
      ])
      expect(keys({ ...task, can_manage: false })).toEqual(['open-task'])
      expect(
        rowActions({ kind: 'reconciliation', name: 'MAT-RECO-1' }, { back })[0],
      ).toMatchObject({
        key: 'ajuste',
        href: '/crm/inventario/ajustes/MAT-RECO-1',
      })
    })
  })

  describe('selection and labels', () => {
    it('groups the selection by store, one request each', () => {
      const rows = [
        stock(),
        stock({ key: `IPN 2|${W}`, name: 'IPN 2', title: 'Mica' }),
        stock({
          key: 'IPN 3|Centro',
          name: 'IPN 3',
          warehouse: 'Centro',
          warehouse_label: 'Centro',
        }),
        { kind: 'task', key: 'task|x', warehouse: W },
      ].filter(selectable)
      expect(selectionGroups(rows)).toEqual([
        {
          warehouse: W,
          label: 'Escuinapa',
          items: [
            { name: 'IPN 1', title: 'Funda' },
            { name: 'IPN 2', title: 'Mica' },
          ],
        },
        {
          warehouse: 'Centro',
          label: 'Centro',
          items: [{ name: 'IPN 3', title: 'Funda' }],
        },
      ])
    })
    it('says when and how it was last counted, and who was asked', () => {
      expect(lastCountedLabel(null, '2026-10-14')).toBe('Never counted')
      expect(
        lastCountedLabel({ date: '2026-10-02', source: 'cajon' }, '2026-10-14'),
      ).toBe('Counted 12 days ago (bin count)')
      expect(
        lastCountedLabel(
          { date: '2026-10-14', source: 'ajuste' },
          '2026-10-14',
        ),
      ).toBe('Counted today (stock adjustment)')
      expect(
        requestedLabel([
          { assigned_to_name: 'Ana', assigned_date: '2026-10-14' },
          { assigned_to_name: 'Beto', assigned_date: '2026-10-13' },
        ]),
      ).toBe(`Count asked of Ana · ${countDay('2026-10-14')} (+1)`)
      // The day reads short and in one piece, never the server's ISO date.
      expect(countDay('2026-10-14')).not.toContain('2026-10-14')
      expect(countDay('2026-10-14')).not.toContain(' ')
    })
    it('the summary chips say the share without a bin and not counted', () => {
      const chips = healthChips({
        days: 90,
        views: {
          'sin-cajon': { count: 3830, pct: 89.1 },
          'sin-contar': { count: 4032, pct: 93.8 },
          negativo: { count: 28 },
          'por-revisar': { count: 12 },
          'conteos-abiertos': { count: 4 },
        },
      })
      expect(chips.map((c) => c.view)).toEqual([
        'sin-cajon',
        'sin-contar',
        'negativo',
        'por-revisar',
        'conteos-abiertos',
      ])
      expect(chips[0].text).toMatch(/^89[.,]1 % without a bin$/)
      expect(chips[1].text).toMatch(/not counted in 90 days$/)
      expect(chips[2].text).toBe('28 negative')
    })
  })
})

// «Armar pack» with a mocked transport: the pack takes the list's codes from
// doco and asks Mercado for the message. (The photo gallery: productoFotos.)
describe('productosPack', () => {
  beforeAll(() => useStubs('productosPack'))

  const calls = []

  let answers = {}

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  let app

  let root

  function mount(component, props) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(component, props()) })
    app.config.globalProperties.__ = window.__
    app.mount(root)
  }

  beforeEach(() => {
    calls.length = 0
    window.__ = globalThis.__
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = String(url).split('/api/method/').pop()
        const args = JSON.parse(init?.body || '{}')
        calls.push([method, args])
        const answer = answers[method]
        return {
          ok: Boolean(answer),
          status: answer ? 200 : 404,
          json: async () => ({ message: answer ? answer(args) : null }),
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

  describe('Productos › Armar pack', () => {
    it('sends the list codes, in order, to Doco and shows the message', async () => {
      answers = {
        'doco.workspaces.products.catalog_codes': () => ({
          codes: ['IPN1', 'IPN2'],
          total: 300,
          cap: 240,
        }),
        'doco.docoutils.exports.api.share_message': (args) => ({
          text: `Pack ${JSON.parse(args.item_codes).join(',')}`,
        }),
      }
      const open = ref(false)
      mount(PackDialog, () => ({
        modelValue: open.value,
        'onUpdate:modelValue': (value) => (open.value = value),
        filters: { search: 'funda', store: '', group: 'Fundas' },
        label: 'funda · Fundas',
      }))
      open.value = true
      await flush()
      expect(calls[0]).toEqual([
        'doco.workspaces.products.catalog_codes',
        { search: 'funda', store: '', group: 'Fundas' },
      ])
      expect(document.body.textContent).toContain(
        'The first 2 of 300 products of this list, in its order.',
      )
      const message = [...document.querySelectorAll('[role="radio"]')].find(
        (b) => b.textContent.includes('Message'),
      )
      message.click()
      await flush()
      const build = [...document.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === 'Build',
      )
      build.click()
      await flush()
      expect(calls.at(-1)).toEqual([
        'doco.docoutils.exports.api.share_message',
        { item_codes: '["IPN1","IPN2"]', filter_label: 'funda · Fundas' },
      ])
      expect(document.querySelector('textarea').value).toBe('Pack IPN1,IPN2')
    })
  })

  describe('Productos › etiquetas', () => {
    const LABELS = 'doco.docoutils.exports.labels_api.render_label_batch'
    const drawnRows = () =>
      JSON.parse(calls.filter(([m]) => m === LABELS).at(-1)?.[1].rows || '[]')
    const printButton = () =>
      [...document.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === 'Print',
      )
    // The hidden frame the browser prints from (useEtiquetas printHtml).
    const printFrame = () =>
      document.querySelector('iframe[data-etq-print-frame]')
    beforeEach(() => {
      answers = {
        'doco.docoutils.exports.labels_api.resolve_label_items': () => ({
          items: {
            IPN1: {
              item_code: 'IPN1',
              item_name: 'Cel',
              barcode: '75',
              price: 10,
            },
          },
        }),
        [LABELS]: (args) => ({
          html: `<p>${JSON.parse(args.rows)
            .map((r) => `${r.serial_no || r.item_code}×${r.qty}`)
            .join(' ')}</p>`,
        }),
      }
    })

    it('prints one label per chosen serial number, with the product data', async () => {
      const open = ref(false)
      mount(LabelDialog, () => ({
        modelValue: open.value,
        'onUpdate:modelValue': (value) => (open.value = value),
        item: 'IPN1',
        hasSerial: true,
        onHand: [{ serial: 'SN-1' }, { serial: 'SN-2' }],
      }))
      open.value = true
      await flush()
      const boxes = document.querySelectorAll('input[type="checkbox"]')
      expect(boxes).toHaveLength(2)
      boxes[1].click()
      await vi.waitFor(() => expect(drawnRows()).toHaveLength(1))
      expect(drawnRows()).toEqual([
        {
          item_code: 'IPN1',
          item_name: 'Cel',
          barcode: '75',
          price: 10,
          serial_no: 'SN-1',
          qty: 1,
        },
      ])
      printButton().click()
      expect(printFrame().srcdoc).toContain('<p>SN-1×1</p>')
    })

    it('draws the labels while it is open, so «Print» prints them at the tap', async () => {
      const open = ref(false)
      mount(LabelDialog, () => ({
        modelValue: open.value,
        'onUpdate:modelValue': (value) => (open.value = value),
        item: 'IPN1',
      }))
      open.value = true
      await vi.waitFor(() => expect(drawnRows()).toHaveLength(1))
      const copies = document.querySelector('input[type="number"]')
      copies.value = '3'
      copies.dispatchEvent(new Event('input'))
      await vi.waitFor(() => expect(drawnRows()[0].qty).toBe(3))
      await flush()
      const asked = calls.length
      printButton().click()
      // No call at the tap: the frame already holds the three labels.
      expect(printFrame().srcdoc).toContain('<p>IPN1×3</p>')
      expect(calls).toHaveLength(asked)
      expect(calls.filter(([m]) => m === LABELS).at(-1)[1].auto_print).toBe(
        undefined,
      )
      // The product's data is read once per opening.
      expect(
        calls.filter(([m]) => m.endsWith('resolve_label_items')),
      ).toHaveLength(1)
    })
  })
})

// Productos page walk on the Inventario queues with a mocked doco transport:
// view switching keeps the URL, j/k/x select from the keyboard, the selection
// lives in the URL, «Pedir conteo a…» sends one request per store, Escáner
// links come back to the focused row, and a `done` from Escáner is said and
// re-counted.
describe('productosPage', () => {
  beforeAll(() => useStubs('productosPage'))

  const W = 'Tienda Centro - GD'

  const calls = []

  const row = (n, extra = {}) => ({
    kind: 'stock',
    key: `IPN${n}|${W}`,
    name: `IPN${n}`,
    title: `Funda ${n}`,
    item_group: 'Fundas',
    uom: 'Pza',
    warehouse: W,
    warehouse_label: 'Centro',
    actual_qty: n,
    stock_value: n * 100,
    reserved_qty: 0,
    ordered_qty: 0,
    cajones: [],
    requested: [],
    last_counted: null,
    can_request_count: true,
    ...extra,
  })

  const answers = {
    bootstrap: () => ({
      enabled: true,
      user: 'ana@x.test',
      today: '2026-10-14',
      stores: [
        { value: W, label: 'Centro' },
        { value: 'Otra - GD', label: 'Otra' },
      ],
      capabilities: { read: true, scanner: true, count: true },
      inventory: {
        views: {
          'sin-cajon': true,
          'sin-contar': true,
          negativo: true,
          'por-revisar': true,
          'conteos-abiertos': false,
        },
        reasons: {},
        days: [30, 60, 90, 180, 365],
        default_days: 90,
        conteo_manager: true,
        stock_adjust: false,
        scanner_user: true,
      },
    }),
    queue: (args) => ({
      ...(args.view === 'todos'
        ? {
            rows: [
              {
                name: 'IPN1',
                title: 'Funda roja',
                item_group: 'Fundas',
                uom: 'Pza',
                image: '/files/funda.png',
                stock_item: true,
                stock: { qty: 4, projected: 4, stores: 1 },
                price: {
                  rate: 120,
                  currency: 'MXN',
                  price_list: 'Standard Selling',
                },
              },
              {
                name: 'REC130',
                title: 'Recarga 130',
                item_group: 'Recargas',
                uom: 'Nos',
                image: null,
                stock_item: false,
                stock: { qty: 0, projected: 0, stores: 0 },
                price: null,
              },
            ],
            total: 2,
            has_more: false,
            view: 'todos',
          }
        : {}),
      ...(args.view === 'todos'
        ? {}
        : {
            rows:
              args.view === 'negativo'
                ? [
                    row(9, {
                      actual_qty: -2,
                      cajones: [{ ubicacion: 'CAJ-1', label: 'A-1' }],
                    }),
                  ]
                : [row(1), row(2), row(3)],
            has_more: false,
            view: args.view,
          }),
    }),
    counts: () => ({
      'sin-cajon': { count: 3830, more: false },
      negativo: { count: 28, more: false },
    }),
    health: () => ({
      readable: true,
      days: 90,
      stocked: 4299,
      views: {
        'sin-cajon': { count: 3830, pct: 89.1, more: false },
        'sin-contar': { count: 4032, pct: 93.8, more: false },
        negativo: { count: 28, more: false },
      },
      trend: [{ week: 0, start: '2026-10-08', counted: 4, cajones: 2 }],
      week: { counted: 4, cajones: 2 },
    }),
    catalog_facets: () => ({
      total: 2,
      groups: [
        { value: 'Fundas', count: 3559 },
        { value: 'Recargas', count: 709 },
      ],
      photo: { con: 1, sin: 1 },
      stock: { con: 1, sin: 0 },
    }),
    inventory_filters: () => ({
      groups: [{ value: 'Fundas', count: 2815 }],
      brands: [],
    }),
    count_options: (args) => ({
      mode: 'assign',
      warehouse: args.warehouse,
      items: args.items,
      workers: [{ user: 'teresa@x.test', full_name: 'Teresa', conflicts: [] }],
      excluded: [],
      today: '2026-10-14',
      max_date: '2026-11-13',
    }),
    request_counts: (args) => ({
      tasks: ['CC-1'],
      done: args.items,
      skipped: [],
      warehouse: args.warehouse,
      assigned_to: args.assignee,
      assigned_to_name: 'Teresa',
      date: '2026-10-14',
    }),
  }

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const called = (name) => calls.filter(([method]) => method === name)

  const last = (name) => called(name).at(-1)?.[1]

  let app

  let root

  async function mountAt(path) {
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/productos', name: 'Productos', component: Productos },
        {
          path: '/productos/:item',
          name: 'Producto',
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

  const press = (key, extra = {}) =>
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, ...extra }),
    )

  // A test's own answers over `answers`: a value, a promise, or
  // `{ refused: { status, data } }` as Doco refuses.
  const replies = {}

  beforeEach(() => {
    calls.length = 0
    for (const key of Object.keys(replies)) delete replies[key]
    productosBoot.value = null
    sessionStorage.clear()
    window.__ = globalThis.__
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = String(url).split('.').pop()
        const args = JSON.parse(init?.body || '{}')
        calls.push([method, args])
        const answer = replies[method] || answers[method]
        const reply = answer ? await answer(args) : null
        if (reply?.refused)
          return {
            ok: false,
            status: reply.refused.status,
            json: async () => reply.refused.data,
            text: async () => JSON.stringify(reply.refused.data),
          }
        return {
          ok: Boolean(answer),
          status: answer ? 200 : 404,
          json: async () => ({ message: reply }),
        }
      }),
    )
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    vi.unstubAllGlobals()
    toast.success.mockClear()
  })

  describe('Productos › Inventario', () => {
    it('opens a queue from the URL with its counts, summary and filters', async () => {
      await mountAt(
        `/productos?vista=sin-cajon&tienda=${encodeURIComponent(W)}`,
      )
      expect(last('queue')).toMatchObject({
        view: 'sin-cajon',
        store: W,
        days: 90,
        group: '',
        brand: '',
      })
      expect(last('health')).toMatchObject({ store: W, fresh: 0 })
      const text = root.textContent
      const queue = root.querySelector('aside [aria-current="page"]')
      expect(queue.textContent).toContain('No bin')
      expect(queue.querySelector('[data-entry-count]').textContent).toBe(
        '3,830',
      )
      expect(text).toMatch(/89[.,]1 % without a bin/)
      expect(text).toContain('4,299 products with stock')
      expect(text).toContain('Funda 1')
      expect(text).toContain('Never counted')
      // A view this worker cannot use is not offered.
      expect(text).not.toContain('Open counts')
      expect(pageShortcuts.value.extra.map((s) => s.id)).toContain(
        'select.toggle',
      )
    })

    it('names the queue with no sentence under it, and its doors carry no tooltip', async () => {
      await mountAt(
        `/productos?vista=sin-cajon&tienda=${encodeURIComponent(W)}`,
      )
      expect(root.querySelector('h1').textContent).toContain('No bin')
      expect(root.textContent).not.toContain('biggest value first')
      const doors = root.querySelectorAll(
        '[data-productos-precios], [data-productos-etiquetas], [data-productos-altas], [data-productos-claves-sat], [data-productos-importar]',
      )
      expect(doors.length).toBeGreaterThan(0)
      for (const door of doors) expect(door.hasAttribute('title')).toBe(false)
    })

    it('«Arrived without photo» is the owner’s switch and the run, no sentences', async () => {
      const boot = answers.bootstrap
      answers.bootstrap = () => ({
        ...boot(),
        capabilities: {
          read: true,
          scanner: true,
          count: true,
          photo: true,
          create_item: true,
        },
        arrival_photos: { can_configure: true, enabled: false, days: 30 },
      })
      try {
        await mountAt(`/productos?vista=llegaron-sin-foto`)
        const block = root.querySelector('[data-productos-llegada]')
        expect(block.querySelector('[data-productos-llegada-switch]')).not.toBe(
          null,
        )
        expect(block.textContent).toContain(
          'Ask for the photos of what arrives',
        )
        expect(block.textContent).toContain('Take photos (3)')
        expect(block.textContent).not.toContain('still has no photo')
        expect(block.textContent).not.toContain('nobody is asked')
        // The run is the screen's one filled action: «New product» steps back.
        const run = block.querySelector('[data-productos-tomar-fotos]')
        const create = [...root.querySelectorAll('button')].find(
          (b) => b.textContent.trim() === 'New product',
        )
        expect(run.className).toMatch(/bg-surface-gray-10/)
        expect(create.className).not.toMatch(/bg-surface-gray-10/)
      } finally {
        answers.bootstrap = boot
      }
    })

    it('switches views through the URL and resets the selection', async () => {
      const router = await mountAt(
        `/productos?vista=sin-cajon&tienda=${encodeURIComponent(W)}&sel=IPN1`,
      )
      expect(root.textContent).toContain('1 selected')
      const negative = [...root.querySelectorAll('aside button')].find((b) =>
        b.textContent.includes('Negative stock'),
      )
      negative.click()
      await flush()
      expect(router.currentRoute.value.query).toEqual({
        vista: 'negativo',
        tienda: W,
      })
      expect(last('queue').view).toBe('negativo')
      expect(root.textContent).not.toContain('selected')
      const move = [...root.querySelectorAll('a')].find(
        (a) => a.textContent === 'Move',
      )
      const url = new URL(move.getAttribute('href'), 'https://x.invalid')
      expect(url.pathname).toBe('/scan/bins/move')
      expect(url.searchParams.get('from')).toBe('CAJ-1')
      // Escáner comes back to this queue, on this row.
      const back = new URL(readReturn(url.search).to, 'https://x.invalid')
      expect(back.pathname).toBe('/crm/productos')
      expect(back.searchParams.get('vista')).toBe('negativo')
      expect(back.searchParams.get('fila')).toBe('IPN9')
    })

    it('j/k move, x and shift+x select, the URL keeps the selection', async () => {
      const router = await mountAt(
        `/productos?vista=sin-cajon&tienda=${encodeURIComponent(W)}`,
      )
      press('j')
      await flush()
      expect(root.querySelector('[aria-current="true"]')?.dataset.key).toBe(
        `IPN1|${W}`,
      )
      press('x')
      press('j')
      press('j')
      press('X', { shiftKey: true })
      await flush()
      expect(router.currentRoute.value.query.sel).toBe('IPN1~IPN2~IPN3')
      expect(root.textContent).toContain('3 selected')
      press('k')
      press('x')
      await flush()
      expect(router.currentRoute.value.query.sel).toBe('IPN1~IPN3')
      press('Escape')
      await flush()
      expect(router.currentRoute.value.query.sel).toBeUndefined()
    })

    // «Who counts» is frappe-ui's select: open it and pick the counter.
    async function pickTeresa() {
      const label = [...document.querySelectorAll('label')].find(
        (l) => l.textContent.trim() === 'Who counts',
      )
      const trigger = document.getElementById(label.getAttribute('for'))
      trigger.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          button: 0,
          pointerType: 'mouse',
        }),
      )
      trigger.click()
      await flush()
      const option = [...document.querySelectorAll('[role="option"]')].find(
        (o) => o.textContent.includes('Teresa'),
      )
      option.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse' }),
      )
      option.click()
      await flush()
    }
    async function askSelected() {
      ;[...root.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Ask for a count of…')
        .click()
      await flush()
      await pickTeresa()
      ;[...document.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Ask for the count')
        .click()
      await nextTick()
    }
    const rowOf = (item) =>
      root.querySelector(`[data-key="${item}|${W}"]`)?.textContent || ''
    const openDialog = () =>
      document.querySelector('[role="dialog"][data-state="open"]')

    it('«Pedir conteo a…» closes at the tap with «Asked of …» and clears the selection; the answer says it on each row, and only the counts are read again', async () => {
      let answer
      replies.request_counts = (args) =>
        new Promise((resolve) => {
          answer = () =>
            resolve({
              tasks: ['CC-1'],
              done: args.items,
              skipped: [],
              warehouse: args.warehouse,
              assigned_to: args.assignee,
              assigned_to_name: 'Teresa',
              date: '2026-10-14',
              requested: Object.fromEntries(
                args.items.map((item) => [
                  item,
                  [
                    {
                      task: 'CC-1',
                      assigned_to: args.assignee,
                      assigned_to_name: 'Teresa',
                      assigned_date: '2026-10-14',
                    },
                  ],
                ]),
              ),
            })
        })
      const router = await mountAt(
        `/productos?vista=sin-cajon&tienda=${encodeURIComponent(W)}&sel=IPN1~IPN2`,
      )
      ;[...root.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Ask for a count of…')
        .click()
      await flush()
      expect(last('count_options')).toEqual({
        warehouse: W,
        items: ['IPN1', 'IPN2'],
      })
      expect(called('count_options')).toHaveLength(1)
      await pickTeresa()
      const before = {
        queue: called('queue').length,
        counts: called('counts').length,
      }
      ;[...document.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Ask for the count')
        .click()
      await nextTick()
      // At the tap: the dialog leaves, the notice names Teresa, the selection is clear.
      expect(openDialog()).toBeNull()
      expect(root.textContent).toContain('Asked of Teresa.')
      await flush()
      expect(router.currentRoute.value.query.sel).toBeUndefined()
      expect(last('request_counts')).toMatchObject({
        warehouse: W,
        items: ['IPN1', 'IPN2'],
        assignee: 'teresa@x.test',
        date: '',
      })
      // Closed before the answer, «Asked of Teresa.» does not come back.
      ;[...root.querySelectorAll('[role="status"] button')]
        .find((b) => b.textContent.trim() === 'Close')
        .click()
      await nextTick()
      answer()
      await flush()
      expect(root.textContent).not.toContain('Asked of Teresa.')
      const asked = `Count asked of Teresa · ${countDay('2026-10-14')}`
      expect(rowOf('IPN1')).toContain(asked)
      expect(rowOf('IPN2')).toContain(asked)
      expect(rowOf('IPN3')).not.toContain('Count asked of')
      // No list read; the counts once, after the run.
      expect(called('queue')).toHaveLength(before.queue)
      expect(called('counts')).toHaveLength(before.counts + 1)
      expect(last('counts').fresh).toBe(0)
    })

    it('a refused «Pedir conteo a…» brings the selection back and opens the dialog again with the person and the reason', async () => {
      replies.request_counts = async () => ({
        refused: {
          status: 417,
          data: {
            exc_type: 'ValidationError',
            _server_messages: JSON.stringify([
              JSON.stringify({
                message:
                  'Ninguno de esos artículos se puede contar: ya no existen o no los puedes ver.',
              }),
            ]),
          },
        },
      })
      const router = await mountAt(
        `/productos?vista=sin-cajon&tienda=${encodeURIComponent(W)}&sel=IPN1~IPN2`,
      )
      await askSelected()
      expect(root.textContent).toContain('Asked of Teresa.')
      await flush()
      await vi.waitFor(() => expect(openDialog()).not.toBeNull())
      expect(openDialog().textContent).toContain(
        'Ninguno de esos artículos se puede contar',
      )
      expect(openDialog().textContent).toContain('Teresa')
      expect(router.currentRoute.value.query.sel).toBe('IPN1~IPN2')
      expect(root.textContent).not.toContain('Asked of Teresa.')
      expect(called('count_options')).toHaveLength(1)
    })

    it('a «Pedir conteo a…» refused while the dialog is open on other products says why in a toast and puts its products back in the selection', async () => {
      toast.error.mockClear()
      let refuse
      replies.request_counts = () =>
        new Promise((resolve) => {
          refuse = () =>
            resolve({
              refused: {
                status: 417,
                data: {
                  exc_type: 'ValidationError',
                  _server_messages: JSON.stringify([
                    JSON.stringify({ message: 'Teresa ya no cuenta aquí.' }),
                  ]),
                },
              },
            })
        })
      const router = await mountAt(
        `/productos?vista=sin-cajon&tienda=${encodeURIComponent(W)}&sel=IPN1~IPN2`,
      )
      await askSelected()
      await flush()
      expect(router.currentRoute.value.query.sel).toBeUndefined()
      // The next product, and its own dialog.
      press('j')
      press('j')
      press('j')
      press('x')
      await flush()
      expect(router.currentRoute.value.query.sel).toBe('IPN3')
      ;[...root.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Ask for a count of…')
        .click()
      await flush()
      expect(last('count_options').items).toEqual(['IPN3'])
      refuse()
      await flush()
      expect(toast.error).toHaveBeenCalledWith('Count not asked', {
        description: 'Teresa ya no cuenta aquí.',
      })
      // The open dialog keeps its own product and says nothing of the other.
      expect(openDialog()).not.toBeNull()
      expect(openDialog().textContent).not.toContain('Teresa ya no cuenta')
      expect(router.currentRoute.value.query.sel.split('~').sort()).toEqual([
        'IPN1',
        'IPN2',
        'IPN3',
      ])
      expect(root.textContent).not.toContain('Asked of Teresa.')
    })

    // Doco's answer when the products named in `skip` could not be asked.
    const skipping =
      (skip, reason = 'contó la última diferencia') =>
      async (args) => {
        const done = args.items.filter((item) => !skip.includes(item))
        return {
          tasks: done.length ? ['CC-1'] : [],
          done,
          skipped: args.items
            .filter((item) => skip.includes(item))
            .map((item) => ({ item, reason })),
          warehouse: args.warehouse,
          assigned_to: args.assignee,
          assigned_to_name: 'Teresa',
          date: '2026-10-14',
          requested: Object.fromEntries(
            done.map((item) => [
              item,
              [
                {
                  task: 'CC-1',
                  assigned_to: args.assignee,
                  assigned_to_name: 'Teresa',
                  assigned_date: '2026-10-14',
                },
              ],
            ]),
          ),
        }
      }

    it('a «Pedir conteo a…» Doco answers without asking any product is a refusal: no «Asked of», the dialog back with each product and its reason, the selection back', async () => {
      replies.request_counts = skipping(['IPN1', 'IPN2'])
      const router = await mountAt(
        `/productos?vista=sin-cajon&tienda=${encodeURIComponent(W)}&sel=IPN1~IPN2`,
      )
      await askSelected()
      expect(root.textContent).toContain('Asked of Teresa.')
      await flush()
      await vi.waitFor(() => expect(openDialog()).not.toBeNull())
      const reason = openDialog().querySelector('[role="alert"]').textContent
      expect(reason).toContain('Funda 1: contó la última diferencia')
      expect(reason).toContain('Funda 2: contó la última diferencia')
      expect(root.textContent).not.toContain('Asked of Teresa.')
      expect(rowOf('IPN1')).not.toContain('Count asked of')
      expect(router.currentRoute.value.query.sel).toBe('IPN1~IPN2')
    })

    it('a product the answer could not ask goes back into the selection it left, never into one it was not in', async () => {
      replies.request_counts = skipping(['IPN2', 'IPN3'])
      const router = await mountAt(
        `/productos?vista=sin-cajon&tienda=${encodeURIComponent(W)}&sel=IPN1~IPN2`,
      )
      await askSelected()
      await flush()
      expect(openDialog()).toBeNull()
      expect(router.currentRoute.value.query.sel).toBe('IPN2')
      expect(root.textContent).toContain(
        'Asked of Teresa. Funda 2: contó la última diferencia',
      )
      expect(rowOf('IPN1')).toContain('Count asked of Teresa')
      expect(rowOf('IPN2')).not.toContain('Count asked of')
      // A row's own «Ask for a count of…» was never in the selection.
      ;[...root.querySelectorAll(`[data-key="IPN3|${W}"] button`)]
        .find((b) => b.textContent.trim() === 'Ask for a count of…')
        .click()
      await flush()
      await pickTeresa()
      ;[...document.querySelectorAll('[role="dialog"] button')]
        .find((b) => b.textContent.trim() === 'Ask for the count')
        .click()
      await flush()
      await vi.waitFor(() => expect(openDialog()).not.toBeNull())
      expect(openDialog().textContent).toContain(
        'Funda 3: contó la última diferencia',
      )
      expect(router.currentRoute.value.query.sel).toBe('IPN2')
    })

    describe('the count dialog that waits for Doco (Piezas en el taller)', () => {
      const sent = []
      async function askWaiting() {
        sent.length = 0
        const open = ref(false)
        root = document.createElement('div')
        document.body.appendChild(root)
        app = createApp({
          render: () =>
            h(CountDialog, {
              modelValue: open.value,
              'onUpdate:modelValue': (value) => (open.value = value),
              groups: [
                {
                  warehouse: W,
                  label: 'Centro',
                  items: [
                    { name: 'IPN1', title: 'Funda 1' },
                    { name: 'IPN2', title: 'Funda 2' },
                  ],
                },
              ],
              store: W,
              onSent: (result) => sent.push(result),
            }),
        })
        app.config.globalProperties.__ = window.__
        app.mount(root)
        open.value = true
        await flush()
        await pickTeresa()
        ;[...document.querySelectorAll('[role="dialog"] button')]
          .find((b) => b.textContent.trim() === 'Ask for the count')
          .click()
        await flush()
        return openDialog()
      }

      it('says each product it could not ask by its name and the reason', async () => {
        replies.request_counts = skipping(['IPN2'])
        const dialog = await askWaiting()
        const said = dialog.querySelector('[role="status"]').textContent
        expect(said).toContain('Asked of Teresa.')
        expect(said).toContain('Funda 2: contó la última diferencia')
        expect(dialog.textContent).not.toContain('{0}')
        expect(sent).toHaveLength(1)
      })

      it('an answer that asked nothing stays in the dialog as its reason, never in green', async () => {
        replies.request_counts = skipping(['IPN1', 'IPN2'])
        const dialog = await askWaiting()
        expect(dialog.querySelector('[role="status"]')).toBeNull()
        expect(dialog.querySelector('[role="alert"]').textContent).toContain(
          'Funda 1: contó la última diferencia',
        )
        expect(dialog.textContent).not.toContain('Asked of Teresa.')
        expect(sent).toHaveLength(0)
      })
    })

    it('a return from Escáner says what changed and re-counts', async () => {
      const router = await mountAt(
        `/productos?vista=sin-cajon&tienda=${encodeURIComponent(W)}&fila=IPN2&done=${encodeURIComponent('Taller Item Ubicacion:TIU-9')}`,
      )
      expect(toast.success).toHaveBeenCalledWith('Bin assigned (TIU-9).')
      expect(router.currentRoute.value.query.done).toBeUndefined()
      expect(last('counts').fresh).toBe(1)
      expect(last('health').fresh).toBe(1)
      expect(root.querySelector('[aria-current="true"]')?.dataset.key).toBe(
        `IPN2|${W}`,
      )
    })

    it('an updated product from the mover is said, and done never stays', async () => {
      const router = await mountAt(
        `/productos?vista=sin-cajon&tienda=${encodeURIComponent(W)}&done=${encodeURIComponent('Item:IPN3')}`,
      )
      expect(toast.success).toHaveBeenCalledWith('Product IPN3 updated.')
      expect(router.currentRoute.value.query).toEqual({
        vista: 'sin-cajon',
        tienda: W,
      })
      expect(last('counts').fresh).toBe(1)
    })

    it('a quiet refresh racing the first load keeps the returned row focused', async () => {
      const { hoyLive } = await import('@/composables/useHoy')
      const hub = hoyLive(null)
      const original = answers.queue
      let release
      const gate = new Promise((resolve) => (release = resolve))
      // The first page answers late; the live hub resyncs meanwhile.
      answers.queue = (args) => original(args)
      const fetch = globalThis.fetch
      let first = true
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url, init) => {
          if (first && String(url).endsWith('.queue')) {
            first = false
            await gate
          }
          return fetch(url, init)
        }),
      )
      const pending = mountAt(
        `/productos?vista=sin-cajon&tienda=${encodeURIComponent(W)}&fila=IPN3`,
      )
      await new Promise((resolve) => setTimeout(resolve, 0))
      hub.resync(false)
      await new Promise((resolve) => setTimeout(resolve, 300))
      release()
      await pending
      await flush()
      expect(root.querySelector('[aria-current="true"]')?.dataset.key).toBe(
        `IPN3|${W}`,
      )
      answers.queue = original
    })
  })

  describe('Productos › catálogo', () => {
    it('shows each product with photo or initials, stock in words and price', async () => {
      localStorage.clear()
      await mountAt('/productos')
      const text = root.textContent
      expect(text).toContain('2 of 2 products')
      expect(text).toContain('4 in stock')
      expect(text).toContain('Service, no stock')
      expect(text).toContain('No price')
      expect(root.querySelector('img[src="/files/funda.png"]')).toBeTruthy()
      expect(text).toContain('R1') // Recarga 130's tile
      expect(last('catalog_facets')).toMatchObject({
        group: '',
        stock: '',
        photo: '',
      })
      expect(text).toContain('Fundas')
      expect(text).toContain('3,559')
    })

    it('«Claves SAT» sits beside Precios where the fiscal app is installed', async () => {
      window.installed_apps = [
        'frappe',
        'erpnext',
        'crm',
        'erpnext_mexico_compliance',
      ]
      try {
        await mountAt('/productos')
        const door = root.querySelector('[data-productos-claves-sat]')
        expect(door?.getAttribute('href')).toContain('/productos/claves-sat')
        expect(door.textContent).toContain('SAT keys')
      } finally {
        delete window.installed_apps
      }
    })

    it('a worker with no shop is told so once, not «Sold out» / «No price» per row', async () => {
      localStorage.clear()
      const { bootstrap, queue } = answers
      answers.bootstrap = () => ({ ...bootstrap(), unassigned: true })
      answers.queue = (args) => {
        const page = queue(args)
        return {
          ...page,
          rows: page.rows.map((r) =>
            r.name === 'IPN1'
              ? {
                  ...r,
                  stock: { qty: 0, projected: 0, stores: 0 },
                  price: null,
                }
              : r,
          ),
        }
      }
      try {
        await mountAt('/productos')
        expect(root.querySelector('[data-productos-sin-tienda]')).toBeTruthy()
        const rows = [...root.querySelectorAll('li[data-key]')].map(
          (li) => li.textContent,
        )
        const funda = rows.find((t) => t.includes('Funda roja'))
        expect(funda).toBeTruthy()
        expect(funda).not.toContain('Sold out')
        expect(funda).not.toContain('No price')
        // A service is still a service.
        expect(rows.join(' ')).toContain('Service, no stock')
      } finally {
        Object.assign(answers, { bootstrap, queue })
      }
    })

    it('filters through the URL, as chips, and remembers Tarjetas', async () => {
      localStorage.clear()
      const router = await mountAt('/productos')
      const group = [...root.querySelectorAll('aside button')].find((b) =>
        b.textContent.includes('Recargas'),
      )
      group.click()
      await flush()
      expect(router.currentRoute.value.query).toEqual({ grupo: 'Recargas' })
      expect(last('queue')).toMatchObject({ view: 'todos', group: 'Recargas' })
      expect(last('catalog_facets')).toMatchObject({ group: 'Recargas' })
      const chip = root.querySelector('[aria-label="Remove filter Recargas"]')
      chip.click()
      await flush()
      expect(router.currentRoute.value.query).toEqual({})
      const cards = root.querySelector('button[aria-pressed][title="Cards"]')
      cards.click()
      await flush()
      expect(localStorage.getItem('muelle:productos:layout:ana@x.test')).toBe(
        'tarjetas',
      )
      expect(root.querySelector('ul.grid')).toBeTruthy()
    })

    it('on a phone: the search pill opens the lists, the filters and the view', async () => {
      localStorage.clear()
      const width = window.innerWidth
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        writable: true,
        value: 400,
      })
      window.dispatchEvent(new Event('resize'))
      try {
        const router = await mountAt('/productos')
        // Only the search pill sits above the list (ui/SearchPanel).
        const input = root.querySelector('input[data-list-search]')
        expect(input).toBeTruthy()
        expect(root.querySelector('[data-productos-scroller] h1')).toBeTruthy()
        // No list select, no list/cards toggle in the page on a phone.
        expect(root.querySelector('select[aria-label="List"]')).toBeNull()
        expect(
          root.querySelector('button[aria-pressed][title="Cards"]'),
        ).toBeNull()
        expect(root.querySelector('[data-testid="search-panel"]')).toBeNull()
        input.dispatchEvent(new Event('focus'))
        await flush()
        const panel = root.querySelector('[data-testid="search-panel"]')
        expect(panel).toBeTruthy()
        // A list is a chip.
        panel.querySelector('[data-chip="sin-precio"]').click()
        await flush()
        expect(router.currentRoute.value.query).toMatchObject({
          vista: 'sin-precio',
        })
        root.querySelector('[data-chip="todos"]').click()
        await flush()
        // The store, the view and the catálogo filters sit in the panel too.
        const filters = root.querySelector('[data-productos-filters]')
        expect(filters).toBeTruthy()
        const button = (text) =>
          [...filters.querySelectorAll('button')].find((b) =>
            b.textContent.includes(text),
          )
        button('With stock').click()
        await flush()
        expect(router.currentRoute.value.query).toMatchObject({
          existencias: 'con',
        })
        root.querySelector('[data-testid="productos-store-Otra - GD"]').click()
        await flush()
        expect(router.currentRoute.value.query).toMatchObject({
          existencias: 'con',
          tienda: 'Otra - GD',
        })
        root.querySelector('[data-testid="productos-layout-tarjetas"]').click()
        await flush()
        expect(localStorage.getItem('muelle:productos:layout:ana@x.test')).toBe(
          'tarjetas',
        )
        // Closed, what narrows the list shows as removable chips.
        root.querySelector('[data-testid="search-panel-done"]').click()
        await flush()
        const active = root.querySelector('[data-productos-active]')
        expect(active.querySelectorAll('button')).toHaveLength(2)
      } finally {
        Object.defineProperty(window, 'innerWidth', {
          configurable: true,
          writable: true,
          value: width,
        })
        window.dispatchEvent(new Event('resize'))
      }
    })

    it('a template says its variants, a search names itself, and opens with it', async () => {
      localStorage.clear()
      const original = answers.queue
      answers.queue = (args) =>
        args.view === 'todos'
          ? {
              rows: [
                {
                  name: 'IPN109',
                  title: 'Silicone Case',
                  item_group: 'Fundas',
                  uom: 'Pza',
                  image: null,
                  stock_item: true,
                  stock: { qty: 7, projected: 7, stores: 1 },
                  price: { rate: 99, currency: 'MXN', from: true },
                  variants: { count: 1011, matching: args.search ? 3 : null },
                },
              ],
              total: 1,
              has_more: false,
              view: 'todos',
            }
          : original(args)
      await mountAt('/productos?q=a04')
      const text = root.textContent
      expect(text).toContain('Results for “a04”')
      expect(text).toContain('3 of 1,011 variants')
      expect(text).toContain('from')
      const link = [...root.querySelectorAll('a')].find((a) =>
        a.textContent.includes('Silicone Case'),
      )
      expect(link.getAttribute('href')).toContain('vq=a04')
      answers.queue = original
    })

    it('a search shows the variants it found under their template, at a glance', async () => {
      localStorage.clear()
      const hit = (name, model, stock, rate) => ({
        name,
        title: `Mica 9H ${model}`,
        item_group: 'Micas',
        uom: 'Pza',
        stock_item: true,
        variant_of: 'IPN940',
        attributes: [{ attribute: 'Modelo', value: model }],
        stock: { qty: stock, projected: stock, stores: 1 },
        price: rate === null ? null : { rate, currency: 'MXN' },
      })
      const original = answers.queue
      answers.queue = (args) =>
        args.view === 'todos'
          ? {
              rows: [
                {
                  name: 'IPN940',
                  title: 'Mica 9H',
                  item_group: 'Micas',
                  uom: 'Pza',
                  image: null,
                  stock_item: true,
                  stock: { qty: 1928, projected: 1928, stores: 1 },
                  price: { rate: 50, currency: 'MXN', from: true },
                  variants: {
                    count: 223,
                    matching: 5,
                    hits: [
                      hit('IPN940-Y8S', 'Huawei Y8s', 14, 50),
                      hit('IPN940-Y8P', 'Huawei Y8p', 0, 55),
                      hit('IPN940-Y8A', 'Huawei Y8a', 2, null),
                    ],
                  },
                },
                {
                  name: 'IPN71',
                  title: 'Holster Case',
                  item_group: 'Fundas',
                  uom: 'Pza',
                  image: null,
                  stock_item: true,
                  stock: { qty: 282, projected: 282, stores: 1 },
                  price: { rate: 150, currency: 'MXN', from: true },
                  // The search matched the template itself: no lines, the count.
                  variants: { count: 126, matching: null },
                },
              ],
              total: 2,
              has_more: false,
              view: 'todos',
            }
          : original(args)
      try {
        await mountAt('/productos?q=y8')
        const lists = root.querySelectorAll('[data-variant-hits]')
        expect(lists).toHaveLength(1)
        const lines = [...lists[0].querySelectorAll('a')]
        // One line per variant: model, stock, price (each its own cell).
        const cells = (a) =>
          [...a.children].map((cell) => cell.textContent.trim())
        expect(cells(lines[0])).toEqual([
          'Huawei Y8s',
          '14 pzas',
          expect.stringMatching(/50/),
        ])
        expect(cells(lines[1])).toEqual([
          'Huawei Y8p',
          'Sold out',
          expect.stringMatching(/55/),
        ])
        expect(cells(lines[2])).toEqual(['Huawei Y8a', '2 pzas', 'No price'])
        expect(lines[3].textContent.trim()).toBe('See all 5 variants')
        expect(lines).toHaveLength(4)
        expect(lines[0].getAttribute('href')).toContain('/productos/IPN940-Y8S')
        const all = lines.at(-1).getAttribute('href')
        expect(all).toContain('/productos/IPN940?')
        expect(all).toContain('vq=y8')
        expect(all).toContain('accion=variantes')
        // The lines replace the template's «5 of 223 variants» chip; a
        // template without lines keeps its count.
        expect(root.textContent).not.toContain('5 of 223 variants')
        expect(root.textContent).toContain('126 variants')
        // Nothing is asked per row: the list's own answer carries them.
        expect(called('variant_list')).toHaveLength(0)
      } finally {
        answers.queue = original
      }
    })

    it('a live change refreshes the catalogue in place, without reordering', async () => {
      localStorage.clear()
      const { hoyLive } = await import('@/composables/useHoy')
      const hub = hoyLive(null)
      await mountAt('/productos')
      const original = answers.queue
      // The server now ranks Recarga first and Funda has a new price.
      answers.queue = (args) => {
        const page = original(args)
        if (args.view !== 'todos') return page
        const [funda, recarga] = page.rows
        return {
          ...page,
          rows: [recarga, { ...funda, price: { ...funda.price, rate: 150 } }],
        }
      }
      hub.resync(false)
      await vi.waitFor(
        () => {
          const text = root.textContent
          expect(text.indexOf('Funda roja')).toBeLessThan(
            text.indexOf('Recarga 130'),
          )
          expect(text).toMatch(/150/)
        },
        { timeout: 5000 },
      )
      answers.queue = original
    })
  })

  describe('Productos › Escanear', () => {
    afterEach(() => {
      settleScan(null)
      scan.wanted = false
    })

    it('the button and S open the shell scanner over the list', async () => {
      await mountAt(
        `/productos?vista=sin-cajon&tienda=${encodeURIComponent(W)}`,
      )
      const button = root.querySelector('[data-productos-scan]')
      expect(button.tagName).toBe('BUTTON')
      expect(button.getAttribute('title')).toBe('Scan (S)')
      expect(button.getAttribute('aria-keyshortcuts')).toBe('S')
      expect(button.hasAttribute('href')).toBe(false)
      button.click()
      expect(scan.open).toBe(true)
      settleScan(null)
      press('s')
      expect(scan.open).toBe(true)
      expect(pageShortcuts.value.extra.map((s) => s.id)).toContain('scan')
    })
  })
})

describe('productosVariantes', () => {
  beforeAll(() => useStubs('productosVariantes'))

  describe('Productos variants and the product page lists', () => {
    it('says how many variants a template has, and how many match a search', () => {
      expect(variantsLabel(null)).toBe('')
      expect(variantsLabel({ count: 1, matching: null })).toBe('1 variant')
      expect(variantsLabel({ count: 1011, matching: null })).toBe(
        '1,011 variants',
      )
      expect(variantsLabel({ count: 12, matching: 3 })).toBe('3 of 12 variants')
      // Every variant matching is just «N variants».
      expect(variantsLabel({ count: 3, matching: 3 })).toBe('3 variants')
    })

    it('a template’s variants open on their search, with no box explaining them', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
          ok: true,
          status: 200,
          json: async () => ({
            message: { rows: [], has_more: false, total: 0 },
          }),
        })),
      )
      const { default: VariantGrid } = await import(
        '@/components/productos/VariantGrid.vue'
      )
      const host = document.createElement('div')
      document.body.append(host)
      const app = createApp({
        render: () => h(VariantGrid, { item: 'IPN000109', count: 4 }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(host)
      await nextTick()
      try {
        const section = host.querySelector('#variantes')
        expect(section.querySelector('header').textContent).toContain(
          '4 variants',
        )
        expect(section.textContent).not.toContain('This product is a template')
        expect(section.querySelector('input[type="search"]')).not.toBeNull()
      } finally {
        app.unmount()
        host.remove()
        vi.unstubAllGlobals()
      }
    })

    it('opens a template with the search that found it', () => {
      const template = { name: 'IPN000109', variants: { count: 4 } }
      expect(productRoute(template, '/productos?q=a04', 'a04')).toEqual({
        name: 'Producto',
        params: { item: 'IPN000109' },
        query: { list: '/productos?q=a04', vq: 'a04' },
      })
      // A plain product never carries it.
      expect(productRoute({ name: 'IPN000001' }, '', 'a04').query).toEqual({})
    })

    it('shows five rows until «See all»', () => {
      const rows = Array.from({ length: 12 }, (_, n) => n)
      expect(visibleRows(rows, false)).toEqual([0, 1, 2, 3, 4])
      expect(visibleRows(rows, true)).toHaveLength(12)
      expect(visibleRows(undefined, false)).toEqual([])
    })

    it('opens purchases in Compras and every other document in Documentos', () => {
      expect(documentLink('Purchase Order', 'PO-1')).toEqual({
        to: { name: 'CompraOrden', params: { name: 'PO-1' } },
      })
      expect(documentLink('Material Request', 'MR-1')).toEqual({
        to: { name: 'CompraSolicitud', params: { name: 'MR-1' } },
      })
      expect(documentLink('Sales Invoice', 'ACC-SINV-2026/1')).toEqual({
        to: { path: '/documentos/facturas/ACC-SINV-2026%2F1' },
      })
      expect(documentLink('Stock Reconciliation', 'MAT-RECO-1').to).toEqual({
        path: '/inventario/ajustes/MAT-RECO-1',
      })
      expect(documentLink('Journal Entry', 'JV-1').to.path).not.toMatch(
        /^\/app\//,
      )
      expect(documentLink('', 'X')).toBeNull()
      expect(ledgerReportUrl('IPN 1')).toBe(
        '/app/query-report/Stock Ledger?item_code=IPN%201&from_date=2000-01-01',
      )
      expect(salesReportUrl('IPN1')).toContain('Item-wise Sales Register')
    })
  })
})

// «Tomar fotos»: each photo of the walk goes up behind the shutter as the
// product's principal; «Repetir» replaces the photo it took; the answer counts
// the products saved once every photo has its answer.
describe('shootProducts', () => {
  beforeAll(() => useStubs('shootProducts'))

  const products = [
    { key: 'A', title: 'Pantalla A23' },
    { key: 'B', title: 'Mica B' },
  ]

  const file = (name) => new File([name], `${name}.jpg`, { type: 'image/jpeg' })

  /** A camera that shoots as `script` says: [key, retake?] per shutter press. */
  function camera(script, walk) {
    return async ({ photo, run }) => {
      expect(photo).toBe(true)
      expect(run.items).toEqual(products)
      for (const [key, retake] of script)
        run.onShot(
          run.items.find((item) => item.key === key),
          file(key),
          { retake: Boolean(retake) },
        )
      return walk
    }
  }

  describe('shootProducts', () => {
    it('sends each photo as the principal and says how many were saved', async () => {
      const send = vi.fn(async (item) => ({
        image: `/files/${item}.jpg`,
        row: { file_url: `/files/${item}.jpg` },
      }))
      const onSaved = vi.fn()
      const result = await shootProducts(products, {
        open: camera([['A'], ['B']], { shot: 2, skipped: 0, left: 0 }),
        send,
        onSaved,
      })
      expect(send).toHaveBeenCalledWith('A', expect.any(File), {
        principal: true,
      })
      expect(onSaved).toHaveBeenCalledWith(products[1], {
        image: '/files/B.jpg',
        row: { file_url: '/files/B.jpg' },
      })
      expect(result).toEqual({
        shot: 2,
        skipped: 0,
        left: 0,
        saved: 2,
        failed: 0,
      })
    })

    it('a retake replaces the photo the walk took of that product', async () => {
      const send = vi.fn(async () => ({ row: { file_url: '/files/A1.jpg' } }))
      const replace = vi.fn(async () => ({
        row: { file_url: '/files/A2.jpg' },
      }))
      const result = await shootProducts(products, {
        open: camera([['A'], ['A', true]], { shot: 1, skipped: 1, left: 0 }),
        send,
        replace,
        prepare: async (picked) => picked,
      })
      expect(send).toHaveBeenCalledTimes(1)
      expect(replace).toHaveBeenCalledWith(
        'A',
        '/files/A1.jpg',
        expect.any(File),
      )
      expect(result.saved).toBe(1)
    })

    it('a refused photo is said and not counted; a retake that lands is', async () => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(new Error('sin permiso'))
        .mockResolvedValue({ row: { file_url: '/files/A.jpg' } })
      const onFailed = vi.fn()
      const result = await shootProducts(products, {
        open: camera([['A'], ['A', true]], { shot: 1, skipped: 0, left: 1 }),
        send,
        onFailed,
      })
      expect(onFailed).toHaveBeenCalledWith(products[0], expect.any(Error))
      // the first upload failed, so the retake is a fresh one, not a replace
      expect(send).toHaveBeenCalledTimes(2)
      expect(result).toMatchObject({ saved: 1, failed: 0 })
    })

    it('a walk closed before the first shot sends nothing', async () => {
      const send = vi.fn()
      const result = await shootProducts(products, {
        open: async () => null,
        send,
      })
      expect(send).not.toHaveBeenCalled()
      expect(result).toEqual({
        shot: 0,
        skipped: 0,
        left: 2,
        saved: 0,
        failed: 0,
      })
    })
  })
})

describe('piezasTaller', () => {
  beforeAll(() => useStubs('piezasTaller'))

  const ro = (over = {}) => ({
    doctype: 'Repair Order',
    name: 'RO-00745',
    kind: 'Orden de reparación',
    title: 'Oppo A79',
    who: 'Carlos Praga',
    responsible_name: 'Karla',
    qty: 1,
    days: 3,
    old: false,
    readable: true,
    pending_confirm: false,
    pending_rows: [],
    ...over,
  })

  const deal = (over = {}) => ({
    doctype: 'CRM Deal',
    name: 'CRM-DEAL-0009',
    kind: 'Trato',
    title: 'Mayoreo Mazatlán',
    who: 'Ferretería Sol',
    responsible_name: 'Luis',
    qty: 2,
    days: 10,
    old: true,
    readable: true,
    ...over,
  })

  const slot = (over = {}) => ({
    warehouse: 'Taller WIP - GD',
    warehouse_label: 'Taller WIP',
    item: 'IPN004790',
    item_name: 'Batería Oppo A79',
    on_hand: 4,
    orphan: 1,
    over: 0,
    rate: 100,
    currency: 'MXN',
    orphan_value: 100,
    orphan_days: 5,
    entered: { doctype: 'Stock Entry', name: 'MAT-STE-0001', by: 'Karla' },
    holds: [ro(), deal()],
    ...over,
  })

  describe('the words of a hold', () => {
    it('names the order, the device, the customer and since when', () => {
      expect(holdLine(ro())).toBe(
        'Para RO-00745 · Oppo A79 · Carlos Praga · desde 3 d',
      )
    })
    it('never names an order the person cannot read', () => {
      expect(holdLine(ro({ readable: false, name: undefined }))).toBe(
        'Para una orden que no ves · desde 3 d',
      )
    })
    it('says today and yesterday in words', () => {
      expect(sinceText(0)).toBe('desde hoy')
      expect(sinceText(1)).toBe('desde ayer')
      expect(sinceText(null)).toBe('')
    })
    it('says how an orphan arrived', () => {
      expect(entryLine({ name: 'MAT-STE-0001', by: 'Karla' })).toBe(
        'Entró con MAT-STE-0001 de Karla',
      )
      expect(entryLine(null)).toBe('')
    })
  })

  describe('the views', () => {
    it('counts orphans, old holds and rows to confirm', () => {
      const slots = [
        slot(),
        slot({ item: 'B', orphan: 0, holds: [ro({ pending_confirm: true })] }),
      ]
      expect(viewCounts(slots)).toEqual({
        'sin-orden': 1,
        viejas: 1,
        'por-confirmar': 1,
      })
    })
    it('«Sin orden» keeps only the orphans, «Viejas» only the old holds', () => {
      const slots = [slot(), slot({ item: 'B', orphan: 0, holds: [ro()] })]
      const sin = viewSlots(slots, 'sin-orden')
      expect(sin.map((s) => s.item)).toEqual(['IPN004790'])
      expect(sin[0].holds).toEqual([])
      const viejas = viewSlots(slots, 'viejas')
      expect(viejas.map((s) => s.item)).toEqual(['IPN004790'])
      expect(viejas[0].holds.map((h) => h.name)).toEqual(['CRM-DEAL-0009'])
      expect(viejas[0].orphan).toBe(0)
    })
    it('the search reads the piece, the order and the customer', () => {
      const slots = [
        slot(),
        slot({ item: 'B', item_name: 'Pantalla', holds: [] }),
      ]
      expect(viewSlots(slots, '', 'carlos').map((s) => s.item)).toEqual([
        'IPN004790',
      ])
      expect(viewSlots(slots, '', 'pantalla').map((s) => s.item)).toEqual(['B'])
    })
  })

  describe('the groups', () => {
    it('puts the orphans first, then the orders, the old ones first', () => {
      const groups = groupSlots([slot()], 'orden')
      expect(groups.map((g) => g.kind)).toEqual(['orphans', 'order', 'order'])
      expect(groups[1].title).toBe('CRM-DEAL-0009')
      expect(groups[1].old).toBe(true)
      expect(groups[2].subtitle).toBe('Oppo A79 · Carlos Praga · Karla')
      expect(groups[0].units).toBe(1)
      expect(groups[1].money).not.toBe('')
    })
    it('groups by the person who answers for the order', () => {
      const groups = groupSlots([slot()], 'persona')
      expect(groups.map((g) => g.title)).toEqual(['Sin orden', 'Luis', 'Karla'])
    })
    it('keeps every order a person cannot read in one group, unnamed', () => {
      const hidden = ro({ readable: false, name: undefined })
      const groups = groupSlots(
        [slot({ orphan: 0, holds: [hidden, { ...hidden, qty: 2 }] })],
        'orden',
      )
      expect(groups).toHaveLength(1)
      expect(groups[0].title).toBe('Órdenes que no ves')
      expect(groups[0].units).toBe(3)
    })
    it('shows no money where the person does not see cost', () => {
      const groups = groupSlots(
        [slot({ rate: null, orphan_value: null })],
        'orden',
      )
      expect(groups.every((g) => g.money === '')).toBe(true)
      expect(totalsLine({ units: 4, orphans: 1, value: null })).toBe(
        '4 piezas · 1 sin orden',
      )
    })
  })

  describe('the fix sheet', () => {
    it('takes from 1 to what has no order', () => {
      expect(fixQty('1', 2)).toBe(1)
      expect(fixQty('3', 2)).toBeNull()
      expect(fixQty('0', 2)).toBeNull()
      expect(fixQty('1,5', 2)).toBe(1.5)
    })
    it('asks for the order or the store before it sends', () => {
      expect(fixProblem({ mode: 'ligar', qty: 1, max: 2 })).toBe(
        'Elige la orden.',
      )
      expect(fixProblem({ mode: 'cajon', qty: 1, max: 2 })).toBe(
        'Elige la tienda.',
      )
      expect(fixProblem({ mode: 'ligar', qty: null, max: 2 })).toBe(
        'Escribe cuántas piezas, de 1 a 2.',
      )
      expect(
        fixProblem({ mode: 'ligar', qty: 1, max: 2, order: { name: 'RO-1' } }),
      ).toBe('')
    })
  })

  describe('the product page row', () => {
    it('lists the holders, then the orphans, then what is held beyond the stock', () => {
      const lines = wipRowLines({ ...slot(), over: 1 })
      expect(lines.map((l) => l.kind)).toEqual([
        'hold',
        'hold',
        'orphan',
        'over',
      ])
      expect(lines[0].text).toBe(
        'Para RO-00745 · Oppo A79 · Carlos Praga · desde 3 d',
      )
      expect(lines[2].text).toBe('1 sin orden')
      expect(lines[2].entered).toBe('Entró con MAT-STE-0001 de Karla')
    })
    it('merma from a WIP warehouse offers only what no order holds', () => {
      const rows = mermaRows([
        { warehouse: 'Tienda', actual_qty: 5 },
        { warehouse: 'Taller WIP - GD', actual_qty: 4, wip: { orphan: 1 } },
      ])
      expect(rows.map((r) => r.actual_qty)).toEqual([5, 1])
    })
  })
})
