import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick, reactive, ref } from 'vue'
import {
  brandPalette,
  PRODUCT_IDENTITY,
  resolveProductIdentity,
} from '@/utils/productIdentity'
import BrandLogo from '@/components/BrandLogo.vue'
import { getSettings, syncBrandFavicon } from '@/stores/settings'
import {
  _resetProductIndex,
  findProducts,
  forgetProductIndex,
  keepProductDetails,
  loadProductIndex,
  noteProductStamp,
  PRODUCT_DETAILS_MS,
  PRODUCT_INDEX_FAILED_MS,
  PRODUCT_INDEX_RETRY_MS,
  PRODUCT_INDEX_STALE_MS,
  productDetails,
} from '@/utils/productIndex'
import EquipoSheet from '@/components/productos/EquipoSheet.vue'
import {
  equipoDone,
  equipoPayload,
  equipoProblem,
} from '@/components/productos/equipo'
import MermaSheet from '@/components/productos/MermaSheet.vue'
import {
  mermaDone,
  mermaPayload,
  mermaProblem,
  mermaQty,
  mermaStores,
  mermaUnits,
} from '@/components/productos/merma'
import {
  federatedSearch,
  groupPaletteItems,
  parsePaletteQuery,
  providersFor,
} from '@/vendor/muelle-shell/contracts'
import {
  createShellProviders,
  instantRows,
  orderPaletteSections,
  productosItems,
  statesToShow,
} from '@/utils/shellPalette'
import { useStubs } from './helpers/mockSwitch.js'

const settingsResource = vi.hoisted(() => ({ options: null }))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      productIdentity: () => ({
        createDocumentResource: (options) => {
          settingsResource.options = options
          return {}
        },
      }),
      productIndex: () => ({ call: (...args) => state.call(...args) }),
      productoEquipo: async () => {
        const { h } = await import('vue')
        return {
          toast: { success: vi.fn(), error: vi.fn() },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled || props.loading,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
          FormControl: {
            inheritAttrs: false,
            props: ['modelValue', 'label', 'type', 'placeholder'],
            emits: ['update:modelValue'],
            setup:
              (props, { emit, attrs }) =>
              () => {
                const rest = { ...attrs }
                delete rest.class
                return h('label', [
                  props.label,
                  h('input', {
                    ...rest,
                    value: props.modelValue,
                    onInput: (event) =>
                      emit('update:modelValue', event.target.value),
                  }),
                ])
              },
          },
        }
      },
      productoMerma: async () => {
        const { h } = await import('vue')
        return {
          toast: { success: vi.fn(), error: vi.fn() },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled || props.loading,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
          FormControl: {
            inheritAttrs: false,
            props: ['modelValue', 'label', 'type', 'placeholder'],
            emits: ['update:modelValue'],
            setup:
              (props, { emit, attrs }) =>
              () => {
                const rest = { ...attrs }
                delete rest.class
                return h('label', [
                  props.label,
                  h('input', {
                    ...rest,
                    value: props.modelValue,
                    onInput: (event) =>
                      emit('update:modelValue', event.target.value),
                  }),
                ])
              },
          },
        }
      },
      productosPalette: () => ({
        call: (...args) => state.call(...args),
        toast: { success: vi.fn(), error: vi.fn() },
        useColorScheme: () => ({
          colorScheme: ref('light'),
          setColorScheme: vi.fn(),
        }),
        createResource: () => ({ data: null, fetch: vi.fn() }),
      }),
    },
    importOriginal,
  ),
)

const state = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    BottomSheet: {
      props: ['open', 'title', 'subtitle', 'dismissible'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('div', { role: 'dialog' }, [
                h('h2', props.title),
                h('p', { 'data-subtitle': '' }, props.subtitle),
                slots.default?.(),
                h('div', { 'data-actions': '' }, slots.actions?.()),
              ])
            : null,
    },
    ChipGroup: {
      props: ['modelValue', 'label', 'options', 'testid'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h(
            'div',
            { 'data-chips': props.testid },
            props.options.map((option) =>
              h(
                'button',
                {
                  'data-chip': option.value,
                  'aria-pressed': String(props.modelValue === option.value),
                  onClick: () => emit('update:modelValue', option.value),
                },
                [option.label, option.count ? ` ${option.count}` : ''],
              ),
            ),
          ),
    },
    ListRow: {
      inheritAttrs: false,
      props: ['title', 'subtitle', 'selected'],
      setup:
        (props, { attrs, slots }) =>
        () =>
          h('button', { ...attrs }, [
            slots.leading?.(),
            props.title,
            props.subtitle ? h('span', ` ${props.subtitle}`) : null,
          ]),
    },
  }
})

vi.mock('@/composables/breakpoint', async () => {
  const { computed, ref } = await import('vue')
  const mobile = ref(false)
  return {
    isMobile: mobile,
    isNarrow: mobile,
    isWide: computed(() => !mobile.value),
  }
})

describe('productIdentity', () => {
  beforeAll(() => useStubs('productIdentity'))

  const cleanups = []

  const probes = []

  beforeEach(() => {
    document.head.innerHTML =
      '<title>CRM</title><link rel="icon" type="image/png" sizes="32x32"><meta name="apple-mobile-web-app-title" content="CRM">'
    vi.stubGlobal(
      'Image',
      class {
        constructor() {
          probes.push(this)
        }
      },
    )
  })

  afterEach(() => {
    cleanups.splice(0).forEach((cleanup) => cleanup())
    probes.length = 0
    vi.unstubAllGlobals()
  })

  function mountLogo(brand) {
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(BrandLogo, { modelValue: brand }) })
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    return el
  }

  describe('CRM display identity', () => {
    it('has usable defaults while settings are unavailable', () => {
      expect(resolveProductIdentity(null)).toMatchObject({
        name: 'CRM',
        logo: '',
        favicon: PRODUCT_IDENTITY.favicon,
      })
      const el = mountLogo(resolveProductIdentity())
      expect(
        el.querySelector('svg[role="img"]').getAttribute('aria-label'),
      ).toBe('CRM')
    })

    it('preserves custom settings without mutating them', () => {
      const settings = Object.freeze({
        brand_name: 'Casa de ventas',
        brand_logo: '/files/logo.png',
        favicon: 'https://example.test/favicon.ico',
        brand_color: '#A02080',
      })
      expect(resolveProductIdentity(settings)).toEqual({
        name: 'Casa de ventas',
        tenantName: 'Casa de ventas',
        logo: '/files/logo.png',
        favicon: 'https://example.test/favicon.ico',
        color: '#a02080',
      })
      expect(
        resolveProductIdentity({
          brand_logo: 'javascript:alert(1)',
          favicon: 'invalid',
          brand_color: 'red;',
        }),
      ).toMatchObject({
        logo: '',
        favicon: PRODUCT_IDENTITY.favicon,
        color: PRODUCT_IDENTITY.color,
      })
    })

    it('falls back after a broken tenant logo and recovers after changing it', async () => {
      const brand = reactive(
        resolveProductIdentity({
          brand_name: 'A long tenant name',
          brand_logo: '/files/missing.png',
        }),
      )
      const el = mountLogo(brand)
      expect(el.querySelector('img').alt).toBe('A long tenant name')
      el.querySelector('img').dispatchEvent(new Event('error'))
      await nextTick()
      expect(el.querySelector('img')).toBeNull()
      expect(el.querySelector('svg').getAttribute('aria-label')).toBe(
        'A long tenant name',
      )
      brand.logo = '/files/new.png'
      await nextTick()
      expect(el.querySelector('img').getAttribute('src')).toBe('/files/new.png')
    })

    it('updates reactive names, favicon and the full palette, and resets removed overrides', () => {
      settingsResource.options.onSuccess({
        brand_name: 'Tienda',
        favicon: '/files/icon.ico',
        brand_color: '#a02080',
      })
      const { brand } = getSettings()
      expect(brand.name).toBe('Tienda')
      expect(document.title).toBe('Tienda')
      expect(
        document.querySelector('link[rel="icon"]').getAttribute('href'),
      ).toBe('/files/icon.ico')
      for (const [token, color] of Object.entries(brandPalette('#a02080'))) {
        expect(document.documentElement.style.getPropertyValue(token)).toBe(
          color,
        )
      }
      probes[0].onerror()
      expect(brand.favicon).toBe(PRODUCT_IDENTITY.favicon)
      settingsResource.options.onSuccess({})
      expect(brand.name).toBe('CRM')
      expect(document.title).toBe('CRM')
      expect(document.documentElement.style.getPropertyValue('--brand')).toBe(
        PRODUCT_IDENTITY.color,
      )
    })

    it('restores the tenant favicon after page metadata resets it without changing the title', () => {
      settingsResource.options.onSuccess({ favicon: '/files/tenant.ico' })
      document
        .querySelector('link[rel="icon"]')
        .setAttribute('href', PRODUCT_IDENTITY.favicon)
      document.title = 'Reports'
      syncBrandFavicon()
      expect(
        document.querySelector('link[rel="icon"]').getAttribute('href'),
      ).toBe('/files/tenant.ico')
      expect(document.title).toBe('Reports')
    })

    it('ignores an older favicon failure and preserves a record-specific title', () => {
      document.title = 'Deal 002'
      settingsResource.options.onSuccess({ favicon: '/files/old.ico' })
      settingsResource.options.onSuccess({
        brand_name: 'New shop',
        favicon: '/files/new.ico',
      })
      probes[0].onerror()
      expect(getSettings().brand.favicon).toBe('/files/new.ico')
      expect(document.title).toBe('Deal 002')
      expect(
        document.querySelector('meta[name="apple-mobile-web-app-title"]')
          .content,
      ).toBe('New shop')
    })
  })
})

// The worker's products kept on the device (utils/productIndex): Ctrl+K ranks
// them on the keystroke; the server says when the list is out of date.
describe('productIndex', () => {
  beforeAll(() => useStubs('productIndex'))

  const ROWS = [
    ['MOD00016', 'Pantalla SM A05 ORI', 'Pantallas y Displays', 'Samsung'],
    ['MOD00017', 'Pantalla SM A05S ORI', 'Pantallas y Displays', 'Samsung'],
    ['IPN000180', 'Anillo Case Samsung A13 5G Azul', 'Fundas y Carcasas', null],
    ['IPN003214', 'Bateria para iPhone 13', 'Baterías', 'Apple'],
    ['IPN003215', 'Bateria para iPhone 13 Pro', 'Baterías', 'Apple'],
    ['IPN003216', 'Bateria para iPhone 13 Pro Max', 'Baterías', 'Apple'],
    ['MOD00148', 'Pantalla iPhone 13 INCELL', 'Pantallas y Displays', 'Apple'],
    ['MOD00154', 'Pantalla iPhone 13 PRO MAX INCELL', 'Pantallas', 'Apple'],
    ['MOD00131', 'Pantalla iPhone XS INCELL', 'Pantallas y Displays', 'Apple'],
  ]

  const answer = (over = {}) => ({
    stamp: 's1',
    complete: true,
    rows: ROWS,
    barcodes: [
      ['7501234567890', 'IPN003214'],
      ['', 'MOD00016'],
      ['999', 'NOT-READABLE'],
    ],
    ...over,
  })

  function memoryStore() {
    const kept = new Map()
    return {
      kept,
      get: async (key) => kept.get(key),
      set: async (key, value) => void kept.set(key, value),
      clear: async () => void kept.clear(),
    }
  }

  let store

  beforeEach(() => {
    store = memoryStore()
    _resetProductIndex(store)
    state.call.mockReset()
    state.call.mockResolvedValue(answer())
  })

  const titles = (text) => findProducts(text)?.rows.map((row) => row.title)

  describe('ranking on the device', () => {
    it('has nothing to rank until the list is read', async () => {
      expect(findProducts('pantalla')).toBeNull()
      await loadProductIndex()
      expect(state.call).toHaveBeenCalledWith(
        'doco.workspaces.products.palette_index',
      )
      expect(titles('pantalla')).toHaveLength(5)
    })

    it('finds as the shared ranker does and says which list ranked', async () => {
      await loadProductIndex()
      expect(findProducts('pan sm a05')).toEqual({
        stamp: 's1',
        names: ['MOD00016', 'MOD00017'],
        rows: [
          {
            name: 'MOD00016',
            title: 'Pantalla SM A05 ORI',
            item_group: 'Pantallas y Displays',
          },
          {
            name: 'MOD00017',
            title: 'Pantalla SM A05S ORI',
            item_group: 'Pantallas y Displays',
          },
        ],
      })
      // «13» is never the 13 inside MOD0013x, nor «A13».
      expect(titles('ip 13')).toEqual([
        'Bateria para iPhone 13',
        'Pantalla iPhone 13 INCELL',
        'Bateria para iPhone 13 Pro',
        'Bateria para iPhone 13 Pro Max',
        'Pantalla iPhone 13 PRO MAX INCELL',
      ])
      // The brand is searched, weighted under the name.
      expect(titles('apple xs')).toEqual(['Pantalla iPhone XS INCELL'])
      expect(titles('zzz')).toEqual([])
    })

    it('ranks with the shop word list the server sent', async () => {
      state.call.mockResolvedValue(
        answer({
          synonyms: [
            ['funda', 'case', 'cover'],
            ['bateria', 'pila'],
          ],
        }),
      )
      await loadProductIndex()
      expect(titles('cover a13')).toEqual(['Anillo Case Samsung A13 5G Azul'])
      expect(titles('pila iphone 13 pro max')[0]).toBe(
        'Bateria para iPhone 13 Pro Max',
      )
    })

    it('a list read before the word list existed ranks without one', async () => {
      await loadProductIndex()
      expect(titles('cover a13')).toEqual([])
    })

    it('the exact code or a scanned barcode leads', async () => {
      await loadProductIndex()
      expect(titles('mod00148')[0]).toBe('Pantalla iPhone 13 INCELL')
      expect(titles('7501234567890')).toEqual(['Bateria para iPhone 13'])
      // A barcode of a product the worker cannot read names nothing.
      expect(titles('999')).toEqual([])
    })

    it('shows five rows at most', async () => {
      await loadProductIndex()
      expect(findProducts('pantalla').names).toHaveLength(5)
    })
  })

  describe('the copy on the device', () => {
    it('answers the next visit without the server', async () => {
      await loadProductIndex({ now: 1000 })
      expect(store.kept.size).toBe(1)
      _resetProductIndex(store)
      state.call.mockClear()
      await loadProductIndex({ now: 2000 })
      expect(state.call).not.toHaveBeenCalled()
      expect(titles('pan sm a05')).toEqual([
        'Pantalla SM A05 ORI',
        'Pantalla SM A05S ORI',
      ])
    })

    it('an hour old still answers while a new one is read', async () => {
      await loadProductIndex({ now: 0 })
      state.call.mockClear()
      state.call.mockResolvedValue(
        answer({ stamp: 's2', rows: [['NEW1', 'Mica A05', 'Micas', null]] }),
      )
      const index = await loadProductIndex({ now: PRODUCT_INDEX_STALE_MS })
      expect(index.stamp).toBe('s1')
      expect(state.call).toHaveBeenCalledTimes(1)
      await vi.waitFor(() => expect(findProducts('mica')?.stamp).toBe('s2'))
      expect(titles('mica')).toEqual(['Mica A05'])
      expect(titles('pantalla')).toEqual([])
    })

    it('a catalogue too large for a device is searched by the server', async () => {
      state.call.mockResolvedValue({
        stamp: 's1',
        complete: false,
        rows: [],
        barcodes: [],
      })
      expect(await loadProductIndex({ now: 0 })).toBeNull()
      expect(findProducts('pantalla')).toBeNull()
      // Known to be too large: not read again on every open, nor for a stamp.
      await loadProductIndex({ now: 5000 })
      noteProductStamp('s9', { now: 6000 })
      expect(state.call).toHaveBeenCalledTimes(1)
    })

    it('a failed read leaves the server searching and waits to ask again', async () => {
      state.call.mockRejectedValue(new Error('offline'))
      expect(await loadProductIndex({ now: 0 })).toBeNull()
      expect(findProducts('pantalla')).toBeNull()
      await loadProductIndex({ now: PRODUCT_INDEX_FAILED_MS - 1 })
      expect(state.call).toHaveBeenCalledTimes(1)
      state.call.mockResolvedValue(answer())
      await loadProductIndex({ now: PRODUCT_INDEX_FAILED_MS })
      expect(titles('pan sm a05')).toHaveLength(2)
    })

    it('a stored copy that is not a list is ignored', async () => {
      store.kept.set('junk', { at: 'yesterday' })
      store.get = async () => ({ at: 'yesterday', rows: 'nope' })
      await loadProductIndex({ now: 0 })
      expect(state.call).toHaveBeenCalledTimes(1)
      expect(titles('pan sm a05')).toHaveLength(2)
    })

    it('sign-out leaves no list on the device', async () => {
      await loadProductIndex({ now: 0 })
      keepProductDetails([{ name: 'MOD00016', price: { rate: 450 } }])
      await forgetProductIndex()
      expect(store.kept.size).toBe(0)
      expect(findProducts('pantalla')).toBeNull()
      expect(productDetails('MOD00016')).toBeNull()
    })

    it('a read still out at sign-out keeps nothing', async () => {
      let answerNow
      state.call.mockReturnValue(
        new Promise((resolve) => {
          answerNow = resolve
        }),
      )
      const loading = loadProductIndex({ now: 0 })
      await vi.waitFor(() => expect(state.call).toHaveBeenCalled())
      await forgetProductIndex()
      answerNow(answer())
      expect(await loading).toBeNull()
      expect(store.kept.size).toBe(0)
      expect(findProducts('pantalla')).toBeNull()
    })
  })

  describe('the stamp of an answer', () => {
    it('the same stamp reads nothing', async () => {
      await loadProductIndex({ now: 0 })
      state.call.mockClear()
      noteProductStamp('s1', { now: 1000 })
      noteProductStamp('', { now: 1000 })
      expect(state.call).not.toHaveBeenCalled()
    })

    it('another stamp reads the list again, once', async () => {
      await loadProductIndex({ now: 0 })
      state.call.mockClear()
      state.call.mockResolvedValue(
        answer({ stamp: 's2', rows: [['NEW1', 'Mica A05', 'Micas', null]] }),
      )
      noteProductStamp('s2', { now: 1000 })
      noteProductStamp('s2', { now: 1001 })
      expect(state.call).toHaveBeenCalledTimes(1)
      await vi.waitFor(() => expect(titles('mica')).toEqual(['Mica A05']))
      // A catalogue that keeps changing is read again only after the wait.
      noteProductStamp('s3', { now: 1000 + PRODUCT_INDEX_RETRY_MS - 1 })
      expect(state.call).toHaveBeenCalledTimes(1)
      noteProductStamp('s3', { now: 1000 + PRODUCT_INDEX_RETRY_MS })
      expect(state.call).toHaveBeenCalledTimes(2)
    })
  })

  describe('price and stock of a row already answered', () => {
    it('show again while fresh', () => {
      const row = { name: 'MOD00016', price: { rate: 450 } }
      keepProductDetails([row, null, { title: 'no code' }], { now: 0 })
      expect(productDetails('MOD00016', { now: PRODUCT_DETAILS_MS - 1 })).toBe(
        row,
      )
      expect(productDetails('MOD00016', { now: PRODUCT_DETAILS_MS })).toBeNull()
      expect(productDetails('MOD00017', { now: 0 })).toBeNull()
    })
  })
})

// «Usar en la tienda» on a product (doco.workspaces.product_equipo): the sheet
// asks the store, which piece (its serial number on a product that has them,
// else how many), who uses it and what for, says what stays for sale, and
// sends one request that a retry repeats with the same id. Never a sale.
describe('productoEquipo', () => {
  beforeAll(() => useStubs('productoEquipo'))

  const mostrador = () => ({
    warehouse: 'Hidalgo - T',
    label: 'Hidalgo',
    actual_qty: 5,
  })

  const bodega = () => ({
    warehouse: 'Bodega - T',
    label: 'Bodega',
    actual_qty: 1,
  })

  const ACTION = {
    key: 'equipo',
    label: 'Usar en la tienda',
    enabled: true,
    people: [
      { employee: 'HR-EMP-1', name: 'Tere' },
      { employee: 'HR-EMP-2', name: 'Jenni' },
    ],
  }

  const TABLETS = {
    serials: {
      rows: [
        { serial: 'R8YX708GSQP', warehouse: 'Hidalgo - T' },
        { serial: 'R8YX708GZZZ', warehouse: 'Hidalgo - T' },
        { serial: 'R8YX708BODE', warehouse: 'Bodega - T' },
      ],
    },
  }

  describe('equipo helpers', () => {
    it('says what is missing before it can be sent', () => {
      expect(equipoProblem({ qty: 1, max: 2 })).toBe('')
      expect(equipoProblem({ qty: 0, max: 2, serial: true })).toBe(
        'Elige el número de serie de la pieza.',
      )
      expect(equipoProblem({ qty: null, max: 2 })).toBe(
        'Escribe cuántas piezas se quedan en la tienda.',
      )
      expect(equipoProblem({ qty: 3, max: 2 })).toBe(
        'Hay 2: no puedes tomar más.',
      )
      expect(equipoProblem({ qty: 1, max: 2, lots: true, batch: '' })).toBe(
        'Elige el lote.',
      )
    })

    it('sends what Doco asks for', () => {
      expect(
        equipoPayload({
          item: 'TAB',
          warehouse: 'Hidalgo - T',
          qty: 1,
          serials: ['R8YX708GSQP'],
          batch: '',
          custodian: 'HR-EMP-1',
          note: ' Mostrador ',
          requestId: 'r1',
        }),
      ).toEqual({
        request_id: 'r1',
        item: 'TAB',
        warehouse: 'Hidalgo - T',
        qty: 1,
        serials: ['R8YX708GSQP'],
        batch: '',
        custodian: 'HR-EMP-1',
        note: 'Mostrador',
      })
    })

    it('says what happened: equipment, not a sale, and who uses it', () => {
      const one = equipoDone({
        qty: 1,
        uom: 'Nos',
        store: 'Hidalgo',
        custodian: 'Tere',
        assets: [{ asset: 'ACC-ASS-1', serial: 'R8YX708GSQP' }],
      })
      expect(one).toEqual({
        toast: 'Ya es equipo de la tienda',
        text: 'SN R8YX708GSQP salió de Hidalgo como equipo de la tienda, no como venta. Lo usa Tere.',
        link: 'Ver el activo',
        asset: 'ACC-ASS-1',
      })
      const two = equipoDone({
        qty: 2,
        store: 'Hidalgo',
        assets: [{ asset: 'A1' }, { asset: 'A2' }],
      })
      expect(two.text).toBe(
        '2 piezas salió de Hidalgo como equipo de la tienda, no como venta.',
      )
      expect(two.link).toBe('')
      expect(two.asset).toBe('')
    })
  })

  const server = { requests: [], replies: [] }

  const answer = (message) => ({ ok: true, status: 200, data: { message } })

  const refusal = (text, status = 417) => ({
    ok: false,
    status,
    data: {
      exc_type: 'ValidationError',
      _server_messages: JSON.stringify([JSON.stringify({ message: text })]),
    },
  })

  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  let app, root

  function mount(props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const events = { saved: [], refresh: 0 }
    const bound = reactive({
      open: true,
      item: 'TAB',
      itemName: 'Samsung Tab A9',
      uom: 'Nos',
      rows: [mostrador(), bodega()],
      store: '',
      action: ACTION,
      units: TABLETS,
      serial: true,
      lots: false,
      ...props,
    })
    app = createApp({
      render: () =>
        h(EquipoSheet, {
          ...bound,
          'onUpdate:open': (value) => (bound.open = value),
          onSaved: (result) => events.saved.push(result),
          onRefresh: () => events.refresh++,
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    return { bound, events }
  }

  const find = (selector) => root.querySelector(selector)

  const all = (selector) => [...root.querySelectorAll(selector)]

  const text = (selector) =>
    find(selector)?.textContent.replace(/\s+/g, ' ').trim()

  async function type(input, value) {
    input.value = value
    input.dispatchEvent(new Event('input'))
    await flush()
  }

  async function tap(selector) {
    find(selector).click()
    await flush()
  }

  const sent = () =>
    server.requests
      .filter((request) => request.url.endsWith('product_equipo.register'))
      .map((request) => request.body)

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        server.requests.push({ url, body: JSON.parse(init.body) })
        const reply = server.replies.shift()
        if (reply === 'offline') throw new TypeError('Failed to fetch')
        return {
          ok: reply.ok,
          status: reply.status,
          json: async () => reply.data,
        }
      }),
    )
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
    vi.unstubAllGlobals()
    server.requests = []
    server.replies = []
  })

  describe('EquipoSheet', () => {
    it('asks which tablet by its serial number in the fullest store', async () => {
      mount()
      await flush()
      expect(text('h2')).toBe('Usar en la tienda')
      expect(text('[data-subtitle]')).toBe('Samsung Tab A9')
      expect(
        all('[data-chips="equipo-tienda"] button').map((b) => b.textContent),
      ).toEqual(['Hidalgo 5 pzas', 'Bodega 1 pza'])
      expect(
        all('[data-equipo-serie]').map((b) => b.textContent.trim()),
      ).toEqual(['R8YX708GSQP', 'R8YX708GZZZ'])
      expect(find('input[data-equipo-qty]')).toBeNull()
      expect(find('[data-actions] button').disabled).toBe(true)
      expect(text('[data-equipo-falta]')).toBe(
        'Elige el número de serie de la pieza.',
      )
    })

    it('sends the serial, who uses it and what for, then closes and hands the answer over', async () => {
      const { bound, events } = mount()
      await flush()
      all('[data-equipo-serie]')[0].click()
      await flush()
      expect(text('[data-equipo-efecto]')).toBe(
        'Sale del inventario a su costo y queda como equipo de la tienda. Quedan 4 pzas para vender en Hidalgo.',
      )
      await type(find('[data-equipo-quien]'), 'HR-EMP-1')
      await type(find('[data-equipo-nota]'), 'Tableta del mostrador')
      const done = {
        qty: 1,
        store: 'Hidalgo',
        left: 4,
        custodian: 'Tere',
        assets: [{ asset: 'ACC-ASS-1', serial: 'R8YX708GSQP' }],
      }
      server.replies.push(answer(done))
      await tap('[data-actions] button')
      expect(sent()).toHaveLength(1)
      expect(sent()[0]).toMatchObject({
        item: 'TAB',
        warehouse: 'Hidalgo - T',
        qty: 1,
        serials: ['R8YX708GSQP'],
        custodian: 'HR-EMP-1',
        note: 'Tableta del mostrador',
      })
      expect(sent()[0].request_id).toBeTruthy()
      expect(bound.open).toBe(false)
      expect(events.saved).toEqual([done])
    })

    it('without serial numbers asks how many and never more than there is', async () => {
      mount({ serial: false, units: null, store: 'Bodega - T' })
      await flush()
      expect(find('input[data-equipo-qty]').value).toBe('1')
      expect(find('[data-equipo-mas]').disabled).toBe(true)
      await type(find('input[data-equipo-qty]'), '2')
      expect(find('[data-actions] button').disabled).toBe(true)
      expect(text('[data-equipo-falta]')).toBe('Hay 1: no puedes tomar más.')
    })

    it('keeps the pick through a refusal, says why and asks the page to reload', async () => {
      const { bound, events } = mount()
      await flush()
      all('[data-equipo-serie]')[1].click()
      await flush()
      server.replies.push(refusal('R8YX708GZZZ ya no está en Hidalgo.'))
      await tap('[data-actions] button')
      expect(bound.open).toBe(true)
      expect(text('[data-equipo-error]')).toBe(
        'R8YX708GZZZ ya no está en Hidalgo.',
      )
      expect(events.refresh).toBe(1)
      expect(all('[data-equipo-serie]')[1].getAttribute('aria-checked')).toBe(
        'true',
      )
    })

    it('repeats the same request after an answer that never came', async () => {
      mount()
      await flush()
      all('[data-equipo-serie]')[0].click()
      await flush()
      server.replies.push('offline')
      await tap('[data-actions] button')
      expect(text('[data-equipo-error]')).toContain(
        'We do not know if it was saved',
      )
      server.replies.push(answer({ assets: [] }))
      await tap('[data-actions] button')
      const [first, second] = sent()
      expect(second.request_id).toBe(first.request_id)
    })
  })
})

// «Registrar merma» on a product (doco.workspaces.product_merma): the sheet
// asks the store, how many (the serial numbers on a product that has them),
// the motivo and what happened, says what will be left, and sends one request
// that a retry repeats with the same id. The helpers put it in words.
describe('productoMerma', () => {
  beforeAll(() => useStubs('productoMerma'))

  const centro = () => ({
    warehouse: 'Centro - T',
    label: 'Centro',
    actual_qty: 2,
  })

  const bodega = () => ({
    warehouse: 'Bodega - T',
    label: 'Bodega',
    actual_qty: 9,
  })

  const vacia = () => ({
    warehouse: 'Norte - T',
    label: 'Norte',
    actual_qty: 0,
  })

  const ACTION = {
    key: 'merma',
    label: 'Registrar merma',
    enabled: true,
    mode: 'confirm',
    reasons: [
      { key: 'danado', label: 'Dañado' },
      { key: 'caducado', label: 'Caducado' },
      { key: 'perdida', label: 'Robo o pérdida' },
      { key: 'otro', label: 'Otro' },
    ],
  }

  describe('merma helpers', () => {
    it('offers the stores that have pieces, the fullest first', () => {
      expect(
        mermaStores([centro(), vacia(), bodega()]).map((row) => row.label),
      ).toEqual(['Bodega', 'Centro'])
      expect(mermaStores(null)).toEqual([])
    })

    it('reads the serial numbers and lots of one store', () => {
      const units = {
        serials: {
          rows: [
            { serial: 'IMEI-1', warehouse: 'Centro - T' },
            { serial: 'IMEI-2', warehouse: 'Bodega - T' },
          ],
        },
        batches: {
          rows: [
            { batch: 'L-1', warehouse: 'Centro - T', qty: 4, expired: true },
          ],
        },
      }
      expect(mermaUnits(units, 'Centro - T')).toEqual({
        serials: ['IMEI-1'],
        batches: [
          { batch: 'L-1', warehouse: 'Centro - T', qty: 4, expired: true },
        ],
      })
      expect(mermaUnits(null, 'Centro - T')).toEqual({
        serials: [],
        batches: [],
      })
    })

    it('takes pieces above zero only', () => {
      expect(mermaQty('2')).toBe(2)
      expect(mermaQty('1.5')).toBe(1.5)
      expect(mermaQty('0')).toBeNull()
      expect(mermaQty('')).toBeNull()
      expect(mermaQty('dos')).toBeNull()
    })

    it('says what is missing before it can be sent', () => {
      const ok = { qty: 1, max: 2, reason: 'danado', note: '' }
      expect(mermaProblem(ok)).toBe('')
      expect(mermaProblem({ ...ok, qty: null })).toBe(
        'Escribe cuántas piezas se dan de baja.',
      )
      expect(mermaProblem({ ...ok, qty: 3 })).toBe(
        'Hay 2: no puedes dar de baja más.',
      )
      expect(mermaProblem({ ...ok, reason: 'otro' })).toBe('Escribe qué pasó.')
      expect(mermaProblem({ ...ok, reason: 'otro', note: 'Muestra' })).toBe('')
      expect(mermaProblem({ ...ok, qty: 0, serial: true })).toBe(
        'Elige los números de serie que se dan de baja.',
      )
      expect(mermaProblem({ ...ok, lots: true, batch: '' })).toBe(
        'Elige el lote.',
      )
    })

    it('sends what Doco asks for', () => {
      expect(
        mermaPayload({
          item: 'MICA',
          warehouse: 'Centro - T',
          qty: 2,
          reason: 'danado',
          note: ' Se cayó ',
          serials: [],
          batch: '',
          requestId: 'r1',
        }),
      ).toEqual({
        request_id: 'r1',
        item: 'MICA',
        warehouse: 'Centro - T',
        qty: 2,
        reason: 'danado',
        note: 'Se cayó',
        serials: null,
        batch: '',
      })
    })

    it('says what happened: out of stock now, or a draft that waits', () => {
      const done = { qty: 2, uom: 'Nos', store: 'Centro', left: 8 }
      expect(mermaDone({ ...done, confirmed: true })).toEqual({
        toast: 'Merma registrada',
        text: 'Merma registrada: 2 pzas menos en Centro. Quedan 8.',
        link: 'Ver la salida',
      })
      expect(mermaDone({ ...done, confirmed: true, left: 1 }).text).toBe(
        'Merma registrada: 2 pzas menos en Centro. Queda 1.',
      )
      const draft = mermaDone({ ...done, confirmed: false, left: 10 })
      expect(draft.toast).toBe('Merma guardada como borrador')
      expect(draft.text).toContain('la existencia baja cuando la confirma')
      expect(draft.link).toBe('Abrir borrador')
    })
  })

  // The Productos service answers through fetch (useCompras.comprasApi).
  const server = { requests: [], replies: [] }

  const answer = (message) => ({ ok: true, status: 200, data: { message } })

  const refusal = (text, status = 417) => ({
    ok: false,
    status,
    data: {
      exc_type: 'ValidationError',
      _server_messages: JSON.stringify([JSON.stringify({ message: text })]),
    },
  })

  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  let app, root

  function mount(props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const events = { saved: [], refresh: 0 }
    const bound = reactive({
      open: true,
      item: 'MICA',
      itemName: 'Mica iPhone 11',
      uom: 'Nos',
      rows: [centro(), bodega(), vacia()],
      store: '',
      action: ACTION,
      units: null,
      serial: false,
      lots: false,
      ...props,
    })
    app = createApp({
      render: () =>
        h(MermaSheet, {
          ...bound,
          'onUpdate:open': (value) => (bound.open = value),
          onSaved: (result) => events.saved.push(result),
          onRefresh: () => events.refresh++,
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    return { bound, events }
  }

  const find = (selector) => root.querySelector(selector)

  const all = (selector) => [...root.querySelectorAll(selector)]

  const text = (selector) =>
    find(selector)?.textContent.replace(/\s+/g, ' ').trim()

  async function type(input, value) {
    input.value = value
    input.dispatchEvent(new Event('input'))
    await flush()
  }

  async function tap(selector) {
    find(selector).click()
    await flush()
  }

  const sent = () =>
    server.requests
      .filter((request) => request.url.endsWith('product_merma.register'))
      .map((request) => request.body)

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        server.requests.push({ url, body: JSON.parse(init.body) })
        const reply = server.replies.shift()
        if (reply === 'offline') throw new TypeError('Failed to fetch')
        return {
          ok: reply.ok,
          status: reply.status,
          json: async () => reply.data,
        }
      }),
    )
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
    vi.unstubAllGlobals()
    server.requests = []
    server.replies = []
  })

  describe('MermaSheet', () => {
    it('starts on the fullest store with one damaged piece and says what is left', async () => {
      mount()
      await flush()
      expect(text('h2')).toBe('Registrar merma')
      expect(text('[data-subtitle]')).toBe('Mica iPhone 11')
      // Only the stores with pieces, each with how many.
      expect(
        all('[data-chips="merma-tienda"] button').map((b) => b.textContent),
      ).toEqual(['Bodega 9 pzas', 'Centro 2 pzas'])
      expect(
        find('[data-chip="Bodega - T"]').getAttribute('aria-pressed'),
      ).toBe('true')
      expect(find('input[data-merma-qty]').value).toBe('1')
      expect(find('[data-chip="danado"]').getAttribute('aria-pressed')).toBe(
        'true',
      )
      expect(text('[data-merma-hay]')).toBe('Hay 9 pzas en Bodega')
      expect(text('[data-merma-efecto]')).toBe(
        'Sale del inventario ahora. Quedan 8 pzas en Bodega.',
      )
      expect(find('[data-actions] button').disabled).toBe(false)
    })

    it('opens on the store whose row asked for it, and never lets more out than it has', async () => {
      mount({ store: 'Centro - T' })
      await flush()
      expect(
        find('[data-chip="Centro - T"]').getAttribute('aria-pressed'),
      ).toBe('true')
      await tap('[data-merma-mas]')
      expect(find('input[data-merma-qty]').value).toBe('2')
      expect(find('[data-merma-mas]').disabled).toBe(true)
      await type(find('input[data-merma-qty]'), '3')
      expect(find('[data-actions] button').disabled).toBe(true)
      // The disabled button has its sentence beside it.
      expect(text('[data-merma-falta]')).toBe(
        'Hay 2: no puedes dar de baja más.',
      )
      expect(find('[data-merma-efecto]')).toBeNull()
    })

    it('sends the store, the pieces and the motivo, then closes and hands the answer over', async () => {
      const { bound, events } = mount({ store: 'Centro - T' })
      await flush()
      await tap('[data-merma-mas]')
      await tap('[data-chip="perdida"]')
      await type(find('[data-merma-nota]'), 'No aparecen')
      const done = {
        entry: 'MAT-STE-1',
        confirmed: true,
        qty: 2,
        left: 0,
        store: 'Centro',
      }
      server.replies.push(answer(done))
      await tap('[data-actions] button')
      expect(sent()).toHaveLength(1)
      expect(sent()[0]).toMatchObject({
        item: 'MICA',
        warehouse: 'Centro - T',
        qty: 2,
        reason: 'perdida',
        note: 'No aparecen',
        serials: null,
        batch: '',
      })
      expect(sent()[0].request_id).toBeTruthy()
      expect(bound.open).toBe(false)
      expect(events.saved).toEqual([done])
    })

    it('«Otro» waits for what happened', async () => {
      mount()
      await flush()
      await tap('[data-chip="otro"]')
      expect(find('[data-actions] button').disabled).toBe(true)
      expect(text('[data-merma-falta]')).toBe('Escribe qué pasó.')
      await type(find('[data-merma-nota]'), 'Se regaló de muestra')
      expect(find('[data-actions] button').disabled).toBe(false)
    })

    it('keeps what was typed through a refusal, says why and asks the page to reload', async () => {
      const { bound, events } = mount({ store: 'Centro - T' })
      await flush()
      server.replies.push(refusal('En Centro hay 0: no puedes dar de baja 1.'))
      await tap('[data-actions] button')
      expect(bound.open).toBe(true)
      expect(text('[data-merma-error]')).toBe(
        'En Centro hay 0: no puedes dar de baja 1.',
      )
      expect(events.refresh).toBe(1)
      expect(events.saved).toEqual([])
      expect(find('input[data-merma-qty]').value).toBe('1')
    })

    it('repeats the same request after an answer that never came, so it is not written off twice', async () => {
      mount({ store: 'Centro - T' })
      await flush()
      server.replies.push('offline')
      await tap('[data-actions] button')
      expect(text('[data-merma-error]')).toContain(
        'We do not know if it was saved',
      )
      server.replies.push(answer({ entry: 'MAT-STE-1', confirmed: true }))
      await tap('[data-actions] button')
      const [first, second] = sent()
      expect(second.request_id).toBe(first.request_id)
    })

    it('a serial product gives up the serial numbers ticked, in the store shown', async () => {
      mount({
        serial: true,
        rows: [centro()],
        units: {
          serials: {
            rows: [
              { serial: 'IMEI-1', warehouse: 'Centro - T' },
              { serial: 'IMEI-2', warehouse: 'Centro - T' },
              { serial: 'IMEI-9', warehouse: 'Bodega - T' },
            ],
          },
        },
      })
      await flush()
      // One store: no chips to pick it. No stepper: the serials are the count.
      expect(find('[data-chips="merma-tienda"]')).toBeNull()
      expect(find('input[data-merma-qty]')).toBeNull()
      expect(
        all('[data-merma-serie]').map((b) => b.textContent.trim()),
      ).toEqual(['IMEI-1', 'IMEI-2'])
      expect(find('[data-actions] button').disabled).toBe(true)
      expect(text('[data-merma-falta]')).toBe(
        'Elige los números de serie que se dan de baja.',
      )
      all('[data-merma-serie]')[1].click()
      await flush()
      expect(all('[data-merma-serie]')[1].getAttribute('aria-checked')).toBe(
        'true',
      )
      expect(text('[data-merma-efecto]')).toBe(
        'Sale del inventario ahora. Queda 1 pza en Centro.',
      )
      server.replies.push(answer({ entry: 'MAT-STE-2', confirmed: true }))
      await tap('[data-actions] button')
      expect(sent()[0]).toMatchObject({ qty: 1, serials: ['IMEI-2'] })
    })

    it('a product with lots asks which one and takes at most what it holds', async () => {
      mount({
        lots: true,
        rows: [bodega()],
        units: {
          batches: {
            rows: [
              {
                batch: 'L-1',
                warehouse: 'Bodega - T',
                qty: 3,
                expiry: '2026-10-01',
                expired: true,
              },
              {
                batch: 'L-2',
                warehouse: 'Bodega - T',
                qty: 6,
                expiry: null,
                expired: false,
              },
            ],
          },
        },
      })
      await flush()
      expect(find('[data-actions] button').disabled).toBe(true)
      all('[data-merma-lote]')[0].click()
      await flush()
      // An expired lot is why it is written off.
      expect(find('[data-chip="caducado"]').getAttribute('aria-pressed')).toBe(
        'true',
      )
      expect(text('[data-merma-hay]')).toBe('Hay 3 pzas en el lote L-1')
      server.replies.push(answer({ entry: 'MAT-STE-3', confirmed: true }))
      await tap('[data-actions] button')
      expect(sent()[0]).toMatchObject({
        qty: 1,
        batch: 'L-1',
        reason: 'caducado',
      })
    })

    it('tells who cannot confirm that it stays a draft', async () => {
      mount({ action: { ...ACTION, mode: 'draft' } })
      await flush()
      expect(text('[data-merma-efecto]')).toBe(
        'Queda como borrador: la existencia baja cuando lo confirma quien administra el inventario.',
      )
    })
  })
})

// Ctrl+K and Ctrl+G find products, serial numbers (IMEI) and batches
// (doco.workspaces.products.palette), and the rows the shell filters itself
// follow the shell's search rule: every word, any order, no accents.
describe('productosPalette', () => {
  beforeAll(() => useStubs('productosPalette'))

  const screen = {
    name: 'MOD00016',
    title: 'Pantalla SM A05 ORI',
    item_group: 'Pantallas y Displays',
    uom: 'Nos',
    stock_item: true,
    price: { rate: 450, currency: 'MXN' },
    stock: { qty: 3, projected: 3, stores: 1 },
  }

  const serial = {
    kind: 'serial',
    name: '356938035643809',
    item_code: 'CEL-A05',
    item_name: 'Samsung A05',
    status: 'Delivered',
    status_label: 'Entregada',
    warehouse: null,
    warranty_until: null,
  }

  beforeEach(() => {
    globalThis.__ = (text, args) =>
      args ? text.replace(/{(\d+)}/g, (_, i) => args[i]) : text
    state.call.mockReset()
    // No product list on the device unless a test reads one.
    const kept = new Map()
    _resetProductIndex({
      get: async (key) => kept.get(key),
      set: async (key, value) => void kept.set(key, value),
      clear: async () => void kept.clear(),
    })
  })

  describe('productosItems', () => {
    it('a product reads its group, price and stock and opens its page', () => {
      const [row] = productosItems({ items: [screen] }, 'pan sm a05')
      expect(row).toMatchObject({
        group: 'registros',
        title: 'Pantalla SM A05 ORI',
        href: '/productos/MOD00016',
      })
      expect(row.subtitle).toContain('Producto · Pantallas y Displays · $450')
      expect(row.subtitle).toContain('in stock')
    })

    it('stock this worker cannot read is never «agotado»', () => {
      const [row] = productosItems(
        { items: [{ ...screen, stock: null }] },
        'pantalla',
      )
      expect(row.subtitle).not.toMatch(/stock/i)
    })

    it('a serial says its product and state, then its history in Taller', () => {
      const rows = productosItems(
        { units: [serial], items: [], checked: true },
        serial.name,
        { taller: true },
      )
      expect(rows.map((row) => [row.group, row.title])).toEqual([
        ['registros', `Serial ${serial.name}`],
        ['acciones', `Device history of ${serial.name}`],
      ])
      expect(rows[0]).toMatchObject({
        subtitle: 'Samsung A05 · Entregada',
        href: '/productos/CEL-A05',
      })
      expect(rows[1].external).toBe(`/taller/imei?identifier=${serial.name}`)
    })

    it('a batch says its quantity and that it expired', () => {
      const [row] = productosItems(
        {
          units: [
            {
              kind: 'batch',
              name: 'L2024-07',
              item_code: 'JARABE',
              item_name: 'Jarabe',
              qty: 12,
              expiry: '2020-01-01',
              expired: true,
            },
          ],
          checked: true,
        },
        'L2024-07',
      )
      expect(row).toMatchObject({
        title: 'Batch L2024-07',
        href: '/productos/JARABE',
      })
      expect(row.subtitle).toMatch(/^Jarabe · 12 · Expired on \S/)
    })

    it('a code nothing has says so and offers where to look next', () => {
      const lookup = { units: [], items: [], checked: true }
      const [taller] = productosItems(lookup, 'ZX123456', { taller: true })
      expect(taller).toMatchObject({
        title: 'No serial or batch «ZX123456»',
        external: '/taller/imei?identifier=ZX123456',
      })
      const [alone] = productosItems(lookup, 'ZX123456')
      expect(alone.href).toBe('/productos?q=ZX123456')
      // A name is never «not found»: it was not looked up as a code.
      expect(productosItems({ items: [], checked: false }, 'pantalla')).toEqual(
        [],
      )
    })

    it('a full page of products offers the whole Productos list', () => {
      const items = Array.from({ length: 5 }, (_, i) => ({
        ...screen,
        name: `MOD${i}`,
      }))
      const rows = productosItems({ items }, 'pantalla sm')
      expect(rows.at(-1)).toMatchObject({
        group: 'acciones',
        href: '/productos?q=pantalla%20sm',
      })
      expect(productosItems({ items: [screen] }, 'pantalla sm')).toHaveLength(1)
    })
  })

  describe('the shell palette', () => {
    const boot = (modules) => ({
      user: { name: 'ana@example.test', full_name: 'Ana López' },
      modules,
    })
    async function rows(raw, modules) {
      const providers = createShellProviders({
        boot: ref(boot(modules)),
        modules: ref([]),
      })
      const q = parsePaletteQuery(raw)
      const states = await federatedSearch(providersFor(providers, q), q, {
        signal: new AbortController().signal,
        onUpdate() {},
      })
      return orderPaletteSections(groupPaletteItems(states)).flatMap(
        (section) =>
          section.items.map((item) => `${section.group}/${item.title}`),
      )
    }

    it('«pan sm a05» asks Productos and lists the screen as a record', async () => {
      state.call.mockImplementation(async (method, args) => {
        if (method === 'doco.workspaces.products.palette') {
          expect(args).toEqual({ q: 'pan sm a05' })
          return { items: [screen], units: [], checked: false }
        }
        return []
      })
      const found = await rows('pan sm a05', {
        productos: { key: 'productos', enabled: true, capabilities: {} },
      })
      expect(found[0]).toBe('registros/Pantalla SM A05 ORI')
    })

    describe('with the product list on the device', () => {
      const modules = {
        productos: { key: 'productos', enabled: true, capabilities: {} },
      }
      const index = {
        stamp: 's1',
        complete: true,
        rows: [
          [
            'MOD00016',
            'Pantalla SM A05 ORI',
            'Pantallas y Displays',
            'Samsung',
          ],
          ['MOD00017', 'Pantalla SM A05S ORI', 'Pantallas y Displays', null],
          ['IPN000180', 'Case Samsung A05 Rosa', 'Fundas y Carcasas', null],
        ],
        barcodes: [],
      }
      const server = (palette) =>
        state.call.mockImplementation(async (method, args) => {
          if (method === 'doco.workspaces.products.palette_index') return index
          if (method === 'doco.workspaces.products.palette')
            return palette(args)
          return []
        })
      const known = (raw) => {
        const providers = createShellProviders({
          boot: ref(boot(modules)),
          modules: ref([]),
        })
        const q = parsePaletteQuery(raw)
        return instantRows(providersFor(providers, q), q)
      }

      it('the rows are there on the keystroke, before any answer', async () => {
        server(() => new Promise(() => {}))
        expect(known('pan sm a05').has('productos')).toBe(false)
        await loadProductIndex()
        state.call.mockClear()
        const rows = known('pan sm a05').get('productos')
        expect(
          rows.map((row) => [row.source, row.id, row.title, row.subtitle]),
        ).toEqual([
          [
            'productos',
            'item:MOD00016',
            'Pantalla SM A05 ORI',
            'Producto · Pantallas y Displays',
          ],
          [
            'productos',
            'item:MOD00017',
            'Pantalla SM A05S ORI',
            'Producto · Pantallas y Displays',
          ],
        ])
        expect(rows[0].href).toBe('/productos/MOD00016')
        expect(state.call).not.toHaveBeenCalled()
        // Only Productos knows before asking, and one letter is not a search.
        expect([...known('pan sm a05').keys()]).toEqual(['productos'])
        expect(known('p').has('productos')).toBe(false)
        expect(known('').has('productos')).toBe(false)
      })

      it('the server is asked for those rows only, and its answer stays', async () => {
        const asked = []
        server((args) => {
          asked.push(args)
          return { items: [screen], units: [], checked: false, stamp: 's1' }
        })
        await loadProductIndex()
        const found = await rows('pan sm a05', modules)
        expect(asked).toEqual([
          { q: 'pan sm a05', names: ['MOD00016', 'MOD00017'], stamp: 's1' },
        ])
        expect(found[0]).toBe('registros/Pantalla SM A05 ORI')
        // The next keystroke shows the price and stock just answered, at once.
        const [row] = known('pan sm a0').get('productos')
        expect(row.subtitle).toContain('$450')
        expect(row.subtitle).toContain('in stock')
      })

      it('a serial number is still looked up when no product matches', async () => {
        const asked = []
        server((args) => {
          asked.push(args)
          return { items: [], units: [serial], checked: true, stamp: 's1' }
        })
        await loadProductIndex()
        expect(known(serial.name).get('productos')).toEqual([])
        const found = await rows(serial.name, modules)
        expect(asked).toEqual([{ q: serial.name, names: [], stamp: 's1' }])
        expect(found).toContain(`registros/Serial ${serial.name}`)
      })

      it('an answer with another stamp reads the list again', async () => {
        server(() => ({ items: [], units: [], checked: false, stamp: 's2' }))
        await loadProductIndex()
        state.call.mockClear()
        await rows('pan sm a05', modules)
        expect(
          state.call.mock.calls.filter(
            ([method]) => method === 'doco.workspaces.products.palette_index',
          ),
        ).toHaveLength(1)
      })

      it('a full page offers the whole Productos list at once', async () => {
        index.rows = Array.from({ length: 6 }, (_, i) => [
          `MOD${i}`,
          `Pantalla SM A0${i}`,
          'Pantallas',
          null,
        ])
        server(() => new Promise(() => {}))
        await loadProductIndex()
        const rows = known('pantalla sm').get('productos')
        expect(rows.filter((row) => row.group === 'registros')).toHaveLength(5)
        expect(rows.at(-1)).toMatchObject({
          group: 'acciones',
          href: '/productos?q=pantalla%20sm',
        })
      })
    })

    it('without Productos the server is not asked', async () => {
      state.call.mockResolvedValue([])
      await rows('pan sm a05', {})
      expect(state.call).not.toHaveBeenCalledWith(
        'doco.workspaces.products.palette',
        expect.anything(),
      )
    })

    it('places match every word in any order and without accents', async () => {
      state.call.mockResolvedValue([])
      const modules = {
        cobranza: { key: 'cobranza', enabled: true, capabilities: {} },
        garantias: { key: 'garantias', enabled: true, capabilities: {} },
      }
      expect(await rows('cob venc', modules)).toContain(
        'ir_a/Cobranza › Vencidas',
      )
      expect(await rows('vencidas cobranza', modules)).toContain(
        'ir_a/Cobranza › Vencidas',
      )
      expect(await rows('garantias nuevas', modules)).toContain(
        'ir_a/Garantías › Nuevas',
      )
    })
  })

  describe('statesToShow', () => {
    const row = (title, subtitle = '') => ({ id: title, title, subtitle })
    const known = new Map([['productos', [row('Pantalla SM A05 ORI')]]])
    const last = [
      { key: 'productos', status: 'done', items: [row('Pantalla vieja')] },
      {
        key: 'contactos',
        status: 'done',
        items: [row('Pancho López'), row('Ana Ruiz')],
      },
    ]
    const shown = (status, map = known) =>
      Object.fromEntries(
        statesToShow(
          [
            { key: 'productos', status, items: [] },
            { key: 'contactos', status, items: [] },
          ],
          last,
          map,
          'pan',
        ).map((state) => [state.key, state.items.map((item) => item.title)]),
      )

    it('a provider still asking shows what the device knows, else what still matches', () => {
      for (const status of ['loading', 'slow'])
        expect(shown(status)).toEqual({
          productos: ['Pantalla SM A05 ORI'],
          contactos: ['Pancho López'],
        })
      // No list on the device: the last rows that still match, as before.
      expect(shown('loading', new Map()).productos).toEqual(['Pantalla vieja'])
    })

    it('an answer replaces both', () => {
      const answered = [
        { key: 'productos', status: 'done', items: [row('Pantalla SM A05S')] },
      ]
      expect(statesToShow(answered, last, known, 'pan')).toEqual(answered)
      // The device knowing of nothing is an answer while asking too.
      expect(shown('loading', new Map([['productos', []]])).productos).toEqual(
        [],
      )
    })

    it('a failed request keeps the rows the device knows, and only those', () => {
      expect(shown('error')).toEqual({
        productos: ['Pantalla SM A05 ORI'],
        contactos: [],
      })
    })
  })
})
