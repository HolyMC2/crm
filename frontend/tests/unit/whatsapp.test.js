import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'
import WhatsAppReviewCard from '@/components/doco/WhatsAppReviewCard.vue'
import { call, toast } from 'frappe-ui'
import WhatsAppManualBox from '@/components/Activities/WhatsAppManualBox.vue'
import {
  aboutLine,
  deskHref,
  displayPhone,
  recordRoute,
  relativeAge,
} from '@/utils/reviewCardFormat'
import {
  originLabel,
  orphanChip,
  replyWindow,
  statusTick,
  windowNotice,
} from '../../src/utils/messengerOrigin.js'
import { useStubs } from './helpers/mockSwitch.js'
import { UNDO_MS } from '@/utils/undoWindow'

const api = vi.hoisted(() => ({ calls: [], behavior: async () => ({}) }))

const session = vi.hoisted(() => ({ manager: true }))

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Avatar',
    'Dropdown',
    'call',
    'createResource',
    'dayjs',
    'dayjsLocal',
    'getConfig',
    'toast',
  ])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      whatsappReviewCard: () => ({
        Avatar: defineComponent({
          props: ['label', 'size'],
          setup: (p) => () => h('span', { 'data-avatar': p.label }),
        }),
        FeatherIcon: defineComponent({
          props: ['name'],
          setup: (p) => () => h('i', { 'data-icon': p.name }),
        }),
        call: (...args) => {
          api.calls.push(args)
          return api.behavior(...args)
        },
        toast: {
          success() {},
          error() {},
          info() {},
          loading() {},
          dismiss() {},
        },
      }),
      whatsappChannelMode: () => ({
        createResource: (options) => {
          const resource = { options, fetch: vi.fn() }
          h2.resources[options.url] = resource
          return resource
        },
      }),
      whatsappManualBox: () => ({ call: vi.fn(), toast: { error: vi.fn() } }),
      messengerOrigin: () => ({
        Dropdown: defineComponent({
          setup:
            (_, { slots }) =>
            () =>
              slots.default?.(),
        }),
        call: async (url, args) => {
          api2.calls.push([url, args])
          return api2.origins
        },
      }),
    },
    () => base,
  )
})

vi.mock('vue-router', () => ({
  RouterLink: defineComponent({
    props: ['to'],
    setup:
      (p, { slots }) =>
      () =>
        h('a', { 'data-route': JSON.stringify(p.to) }, slots.default?.()),
  }),
}))

vi.mock('@/stores/users', () => ({
  usersStore: () => ({ isManager: () => session.manager }),
}))

const h2 = vi.hoisted(() => ({ resources: {} }))

const api2 = vi.hoisted(() => ({ calls: [], origins: {} }))

vi.mock('@/composables/useArchivos', () => ({ archivosHref: () => '#' }))

vi.mock('@/composables/muelleShell', () => ({ shellBoot: { value: {} } }))

vi.mock('@/vendor/muelle-shell/contracts', () => ({
  moduleEnabled: () => false,
}))

vi.mock('@/composables/useConversationArchivos', () => ({
  useConversationArchivos: () => ({
    saved: {},
    isBusy: () => false,
    refreshSaved() {},
    save() {},
    linkTo() {},
  }),
  whatsappSaveArgs: () => ({}),
  isWhatsappInboxMessage: () => false,
  collectFileUrls: () => [],
}))

describe('whatsappReviewCard', () => {
  beforeAll(() => useStubs('whatsappReviewCard'))

  const mounted = []

  function mount(props) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp({ render: () => h(WhatsAppReviewCard, props) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    mounted.push({ app, el })
    return el
  }

  afterEach(() => {
    mounted.splice(0).forEach(({ app, el }) => {
      app.unmount()
      el.remove()
    })
  })

  beforeEach(() => {
    api.calls = []
    session.manager = true
  })

  const dealRow = (extra = {}) => ({
    name: 'hh59vh33oi',
    status: 'Pendiente',
    to: '5215555550000',
    template: 'equipo_listo-',
    template_label: 'equipo_listo',
    auto: 0,
    source: 'taller.tracker_notify:Listo para Entregar',
    reference_doctype: 'CRM Deal',
    reference_name: 'CRM-DEAL-2026-00968',
    preview: '¡Buenas noticias, Test! Tu celular ya está listo.',
    creation: '2026-09-08 12:00:00',
    context: {
      kind: 'CRM Deal',
      customer_name: 'Test Orders',
      customer_phone: '+5215555550000',
      device: 'Realme C63',
      repair_type: 'Quitar Virus',
      title: 'Realme C63 — Test Orders',
      status: 'Aprobado',
      owner_name: 'Ana Vendedora',
      repair_order: 'RO-00838',
      repair_status: 'Listo para Entregar',
    },
    ...extra,
  })

  describe('WhatsAppReviewCard', () => {
    it('leads with who the message is for and what it is about, linked to the deal', () => {
      const el = mount({ row: dealRow() })
      const text = el.textContent
      expect(el.querySelector('[data-avatar]').dataset.avatar).toBe(
        'Test Orders',
      )
      const nameLink = [...el.querySelectorAll('a[data-route]')].find(
        (a) => a.textContent.trim() === 'Test Orders',
      )
      expect(JSON.parse(nameLink.dataset.route)).toEqual({
        name: 'Deal 360',
        params: { dealId: 'CRM-DEAL-2026-00968' },
      })
      // The old «+521» mobile prefix reads as today's «+52».
      expect(text).toContain('+52 555 555 0000')
      expect(text).toContain('Quitar Virus · Realme C63')
      const ro = el.querySelector('a[href="/taller/orders/RO-00838"]')
      expect(ro.textContent).toContain('Listo para Entregar')
      // Workers see words, not folios or deal IDs.
      expect(ro.textContent).toContain('Reparación')
      expect(ro.textContent).not.toContain('RO-00838')
      expect(text).toContain('Trato · Aprobado')
      expect(text).not.toContain('CRM-DEAL')
      expect(text).toContain('Ana Vendedora')
      // an id-shaped label from the server reads as words too
      expect(text).toContain('Equipo listo')
      expect(text).not.toContain('equipo_listo')
      expect(text).toContain('Pendiente')
      expect(text).toContain('Abrir trato')
      expect(
        [...el.querySelectorAll('button')].map((b) => b.textContent.trim()),
      ).toEqual(expect.arrayContaining(['Editar', 'Enviar', 'No enviar']))
      const card = el.querySelector('[data-review-card]')
      expect(card.className).toContain(
        'bg-[var(--muelle-surface-container-low)]',
      )
      expect(card.className).not.toContain('border')
      expect(el.querySelector('[data-review-enviar]').dataset.kitButton).toBe(
        'subtle',
      )
      expect(
        el.querySelector('[data-review-no-enviar]').dataset.kitButton,
      ).toBe('ghost')
    })

    it('shows «No enviado» on a declined history card', () => {
      const el = mount({ row: dealRow({ status: 'Cancelado' }) })
      expect(el.querySelector('[data-ui-status]').textContent.trim()).toBe(
        'No enviado',
      )
      expect(el.textContent).not.toContain('Cancelado')
    })

    it('hides the identity header inside a conversation but keeps status, age and actions', () => {
      const el = mount({ row: dealRow(), showContext: false })
      expect(el.querySelector('[data-avatar]')).toBeNull()
      expect(el.textContent).not.toContain('Abrir trato')
      expect(el.textContent).toContain('Pendiente')
      expect(el.querySelector('a[href="/taller/orders/RO-00838"]')).toBeNull()
      expect(
        [...el.querySelectorAll('button')].map((b) => b.textContent.trim()),
      ).toContain('Enviar')
    })

    it('shows no customer-facing actions to a non-manager', () => {
      session.manager = false
      const el = mount({ row: dealRow() })
      expect(el.querySelectorAll('button').length).toBe(0)
      expect(el.textContent).toContain('Test Orders')
    })

    it('renders an order-referenced row without a deal chip or SPA link', () => {
      const el = mount({
        row: dealRow({
          reference_doctype: 'Repair Order',
          reference_name: 'RO-01041',
          context: {
            kind: 'Repair Order',
            customer_name: 'Test Warranty',
            repair_order: 'RO-01041',
            repair_status: 'Entregado',
            device: 'TWIP DEV',
          },
        }),
      })
      expect(el.querySelector('a[data-route]')).toBeNull()
      expect(
        el.querySelector('a[href="/taller/orders/RO-01041"]').textContent,
      ).toContain('Entregado')
      expect(el.textContent).not.toContain('Trato ')
      expect(el.textContent).toContain('TWIP DEV')
    })

    it('names the contact behind the number when the reference is gone, without linking the dead reference', () => {
      const el = mount({
        row: dealRow({
          reference_doctype: 'Repair Order',
          reference_name: 'RO-09999',
          context: {
            kind: 'Repair Order',
            customer_name: 'Pablo Hernández',
            customer_phone: '6951131449',
            contact: 'Pablo Hernández',
          },
        }),
      })
      const nameLink = [...el.querySelectorAll('a[data-route]')].find(
        (a) => a.textContent.trim() === 'Pablo Hernández',
      )
      expect(JSON.parse(nameLink.dataset.route)).toEqual({
        name: 'Contact',
        params: { contactId: 'Pablo Hernández' },
      })
      expect(el.textContent).toContain('695 113 1449')
      expect(el.textContent).toContain('Abrir contacto')
      expect(el.querySelector('a[href*="/app/repair-order/"]')).toBeNull()
    })

    it('falls back to the raw recipient and a placeholder when nothing resolved', () => {
      const el = mount({
        row: dealRow({ context: { kind: 'CRM Deal' }, template_label: null }),
      })
      expect(el.textContent).toContain('Sin nombre')
      expect(el.textContent).toContain('+52 555 555 0000')
      // A template id is humanized, never shown raw.
      expect(el.textContent).toContain('Equipo listo')
      expect(el.textContent).not.toContain('equipo_listo')
    })

    it('drops the status chip when the list is already filtered to that status', () => {
      const shown = mount({ row: dealRow() })
      expect(shown.textContent).toContain('Pendiente')
      const hidden = mount({ row: dealRow(), hideStatus: true })
      expect(hidden.textContent).not.toContain('Pendiente')
    })

    it('reads the variables of a row that carries none, and sends the edited ones after the undo window', async () => {
      vi.useFakeTimers()
      api.behavior = async (method) => {
        if (method.endsWith('get_row_template_vars')) {
          return {
            variables: [
              {
                index: 1,
                placeholder: '{{1}}',
                value: 'Test',
                field: 'customer_name',
              },
              { index: 2, placeholder: '{{2}}', value: 'RO-12', field: '' },
            ],
            reference_doctype: 'CRM Deal',
            reference_name: 'CRM-DEAL-2026-00968',
          }
        }
        if (method.endsWith('get_template_field_options'))
          return [{ value: 'customer_name', label: 'Nombre del cliente' }]
        return {}
      }
      const el = mount({ row: dealRow() })
      const buttons = () => [...el.querySelectorAll('button')]
      buttons()
        .find((b) => b.textContent.trim() === 'Editar')
        .click()
      await Promise.resolve()
      await nextTick()
      await Promise.resolve()
      await nextTick()
      const editor = el.querySelector('[data-review-vars-editor]')
      expect(editor.querySelectorAll('[data-kit-field]').length).toBe(4)
      expect(editor.textContent).toContain('Nombre del cliente')
      expect(editor.textContent).toContain('Escrito a mano')
      expect(editor.textContent).not.toContain('{{1}}')
      expect(editor.querySelector('.font-mono')).toBeNull()
      const field = el.querySelector('input[type="text"]')
      field.value = 'Pablo'
      field.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
      buttons()
        .find((b) => b.textContent.trim() === 'Enviar')
        .click()
      expect(api.calls.find(([m]) => m.endsWith('.approve'))).toBeUndefined()
      await vi.advanceTimersByTimeAsync(UNDO_MS)
      const approve = api.calls.find(([m]) => m.endsWith('.approve'))
      vi.useRealTimers()
      expect(approve[1]).toEqual({
        name: 'hh59vh33oi',
        body_param: { 1: 'Pablo', 2: 'RO-12' },
      })
    })
  })
})

describe('whatsappChannelMode', () => {
  beforeAll(() => useStubs('whatsappChannelMode'))

  async function load() {
    vi.resetModules()
    h2.resources = {}
    return import('@/composables/whatsapp')
  }

  describe('site WhatsApp channel mode', () => {
    beforeEach(() => {
      vi.clearAllMocks()
      localStorage.clear()
    })

    it('starts from the mode this browser last saw, and the server corrects it', async () => {
      let wa = await load()
      expect([wa.whatsappMode.value, wa.whatsappModeKnown.value]).toEqual([
        'off',
        false,
      ])
      h2.resources['frappe_whatsapp.channel.get_channel'].options.onSuccess({
        mode: 'api',
      })
      expect(wa.whatsappModeKnown.value).toBe(true)

      // a reload opens a conversation's messages before any lookup answers
      wa = await load()
      expect([wa.whatsappEnabled.value, wa.whatsappModeKnown.value]).toEqual([
        true,
        true,
      ])
      h2.resources['frappe_whatsapp.channel.get_channel'].options.onSuccess({
        mode: 'off',
      })
      expect(wa.whatsappEnabled.value).toBe(false)
      wa = await load()
      expect(wa.whatsappMode.value).toBe('off')
    })

    it('reads the one channel from frappe_whatsapp with a GET once it is installed', async () => {
      await load()
      const channel = h2.resources['frappe_whatsapp.channel.get_channel']
      expect(channel.options).toMatchObject({ method: 'GET' })
      expect(channel.options.auto).toBeFalsy()
      h2.resources['crm.api.whatsapp.is_whatsapp_installed'].options.onSuccess(
        true,
      )
      expect(channel.fetch).toHaveBeenCalledTimes(1)
    })

    it('never calls the channel method on a site without frappe_whatsapp', async () => {
      const wa = await load()
      h2.resources['crm.api.whatsapp.is_whatsapp_installed'].options.onSuccess(
        false,
      )
      expect(
        h2.resources['frappe_whatsapp.channel.get_channel'].fetch,
      ).not.toHaveBeenCalled()
      expect(wa.whatsappTabEnabled.value).toBe(false)
    })

    it('manual mode exposes only the manual action and the shop number', async () => {
      const wa = await load()
      h2.resources['frappe_whatsapp.channel.get_channel'].options.onSuccess({
        mode: 'manual',
        shop_number: '+52 55 0000 0000',
        sender_hint: 'Envía desde el WhatsApp del negocio (+52 55 0000 0000).',
      })
      expect(wa.whatsappManual.value).toBe(true)
      expect(wa.whatsappEnabled.value).toBe(false)
      expect(wa.whatsappTabEnabled.value).toBe(true)
      expect(wa.whatsappShopNumber.value).toBe('+52 55 0000 0000')
    })

    it('api and off never enable the manual action', async () => {
      const wa = await load()
      const onSuccess =
        h2.resources['frappe_whatsapp.channel.get_channel'].options.onSuccess
      onSuccess({ mode: 'api' })
      expect([wa.whatsappEnabled.value, wa.whatsappManual.value]).toEqual([
        true,
        false,
      ])
      onSuccess({ mode: 'off' })
      expect([
        wa.whatsappEnabled.value,
        wa.whatsappManual.value,
        wa.whatsappTabEnabled.value,
      ]).toEqual([false, false, false])
    })

    it('without the channel module the API-only behaviour is kept', async () => {
      const wa = await load()
      h2.resources['frappe_whatsapp.channel.get_channel'].options.onError()
      const legacy = h2.resources['crm.api.whatsapp.is_whatsapp_enabled']
      expect(legacy.fetch).toHaveBeenCalled()
      legacy.options.onSuccess(true)
      expect(wa.whatsappEnabled.value).toBe(true)
      expect(wa.whatsappManual.value).toBe(false)
      legacy.options.onSuccess(false)
      expect(wa.whatsappTabEnabled.value).toBe(false)
    })
  })
})

describe('whatsappManualBox', () => {
  beforeAll(() => useStubs('whatsappManualBox'))

  const cleanups = []

  afterEach(() => {
    cleanups.splice(0).forEach((fn) => fn())
    vi.resetAllMocks()
  })

  function backend({ phone = '525512345678', business = '', prepared } = {}) {
    call.mockImplementation(async (method, params) => {
      switch (method) {
        case 'crm.api.whatsapp_channel.get_record_channel':
          return {
            mode: 'manual',
            phone,
            url: phone ? `https://wa.me/${phone}` : null,
            shop_number: business,
          }
        case 'crm.api.whatsapp_channel.list_manual_templates':
          return [{ name: 'bienvenida', template: 'Hola {{1}}' }]
        case 'crm.api.whatsapp.get_quick_replies':
          return [{ label: 'Cita', text: '¿Sigue en pie la cita?' }]
        case 'crm.api.whatsapp_channel.prepare_manual_message':
          return prepared || { text: `Hola ${params.template}`, missing: [] }
        case 'crm.api.whatsapp_channel.log_manual_open':
          return 'COMMENT-1'
      }
    })
  }

  async function mount(props = {}) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const logged = vi.fn()
    const app = createApp(WhatsAppManualBox, {
      doctype: 'CRM Lead',
      docname: 'LEAD-1',
      onLogged: logged,
      ...props,
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    // never let the test navigate; the component's own click handler still runs
    el.addEventListener('click', (e) => e.preventDefault())
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await vi.waitFor(() =>
      expect(
        el.querySelector('[data-testid="wa-manual-chips"]'),
      ).not.toBeNull(),
    )
    return { el, logged }
  }

  const chip = (el, label) =>
    [...el.querySelectorAll('button')].find((b) =>
      b.textContent.includes(label),
    )

  const openLink = (el) => el.querySelector('[data-testid="wa-manual-open"]')

  describe('manual WhatsApp composer', () => {
    it('fills a template with the record and opens wa.me through a real new-tab link', async () => {
      backend({ business: '+52 55 0000 0000' })
      const { el, logged } = await mount()
      expect(el.textContent).toContain(
        'Envía desde el WhatsApp del negocio: +52 55 0000 0000',
      )

      chip(el, 'bienvenida').click()
      await vi.waitFor(() =>
        expect(el.querySelector('textarea').value).toBe('Hola bienvenida'),
      )
      expect(call).toHaveBeenCalledWith(
        'crm.api.whatsapp_channel.prepare_manual_message',
        {
          reference_doctype: 'CRM Lead',
          reference_name: 'LEAD-1',
          template: 'bienvenida',
        },
      )
      await nextTick()
      const link = openLink(el)
      expect(link.tagName).toBe('A')
      expect(link.getAttribute('target')).toBe('_blank')
      expect(link.getAttribute('href')).toBe(
        'https://wa.me/525512345678?text=Hola%20bienvenida',
      )

      link.click()
      expect(call).toHaveBeenCalledWith(
        'crm.api.whatsapp_channel.log_manual_open',
        {
          reference_doctype: 'CRM Lead',
          reference_name: 'LEAD-1',
          text: 'Hola bienvenida',
          template: 'bienvenida',
        },
      )
      await vi.waitFor(() => expect(logged).toHaveBeenCalled())
      expect(el.textContent).toContain('envío no confirmado')
    })

    it('a quick reply or free text goes verbatim into the link', async () => {
      backend()
      const { el } = await mount()
      chip(el, 'Cita').click()
      await nextTick()
      expect(openLink(el).getAttribute('href')).toBe(
        'https://wa.me/525512345678?text=%C2%BFSigue%20en%20pie%20la%20cita%3F',
      )
      const area = el.querySelector('textarea')
      area.value = 'Listo & pagado'
      area.dispatchEvent(new Event('input'))
      await nextTick()
      expect(openLink(el).getAttribute('href')).toBe(
        'https://wa.me/525512345678?text=Listo%20%26%20pagado',
      )
    })

    it('warns about record fields the template could not fill', async () => {
      backend({ prepared: { text: 'Hola , tu folio', missing: ['lead_name'] } })
      const { el } = await mount()
      chip(el, 'bienvenida').click()
      await vi.waitFor(() =>
        expect(el.textContent).toContain(
          'Faltan datos del registro: lead_name',
        ),
      )
    })

    it('holds the link until every {{n}} hole is filled by hand', async () => {
      backend({
        prepared: { text: 'Hola {{1}}, tu pedido', missing: ['Dato 1'] },
      })
      const { el } = await mount()
      chip(el, 'bienvenida').click()
      await vi.waitFor(() =>
        expect(
          el.querySelector('[data-testid="wa-manual-holes"]'),
        ).not.toBeNull(),
      )
      expect(openLink(el)).toBeNull()
      const area = el.querySelector('textarea')
      area.value = 'Hola Ana, tu pedido'
      area.dispatchEvent(new Event('input'))
      await nextTick()
      expect(openLink(el).getAttribute('href')).toBe(
        'https://wa.me/525512345678?text=Hola%20Ana%2C%20tu%20pedido',
      )
    })

    it('offers no link when the record has no dialable number', async () => {
      backend({ phone: null })
      const { el } = await mount()
      await nextTick()
      expect(openLink(el)).toBeNull()
      expect(el.textContent).toContain(
        'Este registro no tiene un número de WhatsApp válido.',
      )
      expect(toast.error).not.toHaveBeenCalled()
    })
  })
})

describe('reviewCardFormat', () => {
  beforeAll(() => useStubs('reviewCardFormat'))

  describe('review card phone display', () => {
    it('groups the local ten digits and keeps whatever prefix the data carries', () => {
      expect(displayPhone('5216951131449')).toBe('+521 695 113 1449')
      expect(displayPhone('526951131449')).toBe('+52 695 113 1449')
      expect(displayPhone('+1 (415) 555-0100')).toBe('+1 415 555 0100')
      expect(displayPhone('6951131449')).toBe('695 113 1449')
    })
    it('leaves short or empty values untouched', () => {
      expect(displayPhone('12345')).toBe('12345')
      expect(displayPhone(null)).toBe('')
    })
  })

  describe('review card links', () => {
    it('routes deals to Deal 360 and leads to the lead page', () => {
      expect(recordRoute('CRM Deal', 'CRM-DEAL-2026-00407')).toEqual({
        name: 'Deal 360',
        params: { dealId: 'CRM-DEAL-2026-00407' },
      })
      expect(recordRoute('CRM Lead', 'CRM-LEAD-1')).toEqual({
        name: 'Lead',
        params: { leadId: 'CRM-LEAD-1' },
      })
      expect(recordRoute('Repair Order', 'RO-00255')).toBeNull()
      expect(recordRoute('CRM Deal', '')).toBeNull()
    })
    it('falls back to the contact behind the number when the reference has no page', () => {
      expect(
        recordRoute('Repair Order', 'RO-00255', 'Pablo Hernández'),
      ).toEqual({
        name: 'Contact',
        params: { contactId: 'Pablo Hernández' },
      })
      expect(recordRoute('CRM Deal', 'CRM-DEAL-1', 'Pablo')).toEqual({
        name: 'Deal 360',
        params: { dealId: 'CRM-DEAL-1' },
      })
    })
    it('builds Desk links with the slug convention and encodes the name', () => {
      expect(deskHref('Repair Order', 'RO-00255')).toBe(
        '/app/repair-order/RO-00255',
      )
      expect(deskHref('CRM Deal', 'A B')).toBe('/app/crm-deal/A%20B')
      expect(deskHref('', 'X')).toBeNull()
    })
  })

  describe('review card identity line', () => {
    it('joins repair type, device, title and organization without repeats', () => {
      expect(
        aboutLine({
          repair_type: 'Cambio de pantalla',
          device: 'iPhone 12',
          title: 'cambio de pantalla',
        }),
      ).toBe('Cambio de pantalla · iPhone 12')
      expect(
        aboutLine({ device: ' ', title: 'Reparación', organization: 'Acme' }),
      ).toBe('Reparación · Acme')
      expect(aboutLine({})).toBe('')
    })
    it('drops a deal title that only restates the phone or the device — customer pair', () => {
      expect(
        aboutLine({
          repair_type: 'twip test',
          device: 'TWIP DEV',
          title: '+5215555550000',
          customer_phone: '+5215555550000',
        }),
      ).toBe('twip test · TWIP DEV')
      expect(
        aboutLine({
          repair_type: 'Quitar Virus',
          device: 'Realme C63',
          title: 'Realme C63 — Test Orders',
          customer_name: 'Test Orders',
        }),
      ).toBe('Quitar Virus · Realme C63')
      expect(
        aboutLine({
          device: 'Realme C63',
          title: 'Pantalla rota, urge',
          customer_name: 'Ana',
        }),
      ).toBe('Realme C63 · Pantalla rota, urge')
    })
  })

  describe('review card age', () => {
    const now = new Date('2026-09-15T12:00:00').getTime()
    it('scales from minutes to days', () => {
      expect(relativeAge('2026-09-15 11:59:40', now)).toBe('ahora')
      expect(relativeAge('2026-09-15 11:48:00', now)).toBe('12m')
      expect(relativeAge('2026-09-15 09:00:00', now)).toBe('3h')
      expect(relativeAge('2026-09-08 12:00:00', now)).toBe('7d')
    })
    it('is empty for missing or broken timestamps', () => {
      expect(relativeAge('', now)).toBe('')
      expect(relativeAge('not a date', now)).toBe('')
    })
  })
})

// Messenger: who sent each reply, Meta's reply window, ticks and the «Sin asignar» chip.
describe('messengerOrigin', () => {
  beforeAll(() => useStubs('messengerOrigin'))

  const at = (s) => new Date(s.replace(' ', 'T')).getTime()

  const NOW = at('2026-11-19 09:24:00')

  describe('who sent a Messenger reply', () => {
    it('names the teammate, the bot, Meta and Meta’s automation', () => {
      const out = (extra) => originLabel({ direction: 'out', ...extra })
      expect(out({ sent_via: 'crm', sent_by: 'Tere López' }).text).toBe(
        'Tere López',
      )
      expect(out({ sent_via: 'bot' }).text).toBe('Bot')
      expect(out({ sent_via: 'meta' }).text).toBe('Desde Meta')
      const auto = out({ sent_via: 'meta_auto' })
      expect(auto.text).toBe('Automático de Meta')
      expect(auto.auto).toBe(true)
      expect(auto.title).toContain('sigue esperando')
    })

    it('labels nothing for the customer, our pending bubble or an older server', () => {
      expect(originLabel({ direction: 'in', sent_via: null })).toBeNull()
      expect(
        originLabel({ direction: 'out', sent_via: 'crm', _optimistic: true }),
      ).toBeNull()
      expect(originLabel({ direction: 'out' })).toBeNull()
    })

    it('ticks sent, delivered and read', () => {
      const tick = (status) => statusTick({ direction: 'out', status })
      expect(tick('sent').text).toBe('✓')
      expect(tick('delivered')).toMatchObject({ text: '✓✓', read: false })
      expect(tick('read')).toMatchObject({ text: '✓✓', read: true })
      expect(tick('failed').text).toBe('!')
      expect(statusTick({ direction: 'in', status: 'read' })).toBeNull()
    })
  })

  describe('Meta’s reply window', () => {
    const chat = [
      { direction: 'in', timestamp: '2026-11-18 15:36:36' },
      { direction: 'out', timestamp: '2026-11-18 15:36:39' },
      { direction: 'in', timestamp: '2026-11-18 15:36:49' },
    ]

    it('runs 24 h from the customer’s last message, then 7 days with the tag', () => {
      const win = replyWindow(chat, NOW)
      expect(win.state).toBe('open')
      expect(win.closesAt).toBe(at('2026-11-19 15:36:49'))
      expect(replyWindow(chat, at('2026-11-20 09:00:00')).state).toBe(
        'human_agent',
      )
      expect(replyWindow(chat, at('2026-11-26 09:00:00')).state).toBe('closed')
      expect(
        replyWindow([{ direction: 'out', timestamp: '2026-11-18' }]).state,
      ).toBe('none')
    })

    it('says how long is left, and what Meta allows after', () => {
      const open = windowNotice(replyWindow(chat, NOW), NOW)
      expect(open.text).toContain('quedan 6 h')
      expect(open.tone).toBe('gray')
      const soon = at('2026-11-19 13:00:00')
      expect(windowNotice(replyWindow(chat, soon), soon).tone).toBe('amber')
      const later = at('2026-11-21 09:00:00')
      expect(windowNotice(replyWindow(chat, later), later).text).toContain(
        'Agente humano',
      )
      const gone = at('2026-11-27 09:00:00')
      expect(windowNotice(replyWindow(chat, gone), gone)).toMatchObject({
        tone: 'red',
      })
    })
  })

  describe('«Sin asignar» row chip', () => {
    const row = {
      last_channel: 'messenger',
      last_direction: 'in',
      waiting_since: '2026-11-18 15:36:36',
      reply_window: { last_incoming: '2026-11-18 15:36:49' },
    }

    it('shows only while the customer waits inside the free 24 h window', () => {
      expect(orphanChip(row, NOW)).toEqual({ text: 'Quedan 6 h' })
      expect(orphanChip(row, at('2026-11-20 10:00:00'))).toBeNull()
    })

    it('says nothing on a row we already answered', () => {
      const answered = {
        ...row,
        last_direction: 'out',
        waiting_since: null,
        last_sent_via: 'meta',
      }
      expect(orphanChip(answered, NOW)).toBeNull()
    })

    it('gives WhatsApp rows the same 24 h', () => {
      const wa = { ...row, last_channel: 'whatsapp' }
      expect(orphanChip(wa, NOW).text).toBe('Quedan 6 h')
      expect(orphanChip(wa, at('2026-11-21 10:00:00'))).toBeNull()
    })

    it('stays off rows from an older server', () => {
      expect(
        orphanChip({ last_channel: 'whatsapp', last_direction: 'in' }),
      ).toBeNull()
      expect(orphanChip({ last_channel: 'messenger' })).toBeNull()
      expect(
        orphanChip({ last_channel: 'email', last_direction: 'in' }),
      ).toBeNull()
    })
  })

  describe('WhatsApp’s reply window', () => {
    const chat = [{ direction: 'in', timestamp: '2026-11-18 15:36:49' }]
    it('has no human-agent days: past 24 h only a template goes out', () => {
      expect(replyWindow(chat, NOW, 'whatsapp').state).toBe('open')
      const late = at('2026-11-26 09:00:00')
      const win = replyWindow(chat, late, 'whatsapp')
      expect(win.state).toBe('template')
      expect(windowNotice(win, late).text).toContain('plantilla aprobada')
    })
  })

  describe('MessengerArea', () => {
    let app
    let el
    afterEach(() => {
      app?.unmount()
      el?.remove()
      api2.calls = []
      api2.origins = {}
      vi.useRealTimers()
    })

    async function render(props) {
      const { default: MessengerArea } = await import(
        '../../src/components/Activities/MessengerArea.vue'
      )
      el = document.createElement('div')
      document.body.appendChild(el)
      app = createApp({ render: () => h(MessengerArea, props) })
      app.mount(el)
      await nextTick()
      await nextTick()
      return el
    }

    const texts = (root, id) =>
      [...root.querySelectorAll(`[data-testid="${id}"]`)].map((n) =>
        n.textContent.trim(),
      )

    it('labels each reply, outlines Meta’s automatic one and shows the window', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(NOW)
      const msg = (id, direction, timestamp, extra = {}) => ({
        id,
        channel: 'messenger',
        direction,
        timestamp,
        content: id,
        ...extra,
      })
      const root = await render({
        messages: [
          msg('buenas', 'in', '2026-11-18 15:36:36'),
          msg('Hola, gracias', 'out', '2026-11-18 15:36:39', {
            sent_via: 'meta_auto',
            status: 'sent',
          }),
          msg('fundas', 'in', '2026-11-18 15:36:49'),
          msg('Sí tenemos', 'out', '2026-11-19 09:00:00', {
            sent_via: 'crm',
            sent_by: 'Tere',
            status: 'read',
          }),
        ],
      })
      expect(texts(root, 'messenger-origin')).toEqual([
        'Automático de Meta',
        'Tere',
      ])
      expect(texts(root, 'messenger-tick')).toEqual(['✓', '✓✓'])
      expect(root.querySelector('.outline-dashed').textContent).toContain(
        'Hola, gracias',
      )
      expect(texts(root, 'messenger-window')[0]).toContain('quedan 6 h')
    })

    it('asks who sent the replies of a Conversaciones history', async () => {
      api2.origins = {
        'MM-2': { sent_via: 'meta', sent_by: null, auto: false },
      }
      const root = await render({
        conversation: { provider: 'Messenger' },
        messages: [
          {
            id: 'MM-1',
            direction: 'in',
            content: 'hola',
            timestamp: '2026-11-18 15:36:36',
          },
          {
            id: 'MM-2',
            direction: 'out',
            content: 'Buen día',
            timestamp: '2026-11-18 15:40:00',
            status: 'sent',
          },
        ],
      })
      await nextTick()
      expect(api2.calls).toEqual([
        ['doco_marketing.api.inbox.get_messenger_origins', { names: ['MM-2'] }],
      ])
      expect(texts(root, 'messenger-origin')).toEqual(['Desde Meta'])
    })

    it('leaves the window line to the composer when asked', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(NOW)
      const root = await render({
        window: false,
        messages: [
          {
            id: 'a',
            channel: 'messenger',
            direction: 'in',
            content: 'hola',
            timestamp: '2026-11-18 15:36:49',
          },
        ],
      })
      expect(texts(root, 'messenger-window')).toEqual([])
    })

    it('leaves WhatsApp and Webchat histories alone', async () => {
      const root = await render({
        conversation: { provider: 'Webchat' },
        messages: [
          {
            id: 'W-1',
            direction: 'in',
            content: 'hola',
            timestamp: '2026-11-18 15:36:36',
          },
          {
            id: 'W-2',
            direction: 'out',
            content: 'hola',
            timestamp: '2026-11-18 15:37:00',
          },
        ],
      })
      expect(api2.calls).toEqual([])
      expect(texts(root, 'messenger-window')).toEqual([])
      expect(texts(root, 'messenger-origin')).toEqual([])
    })
  })
})
