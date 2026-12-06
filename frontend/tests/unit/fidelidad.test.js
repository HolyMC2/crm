import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  boardFigures,
  couponLine,
  discountFigure,
  discountLabel,
  extendChips,
  groupLine,
  offerChip,
  offerMissing,
  offerPayload,
  offerPreview,
  offerWhen,
  suggestCode,
  targetLabel,
  untilChips,
} from '@/composables/fidelidad'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { call } from 'frappe-ui'
import {
  cleanTitle,
  recordOf,
  shownLabel,
  shownToast,
  titleProblem,
  uploadPicture,
  viewChange,
  whereLine,
} from '@/components/fidelidad/clientes'
import { pointsPreview } from '@/components/fidelidad/puntosExtra'
import ClientesVista from '@/components/fidelidad/ClientesVista.vue'
import OfertaSheet from '@/components/fidelidad/OfertaSheet.vue'
import PromoSheet from '@/components/fidelidad/PromoSheet.vue'
import PromosLista from '@/components/fidelidad/PromosLista.vue'
import { docApi } from '@/documentos/api'
import Fidelidad from '@/pages/Fidelidad.vue'
import CuponSheet from '@/components/fidelidad/CuponSheet.vue'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import RewardSheet from '@/components/fidelidad/premios/RewardSheet.vue'
import ChallengeSheet from '@/components/fidelidad/retos/ChallengeSheet.vue'
import {
  afterAction,
  awardedLine,
  blankChallenge,
  challengeDraft,
  challengeLine,
  challengeMissing,
  challengePayload,
  challengePreview,
  endChips,
  redeemedLine,
  rewardDraft,
  rewardLine,
  rewardMissing,
  rewardPayload,
  rewardPreview,
  stateChip,
  STATES,
  whenLine,
} from '@/components/fidelidad/premios/view'
import { money } from '../../src/composables/useCompras.js'
import {
  blankRule,
  conditionsText,
  discountFigure as discountFigure2,
  normalizeState,
  ruleForm,
  ruleLine,
  ruleMissing,
  rulePayload,
  ruleRoute,
  ruleSummary,
  stateChip as stateChip2,
  stateTitle,
  suggestedTitle,
  whatText,
  whoName,
  whoText,
} from '../../src/composables/useDescuentos.js'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      fidelidad: () => ({ call: vi.fn() }),
      fidelidadClientes: () => ({
        call: vi.fn(),
        toast: { success: vi.fn(), error: vi.fn() },
      }),
      fidelidadPage: () => ({
        call: vi.fn(),
        toast: { success: vi.fn(), error: vi.fn() },
      }),
      fidelidadPremios: () => ({
        call: vi.fn(),
        toast: { success: vi.fn(), error: vi.fn() },
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/documentos/tools', async (importOriginal) => ({
  ...(await importOriginal()),
  copyText: vi.fn(async () => true),
}))

vi.mock('@/documentos/api', async (importOriginal) => ({
  ...(await importOriginal()),
  docApi: vi.fn(async () => ({ rows: [] })),
}))

describe('fidelidad', () => {
  beforeAll(() => useStubs('fidelidad'))

  // Friday 30 Oct 2026, local time.
  const NOW = new Date(2026, 9, 30, 10, 0)

  describe('Fidelidad words', () => {
    it('names the discount and what it applies to', () => {
      expect(discountLabel({ kind: 'percent', value: 10 })).toBe('10 %')
      expect(discountLabel({ kind: 'amount', value: 50 })).toContain('50')
      expect(discountLabel({ kind: 'gift', value: 1 })).toBe('Free product')
      expect(
        targetLabel({ target: { kind: 'item_group', label: 'Fundas' } }),
      ).toBe('Fundas')
      expect(targetLabel({ target: { kind: 'ticket' } })).toBe(
        'The whole ticket',
      )
      expect(
        targetLabel({ target: { kind: 'ticket' }, min_amount: 500 }),
      ).toContain('500')
    })

    it('says when a promotion runs in the words that matter today', () => {
      expect(offerWhen({ state: 'paused' })).toBe('Paused')
      expect(offerWhen({ state: 'live', valid_upto: null })).toBe('No end date')
      expect(
        offerWhen({ state: 'live', valid_upto: '2026-10-30', ends_in: 0 }),
      ).toBe('Ends today')
      expect(
        offerWhen({ state: 'live', valid_upto: '2026-10-31', ends_in: 1 }),
      ).toBe('Ends tomorrow')
      expect(
        offerWhen({
          state: 'live',
          valid_upto: '2026-11-02',
          ends_in: 3,
          ending_soon: true,
        }),
      ).toBe('Ends in 3 days')
      // A day, not an hour (Agenda's «Until {0}» is «Hasta las …»).
      const later = offerWhen({
        state: 'live',
        valid_upto: '2026-11-30',
        ends_in: 31,
      })
      expect(later).toContain('Until')
      // An end is a date: never «Terminó el ayer».
      expect(
        offerWhen({ state: 'ended', valid_upto: '2026-10-29' }),
      ).not.toMatch(/ayer|hoy/)
      expect(offerChip({ state: 'live', ending_soon: true })).toEqual({
        label: 'Ends soon',
        tone: 'warning',
      })
      expect(offerChip({ state: 'scheduled' }).tone).toBe('info')
    })
  })

  describe('the desktop board', () => {
    it('shows the discount as a figure with what it is under it', () => {
      expect(discountFigure({ kind: 'percent', value: 15 })).toEqual({
        value: '15 %',
        note: 'Discount',
      })
      expect(discountFigure({ kind: 'price', value: 99 }).note).toBe(
        'Special price',
      )
      expect(discountFigure({ kind: 'price', value: 99 }).value).toContain('99')
      expect(discountFigure({ kind: 'gift', value: 2 })).toEqual({
        value: '2×',
        note: 'Free product',
      })
    })

    it("counts a promotion's coupons, or says it needs none", () => {
      expect(couponLine({ coupon_based: false })).toBe('No coupon needed')
      expect(
        couponLine({ coupon_based: true, coupons: { issued: 0, used: 0 } }),
      ).toBe('None given yet')
      expect(
        couponLine({ coupon_based: true, coupons: { issued: 5, used: 2 } }),
      ).toBe('2 of 5 used')
    })

    it('sums the figures the board leads with', () => {
      const board = {
        counts: { live: 3, scheduled: 1, paused: 0, ended: 2, ending_soon: 1 },
        offers: [
          { coupons: { issued: 10, used: 4 } },
          { coupons: { issued: 2, used: 1 } },
        ],
        program: { state: 'active', members: 154, collection_factor: 100 },
      }
      const groups = [
        { name: 'Mayoreo', price_list: 'Mayoreo', customers: 7 },
        { name: 'Payjoy', price_list: 'Enganches', customers: 154 },
        { name: 'Mostrador', price_list: null, customers: 852 },
      ]
      const byKey = Object.fromEntries(
        boardFigures(board, groups).map((f) => [f.key, f]),
      )
      expect(byKey.promociones).toMatchObject({
        value: 3,
        hint: '1 ending soon',
      })
      expect(byKey.cupones).toMatchObject({ value: 5, hint: 'of 12 given' })
      expect(byKey.puntos.value).toBe(154)
      expect(byKey.puntos.hint).toContain('100')
      expect(byKey.grupos).toMatchObject({
        value: 2,
        hint: '161 customers buy at them',
      })
    })

    it('waits for the groups and says when there is no points program', () => {
      const byKey = Object.fromEntries(
        boardFigures({ program: { state: 'no_program' } }, null).map((f) => [
          f.key,
          f,
        ]),
      )
      expect(byKey.grupos.value).toBe('—')
      expect(byKey.puntos).toMatchObject({
        value: '—',
        hint: 'No points program yet',
      })
      expect(byKey.cupones.hint).toBe('None given yet')
    })

    it('names a group by its customers and price list', () => {
      expect(groupLine({ customers: 4, price_list: 'Mayoreo' })).toBe(
        '4 customers · Mayoreo',
      )
      expect(groupLine({ customers: 90, price_list: null })).toBe(
        '90 customers · Default price list',
      )
    })
  })

  describe('Fidelidad dates', () => {
    it('offers today, the weekend, a week, the month end and no end', () => {
      expect(untilChips(NOW).map((c) => c.value)).toEqual([
        '2026-10-30',
        '2026-11-01',
        '2026-11-06',
        '2026-10-31',
        'none',
      ])
    })

    it('extends from the later of today and the current end', () => {
      const fromEnd = extendChips({ valid_upto: '2026-11-10' }, NOW)
      expect(fromEnd.slice(0, 3).map((c) => c.value)).toEqual([
        '2026-11-11',
        '2026-11-17',
        '2026-11-30',
      ])
      const ended = extendChips({ valid_upto: '2026-10-01' }, NOW)
      expect(ended[0].value).toBe('2026-10-31')
      expect(ended.at(-1).value).toBe('none')
    })
  })

  describe('the new promotion sheet', () => {
    const draft = (extra = {}) => ({
      target: 'item_group',
      pick: { name: 'Fundas', title: 'Fundas' },
      kind: 'percent',
      value: 15,
      minimum: 0,
      until: '2026-10-31',
      how: 'auto',
      title: '',
      ...extra,
    })

    it('builds the payload the server takes', () => {
      expect(offerPayload(draft())).toMatchObject({
        apply_on: 'Item Group',
        target: 'Fundas',
        discount_type: 'Discount Percentage',
        value: 15,
        valid_upto: '2026-10-31',
        coupon_based: false,
      })
      expect(
        offerPayload(
          draft({
            target: 'ticket',
            kind: 'amount',
            value: 100,
            minimum: 500,
            until: 'none',
            how: 'coupon',
          }),
        ),
      ).toMatchObject({
        apply_on: 'Transaction',
        target: '',
        discount_type: 'Discount Amount',
        min_amount: 500,
        valid_upto: '',
        coupon_based: true,
      })
    })

    it('says what is missing before starting', () => {
      expect(offerMissing(draft())).toBe('')
      expect(offerMissing(draft({ pick: null }))).toBe('Choose the category.')
      expect(offerMissing(draft({ target: 'item', pick: null }))).toBe(
        'Choose the product.',
      )
      expect(offerMissing(draft({ value: 0 }))).toBe('Choose how much off.')
      expect(offerMissing(draft({ value: 120 }))).toContain('100')
      expect(offerMissing(draft({ until: '' }))).toBe('Choose until when.')
      expect(offerMissing(draft({ target: 'ticket', pick: null }))).toBe('')
    })

    it('reads the promotion back in one sentence', () => {
      const text = offerPreview(draft({ how: 'coupon', until: 'none' }))
      expect(text).toContain('15 %')
      expect(text).toContain('Fundas')
      expect(text).toContain('with no end date')
      expect(text).toContain('with a coupon')
    })

    it('says nothing about the end until one is chosen («Iniciar» still asks)', () => {
      const text = offerPreview(draft({ how: 'coupon', until: '' }))
      expect(text).not.toContain('with no end date')
      expect(text).toContain('15 %')
      expect(text).toContain('with a coupon')
      expect(offerMissing(draft({ until: '' }))).toBe('Choose until when.')
    })

    it('says a price rule applies at the register and in the online store', async () => {
      const { offerHow } = await import('@/composables/fidelidad')
      expect(offerHow({ name: 'rule:PRLE-1' })).toBe(
        'Applies by itself at the register and in the online store',
      )
      expect(offerHow({ name: 'Cupón de Facebook' })).toBe(
        'Applies by itself at the register',
      )
      expect(offerHow({ name: 'rule:PRLE-1', coupon_based: true })).toBe(
        'With a coupon',
      )
    })

    it('says a product or category promotion reaches the online store too, the whole ticket only the register', () => {
      expect(offerPreview(draft())).toContain(
        'by itself at the register and in the online store',
      )
      const ticket = offerPreview(draft({ target: 'ticket', pick: null }))
      expect(ticket).toContain('by itself at the register')
      expect(ticket).not.toContain('online store')
    })
  })

  describe('codes', () => {
    it('suggests a public code from the title', () => {
      expect(suggestCode('Mes Patrio 2026 · 10% Fundas')).toBe('PATRIO10')
      expect(suggestCode('Liquidación de verano')).toBe('LIQUIDACION')
      expect(suggestCode('')).toBe('PROMO')
    })
  })
})

describe('fidelidadClientes', () => {
  beforeAll(() => useStubs('fidelidadClientes'))

  // «Mostrar a clientes» in Fidelidad: a promotion reaches the shop's customer
  // app only when the owner switches it on, with its own title and picture there;
  // a coupon promotion may let customers switch their coupon on. One line says
  // where it shows. «Nueva promoción» also makes «Puntos extra».

  const API = 'doco.fidelidad.api'

  const cleanups = []

  afterEach(() => {
    cleanups.splice(0).forEach((fn) => fn())
    vi.resetAllMocks()
  })

  const flush = async (n = 8) => {
    for (let i = 0; i < n; i++) {
      await new Promise((r) => setTimeout(r, 0))
      await nextTick()
    }
  }

  const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim()

  const APP_ON = { promos: true, coupons: true, online: false }

  const detail = (extra = {}, customers = {}) => ({
    name: 'Cupón de Facebook',
    title: 'Cupón de Facebook',
    state: 'live',
    ending_soon: false,
    ends_in: 8,
    target: { kind: 'ticket', name: null, label: null },
    discount: { kind: 'percent', value: 10 },
    min_amount: null,
    valid_from: '2026-11-12',
    valid_upto: '2026-11-30',
    coupon_based: true,
    auto: true,
    coupons: { issued: 1, used: 0 },
    coupon_list: [],
    can_edit: true,
    description: 'Cupón de Facebook',
    kind: 'Grand Total',
    customer_app: APP_ON,
    customers: {
      show: false,
      title: '',
      image: null,
      activatable: false,
      can_activate: true,
      where: 'store',
      ...customers,
    },
    ...extra,
  })

  function answer(map) {
    call.mockImplementation(async (method, args) => {
      const value = map[method.replace(`${API}.`, '')]
      if (value instanceof Error) throw value
      return typeof value === 'function' ? value(args) : value
    })
  }

  async function mountApp(component, props = {}) {
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/negocio/app-clientes', component: { template: '<div />' } },
      ],
    })
    await router.push('/')
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp(component, props)
    app.config.globalProperties.__ = globalThis.__
    app.use(router).mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return el
  }

  describe('where a promotion shows', () => {
    it('says it in the owner words', () => {
      const offer = (show, extra = {}) => ({
        coupon_based: false,
        customers: { show, where: 'store' },
        ...extra,
      })
      expect(whereLine(offer(false), APP_ON)).toBe('Only your team sees it')
      expect(whereLine(offer(true), APP_ON)).toBe(
        'In the app and at the register',
      )
      expect(
        whereLine(
          offer(true, { customers: { show: true, where: 'both' } }),
          APP_ON,
        ),
      ).toBe('In the app, at the register and in the online store')
      expect(
        whereLine(offer(true, { coupon_based: true }), {
          ...APP_ON,
          online: true,
        }),
      ).toBe('In the app and at the register; its coupon also works online')
      expect(whereLine(offer(true), { promos: false })).toContain(
        'once «Promotions» is on',
      )
      expect(whereLine({ customers: null }, APP_ON)).toBe('')
      expect(shownLabel(offer(true))).toBe('In the app')
      expect(shownLabel(offer(false))).toBe('')
    })

    it('sends only what changed', () => {
      const view = { show: false, title: '', image: null, activatable: false }
      expect(viewChange(view, { show: true })).toEqual({ show: true })
      expect(viewChange(view, { show: false })).toEqual({})
      expect(viewChange(view, { title: '  Buen   Fin ' })).toEqual({
        title: 'Buen Fin',
      })
      expect(
        viewChange({ ...view, image: '/files/a.jpg' }, { image: '' }),
      ).toEqual({ image: '' })
      expect(viewChange(view, { activatable: true })).toEqual({
        activatable: true,
      })
      expect(cleanTitle(' a  b ')).toBe('a b')
      expect(titleProblem('x'.repeat(81))).toContain('80')
      expect(titleProblem('Buen Fin')).toBe('')
      expect(recordOf('rule:PRLE-0001')).toEqual({
        doctype: 'Pricing Rule',
        name: 'PRLE-0001',
      })
      expect(recordOf('Mes Patrio')).toEqual({
        doctype: 'POS Offer',
        name: 'Mes Patrio',
      })
    })

    it('files a picture as a public file of the promotion', async () => {
      const prepare = vi.fn(async (file) => file)
      const upload = vi.fn(async () => ({ file_url: '/files/promo.jpg' }))
      const file = new File(['x'], 'promo.jpg', { type: 'image/jpeg' })
      expect(
        await uploadPicture('rule:PRLE-9', file, { prepare, upload }),
      ).toBe('/files/promo.jpg')
      expect(upload).toHaveBeenCalledWith({
        doctype: 'Pricing Rule',
        name: 'PRLE-9',
        file,
        isPrivate: false,
      })
    })
  })

  describe('«Mostrar a clientes» in a promotion sheet', () => {
    it('a tap shows it to customers and the line says where', async () => {
      answer({
        set_customer_view: (args) =>
          detail({}, { ...JSON.parse(args.data), show: true }),
      })
      const onChanged = vi.fn()
      const el = await mountApp(ClientesVista, {
        offer: detail(),
        canEdit: true,
        onChanged,
      })
      expect(text(el.querySelector('[data-testid=clientes-donde]'))).toBe(
        'Only your team sees it',
      )
      expect(el.querySelector('[data-testid=clientes-titulo]')).toBeNull()
      el.querySelector('[data-testid=clientes-mostrar]').click()
      await flush()
      const [method, args] = call.mock.calls.at(-1)
      expect(method).toBe(`${API}.set_customer_view`)
      expect(args.name).toBe('Cupón de Facebook')
      expect(JSON.parse(args.data)).toEqual({ show: true })
      expect(onChanged).toHaveBeenCalled()
    })

    it('once shown: a title, a picture and «Los clientes pueden activarlo»', async () => {
      answer({
        set_customer_view: (args) =>
          detail({}, { show: true, ...JSON.parse(args.data) }),
      })
      const el = await mountApp(ClientesVista, {
        offer: detail({}, { show: true, image: '/files/fb.jpg' }),
        canEdit: true,
      })
      expect(text(el.querySelector('[data-testid=clientes-donde]'))).toBe(
        'In the app and at the register',
      )
      expect(
        el.querySelector('[data-testid=clientes-foto]').getAttribute('src'),
      ).toBe('/files/fb.jpg')
      const input = el.querySelector('[data-testid=clientes-titulo]')
      input.value = '10% en todo'
      input.dispatchEvent(new Event('input'))
      await flush(2)
      el.querySelector('[data-testid=clientes-titulo-guardar]').click()
      await flush()
      expect(JSON.parse(call.mock.calls.at(-1)[1].data)).toEqual({
        title: '10% en todo',
      })
      el.querySelector('[data-testid=clientes-activar]').click()
      await flush()
      expect(JSON.parse(call.mock.calls.at(-1)[1].data)).toEqual({
        activatable: true,
      })
      // removing the picture asks once more in place
      el.querySelector('[data-testid=clientes-foto-quitar]').click()
      await flush(2)
      expect(call.mock.calls.length).toBe(2)
      expect(text(el.querySelector('[data-testid=clientes-foto-quitar]'))).toBe(
        'Remove',
      )
      el.querySelector('[data-testid=clientes-foto-quitar]').click()
      await flush()
      expect(JSON.parse(call.mock.calls.at(-1)[1].data)).toEqual({ image: '' })
    })

    it('a refusal puts the switch back and says why', async () => {
      answer({
        set_customer_view: new Error('You do not have enough permissions'),
      })
      const el = await mountApp(ClientesVista, {
        offer: detail(),
        canEdit: true,
      })
      el.querySelector('[data-testid=clientes-mostrar]').click()
      await flush()
      expect(
        el
          .querySelector('[data-testid=clientes-mostrar]')
          .getAttribute('aria-checked'),
      ).toBe('false')
      expect(el.querySelector('[role=alert]')).not.toBeNull()
    })

    it('no «activar» for a promotion without coupons, nothing to change without the right', async () => {
      const el = await mountApp(ClientesVista, {
        offer: detail(
          { coupon_based: false },
          { show: true, can_activate: false },
        ),
        canEdit: false,
      })
      expect(el.querySelector('[data-testid=clientes-activar]')).toBeNull()
      expect(el.querySelector('[data-testid=clientes-mostrar]').disabled).toBe(
        true,
      )
      expect(el.querySelector('[data-testid=clientes-foto-subir]')).toBeNull()
    })

    it('the offer sheet carries it under the promotion', async () => {
      answer({ get_offer: detail({}, { show: true }) })
      await mountApp(OfertaSheet, {
        open: true,
        offer: detail(),
        currency: 'MXN',
      })
      await flush()
      const sheet = document.querySelector(
        '[data-testid=fidelidad-oferta-sheet]',
      )
      expect(
        sheet.querySelector('[data-testid=fidelidad-clientes]'),
      ).not.toBeNull()
      expect(text(sheet.querySelector('[data-testid=clientes-donde]'))).toBe(
        'In the app and at the register',
      )
    })

    it('a site without the customer-app fields shows nothing about it', async () => {
      answer({ get_offer: { ...detail(), customers: null } })
      await mountApp(OfertaSheet, {
        open: true,
        offer: detail(),
        currency: 'MXN',
      })
      await flush()
      expect(
        document.querySelector('[data-testid=fidelidad-clientes]'),
      ).toBeNull()
    })

    it('the board marks a promotion customers see', async () => {
      const el = await mountApp(PromosLista, {
        offers: [
          detail({}, { show: true }),
          {
            ...detail({ name: 'Otra', title: 'Otra' }),
            customers: { show: false },
          },
        ],
        table: true,
      })
      const marks = el.querySelectorAll('[data-fidelidad-en-app]')
      expect(marks.length).toBe(1)
      expect(marks[0].getAttribute('aria-label')).toBe('In the app')
    })
  })

  describe('«Puntos extra» in Nueva promoción', () => {
    it('reads the sentence back', () => {
      expect(
        pointsPreview({
          value: 50,
          target: 'ticket',
          minimum: 0,
          until: 'none',
          how: 'auto',
        }),
      ).toBe('+50 points on any ticket, with no end date, at the register.')
      // no end chosen yet: the sentence does not pretend «no end date»
      expect(
        pointsPreview({
          value: 50,
          target: 'ticket',
          minimum: 0,
          until: '',
          how: 'auto',
        }),
      ).toBe('+50 points on any ticket, at the register.')
      expect(pointsPreview({ value: 0 })).toBe('')
    })

    it('creates a Loyalty Point promotion', async () => {
      answer({
        create_offer: (args) => ({
          name: 'P',
          title: 'P',
          state: 'live',
          request: args,
        }),
      })
      await mountApp(PromoSheet, { open: true, company: 'Tienda SA' })
      const sheet = document.querySelector(
        '[data-testid=fidelidad-promo-sheet]',
      )
      sheet.querySelector('[data-testid=promo-target-ticket]').click()
      await flush(2)
      const points = [...sheet.querySelectorAll('[role=radio]')].find(
        (b) => text(b) === 'Points',
      )
      points.click()
      await flush(2)
      expect(text(sheet)).toContain('How many bonus points?')
      sheet.querySelector('[data-testid=promo-valor-100]').click()
      const until = sheet.querySelectorAll('[data-testid^=promo-hasta-]')
      until[until.length - 1].click()
      await flush(2)
      expect(text(sheet.querySelector('[data-testid=promo-preview]'))).toBe(
        '+100 points on any ticket, with no end date, at the register.',
      )
      document.querySelector('[data-testid=promo-iniciar]').click()
      await flush()
      const [method, args] = call.mock.calls.at(-1)
      expect(method).toBe(`${API}.create_offer`)
      expect(JSON.parse(args.data)).toMatchObject({
        apply_on: 'Transaction',
        discount_type: 'Loyalty Point',
        value: 100,
        company: 'Tienda SA',
      })
    })
  })

  describe('the «Show to customers» toast', () => {
    it('promises customers see it only while the app shows promotions', () => {
      expect(shownToast(true, { promos: true })).toBe('Customers see it now')
      expect(shownToast(true, { promos: false })).toContain(
        'once «Promotions» is on',
      )
      expect(shownToast(true, null)).toContain('once «Promotions» is on')
      expect(shownToast(false, null)).toBe('Customers no longer see it')
    })
  })
})

describe('fidelidadPage', () => {
  beforeAll(() => useStubs('fidelidadPage'))

  const API = 'doco.fidelidad.api'

  const cleanups = []

  afterEach(() => {
    cleanups.splice(0).forEach((fn) => fn())
    vi.resetAllMocks()
    vi.restoreAllMocks()
  })

  const originalWidth = window.innerWidth

  function resize(width) {
    window.innerWidth = width
    window.dispatchEvent(new Event('resize'))
  }

  afterEach(() => resize(originalWidth))

  /** The room the page measures for its board (the shell's rail and the Ventas
   * column take the rest of the window), reported after layout as a browser's
   * ResizeObserver does. */
  function room(width) {
    class Observer {
      constructor(report) {
        this.report = report
      }
      observe() {
        setTimeout(() =>
          this.report([
            {
              borderBoxSize: [{ inlineSize: width, blockSize: 800 }],
              contentRect: { width, height: 800 },
            },
          ]),
        )
      }
      unobserve() {}
      disconnect() {}
    }
    window.ResizeObserver = Observer
    cleanups.push(() => delete window.ResizeObserver)
  }

  const flush = async (n = 10) => {
    for (let i = 0; i < n; i++) {
      await new Promise((r) => setTimeout(r, 0))
      await nextTick()
    }
  }

  const text = (el) => el.textContent.replace(/\s+/g, ' ')

  const offer = (name, state, extra = {}) => ({
    name,
    title: name,
    state,
    ending_soon: false,
    ends_in: 10,
    target: { kind: 'item_group', name: 'Fundas', label: 'Fundas' },
    discount: { kind: 'percent', value: 10 },
    min_amount: null,
    valid_from: '2026-10-01',
    valid_upto: '2026-11-09',
    coupon_based: false,
    auto: true,
    coupons: { issued: 0, used: 0 },
    ...extra,
  })

  const CAPS = {
    register: true,
    create_offer: true,
    edit_offer: true,
    issue_coupon: true,
    adjust_points: true,
    edit_groups: true,
    denied: { create_offer: null, issue_coupon: null, adjust_points: null },
  }

  const board = (extra = {}) => ({
    company: 'Grupo Doco',
    currency: 'MXN',
    offers: [
      offer('Mes Patrio', 'live', { ending_soon: true, ends_in: 1 }),
      offer('Buen Fin', 'scheduled', { coupon_based: true }),
    ],
    counts: { live: 1, scheduled: 1, paused: 0, ended: 0, ending_soon: 1 },
    program: {
      state: 'active',
      members: 3,
      collection_factor: 10,
      conversion_factor: 0.1,
      expiry_days: 365,
    },
    capabilities: CAPS,
    ...extra,
  })

  function answer(map) {
    call.mockImplementation(async (method, args) => {
      const key = method.replace(`${API}.`, '')
      const value = map[key]
      if (value instanceof Error) throw value
      return typeof value === 'function' ? value(args) : value
    })
  }

  async function mountApp(component, props = {}, path = '/ventas/fidelidad') {
    const page = { template: '<div />' }
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/ventas/fidelidad', name: 'Fidelidad', component: page },
        { path: '/productos/precios', name: 'Precios', component: page },
        { path: '/contactos', name: 'Contactos', component: page },
        { path: '/contactos/:source/:name', name: 'Contacto', component: page },
      ],
    })
    await router.push(path)
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp(component, props)
    app.config.globalProperties.__ = globalThis.__
    app.use(router).mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return { el, router }
  }

  describe('Fidelidad page on a phone', () => {
    beforeEach(() => resize(412))

    it('shows the four quick jobs and the running promotions', async () => {
      answer({ get_board: board() })
      const { el } = await mountApp(Fidelidad)
      const tiles = [...el.querySelectorAll('[data-fidelidad-rapidas] button')]
      expect(tiles.map((b) => text(b).trim())).toEqual([
        'New promotion',
        'Give a coupon',
        'Adjust points',
        'Prices',
      ])
      const rows = el.querySelector('[data-testid=fidelidad-promos]')
      expect(text(rows)).toContain('Mes Patrio')
      expect(text(rows)).toContain('Ends tomorrow')
      expect(text(rows)).toContain('Ends soon')
      expect(text(rows)).not.toContain('Buen Fin')
    })

    it('switches to scheduled promotions from the state chip in the URL', async () => {
      answer({ get_board: board() })
      const { el } = await mountApp(
        Fidelidad,
        {},
        '/ventas/fidelidad?estado=scheduled',
      )
      const rows = el.querySelector('[data-testid=fidelidad-promos]')
      expect(text(rows)).toContain('Buen Fin')
      expect(text(rows)).not.toContain('Mes Patrio')
    })

    it('says who can do a quick job the reader may not', async () => {
      answer({
        get_board: board({
          capabilities: {
            ...CAPS,
            create_offer: false,
            denied: {
              ...CAPS.denied,
              create_offer: 'A sales manager can do it.',
            },
          },
        }),
      })
      const { el } = await mountApp(Fidelidad)
      const tile = el.querySelector('[data-testid=fidelidad-rapida-promo]')
      tile.click()
      await flush(2)
      expect(
        text(el.querySelector('[data-testid=fidelidad-denied]')),
      ).toContain('A sales manager can do it.')
      expect(
        document.querySelector('[data-testid=fidelidad-promo-sheet]'),
      ).toBeNull()
    })

    it('ranks points members and offers «Ajustar» to a manager', async () => {
      answer({
        get_board: board(),
        get_members: [
          {
            name: 'C-1',
            customer_name: 'Aldo',
            customer_group: 'Mostrador',
            points: 245,
          },
          {
            name: 'C-2',
            customer_name: 'Bety',
            customer_group: 'Mostrador',
            points: 10,
          },
        ],
      })
      const { el } = await mountApp(
        Fidelidad,
        {},
        '/ventas/fidelidad?vista=puntos',
      )
      const list = el.querySelector('[data-testid=fidelidad-miembros]')
      expect(text(list)).toMatch(/Aldo.*245 pts.*Bety.*10 pts/)
      expect(
        el.querySelector('[data-testid=fidelidad-ajustar-0]'),
      ).not.toBeNull()
      expect(
        text(el.querySelector('[data-testid=fidelidad-programa]')),
      ).toContain('365 days')
    })

    it('lists customer groups with their price list', async () => {
      answer({
        get_board: board(),
        get_groups: {
          groups: [
            {
              name: 'Mayoreo',
              label: 'Mayoreo',
              customers: 4,
              price_list: 'Mayoreo',
            },
            {
              name: 'Mostrador',
              label: 'Mostrador',
              customers: 90,
              price_list: null,
            },
          ],
          price_lists: ['Mayoreo', 'Venta'],
        },
      })
      const { el } = await mountApp(
        Fidelidad,
        {},
        '/ventas/fidelidad?vista=grupos',
      )
      const list = text(el.querySelector('[data-testid=fidelidad-grupos]'))
      expect(list).toContain('4 customers · Mayoreo')
      expect(list).toContain('90 customers · Default price list')
    })

    it('offers the customer cards as a view only where the register has them', async () => {
      answer({ get_board: board() })
      const plain = await mountApp(Fidelidad)
      expect(text(plain.el)).not.toContain('Cards')

      answer({
        get_board: board({ capabilities: { ...CAPS, cards: true } }),
        get_cards: {
          company: 'Grupo Doco',
          can_create: true,
          denied: null,
          counts: { active: 2, blank: 8, digital: 1 },
          batches: [],
        },
      })
      const { el } = await mountApp(
        Fidelidad,
        {},
        '/ventas/fidelidad?vista=tarjetas',
      )
      // The section's component loads with its view.
      await vi.waitFor(() =>
        expect(
          el.querySelector('[data-testid=tarjetas-cifras]'),
        ).not.toBeNull(),
      )
      expect(text(el)).toContain('Cards')
      expect(call).toHaveBeenCalledWith(`${API}.get_cards`, {
        company: 'Grupo Doco',
      })
      expect(
        [...el.querySelectorAll('[data-testid=tarjetas-cifras] dd')].map((d) =>
          text(d).trim(),
        ),
      ).toEqual(['2', '1', '8'])
    })
  })

  const GROUPS = {
    groups: [
      {
        name: 'Mayoreo',
        label: 'Mayoreo',
        customers: 4,
        price_list: 'Mayoreo',
      },
      {
        name: 'Mostrador',
        label: 'Mostrador',
        customers: 90,
        price_list: null,
      },
    ],
    price_lists: ['Mayoreo', 'Venta'],
  }

  const member = (n) => ({
    name: `C-${n}`,
    customer_name: `Cliente ${n}`,
    customer_group: 'Mostrador',
    points: 100 - n,
  })

  describe('Fidelidad page on desktop', () => {
    beforeEach(() => resize(1440))

    it('shows the whole board at once, the quick jobs in the bar', async () => {
      room(1200)
      answer({
        get_board: board({
          offers: [
            offer('Mes Patrio', 'live', { ending_soon: true, ends_in: 1 }),
            offer('Cupón amigo', 'live', {
              coupon_based: true,
              coupons: { issued: 4, used: 1 },
            }),
            offer('Buen Fin', 'scheduled'),
          ],
          counts: {
            live: 2,
            scheduled: 1,
            paused: 0,
            ended: 0,
            ending_soon: 1,
          },
        }),
        get_members: [member(1), member(2)],
        get_groups: GROUPS,
      })
      const { el } = await mountApp(Fidelidad)
      const bar = el.querySelector('[data-appbar] [data-fidelidad-rapidas]')
      expect(
        [...bar.querySelectorAll('button')].map((b) => text(b).trim()),
      ).toEqual(['New promotion', 'Give a coupon', 'Adjust points', 'Prices'])
      expect(el.querySelector('[role=tablist], [data-ui-segmented]')).toBeNull()

      const figures = text(el.querySelector('[data-testid=fidelidad-cifras]'))
      expect(figures).toMatch(/Promotions running\s*2\s*1 ending soon/)
      expect(figures).toMatch(/Coupons used\s*1\s*of 4 given/)
      expect(figures).toMatch(/Points members\s*3/)
      expect(figures).toMatch(
        /Groups with their own prices\s*1\s*4 customers buy at them/,
      )

      const rows = [...el.querySelectorAll('[data-fidelidad-promo-fila]')]
      expect(rows.map((r) => text(r))).toEqual([
        expect.stringMatching(
          /Mes Patrio.*Ends tomorrow.*10 %.*No coupon needed.*Ends soon/,
        ),
        expect.stringMatching(/Cupón amigo.*1 of 4 used.*Running/),
      ])
      const groups = [...el.querySelectorAll('[data-fidelidad-grupo-fila]')]
      expect(text(groups[1])).toMatch(/Mostrador.*90.*Default price list/)
      expect(
        text(el.querySelector('[data-testid=fidelidad-miembros]')),
      ).toMatch(/Cliente 1.*99 pts.*Cliente 2/)
      const methods = call.mock.calls.map(([m]) => m.replace(`${API}.`, ''))
      expect(methods).toEqual(
        expect.arrayContaining(['get_board', 'get_members', 'get_groups']),
      )
    })

    it('opens a promotion from its table row', async () => {
      room(1200)
      answer({
        get_board: board(),
        get_members: [],
        get_groups: GROUPS,
        get_offer: (args) => offer(args.name, 'live'),
      })
      const { el } = await mountApp(Fidelidad)
      el.querySelector('[data-fidelidad-promo-fila]').click()
      await vi.waitFor(() =>
        expect(
          document.querySelector('[data-testid=fidelidad-oferta-sheet]'),
        ).not.toBeNull(),
      )
      expect(call).toHaveBeenCalledWith(`${API}.get_offer`, {
        name: 'Mes Patrio',
      })
    })

    it('folds the table into list rows and the bar into icons when narrow', async () => {
      room(600)
      answer({ get_board: board(), get_members: [], get_groups: GROUPS })
      const { el } = await mountApp(Fidelidad)
      expect(el.querySelector('[data-fidelidad-promo-fila]')).toBeNull()
      expect(
        text(el.querySelector('[data-testid=fidelidad-promos]')),
      ).toContain('Mes Patrio')
      expect(
        text(el.querySelector('[data-testid=fidelidad-grupos]')),
      ).toContain('4 customers · Mayoreo')
      const coupon = el.querySelector('[data-testid=fidelidad-rapida-cupon]')
      expect(coupon.getAttribute('aria-label')).toBe('Give a coupon')
      expect(text(coupon).trim()).toBe('')
      expect(
        text(el.querySelector('[data-testid=fidelidad-rapida-promo]')).trim(),
      ).toBe('New promotion')
    })

    it('folds a long points ranking under its first rows', async () => {
      room(1200)
      answer({
        get_board: board(),
        get_members: Array.from({ length: 10 }, (_, i) => member(i + 1)),
        get_groups: GROUPS,
      })
      const { el } = await mountApp(Fidelidad)
      const rows = () =>
        el.querySelectorAll('[data-testid=fidelidad-miembros] > li').length
      expect(rows()).toBe(8)
      const more = el.querySelector('[data-testid=fidelidad-miembros-todos]')
      expect(text(more).trim()).toBe('Show all 10')
      more.click()
      await flush(2)
      expect(rows()).toBe(10)
    })

    it('says how to start a points program in place of the ranking', async () => {
      room(1200)
      answer({
        get_board: board({
          program: { state: 'no_program', can_create: true },
        }),
        get_groups: GROUPS,
      })
      const { el } = await mountApp(Fidelidad)
      expect(text(el)).toContain('Create it from a customer')
      expect(el.querySelector('[data-testid=fidelidad-miembros]')).toBeNull()
      expect(call.mock.calls.some(([m]) => m === `${API}.get_members`)).toBe(
        false,
      )
    })
  })

  describe('Nueva promoción sheet', () => {
    it('starts a ticket promotion in a few taps', async () => {
      answer({
        create_offer: (args) => ({
          name: 'P1',
          title: 'P1',
          state: 'live',
          coupon_based: false,
          request: args,
        }),
      })
      const onCreated = vi.fn()
      await mountApp(PromoSheet, {
        open: true,
        company: 'Grupo Doco',
        onCreated,
      })
      const sheet = document.querySelector(
        '[data-testid=fidelidad-promo-sheet]',
      )
      sheet.querySelector('[data-testid=promo-target-ticket]').click()
      await flush(2)
      sheet.querySelector('[data-testid=promo-minimo-500]').click()
      sheet.querySelector('[data-testid=promo-valor-15]').click()
      const until = sheet.querySelectorAll('[data-testid^=promo-hasta-]')
      until[until.length - 1].click()
      await flush(2)
      expect(
        text(sheet.querySelector('[data-testid=promo-preview]')),
      ).toContain('15 % off the whole ticket from')
      document.querySelector('[data-testid=promo-iniciar]').click()
      await flush()
      const [method, args] = call.mock.calls.at(-1)
      expect(method).toBe(`${API}.create_offer`)
      const data = JSON.parse(args.data)
      expect(data).toMatchObject({
        apply_on: 'Transaction',
        value: 15,
        min_amount: 500,
        valid_upto: '',
        coupon_based: false,
        company: 'Grupo Doco',
      })
      expect(args.request_id).toBeTruthy()
      expect(onCreated).toHaveBeenCalled()
    })

    it('asks for the category before starting', async () => {
      await mountApp(PromoSheet, { open: true })
      document.querySelector('[data-testid=promo-iniciar]').click()
      await flush(2)
      expect(
        text(document.querySelector('[data-testid=promo-missing]')),
      ).toContain('Choose the category.')
      expect(call).not.toHaveBeenCalled()
      expect(docApi).toHaveBeenCalledWith(
        'rows',
        expect.objectContaining({ doctype: 'Item Group' }),
      )
    })
  })

  describe('Regalar cupón sheet', () => {
    it('gives the customer of the deal a coupon of the only coupon promotion', async () => {
      answer({
        issue_coupon: {
          coupon: {
            name: 'X',
            code: 'AB12CD34EF',
            personal: true,
            customer_name: 'Aldo',
            valid_upto: '2026-11-09',
            uses: { used: 0, maximum: 1 },
            state: 'active',
          },
          offer: 'Buen Fin',
        },
      })
      await mountApp(CuponSheet, {
        open: true,
        board: board(),
        customer: { name: 'C-1', title: 'Aldo' },
      })
      const sheet = document.querySelector(
        '[data-testid=fidelidad-cupon-sheet]',
      )
      expect(
        text(sheet.querySelector('[data-testid=cupon-cliente-picked]')),
      ).toContain('Aldo')
      document.querySelector('[data-testid=cupon-dar]').click()
      await flush()
      const [method, args] = call.mock.calls.at(-1)
      expect(method).toBe(`${API}.issue_coupon`)
      expect(JSON.parse(args.data)).toEqual({
        offer: 'Buen Fin',
        customer: 'C-1',
      })
      expect(
        text(document.querySelector('[data-testid=cupon-codigo]')),
      ).toContain('AB12CD34EF')
    })

    it('says who can give coupons instead of a form', async () => {
      await mountApp(CuponSheet, {
        open: true,
        board: board({
          capabilities: {
            ...CAPS,
            issue_coupon: false,
            denied: {
              ...CAPS.denied,
              issue_coupon: 'A sales manager or accounts user can do it.',
            },
          },
        }),
      })
      expect(
        text(document.querySelector('[data-testid=cupon-denied]')),
      ).toContain('A sales manager or accounts user can do it.')
      expect(document.querySelector('[data-testid=cupon-dar]')).toBeNull()
    })
  })
})

describe('fidelidadPremios', () => {
  beforeAll(() => useStubs('fidelidadPremios'))

  // Fidelidad › «Premios» and «Retos»: the rows say what each costs or asks,
  // until when and its state; the sheets send exactly what the owner chose,
  // with a request id for a new one; pause, resume, end and show or hide are
  // one tap each; a sales user reads them but cannot change them.
  const API = 'doco.fidelidad.api'

  const PREMIOS = 'doco.fidelidad.premios_api'

  const cleanups = []

  afterEach(() => {
    cleanups.splice(0).forEach((fn) => fn())
    vi.resetAllMocks()
    vi.restoreAllMocks()
  })

  const originalWidth = window.innerWidth

  function resize(width) {
    window.innerWidth = width
    window.dispatchEvent(new Event('resize'))
  }

  afterEach(() => resize(originalWidth))

  function room(width) {
    class Observer {
      constructor(report) {
        this.report = report
      }
      observe() {
        setTimeout(() =>
          this.report([
            {
              borderBoxSize: [{ inlineSize: width, blockSize: 800 }],
              contentRect: { width, height: 800 },
            },
          ]),
        )
      }
      unobserve() {}
      disconnect() {}
    }
    window.ResizeObserver = Observer
    cleanups.push(() => delete window.ResizeObserver)
  }

  const flush = async (n = 10) => {
    for (let i = 0; i < n; i++) {
      await new Promise((r) => setTimeout(r, 0))
      await nextTick()
    }
  }

  const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ')

  const CAPS = {
    register: true,
    create_offer: true,
    edit_offer: true,
    issue_coupon: true,
    adjust_points: true,
    edit_groups: true,
    denied: { create_offer: null, issue_coupon: null, adjust_points: null },
  }

  // one running promotion, so the promotions list (not its empty state) shows
  const promo = {
    name: 'Mes Patrio',
    title: 'Mes Patrio',
    state: 'live',
    ending_soon: false,
    ends_in: 10,
    target: { kind: 'item_group', name: 'Fundas', label: 'Fundas' },
    discount: { kind: 'percent', value: 10 },
    min_amount: null,
    valid_from: '2026-10-01',
    valid_upto: '2026-12-09',
    coupon_based: false,
    auto: true,
    coupons: { issued: 0, used: 0 },
  }

  const board = () => ({
    company: 'Grupo Doco',
    currency: 'MXN',
    offers: [promo],
    counts: { live: 1, scheduled: 0, paused: 0, ended: 0, ending_soon: 0 },
    program: {
      state: 'active',
      members: 3,
      collection_factor: 10,
      conversion_factor: 0.1,
      expiry_days: 365,
    },
    capabilities: CAPS,
  })

  const reward = (extra = {}) => ({
    name: 'r1',
    title: 'Funda transparente',
    item: 'FUNDA-01',
    item_name: 'Funda transparente iPhone',
    image: null,
    points_cost: 500,
    max_per_customer: 1,
    valid_from: null,
    valid_upto: '2026-11-30',
    enabled: true,
    show_to_customers: true,
    description: '',
    stock_note: '',
    state: 'live',
    ends_in: 8,
    ending_soon: false,
    redeemed: { reserved: 2, used: 5 },
    ...extra,
  })

  const challenge = (extra = {}) => ({
    name: 'c1',
    title: 'Tu tercera compra',
    kind: 'purchases',
    target: 3,
    min_ticket: null,
    item_group: null,
    valid_from: '2026-11-01',
    valid_upto: null,
    reward_kind: 'coupon',
    reward_offer: 'Cafe gratis',
    reward_offer_title: 'Café gratis',
    reward_points: null,
    reward_text: '',
    coupon_valid_days: 30,
    enabled: false,
    show_to_customers: true,
    description: '',
    state: 'paused',
    ends_in: null,
    ending_soon: false,
    awarded: 4,
    ...extra,
  })

  const premiosBoard = (extra = {}) => ({
    company: 'Grupo Doco',
    currency: 'MXN',
    ready: true,
    register: true,
    program: { active: true, conversion_factor: 0.1 },
    can_edit: true,
    denied: null,
    rewards: [reward()],
    challenges: [challenge()],
    offers: [{ name: 'Cafe gratis', title: 'Café gratis', valid_upto: null }],
    ...extra,
  })

  function answer(map) {
    call.mockImplementation(async (method, args) => {
      const key = method.replace(`${API}.`, '').replace(`${PREMIOS}.`, '')
      const value = map[key]
      if (value instanceof Error) throw value
      return typeof value === 'function' ? value(args) : value
    })
  }

  async function mountApp(component, props = {}, path = '/ventas/fidelidad') {
    const page = { template: '<div />' }
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/ventas/fidelidad', name: 'Fidelidad', component: page },
        { path: '/productos/precios', name: 'Precios', component: page },
        { path: '/negocio/app-clientes', name: 'AppClientes', component: page },
      ],
    })
    await router.push(path)
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp(component, props)
    app.config.globalProperties.__ = globalThis.__
    app.use(router).mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return { el, router, app }
  }

  describe('premios view words', () => {
    it('rows say the cost, the product, until when, and what happened', () => {
      expect(rewardLine(reward())).toMatch(
        /500 points · Funda transparente iPhone · Until 30 nov/,
      )
      expect(redeemedLine(reward())).toBe('2 waiting at the register · 5 taken')
      expect(redeemedLine(reward({ redeemed: { reserved: 0, used: 0 } }))).toBe(
        '',
      )
      expect(challengeLine(challenge())).toBe(
        '3 purchases · Café gratis · Paused',
      )
      expect(
        challengeLine(
          challenge({
            kind: 'spend',
            target: 2000,
            reward_kind: 'points',
            reward_points: 50,
            state: 'live',
          }),
        ),
      ).toBe('$2,000 · +50 points · No end date')
      expect(awardedLine(challenge())).toBe('4 customers completed it')
      expect(stateChip(reward({ ending_soon: true }))).toEqual({
        label: 'Ends soon',
        tone: 'warning',
      })
      expect(stateChip(challenge()).label).toBe('Paused')
      expect(whenLine(reward({ state: 'ended' }))).toMatch(/^Ended /)
    })

    it('a reward sends exactly what the owner chose', () => {
      const draft = {
        ...rewardDraft(null),
        item: { name: 'F1', title: 'Funda' },
        points_cost: 250,
      }
      expect(rewardMissing({ ...draft, item: null })).toBe(
        'Choose the product they take.',
      )
      expect(rewardMissing({ ...draft, points_cost: 2.5 })).toMatch(
        /whole number/,
      )
      expect(rewardMissing(draft)).toBe('')
      expect(rewardPayload(draft, 'Grupo Doco')).toEqual({
        company: 'Grupo Doco',
        title: 'Funda',
        item: 'F1',
        points_cost: 250,
        max_per_customer: 0,
        valid_upto: null,
        enabled: true,
        show_to_customers: true,
        description: '',
        stock_note: '',
      })
      // an edit names the row and never moves it to another company
      const edit = rewardPayload(rewardDraft(reward()), 'Otra')
      expect(edit.name).toBe('r1')
      expect(edit.company).toBeUndefined()
      expect(rewardPreview(draft, 'MXN', 0.1)).toBe(
        'Your customers see: Funda for 250 points (worth $25).',
      )
    })

    it('a challenge sends its goal and reward', () => {
      const draft = {
        ...blankChallenge(new Date(2026, 10, 22)),
        title: 'Sellos',
      }
      expect(draft.valid_from).toBe('2026-11-22')
      expect(challengeMissing({ ...draft, title: '' })).toMatch(/name/)
      expect(challengeMissing(draft)).toBe(
        'Choose the coupon promotion they get.',
      )
      expect(
        challengeMissing({ ...draft, target: 2.5, reward_offer: 'X' }),
      ).toMatch(/whole number/)
      const ready = { ...draft, reward_offer: 'Cafe gratis' }
      expect(challengeMissing(ready)).toBe('')
      expect(challengePayload(ready, 'Grupo Doco')).toMatchObject({
        company: 'Grupo Doco',
        title: 'Sellos',
        kind: 'purchases',
        target: 3,
        reward_kind: 'coupon',
        reward_offer: 'Cafe gratis',
        reward_points: 0,
        valid_from: '2026-11-22',
        valid_upto: null,
      })
      const points = challengePayload({
        ...ready,
        reward_kind: 'points',
        reward_points: 100,
      })
      expect(points.reward_offer).toBeNull()
      expect(points.reward_points).toBe(100)
      expect(challengePreview(ready, 'MXN', premiosBoard().offers)).toBe(
        'Your customers see: Sellos. Goal: 3 purchases. Reward: Café gratis.',
      )
      expect(challengeDraft(challenge()).reward_kind).toBe('coupon')
    })

    it('end chips start with «no end» and the actions show before the server answers', () => {
      const chips = endChips(new Date(2026, 10, 22))
      expect(chips[0]).toEqual({ value: '', label: 'No end' })
      expect(chips[1].value).toBe('2026-11-30')
      expect(afterAction(reward(), 'pause').state).toBe('paused')
      expect(afterAction(reward(), 'hide').show_to_customers).toBe(false)
    })
  })

  describe('Fidelidad «Premios» on a phone', () => {
    beforeEach(() => resize(412))

    it('a «Premios» view lists rewards and challenges once they are read', async () => {
      answer({ get_board: board(), get_premios: premiosBoard() })
      const { el } = await mountApp(
        Fidelidad,
        {},
        '/ventas/fidelidad?vista=premios',
      )
      const rows = el.querySelector('[data-testid=fidelidad-premios]')
      expect(text(rows)).toContain('Funda transparente')
      expect(text(rows)).toContain('2 waiting at the register')
      expect(text(el.querySelector('[data-testid=fidelidad-retos]'))).toContain(
        'Tu tercera compra',
      )
      expect(text(el)).toContain('Your customers’ app')
      expect(
        call.mock.calls.some(
          ([m, args]) =>
            m === `${PREMIOS}.get_premios` && args.company === 'Grupo Doco',
        ),
      ).toBe(true)
    })

    it('a coupon promotion made from a new challenge brings the challenge back with its answers and that promotion', async () => {
      const offer = { name: 'Diez', title: '10 % off', valid_upto: null }
      let offers = []
      answer({
        get_board: board(),
        get_premios: () => premiosBoard({ challenges: [], offers }),
        create_offer: () => {
          offers = [offer]
          return {
            name: 'Diez',
            title: '10 % off',
            state: 'live',
            coupon_based: true,
          }
        },
      })
      const { router } = await mountApp(
        Fidelidad,
        {},
        '/ventas/fidelidad?vista=premios',
      )
      // the sheets are async chunks: wait for each to be on screen
      const shown = async (selector) => {
        for (let i = 0; i < 200 && !document.querySelector(selector); i++)
          await flush(1)
        return document.querySelector(selector)
      }
      document.querySelector('[data-testid=fidelidad-nuevo-reto]').click()
      const title = await shown('[data-testid=reto-titulo]')
      title.value = '3 compras en noviembre'
      title.dispatchEvent(new Event('input'))
      document.querySelector('[data-testid=reto-nueva-promo]').click()
      const promo = await shown('[data-testid=fidelidad-promo-sheet]')
      promo.querySelector('[data-testid=promo-target-ticket]').click()
      await flush(2)
      promo.querySelector('[data-testid=promo-hasta-none]').click()
      ;[...promo.querySelectorAll('[role=radio]')]
        .find((radio) => text(radio).includes('With a coupon'))
        .click()
      await flush(2)
      document.querySelector('[data-testid=promo-iniciar]').click()
      await flush(20)
      expect((await shown('[data-testid=reto-titulo]')).value).toBe(
        '3 compras en noviembre',
      )
      expect(
        document
          .querySelector('[data-testid=reto-promocion-Diez]')
          .getAttribute('aria-pressed'),
      ).toBe('true')
      // it stays on «Premios», and no «Regalar cupón» opens over the challenge
      expect(router.currentRoute.value.query.vista).toBe('premios')
      expect(
        document.querySelector('[data-testid=fidelidad-cupon-sheet]'),
      ).toBe(null)
    })

    it('without a points program there is no «New reward», and challenges still work', async () => {
      answer({
        get_board: board(),
        get_premios: premiosBoard({ program: { active: false }, rewards: [] }),
      })
      const { el } = await mountApp(
        Fidelidad,
        {},
        '/ventas/fidelidad?vista=premios',
      )
      expect(
        el.querySelector('[data-testid=fidelidad-nuevo-premio]'),
      ).toBeNull()
      expect(text(el)).toContain('Rewards are paid with points')
      expect(
        el.querySelector('[data-testid=fidelidad-nuevo-reto]'),
      ).not.toBeNull()
    })

    it('a sales user reads them and is told who can change them', async () => {
      answer({
        get_board: board(),
        get_premios: premiosBoard({
          can_edit: false,
          denied: 'A sales manager can change rewards and challenges.',
        }),
      })
      const { el } = await mountApp(
        Fidelidad,
        {},
        '/ventas/fidelidad?vista=premios',
      )
      expect(
        el.querySelector('[data-testid=fidelidad-nuevo-premio]'),
      ).toBeNull()
      expect(text(el)).toContain(
        'A sales manager can change rewards and challenges.',
      )
    })

    it('a site without the doctypes shows no «Premios» view', async () => {
      answer({
        get_board: board(),
        get_premios: { ready: false, rewards: [], challenges: [] },
      })
      const { el } = await mountApp(Fidelidad)
      expect(text(el.querySelector('[data-ui-segmented]'))).not.toContain(
        'Rewards',
      )
    })
  })

  describe('Fidelidad views with cards and rewards both on', () => {
    beforeEach(() => resize(412))

    it('five views are one row of chips, not a clipped track, and a chip switches the view', async () => {
      answer({
        get_board: { ...board(), capabilities: { ...CAPS, cards: true } },
        get_premios: premiosBoard(),
      })
      const { el, router } = await mountApp(Fidelidad)
      expect(el.querySelector('[data-ui-segmented]')).toBeNull()
      const row = el.querySelector('[data-testid=fidelidad-vistas]')
      const labels = [...row.querySelectorAll('button[data-chip]')].map(text)
      expect(labels).toEqual([
        'Promotions',
        'Points',
        'Groups',
        'Cards',
        'Rewards',
      ])
      row.querySelector('button[data-chip=premios]').click()
      await flush()
      expect(router.currentRoute.value.query.vista).toBe('premios')
      expect(el.querySelector('[data-testid=fidelidad-premios]')).not.toBeNull()
    })

    it('four views keep the Segmented track', async () => {
      answer({ get_board: board(), get_premios: premiosBoard() })
      const { el } = await mountApp(Fidelidad)
      expect(
        el.querySelectorAll('[data-ui-segmented] [role=radio]'),
      ).toHaveLength(4)
      expect(el.querySelector('[data-testid=fidelidad-vistas]')).toBeNull()
    })
  })

  describe('Fidelidad «Premios» on desktop', () => {
    beforeEach(() => resize(1400))

    it('the board gets «Rewards» and «Challenges» sections', async () => {
      room(1200)
      answer({
        get_board: board(),
        get_members: [],
        get_groups: { groups: [], price_lists: [] },
        get_premios: premiosBoard(),
      })
      const { el } = await mountApp(Fidelidad)
      expect(el.querySelector('#hoy-fidelidad-premios')).not.toBeNull()
      expect(el.querySelector('#hoy-fidelidad-retos')).not.toBeNull()
      expect(text(el.querySelector('[data-testid=fidelidad-retos]'))).toContain(
        '4 customers completed it',
      )
    })
  })

  async function mountSheet(component, props) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp(component, {
      open: true,
      currency: 'MXN',
      company: 'Grupo Doco',
      canEdit: true,
      ...props,
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return el
  }

  describe('the reward sheet', () => {
    it('a new reward without its product says what is missing and sends nothing', async () => {
      answer({
        save_reward: (args) => ({
          ...reward(),
          name: 'r9',
          title: JSON.parse(args.data).title,
        }),
      })
      await mountSheet(RewardSheet, { reward: null, pointValue: 0.1 })
      const sheet = document.querySelector('[data-testid=premio-sheet]')
      expect(sheet).not.toBeNull()
      document.querySelector('[data-testid=premio-guardar]').click()
      await flush(2)
      expect(
        text(document.querySelector('[data-testid=premio-falta]')).trim(),
      ).toBe('Choose the product they take.')
      expect(call.mock.calls.some(([m]) => m.endsWith('.save_reward'))).toBe(
        false,
      )
    })

    it('an existing reward pauses in one tap and ends after asking once more in place', async () => {
      answer({
        change_reward: (args) => ({
          ...reward(),
          state: args.action === 'pause' ? 'paused' : 'live',
        }),
      })
      await mountSheet(RewardSheet, { reward: reward() })
      expect(
        text(document.querySelector('[data-testid=premio-sheet]')),
      ).toContain('2 waiting at the register')
      document.querySelector('[data-testid=premio-pausar]').click()
      await flush()
      expect(call.mock.calls.at(-1)).toEqual([
        `${PREMIOS}.change_reward`,
        { name: 'r1', action: 'pause' },
      ])
      expect(
        document.querySelector('[data-testid=premio-reanudar]'),
      ).not.toBeNull()
      const end = document.querySelector('[data-testid=premio-terminar]')
      end.click()
      await flush(2)
      expect(text(end).trim()).toBe('Yes, end it')
      expect(
        call.mock.calls.filter(([, a]) => a?.action === 'end'),
      ).toHaveLength(0)
      end.click()
      await flush()
      expect(call.mock.calls.at(-1)).toEqual([
        `${PREMIOS}.change_reward`,
        { name: 'r1', action: 'end' },
      ])
    })

    it('a reader without rights sees it but has no Save', async () => {
      await mountSheet(RewardSheet, { reward: reward(), canEdit: false })
      expect(document.querySelector('[data-testid=premio-guardar]')).toBeNull()
      expect(
        text(document.querySelector('[data-testid=premio-sheet]')),
      ).toContain('A sales manager can change rewards.')
    })
  })

  describe('the challenge sheet', () => {
    it('sends the goal, the window and the coupon promotion with a request id', async () => {
      answer({
        save_challenge: (args) => ({
          ...challenge(),
          ...JSON.parse(args.data),
          name: 'c9',
        }),
      })
      await mountSheet(ChallengeSheet, {
        challenge: null,
        offers: premiosBoard().offers,
      })
      const title = document.querySelector('[data-testid=reto-titulo]')
      title.value = 'Sellos de café'
      title.dispatchEvent(new Event('input'))
      document
        .querySelector('[data-testid="reto-promocion-Cafe gratis"]')
        .click()
      await flush(2)
      expect(
        text(document.querySelector('[data-testid=reto-preview]')),
      ).toContain('Reward: Café gratis')
      document.querySelector('[data-testid=reto-guardar]').click()
      await flush()
      const [method, args] = call.mock.calls.at(-1)
      expect(method).toBe(`${PREMIOS}.save_challenge`)
      expect(args.request_id).toBeTruthy()
      expect(JSON.parse(args.data)).toMatchObject({
        title: 'Sellos de café',
        kind: 'purchases',
        target: 3,
        reward_kind: 'coupon',
        reward_offer: 'Cafe gratis',
        company: 'Grupo Doco',
      })
    })

    it('without a coupon promotion it offers to create one', async () => {
      const onNew = vi.fn()
      await mountSheet(ChallengeSheet, {
        challenge: null,
        offers: [],
        'onNew-promo': onNew,
      })
      document.querySelector('[data-testid=reto-nueva-promo]').click()
      await flush(1)
      expect(onNew).toHaveBeenCalled()
    })
  })

  describe('one word for «running» across Fidelidad (es-MX)', () => {
    // A running reward or challenge read «Activo» while a running promotion
    // read «En curso», on the same screen. The rows say the same thing.
    const po = readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        '../../../crm/locale/es.po',
      ),
      'utf8',
    )
    const entry = (ctx) =>
      po.match(
        new RegExp(`msgctxt "${ctx}"\\nmsgid "Running"\\nmsgstr "([^"]*)"`),
      )?.[1]

    it('rewards and challenges say what promotions say', () => {
      expect(STATES.live.label).toBe('Running')
      expect(entry('AppClientes')).toBeTruthy()
      expect(entry('AppClientes')).toBe(entry('Promotion state'))
    })
  })
})

describe('descuentos', () => {
  beforeAll(() => useStubs('descuentos'))

  const supplier = { name: 'SUP-0007', label: 'Tecnomaxx' }

  describe('a discount in one line', () => {
    it('reads how much, on what, from how much and until when', () => {
      const line = ruleSummary({
        discount: { kind: 'percent', value: 10 },
        what: {
          kind: 'items',
          targets: [{ name: 'PANT-G15', label: 'Pantalla G15' }],
        },
        min_qty: 5,
        valid_upto: '2026-12-31',
      })
      expect(
        line.startsWith('10 % off on Pantalla G15, from 5 pieces, until '),
      ).toBe(true)
    })
    it('counts several targets and names a whole purchase', () => {
      expect(
        whatText({ kind: 'groups', targets: [{ label: 'A' }, { label: 'B' }] }),
      ).toBe('on 2 groups')
      expect(
        whatText({ kind: 'brands', targets: [{ label: 'Samsung' }] }),
      ).toBe('on the brand Samsung')
      expect(
        ruleSummary({
          discount: { kind: 'amount', value: 50 },
          what: { kind: 'order' },
        }),
      ).toBe(`${money(50, 'MXN')} off on the whole purchase`)
    })
    it('says who gets it without showing a code', () => {
      expect(whoText({ kind: 'all' })).toBe('For every supplier')
      expect(whoText({ kind: 'supplier', ...supplier })).toBe('For Tecnomaxx')
      expect(whoText({ kind: 'group', name: 'May', label: 'Mayoristas' })).toBe(
        'For the supplier group Mayoristas',
      )
    })
    it('tells a scheduled one by when it starts', () => {
      const line = ruleSummary({
        state: 'programado',
        discount: { kind: 'price', value: 90 },
        what: { kind: 'items', targets: [{ label: 'X' }, { label: 'Y' }] },
        valid_from: '2026-12-01',
      })
      expect(
        line.startsWith(`priced at ${money(90, 'MXN')} on 2 items, starts `),
      ).toBe(true)
    })
  })

  describe('a discount as a list row and a table row', () => {
    it('puts how much beside the name and the rest under it', () => {
      expect(discountFigure2({ kind: 'percent', value: 10 }, 'MXN')).toBe(
        '10 %',
      )
      expect(discountFigure2({ kind: 'amount', value: 15 }, 'MXN')).toBe(
        `−${money(15, 'MXN')}`,
      )
      expect(discountFigure2({ kind: 'price', value: 250 }, 'MXN')).toBe(
        money(250, 'MXN'),
      )
      expect(discountFigure2({ kind: 'product' }, 'MXN')).toBe('Free items')
      expect(
        ruleLine({
          discount: { kind: 'percent', value: 5 },
          what: { kind: 'order' },
          min_amt: 5000,
          who: { kind: 'supplier', ...supplier },
          currency: 'MXN',
        }),
      ).toBe(
        `On the whole purchase, from ${money(5000, 'MXN')}. For Tecnomaxx.`,
      )
    })
    it('names who it is for and its conditions as table cells', () => {
      expect(whoName({ kind: 'all' })).toBe('Every supplier')
      expect(whoName({ kind: 'group', name: 'May', label: 'Mayoristas' })).toBe(
        'Mayoristas',
      )
      expect(conditionsText({ min_qty: 10 })).toBe('from 10 pieces')
      expect(conditionsText({})).toBe('')
    })
  })

  describe('states', () => {
    it('opens on the active ones and titles each state', () => {
      expect(normalizeState('vencido')).toBe('vencido')
      expect(normalizeState('nope')).toBe('activo')
      expect(normalizeState(undefined)).toBe('activo')
      expect(stateTitle('activo')).toBe('Active discounts')
      expect(stateTitle('')).toBe('All discounts')
      expect(stateChip2('desactivado')).toEqual({
        label: 'Turned off',
        tone: 'neutral',
      })
      expect(stateChip2('activo').tone).toBe('success')
    })
  })

  describe('the editor', () => {
    it('starts from the purchase supplier and names itself', () => {
      const form = blankRule({ supplier, company: 'DC' })
      expect(form.who_kind).toBe('supplier')
      expect(form.who_label).toBe('Tecnomaxx')
      form.discount_value = 10
      expect(suggestedTitle(form)).toBe('Tecnomaxx 10 %')
      expect(suggestedTitle(blankRule())).toBe('Every supplier')
    })
    it('sends codes, not labels, and only what the kind needs', () => {
      const form = blankRule({ supplier, company: 'DC' })
      form.targets.push({ name: 'PANT-G15', label: 'Pantalla G15' })
      form.discount_value = '10'
      form.min_qty = '5'
      expect(rulePayload(form)).toEqual({
        title: 'Tecnomaxx 10 %',
        disabled: false,
        who: { kind: 'supplier', name: 'SUP-0007' },
        what: { kind: 'items', targets: ['PANT-G15'] },
        discount: { kind: 'percent', value: 10 },
        min_qty: 5,
        max_qty: 0,
        min_amt: 0,
        max_amt: 0,
        valid_from: null,
        valid_upto: null,
        company: 'DC',
        warehouse: null,
        priority: 0,
      })
      form.what_kind = 'order'
      form.warehouse = 'Tienda - DC'
      const whole = rulePayload(form)
      expect(whole.what).toEqual({ kind: 'order' })
      expect(whole.apply_discount_on).toBe('Grand Total')
      expect(whole.warehouse).toBeNull()
    })
    it('carries the version it read, so a stale save is refused', () => {
      const form = ruleForm({
        name: 'PRLE-0001',
        modified: '2026-11-06 10:00:00',
        title: 'Tecnomaxx 10 %',
        who: { kind: 'all' },
        what: { kind: 'order', targets: [] },
        discount: { kind: 'percent', value: 5 },
        priority: '2',
      })
      const payload = rulePayload(form)
      expect(payload.name).toBe('PRLE-0001')
      expect(payload.modified).toBe('2026-11-06 10:00:00')
      expect(payload.priority).toBe(2)
      expect(payload.who).toEqual({ kind: 'all' })
    })
    it('names what blocks a save', () => {
      const form = blankRule()
      form.who_kind = 'supplier'
      expect(ruleMissing(form)).toEqual([
        'the supplier',
        'at least one item',
        'a discount above 0 and up to 100 %',
      ])
      form.who_kind = 'all'
      form.what_kind = 'order'
      form.discount_kind = 'price'
      form.discount_value = 90
      expect(ruleMissing(form)).toEqual([
        'a % or an amount for the whole purchase',
      ])
      form.discount_kind = 'amount'
      form.valid_from = '2026-12-02'
      form.valid_upto = '2026-12-01'
      expect(ruleMissing(form)).toEqual(['an end date after the start'])
      form.discount_kind = 'percent'
      form.discount_value = 101
      form.valid_upto = ''
      expect(ruleMissing(form)).toEqual(['a discount above 0 and up to 100 %'])
    })
    it('opens a new one on «nuevo» with the way back', () => {
      expect(ruleRoute('', { supplier: 'SUP-0007' })).toEqual({
        name: 'CompraDescuento',
        params: { name: 'nuevo' },
        query: { supplier: 'SUP-0007' },
      })
    })
  })
})
