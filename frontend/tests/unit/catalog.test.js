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
import Commerce from '@/components/Inbox/CatalogCommerce.vue'
import Picker from '@/components/Inbox/CatalogProductPicker.vue'
import Review from '@/components/Inbox/CatalogCartReview.vue'
import {
  closingWithStore,
  DEFAULT_CAPTION,
  forChannel,
  itemValues,
  money,
  parsePrice,
  renderCaption,
  renderMessage,
} from '../../src/utils/catalogMessage.js'
import { progressOf, progressView } from '@/utils/catalogProgress'
import { splitButtons } from '@/components/assistant/assistantText'
import {
  mimeOf,
  partRanges,
  partTarget,
  sendEach,
  tokenOf,
  uploadCatalog,
} from '@/utils/catalogUpload'
import {
  ACTIVE_PAYMENTS,
  forgetCommand,
  localCommerceUrl,
  paymentCheckoutUrl,
  persistCommand,
  restoreCommand,
} from '@/components/Commerce/commerceState'
import { useStubs } from './helpers/mockSwitch.js'

const api = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      catalogCommerce: () => ({ call: (...args) => api.call(...args) }),
      catalogPicker: async () => {
        const { defineComponent } = await import('vue')
        return {
          call: vi.fn(async () => ({ id: 'TPL-1' })),
          createResource: () => ({
            data: [
              { name: 'QR-1', title: 'Saludo', body: 'Hola, te comparto 👇' },
            ],
            loading: false,
            submit() {},
          }),
          toast: { success: vi.fn(), error: vi.fn() },
          Dropdown: defineComponent({ render: () => null }),
        }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/components/Controls/Link.vue', () => ({
  __esModule: true,
  default: {
    props: ['modelValue', 'doctype', 'label', 'disabled', 'filters'],
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () =>
        h('label', [
          props.label,
          h('input', {
            value: props.modelValue,
            disabled: props.disabled,
            'data-doctype': props.doctype,
            onInput: (event) => emit('update:modelValue', event.target.value),
          }),
        ])
    },
  },
}))

// ── the mounted picker ─────────────────────────────────────────────────────
const inbox = vi.hoisted(() => ({ state: null }))

vi.mock('@/composables/salesDocs', () => ({ addItemsToQuotation: vi.fn() }))

vi.mock('@/composables/inbox', () => {
  const s = {
    catalogResults: reactive({ data: null, loading: false, error: null }),
    catalogQuery: ref('15 pro max'),
    catalogCtx: ref({
      reference_doctype: '',
      reference_name: '',
      channel: 'messenger',
      to: '990000000000001',
      customer_name: 'Ana López',
    }),
    catalogFilters: reactive({
      group: '',
      brand: '',
      inStock: true,
      onSale: false,
      priceMin: '',
      priceMax: '',
    }),
    catalogTemplates: reactive({ data: [], submit: vi.fn() }),
    salesDocsEnabled: ref(false),
    runCatalogSearch: vi.fn(),
    onCatalogQuery: vi.fn(),
    closeCatalog: vi.fn(),
    setComposerDraft: vi.fn(),
    sendCatalogItems: vi.fn(async () => ({ sent_count: 2, skipped: [] })),
    catalogStoreLink: vi.fn(async () => ({
      url: 'https://ventas.test/e/ab3cd5',
    })),
    catalogChannel: () => 'messenger',
  }
  inbox.state = s
  return s
})

describe('catalogCommerce', () => {
  beforeAll(() => useStubs('catalogCommerce'))

  const actor = 'seller@example.test'

  const conversation = () => ({
    name: 'conv-1',
    provider: 'WhatsApp',
    generation: 3,
    control_state: 'Human',
    human_owner: actor,
    send_available: true,
  })

  const context = () => ({
    available: true,
    catalog_id: 'catalog-1',
    account_name: 'Sucursal A',
    company: 'Empresa A',
    warehouse: 'Almacén A',
    capabilities: { catalog_message: true, product: true, product_list: true },
    carts: [],
  })

  const cart = () => ({
    name: 'cart-1',
    catalog_id: 'catalog-1',
    buyer_note: '<b>Nota original</b>',
    creation: '2026-09-26',
    lines: [
      {
        index: 0,
        item_code: 'ITEM-A',
        requested_quantity: '2',
        requested_price: '10.00',
        requested_currency: 'MXN',
      },
    ],
    line_count: 1,
  })

  const reviewed = () => ({
    review_token: 'review-1',
    currency: 'MXN',
    price_list: 'Venta',
    total: 24,
    can_create: true,
    issues: [],
    lines: [
      {
        index: 0,
        item_code: 'ITEM-A',
        item_name: 'Artículo A',
        requested_quantity: '2',
        requested_price: '10.00',
        requested_currency: 'MXN',
        quantity: 2,
        rate: 12,
        available_qty: 8,
        issues: ['price_changed'],
      },
    ],
  })

  const cleanups = []

  beforeEach(() => {
    api.call.mockReset()
  })

  afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

  async function flush() {
    for (let i = 0; i < 16; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  async function mount(component, values, translate = globalThis.__) {
    const props = reactive(values),
      el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = translate
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return { el, props }
  }

  async function input(el, value) {
    el.value = value
    el.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
  }

  async function submit(el) {
    const form = el.querySelector('form')
    if (form)
      form.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      )
    else button(el, 'Revisar precios').click()
    await flush()
  }

  function button(el, text) {
    return [...el.querySelectorAll('button')].find((b) =>
      b.textContent.includes(text),
    )
  }

  function calls(method) {
    return api.call.mock.calls.filter(([m]) => m.endsWith(method))
  }

  describe('catalog context and conversation authority', () => {
    it('explains a missing optional adapter without offering send or order creation', async () => {
      api.call.mockResolvedValue({
        available: false,
        reason_code: 'adapter_unavailable',
        capabilities: {},
        carts: [],
      })
      const { el } = await mount(Commerce, {
        conversation: conversation(),
        actor,
      })
      expect(el.textContent).toContain('no está instalado o no está disponible')
      expect(button(el, 'Compartir catálogo')).toBeUndefined()
      expect(el.querySelector('form')).toBeNull()
    })
    it('shows received carts before opening one and keeps Facebook capabilities separate', async () => {
      api.call.mockResolvedValue({
        ...context(),
        carts: [{ name: 'cart-1', line_count: 2, state: 'Pending' }],
      })
      const { el } = await mount(Commerce, {
        conversation: conversation(),
        actor,
      })
      expect(el.textContent).toContain('Carritos recibidos')
      expect(el.textContent).toContain('cart-1 · 2 líneas')
      expect(el.textContent).toContain(
        'Solo usa el catálogo de WhatsApp, no Facebook Shop ni Marketplace',
      )
      expect(calls('get_cart')).toHaveLength(0)
    })
    it('starts collapsed with one summary line and collapses again on a conversation switch', async () => {
      api.call.mockResolvedValue(context())
      const { el, props } = await mount(Commerce, {
        conversation: conversation(),
        actor,
      })
      const details = el.querySelector('details')
      expect(details.open).toBe(false)
      expect(el.querySelector('summary').textContent).toBe(
        'Catálogo y pedidos · Sin carritos recibidos',
      )
      el.querySelector('summary').click()
      await flush()
      expect(details.open).toBe(true)
      props.conversation = { ...conversation(), name: 'conv-2' }
      await flush()
      expect(details.open).toBe(false)
      expect(calls('get_context')).toHaveLength(2)
    })
    it('ignores a late context response after switching conversation', async () => {
      let old
      api.call.mockImplementation((method, args) =>
        args.conversation === 'conv-1'
          ? new Promise((resolve) => {
              old = resolve
            })
          : Promise.resolve({ ...context(), account_name: 'Sucursal B' }),
      )
      const { el, props } = await mount(Commerce, {
        conversation: conversation(),
        actor,
      })
      props.conversation = { ...conversation(), name: 'conv-2' }
      await flush()
      old({ ...context(), account_name: 'Sucursal A' })
      await flush()
      expect(el.textContent).toContain('Sucursal B')
      expect(el.textContent).not.toContain('Sucursal A')
    })
    it('does not describe a failed context request as an empty cart list and supports retry', async () => {
      api.call
        .mockRejectedValueOnce(new TypeError('Offline'))
        .mockResolvedValueOnce(context())
      const { el } = await mount(Commerce, {
        conversation: conversation(),
        actor,
      })
      expect(el.querySelector('[role="alert"]')).not.toBeNull()
      expect(el.textContent).not.toContain('Todavía no hay carritos')
      button(el, 'Actualizar catálogo').click()
      await flush()
      expect(el.textContent).toContain('Todavía no hay carritos')
    })
    it('keeps a catalog draft when closing and reopening the selector', async () => {
      api.call.mockResolvedValue(context())
      const { el } = await mount(Commerce, {
        conversation: conversation(),
        actor,
      })
      button(el, 'Compartir catálogo').click()
      await flush()
      await input(el.querySelector('textarea'), 'Conservar este borrador')
      button(el, 'Cerrar selector').click()
      await flush()
      button(el, 'Compartir catálogo').click()
      await flush()
      expect(el.querySelector('textarea').value).toBe('Conservar este borrador')
    })
  })

  describe('catalog native send', () => {
    it('associates each translated format label with its own selector and preserves the chosen message payload', async () => {
      api.call.mockImplementation(async (method) =>
        method.endsWith('get_products')
          ? {
              items: [{ item_code: 'ITEM-A', item_name: 'Cable' }],
              has_more: false,
            }
          : { name: 'intent-1', state: 'Queued' },
      )
      const pickerProps = {
        conversation: conversation(),
        context: context(),
        eligible: true,
      }
      const Pair = {
        render: () =>
          h('div', [h(Picker, pickerProps), h(Picker, pickerProps)]),
      }
      const { el } = await mount(Pair, {}, (text) =>
        text === 'Formato del mensaje' ? 'Message format' : globalThis.__(text),
      )
      const selects = [...el.querySelectorAll('select')]
      expect(selects).toHaveLength(2)
      for (const select of selects) {
        expect(select.labels).toHaveLength(1)
        expect(select.labels[0].textContent.trim()).toBe('Message format')
        expect(select.id).toBeTruthy()
        expect(select.labels[0].htmlFor).toBe(select.id)
        expect(select.labels[0].control).toBe(select)
      }
      expect(new Set(selects.map((select) => select.id)).size).toBe(2)
      selects[0].value = 'product'
      selects[0].dispatchEvent(new Event('change', { bubbles: true }))
      await flush()
      const first = el.querySelector('form')
      first.querySelector('input[type="checkbox"]').click()
      await input(first.querySelector('textarea'), 'Producto solicitado')
      first.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      )
      await flush()
      expect(calls('queue_catalog')).toHaveLength(1)
      expect(calls('queue_catalog')[0][1]).toMatchObject({
        conversation: 'conv-1',
        expected_generation: 3,
        kind: 'product',
        products: ['ITEM-A'],
        body: 'Producto solicitado',
      })
      expect(selects[1].value).toBe('catalog_message')
    })
    it('keeps the frozen UUID, generation and text across ambiguous responses', async () => {
      api.call
        .mockRejectedValueOnce(new TypeError('Lost response'))
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({ name: 'intent-1', state: 'Queued' })
      const pending = vi.fn(),
        queued = vi.fn()
      const { el, props } = await mount(Picker, {
        conversation: conversation(),
        context: context(),
        eligible: true,
        onPending: pending,
        onQueued: queued,
      })
      await input(el.querySelector('textarea'), 'Mira nuestro catálogo')
      await submit(el)
      const original = structuredClone(calls('queue_catalog')[0][1])
      expect(original).toMatchObject({
        conversation: 'conv-1',
        expected_generation: 3,
        kind: 'catalog_message',
        products: [],
        body: 'Mira nuestro catálogo',
      })
      expect(pending).toHaveBeenLastCalledWith(true)
      expect(el.querySelector('textarea').disabled).toBe(true)
      props.conversation.generation = 4
      props.eligible = false
      await submit(el)
      expect(button(el, 'Comprobar solicitud')).toBeDefined()
      await submit(el)
      expect(calls('queue_catalog').map(([, args]) => args)).toEqual([
        original,
        original,
        original,
      ])
      expect(queued).toHaveBeenCalledWith({ name: 'intent-1', state: 'Queued' })
      expect(pending).toHaveBeenLastCalledWith(false)
      expect(
        api.call.mock.calls.every(
          ([method]) => method === 'crm.api.catalog_commerce.queue_catalog',
        ),
      ).toBe(true)
    })
    it('uses selected canonical item codes and requires one item for product messages', async () => {
      api.call.mockImplementation(async (method) =>
        method.endsWith('get_products')
          ? {
              items: [
                {
                  item_code: 'ITEM CON ESPACIOS',
                  item_name: 'Artículo A',
                  rate: 12,
                  currency: 'MXN',
                  stock: 5,
                },
              ],
              has_more: false,
            }
          : { name: 'intent-1', state: 'Queued' },
      )
      const ctx = { ...context(), capabilities: { product: true } }
      const { el } = await mount(Picker, {
        conversation: conversation(),
        context: ctx,
        eligible: true,
      })
      expect(el.querySelector('button[type="submit"]').disabled).toBe(true)
      await input(el.querySelector('textarea'), 'Producto solicitado')
      el.querySelector('input[type="checkbox"]').click()
      await nextTick()
      await submit(el)
      expect(calls('queue_catalog')[0][1]).toMatchObject({
        kind: 'product',
        products: ['ITEM CON ESPACIOS'],
      })
    })
    it('requires list header and respects codepoint body and footer limits', async () => {
      api.call.mockResolvedValue({
        items: [{ item_code: 'A' }],
        has_more: false,
      })
      const { el } = await mount(Picker, {
        conversation: conversation(),
        context: { ...context(), capabilities: { product_list: true } },
        eligible: true,
      })
      el.querySelector('input[type="checkbox"]').click()
      const [header, footer] = el.querySelectorAll('input:not([type])')
      await input(el.querySelector('textarea'), '🙂'.repeat(1024))
      await submit(el)
      expect(calls('queue_catalog')).toHaveLength(0)
      expect(el.textContent).toContain('Escribe un título')
      await input(header, 'A'.repeat(61))
      expect(el.textContent).toContain('título admite hasta 60')
      await input(header, 'Selección')
      await input(footer, 'A'.repeat(61))
      expect(el.textContent).toContain('pie de mensaje admite hasta 60')
      await input(footer, '')
      expect(el.querySelector('button[type="submit"]').disabled).toBe(false)
      await input(el.querySelector('textarea'), '🙂'.repeat(1025))
      expect(el.querySelector('button[type="submit"]').disabled).toBe(true)
      await submit(el)
      expect(calls('queue_catalog')).toHaveLength(0)
    })
    it('cannot send without current human control even through a submitted form', async () => {
      const { el } = await mount(Picker, {
        conversation: conversation(),
        context: context(),
        eligible: false,
      })
      await input(el.querySelector('textarea'), 'Una respuesta válida')
      await submit(el)
      expect(calls('queue_catalog')).toHaveLength(0)
    })
    it('retains the draft but requires a fresh review after a definite denial', async () => {
      api.call.mockRejectedValue({ exc_type: 'PermissionError' })
      const refresh = vi.fn()
      const { el } = await mount(Picker, {
        conversation: conversation(),
        context: context(),
        eligible: true,
        onRefresh: refresh,
      })
      await input(el.querySelector('textarea'), 'Texto que se conserva')
      await submit(el)
      expect(el.querySelector('textarea').value).toBe('Texto que se conserva')
      expect(el.querySelector('textarea').disabled).toBe(false)
      expect(refresh).toHaveBeenCalled()
    })
  })

  describe('received cart review and draft order', () => {
    async function mountReview(review = reviewed()) {
      api.call.mockImplementation(async (method) => {
        if (method.endsWith('get_cart')) return cart()
        if (method.endsWith('review_cart')) return review
        throw new Error('unexpected method ' + method)
      })
      const mounted = await mount(Review, {
        name: 'cart-1',
        context: context(),
      })
      await input(
        mounted.el.querySelector('[data-doctype="Customer"]'),
        'Cliente A',
      )
      return mounted
    }
    it('shows the original request and every blocked line without making a partial order', async () => {
      const source = cart()
      source.lines.push({
        index: 1,
        item_code: 'UNKNOWN',
        requested_quantity: '1',
        requested_price: '999',
        requested_currency: 'USD',
      })
      source.line_count = 2
      const r = reviewed()
      r.can_create = false
      r.lines.push({
        index: 1,
        item_code: 'UNKNOWN',
        quantity: 1,
        issues: ['unknown_item', 'currency_mismatch'],
      })
      api.call.mockImplementation(async (method) =>
        method.endsWith('get_cart') ? source : r,
      )
      const { el } = await mount(Review, { name: 'cart-1', context: context() })
      await input(el.querySelector('[data-doctype="Customer"]'), 'Cliente A')
      await submit(el)
      expect(
        el.querySelectorAll('[aria-label="Todas las líneas solicitadas"] > li'),
      ).toHaveLength(2)
      expect(el.textContent).toContain('2 × 10.00 MXN')
      expect(el.textContent).toContain('1 × 999 USD')
      expect(el.textContent).toContain('no está identificado')
      expect(el.textContent).toContain('No se creará un pedido parcial')
      expect(button(el, 'Crear pedido borrador').disabled).toBe(true)
      expect(calls('create_order')).toHaveLength(0)
      expect(el.querySelector('b')).toBeNull()
      expect(el.textContent).toContain('<b>Nota original</b>')
    })
    it('requires an explicit customer and invalidates a review when commercial scope changes', async () => {
      const { el } = await mountReview()
      expect(el.querySelector('[data-doctype="CRM Deal"]').value).toBe('')
      await submit(el)
      expect(calls('review_cart')[0][1]).toEqual({
        name: 'cart-1',
        customer: 'Cliente A',
        company: 'Empresa A',
        warehouse: 'Almacén A',
        deal: null,
      })
      expect(button(el, 'Crear pedido borrador').disabled).toBe(false)
      await input(el.querySelector('[data-doctype="Company"]'), 'Empresa B')
      await flush()
      expect(el.querySelector('[data-doctype="Warehouse"]').value).toBe('')
      expect(button(el, 'Crear pedido borrador')).toBeUndefined()
      expect(button(el, 'Revisar precios').disabled).toBe(true)
    })
    it('rejects an incomplete review response even if can_create is true', async () => {
      const { el } = await mountReview({ ...reviewed(), lines: [] })
      await submit(el)
      expect(el.textContent).toContain('no incluye todas las líneas originales')
      expect(button(el, 'Crear pedido borrador').disabled).toBe(true)
    })
    it('shows received lines but blocks review when the cart line count is incomplete', async () => {
      api.call.mockResolvedValue({ ...cart(), line_count: 2 })
      const { el } = await mount(Review, { name: 'cart-1', context: context() })
      await input(el.querySelector('[data-doctype="Customer"]'), 'Cliente A')
      expect(el.textContent).toContain('2 × 10.00 MXN')
      expect(el.textContent).toContain(
        'No se pudo confirmar que llegaron todas',
      )
      expect(button(el, 'Revisar precios').disabled).toBe(true)
      await submit(el)
      expect(calls('review_cart')).toHaveLength(0)
    })
    it('reconciles an uncertain order with the same review token and request id', async () => {
      const { el } = await mountReview()
      await submit(el)
      api.call
        .mockRejectedValueOnce(new TypeError('Lost order response'))
        .mockResolvedValueOnce({
          sales_order: 'SO-001',
          sales_order_url: '/app/sales-order/SO-001',
          replayed: true,
        })
      button(el, 'Crear pedido borrador').click()
      await flush()
      const original = structuredClone(calls('create_order')[0][1])
      expect(el.querySelector('[data-doctype="Customer"]').disabled).toBe(true)
      button(el, 'Comprobar creación').click()
      await flush()
      expect(calls('create_order').map(([, args]) => args)).toEqual([
        original,
        original,
      ])
      expect(original.review_token).toBe('review-1')
      expect(el.textContent).toContain('Pedido vinculado: SO-001')
      expect(el.textContent).toContain('no acredita un pago')
      expect(el.querySelector('a').getAttribute('href')).toBe(
        '/app/sales-order/SO-001',
      )
    })
    it('continues the canonical cart order without hiding its original requested lines', async () => {
      api.call.mockImplementation((method) => {
        if (method.endsWith('get_cart'))
          return Promise.resolve({
            ...cart(),
            sales_order: 'SO-001',
            sales_order_url: '/app/sales-order/SO-001',
          })
        if (method === 'crm.api.commerce.get_context')
          return Promise.resolve({
            available: false,
            reason_code: 'erp_checkout_unavailable',
            orders: [],
            selected: null,
          })
        throw new Error(`Unexpected method ${method}`)
      })
      const { el } = await mount(Review, { name: 'cart-1', context: context() })
      expect(el.textContent).toContain('2 × 10.00 MXN')
      expect(el.textContent).toContain('Pedido vinculado: SO-001')
      expect(calls('get_context').map(([, args]) => args)).toEqual([
        { sales_order: 'SO-001', cart: 'cart-1' },
      ])
      expect(calls('create_order')).toHaveLength(0)
      expect(calls('queue_checkout')).toHaveLength(0)
      expect(calls('request_payment_link')).toHaveLength(0)
    })
    it('requires a new review after the server refuses a stale token', async () => {
      const { el } = await mountReview()
      await submit(el)
      api.call.mockRejectedValueOnce({
        exc_type: 'ValidationError',
        messages: ['stale_review'],
      })
      button(el, 'Crear pedido borrador').click()
      await flush()
      expect(el.textContent).toContain('La revisión cambió o ya no es válida')
      expect(button(el, 'Crear pedido borrador')).toBeUndefined()
      expect(
        el.querySelectorAll('[aria-label="Todas las líneas solicitadas"] > li'),
      ).toHaveLength(1)
      expect(el.querySelector('[data-doctype="Customer"]').value).toBe(
        'Cliente A',
      )
    })
  })
})

// Catalog picker: filters, offers, templates, the review step and what a send carries.
describe('catalogPicker', () => {
  beforeAll(() => useStubs('catalogPicker'))

  const SALE = {
    item_code: 'FUN-15PM',
    item_name: 'Casetify Reflect iPhone 15 Pro Max',
    item_group: 'Fundas',
    price: 250,
    sale_price: 200,
    discount_pct: 20,
    low_stock: 2,
    stock: 2,
    link: 'https://docomexico.com/producto/fun-15pm',
  }

  const PLAIN = {
    item_code: 'MICA-9H',
    item_name: 'Mica 9H iPhone 15 Pro Max',
    item_group: 'Micas',
    price: 50,
    stock: 38,
  }

  describe('what a catalog message says (mirrors services/catalog_message.py)', () => {
    it('writes the sale line only for an item on sale', () => {
      expect(renderCaption(DEFAULT_CAPTION, itemValues(SALE))).toBe(
        '*Casetify Reflect iPhone 15 Pro Max*\n$200\nAntes ~$250~ · -20%',
      )
      expect(
        renderCaption(
          DEFAULT_CAPTION + '\nAntes: {{precio_antes}}\n{{quedan}}\n{{otra}}',
          itemValues(PLAIN),
        ),
      ).toBe('*Mica 9H iPhone 15 Pro Max*\n$50\n{{otra}}')
    })

    it('takes the operator’s price for this message and drops the sale line', () => {
      expect(renderCaption(DEFAULT_CAPTION, itemValues(SALE, 180))).toBe(
        '*Casetify Reflect iPhone 15 Pro Max*\n$180',
      )
      expect(itemValues({ item_name: 'Sin precio' }).precio).toBe(
        'Precio a consultar',
      )
      expect(itemValues(SALE).quedan).toBe('Quedan 2')
    })

    it('formats and reads prices the way the chat writes them', () => {
      expect(money(1234.5)).toBe('$1,234.50')
      expect(money(200)).toBe('$200')
      expect(parsePrice('$1,200')).toBe(1200)
      expect(parsePrice('abc')).toBeNull()
      expect(parsePrice('')).toBeNull()
    })

    it('lets an empty name disappear from the message', () => {
      const values = {
        nombre: '',
        busqueda: 'fundas',
        cantidad: '2',
        tienda: '',
      }
      expect(
        renderMessage('Hola {{nombre}}, te paso {{busqueda}} 👇', values),
      ).toBe('Hola, te paso fundas 👇')
      expect(renderMessage('{{tienda}}\n¿Te aparto alguna?', values)).toBe(
        '¿Te aparto alguna?',
      )
    })

    it('adds the store line once', () => {
      expect(closingWithStore('¿Te aparto alguna?', true)).toBe(
        '¿Te aparto alguna?\nVe más en la tienda: {{tienda}}',
      )
      expect(closingWithStore('Mira: {{tienda}}', true)).toBe(
        'Mira: {{tienda}}',
      )
      expect(closingWithStore('', false)).toBe('')
    })

    it('keeps WhatsApp markup and plain words elsewhere', () => {
      const text = '*Funda* ~$250~ 2*3*4 snake_case_word'
      expect(forChannel(text, 'whatsapp')).toBe(text)
      expect(forChannel(text, 'messenger')).toBe(
        'Funda $250 2*3*4 snake_case_word',
      )
    })
  })

  describe('CatalogPicker', () => {
    let app
    let el
    beforeEach(async () => {
      await import('@/composables/inbox') // builds the mocked state
      const s = inbox.state
      s.catalogResults.data = {
        items: [SALE, PLAIN],
        groups: [
          { name: 'Fundas', count: 23 },
          { name: 'Micas', count: 12 },
        ],
        brands: [{ name: 'Casetify', count: 3 }],
        store: true,
        offers: true,
      }
      s.catalogTemplates.data = [
        {
          id: '',
          title: 'Básica',
          intro: '',
          caption: DEFAULT_CAPTION,
          closing: '',
          store_link: 0,
        },
        {
          id: 'TPL-1',
          title: 'Fundas con enlace',
          intro: 'Hola {{nombre}}, esto tenemos de {{busqueda}} 👇',
          caption: '🔥 {{articulo}}\n{{precio}}\n{{oferta}}',
          closing: '¿Te aparto alguna?',
          store_link: 1,
        },
      ]
      for (const k of [
        'runCatalogSearch',
        'sendCatalogItems',
        'catalogStoreLink',
      ])
        s[k].mockClear()
    })
    afterEach(() => {
      app?.unmount()
      el?.remove()
    })

    async function mount() {
      const { default: CatalogPicker } = await import(
        '../../src/components/doco/inbox/CatalogPicker.vue'
      )
      el = document.createElement('div')
      document.body.appendChild(el)
      app = createApp({ render: () => h(CatalogPicker) })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      await nextTick()
      return el
    }
    const flush = async () => {
      for (let i = 0; i < 4; i++) await nextTick()
      await new Promise((r) => setTimeout(r, 0))
    }
    const click = async (node) => {
      node.dispatchEvent(new Event('click', { bubbles: true }))
      await flush()
    }
    const cards = (root) =>
      [...root.querySelectorAll('[aria-pressed]')].filter((b) =>
        b.getAttribute('aria-label')?.includes('iPhone'),
      )

    it('shows the sale price, the percent off and the result groups', async () => {
      const root = await mount()
      expect(root.querySelector('[data-testid="sale-badge"]').textContent).toBe(
        '-20%',
      )
      expect(root.textContent).toContain('$250')
      const groups = [...root.querySelectorAll('[data-testid="filter-group"]')]
      expect(
        groups.map((g) => g.textContent.replace(/\s+/g, ' ').trim()),
      ).toEqual(['Fundas 23', 'Micas 12'])
      await click(groups[1])
      expect(inbox.state.catalogFilters.group).toBe('Micas')
      expect(inbox.state.runCatalogSearch).toHaveBeenCalled()
      await click(root.querySelector('[data-testid="filter-on-sale"]'))
      expect(inbox.state.catalogFilters.onSale).toBe(true)
    })

    it('reviews the texts, takes a price for this message and sends what it shows', async () => {
      const root = await mount()
      for (const card of cards(root)) await click(card)
      const footer = root.querySelector('[data-testid="footer-template"]')
      footer.value = 'TPL-1'
      footer.dispatchEvent(new Event('change'))
      await flush()
      await click(root.querySelector('[data-testid="catalog-review-open"]'))
      const review = root.querySelector('[data-testid="catalog-review"]')
      expect(review).not.toBeNull()
      expect(inbox.state.catalogStoreLink).toHaveBeenCalledTimes(1)
      expect(
        root.querySelector('[data-testid="store-link"]').textContent,
      ).toContain('https://ventas.test/e/ab3cd5')
      const price = review.querySelector('input[inputmode="decimal"]')
      price.value = '180'
      price.dispatchEvent(new Event('input'))
      await flush()
      await click(root.querySelector('[data-testid="catalog-send"]'))
      const [codes, words] = inbox.state.sendCatalogItems.mock.calls[0]
      expect(codes).toEqual(['FUN-15PM', 'MICA-9H'])
      expect(words.captions).toEqual({
        'FUN-15PM': '🔥 Casetify Reflect iPhone 15 Pro Max\n$180',
        'MICA-9H': '🔥 Mica 9H iPhone 15 Pro Max\n$50',
      })
      expect(words.intro).toBe('Hola Ana, esto tenemos de 15 pro max 👇')
      expect(words.closing).toBe(
        '¿Te aparto alguna?\nVe más en la tienda: https://ventas.test/e/ab3cd5',
      )
    })

    it('paints the small copy of a photo and falls back to the original', async () => {
      const s = inbox.state
      s.catalogResults.data = {
        items: [
          {
            ...SALE,
            image_url: 'https://ventas.test/files/funda.jpg',
            media: {
              variants: {
                card: {
                  url: '/files/doco-media/v1/ab/ab-card.webp',
                  width: 240,
                },
                detail: {
                  url: '/files/doco-media/v1/ab/ab-detail.webp',
                  width: 480,
                },
              },
            },
          },
          { ...PLAIN, image_url: 'https://ventas.test/files/mica.jpg' },
        ],
      }
      const root = await mount()
      const [funda, mica] = cards(root).map((c) => c.querySelector('img'))
      expect(funda.getAttribute('src')).toBe(
        '/files/doco-media/v1/ab/ab-card.webp',
      )
      expect(funda.getAttribute('srcset')).toContain('ab-detail.webp 480w')
      expect(mica.getAttribute('src')).toBe(
        'https://ventas.test/files/mica.jpg',
      )
      expect(mica.hasAttribute('srcset')).toBe(false)
      funda.dispatchEvent(new Event('error'))
      await flush()
      const again = cards(root)[0].querySelector('img')
      expect(again.getAttribute('src')).toBe(
        'https://ventas.test/files/funda.jpg',
      )
      expect(again.hasAttribute('srcset')).toBe(false)
      again.dispatchEvent(new Event('error'))
      await flush()
      expect(cards(root)[0].querySelector('img')).toBeNull()
    })

    it('sends straight from the grid with the chosen template', async () => {
      const root = await mount()
      await click(cards(root)[0])
      await click(root.querySelector('[data-testid="catalog-send"]'))
      const [, words] = inbox.state.sendCatalogItems.mock.calls[0]
      expect(words.captions['FUN-15PM']).toBe(
        '*Casetify Reflect iPhone 15 Pro Max*\n$200\nAntes ~$250~ · -20%',
      )
      expect(words.intro).toBe('')
      expect(inbox.state.catalogStoreLink).not.toHaveBeenCalled()
    })
  })
})

// A supplier list's bar: what the chat card and Compras › Surtido say while the
// list is indexed and its products are read (doco books.catalogs.progress).
describe('catalogProgress', () => {
  beforeAll(() => useStubs('catalogProgress'))

  describe('progressView', () => {
    it('counts indexed pages of the pages, then pages read of the pages picked', () => {
      const index = progressView({
        stage: 'index',
        pages: 8,
        indexed: 2,
        pct: 25,
      })
      expect(index).toMatchObject({ busy: true, pct: 25 })
      expect(index.line).toBe('Indexing: 2 of 8 pages')
      const read = progressView({
        stage: 'read',
        to_read: 4,
        read: 1,
        lines: 38,
        pct: 25,
      })
      expect(read).toMatchObject({ busy: true, pct: 25 })
      expect(read.line).toBe(
        'Reading products: 1 of 4 pages, 38 products so far',
      )
      expect(read.note).toBe(
        'You can keep working. Muelle tells you in the chat when it is done.',
      )
    })

    it('says the read is starting before its pages are picked', () => {
      const got = progressView({ stage: 'read', to_read: 0, pct: 0 })
      expect(got.line).toBe('Starting to read the products…')
      expect(got.pct).toBe(0)
    })

    it('a settled, waiting or stopped list shows no bar and says why', () => {
      expect(progressView({ stage: 'done', lines: 120 })).toMatchObject({
        busy: false,
        pct: null,
        tone: 'success',
        line: 'Ready: 120 products',
      })
      expect(
        progressView({
          stage: 'failed',
          error: 'No se pudo procesar el archivo',
        }),
      ).toMatchObject({
        tone: 'danger',
        line: 'No se pudo procesar el archivo',
      })
      expect(progressView({ stage: 'confirm', units: 40 }).line).toBe(
        'Reading its products uses 40 units of your plan; it waits for your OK',
      )
      expect(progressView(null)).toBe(null)
    })
  })

  describe('progressOf', () => {
    it('takes the server progress when there is one', () => {
      const progress = { stage: 'read', to_read: 3 }
      expect(progressOf({ status: 'Listo', progress })).toBe(progress)
    })

    it('reads index_progress as pages, never as a percent', () => {
      const got = progressOf({
        status: 'Indexando',
        page_count: 5,
        index_progress: 5,
      })
      expect(got).toMatchObject({ stage: 'index', pct: 100 })
      expect(
        progressOf({ status: 'Indexando', page_count: 0, index_progress: 3 })
          .pct,
      ).toBe(0)
      expect(progressOf({ status: 'Error', error: 'x' }).stage).toBe('failed')
      expect(progressOf({ status: 'Listo', reading: true }).stage).toBe('read')
      expect(progressOf({ status: 'Listo', lines: 4 }).stage).toBe('done')
    })
  })

  describe('the list bar in the chat', () => {
    it('«Ver avance» becomes the bar of its list, not a choice', () => {
      const got = splitButtons({
        text: 'Recibí el catálogo (5 págs).',
        buttons: [
          [
            {
              text: 'Ver avance',
              callback_data: 'imgq:catalog:progress:j5l84q9o0m',
            },
          ],
          [
            {
              text: 'Ver páginas',
              callback_data: 'imgq:catalog:pages:j5l84q9o0m',
            },
          ],
        ],
      })
      expect(got.progress).toBe('j5l84q9o0m')
      expect(got.choices.map((c) => c.data)).toEqual([
        'imgq:catalog:pages:j5l84q9o0m',
      ])
      expect(splitButtons({ text: 'hola' }).progress).toBe('')
    })
  })
})

// Surtido: a catalog dropped on the page uploads in place on doco's chunked
// protocol (initiate → each part → complete) with the token of its session.
describe('catalogUpload', () => {
  beforeAll(() => useStubs('catalogUpload'))

  const LINK = 'https://shop.example/catalogo_subir?t=tok-123'

  describe('catalog upload session', () => {
    it('reads the token of an upload link', () => {
      expect(tokenOf(LINK)).toBe('tok-123')
      expect(tokenOf('/catalogo_subir?t=abc')).toBe('abc')
      expect(tokenOf('/catalogo_subir')).toBe('')
    })

    it('names the type when the phone sends none', () => {
      expect(mimeOf(new File(['x'], 'Lista.PDF'))).toBe('application/pdf')
      expect(
        mimeOf(new File(['x'], 'precios.csv', { type: 'text/plain' })),
      ).toBe('text/plain')
      expect(mimeOf(new File(['x'], 'catalogo'))).toBe(
        'application/octet-stream',
      )
    })

    it('sends the site part to the page origin and storage parts as presigned', () => {
      const part =
        'https://shop.example/api/method/doco.docoutils.books.catalogs.uploads.receive_part?token=a&n=1&expires=9&signature=s'
      expect(partTarget(part, 'https://otra-tienda.example')).toBe(
        'https://otra-tienda.example/api/method/doco.docoutils.books.catalogs.uploads.receive_part?token=a&n=1&expires=9&signature=s',
      )
      const presigned =
        'https://s3.storage.example/bucket/key?partNumber=1&X-Amz-Signature=z'
      expect(partTarget(presigned, 'https://otra-tienda.example')).toBe(
        presigned,
      )
    })

    it('cuts the file where the server asked', () => {
      const session = { part_size: 4, parts: [{ n: 1 }, { n: 2 }, { n: 3 }] }
      expect(partRanges(session, 10).map((p) => [p.n, p.start, p.end])).toEqual(
        [
          [1, 0, 4],
          [2, 4, 8],
          [3, 8, 10],
        ],
      )
    })
  })

  describe('uploadCatalog', () => {
    it('sends every part, then completes with their receipts in order', async () => {
      const calls = []
      const api = async (method, args) => {
        calls.push([method.split('.').pop(), args])
        return method.endsWith('initiate')
          ? {
              part_size: 4,
              parts: [
                { n: 1, url: '/p/1' },
                { n: 2, url: '/p/2' },
              ],
            }
          : { catalogo: 'CAT-1' }
      }
      const sent = []
      const put = async (url, bytes, onLoaded) => {
        sent.push([url, await bytes.text()])
        onLoaded(bytes.size)
        return `etag-${url.split('/').pop()}`
      }
      const progress = []
      const file = new File(['abcdef'], 'fundas.pdf', {
        type: 'application/pdf',
      })
      await uploadCatalog(LINK, file, {
        api,
        put,
        onProgress: (pct) => progress.push(pct),
      })
      expect(calls[0]).toEqual([
        'initiate',
        { token: 'tok-123', size: 6, mime: 'application/pdf' },
      ])
      expect(sent).toEqual([
        ['/p/1', 'abcd'],
        ['/p/2', 'ef'],
      ])
      expect(calls[1]).toEqual([
        'complete',
        {
          token: 'tok-123',
          parts: [
            { n: 1, etag: 'etag-1' },
            { n: 2, etag: 'etag-2' },
          ],
        },
      ])
      expect(progress.at(-1)).toBe(100)
      expect(Math.max(...progress.slice(0, -1))).toBeLessThan(100)
    })

    it('refuses a link without a session', async () => {
      const api = async () => {
        throw new Error('never called')
      }
      await expect(
        uploadCatalog('/catalogo_subir', new File(['x'], 'a.pdf'), { api }),
      ).rejects.toMatchObject({ uploadFailure: 'part' })
    })

    it('stops at a refused part and never completes', async () => {
      const methods = []
      const api = async (method) => {
        methods.push(method.split('.').pop())
        return { part_size: 4, parts: [{ n: 1, url: '/p/1' }] }
      }
      const put = async () => {
        throw Object.assign(new Error('part'), { uploadFailure: 'part' })
      }
      await expect(
        uploadCatalog(LINK, new File(['abc'], 'a.pdf'), { api, put }),
      ).rejects.toMatchObject({ uploadFailure: 'part' })
      expect(methods).toEqual(['initiate'])
    })
  })

  describe('lists dropped together', () => {
    it('sends each file in turn and says which one of the batch it is', async () => {
      const sent = []
      const steps = []
      const n = await sendEach(
        ['fundas.pdf', 'micas.pdf', 'accesorios.xlsx'],
        async (file) => {
          sent.push(file)
        },
        (step) => steps.push(step),
      )
      expect(n).toBe(3)
      expect(sent).toEqual(['fundas.pdf', 'micas.pdf', 'accesorios.xlsx'])
      expect(steps).toEqual([
        { at: 1, of: 3 },
        { at: 2, of: 3 },
        { at: 3, of: 3 },
        null,
      ])
    })

    it('stops at a problem so the rest wait', async () => {
      const sent = []
      const n = await sendEach(['a.pdf', 'b.pdf', 'c.pdf'], async (file) => {
        sent.push(file)
        return file !== 'b.pdf'
      })
      expect(n).toBe(1)
      expect(sent).toEqual(['a.pdf', 'b.pdf'])
    })

    it('a single file is no batch, and a failed send still ends it', async () => {
      const steps = []
      expect(
        await sendEach(
          ['a.pdf'],
          async () => {},
          (s) => steps.push(s),
        ),
      ).toBe(1)
      expect(steps).toEqual([null, null])
      const after = []
      await expect(
        sendEach(
          ['a.pdf', 'b.pdf'],
          async () => {
            throw new Error('network')
          },
          (s) => after.push(s),
        ),
      ).rejects.toThrow('network')
      expect(after.at(-1)).toBeNull()
    })
  })
})

describe('commerceState', () => {
  beforeAll(() => useStubs('commerceState'))

  const actor = 'sales@example.test'

  const command = () => ({
    action: 'request_payment_link',
    params: {
      sales_order: 'SO-1',
      deal: 'DEAL-1',
      review_hash: 'review-hash',
      request_id: 'a1234567-1234-1234-1234-123456789abc',
    },
  })

  beforeEach(() => sessionStorage.clear())

  afterEach(() => sessionStorage.clear())

  describe('commerce command continuity', () => {
    it('preserves the exact command across reload scoped to the actor and order', () => {
      persistCommand(actor, command())
      const restored = restoreCommand(actor, 'SO-1')
      expect(restored).toEqual(command())
      expect(Object.isFrozen(restored.params)).toBe(true)
      expect(restoreCommand('another@example.test', 'SO-1')).toBeNull()
      expect(restoreCommand(actor, 'SO-2')).toBeNull()
      forgetCommand(actor, 'SO-1')
      expect(restoreCommand(actor, 'SO-1')).toBeNull()
    })
    it('rejects extra payload or missing stable identity before persistence', () => {
      expect(() =>
        persistCommand(actor, {
          ...command(),
          params: { ...command().params, customer: 'Private Customer' },
        }),
      ).toThrow()
      expect(() =>
        persistCommand(actor, {
          ...command(),
          params: { ...command().params, request_id: '' },
        }),
      ).toThrow()
      expect(() => persistCommand('', command())).toThrow()
      expect(sessionStorage.length).toBe(0)
    })
    it('persists native register and cancellation identities without amounts or URLs', () => {
      const checkout = {
        action: 'queue_checkout',
        params: {
          sales_order: 'SO-1',
          cart: 'cart-1',
          review_hash: 'hash',
          pos_profile: 'Register A',
        },
      }
      persistCommand(actor, checkout)
      expect(restoreCommand(actor, 'SO-1')).toEqual(checkout)
      const cancel = {
        action: 'cancel_payment',
        params: { sales_order: 'SO-1', name: 'PAY-1' },
      }
      persistCommand(actor, cancel)
      expect(restoreCommand(actor, 'SO-1')).toEqual(cancel)
    })
    it('refuses corrupted storage and fails when the browser cannot retain a command', () => {
      persistCommand(actor, command())
      const key = sessionStorage.key(0)
      sessionStorage.setItem(key, '{')
      expect(() => restoreCommand(actor, 'SO-1')).toThrow()
      expect(() =>
        persistCommand(actor, command(), {
          setItem() {
            throw new Error('Storage unavailable')
          },
        }),
      ).toThrow('Storage unavailable')
    })
  })

  describe('permissioned commerce destinations', () => {
    it('accepts native record and register URLs but rejects external and executable destinations', () => {
      expect(localCommerceUrl('/app/sales-order/SO%20A')).toBe(
        '/app/sales-order/SO%20A',
      )
      expect(localCommerceUrl('/posapp?charge_request=PCR-1', 'cashier')).toBe(
        '/posapp?charge_request=PCR-1',
      )
      for (const url of [
        '//other.test/app/sales-order/A',
        'https://other.test',
        'javascript:alert(1)',
        '/app/user/Administrator',
        '/app/sales-order/../../user/Administrator',
        '/app/sales-order/A\\B',
        '/app/sales-order/A\nB',
      ])
        expect(localCommerceUrl(url)).toBe('')
      expect(
        localCommerceUrl(
          '/posapp?charge_request=A&redirect=https://other.test',
          'cashier',
        ),
      ).toBe('')
    })
    it('shows only a confirmed Open provider link using the native Mercado Pago URL contract', () => {
      const payment = {
        state: 'Open',
        checkout_url:
          'https://www.mercadopago.com.mx/checkout/v1/redirect?order_id=abc-123',
      }
      expect(paymentCheckoutUrl(payment)).toBe(payment.checkout_url)
      for (const state of [
        'Unknown',
        'Queued',
        'Paid',
        'CancelPending',
        'Rejected',
      ])
        expect(paymentCheckoutUrl({ ...payment, state })).toBe('')
      for (const checkout_url of [
        'http://www.mercadopago.com.mx/checkout/v1/redirect?order_id=abc',
        'https://www.mercadopago.com.mx.evil.test/checkout/v1/redirect?order_id=abc',
        'https://user@www.mercadopago.com.mx/checkout/v1/redirect?order_id=abc',
        'https://www.mercadopago.com.mx/checkout/v1/redirect?order_id=abc&extra=1',
        'https://www.mercadopago.com.mx/checkout/v1/redirect?order_id=abc#bad',
      ])
        expect(paymentCheckoutUrl({ ...payment, checkout_url })).toBe('')
    })
    it('blocks new collection while a payment is queued, processing, open, cancelling or uncertain', () => {
      expect([...ACTIVE_PAYMENTS]).toEqual([
        'Queued',
        'Dispatching',
        'Unknown',
        'Open',
        'CancelPending',
        'Review',
      ])
      expect(ACTIVE_PAYMENTS.has('Paid')).toBe(false)
      expect(ACTIVE_PAYMENTS.has('Cancelled')).toBe(false)
    })
  })
})
