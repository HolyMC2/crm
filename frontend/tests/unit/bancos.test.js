import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick } from 'vue'
import {
  accountLine,
  accountTitle,
  groupByDay,
  money,
  movementLine,
  signedMoney,
} from '@/components/bancos/bancos'
import ConciliarSheet from '@/components/bancos/ConciliarSheet.vue'
import {
  conexionBank,
  conexionFullName,
  conexionLine,
  conexionListLine,
  conexionName,
  needsChipText,
  sameAccountName,
  syncfyAccountTitle,
  unlinkedText,
  waitingOf,
  waitingText,
} from '@/components/bancos/conectados'
import * as conectados from '@/components/bancos/conectados'
import ConexionDetalle from '@/components/bancos/ConexionDetalle.vue'
import ConexionesSeccion from '@/components/bancos/ConexionesSeccion.vue'
import CuentasLista from '@/components/bancos/CuentasLista.vue'
import {
  cuadreRows,
  differenceText,
  linkable,
  monthsText,
} from '@/components/bancos/cuadre'
import CuadreSheet from '@/components/bancos/CuadreSheet.vue'
import CuentaDetalle from '@/components/bancos/CuentaDetalle.vue'
import {
  acceptFormats,
  avisosLine,
  canalLine,
  canalValues,
  estadosApi,
  needsServer,
  parLine,
  splitBuzon,
  ultimoEstadoLine,
} from '@/components/bancos/estados'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({ call: vi.fn(), push: vi.fn() }))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      bancos: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state.call(...args),
          Button: {
            props: ['label', 'variant', 'loading', 'disabled'],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    ...attrs,
                    disabled: props.disabled,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      bancosConectados: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state2.call(...args),
          toast: state2.toast,
          Button: {
            props: ['label', 'variant', 'loading', 'disabled'],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    ...attrs,
                    disabled: props.disabled,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      bancosCuadre: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state3.call(...args),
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
      bancosEstados: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state4.call(...args),
          Button: {
            props: ['label', 'variant', 'loading', 'disabled'],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    ...attrs,
                    disabled: props.disabled,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/components/ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      bancos: async () => {
        const { h } = await import('vue')
        return {
          BottomSheet: {
            props: ['open', 'title', 'subtitle'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h('div', { role: 'dialog' }, [
                      h('h2', props.title),
                      h('p', { 'data-subtitle': '' }, props.subtitle),
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
        }
      },
      bancosConectados: async () => {
        const { h } = await import('vue')
        const pass = (tag) => ({
          setup:
            (_, { slots }) =>
            () =>
              h(tag, slots.default?.()),
        })
        return {
          AppBar: {
            props: ['title', 'context'],
            setup:
              (props, { slots }) =>
              () =>
                h('header', [h('h1', props.title), slots.actions?.()]),
          },
          ListRow: {
            props: ['title', 'subtitle', 'meta', 'icon', 'to'],
            emits: ['click'],
            setup:
              (props, { slots, emit, attrs }) =>
              () =>
                h(
                  'div',
                  {
                    ...attrs,
                    'data-row': props.title,
                    'data-to': props.to ? JSON.stringify(props.to) : undefined,
                    onClick: () => emit('click'),
                  },
                  [
                    h('span', { 'data-title': '' }, props.title),
                    h('span', { 'data-subtitle': '' }, props.subtitle),
                    slots.trailing?.(),
                  ],
                ),
          },
          ExpandTransition: pass('div'),
          EmptyState: pass('div'),
          BottomSheet: pass('div'),
          ChipGroup: pass('div'),
          DateField: pass('div'),
        }
      },
      bancosCuadre: async () => {
        const { h } = await import('vue')
        return {
          BottomSheet: {
            props: ['open', 'title', 'subtitle'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h('div', { role: 'dialog' }, [
                      h('h2', props.title),
                      h('p', { 'data-subtitle': '' }, props.subtitle),
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
          ExpandTransition: {
            setup:
              (_p, { slots }) =>
              () =>
                slots.default?.(),
          },
        }
      },
      bancosEstados: async (importOriginal) => {
        const { h } = await import('vue')
        return {
          ...(await importOriginal()),
          AppBar: { props: ['title'], setup: (p) => () => h('h1', p.title) },
        }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/components/captura/CapturarDocumentoButton.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/composables/muelleShell', () => ({ shellBoot: { value: {} } }))

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      bancos: () => ({ useRouter: () => ({ push: state.push }) }),
      bancosConectados: async () => {
        const { h } = await import('vue')
        return {
          useRoute: () => state2.route,
          useRouter: () => ({ push: state2.push, replace: state2.replace }),
          RouterLink: {
            props: ['to'],
            setup:
              (_, { slots, attrs }) =>
              () =>
                h('a', attrs, slots.default?.()),
          },
        }
      },
      bancosCuadre: async () => {
        const { h } = await import('vue')
        return {
          RouterLink: {
            props: ['to'],
            setup:
              (_p, { slots, attrs }) =>
              () =>
                h('a', attrs, slots.default?.()),
          },
        }
      },
      bancosEstados: async () => {
        const { h } = await import('vue')
        return {
          RouterLink: {
            props: ['to'],
            setup:
              (_p, { slots, attrs }) =>
              () =>
                h('a', attrs, slots.default?.()),
          },
          useRoute: () => ({ query: state4.query, params: {} }),
          useRouter: () => ({
            replace: vi.fn(),
            push: vi.fn(),
            back: vi.fn(),
            currentRoute: { value: { fullPath: '/crm/bancos/cuenta' } },
            beforeEach: () => () => {},
            afterEach: () => () => {},
          }),
        }
      },
    },
    importOriginal,
  ),
)

const state2 = vi.hoisted(() => ({
  call: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  route: { query: {}, params: {} },
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}))

vi.mock('@/utils/listCache', () => ({
  createListCache: () => ({ key: () => '', paint: () => {}, save: () => {} }),
}))

vi.mock('@/composables/liveList', () => ({
  useLiveList: () => ({ fresh: { value: new Set() }, mark: () => {} }),
}))

const state3 = vi.hoisted(() => ({ call: vi.fn(), openAssistant: vi.fn() }))

vi.mock('@/components/assistant/useAssistant', () => ({
  openAssistant: (...args) => state3.openAssistant(...args),
}))

const state4 = vi.hoisted(() => ({ call: vi.fn(), query: {} }))

// Bancos (Shell D11, DD19): the words of a bank movement and an account, days
// grouped as a bank app does, and «Conciliar» mounted with its real logic: the
// suggested payment in a green card, one tap sends what Contador needs, and a
// refusal stays on the sheet in the worker's words.
describe('bancos', () => {
  beforeAll(() => useStubs('bancos'))

  const NOW = new Date(2026, 3, 18, 12, 0, 0)

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  describe('bancos words', () => {
    it('signs amounts with a real minus and keeps zero bare', () => {
      expect(signedMoney(1500)).toMatch(/^\+\$1,500\.00$/)
      expect(signedMoney(-775)).toMatch(/^−\$775\.00$/)
      expect(signedMoney(0)).not.toMatch(/^[+−]/)
      expect(money(-10)).toMatch(/^−/)
      expect(money(null)).toBe('—')
    })

    it('groups movements by day, newest first, one header per day', () => {
      const groups = groupByDay(
        [
          { name: 'a', date: '2026-04-18' },
          { name: 'b', date: '2026-04-18 09:00:00' },
          { name: 'c', date: '2026-04-17' },
          { name: 'd', date: '2026-04-13' },
        ],
        NOW,
      )
      expect(groups.map((g) => g.day)).toEqual([
        '2026-04-18',
        '2026-04-17',
        '2026-04-13',
      ])
      expect(groups[0].rows.map((r) => r.name)).toEqual(['a', 'b'])
      expect(groups[0].label).toBe('Hoy')
      expect(groups[1].label).toBe('Ayer')
      expect(groups[2].label.charAt(0)).toBe(
        groups[2].label.charAt(0).toUpperCase(),
      )
    })

    it('says what a movement was matched with, or what is left', () => {
      expect(
        movementLine({
          state: 'conciliado',
          matches: [{ word: 'Cobro', party: 'Mercado Pago' }],
        }),
      ).toBe('Cobro · Mercado Pago')
      expect(movementLine({ state: 'parcial', remaining: 50 })).toMatch(
        /^Falta \$50\.00$/,
      )
      expect(movementLine({ state: 'pendiente', detail: 'Mercado Pago' })).toBe(
        'Mercado Pago · Sin conciliar',
      )
      expect(movementLine({})).toBe('Sin conciliar')
    })

    it('reads an account by its SAT code, its children or its kind', () => {
      expect(
        accountLine({
          agrupador: { code: '102.01', words: 'Bancos nacionales' },
        }),
      ).toBe('SAT 102.01 · Bancos nacionales')
      expect(accountLine({ group: true, children: 1 })).toBe('1 cuenta')
      expect(accountLine({ group: true, children: 4 })).toBe('4 cuentas')
      expect(accountLine({ account_type: 'Bank' })).toBe('Banco')
      expect(accountLine({ root_word: 'Activo' })).toBe('Activo')
      expect(
        accountLine({ path: 'Activo › Bancos', agrupador: { code: '102' } }),
      ).toBe('Activo › Bancos · SAT 102')
      expect(accountTitle({ number: '1020', label: 'Bancos' })).toBe(
        '1020 · Bancos',
      )
      expect(accountTitle({ label: 'Caja' })).toBe('Caja')
    })
  })

  const MOVEMENT = {
    name: 'ACC-BTN-2026-00024',
    title: 'Transferencia recibida',
    detail: 'Mercado Pago',
    reference: '0118220827',
    amount: 190,
    remaining: 190,
    currency: 'MXN',
    date: '2026-04-17',
    state: 'pendiente',
  }

  const detail = (extra = {}) => ({
    movement: MOVEMENT,
    candidates: [
      {
        doctype: 'Payment Entry',
        name: 'ACC-PAY-2026-00001',
        word: 'Cobro',
        party: 'Mercado Pago',
        amount: 190,
        apply_amount: 190,
        fingerprint: 'fp-1',
        reason: 'Mismo importe y referencia',
        suggested: true,
      },
    ],
    invoices: [],
    drafts: [],
    matches: [],
    blocked: [],
    can: { conciliar: true, deshacer: true, gasto: false },
    scope: 'near',
    engine: 'contador',
    ...extra,
  })

  describe('ConciliarSheet', () => {
    let host, app
    beforeEach(() => {
      state.call.mockReset()
      host = document.createElement('div')
      document.body.appendChild(host)
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
    })
    const mount = (props = {}) => {
      const events = []
      app = createApp({
        render: () =>
          h(ConciliarSheet, {
            open: true,
            movement: { name: MOVEMENT.name },
            onChanged: (e) => events.push(e),
            ...props,
          }),
      })
      app.mount(host)
      return events
    }

    it('shows the suggestion and reconciles it in one tap', async () => {
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('.movimiento')) return detail()
        if (method.endsWith('.conciliar'))
          return {
            ok: true,
            state: 'conciliado',
            remaining: 0,
            matches: [{ word: 'Cobro', party: 'Mercado Pago' }],
          }
      })
      const events = mount()
      await flush()
      expect(state.call).toHaveBeenCalledWith('crm.api.bancos.movimiento', {
        bank_transaction: MOVEMENT.name,
        scope: 'near',
      })
      expect(host.querySelector('h2').textContent).toBe(
        'Transferencia recibida',
      )
      const card = host.querySelector('[data-bancos-suggested]')
      expect(card.textContent).toContain('Coincide con')
      expect(card.textContent).toContain('Mercado Pago')
      expect(
        host.querySelector('[data-bancos-sheet-amount]').textContent,
      ).toMatch(/^\+\$190\.00$/)

      host.querySelector('[data-bancos-conciliar-btn]').click()
      await flush()
      const [method, args] = state.call.mock.calls.find(([m]) =>
        m.endsWith('.conciliar'),
      )
      expect(method).toBe('crm.api.bancos.conciliar')
      expect(args).toMatchObject({
        bank_transaction: MOVEMENT.name,
        doctype: 'Payment Entry',
        name: 'ACC-PAY-2026-00001',
        fingerprint: 'fp-1',
        apply_amount: 190,
        scope: 'near',
      })
      expect(args.request_id).toBeTruthy()
      expect(events).toEqual([
        {
          name: MOVEMENT.name,
          row: {
            state: 'conciliado',
            remaining: 0,
            matches: [{ word: 'Cobro', party: 'Mercado Pago' }],
          },
        },
      ])
    })

    it('keeps a refusal on the sheet in words, without changing the row', async () => {
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('.movimiento')) return detail()
        if (method.endsWith('.conciliar'))
          return { ok: false, message: 'Ese mes ya está cerrado.' }
      })
      const events = mount()
      await flush()
      host.querySelector('[data-bancos-conciliar-btn]').click()
      await flush()
      expect(host.querySelector('[data-bancos-problem]').textContent).toContain(
        'Ese mes ya está cerrado.',
      )
      // the sheet is back as it was: the suggestion to tap again, no match
      expect(host.querySelector('[data-bancos-suggested]')).not.toBeNull()
      expect(host.querySelector('[data-bancos-matched]')).toBeNull()
      expect(events).toEqual([])
    })

    it('shows «Conciliado con» at the tap and reads the movement again behind it', async () => {
      const answers = []
      let reads = 0
      const MATCH = {
        doctype: 'Payment Entry',
        name: 'ACC-PAY-2026-00001',
        word: 'Cobro',
        party: 'Mercado Pago',
        amount: 190,
        readable: true,
      }
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('.movimiento')) {
          reads++
          return reads === 1
            ? detail()
            : detail({
                movement: { ...MOVEMENT, remaining: 0 },
                candidates: [],
                matches: [MATCH],
              })
        }
        if (method.endsWith('.conciliar'))
          return new Promise((resolve) => answers.push(resolve))
      })
      const events = mount()
      await flush()
      host.querySelector('[data-bancos-conciliar-btn]').click()
      await nextTick()
      // the chosen payment is the match at once, saving: no undo yet
      const matched = host.querySelector('[data-bancos-matched]')
      expect(matched.textContent).toContain('Conciliado con')
      expect(matched.textContent).toContain('Mercado Pago')
      expect(matched.textContent).toContain('$190.00')
      expect(host.querySelector('[data-bancos-suggested]')).toBeNull()
      expect(host.querySelector('[data-bancos-deshacer]')).toBeNull()
      // the link and the undo keep their places while it saves: the sheet does not grow when saved
      const kept = [...matched.querySelectorAll('button')]
      expect(kept.map((b) => b.textContent.trim())).toEqual([
        'Ver cobro',
        'Deshacer',
      ])
      expect(kept.every((b) => b.classList.contains('invisible'))).toBe(true)
      expect(reads).toBe(1)
      answers[0]({
        ok: true,
        state: 'conciliado',
        remaining: 0,
        matches: [MATCH],
      })
      await flush()
      expect(events).toHaveLength(1)
      // one read of the movement after the write, behind what is on screen
      expect(reads).toBe(2)
      expect(host.querySelector('[data-bancos-deshacer]')).not.toBeNull()
      expect(host.querySelector('[data-bancos-matched]').textContent).toContain(
        'Ver cobro',
      )
    })

    it('an answer for a movement the sheet has left stays with that movement', async () => {
      const { ref } = await import('vue')
      const OTHER = {
        ...MOVEMENT,
        name: 'ACC-BTN-2026-00031',
        title: 'Pago con tarjeta',
      }
      let refuse
      state.call.mockImplementation(async (method, args) => {
        if (method.endsWith('.movimiento'))
          return args.bank_transaction === OTHER.name
            ? detail({ movement: OTHER })
            : detail()
        if (method.endsWith('.conciliar'))
          return new Promise((resolve) => (refuse = resolve))
      })
      const movement = ref({ name: MOVEMENT.name })
      const events = []
      app = createApp({
        render: () =>
          h(ConciliarSheet, {
            open: true,
            movement: movement.value,
            onChanged: (e) => events.push(e),
          }),
      })
      app.mount(host)
      await flush()
      host.querySelector('[data-bancos-conciliar-btn]').click()
      await flush()
      // the worker opens another movement while the first one saves
      movement.value = { name: OTHER.name }
      await flush()
      expect(host.querySelector('h2').textContent).toBe('Pago con tarjeta')
      refuse({ ok: false, message: 'Ese mes ya está cerrado.' })
      await flush()
      expect(host.querySelector('[data-bancos-problem]')).toBeNull()
      expect(host.querySelector('[data-bancos-suggested]')).not.toBeNull()
      expect(host.querySelector('h2').textContent).toBe('Pago con tarjeta')
      expect(events).toEqual([])
    })

    it('a lost answer puts the sheet back with the reason', async () => {
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('.movimiento')) return detail()
        if (method.endsWith('.conciliar'))
          throw { messages: ['Traceback (most recent call last): …'] }
      })
      const events = mount()
      await flush()
      host.querySelector('[data-bancos-conciliar-btn]').click()
      await flush()
      expect(host.querySelector('[data-bancos-suggested]')).not.toBeNull()
      expect(host.querySelector('[data-bancos-problem]').textContent).toContain(
        'Revisa tu conexión',
      )
      expect(events).toEqual([])
    })

    it('«Deshacer» waits for the movement’s read to say who may undo', async () => {
      const MATCH = {
        doctype: 'Payment Entry',
        name: 'ACC-PAY-2026-00001',
        word: 'Cobro',
        party: 'Mercado Pago',
        amount: 190,
        readable: true,
      }
      const NO_UNDO = { conciliar: true, deshacer: false, gasto: false }
      let reread
      let reads = 0
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('.movimiento')) {
          reads++
          if (reads === 1) return detail({ can: NO_UNDO })
          return new Promise((resolve) => (reread = resolve))
        }
        if (method.endsWith('.conciliar'))
          return {
            ok: true,
            state: 'conciliado',
            remaining: 0,
            matches: [MATCH],
          }
      })
      mount()
      await flush()
      host.querySelector('[data-bancos-conciliar-btn]').click()
      await flush()
      // saved, the read still on its way: the undo's place is kept, never offered
      const held = [
        ...host.querySelectorAll('[data-bancos-matched] button'),
      ].find((b) => b.textContent.trim() === 'Deshacer')
      expect(held.classList.contains('invisible')).toBe(true)
      expect(host.querySelector('[data-bancos-deshacer]')).toBeNull()
      reread(
        detail({
          movement: { ...MOVEMENT, remaining: 0 },
          candidates: [],
          matches: [MATCH],
          can: NO_UNDO,
        }),
      )
      await flush()
      expect(host.querySelector('[data-bancos-matched]')).not.toBeNull()
      expect(
        host.querySelector('[data-bancos-matched]').textContent,
      ).not.toContain('Deshacer')
    })

    it('a lost answer the books kept: the read shows the match and the reason goes', async () => {
      const MATCH = {
        doctype: 'Payment Entry',
        name: 'ACC-PAY-2026-00001',
        word: 'Cobro',
        party: 'Mercado Pago',
        amount: 190,
        readable: true,
      }
      let reads = 0
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('.movimiento')) {
          reads++
          return reads === 1
            ? detail()
            : detail({
                movement: { ...MOVEMENT, remaining: 0 },
                candidates: [],
                matches: [MATCH],
              })
        }
        if (method.endsWith('.conciliar'))
          throw new TypeError('Failed to fetch')
      })
      mount()
      await flush()
      host.querySelector('[data-bancos-conciliar-btn]').click()
      await flush()
      expect(reads).toBe(2)
      expect(host.querySelector('[data-bancos-matched]').textContent).toContain(
        'Conciliado con',
      )
      expect(host.querySelector('[data-bancos-problem]')).toBeNull()
      expect(host.querySelector('[data-bancos-deshacer]')).not.toBeNull()
    })

    it('a read-only worker sees the match but no button', async () => {
      state.call.mockResolvedValue(
        detail({ can: { conciliar: false, deshacer: false, gasto: false } }),
      )
      mount()
      await flush()
      expect(host.querySelector('[data-bancos-suggested]')).not.toBeNull()
      expect(host.querySelector('[data-bancos-conciliar-btn]')).toBeNull()
    })

    it('a read-only worker can ask for authorization instead of hitting a dead end', async () => {
      const written = []
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text) => written.push(text) },
      })
      state.call.mockResolvedValue(
        detail({
          can: { conciliar: false, deshacer: false, gasto: false },
          blocked: [
            {
              code: 'read_only',
              message: 'Puedes ver este movimiento, pero no conciliarlo.',
              actions: ['request_authorization'],
            },
          ],
        }),
      )
      mount()
      await flush()
      const ask = host.querySelector('[data-bancos-pedir]')
      expect(ask.textContent).toBe('Pedir autorización')
      ask.click()
      await flush()
      expect(written).toHaveLength(1)
      // the request carries what the responsable needs to find the movement
      expect(written[0]).toContain('autorices conciliar')
      expect(written[0]).toContain('ACC-BTN-2026-00024')
      expect(written[0]).toContain('Ref. 0118220827')
      expect(written[0]).toContain('+$190.00')
      expect(host.querySelector('[data-bancos-blocked]').textContent).toContain(
        'Copiado.',
      )
      // asking changes nothing on the server
      expect(
        state.call.mock.calls.filter(([m]) => !m.endsWith('.movimiento')),
      ).toEqual([])
    })

    it('a refusal with no way out shows no button', async () => {
      state.call.mockResolvedValue(
        detail({
          can: { conciliar: false, deshacer: false, gasto: false },
          blocked: [
            { code: 'period_closed', message: 'Este mes está cerrado.' },
          ],
        }),
      )
      mount()
      await flush()
      expect(host.querySelector('[data-bancos-pedir]')).toBeNull()
    })

    it('offers the open invoice when nothing matches', async () => {
      state.call.mockImplementation(async (method) => {
        if (method.endsWith('.movimiento'))
          return detail({
            candidates: [],
            invoices: [
              {
                doctype: 'Sales Invoice',
                name: 'ACC-SINV-2026-00009',
                party: 'Laura S.A.',
                amount: 190,
                currency: 'MXN',
              },
            ],
          })
        return {}
      })
      mount()
      await flush()
      const invoice = host.querySelector('[data-bancos-invoice]')
      expect(invoice.textContent).toContain('Laura S.A.')
      const button = host.querySelector('[data-bancos-crear-pago]')
      expect(button.textContent).toBe('Registrar cobro')
      button.click()
      await flush()
      expect(state.call).toHaveBeenCalledWith('crm.api.bancos.crear_pago', {
        bank_transaction: MOVEMENT.name,
        invoice_doctype: 'Sales Invoice',
        invoice: 'ACC-SINV-2026-00009',
        scope: 'near',
      })
    })

    describe('answers at the tap', () => {
      const MATCH = {
        doctype: 'Payment Entry',
        name: 'ACC-PAY-2026-00001',
        word: 'Cobro',
        party: 'Mercado Pago',
        amount: 190,
        readable: true,
      }
      const matched = (extra = {}) =>
        detail({
          movement: { ...MOVEMENT, remaining: 0 },
          candidates: [],
          matches: [MATCH],
          ...extra,
        })
      const INVOICE = {
        doctype: 'Sales Invoice',
        name: 'ACC-SINV-2026-00009',
        party: 'Laura S.A.',
        amount: 190,
        currency: 'MXN',
      }
      const DRAFT = {
        doctype: 'Payment Entry',
        name: 'ACC-PAY-2026-00042',
        word: 'Cobro',
        party: 'Laura S.A.',
        payment_type: 'Receive',
        amount: 190,
        can_submit: true,
      }
      const withInvoice = () => detail({ candidates: [], invoices: [INVOICE] })
      const withDraft = () => detail({ candidates: [], drafts: [DRAFT] })
      const calls = (name) =>
        state.call.mock.calls.filter(([m]) => m.endsWith(`.${name}`))
      const problem = () =>
        host.querySelector('[data-bancos-problem]')?.textContent || ''
      const conciliarBtn = () =>
        host.querySelector('[data-bancos-suggested] button')
      const undo = () => host.querySelector('[data-bancos-deshacer]')

      // The sheet opened on `first`, every later read answering `reads()`; `writes`
      // maps a method to its answer (a function may return a pending promise).
      const serve = (first, reads, writes) => {
        let n = 0
        state.call.mockImplementation(async (method, args) => {
          const key = method.split('.').pop()
          if (key === 'movimiento') return n++ === 0 ? first : reads(args)
          const answer = writes[key]
          return typeof answer === 'function' ? answer(args) : answer
        })
      }
      const pending = () => {
        let resolve, reject
        const promise = new Promise((res, rej) => {
          resolve = res
          reject = rej
        })
        return { promise, resolve, reject }
      }

      it('«Deshacer» paints the movement as it was before «Conciliar» before the books answer', async () => {
        const answer = pending()
        let after = matched()
        serve(detail(), () => after, {
          conciliar: {
            ok: true,
            state: 'conciliado',
            remaining: 0,
            matches: [MATCH],
          },
          deshacer: () => answer.promise,
        })
        const events = mount()
        await flush()
        conciliarBtn().click()
        await flush()
        expect(undo()).not.toBeNull()
        const readsBefore = calls('movimiento').length
        undo().click()
        await nextTick()
        // «Sin conciliar» at the tap: the suggestion is back, its button's place kept
        expect(host.querySelector('[data-bancos-matched]')).toBeNull()
        expect(
          host.querySelector('[data-bancos-suggested]').textContent,
        ).toContain('Mercado Pago')
        expect(conciliarBtn().classList.contains('invisible')).toBe(true)
        expect(host.querySelector('[data-bancos-conciliar-btn]')).toBeNull()
        expect(
          host.querySelector('[data-bancos-sheet-amount]').textContent,
        ).toMatch(/\$190\.00$/)
        // a tap on the held suggestion sends nothing
        conciliarBtn().click()
        await flush()
        expect(calls('conciliar')).toHaveLength(1)
        expect(calls('deshacer')[0][1]).toEqual({
          bank_transaction: MOVEMENT.name,
          doctype: MATCH.doctype,
          name: MATCH.name,
          scope: 'near',
        })
        after = null
        answer.resolve({
          ok: true,
          state: 'pendiente',
          remaining: 190,
          matches: [],
          detail: detail(),
        })
        await flush()
        // the undo's answer carries the movement: no read after it
        expect(calls('movimiento')).toHaveLength(readsBefore)
        expect(host.querySelector('[data-bancos-conciliar-btn]')).not.toBeNull()
        expect(conciliarBtn().classList.contains('invisible')).toBe(false)
        expect(events.at(-1)).toEqual({
          name: MOVEMENT.name,
          row: { state: 'pendiente', remaining: 190, matches: [] },
        })
      })

      it('a sheet opened already matched undoes to «Sin conciliar» with its candidates on their way', async () => {
        const answer = pending()
        serve(matched(), () => detail(), { deshacer: () => answer.promise })
        mount()
        await flush()
        undo().click()
        await nextTick()
        expect(host.querySelector('[data-bancos-matched]')).toBeNull()
        expect(host.querySelector('[data-bancos-buscando]')).not.toBeNull()
        expect(
          host.querySelector('[data-bancos-sheet-amount]').textContent,
        ).toMatch(/\$190\.00$/)
        // nothing below the candidates jumps in before them
        expect(host.querySelector('[aria-label="¿No está?"]')).toBeNull()
        answer.resolve({
          ok: true,
          state: 'pendiente',
          remaining: 190,
          matches: [],
          detail: detail(),
        })
        await flush()
        expect(host.querySelector('[data-bancos-buscando]')).toBeNull()
        expect(host.querySelector('[data-bancos-conciliar-btn]')).not.toBeNull()
      })

      it('a refused undo puts the match back with the books’ reason', async () => {
        const answer = pending()
        serve(matched(), () => matched(), { deshacer: () => answer.promise })
        const events = mount()
        await flush()
        undo().click()
        await nextTick()
        expect(host.querySelector('[data-bancos-matched]')).toBeNull()
        answer.resolve({
          ok: false,
          code: 'period_closed',
          message: 'Ese mes ya está cerrado.',
          remaining: 0,
          state: 'conciliado',
          matches: [MATCH],
          detail: matched(),
        })
        await flush()
        expect(
          host.querySelector('[data-bancos-matched]').textContent,
        ).toContain('Mercado Pago')
        expect(undo()).not.toBeNull()
        expect(problem()).toContain('Ese mes ya está cerrado.')
        // the refusal carries the movement: nothing is read after it
        expect(calls('movimiento')).toHaveLength(1)
        expect(events).toEqual([])
      })

      it('a lost undo answer reads the movement before it calls anything refused', async () => {
        const read = pending()
        serve(matched(), () => read.promise, {
          deshacer: async () => {
            throw new TypeError('Failed to fetch')
          },
        })
        const events = mount()
        await flush()
        undo().click()
        await flush()
        // the read is on its way: no reason yet, the undo still drawn
        expect(problem()).toBe('')
        expect(host.querySelector('[data-bancos-matched]')).toBeNull()
        // the books did undo it: no reason at all, and the row hears it
        read.resolve(detail())
        await flush()
        expect(problem()).toBe('')
        expect(host.querySelector('[data-bancos-conciliar-btn]')).not.toBeNull()
        expect(events.at(-1).row.state).toBe('pendiente')
      })

      it('a lost undo answer the books never got puts the match back with the reason', async () => {
        const read = pending()
        serve(matched(), () => read.promise, {
          deshacer: async () => {
            throw { messages: ['Traceback (most recent call last): …'] }
          },
        })
        const events = mount()
        await flush()
        undo().click()
        await flush()
        // nothing is called refused until the books are read
        expect(host.querySelector('[data-bancos-matched]')).toBeNull()
        expect(problem()).toBe('')
        read.resolve(matched())
        await flush()
        expect(host.querySelector('[data-bancos-matched]')).not.toBeNull()
        expect(undo()).not.toBeNull()
        expect(problem()).toContain('Revisa tu conexión')
        expect(events).toEqual([])
      })

      it('«Registrar cobro» shows its draft at the tap and costs one call', async () => {
        const answer = pending()
        serve(withInvoice(), () => withDraft(), {
          crear_pago: () => answer.promise,
        })
        mount()
        await flush()
        host.querySelector('[data-bancos-crear-pago]').click()
        await nextTick()
        const card = host.querySelector('[data-bancos-draft]')
        expect(card.textContent).toContain('Cobro en borrador')
        expect(card.textContent).toContain('Laura S.A.')
        expect(card.textContent).toContain('$190.00')
        expect(card.hasAttribute('data-bancos-guardando')).toBe(true)
        expect(host.querySelector('[data-bancos-invoice]')).toBeNull()
        // its buttons keep their places until the books say who may confirm
        const confirm = host.querySelector('[data-bancos-confirmar-pago]')
        expect(confirm.parentElement.classList.contains('invisible')).toBe(true)
        const reads = calls('movimiento').length
        answer.resolve({
          doctype: 'Payment Entry',
          name: DRAFT.name,
          payment_type: 'Receive',
          detail: withDraft(),
        })
        await flush()
        expect(calls('movimiento')).toHaveLength(reads)
        expect(calls('crear_pago')).toHaveLength(1)
        const saved = host.querySelector('[data-bancos-draft]')
        expect(saved.hasAttribute('data-bancos-guardando')).toBe(false)
        expect(
          host
            .querySelector('[data-bancos-confirmar-pago]')
            .parentElement.classList.contains('invisible'),
        ).toBe(false)
      })

      it('a rounded invoice’s draft shows the movement’s amount, what the books write', async () => {
        const answer = pending()
        const rounded = { ...INVOICE, party: '', amount: 190.4 }
        serve(
          detail({ candidates: [], invoices: [rounded] }),
          () => withDraft(),
          {
            crear_pago: () => answer.promise,
          },
        )
        mount()
        await flush()
        host.querySelector('[data-bancos-crear-pago]').click()
        await nextTick()
        const card = host.querySelector('[data-bancos-draft]')
        expect(card.textContent).toContain('$190.00')
        expect(card.textContent).toContain('ACC-SINV-2026-00009')
        expect(card.textContent).not.toContain('Sales Invoice')
        answer.resolve({
          doctype: 'Payment Entry',
          name: DRAFT.name,
          detail: withDraft(),
        })
        await flush()
      })

      it('a refused draft reads the movement first, then says why with the invoice back', async () => {
        const read = pending()
        serve(withInvoice(), () => read.promise, {
          crear_pago: async () => {
            throw {
              exc_type: 'ValidationError',
              messages: ['Esa factura ya no está abierta por este importe.'],
            }
          },
        })
        mount()
        await flush()
        host.querySelector('[data-bancos-crear-pago]').click()
        await flush()
        expect(problem()).toBe('')
        expect(
          host
            .querySelector('[data-bancos-draft]')
            .hasAttribute('data-bancos-guardando'),
        ).toBe(true)
        read.resolve(withInvoice())
        await flush()
        expect(host.querySelector('[data-bancos-draft]')).toBeNull()
        expect(host.querySelector('[data-bancos-invoice]')).not.toBeNull()
        expect(problem()).toContain('Esa factura ya no está abierta')
      })

      it('a lost draft answer the books kept shows the draft, not an error', async () => {
        serve(withInvoice(), () => withDraft(), {
          crear_pago: async () => {
            throw new TypeError('Failed to fetch')
          },
        })
        mount()
        await flush()
        host.querySelector('[data-bancos-crear-pago]').click()
        await flush()
        expect(problem()).toBe('')
        const card = host.querySelector('[data-bancos-draft]')
        expect(card.hasAttribute('data-bancos-guardando')).toBe(false)
        expect(
          host.querySelector('[data-bancos-confirmar-pago]'),
        ).not.toBeNull()
      })

      it('«Confirmar cobro» says it confirms at the tap, then shows the books’ movement', async () => {
        const answer = pending()
        const PAID = {
          doctype: 'Payment Entry',
          name: DRAFT.name,
          word: 'Cobro',
          party: 'Laura S.A.',
          amount: 190,
          apply_amount: 190,
          reason: 'Referencia e importe exactos; misma cuenta.',
          suggested: true,
        }
        serve(withDraft(), () => detail({ candidates: [PAID] }), {
          confirmar_pago: () => answer.promise,
        })
        mount()
        await flush()
        host.querySelector('[data-bancos-confirmar-pago]').click()
        await nextTick()
        const card = host.querySelector('[data-bancos-draft]')
        // the asked state, never «Conciliado» before the books say so
        expect(card.textContent).toContain('Confirmando cobro…')
        expect(card.hasAttribute('data-bancos-guardando')).toBe(true)
        expect(host.querySelector('[data-bancos-matched]')).toBeNull()
        // the card keeps its buttons in view, and a second tap sends nothing
        const confirm = host.querySelector('[data-bancos-confirmar-pago]')
        expect(confirm.parentElement.classList.contains('invisible')).toBe(
          false,
        )
        confirm.click()
        await nextTick()
        expect(calls('confirmar_pago')).toHaveLength(1)
        // the books answer the sheet's own reach
        expect(calls('confirmar_pago')[0][1].scope).toBe('near')
        answer.resolve(detail({ candidates: [PAID] }))
        await flush()
        expect(host.querySelector('[data-bancos-draft]')).toBeNull()
        expect(
          host.querySelector('[data-bancos-suggested]').textContent,
        ).toContain('Laura S.A.')
        expect(calls('movimiento')).toHaveLength(1)
      })

      it('a lost confirm answer reads the movement: confirmed after all means no error', async () => {
        const read = pending()
        serve(withDraft(), () => read.promise, {
          confirmar_pago: async () => {
            throw new TypeError('Failed to fetch')
          },
        })
        mount()
        await flush()
        host.querySelector('[data-bancos-confirmar-pago]').click()
        await flush()
        expect(problem()).toBe('')
        expect(host.querySelector('[data-bancos-draft]').textContent).toContain(
          'Confirmando cobro…',
        )
        read.resolve(detail({ candidates: [] }))
        await flush()
        expect(problem()).toBe('')
        expect(host.querySelector('[data-bancos-draft]')).toBeNull()
      })
    })

    it('a server traceback never reaches the worker', async () => {
      state.call.mockRejectedValue({
        messages: ['Traceback (most recent call last): …'],
      })
      mount()
      await flush()
      expect(host.querySelector('[data-bancos-problem]').textContent).toContain(
        'Revisa tu conexión',
      )
    })
  })
})

// Bancos conectados (syncfy_connector inside Bancos), retired: a bank login
// reads as its state and what it brought; the shell only reads it (no
// «Conectar», no Syncfy window, no step), while the connector is off the
// logins are history, and Bancos says how the bank's movements arrive instead.
describe('bancosConectados', () => {
  beforeAll(() => useStubs('bancosConectados'))

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  const LOGIN = {
    name: 'cred-1',
    title: 'BBVA · ana',
    bank: 'BBVA',
    user: 'usuario ana',
    kind: 'Bank',
    kind_word: 'Banco',
    status: 'Needs attention',
    word: 'Hay que reconectar',
    tone: 'needs',
    step: 'reconnect',
    detail:
      'La institución rechazó el acceso. Reconecta y revisa usuario y contraseña.',
    asks_code: false,
    ready_at: '',
    refreshed_at: '',
    pulled_at: '',
    feeds_contador: false,
    company: 'Grupo Doco',
    enabled: true,
    accounts: [
      {
        name: 'acc-1',
        label: 'Cuenta de cheques',
        last4: '1234',
        type: 'Checking',
        currency: 'MXN',
        balance: 1500,
        cuenta: 'BBVA Debito - BBVA',
        cuenta_label: 'BBVA Debito',
        linked: true,
        contador: false,
        waiting: { revisar: 1, sin_enlazar: 0 },
      },
      {
        name: 'acc-2',
        label: 'Tarjeta oro',
        last4: '9876',
        type: 'Credit Card',
        currency: 'MXN',
        balance: -300,
        cuenta: null,
        cuenta_label: '',
        linked: false,
        contador: false,
        waiting: { revisar: 0, sin_enlazar: 12 },
      },
    ],
  }

  const REVISAR = [
    {
      name: 'mov-1',
      account: 'acc-1',
      date: '2026-11-06',
      title: 'Transferencia recibida',
      detail: 'Mercado Pago',
      amount: 190,
      currency: 'MXN',
      removed: false,
      reason: 'El movimiento está en USD pero la cuenta contable está en MXN.',
    },
    {
      name: 'mov-2',
      account: 'acc-1',
      date: '2026-11-05',
      title: 'Pago con tarjeta',
      detail: '',
      amount: -80,
      currency: 'MXN',
      removed: false,
      contador: true,
      reason: 'Contador detuvo este lote para revisarlo.',
    },
  ]

  describe('bancos conectados words', () => {
    it('names the bank of a login and the logins that need the person', () => {
      expect(conexionBank({ title: 'Acme Bank · t**t' })).toBe('Acme Bank')
      expect(needsChipText([])).toBe('')
      expect(
        needsChipText([
          { title: 'Acme Bank · t**t', word: 'Hay que reconectar' },
        ]),
      ).toBe('Acme Bank: hay que reconectar')
      expect(
        needsChipText([{ title: '', word: 'No se pudo sincronizar' }]),
      ).toBe('No se pudo sincronizar')
      expect(needsChipText([{ title: 'A' }, { title: 'B' }])).toBe(
        '2 conexiones necesitan atención',
      )
    })

    it('names a login by its bank, and says who logs in only to tell two apart', () => {
      const a = { name: 'a', bank: 'Acme Bank', user: 'usuario t**t' }
      const b = { name: 'b', bank: 'Acme Bank', user: 'usuario m**a' }
      const c = { name: 'c', bank: 'BBVA', user: 'usuario a**a' }
      expect(conexionName(a, [a, c])).toBe('Acme Bank')
      expect(conexionName(a, [a, b, c])).toBe('Acme Bank, usuario t**t')
      // The same user twice at one bank: the user tells nothing apart.
      expect(conexionName(a, [a, { ...a, name: 'a2' }])).toBe('Acme Bank')
      expect(conexionFullName(c)).toBe('BBVA, usuario a**a')
      // An older server sends only the connector's title.
      expect(conexionName({ name: 'x', title: 'Acme Bank · t**t' })).toBe(
        'Acme Bank',
      )
      expect(conexionFullName({ title: '' })).toBe('Conexión')
    })

    it('reads two names of one account as the same', () => {
      expect(sameAccountName('ACME Checking', 'ACME Checking ••0001')).toBe(
        true,
      )
      expect(sameAccountName('Débito BBVA', 'debito-bbva')).toBe(true)
      expect(sameAccountName('BBVA Debito', 'Cuenta de cheques ••1234')).toBe(
        false,
      )
      expect(sameAccountName('', '')).toBe(false)
    })

    it('gives the reason on the list when the chip already shows the state', () => {
      const now = new Date(2026, 10, 7, 14, 0, 0)
      const refused = {
        tone: 'needs',
        word: 'Hay que reconectar',
        detail: 'La institución rechazó el acceso.',
        refreshed_at: '2026-11-07 12:00:00',
      }
      expect(conexionListLine(refused, now)).toBe(
        'La institución rechazó el acceso.',
      )
      expect(conexionListLine({ ...refused, detail: '' }, now)).toMatch(
        /^Actualizada hace 2 h/,
      )
      expect(conexionListLine({ tone: 'busy', word: 'Conectando' }, now)).toBe(
        'Conectando',
      )
    })

    it('reads a working login by its freshness and any other by its state', () => {
      const now = new Date(2026, 10, 7, 14, 0, 0)
      expect(
        conexionLine(
          {
            tone: 'ok',
            word: 'Conectada',
            refreshed_at: '2026-11-07 12:00:00',
          },
          now,
        ),
      ).toMatch(/^Actualizada hace 2 h/)
      expect(conexionLine({ tone: 'needs', word: 'Pide un código' }, now)).toBe(
        'Pide un código',
      )
    })

    it('names an account without repeating the bank its header names', () => {
      const login = { title: 'Acme Bank · t**t' }
      expect(
        syncfyAccountTitle(
          { label: 'Acme Bank · ACME Checking · ••0001', last4: '0001' },
          login,
        ),
      ).toBe('ACME Checking ••0001')
      expect(
        syncfyAccountTitle(
          { label: 'Cuenta de cheques', last4: '1234' },
          login,
        ),
      ).toBe('Cuenta de cheques ••1234')
      expect(syncfyAccountTitle({ label: '' }, login)).toBe('Cuenta')
    })

    it('tells two logins at one bank apart by the code one asks', () => {
      const now = new Date(2026, 10, 7, 14, 0, 0)
      expect(
        conexionLine(
          {
            tone: 'ok',
            word: 'Conectada',
            asks_code: true,
            refreshed_at: '2026-11-07 13:00:00',
          },
          now,
        ),
      ).toMatch(/^Pide código, actualizada hace 1 h$/)
    })

    it('adds up what waits for the person, in words', () => {
      expect(waitingOf(LOGIN)).toEqual({ revisar: 1, sin_enlazar: 12 })
      expect(waitingText(waitingOf(LOGIN))).toBe(
        '1 por revisar, 12 esperan una cuenta',
      )
      expect(waitingText({ revisar: 0, sin_enlazar: 1 })).toBe(
        '1 espera una cuenta',
      )
      expect(waitingText({})).toBe('')
      expect(waitingText({ revisar: 1200, sin_enlazar: 7562 })).toBe(
        '1,200 por revisar, 7,562 esperan una cuenta',
      )
    })

    it('says on the list how many accounts are unlinked and what they hold back', () => {
      const bbva = {
        accounts: [
          {
            name: 'deb',
            linked: false,
            type: 'Checking',
            waiting: { sin_enlazar: 80 },
          },
          {
            name: 'oro',
            linked: false,
            type: 'Credit Card',
            waiting: { sin_enlazar: 16 },
          },
          { name: 'sat', linked: false, type: 'Tax' },
        ],
      }
      expect(unlinkedText(bbva, 96)).toBe(
        '2 cuentas sin enlazar: 96 movimientos esperan',
      )
      expect(unlinkedText({ accounts: [bbva.accounts[0]] }, 1)).toBe(
        '1 cuenta sin enlazar: 1 movimiento espera',
      )
    })

    it('no longer carries a way to open Syncfy or act on a login', () => {
      for (const gone of [
        'syncfy',
        'stepLabel',
        'askText',
        'readyText',
        'jobOf',
        'QUE_CONECTAS',
      ])
        expect(conectados[gone]).toBeUndefined()
    })
  })

  describe('ConexionDetalle', () => {
    let host, app
    beforeEach(() => {
      state2.call.mockReset()
      state2.route = { query: {}, params: {} }
      host = document.createElement('div')
      document.body.appendChild(host)
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
    })
    const mount = (can, conexion = LOGIN) => {
      state2.call.mockImplementation(async (method) => {
        if (method === 'crm.api.bancos.conexion')
          return { conexion, revisar: REVISAR, can }
        return {}
      })
      app = createApp({
        render: () => h(ConexionDetalle, { name: 'cred-1' }),
      })
      app.mount(host)
    }
    const HISTORY = {
      ...LOGIN,
      enabled: false,
      word: 'Ya no se sincroniza',
      tone: 'off',
      step: null,
      detail:
        'Syncfy ya no se usa. Lo que trajo se queda en tus cuentas; los movimientos nuevos llegan con los avisos del banco o con el estado de cuenta.',
      refreshed_at: '2026-11-20 19:07:25',
    }

    it('reads a login as history while the connector is off, with nothing to tap', async () => {
      mount({ conectados: true, conectar: false, contador: false }, HISTORY)
      await flush()
      expect(host.querySelector('h1').textContent).toBe('BBVA')
      expect(
        host.querySelector('[data-bancos-conexion-estado]').textContent.trim(),
      ).toBe('Ya no se sincroniza')
      expect(host.textContent).toContain('Syncfy ya no se usa.')
      // no last refresh, no step, no link, no retry: only what it brought
      expect(host.textContent).not.toContain('Actualizada')
      expect(host.querySelectorAll('button')).toHaveLength(0)
      expect(host.querySelector('[data-bancos-conexion-escritorio]')).toBeNull()
      const rows = [...host.querySelectorAll('[data-syncfy-account]')]
      expect(
        rows.map((r) => r.querySelector('[data-title]').textContent),
      ).toEqual(['Cuenta de cheques ••1234', 'Tarjeta oro ••9876'])
      expect(rows[1].querySelector('[data-subtitle]').textContent).toBe(
        'Sin enlazar, 12 movimientos no entraron a Bancos',
      )
      expect(host.textContent).not.toContain('Enlazar')
      expect(
        host.querySelector('[data-syncfy-movimiento="mov-1"]').textContent,
      ).toContain('está en USD')
      // the page never calls the connector
      expect(
        state2.call.mock.calls.every(([m]) => m === 'crm.api.bancos.conexion'),
      ).toBe(true)
    })

    it('sends a manager to the Desk form while the connector still runs', async () => {
      mount({ conectados: true, conectar: true })
      await flush()
      const desk = host.querySelector('[data-bancos-conexion-escritorio]')
      expect(desk.getAttribute('href')).toBe('/app/syncfy-connection/cred-1')
      expect(desk.textContent).toContain('Administrar en el escritorio')
      expect(host.querySelector('[data-bancos-conexion-paso]')).toBeNull()
      expect(host.querySelector('[data-bancos-conexion-acciones]')).toBeNull()
      expect(host.querySelectorAll('button')).toHaveLength(0)
    })

    it('does not repeat the name of an account created from this one', async () => {
      const [first, second] = LOGIN.accounts
      mount(
        { conectados: true, conectar: false },
        {
          ...LOGIN,
          accounts: [
            { ...first, cuenta_label: 'Cuenta de cheques' },
            {
              ...second,
              cuenta_label: 'Tarjeta Oro',
              linked: true,
              contador: true,
            },
          ],
        },
      )
      await flush()
      const lines = [
        ...host.querySelectorAll('[data-syncfy-account] [data-subtitle]'),
      ]
      expect(lines.map((l) => l.textContent)).toEqual([
        'Llega a su cuenta en Bancos, 1 por revisar',
        'Llega a su cuenta en Bancos (Contador)',
      ])
    })

    it('sends a movement Contador held to Contador, and nothing else is a button', async () => {
      mount({ conectados: true, conectar: false, contador: true })
      await flush()
      const row = host.querySelector('[data-syncfy-movimiento="mov-2"]')
      const link = row.querySelector('[data-bancos-revisar-contador]')
      expect(link.textContent.trim()).toBe('Revisar en Contador')
      expect(link.getAttribute('href')).toBe('/contador/bancos')
      expect(host.querySelectorAll('button')).toHaveLength(0)
    })

    it('tells someone without Contador whom to ask about a movement Contador held', async () => {
      mount({ conectados: true, conectar: false, contador: false })
      await flush()
      const row = host.querySelector('[data-syncfy-movimiento="mov-2"]')
      expect(row.querySelector('[data-bancos-revisar-contador]')).toBeNull()
      expect(
        row
          .querySelector('[data-bancos-revisar-contador-pide]')
          .textContent.trim(),
      ).toBe('Se revisa en Contador. Pide al área de contabilidad que lo vea.')
    })
  })

  describe('ConexionesSeccion', () => {
    let host, app
    beforeEach(() => {
      state2.call.mockReset()
      state2.replace.mockReset()
      state2.route = { query: {}, params: {} }
      host = document.createElement('div')
      document.body.appendChild(host)
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
    })
    const OK = {
      ...LOGIN,
      name: 'cred-2',
      title: 'Banorte · ana',
      bank: 'Banorte',
      status: 'Connected',
      word: 'Conectada',
      tone: 'ok',
      step: 'sync',
      refreshed_at: '',
      accounts: [],
    }
    const OFF = {
      ...OK,
      name: 'cred-3',
      title: 'HSBC · ana',
      bank: 'HSBC',
      word: 'Desconectada',
      tone: 'off',
    }
    let reported
    const mount = (can, conexiones = [LOGIN, OK, OFF], enabled = true) => {
      reported = []
      state2.call.mockResolvedValue({ enabled, conexiones, can })
      app = createApp({
        render: () =>
          h(ConexionesSeccion, {
            company: 'Grupo Doco',
            can,
            onNeeds: (list) => reported.push(list.map((c) => c.name)),
          }),
      })
      app.mount(host)
    }
    const history = (c) => ({
      ...c,
      word: 'Ya no se sincroniza',
      tone: 'off',
      step: null,
    })

    it('reports the logins that need the person, for the chip on the total', async () => {
      mount({ conectados: true, conectar: true })
      await flush()
      expect(reported.at(-1)).toEqual(['cred-1'])
      app.unmount()
      expect(reported.at(-1)).toEqual([])
    })

    it('lists the logins, flags the one that needs the person, folds the off ones', async () => {
      mount({ conectados: true, conectar: true })
      await flush()
      expect(state2.call).toHaveBeenCalledWith('crm.api.bancos.conexiones', {
        company: 'Grupo Doco',
      })
      const rows = [...host.querySelectorAll('[data-conexion]')]
      expect(rows.map((r) => r.dataset.conexion)).toEqual(['cred-1', 'cred-2'])
      expect(rows[0].querySelector('[data-conexion-aviso]').textContent).toBe(
        'Hay que reconectar',
      )
      expect(
        host.querySelector('[data-bancos-conexiones-apagadas]').textContent,
      ).toContain('Desconectadas')
      expect(host.textContent).not.toContain('HSBC')
    })

    it('never offers to connect a bank, to a manager or anyone else', async () => {
      for (const can of [
        { conectados: true, conectar: true },
        { conectados: true, conectar: false },
      ]) {
        mount(can, [])
        await flush()
        expect(host.querySelector('[data-bancos-conectar-fila]')).toBeNull()
        expect(host.querySelector('[data-bancos-conexiones-invita]')).toBeNull()
        expect(host.textContent).not.toContain('Conectar')
        app.unmount()
      }
      app = null
    })

    it('lists what Syncfy brought as history while the connector is off', async () => {
      mount(
        { conectados: true, conectar: false },
        [history(LOGIN), history(OK), history(OFF)],
        false,
      )
      await flush()
      expect(host.querySelector('h2').textContent.trim()).toBe(
        'Lo que trajo Syncfy',
      )
      expect(
        host.querySelector('[data-bancos-conexiones-historial]').textContent,
      ).toContain('Ya no se sincroniza')
      // every login stays listed (none folded) and opens its read-only page
      const rows = [...host.querySelectorAll('[data-conexion]')]
      expect(rows.map((r) => r.dataset.conexion)).toEqual([
        'cred-1',
        'cred-2',
        'cred-3',
      ])
      expect(JSON.parse(rows[0].querySelector('[data-to]').dataset.to)).toEqual(
        {
          name: 'BancoConexion',
          params: { conexion: 'cred-1' },
          query: {},
        },
      )
      expect(host.querySelector('[data-conexion-aviso]')).toBeNull()
      expect(host.querySelector('[data-bancos-conexiones-apagadas]')).toBeNull()
      expect(reported.at(-1)).toEqual([])
    })

    it('shows no history section for a company Syncfy brought nothing for', async () => {
      mount({ conectados: true, conectar: false }, [], false)
      await flush()
      expect(state2.call).toHaveBeenCalled()
      expect(host.querySelector('[data-bancos-conexiones]')).toBeNull()
    })

    it('names each login by its bank, and two at one bank by who logs in', async () => {
      const TWIN = { ...LOGIN, name: 'cred-4', user: 'usuario m**a' }
      mount({ conectados: true, conectar: true }, [LOGIN, OK])
      await flush()
      const titles = () =>
        [...host.querySelectorAll('[data-conexion] [data-title]')].map(
          (t) => t.textContent,
        )
      expect(titles()).toEqual(['BBVA', 'Banorte'])
      app.unmount()
      mount({ conectados: true, conectar: true }, [LOGIN, TWIN, OK])
      await flush()
      expect(titles()).toEqual([
        'BBVA, usuario ana',
        'BBVA, usuario m**a',
        'Banorte',
      ])
    })

    it('stays out of the page where there are no logins to read', async () => {
      mount({ conectados: false, conectar: false })
      await flush()
      expect(host.querySelector('[data-bancos-conexiones]')).toBeNull()
      expect(state2.call).not.toHaveBeenCalled()
    })
  })

  describe('CuentasLista', () => {
    let host, app
    beforeEach(() => {
      state2.call.mockReset()
      state2.push.mockReset()
      state2.route = { query: { empresa: 'Grupo Doco' }, params: {} }
      host = document.createElement('div')
      document.body.appendChild(host)
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
    })
    const SECOND = {
      ...LOGIN,
      name: 'cred-9',
      title: 'Banorte · ana',
      bank: 'Banorte',
    }
    const mount = (conexiones, can = {}) => {
      state2.call.mockImplementation(async (method) => {
        if (method === 'crm.api.bancos.cuentas')
          return {
            company: 'Grupo Doco',
            empresas: ['Grupo Doco'],
            currency: 'MXN',
            total: 1500,
            pending: 3,
            cards: [],
            can: {
              conectados: true,
              conectar: true,
              catalogo: false,
              ...can,
            },
          }
        if (method === 'crm.api.bancos.conexiones')
          return { enabled: true, conexiones, can: { conectar: true } }
        if (method === 'crm.api.bancos.avisos_resumen') return {}
        return {}
      })
      app = createApp({ render: () => h(CuentasLista) })
      app.mount(host)
    }
    const settle = async () => {
      await flush()
      await new Promise((resolve) => setTimeout(resolve, 0))
      await flush()
    }

    it('brings a login that needs the person up to the total and opens it', async () => {
      mount([LOGIN])
      await settle()
      expect(host.querySelector('[data-bancos-pending]').textContent).toContain(
        '3 movimientos por explicar',
      )
      const chip = host.querySelector('[data-bancos-conexion-aviso]')
      expect(chip.textContent.trim()).toBe('BBVA: hay que reconectar')
      chip.click()
      expect(state2.push).toHaveBeenCalledWith({
        name: 'BancoConexion',
        params: { conexion: 'cred-1' },
        query: { empresa: 'Grupo Doco' },
      })
    })

    it('counts several and shows nothing when every login works', async () => {
      mount([LOGIN, SECOND])
      await settle()
      expect(
        host.querySelector('[data-bancos-conexion-aviso]').textContent.trim(),
      ).toBe('2 conexiones necesitan atención')
      app.unmount()
      mount([{ ...LOGIN, tone: 'ok', word: 'Conectada' }])
      await settle()
      expect(host.querySelector('[data-bancos-conexion-aviso]')).toBeNull()
    })

    it('says how the bank arrives: notices, statements by mail, an upload', async () => {
      mount([], { conectados: false, conectar: false, estados: true })
      await settle()
      const section = host.querySelector('[data-bancos-como-llega]')
      expect(section.querySelector('h2').textContent.trim()).toBe(
        'Cómo llega tu banco',
      )
      const mail = section.querySelector('[data-bancos-estados-correo]')
      const upload = section.querySelector('[data-bancos-subir-estado]')
      expect(mail.textContent).toContain('Estados de cuenta por correo')
      expect(upload.textContent).toContain('Subir un estado de cuenta')
      for (const row of [mail, upload])
        expect(row.querySelector('[href]').getAttribute('href')).toBe(
          '/contador/bancos?tab=fuentes',
        )
      expect(host.textContent).not.toContain('Conectar un banco')
      expect(host.textContent).not.toContain('Syncfy')
    })

    it('leaves the section out where the plan has no bank automation', async () => {
      mount([], {
        conectados: false,
        conectar: false,
        estados: false,
        avisos: false,
      })
      await settle()
      expect(host.querySelector('[data-bancos-como-llega]')).toBeNull()
    })
  })
})

// Cuadre (Bancos, Shell DD19): «¿Cuadra con el banco?» says the two balances,
// the difference and its reasons in the worker's words, and links the pairs it
// found with one tap; what the engine refuses stays on the sheet, in words.
describe('bancosCuadre', () => {
  beforeAll(() => useStubs('bancosCuadre'))

  const NOW = new Date(2026, 10, 16, 12, 0, 0)

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  function debito(extra = {}) {
    return {
      cuenta: 'BBVA Debito - BBVA Mexico',
      kind: 'banco',
      currency: 'MXN',
      as_of: '2026-11-16',
      bank: 4663.09,
      bank_at: '2026-11-16 09:37:31',
      bank_source: 'conexion',
      books: -755,
      difference: 5418.09,
      agrees: false,
      start: '2026-09-02',
      first: '2026-03-21',
      holes: ['2026-05', '2026-06', '2026-07', '2026-08'],
      behind: false,
      before: { count: 24, from: '2026-03-21', to: '2026-04-18' },
      opening: { bank: -1200, books: 2200 },
      lines: [
        { key: 'pares', count: 2, amount: 3260, effect: 0 },
        { key: 'solo_banco', count: 70, amount: 8093.55, effect: 8093.55 },
        { key: 'solo_libros', count: 12, amount: -725.46, effect: 725.46 },
        { key: 'antes', count: 0, amount: -3400, effect: -3400 },
      ],
      pairs: [
        {
          movimiento: {
            name: 'ACC-BTN-2026-00437',
            date: '2026-10-07',
            amount: -385,
            title: 'CellCity',
            detail: 'Transferencia enviada',
          },
          registro: {
            doctype: 'Payment Entry',
            name: 'ACC-PAY-2026-00182',
            date: '2026-10-07',
            amount: -385,
            word: 'Pago',
            party: 'CellCity',
            matchable: true,
          },
          ligable: true,
        },
        {
          movimiento: {
            name: 'ACC-BTN-2026-00403',
            date: '2026-09-11',
            amount: 1920,
            title: 'Transferencia recibida',
            detail: '',
          },
          registro: {
            doctype: 'Sales Invoice',
            name: 'ACC-SINV-2026-03260',
            date: '2026-09-11',
            amount: 1920,
            word: 'Venta',
            party: 'Jesús Díaz',
            matchable: false,
          },
          ligable: false,
        },
      ],
      pairs_total: 2,
      only_bank: [],
      only_bank_total: 70,
      only_books: [],
      only_books_total: 12,
      conexion: null,
      can: { ligar: true, conectar: true },
      engine: 'contador',
      ...extra,
    }
  }

  describe('cuadre words', () => {
    it('names the months without bank movements', () => {
      expect(
        monthsText(['2026-05', '2026-06', '2026-07', '2026-08'], NOW),
      ).toBe('mayo, junio, julio y agosto')
      expect(monthsText(['2025-12', '2026-01'], NOW)).toBe(
        'diciembre 2025 y enero 2026',
      )
      expect(monthsText(['2025-07'], NOW)).toBe('julio 2025')
      expect(monthsText([], NOW)).toBe('')
    })

    it('says whether the books agree with the bank', () => {
      expect(differenceText(0.001, 'MXN')).toBe('Cuadra con el banco')
      expect(differenceText(-6745.09, 'MXN')).toMatch(
        /^No cuadra por \$6,745\.09$/,
      )
      expect(differenceText(null, 'MXN')).toBe('')
    })

    it('reads the reasons in the order they get fixed', () => {
      const rows = cuadreRows(debito(), NOW)
      expect(rows.map((r) => r.key)).toEqual([
        'pares',
        'solo_banco',
        'solo_libros',
        'antes',
      ])
      expect(rows[0].title).toBe('2 movimientos ya están en tus libros')
      expect(rows[0].amount).toBeNull()
      expect(rows[1].title).toBe('70 movimientos del banco sin registrar')
      expect(rows[2].title).toBe('12 registros sin movimiento del banco')
      expect(rows[3].title).toBe('Antes del 2 sep')
      expect(rows[3].detail).toContain(
        '24 movimientos sueltos del 21 mar al 18 abr',
      )
    })

    it('a card speaks of charges and payments', () => {
      const rows = cuadreRows(
        debito({
          kind: 'tarjeta',
          lines: [{ key: 'solo_banco', count: 1, amount: 99, effect: 99 }],
        }),
        NOW,
      )
      expect(rows[0].title).toBe('1 cargo o pago de la tarjeta sin registrar')
    })

    it('only payments and journal entries are linked from the shell', () => {
      expect(linkable(debito().pairs)).toEqual([
        {
          movimiento: 'ACC-BTN-2026-00437',
          doctype: 'Payment Entry',
          name: 'ACC-PAY-2026-00182',
        },
      ])
    })
  })

  describe('CuadreSheet', () => {
    let host, app
    beforeEach(() => {
      state3.call.mockReset()
      state3.openAssistant.mockReset()
      host = document.createElement('div')
      document.body.appendChild(host)
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
    })
    const mount = () => {
      const events = { ver: [], changed: 0, open: [] }
      app = createApp({
        render: () =>
          h(CuadreSheet, {
            open: true,
            cuenta: 'BBVA Debito - BBVA Mexico',
            label: 'BBVA Débito',
            onVer: (e) => events.ver.push(e),
            onChanged: () => events.changed++,
            'onUpdate:open': (v) => events.open.push(v),
          }),
      })
      app.mount(host)
      return events
    }

    it('shows both balances, the difference and its reasons', async () => {
      state3.call.mockResolvedValue(debito())
      mount()
      await flush()
      expect(state3.call).toHaveBeenCalledWith('crm.api.bancos_cuadre.cuadre', {
        cuenta: 'BBVA Debito - BBVA Mexico',
      })
      const cifras = host.querySelector(
        '[data-bancos-cuadre-cifras]',
      ).textContent
      expect(cifras).toContain('En el banco')
      expect(cifras).toContain('$4,663.09')
      expect(cifras).toContain('−$755.00')
      expect(
        host
          .querySelector('[data-bancos-cuadre-diferencia]')
          .textContent.trim(),
      ).toMatch(/^\+\$5,418\.09$/)
      expect(host.querySelector('h3').textContent.trim()).toBe(
        'Por qué no cuadra',
      )
      expect(
        host.querySelector('[data-bancos-cuadre-huecos]').textContent,
      ).toContain('mayo, junio, julio y agosto')
      // A synced balance needs no typing.
      expect(host.querySelector('[data-bancos-cuadre-saldo]')).toBeNull()
    })

    it('links the pairs the engine can link, and says what it refused', async () => {
      state3.call.mockImplementation(async (method) => {
        if (method.endsWith('.cuadre')) return debito()
        if (method.endsWith('.ligar'))
          return {
            ligados: [
              { movimiento: 'ACC-BTN-2026-00437', name: 'ACC-PAY-2026-00182' },
            ],
            rechazados: [],
          }
      })
      const events = mount()
      await flush()
      host.querySelector('[data-bancos-cuadre-pares]').click()
      await flush()
      const lista = host.querySelector('[data-bancos-cuadre-lista]')
      expect(lista.textContent).toContain('CellCity')
      expect(lista.textContent).toContain('Aún no se puede ligar desde aquí')
      const button = host.querySelector('[data-bancos-cuadre-ligar]')
      expect(button.textContent).toBe('Ligar 1 movimiento')
      button.click()
      await flush()
      const [method, args] = state3.call.mock.calls.find(([m]) =>
        m.endsWith('.ligar'),
      )
      expect(method).toBe('crm.api.bancos_cuadre.ligar')
      expect(JSON.parse(args.pares)).toEqual([
        {
          movimiento: 'ACC-BTN-2026-00437',
          doctype: 'Payment Entry',
          name: 'ACC-PAY-2026-00182',
        },
      ])
      expect(lista.textContent).toContain('Ligado')
      expect(lista.textContent).not.toContain('ACC-PAY')
      expect(host.textContent).toContain('1 ligado')
      expect(host.querySelector('[data-bancos-cuadre-ligar]')).toBeNull()
      expect(events.changed).toBe(1)
    })

    it('a refused link stays on its row in words', async () => {
      state3.call.mockImplementation(async (method) => {
        if (method.endsWith('.cuadre')) return debito()
        if (method.endsWith('.ligar'))
          return {
            ligados: [],
            rechazados: [
              {
                movimiento: 'ACC-BTN-2026-00437',
                name: 'ACC-PAY-2026-00182',
                message: 'El mes de octubre está cerrado.',
              },
            ],
          }
      })
      const events = mount()
      await flush()
      host.querySelector('[data-bancos-cuadre-pares]').click()
      await flush()
      host.querySelector('[data-bancos-cuadre-ligar]').click()
      await flush()
      expect(host.textContent).toContain('El mes de octubre está cerrado.')
      expect(host.textContent).toContain('1 no se pudo')
      // A refused pair is not offered again.
      expect(host.querySelector('[data-bancos-cuadre-ligar]')).toBeNull()
      expect(events.changed).toBe(0)
    })

    it('without a bank figure the person types it and compares', async () => {
      state3.call.mockImplementation(async (method, args) => {
        if (args.saldo_banco)
          return debito({
            bank: 12000,
            bank_source: 'escrito',
            bank_at: null,
            difference: 12755,
          })
        return debito({
          bank: null,
          bank_source: null,
          difference: null,
          opening: null,
        })
      })
      mount()
      await flush()
      expect(host.querySelector('h3').textContent.trim()).toBe(
        'Lo que falta ligar o registrar',
      )
      const input = host.querySelector('#cuadre-saldo')
      input.value = '12,000'
      input.dispatchEvent(new Event('input'))
      await flush()
      host
        .querySelector('[data-bancos-cuadre-saldo]')
        .dispatchEvent(new Event('submit'))
      await flush()
      expect(state3.call).toHaveBeenLastCalledWith(
        'crm.api.bancos_cuadre.cuadre',
        {
          cuenta: 'BBVA Debito - BBVA Mexico',
          saldo_banco: '12,000',
        },
      )
      expect(
        host.querySelector('[data-bancos-cuadre-cifras]').textContent,
      ).toContain('lo escribiste tú')
    })

    it('hands the bank-only movements to the assistant', async () => {
      state3.call.mockResolvedValue(debito())
      state3.openAssistant.mockResolvedValue(true)
      const events = mount()
      await flush()
      host.querySelector('[data-bancos-cuadre-asistente]').click()
      // The assistant module loads on the tap.
      await vi.waitFor(() => expect(events.open).toEqual([false]))
      expect(state3.openAssistant).toHaveBeenCalledWith({
        text: 'Explícame los movimientos del banco sin registrar de BBVA Débito y ayúdame a registrarlos.',
        send: true,
      })
    })

    it('a server traceback never reaches the worker', async () => {
      state3.call.mockRejectedValue(
        new Error('Traceback (most recent call last)'),
      )
      mount()
      await flush()
      expect(
        host.querySelector('[data-bancos-problem]').textContent.trim(),
      ).toBe('Revisa tu conexión e inténtalo de nuevo.')
    })
  })
})

// Statements by mail and by upload on an account (Bancos › cuenta): «Subir
// estado» sends the file to that account, «Cómo llega» opens the channel
// sheet, and the words each line reads as. Server: emc fiscal/banking/estados.
describe('bancosEstados', () => {
  beforeAll(() => useStubs('bancosEstados'))

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  const header = (over = {}) => ({
    cuenta: 'BBVA Oro',
    kind: 'tarjeta',
    label: 'BBVA Oro 4190',
    company: 'Mi Empresa',
    currency: 'MXN',
    balance: -1200,
    pending: 0,
    reconcilable: true,
    ...over,
  })

  function server({ can = { estados: true, saldos: false } } = {}) {
    state4.call.mockImplementation(async (method, args) => {
      if (method.endsWith('.cuenta')) return { header: header(), can }
      if (method.endsWith('.movimientos'))
        return { rows: [], readable: true, vista: 'banco', next: null }
      if (method.endsWith('estados.canal'))
        return {
          canal: { activo: false, aviso_dias: 5 },
          conexion: null,
          buzones: [],
          senales: [],
          ultimo_estado: null,
        }
      if (method.endsWith('estados.subir_estado'))
        return { name: 'IMP-1', status: 'Received', source_name: args.filename }
      return {}
    })
  }

  describe('the account page', () => {
    let app, host
    beforeEach(() => {
      state4.call.mockReset()
      state4.query = {}
      host = document.createElement('div')
      document.body.appendChild(host)
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
    })
    const mount = async () => {
      app = createApp({
        render: () => h(CuentaDetalle, { cuenta: 'BBVA Oro' }),
      })
      app.mount(host)
      await flush()
    }

    it('offers «Subir estado» and «Cómo llega» to who handles statements', async () => {
      server()
      await mount()
      expect(
        host.querySelector('[data-bancos-subir-estado]').textContent,
      ).toContain('Subir estado')
      host.querySelector('[data-bancos-como-llega-cuenta]').click()
      // The sheet is an async component: it loads on its first open, and asks
      // for the channel once it has.
      const canal = await vi.waitFor(
        () => {
          const call = state4.call.mock.calls.find(([m]) =>
            m.endsWith('estados.canal'),
          )
          if (!call) throw new Error('the sheet has not asked yet')
          return call
        },
        { timeout: 15000, interval: 10 },
      )
      await flush()
      expect(canal[1]).toEqual({
        company: 'Mi Empresa',
        bank_account: 'BBVA Oro',
      })
      expect(
        document.querySelector('[data-bancos-estado-canal]'),
      ).not.toBeNull()
    })

    it('hides both from who does not', async () => {
      server({ can: { estados: false } })
      await mount()
      expect(host.querySelector('[data-bancos-subir-estado]')).toBeNull()
      expect(host.querySelector('[data-bancos-como-llega-cuenta]')).toBeNull()
    })

    it('a run of «Conciliar» taps marks each row at once and reads the hero and the list once after', async () => {
      const ROW = {
        name: 'ACC-BTN-2026-00024',
        title: 'Transferencia recibida',
        detail: 'Mercado Pago',
        amount: 190,
        remaining: 190,
        currency: 'MXN',
        date: '2026-04-17',
        state: 'pendiente',
      }
      state4.query = { movimiento: ROW.name }
      state4.call.mockImplementation(async (method) => {
        if (method.endsWith('.cuenta')) return { header: header(), can: {} }
        if (method.endsWith('.movimientos'))
          return { rows: [ROW], readable: true, vista: 'banco', next: null }
        if (method.endsWith('.movimiento'))
          return {
            movement: ROW,
            candidates: [
              {
                doctype: 'Payment Entry',
                name: 'ACC-PAY-2026-00001',
                word: 'Cobro',
                party: 'Mercado Pago',
                amount: 190,
                apply_amount: 190,
                fingerprint: 'fp-1',
                reason: 'Mismo importe',
                suggested: true,
              },
            ],
            invoices: [],
            drafts: [],
            matches: [],
            blocked: [],
            can: { conciliar: true, deshacer: true, gasto: false },
            scope: 'near',
          }
        if (method.endsWith('.conciliar'))
          return {
            ok: true,
            state: 'conciliado',
            remaining: 0,
            matches: [{ word: 'Cobro', party: 'Mercado Pago', amount: 190 }],
          }
        return {}
      })
      await mount()
      const tap = await vi.waitFor(
        () => {
          const button = document.querySelector('[data-bancos-conciliar-btn]')
          if (!button) throw new Error('the sheet has not loaded yet')
          return button
        },
        { timeout: 15000, interval: 10 },
      )
      const reads = () =>
        state4.call.mock.calls.filter(
          ([m]) => m.endsWith('.cuenta') || m.endsWith('.movimientos'),
        ).length
      const before = reads()
      tap.click()
      await flush()
      // the row says it at once; the hero and the list wait for the run to end
      expect(
        host.querySelector(`[data-bancos-row="${ROW.name}"]`).textContent,
      ).toContain('Cobro · Mercado Pago')
      expect(reads()).toBe(before)
      await vi.waitFor(() => expect(reads()).toBe(before + 2), {
        timeout: 3000,
      })
    })

    it('sends the picked file to this account and says it arrived', async () => {
      server()
      await mount()
      const input = host.querySelector('[data-bancos-subir-estado] input')
      const file = new File(['%PDF-sintetico'], 'estado.pdf', {
        type: 'application/pdf',
      })
      Object.defineProperty(input, 'files', { value: [file] })
      input.dispatchEvent(new Event('change'))
      // the file is read before it goes (FileReader): on a busy machine that takes more than a tick
      const sent = () =>
        state4.call.mock.calls.find(([m]) => m.endsWith('estados.subir_estado'))
      for (let waited = 0; !sent() && waited < 3000; waited += 20) {
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      await flush()
      const upload = sent()
      expect(upload[1]).toMatchObject({
        company: 'Mi Empresa',
        bank_account: 'BBVA Oro',
        filename: 'estado.pdf',
      })
      expect(atob(upload[1].content_base64)).toBe('%PDF-sintetico')
      expect(host.querySelector('[data-bancos-subida]').textContent).toContain(
        'estado.pdf',
      )
    })
  })

  describe('words', () => {
    beforeEach(() => state4.call.mockReset())

    it('calls emc and leaves empty arguments out', async () => {
      state4.call.mockResolvedValue({})
      await estadosApi('canal', { company: 'C', bank_account: 'B', x: '' })
      expect(state4.call).toHaveBeenCalledWith(
        'erpnext_mexico_compliance.fiscal.banking.estados.canal',
        { company: 'C', bank_account: 'B' },
      )
    })

    it('names how the statement arrives, or what went wrong', () => {
      expect(canalLine({ canal: { activo: false } })).toBe('Apagado')
      expect(
        canalLine({
          canal: {
            activo: true,
            remitente: 'estados@banco.mx',
            dia_habitual: 5,
          },
        }),
      ).toBe('estados@banco.mx · llega el día 5')
      expect(
        canalLine({ canal: { activo: true, rechazo: 'Correo 11: sin firma' } }),
      ).toBe('Correo 11: sin firma')
      expect(avisosLine({ conexion: { source: 'Avisos', enabled: 1 } })).toBe(
        'Al momento',
      )
      expect(avisosLine({ conexion: null })).toBe('Apagados')
      expect(ultimoEstadoLine({ ultimo_estado: null })).toBe(
        'Aún no llega ningún estado',
      )
      // A balance only where the statement proved it (the server sends none otherwise).
      expect(
        ultimoEstadoLine({
          ultimo_estado: { hasta: '2026-11-05', saldo: null },
        }),
      ).not.toContain('saldo')
      expect(
        ultimoEstadoLine(
          { ultimo_estado: { hasta: '2026-11-05', saldo: '1250.50' } },
          'MXN',
        ),
      ).toMatch(/^Corte .* · saldo \$1,250\.50$/)
    })

    it('sends only what the sheet sets, the sender exact and lower case', () => {
      expect(
        canalValues({
          activo: true,
          buzon: 'BOX',
          remitente: ' Estados@Banco.MX ',
          autenticador: ' MX.Hosting.example ',
          dia: '5',
          avisoDias: '',
        }),
      ).toEqual({
        estado_correo: 1,
        buzon_tipo: 'Email Account',
        buzon: 'BOX',
        remitente: 'estados@banco.mx',
        asunto: '',
        autenticador: 'mx.hosting.example',
        dia_habitual: 5,
        aviso_dias: 5,
      })
      expect(splitBuzon('Archivos::CONN-1')).toEqual({
        tipo: 'Archivos',
        name: 'CONN-1',
      })
      expect(splitBuzon('BOX')).toEqual({ tipo: 'Email Account', name: 'BOX' })
      expect(acceptFormats(['.pdf', '.xml'])).toBe('.pdf,.xml')
      // A phone's picker only offers what `accept` names: RAR and 7z included.
      expect(acceptFormats()).toContain('.7z')
      expect(acceptFormats()).toContain('.rar')
    })

    it('asks for the checking server only for a mailbox of an unknown service', () => {
      const buzones = [
        { tipo: 'Email Account', name: 'GMAIL', firma: true },
        { tipo: 'Email Account', name: 'HOSTING', firma: false },
      ]
      expect(needsServer(buzones, 'Email Account::GMAIL')).toBe(false)
      expect(needsServer(buzones, 'Email Account::HOSTING')).toBe(true)
      expect(needsServer(buzones, '')).toBe(false)
    })

    it('reads a near pair as a question about the statement row', () => {
      const line = parLine(
        {
          importe: 500,
          par_diferencia: 75,
          fila: { description: 'RESTAURANTE', withdrawal: 575 },
        },
        'MXN',
      )
      expect(line.title).toContain('es esta fila del estado')
      expect(line.subtitle).toContain('RESTAURANTE')
      expect(line.subtitle).toContain('+')
    })
  })
})
