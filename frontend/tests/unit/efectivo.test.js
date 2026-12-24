import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { toast } from 'frappe-ui'
import { createApp, h, nextTick, ref, shallowReactive } from 'vue'
import CajaFuerteSheet from '@/components/efectivo/CajaFuerteSheet.vue'
import CashMap from '@/components/efectivo/CashMap.vue'
import ConteoSheet from '@/components/efectivo/ConteoSheet.vue'
import PasoSheet from '@/components/efectivo/PasoSheet.vue'
import StepHost from '@/components/efectivo/StepHost.vue'
import { cashMap } from '@/components/efectivo/efectivo'
import { PHOTO_HOLD_MS } from '@/components/efectivo/fotos'
import * as home from '@/components/efectivo/home'
import ViajeCard from '@/components/efectivo/ViajeCard.vue'
import {
  RESEND_MS,
  SETTLE_MS,
  custodyWrites,
} from '@/components/efectivo/alToque'
import {
  confirmDeposit,
  dispatchBags,
  returnFromBank,
  sealBag,
  tripStep,
  unpackBag,
} from '@/components/efectivo/steps'
import {
  coveredText,
  fullness,
  parseAmount,
  planLabel,
  starterCushion,
  takeFromText,
} from '@/components/dinero/colchon'
import Colchon from '@/pages/Colchon.vue'
import {
  durationText,
  freeText,
  missingRates,
  monthLabel,
  orderedDebts,
} from '@/components/deudas/deudas'
import Deudas from '@/pages/Deudas.vue'
import Efectivo from '@/pages/Efectivo.vue'
import EfectivoBolsa from '@/pages/EfectivoBolsa.vue'
import EfectivoCajas from '@/pages/EfectivoCajas.vue'
import {
  barras,
  diaTexto,
  fuenteMonto,
  gastoTexto,
  ritmoPct,
} from '@/components/dinero/pronostico'
import Pronostico from '@/pages/Pronostico.vue'
import { useStubs } from './helpers/mockSwitch.js'

const calls = []

let answer = async () => ({})

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      efectivo: () => ({
        call: (method, args) => {
          calls.push({ method, args })
          return answer(method, args)
        },
      }),
      efectivoCajas: () => ({
        call: (method, args) => {
          calls.push({ method, args })
          return answer(method, args)
        },
      }),
      efectivoCajaFuerte: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state.call(...args),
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
                    ...attrs,
                    disabled: props.disabled,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      efectivoViaje: async () => ({
        call: (...args) => state.call(...args),
        toast: { success: vi.fn(), error: vi.fn() },
      }),
      efectivoPagina: async () => ({
        call: (...args) => state4.call(...args),
        toast: { success: vi.fn(), error: vi.fn() },
        Button: (await import('@/components/ui/Button.vue')).default,
      }),
      cajaAbierta: () => ({
        call: async (method, args) => {
          calls.push({ method, args })
          if (method.endsWith('posting_status'))
            throw new Error('no posawesome')
          return {}
        },
      }),
      colchon: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state2.call(...args),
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
      pronostico: async () => ({
        call: (...args) => state2.call(...args),
        Button: (await import('@/components/ui/Button.vue')).default,
      }),
      deudas: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state3.call(...args),
          toast: { success: vi.fn(), error: vi.fn() },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled'],
            emits: ['click'],
            setup:
              (props, { emit, attrs, slots }) =>
              () =>
                h(
                  'button',
                  {
                    ...attrs,
                    disabled: props.disabled,
                    onClick: () => emit('click'),
                  },
                  [slots.prefix?.(), props.label],
                ),
          },
        }
      },
    },
    importOriginal,
  ),
)

const state = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('@/components/ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      efectivoCajaFuerte: async () => {
        const { h } = await import('vue')
        const { chipClass } = await import('@/components/ui/chipClass')
        return {
          // the kit's own controls, the sheet as a plain box
          Button: (await import('@/components/ui/Button.vue')).default,
          Field: (await import('@/components/ui/Field.vue')).default,
          Switch: (await import('@/components/ui/Switch.vue')).default,
          chipClass,
          BottomSheet: {
            props: ['open', 'title', 'subtitle'],
            setup:
              (p, { slots }) =>
              () =>
                p.open
                  ? h('div', { 'data-sheet': p.title }, [
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
        }
      },
      efectivoPagina: async () => {
        const { h } = await import('vue')
        const { chipClass } = await import('@/components/ui/chipClass')
        return {
          // The bar: its title and count, the docked search field and the
          // header's own actions.
          AppBar: {
            props: ['title', 'count', 'search'],
            emits: ['update:search'],
            setup:
              (p, { slots, emit }) =>
              () =>
                h('header', [
                  h('h1', { 'data-title': '' }, [
                    p.title,
                    p.count ? ` ${p.count}` : '',
                  ]),
                  h('input', {
                    'data-appbar-search': '',
                    value: p.search,
                    onInput: (e) => emit('update:search', e.target.value),
                  }),
                  slots.actions?.(),
                ]),
          },
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (p, { slots }) =>
              () =>
                p.open
                  ? h('div', { 'data-sheet': p.title }, [
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
          EmptyState: {
            props: ['title'],
            setup: (p) => () => h('div', { 'data-empty': '' }, p.title),
          },
          Fab: {
            props: ['label'],
            emits: ['click'],
            setup:
              (p, { emit }) =>
              () =>
                h(
                  'button',
                  { 'data-fab': '', onClick: () => emit('click') },
                  p.label,
                ),
          },
          Button: (await import('@/components/ui/Button.vue')).default,
          ExpandTransition: (
            await import('@/components/ui/ExpandTransition.vue')
          ).default,
          Field: (await import('@/components/ui/Field.vue')).default,
          FilterChips: (await import('@/components/ui/FilterChips.vue'))
            .default,
          ListGroup: (await import('@/components/ui/ListGroup.vue')).default,
          ListRow: (await import('@/components/ui/ListRow.vue')).default,
          StatusChip: (await import('@/components/ui/StatusChip.vue')).default,
          chipClass,
        }
      },
      colchon: async () => {
        const { h } = await import('vue')
        return {
          AppBar: { props: ['title'], setup: (p) => () => h('h1', p.title) },
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (p, { slots }) =>
              () =>
                p.open
                  ? h('div', { 'data-sheet': p.title }, [
                      h('h2', p.title),
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
        }
      },
      pronostico: async () => {
        const { h } = await import('vue')
        return {
          AppBar: {
            props: ['title'],
            setup:
              (p, { slots }) =>
              () =>
                h('header', [h('h1', p.title), slots.actions?.()]),
          },
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (p, { slots }) =>
              () =>
                p.open
                  ? h('div', { 'data-sheet': p.title }, [
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
          ChipGroup: (await import('@/components/ui/ChipGroup.vue')).default,
          ExpandTransition: (
            await import('@/components/ui/ExpandTransition.vue')
          ).default,
          Field: (await import('@/components/ui/Field.vue')).default,
          Segmented: (await import('@/components/ui/Segmented.vue')).default,
          Switch: (await import('@/components/ui/Switch.vue')).default,
        }
      },
      deudas: async () => {
        const { h } = await import('vue')
        return {
          AppBar: { props: ['title'], setup: (p) => () => h('h1', p.title) },
          EmptyState: {
            props: ['title', 'message', 'action'],
            emits: ['action'],
            setup:
              (p, { emit }) =>
              () =>
                h('div', { 'data-empty': '' }, [
                  p.title,
                  p.action
                    ? h(
                        'button',
                        {
                          'data-empty-action': '',
                          onClick: () => emit('action'),
                        },
                        p.action,
                      )
                    : null,
                ]),
          },
          Segmented: {
            props: ['modelValue', 'options', 'label'],
            emits: ['update:modelValue'],
            setup:
              (p, { emit }) =>
              () =>
                h(
                  'div',
                  { 'data-segmented': p.label },
                  p.options.map((o) =>
                    h(
                      'button',
                      {
                        'data-option': o.value,
                        onClick: () => emit('update:modelValue', o.value),
                      },
                      o.label,
                    ),
                  ),
                ),
          },
          BottomSheet: {
            props: ['open'],
            setup:
              (p, { slots }) =>
              () =>
                p.open
                  ? h('div', [slots.default?.(), slots.actions?.()])
                  : null,
          },
        }
      },
    },
    importOriginal,
  ),
)

const state2 = vi.hoisted(() => ({ call: vi.fn(), query: {} }))

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      colchon: async () => {
        const { h } = await import('vue')
        return {
          RouterLink: {
            props: ['to'],
            setup:
              (_p, { slots, attrs }) =>
              () =>
                h('a', attrs, slots.default?.()),
          },
          useRoute: () => ({ query: state2.query, params: {} }),
        }
      },
      pronostico: async () => {
        const { h } = await import('vue')
        return {
          RouterLink: {
            props: ['to'],
            setup:
              (_p, { slots, attrs }) =>
              () =>
                h('a', attrs, slots.default?.()),
          },
          useRoute: () => ({ query: state2.query, params: {} }),
          useRouter: () => ({ replace: vi.fn() }),
        }
      },
      deudas: () => ({
        useRoute: () => ({ query: state3.query }),
        useRouter: () => ({ replace: state3.replace }),
      }),
      efectivoPagina: async () => {
        const { h } = await import('vue')
        return {
          RouterLink: {
            props: ['to'],
            setup:
              (p, { slots, attrs }) =>
              () =>
                h(
                  'a',
                  { ...attrs, 'data-to': JSON.stringify(p.to) },
                  slots.default?.(),
                ),
          },
          useRoute: () => state4.route,
          useRouter: () => ({ replace: state4.replace, push: vi.fn() }),
        }
      },
    },
    importOriginal,
  ),
)

const state3 = vi.hoisted(() => ({
  call: vi.fn(),
  replace: vi.fn(),
  query: {},
}))

const state4 = vi.hoisted(() => ({
  call: vi.fn(),
  replace: vi.fn(),
  route: { query: {}, params: {} },
}))

// The kit's prepareImage as a spec sets it (the original elsewhere).
const photoStub = vi.hoisted(() => ({ prepare: null }))
vi.mock('@/components/ui/imageFiles', async (importOriginal) => {
  const original = await importOriginal()
  return {
    ...original,
    prepareImage: (...args) =>
      (photoStub.prepare || original.prepareImage)(...args),
  }
})

// The pages here read live changes through liveHub; a spec reloads by hand.
const live = vi.hoisted(() => ({ options: [], refresh: [] }))
vi.mock('@/composables/liveList', () => ({
  useLiveList: (_doctypes, refresh, options = {}) => {
    live.options.push(options)
    live.refresh.push(refresh)
    return { fresh: { value: new Set() }, mark: () => {} }
  },
  sessionUser: () => 'karla@x',
}))

describe('efectivo', async () => {
  beforeAll(() => useStubs('efectivo'))

  const {
    bagStep,
    bulkActions,
    cashMap,
    cashSegments,
    custodyCount,
    faceLabel,
    facesFor,
    holderText,
    minorCount,
    oneInstruction,
    salesWord,
    shiftLine,
    shiftSource,
    shiftWhen,
    totalMinor,
  } = await import('@/components/efectivo/efectivo')

  const steps = await import('@/components/efectivo/steps')

  const people = { 'karla@x': 'Karla M.', 'jenni@x': 'Jenni' }

  const storeSafe = {
    safe: 'CASH-SAFE-1',
    title: 'Caja fuerte centro',
    store: 'S1',
    currency: 'MXN',
    can: {
      prepare: true,
      verify: true,
      dispatch: true,
      confirm_bank: true,
      review: true,
    },
  }

  beforeEach(() => {
    calls.length = 0
    answer = async () => ({})
  })

  describe('counting', () => {
    it('adds whole pieces in centavos and sends both count shapes', () => {
      const rows = { 50000: 2, 2000: 3, 50: 1, 100: 0, 1000: 'x' }
      expect(totalMinor(rows)).toBe(106050)
      expect(custodyCount(rows).denominations).toEqual([
        { value: 0.5, quantity: 1 },
        { value: 20, quantity: 3 },
        { value: 500, quantity: 2 },
      ])
      expect(minorCount({ 50000: 1 })).toEqual({
        source: 'denominations',
        denominations: [{ value_minor: '50000', quantity: 1 }],
      })
      // the safe's own currency, whole faces without decimals; none: the number
      expect(faceLabel(100000, 'MXN')).toBe('$1,000')
      expect(faceLabel(50, 'MXN')).toBe('$0.50')
      expect(faceLabel(2000, 'EUR')).toBe('€20')
      expect(faceLabel(50000)).toBe('500')
    })

    it("counts each country's own bills and coins, and any other currency on the ladder", () => {
      const units = (currency) => facesFor(currency).map((face) => face / 100)
      expect(units('COP')).toEqual([
        100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50,
      ])
      expect(units('PEN')).toEqual([
        200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1,
      ])
      expect(units('eur')).toContain(0.01)
      expect(units('EUR')[0]).toBe(500)
      expect(units('USD')).toEqual([
        100, 50, 20, 10, 5, 1, 0.25, 0.1, 0.05, 0.01,
      ])
      expect(facesFor('XYZ')).toEqual(facesFor(''))
      expect(facesFor(undefined)).toEqual(facesFor('MXN'))
      for (const currency of [
        'BRL',
        'CAD',
        'COP',
        'CRC',
        'DOP',
        'EUR',
        'GTQ',
        'HNL',
        'PEN',
        'USD',
        'UYU',
      ]) {
        const faces = facesFor(currency)
        expect(faces.every(Number.isInteger), currency).toBe(true)
        expect(
          [...faces].sort((a, b) => b - a),
          currency,
        ).toEqual(faces)
        expect(new Set(faces).size, currency).toBe(faces.length)
      }
    })
  })

  describe('who holds the cash', () => {
    it('names the person answerable for the bag, never an email', () => {
      expect(
        holderText({ holder: { kind: 'carrier', user: 'karla@x' } }, people),
      ).toBe('La lleva Karla M. al banco')
      expect(
        holderText({ holder: { kind: 'safe', user: 'ana@tienda.mx' } }, {}),
      ).toBe('En la caja fuerte · responde ana')
      expect(
        holderText(
          { holder: { kind: 'bank' }, deposit_reference: 'F-123' },
          people,
        ),
      ).toBe('En el banco · ficha F-123')
    })

    it('offers the next step or says who takes it', () => {
      const bag = {
        state: 'Unverified',
        prepared_by: 'karla@x',
        purpose: 'Takings',
      }
      expect(bagStep(bag, storeSafe, 'jenni@x')).toEqual({
        action: 'verify',
        label: 'Contar y verificar',
      })
      expect(bagStep(bag, storeSafe, 'karla@x').reason).toMatch(/otra persona/)
      const owner = {
        ...storeSafe,
        can: { ...storeSafe.can, self_review: true },
      }
      expect(bagStep(bag, owner, 'karla@x').action).toBe('verify')
      expect(
        bagStep({ ...bag, state: 'In Transit' }, { can: {} }, 'jenni@x').reason,
      ).toMatch(/ficha del banco/)
      expect(
        bagStep({ ...bag, state: 'Disputed' }, storeSafe, 'jenni@x').action,
      ).toBe('review')
    })
  })

  describe('one instruction, one request ID', () => {
    it('keeps the ID after a dropped connection and frees it after a refusal', async () => {
      const one = oneInstruction()
      const ids = []
      await expect(
        one.send(async (id) => {
          ids.push(id)
          throw Object.assign(new Error('Failed to fetch'), { status: 0 })
        }),
      ).rejects.toThrow()
      await one.send(async (id) => ids.push(id))
      expect(ids[0]).toBe(ids[1])
      expect(ids[0]).toMatch(/^[A-Za-z0-9_-]{16,80}$/)
      await expect(
        one.send(async (id) => {
          ids.push(id)
          throw { messages: ['Another person must verify the bag.'] }
        }),
      ).rejects.toBeTruthy()
      await one.send(async (id) => ids.push(id))
      expect(ids[3]).not.toBe(ids[2])
    })
  })

  describe('steps send the custody commands', () => {
    it('verify names the store safe, the bag and the count', async () => {
      const step = steps.verifyBag(
        { name: 'BAG-1', seal: 'JENNI-1', prepared_by: 'jenni@x' },
        storeSafe,
        people,
      )
      await step.submit({ count: custodyCount({ 20000: 1 }), note: '' })
      expect(calls[0].method).toBe(
        'posawesome.posawesome.api.cash_custody.service.command',
      )
      expect(calls[0].args.action).toBe('verify')
      const payload = JSON.parse(calls[0].args.payload)
      expect(payload).toMatchObject({ safe: 'CASH-SAFE-1', bag: 'BAG-1' })
      expect(payload.count.denominations).toEqual([{ value: 200, quantity: 1 }])
      expect(payload.request_id).toMatch(/^shell-/)
    })

    it('a register safe is named by its profile', async () => {
      const pair = { ...storeSafe, store: null, pos_profile: 'Caja 1' }
      await steps
        .unpackBag({ name: 'BAG-2', seal: 'S', holder: {} }, pair)
        .submit({ note: 'Se abre para dar cambio' })
      expect(JSON.parse(calls[0].args.payload)).toMatchObject({
        pos_profile: 'Caja 1',
        bag: 'BAG-2',
        note: 'Se abre para dar cambio',
      })
      expect(calls[0].args.action).toBe('unpack')
    })

    it('a refusal comes back as the server sentence', async () => {
      answer = async () => {
        throw {
          messages: ['Only verified available bags can leave for the bank.'],
        }
      }
      const step = steps.unpackBag(
        { name: 'B', seal: 'S', amount: 10 },
        storeSafe,
      )
      await expect(
        step.submit({ note: 'Se abre para dar cambio' }),
      ).rejects.toThrow('Only verified available bags can leave for the bank.')
    })

    it('a safe traslado is sealed, then handed over, with related request IDs', async () => {
      answer = async (method) =>
        method.endsWith('prepare')
          ? { name: 'T1', revision: 2, state: 'Prepared' }
          : {}
      await steps
        .handTransfer(
          {
            name: 'T1',
            revision: 1,
            state: 'Draft',
            destination_label: 'Caja 2',
          },
          storeSafe,
        )
        .submit({ rows: { 10000: 5 } })
      expect(calls.map((c) => c.method.split('.').pop())).toEqual([
        'prepare',
        'dispatch',
      ])
      expect(calls[1].args.expected_revision).toBe(2)
      expect(calls[0].args.request_id.replace(/-p$/, '')).toBe(
        calls[1].args.request_id.replace(/-d$/, ''),
      )
    })

    it('an authorization sends the password to the server only', async () => {
      const row = {
        document_type: 'Journal Entry',
        document_name: 'JV-1',
        event: 'submit',
        amount_minor: '100',
      }
      await steps
        .authorize(row, people)
        .submit({ reason: 'Pago autorizado', password: 'secreto' })
      expect(calls[0].method).toBe(
        'posawesome.posawesome.api.cash_resources.authorize_posting',
      )
      expect(calls[0].args).toMatchObject({
        document_name: 'JV-1',
        password: 'secreto',
      })
    })
  })

  describe('an approved cancellation', () => {
    beforeEach(() => {
      calls.length = 0
      answer = async () => ({})
    })
    const row = {
      document_type: 'Sales Invoice',
      document_name: 'ACC-SINV-1',
      event: 'cancel',
      amount_minor: '25000',
      requested_by: 'jenni@x',
      request_reason: 'Ticket duplicado',
    }

    it('signs and cancels in one step when the approver may cancel', async () => {
      const step = steps.authorize({ ...row, can_cancel: true }, people)
      expect(step.props.confirmLabel).toBe('Autorizar y cancelar')
      const out = await step.submit({ reason: 'Revisado', password: 'secreto' })
      expect(calls.map((c) => c.method.split('.').pop())).toEqual([
        'authorize_posting',
        'act',
      ])
      expect(calls[1].args).toMatchObject({
        doctype: 'Sales Invoice',
        name: 'ACC-SINV-1',
        action: 'cancel',
      })
      expect(out.toast).toBe('Autorizado y cancelado')
    })

    it('only signs when the approver may not cancel', async () => {
      const step = steps.authorize(row, people)
      expect(step.props.confirmLabel).toBe('Autorizar')
      await step.submit({ reason: 'Revisado', password: 'secreto' })
      expect(calls).toHaveLength(1)
    })

    it('says the signature stands when the cancel itself fails', async () => {
      answer = async (method) => {
        if (method.endsWith('.act'))
          throw Object.assign(new Error('x'), {
            messages: ['Cancela primero el pago PE-1.'],
          })
        return {}
      }
      const step = steps.authorize({ ...row, can_cancel: true }, people)
      await expect(
        step.submit({ reason: 'Revisado', password: 'secreto' }),
      ).rejects.toThrow(
        'Quedó autorizado por una hora, pero no se canceló: Cancela primero el pago PE-1.',
      )
    })
  })

  describe('several bags, one instruction', () => {
    const pair = {
      safe: 'CASH-SAFE-2',
      title: 'Caja fuerte Tienda',
      store: null,
      pos_profile: 'Tienda',
      currency: 'MXN',
      offsite: 'Caja fuerte casa',
      destinations: [{ account: 'HOME', label: 'Caja fuerte casa' }],
      can: {
        verify: true,
        unpack: true,
        dispatch: true,
        confirm_bank: true,
        transfer_safe: true,
        verify_together: true,
        deposit: true,
      },
    }
    const bag = (name, state, extra = {}) => ({
      name,
      seal: `SEAL-${name}`,
      state,
      amount: 1000.1,
      prepared_by: 'jenni@x',
      ...extra,
    })
    const keys = (rows) => rows.map((r) => `${r.key}:${r.bags.length}`)
    const payload = (n = 0) => JSON.parse(calls[n].args.payload)
    const BATCH = 'posawesome.posawesome.api.cash_custody.batch.command'

    it('offers each step to the chosen bags it applies to', () => {
      const chosen = [
        bag('B1', 'Unverified'),
        bag('B2', 'Unverified'),
        bag('B3', 'Unverified', { prepared_by: 'karla@x' }),
        bag('B4', 'Available'),
      ]
      expect(keys(bulkActions(chosen, pair, 'karla@x'))).toEqual([
        'verify_together:2',
        'verify_each:2',
        'deposit:1',
        'dispatch:1',
        'transfer_safe:4',
        'unpack:1',
        'labels:4',
      ])
      // The owner counts their own bag too.
      const owner = { ...pair, can: { ...pair.can, self_review: true } }
      expect(keys(bulkActions(chosen, owner, 'karla@x'))[0]).toBe(
        'verify_together:3',
      )
    })

    it('counting together needs two bags and someone who resolves differences', () => {
      const chosen = [bag('B1', 'Unverified'), bag('B2', 'Unverified')]
      const custodian = {
        ...pair,
        can: { ...pair.can, verify_together: false },
      }
      expect(keys(bulkActions(chosen, custodian, 'karla@x'))[0]).toBe(
        'verify_each:2',
      )
      expect(keys(bulkActions(chosen.slice(0, 1), pair, 'karla@x'))[0]).toBe(
        'verify_each:1',
      )
      const cashier = { ...pair, can: {} }
      expect(keys(bulkActions(chosen, cashier, 'karla@x'))).toEqual([
        'labels:2',
      ])
    })

    it('a bank trip for several bags is the trip card with those bags', () => {
      const step = steps.dispatchBags(
        [bag('B1', 'Available'), bag('B2', 'Available')],
        pair,
        people,
        'karla@x',
      )
      // The card sends the one batch itself (efectivo.test.js › efectivoViaje).
      expect(step.sheet).toBe('viaje')
      expect(step.props.stage).toBe('salir')
      expect(step.props.bags.map((b) => b.seal)).toEqual(['SEAL-B1', 'SEAL-B2'])
      expect(step.props.me).toBe('karla@x')
      expect(step.props.safe).toBe(pair)
    })

    it('a deposit takes one slip; a blank note is left to the server', async () => {
      await steps
        .depositBags([bag('B1', 'Available')], pair)
        .submit({ reference: 'F-88', note: '' })
      expect(calls[0].args.action).toBe('deposit')
      expect(payload()).toEqual({
        pos_profile: 'Tienda',
        bags: ['B1'],
        reference: 'F-88',
        request_id: payload().request_id,
      })
    })

    it('bags leave for the destination the worker picks when the safe lists several', async () => {
      const chosen = [bag('B1', 'Available'), bag('B2', 'Unverified')]
      const one = steps.sendOffsiteBags(chosen, pair)
      expect(one.props.fields.map((f) => f.key)).toEqual(['note', 'confirmed'])
      expect(one.props.message).toMatch(/^1 de 2 no se han verificado/)
      await one.submit({ note: 'Se las lleva el dueño', confirmed: true })
      expect(payload()).not.toHaveProperty('destination')

      const several = {
        ...pair,
        destinations: [
          ...pair.destinations,
          { account: 'HQ', label: 'Matriz' },
        ],
      }
      const step = steps.sendOffsiteBags(chosen, several)
      const [choice, , confirm] = step.props.fields
      expect(choice.options).toEqual([
        { value: 'HOME', label: 'Caja fuerte casa' },
        { value: 'HQ', label: 'Matriz' },
      ])
      expect(confirm.label({ destination: 'HQ' })).toMatch(/hacia Matriz\.$/)
      await step.submit({
        destination: 'HQ',
        note: 'Se las lleva el dueño',
        confirmed: true,
      })
      expect(calls[1].args.action).toBe('transfer_safe')
      expect(payload(1)).toMatchObject({
        bags: ['B1', 'B2'],
        destination: 'HQ',
      })

      await steps
        .sendOffsite(bag('B3', 'Available'), several, people)
        .submit({ destination: 'HQ', note: 'Se la lleva el dueño' })
      expect(calls[2].method).toBe(
        'posawesome.posawesome.api.cash_custody.service.command',
      )
      expect(payload(2)).toMatchObject({ bag: 'B3', destination: 'HQ' })
    })

    it('one count for the pile, and counting one by one when it does not match', async () => {
      const chosen = [bag('B1', 'Unverified'), bag('B2', 'Unverified')]
      const step = steps.verifyTogether(chosen, pair, people)
      expect(step.props.mode).toBe('verify_together')
      // A blind count: the sheet lists the seals, never what they hold.
      expect(step.props.items.map((i) => i.meta)).toEqual([
        'la selló Jenni',
        'la selló Jenni',
      ])
      expect(step).not.toHaveProperty('props.amount')
      await step.submit({ count: custodyCount({ 100000: 2, 20: 1 }), note: '' })
      expect(calls[0].args.action).toBe('verify_together')
      expect(payload()).toMatchObject({
        bags: ['B1', 'B2'],
        count: { source: 'denominations' },
      })

      const each = step.props.fallback()
      expect(each.props.title).toBe('Contar SEAL-B1 · 1 de 2')
      // the next count opens at the tap, while this one saves
      expect(each.then.props.title).toBe('Contar SEAL-B2 · 2 de 2')
      answer = async () => ({ state: 'Available' })
      const first = await each.submit({ count: custodyCount({ 100000: 1 }) })
      expect(first.toast).toBe('Bolsa verificada · falta 1')
      answer = async () => ({ state: 'Disputed' })
      const last = await each.then.submit({
        count: custodyCount({ 50000: 1 }),
      })
      expect(each.then.then).toBeNull()
      expect(last.toast).toBe('No cuadró: la bolsa queda con diferencia')
      expect(
        calls
          .slice(1)
          .map((c) => [c.args.action, payload(calls.indexOf(c)).bag]),
      ).toEqual([
        ['verify', 'B1'],
        ['verify', 'B2'],
      ])
    })

    it('a refused batch comes back as the server sentence with the seal', async () => {
      answer = async () => {
        throw {
          messages: [
            'SEAL-B2: Only verified available bags can leave for the bank.',
          ],
        }
      }
      await expect(
        steps
          .unpackBags([bag('B1', 'Available'), bag('B2', 'Available')], pair)
          .submit({ note: 'Se abren para dar cambio' }),
      ).rejects.toThrow('SEAL-B2: Only verified available bags')
    })
  })

  describe('where the cash is', () => {
    const safe = (over = {}) => ({
      title: 'Caja fuerte centro',
      currency: 'MXN',
      balance: 10000,
      loose_balance: 2600,
      in_transit: 3100,
      bags: [
        { state: 'Unverified', amount: 2211 },
        { state: 'Unverified', amount: 1500.5 },
        { state: 'Available', amount: 3688.5 },
        { state: 'In Transit', amount: 3100 },
        { state: 'Deposited', amount: 900 },
      ],
      ...over,
    })

    it('splits the safe by where its money sits, each part opening its bag chip', () => {
      const map = cashMap([safe()])
      expect(map.label).toBe('En Caja fuerte centro')
      expect(map.balance).toBe(10000)
      expect(
        map.parts.map((p) => [p.label, p.amount, p.count, p.view]),
      ).toEqual([
        ['Suelto', 2600, null, undefined],
        ['Por verificar', 3711.5, 2, 'unverified'],
        ['Listas', 3688.5, 1, 'ready'],
        ['En camino', 3100, 1, 'transit'],
      ])
    })

    it('adds the safes a worker sees and leaves out what is not theirs to see', () => {
      const map = cashMap([safe(), safe({ title: 'Norte', balance: 500 })])
      expect(map.label).toBe('En tus cajas fuertes')
      expect(map.balance).toBe(10500)
      expect(cashMap([safe({ balance: null })])).toBeNull()
      expect(cashMap([safe(), safe({ currency: 'USD' })])).toBeNull()
    })

    it('gives each part its share of the bar, a short ledger counting as none', () => {
      const segments = cashSegments([
        { key: 'loose', amount: -50 },
        { key: 'Unverified', amount: 300 },
        { key: 'Available', amount: 100 },
      ])
      expect(segments.map((s) => [s.key, s.start, s.share])).toEqual([
        ['loose', 0, 0],
        ['Unverified', 0, 0.75],
        ['Available', 0.75, 0.25],
      ])
      expect(cashSegments([{ key: 'loose', amount: 0 }])[0].share).toBe(0)
    })
  })

  describe('the turn the cash came from', () => {
    const now = new Date(2026, 10, 7, 10, 0)
    const corte = {
      shift: 'POSA-OS-1',
      cashier: 'jenni@x',
      caja: 'Doco Ventas',
      opened: '2026-11-03 09:28:19.995152',
      closed: '2026-11-03 15:01:17.156824',
      closing: 'POSA-CS-1',
      sales: 7,
      total: 920,
    }

    it('says when the turn ran, across midnight or still open', () => {
      expect(shiftWhen(corte, { now })).toBe('mar 3 nov, 09:28–15:01')
      expect(
        shiftWhen(
          {
            ...corte,
            opened: '2026-11-06 15:05:10',
            closed: '2026-11-06 19:49:15',
          },
          { now },
        ),
      ).toBe('ayer, 15:05–19:49')
      expect(
        shiftWhen(
          {
            ...corte,
            opened: '2026-11-05 22:00:00',
            closed: '2026-11-06 02:10:00',
          },
          { now },
        ),
      ).toBe('jue 5 nov 22:00 – ayer 02:10')
      expect(
        shiftWhen(
          {
            ...corte,
            opened: '2026-11-07 09:26:54',
            closed: null,
            closing: null,
          },
          { now },
        ),
      ).toBe('abierto desde hoy 09:26')
      expect(shiftWhen(null)).toBe('')
    })

    it('a row names the cashier, the day and how many sales the corte holds', () => {
      expect(shiftLine(corte, people, { now })).toBe(
        'Corte de Jenni · mar 3 nov, 09:28–15:01 · 7 ventas',
      )
      expect(shiftLine({ ...corte, sales: 1 }, people, { now })).toMatch(
        /· 1 venta$/,
      )
      expect(salesWord(0)).toBe('sin ventas')
      // A fund leaves the sales out; an open turn has none to count yet.
      expect(shiftLine(corte, people, { now, sales: false })).toBe(
        'Corte de Jenni · mar 3 nov, 09:28–15:01',
      )
      expect(
        shiftLine(
          {
            ...corte,
            opened: '2026-11-07 09:26:54',
            closed: null,
            closing: null,
            sales: null,
          },
          people,
          { now },
        ),
      ).toBe('Turno de Jenni · abierto desde hoy 09:26')
      expect(shiftLine(null, people)).toBe('')
    })

    it('the page adds the caja, the sales total when it is visible, the note and the closing', () => {
      const source = shiftSource(corte, people, {
        now,
        link: true,
        note: 'faltan las recargas del cel',
        noteBy: 'jenni@x',
      })
      expect(source).toEqual({
        title: 'Corte de Jenni',
        line: 'mar 3 nov, 09:28–15:01 · 7 ventas por $920.00 · Doco Ventas',
        note: 'Nota de Jenni: «faltan las recargas del cel»',
        to: { path: '/documentos/tipo/POS%20Closing%20Shift/POSA-CS-1' },
      })
      // A reader without the safe's totals gets the count of sales, no amount, and no link without Documentos.
      const blind = shiftSource({ ...corte, total: null }, people, { now })
      expect(blind.line).toBe('mar 3 nov, 09:28–15:01 · 7 ventas · Doco Ventas')
      expect(blind.to).toBeNull()
      expect(blind.note).toBe('')
      expect(shiftSource(null, people)).toBeNull()
    })

    it('the review of a short corte and the count of a bag carry their turn', () => {
      const source = shiftSource(corte, people, { now })
      const review = steps.reviewCount(
        {
          name: 'CASH-COUNT-1',
          amount: 1211,
          expected_amount: 1361,
          difference: -150,
          counted_by: 'jenni@x',
        },
        storeSafe,
        people,
        source,
      )
      expect(review.props.source).toBe(source)
      expect(review.props.title).toBe('Faltante por revisar')
      expect(review.props.message).toBe(
        'Se esperaban $1,361.00 y Jenni contó $1,211.00.',
      )
      const verify = steps.verifyBag(
        {
          name: 'BAG-1',
          seal: 'JENNIFER-031126-02',
          prepared_by: 'jenni@x',
          shift: corte,
        },
        storeSafe,
        people,
      )
      expect(verify.props.custody).toMatch(
        /^Corte de Jenni · .+ · 7 ventas\. La selló Jenni\./,
      )
    })
  })
})

describe('efectivoCajas', async () => {
  beforeAll(() => useStubs('efectivoCajas'))

  const steps = await import('@/components/efectivo/steps')

  const cajas = await import('@/components/efectivo/cajas')

  const people = { 'karla@x': 'Karla M.', 'jenni@x': 'Jenni' }

  const safe = {
    safe: 'CASH-SAFE-1',
    title: 'Caja fuerte centro',
    store: 'S1',
    currency: 'MXN',
    offsite: 'Efectivo matriz',
    transfer_blocker: null,
    can: { transfer_safe: true, fund: true },
  }

  const bag = {
    name: 'BAG-1',
    seal: 'S-0001',
    amount: 1500,
    prepared_by: 'karla@x',
    verified_by: '',
  }

  const caja = {
    name: 'REG-1',
    label: 'Caja mostrador',
    store: 'S1',
    revision: '4',
    device: { label: 'Tableta 1' },
  }

  beforeEach(() => {
    calls.length = 0
    answer = async () => ({})
  })

  describe('a whole bag leaves the store', () => {
    it('names the destination, warns when nobody verified it and sends transfer_safe', async () => {
      const step = steps.sendOffsite(bag, safe, people)
      expect(step.props.title).toBe('Sacar S-0001 de la tienda')
      expect(step.props.custody).toContain('Efectivo matriz')
      expect(step.props.message).toContain('Karla M.')
      expect(step.props.guard).toBe('')
      expect(step.props.fields.map((f) => f.kind)).toEqual([
        'reason',
        'confirm',
      ])
      const out = await step.submit({
        note: 'Se la lleva el dueño',
        confirmed: true,
      })
      expect(out.toast).toBe('La bolsa salió de la tienda')
      const { method, args } = calls[0]
      expect(method).toMatch(/cash_custody\.service\.command$/)
      expect(args.action).toBe('transfer_safe')
      const payload = JSON.parse(args.payload)
      expect(payload).toMatchObject({
        safe: 'CASH-SAFE-1',
        bag: 'BAG-1',
        note: 'Se la lleva el dueño',
      })
      // The amount and the destination are the server's, never sent.
      expect(payload).not.toHaveProperty('amount')
      expect(payload).not.toHaveProperty('offsite_cash_account')
    })

    it('without an off-site ledger the sheet says why instead of sending', () => {
      const step = steps.sendOffsite(
        { ...bag, verified_by: 'jenni@x' },
        {
          ...safe,
          can: { transfer_safe: false },
          transfer_blocker: 'Configura una cuenta de efectivo externa.',
        },
        people,
      )
      expect(step.props.guard).toBe('Configura una cuenta de efectivo externa.')
      expect(step.props.message).toBe('La verificó Jenni.')
    })

    it('with no ledger named it still reads as Spanish', () => {
      const step = steps.sendOffsite(bag, { ...safe, offsite: null }, people)
      expect(step.props.custody).toContain(
        'caja fuerte al efectivo fuera de la tienda.',
      )
      expect(step.props.fields[1].label).toContain(
        'ya salió hacia el efectivo fuera de la tienda.',
      )
    })
  })

  describe('money into the safe', () => {
    it('loads the source accounts and sends fund with the count', async () => {
      answer = async (method) =>
        method.endsWith('fund_sources')
          ? { accounts: [{ name: 'Banco - X', root_type: 'Asset' }] }
          : { journal_entry: 'JE-1' }
      const step = steps.fundSafe(safe)
      expect(step.props.mode).toBe('fund')
      const sources = await step.props.fetchSources()
      expect(sources.accounts).toHaveLength(1)
      expect(calls[0].args).toEqual({ safe: 'CASH-SAFE-1' })
      const count = {
        source: 'denominations',
        denominations: [{ value: 500, quantity: 2 }],
      }
      const out = await step.submit({
        count,
        source: 'Banco - X',
        note: 'Retiro del banco para cambio',
      })
      expect(out.toast).toBe('Efectivo ingresado a la caja fuerte')
      expect(calls[1].args.action).toBe('fund')
      expect(JSON.parse(calls[1].args.payload)).toMatchObject({
        safe: 'CASH-SAFE-1',
        source_account: 'Banco - X',
        count,
      })
    })
  })

  describe('cajas', () => {
    it('a row says who has it open, or what it needs', () => {
      expect(
        cajas.cajaLine({
          lifecycle: 'Ready',
          opening_shift: 'SH-1',
          cashier_name: 'Karla M.',
          opened_at: '9:02',
          attention: [],
        }),
      ).toBe('Abierta · Karla M. desde 9:02')
      expect(
        cajas.cajaLine({ lifecycle: 'Draft', attention: ['setup_incomplete'] }),
      ).toBe('Por configurar')
      expect(
        cajas.cajaLine({
          lifecycle: 'Ready',
          opening_shift: 'SH-1',
          attention: ['older_shift'],
        }),
      ).toBe('Tiene abierto un turno de otro día')
      expect(
        cajas.cajaLine({ lifecycle: 'Ready', mode: 'Cashless', attention: [] }),
      ).toBe('Disponible · sin efectivo')
    })

    it('what a caja still needs reads in Spanish, by its key', () => {
      expect(
        cajas.readinessText({ key: 'device', message: 'Connect it.' }),
      ).toBe('Conecta el dispositivo de esta caja.')
      expect(cajas.readinessText({ key: 'new', message: 'Server words' })).toBe(
        'Server words',
      )
    })

    it('suspending sends the revision and the reason, with a stable request ID', async () => {
      const step = cajas.suspendCaja(caja)
      expect(step.props.fields[0].kind).toBe('reason')
      await step.submit({ reason: 'Se descompuso el cajón' })
      const { method, args } = calls[0]
      expect(method).toMatch(/commands\.set_register_lifecycle$/)
      expect(args).toMatchObject({
        register: 'REG-1',
        target: 'Suspended',
        expected_revision: '4',
        reason: 'Se descompuso el cajón',
        schema_version: 1,
      })
      expect(args.request_id).toMatch(/^[A-Za-z0-9_-]{16,80}$/)
    })

    it('a dropped connection keeps the request ID for the retry', async () => {
      answer = async () => {
        throw Object.assign(new Error('Network'), { status: 0 })
      }
      const step = cajas.activateCaja(caja)
      await expect(step.submit({})).rejects.toThrow()
      answer = async () => ({})
      await step.submit({})
      expect(calls[1].args.request_id).toBe(calls[0].args.request_id)
      expect(calls[1].args.target).toBe('Ready')
    })

    it('replacing a device asks for the reason, the warning and the password', async () => {
      answer = async () => ({ code: 'ABCD-EFGH', expires_at: 'x' })
      const step = cajas.replaceDevice(caja)
      expect(step.props.fields.map((f) => f.kind)).toEqual([
        'reason',
        'confirm',
        'password',
      ])
      const out = await step.submit({
        reason: 'Se perdió la tableta',
        acknowledge: true,
        password: 'secreto',
      })
      expect(out.code.code).toBe('ABCD-EFGH')
      expect(calls[0].args).toMatchObject({
        register: 'REG-1',
        purpose: 'Replace',
        acknowledge_recovery: 1,
      })
    })

    it('linking a safe and unlinking it are the cash_transfer.safes commands', async () => {
      await cajas
        .linkSafe(caja, { name: 'SAFE-S1', title: 'Caja fuerte centro' })
        .submit({})
      await cajas
        .unlinkSafe(caja, {
          link: 'LINK-1',
          safe_title: 'Caja fuerte centro',
          revision: '2',
        })
        .submit({ reason: 'La caja se cambia de tienda' })
      expect(calls[0].method).toMatch(/cash_transfer\.safes\.link_register$/)
      expect(calls[0].args).toMatchObject({
        safe: 'SAFE-S1',
        register: 'REG-1',
      })
      expect(calls[1].method).toMatch(/cash_transfer\.safes\.unlink_register$/)
      expect(calls[1].args).toMatchObject({
        link: 'LINK-1',
        expected_revision: '2',
      })
    })

    it('the activity says what happened, never an event key', () => {
      expect(
        cajas.activityText({
          action: 'register.lifecycle',
          details: { lifecycle: 'Suspended' },
        }),
      ).toBe('La suspendió')
      expect(cajas.activityText({ action: 'device.bound' })).toBe(
        'Conectó un dispositivo',
      )
      expect(cajas.activityText({ action: 'something.new' })).toBe(
        'Movimiento de la caja',
      )
    })
  })
})

// Efectivo › a safe's settings sheet (posawesome safe_settings_api): the bags at
// closing, the bank trip and the drawer's limit with the mid-shift drop, one «Guardar».
describe('efectivoCajaFuerte', () => {
  beforeAll(() => useStubs('efectivoCajaFuerte'))

  const API = 'posawesome.posawesome.api.cash_custody.safe_settings_api'

  const view = (plan = {}, trip = {}, drop = null) => ({
    safe: 'CASH-SAFE-1',
    title: 'Caja fuerte centro',
    currency: 'MXN',
    can_configure: true,
    bag_plan: {
      on: false,
      faces: [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5],
      float_mix: [
        { value: 100, quantity: 5 },
        { value: 50, quantity: 6 },
        { value: 20, quantity: 5 },
      ],
      float_target: 900,
      change_target: 1350,
      bank_from: 200,
      can_configure: true,
      ...plan,
    },
    bank_trip: { on: false, amount: null, days: null, ...trip },
    ...(drop ? { drop } : {}),
  })

  const flush = async () => {
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve()
      await nextTick()
    }
  }

  describe('Caja fuerte: bolsas al cerrar y viaje al banco', () => {
    let host, app, events
    beforeEach(() => {
      state.call.mockReset()
      host = document.createElement('div')
      document.body.appendChild(host)
      events = { saved: vi.fn(), open: vi.fn() }
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
    })
    const mount = () => {
      app = createApp({
        render: () =>
          h(CajaFuerteSheet, {
            open: true,
            safe: {
              safe: 'CASH-SAFE-1',
              title: 'Caja fuerte centro',
              currency: 'MXN',
            },
            onSaved: events.saved,
            'onUpdate:open': events.open,
          }),
      })
      app.mount(host)
    }
    const saved = () =>
      state.call.mock.calls.filter(([method]) => method === `${API}.save`)

    it('reads both blocks; the plan shows every face once it is on', async () => {
      state.call.mockResolvedValue(view({ on: true }))
      mount()
      await flush()
      expect(state.call).toHaveBeenCalledWith(`${API}.view`, {
        safe: 'CASH-SAFE-1',
      })
      expect(host.querySelector('[data-sheet]').dataset.sheet).toBe(
        'Caja fuerte centro',
      )
      expect(host.querySelector('[data-bolsas-fondo]').textContent).toContain(
        '900',
      )
      const faces = [...host.querySelectorAll('[data-face]')].map((li) =>
        Number(li.dataset.face),
      )
      // every face in one grid, the big bills too: nothing behind a second tap
      expect(faces).toEqual([
        100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50,
      ])
      expect(
        host
          .querySelector('[data-bank-face="20000"]')
          .getAttribute('aria-checked'),
      ).toBe('true')
      // no hint lines: a label and its state
      expect(host.querySelectorAll('p:not([role])')).toHaveLength(0)
    })

    it('off, the plan keeps only its switch', async () => {
      state.call.mockResolvedValue(view())
      mount()
      await flush()
      expect(
        host.querySelector('[data-bolsas-on]').getAttribute('aria-checked'),
      ).toBe('false')
      expect(host.querySelector('[data-face]')).toBeNull()
    })

    it('turns the plan on and sends the pieces, the change and the bank bill in one save', async () => {
      state.call.mockImplementation(async (method) => view())
      mount()
      await flush()
      host.querySelector('[data-bolsas-on]').click()
      await flush()
      host.querySelector('[aria-label="Una pieza más de $20"]').click()
      await flush()
      host.querySelector('[data-bolsas-guardar]').click()
      await flush()
      const [[, args]] = saved()
      const plan = JSON.parse(args.bag_plan)
      expect(plan.on).toBe(1)
      expect(plan.float_mix).toEqual([
        { value: 100, quantity: 5 },
        { value: 50, quantity: 6 },
        { value: 20, quantity: 6 },
      ])
      expect(plan.change_target).toBe('1350')
      expect(plan.bank_from).toBe(200)
      expect(JSON.parse(args.bank_trip)).toEqual({ on: 0, amount: 0, days: 0 })
      expect(events.saved).toHaveBeenCalled()
      expect(events.open).toHaveBeenCalledWith(false)
    })

    it('asks for a float before the plan can be on', async () => {
      state.call.mockResolvedValue(view({ float_mix: [] }))
      mount()
      await flush()
      host.querySelector('[data-bolsas-on]').click()
      await flush()
      expect(host.querySelector('[data-bolsas-guardar]').disabled).toBe(true)
      expect(host.textContent).toContain(
        'Pon al menos un billete o moneda en el fondo.',
      )
    })

    it('the first switch-on of the bank trip proposes three days, the amount blank', async () => {
      state.call.mockResolvedValue(view())
      mount()
      await flush()
      host.querySelector('[data-viaje-on]').click()
      await flush()
      expect(host.querySelector('[data-viaje-dias]').textContent).toContain(
        '3 días',
      )
      expect(host.querySelector('input[data-viaje-importe]').value).toBe('')
      host.querySelector('[data-bolsas-guardar]').click()
      await flush()
      const [[, args]] = saved()
      expect(JSON.parse(args.bank_trip)).toEqual({ on: 1, amount: 0, days: 3 })
    })

    it('sets the drawer limit and the mid-shift drop in the same save', async () => {
      state.call.mockResolvedValue(
        view({}, {}, { on: false, drawer_limit: 5000, float_target: 1000 }),
      )
      mount()
      await flush()
      expect(host.querySelector('input[data-retiros-limite]').value).toBe(
        '5000',
      )
      host.querySelector('[data-retiros-on]').click()
      await flush()
      const limit = host.querySelector('input[data-retiros-limite]')
      limit.value = '6000'
      limit.dispatchEvent(new Event('input'))
      await flush()
      host.querySelector('[data-bolsas-guardar]').click()
      await flush()
      const [[, args]] = saved()
      expect(JSON.parse(args.drop)).toEqual({ on: 1, drawer_limit: 6000 })
    })

    it('the drop needs a limit above the float it leaves in the drawer', async () => {
      state.call.mockResolvedValue(
        view({}, {}, { on: true, drawer_limit: 800, float_target: 1000 }),
      )
      mount()
      await flush()
      expect(host.querySelector('[data-bolsas-guardar]').disabled).toBe(true)
      expect(host.querySelector('[data-caja-retiros]').textContent).toContain(
        'arriba del fondo',
      )
      // Off, the limit alone is just the drawer's limit.
      host.querySelector('[data-retiros-on]').click()
      await flush()
      expect(host.querySelector('[data-bolsas-guardar]').disabled).toBe(false)
    })

    it('an older server without the drop shows no drop section and sends none', async () => {
      state.call.mockResolvedValue(view())
      mount()
      await flush()
      expect(host.querySelector('[data-caja-retiros]')).toBeNull()
      host.querySelector('[data-bolsas-guardar]').click()
      await flush()
      const [[, args]] = saved()
      expect(args.drop).toBeUndefined()
    })

    it('the bank trip needs an amount or days', async () => {
      state.call.mockResolvedValue(
        view({}, { on: true, amount: null, days: 1 }),
      )
      mount()
      await flush()
      host
        .querySelector('[data-viaje-dias] [aria-label="Un día menos"]')
        .click()
      await flush()
      expect(host.querySelector('[data-bolsas-guardar]').disabled).toBe(true)
      expect(host.querySelector('[data-bolsas-falta]').textContent).toContain(
        'un importe, unos días o los dos',
      )
      const amount = host.querySelector('input[data-viaje-importe]')
      amount.value = '15000'
      amount.dispatchEvent(new Event('input'))
      await flush()
      expect(host.querySelector('[data-bolsas-guardar]').disabled).toBe(false)
    })
  })
})

// Efectivo's cash map: the figure, one tile per place the cash sits, and the
// tiles that open their bags.
describe('efectivoCashMap', () => {
  beforeAll(() => useStubs('efectivoCashMap'))

  let app

  let root

  function mount(map) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const picked = vi.fn()
    app = createApp({ render: () => h(CashMap, { map, onPick: picked }) })
    app.mount(root)
    return picked
  }

  /** What the worker reads, one piece of text after another. */
  function text(el) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    const pieces = []
    while (walker.nextNode()) pieces.push(walker.currentNode.textContent.trim())
    return pieces.filter(Boolean).join(' ')
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  const map = cashMap([
    {
      title: 'Caja fuerte centro',
      currency: 'MXN',
      balance: 8000,
      loose_balance: 2600,
      in_transit: 0,
      bags: [
        { state: 'Unverified', amount: 2211 },
        { state: 'Available', amount: 3189 },
      ],
    },
  ])

  describe('CashMap', () => {
    it('shows the safe, its balance and where the money sits', () => {
      mount(map)
      expect(text(root.querySelector('[data-efectivo-hero] p'))).toBe(
        'En Caja fuerte centro',
      )
      expect(text(root.querySelector('[data-efectivo-hero]'))).toContain(
        '$8,000.00',
      )
      const tiles = [...root.querySelectorAll('[data-part]')].map(text)
      expect(tiles).toEqual([
        'Suelto $2,600.00',
        'Por verificar 1 $2,211.00',
        'Listas 1 $3,189.00',
      ])
      expect(
        root.querySelector('[data-efectivo-bar]').getAttribute('aria-label'),
      ).toBe(
        'Suelto $2,600.00; Por verificar 1 bolsa, $2,211.00; Listas 1 bolsa, $3,189.00',
      )
    })

    it('opens the bags of a part; loose cash has none to open', () => {
      const picked = mount(map)
      expect(root.querySelector('[data-part="loose"] button')).toBeNull()
      root.querySelector('[data-part="Available"] button').click()
      expect(picked).toHaveBeenCalledOnce()
      expect(picked.mock.calls[0][0]).toMatchObject({
        key: 'Available',
        view: 'ready',
      })
    })
  })
})

// Efectivo's home, its bags and cajas pages, mounted: what the safe's keeper
// reads first, the search, the chips and where each create or step sits.
describe('efectivoPagina', () => {
  beforeAll(() => useStubs('efectivoPagina'))

  const people = { 'teresa@x': 'Teresa Ruiz', 'jenni@x': 'Jenni Corona' }

  const shift = (cashier, closing) => ({
    cashier,
    closing,
    opened: '2026-12-18 09:00:00',
    closed: '2026-12-18 15:00:00',
    sales: 4,
  })

  const bag = (name, seal, state, amount, cashier) => ({
    name,
    seal,
    state,
    amount,
    purpose: 'Takings',
    prepared_by: cashier,
    shift: shift(cashier, `CL-${name}`),
    holder: { kind: 'safe', user: 'karla@x' },
  })

  const safe = (over = {}) => ({
    safe: 'SAFE-1',
    title: 'Caja fuerte centro',
    store: 'S1',
    currency: 'MXN',
    balance: 5000,
    loose_balance: 3390,
    in_transit: 0,
    bags: [
      bag('BAG-1', 'S-0001', 'Unverified', 910, 'teresa@x'),
      bag('BAG-2', 'S-0002', 'Available', 200, 'jenni@x'),
      bag('BAG-3', 'S-0003', 'Unverified', 500, 'jenni@x'),
      {
        ...bag('BAG-4', 'S-0099', 'Deposited', 300, 'jenni@x'),
        holder: { kind: 'bank' },
      },
    ],
    counts: [],
    transfers: [],
    requests: [],
    waiting: [
      { kind: 'bag', name: 'BAG-1', action: 'verify' },
      { kind: 'bag', name: 'BAG-3', action: 'verify' },
      { kind: 'bag', name: 'BAG-2', action: 'dispatch' },
    ],
    can: {
      prepare: true,
      verify: true,
      dispatch: true,
      fund: true,
      count_safe: true,
    },
    ...over,
  })

  const homeRead = (over = {}) => ({
    safes: [safe()],
    authorizations: [],
    people,
    user: 'karla@x',
    cajas: { stores: [] },
    ...over,
  })

  let app

  let root

  const page = ref(null)

  /** The phone (412 px) or a desk (1280 px), as the shell's breakpoints read it. */
  function width(px) {
    window.innerWidth = px
    window.dispatchEvent(new Event('resize'))
  }

  async function mount(component, props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({
      setup: () => () => h(component, { ...props, ref: page }),
    })
    app.mount(root)
    await vi.waitFor(() =>
      expect(root.querySelector('[role="status"]')).toBeNull(),
    )
    await nextTick()
  }

  /** What the worker reads, one piece of text after another. */
  function text(el) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    const pieces = []
    while (walker.nextNode()) pieces.push(walker.currentNode.textContent.trim())
    return pieces.filter(Boolean).join(' ')
  }
  const all = (selector) => [...root.querySelectorAll(selector)]
  const seals = () =>
    all('[data-efectivo-bags] [data-bag] [data-ui-list-row-title]').map(text)
  const waitingRows = () => all('[data-efectivo-waiting] li').map(text)
  const chips = (selector) =>
    all(`${selector} [data-chip]`).map((chip) => text(chip))

  async function type(value) {
    const input = root.querySelector('[data-appbar-search]')
    input.value = value
    input.dispatchEvent(new Event('input'))
    await nextTick()
  }

  beforeEach(() => {
    localStorage.clear()
    state4.call.mockReset()
    state4.replace.mockReset()
    state4.route = { query: {}, params: {} }
    width(412)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    width(1024)
  })

  describe('Efectivo', () => {
    it('groups a step that covers several bags into one row that opens them', async () => {
      state4.call.mockResolvedValue(homeRead())
      await mount(Efectivo)
      expect(text(root.querySelector('[data-title]'))).toBe('Efectivo 3')
      expect(waitingRows()).toEqual([
        'Contar y verificar 2 bolsas $1,410.00',
        expect.stringMatching(
          /^Llevar al banco S-0002 · Corte de Jenni .* \$200\.00$/,
        ),
      ])
      // «Sellar bolsa» is the one filled accent: Te toca's discs are not.
      expect(
        root.querySelector('[data-efectivo-waiting] [class*="muelle-accent"]'),
      ).toBeNull()

      root.querySelector('[data-waiting-kind="bags"] button').click()
      await nextTick()
      expect(
        root
          .querySelector('[data-efectivo-bolsas-chips] [aria-pressed="true"]')
          .getAttribute('data-chip'),
      ).toBe('unverified')
      expect(seals()).toEqual(['S-0001', 'S-0003'])
    })

    it('shows the bags as chips with no empty state, the ended ones folded at the foot', async () => {
      state4.call.mockResolvedValue(homeRead())
      await mount(Efectivo)
      expect(chips('[data-efectivo-vistas]')).toEqual([
        'Todo',
        'Te toca 3',
        'Bolsas',
      ])
      expect(chips('[data-efectivo-bolsas-chips]')).toEqual([
        'Todas',
        'Por verificar 2',
        'Listas 1',
      ])
      // States mix under «Todas»: the bag still to verify says so.
      expect(seals()).toEqual(['S-0001', 'S-0002', 'S-0003'])
      expect(text(root.querySelector('[data-bag="BAG-1"]'))).toContain(
        'Falta verificar',
      )
      expect(text(root.querySelector('[data-bag="BAG-2"]'))).not.toContain(
        'Falta verificar',
      )

      const fold = root.querySelector('[data-efectivo-terminadas]')
      expect(text(fold)).toBe('Terminadas 1')
      expect(fold.getAttribute('aria-expanded')).toBe('false')
      fold.click()
      await nextTick()
      expect(text(root.querySelector('#efectivo-terminadas'))).toContain(
        'S-0099',
      )
      expect(text(root.querySelector('#efectivo-terminadas'))).toContain(
        'Depositada',
      )

      // One state left: its chip would repeat «Todas», so no chip row.
      app.unmount()
      root.remove()
      state4.call.mockResolvedValue(
        homeRead({
          safes: [
            safe({ bags: safe().bags.filter((b) => b.name !== 'BAG-2') }),
          ],
        }),
      )
      await mount(Efectivo)
      expect(root.querySelector('[data-efectivo-bolsas-chips]')).toBeNull()
      expect(text(root.querySelector('[data-bag="BAG-1"]'))).not.toContain(
        'Falta verificar',
      )
    })

    it('finds a bag by its seal or a cashier, and shows only what matches', async () => {
      state4.call.mockResolvedValue(homeRead())
      await mount(Efectivo)
      await type('S-0002')
      expect(seals()).toEqual(['S-0002'])
      expect(root.querySelector('[data-efectivo-hero]')).toBeNull()
      expect(root.querySelector('[data-efectivo-vistas]')).toBeNull()
      expect(root.querySelector('[data-efectivo-waiting]')).toBeNull()

      await type('Teresa')
      expect(seals()).toEqual(['S-0001'])

      // The search crosses the chips and the bags whose road ended.
      await type('0099')
      expect(seals()).toEqual(['S-0099'])

      await type('910')
      expect(seals()).toEqual(['S-0001'])

      await type('zzqx')
      expect(seals()).toEqual([])
      expect(text(root.querySelector('[data-efectivo-sin-resultado]'))).toBe(
        'Ninguna bolsa con «zzqx»',
      )

      await type('')
      expect(root.querySelector('[data-efectivo-hero]')).not.toBeNull()
      expect(waitingRows()).toHaveLength(2)
    })

    it('on a desk drops the two tracks while searching, so what it found is one centred list', async () => {
      width(1280)
      state4.call.mockResolvedValue(homeRead())
      await mount(Efectivo)
      const tracks = root.querySelector('[data-efectivo-pistas]')
      expect(tracks.className).toContain('lg:grid')

      await type('910')
      expect(seals()).toEqual(['S-0001'])
      expect(tracks.className).not.toContain('lg:grid')
      expect(tracks.className).toContain('max-w-3xl')

      await type('')
      expect(tracks.className).toContain('lg:grid')
    })

    it('lists several safes as rows that scope the page; one safe keeps its actions in the cash card', async () => {
      state4.call.mockResolvedValue(
        homeRead({
          safes: [
            safe(),
            safe({
              safe: 'SAFE-2',
              title: 'Caja fuerte norte',
              bags: [bag('BAG-5', 'S-0005', 'Available', 100, 'jenni@x')],
              waiting: [],
            }),
          ],
        }),
      )
      await mount(Efectivo)
      const rows = all('[data-safe]')
      expect(rows.map(text)).toEqual([
        'Caja fuerte centro 3 bolsas selladas $5,000.00',
        'Caja fuerte norte 1 bolsa sellada $5,000.00',
      ])
      expect(
        root.querySelector('[data-safe] [data-efectivo-action]'),
      ).toBeNull()
      rows[1].querySelector('button').click()
      expect(state4.replace).toHaveBeenCalledWith({
        query: { caja: 'SAFE-2' },
      })

      app.unmount()
      root.remove()
      state4.route = { query: { caja: 'SAFE-2' }, params: {} }
      await mount(Efectivo)
      expect(root.querySelector('[data-safe]')).toBeNull()
      expect(
        all('[data-efectivo-acciones] [data-efectivo-action]').map(text),
      ).toEqual(['Ingresar', 'Contar'])
    })

    it('keeps the screen when a reload fails, says why and retries', async () => {
      state4.call.mockResolvedValue(homeRead())
      await mount(Efectivo)
      state4.call.mockRejectedValueOnce(
        Object.assign(new Error('call'), { messages: ['Sin conexión'] }),
      )
      await page.value.reload()
      await nextTick()
      const line = root.querySelector('[data-efectivo-reload-error]')
      expect(text(line)).toBe('Sin conexión Reintentar')
      expect(waitingRows()).toHaveLength(2)

      line.querySelector('button').click()
      await vi.waitFor(() =>
        expect(root.querySelector('[data-efectivo-reload-error]')).toBeNull(),
      )
    })

    it('creates from the header on a desk and from the docked action on a phone', async () => {
      state4.call.mockResolvedValue(homeRead())
      await mount(Efectivo)
      expect(root.querySelector('[data-fab]')).not.toBeNull()
      expect(root.querySelector('[data-efectivo-sellar]')).toBeNull()

      width(1280)
      await nextTick()
      expect(root.querySelector('[data-fab]')).toBeNull()
      expect(text(root.querySelector('[data-efectivo-sellar]'))).toBe(
        'Sellar bolsa',
      )
    })

    it('marks a chosen bag on the secondary container, never the accent', async () => {
      state4.call.mockResolvedValue(homeRead())
      await mount(Efectivo)
      // A long press starts choosing with that bag.
      vi.useFakeTimers()
      try {
        root
          .querySelector('[data-bag="BAG-1"]')
          .dispatchEvent(
            new MouseEvent('pointerdown', { button: 0, bubbles: true }),
          )
        await vi.advanceTimersByTimeAsync(500)
      } finally {
        vi.useRealTimers()
      }
      await nextTick()
      const check = root.querySelector(
        '[data-bag="BAG-1"] [data-efectivo-check]',
      )
      expect(check.className).toContain('muelle-secondary-container')
      expect(check.className).not.toContain('surface-gray-10')
      expect(text(root.querySelector('[data-efectivo-bulk]'))).toContain(
        '1 bolsa',
      )
    })

    it('while choosing, a bag of another safe keeps its icon and cannot be tapped', async () => {
      state4.call.mockResolvedValue(
        homeRead({
          safes: [
            safe(),
            safe({
              safe: 'SAFE-2',
              title: 'Caja fuerte norte',
              bags: [bag('BAG-5', 'S-0005', 'Unverified', 100, 'jenni@x')],
              waiting: [],
            }),
          ],
        }),
      )
      await mount(Efectivo)
      vi.useFakeTimers()
      try {
        root
          .querySelector('[data-bag="BAG-1"]')
          .dispatchEvent(
            new MouseEvent('pointerdown', { button: 0, bubbles: true }),
          )
        await vi.advanceTimersByTimeAsync(500)
      } finally {
        vi.useRealTimers()
      }
      await nextTick()
      // Its own safe's bags offer the check target; the other safe's bag
      // keeps the banknote and its state dot, and its row is shut.
      expect(
        root.querySelector('[data-bag="BAG-3"] [data-efectivo-check]'),
      ).not.toBeNull()
      const other = root.querySelector('[data-bag="BAG-5"]')
      expect(other.querySelector('[data-efectivo-check]')).toBeNull()
      expect(other.querySelector('.lucide-banknote')).not.toBeNull()
      expect(other.querySelector('[data-state-dot]')).not.toBeNull()
      const button = other.querySelector('[data-ui-list-row]')
      expect(button.disabled).toBe(true)
      button.click()
      await nextTick()
      expect(text(root.querySelector('[data-efectivo-bulk]'))).toContain(
        '1 bolsa',
      )
    })
  })

  describe('Bolsa', () => {
    const read = {
      bag: bag('BAG-1', 'S-0001', 'Unverified', 910, 'teresa@x'),
      safe: safe(),
      people,
      counts: [],
      events: [],
      me: 'karla@x',
    }

    it('puts the next step in the hero on a desk and docks it on a phone', async () => {
      state4.call.mockImplementation(async (method) =>
        method.endsWith('.bag') ? read : { photos: [], can_upload: false },
      )
      await mount(EfectivoBolsa, { name: 'BAG-1' })
      expect(text(root.querySelector('[data-fab]'))).toBe('Contar y verificar')
      expect(
        root.querySelector('[data-efectivo-bolsa-hero] [data-efectivo-next]'),
      ).toBeNull()

      width(1280)
      await nextTick()
      expect(root.querySelector('[data-fab]')).toBeNull()
      expect(
        text(
          root.querySelector('[data-efectivo-bolsa-hero] [data-efectivo-next]'),
        ),
      ).toBe('Contar y verificar')
    })
  })

  // Every custody step answers at the tap: the sheet closes, the
  // rows wear what the worker asked, the instruction waits in one queue with its
  // request ID, and one read of the safes it touched follows the run.
  describe('steps answer at the tap', () => {
    const WRITE = /cash_custody\.(service|batch)\.command$|authorize_posting$/
    // each instruction waits until the spec answers it
    let held
    let bolsa
    const homeReads = () =>
      state4.call.mock.calls.filter(([m]) => m.endsWith('.shell.home'))
    // the page's sheets render in place while open (the BottomSheet stub)
    const openSheet = () => root.querySelector('[data-sheet]')
    const payload = (n) => JSON.parse(held[n].args.payload)
    const firstBag = () => root.querySelector('[data-efectivo-bags] [data-bag]')
    const refusal = (message) =>
      Object.assign(new Error('x'), { status: 417, messages: [message] })

    beforeEach(() => {
      held = []
      bolsa = {
        bag: bag('BAG-1', 'S-0001', 'Unverified', 910, 'teresa@x'),
        safe: safe(),
        people,
        counts: [],
        events: [],
        me: 'karla@x',
      }
      state4.call.mockImplementation((method, args) => {
        if (WRITE.test(method))
          return new Promise((resolve, reject) =>
            held.push({ method, args, resolve, reject }),
          )
        if (method.endsWith('.shell.home')) return Promise.resolve(homeRead())
        if (method.endsWith('.shell.bag')) return Promise.resolve(bolsa)
        return Promise.resolve({ photos: [], can_upload: false })
      })
    })
    afterEach(async () => {
      // nothing stays in the queue for the next spec
      await vi.waitFor(() => {
        for (const c of held) c.resolve({})
        expect(custodyWrites.queued).toBe(0)
      })
    })

    async function confirmSheet(fill = () => {}) {
      await vi.waitFor(() =>
        expect(
          openSheet()?.querySelector('[data-efectivo-confirm]'),
        ).toBeTruthy(),
      )
      const sheet = openSheet()
      await fill(sheet)
      await nextTick()
      sheet.querySelector('[data-efectivo-confirm]').click()
      for (let i = 0; i < 4; i += 1) await nextTick()
    }
    const onePiece = (sheet) =>
      sheet
        .querySelector('[data-face] button[aria-label^="Una pieza más"]')
        .click()
    async function sealOne(seal = '') {
      root.querySelector('[data-fab]').click()
      await confirmSheet(async (sheet) => {
        onePiece(sheet)
        if (!seal) return
        const input = sheet.querySelector('[data-efectivo-seal]')
        input.value = seal
        input.dispatchEvent(new Event('input'))
      })
    }

    it('«Sellar bolsa» closes at the tap; the bag reads «Sellando…» with its amount until the server names it', async () => {
      await mount(Efectivo)
      const reads = homeReads().length
      await sealOne()
      expect(openSheet()).toBeNull()
      expect(held).toHaveLength(1)
      expect(text(firstBag())).toBe(
        'Sello asignándose Responde karla $1,000.00 Sellando…',
      )
      // no page for it until the server names it, and it does not light up
      expect(firstBag().querySelector('a')).toBeNull()
      expect(firstBag().className).not.toContain('ef-flash')
      expect(seals().slice(1)).toEqual(['S-0001', 'S-0002', 'S-0003'])

      held[0].resolve({ bag: 'BAG-9', seal: 'S-0100', amount: 1000 })
      await vi.waitFor(() => expect(text(firstBag())).toContain('S-0100'))
      expect(text(firstBag())).not.toContain('Sellando…')
      // one read after it: the safe it touched
      await vi.waitFor(() => expect(homeReads()).toHaveLength(reads + 1), {
        timeout: 3000,
      })
      expect(homeReads().at(-1)[1].safes).toBe('["SAFE-1"]')
    })

    it('a bag still being sealed adds no state chip to the bags around it', async () => {
      const unverified = safe({
        bags: safe().bags.filter((b) => b.state === 'Unverified'),
      })
      state4.call.mockImplementation((method, args) => {
        if (WRITE.test(method))
          return new Promise((resolve, reject) =>
            held.push({ method, args, resolve, reject }),
          )
        return Promise.resolve(homeRead({ safes: [unverified] }))
      })
      await mount(Efectivo)
      await sealOne()
      expect(text(firstBag())).toContain('Sellando…')
      expect(text(root.querySelector('[data-efectivo-bags]'))).not.toContain(
        'Falta verificar',
      )
    })

    it('two seals in a row reach the server in order, each with its own request ID, and one read follows the run', async () => {
      await mount(Efectivo)
      const reads = homeReads().length
      await sealOne('S-0101')
      await sealOne('S-0102')
      expect(seals().slice(0, 2)).toEqual(['S-0102', 'S-0101'])
      // the second waits for the first
      expect(held).toHaveLength(1)
      expect(payload(0).seal).toBe('S-0101')
      held[0].resolve({ bag: 'BAG-11', seal: 'S-0101', amount: 1000 })
      await vi.waitFor(() => expect(held).toHaveLength(2))
      expect(payload(1).seal).toBe('S-0102')
      expect(payload(1).request_id).not.toBe(payload(0).request_id)
      expect(homeReads()).toHaveLength(reads)
      held[1].resolve({ bag: 'BAG-12', seal: 'S-0102', amount: 1000 })
      await vi.waitFor(() => expect(homeReads()).toHaveLength(reads + 1), {
        timeout: 3000,
      })
    })

    it('a refused seal puts the row back and opens the sheet again as it was, with the reason', async () => {
      await mount(Efectivo)
      await sealOne('S-0100')
      expect(openSheet()).toBeNull()
      held[0].reject(
        refusal(
          'Este sello de bolsa ya se utilizó en el sitio. Elige un sello nuevo.',
        ),
      )
      await vi.waitFor(() =>
        expect(
          openSheet()?.querySelector('[data-efectivo-error]'),
        ).toBeTruthy(),
      )
      const sheet = openSheet()
      expect(text(sheet.querySelector('[data-efectivo-error]'))).toBe(
        'Este sello de bolsa ya se utilizó en el sitio. Elige un sello nuevo.',
      )
      expect(sheet.querySelector('[data-efectivo-seal]').value).toBe('S-0100')
      expect(text(sheet.querySelector('[data-efectivo-total]'))).toBe(
        '$1,000.00',
      )
      expect(seals()).toEqual(['S-0001', 'S-0002', 'S-0003'])
    })

    it('a lost answer is sent again with the same request ID while the bag stays «Sellando…»', async () => {
      await mount(Efectivo)
      await sealOne('S-0100')
      held[0].reject(Object.assign(new Error('Failed to fetch'), { status: 0 }))
      await vi.waitFor(() => expect(held).toHaveLength(2), { timeout: 3000 })
      expect(payload(1).request_id).toBe(payload(0).request_id)
      expect(text(firstBag())).toContain('Sellando…')
      expect(openSheet()).toBeNull()
      held[1].resolve({ bag: 'BAG-9', seal: 'S-0100', amount: 1000 })
      await vi.waitFor(() =>
        expect(text(firstBag())).not.toContain('Sellando…'),
      )
    })

    // The answer of a seal lost on its first send and on both resends.
    async function lostThrice() {
      const lost = () =>
        Object.assign(new Error('Failed to fetch'), { status: 0 })
      held[0].reject(lost())
      for (const [n, wait] of RESEND_MS.entries()) {
        await vi.advanceTimersByTimeAsync(wait)
        held[n + 1].reject(lost())
      }
      await vi.advanceTimersByTimeAsync(10)
      return lost
    }

    it('an answer lost after the resends is asked once more after the read: a seal the server kept closes with nothing reopened', async () => {
      await mount(Efectivo)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        await sealOne('S-0100')
        const reads = homeReads().length
        await lostThrice()
        expect(held).toHaveLength(3)
        // nothing reopens before the read says what the server kept
        expect(openSheet()).toBeNull()
        expect(text(firstBag())).toContain('Sellando…')
        await vi.advanceTimersByTimeAsync(SETTLE_MS + 10)
        expect(homeReads()).toHaveLength(reads + 1)
        expect(held).toHaveLength(4)
        expect(payload(3).request_id).toBe(payload(0).request_id)
        held[3].resolve({ bag: 'BAG-9', seal: 'S-0100', amount: 1000 })
        await vi.advanceTimersByTimeAsync(10)
      } finally {
        vi.useRealTimers()
      }
      expect(openSheet()).toBeNull()
      expect(seals()).toContain('S-0100')
    })

    it('a seal still unanswered after the read opens again as it was, with the same request ID', async () => {
      await mount(Efectivo)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        await sealOne('S-0100')
        const lost = await lostThrice()
        await vi.advanceTimersByTimeAsync(SETTLE_MS + 10)
        held[3].reject(lost())
        await vi.advanceTimersByTimeAsync(10)
      } finally {
        vi.useRealTimers()
      }
      await vi.waitFor(() =>
        expect(
          openSheet()?.querySelector('[data-efectivo-error]'),
        ).toBeTruthy(),
      )
      expect(openSheet().querySelector('[data-efectivo-seal]').value).toBe(
        'S-0100',
      )
      expect(seals()).not.toContain('Sello asignándose')
      openSheet().querySelector('[data-efectivo-confirm]').click()
      await vi.waitFor(() => expect(held).toHaveLength(5))
      expect(payload(4).request_id).toBe(payload(0).request_id)
    })

    it('a seal still unanswered when the worker opens a bag is asked again from that page, never shown as «No se guardó»', async () => {
      const lost = () =>
        Object.assign(new Error('Failed to fetch'), { status: 0 })
      toast.error.mockClear()
      await mount(Efectivo)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        await sealOne('S-0100')
        held[0].reject(lost())
        await vi.advanceTimersByTimeAsync(10)
        // the worker taps a bag while the resends go
        app.unmount()
        root.remove()
        await mount(EfectivoBolsa, { name: 'BAG-1' })
        const reads = state4.call.mock.calls.length
        for (const [n, wait] of RESEND_MS.entries()) {
          await vi.advanceTimersByTimeAsync(wait)
          held[n + 1].reject(lost())
        }
        await vi.advanceTimersByTimeAsync(10)
        // the bag's page reads, then asks once more with the same request ID
        await vi.waitFor(() => expect(held).toHaveLength(4))
        expect(
          state4.call.mock.calls
            .slice(reads)
            .some(([m]) => m.endsWith('.shell.bag')),
        ).toBe(true)
        expect(payload(3).request_id).toBe(payload(0).request_id)
        expect(toast.error).not.toHaveBeenCalled()
        held[3].reject(lost())
        await vi.advanceTimersByTimeAsync(SETTLE_MS + 10)
      } finally {
        vi.useRealTimers()
      }
      await vi.waitFor(() => expect(toast.error).toHaveBeenCalledOnce())
      expect(toast.error.mock.calls[0][0]).toBe(
        'Sin respuesta a «Sellar una bolsa»: revisa en Efectivo si quedó antes de repetirlo.',
      )
      expect(held).toHaveLength(4)
      expect(openSheet()).toBeNull()
    })

    it('a seal left without an answer on a closed page is asked again by the next Efectivo page, and a seal the server kept closes quietly', async () => {
      const lost = () =>
        Object.assign(new Error('Failed to fetch'), { status: 0 })
      toast.error.mockClear()
      await mount(Efectivo)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        await sealOne('S-0100')
        held[0].reject(lost())
        await vi.advanceTimersByTimeAsync(10)
        app.unmount()
        root.remove()
        for (const [n, wait] of RESEND_MS.entries()) {
          await vi.advanceTimersByTimeAsync(wait)
          held[n + 1].reject(lost())
        }
        await vi.advanceTimersByTimeAsync(SETTLE_MS + 10)
      } finally {
        vi.useRealTimers()
      }
      // nothing to read it on: no verdict yet
      expect(held).toHaveLength(3)
      expect(toast.error).not.toHaveBeenCalled()
      await mount(Efectivo)
      await vi.waitFor(() => expect(held).toHaveLength(4))
      expect(payload(3).request_id).toBe(payload(0).request_id)
      // it shows here as the step it is while it is asked
      expect(text(firstBag())).toContain('Sellando…')
      held[3].resolve({ bag: 'BAG-9', seal: 'S-0100', amount: 1000 })
      await vi.waitFor(() => expect(seals()).toContain('S-0100'))
      expect(seals()).not.toContain('Sello asignándose')
      expect(toast.error).not.toHaveBeenCalled()
      expect(openSheet()).toBeNull()
    })

    it('a sheet still sliding out closes nothing the page opened since', async () => {
      const closes = vi.fn()
      const shown = shallowReactive({
        step: null,
        take: async () => ({ taken: true }),
        onClose: closes,
      })
      await mount(StepHost, shown)
      // what a sheet tells StepHost when it closes
      const closed = (type) =>
        page.value.$.subTree.children
          .find((c) => c.type?.__asyncResolved === type)
          .props['onUpdate:open'](false)
      shown.step = unpackBag(bag('BAG-2', 'S-0002', 'Available', 200), safe())
      await vi.waitFor(() =>
        expect(openSheet()?.getAttribute('data-sheet')).toBe('Abrir S-0002'),
      )
      // a refused seal opens while the bag's sheet slides out
      shown.step = sealBag(safe())
      await vi.waitFor(() =>
        expect(openSheet()?.getAttribute('data-sheet')).toBe(
          'Sellar una bolsa',
        ),
      )
      closed(PasoSheet)
      expect(closes).not.toHaveBeenCalled()
      closed(ConteoSheet)
      expect(closes).toHaveBeenCalledOnce()
    })

    it('«Guardar conteo» keeps the count blind: «Contada · guardando» until the server says whether it matched', async () => {
      await mount(EfectivoBolsa, { name: 'BAG-1' })
      const hero = () => root.querySelector('[data-efectivo-bolsa-hero]')
      root.querySelector('[data-fab]').click()
      await confirmSheet(onePiece)
      expect(openSheet()).toBeNull()
      expect(text(hero())).toContain('Contada · guardando')
      expect(text(hero())).not.toMatch(/verificada|diferencia|cuadr/i)
      expect(root.querySelector('[data-fab]')).toBeNull()
      expect(held[0].args.action).toBe('verify')

      bolsa = { ...bolsa, bag: { ...bolsa.bag, state: 'Disputed' } }
      held[0].resolve({ bag: 'BAG-1', state: 'Disputed', amount: 1000 })
      await vi.waitFor(() => expect(text(hero())).toContain('Con diferencia'))
    })

    it('«Salgo al banco» on the trip card leaves at once and its bag reads «Saliendo al banco…»', async () => {
      const trip = safe({
        waiting: [{ kind: 'trip', name: 'SAFE-1', action: 'bank_trip' }],
        bank_trip: {
          on: true,
          due: true,
          bank: 'Banorte',
          bags: [{ name: 'BAG-2', seal: 'S-0002', amount: 200 }],
          amount: 200,
        },
      })
      state4.call.mockImplementation((method, args) => {
        if (WRITE.test(method))
          return new Promise((resolve, reject) =>
            held.push({ method, args, resolve, reject }),
          )
        return Promise.resolve(homeRead({ safes: [trip] }))
      })
      await mount(Efectivo)
      root.querySelector('[data-efectivo-viajes] [data-viaje-accion]').click()
      await nextTick()
      await nextTick()
      expect(root.querySelector('[data-efectivo-viajes]')).toBeNull()
      expect(text(root.querySelector('[data-bag="BAG-2"]'))).toContain(
        'Saliendo al banco…',
      )
      expect(held[0].args.action).toBe('dispatch')
      expect(JSON.parse(held[0].args.payload).bags).toEqual(['BAG-2'])

      // refused: the card is back as the worker left it, with the reason
      held[0].reject(refusal('S-0002: Only verified bags can leave.'))
      await vi.waitFor(() =>
        expect(
          text(
            root.querySelector('[data-efectivo-viajes] [data-viaje-problema]'),
          ),
        ).toBe('S-0002: Only verified bags can leave.'),
      )
      expect(text(root.querySelector('[data-bag="BAG-2"]'))).not.toContain(
        'Saliendo',
      )
    })

    it('a trip card keeps its request ID for the same bags after a lost answer, never for other bags', async () => {
      const card = (...names) => ({
        key: 'viaje:SAFE-1',
        props: {
          stage: 'salir',
          safe: safe(),
          bags: names.map((name) => ({ name })),
        },
      })
      const leave = (step, bags) =>
        step.submit({ action: 'dispatch', bags }).catch((error) => error)
      const first = leave(tripStep(card('BAG-2')), ['BAG-2'])
      held[0].reject(Object.assign(new Error('Failed to fetch'), { status: 0 }))
      expect((await first).lost).toBe(true)
      leave(tripStep(card('BAG-2')), ['BAG-2'])
      leave(tripStep(card('BAG-2', 'BAG-7')), ['BAG-2', 'BAG-7'])
      await vi.waitFor(() => expect(held).toHaveLength(3))
      expect(payload(1).request_id).toBe(payload(0).request_id)
      expect(payload(2).request_id).not.toBe(payload(0).request_id)
    })

    it('«Autorizar» waits for the server, is sent once, and the request leaves without reading every safe', async () => {
      state4.call.mockImplementation((method, args) => {
        if (WRITE.test(method))
          return new Promise((resolve, reject) =>
            held.push({ method, args, resolve, reject }),
          )
        return Promise.resolve(
          homeRead({
            authorizations: [
              {
                name: 'AUTH-1',
                document_type: 'Journal Entry',
                document_name: 'JV-1',
                event: 'submit',
                requested_by: 'jenni@x',
                request_reason: 'Pago al proveedor',
                amount_minor: '10000',
                legs: [],
              },
            ],
          }),
        )
      })
      await mount(Efectivo)
      const reads = homeReads().length
      root
        .querySelector('[data-waiting-kind="authorization"] [data-ui-list-row]')
        .click()
      await confirmSheet(async (sheet) => {
        for (const [field, value] of [
          ['reason', 'Revisado con la factura'],
          ['password', 'secreto'],
        ]) {
          const input = sheet.querySelector(`[data-field="${field}"]`)
          input.value = value
          input.dispatchEvent(new Event('input'))
        }
      })
      expect(openSheet()).not.toBeNull()
      expect(text(openSheet().querySelector('[data-efectivo-confirm]'))).toBe(
        'Guardando…',
      )
      expect(held).toHaveLength(1)
      held[0].resolve({})
      await vi.waitFor(() => expect(openSheet()).toBeNull())
      expect(waitingRows().join(' ')).not.toContain('Autorizar un registro')
      await vi.waitFor(() => expect(homeReads()).toHaveLength(reads + 1), {
        timeout: 3000,
      })
      expect(homeReads().at(-1)[1].safes).toBe('[]')
      expect(held).toHaveLength(1)
    })

    async function longPress(name) {
      const row = root.querySelector(`[data-bag="${name}"]`)
      // the clock stays real: Vue ignores a click older than the listener it reaches
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        row.dispatchEvent(
          new MouseEvent('pointerdown', { button: 0, bubbles: true }),
        )
        await vi.advanceTimersByTimeAsync(500)
        row.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }))
        await vi.advanceTimersByTimeAsync(1)
      } finally {
        vi.useRealTimers()
      }
      await nextTick()
    }

    it('«Contar una por una» after a refused count of the pile opens the first bag’s count', async () => {
      const counted = safe({ can: { ...safe().can, verify_together: true } })
      state4.call.mockImplementation((method, args) => {
        if (WRITE.test(method))
          return new Promise((resolve, reject) =>
            held.push({ method, args, resolve, reject }),
          )
        return Promise.resolve(homeRead({ safes: [counted] }))
      })
      await mount(Efectivo)
      await longPress('BAG-1')
      root.querySelector('[data-bag="BAG-3"] [data-ui-list-row]').click()
      await nextTick()
      root.querySelector('[data-efectivo-bulk-main]').click()
      await confirmSheet(onePiece)
      expect(held[0].args.action).toBe('verify_together')
      held[0].reject(
        refusal(
          'El conteo no cuadra con lo que suman las bolsas: cuéntalas una por una.',
        ),
      )
      await vi.waitFor(() =>
        expect(
          openSheet()?.querySelector('[data-efectivo-fallback]'),
        ).toBeTruthy(),
      )
      expect(openSheet().getAttribute('data-sheet')).toBe(
        'Contar 2 bolsas juntas',
      )
      openSheet().querySelector('[data-efectivo-fallback]').click()
      await vi.waitFor(() =>
        expect(openSheet()?.getAttribute('data-sheet')).toBe(
          'Contar S-0001 · 1 de 2',
        ),
      )
      expect(held).toHaveLength(1)
    })

    it('a second tap on a sheet that is closing sends nothing', async () => {
      await mount(Efectivo)
      root.querySelector('[data-fab]').click()
      await vi.waitFor(() =>
        expect(
          openSheet()?.querySelector('[data-efectivo-confirm]'),
        ).toBeTruthy(),
      )
      onePiece(openSheet())
      await nextTick()
      const button = openSheet().querySelector('[data-efectivo-confirm]')
      // two taps before the page repaints
      button.click()
      button.click()
      for (let i = 0; i < 4; i += 1) await nextTick()
      expect(openSheet()).toBeNull()
      // and one while the sheet slides out, its button free again
      button.disabled = false
      button.click()
      for (let i = 0; i < 4; i += 1) await nextTick()
      held[0].resolve({ bag: 'BAG-9', seal: 'S-0100', amount: 1000 })
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(held).toHaveLength(1)
      expect(seals().filter((s) => s === 'S-0100')).toHaveLength(1)
      expect(seals()).not.toContain('Sello asignándose')
    })

    it('a long press on a bag still being sealed does not start choosing', async () => {
      await mount(Efectivo)
      await sealOne()
      expect(text(firstBag())).toContain('Sellando…')
      const name = firstBag().getAttribute('data-bag')
      await longPress(name)
      held[0].resolve({ bag: 'BAG-9', seal: 'S-0100', amount: 1000 })
      await vi.waitFor(() => expect(seals()).toContain('S-0100'))
      expect(root.querySelector('[data-efectivo-check]')).toBeNull()
      expect(root.querySelector('[data-fab]')).not.toBeNull()
    })

    it('a read of every safe that started before the read after a run still brings the other safes', async () => {
      const norte = (bags) =>
        safe({
          safe: 'SAFE-2',
          title: 'Caja fuerte norte',
          bags,
          waiting: [],
        })
      const first = [bag('BAG-5', 'S-0005', 'Available', 100, 'jenni@x')]
      const reads = []
      state4.call.mockImplementation((method, args) => {
        if (WRITE.test(method))
          return new Promise((resolve, reject) =>
            held.push({ method, args, resolve, reject }),
          )
        if (method.endsWith('.shell.home') && reads.held)
          return new Promise((resolve) => reads.push({ args, resolve }))
        return Promise.resolve(homeRead({ safes: [safe(), norte(first)] }))
      })
      await mount(Efectivo)
      root.querySelector('[data-fab]').click()
      await vi.waitFor(() =>
        expect(openSheet()?.querySelector('[data-ui-list-row]')).toBeTruthy(),
      )
      openSheet().querySelector('[data-ui-list-row]').click()
      await confirmSheet(onePiece)
      reads.held = true
      held[0].resolve({ bag: 'BAG-9', seal: 'S-0100', amount: 1000 })
      // a teammate's change reads every safe while the run settles
      page.value.reload()
      await vi.waitFor(() => expect(reads).toHaveLength(2), { timeout: 3000 })
      const [whole, after] = reads
      expect(whole.args.safes).toBeUndefined()
      expect(after.args.safes).toBe('["SAFE-1"]')
      const sealed = {
        ...bag('BAG-9', 'S-0100', 'Unverified', 1000, 'karla@x'),
      }
      after.resolve(
        homeRead({
          safes: [safe({ bags: [sealed, ...safe().bags] })],
          scoped: ['SAFE-1'],
          cajas: undefined,
        }),
      )
      await vi.waitFor(() => expect(seals()).toContain('S-0100'))
      whole.resolve(
        homeRead({
          safes: [
            safe(),
            norte([...first, bag('BAG-6', 'S-0006', 'Available', 50, 'x@x')]),
          ],
        }),
      )
      await vi.waitFor(() => expect(seals()).toContain('S-0006'))
      expect(seals()).toContain('S-0100')
    })

    it('skips this tab’s own saves while a step is on its way, never a teammate’s afterwards', async () => {
      await mount(Efectivo)
      const { me } = live.options.at(-1)
      const later = vi
        .spyOn(Date, 'now')
        .mockReturnValue(new Date().getTime() + 60_000)
      expect(me()).toBe('')
      later.mockRestore()
      await sealOne()
      expect(me()).toBe('karla@x')
    })
  })

  // A photo shows at the tap from its copy on the device, goes up cut to
  // 2000 px behind the step it came with, and a refusal keeps it with «Reintentar».
  describe('photos at the tap', () => {
    const UPLOAD = /photos\.upload_photo$/
    const COMMAND = /cash_custody\.(service|batch)\.command$/
    const raw = () =>
      new File(['camera bytes, megabytes of them'], 'IMG_0001.jpg', {
        type: 'image/jpeg',
      })
    const light = () =>
      new File(['light'], 'IMG_0001.jpg', { type: 'image/jpeg' })
    let uploads
    let commands
    let listed
    let named = 0
    const refusal = (message) =>
      Object.assign(new Error('x'), { status: 417, messages: [message] })
    const tile = () =>
      root.querySelector('section[aria-label="Fotos"] [data-estado]')
    const photoReads = () =>
      state4.call.mock.calls.filter(([m]) => m.endsWith('.list_photos'))

    async function digestOf(file) {
      const bytes = await crypto.subtle.digest(
        'SHA-256',
        await file.arrayBuffer(),
      )
      return [...new Uint8Array(bytes)]
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 24)
    }

    function pick(input, file) {
      Object.defineProperty(input, 'files', {
        value: [file],
        configurable: true,
      })
      input.dispatchEvent(new Event('change'))
    }

    beforeEach(() => {
      uploads = []
      commands = []
      listed = []
      URL.createObjectURL = vi.fn(() => 'blob:foto')
      URL.revokeObjectURL = vi.fn()
      photoStub.prepare = vi.fn(async () => light())
      toast.error.mockClear()
      state4.call.mockImplementation((method, args) => {
        if (UPLOAD.test(method))
          return new Promise((resolve, reject) =>
            uploads.push({ args, resolve, reject }),
          )
        if (COMMAND.test(method))
          return new Promise((resolve, reject) =>
            commands.push({ args, resolve, reject }),
          )
        if (method.endsWith('.shell.home')) return Promise.resolve(homeRead())
        if (method.endsWith('.shell.bag'))
          return Promise.resolve({
            bag: bag(args.name, 'S-0001', 'Unverified', 910, 'teresa@x'),
            safe: safe(),
            people,
            counts: [],
            events: [],
            me: 'karla@x',
          })
        return Promise.resolve({
          photos: listed,
          can_upload: true,
          max_photos: 6,
        })
      })
    })
    afterEach(async () => {
      photoStub.prepare = null
      await vi.waitFor(() => {
        for (const c of [...uploads, ...commands]) c.resolve({})
        expect(custodyWrites.queued).toBe(0)
      })
    })

    /** A bag page of its own for each spec: what one sent stays with its bag. */
    async function bagPage() {
      named += 1
      const name = `BAG-F${named}`
      await mount(EfectivoBolsa, { name })
      await vi.waitFor(() =>
        expect(
          root.querySelector('section[aria-label="Fotos"] input[type=file]'),
        ).toBeTruthy(),
      )
      return name
    }
    const addPhoto = () =>
      pick(
        root.querySelector('section[aria-label="Fotos"] input[type=file]'),
        raw(),
      )

    it('«Agregar foto» shows the photo at the tap and sends the light copy, not the camera file', async () => {
      const name = await bagPage()
      const reads = photoReads().length
      addPhoto()
      await nextTick()
      // on screen before anything went up
      expect(tile().dataset.estado).toBe('sending')
      expect(tile().querySelector('img').getAttribute('src')).toBe('blob:foto')
      expect(text(tile())).toBe('Subiendo…')
      await vi.waitFor(() => expect(uploads).toHaveLength(1))
      expect(photoStub.prepare).toHaveBeenCalledOnce()
      expect(photoStub.prepare.mock.calls[0][0].name).toBe('IMG_0001.jpg')
      expect(uploads[0].args.name).toBe(name)
      expect(atob(uploads[0].args.content.split(',')[1])).toBe('light')

      uploads[0].resolve({
        name: 'F-1',
        file_url: '/private/files/f-1.jpg',
        file_name: 'f-1.jpg',
      })
      await vi.waitFor(() => expect(tile().dataset.estado).toBe('saved'))
      // the answer is the list: no second read, the copy on the device stays
      expect(photoReads()).toHaveLength(reads)
      expect(tile().querySelector('a').getAttribute('href')).toBe(
        '/private/files/f-1.jpg',
      )
      expect(tile().querySelector('img').getAttribute('src')).toBe('blob:foto')
      expect(text(tile())).toBe('')
    })

    it('a refused photo stays with the reason and «Reintentar», which sends the same bytes', async () => {
      await bagPage()
      addPhoto()
      await vi.waitFor(() => expect(uploads).toHaveLength(1))
      uploads[0].reject(
        refusal('La foto no llegó completa. Inténtalo de nuevo.'),
      )
      await vi.waitFor(() => expect(tile().dataset.estado).toBe('failed'))
      const alert = root.querySelector(
        'section[aria-label="Fotos"] [role="alert"]',
      )
      expect(text(alert)).toBe(
        'No se subió la foto: La foto no llegó completa. Inténtalo de nuevo.',
      )
      // under the tiles: the reason coming or going never moves them
      expect(
        tile().compareDocumentPosition(alert) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      // the tile's two tools in one row, «Reintentar» first
      const tools = tile().querySelector(
        '[data-efectivo-foto-reintentar]',
      ).parentElement
      expect(
        [...tools.children].map((b) => b.getAttribute('aria-label') || text(b)),
      ).toEqual(['Reintentar', 'Quitar'])
      // its own page says so: no toast on top
      expect(toast.error).not.toHaveBeenCalled()

      tile().querySelector('[data-efectivo-foto-reintentar]').click()
      await vi.waitFor(() => expect(uploads).toHaveLength(2))
      expect(uploads[1].args.content).toBe(uploads[0].args.content)
      expect(photoStub.prepare).toHaveBeenCalledOnce()
      expect(tile().dataset.estado).toBe('sending')
      uploads[1].resolve({ name: 'F-2', file_url: '/private/files/f-2.jpg' })
      await vi.waitFor(() => expect(tile().dataset.estado).toBe('saved'))
      expect(
        root.querySelector('section[aria-label="Fotos"] [role="alert"]'),
      ).toBeNull()
    })

    it("the new tile, then a refusal's reason, come into the bag page's scroller when it sits at its end", async () => {
      await bagPage()
      // the page scrolled to its end, the dock under its bottom edge: what comes next lands below it
      const scroller = root.querySelector('[data-efectivo-bolsa]')
      scroller.style.overflowY = 'auto'
      Object.defineProperty(scroller, 'scrollHeight', { value: 1200 })
      Object.defineProperty(scroller, 'clientHeight', { value: 500 })
      scroller.scrollTop = 700
      scroller.scrollTo = vi.fn()
      const box = vi
        .spyOn(Element.prototype, 'getBoundingClientRect')
        .mockImplementation(function () {
          if (this === scroller) return { top: 0, height: 500 }
          if (this.matches('[role="alert"]')) return { top: 520, height: 60 }
          if (this.matches('[data-estado]')) return { top: 434, height: 132 }
          return { top: 0, height: 0 }
        })
      try {
        addPhoto()
        // the tile's foot, «Subiendo…», at the scroller's bottom edge: 700 + 434 + 132 - 500
        await vi.waitFor(() =>
          expect(scroller.scrollTo).toHaveBeenCalledWith({
            top: 766,
            behavior: 'smooth',
          }),
        )
        await vi.waitFor(() => expect(uploads).toHaveLength(1))
        uploads[0].reject(
          refusal('La foto no llegó completa. Inténtalo de nuevo.'),
        )
        await vi.waitFor(() => expect(tile().dataset.estado).toBe('failed'))
        // the reason under the tiles, whole: 700 + 520 + 60 - 500
        await vi.waitFor(() =>
          expect(scroller.scrollTo).toHaveBeenLastCalledWith({
            top: 780,
            behavior: 'smooth',
          }),
        )
        expect(scroller.scrollTo).toHaveBeenCalledTimes(2)
      } finally {
        box.mockRestore()
      }
    })

    it('a read that lists a photo before its answer came shows it once', async () => {
      const name = await bagPage()
      addPhoto()
      await vi.waitFor(() => expect(uploads).toHaveLength(1))
      // the server stored it; a teammate's change reads the bag before this tab has the answer
      listed = [
        {
          name: 'F-6',
          file_url: '/private/files/f-6.jpg',
          file_name: `cash-bag-${name}-${await digestOf(light())}.jpg`,
        },
      ]
      live.refresh.at(-1)()
      const shown = () =>
        all('section[aria-label="Fotos"] [data-estado]').map(
          (el) => el.dataset.estado,
        )
      await vi.waitFor(() => expect(shown()).toEqual(['saved']))
      expect(tile().querySelector('img').getAttribute('src')).toBe('blob:foto')
      uploads[0].resolve(listed[0])
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(shown()).toEqual(['saved'])
    })

    it('a refusal with no sentence of its own reads «Revisa tu conexión.»', async () => {
      await bagPage()
      addPhoto()
      await vi.waitFor(() => expect(uploads).toHaveLength(1))
      uploads[0].reject(
        Object.assign(
          new Error(
            'posawesome.posawesome.api.cash_custody.photos.upload_photo',
          ),
          { status: 413, messages: ['Internal Server Error'] },
        ),
      )
      await vi.waitFor(() => expect(tile().dataset.estado).toBe('failed'))
      expect(
        text(root.querySelector('section[aria-label="Fotos"] [role="alert"]')),
      ).toBe('No se subió la foto: Revisa tu conexión.')
    })

    it('a photo slow to go up holds the custody steps after it for a while, then goes on alone', async () => {
      await bagPage()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        addPhoto()
        await vi.waitFor(() => expect(uploads).toHaveLength(1))
        const after = vi.fn(async () => 'hecho')
        const next = custodyWrites.run(after, { settle: false })
        await vi.advanceTimersByTimeAsync(PHOTO_HOLD_MS / 2)
        expect(after).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(PHOTO_HOLD_MS)
        await expect(next).resolves.toBe('hecho')
        // still on its way: its tile says so until the server answers
        expect(tile().dataset.estado).toBe('sending')
        uploads[0].resolve({ name: 'F-5', file_url: '/private/files/f-5.jpg' })
        await vi.waitFor(() => expect(tile().dataset.estado).toBe('saved'))
      } finally {
        vi.useRealTimers()
      }
    })

    it('a photo whose answer was lost is looked for in the bag before it is called refused', async () => {
      await bagPage()
      addPhoto()
      await vi.waitFor(() => expect(uploads).toHaveLength(1))
      const reads = photoReads().length
      // the server kept it: its stored name carries its bytes' digest
      listed = [
        {
          name: 'F-3',
          file_url: '/private/files/f-3.jpg',
          file_name: `cash-bag-x-${await digestOf(light())}.jpg`,
        },
      ]
      uploads[0].reject(
        Object.assign(new Error('Failed to fetch'), { status: 0 }),
      )
      await vi.waitFor(() => expect(tile().dataset.estado).toBe('saved'))
      expect(photoReads()).toHaveLength(reads + 1)
      expect(uploads).toHaveLength(1)
      expect(tile().querySelector('[data-efectivo-foto-reintentar]')).toBeNull()
    })

    it('the seal photo shows at the pick and goes up after the seal; refused, the bag stays sealed and the toast offers «Reintentar»', async () => {
      await mount(Efectivo)
      root.querySelector('[data-fab]').click()
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-sheet] [data-efectivo-confirm]'),
        ).toBeTruthy(),
      )
      const sheet = root.querySelector('[data-sheet]')
      sheet
        .querySelector('[data-face] button[aria-label^="Una pieza más"]')
        .click()
      pick(sheet.querySelector('input[type=file]'), raw())
      await nextTick()
      expect(
        sheet.querySelector('[data-efectivo-foto]').getAttribute('src'),
      ).toBe('blob:foto')
      await nextTick()
      sheet.querySelector('[data-efectivo-confirm]').click()
      await vi.waitFor(() => expect(commands).toHaveLength(1))
      // the step took the photo: its copy on the device stays for the upload
      expect(URL.revokeObjectURL).not.toHaveBeenCalled()
      // nothing goes up before the seal is answered
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(uploads).toHaveLength(0)
      commands[0].resolve({ bag: 'BAG-9', seal: 'S-0100', amount: 1000 })
      await vi.waitFor(() => expect(uploads).toHaveLength(1))
      expect(uploads[0].args.name).toBe('BAG-9')
      expect(atob(uploads[0].args.content.split(',')[1])).toBe('light')
      uploads[0].reject(
        refusal('La foto no llegó completa. Inténtalo de nuevo.'),
      )
      await vi.waitFor(() => expect(toast.error).toHaveBeenCalledOnce())
      const [message, options] = toast.error.mock.calls[0]
      expect(message).toBe(
        'No se subió la foto de S-0100: La foto no llegó completa. Inténtalo de nuevo.',
      )
      expect(seals()).toContain('S-0100')
      expect(text(firstBagRow())).not.toContain('Sellando…')
      // «Reintentar» sends it again to the same bag
      expect(options.action.label).toBe('Reintentar')
      options.action.onClick()
      await vi.waitFor(() => expect(uploads).toHaveLength(2))
      expect(uploads[1].args.content).toBe(uploads[0].args.content)
      uploads[1].resolve({ name: 'F-4', file_url: '/private/files/f-4.jpg' })
    })

    it('a seal photo picked again, or left in a sheet closed without sealing, lets go of its copy on the device', async () => {
      let made = 0
      URL.createObjectURL = vi.fn(() => `blob:foto-${++made}`)
      const shown = shallowReactive({
        step: sealBag(safe()),
        take: async () => ({ taken: true }),
      })
      await mount(StepHost, shown)
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-sheet] [data-efectivo-confirm]'),
        ).toBeTruthy(),
      )
      const sheet = root.querySelector('[data-sheet]')
      pick(sheet.querySelector('input[type=file]'), raw())
      await nextTick()
      pick(sheet.querySelector('input[type=file]'), raw())
      await nextTick()
      expect(
        sheet.querySelector('[data-efectivo-foto]').getAttribute('src'),
      ).toBe('blob:foto-2')
      expect(URL.revokeObjectURL.mock.calls).toEqual([['blob:foto-1']])
      // the sheet closes without «Sellar bolsa»
      shown.step = null
      await vi.waitFor(() =>
        expect(URL.revokeObjectURL.mock.calls).toEqual([
          ['blob:foto-1'],
          ['blob:foto-2'],
        ]),
      )
      expect(commands).toHaveLength(0)
      expect(uploads).toHaveLength(0)
    })
    const firstBagRow = () =>
      root.querySelector('[data-efectivo-bags] [data-bag]')
  })

  describe('Cajas', () => {
    const stores = {
      stores: [
        {
          name: 'S1',
          store_name: 'Centro',
          status: 'Active',
          registers: 2,
          can_configure: false,
        },
      ],
      can_create_in: [],
    }
    const registers = {
      registers: [
        { name: 'REG-1', label: 'Caja 1', lifecycle: 'Ready' },
        { name: 'REG-2', label: 'Caja 2', lifecycle: 'Draft' },
      ],
      summary: { total: 2, attention: 1, open: 0, setup: 1 },
    }

    it('filters by chips with «Todas» first and none at zero; a failed search keeps the list', async () => {
      state4.call.mockImplementation(async (method, args) => {
        if (method.endsWith('list_stores')) return stores
        if (args.search)
          throw Object.assign(new Error('call'), { messages: ['Sin conexión'] })
        return registers
      })
      await mount(EfectivoCajas)
      expect(chips('[data-efectivo-cajas-chips]')).toEqual([
        'Todas 2',
        'Por atender 1',
        'Por configurar 1',
      ])
      root.querySelector('[data-chip="attention"]').click()
      await vi.waitFor(() =>
        expect(state4.call).toHaveBeenLastCalledWith(
          expect.stringMatching(/list_registers$/),
          expect.objectContaining({ filter: 'attention' }),
        ),
      )

      await type('caja 9')
      await vi.waitFor(() =>
        expect(text(root.querySelector('[data-efectivo-cajas-error]'))).toBe(
          'Sin conexión Reintentar',
        ),
      )
      expect(all('[data-caja]')).toHaveLength(2)
    })

    it('a slow search that fails after a newer one answered says nothing', async () => {
      let failSlow = null
      state4.call.mockImplementation(async (method, args) => {
        if (method.endsWith('list_stores')) return stores
        if (args.filter === 'attention')
          return new Promise((resolve, reject) => {
            failSlow = () =>
              reject(
                Object.assign(new Error('call'), {
                  messages: ['Sin conexión'],
                }),
              )
          })
        return registers
      })
      await mount(EfectivoCajas)
      root.querySelector('[data-chip="attention"]').click()
      await vi.waitFor(() => expect(failSlow).not.toBeNull())
      root.querySelector('[data-chip="setup"]').click()
      await vi.waitFor(() =>
        expect(state4.call).toHaveBeenLastCalledWith(
          expect.stringMatching(/list_registers$/),
          expect.objectContaining({ filter: 'setup' }),
        ),
      )
      await new Promise((done) => setTimeout(done, 0))
      failSlow()
      await new Promise((done) => setTimeout(done, 0))
      await nextTick()
      expect(root.querySelector('[data-efectivo-cajas-error]')).toBeNull()
      expect(all('[data-caja]')).toHaveLength(2)
    })

    it('a live reload that fails keeps the listed cajas and retries the whole read', async () => {
      state4.call.mockImplementation(async (method) =>
        method.endsWith('list_stores') ? stores : registers,
      )
      await mount(EfectivoCajas)
      state4.call.mockRejectedValueOnce(
        Object.assign(new Error('call'), { messages: ['Sin conexión'] }),
      )
      await page.value.reload()
      await nextTick()
      const line = root.querySelector('[data-efectivo-cajas-error]')
      expect(text(line)).toBe('Sin conexión Reintentar')
      expect(
        root.querySelector('[role="alert"]:not([data-efectivo-cajas-error])'),
      ).toBeNull()
      expect(all('[data-caja]')).toHaveLength(2)

      line.querySelector('button').click()
      await vi.waitFor(() =>
        expect(root.querySelector('[data-efectivo-cajas-error]')).toBeNull(),
      )
      expect(all('[data-caja]')).toHaveLength(2)
    })
  })
})

// Efectivo's home rows (components/efectivo/home.js), pure.
describe('efectivoInicio', () => {
  const safe = {
    safe: 'SAFE-1',
    currency: 'MXN',
    bags: [
      { name: 'B1', seal: 'S-1', state: 'Unverified', amount: 100 },
      { name: 'B2', seal: 'S-2', state: 'Unverified', amount: 50.25 },
      { name: 'B3', seal: 'S-3', state: 'Available', amount: 70 },
    ],
    counts: [],
    requests: [
      {
        name: 'R1',
        register_label: 'Caja 2',
        requested_by: 'jenni@x',
        amount_minor: '50000',
      },
    ],
    transfers: [],
    waiting: [
      { kind: 'bag', name: 'B1', action: 'verify' },
      { kind: 'request', name: 'R1' },
      { kind: 'bag', name: 'B2', action: 'verify' },
      { kind: 'bag', name: 'B3', action: 'dispatch' },
    ],
  }

  describe('Te toca', () => {
    it('keeps one row per step and groups the bags of one step where the first stood', () => {
      const rows = home.waitingRows([safe], { people: { 'jenni@x': 'Jenni' } })
      expect(rows.map((r) => r.kind)).toEqual(['bag', 'request', 'bag', 'bag'])
      const grouped = home.groupWaiting(rows)
      expect(
        grouped.map((r) => [r.kind, r.title, r.subtitle, r.amount]),
      ).toEqual([
        ['bags', 'Contar y verificar', '2 bolsas', '$150.25'],
        ['request', 'Cambio para Caja 2', 'Lo pide Jenni', '$500.00'],
        ['bag', 'Llevar al banco', 'S-3 · verificada', '$70.00'],
      ])
      expect(grouped[0]).toMatchObject({ chip: 'unverified' })
      expect(grouped[0]).not.toHaveProperty('count')
    })

    it('leaves a group without a total when one of its bags has no amount', () => {
      const unknown = {
        ...safe,
        bags: safe.bags.map((b) =>
          b.name === 'B2' ? { ...b, amount: null } : b,
        ),
      }
      const [group] = home.groupWaiting(home.waitingRows([unknown]))
      expect(group).toMatchObject({ kind: 'bags', subtitle: '2 bolsas' })
      expect(group.amount).toBe('')
    })

    it('reads an authorization in the currency of the safe it names', () => {
      const usd = { ...safe, safe: 'SAFE-USD', currency: 'USD', waiting: [] }
      const [row] = home.waitingRows([{ ...safe, waiting: [] }, usd], {
        authorizations: [
          {
            name: 'A1',
            event: 'cancel',
            document_name: 'PE-1',
            requested_by: 'jenni@x',
            amount_minor: '1250',
            legs: [{ account: 'Caja USD', safe: 'SAFE-USD' }],
          },
        ],
      })
      expect(row.currency).toBe('USD')
      expect(row.amount).toContain('12.50')
      expect(row.amount).not.toBe('$12.50')

      // Scoped to the peso safe, the dollar safe it names still gives the currency.
      const [scoped] = home.waitingRows([{ ...safe, waiting: [] }], {
        authorizations: [
          {
            name: 'A1',
            event: 'cancel',
            document_name: 'PE-1',
            requested_by: 'jenni@x',
            amount_minor: '1250',
            legs: [{ account: 'Caja USD', safe: 'SAFE-USD' }],
          },
        ],
        currencySafes: [{ ...safe, waiting: [] }, usd],
      })
      expect(scoped.currency).toBe('USD')
    })
  })

  describe('bags', () => {
    it('offers «Todas» and the states that hold bags, and says which chip a part opens', () => {
      expect(home.bagChips(safe.bags)).toEqual([
        { value: '', label: 'Todas' },
        { value: 'unverified', label: 'Por verificar', count: 2 },
        { value: 'ready', label: 'Listas', count: 1 },
      ])
      expect(home.chipOfState('In Transit')).toBe('transit')
      expect(home.chipStates('')).toEqual(home.OPEN_STATES)
    })

    it('matches a seal, a person or an amount, never the other way round', () => {
      const b = {
        seal: 'QA-0048',
        amount: 910,
        currency: 'MXN',
        state: 'Unverified',
        prepared_by: 'teresa@x',
        shift: { cashier: 'teresa@x' },
      }
      const people = { 'teresa@x': 'Teresa Ruiz' }
      expect(home.bagMatches(b, '0048', people)).toBe(true)
      expect(home.bagMatches(b, 'teresa', people)).toBe(true)
      expect(home.bagMatches(b, '$910', people)).toBe(true)
      expect(home.bagMatches(b, 'jenni', people)).toBe(false)
      expect(home.bagMatches(b, '', people)).toBe(true)
    })
  })
})

// Efectivo › the bank trip card (ViajeCard): leaving with the bags it proposes,
// the slip, and the trip that came back; one batch instruction each.
describe('efectivoViaje', () => {
  beforeAll(() => useStubs('efectivoViaje'))

  const BATCH = 'posawesome.posawesome.api.cash_custody.batch.command'

  const SAFE = {
    safe: 'CASH-SAFE-1',
    title: 'Caja fuerte centro',
    currency: 'MXN',
    pos_profile: 'Tienda',
  }

  const BAGS = [
    { name: 'B1', seal: 'ANA-221126-01', amount: 9000 },
    { name: 'B2', seal: 'ANA-221126-02', amount: 7000 },
    { name: 'B3', seal: 'LUIS-231126-01', amount: 2000 },
  ]

  const flush = async () => {
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve()
      await nextTick()
    }
  }

  describe('the bank trip card', () => {
    let host, app, done
    beforeEach(() => {
      state.call.mockReset()
      state.call.mockResolvedValue({ action: 'dispatch', bags: [] })
      host = document.createElement('div')
      document.body.appendChild(host)
      done = vi.fn()
    })
    // The card says what the worker chose; its step sends the one batch.
    const send = (step) => step.submit(done.mock.calls.at(-1)[0])
    afterEach(() => {
      app?.unmount()
      host.remove()
    })
    const mount = (props) => {
      app = createApp({
        render: () =>
          h(ViajeCard, {
            safe: SAFE,
            bags: BAGS,
            bank: 'Banorte',
            people: { 'ana@x.mx': 'Ana Ruiz', 'luis@x.mx': 'Luis Paz' },
            me: 'ana@x.mx',
            showsMoney: true,
            onConfirm: done,
            ...props,
          }),
      })
      app.mount(host)
    }
    const sent = () => {
      const [[method, args]] = state.call.mock.calls
      return [method, args.action, JSON.parse(args.payload)]
    }

    it('leaves with every bag checked; a tap leaves one behind and the figure follows', async () => {
      mount({ stage: 'salir', reason: { reason: 'age', days: 3 } })
      await flush()
      expect(host.querySelector('[data-viaje-monto]').textContent).toContain(
        '18,000',
      )
      expect(host.querySelector('[data-viaje-razon]').textContent).toContain(
        '3 días',
      )
      expect(host.querySelector('[data-viaje-ruta]').textContent).toContain(
        'Banorte',
      )
      host.querySelector('[data-viaje-bolsa="B3"]').click()
      await flush()
      expect(host.querySelector('[data-viaje-monto]').textContent).toContain(
        '16,000',
      )
      host.querySelector('[data-viaje-accion]').click()
      await flush()
      expect(state.call).not.toHaveBeenCalled()
      expect(done.mock.calls[0][0]).toMatchObject({
        action: 'dispatch',
        bags: ['B1', 'B2'],
      })
      const out = await send(dispatchBags(BAGS, SAFE, {}, 'ana@x.mx'))
      const [method, action, payload] = sent()
      expect(method).toBe(BATCH)
      expect(action).toBe('dispatch')
      expect(payload.bags).toEqual(['B1', 'B2'])
      expect(payload.carrier).toBeUndefined()
      expect(payload.request_id).toMatch(/^[A-Za-z0-9_-]{16,}$/)
      expect(out.toast).toBe('2 bolsas en camino al banco')
    })

    it('the last checked bag cannot be left behind', async () => {
      mount({ stage: 'salir', bags: [BAGS[0]] })
      await flush()
      expect(host.querySelector('[data-viaje-bolsa="B1"]').disabled).toBe(true)
    })

    it('names who carries them when it is someone else', async () => {
      mount({ stage: 'salir' })
      await flush()
      expect(host.querySelector('[data-viaje-lleva]').textContent).toContain(
        'Lleva Ana',
      )
      host.querySelector('[data-viaje-lleva]').click()
      await flush()
      const field = host.querySelector('input[data-viaje-quien]')
      field.value = 'Karla'
      field.dispatchEvent(new Event('input'))
      await flush()
      host.querySelector('[data-viaje-accion]').click()
      await flush()
      await send(dispatchBags(BAGS, SAFE, {}, 'ana@x.mx'))
      expect(sent()[2].carrier).toBe('Karla')
    })

    it('without the shop money: how many bags, never an amount', async () => {
      mount({
        stage: 'salir',
        showsMoney: false,
        bags: BAGS.map((bag) => ({ name: bag.name, seal: bag.seal })),
      })
      await flush()
      expect(host.querySelector('[data-viaje-monto]').textContent).toContain(
        '3 bolsas',
      )
      expect(host.textContent).not.toContain('$')
    })

    it('the slip needs its folio; «Regresó sin depositar» swaps it for why', async () => {
      mount({ stage: 'ficha', by: 'luis@x.mx', at: '2026-11-23 10:15:00' })
      await flush()
      expect(host.querySelector('[data-viaje-ruta]').textContent).toContain(
        'Luis Paz',
      )
      const go = () => host.querySelector('[data-viaje-accion]')
      expect(go().disabled).toBe(true)
      const folio = host.querySelector('input[data-viaje-folio]')
      folio.value = 'FICHA-88123'
      folio.dispatchEvent(new Event('input'))
      await flush()
      expect(go().disabled).toBe(false)
      host.querySelector('[data-viaje-regreso]').click()
      await flush()
      expect(host.querySelector('input[data-viaje-folio]')).toBeNull()
      const why = host.querySelector('textarea[data-viaje-porque]')
      why.value = 'corto'
      why.dispatchEvent(new Event('input'))
      await flush()
      expect(go().disabled).toBe(true)
      why.value = 'El banco cerró antes de llegar'
      why.dispatchEvent(new Event('input'))
      await flush()
      go().click()
      await flush()
      await send(returnFromBank(BAGS[0], SAFE, {}))
      const [, action, payload] = sent()
      expect(action).toBe('return_bank')
      expect(payload.note).toBe('El banco cerró antes de llegar')
    })

    it('a refused trip comes back as the worker left it, with the server’s sentence', async () => {
      mount({
        stage: 'salir',
        kept: {
          values: {
            form: { checked: ['B1', 'B2'], naming: true, carrier: 'Karla' },
          },
          problem:
            'ANA-221126-01: Only verified available bags can leave for the bank.',
        },
      })
      await flush()
      expect(host.querySelector('[data-viaje-problema]').textContent).toContain(
        'Only verified available bags',
      )
      expect(
        host
          .querySelector('[data-viaje-bolsa="B3"]')
          .getAttribute('aria-checked'),
      ).toBe('false')
      expect(host.querySelector('input[data-viaje-quien]').value).toBe('Karla')
    })

    it('a lost answer keeps the request ID for the resend; a refusal frees it', async () => {
      const step = dispatchBags(BAGS, SAFE, {}, 'ana@x.mx')
      const values = { action: 'dispatch', bags: ['B1'], carrier: '' }
      state.call.mockRejectedValueOnce(
        Object.assign(new Error('Failed to fetch'), { status: 0 }),
      )
      await expect(step.submit(values)).rejects.toMatchObject({ lost: true })
      await step.submit(values)
      state.call.mockRejectedValueOnce(
        Object.assign(new Error('x'), {
          status: 417,
          messages: ['Only verified available bags can leave for the bank.'],
        }),
      )
      await expect(step.submit(values)).rejects.toMatchObject({ lost: false })
      await step.submit(values)
      const ids = state.call.mock.calls.map(
        ([, args]) => JSON.parse(args.payload).request_id,
      )
      expect(ids[1]).toBe(ids[0])
      expect(ids[2]).not.toBe(ids[1])
      expect(ids[3]).not.toBe(ids[2])
    })
  })

  describe('the bank steps are the trip card', () => {
    it('one bag or several, leaving, the slip and the return open the card', () => {
      const one = BAGS[0]
      expect(dispatchBags(BAGS, SAFE, {}, 'ana@x.mx')).toMatchObject({
        sheet: 'viaje',
        props: { stage: 'salir', showsMoney: true },
      })
      expect(
        confirmDeposit({ ...one, dispatched_by: 'luis@x.mx' }, SAFE, {}),
      ).toMatchObject({
        sheet: 'viaje',
        props: { stage: 'ficha', by: 'luis@x.mx' },
      })
      expect(returnFromBank(one, SAFE, {}).props.startReturning).toBe(true)
    })
  })
})

// The cancel sheet over cash in an open register or a safe: the step each
// worker gets (sign, ask, wait), in words that name the caja and the people.
describe('cajaAbierta', async () => {
  beforeAll(() => useStubs('cajaAbierta'))

  const { cashPlan, cashStatus, cashWhere, planMissing } = await import(
    '@/documentos/cajaAbierta'
  )

  const drawer = {
    account: 'Caja Tienda - GD',
    kind: 'Drawer',
    open_shifts: ['POS-OPEN-1'],
    state: 'blocked',
  }

  const status = (over = {}) => ({
    event: 'cancel',
    blocked: true,
    legs: [drawer],
    can_authorize: false,
    can_request: true,
    signs_alone: false,
    cancellation_request: null,
    authorization: null,
    ...over,
  })

  describe('cash guard on cancel', () => {
    it('nothing blocked is a plain cancel', () => {
      expect(cashPlan(null)).toBeNull()
      expect(cashPlan(status({ blocked: false }))).toBeNull()
      expect(cashPlan(status({ event: 'submit' }))).toBeNull()
    })

    it('the owner signs alone: reason and password, then cancel', () => {
      const plan = cashPlan(
        status({ can_authorize: true, signs_alone: true }),
        'marco@x',
      )
      expect(plan.mode).toBe('firmar')
      expect(plan.fields).toEqual(['reason', 'password'])
      expect(plan.confirm).toBe('Firmar y cancelar')
      expect(plan.message).toContain('Caja Tienda - GD, con turno abierto')
      expect(plan.message).not.toMatch(/supervisor|@/)
    })

    it('a supervisor signs what someone asked, by name and reason', () => {
      const plan = cashPlan(
        status({
          can_authorize: true,
          cancellation_request: {
            requested_by: 'jenni@x',
            requested_by_name: 'Jenni Corona',
            request_reason: 'Ticket duplicado',
            stale: false,
          },
        }),
        'marco@x',
      )
      expect(plan.mode).toBe('firmar')
      expect(plan.message).toMatch(
        /^Jenni pidió la cancelación: «Ticket duplicado»/,
      )
    })

    it('a worker who cannot sign asks for the signature, once', () => {
      const plan = cashPlan(status(), 'jenni@x')
      expect(plan.mode).toBe('pedir')
      expect(plan.fields).toEqual(['reason'])
      expect(plan.message).toContain('Control de efectivo')
      const waiting = cashPlan(
        status({
          cancellation_request: {
            requested_by: 'jenni@x',
            requested_by_name: 'Jenni Corona',
            request_reason: 'Ticket duplicado',
            stale: false,
          },
        }),
        'jenni@x',
      )
      expect(waiting.mode).toBe('espera')
      expect(waiting.message).toMatch(/^Pediste la cancelación/)
    })

    it('a stale request is asked again', () => {
      const plan = cashPlan(
        status({
          cancellation_request: { requested_by: 'jenni@x', stale: true },
        }),
        'jenni@x',
      )
      expect(plan.mode).toBe('pedir')
    })

    it('a signature already given leaves the plain cancel, saying who signed', () => {
      const plan = cashPlan(
        status({
          authorization: { state: 'Issued', issued_by_name: 'Marco Pérez' },
        }),
      )
      expect(plan.mode).toBe('firmada')
      expect(plan.fields).toEqual([])
      expect(plan.message).toMatch(/^Marco ya firmó/)
    })

    it('confirming a draft into an open drawer: the owner signs, others use the register', () => {
      const draft = status({ event: 'submit', can_request: false })
      expect(cashPlan(draft, 'jenni@x')).toBeNull() // the cancel sheet ignores a submit status
      const other = cashPlan(draft, 'jenni@x', 'submit')
      expect(other.mode).toBe('nadie')
      expect(other.message).toContain('punto de venta')
      const owner = cashPlan(
        { ...draft, can_authorize: true, signs_alone: true },
        'marco@x',
        'submit',
      )
      expect(owner.mode).toBe('firmar')
      expect(owner.confirm).toBe('Firmar y confirmar')
      expect(owner.tone).toBe('primary')
    })

    it('nobody here may ask: say who can', () => {
      expect(cashPlan(status({ can_request: false })).mode).toBe('nadie')
    })

    it('names a safe and several places', () => {
      expect(
        cashWhere([
          drawer,
          {
            account: 'Caja fuerte - GD',
            kind: 'Safe',
            safe: 'Caja fuerte centro',
            state: 'blocked',
          },
        ]),
      ).toBe(
        'la caja Caja Tienda - GD, con turno abierto y la caja fuerte Caja fuerte centro',
      )
      expect(cashWhere([{ ...drawer, state: 'residual' }])).toBe(
        'una caja con turno abierto',
      )
    })

    it('the button asks for what is missing', () => {
      const plan = cashPlan(status({ can_authorize: true }))
      expect(planMissing(plan, { reason: 'corto' })).toMatch(/ocho letras/)
      expect(planMissing(plan, { reason: 'Ticket duplicado' })).toMatch(
        /contraseña/,
      )
      expect(
        planMissing(plan, { reason: 'Ticket duplicado', password: 'x' }),
      ).toBe('')
      expect(planMissing(null)).toBe('')
    })

    it('a site without the register app cancels as before', async () => {
      expect(await cashStatus('Sales Order', 'SO-1')).toBeNull()
      expect(calls).toHaveLength(0)
      expect(await cashStatus('Sales Invoice', 'SINV-1')).toBeNull()
      expect(calls).toHaveLength(1)
    })
  })
})

// Colchón (crm docs/DINERO_EN_ORDEN.md §3b D4): the helpers' words and numbers,
// and the page's flows: the goal and how far, debt first, the savings accounts,
// the month's plan, a withdrawal and the settings.
describe('colchon', () => {
  beforeAll(() => useStubs('colchon'))

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  function estado(extra = {}) {
    return {
      company: 'Mi Empresa',
      currency: 'MXN',
      months_used: ['2026-10', '2026-09', '2026-08'],
      essential: 46000,
      goal_months: 3,
      have: 12000,
      covered: 0.2,
      settings: {
        saved: true,
        cushion_months: 3,
        monthly_for_cushion: 0,
        accounts: ['Ahorro - E'],
      },
      accounts: [
        {
          account: 'Ahorro - E',
          name: 'Ahorro BBVA',
          type: 'Bank',
          amount: 12000,
          source: 'banco',
          chosen: true,
        },
        {
          account: 'Caja - E',
          name: 'Caja fuerte',
          type: 'Cash',
          amount: 3000,
          source: 'libros',
          chosen: false,
        },
      ],
      debt: {
        can: true,
        owed: 110195,
        monthly: 15000,
        minimums: 6000,
        months: 9,
        free_on: '2027-09-01',
        finished: true,
        first: 'Amex',
      },
      reach: {
        need: 138000,
        have: 12000,
        missing: 126000,
        months: 15,
        ready_on: '2028-03-01',
        finished: true,
        why: null,
        milestones: [
          { months: 1, on: '2027-11-01' },
          { months: 2, on: '2028-01-01' },
          { months: 3, on: '2028-03-01' },
        ],
      },
      averages: { income: 90000, fixed: 42000, variable: 5000, goods: 20000 },
      plan: {
        lines: [
          { key: 'income', amount: 90000, left: 90000 },
          { key: 'fixed', amount: 42000, left: 48000 },
          { key: 'variable', amount: 5000, left: 43000 },
          { key: 'minimums', amount: 6000, left: 37000 },
          { key: 'extra', amount: 9000, left: 28000 },
          { key: 'goods', amount: 20000, left: 8000 },
        ],
        free: 8000,
        extra: 9000,
      },
      goods_from: 'promedio',
      unexplained: { count: 3, amount: 900 },
      can_edit: true,
      ...extra,
    }
  }

  describe('colchón: words and numbers', () => {
    it('measures how full and how many months', () => {
      expect(fullness(12000, 138000)).toBe(9)
      expect(fullness(200000, 138000)).toBe(100)
      expect(fullness(0, 0)).toBe(0)
      expect(coveredText(0.2, 3)).toBe('0.2 de 3 meses')
      expect(coveredText(3.0, 3)).toBe('3 de 3 meses')
      expect(coveredText(5.4, 3)).toBe('3 de 3 meses')
      expect(coveredText(null, 3)).toBe('')
    })

    it('reads amounts and names the plan lines', () => {
      expect(parseAmount('12,500.50')).toBe(12500.5)
      expect(parseAmount('$ 10000')).toBe(10000)
      expect(parseAmount('')).toBe(null)
      expect(planLabel('extra', { first: 'Amex' })).toBe('Extra a Amex')
      expect(planLabel('extra', {})).toBe('Extra a tus deudas')
      expect(starterCushion(46000)).toBe(23000)
      expect(
        takeFromText(
          {
            from: [
              { key: 'cushion', amount: 4000 },
              { key: 'extra', amount: 2000 },
            ],
          },
          (n) => `$${n}`,
        ),
      ).toBe('$4000 del colchón y $2000 del extra a tus deudas')
    })
  })

  describe('Colchon page', () => {
    let host, app
    beforeEach(() => {
      state2.call.mockReset()
      state2.query = {}
      host = document.createElement('div')
      document.body.appendChild(host)
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
    })
    const mount = () => {
      app = createApp({ render: () => h(Colchon) })
      app.mount(host)
    }

    it('shows the goal, debt first, the accounts and the month plan', async () => {
      state2.call.mockResolvedValue(estado())
      mount()
      await flush()
      expect(state2.call).toHaveBeenCalledWith(
        'doco.workspaces.colchon.estado',
        {},
      )
      const meta = host.querySelector('[data-colchon-meta]').textContent
      expect(meta).toContain('$12,000.00')
      expect(meta).toContain('$138,000.00')
      expect(meta).toContain('0.2 de 3 meses')
      const cuando = host.querySelector('[data-colchon-cuando]').textContent
      expect(cuando).toContain('Primero tus deudas')
      expect(cuando).toContain('Colchón completo en')
      expect(
        host.querySelector('[data-colchon-cuenta="Ahorro - E"]').textContent,
      ).toContain('según el banco')
      expect(host.querySelector('[data-colchon-cuenta="Caja - E"]')).toBeNull()
      expect(
        host.querySelector('[data-plan-linea="extra"]').textContent,
      ).toContain('Extra a Amex')
      expect(
        host.querySelector('[data-plan-linea="free"]').textContent,
      ).toContain('$8,000.00')
      expect(host.querySelector('[data-colchon-logros]')).toBeNull() // nothing reached yet
    })

    it('lists the goals reached', async () => {
      state2.call.mockResolvedValue({
        ...estado(),
        logros: [
          {
            kind: 'deuda_pagada',
            text: '🎉 Amex está en cero. Lo que le pagabas cada mes ahora va a BBVA Oro.',
            on: '2026-11-18',
          },
        ],
      })
      mount()
      await flush()
      const logros = host.querySelector('[data-colchon-logros]').textContent
      expect(logros).toContain('Tus logros')
      expect(logros).toContain('Amex está en cero')
      expect(logros).toContain('2026')
    })

    it('says what is missing when there are no fixed expenses yet', async () => {
      state2.call.mockResolvedValue(
        estado({
          essential: 0,
          covered: null,
          reach: {
            need: 0,
            have: 0,
            missing: 0,
            months: null,
            ready_on: null,
            finished: false,
            why: 'sin_gastos',
            milestones: [],
          },
        }),
      )
      mount()
      await flush()
      expect(host.querySelector('[data-colchon-meta]').textContent).toContain(
        'Aún no hay gastos fijos',
      )
      expect(host.querySelector('[data-colchon-cuando]')).toBeNull()
    })

    it('chooses the savings accounts', async () => {
      state2.call.mockResolvedValue(estado())
      mount()
      await flush()
      host.querySelector('[data-colchon-elegir]').click()
      await flush()
      host.querySelector('[data-colchon-opcion="Caja - E"]').click()
      await flush()
      host.querySelector('[data-colchon-guardar-cuentas]').click()
      await flush()
      expect(state2.call).toHaveBeenCalledWith(
        'doco.workspaces.colchon.guardar',
        {
          company: 'Mi Empresa',
          accounts: JSON.stringify(['Ahorro - E', 'Caja - E']),
        },
      )
    })

    it('asks whether a withdrawal fits', async () => {
      state2.call.mockImplementation(async (_method, args) =>
        args.retiro
          ? estado({
              retiro: {
                amount: 10000,
                fits: false,
                free: 8000,
                short: 2000,
                from: [{ key: 'extra', amount: 2000 }],
                uncovered: 0,
              },
            })
          : estado(),
      )
      mount()
      await flush()
      const input = host.querySelector('#colchon-retiro')
      input.value = '10,000'
      input.dispatchEvent(new Event('input'))
      host
        .querySelector('[data-colchon-retiro]')
        .dispatchEvent(new Event('submit'))
      await flush()
      expect(state2.call).toHaveBeenLastCalledWith(
        'doco.workspaces.colchon.estado',
        { company: 'Mi Empresa', retiro: 10000 },
      )
      const answer = host.querySelector(
        '[data-colchon-retiro-respuesta]',
      ).textContent
      expect(answer).toContain('No cabe')
      expect(answer).toContain('del extra a tus deudas')
    })

    it('saves the months and the monthly amount', async () => {
      state2.call.mockResolvedValue(estado())
      mount()
      await flush()
      host.querySelector('[data-colchon-ajustes]').click()
      await flush()
      host.querySelector('[data-colchon-meses="6"]').click()
      const input = host.querySelector('[data-colchon-mensual]')
      input.value = '2500'
      input.dispatchEvent(new Event('input'))
      await flush()
      host.querySelector('[data-colchon-guardar-ajustes]').click()
      await flush()
      expect(state2.call).toHaveBeenCalledWith(
        'doco.workspaces.colchon.guardar',
        {
          company: 'Mi Empresa',
          months: 6,
          monthly: 2500,
        },
      )
    })
  })
})

// Deudas y plan de pago (crm docs/DINERO_EN_ORDEN.md §3b-§3c): the words the owner
// reads (months, durations, the free date), the order the plan pays, and the page's
// flows: the plan follows the amount, a card Muelle sees is added in one tap.
describe('deudas', () => {
  beforeAll(() => useStubs('deudas'))

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  function board(extra = {}) {
    return {
      company: 'Mi Empresa',
      currency: 'MXN',
      owed: 85000,
      method: 'avalancha',
      monthly: 15000,
      personal: false,
      can_edit: true,
      tax_default: 16,
      books: [{ company: 'Mi Empresa', personal: false }],
      settings: {
        saved: true,
        method: 'avalancha',
        monthly_for_debt: 15000,
        cushion_months: 3,
      },
      targets: { 12: 7900, 24: 4300 },
      problem: null,
      debts: [
        {
          name: 'd1',
          title: 'Platino',
          owed: 70000,
          owed_source: 'banco',
          annual_rate: 60,
          tax_on_interest: 16,
          minimum_payment: 4000,
          next_due: '2026-12-05',
          active: true,
          bank_account: 'BA1',
        },
        {
          name: 'd2',
          title: 'Clásica',
          owed: 15000,
          owed_source: 'escrito',
          annual_rate: 0,
          tax_on_interest: 16,
          minimum_payment: null,
          next_due: null,
          active: true,
        },
      ],
      plan: {
        finished: true,
        months: 6,
        free_on: '2027-06-01',
        interest: 9100,
        interest_saved: 41000,
        months_sooner: 30,
        other: {
          method: 'bola_de_nieve',
          months: 7,
          interest: 9900,
          first: 'd2',
        },
        debts: [
          {
            id: 'd1',
            paid_off: '2027-05-01',
            months: 5,
            interest: 8800,
            estimated_minimum: false,
          },
          {
            id: 'd2',
            paid_off: '2027-06-01',
            months: 6,
            interest: 300,
            estimated_minimum: true,
          },
        ],
      },
      suggestions: [
        {
          bank_account: 'BA2',
          account: 'TDC - E',
          title: 'Oro 4190',
          bank: 'BBVA',
          owed: 6600,
          owed_source: 'banco',
        },
      ],
      ...extra,
    }
  }

  describe('deudas words', () => {
    it('names months and durations', () => {
      expect(monthLabel('2028-04-01')).toBe('abr 2028')
      expect(durationText(1)).toBe('1 mes')
      expect(durationText(16)).toBe('1 año y 4 meses')
      expect(durationText(24)).toBe('2 años')
    })

    it('lists the debts in the order the plan pays them', () => {
      const rows = orderedDebts(board())
      expect(rows.map((r) => [r.order, r.title, r.paidOff])).toEqual([
        [1, 'Platino', '2027-05-01'],
        [2, 'Clásica', '2027-06-01'],
      ])
      expect(missingRates(board())).toEqual(['Clásica'])
    })

    it('says when the owner is free, or why not', () => {
      expect(freeText(board())).toBe('Libre de deudas en jun 2027 (6 meses)')
      expect(freeText(board({ plan: null }))).toBe(
        'Elige cuánto abonas al mes para ver cuándo terminas.',
      )
      expect(freeText(board({ problem: 'no alcanza para los mínimos' }))).toBe(
        'no alcanza para los mínimos',
      )
    })
  })

  describe('Deudas page', () => {
    let host, app
    beforeEach(() => {
      state3.call.mockReset()
      host = document.createElement('div')
      document.body.appendChild(host)
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
    })
    const mount = () => {
      app = createApp({ render: () => h(Deudas) })
      app.config.globalProperties.__ = (text) => text
      app.mount(host)
    }

    it('shows what is owed, when the owner is free and what the plan saves', async () => {
      state3.call.mockResolvedValue(board())
      mount()
      await flush()
      expect(state3.call).toHaveBeenCalledWith(
        'doco.workspaces.deudas.board',
        {},
      )
      const hero = host.querySelector('[data-deudas-hero]').textContent
      expect(hero).toContain('$85,000.00')
      expect(host.querySelector('[data-deudas-libre]').textContent.trim()).toBe(
        'Libre de deudas en jun 2027 (6 meses)',
      )
      expect(
        host.querySelector('[data-deudas-intereses]').textContent,
      ).toContain('ahorras $41,000.00')
      expect(host.querySelector('[data-deudas-faltan]').textContent).toContain(
        'Clásica',
      )
      const items = [...host.querySelectorAll('[data-deuda]')].map(
        (li) => li.textContent,
      )
      expect(items[0]).toContain('Platino')
      expect(items[0]).toContain('Se termina en may 2027')
    })

    it('the plan follows the amount; saving keeps it', async () => {
      state3.call.mockImplementation(async (method, args) => {
        if (method.endsWith('.simular'))
          return {
            ...board(),
            monthly: Number(args.monthly),
            plan: { ...board().plan, months: 4, free_on: '2027-04-01' },
          }
        if (method.endsWith('.guardar_plan'))
          return board({
            settings: {
              saved: true,
              method: 'avalancha',
              monthly_for_debt: 20000,
              cushion_months: 3,
            },
          })
        return board()
      })
      mount()
      await flush()
      const input = host.querySelector('[data-deudas-monto]')
      input.value = '20000'
      input.dispatchEvent(new Event('input'))
      await vi.waitFor(() =>
        expect(state3.call).toHaveBeenCalledWith(
          'doco.workspaces.deudas.simular',
          {
            company: 'Mi Empresa',
            monthly: 20000,
            method: 'avalancha',
          },
        ),
      )
      await flush()
      expect(host.querySelector('[data-deudas-libre]').textContent).toContain(
        'abr 2027',
      )
      host.querySelector('[data-deudas-guardar]').click()
      await flush()
      expect(state3.call).toHaveBeenCalledWith(
        'doco.workspaces.deudas.guardar_plan',
        {
          company: 'Mi Empresa',
          method: 'avalancha',
          monthly_for_debt: 20000,
        },
      )
    })

    it('a card Muelle sees is added in one tap', async () => {
      state3.call.mockImplementation(async (method) => {
        if (method.endsWith('.guardar_deuda')) return board({ suggestions: [] })
        return board()
      })
      mount()
      await flush()
      host.querySelector('[data-deudas-agregar="BA2"]').click()
      await flush()
      const [, args] = state3.call.mock.calls.find(([m]) =>
        m.endsWith('.guardar_deuda'),
      )
      expect(JSON.parse(args.values)).toEqual({
        title: 'Oro 4190',
        kind: 'Credit card',
        bank_account: 'BA2',
        account: 'TDC - E',
      })
    })

    it('with no debts it invites to add one', async () => {
      state3.call.mockResolvedValue(
        board({ debts: [], suggestions: [], owed: 0, plan: null }),
      )
      mount()
      await flush()
      expect(host.querySelector('[data-empty]').textContent).toContain(
        'Sin deudas en el plan',
      )
    })
  })
})

describe('pronostico', () => {
  beforeAll(() => useStubs('pronostico'))

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }
  const fmt = (n) => `$${n}`

  function estado(extra = {}) {
    const fila = (fecha, saldo) => ({
      fecha,
      entra: 0,
      sale: 0,
      saldo,
      bajo: saldo - 500,
      alto: saldo + 500,
    })
    return {
      company: 'Mi Empresa',
      currency: 'MXN',
      dias: 7,
      apertura: { monto: 8000, cuentas: [] },
      filas: [
        fila('2026-12-08', 9000),
        fila('2026-12-09', 9500),
        fila('2026-12-10', 1500),
        fila('2026-12-11', 2500),
      ],
      final: 2500,
      bajo: fila('2026-12-10', 1500),
      piso: { monto: 5000, de: 'colchon' },
      falta: { fecha: '2026-12-10', saldo: 1500, monto: 3500 },
      fuentes: [
        {
          fuente: 'mostrador',
          nombre: 'Ventas de mostrador',
          base: 3000,
          banda: 0,
          n: 3,
          lineas: [
            {
              fecha: '2026-12-08',
              etiqueta: 'Ventas de mostrador',
              monto: 1000,
              en: 'base',
            },
          ],
        },
        {
          fuente: 'nomina',
          nombre: 'Nómina',
          base: -8500,
          banda: 0,
          n: 1,
          lineas: [
            {
              fecha: '2026-12-10',
              etiqueta: 'Nómina del periodo',
              monto: -8500,
              en: 'base',
            },
          ],
        },
      ],
      avisos: [
        {
          tipo: 'banco',
          texto:
            'BBVA al 20/11: el banco no manda movimientos desde hace 17 días',
          to: '/crm/bancos',
        },
      ],
      ventas: {
        llevas: 40000,
        pronostico: 90000,
        meta: 100000,
        falta: 10000,
        llega: false,
      },
      recurrentes: [
        {
          cuenta: 'Renta - E',
          concepto: 'Renta',
          monto: 12000,
          dia: 5,
          estado: 'sugerido',
          meses: 3,
        },
      ],
      ajustes: { horizonte: 30, avisar: true, cuidar_colchon: true, minimo: 0 },
      todas_las_fuentes: [
        { fuente: 'mostrador', nombre: 'Ventas de mostrador', cuenta: true },
        { fuente: 'nomina', nombre: 'Nómina', cuenta: true },
      ],
      can_edit: true,
      ...extra,
    }
  }

  it('words, bars and pace', () => {
    expect(diaTexto('2026-12-10')).toBe('el jueves 10 dic')
    expect(fuenteMonto({ base: -400, banda: -200 }, fmt)).toBe(
      '−$400 · $200 posible',
    )
    expect(fuenteMonto({ base: 0, banda: 500 }, fmt)).toBe('$500 por confirmar')
    const chart = barras(
      [
        { fecha: 'a', saldo: 1000 },
        { fecha: 'b', saldo: -500 },
        { fecha: 'c', saldo: 4000 },
      ],
      2000,
    )
    expect(chart.bars.map((b) => [b.bajo, b.debajo])).toEqual([
      [false, true],
      [true, true],
      [false, false],
    ])
    expect(chart.cero).toBe((4000 / 4500) * 100)
    expect(chart.piso).toBe((2000 / 4500) * 100)
    expect(ritmoPct({ pronostico: 90000, meta: 100000 })).toBe(90)
    expect(ritmoPct({ pronostico: 1 })).toBe(null)
    expect(
      gastoTexto({ monto: 12000, dia: 5, estado: 'sugerido', meses: 3 }, fmt),
    ).toBe('¿Se repite cada mes? $12000 el día 5, 3 meses seguidos')
  })

  describe('Pronostico page', () => {
    let host, app
    beforeEach(() => {
      state2.call.mockReset()
      state2.query = {}
      host = document.createElement('div')
      document.body.appendChild(host)
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
    })
    const mount = () => {
      app = createApp({ render: () => h(Pronostico) })
      app.config.globalProperties.__ = (...args) => window.__(...args)
      app.mount(host)
    }

    it('says what is missing on which day, each source and its lines, the stale bank and the pace', async () => {
      state2.call.mockResolvedValue(estado())
      mount()
      await flush()
      expect(state2.call).toHaveBeenCalledWith(
        'doco.workspaces.pronostico.estado',
        {},
      )
      expect(
        host.querySelector('[data-pronostico-falta]').textContent,
      ).toContain('Te faltan $3,500.00 el jueves 10 dic')
      expect(
        host.querySelector('[data-pronostico-avisos]').textContent,
      ).toContain('BBVA al 20/11')
      expect(
        host.querySelector('[data-pronostico-fuente="nomina"]').textContent,
      ).toContain('−$8,500.00')
      expect(host.querySelector('[data-pronostico-lineas="nomina"]')).toBeNull()
      host.querySelector('[data-pronostico-fuente="nomina"]').click()
      await flush()
      expect(
        host.querySelector('[data-pronostico-lineas="nomina"]').textContent,
      ).toContain('Nómina del periodo')
      expect(
        host.querySelector('[data-pronostico-meta]').textContent,
      ).toContain('te faltan $10,000.00')
    })

    it('the owner answers a repeating expense and changes the settings in place', async () => {
      state2.call.mockResolvedValue(estado())
      mount()
      await flush()
      host.querySelector('[data-pronostico-gasto-si="Renta - E"]').click()
      await flush()
      expect(state2.call).toHaveBeenLastCalledWith(
        'doco.workspaces.pronostico.guardar',
        {
          company: 'Mi Empresa',
          pagina: 0,
          cambios: JSON.stringify({
            gastos: [
              {
                cuenta: 'Renta - E',
                estado: 'confirmado',
                monto: 12000,
                dia: 5,
              },
            ],
          }),
        },
      )
      host.querySelector('[data-pronostico-ajustes]').click()
      await flush()
      const save = host.querySelector('[data-pronostico-guardar]')
      expect(save.disabled).toBe(true) // nothing changed yet
      host.querySelector('[data-pronostico-avisar]').click()
      await flush()
      save.click()
      await flush()
      const saved = state2.call.mock.calls.filter(([method]) =>
        method.endsWith('.guardar'),
      )
      expect(JSON.parse(saved.at(-1)[1].cambios)).toEqual({
        avisar: false,
        cuidar_colchon: true,
        minimo: 0,
        fuentes: { mostrador: true, nomina: true },
      })
    })

    it('a person who may not change it reads it without the tools', async () => {
      state2.call.mockResolvedValue(
        estado({
          can_edit: false,
          ventas: { llevas: 1, pronostico: 2, meta: null },
        }),
      )
      mount()
      await flush()
      expect(host.querySelector('[data-pronostico-ajustes]')).toBeNull()
      expect(
        host.querySelector('[data-pronostico-gasto-si="Renta - E"]'),
      ).toBeNull()
      expect(host.querySelector('[data-pronostico-meta-poner]')).toBeNull()
    })
  })
})
