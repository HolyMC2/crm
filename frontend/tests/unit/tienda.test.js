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
import { createApp, h, nextTick, ref } from 'vue'
import {
  aloneOffer,
  approvable,
  doneDetail,
  doneTitle,
  effectText,
  facturaLine,
  frequentChips,
  notCash,
  oneTap,
  proposalLine,
  proposed,
  quickOnes,
  rowLines,
  suggestionText,
  tapLine,
  ticketDetail,
  ticketsCount,
  wayText,
  whenText,
} from '@/components/dinero/tickets'
import PorExplicar from '@/pages/PorExplicar.vue'
import '@/components/dinero/TicketSheet.vue'
import '@/components/dinero/TicketsAjustesSheet.vue'
import Tiendas from '@/pages/Tiendas.vue'
import { routeKey } from '@/utils/routeKey'
import { call, toast } from 'frappe-ui'
import TarjetasCliente from '@/components/fidelidad/TarjetasCliente.vue'
import {
  changeArgs,
  chargeMarks,
  rowChip,
  rowMeta,
} from '@/utils/suscripciones'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import Page from '@/pages/AsistenteHerramientas.vue'
import ToolSheet from '@/components/herramientas/ToolSheet.vue'
import {
  chipCounts,
  grouped,
  matches,
  supporting,
} from '@/components/herramientas/herramientas'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  query: {},
  push: vi.fn(),
  replace: vi.fn(),
  live: null,
  toast: vi.fn(),
}))

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['Button', 'call', 'frappeRequest', 'toast'])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      tickets: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state.call(...args),
          toast: { error: (...args) => state.toast(...args) },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'type'],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    ...attrs,
                    type: props.type || 'button',
                    disabled: props.disabled,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      turno: () => ({
        call: (method, args) => {
          calls.push({ method, args })
          return Promise.resolve({})
        },
      }),
      tiendas: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state2.call(...args),
          toast: {
            success: vi.fn(),
            error: (...args) => state2.error(...args),
          },
          Button: {
            props: ['label'],
            setup:
              (p, { attrs }) =>
              () =>
                h('button', { ...attrs }, p.label),
          },
        }
      },
      tarjetasCliente: () => ({ call: vi.fn() }),
      herramientas: async () => {
        const { h } = await import('vue')
        return {
          call: async (url, args) => {
            const name = url.split('.').pop()
            state3.calls.push([name, args])
            // doco answers this one to a GET; `call` always posts.
            if (name === 'roles') throw new Error('PermissionError')
            const reply = state3.replies[name]
            if (reply instanceof Error) throw reply
            return typeof reply === 'function' ? reply(args) : reply
          },
          frappeRequest: async ({ url, method }) => {
            if (method !== 'GET') throw new Error('PermissionError')
            return state3.replies[url.split('.').pop()]
          },
          toast: {
            success: (m) => state3.toasts.push(['ok', m]),
            error: (m) => state3.toasts.push(['error', m]),
          },
          Button: {
            props: ['label', 'variant', 'disabled'],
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
        }
      },
    },
    () => base,
  )
})

vi.mock('@/components/ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      tickets: async () => {
        const { h } = await import('vue')
        return {
          AppBar: {
            props: ['title'],
            setup:
              (p, { slots }) =>
              () =>
                h('div', [h('h1', p.title), slots.actions?.()]),
          },
          EmptyState: {
            props: ['title', 'message'],
            setup: (p) => () => h('p', { 'data-empty': '' }, p.title),
          },
          Segmented: {
            props: ['modelValue', 'options', 'label'],
            emits: ['update:modelValue'],
            setup:
              (p, { emit }) =>
              () =>
                h(
                  'div',
                  p.options.map((o) =>
                    h(
                      'button',
                      {
                        type: 'button',
                        'aria-pressed': String(p.modelValue === o.value),
                        onClick: () => emit('update:modelValue', o.value),
                      },
                      o.label,
                    ),
                  ),
                ),
          },
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (p, { slots }) =>
              () =>
                p.open
                  ? h('div', { 'data-sheet': p.title }, [
                      h('h2', p.title),
                      slots.default?.(),
                      // the kit's foot, where a sheet puts its buttons and a refusal's reason
                      h(
                        'div',
                        { 'data-ui-sheet-actions': '' },
                        slots.actions?.(),
                      ),
                    ])
                  : null,
          },
        }
      },
      tiendas: async () => {
        const { h } = await import('vue')
        return {
          AppBar: { render: () => null },
          Fab: {
            props: ['label'],
            setup:
              (p, { attrs }) =>
              () =>
                h('button', { ...attrs }, p.label),
          },
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (p, { slots }) =>
              () =>
                p.open
                  ? h('section', { 'data-sheet': '' }, [
                      slots.default?.(),
                      h('footer', slots.actions?.()),
                    ])
                  : null,
          },
          Field: {
            props: ['modelValue', 'label'],
            emits: ['update:modelValue'],
            setup:
              (p, { emit, attrs }) =>
              () =>
                h('input', {
                  ...attrs,
                  value: p.modelValue,
                  onInput: (e) => emit('update:modelValue', e.target.value),
                }),
          },
          EmptyState: {
            props: ['title', 'message', 'action'],
            setup: (p) => () =>
              h('p', { 'data-empty': '', 'data-action': p.action || null }, [
                p.title,
                p.message && h('span', p.message),
              ]),
          },
          ListGroup: {
            setup:
              (_p, { slots, attrs }) =>
              () =>
                h('div', { ...attrs }, slots.default?.()),
          },
          Switch: {
            props: ['modelValue', 'label', 'description', 'disabled'],
            emits: ['update:modelValue'],
            setup:
              (p, { emit, attrs }) =>
              () =>
                h('label', { ...attrs }, [
                  h('span', p.label),
                  h('span', p.description),
                  h('button', {
                    role: 'switch',
                    'aria-checked': String(Boolean(p.modelValue)),
                    disabled: p.disabled,
                    onClick: () => emit('update:modelValue', !p.modelValue),
                  }),
                ]),
          },
        }
      },
      herramientas: async () => {
        const { h } = await import('vue')
        const passthrough = (tag) => ({
          props: ['title', 'state', 'message', 'action'],
          setup:
            (props, { slots }) =>
            () =>
              h(tag, { 'data-title': props.title }, [
                props.title,
                props.message,
                slots.default?.(),
              ]),
        })
        return {
          // the bar's search panel renders as if open
          AppBar: {
            setup:
              (props, { slots }) =>
              () =>
                h('header', [
                  h(
                    'div',
                    { 'data-appbar-search-panel': '' },
                    slots['search-panel']?.({ close: () => {} }),
                  ),
                ]),
          },
          EmptyState: passthrough('section'),
          FilterChips: {
            props: ['modelValue', 'chips'],
            emits: ['update:modelValue'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'nav',
                  props.chips.map((chip) =>
                    h(
                      'button',
                      {
                        'data-chip': chip.value,
                        onClick: () => emit('update:modelValue', chip.value),
                      },
                      `${chip.label} ${chip.count}`,
                    ),
                  ),
                ),
          },
          BottomSheet: {
            props: ['open', 'title'],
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

vi.mock('@/composables/liveList', async () => {
  const { ref } = await import('vue')
  return {
    useLiveList: (doctypes, refresh, options) => {
      const fresh = ref(new Set())
      state.live = { doctypes, refresh, options }
      return { fresh, mark: () => {} }
    },
  }
})

vi.mock('vue-router', () => ({
  useRoute: () => ({ query: state.query, params: {} }),
  useRouter: () => ({ push: state.push, replace: state.replace }),
}))

const calls = []

const state2 = vi.hoisted(() => ({
  call: vi.fn(),
  error: vi.fn(),
}))

vi.mock('@/composables/breakpoint', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      tiendas: async () => {
        const { ref } = await import('vue')
        return { isMobile: ref(false) }
      },
      herramientas: async () => {
        const { ref } = await import('vue')
        return { isMobile: ref(true) }
      },
    },
    importOriginal,
  ),
)

const state3 = vi.hoisted(() => ({ calls: [], replies: {}, toasts: [] }))

// Tickets de compra in Por explicar (crm docs/DINERO_EN_ORDEN.md §3f): the
// helpers' words, and the page's flows: a ticket booked in one tap with its
// store's answer and undone, the offer to book a store's tickets by
// themselves, the invitation when no mailbox reads tickets, a card movement
// showing what its ticket bought, «Lo de siempre» in «Gasté en efectivo», and
// the page following tickets live.
describe('tickets', () => {
  beforeAll(() => useStubs('tickets'))

  // the sheets load on their first open (defineAsyncComponent): a macrotask lets the import land
  const flush = async () => {
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 8; i++) {
        await Promise.resolve()
        await nextTick()
      }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  const NOW = new Date('2026-11-22T12:00:00')

  const NAMES = {
    'Cafe - E': 'Café y comida',
    'Caja Fuerte - E': 'Caja fuerte',
  }

  const PROPOSAL = Object.freeze({
    cuenta: 'Cafe - E',
    caja: 'Caja Fuerte - E',
    etiquetas: ['Equipo de la tienda'],
    veces: 0,
    solo: 0,
    nota: 'Café para el equipo',
    por_que: 'Dos cafés al abrir; ese día trabajaron Ana y Luis.',
    para: 'equipo',
    confianza: 0.85,
    segura: true,
    de: 'asistente',
  })

  function ticket(over = {}) {
    return {
      name: 'TCK-2026-00001',
      tienda: 'OXXO',
      sucursal: 'Centro',
      fecha: '2026-11-22 09:14:00',
      total: 42,
      forma_pago: 'Cash',
      tarjeta: '',
      estado: 'To record',
      origen: 'Mail',
      archivo: '',
      movimiento: '',
      poliza: '',
      cuenta: '',
      caja: '',
      etiquetas: [],
      registrado_solo: 0,
      motivo: '',
      articulos: [
        { descripcion: 'CAFE AMERICANO', cantidad: 1, importe: 25 },
        { descripcion: 'GALLETAS', cantidad: 1, importe: 17 },
      ],
      articulos_texto: 'CAFE AMERICANO, GALLETAS',
      sugerencia: {
        cuenta: 'Cafe - E',
        caja: 'Caja Fuerte - E',
        etiquetas: [],
        veces: 2,
        solo: 0,
      },
      ofrecer_solo: false,
      inusual: false,
      ...over,
    }
  }

  describe('ticket words', () => {
    it('says how it was paid and when, without a midnight time', () => {
      expect(wayText('Cash')).toBe('Efectivo')
      expect(wayText('nada')).toBe('No dice cómo se pagó')
      expect(whenText('2026-11-22 09:14:00', NOW)).toBe('hoy 09:14')
      expect(whenText('2026-11-21 00:00:00', NOW)).toBe('ayer')
      expect(ticketDetail(ticket(), NOW)).toBe(
        'CAFE AMERICANO, GALLETAS · hoy 09:14',
      )
    })

    it('says the store’s answer, or what is missing', () => {
      expect(suggestionText(ticket(), NAMES)).toBe(
        'Va a Café y comida, de Caja fuerte, como los últimos 2.',
      )
      expect(suggestionText(ticket({ sugerencia: {} }), NAMES)).toBe(
        '¿En qué fue? Dilo una vez y la tienda lo recuerda.',
      )
      expect(suggestionText(ticket({ forma_pago: 'Card' }), NAMES)).toContain(
        'espera su cargo del banco',
      )
      expect(suggestionText(ticket({ inusual: true }), NAMES)).toContain(
        'más de lo de siempre',
      )
    })

    it('books in one tap only what it knows and what is usual', () => {
      expect(oneTap(ticket())).toBe(true)
      expect(oneTap(ticket({ forma_pago: 'Card' }))).toBe(false)
      expect(oneTap(ticket({ inusual: true }))).toBe(false)
      expect(oneTap(ticket({ sugerencia: { cuenta: 'Cafe - E' } }))).toBe(false)
      expect(quickOnes([ticket(), ticket({ inusual: true })])).toHaveLength(1)
    })

    it('never books cash in one tap for a ticket its cash did not pay', () => {
      // a card charge explains it, a split or a points purchase has to be said
      for (const forma_pago of ['Card', 'Mixed', 'Points']) {
        const t = ticket({ forma_pago })
        expect(oneTap(t)).toBe(false)
        expect(approvable(ticket({ forma_pago, sugerencia: PROPOSAL }))).toBe(
          false,
        )
        expect(notCash(t)).toBe(true)
      }
      expect(
        quickOnes([ticket(), ticket({ forma_pago: 'Points' })]),
      ).toHaveLength(1)
      // a points ticket says it in its row, and no longer reads as an answer
      expect(
        rowLines(ticket({ forma_pago: 'Points', sugerencia: {} }), NAMES, NOW),
      ).toEqual({
        line: 'OXXO',
        detail: 'Pagado con puntos: no sale de tu caja · hoy',
        waiting: true,
      })
    })

    it('says what a tap books and what it did', () => {
      const fmt = (n) => `$${Number(n).toFixed(2)}`
      expect(effectText(42, 'Cafe - E', 'Caja Fuerte - E', NAMES, fmt)).toBe(
        'Salen $42.00 de Caja fuerte a Café y comida.',
      )
      expect(
        doneTitle('registrado', ticket({ cuenta: 'Cafe - E' }), NAMES, fmt),
      ).toBe('Registrado: OXXO $42.00')
      expect(
        doneDetail(
          ticket({ cuenta: 'Cafe - E', caja: 'Caja Fuerte - E' }),
          NAMES,
        ),
      ).toBe('Café y comida · de Caja fuerte')
      expect(doneTitle('tarjeta', ticket(), NAMES, fmt)).toContain(
        'con tarjeta',
      )
      expect(
        aloneOffer({ tienda: 'OXXO', cuenta: 'Cafe - E', veces: 3 }, NAMES),
      ).toContain('Ya van 3 de OXXO a Café y comida.')
      expect(tapLine(3, 3)).toBe(
        'Un toque registra cada uno como gasto en efectivo.',
      )
      expect(tapLine(1, 0)).toBe('Di en qué fue y su tienda lo recuerda.')
      expect(tapLine(3, 2)).toBe(
        '2 van con su cuenta en un toque; los demás, di en qué fueron.',
      )
      expect(ticketsCount(1)).toBe('1 ticket')
      expect(ticketsCount(3)).toBe('3 tickets')
    })

    it('gives a row what the worker decides on, and keeps a card or split ticket a question', () => {
      const mine = ticket({ sugerencia: PROPOSAL })
      expect(rowLines(mine, NAMES, NOW)).toEqual({
        line: 'Café para el equipo',
        detail: 'Café y comida · hoy',
        waiting: false,
      })
      // a card ticket waits for its charge however sure the proposal is
      expect(rowLines({ ...mine, forma_pago: 'Card' }, NAMES, NOW)).toEqual({
        line: 'OXXO',
        detail: 'Espera su cargo del banco · hoy',
        waiting: true,
      })
      // a split one has to be said: the proposal does not answer it
      expect(rowLines({ ...mine, forma_pago: 'Mixed' }, NAMES, NOW)).toEqual({
        line: 'OXXO',
        detail: 'Efectivo y tarjeta: di cómo · hoy',
        waiting: true,
      })
      // no answer yet: the store and the question, one line
      expect(rowLines(ticket({ sugerencia: {} }), NAMES, NOW)).toEqual({
        line: 'OXXO',
        detail: '¿En qué fue? · hoy',
        waiting: true,
      })
      expect(
        rowLines(ticket({ sugerencia: {}, pensando: true }), NAMES, NOW).detail,
      ).toBe('El asistente lo está leyendo… · hoy')
    })

    it('says the assistant’s proposal, and asks to check the one it is not sure of', () => {
      const mine = ticket({ sugerencia: PROPOSAL })
      expect(proposed(mine)).toBe(true)
      expect(proposed(ticket())).toBe(false)
      expect(proposalLine(PROPOSAL, NAMES)).toBe(
        'Café y comida, de Caja fuerte · Equipo de la tienda',
      )
      expect(suggestionText(mine, NAMES)).toBe(
        'Café para el equipo · Café y comida, de Caja fuerte · Equipo de la tienda',
      )
      const unsure = ticket({ sugerencia: { ...PROPOSAL, segura: false } })
      expect(suggestionText(unsure, NAMES)).toBe(
        '¿Café para el equipo? Café y comida, de Caja fuerte · Equipo de la tienda: revísalo.',
      )
      expect(oneTap(mine)).toBe(true)
      expect(oneTap(unsure)).toBe(false)
      expect(approvable(unsure)).toBe(true) // its row still approves; the batch leaves it out
      expect(
        approvable(ticket({ sugerencia: PROPOSAL, forma_pago: 'Mixed' })),
      ).toBe(false)
      expect(
        suggestionText(ticket({ sugerencia: {}, pensando: true }), NAMES),
      ).toBe('El asistente lo está leyendo…')
      expect(tapLine(2, 2, 2)).toBe(
        'Te los dejé listos: apruébalos en un toque o cambia el que no sea.',
      )
      expect(tapLine(4, 0, 4)).toBe(
        'Te propuse cómo registrar cada uno: revísalos y apruébalos.',
      )
      expect(tapLine(5, 0, 4)).toBe(
        '4 traen mi propuesta; los demás, di en qué fueron.',
      )
      expect(
        doneTitle(
          'registrado',
          ticket({ cuenta: 'Cafe - E', nota: 'Café para el equipo' }),
          NAMES,
          (n) => `$${Number(n).toFixed(2)}`,
        ),
      ).toBe('Café para el equipo · $42.00')
      expect(
        doneDetail(
          ticket({
            cuenta: 'Cafe - E',
            caja: 'Caja Fuerte - E',
            nota: 'Café para el equipo',
          }),
          NAMES,
        ),
      ).toBe('OXXO · Café y comida · de Caja fuerte')
    })

    it('says until when a ticket can be invoiced, then that it was asked', () => {
      const t = { fecha: '2026-11-22 09:14:00', hasta: '2027-02-18' }
      expect(facturaLine(t)).toMatch(/^Del .+ · se puede hasta el .+/)
      const d = new Date()
      const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      expect(
        facturaLine({ fecha: `${today} 09:00:00`, hasta: '2027-02-18' }),
      ).toMatch(/^De hoy · /)
      expect(facturaLine(t, 'ok')).toBe(
        'Factura pedida: llega a tu correo en unas horas.',
      )
    })

    it('turns «lo de siempre» into what the sheet fills in', () => {
      const [chip] = frequentChips(
        [
          {
            tienda: 'OXXO',
            total: 42,
            cuenta: 'Cafe - E',
            caja: 'Caja Fuerte - E',
            etiquetas: ['Casa'],
            veces: 5,
            nota: 'OXXO: CAFE AMERICANO',
          },
        ],
        NAMES,
        (n) => `$${n}`,
      )
      expect(chip.label).toBe('OXXO $42')
      expect(chip.hint).toBe('Café y comida')
      expect(chip.fill).toEqual({
        amount: '42',
        account: 'Cafe - E',
        cash: 'Caja Fuerte - E',
        note: 'OXXO: CAFE AMERICANO',
        tags: ['Casa'],
      })
    })
  })

  const CHOICES = {
    gasto: [{ account: 'Cafe - E', label: 'Café y comida', uses: 9 }],
    personal: [{ account: 'Retiros - E', label: 'Retiros del dueño', uses: 1 }],
    traspaso: [{ account: 'Caja Fuerte - E', label: 'Caja fuerte', uses: 2 }],
    ingreso: [],
  }

  function estado({
    waiting = [],
    hechos = [],
    porMovimiento = {},
    facturas = null,
    buzones = 1,
    groups = [],
    siempre = [],
  } = {}) {
    return {
      company: 'Mi Empresa',
      currency: 'MXN',
      engine: 'erpnext',
      can_explain: true,
      cash_account: 'Caja Fuerte - E',
      summary: {
        count: groups.reduce((n, g) => n + g.count, 0),
        total: 0,
        guessed: 0,
        oldest: null,
      },
      truncated: false,
      groups,
      choices: CHOICES,
      efectivo: [
        {
          account: 'Caja Fuerte - E',
          label: 'Caja fuerte',
          balance: 12000,
          last_count: null,
        },
      ],
      can_book: true,
      recordatorio: { remind: 1, hour: 20, every: 7 },
      can_set: true,
      tickets: {
        company: 'Mi Empresa',
        currency: 'MXN',
        can_book: true,
        caja: 'Caja Fuerte - E',
        por_registrar: waiting,
        esperando_banco: [],
        por_movimiento: porMovimiento,
        hechos,
        facturas,
        lo_de_siempre: siempre,
        mes: [],
        resumen: {
          count: waiting.length,
          total: waiting.reduce((n, t) => n + t.total, 0),
          solas: 0,
          buzones,
        },
      },
    }
  }

  describe('Tickets in Por explicar', () => {
    let app
    let host
    beforeEach(() => {
      state.call.mockReset()
      state.query = {}
      host = document.createElement('div')
      document.body.appendChild(host)
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
    })
    const mount = async () => {
      app = createApp({ render: () => h(PorExplicar) })
      app.mount(host)
      await flush()
    }
    const button = (text, root = host) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === text,
      )

    it('books a ticket in one tap with its store’s answer, offers to book them alone, and undoes', async () => {
      const answers = []
      let page = estado({ waiting: [ticket()] })
      state.call.mockImplementation(async (method, args) => {
        if (method.endsWith('por_explicar.estado')) return page
        if (method.endsWith('tickets.registrar'))
          return new Promise((resolve) => answers.push(resolve))
        if (method.endsWith('tickets.regla')) return { tienda: {} }
        if (method.endsWith('tickets.deshacer')) {
          page = estado({ waiting: [ticket()] })
          return {
            tickets: [{ ticket: 'TCK-2026-00001', ok: true, tienda_sola: '' }],
          }
        }
        throw new Error(method + JSON.stringify(args))
      })
      await mount()
      const section = host.querySelector('[data-tickets]')
      expect(section.textContent).toContain('Tickets por registrar')
      expect(section.textContent).toContain(
        '1 ticket · $42.00. Un toque lo registra como gasto en efectivo.',
      )
      expect(section.textContent).toContain('Café y comida · 22 nov')
      expect(state.live.doctypes).toContain('Ticket de Compra')

      host.querySelector('[data-ticket-registrar="TCK-2026-00001"]').click()
      await nextTick()
      // the receipt takes the ticket's place at the tap, saving: no undo yet
      let hecho = section.querySelector('[data-por-explicar-hecho]')
      expect(hecho.textContent).toContain('Registrado: OXXO $42.00')
      expect(hecho.textContent).toContain('Café y comida · de Caja fuerte')
      expect(hecho.hasAttribute('data-por-explicar-guardando')).toBe(true)
      expect(
        section.querySelector('[data-ticket-registrar="TCK-2026-00001"]'),
      ).toBeNull()
      expect(section.textContent).toContain('Nada por registrar')
      await flush()
      expect(state.call).toHaveBeenCalledWith(
        'doco.workspaces.tickets.registrar',
        {
          company: 'Mi Empresa',
          tickets: JSON.stringify([{ ticket: 'TCK-2026-00001' }]),
          pagina: 0,
        },
      )
      page = estado()
      answers[0]({
        tickets: [
          {
            ticket: 'TCK-2026-00001',
            ok: true,
            poliza: 'JV-9',
            tienda: 'OXXO',
            cuenta: 'Cafe - E',
          },
        ],
        ofrecer_solo: [{ tienda: 'OXXO', cuenta: 'Cafe - E', veces: 3 }],
      })
      await flush()
      hecho = section.querySelector('[data-por-explicar-hecho]')
      expect(hecho.hasAttribute('data-por-explicar-guardando')).toBe(false)
      expect(button('Deshacer', section)).toBeTruthy()

      const offer = section.querySelector('[data-tickets-oferta]')
      expect(offer.textContent).toContain('Ya van 3 de OXXO a Café y comida.')
      offer.querySelector('[data-tickets-oferta-si]').click()
      await flush()
      expect(state.call).toHaveBeenCalledWith('doco.workspaces.tickets.regla', {
        company: 'Mi Empresa',
        tienda: 'OXXO',
        solo: 0 + 1,
        pagina: 0,
      })
      expect(
        section.querySelector('[data-tickets-oferta]').textContent,
      ).toContain('se registran solos')

      // «Deshacer» puts the ticket back where it was at once
      button('Deshacer', section).click()
      await nextTick()
      expect(section.querySelector('[data-por-explicar-hecho]')).toBeNull()
      expect(
        section.querySelector('[data-ticket-registrar="TCK-2026-00001"]'),
      ).not.toBeNull()
      await flush()
      expect(state.call).toHaveBeenCalledWith(
        'doco.workspaces.tickets.deshacer',
        {
          company: 'Mi Empresa',
          tickets: JSON.stringify(['TCK-2026-00001']),
          pagina: 0,
        },
      )
      expect(
        section.querySelector('[data-ticket-registrar="TCK-2026-00001"]'),
      ).not.toBeNull()
    })

    it('a refused ticket comes back with the reason, and a refused undo brings its receipt back', async () => {
      // what the books hold: the ticket waits until a booking stands
      let waits = true
      state.call.mockImplementation(async (method, args) => {
        if (method.endsWith('por_explicar.estado'))
          return estado({ waiting: waits ? [ticket()] : [] })
        if (method.endsWith('tickets.registrar')) {
          const n = state.call.mock.calls.filter(([m]) =>
            m.endsWith('tickets.registrar'),
          ).length
          waits = n === 1
          return {
            tickets: [
              n === 1
                ? {
                    ticket: 'TCK-2026-00001',
                    ok: false,
                    error: 'El mes ya está cerrado.',
                  }
                : {
                    ticket: 'TCK-2026-00001',
                    ok: true,
                    poliza: 'JV-9',
                    cuenta: 'Cafe - E',
                  },
            ],
            ofrecer_solo: [],
          }
        }
        if (method.endsWith('tickets.deshacer'))
          return {
            tickets: [
              { ticket: 'TCK-2026-00001', ok: false, error: 'Ya se pagó.' },
            ],
          }
        throw new Error(method + JSON.stringify(args))
      })
      await mount()
      const section = host.querySelector('[data-tickets]')
      host.querySelector('[data-ticket-registrar="TCK-2026-00001"]').click()
      await flush()
      expect(section.querySelector('[data-por-explicar-hecho]')).toBeNull()
      const row = section.querySelector('[data-ticket="TCK-2026-00001"]')
      expect(row.textContent).toContain('El mes ya está cerrado.')

      host.querySelector('[data-ticket-registrar="TCK-2026-00001"]').click()
      await flush()
      button('Deshacer', section).click()
      await flush()
      const hecho = section.querySelector('[data-por-explicar-hecho]')
      expect(hecho.textContent).toContain('Registrado: OXXO $42.00')
      expect(hecho.textContent).toContain('Ya se pagó.')
      expect(
        section.querySelector('[data-ticket-registrar="TCK-2026-00001"]'),
      ).toBeNull()
    })

    it('a run of ticket taps answers each at the tap, writes them one by one and reads the page once after', async () => {
      const t1 = ticket({
        name: 'TCK-2026-00001',
        total: 146,
        sugerencia: PROPOSAL,
      })
      const t2 = ticket({
        name: 'TCK-2026-00002',
        total: 120.5,
        sugerencia: { ...PROPOSAL, nota: 'Snacks y bebidas' },
      })
      const t3 = ticket({
        name: 'TCK-2026-00003',
        total: 146,
        sugerencia: { ...PROPOSAL, nota: 'Café para el equipo' },
      })
      const answers = []
      const registrarCalls = []
      state.call.mockImplementation(async (method, args) => {
        if (method.endsWith('por_explicar.estado'))
          return estado({ waiting: [t1, t2, t3] })
        if (method.endsWith('tickets.registrar')) {
          const sent = JSON.parse(args.tickets).map((x) => x.ticket)
          registrarCalls.push(sent)
          return new Promise((resolve) =>
            answers.push(() =>
              resolve({
                tickets: sent.map((name) => ({
                  ticket: name,
                  ok: true,
                  poliza: `JV-${name}`,
                  tienda: 'OXXO',
                  cuenta: 'Cafe - E',
                })),
                ofrecer_solo: [],
              }),
            ),
          )
        }
        throw new Error(method)
      })
      await mount()
      const reads = () =>
        state.call.mock.calls.filter(([m]) => m.endsWith('.estado')).length
      expect(reads()).toBe(1)
      // three taps in a row: three receipts at once, saving
      for (const t of [t1, t2, t3])
        host.querySelector(`[data-ticket-registrar="${t.name}"]`).click()
      await flush()
      expect(
        host.querySelectorAll('[data-por-explicar-guardando]'),
      ).toHaveLength(3)
      // the server gets them one by one, without the page
      expect(registrarCalls).toEqual([[t1.name]])
      answers[0]()
      await flush()
      expect(registrarCalls).toEqual([[t1.name], [t2.name]])
      answers[1]()
      await flush()
      answers[2]()
      await flush()
      expect(registrarCalls).toEqual([[t1.name], [t2.name], [t3.name]])
      expect(
        state.call.mock.calls
          .filter(([m]) => m.endsWith('tickets.registrar'))
          .every(([, a]) => a.pagina === 0),
      ).toBe(true)
      expect(
        host.querySelectorAll('[data-por-explicar-guardando]'),
      ).toHaveLength(0)
      expect(host.querySelectorAll('[data-por-explicar-hecho]')).toHaveLength(3)
      // one read of the page for the run, a moment after it
      expect(reads()).toBe(1)
      await vi.waitFor(() => expect(reads()).toBe(2), { timeout: 3000 })
      expect(host.textContent).not.toContain('Revisa tu conexión')
    })

    it('a booking whose answer was lost keeps its receipt saving until the read says what the books kept', async () => {
      const t1 = ticket({ name: 'TCK-2026-00001', sugerencia: PROPOSAL })
      const t2 = ticket({
        name: 'TCK-2026-00002',
        sugerencia: { ...PROPOSAL, nota: 'Snacks y bebidas' },
      })
      let reads = 0
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('por_explicar.estado'))
          // the books kept the first one and not the second
          return estado({ waiting: ++reads === 1 ? [t1, t2] : [t2] })
        if (method.endsWith('tickets.registrar'))
          throw new TypeError('Failed to fetch')
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      for (const t of [t1, t2])
        host.querySelector(`[data-ticket-registrar="${t.name}"]`).click()
      await flush()
      // no answer yet says nothing: both stay saving, neither booked nor back
      expect(
        host.querySelectorAll('[data-por-explicar-guardando]'),
      ).toHaveLength(2)
      expect(host.textContent).not.toContain('Revisa tu conexión')
      await vi.waitFor(() => expect(reads).toBe(2), { timeout: 3000 })
      await flush()
      const section = host.querySelector('[data-tickets]')
      // gone from the list: booked, with its undo; still listed: back with the reason
      expect(
        section.querySelectorAll('[data-por-explicar-guardando]'),
      ).toHaveLength(0)
      const hechos = section.querySelectorAll('[data-por-explicar-hecho]')
      expect(hechos).toHaveLength(1)
      expect(
        hechos[0].querySelector('[data-por-explicar-deshacer]'),
      ).not.toBeNull()
      const back = section.querySelector('[data-ticket="TCK-2026-00002"]')
      expect(back.textContent).toContain('Revisa tu conexión')
      expect(section.querySelector('[data-ticket="TCK-2026-00001"]')).toBeNull()
    })

    it('opens on the assistant’s proposal: approve books it with its note, «Cambiar» opens the form', async () => {
      const mine = ticket({ sugerencia: PROPOSAL })
      const other = ticket({
        name: 'TCK-2026-00002',
        sugerencia: { ...PROPOSAL, nota: 'Café mío' },
      })
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('por_explicar.estado'))
          return estado({ waiting: [mine, other] })
        if (method.endsWith('tickets.registrar'))
          return {
            tickets: [
              {
                ticket: mine.name,
                ok: true,
                poliza: 'JV-2',
                tienda: 'OXXO',
                cuenta: 'Cafe - E',
              },
            ],
            ofrecer_solo: [],
            estado: estado({ waiting: [other] }),
          }
        throw new Error(method)
      })
      await mount()
      const section = host.querySelector('[data-tickets]')
      expect(section.textContent).toContain(
        'Te los dejé listos: apruébalos en un toque o cambia el que no sea.',
      )
      expect(
        host.querySelector(`[data-ticket-registrar="${mine.name}"]`)
          .textContent,
      ).toContain('Aprobar')
      expect(
        host.querySelector('[data-tickets-todos]').textContent.trim(),
      ).toBe('Aprobar los 2')

      host.querySelector(`[data-ticket-abrir="${mine.name}"]`).click()
      await flush()
      const sheet = host.querySelector('[data-ticket-sheet]')
      const block = sheet.querySelector('[data-ticket-propuesta]')
      expect(block.textContent).toContain('Así lo registro')
      expect(block.textContent).toContain('Café para el equipo')
      expect(block.textContent).toContain(
        'Café y comida, de Caja fuerte · Equipo de la tienda',
      )
      expect(block.textContent).toContain('ese día trabajaron Ana y Luis')
      expect(block.textContent).toContain(
        'Salen $42.00 de Caja fuerte a Café y comida.',
      )
      expect(sheet.querySelector('[data-ticket-cuenta]')).toBeNull() // the form waits for «Cambiar»
      expect(sheet.querySelector('[data-ticket-apartar]')).toBeNull()

      button('Cambiar', document.body).click()
      await flush()
      expect(sheet.querySelector('[data-ticket-propuesta]')).toBeNull()
      expect(sheet.querySelector('[data-ticket-nota]').value).toBe(
        'Café para el equipo',
      )
      expect(
        sheet
          .querySelector('[data-ticket-cuenta="Cafe - E"]')
          .getAttribute('aria-checked'),
      ).toBe('true')

      host.querySelector('[data-ticket-guardar]').click()
      await flush()
      expect(state.call).toHaveBeenCalledWith(
        'doco.workspaces.tickets.registrar',
        {
          company: 'Mi Empresa',
          tickets: JSON.stringify([
            {
              ticket: mine.name,
              cuenta: 'Cafe - E',
              caja: 'Caja Fuerte - E',
              etiquetas: ['Equipo de la tienda'],
              nota: 'Café para el equipo',
            },
          ]),
          pagina: 0,
        },
      )
      expect(
        host.querySelector('[data-por-explicar-hecho]').textContent,
      ).toContain('Café para el equipo · $42.00')
      expect(
        host.querySelector('[data-por-explicar-hecho]').textContent,
      ).toContain('OXXO · Café y comida · de Caja fuerte')
    })

    it('opens a points ticket on nothing to book: the way out is to set it aside', async () => {
      const paid = ticket({ forma_pago: 'Points', sugerencia: PROPOSAL })
      state.query = {}
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('por_explicar.estado'))
          return estado({ waiting: [paid] })
        if (method.endsWith('tickets.apartar'))
          return {
            tickets: [{ ticket: paid.name, ok: true }],
            estado: estado({ waiting: [] }),
          }
        throw new Error(method)
      })
      await mount()
      // no one-tap button in its row, and no proposal in its sheet
      expect(host.querySelector('[data-ticket-registrar]')).toBeNull()
      host.querySelector(`[data-ticket-abrir="${paid.name}"]`).click()
      await flush()
      const sheet = host.querySelector('[data-ticket-sheet]')
      expect(sheet.querySelector('[data-ticket-propuesta]')).toBeNull()
      expect(sheet.querySelector('[data-ticket-forma]').textContent).toContain(
        'no hay nada que registrar',
      )
      // the only filled action is «Apartar»; no cash or card booking is offered
      host.querySelector('[data-ticket-apartar-boton]').click()
      await flush()
      // a reason is required before the filled «Apartar» does anything
      button('No es del negocio').click()
      await flush()
      host.querySelector('[data-ticket-guardar]').click()
      await flush()
      expect(state.call).toHaveBeenCalledWith(
        'doco.workspaces.tickets.apartar',
        expect.objectContaining({ company: 'Mi Empresa' }),
      )
    })

    it('a link opens its ticket once: approving it closes the sheet for good', async () => {
      const mine = ticket({ sugerencia: PROPOSAL })
      state.query = { ticket: mine.name }
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('por_explicar.estado'))
          return estado({ waiting: [mine] })
        if (method.endsWith('tickets.registrar'))
          return {
            tickets: [
              {
                ticket: mine.name,
                ok: true,
                poliza: 'JV-2',
                tienda: 'OXXO',
                cuenta: 'Cafe - E',
              },
            ],
            ofrecer_solo: [],
            estado: estado({ waiting: [] }),
          }
        if (method.endsWith('tickets.uno')) return mine
        throw new Error(method)
      })
      await mount()
      expect(host.querySelector('[data-ticket-sheet]')).not.toBeNull()

      host.querySelector('[data-ticket-guardar]').click()
      await flush()
      expect(state.call).toHaveBeenCalledWith(
        'doco.workspaces.tickets.registrar',
        {
          company: 'Mi Empresa',
          tickets: JSON.stringify([
            {
              ticket: mine.name,
              cuenta: 'Cafe - E',
              caja: 'Caja Fuerte - E',
              etiquetas: ['Equipo de la tienda'],
              nota: 'Café para el equipo',
            },
          ]),
          pagina: 0,
        },
      )
      // the answer repaints the page; the link must not open the ticket again
      expect(host.querySelector('[data-ticket-sheet]')).toBeNull()
      expect(state.call).not.toHaveBeenCalledWith(
        'doco.workspaces.tickets.uno',
        expect.anything(),
      )
    })

    // the sheet's own answers: the receipt at the tap, the books follow in the page's queue
    describe('the ticket sheet answers at the tap', () => {
      const REFUSED = 'Di de qué efectivo salió.'
      const registrarCalls = () =>
        state.call.mock.calls.filter(([m]) => m.endsWith('tickets.registrar'))
      const openSheet = async (name) => {
        host.querySelector(`[data-ticket-abrir="${name}"]`).click()
        await flush()
        return host.querySelector('[data-ticket-sheet]')
      }
      const typeNote = async (sheet, text) => {
        const note = sheet.querySelector('[data-ticket-nota]')
        note.value = text
        note.dispatchEvent(new Event('input'))
        await flush()
      }

      it('«Aprobar» closes the sheet and puts the receipt in the ticket’s place before the books answer; a second tap saves nothing', async () => {
        const mine = ticket({ sugerencia: PROPOSAL })
        const answers = []
        state.call.mockImplementation(async (method) => {
          if (method.endsWith('por_explicar.estado'))
            return estado({ waiting: [mine] })
          if (method.endsWith('tickets.registrar'))
            return new Promise((resolve) => answers.push(resolve))
          throw new Error(method)
        })
        await mount()
        await openSheet(mine.name)
        const save = host.querySelector('[data-ticket-guardar]')
        expect(save.textContent.trim()).toBe('Aprobar')
        save.click()
        save.click()
        await nextTick()
        // at the tap: the sheet is gone, the receipt saving where the ticket was
        expect(host.querySelector('[data-ticket-sheet]')).toBeNull()
        const section = host.querySelector('[data-tickets]')
        let hecho = section.querySelector('[data-por-explicar-hecho]')
        expect(hecho.textContent).toContain('Café para el equipo · $42.00')
        expect(hecho.textContent).toContain(
          'OXXO · Café y comida · de Caja fuerte',
        )
        expect(hecho.hasAttribute('data-por-explicar-guardando')).toBe(true)
        expect(hecho.querySelector('[data-por-explicar-deshacer]')).toBeNull()
        expect(
          section.querySelector(`[data-ticket-abrir="${mine.name}"]`),
        ).toBeNull()
        await flush()
        expect(registrarCalls()).toEqual([
          [
            'doco.workspaces.tickets.registrar',
            {
              company: 'Mi Empresa',
              tickets: JSON.stringify([
                {
                  ticket: mine.name,
                  cuenta: 'Cafe - E',
                  caja: 'Caja Fuerte - E',
                  etiquetas: ['Equipo de la tienda'],
                  nota: 'Café para el equipo',
                },
              ]),
              pagina: 0,
            },
          ],
        ])
        // kept: the receipt settles with its undo
        answers[0]({
          tickets: [
            { ticket: mine.name, ok: true, poliza: 'JV-2', cuenta: 'Cafe - E' },
          ],
          ofrecer_solo: [],
        })
        await flush()
        hecho = section.querySelector('[data-por-explicar-hecho]')
        expect(hecho.hasAttribute('data-por-explicar-guardando')).toBe(false)
        expect(
          hecho.querySelector('[data-por-explicar-deshacer]'),
        ).not.toBeNull()
        expect(registrarCalls()).toHaveLength(1)
      })

      it('a ticket still saving opens nothing, not even from its link', async () => {
        const { reactive } = await import('vue')
        state.query = reactive({})
        const mine = ticket({ sugerencia: PROPOSAL })
        const answers = []
        state.call.mockImplementation(async (method) => {
          if (method.endsWith('por_explicar.estado'))
            return estado({ waiting: [mine] })
          if (method.endsWith('tickets.registrar'))
            return new Promise((resolve) => answers.push(resolve))
          if (method.endsWith('tickets.uno')) return mine
          throw new Error(method)
        })
        await mount()
        host.querySelector(`[data-ticket-registrar="${mine.name}"]`).click()
        await flush()
        state.query.ticket = mine.name
        await flush()
        expect(host.querySelector('[data-ticket-sheet]')).toBeNull()
        expect(registrarCalls()).toHaveLength(1)
        answers[0]({
          tickets: [
            { ticket: mine.name, ok: true, poliza: 'JV-2', cuenta: 'Cafe - E' },
          ],
          ofrecer_solo: [],
        })
        await flush()
        state.query = {}
      })

      it('a ticket whose reply was lost opens nothing from its link until the read says what the books kept', async () => {
        const { reactive } = await import('vue')
        state.query = reactive({})
        const mine = ticket({ sugerencia: PROPOSAL })
        const reads = []
        state.call.mockImplementation(async (method) => {
          if (method.endsWith('por_explicar.estado')) {
            if (!reads.length) {
              reads.push(null)
              return estado({ waiting: [mine] })
            }
            return new Promise((resolve) => reads.push(resolve))
          }
          if (method.endsWith('tickets.registrar'))
            throw new TypeError('Failed to fetch')
          if (method.endsWith('tickets.uno')) return mine
          if (method.endsWith('.cuentas')) return { cards: [] }
          throw new Error(method)
        })
        await mount()
        host.querySelector(`[data-ticket-registrar="${mine.name}"]`).click()
        await vi.waitFor(() => expect(reads).toHaveLength(2), {
          timeout: 3000,
        })
        // the reply is lost and the read has not answered: the receipt holds the place
        state.query.ticket = mine.name
        await flush()
        expect(host.querySelector('[data-ticket-sheet]')).toBeNull()
        const section = host.querySelector('[data-tickets]')
        expect(
          section.querySelectorAll('[data-por-explicar-guardando]'),
        ).toHaveLength(1)
        // the read says the books kept it: one receipt, with its undo
        reads[1](estado({ waiting: [] }))
        await flush()
        expect(
          section.querySelectorAll('[data-por-explicar-hecho]'),
        ).toHaveLength(1)
        expect(
          section.querySelector('[data-por-explicar-deshacer]'),
        ).not.toBeNull()
        expect(registrarCalls()).toHaveLength(1)
        state.query = {}
      })

      it('«Guardar: con tarjeta» and «Apartar» answer at the tap too, with their own receipt', async () => {
        const card = ticket({ name: 'TCK-2026-00001', forma_pago: 'Card' })
        const other = ticket({ name: 'TCK-2026-00002', tienda: 'Walmart' })
        const answers = []
        state.call.mockImplementation(async (method, args) => {
          if (method.endsWith('por_explicar.estado'))
            return estado({ waiting: [card, other] })
          if (
            method.endsWith('tickets.con_tarjeta') ||
            method.endsWith('tickets.apartar')
          )
            return new Promise((resolve) =>
              answers.push(() =>
                resolve({
                  tickets: JSON.parse(args.tickets).map((t) => ({
                    ticket: t,
                    ok: true,
                  })),
                }),
              ),
            )
          throw new Error(method)
        })
        await mount()
        await openSheet(card.name)
        expect(
          host.querySelector('[data-ticket-guardar]').textContent.trim(),
        ).toBe('Guardar: con tarjeta')
        host.querySelector('[data-ticket-guardar]').click()
        await nextTick()
        const section = host.querySelector('[data-tickets]')
        expect(
          section.querySelector('[data-por-explicar-guardando]').textContent,
        ).toContain('OXXO $42.00: con tarjeta, espera su cargo del banco')
        await openSheet(other.name)
        host.querySelector('[data-ticket-apartar-boton]').click()
        await flush()
        button('No es del negocio').click()
        await flush()
        host.querySelector('[data-ticket-guardar]').click()
        await nextTick()
        expect(host.querySelector('[data-ticket-sheet]')).toBeNull()
        expect(
          section.querySelectorAll('[data-por-explicar-guardando]'),
        ).toHaveLength(2)
        expect(section.textContent).toContain('Apartado: Walmart $42.00')
        await flush()
        answers[0]()
        await flush()
        answers[1]()
        await flush()
        expect(state.call).toHaveBeenCalledWith(
          'doco.workspaces.tickets.apartar',
          {
            company: 'Mi Empresa',
            tickets: JSON.stringify([other.name]),
            motivo: 'No es del negocio',
            pagina: 0,
          },
        )
        expect(
          section.querySelectorAll('[data-por-explicar-guardando]'),
        ).toHaveLength(0)
        expect(
          section.querySelectorAll('[data-por-explicar-deshacer]'),
        ).toHaveLength(2)
      })

      it('a refusal brings the ticket back and opens the sheet again as typed, with the reason in its foot', async () => {
        const mine = ticket({ sugerencia: PROPOSAL })
        const answers = []
        state.call.mockImplementation(async (method) => {
          if (method.endsWith('por_explicar.estado'))
            return estado({ waiting: [mine] })
          if (method.endsWith('tickets.registrar'))
            return new Promise((resolve) => answers.push(resolve))
          throw new Error(method)
        })
        await mount()
        let sheet = await openSheet(mine.name)
        button('Cambiar', document.body).click()
        await flush()
        await typeNote(sheet, 'Café de la junta')
        host.querySelector('[data-ticket-guardar]').click()
        await nextTick()
        expect(host.querySelector('[data-ticket-sheet]')).toBeNull()
        await flush()
        answers[0]({
          tickets: [{ ticket: mine.name, ok: false, error: REFUSED }],
          ofrecer_solo: [],
        })
        await flush()
        // the receipt leaves, the ticket is back in its place with the reason
        const section = host.querySelector('[data-tickets]')
        expect(section.querySelector('[data-por-explicar-hecho]')).toBeNull()
        expect(
          section.querySelector(`[data-ticket="${mine.name}"]`).textContent,
        ).toContain(REFUSED)
        // and the sheet is open again on what was typed, the reason beside its buttons
        sheet = host.querySelector('[data-ticket-sheet]')
        expect(sheet).not.toBeNull()
        expect(sheet.querySelector('[data-ticket-propuesta]')).toBeNull()
        expect(sheet.querySelector('[data-ticket-nota]').value).toBe(
          'Café de la junta',
        )
        const why = host.querySelector('[data-ticket-problema]')
        expect(why.textContent.trim()).toBe(REFUSED)
        expect(why.closest('[data-ui-sheet-actions]')).not.toBeNull()
        expect(
          host.querySelector('[data-ticket-guardar]').textContent.trim(),
        ).toBe('Registrar')
      })

      it('a refusal that lands after the page is gone says so in a toast; a lost reply does not say it was not saved', async () => {
        const mine = ticket({ sugerencia: PROPOSAL })
        const answers = []
        state.toast.mockReset()
        state.call.mockImplementation(async (method) => {
          if (method.endsWith('por_explicar.estado'))
            return estado({ waiting: [mine] })
          if (method.endsWith('tickets.registrar'))
            return new Promise((resolve, reject) =>
              answers.push({ resolve, reject }),
            )
          throw new Error(method)
        })
        const sendAndLeave = async () => {
          await mount()
          await openSheet(mine.name)
          host.querySelector('[data-ticket-guardar]').click()
          await flush()
          app.unmount()
          app = null
        }
        await sendAndLeave()
        answers[0].resolve({
          tickets: [{ ticket: mine.name, ok: false, error: REFUSED }],
          ofrecer_solo: [],
        })
        await flush()
        expect(state.toast).toHaveBeenCalledWith(
          `No se registró: OXXO $42.00. ${REFUSED}`,
        )
        state.toast.mockReset()
        await sendAndLeave()
        answers[1].reject(new TypeError('Failed to fetch'))
        await flush()
        expect(state.toast).toHaveBeenCalledTimes(1)
        const [said] = state.toast.mock.calls[0]
        expect(said).toMatch(/^OXXO \$42\.00\. /)
        expect(said).not.toContain('No se registró')
      })

      it('a lost reply keeps the receipt saving until the read: not kept opens the sheet again as typed, kept settles it', async () => {
        const mine = ticket({ sugerencia: PROPOSAL })
        let kept = false
        let reads = 0
        state.call.mockImplementation(async (method) => {
          if (method.endsWith('por_explicar.estado')) {
            reads++
            return estado({ waiting: kept ? [] : [mine] })
          }
          if (method.endsWith('tickets.registrar'))
            throw new TypeError('Failed to fetch')
          if (method.endsWith('.cuentas')) return { cards: [] }
          throw new Error(method)
        })
        await mount()
        const sheet = await openSheet(mine.name)
        button('Cambiar', document.body).click()
        await flush()
        await typeNote(sheet, 'Café de la junta')
        host.querySelector('[data-ticket-guardar]').click()
        await flush()
        // no reply yet says nothing: saving, neither booked nor back
        const section = host.querySelector('[data-tickets]')
        expect(
          section.querySelectorAll('[data-por-explicar-guardando]'),
        ).toHaveLength(1)
        expect(host.querySelector('[data-ticket-sheet]')).toBeNull()
        await vi.waitFor(() => expect(reads).toBe(2), { timeout: 3000 })
        await flush()
        // the books did not keep it: back as typed, with the reason
        expect(section.querySelector('[data-por-explicar-hecho]')).toBeNull()
        expect(host.querySelector('[data-ticket-nota]').value).toBe(
          'Café de la junta',
        )
        expect(
          host.querySelector('[data-ticket-problema]').textContent,
        ).toContain('Revisa tu conexión')
        // sent again, the reply is lost once more, and this time the books kept it
        kept = true
        host.querySelector('[data-ticket-guardar]').click()
        await flush()
        expect(
          section.querySelectorAll('[data-por-explicar-guardando]'),
        ).toHaveLength(1)
        await vi.waitFor(() => expect(reads).toBe(3), { timeout: 3000 })
        await flush()
        expect(
          section.querySelectorAll('[data-por-explicar-guardando]'),
        ).toHaveLength(0)
        expect(
          section.querySelector('[data-por-explicar-deshacer]'),
        ).not.toBeNull()
        expect(host.querySelector('[data-ticket-sheet]')).toBeNull()
      })

      it('«Registrar solos» goes after its booking is kept, in the same write; a refused booking saves no rule', async () => {
        const mine = ticket({ sugerencia: PROPOSAL, ofrecer_solo: true })
        let refuse = true
        state.call.mockImplementation(async (method) => {
          if (method.endsWith('por_explicar.estado'))
            return estado({ waiting: [mine] })
          if (method.endsWith('tickets.registrar'))
            return {
              tickets: [
                refuse
                  ? { ticket: mine.name, ok: false, error: REFUSED }
                  : {
                      ticket: mine.name,
                      ok: true,
                      poliza: 'JV-2',
                      cuenta: 'Cafe - E',
                    },
              ],
              ofrecer_solo: [],
            }
          if (method.endsWith('tickets.regla')) return { tienda: {} }
          throw new Error(method)
        })
        await mount()
        let sheet = await openSheet(mine.name)
        button('Cambiar', document.body).click()
        await flush()
        sheet.querySelector('[data-ticket-solos]').click()
        await flush()
        host.querySelector('[data-ticket-guardar]').click()
        await flush()
        const writes = () =>
          state.call.mock.calls
            .map(([m]) => m.split('.').pop())
            .filter((m) => ['registrar', 'regla'].includes(m))
        expect(writes()).toEqual(['registrar'])
        // back as typed, the switch still on
        sheet = host.querySelector('[data-ticket-sheet]')
        expect(
          sheet
            .querySelector('[data-ticket-solos]')
            .getAttribute('aria-checked'),
        ).toBe('true')
        refuse = false
        host.querySelector('[data-ticket-guardar]').click()
        await flush()
        expect(writes()).toEqual(['registrar', 'registrar', 'regla'])
        expect(state.call).toHaveBeenCalledWith(
          'doco.workspaces.tickets.regla',
          {
            company: 'Mi Empresa',
            tienda: 'OXXO',
            solo: 1,
            cuenta: 'Cafe - E',
            caja: 'Caja Fuerte - E',
            etiquetas: JSON.stringify(['Equipo de la tienda']),
            pagina: 0,
          },
        )
        expect(
          host.querySelector('[data-tickets-oferta]').textContent,
        ).toContain(
          'Listo: los tickets de OXXO en efectivo se registran solos.',
        )
        expect(
          host.querySelector(
            '[data-por-explicar-hecho] [data-por-explicar-deshacer]',
          ),
        ).not.toBeNull()
      })

      it('«Registrar solos» still saves when the booking’s reply is lost and the read says it was kept', async () => {
        const mine = ticket({ sugerencia: PROPOSAL, ofrecer_solo: true })
        let kept = false
        let reads = 0
        state.call.mockImplementation(async (method) => {
          if (method.endsWith('por_explicar.estado')) {
            reads++
            return estado({ waiting: kept ? [] : [mine] })
          }
          if (method.endsWith('tickets.registrar'))
            throw new TypeError('Failed to fetch')
          if (method.endsWith('tickets.regla')) return { tienda: {} }
          if (method.endsWith('.cuentas')) return { cards: [] }
          throw new Error(method)
        })
        await mount()
        const sheet = await openSheet(mine.name)
        button('Cambiar', document.body).click()
        await flush()
        sheet.querySelector('[data-ticket-solos]').click()
        await flush()
        kept = true
        host.querySelector('[data-ticket-guardar]').click()
        await flush()
        const reglas = () =>
          state.call.mock.calls.filter(([m]) => m.endsWith('tickets.regla'))
        // no reply yet: the rule waits for the read
        expect(reglas()).toHaveLength(0)
        await vi.waitFor(() => expect(reglas()).toHaveLength(1), {
          timeout: 3000,
        })
        await flush()
        expect(reglas()[0][1]).toEqual({
          company: 'Mi Empresa',
          tienda: 'OXXO',
          solo: 1,
          cuenta: 'Cafe - E',
          caja: 'Caja Fuerte - E',
          etiquetas: JSON.stringify(['Equipo de la tienda']),
          pagina: 0,
        })
        expect(
          host.querySelector('[data-tickets-oferta]').textContent,
        ).toContain(
          'Listo: los tickets de OXXO en efectivo se registran solos.',
        )
        expect(
          host.querySelector(
            '[data-por-explicar-hecho] [data-por-explicar-deshacer]',
          ),
        ).not.toBeNull()
        expect(reads).toBeGreaterThanOrEqual(2)
      })

      it('a «Fue en efectivo» the books refuse keeps its reason on its row among those waiting for the bank', async () => {
        const card = ticket({
          forma_pago: 'Card',
          estado: 'Waiting for the bank',
          sugerencia: PROPOSAL,
        })
        const page = estado()
        page.tickets.esperando_banco = [card]
        state.call.mockImplementation(async (method) => {
          if (method.endsWith('por_explicar.estado')) return page
          if (method.endsWith('tickets.registrar'))
            return {
              tickets: [{ ticket: card.name, ok: false, error: REFUSED }],
              ofrecer_solo: [],
            }
          throw new Error(method)
        })
        await mount()
        button('Fue en efectivo').click()
        await flush()
        host.querySelector('[data-ticket-guardar]').click()
        await flush()
        expect(
          host.querySelector('[data-tickets-banco]').textContent,
        ).toContain(REFUSED)
      })
    })

    it('asks a store for a ticket’s invoice once the data is confirmed, and asks to confirm it first', async () => {
      const RECEPTOR = {
        texto: 'ANA PRUEBA (XAXX…AB1), CP 82400, régimen 626, uso G03',
        confirmado: true,
        falta: [],
      }
      const por = [
        {
          name: 'TCK-2026-00009',
          tienda: 'OXXO',
          fecha: '2026-11-22 09:14:00',
          total: 113,
          hasta: '2027-02-18',
        },
      ]
      let confirmed = false
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('por_explicar.estado'))
          return estado({
            facturas: {
              por_pedir: por,
              receptor: { ...RECEPTOR, confirmado: confirmed },
            },
          })
        if (method.endsWith('tickets.pedir_factura'))
          return {
            factura: { ticket: por[0].name, mensaje: 'Factura generada' },
            estado: estado({
              facturas: { por_pedir: por, receptor: RECEPTOR },
            }),
          }
        throw new Error(method)
      })
      await mount()
      let fold = host.querySelector('[data-tickets-facturas]')
      expect(fold.textContent).toContain('1 se puede facturar')
      expect(fold.querySelector('[data-tickets-facturas-datos]')).not.toBeNull()
      expect(fold.querySelector('[data-ticket-pedir-factura]')).toBeNull()

      app.unmount()
      confirmed = true
      await mount()
      fold = host.querySelector('[data-tickets-facturas]')
      expect(fold.textContent).toContain('A nombre de ANA PRUEBA')
      fold.querySelector(`[data-ticket-pedir-factura="${por[0].name}"]`).click()
      await flush()
      expect(state.call).toHaveBeenCalledWith(
        'doco.workspaces.tickets.pedir_factura',
        { company: 'Mi Empresa', ticket: por[0].name, pagina: 0 },
      )
      expect(
        host.querySelector(`[data-ticket-factura="${por[0].name}"]`)
          .textContent,
      ).toContain('Factura pedida: llega a tu correo en unas horas.')
    })

    it('a store portal that takes long holds no booking: «Aprobar» writes at once, and the page reads after the portal answers', async () => {
      const por = [
        {
          name: 'TCK-2026-00009',
          tienda: 'OXXO',
          fecha: '2026-11-22 09:14:00',
          total: 113,
          hasta: '2027-02-18',
        },
      ]
      let portal
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('por_explicar.estado'))
          return estado({
            waiting: [ticket()],
            facturas: {
              por_pedir: por,
              receptor: { texto: 'ANA PRUEBA', confirmado: true, falta: [] },
            },
          })
        if (method.endsWith('tickets.pedir_factura'))
          return new Promise((resolve) => (portal = resolve))
        if (method.endsWith('tickets.registrar'))
          return {
            tickets: [
              {
                ticket: 'TCK-2026-00001',
                ok: true,
                poliza: 'JV-9',
                cuenta: 'Cafe - E',
              },
            ],
            ofrecer_solo: [],
          }
        throw new Error(method)
      })
      await mount()
      const calls = (name) =>
        state.call.mock.calls.filter(([m]) => m.endsWith(name)).length
      host.querySelector(`[data-ticket-pedir-factura="${por[0].name}"]`).click()
      await flush()
      host.querySelector('[data-ticket-registrar="TCK-2026-00001"]').click()
      await flush()
      // the booking went while the portal still works
      expect(calls('tickets.registrar')).toBe(1)
      expect(
        button('Deshacer', host.querySelector('[data-tickets]')),
      ).toBeTruthy()
      const reads = calls('por_explicar.estado')
      portal({ factura: { ticket: por[0].name, mensaje: 'Factura generada' } })
      await flush()
      expect(calls('por_explicar.estado')).toBe(reads + 1)
    })

    it('another company starts the tickets clean: a receipt or a put-back ticket of the one before never shows there', async () => {
      const { reactive } = await import('vue')
      state.query = reactive({})
      let undone
      state.call.mockImplementation(async (method, args) => {
        if (method.endsWith('por_explicar.estado'))
          return {
            ...estado({ waiting: [ticket()] }),
            company: args.company || 'Mi Empresa',
          }
        if (method.endsWith('tickets.registrar'))
          return {
            tickets: [
              {
                ticket: 'TCK-2026-00001',
                ok: true,
                poliza: 'JV-9',
                cuenta: 'Cafe - E',
              },
            ],
            ofrecer_solo: [],
          }
        if (method.endsWith('tickets.deshacer'))
          return new Promise((resolve) => (undone = resolve))
        throw new Error(method)
      })
      await mount()
      const section = () => host.querySelector('[data-tickets]')
      host.querySelector('[data-ticket-registrar="TCK-2026-00001"]').click()
      await flush()
      button('Deshacer', section()).click()
      await flush()
      state.query.empresa = 'Otra'
      await flush()
      // the undo the books refuse after the switch brings nothing back here
      undone({
        tickets: [
          { ticket: 'TCK-2026-00001', ok: false, error: 'Ya se pagó.' },
        ],
      })
      await flush()
      expect(section().querySelector('[data-por-explicar-hecho]')).toBeNull()
      expect(section().textContent).not.toContain('Ya se pagó.')
      expect(
        section().querySelectorAll('[data-ticket="TCK-2026-00001"]'),
      ).toHaveLength(1)
      state.query = {}
    })

    it('asks what it was when the store has no answer yet, in its sheet', async () => {
      const fresh = ticket({
        sugerencia: {
          cuenta: '',
          caja: 'Caja Fuerte - E',
          etiquetas: [],
          veces: 0,
          solo: 0,
        },
      })
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('por_explicar.estado'))
          return estado({ waiting: [fresh] })
        if (method.endsWith('tickets.registrar'))
          return {
            tickets: [
              {
                ticket: fresh.name,
                ok: true,
                poliza: 'JV-1',
                tienda: 'OXXO',
                cuenta: 'Cafe - E',
              },
            ],
            ofrecer_solo: [],
            estado: estado(),
          }
        throw new Error(method)
      })
      await mount()
      expect(host.querySelector('[data-ticket-registrar]')).toBeNull() // no one-tap answer yet
      host.querySelector(`[data-ticket-abrir="${fresh.name}"]`).click()
      await flush()
      const sheet = host.querySelector('[data-ticket-sheet]')
      expect(sheet).not.toBeNull()
      expect(sheet.textContent).toContain('CAFE AMERICANO')
      const save = host.querySelector('[data-ticket-guardar]')
      expect(save.disabled).toBe(true) // the account first
      sheet.querySelector('[data-ticket-cuenta="Cafe - E"]').click()
      await flush()
      expect(sheet.querySelector('[data-ticket-efecto]').textContent).toContain(
        'Salen $42.00 de Caja fuerte a Café y comida.',
      )
      host.querySelector('[data-ticket-guardar]').click()
      await flush()
      expect(state.call).toHaveBeenCalledWith(
        'doco.workspaces.tickets.registrar',
        {
          company: 'Mi Empresa',
          tickets: JSON.stringify([
            {
              ticket: fresh.name,
              cuenta: 'Cafe - E',
              caja: 'Caja Fuerte - E',
              etiquetas: [],
              nota: '',
            },
          ]),
          pagina: 0,
        },
      )
      const done = host.querySelector('[data-por-explicar-hecho]').textContent
      expect(done).toContain('Registrado: OXXO $42.00')
      expect(done).toContain('Café y comida · de Caja fuerte')
    })

    it('invites to read tickets from mail when no mailbox does, and keeps «Todo explicado» for when nothing waits', async () => {
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('por_explicar.estado'))
          return estado({ buzones: 0 })
        if (method.endsWith('tickets.ajustes'))
          return {
            company: 'Mi Empresa',
            can_edit: true,
            buzones: [],
            caja: 'Caja Fuerte - E',
            solo_conocidas: 0,
            avisar: 0,
            tiendas: [],
            como_activar: [
              {
                tienda: 'OXXO',
                pasos: 'Pide «quiero ticket digital».',
                url: 'https://example.org/oxxo',
              },
            ],
          }
        throw new Error(method)
      })
      await mount()
      expect(
        host.querySelector('[data-tickets-invitacion]').textContent,
      ).toContain('¿Te dan ticket por correo?')
      expect(host.querySelector('[data-empty]')).not.toBeNull()
      button('Leer tickets de mi correo').click()
      await flush()
      const sheet = host.querySelector('[data-tickets-ajustes]')
      expect(sheet.textContent).toContain(
        'Muelle todavía no lee ningún buzón tuyo.',
      )
      expect(sheet.textContent).toContain('Pide «quiero ticket digital».')
    })

    it('a store’s switch flips at the tap with one call; a refusal flips it back with the reason under the store', async () => {
      const setup = (solo) => ({
        company: 'Mi Empresa',
        can_edit: true,
        buzones: [],
        caja: 'Caja Fuerte - E',
        solo_conocidas: 0,
        avisar: 0,
        proponer: 0,
        tiendas: [
          {
            name: 'R-1',
            tienda: 'OXXO',
            cuenta: 'Café y comida - E',
            caja: 'Caja Fuerte - E',
            solo,
          },
        ],
        como_activar: [],
      })
      let rule
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('por_explicar.estado'))
          return estado({ buzones: 0 })
        if (method.endsWith('tickets.ajustes')) return setup(0)
        if (method.endsWith('tickets.regla'))
          return new Promise((resolve, reject) => (rule = { resolve, reject }))
        throw new Error(method)
      })
      await mount()
      button('Leer tickets de mi correo').click()
      await flush()
      const store = () => host.querySelector('[data-tickets-tienda="OXXO"]')
      const calls = (name) =>
        state.call.mock.calls.filter(([m]) => m.endsWith(name))
      const settingsReads = calls('tickets.ajustes').length
      store().click()
      await nextTick()
      expect(store().getAttribute('aria-checked')).toBe('true')
      expect(store().disabled).toBe(false)
      await flush()
      expect(calls('tickets.regla')[0][1]).toEqual({
        company: 'Mi Empresa',
        tienda: 'OXXO',
        solo: 1,
        pagina: 0,
        con_ajustes: 1,
      })
      rule.resolve({ tienda: {}, ajustes: setup(1) })
      await flush()
      // the rule answers the sheet: no second read of the settings
      expect(calls('tickets.ajustes')).toHaveLength(settingsReads)
      expect(store().getAttribute('aria-checked')).toBe('true')
      // turned off again, and the books refuse
      store().click()
      await nextTick()
      expect(store().getAttribute('aria-checked')).toBe('false')
      await flush()
      rule.reject(
        Object.assign(new Error('x'), {
          exc_type: 'ValidationError',
          messages: ['Esa tienda ya no está en tus libros.'],
        }),
      )
      await flush()
      expect(store().getAttribute('aria-checked')).toBe('true')
      expect(
        host.querySelector('[data-tickets-tienda-problema="OXXO"]').textContent,
      ).toContain('Esa tienda ya no está en tus libros.')
    })

    it('a store’s first tap refused and its second kept: the switch shows the second, with no reason under it', async () => {
      const setup = (solo) => ({
        company: 'Mi Empresa',
        can_edit: true,
        buzones: [],
        caja: 'Caja Fuerte - E',
        solo_conocidas: 0,
        avisar: 0,
        proponer: 0,
        tiendas: [
          {
            name: 'R-1',
            tienda: 'OXXO',
            cuenta: 'Café y comida - E',
            caja: 'Caja Fuerte - E',
            solo,
          },
        ],
        como_activar: [],
      })
      const rules = []
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('por_explicar.estado'))
          return estado({ buzones: 0 })
        if (method.endsWith('tickets.ajustes')) return setup(0)
        if (method.endsWith('tickets.regla'))
          return new Promise((resolve, reject) =>
            rules.push({ resolve, reject }),
          )
        throw new Error(method)
      })
      await mount()
      button('Leer tickets de mi correo').click()
      await flush()
      const store = () => host.querySelector('[data-tickets-tienda="OXXO"]')
      store().click()
      await nextTick()
      store().click()
      await flush()
      expect(store().getAttribute('aria-checked')).toBe('false')
      rules[0].reject(
        Object.assign(new Error('x'), {
          exc_type: 'ValidationError',
          messages: ['Esa tienda ya no está en tus libros.'],
        }),
      )
      await flush()
      rules[1].resolve({ tienda: {}, ajustes: setup(0) })
      await flush()
      expect(store().getAttribute('aria-checked')).toBe('false')
      expect(
        host.querySelector('[data-tickets-tienda-problema="OXXO"]'),
      ).toBeNull()
    })

    it('keeps the invoicing data the owner confirms in the tickets settings', async () => {
      const setup = (factura) => ({
        company: 'Mi Empresa',
        can_edit: true,
        buzones: [],
        caja: 'Caja Fuerte - E',
        solo_conocidas: 0,
        avisar: 0,
        proponer: 1,
        tiendas: [],
        como_activar: [],
        factura,
      })
      const known = {
        rfc: 'XAXX010101AB1',
        nombre: 'GRUPO PRUEBA',
        cp: '82400',
        regimen: '626',
        uso: 'G03',
        confirmado: false,
      }
      state.call.mockImplementation(async (method, args) => {
        if (method.endsWith('por_explicar.estado'))
          return estado({ buzones: 0 })
        if (method.endsWith('tickets.ajustes')) return setup(known)
        if (method.endsWith('tickets.ajustes_guardar'))
          return setup({ ...JSON.parse(args.factura), confirmado: true })
        throw new Error(method)
      })
      await mount()
      button('Leer tickets de mi correo').click()
      await flush()
      const section = host.querySelector('[data-tickets-factura]')
      const nombre = section.querySelector(
        '[data-tickets-factura-campo="nombre"]',
      )
      expect(nombre.value).toBe('GRUPO PRUEBA')
      nombre.value = 'Ana Prueba López'
      nombre.dispatchEvent(new Event('input'))
      await flush()
      section.querySelector('[data-tickets-factura-guardar]').click()
      await flush()
      expect(state.call).toHaveBeenCalledWith(
        'doco.workspaces.tickets.ajustes_guardar',
        {
          company: 'Mi Empresa',
          factura: JSON.stringify({
            ...known,
            nombre: 'Ana Prueba López',
            confirmado: undefined,
          }).replace(',"confirmado":undefined', ''),
        },
      )
      expect(
        host.querySelector('[data-tickets-factura-listo]').textContent,
      ).toContain('así se pedirán tus facturas')
    })

    it('shows on a card movement what its ticket bought', async () => {
      const group = {
        id: 'Amex|Withdrawal|OXXO',
        bank_account: 'Amex',
        bank_label: 'Amex Platinum',
        direction: 'Withdrawal',
        label: 'OXXO',
        example: 'OXXO CENTRO',
        count: 1,
        total: 148,
        first: '2026-11-21',
        last: '2026-11-21',
        guess: null,
        tags: [],
        rows: [
          {
            name: 'BT5',
            date: '2026-11-21',
            description: 'OXXO CENTRO',
            amount: 148,
            twin: null,
          },
        ],
      }
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('por_explicar.estado'))
          return estado({
            groups: [group],
            porMovimiento: {
              BT5: ticket({
                total: 148,
                forma_pago: 'Card',
                estado: 'With the bank',
                movimiento: 'BT5',
              }),
            },
          })
        throw new Error(method)
      })
      await mount()
      const line = host.querySelector('[data-por-explicar-grupo-tickets]')
      expect(line.textContent).toContain(
        'OXXO $148.00: CAFE AMERICANO, GALLETAS',
      )
      // its ticket's store already has an answer: the charge comes with it, one tap
      const card = host.querySelector('[data-por-explicar-grupo="OXXO"]')
      expect(card.textContent).toContain('Parece:')
      expect(card.textContent).toContain('Café y comida')
      expect(card.textContent).toContain(
        'Su ticket es de OXXO, que registras en Café y comida.',
      )
    })

    it('fills «Gasté en efectivo» from «Lo de siempre» in one tap', async () => {
      state.call.mockImplementation(async (method, args) => {
        if (method.endsWith('por_explicar.estado'))
          return estado({
            siempre: [
              {
                tienda: 'OXXO',
                total: 42,
                cuenta: 'Cafe - E',
                caja: 'Caja Fuerte - E',
                etiquetas: [],
                veces: 4,
                nota: 'OXXO: CAFE',
              },
            ],
          })
        if (method.endsWith('por_explicar.gaste'))
          return { journal: 'JV-3', amount: 42, estado: estado() }
        throw new Error(method + JSON.stringify(args))
      })
      await mount()
      button('Gasté en efectivo').click()
      await flush()
      const chip = host.querySelector('[data-gasto-siempre]')
      expect(chip.textContent).toContain('OXXO $42.00')
      chip.click()
      await flush()
      host.querySelector('[data-gasto-guardar]').click()
      await flush()
      expect(state.call).toHaveBeenCalledWith(
        'doco.workspaces.por_explicar.gaste',
        expect.objectContaining({
          monto: 42,
          cuenta: 'Cafe - E',
          caja: 'Caja Fuerte - E',
          nota: 'OXXO: CAFE',
        }),
      )
    })
  })
})

describe('turno', async () => {
  beforeAll(() => useStubs('turno'))

  const turno = await import('@/documentos/turno')

  const { default: profile, cashierName } = await import(
    '@/documentos/profiles/pos_shift'
  )

  const { hasCuratedProfile, loadProfile } = await import(
    '@/documentos/profiles'
  )

  const now = new Date(2026, 10, 23, 20, 0)

  // shift_view.shift for a closed turn, as the owner reads it.
  function closedTurn(over = {}) {
    return {
      shift: {
        name: 'POSA-OS-707',
        status: 'Closed',
        cashier: 'jenni@x',
        caja: 'Doco Ventas',
        pos_profile: 'Doco Ventas',
        store: null,
        currency: 'MXN',
        opened: '2026-11-23 09:05:58.128709',
        closed: '2026-11-23 19:49:00',
        closing: 'POSA-CS-707',
      },
      cash_mode: 'Efectivo',
      amounts: true,
      blind: false,
      opening: [{ mode_of_payment: 'Efectivo', amount: 500 }],
      sales: {
        rows: [
          {
            doctype: 'Sales Invoice',
            name: 'SINV-3',
            customer: 'Público en General',
            amount: -50,
            currency: 'MXN',
            at: '2026-11-23 12:00:00',
            is_return: true,
            status: 'Return',
          },
          {
            doctype: 'Sales Invoice',
            name: 'SINV-2',
            customer: 'Ana López',
            amount: 300,
            currency: 'MXN',
            at: '2026-11-23 11:00:00',
            is_return: false,
            status: 'Paid',
          },
        ],
        count: 1,
        returns: 1,
        drafts: 1,
        total: 250,
        returns_total: 50,
        has_more: false,
      },
      payments: [
        {
          mode_of_payment: 'Efectivo',
          opening: 500,
          counted: 900,
          expected: 910,
          difference: -10,
        },
        {
          mode_of_payment: 'Tarjeta',
          opening: 0,
          counted: 200,
          expected: 200,
          difference: 0,
        },
      ],
      cobros: [],
      movements: [
        {
          name: 'CM-1',
          type: 'Expense',
          kind: null,
          amount: 40,
          reason: 'Garrafón de agua',
          employee: null,
          user: 'jenni@x',
          at: '2026-11-23 13:15:00',
        },
      ],
      drawer_opens: {
        count: 1,
        rows: [
          {
            name: 'AC-1',
            occurred_at: '2026-11-23 11:30:00',
            user_name: 'Jenni',
            reason_code: 'Dar cambio',
            reason_note: '',
          },
        ],
      },
      transfers: [],
      bags: [
        {
          name: 'BAG-1',
          seal: 'T-0042',
          purpose: 'Takings',
          state: 'Unverified',
          direction: 'out',
          amount: 410,
          currency: 'MXN',
          user: 'jenni@x',
        },
      ],
      counts: [
        {
          name: 'CC-1',
          scope: 'Drawer',
          state: 'Exception',
          amount: 900,
          expected_amount: 910,
          difference: -10,
          counted_by: 'jenni@x',
          at: '2026-11-23 19:48:00',
        },
      ],
      handovers: null,
      people: { 'jenni@x': 'Jennifer Corona' },
      ...over,
    }
  }

  describe('a register turn on its document page', () => {
    it('reads posawesome’s whole-turn read for either half', () => {
      turno.readShift('POS Closing Shift', 'POSA-CS-707')
      expect(calls.at(-1)).toEqual({
        method: 'posawesome.posawesome.api.shift_view.shift',
        args: { doctype: 'POS Closing Shift', name: 'POSA-CS-707' },
      })
    })

    it('says where and when the turn ran', () => {
      expect(turno.turnLine(closedTurn(), { now })).toBe(
        'Doco Ventas · hoy, 09:05–19:49',
      )
      const open = closedTurn()
      open.shift = {
        ...open.shift,
        closed: null,
        closing: null,
        status: 'Open',
      }
      expect(turno.turnLine(open, { now })).toBe(
        'Doco Ventas · abierto desde hoy 09:05',
      )
    })

    it('tiles: what it sold, the cash counted against expected, the difference', () => {
      const tiles = turno.tiles(closedTurn())
      expect(tiles.map((t) => [t.key, t.label, t.value])).toEqual([
        ['ventas', 'Ventas', '$250.00'],
        ['efectivo', 'Efectivo contado', '$900.00'],
        ['diferencia', 'Diferencia', '−$10.00'],
      ])
      expect(tiles[0].hint).toBe('1 ticket · 1 devolución · 1 en espera')
      expect(tiles[1].hint).toBe('Esperado $910.00')
      expect(tiles[2].tone).toBe('danger')
    })

    it('an open turn shows the cash in the drawer now; a balanced one says so', () => {
      const open = closedTurn({
        payments: [
          {
            mode_of_payment: 'Efectivo',
            opening: 500,
            counted: null,
            expected: 760,
            difference: null,
          },
        ],
      })
      open.shift = {
        ...open.shift,
        closing: null,
        closed: null,
        status: 'Open',
      }
      expect(turno.tiles(open).map((t) => [t.label, t.value, t.hint])).toEqual([
        ['Ventas', '$250.00', '1 ticket · 1 devolución · 1 en espera'],
        ['Efectivo en caja', '$760.00', 'Fondo $500.00'],
      ])
      const even = closedTurn({
        payments: [
          {
            mode_of_payment: 'Efectivo',
            opening: 500,
            counted: 910,
            expected: 910,
            difference: 0,
          },
        ],
      })
      const tile = turno.tiles(even).find((t) => t.key === 'diferencia')
      expect([tile.value, tile.tone]).toEqual(['Cuadró', 'success'])
    })

    it('a reader without the amounts gets counts, never a believable zero', () => {
      const hidden = closedTurn({
        amounts: false,
        payments: null,
        sales: { ...closedTurn().sales, total: null, returns_total: null },
      })
      hidden.sales.rows = hidden.sales.rows.map((r) => ({ ...r, amount: null }))
      expect(turno.tiles(hidden).map((t) => [t.label, t.value])).toEqual([
        ['Tickets', '1'],
      ])
      const rows = turno.views(hidden).ventas
      expect(rows.every((r) => !r.meta)).toBe(true)
    })

    it('every view is a list of rows that open what they name', () => {
      const v = turno.views(closedTurn())
      expect(v.ventas.map((r) => [r.title, r.meta])).toEqual([
        ['1 ticket en espera', undefined],
        ['Público en General', '−$50.00'],
        ['Ana López', '$300.00'],
      ])
      expect(v.ventas[1].subtitle).toBe('Devolución · 12:00 · SINV-3')
      expect(v.ventas[2].to).toBeTruthy()
      expect(v.pagos.map((r) => [r.title, r.subtitle, r.meta])).toEqual([
        [
          'Efectivo',
          'Fondo $500.00 · Esperado $910.00 · Contado $900.00',
          '−$10.00',
        ],
        ['Tarjeta', 'Esperado $200.00 · Contado $200.00', 'Cuadró'],
      ])
      expect(v.movimientos[0]).toMatchObject({
        title: 'Gasto',
        subtitle: '«Garrafón de agua» · Jennifer Corona · 13:15',
        meta: '−$40.00',
      })
      expect(v.bolsas[0]).toMatchObject({
        title: 'Bolsa T-0042',
        subtitle: 'Recaudación · Sellada, falta verificar · Jennifer Corona',
        meta: '$410.00',
        to: { name: 'EfectivoBolsa', params: { name: 'BAG-1' } },
      })
      expect(v.conteos[0]).toMatchObject({
        title: 'Corte de caja',
        meta: '−$10.00',
        subtitleTone: 'danger',
      })
      expect(v.cajon[0]).toMatchObject({ title: 'Dar cambio', meta: '11:30' })
    })

    it('chips name only the views that hold something, with their counts', () => {
      const data = closedTurn()
      const chips = turno.viewChips(turno.views(data), data)
      expect(chips.map((c) => [c.value, c.count])).toEqual([
        ['ventas', 2],
        ['pagos', 2],
        ['movimientos', 1],
        ['bolsas', 1],
        ['conteos', 1],
        ['cajon', 1],
      ])
    })

    it('a blind count keeps the expected side out of every row', () => {
      const blind = closedTurn({
        blind: true,
        payments: [
          {
            mode_of_payment: 'Efectivo',
            opening: 500,
            counted: 900,
            expected: null,
            difference: null,
          },
        ],
        movements: [{ ...closedTurn().movements[0], amount: null }],
        counts: [
          {
            name: 'CC-1',
            scope: 'Drawer',
            state: 'Closed',
            amount: 900,
            counted_by: 'jenni@x',
          },
        ],
      })
      const v = turno.views(blind)
      expect(v.pagos[0].subtitle).toBe('Fondo $500.00 · Contado $900.00')
      expect(v.pagos[0].meta).toBe('$900.00')
      expect(v.movimientos[0].meta).toBe('')
      expect(v.conteos[0].subtitle).not.toContain('esperado')
      expect(turno.tiles(blind).map((t) => t.key)).toEqual([
        'ventas',
        'efectivo',
      ])
    })

    it('links the other half and the turns on either side of a handover', () => {
      const data = closedTurn({
        handovers: {
          from: { shift: 'POSA-OS-706', cashier: 'tere@x', state: 'Completed' },
          to: null,
        },
        people: { 'jenni@x': 'Jennifer Corona', 'tere@x': 'Teresa' },
      })
      const fromOpening = turno.links(data, turno.OPENING)
      expect(fromOpening.map((l) => [l.title, l.to.path])).toEqual([
        ['Corte de caja', '/documentos/tipo/POS%20Closing%20Shift/POSA-CS-707'],
        [
          'Recibió el turno de Teresa',
          '/documentos/tipo/POS%20Opening%20Shift/POSA-OS-706',
        ],
      ])
      expect(turno.links(data, turno.CLOSING)[0].to.path).toBe(
        '/documentos/tipo/POS%20Opening%20Shift/POSA-OS-707',
      )
    })
  })

  describe('the shift profile', () => {
    const record = (doctype, docstatus, status) => ({
      doctype,
      name: 'POSA-OS-707',
      label: doctype,
      submittable: true,
      header: { docstatus, status, title: '', number: 'POSA-OS-707' },
      fields: [
        {
          fieldname: 'user',
          fieldtype: 'Link',
          value: 'jeydici01@x',
          title: 'Jennifer Corona',
        },
      ],
    })

    it('names the cashier in the bar, the kind and its state', () => {
      const view = profile.header(record('POS Opening Shift', 1, 'Open'))
      expect([view.title, view.kind, view.statusLabel, view.tone]).toEqual([
        'Jennifer Corona',
        'Turno de caja',
        'Abierto',
        'info',
      ])
      const corte = profile.header(record('POS Closing Shift', 1, null))
      expect([corte.kind, corte.statusLabel, corte.amount]).toEqual([
        'Corte de caja',
        'Cerrado',
        '',
      ])
      expect(cashierName({ fields: [], doc: { user: 'karla@x' } })).toBe(
        'karla',
      )
    })

    it('the turn is the page: no step, its panel under the bar, no Datos', async () => {
      expect(profile.nextStep()).toBeNull()
      expect(profile.sections).toEqual(['conexiones', 'actividad', 'archivos'])
      expect(profile.panels.map((p) => [p.key, p.at])).toEqual([
        ['turno', 'hero'],
      ])
      const merged = await loadProfile({ doctype: 'POS Closing Shift' })
      expect(merged.panels[0].key).toBe('turno')
      // Their lists stay on the generic floor.
      expect(hasCuratedProfile('POS Opening Shift')).toBe(false)
      expect(hasCuratedProfile('POS Invoice')).toBe(true)
    })
  })
})

// Más › Tiendas (doco erp_experience/tiendas.py, S50): each store's registers,
// safes and managers with what they move through the assistant, and the
// switch that lets the managers run their store there. A tap saves at once
// and a refusal puts the screen back.
describe('tiendas', () => {
  beforeAll(() => useStubs('tiendas'))

  const PAGE = {
    ajustes: { encargados_asistente: 0, gastos_compartidos: 'aparte' },
    separar: true,
    tiendas: [
      {
        key: 'TIENDA1',
        label: 'Centro',
        company: 'Grupo Ejemplo',
        currency: 'USD',
        ventas_mes: 12000,
        utilidad_mes: 2500,
        comparte_centro: true,
        registros: ['Caja Centro'],
        almacenes: ['Centro - GE'],
        cajas_fuertes: [{ name: 'CASH-SAFE-1', title: 'Caja fuerte Centro' }],
        encargados: [
          {
            user: 'ana@example.com',
            name: 'Ana López',
            employee: 'HR-EMP-1',
            tope_tarjeta: 1000,
            tope_dia: null,
          },
          {
            user: 'luis@example.com',
            name: 'Luis Ruiz',
            employee: null,
            tope_tarjeta: 0,
            tope_dia: 0,
          },
        ],
      },
    ],
  }

  let app

  let host

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount(page = PAGE) {
    state2.call.mockResolvedValueOnce(JSON.parse(JSON.stringify(page)))
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(Tiendas) })
    app.config.globalProperties.__ = globalThis.__
    app.component('RouterLink', {
      props: ['to'],
      setup:
        (p, { slots, attrs }) =>
        () =>
          h('a', { href: p.to, ...attrs }, slots.default?.()),
    })
    app.mount(host)
    await flush()
  }

  const $ = (sel) => host.querySelector(sel)

  afterEach(() => {
    app?.unmount()
    host?.parentNode?.removeChild(host)
    state2.call.mockReset()
    state2.error.mockReset()
  })

  describe('Tiendas', () => {
    it('shows each store with its registers, safes and managers', async () => {
      await mount()
      expect(state2.call).toHaveBeenCalledWith(
        'doco.erp_experience.tiendas.pagina',
      )
      const store = $('[data-tienda="TIENDA1"]')
      expect(store.textContent).toContain('Centro')
      expect(store.textContent).toContain('Caja Centro')
      expect(store.textContent).toContain('Caja fuerte Centro')
      const ana = $('[data-tienda-encargado="ana@example.com"]')
      expect(ana.getAttribute('href')).toBe('/equipo/persona/HR-EMP-1')
      expect(ana.textContent).toContain('no limit')
      expect(ana.textContent).toMatch(/1,000/)
      const luis = $('[data-tienda-encargado="luis@example.com"]')
      expect(luis.tagName).toBe('DIV')
      expect(luis.textContent).toContain('Moves no money through the assistant')
      expect(store.textContent).not.toContain('Grupo Ejemplo')
    })

    it('the switch saves at once and a refusal puts it back', async () => {
      await mount()
      const sw = () => $('[data-tiendas-encargados] [role="switch"]')
      expect(sw().getAttribute('aria-checked')).toBe('false')
      state2.call.mockResolvedValueOnce({
        ...PAGE,
        ajustes: { encargados_asistente: 1 },
      })
      sw().click()
      await flush()
      expect(state2.call).toHaveBeenLastCalledWith(
        'doco.erp_experience.tiendas.guardar',
        { cambios: { encargados_asistente: 1 } },
      )
      expect(sw().getAttribute('aria-checked')).toBe('true')
      state2.call.mockRejectedValueOnce(new Error('no'))
      sw().click()
      await flush()
      expect(state2.error).toHaveBeenCalled()
      expect(sw().getAttribute('aria-checked')).toBe('true')
    })

    it('the businesses switch says what the other businesses see', async () => {
      await mount()
      const sw = () => $('[data-tiendas-negocios] [role="switch"]')
      const line = () => $('[data-tiendas-negocios-estado]').textContent
      expect(sw().getAttribute('aria-checked')).toBe('false')
      expect(line()).toContain('do not see this one')
      state2.call.mockResolvedValueOnce({
        ...PAGE,
        ajustes: { ...PAGE.ajustes, mostrar_en_mis_negocios: 1 },
      })
      sw().click()
      await flush()
      expect(state2.call).toHaveBeenLastCalledWith(
        'doco.erp_experience.tiendas.guardar',
        { cambios: { mostrar_en_mis_negocios: 1 } },
      )
      expect(sw().getAttribute('aria-checked')).toBe('true')
      expect(line()).toContain('sales, profit, cash and stock')
    })

    it('says the month per store and separates the profit', async () => {
      await mount()
      const month = $('[data-tienda="TIENDA1"] [data-tienda-mes]').textContent
      expect(month).toMatch(/12,000/)
      expect(month).toMatch(/2,500/)
      expect(month).toContain('together with another store')
      state2.call.mockResolvedValueOnce({ ...PAGE, separar: false })
      $('[data-tiendas-separar] button').click()
      await flush()
      expect(state2.call).toHaveBeenLastCalledWith(
        'doco.erp_experience.tiendas.separar_utilidad',
      )
      expect($('[data-tiendas-separar]')).toBeNull()
    })

    it('picks how the shared expenses read', async () => {
      await mount()
      state2.call.mockResolvedValueOnce({
        ...PAGE,
        ajustes: { ...PAGE.ajustes, gastos_compartidos: 'por_ventas' },
      })
      $('[data-testid="tiendas-gastos-por_ventas"]').click()
      await flush()
      expect(state2.call).toHaveBeenLastCalledWith(
        'doco.erp_experience.tiendas.guardar',
        { cambios: { gastos_compartidos: 'por_ventas' } },
      )
      expect(
        $('[data-testid="tiendas-gastos-por_ventas"]').getAttribute(
          'aria-pressed',
        ),
      ).toBe('true')
    })

    it('opens another store after showing what it makes', async () => {
      await mount()
      $('[data-tiendas-abrir]').click()
      await flush()
      const name = $('[data-tiendas-abrir-nombre]')
      name.value = 'Mazatlán'
      name.dispatchEvent(new Event('input'))
      await flush()
      state2.call.mockResolvedValueOnce({
        ok: true,
        plan: { notes: [] },
        summary: { Como: 'Centro', Caja: 'Mazatlán' },
      })
      $('[data-tiendas-abrir-boton]').click()
      await flush()
      expect(state2.call).toHaveBeenLastCalledWith(
        'doco.erp_experience.abrir_tienda.preparar',
        { nombre: 'Mazatlán', como: 'Centro', encargado: null },
      )
      expect($('[data-tiendas-abrir-resumen]').textContent).toContain(
        'Mazatlán',
      )
      state2.call.mockResolvedValueOnce(PAGE)
      $('[data-tiendas-abrir-boton]').click()
      await flush()
      expect(state2.call).toHaveBeenLastCalledWith(
        'doco.erp_experience.abrir_tienda.abrir',
        { nombre: 'Mazatlán', como: 'Centro', encargado: null },
      )
      expect($('[data-sheet]')).toBeNull()
    })

    it('asks whether whoever runs the new store enters it in Mercado, on, and sends the answer', async () => {
      const review = {
        ok: true,
        plan: {
          notes: [],
          entra: {
            user: 'ana@example.com',
            nombre: 'Ana López',
            level: 'Shop Manager',
            si: true,
          },
        },
        summary: {},
      }
      for (const leaves of [false, true]) {
        await mount()
        $('[data-tiendas-abrir]').click()
        await flush()
        const name = $('[data-tiendas-abrir-nombre]')
        name.value = 'Norte'
        name.dispatchEvent(new Event('input'))
        await flush()
        expect($('[data-tiendas-abrir-entra]')).toBeNull()
        state2.call.mockResolvedValueOnce(review)
        $('[data-tiendas-abrir-boton]').click()
        await flush()
        const row = $('[data-tiendas-abrir-entra]')
        expect(row.textContent).toContain('Ana López')
        expect(row.textContent).toContain('Runs the shop')
        expect(row.textContent).not.toContain('ana@example.com')
        const sw = row.querySelector('[role="switch"]')
        expect(sw.getAttribute('aria-checked')).toBe('true')
        if (leaves) {
          sw.click()
          await flush()
        }
        state2.call.mockResolvedValueOnce(PAGE)
        $('[data-tiendas-abrir-boton]').click()
        await flush()
        expect(state2.call).toHaveBeenLastCalledWith(
          'doco.erp_experience.abrir_tienda.abrir',
          {
            nombre: 'Norte',
            como: 'Centro',
            encargado: null,
            entra: leaves ? 0 : 1,
          },
        )
        app.unmount()
        host.remove()
      }
    })

    it('says why a store cannot be opened', async () => {
      await mount()
      $('[data-tiendas-abrir]').click()
      await flush()
      const name = $('[data-tiendas-abrir-nombre]')
      name.value = 'Centro'
      name.dispatchEvent(new Event('input'))
      await flush()
      state2.call.mockResolvedValueOnce({
        ok: false,
        message: 'ya hay una tienda que se llama «Centro»',
      })
      $('[data-tiendas-abrir-boton]').click()
      await flush()
      expect($('[data-tiendas-abrir-error]').textContent).toContain('ya hay')
    })

    it('says when there is no store', async () => {
      await mount({ ...PAGE, tiendas: [] })
      expect($('[data-empty]').textContent).toBe('No stores yet')
    })

    describe('the first one', () => {
      const PRIMERA = {
        nombre: 'Abarrotes Ejemplo',
        almacen: 'Principal - AE',
        lugares: [
          {
            almacen: 'Principal - AE',
            nombre: 'Principal',
            tienda: 'Principal',
            compania: 'Abarrotes Ejemplo',
            cajas: ['Caja 1'],
          },
        ],
        juntas: true,
        equipo: 'Ana López, Luis Ruiz',
        precios: true,
      }
      const NEW = { ...PAGE, tiendas: [], primera: PRIMERA }
      const OPEN = 'doco.erp_experience.abrir_tienda.abrir'
      const click = async (sel) => {
        $(sel).click()
        await flush()
      }
      const type = async (sel, value) => {
        $(sel).value = value
        $(sel).dispatchEvent(new Event('input'))
        await flush()
      }
      afterEach(() => {
        state.query = {}
        state.replace.mockReset()
        state.push.mockReset()
      })

      it('opens filled with what the business has, and one tap creates it', async () => {
        await mount(NEW)
        expect($('[data-empty]').textContent).toContain('first store')
        expect($('[data-tiendas-abrir]').textContent).toBe('Create store')
        await click('[data-tiendas-abrir]')
        expect($('[data-tiendas-abrir-nombre]').value).toBe('Abarrotes Ejemplo')
        expect($('[data-tiendas-abrir-almacen]').value).toBe('Principal - AE')
        expect($('[data-tiendas-abrir-compania]')).toBeNull()
        const facts = $('[data-tiendas-abrir-primera]').textContent
        for (const said of ['Caja 1', 'Ana López, Luis Ruiz', 'missing price'])
          expect(facts).toContain(said)
        expect(state2.call).toHaveBeenCalledTimes(1)
        state2.call.mockResolvedValueOnce({
          ...PAGE,
          abierta: { notas: ['Ana todavía no es Encargado.'] },
        })
        await click('[data-tiendas-abrir-boton]')
        expect(state2.call).toHaveBeenLastCalledWith(OPEN, {
          nombre: 'Abarrotes Ejemplo',
          encargado: null,
          almacen: 'Principal - AE',
          primera: 1,
        })
        expect($('[data-sheet]')).toBeNull()
        expect(toast.success.mock.lastCall[0]).toMatch(
          /Abarrotes Ejemplo is open\..*Ana todavía no es Encargado\./,
        )
        expect($('[data-tiendas-abrir]').textContent).toBe('Open another store')
      })

      it('a door with ?crear=1 opens the sheet and says the way back', async () => {
        state.query = {
          crear: '1',
          return_to: '/crm/resultados/documentos?tipo=ventas',
          return_label: 'Resultados',
        }
        let arrived
        state.replace.mockReturnValue(new Promise((done) => (arrived = done)))
        await mount(NEW)
        // A navigation closes open sheets, so this one waits for the address.
        expect($('[data-sheet]')).toBeNull()
        arrived()
        await flush()
        expect($('[data-tiendas-abrir-primera]')).not.toBeNull()
        const query = state.replace.mock.calls[0][0].query
        expect(query).not.toHaveProperty('crear')
        expect(query).toHaveProperty('return_to')
        expect($('[data-tiendas-volver]').textContent).toContain('Resultados')
        await click('[data-tiendas-volver]')
        expect(state.push).toHaveBeenCalledWith(
          '/resultados/documentos?tipo=ventas',
        )
      })

      it('the page stays when ?crear=1 leaves its address', () => {
        const here = dirname(fileURLToPath(import.meta.url))
        const router = readFileSync(
          resolve(here, '../../src/router.js'),
          'utf8',
        )
        const start = router.indexOf("path: '/tiendas',")
        const block = router.slice(start, router.indexOf('\n  },', start))
        const at = (query) => ({
          path: '/tiendas',
          fullPath: `/tiendas${query}`,
          meta: { stableKey: /stableKey: true/.test(block) },
        })
        expect(routeKey(at('?crear=1'))).toBe(routeKey(at('')))
      })

      it('another company brings its warehouses; a warehouse without a register gets a new one', async () => {
        const place = (almacen, compania, cajas = []) => ({
          almacen,
          nombre: almacen,
          tienda: almacen,
          compania,
          cajas,
        })
        await mount({
          ...NEW,
          primera: {
            ...PRIMERA,
            almacen: 'A1',
            juntas: false,
            precios: false,
            equipo: '',
            lugares: [
              place('A1', 'Uno'),
              place('A2', 'Uno'),
              place('B1', 'Dos'),
            ],
          },
        })
        await click('[data-tiendas-abrir]')
        expect($('[data-tiendas-abrir-primera]').textContent).toContain(
          'Abarrotes Ejemplo (new)',
        )
        await type('[data-tiendas-abrir-compania]', 'Dos')
        expect($('[data-tiendas-abrir-almacen]').value).toBe('B1')
        await type('[data-tiendas-abrir-nombre]', 'Centro')
        await type('[data-tiendas-abrir-almacen]', 'B1')
        expect($('[data-tiendas-abrir-nombre]').value).toBe('Centro')
      })

      it('a business that already works stores can still open a new one like them', async () => {
        await mount({ ...PAGE, primera: PRIMERA })
        expect($('[data-tienda="TIENDA1"]')).not.toBeNull()
        await click('[data-tiendas-abrir]')
        expect($('[data-tiendas-abrir-primera]')).not.toBeNull()
        await click('[data-testid="tiendas-abrir-cual-otra"]')
        expect($('[data-tiendas-abrir-primera]')).toBeNull()
        await type('[data-tiendas-abrir-nombre]', 'Norte')
        state2.call.mockResolvedValueOnce({
          ok: true,
          plan: { notes: [] },
          summary: {},
        })
        await click('[data-tiendas-abrir-boton]')
        expect(state2.call).toHaveBeenLastCalledWith(
          'doco.erp_experience.abrir_tienda.preparar',
          { nombre: 'Norte', como: 'Centro', encargado: null },
        )
      })

      it('says in the sheet why it was not created, and keeps what was written', async () => {
        await mount(NEW)
        await click('[data-tiendas-abrir]')
        await type('[data-tiendas-abrir-nombre]', 'Centro')
        state2.call.mockRejectedValueOnce(new Error('no'))
        await click('[data-tiendas-abrir-boton]')
        expect($('[data-tiendas-abrir-error]').textContent).toBeTruthy()
        expect($('[data-tiendas-abrir-nombre]').value).toBe('Centro')
      })
    })

    it('whoever may not open it reads whom to ask, with nothing to press', async () => {
      const refused = Object.assign(new Error('403'), {
        exc_type: 'PermissionError',
        messages: ['Only the owner sees and changes the stores. Ask Olga Paz.'],
      })
      state2.call.mockReset()
      state2.call.mockRejectedValueOnce(refused)
      await mount()
      expect($('[data-empty]').textContent).toContain('Ask Olga Paz.')
      expect($('[data-empty]').dataset.action).toBeUndefined()
      expect($('[data-tiendas-abrir]')).toBeNull()
    })
  })
})

describe('tarjetasCliente', () => {
  beforeAll(() => useStubs('tarjetasCliente'))

  /** «Tarjetas de cliente» in Fidelidad: what a manager sees of the register's customer cards, a new print batch, and the sheet and file of a batch. */

  const API = 'doco.fidelidad.api'

  const PRINTING = 'posawesome.posawesome.api.customer_cards.printing'

  const cleanups = []

  afterEach(() => {
    cleanups.splice(0).forEach((fn) => fn())
    vi.resetAllMocks()
    vi.restoreAllMocks()
  })

  const flush = async (n = 8) => {
    for (let i = 0; i < n; i++) {
      await new Promise((r) => setTimeout(r, 0))
      await nextTick()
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

  const cards = (over = {}) => ({
    company: 'Doco',
    can_create: true,
    denied: null,
    counts: { active: 12, blank: 38, digital: 3 },
    batches: [
      {
        name: 'TC-2026-0002',
        made: 50,
        blank: 38,
        given: 12,
        note: 'Mostrador',
        created: '2026-11-07 09:30:00',
      },
      {
        name: 'TC-2026-0001',
        made: 10,
        blank: 0,
        given: 10,
        note: '',
        created: '2026-10-01 12:00:00',
      },
    ],
    ...over,
  })

  async function mount(props = { company: 'Doco' }) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp(TarjetasCliente, props)
    app.config.globalProperties.__ = (s, args) =>
      String(s).replace(/\{(\d+)\}/g, (_, i) => args?.[i] ?? '')
    globalThis.__ = app.config.globalProperties.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return el
  }

  describe('customer cards in Fidelidad', () => {
    it('counts the cards and lists the batches, by their note or their size', async () => {
      call.mockResolvedValue(cards())
      const el = await mount()
      expect(call).toHaveBeenCalledWith(`${API}.get_cards`, { company: 'Doco' })
      expect(
        [...el.querySelectorAll('[data-testid="tarjetas-cifras"] > div')].map(
          text,
        ),
      ).toEqual(['Given 12', 'Digital 3', 'Blank 38'])
      const rows = [...el.querySelectorAll('[data-tarjetas-lote]')]
      expect(rows.map((r) => text(r.querySelector('.min-w-0 > span')))).toEqual(
        ['Mostrador', '10 cards'],
      )
      expect(text(rows[0])).toContain('38 blank of 50')
      expect(text(rows[0])).not.toContain('TC-2026')
      // A batch with no blank card left has nothing to print.
      expect(
        el.querySelector('[data-testid="tarjetas-imprimir-TC-2026-0001"]')
          .disabled,
      ).toBe(true)
    })

    it('makes a batch with one request id per press and reads the cards again', async () => {
      call.mockImplementation(async (method) =>
        method.endsWith('create_card_batch')
          ? { name: 'TC-2026-0003', made: 20, blank: 20, given: 0 }
          : cards(),
      )
      const el = await mount()
      el.querySelector('[data-testid="tarjetas-nuevo"]').click()
      await flush()
      const quantity = el.querySelector('[data-testid="tarjetas-cantidad"]')
      quantity.value = '20'
      quantity.dispatchEvent(new Event('input'))
      await flush()
      el.querySelector('[data-testid="tarjetas-nuevo-lote"]').dispatchEvent(
        new Event('submit'),
      )
      await flush()
      const made = call.mock.calls.find(([m]) =>
        m.endsWith('create_card_batch'),
      )
      expect(made[0]).toBe(`${API}.create_card_batch`)
      expect(JSON.parse(made[1].data)).toEqual({
        company: 'Doco',
        quantity: 20,
        note: '',
      })
      expect(made[1].request_id).toBeTruthy()
      expect(text(el)).toContain('20 blank cards are ready to print.')
      expect(
        call.mock.calls.filter(([m]) => m.endsWith('get_cards')),
      ).toHaveLength(2)
    })

    it('refuses a batch above a thousand cards before asking the server', async () => {
      call.mockResolvedValue(cards())
      const el = await mount()
      el.querySelector('[data-testid="tarjetas-nuevo"]').click()
      await flush()
      const quantity = el.querySelector('[data-testid="tarjetas-cantidad"]')
      quantity.value = '5000'
      quantity.dispatchEvent(new Event('input'))
      await flush()
      expect(
        el.querySelector('[data-testid="tarjetas-hacer-lote"]').disabled,
      ).toBe(true)
      expect(text(el)).toContain('A batch holds between 1 and 1000 cards.')
    })

    it('says who makes batches to a reader who may not', async () => {
      call.mockResolvedValue(
        cards({
          can_create: false,
          denied: 'A sales manager or accounts manager can make a print batch.',
          batches: [],
        }),
      )
      const el = await mount()
      expect(el.querySelector('[data-testid="tarjetas-nuevo"]')).toBeNull()
      expect(text(el)).toContain(
        'A sales manager or accounts manager can make a print batch.',
      )
      expect(text(el)).toContain('No print batch yet.')
    })

    it('prints a batch in a window opened on the tap', async () => {
      const doc = { open: vi.fn(), write: vi.fn(), close: vi.fn() }
      const popup = {
        document: doc,
        focus: vi.fn(),
        close: vi.fn(),
        print: vi.fn(),
        setTimeout: (fn) => fn(),
      }
      vi.spyOn(window, 'open').mockReturnValue(popup)
      call.mockImplementation(async (method) =>
        method.endsWith('batch_sheet') ? '<html>cards</html>' : cards(),
      )
      const el = await mount()
      el.querySelector('[data-testid="tarjetas-imprimir-TC-2026-0002"]').click()
      expect(window.open).toHaveBeenCalledWith('', '_blank')
      await flush()
      expect(call).toHaveBeenCalledWith(`${PRINTING}.batch_sheet`, {
        batch: 'TC-2026-0002',
      })
      expect(doc.write).toHaveBeenCalledWith('<html>cards</html>')
      expect(popup.opener).toBeNull()
      expect(popup.print).toHaveBeenCalled()
    })

    it('says to allow pop-ups when the browser blocks the sheet', async () => {
      vi.spyOn(window, 'open').mockReturnValue(null)
      call.mockResolvedValue(cards())
      const el = await mount()
      el.querySelector('[data-testid="tarjetas-imprimir-TC-2026-0002"]').click()
      await flush()
      expect(text(el)).toContain('Allow pop-ups to print the cards.')
      expect(call).not.toHaveBeenCalledWith(
        `${PRINTING}.batch_sheet`,
        expect.anything(),
      )
    })

    it('hides itself where the register has no customer cards', async () => {
      call.mockResolvedValue(null)
      const el = await mount()
      expect(el.querySelector('[data-testid="tarjetas-cifras"]')).toBeNull()
    })
  })
})

// Gastos › Suscripciones: how a subscription and its charges read, and what a
// switch sends.
describe('suscripciones', () => {
  beforeAll(() => useStubs('suscripciones'))

  describe('subscriptions', () => {
    it('a row says how much, how often and the next charge', () => {
      const meta = rowMeta({
        monto: 49.9,
        cada: 'Mes',
        activa: true,
        proximo: '2026-12-29',
      })
      expect(meta).toContain('every month')
      expect(meta).toContain('next 2026-12-29')
      expect(rowMeta({ monto: 49.9, cada: 'Mes', activa: false })).toContain(
        'paused',
      )
    })
    it('the chip says what to check, else that it is in order', () => {
      expect(rowChip({ activa: true, falta: ['Falta el CFDI'] }).tone).toBe(
        'warning',
      )
      expect(rowChip({ activa: true, falta: [] }).label).toBe('In order')
      expect(rowChip({ activa: false }).label).toBe('Paused')
    })
    it('a charge shows booked, bank and CFDI', () => {
      const marks = chargeMarks({
        registrada_en: 'JE-1',
        banco: null,
        cfdi: 'U',
      })
      expect(marks.map((m) => m.on)).toEqual([true, false, true])
    })
    it('a switch sends only what changed', () => {
      expect(changeArgs('SUS-1', { activa: false })).toEqual({
        suscripcion: 'SUS-1',
        activa: false,
      })
    })
  })
})

// «Herramientas del asistente» (Shell Wave D, DD17): the owner sees every
// assistant tool grouped, filters them (apagadas, escriben, clientes y fiscal,
// cambiadas), toggles one from its row, and edits confirmation, MCP, the daily
// limit and the roles in its sheet. A refused load says who may see it.
describe('herramientas', () => {
  beforeAll(() => useStubs('herramientas'))

  const ROWS = [
    {
      herramienta: 'buscar',
      titulo: 'Buscar',
      resumen: 'Busca en todo lo que puedes ver.',
      efecto: 'lectura',
      grupo: 'Registros',
      habilitada: 1,
      roles: [],
      requiere_confirmacion: 0,
      limite_diario: 0,
      permitir_mcp: 1,
      cambiada: false,
    },
    {
      herramienta: 'timbrar',
      titulo: 'Timbrar',
      resumen: 'Timbra una factura.',
      efecto: 'escritura',
      grupo: 'Fiscal',
      categoria: 'fiscal',
      categoria_label: 'Fiscal (CFDI)',
      habilitada: 0,
      roles: [],
      requiere_confirmacion: 1,
      limite_diario: 0,
      permitir_mcp: 0,
      cambiada: false,
    },
    {
      herramienta: 'cambiar_precio',
      titulo: 'Cambiar precio',
      resumen: 'Precio con vigencia.',
      efecto: 'escritura',
      grupo: 'Inventario',
      habilitada: 1,
      roles: ['Puesto Encargado'],
      requiere_confirmacion: 1,
      limite_diario: 20,
      permitir_mcp: 1,
      cambiada: true,
      solo: { area: 'inventario', texto: 'Hazlo y avísame, hasta $3,000' },
    },
  ]

  let restoreTranslate
  beforeAll(() => {
    restoreTranslate = globalThis.__
    globalThis.__ = (msg) => msg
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

  let app

  let root

  function mount(component, props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(component, props) })
    app.mount(root)
    return root
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
    state3.calls = []
    state3.replies = {}
    state3.toasts = []
  })

  describe('route', () => {
    it('Más › Configuración reaches a registered page that lights «Más»', () => {
      // a router compaction once dropped this route (blank page); without
      // meta.app the shell counted it as Ventas and lit «Ventas»
      const router = readFileSync(
        resolve(__dirname, '../../src/router.js'),
        'utf8',
      )
      const record = router.match(
        /path: '\/asistente\/herramientas',[\s\S]*?\n {2}\},/,
      )?.[0]
      expect(record).toBeTruthy()
      expect(record).toContain("name: 'AsistenteHerramientas'")
      expect(record).toContain("import('@/pages/AsistenteHerramientas.vue')")
      expect(record).toMatch(/app: 'avisos'/)
      expect(record).toMatch(/ownPhoneHeader: true/)
    })
  })

  describe('helpers', () => {
    it('filters by chip and query', () => {
      expect(
        ROWS.filter((r) => matches(r, 'apagadas', '')).map(
          (r) => r.herramienta,
        ),
      ).toEqual(['timbrar'])
      expect(ROWS.filter((r) => matches(r, 'escriben', '')).length).toBe(2)
      expect(ROWS.filter((r) => matches(r, 'sensibles', '')).length).toBe(1)
      expect(ROWS.filter((r) => matches(r, 'cambiadas', '')).length).toBe(1)
      expect(ROWS.filter((r) => matches(r, 'todas', 'vigencia')).length).toBe(1)
      // the tool id is not on screen, so it does not match either
      expect(
        ROWS.filter((r) => matches(r, 'todas', 'cambiar_precio')).length,
      ).toBe(0)
    })

    it('counts chips and orders groups', () => {
      const counts = Object.fromEntries(
        chipCounts(ROWS).map((c) => [c.value, c.count]),
      )
      expect(counts).toMatchObject({
        todas: 3,
        apagadas: 1,
        escriben: 2,
        sensibles: 1,
        cambiadas: 1,
      })
      expect(grouped(ROWS).map((g) => g.group)).toEqual([
        'Registros',
        'Inventario',
        'Fiscal',
      ])
    })

    it('says the limits in one line', () => {
      expect(supporting(ROWS[2])).toBe(
        'Hazlo y avísame, hasta $3,000 · Solo: Puesto Encargado · 20 al día',
      )
      expect(supporting(ROWS[1])).toBe('Pregúntame · Sin MCP')
      expect(supporting(ROWS[0])).toBe('')
    })
  })

  describe('page', () => {
    it('lists tools by group and toggles one from its row', async () => {
      state3.replies.herramientas = {
        herramientas: ROWS.map((r) => ({ ...r })),
        mcp_activo: 1,
      }
      state3.replies.guardar = ({ herramienta, valores }) => ({
        ...ROWS.find((r) => r.herramienta === herramienta),
        ...JSON.parse(valores),
        cambiada: true,
      })
      const el = mount(Page)
      await flush()
      const headings = [...el.querySelectorAll('section h2')].map((n) =>
        n.textContent.trim(),
      )
      expect(headings).toEqual([
        'Registros · 1',
        'Inventario · 1',
        'Fiscal · 1',
      ])
      expect(el.textContent).toContain('vienen apagadas')
      const toggle = el.querySelector('[aria-label="Encender: Timbrar"]')
      toggle.click()
      await flush()
      const [name, args] = state3.calls.find(([n]) => n === 'guardar')
      expect(name).toBe('guardar')
      expect(args.herramienta).toBe('timbrar')
      expect(JSON.parse(args.valores)).toEqual({ habilitada: 1 })
      expect(state3.toasts).toContainEqual(['ok', 'Encendida: Timbrar.'])
      expect(el.querySelector('[aria-label="Apagar: Timbrar"]')).not.toBeNull()
    })

    it('filters with the chips in the search panel', async () => {
      state3.replies.herramientas = {
        herramientas: ROWS.map((r) => ({ ...r })),
      }
      const el = mount(Page)
      await flush()
      // On a phone the chips sit under the search (ui/AppBar #search-panel).
      expect(el.querySelectorAll('[data-chip="apagadas"]')).toHaveLength(1)
      el.querySelector(
        '[data-appbar-search-panel] [data-chip="apagadas"]',
      ).click()
      await flush()
      expect(
        [...el.querySelectorAll('li')].map((li) => li.textContent),
      ).toHaveLength(1)
      expect(el.textContent).toContain('Timbrar')
      expect(el.textContent).not.toContain('Cambiar precio')
    })

    it('rolls back and explains a refused save', async () => {
      state3.replies.herramientas = {
        herramientas: ROWS.map((r) => ({ ...r })),
      }
      state3.replies.guardar = Object.assign(new Error('x'), {
        messages: ['Solo el dueño cambia las herramientas del asistente.'],
      })
      const el = mount(Page)
      await flush()
      el.querySelector('[aria-label="Apagar: Buscar"]').click()
      await flush()
      expect(state3.toasts).toContainEqual([
        'error',
        'Solo el dueño cambia las herramientas del asistente.',
      ])
      expect(el.querySelector('[aria-label="Apagar: Buscar"]')).not.toBeNull()
    })

    it('a refused load says who sees the screen', async () => {
      state3.replies.herramientas = Object.assign(new Error('x'), {
        exc_type: 'PermissionError',
      })
      const el = mount(Page)
      await flush()
      expect(el.textContent).toContain('Solo el dueño ve esta pantalla')
    })
  })

  describe('sheet', () => {
    it('edits MCP, limit and roles, and opens what it does alone', async () => {
      state3.replies.roles = ['Puesto Encargado', 'Sales User']
      const saved = []
      const row = ref({ ...ROWS[2] })
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({
        render: () =>
          h(ToolSheet, {
            open: true,
            row: row.value,
            mcpOn: true,
            onSave: (changes) => saved.push(changes),
          }),
      })
      app.mount(root)
      await flush()
      expect(root.querySelector('[aria-label="Pedir confirmación"]')).toBeNull()
      const solo = root.querySelector('[data-tool-solo]')
      expect(solo.textContent).toContain('Hazlo y avísame, hasta $3,000')
      solo.click()
      expect(state.push).toHaveBeenCalledWith({
        name: 'Autonomia',
        query: { area: 'inventario' },
      })
      root.querySelector('[aria-label="Permitir por MCP"]').click()
      const input = root.querySelector('input[type="number"]')
      input.value = '5'
      input.dispatchEvent(new Event('input'))
      input.dispatchEvent(new Event('change'))
      root.querySelector('[aria-label="Quitar Puesto Encargado"]').click()
      const select = root.querySelector('select')
      expect([...select.options].map((o) => o.value)).toEqual([
        '',
        'Sales User',
      ])
      select.value = 'Sales User'
      select.dispatchEvent(new Event('change'))
      expect(saved).toEqual([
        { permitir_mcp: 0 },
        { limite_diario: 5 },
        { roles: [] },
        { roles: ['Puesto Encargado', 'Sales User'] },
      ])
      expect(root.textContent).toContain('Volver a como viene')
    })

    it('shows the owner line, never the model text or the tool id', async () => {
      const row = {
        ...ROWS[2],
        descripcion:
          'Cambia precios de venta: lineas [{articulo, precio}]. Úsala para…',
      }
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({
        render: () => h(ToolSheet, { open: true, row, mcpOn: true }),
      })
      app.mount(root)
      await flush()
      expect(root.textContent).toContain('Precio con vigencia.')
      expect(root.textContent).not.toContain('Úsala')
      expect(root.textContent).not.toContain('cambiar_precio')
      expect(root.textContent).not.toContain('Lo que lee el asistente')
    })
  })
})
