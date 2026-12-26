import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import AsistenteAvisos from '@/pages/AsistenteAvisos.vue'
import {
  decisionText,
  linkLabel,
  modes,
  productCards,
  providerIcon,
  providerLabel,
  reservedChips,
  toolLimits,
} from '@/components/asistente/clientes'
import AvisameSheet from '@/components/documentos/AvisameSheet.vue'
import RecipientsSheet from '@/components/disparadores/RecipientsSheet.vue'
import { toast } from 'frappe-ui'
import {
  conditionInSentence,
  offersAvisame,
  recipientChips,
  storeMinimum,
} from '@/components/documentos/avisame'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  toast: vi.fn(),
  error: vi.fn(),
}))

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['Button', 'FormControl', 'call', 'toast'])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      asistenteAvisos: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state.call(...args),
          toast: {
            success: (...args) => state.toast(...args),
            error: (...args) => state.error(...args),
          },
          Button: {
            props: ['label'],
            setup: (p) => () => h('button', p.label),
          },
        }
      },
      avisame: async () => {
        const { h } = await import('vue')
        return {
          call: async (url, args) => {
            state2.calls.push([url.split('.').pop(), args])
            const reply = state2.replies[url.split('.').pop()]
            return typeof reply === 'function' ? reply(args) : reply
          },
          toast: { success: vi.fn(), error: vi.fn() },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled'],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled,
                    'aria-label': attrs['aria-label'],
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
          FormControl: {
            props: ['modelValue', 'label', 'type', 'options'],
            emits: ['update:modelValue'],
            setup:
              (props, { emit }) =>
              () =>
                h('input', {
                  'data-label': props.label,
                  type: props.type,
                  value: props.modelValue,
                  onInput: (e) => emit('update:modelValue', e.target.value),
                }),
          },
        }
      },
    },
    () => base,
  )
})

vi.mock('vue-router', async () => {
  const { h } = await import('vue')
  return {
    RouterLink: {
      props: ['to'],
      setup:
        (p, { slots, attrs }) =>
        () =>
          h('a', { ...attrs, href: p.to }, slots.default?.()),
    },
  }
})

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})

vi.mock('@/components/ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      asistenteAvisos: async () => {
        const { h } = await import('vue')
        return {
          AppBar: { render: () => null },
          ListGroup: {
            setup:
              (_p, { slots }) =>
              () =>
                h('div', slots.default?.()),
          },
          Switch: {
            props: ['modelValue', 'label', 'disabled'],
            emits: ['update:modelValue'],
            setup:
              (p, { emit, attrs }) =>
              () =>
                h('label', { ...attrs }, [
                  h('span', p.label),
                  h('button', {
                    role: 'switch',
                    'aria-checked': String(Boolean(p.modelValue)),
                    disabled: p.disabled,
                    onClick: () => emit('update:modelValue', !p.modelValue),
                  }),
                ]),
          },
          Fab: {
            props: ['label'],
            setup:
              (p, { attrs }) =>
              () =>
                h(
                  'button',
                  { 'data-fab': '', onClick: attrs.onClick },
                  p.label,
                ),
          },
        }
      },
      avisame: async () => {
        const { h } = await import('vue')
        const ListRow = (await vi.importActual('@/components/ui/ListRow.vue'))
          .default
        const DateField = (
          await vi.importActual('@/components/ui/DateField.vue')
        ).default
        return {
          ListRow,
          DateField,
          BottomSheet: {
            props: ['open', 'title', 'subtitle'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h('div', { role: 'dialog' }, [
                      h('h2', props.title),
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
        }
      },
    },
    importOriginal,
  ),
)

const state2 = vi.hoisted(() => ({ calls: [], replies: {} }))

// «Avisos del asistente» (doco assistant/ronda/api.py): the owner switches the
// round on, picks areas, hour, quiet hours, the daily cap and the brain, and
// who receives; a manager sees only their own row. A tap saves at once and a
// refusal puts the screen back.
describe('asistenteAvisos', () => {
  beforeAll(() => useStubs('asistenteAvisos'))

  const OWNER = {
    dueno: true,
    negocio: {
      activo: true,
      areas: [
        { key: 'dinero', label: 'Dinero', on: true },
        { key: 'entradas', label: 'Entradas', on: true },
        { key: 'ventas', label: 'Ventas', on: true },
        { key: 'taller', label: 'Taller', on: false },
      ],
      hora: '08:30',
      silencio: '21:00-08:00',
      tope: 3,
      modelo: 'economico',
    },
    yo: {
      user: 'marco@example.com',
      nombre: 'Marco',
      rol: 'owner',
      activo: true,
      recibe: true,
      areas: [],
      hora: '',
      hora_negocio: '08:30',
      silencio: '',
      silencio_negocio: '21:00-08:00',
      tope: '',
      tope_negocio: 3,
      canales: [
        { key: 'whatsapp', label: 'WhatsApp', linked: true, on: false },
        { key: 'telegram', label: 'Telegram', linked: false, on: false },
        {
          key: 'correo',
          label: 'Correo',
          linked: false,
          why: 'sin buzón del negocio',
          on: false,
        },
        {
          key: 'push',
          label: 'Push',
          linked: true,
          why: 'activa las notificaciones en tu teléfono',
          on: true,
        },
      ],
      buzones: [
        {
          name: 'Ventas',
          correo: 'ventas@tienda.mx',
          ordena: false,
          puede: true,
        },
        {
          name: 'Compartido',
          correo: 'hola@tienda.mx',
          ordena: true,
          puede: false,
        },
      ],
    },
    personas: [
      {
        user: 'ana@example.com',
        nombre: 'Ana López',
        rol: 'staff',
        activo: true,
        recibe: true,
        areas: [{ key: 'inventario', label: 'Inventario y compras', on: true }],
      },
    ],
    silenciados: [
      { name: 'HLZ-1', titulo: 'Cargo fuera de lo normal', area: 'Dinero' },
    ],
    horas: ['07:00', '08:30', '09:00'],
    topes: [1, 2, 3, 5],
    reabasto: {
      activo: true,
      encargados: false,
      agotados: 1,
      por_acabarse: 3,
      confirmar_dias: 14,
      lista_dias: 3,
      inventario: false,
      opciones: {
        agotados: [0, 1, 2, 3, 5],
        por_acabarse: [0, 3, 5, 10],
        confirmar_dias: [7, 14, 30],
        lista_dias: [1, 2, 3, 7],
      },
    },
  }

  const MANAGER = {
    ...OWNER,
    dueno: false,
    yo: {
      ...OWNER.yo,
      rol: 'staff',
      areas: [{ key: 'inventario', label: 'Inventario y compras', on: true }],
    },
    personas: [],
    silenciados: [],
  }

  let app

  let host

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount(page = OWNER) {
    state.call.mockResolvedValueOnce(JSON.parse(JSON.stringify(page)))
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(AsistenteAvisos) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(host)
    await flush()
  }

  const $ = (sel) => host.querySelector(sel)

  afterEach(() => {
    app?.unmount()
    host?.parentNode?.removeChild(host)
    state.call.mockReset()
    state.toast.mockReset()
    state.error.mockReset()
  })

  describe('Avisos del asistente', () => {
    it('the owner sees the switch, the areas, the hour and who receives', async () => {
      await mount()
      expect(state.call).toHaveBeenCalledWith(
        'doco.docoutils.assistant.ronda.api.pagina',
      )
      expect($('[data-avisos-estado]').textContent).toContain('8:30')
      expect(
        $('[data-avisos-activo] [role="switch"]').getAttribute('aria-checked'),
      ).toBe('true')
      expect(
        $('[data-testid="avisos-area-dinero"]').getAttribute('aria-pressed'),
      ).toBe('true')
      expect(
        $('[data-testid="avisos-area-taller"]').getAttribute('aria-pressed'),
      ).toBe('false')
      expect(
        $('[data-avisos-persona="ana@example.com"]').textContent,
      ).toContain('Ana López')
      expect($('[data-avisos-silenciados]').textContent).toContain(
        'Cargo fuera de lo normal',
      )
      // a channel that is not linked says so and cannot be picked
      expect($('[data-testid="avisos-canal-telegram"]').disabled).toBe(true)
    })

    it('a tap saves at once and a refusal puts it back', async () => {
      await mount()
      state.call.mockResolvedValueOnce({
        ...OWNER,
        negocio: { ...OWNER.negocio, hora: '07:00' },
      })
      $('[data-testid="avisos-hora-07:00"]').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'doco.docoutils.assistant.ronda.api.guardar_negocio',
        {
          cambios: { hora: '07:00' },
        },
      )
      expect(
        $('[data-testid="avisos-hora-07:00"]').getAttribute('aria-pressed'),
      ).toBe('true')
      state.call.mockRejectedValueOnce(new Error('no'))
      $('[data-testid="avisos-area-taller"]').click()
      await flush()
      expect(state.error).toHaveBeenCalled()
      expect(
        $('[data-testid="avisos-area-taller"]').getAttribute('aria-pressed'),
      ).toBe('false')
    })

    it('serializes rapid taps so settings writes never race', async () => {
      await mount()
      let resolveFirst
      const first = new Promise((r) => (resolveFirst = r))
      const order = []
      state.call.mockImplementation((method, args) => {
        order.push(args.cambios)
        if (order.length === 1) return first
        return Promise.resolve({
          ...OWNER,
          negocio: { ...OWNER.negocio, hora: '07:00' },
        })
      })
      $('[data-testid="avisos-hora-07:00"]').click()
      $('[data-testid="avisos-area-taller"]').click()
      await flush()
      expect(order).toHaveLength(1)
      resolveFirst({ ...OWNER, negocio: { ...OWNER.negocio, hora: '07:00' } })
      await flush()
      expect(order).toHaveLength(2)
    })

    it('the owner turns the business off with one tap', async () => {
      await mount()
      state.call.mockResolvedValueOnce({
        ...OWNER,
        negocio: { ...OWNER.negocio, activo: false },
      })
      $('[data-avisos-activo] [role="switch"]').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'doco.docoutils.assistant.ronda.api.guardar_negocio',
        {
          cambios: { activo: 0 },
        },
      )
      expect($('[data-avisos-estado]').textContent).toContain('Off')
    })

    it('a manager sees only their own row', async () => {
      await mount(MANAGER)
      expect($('[data-avisos-negocio]')).toBeNull()
      expect($('[data-avisos-personas]')).toBeNull()
      expect($('[data-avisos-reabasto]')).toBeNull()
      expect($('[data-testid="avisos-mis-areas-inventario"]')).not.toBeNull()
      state.call.mockResolvedValueOnce(MANAGER)
      $('[data-testid="avisos-canal-whatsapp"]').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'doco.docoutils.assistant.ronda.api.guardar_persona',
        {
          cambios: { canales: ['push', 'whatsapp'] },
        },
      )
    })

    it('what came in is an area, and a channel says why it cannot be picked', async () => {
      await mount()
      expect($('[data-testid="avisos-area-entradas"]').textContent).toBe(
        'What came in',
      )
      const mail = $('[data-testid="avisos-canal-correo"]')
      expect(mail.disabled).toBe(true)
      expect(mail.textContent).toContain('sin buzón del negocio')
      // a push is chosen but no phone has notifications on: the way there
      expect($('[data-avisos-push]').getAttribute('href')).toBe(
        '/perfil/avisos',
      )
      state.call.mockResolvedValueOnce(OWNER)
      $('[data-testid="avisos-canal-whatsapp"]').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'doco.docoutils.assistant.ronda.api.guardar_persona',
        { cambios: { canales: ['push', 'whatsapp'] } },
      )
    })

    it('the owner sets when a supplier that needs buying is said', async () => {
      await mount()
      const block = $('[data-avisos-reabasto]')
      expect(block.textContent).toContain('When a supplier needs buying')
      // the watch reads «Stock and purchases»: off there, it says so
      expect(block.textContent).toContain('Stock and purchases')
      expect(
        $('[data-testid="avisos-reabasto-agotados-1"]').getAttribute(
          'aria-pressed',
        ),
      ).toBe('true')
      // a threshold at 0 does not count
      expect(
        $('[data-testid="avisos-reabasto-agotados-base"]').textContent,
      ).toBe('Not counted')
      expect($('[data-testid="avisos-reabasto-lista-1"]').textContent).toBe(
        '1 day',
      )
      state.call.mockResolvedValueOnce({
        ...OWNER,
        reabasto: { ...OWNER.reabasto, agotados: 3 },
      })
      $('[data-testid="avisos-reabasto-agotados-3"]').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'doco.docoutils.assistant.ronda.api.guardar_negocio',
        { cambios: { reabasto_agotados: 3 } },
      )
      state.call.mockResolvedValueOnce({
        ...OWNER,
        reabasto: { ...OWNER.reabasto, activo: false },
      })
      $('[data-avisos-reabasto-activo] [role="switch"]').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'doco.docoutils.assistant.ronda.api.guardar_negocio',
        { cambios: { reabasto: 0 } },
      )
      expect($('[data-testid="avisos-reabasto-agotados-3"]')).toBeNull()
    })

    it("the owner's cap is the business's", async () => {
      await mount()
      expect($('[data-testid="avisos-mi-tope-base"]')).toBeNull()
    })

    it('a manager sets their own cap', async () => {
      await mount(MANAGER)
      expect($('[data-testid="avisos-mi-tope-base"]').textContent).toContain(
        '3',
      )
      state.call.mockResolvedValueOnce(MANAGER)
      $('[data-testid="avisos-mi-tope-2"]').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'doco.docoutils.assistant.ronda.api.guardar_persona',
        { cambios: { tope: 2 } },
      )
    })

    it('«Ordenar mi correo» switches a mailbox the person may change', async () => {
      await mount()
      const own = $('[data-avisos-buzon="Ventas"] [role="switch"]')
      const shared = $('[data-avisos-buzon="Compartido"] [role="switch"]')
      expect(shared.disabled).toBe(true)
      expect(shared.getAttribute('aria-checked')).toBe('true')
      state.call.mockResolvedValueOnce({ on: true })
      state.call.mockResolvedValueOnce(OWNER)
      own.click()
      await flush()
      expect(state.call).toHaveBeenCalledWith(
        'doco.docoutils.correo.api.set_agent',
        { account: 'Ventas', on: 1 },
      )
      expect(state.call).toHaveBeenLastCalledWith(
        'doco.docoutils.assistant.ronda.api.pagina',
      )
      expect(state.toast).toHaveBeenCalled()
    })

    it('«Mándamelo ahora» asks for the brief', async () => {
      await mount()
      state.call.mockResolvedValueOnce({ ok: true, message: 'En camino' })
      $('[data-fab]').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'doco.docoutils.assistant.ronda.api.probar',
      )
      expect(state.toast).toHaveBeenCalledWith('En camino')
    })
  })
})

describe('asistenteClientes', () => {
  beforeAll(() => useStubs('asistenteClientes'))

  describe('asistente para clientes', () => {
    it('offers the three ways a reply reaches the customer, automatic as a trial', () => {
      expect(modes.map((m) => m.value)).toEqual([
        'borrador',
        'informativo',
        'automatico',
      ])
      expect(modes.find((m) => m.value === 'automatico').trial).toBe(true)
      expect(modes[0].label).toBe('Todo pasa por revisión')
    })

    it('names each channel in the worker words', () => {
      expect(providerLabel('Webchat')).toBe('Chat de la tienda')
      expect(providerIcon('WhatsApp')).toBe('lucide-message-circle')
      expect(providerIcon('Otro')).toBe('lucide-message-circle')
    })

    it('says what a test reply would do', () => {
      expect(decisionText({ decision: 'send' })).toBe('Saldría sola.')
      expect(decisionText({ decision: 'handoff' })).toBe(
        'Pasaría con una persona del equipo.',
      )
      expect(
        decisionText({ decision: 'review', reason: 'ungrounded:$700' }),
      ).toBe('Esperaría revisión: $700 no salió de una herramienta.')
      expect(decisionText({ decision: 'review', reason: 'borrador' })).toBe(
        'Esperaría revisión de un gerente.',
      )
      expect(decisionText({ decision: 'quiet', reason: 'agent' })).toBe(
        'No contestaría: el cliente solo cerró la plática.',
      )
    })

    it('says what a tool lacks on this shop, and nothing for the rest', () => {
      const tools = [
        { name: 'shop_facts', label: 'Datos del negocio', available: true },
        {
          name: 'product_hold',
          label: 'Apartar productos',
          available: false,
          blocker: 'Para apartar, enciende la venta en línea de la tienda.',
        },
        {
          name: 'repair_payment',
          label: 'Cobrar en línea',
          available: true,
          note: 'Sin pagos en línea: dice el saldo y que se paga en la tienda.',
        },
      ]
      expect(toolLimits(tools)).toEqual([
        {
          name: 'product_hold',
          label: 'Apartar productos',
          text: 'Para apartar, enciende la venta en línea de la tienda.',
          off: true,
        },
        {
          name: 'repair_payment',
          label: 'Cobrar en línea',
          text: 'Sin pagos en línea: dice el saldo y que se paga en la tienda.',
          off: false,
        },
      ])
      expect(toolLimits(undefined)).toEqual([])
    })
  })

  describe('product cards', () => {
    it('shows a product page as the shop domain and path', () => {
      expect(linkLabel('https://www.tienda.example/producto/FUN%20A15')).toBe(
        'tienda.example/producto/FUN A15',
      )
      expect(linkLabel('no es un enlace')).toBe('no es un enlace')
    })

    it('keeps at most three cards with a title, nothing else', () => {
      const card = { title: 'Funda A15', detail: '$150.00 — Disponible' }
      expect(
        productCards([card, { title: ' ' }, null, card, card, card]),
      ).toEqual([card, card, card])
      expect(productCards(undefined)).toEqual([])
    })
  })

  describe('what the assistant never says', () => {
    it('says a held test reply names something reserved', () => {
      expect(
        decisionText({ decision: 'review', reason: 'reservado:«UnlockTool»' }),
      ).toBe('Esperaría revisión: menciona «UnlockTool».')
    })

    it('shows one chip per kind the shop already keeps, none when empty', () => {
      const chips = reservedChips({
        terms: '',
        auto: {
          supplier: { label: 'proveedores', count: 28, examples: ['A', 'B'] },
          tool: { label: 'herramientas', count: 23, examples: ['UnlockTool'] },
          method: { label: 'métodos', count: 0, examples: [] },
        },
      })
      expect(chips).toEqual([
        { kind: 'supplier', text: '28 proveedores', examples: 'A, B' },
        { kind: 'tool', text: '23 herramientas', examples: 'UnlockTool' },
      ])
      expect(reservedChips(null)).toEqual([])
    })
  })
})

// «Avísame…» (Shell Wave D, DD8): the sheet asks the server what the user may
// ask about this record, needs a date for «si no se paga para el…», sends the
// chosen condition, and lists and removes the user's own avisos. On an item
// the aviso follows the store's minimum: a store to choose, no number.
// Disparadores shows who receives each recipe as plain chips.
describe('avisame', () => {
  beforeAll(() => useStubs('avisame'))

  let restoreTranslate
  beforeAll(() => {
    restoreTranslate = globalThis.__
    globalThis.__ = (msg) => msg
  })
  afterAll(() => {
    globalThis.__ = restoreTranslate
  })

  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  let app, root

  function mount(props) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const bound = reactive({ open: false, ...props })
    app = createApp({
      render: () =>
        h(AvisameSheet, {
          ...bound,
          'onUpdate:open': (value) => (bound.open = value),
        }),
    })
    app.mount(root)
    return bound
  }

  const button = (label) =>
    [...root.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === label,
    )

  afterEach(() => {
    app?.unmount()
    root?.remove()
    state2.calls = []
    state2.replies = {}
  })

  describe('AvisameSheet on a record', () => {
    it('needs a date for «si no se paga» and sends the chosen condition', async () => {
      state2.replies.avisame_options = {
        options: [
          {
            key: 'pagada',
            label: 'Cuando se pague',
            needs_date: false,
            active: true,
          },
          {
            key: 'no_pagada',
            label: 'Si no se paga para el…',
            needs_date: true,
            active: false,
          },
        ],
        active: [{ name: 'R1', condition: 'Cuando se pague' }],
      }
      state2.replies.avisame = {
        name: 'R2',
        condition: 'Si no se paga para el 20 de octubre',
        status: 'Activo',
      }
      const bound = mount({
        doctype: 'Sales Invoice',
        name: 'ACC-SINV-1',
        title: 'Juan Pérez',
      })
      bound.open = true
      await flush()

      // The condition already asked for is shown and cannot be asked twice.
      const radios = [...root.querySelectorAll('[role="radio"]')]
      expect(
        radios.map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
      ).toEqual([
        'Cuando se pagueYa lo pediste',
        'Si no se paga para el…Eliges la fecha límite',
      ])
      expect(radios[0].disabled).toBe(true)
      // Asked already: the kit's disabled ink on its name, never a fade.
      expect(radios[0].className).toContain('text-ink-gray-5')
      expect(radios[0].className).not.toMatch(/opacity-/)
      expect(radios[1].getAttribute('aria-checked')).toBe('true')
      expect(root.textContent).toContain('Tus avisos')
      // The conditions read alone: no sentence over them.
      expect(
        root.querySelector('[role="radiogroup"]').getAttribute('aria-label'),
      ).toBe('Cuándo te aviso')
      expect(root.textContent).not.toContain('Te llega a Avisos')

      const save = button('Avísame')
      expect(save.disabled).toBe(true) // no date yet
      // The kit's es-MX date: typed day/month/year (or a chip), never FormControl.
      const date = root.querySelector(
        '[data-ui-date-field] input[aria-label="Fecha límite"]',
      )
      date.value = '20/10/2026'
      date.dispatchEvent(new Event('input'))
      date.dispatchEvent(new Event('change'))
      await flush()
      expect(button('Avísame').disabled).toBe(false)
      button('Avísame').click()
      await flush()
      expect(state2.calls.at(-1)).toEqual([
        'avisame',
        {
          doctype: 'Sales Invoice',
          name: 'ACC-SINV-1',
          key: 'no_pagada',
          until_date: '2026-10-20',
        },
      ])
      expect(bound.open).toBe(false)
    })

    it('removes one of my avisos', async () => {
      state2.replies.avisame_options = {
        options: [
          {
            key: 'pagada',
            label: 'Cuando se pague',
            needs_date: false,
            active: true,
          },
        ],
        active: [{ name: 'R1', condition: 'Cuando se pague' }],
      }
      state2.replies.quitar = { ok: true }
      const bound = mount({ doctype: 'Sales Invoice', name: 'ACC-SINV-1' })
      bound.open = true
      await flush()
      root.querySelector('[aria-label="Quitar: Cuando se pague"]').click()
      await flush()
      expect(state2.calls.map(([method]) => method)).toContain('quitar')
      expect(state2.calls.find(([m]) => m === 'quitar')[1]).toEqual({
        name: 'R1',
      })
    })
  })

  describe('AvisameSheet on a record that already did it', () => {
    it('says so in one line and offers nothing to save', async () => {
      state2.replies.avisame_options = {
        options: [],
        active: [],
        note: 'Esta factura ya está pagada.',
      }
      const bound = mount({ doctype: 'Sales Invoice', name: 'ACC-SINV-1' })
      bound.open = true
      await flush()
      expect(root.querySelector('[data-avisame-done]').textContent.trim()).toBe(
        'Esta factura ya está pagada.',
      )
      expect(root.querySelector('[role="radiogroup"]')).toBeNull()
      expect(root.querySelectorAll('[role="radio"]')).toHaveLength(0)
      expect(button('Avísame').disabled).toBe(true)
    })

    it('keeps the note under the conditions still open', async () => {
      state2.replies.avisame_options = {
        options: [
          { key: 'entregada', label: 'Cuando se entregue', active: false },
        ],
        active: [],
        note: 'Esta orden ya está facturada.',
      }
      const bound = mount({ doctype: 'Sales Order', name: 'SAL-ORD-1' })
      bound.open = true
      await flush()
      expect(root.querySelectorAll('[role="radio"]')).toHaveLength(1)
      expect(root.querySelector('[data-avisame-done]').textContent.trim()).toBe(
        'Esta orden ya está facturada.',
      )
      expect(button('Avísame').disabled).toBe(false)
    })
  })

  describe('AvisameSheet on an item', () => {
    const stores = () => [
      {
        warehouse: 'Centro - T',
        label: 'Centro',
        qty: 8,
        reorder_level: 5,
        watch: { name: 'R1', status: 'activo' },
      },
      {
        warehouse: 'Norte - T',
        label: 'Norte',
        qty: 3,
        reorder_level: 4,
        watch: null,
      },
      {
        warehouse: 'Sur - T',
        label: 'Sur',
        qty: null,
        reorder_level: 0,
        watch: null,
      },
    ]

    it('follows the store minimum: a store to choose and nothing to type', async () => {
      state2.replies.mis_avisos = []
      state2.replies.avisame_stock = {
        name: 'R3',
        condition: 'Cuando baje de 4 en Norte',
        status: 'Activo',
        note: '',
      }
      const bound = mount({
        doctype: 'Item',
        name: 'FUNDA-13',
        title: 'Funda iPhone 13',
        warehouses: stores(),
      })
      bound.open = true
      await flush()
      const radios = [...root.querySelectorAll('[role="radio"]')]
      expect(
        radios.map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
      ).toEqual([
        'CentroHay 8 · Mínimo 5',
        'NorteHay 3 · Mínimo 4',
        // Where the stock read does not reach: only the minimum.
        'SurSin mínimo',
      ])
      // No quantity to type, no steppers.
      expect(root.querySelectorAll('input')).toHaveLength(0)
      expect(root.querySelector('[aria-label="Menos"]')).toBeNull()
      // First: a store with a minimum the user does not watch yet.
      expect(radios[1].getAttribute('aria-checked')).toBe('true')
      expect(
        root
          .querySelector('[data-avisame-minimum]')
          .textContent.replace(/\s+/g, ' ')
          .trim(),
      ).toBe(
        'Te aviso una vez cada vez que baje de 4 en Norte. El mínimo se cambia en «Mínimos por tienda».',
      )
      expect(button('Avísame').disabled).toBe(false)
      button('Avísame').click()
      await flush()
      expect(state2.calls.at(-1)).toEqual([
        'avisame_stock',
        { item_code: 'FUNDA-13', warehouse: 'Norte - T' },
      ])
      // The store keeps its capital; only the condition's first word is lowered.
      expect(toast.success).toHaveBeenLastCalledWith(
        'Listo. Te aviso: cuando baje de 4 en Norte.',
      )
      expect(bound.open).toBe(false)
    })

    it('a store without a minimum: nothing to save, and «Poner mínimo» leads to it', async () => {
      state2.replies.mis_avisos = []
      const bound = mount({
        doctype: 'Item',
        name: 'FUNDA-13',
        warehouses: stores(),
        canSetMinimum: true,
      })
      const asked = []
      bound['onSet-minimum'] = (warehouse) => asked.push(warehouse)
      bound.open = true
      await flush()
      root.querySelectorAll('[role="radio"]')[2].click()
      await flush()
      expect(root.querySelector('[data-avisame-minimum]')).toBeNull()
      expect(
        root.querySelector('[data-avisame-no-minimum]').textContent,
      ).toContain('Esta tienda no tiene mínimo. Ponlo primero.')
      expect(button('Avísame').disabled).toBe(true)
      root.querySelector('[data-avisame-set-minimum]').click()
      await flush()
      expect(bound.open).toBe(false)
      expect(asked).toEqual(['Sur - T'])
    })

    it('a store without a minimum, for who does not keep the catalog: who sets it, and no «Poner mínimo»', async () => {
      state2.replies.mis_avisos = []
      const bound = mount({
        doctype: 'Item',
        name: 'FUNDA-13',
        warehouses: stores(),
      })
      bound.open = true
      await flush()
      root.querySelectorAll('[role="radio"]')[2].click()
      await flush()
      expect(
        root
          .querySelector('[data-avisame-no-minimum]')
          .textContent.replace(/\s+/g, ' ')
          .trim(),
      ).toBe(
        'Esta tienda no tiene mínimo. Pide a quien mantiene el catálogo que lo ponga.',
      )
      expect(root.querySelector('[data-avisame-set-minimum]')).toBeNull()
      expect(button('Poner mínimo')).toBeUndefined()
      expect(button('Avísame').disabled).toBe(true)
    })

    it('opens on the store the page asks for: the one whose minimum was just set', async () => {
      state2.replies.mis_avisos = []
      state2.replies.avisame_stock = {
        name: 'R5',
        condition: 'Cuando baje de 6 en Sur',
        status: 'Activo',
        note: '',
      }
      const warehouses = stores()
      warehouses[2].reorder_level = 6
      mount({
        open: true,
        doctype: 'Item',
        name: 'FUNDA-13',
        warehouses,
        store: 'Sur - T',
        canSetMinimum: true,
      })
      await flush()
      const radios = [...root.querySelectorAll('[role="radio"]')]
      // Without it, Norte (a minimum, no aviso yet) would come first.
      expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual([
        'false',
        'false',
        'true',
      ])
      expect(
        root
          .querySelector('[data-avisame-minimum]')
          .textContent.replace(/\s+/g, ' ')
          .trim(),
      ).toBe(
        'Te aviso una vez cada vez que baje de 6 en Sur. El mínimo se cambia en «Mínimos por tienda».',
      )
      button('Avísame').click()
      await flush()
      expect(state2.calls.at(-1)).toEqual([
        'avisame_stock',
        { item_code: 'FUNDA-13', warehouse: 'Sur - T' },
      ])
    })

    it('says which of my avisos already warned; a paused one says «Pausado» once, in its own line', async () => {
      state2.replies.mis_avisos = [
        {
          name: 'R1',
          condition: 'Cuando baje de 5 en Centro',
          status: 'Activo',
        },
        {
          name: 'R2',
          condition: 'Cuando baje de 4 en Norte',
          status: 'Activo',
        },
        {
          name: 'R4',
          condition:
            'Pausado: Sur no tiene mínimo. Pon uno y vuelvo a avisarte.',
          status: 'Activo',
        },
      ]
      const warehouses = stores()
      warehouses[1].watch = { name: 'R2', status: 'disparado' }
      warehouses[2].watch = { name: 'R4', status: 'pausado' }
      const bound = mount({ doctype: 'Item', name: 'FUNDA-13', warehouses })
      bound.open = true
      await flush()
      const mine = [
        ...root.querySelectorAll('[aria-labelledby="avisame-mine"] li'),
      ]
      expect(
        mine.map((row) => row.textContent.replace(/\s+/g, ' ').trim()),
      ).toEqual([
        'Cuando baje de 5 en CentroQuitar',
        'Cuando baje de 4 en NorteYa te aviséQuitar',
        'Pausado: Sur no tiene mínimo. Pon uno y vuelvo a avisarte.Quitar',
      ])
      expect(mine[2].textContent.match(/Pausado/g)).toHaveLength(1)
      // Every store with a minimum is watched: the first with one is chosen.
      expect(
        root.querySelectorAll('[role="radio"]')[0].getAttribute('aria-checked'),
      ).toBe('true')
    })

    it('shows the server note and stays on the same store', async () => {
      state2.replies.mis_avisos = []
      state2.replies.avisame_stock = {
        name: 'R3',
        condition: 'Cuando baje de 4 en Norte',
        status: 'Activo',
        note: 'Ya está bajo el mínimo: te lo acabo de avisar.',
      }
      const bound = mount({
        doctype: 'Item',
        name: 'FUNDA-13',
        warehouses: stores(),
      })
      bound.open = true
      await flush()
      button('Avísame').click()
      await flush()
      expect(bound.open).toBe(true)
      expect(root.textContent).toContain(
        'Ya está bajo el mínimo: te lo acabo de avisar.',
      )
      // The list of my avisos is read again; the store stays chosen.
      expect(state2.calls.filter(([m]) => m === 'mis_avisos')).toHaveLength(2)
      expect(
        root.querySelectorAll('[role="radio"]')[1].getAttribute('aria-checked'),
      ).toBe('true')
    })
  })

  describe('AvisameSheet mounted already open (Producto)', () => {
    it('loads my avisos and offers the one store with its minimum', async () => {
      state2.replies.mis_avisos = []
      mount({
        open: true,
        doctype: 'Item',
        name: 'CONCHA',
        title: 'Concha',
        warehouses: [
          {
            warehouse: 'Centro - T',
            label: 'Centro',
            qty: 18,
            reorder_level: 19,
            watch: null,
          },
        ],
      })
      await flush()
      expect(state2.calls.map(([m]) => m)).toContain('mis_avisos')
      expect(root.querySelector('[data-avisame-store]').textContent).toContain(
        'CentroHay 18 · Mínimo 19',
      )
      expect(root.querySelectorAll('input')).toHaveLength(0)
      expect(button('Avísame').disabled).toBe(false)
    })
  })

  describe('avisame helpers', () => {
    it("reads a store's minimum and knows which records offer it", () => {
      // A condition inside a sentence: only its first letter lowered.
      expect(conditionInSentence('Cuando baje de 4 en Bodega Centro')).toBe(
        'cuando baje de 4 en Bodega Centro',
      )
      expect(conditionInSentence('')).toBe('')
      expect(conditionInSentence(null)).toBe('')
      expect(storeMinimum({ reorder_level: 2.5 })).toBe(2.5)
      expect(storeMinimum({ reorder_level: 0 })).toBe(0)
      expect(storeMinimum({ reorder_level: null })).toBe(0)
      expect(storeMinimum(undefined)).toBe(0)
      expect(offersAvisame('Sales Invoice')).toBe(true)
      expect(offersAvisame('Item')).toBe(true)
      expect(offersAvisame('Stock Entry')).toBe(false)
    })

    it('names who receives a recipe in plain words', () => {
      expect(
        recipientChips({
          groups: ['Compras'],
          seller: true,
          seller_label: 'Quien la pidió',
          people: [{ user: 'ana@x.mx', name: 'Ana López' }],
        }).map((chip) => chip.label),
      ).toEqual(['Compras', 'Quien la pidió', 'Ana López'])
      expect(recipientChips({})).toEqual([])
    })
  })

  describe('RecipientsSheet', () => {
    it('toggles the team and the seller as checkbox rows and saves who receives', async () => {
      const saved = []
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({
        render: () =>
          h(RecipientsSheet, {
            open: true,
            recipe: {
              title: 'Factura vencida',
              default_roles: ['Accounts Manager'],
              default_groups: ['Cobranza'],
              roles: ['Accounts Manager'],
              seller: false,
              seller_label: 'Vendedor',
              people: [{ user: 'ana@x.mx', name: 'Ana López' }],
            },
            onSave: (value) => saved.push(value),
          }),
      })
      app.mount(root)
      await flush()
      const boxes = [...root.querySelectorAll('[role="checkbox"]')]
      expect(boxes.map((b) => b.getAttribute('aria-checked'))).toEqual([
        'true',
        'false',
      ])
      boxes[0].click()
      boxes[1].click()
      await flush()
      expect(
        [...root.querySelectorAll('[role="checkbox"]')].map((b) =>
          b.getAttribute('aria-checked'),
        ),
      ).toEqual(['false', 'true'])
      root.querySelector('[aria-label="Quitar a Ana López"]').click()
      await flush()
      button('Guardar').click()
      expect(saved).toEqual([{ people: [], roles: [], seller: 1 }])
    })
  })
})
