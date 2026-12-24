import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick, watch } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import ScanSheet from '@/components/escaneo/ScanSheet.vue'
import ItemsEditor from '@/components/documentos/ItemsEditor.vue'
import {
  createdItem,
  looksLikeCode,
  priceValue,
  suggestedName,
} from '@/components/escaneo/escaneo'
import {
  claimScans,
  openScan,
  scan,
  scanClaim,
  settleScan,
} from '@/components/escaneo/scanDoor'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  cameraProblem,
  fitSize,
  initialKind,
  MAX_PAGES,
  movePage,
  offeredKinds,
  otsu,
  PAGE_MAX_BYTES,
  pageBox,
  pageBudget,
  pagesToPdf,
  scanName,
} from '../../src/components/captura/scanPages.js'
import {
  camera,
  looksLikeDocument,
  openCamera,
  settleCamera,
} from '../../src/components/captura/cameraDoor.js'
import {
  ARRIVAL_VIEW,
  arrivedLine,
  normalizeView,
  VIEWS,
  walkOf,
} from '@/composables/useProductos'

const state = vi.hoisted(() => ({ calls: [], replies: {}, toasts: [] }))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: async (url, args) => {
      const name = url.split('.').pop()
      state.calls.push([name, args])
      const reply = state.replies[name]
      return typeof reply === 'function' ? reply(args) : reply
    },
    toast: {
      success: (text) => state.toasts.push(text),
      error: (text) => state.toasts.push(text),
    },
    Button: {
      props: ['label', 'variant', 'loading', 'disabled'],
      emits: ['click'],
      setup:
        (props, { emit }) =>
        () =>
          h(
            'button',
            { disabled: props.disabled, onClick: () => emit('click') },
            props.label,
          ),
    },
    FormControl: {
      props: ['modelValue', 'label', 'type', 'options', 'disabled'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h('input', {
            'data-label': props.label,
            value: props.modelValue,
            onInput: (e) => emit('update:modelValue', e.target.value),
          }),
    },
  }
})

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  const ListRow = (await vi.importActual('@/components/ui/ListRow.vue')).default
  return {
    ListRow,
    BottomSheet: {
      props: ['open', 'title', 'dismissible'],
      emits: ['update:open', 'closed'],
      setup:
        (props, { emit, slots }) =>
        () =>
          props.open
            ? h('div', { role: 'dialog' }, [
                h('h2', props.title),
                h('button', {
                  'data-sheet-close': '',
                  onClick: () => {
                    emit('update:open', false)
                    emit('closed')
                  },
                }),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
  }
})

// The shell's own scanner (components/escaneo): one code read with the camera,
// typed or shot by a scanner gun opens its product, asks which when several
// products carry it, and turns a code nobody has into a product in the same
// sheet. A page that counts codes itself (Recepción) takes them as read, and a
// document's items get the product back as a line.
describe('escaneo', () => {
  let restoreTranslate
  beforeAll(() => {
    restoreTranslate = globalThis.__
    globalThis.__ = (text, args) =>
      args ? text.replace(/{(\d+)}/g, (_, i) => args[i]) : text
  })
  afterAll(() => {
    globalThis.__ = restoreTranslate
  })

  const flush = async () => {
    for (let i = 0; i < 5; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const $ = (selector) => document.querySelector(selector)

  const text = () => document.body.textContent

  function type(selector, value) {
    const input = $(selector)
    input.value = value
    input.dispatchEvent(new Event('input'))
  }

  const submit = (selector) =>
    $(selector).dispatchEvent(new Event('submit', { cancelable: true }))

  let app, root, router

  async function mount(component, props = {}) {
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/hoy', component: { render: () => null } },
        { path: '/productos', component: { render: () => null } },
        {
          path: '/productos/:item',
          name: 'Producto',
          component: { render: () => null },
        },
      ],
    })
    await router.push('/hoy')
    await router.isReady()
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(root)
    await flush()
  }

  beforeEach(() => {
    state.calls = []
    state.replies = {}
    state.toasts = []
  })

  afterEach(() => {
    settleScan(null)
    scan.wanted = false
    app?.unmount()
    root?.remove()
    app = null
  })

  describe('what a code is', () => {
    it('a code is one word with a digit; a typed name is a search', () => {
      expect(looksLikeCode('7501031311309')).toBe(true)
      expect(looksLikeCode(' FUN-12 ')).toBe(true)
      expect(looksLikeCode('356938035643809')).toBe(true)
      expect(looksLikeCode('funda roja')).toBe(false)
      expect(looksLikeCode('funda')).toBe(false)
      expect(looksLikeCode('A12')).toBe(false)
      expect(looksLikeCode('')).toBe(false)
    })
    it('a typed price reads like Precios; blank or zero is no price', () => {
      expect(priceValue('$1,234.50')).toBe(1234.5)
      expect(priceValue('89,90')).toBe(89.9)
      expect(priceValue(' 25 ')).toBe(25)
      expect(priceValue('')).toBeNull()
      expect(priceValue('0')).toBeNull()
      expect(priceValue('abc')).toBeNull()
    })
    it('the shelf name carries the size once', () => {
      expect(suggestedName({ suggested_name: 'Agua Ciel', size: '1 L' })).toBe(
        'Agua Ciel 1 L',
      )
      expect(
        suggestedName({ product_name: 'Agua  Ciel 1 l', size: '1 L' }),
      ).toBe('Agua Ciel 1 l')
      expect(suggestedName({ size: '1 L' })).toBe('')
    })
    it('a create answers in the shape a resolved scan has', () => {
      expect(
        createdItem({ item_code: 'AG-1', uom: 'Pieza', created: true }),
      ).toEqual({
        kind: 'item',
        via: 'created',
        item_code: 'AG-1',
        item_name: 'AG-1',
        stock_uom: 'Pieza',
        created: true,
      })
    })
  })

  describe('the scan door', () => {
    it('a second open settles the first with nothing', async () => {
      const first = openScan({ code: '1' })
      const second = openScan({ code: '2' })
      expect(await first).toBeNull()
      expect(scan.options).toEqual({ code: '2' })
      settleScan({ item_code: 'X' })
      expect(await second).toEqual({ item_code: 'X' })
      expect(scan.open).toBe(false)
    })
    it('the last page that claimed scans takes them until it lets go', () => {
      const a = vi.fn()
      const b = vi.fn()
      const releaseA = claimScans(a)
      const releaseB = claimScans(b)
      expect(scanClaim()).toBe(b)
      releaseB()
      expect(scanClaim()).toBe(a)
      releaseA()
      expect(scanClaim()).toBeNull()
    })
  })

  describe('the scan sheet', () => {
    it('a typed code opens its product in Productos', async () => {
      state.replies.resolve_scan = {
        kind: 'item',
        via: 'barcode',
        item_code: 'FUN 12',
        item_name: 'Funda roja',
      }
      const done = openScan()
      await mount(ScanSheet)
      expect($('[role="dialog"] h2').textContent).toBe('Scan a code')
      expect(text()).toContain('Its product opens.')
      type('#shell-scan-code', ' 7501031311309 ')
      submit('[data-scan-read]')
      await flush()
      expect(state.calls).toEqual([['resolve_scan', { code: '7501031311309' }]])
      expect(router.currentRoute.value.path).toBe('/productos/FUN%2012')
      expect(await done).toMatchObject({ item_code: 'FUN 12' })
      expect($('[role="dialog"]')).toBeNull()
    })

    it('a code several products carry asks which, and the pick goes to the document', async () => {
      state.replies.resolve_scan = {
        kind: 'choose',
        code: '7501',
        items: [
          { item_code: 'A', item_name: 'Funda roja', disabled: 0 },
          { item_code: 'B', item_name: 'Funda azul', disabled: 1 },
        ],
      }
      const onItem = vi.fn()
      openScan({ code: '7501', doctype: 'Purchase Order', onItem })
      await mount(ScanSheet)
      expect(state.calls).toEqual([
        ['resolve_scan', { code: '7501', ctx: { doctype: 'Purchase Order' } }],
      ])
      expect($('[role="dialog"] h2').textContent).toBe('Which product is it?')
      expect(text()).toContain('Several products carry «7501».')
      expect($('[data-scan-choose]').textContent).toContain('Disabled')
      $('[data-scan-choice="B"]').click()
      await flush()
      expect(onItem).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'item', item_code: 'B' }),
      )
      expect(router.currentRoute.value.path).toBe('/hoy')
    })

    it('a code nobody has becomes a product in the sheet, pre-filled, and goes on the document', async () => {
      state.replies.get_list = (args) =>
        args.doctype === 'UOM'
          ? [{ name: 'Pieza' }, { name: 'Caja' }]
          : [{ name: 'Bebidas' }]
      state.replies.create_item_from_scan = {
        item_code: 'AGUA-1L',
        item_name: 'Agua Ciel 1 L',
        uom: 'Pieza',
        created: true,
      }
      const onItem = vi.fn()
      openScan({
        resolved: {
          kind: 'unknown',
          code: '750100',
          prefill: {
            barcode: '750100',
            can_create: true,
            found_in: 'central',
            suggested_name: 'Agua Ciel',
            size: '1 L',
            brand: 'Ciel',
            item_group: 'Bebidas',
            stock_uom: 'Pieza',
          },
        },
        doctype: 'Purchase Order',
        onItem,
      })
      await mount(ScanSheet)
      expect($('[role="dialog"] h2').textContent).toBe('New product')
      expect($('[data-scan-alta-source]').textContent).toContain(
        'From the shared product catalog, Ciel',
      )
      expect($('input[data-label="Name"]').value).toBe('Agua Ciel 1 L')
      expect(state.calls.map(([name]) => name)).toEqual([
        'get_list',
        'get_list',
      ])
      type('input[data-label="Sale price"]', '25,50')
      submit('#shell-scan-alta')
      await flush()
      expect(state.calls.at(-1)).toEqual([
        'create_item_from_scan',
        {
          barcode: '750100',
          item_name: 'Agua Ciel 1 L',
          item_group: 'Bebidas',
          stock_uom: 'Pieza',
          brand: 'Ciel',
          selling_price: 25.5,
          buying_price: null,
          ctx: { doctype: 'Purchase Order' },
        },
      ])
      expect(onItem).toHaveBeenCalledWith(
        expect.objectContaining({ item_code: 'AGUA-1L', created: true }),
      )
      expect(state.toasts).toEqual(['Agua Ciel 1 L added to your catalog'])
    })

    it('«Agregar producto» closes the sheet and opens the product at the tap; the real one follows the answer', async () => {
      const held = {}
      state.replies.create_item_from_scan = () =>
        new Promise((resolve, reject) =>
          Object.assign(held, { resolve, reject }),
        )
      openScan({
        resolved: {
          kind: 'unknown',
          code: '750100',
          prefill: {
            barcode: '750100',
            can_create: true,
            suggested_name: 'Agua Ciel',
            item_group: 'Bebidas',
            stock_uom: 'Pieza',
          },
        },
      })
      await mount(ScanSheet)
      submit('#shell-scan-alta')
      await flush()
      expect($('[data-scan-alta]')).toBeNull()
      expect(router.currentRoute.value.path).toMatch(/^\/productos\/nuevo-/)
      held.resolve({
        item_code: 'AGUA-1L',
        item_name: 'Agua Ciel',
        created: true,
      })
      await flush()
      expect(router.currentRoute.value.path).toBe('/productos/AGUA-1L')
      expect(state.toasts).toEqual(['Agua Ciel added to your catalog'])
    })

    it('a refused create from a scan brings the form back as typed, with the reason', async () => {
      const held = {}
      state.replies.create_item_from_scan = () =>
        new Promise((resolve, reject) =>
          Object.assign(held, { resolve, reject }),
        )
      openScan({
        resolved: {
          kind: 'unknown',
          code: '750100',
          prefill: { barcode: '750100', can_create: true, stock_uom: 'Pieza' },
        },
      })
      await mount(ScanSheet)
      // A browser's back lands later, on its popstate: a sheet opened before
      // it would go with the product page it leaves.
      const back = router.back
      router.back = () => void setTimeout(back, 30)
      let reopenedOn = null
      const stop = watch(
        () => scan.open,
        (open) => {
          if (open) reopenedOn = router.currentRoute.value.path
        },
        { flush: 'sync' },
      )
      type('input[data-label="Name"]', 'Agua Ciel 600')
      type('input[data-label="Sale price"]', '18')
      submit('#shell-scan-alta')
      await flush()
      expect($('[data-scan-alta]')).toBeNull()
      const why = 'No tienes permiso para dar de alta artículos.'
      held.reject(
        Object.assign(new Error(why), { status: 403, messages: [why] }),
      )
      await new Promise((resolve) => setTimeout(resolve, 60))
      await flush()
      stop()
      expect(reopenedOn).toBe('/hoy')
      expect(router.currentRoute.value.path).toBe('/hoy')
      expect($('input[data-label="Name"]').value).toBe('Agua Ciel 600')
      expect($('input[data-label="Sale price"]').value).toBe('18')
      expect($('[data-scan-alta-problem]').textContent).toContain(why)
    })

    it('a create refused while another scan is open names its product in the toast', async () => {
      const held = {}
      state.replies.create_item_from_scan = () =>
        new Promise((resolve, reject) =>
          Object.assign(held, { resolve, reject }),
        )
      openScan({
        resolved: {
          kind: 'unknown',
          code: '750100',
          prefill: { barcode: '750100', can_create: true, stock_uom: 'Pieza' },
        },
      })
      await mount(ScanSheet)
      type('input[data-label="Name"]', 'Agua Ciel 600')
      submit('#shell-scan-alta')
      await flush()
      openScan({})
      await flush()
      const why = 'No tienes permiso para dar de alta artículos.'
      held.reject(
        Object.assign(new Error(why), { status: 403, messages: [why] }),
      )
      await flush()
      await flush()
      expect(state.toasts).toEqual([`«Agua Ciel 600» was not created: ${why}`])
    })

    it('a create refused after a resend reads the code first: the product the first send made opens', async () => {
      let sends = 0
      state.replies.create_item_from_scan = () => {
        sends += 1
        const why =
          sends === 1 ? 'Gateway Timeout' : 'El código 750100 ya existe.'
        return Promise.reject(
          Object.assign(new Error(why), {
            status: sends === 1 ? 504 : 417,
            messages: [why],
          }),
        )
      }
      state.replies.resolve_scan = {
        kind: 'item',
        via: 'barcode',
        item_code: 'AGUA-600',
        item_name: 'Agua Ciel 600',
        stock_uom: 'Pieza',
      }
      openScan({
        resolved: {
          kind: 'unknown',
          code: '750100',
          prefill: { barcode: '750100', can_create: true, stock_uom: 'Pieza' },
        },
      })
      await mount(ScanSheet)
      type('input[data-label="Name"]', 'Agua Ciel 600')
      vi.useFakeTimers()
      try {
        submit('#shell-scan-alta')
        await vi.advanceTimersByTimeAsync(1500)
      } finally {
        vi.useRealTimers()
      }
      await flush()
      await flush()
      expect(sends).toBe(2)
      expect(state.calls.find(([m]) => m === 'resolve_scan')[1]).toMatchObject({
        code: '750100',
      })
      expect(router.currentRoute.value.path).toBe('/productos/AGUA-600')
      expect($('[data-scan-alta]')).toBeNull()
      expect(state.toasts).toEqual(['Agua Ciel 600 added to your catalog'])
    })

    it('a create answered only on its resend reads as added, not as already in the catalog', async () => {
      let sends = 0
      state.replies.create_item_from_scan = () => {
        sends += 1
        return sends === 1
          ? Promise.reject(
              Object.assign(new Error('Gateway Timeout'), {
                status: 504,
                messages: ['Gateway Timeout'],
              }),
            )
          : Promise.resolve({
              item_code: 'AGUA-600',
              item_name: 'Agua Ciel 600',
              created: false,
            })
      }
      openScan({
        resolved: {
          kind: 'unknown',
          code: '750100',
          prefill: { barcode: '750100', can_create: true, stock_uom: 'Pieza' },
        },
      })
      await mount(ScanSheet)
      type('input[data-label="Name"]', 'Agua Ciel 600')
      vi.useFakeTimers()
      try {
        submit('#shell-scan-alta')
        await vi.advanceTimersByTimeAsync(1500)
      } finally {
        vi.useRealTimers()
      }
      await flush()
      expect(sends).toBe(2)
      expect(router.currentRoute.value.path).toBe('/productos/AGUA-600')
      expect(state.toasts).toEqual(['Agua Ciel 600 added to your catalog'])
    })

    it('without the right to create, the worker asks for the product', async () => {
      state.replies.request_item_for_barcode = { name: 'REQ-1' }
      const done = openScan({
        resolved: {
          kind: 'unknown',
          code: '750100',
          prefill: {
            barcode: '750100',
            can_create: false,
            product_name: 'Agua',
          },
        },
      })
      await mount(ScanSheet)
      expect($('[role="dialog"] h2').textContent).toBe('Not in your catalog')
      expect($('[data-scan-alta-request]').textContent).toContain(
        'Agua is not in your catalog yet.',
      )
      submit('#shell-scan-alta')
      await flush()
      expect(state.calls).toEqual([
        [
          'request_item_for_barcode',
          { barcode: '750100', note: null, source_app: 'other' },
        ],
      ])
      expect(state.toasts).toEqual(['Request sent'])
      expect(await done).toBeNull()
    })

    it('a typed name is never a new product: the sheet offers Productos search', async () => {
      state.replies.resolve_scan = {
        kind: 'unknown',
        code: 'funda roja',
        prefill: { barcode: 'funda roja', can_create: true },
      }
      const done = openScan()
      await mount(ScanSheet)
      type('#shell-scan-code', 'funda roja')
      submit('[data-scan-read]')
      await flush()
      expect($('[data-scan-alta]')).toBeNull()
      expect($('[data-scan-problem]').textContent).toContain(
        'No product has the code «funda roja».',
      )
      $('[data-scan-search]').click()
      await flush()
      expect(router.currentRoute.value.fullPath).toBe('/productos?q=funda+roja')
      expect(await done).toBeNull()
    })

    it('a page that claims scans takes the code as read, with no lookup', async () => {
      const counted = vi.fn()
      const release = claimScans(counted)
      try {
        openScan()
        await mount(ScanSheet)
        expect(text()).toContain('The code goes to this page.')
        type('#shell-scan-code', '7501')
        submit('[data-scan-read]')
        await flush()
        expect(counted).toHaveBeenCalledWith('7501')
        expect(state.calls).toEqual([])
        expect(scan.open).toBe(false)
      } finally {
        release()
      }
    })

    it('a lookup with no answer says there is no connection, under a browser that says it is online', async () => {
      state.replies.resolve_scan = () => {
        throw new TypeError('Failed to fetch')
      }
      openScan()
      await mount(ScanSheet)
      type('#shell-scan-code', '7501')
      submit('[data-scan-read]')
      await flush()
      expect(navigator.onLine).toBe(true)
      expect(text()).toContain('No connection: «7501» could not be looked up.')
      expect(scan.open).toBe(true)
    })

    it('a new request over the open sheet starts from its own code', async () => {
      state.replies.resolve_scan = (args) => ({
        kind: 'item',
        via: 'code',
        item_code: args.code,
        item_name: args.code,
      })
      const first = openScan()
      await mount(ScanSheet)
      const onItem = vi.fn()
      openScan({ code: 'SKU-9', onItem })
      await flush()
      expect(await first).toBeNull()
      expect(state.calls).toEqual([['resolve_scan', { code: 'SKU-9' }]])
      expect(onItem).toHaveBeenCalledWith(
        expect.objectContaining({ item_code: 'SKU-9' }),
      )
    })

    it('closing the sheet settles the scan with nothing', async () => {
      const done = openScan()
      await mount(ScanSheet)
      $('[data-sheet-close]').click()
      expect(await done).toBeNull()
      expect(scan.open).toBe(false)
    })
  })

  describe("a document's items take a scanned code", () => {
    const editor = async (doctype = 'Purchase Order') => {
      const rows = []
      await mount(ItemsEditor, {
        modelValue: [],
        doctype,
        'onUpdate:modelValue': (list) => rows.push(list),
      })
      return rows
    }
    const enter = async (value) => {
      type('[data-testid="documentos-item-search"]', value)
      $('[data-testid="documentos-item-search"]').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter' }),
      )
      await flush()
    }

    it('a code its product carries goes on as a line, in one call', async () => {
      state.replies.resolve_scan = {
        kind: 'item',
        via: 'barcode',
        item_code: 'FUN-12',
        item_name: 'Funda roja',
      }
      const rows = await editor()
      await enter('7501031311309')
      expect(state.calls[0]).toEqual([
        'resolve_scan',
        { code: '7501031311309', ctx: { doctype: 'Purchase Order' } },
      ])
      expect(rows.at(-1)).toEqual([
        expect.objectContaining({ item_code: 'FUN-12', qty: 1 }),
      ])
      expect(text()).toContain('Agregado: Funda roja')
    })

    it('a code nobody has opens the scan sheet for this document', async () => {
      state.replies.resolve_scan = {
        kind: 'unknown',
        code: '750100',
        prefill: { barcode: '750100', can_create: true },
      }
      state.replies.search_link = []
      await editor()
      await enter('750100')
      expect(scan.open).toBe(true)
      expect(scan.options.doctype).toBe('Purchase Order')
      expect(scan.options.resolved).toMatchObject({ kind: 'unknown' })
      expect(typeof scan.options.onItem).toBe('function')
    })

    it('a model lists its variants instead of going on a line', async () => {
      state.replies.resolve_scan = {
        kind: 'item',
        via: 'code',
        item_code: 'FUNDA',
        item_name: 'Funda',
        has_variants: 1,
      }
      state.replies.search_link = [
        { value: 'FUNDA-R', description: 'Funda roja' },
        { value: 'FUNDA-A', description: 'Funda azul' },
      ]
      const rows = await editor()
      await enter('FUNDA-01')
      expect(rows).toEqual([])
      expect(text()).toContain('Funda es un modelo: elige su variante.')
      expect(text()).toContain('Funda roja')
      expect(state.calls.at(-1)[1]).toMatchObject({
        doctype: 'Item',
        txt: 'Funda',
      })
    })
  })
})

describe('cameraScan', () => {
  // Shell D7: the document camera's pure parts and its doors.
  const here = dirname(fileURLToPath(import.meta.url))

  const source = (path) =>
    readFileSync(resolve(here, '../../src', path), 'utf8')

  /** A w×h RGBA frame: dark table, a bright page at [x0,x1)×[y0,y1). */
  function frame(w, h, [x0, y0, x1, y1]) {
    const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const on = x >= x0 && x < x1 && y >= y0 && y < y1
        const v = on ? 240 : 60
        const p = (y * w + x) * 4
        data[p] = v
        data[p + 1] = v
        data[p + 2] = on ? 230 : 40
        data[p + 3] = 255
      }
    return data
  }

  describe('page crop', () => {
    it('finds the page on the table, with a small margin', () => {
      const box = pageBox(frame(160, 90, [50, 10, 110, 85]), 160, 90)
      expect(box).not.toBeNull()
      expect(box.x).toBeGreaterThan(0.25)
      expect(box.x).toBeLessThan(0.32)
      expect(box.x + box.width).toBeGreaterThan(0.68)
      expect(box.x + box.width).toBeLessThan(0.72)
      expect(box.y).toBeLessThan(0.12)
    })
    it('keeps the whole shot when no page stands out', () => {
      expect(pageBox(frame(100, 100, [0, 0, 100, 100]), 100, 100)).toBeNull()
      expect(pageBox(frame(100, 100, [40, 40, 45, 45]), 100, 100)).toBeNull()
    })
    it('splits paper from table with Otsu', () => {
      const h = new Array(256).fill(0)
      h[50] = 500
      h[230] = 500
      const cut = otsu(h)
      expect(cut).toBeGreaterThanOrEqual(50)
      expect(cut).toBeLessThan(230)
    })
  })

  describe('sizes', () => {
    it('downscales the long side and never upscales', () => {
      expect(fitSize(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 })
      expect(fitSize(800, 600, 2000)).toEqual({ width: 800, height: 600 })
    })
    it('keeps each page ≤ 2 MB and the bound file under the engine limit', () => {
      expect(pageBudget(1)).toBe(PAGE_MAX_BYTES)
      expect(pageBudget(MAX_PAGES) * MAX_PAGES).toBeLessThanOrEqual(
        10 * 1024 * 1024,
      )
      expect(MAX_PAGES).toBe(8) // extract_tiers.MAX_RENDER_PAGES
    })
  })

  describe('pagesToPdf', () => {
    const jpeg = (n) =>
      Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...Array(n).fill(7), 0xff, 0xd9])
    it('binds pages into one valid PDF with a correct xref', () => {
      const pages = [
        { bytes: jpeg(10), width: 1500, height: 2000 },
        { bytes: jpeg(20), width: 1200, height: 1600 },
      ]
      const pdf = pagesToPdf(pages)
      const text = new TextDecoder('latin1').decode(pdf)
      expect(text.startsWith('%PDF-1.4')).toBe(true)
      expect(text).toContain('/Type /Pages /Kids [3 0 R 6 0 R] /Count 2')
      expect(text).toContain('/Width 1500 /Height 2000')
      expect(text).toContain('/MediaBox [0 0 720 960]')
      expect(text.trimEnd().endsWith('%%EOF')).toBe(true)
      // every xref offset points at its «n 0 obj»
      const xrefAt = Number(/startxref\n(\d+)/.exec(text)[1])
      expect(text.slice(xrefAt, xrefAt + 4)).toBe('xref')
      const rows = text
        .slice(xrefAt)
        .split('\n')
        .slice(3, 3 + 8)
      rows.forEach((row, i) => {
        const offset = Number(row.slice(0, 10))
        expect(
          text.slice(offset).startsWith(`${i + 1} 0 obj
`),
        ).toBe(true)
      })
      expect(/\/Size 9 /.test(text)).toBe(true)
    })
    it('refuses an empty scan', () => {
      expect(() => pagesToPdf([])).toThrow()
    })
  })

  describe('pages and names', () => {
    it('reorders pages', () => {
      expect(movePage(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
      expect(movePage(['a', 'b'], 0, -1)).toEqual(['a', 'b'])
    })
    it('names a scan by local date and time', () => {
      expect(scanName(new Date(2026, 9, 18, 13, 5), 'pdf')).toBe(
        'escaneo-2026-10-18-1305.pdf',
      )
    })
    it('says why the camera did not open', () => {
      expect(cameraProblem({ name: 'NotAllowedError' })).toBe('denied')
      expect(cameraProblem({ name: 'NotFoundError' })).toBe('missing')
      expect(cameraProblem({ name: 'NotReadableError' })).toBe('busy')
      expect(cameraProblem({}, { secure: false })).toBe('insecure')
      expect(cameraProblem(new Error('x'))).toBe('other')
    })
  })

  describe('«¿Qué es?» choices', () => {
    const options = [
      { kind: 'factura_proveedor', target: 'Purchase Invoice', allowed: true },
      { kind: 'ticket', target: 'Purchase Invoice', allowed: true },
      { kind: 'transferencia', target: 'Payment Entry', allowed: true },
      {
        kind: 'cotizacion_proveedor',
        target: 'Purchase Order',
        allowed: false,
      },
      { kind: 'identificacion', file: 'Contact', allowed: true },
    ]
    it('offers only what the user may do, and what the door asked for', () => {
      expect(offeredKinds(options).map((o) => o.kind)).toEqual([
        'factura_proveedor',
        'ticket',
        'transferencia',
        'identificacion',
      ])
      expect(
        offeredKinds(options, { targets: ['Purchase Invoice'] }).map(
          (o) => o.kind,
        ),
      ).toEqual(['factura_proveedor', 'ticket'])
      expect(
        offeredKinds(options, { invoice: 'PINV-1' }).map((o) => o.kind),
      ).toEqual(['transferencia'])
    })
    it('starts on the guess when it is offered', () => {
      const offered = offeredKinds(options)
      expect(initialKind('ticket', offered)).toBe('ticket')
      // a guess the worker may not create is no guess
      expect(initialKind('cotizacion_proveedor', offered)).toBe('')
      expect(initialKind(null, [])).toBe('')
    })
    it('makes no guess of its own on the shell-wide door', () => {
      const offered = offeredKinds(options)
      expect(initialKind(null, offered)).toBe('')
      expect(initialKind(null, offered, { preset: true })).toBe(
        'factura_proveedor',
      )
      expect(initialKind(null, offered.slice(0, 1))).toBe('factura_proveedor')
    })
  })

  describe('«¿Qué es?» description', () => {
    it('sends the description with the capture, only on capture kinds', () => {
      const sheet = source('components/captura/CameraSheet.vue')
      expect(sheet).toMatch(/captureScan\(\{[^}]*note: note\.value\.trim\(\)/)
      expect(sheet).toMatch(/v-if="chosen\?\.target"\s+v-model="note"/)
    })
  })

  describe('camera door', () => {
    it('opens once and settles with the result or null', async () => {
      const first = openCamera({ targets: ['Purchase Invoice'] })
      expect(camera.open).toBe(true)
      expect(camera.wanted).toBe(true)
      const second = openCamera({ record: { doctype: 'Item', name: 'X' } })
      expect(await first).toBeNull() // a second door replaces the first
      expect(camera.options.record.name).toBe('X')
      settleCamera({ file: 'F-1' })
      expect(await second).toEqual({ file: 'F-1' })
      expect(camera.open).toBe(false)
    })
    it('reads a palette query as «scan a paper»', () => {
      for (const q of ['escanear', 'ticket gasolina', 'factura', 'foto', 'INE'])
        expect(looksLikeDocument(q)).toBe(true)
      for (const q of ['Jose Lopez', 'cobranza', ''])
        expect(looksLikeDocument(q)).toBe(false)
    })
    it('every door opens the same lazy sheet (no static import of it)', () => {
      const shell = source('components/shell/MuelleShell.vue')
      // lazySheet: defineAsyncComponent(afterWholeDictionary(withSignal(load))).
      expect(shell).toContain('lazySheet(loadCameraSheet)')
      expect(shell).toContain(
        'defineAsyncComponent(afterWholeDictionary(withSignal(load)))',
      )
      expect(shell).not.toMatch(/import CameraSheet/)
      expect(shell).toMatch(
        /data-testid="shell-camera"[\s\S]*?@click="openCamera\(\)"/,
      )
      expect(source('components/shell/MoreSheet.vue')).toContain(
        'data-testid="more-camera"',
      )
      expect(source('utils/shellPalette.js')).toContain("action: 'camera'")
      expect(source('components/shell/CommandPalette.vue')).toContain(
        "if (item.action === 'camera') nextTick(() => openCamera())",
      )
      expect(
        source('components/captura/CapturarDocumentoButton.vue'),
      ).toContain('await openCamera({')
    })
    it('the sheet asks for the rear camera and keeps a native fallback', () => {
      const sheet = source('components/captura/CameraSheet.vue')
      expect(sheet).toContain("facingMode: { ideal: 'environment' }")
      expect(sheet).toContain('capture="environment"')
      expect(sheet).toContain('applyConstraints({ advanced: [{ torch')
    })
  })
})

// Fotos de lo que llega in Productos: the line under a product says when it
// came in and what brought it, and the camera walk takes the rows that still
// have no photo, each with that line.
describe('fotosLlegada', () => {
  const now = new Date(2026, 10, 16, 12)

  describe('Llegaron sin foto', () => {
    it('is a Productos list of its own', () => {
      expect(VIEWS.some((view) => view.value === ARRIVAL_VIEW)).toBe(true)
      expect(normalizeView('llegaron-sin-foto')).toBe(ARRIVAL_VIEW)
    })

    it('says when a product came in and what brought it', () => {
      expect(
        arrivedLine(
          {
            date: '2026-11-16',
            doctype: 'Purchase Receipt',
            name: 'MAT-PRE-1',
            party: 'XMovil',
          },
          { now },
        ),
      ).toBe('Arrived hoy · XMovil')
      expect(
        arrivedLine(
          { date: '2026-11-03', doctype: 'Stock Entry', name: 'MAT-STE-9' },
          { now },
        ),
      ).toBe('Arrived 3 nov · stock entry')
      expect(arrivedLine(null)).toBe('')
    })

    it('walks only the rows that still have no photo', () => {
      const rows = [
        {
          name: 'A',
          title: 'Pantalla A23',
          image: '',
          arrived: {
            date: '2026-11-15',
            doctype: 'Purchase Receipt',
            name: 'R1',
            party: 'XMovil',
          },
        },
        { name: 'B', title: 'Mica B', image: '/files/b.jpg' },
        { name: 'C', image: null },
      ]
      expect(walkOf(rows, { now })).toEqual([
        { key: 'A', title: 'Pantalla A23', detail: 'Arrived ayer · XMovil' },
        { key: 'C', title: 'C', detail: '' },
      ])
    })
  })
})
