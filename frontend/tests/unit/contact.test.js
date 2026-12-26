import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, effectScope, h, nextTick, reactive, ref } from 'vue'
import ContactLoyaltyTab from '@/components/doco/contact/ContactLoyaltyTab.vue'
import ContactRepairsTab from '@/components/doco/contact/ContactRepairsTab.vue'
import ContactStorefrontTab from '@/components/doco/contact/ContactStorefrontTab.vue'
import { formatMoney, purgeContact360Cache } from '@/utils/contactos'
import { createMemoryHistory, createRouter } from 'vue-router'
import { call, toast } from 'frappe-ui'
import { copyText } from '@/documentos/tools'
import ClientePanel from '@/components/ventas/ClientePanel.vue'
import {
  bookingRoute,
  clinicContext,
  retryIdentity,
} from '@/utils/clinicRelationships'
import ClinicRelationships from '@/components/doco/ClinicRelationships.vue'
import { useClinicRelationships } from '@/composables/clinicRelationships'
import {
  OFF_FOR,
  READ_EVERY,
  resetCustomerSignals,
  sendCustomerSignal,
  TYPING_EVERY,
} from '@/composables/customerSignals'
import { normalizePhone } from '@/utils/phoneNormalize'
import {
  defaultSurvivor,
  differingFields,
  linkLabel,
  linkSummary,
  mergePayload,
  reasonLabel,
  STRENGTH,
} from '@/utils/duplicateReview'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({ resources: [], calls: [] }))

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['Badge', 'Button', 'Dropdown', 'call', 'createResource', 'toast'])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      contactLoyaltyTab: async () => {
        const { h, reactive } = await import('vue')
        return {
          createResource: (options) => {
            const resource = reactive({
              options,
              data: state.next,
              loading: false,
              error: null,
              reload: vi.fn(async () => {}),
            })
            state.resources.push(resource)
            return resource
          },
          call: vi.fn(async (method, args) => {
            state.calls.push([method, args])
            if (state.fail) throw { messages: [state.fail] }
            return {}
          }),
          Button: {
            props: ['label'],
            emits: ['click'],
            setup:
              (p, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  { ...attrs, onClick: () => emit('click') },
                  p.label,
                ),
          },
        }
      },
      contactTabsStandalone: () => ({
        createResource: (options) => {
          h2.options = options
          return h2.resource
        },
      }),
      contact360Tabs: async () => {
        const { h, reactive } = await import('vue')
        return {
          createResource: (options) => {
            const resource = reactive({
              options,
              data: state2.next,
              loading: false,
              error: null,
              reload: vi.fn(),
            })
            state2.resources.push(resource)
            return resource
          },
          Badge: { props: ['label'], setup: (p) => () => h('span', p.label) },
          Button: {
            props: ['label'],
            setup: (p) => () => h('button', p.label),
          },
        }
      },
      clientePanel: () => ({
        call: vi.fn(),
        toast: { success: vi.fn(), error: vi.fn() },
      }),
      clinicRelationships: () => ({ call: vi.fn() }),
      customerSignals: () => ({ call: (...args) => call2(...args) }),
    },
    () => base,
  )
})

const h2 = vi.hoisted(() => ({
  enabled: null,
  options: null,
  resource: null,
  fetches: 0,
}))

vi.mock('@/utils/crmCapabilities', () => ({
  get addonAvailable() {
    return h2.enabled
  },
}))

const state2 = vi.hoisted(() => ({ resources: [] }))

vi.mock('@/components/doco/MobileRecordCard.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/documentos/tools', async (importOriginal) => ({
  ...(await importOriginal()),
  copyText: vi.fn(async () => true),
}))

const call2 = vi.hoisted(() => vi.fn())

describe('contactLoyaltyTab', () => {
  beforeAll(() => useStubs('contactLoyaltyTab'))

  let app, root

  async function mount(data) {
    state.next = data
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({
      render: () => h(ContactLoyaltyTab, { docname: 'CONT-1' }),
    })
    app.config.globalProperties.__ = (text, args) =>
      args ? text.replace(/\{(\d+)\}/g, (_, i) => args[i]) : text
    globalThis.__ = app.config.globalProperties.__
    app.mount(root)
    await nextTick()
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
    state.resources = []
    state.calls = []
    state.fail = null
  })

  const program = {
    name: 'P',
    label: 'Puntos Doco',
    conversion_factor: 0.1,
    collection_factor: 10,
    expiry_days: 365,
  }

  const base = {
    customer: 'Ana',
    customer_name: 'Ana Pérez',
    company: 'Doco',
    currency: 'MXN',
    program,
    points: 0,
    points_value: 0,
    movements: [],
    gift_cards_used: [],
    blocked: null,
    monedero: { balance: 0, sources: 0 },
    actions: {
      enroll: false,
      sell: true,
      deposit: true,
      adjust: false,
      create_program: false,
    },
  }

  const payload = (row) => ({
    availability: { available: true },
    customers: [{ ...base, ...row }],
  })

  describe('Puntos y saldo tab', () => {
    it('reads the contact fresh, never from a cache', async () => {
      await mount(payload({ state: 'member' }))
      expect(state.resources[0].options.url).toBe(
        'doco_marketing.api.contact360.get_contact_loyalty',
      )
      expect(state.resources[0].options.cache).toBeUndefined()
    })

    it('enrolls a non-member through the one enrolment action and reloads', async () => {
      await mount(
        payload({
          state: 'not_member',
          actions: { ...base.actions, enroll: true },
        }),
      )
      root.querySelector('[data-testid="loyalty-enroll"]').click()
      await nextTick()
      await nextTick()
      expect(state.calls[0]).toEqual([
        'doco.clientes_frecuentes.api.enroll_customer',
        { customer: 'Ana', company: 'Doco' },
      ])
      expect(state.resources[0].reload).toHaveBeenCalled()
    })

    it('says who can enroll when the reader may not', async () => {
      await mount(payload({ state: 'not_member' }))
      expect(root.querySelector('[data-testid="loyalty-enroll"]')).toBeNull()
      expect(root.textContent).toContain(
        'Ask a manager to enroll this customer.',
      )
    })

    it('shows the server refusal verbatim', async () => {
      state.fail = 'Ana already has cashback program X.'
      await mount(
        payload({
          state: 'not_member',
          actions: { ...base.actions, enroll: true },
        }),
      )
      root.querySelector('[data-testid="loyalty-enroll"]').click()
      await new Promise((r) => setTimeout(r, 0))
      await nextTick()
      expect(root.querySelector('[role="alert"]').textContent).toContain(
        'Ana already has cashback program X.',
      )
    })

    it('without a program, offers «Create program» only to whoever may create it', async () => {
      await mount(payload({ state: 'no_program', program: null }))
      expect(root.textContent).toContain('There is no points program in Doco.')
      expect(
        root.querySelector('[data-testid="loyalty-create-program"]'),
      ).toBeNull()
      app.unmount()
      root.remove()
      await mount(
        payload({
          state: 'no_program',
          program: null,
          actions: { ...base.actions, create_program: true },
        }),
      )
      expect(
        root.querySelector('[data-testid="loyalty-create-program"]'),
      ).not.toBeNull()
    })

    it('hands the sale and the deposit to the register with the way back to this tab', async () => {
      await mount(payload({ state: 'member', points: 120, points_value: 12 }))
      const sell = root
        .querySelector('[data-testid="loyalty-sell"]')
        .getAttribute('href')
      const deposit = root
        .querySelector('[data-testid="loyalty-deposit"]')
        .getAttribute('href')
      expect(sell).toBe(
        '/posapp/pos?customer=Ana&return_to=%2Fcrm%2Fcontactos%2FCONT-1%3Ftab%3Dcontact_loyalty&return_label=Contactos',
      )
      expect(deposit).toContain('intent=deposit')
    })

    it('a manager adjusts points with a reason and one request id per press', async () => {
      await mount(
        payload({
          state: 'member',
          points: 50,
          actions: { ...base.actions, adjust: true },
        }),
      )
      root.querySelector('[data-testid="loyalty-adjust"]').click()
      await nextTick()
      const form = root.querySelector('[data-testid="loyalty-adjust-form"]')
      const [points, reason] = form.querySelectorAll('input')
      points.value = '-10'
      points.dispatchEvent(new Event('input'))
      reason.value = 'Cortesía por demora'
      reason.dispatchEvent(new Event('input'))
      await nextTick()
      form.dispatchEvent(new Event('submit'))
      await new Promise((r) => setTimeout(r, 0))
      const [method, args] = state.calls[0]
      expect(method).toBe('doco.clientes_frecuentes.api.adjust_points')
      expect(args).toMatchObject({
        customer: 'Ana',
        points: -10,
        reason: 'Cortesía por demora',
      })
      expect(args.request_id).toBeTruthy()
    })

    it('keeps points and monedero apart', async () => {
      await mount(
        payload({
          state: 'member',
          points: 120,
          points_value: 12,
          monedero: { balance: 300, sources: 1 },
        }),
      )
      const text = root.textContent
      expect(text).toContain('Points')
      expect(text).toContain('Monedero')
      expect(text).not.toContain('312')
    })

    it('names their card with a QR by its last two symbols, and nothing without one', async () => {
      await mount(payload({ state: 'member', card: null }))
      expect(root.querySelector('[data-testid="loyalty-card"]')).toBeNull()
      app.unmount()
      root.remove()
      await mount(
        payload({
          state: 'member',
          card: {
            status: 'Active',
            kind: 'Printed',
            masked: '•••• ••XH',
            activated_on: '2026-11-07 10:15:00',
          },
        }),
      )
      const parts = []
      const walker = document.createTreeWalker(
        root.querySelector('[data-testid="loyalty-card"]'),
        NodeFilter.SHOW_TEXT,
      )
      while (walker.nextNode()) parts.push(walker.currentNode.textContent)
      const line = parts.join(' ').replace(/\s+/g, ' ').trim()
      expect(line).toMatch(/^Printed card •••• ••XH since /)
      expect(root.textContent).not.toMatch(/[0-9A-Z]{8}/)
    })
  })
})

describe('contactTabsStandalone', () => {
  beforeAll(() => useStubs('contactTabsStandalone'))

  describe('optional Contact 360 tabs', () => {
    let scope
    beforeEach(() => {
      h2.enabled = ref(false)
      h2.fetches = 0
      h2.resource = {
        data: {
          sections: [
            {
              section_key: 'overview',
              label: 'Overview',
              vue_component: 'ContactOverviewTab',
            },
          ],
        },
        fetch: () => {
          h2.fetches++
        },
      }
      scope = effectScope()
    })
    afterEach(() => scope.stop())

    it('keeps stale cached addon tabs hidden until the addon is available', async () => {
      const { useContact360Tabs } = await import(
        '@/components/doco/contact/useContact360Tabs'
      )
      const { contactTabs } = scope.run(useContact360Tabs)
      expect(h2.options.auto).toBe(false)
      expect(h2.fetches).toBe(0)
      expect(contactTabs.value).toEqual([])
      h2.enabled.value = true
      await nextTick()
      expect(h2.fetches).toBe(1)
      expect(contactTabs.value[0].name).toBe('overview')
      h2.enabled.value = false
      await nextTick()
      expect(contactTabs.value).toEqual([])
    })
  })
})

describe('contact360Tabs', () => {
  beforeAll(() => useStubs('contact360Tabs'))

  let app, root

  async function mount(component, props, data) {
    state2.next = data
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = (text) => text
    app.mount(root)
    await nextTick()
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
    state2.resources = []
  })

  describe('Contact360 tabs keep no persistent cache', () => {
    it('requests each selected account fresh, without a shared cache key', async () => {
      await mount(
        ContactRepairsTab,
        { docname: 'C-1', selectedCustomer: 'A' },
        null,
      )
      app.unmount()
      await mount(
        ContactRepairsTab,
        { docname: 'C-1', selectedCustomer: 'B' },
        null,
      )
      const [first, second] = state2.resources
      expect(first.options.cache).toBeUndefined()
      expect(second.options.cache).toBeUndefined()
      expect(first).not.toBe(second)
      expect(second.options.params).toEqual({ contact: 'C-1', customer: 'B' })
    })

    it('purges Contact360 payloads persisted by older builds only', async () => {
      const store = {
        keys: vi.fn(async () => [
          '["contact360-documents","C-1"]',
          '["muelle-contact360-sections","s","u","C-1"]',
          '["crm-other","x"]',
        ]),
        delMany: vi.fn(async () => {}),
      }
      expect(await purgeContact360Cache(store)).toBe(2)
      expect(store.delMany).toHaveBeenCalledWith([
        '["contact360-documents","C-1"]',
        '["muelle-contact360-sections","s","u","C-1"]',
      ])
    })
  })

  describe('unknown amounts are not zero', () => {
    it('formats protected or missing amounts as a dash', () => {
      expect(formatMoney(null, 'MXN')).toBe('—')
      expect(formatMoney(undefined)).toBe('—')
      expect(formatMoney(0, 'MXN', 'es-MX')).toMatch(/0\.00/)
      expect(formatMoney(1800, null, 'es-MX')).toBe('1,800.00')
    })

    it('an unavailable section shows its resolver, not an empty or zero body', async () => {
      await mount(
        ContactRepairsTab,
        { docname: 'C-1' },
        {
          availability: {
            available: false,
            reason: 'field_access_denied',
            message: 'No puedes ver la cuenta seleccionada.',
            resolver: 'request_access',
          },
          summary: {
            total_repairs: null,
            active_warranties: null,
            total_amount: null,
          },
          repairs: [],
        },
      )
      expect(root.textContent).toContain(
        'No puedes ver la cuenta seleccionada.',
      )
      expect(root.textContent).not.toContain('Sin reparaciones registradas')
      expect(root.textContent).not.toContain('$0.00')
    })

    it('a masked storefront total renders as a dash and masked returns explain why', async () => {
      await mount(
        ContactStorefrontTab,
        { docname: 'C-1' },
        {
          orders: [],
          returns: [],
          returns_availability: {
            available: false,
            message:
              'No puedes ver a qué pedido corresponde cada devolución con tus permisos actuales.',
            resolver: 'request_access',
          },
          summary: {
            total_orders: 1,
            open_orders: 0,
            total_amount: null,
            currency: null,
            mixed_currency: false,
            matched_by: {},
          },
        },
      )
      expect(root.textContent).not.toContain('$0.00')
      expect(root.textContent).toContain('—')
      expect(root.textContent).toContain('a qué pedido corresponde')
    })
  })
})

describe('clientePanel', () => {
  beforeAll(() => useStubs('clientePanel'))

  const CLIENT = 'doco_marketing.api.contact360.get_contact_client'

  const cleanups = []

  afterEach(() => {
    cleanups.splice(0).forEach((fn) => fn())
    vi.resetAllMocks()
  })

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  async function mount(props = {}) {
    const page = { template: '<div />' }
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/inbox', name: 'Inbox', component: page },
        { path: '/ventas/deal/:dealId', name: 'Deal 360', component: page },
        { path: '/prospectos/:leadId', name: 'Prospecto', component: page },
        { path: '/contactos', name: 'Contactos', component: page },
        { path: '/contactos/:source/:name', name: 'Contacto', component: page },
      ],
    })
    await router.push('/inbox')
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp(ClientePanel, {
      contact: 'CONT-1',
      deal: 'DEAL-3',
      returnTo: '/crm/inbox?deal=DEAL-3',
      returnLabel: 'Ventas',
      ...props,
    })
    app.config.globalProperties.__ = (s, args) =>
      String(s).replace(/\{(\d+)\}/g, (_, i) => args?.[i] ?? '')
    globalThis.__ = app.config.globalProperties.__
    app.use(router).mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return { el, app, router }
  }

  const deal = (name, kind, extra = {}) => ({
    name,
    title: `Trato ${name}`,
    status: kind,
    status_label: { won: 'Ganado', lost: 'Perdido', open: 'En cotización' }[
      kind
    ],
    kind,
    value: null,
    currency: 'MXN',
    date: '2026-10-01',
    current: false,
    ...extra,
  })

  const member = {
    state: 'member',
    company: 'Doco',
    currency: 'MXN',
    program: { name: 'P', label: 'Puntos' },
    tier: 'Oro',
    points: 320,
    points_value: 32,
    next_expiry: { date: '2026-12-01', points: 20 },
    monedero: { balance: 150, sources: 1 },
    gift_cards_used: 2,
    last_purchase: '2026-10-01',
    blocked: null,
    actions: { enroll: false, sell: true, deposit: true, adjust: false },
  }

  function payload(over = {}) {
    return {
      contact: {
        name: 'CONT-1',
        full_name: 'Itker Llamas',
        first_seen: '2026-08-29',
      },
      deals: {
        rows: [
          deal('DEAL-1', 'won', { value: 1500, date: '2026-09-01' }),
          deal('DEAL-2', 'lost', { date: '2026-09-15' }),
          deal('DEAL-3', 'open', { current: true, date: '2026-10-20' }),
          deal('DEAL-4', 'won', { value: 450, date: '2026-10-25' }),
        ],
        total: 4,
        open: 1,
        won: 2,
        lost: 1,
        won_value: [{ currency: 'MXN', amount: 1950 }],
      },
      leads: {
        rows: [
          {
            name: 'LEAD-1',
            title: 'Itker',
            status: 'Converted',
            status_label: 'Convertido',
            kind: 'converted',
            date: '2026-08-29',
          },
        ],
        total: 1,
        open: 0,
      },
      customers: [
        {
          name: 'CUST-1',
          customer_name: 'Itker Llamas',
          customer_group: 'Mostrador',
          disabled: false,
          can_change_group: true,
          loyalty: member,
          coupons: [
            {
              code: 'REGALO10',
              label: 'Regalo',
              type: 'Gift Card',
              valid_upto: '2026-12-31',
            },
          ],
          referral: { code: 'AMIGO7', label: null },
        },
      ],
      ...over,
    }
  }

  // What a reader hears: every text node, separated as the layout separates them.
  const text = (node) => {
    if (!node) return undefined
    const parts = []
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) parts.push(walker.currentNode.textContent)
    return parts.join(' ').replace(/\s+/g, ' ').trim()
  }

  describe('«Cliente» beside a deal', () => {
    it('reads the person once, with the deal open beside it', async () => {
      call.mockResolvedValue(payload())
      await mount()
      expect(call).toHaveBeenCalledWith(CLIENT, {
        contact: 'CONT-1',
        lead: null,
        deal: 'DEAL-3',
      })
    })

    it('counts how it has gone and lists the history, this deal first', async () => {
      call.mockResolvedValue(payload())
      const { el } = await mount()
      const tiles = [
        ...el.querySelectorAll('[data-testid="cliente-tratos"] > div'),
      ]
      expect(tiles.map(text)).toEqual([
        expect.stringMatching(/^Won 2 .*1,950/),
        'Open 1',
        'Lost 1',
      ])
      const items = [...el.querySelectorAll('[data-cliente-item]')]
      expect(items.map((a) => a.dataset.clienteItem)).toEqual([
        'DEAL-3',
        'DEAL-4',
        'DEAL-2',
        'DEAL-1',
      ])
      expect(items[0].getAttribute('aria-current')).toBe('page')
      expect(text(items[0])).toContain('this one')
      expect(items[1].getAttribute('href')).toBe('/crm/ventas/deal/DEAL-4')
      // Five in all: the fifth (the prospect) waits behind «Show all 5».
      const more = el.querySelector('[data-testid="cliente-ver-todo"]')
      expect(text(more)).toBe('Show all 5')
      more.click()
      await flush()
      const lead = el.querySelector('[data-cliente-item="LEAD-1"]')
      expect(lead.getAttribute('href')).toBe('/crm/prospectos/LEAD-1')
      expect(text(lead)).toContain('Convertido')
      expect(
        el.querySelector('[data-testid="cliente-ficha"]').getAttribute('href'),
      ).toMatch(/^\/crm\/contactos\/[a-z-]+\/CONT-1$/)
    })

    it('shows the card, points, monedero and codes, and sends spending to the register', async () => {
      call.mockResolvedValue(payload())
      const { el } = await mount()
      expect(text(el.querySelector('[data-testid="cliente-puntos"]'))).toMatch(
        /Points Oro 320 worth .*32/,
      )
      expect(text(el)).toContain('20 points expire on')
      expect(
        text(el.querySelector('[data-testid="cliente-monedero"]')),
      ).toMatch(/Monedero .*150/)
      expect(text(el)).toContain('Gift cards they paid with 2')
      const deposit = new URL(
        el.querySelector('[data-testid="cliente-abonar"]').href,
        'https://x.test',
      )
      expect(deposit.pathname).toBe('/posapp/pos')
      expect(deposit.searchParams.get('customer')).toBe('CUST-1')
      expect(deposit.searchParams.get('intent')).toBe('deposit')
      expect(deposit.searchParams.get('return_to')).toBe(
        '/crm/inbox?deal=DEAL-3',
      )
      const sell = new URL(
        el.querySelector('[data-testid="cliente-vender"]').href,
        'https://x.test',
      )
      expect(sell.searchParams.get('intent')).toBeNull()
      expect(sell.searchParams.get('return_label')).toBe('Ventas')

      el.querySelector('[data-testid="cliente-cupon"] button').click()
      await flush()
      expect(copyText).toHaveBeenCalledWith('REGALO10')
      expect(toast.success).toHaveBeenCalledWith('Copied: REGALO10')
      expect(
        text(el.querySelector('[data-testid="cliente-referido"]')),
      ).toContain('AMIGO7')
    })

    it('names the card with a QR they carry by its last two symbols only', async () => {
      call.mockResolvedValue(payload())
      const { el } = await mount()
      expect(el.querySelector('[data-testid="cliente-tarjeta-qr"]')).toBeNull()

      const withCard = payload()
      withCard.customers[0].loyalty = {
        ...member,
        card: { status: 'Active', kind: 'Digital', masked: '•••• ••7Q' },
      }
      call.mockResolvedValue(withCard)
      const second = await mount({ deal: 'DEAL-4' })
      expect(
        text(second.el.querySelector('[data-testid="cliente-tarjeta-qr"]')),
      ).toBe('Digital card •••• ••7Q')
    })

    it('changes the customer group in a sheet and reads the person again', async () => {
      call.mockImplementation(async (method) => {
        if (method === CLIENT) return payload()
        if (method === 'frappe.client.get_list')
          return [{ name: 'Mayoreo' }, { name: 'Mostrador' }]
        if (method === 'frappe.client.set_value') return {}
        throw new Error(method)
      })
      const { el } = await mount()
      el.querySelector('[data-testid="cliente-cambiar-grupo"]').click()
      await flush()
      const sheet = document.querySelector('[data-testid="cliente-grupos"]')
      const options = [...sheet.querySelectorAll('button')]
      expect(options.map(text)).toEqual(['Mayoreo', 'Mostrador'])
      expect(options[1].getAttribute('aria-pressed')).toBe('true')
      const save = document.querySelector(
        '[data-testid="cliente-guardar-grupo"]',
      )
      expect(save.disabled).toBe(true)
      options[0].click()
      await flush()
      save.click()
      await flush()
      expect(call).toHaveBeenCalledWith('frappe.client.set_value', {
        doctype: 'Customer',
        name: 'CUST-1',
        fieldname: 'customer_group',
        value: 'Mayoreo',
      })
      expect(call.mock.calls.filter(([m]) => m === CLIENT)).toHaveLength(2)
      expect(text(el)).toContain('Group saved: Mayoreo.')
    })

    it('activates the customer card where the reader may', async () => {
      const notMember = {
        ...member,
        state: 'not_member',
        tier: null,
        points: 0,
        actions: { enroll: true, sell: true, deposit: true },
      }
      call.mockImplementation(async (method) => {
        if (method === CLIENT)
          return payload({
            customers: [{ ...payload().customers[0], loyalty: notMember }],
          })
        if (method === 'doco.clientes_frecuentes.api.enroll_customer') return {}
        throw new Error(method)
      })
      const { el } = await mount()
      expect(
        text(el.querySelector('[data-testid="cliente-tarjeta"]')),
      ).toContain('No customer card yet.')
      el.querySelector('[data-testid="cliente-activar-tarjeta"]').click()
      await flush()
      expect(call).toHaveBeenCalledWith(
        'doco.clientes_frecuentes.api.enroll_customer',
        { customer: 'CUST-1', company: 'Doco' },
      )
      expect(text(el)).toContain('Card activated')
    })

    it('says who can activate the card when the reader cannot, and why it failed when it did', async () => {
      const denied = {
        ...member,
        state: 'not_member',
        actions: { enroll: false, enroll_denied: true, sell: false },
      }
      call.mockResolvedValue(
        payload({
          customers: [{ ...payload().customers[0], loyalty: denied }],
        }),
      )
      const { el } = await mount()
      expect(text(el.querySelector('[data-testid="cliente-tarjeta"]'))).toBe(
        'No customer card yet. A manager can activate it.',
      )
      expect(
        el.querySelector('[data-testid="cliente-activar-tarjeta"]'),
      ).toBeNull()
      expect(el.querySelector('[data-testid="cliente-vender"]')).toBeNull()
    })

    it('renders nothing for a prospect with no contact yet, and a person not yet a customer says how', async () => {
      call.mockResolvedValue({
        contact: null,
        deals: null,
        leads: null,
        customers: [],
      })
      const { el } = await mount({ contact: '', lead: 'LEAD-9', deal: '' })
      expect(call).toHaveBeenCalledWith(CLIENT, {
        contact: null,
        lead: 'LEAD-9',
        deal: null,
      })
      expect(el.querySelector('[data-testid="cliente-panel"]')).toBeNull()
      expect(el.querySelector('[data-testid="cliente-sin-ficha"]')).toBeNull()

      cleanups.splice(0).forEach((fn) => fn())
      call.mockResolvedValue(
        payload({
          customers: [],
          deals: {
            rows: [],
            total: 0,
            open: 0,
            won: 0,
            lost: 0,
            won_value: [],
          },
          leads: { rows: [], total: 0, open: 0 },
        }),
      )
      const second = await mount()
      expect(
        second.el.querySelector('[data-testid="cliente-sin-cliente"]'),
      ).not.toBeNull()
      expect(
        second.el.querySelector('[data-testid="cliente-sin-historial"]'),
      ).not.toBeNull()
    })

    it('moving to another person drops a late answer for the previous one', async () => {
      let first
      call.mockImplementationOnce(
        () => new Promise((resolve) => (first = resolve)),
      )
      call.mockResolvedValueOnce(
        payload({
          contact: { name: 'CONT-2', full_name: 'Otra', first_seen: null },
        }),
      )
      const el = document.createElement('div')
      document.body.appendChild(el)
      const { createApp: make, ref, h } = await import('vue')
      const contact = ref('CONT-1')
      const router = createRouter({
        history: createMemoryHistory('/crm'),
        routes: [
          { path: '/', component: { template: '<div />' } },
          {
            path: '/contactos/:source/:name',
            name: 'Contacto',
            component: { template: '<div />' },
          },
          {
            path: '/contactos',
            name: 'Contactos',
            component: { template: '<div />' },
          },
          {
            path: '/ventas/deal/:dealId',
            name: 'Deal 360',
            component: { template: '<div />' },
          },
          {
            path: '/prospectos/:leadId',
            name: 'Prospecto',
            component: { template: '<div />' },
          },
        ],
      })
      await router.push('/')
      const app = make({
        render: () => h(ClientePanel, { contact: contact.value }),
      })
      app.config.globalProperties.__ = (s, args) =>
        String(s).replace(/\{(\d+)\}/g, (_, i) => args?.[i] ?? '')
      app.use(router).mount(el)
      cleanups.push(() => {
        app.unmount()
        el.remove()
      })
      await flush()
      contact.value = 'CONT-2'
      await flush()
      first(payload())
      await flush()
      expect(
        el.querySelector('[data-testid="cliente-ficha"]').getAttribute('href'),
      ).toMatch(/CONT-2$/)
    })
  })
})

describe('clinicRelationships', () => {
  beforeAll(() => useStubs('clinicRelationships'))

  const CONTEXT = 'doco.crm.api.context'

  const EXECUTE = 'doco.crm.api.execute'

  const fixture = (links = []) => ({
    schemaVersion: 1,
    version: 'version-1',
    links,
    appointments: [],
    actions: [
      'link_patient',
      'register_patient',
      'unlink_patient',
      'book_appointment',
    ],
  })

  const link = {
    id: 'opaque-link-1',
    label: 'Ana Fixture',
    relationship: 'Patient',
  }

  const settle = async () => {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  let app, root, scope

  const mount = async (context = fixture()) => {
    call.mockImplementation(async (method) => {
      if (method === CONTEXT) return context
      if (method === 'clinica.api.patients')
        return [{ name: 'PAT-PRIVATE', patient_name: 'Ana Fixture' }]
      if (method === 'clinica.api.bootstrap')
        return {
          canCreatePatient: true,
          timeZone: 'America/Mazatlan',
          sexes: [{ value: 'Female', label: 'Femenino' }],
        }
      return { context: fixture([link]), replayed: false }
    })
    root = document.createElement('div')
    document.body.append(root)
    app = createApp(ClinicRelationships, {
      doctype: 'CRM Lead',
      docname: 'lead-fixture',
    })
    app.mount(root)
    await settle()
  }

  const button = (text) =>
    [...root.querySelectorAll('button')].find(
      (element) => element.textContent.trim() === text,
    )

  const click = async (text) => {
    expect(button(text), text).toBeTruthy()
    button(text).click()
    await settle()
  }

  const input = async (element, value) => {
    element.value = value
    element.dispatchEvent(
      new Event(element.tagName === 'SELECT' ? 'change' : 'input', {
        bubbles: true,
      }),
    )
    await settle()
  }

  const submit = async () => {
    root
      .querySelector('form')
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await settle()
  }

  beforeEach(() => {
    call.mockReset()
    scope = effectScope()
  })

  afterEach(() => {
    app?.unmount()
    app = null
    root?.remove()
    root = null
    scope.stop()
    vi.restoreAllMocks()
  })

  describe('clinic relationship panel', () => {
    it('requires explicit patient selection and relationship, preserving the same request ID on retry', async () => {
      const storage = vi.spyOn(Storage.prototype, 'setItem')
      await mount()
      await click('Vincular paciente existente')
      await input(root.querySelector('input[type="search"]'), 'Ana')
      await submit()
      await click('Ana Fixture · PAT-PRIVATE')
      await input(root.querySelector('select'), 'Guardian')
      let attempts = 0
      const previous = call.getMockImplementation()
      call.mockImplementation(async (method, args) => {
        if (method === EXECUTE && attempts++ === 0)
          throw new Error('connection lost')
        return previous(method, args)
      })
      await click('Confirmar vínculo')
      expect(root.querySelector('input').value).toBe('Ana')
      expect(root.textContent).toContain('No pudimos confirmar el resultado')
      await click('Confirmar vínculo')
      const writes = call.mock.calls
        .filter(([method]) => method === EXECUTE)
        .map(([, args]) => args)
      expect(writes).toHaveLength(2)
      expect(writes[0].request_id).toBe(writes[1].request_id)
      expect(writes[0]).toMatchObject({
        provider: 'clinica:clinic',
        entity: { doctype: 'CRM Lead', name: 'lead-fixture' },
        action: 'link_patient',
        payload: { patient: 'PAT-PRIVATE', relationship: 'Guardian' },
        version: 'version-1',
      })
      expect(root.querySelector('form')).toBeNull()
      expect(storage).not.toHaveBeenCalled()
    })

    it('registers only explicit identity fields with server-provided sex options', async () => {
      await mount()
      await click('Registrar paciente')
      const values = ['Ana', 'Fixture', 'Prueba', '1990-01-02', '+526691234567']
      for (const [index, element] of [
        ...root.querySelectorAll('input'),
      ].entries())
        await input(element, values[index])
      await input(root.querySelector('select'), 'Female')
      await submit()
      const [, request] = call.mock.calls.find(([method]) => method === EXECUTE)
      expect(request.action).toBe('register_patient')
      expect(request.payload).toEqual({
        first_name: 'Ana',
        last_name: 'Fixture',
        maternal_surname: 'Prueba',
        dob: '1990-01-02',
        mobile: '+526691234567',
        sex: 'Female',
      })
      expect(request.payload).not.toHaveProperty('request_id')
      expect(request.request_id).toMatch(/^[\da-f-]{36}$/)
    })

    it('uses only the opaque link in booking URLs and confirms unlinking separately', async () => {
      const context = fixture([{ ...link, id: 'opaque/link?1' }])
      context.appointments = [
        {
          id: 'appointment-1',
          link: 'opaque/link?1',
          start: '2026-09-15T18:00:00Z',
          end: '2026-09-15T18:30:00Z',
          status: 'Confirmed',
          label: 'Cita',
        },
      ]
      await mount(context)
      expect(root.querySelector('a').getAttribute('href')).toBe(
        '/clinica#crm-link=opaque%2Flink%3F1',
      )
      expect(root.textContent).toContain('Próximas citas')
      expect(root.textContent).toContain('Confirmada')
      await click('Quitar vínculo')
      expect(call.mock.calls.some(([method]) => method === EXECUTE)).toBe(false)
      await click('Confirmar desvinculación')
      expect(
        call.mock.calls.find(([method]) => method === EXECUTE)[1],
      ).toMatchObject({
        action: 'unlink_patient',
        payload: { link: 'opaque/link?1' },
      })
    })

    it('preserves drafts on transient revalidation but clears all protected data when read access is revoked', async () => {
      await mount(fixture([link]))
      await click('Registrar paciente')
      await input(root.querySelector('input'), 'Sensitive draft')
      call.mockRejectedValue(new Error('offline'))
      window.dispatchEvent(new Event('focus'))
      await settle()
      expect(root.querySelector('input').value).toBe('Sensitive draft')
      call.mockResolvedValue({
        constraints: [{ code: 'permission_denied', severity: 'block' }],
      })
      window.dispatchEvent(new Event('focus'))
      await settle()
      expect(root.textContent).not.toContain('Ana Fixture')
      expect(root.querySelector('form')).toBeNull()
      expect(root.textContent).toContain('Se borraron los datos')
      call.mockResolvedValue(fixture())
      await click('Actualizar')
      call.mockResolvedValue({
        canCreatePatient: true,
        sexes: [{ value: 'Female', label: 'Femenino' }],
      })
      await click('Registrar paciente')
      expect(root.querySelector('input').value).toBe('')
    })

    it('does not expose unsupported actions in a read-only context', async () => {
      await mount({ ...fixture([link]), actions: [] })
      expect(button('Vincular paciente existente')).toBeUndefined()
      expect(button('Registrar paciente')).toBeUndefined()
      expect(button('Quitar vínculo')).toBeUndefined()
      expect(root.querySelector('a')).toBeNull()
    })
  })

  describe('clinic request lifecycle and wire projections', () => {
    it('discards late patient search and mutation results after context navigation', async () => {
      const record = ref({ doctype: 'Contact', name: 'old' })
      const pending = {}
      call.mockImplementation((method) => {
        if (method === CONTEXT) return Promise.resolve(fixture())
        return new Promise((resolve) => {
          pending[method] = resolve
        })
      })
      const state = scope.run(() => useClinicRelationships(() => record.value))
      await settle()
      state.findPatients('Ana')
      state.execute('link_patient', {
        patient: 'old-patient',
        relationship: 'Patient',
      })
      record.value = { doctype: 'Contact', name: 'new' }
      await settle()
      pending['clinica.api.patients']([
        { name: 'old-patient', patient_name: 'Old private identity' },
      ])
      pending[EXECUTE]({ context: fixture([link]) })
      await settle()
      expect(state.candidates.value).toEqual([])
      expect(state.context.value.links).toEqual([])
    })

    it('refreshes stale versions without changing unchanged mutation identity', async () => {
      let reads = 0
      let writes = 0
      call.mockImplementation(async (method) => {
        if (method === CONTEXT) return { ...fixture(), version: `v${++reads}` }
        return writes++ === 0
          ? { constraints: [{ code: 'stale_version' }] }
          : { context: fixture([link]), replayed: false }
      })
      const state = scope.run(() =>
        useClinicRelationships(() => ({ doctype: 'CRM Deal', name: 'deal' })),
      )
      await settle()
      const payload = { patient: 'patient', relationship: 'Patient' }
      await state.execute('link_patient', payload)
      expect(state.errorCode.value).toBe('stale_version')
      expect(state.context.value.version).toBe('v2')
      await state.execute('link_patient', payload)
      const mutations = call.mock.calls
        .filter(([method]) => method === EXECUTE)
        .map(([, args]) => args)
      expect(mutations[0].request_id).toBe(mutations[1].request_id)
      expect(mutations[1].version).toBe('v2')
    })

    it('changes retry identity for edited payloads and strips unexpected context fields', () => {
      let next = 0
      const identity = retryIdentity(() => String(++next))
      expect(identity.for('link_patient', { patient: 'one' })).toBe('1')
      expect(identity.for('link_patient', { patient: 'one' })).toBe('1')
      expect(identity.for('link_patient', { patient: 'two' })).toBe('2')
      expect(
        clinicContext({ ...fixture([link]), medical_notes: 'must not copy' }),
      ).not.toHaveProperty('medical_notes')
      expect(bookingRoute('a/b')).toBe('/clinica#crm-link=a%2Fb')
      expect(() => clinicContext({ ...fixture(), schemaVersion: 2 })).toThrow()
    })
  })
})

// «Escribiendo…» and «Visto» for the customer: one request per conversation and
// kind within its spacing, none from a hidden tab or without a conversation, and a
// switch the shop has off stays quiet for a while instead of asking per keystroke.
describe('customerSignals', () => {
  beforeAll(() => useStubs('customerSignals'))

  const flush = async () => {
    for (let i = 0; i < 4; i++) await Promise.resolve()
  }

  const conv = { conversation: 'a'.repeat(64) }

  const thread = {
    reference_doctype: 'CRM Deal',
    reference_name: 'CRM-DEAL-0001',
    phone: '5216691234567',
  }

  beforeEach(() => {
    resetCustomerSignals()
    call2.mockReset()
    call2.mockResolvedValue({ queued: true })
  })

  afterEach(() => {
    Object.defineProperty(document, 'hidden', {
      value: false,
      configurable: true,
    })
  })

  describe('sendCustomerSignal', () => {
    it('sends the kind with the conversation or the thread', async () => {
      expect(sendCustomerSignal('typing', conv, 1000)).toBe(true)
      expect(sendCustomerSignal('read', thread, 1000)).toBe(true)
      await flush()
      expect(call2.mock.calls).toEqual([
        ['crm.api.conversation_signals.signal', { kind: 'typing', ...conv }],
        ['crm.api.conversation_signals.signal', { kind: 'read', ...thread }],
      ])
    })

    it('spaces typing and read per conversation', () => {
      expect(sendCustomerSignal('typing', conv, 1000)).toBe(true)
      expect(sendCustomerSignal('typing', conv, 1000 + TYPING_EVERY - 1)).toBe(
        false,
      )
      expect(sendCustomerSignal('typing', thread, 1001)).toBe(true)
      expect(sendCustomerSignal('typing', conv, 1000 + TYPING_EVERY)).toBe(true)
      expect(sendCustomerSignal('read', conv, 1000)).toBe(true)
      expect(sendCustomerSignal('read', conv, 1000 + READ_EVERY - 1)).toBe(
        false,
      )
    })

    it('sends nothing without a conversation, for another kind, or from a hidden tab', () => {
      expect(sendCustomerSignal('typing', null)).toBe(false)
      expect(sendCustomerSignal('typing', { ...thread, phone: '' })).toBe(false)
      expect(sendCustomerSignal('note', conv)).toBe(false)
      Object.defineProperty(document, 'hidden', {
        value: true,
        configurable: true,
      })
      expect(sendCustomerSignal('read', conv)).toBe(false)
      expect(call2).not.toHaveBeenCalled()
    })

    it('stays quiet for a while once the shop has it off', async () => {
      call2.mockResolvedValue({ queued: false, reason: 'off' })
      const start = Date.now()
      expect(sendCustomerSignal('typing', conv, start)).toBe(true)
      await flush()
      expect(sendCustomerSignal('typing', thread, start + TYPING_EVERY)).toBe(
        false,
      )
      expect(sendCustomerSignal('read', conv, start)).toBe(true)
      expect(
        sendCustomerSignal('typing', thread, Date.now() + OFF_FOR + 1),
      ).toBe(true)
    })

    it('never surfaces a failed request', async () => {
      call2.mockRejectedValue(new Error('offline'))
      expect(sendCustomerSignal('read', conv)).toBe(true)
      await flush()
    })
  })
})

// Phone-normalization helper for duplicate detection. Pure logic — this matrix
// MUST match the backend contract in doco_marketing/services/dedupe.py ::
// normalize_phone (and its own test matrix in
// doco_marketing/tests/test_dedupe.py).
describe('dedupe', () => {
  beforeAll(() => useStubs('dedupe'))

  describe('normalizePhone', () => {
    it('keeps the last 10 digits, stripping prefixes and formatting', () => {
      const cases = [
        ['5512345678', '5512345678'], // bare 10-digit local
        ['525512345678', '5512345678'], // 52 country prefix
        ['5215512345678', '5512345678'], // 521 WhatsApp/mobile prefix
        ['+52 55 1234 5678', '5512345678'], // + and spaces
        ['55-1234-5678', '5512345678'], // dashes
        ['  (55) 1234 5678 ', '5512345678'], // parens + surrounding space
        ['521 55 1234 5678', '5512345678'], // 521 + spaces
      ]
      for (const [raw, expected] of cases) {
        expect(normalizePhone(raw), `input=${JSON.stringify(raw)}`).toBe(
          expected,
        )
      }
    })

    it('returns fewer-than-10-digit input unchanged (weak key, never mass-matches)', () => {
      expect(normalizePhone('12345')).toBe('12345')
      expect(normalizePhone('')).toBe('')
      expect(normalizePhone(null)).toBe('')
      expect(normalizePhone(undefined)).toBe('')
    })

    it('distinct local numbers do not collide', () => {
      expect(normalizePhone('5215512345678')).not.toBe(
        normalizePhone('5215599998888'),
      )
    })
  })
})

describe('duplicateReview', () => {
  beforeAll(() => useStubs('duplicateReview'))

  describe('duplicate review helpers', () => {
    it('names linked records in Spanish, singular and plural', () => {
      expect(linkLabel('CRM Deal', 1)).toBe('1 trato')
      expect(linkLabel('CRM Deal', 7)).toBe('7 tratos')
      expect(linkLabel('Repair Order', 2)).toBe('2 órdenes de reparación')
      expect(linkLabel('Unknown Doctype', 3)).toBe('3 Unknown Doctype')
    })

    it('summarizes business records first and caps the list', () => {
      const links = {
        Comment: 5,
        'Sales Invoice': 3,
        'CRM Deal': 7,
        Customer: 1,
        'Repair Order': 1,
      }
      expect(linkSummary(links)).toBe(
        '7 tratos · 1 orden de reparación · 3 facturas · 5 comentarios · 1 tipo más',
      )
      // a card names the two that matter, without a vague tail
      expect(linkSummary(links, 2, false)).toBe(
        '7 tratos · 1 orden de reparación',
      )
      expect(linkSummary({})).toBe('Sin registros vinculados')
      expect(linkSummary({ 'CRM Deal': 0 })).toBe('Sin registros vinculados')
    })

    it('keeps by default the record with the customer work, then the oldest', () => {
      const a = { name: 'A', creation: '2025-01-01', links: { Comment: 1 } }
      const b = { name: 'B', creation: '2026-01-01', links: { 'CRM Deal': 7 } }
      const c = { name: 'C', creation: '2024-01-01', links: { Comment: 1 } }
      expect(defaultSurvivor([a, b]).name).toBe('B')
      expect(defaultSurvivor([a, c]).name).toBe('C')
    })

    it('asks only about fields that really differ', () => {
      const keep = { fields: { first_name: 'Ana', last_name: 'López' } }
      const drop = {
        fields: { first_name: 'Ana', last_name: 'Lopez Ruiz', designation: '' },
      }
      expect(
        differingFields(['first_name', 'last_name', 'designation'], keep, drop),
      ).toEqual(['last_name'])
    })

    it('sends only the duplicate values the person chose, with both versions', () => {
      const keep = { name: 'K', modified: '2026-10-15 10:00:00' }
      const drop = { name: 'D', modified: '2026-10-14 09:00:00' }
      expect(
        mergePayload(keep, drop, { last_name: 'source', first_name: 'target' }),
      ).toEqual({
        source: 'D',
        target: 'K',
        expected: {
          source: '2026-10-14 09:00:00',
          target: '2026-10-15 10:00:00',
        },
        keep: { last_name: 'source' },
        confirmed: true,
      })
    })

    it('labels reasons and strengths in Spanish', () => {
      expect(reasonLabel({ kind: 'phone', label: '669 123 4567' })).toBe(
        'Mismo teléfono: 669 123 4567',
      )
      expect(reasonLabel({ kind: 'email', label: 'ana@gmail.com' })).toBe(
        'Mismo correo: ana@gmail.com',
      )
      expect(STRENGTH.shared_phone.label).toMatch(/nombres no coinciden/)
    })
  })
})
