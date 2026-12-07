import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  arcoProblem,
  arcoRule,
  changeFor,
  CTX,
  customerLink,
  doorView,
  fixLink,
  kpiBlock,
  kpiTiles,
  legalDirty,
  legalDraft,
  legalFields,
  legalPayload,
  legalProblem,
  MASTER,
  masterView,
  ONLINE_COUPONS_ROUTE,
  onlineCouponsNote,
  pagesTakenLine,
  paramChanges,
  paramDraft,
  paramProblem,
  paramsChange,
  paramsLine,
  paramValueText,
  previewTabs,
  previewView,
  profileLabel,
  profileScopes,
  sectionGroups,
  tapOutcome,
} from '@/components/appClientes/view'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import AppClientes from '@/pages/AppClientes.vue'
import AppClientesDoor from '@/components/appClientes/AppClientesDoor.vue'
import { forgetState } from '@/components/appClientes/api'

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  call: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => mocks.call(...args),
    frappeRequest: (...args) => mocks.request(...args),
    toast: {
      success: (...args) => mocks.success(...args),
      error: (...args) => mocks.error(...args),
    },
    // EmptyState's button.
    Button: {
      props: ['label'],
      emits: ['click'],
      setup:
        (props, { emit }) =>
        () =>
          h(
            'button',
            { type: 'button', onClick: () => emit('click') },
            props.label,
          ),
    },
  }
})

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(true), isWide: ref(false), isNarrow: ref(true) }
})

vi.mock('@/components/ui', async (importOriginal) => {
  const { h } = await import('vue')
  return {
    ...(await importOriginal()),
    AppBar: {
      props: ['title', 'scopes', 'scope', 'scopeTitle', 'back', 'loading'],
      emits: ['update:scope', 'back'],
      setup:
        (props, { emit }) =>
        () =>
          h('header', [
            h('h1', props.title),
            ...(props.scopes || []).map((one) =>
              h(
                'button',
                {
                  type: 'button',
                  'data-scope': one.value,
                  'aria-pressed': String(one.value === props.scope),
                  onClick: () => emit('update:scope', one.value),
                },
                one.label,
              ),
            ),
          ]),
    },
    BottomSheet: {
      props: ['open', 'title'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('section', { role: 'dialog', 'aria-label': props.title }, [
                h('h2', props.title),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
  }
})

// The door to «Solicitudes de clientes» makes its own read
// (prospectos.test.js covers it).
vi.mock('@/components/solicitudesClientes/SolicitudesDoor.vue', async () => {
  const { h } = await import('vue')
  return {
    __esModule: true,
    default: { render: () => h('div', { 'data-puerta-solicitudes': '' }) },
  }
})

// «App de tus clientes» (components/appClientes/view.js): what the owner reads
// of the cell's state — the groups and their rows, why a switch is off and
// where it is fixed, the params in words, the preview, the figures — and what
// each tap sends.
describe('appClientesView', () => {
  // The page's words with their context, so a test sees which string it got.
  const seen = []

  beforeEach(() => {
    seen.length = 0
    globalThis.__ = (text, args, context) => {
      seen.push([text, context])
      return String(text).replace(/\{(\d+)\}/g, (m, i) => args?.[i] ?? m)
    }
  })

  const section = (key, extra = {}) => ({
    key,
    label: key[0].toUpperCase() + key.slice(1),
    help: `Ayuda de ${key}`,
    on: false,
    available: true,
    blocked: null,
    params: [],
    ...extra,
  })

  const RECARGAS_PARAMS = [
    {
      key: 'modo',
      label: 'Modo',
      type: 'select',
      value: 'info',
      options: [
        { value: 'info', label: 'Solo ver' },
        { value: 'buy', label: 'Comprar en la app' },
      ],
    },
    {
      key: 'metodos',
      label: 'Cómo pagan',
      type: 'multiselect',
      value: ['spei'],
      options: [
        { value: 'spei', label: 'SPEI' },
        { value: 'card', label: 'Tarjeta' },
      ],
    },
    { key: 'max_monto', label: 'Máximo', type: 'money', value: 500, min: 10 },
    { key: 'max_diario_num', label: 'Al día', type: 'int', value: 3, max: 20 },
  ]

  const STATE = () => ({
    profile: 'Tienda Centro',
    profiles: [{ name: 'Tienda Centro', label: 'Centro' }],
    can_change: true,
    login: { channels: ['email', 'whatsapp'], ok: true, fix: null },
    enabled: true,
    sections: [
      section('avisos'),
      section('puntos', { on: true }),
      section('cupones', {
        on: true,
        params: [
          { key: 'online', label: 'En línea', type: 'bool', value: false },
        ],
      }),
      section('recargas', {
        available: false,
        on: true,
        blocked: {
          text: 'Necesita las recargas conectadas.',
          fix: { label: 'Ver recargas', route: '/crm/cuenta?tab=tienda' },
        },
        params: RECARGAS_PARAMS,
      }),
      section('reparaciones', { on: false }),
      section('citas', { on: true }),
    ],
    tabs: ['inicio', 'promos', 'actividad', 'mas'],
    store_url: 'https://tienda.example.com/',
    kpis: {
      accounts: 1250,
      active_30d: 300,
      cards: null,
      coupons_used_30d: 0,
      rewards_30d: undefined,
      debt_paid_online_30d: 1520.5,
    },
  })

  describe('the sections in the owner’s groups', () => {
    it('Lealtad, Dinero, Servicio, Contacto in order; a part no group names goes last', () => {
      const groups = sectionGroups(STATE())
      expect(groups.map((g) => [g.label, g.rows.map((r) => r.key)])).toEqual([
        ['Loyalty', ['puntos', 'cupones']],
        ['Service', ['reparaciones', 'recargas']],
        ['Contact', ['avisos']],
        ['More', ['citas']],
      ])
      expect(seen.some(([, context]) => context === CTX)).toBe(true)
    })

    it('never shows the master key as a row', () => {
      const state = STATE()
      state.sections.push(section(MASTER, { on: true }))
      const keys = sectionGroups(state).flatMap((g) => g.rows.map((r) => r.key))
      expect(keys).not.toContain(MASTER)
    })

    it('a part the shop cannot offer is off, disabled, says why and where to fix it', () => {
      const recargas = sectionGroups(STATE())
        .flatMap((g) => g.rows)
        .find((row) => row.key === 'recargas')
      expect(recargas).toMatchObject({
        on: false,
        disabled: true,
        editable: false,
        paramsLine: '',
        blocked: {
          text: 'Necesita las recargas conectadas.',
          fix: { label: 'Ver recargas', to: '/cuenta?tab=tienda' },
        },
      })
    })

    it('an unavailable part without the cell’s words still says something', () => {
      const state = STATE()
      state.sections = [section('premios', { available: false })]
      const [row] = sectionGroups(state)[0].rows
      expect(row.blocked.text).toBe('This shop cannot offer it yet.')
      expect(row.blocked.fix).toBeNull()
    })

    it('a tap on its way shows before the server answers', () => {
      const rows = sectionGroups(STATE(), { reparaciones: true, puntos: false })
        .flatMap((g) => g.rows)
        .filter((row) => ['reparaciones', 'puntos'].includes(row.key))
      expect(rows.map((row) => [row.key, row.on])).toEqual([
        ['puntos', false],
        ['reparaciones', true],
      ])
    })

    it('read-only: every switch is disabled, the rules still open', () => {
      const state = STATE()
      state.can_change = false
      const rows = sectionGroups(state).flatMap((g) => g.rows)
      expect(rows.every((row) => row.disabled)).toBe(true)
      expect(rows.find((row) => row.key === 'cupones').editable).toBe(true)
    })
  })

  describe('the master switch', () => {
    it('on: its sentence and how customers sign in', () => {
      const view = masterView(STATE())
      expect(view.on).toBe(true)
      expect(view.disabled).toBe(false)
      expect(view.sentence).toBe(
        'Your customers sign in on your online store and see what you turn on below. They get their code by email or WhatsApp.',
      )
      expect(view.reason).toBe('')
    })

    it('no login channel: off and disabled, with why and the fix', () => {
      const state = STATE()
      state.enabled = false
      state.login = {
        channels: [],
        ok: false,
        fix: { label: 'Conectar WhatsApp', route: '/crm/negocio' },
      }
      const view = masterView(state)
      expect(view).toMatchObject({
        on: false,
        disabled: true,
        fix: { label: 'Conectar WhatsApp', to: '/negocio' },
      })
      expect(view.reason).toBe(
        'Your customers sign in with a code by email or WhatsApp. Connect one so they can.',
      )
    })

    it('the login broke while on: it can still be turned off, and says so', () => {
      const state = STATE()
      state.login = { channels: [], ok: false, fix: null }
      const view = masterView(state)
      expect(view.disabled).toBe(false)
      expect(view.reason).toMatch(/cannot sign in right now/)
    })

    it('read-only owner: disabled', () => {
      const state = STATE()
      state.can_change = false
      expect(masterView(state).disabled).toBe(true)
    })
  })

  describe('fix links', () => {
    it('a /crm route opens in the shell, a Desk path or https as a page', () => {
      expect(
        fixLink({ label: 'Fidelidad', route: '/crm/ventas/fidelidad' }),
      ).toEqual({ label: 'Fidelidad', to: '/ventas/fidelidad' })
      expect(fixLink({ label: 'Taller', route: '/ventas/fidelidad' })).toEqual({
        label: 'Taller',
        to: '/ventas/fidelidad',
      })
      expect(fixLink({ label: 'Desk', route: '/app/saldo-settings' })).toEqual({
        label: 'Desk',
        href: '/app/saldo-settings',
      })
      expect(
        fixLink({ label: 'Ayuda', route: 'https://muelle.example/ayuda' }),
      ).toEqual({ label: 'Ayuda', href: 'https://muelle.example/ayuda' })
    })

    it('no words, no route, or a foreign scheme: no link', () => {
      expect(fixLink(null)).toBeNull()
      expect(fixLink({ label: '', route: '/crm/x' })).toBeNull()
      expect(fixLink({ label: 'x', route: '' })).toBeNull()
      expect(fixLink({ label: 'x', route: '//evil.example' })).toBeNull()
      expect(fixLink({ label: 'x', route: 'javascript:alert(1)' })).toBeNull()
    })
  })

  describe('the preview', () => {
    it('the parts customers see, the tabs and the link to their account', () => {
      const view = previewView(STATE())
      expect(view.on).toBe(true)
      expect(view.chip).toEqual({ label: 'On', tone: 'success' })
      expect(view.shown.map((one) => one.key)).toEqual([
        'puntos',
        'cupones',
        'citas',
      ])
      expect(view.line).toBe('They see: Puntos, Cupones, Citas.')
      expect(view.tabs.map((tab) => [tab.key, tab.label])).toEqual([
        ['inicio', 'Home'],
        ['promos', 'Promos'],
        ['actividad', 'Activity'],
        ['mas', 'More'],
      ])
      expect(view.link).toBe('https://tienda.example.com/cuenta')
    })

    it('off: the store as always', () => {
      const state = STATE()
      state.enabled = false
      const view = previewView(state)
      expect(view.chip.label).toBe('Off')
      expect(view.line).toBe('Your customers see your store as always.')
    })

    it('on with nothing on yet', () => {
      const state = STATE()
      state.sections = [section('puntos')]
      expect(previewView(state).line).toBe(
        'Nothing turned on yet: they see their usual account.',
      )
    })

    it('tabs as the cell sends them: keys or {key, label}; none → the usual store', () => {
      expect(
        previewTabs([{ key: 'inicio', label: 'Inicio' }, 'tienda', 'tienda']),
      ).toEqual([
        { key: 'inicio', label: 'Inicio', icon: 'lucide-home' },
        { key: 'tienda', label: 'Shop', icon: 'lucide-store' },
      ])
      expect(previewTabs(undefined).map((tab) => tab.key)).toEqual([
        'inicio',
        'tienda',
        'mas',
      ])
    })

    it('the customer link: only an http(s) address', () => {
      expect(customerLink('https://a.example')).toBe('https://a.example/cuenta')
      expect(customerLink('ftp://a.example')).toBe('')
      expect(customerLink('')).toBe('')
      expect(customerLink(null)).toBe('')
    })
  })

  describe('the figures', () => {
    it('only what the cell counted; money in the shop’s currency', () => {
      expect(kpiTiles(STATE().kpis, 'MXN')).toEqual([
        { key: 'accounts', label: 'Customer accounts', value: '1,250' },
        { key: 'active_30d', label: 'Came in, last 30 days', value: '300' },
        {
          key: 'coupons_used_30d',
          label: 'Coupons used, last 30 days',
          value: '0',
        },
        {
          key: 'debt_paid_online_30d',
          label: 'Debts paid online, last 30 days',
          value: '$1,520.50',
        },
      ])
    })

    it('another currency shows its code', () => {
      const [tile] = kpiTiles({ debt_paid_online_30d: 10 }, 'USD')
      expect(tile.value).toBe('USD 10.00')
    })

    it('no figures at all: no tiles', () => {
      expect(kpiTiles(null)).toEqual([])
    })
  })

  describe('«Cómo va», after the parts', () => {
    it('while the app is on: the figures the cell counted', () => {
      const block = kpiBlock(STATE(), {}, 'MXN')
      expect(block.quiet).toBe('')
      expect(block.tiles.map((tile) => tile.key)).toEqual([
        'accounts',
        'active_30d',
        'coupons_used_30d',
        'debt_paid_online_30d',
      ])
    })

    it('while the app is off, or a tap turning it off is on its way: nothing', () => {
      expect(kpiBlock({ ...STATE(), enabled: false })).toBeNull()
      expect(kpiBlock(STATE(), { enabled: false })).toBeNull()
    })

    it('every figure still at zero: one short line instead of the zero tiles', () => {
      const zero = {
        ...STATE(),
        kpis: {
          accounts: 0,
          active_30d: 0,
          cards: 0,
          coupons_used_30d: 0,
          rewards_30d: null,
          debt_paid_online_30d: 0,
        },
      }
      expect(kpiBlock(zero, {}, 'MXN')).toEqual({
        quiet:
          'No activity yet: here you will see how many customers use the app.',
        tiles: [],
      })
      // one account is movement: the figures show
      zero.kpis.accounts = 1
      expect(kpiBlock(zero, {}, 'MXN').tiles).toHaveLength(5)
    })

    it('a cell that counted nothing: no block', () => {
      expect(kpiBlock({ ...STATE(), kpis: null })).toBeNull()
    })
  })

  describe('the params in words', () => {
    it('each type reads as the owner says it', () => {
      const [modo, metodos, max, diario] = RECARGAS_PARAMS
      expect(paramValueText(modo, 'buy')).toBe('Comprar en la app')
      expect(paramValueText(metodos, ['card', 'spei'])).toBe('Tarjeta, SPEI')
      expect(paramValueText(metodos, [])).toBe('None')
      expect(paramValueText(max, 500, 'MXN')).toBe('$500.00')
      expect(paramValueText(diario, 3)).toBe('3')
      expect(paramValueText({ type: 'bool' }, true)).toBe('Yes')
      expect(paramValueText({ type: 'bool' }, false)).toBe('No')
    })

    it('one line under the help', () => {
      expect(paramsLine(RECARGAS_PARAMS, 'MXN')).toBe(
        'Modo: Solo ver; Cómo pagan: SPEI; Máximo: $500.00; Al día: 3',
      )
    })

    it('the row of an available part carries its line and opens its rules', () => {
      const state = STATE()
      state.sections = [section('recargas', { params: RECARGAS_PARAMS })]
      const [row] = sectionGroups(state, {}, 'MXN')[0].rows
      expect(row.editable).toBe(true)
      expect(row.paramsLine).toMatch(/^Modo: Solo ver/)
    })
  })

  describe('the rules sheet', () => {
    it('starts from the stored values; numbers as typed text', () => {
      expect(paramDraft(RECARGAS_PARAMS)).toEqual({
        modo: 'info',
        metodos: ['spei'],
        max_monto: '500',
        max_diario_num: '3',
      })
    })

    it('sends only what changed, typed as the cell stores it', () => {
      const draft = paramDraft(RECARGAS_PARAMS)
      expect(paramChanges(RECARGAS_PARAMS, draft)).toEqual({})
      draft.modo = 'buy'
      draft.metodos = ['card', 'spei']
      draft.max_monto = '750.5'
      expect(paramChanges(RECARGAS_PARAMS, draft)).toEqual({
        modo: 'buy',
        metodos: ['spei', 'card'],
        max_monto: 750.5,
      })
      expect(paramsChange('recargas', { modo: 'buy' })).toEqual({
        params: { recargas: { modo: 'buy' } },
      })
    })

    it('says what is wrong with a number', () => {
      const [, , max, diario] = RECARGAS_PARAMS
      expect(paramProblem(max, '')).toBe('Write a number.')
      expect(paramProblem(max, 'abc')).toBe('Write a number.')
      expect(paramProblem(max, '5', 'MXN')).toBe('At least $10.00.')
      expect(paramProblem(diario, '2.5')).toBe('Whole numbers only.')
      expect(paramProblem(diario, '21')).toBe('At most 20.')
      expect(paramProblem(diario, '20')).toBe('')
      expect(paramProblem(RECARGAS_PARAMS[0], 'x')).toBe('')
    })
  })

  describe('what a tap sends and what its answer says', () => {
    it('the master, a part', () => {
      expect(changeFor(MASTER, true)).toEqual({ enabled: true })
      expect(changeFor('puntos', false)).toEqual({
        sections: { puntos: false },
      })
    })

    it('the server took it', () => {
      const answer = STATE()
      expect(
        tapOutcome(answer, { key: 'puntos', label: 'Puntos' }, true),
      ).toEqual({ ok: true, text: 'Your customers now see Puntos.' })
      expect(
        tapOutcome(
          answer,
          { key: 'reparaciones', label: 'Reparaciones' },
          false,
        ),
      ).toEqual({
        ok: true,
        text: 'Your customers no longer see Reparaciones.',
      })
      expect(tapOutcome(answer, { key: MASTER, label: 'App' }, true)).toEqual({
        ok: true,
        text: 'The app is on for your customers.',
      })
    })

    it('the server kept it off: the reason it gives', () => {
      const answer = STATE()
      expect(
        tapOutcome(answer, { key: 'recargas', label: 'Recargas' }, true),
      ).toEqual({ ok: false, text: 'Necesita las recargas conectadas.' })
      answer.enabled = false
      answer.login = { ok: false, channels: [] }
      expect(tapOutcome(answer, { key: MASTER, label: 'App' }, true).text).toBe(
        'Your customers sign in with a code by email or WhatsApp. Connect one so they can.',
      )
    })
  })

  describe('the legal texts', () => {
    const TEXTS = {
      terms_text: '',
      returns_policy_text: 'Mis devoluciones',
      warranty_policy_text: '',
      privacy_notice: 'Aviso',
      return_window_days: 30,
      builtin: { terms: 'Términos sugeridos', returns: 'Dev', warranty: 'Gar' },
    }

    it('four fields, the suggested text from the cell; privacy has none', () => {
      expect(legalFields(TEXTS)).toEqual([
        {
          key: 'terms_text',
          label: 'Terms and conditions',
          suggested: 'Términos sugeridos',
        },
        { key: 'returns_policy_text', label: 'Returns', suggested: 'Dev' },
        { key: 'warranty_policy_text', label: 'Warranty', suggested: 'Gar' },
        { key: 'privacy_notice', label: 'Privacy notice', suggested: '' },
      ])
    })

    it('dirty only when something changed; sent whole with the days as a number', () => {
      const draft = legalDraft(TEXTS)
      expect(legalDirty(TEXTS, draft)).toBe(false)
      draft.terms_text = 'Términos sugeridos'
      draft.return_window_days = '15'
      expect(legalDirty(TEXTS, draft)).toBe(true)
      expect(legalPayload(draft)).toEqual({
        terms_text: 'Términos sugeridos',
        returns_policy_text: 'Mis devoluciones',
        warranty_policy_text: '',
        privacy_notice: 'Aviso',
        return_window_days: 15,
      })
    })

    it('the days to answer a privacy request: only where the cell offers them, within the law', () => {
      expect(arcoRule(TEXTS)).toBeNull()
      expect('arco_response_days' in legalDraft(TEXTS)).toBe(false)
      expect('arco_response_days' in legalPayload(legalDraft(TEXTS))).toBe(
        false,
      )
      const withDays = {
        ...TEXTS,
        arco_response_days: 20,
        arco_days_default: 20,
        arco_days_max: 20,
      }
      expect(arcoRule(withDays)).toEqual({ default: 20, max: 20 })
      const draft = legalDraft(withDays)
      expect(draft.arco_response_days).toBe('20')
      expect(legalDirty(withDays, draft)).toBe(false)
      draft.arco_response_days = '15'
      expect(legalDirty(withDays, draft)).toBe(true)
      expect(arcoProblem(draft, withDays)).toBe('')
      expect(legalPayload(draft).arco_response_days).toBe(15)
      for (const bad of ['', '0', '21', '7.5', 'x']) {
        draft.arco_response_days = bad
        expect(arcoProblem(draft, withDays)).toBe(
          'Write the days as a whole number from 1 to 20.',
        )
      }
      // a country the table does not name: up to 90
      expect(
        arcoRule({ ...TEXTS, arco_response_days: 30, arco_days_default: 20 }),
      ).toEqual({ default: 20, max: 90 })
    })

    it('the days are a whole number from 0 to 365', () => {
      expect(legalProblem({ return_window_days: '30' })).toBe('')
      expect(legalProblem({ return_window_days: '0' })).toBe('')
      for (const bad of ['', '-1', '366', '7.5', 'x'])
        expect(legalProblem({ return_window_days: bad })).toBe(
          'Write the days as a whole number from 0 to 365.',
        )
    })
  })

  describe('the shop and the doors', () => {
    it('the picker only with several shops, by their labels', () => {
      expect(profileScopes(STATE())).toEqual([])
      const state = STATE()
      state.profiles.push({ name: 'Tienda Norte', label: 'Norte' })
      expect(profileScopes(state)).toEqual([
        { value: 'Tienda Centro', label: 'Centro' },
        { value: 'Tienda Norte', label: 'Norte' },
      ])
      expect(profileLabel(state)).toBe('Centro')
    })

    it('Fidelidad’s door: hidden without a shop, says what is on', () => {
      expect(doorView(null)).toBeNull()
      expect(doorView({ ...STATE(), profile: '' })).toBeNull()
      expect(doorView(STATE())).toEqual({ line: 'On: Puntos, Cupones, Citas' })
      expect(doorView({ ...STATE(), enabled: false })).toEqual({
        line: 'Off. Turn it on in a few taps.',
      })
    })
  })

  describe('owner pages the app covers', () => {
    it('names each address once, and says nothing when none', () => {
      expect(pagesTakenLine(null)).toBe('')
      expect(pagesTakenLine({ pages_taken: [] })).toBe('')
      const one = pagesTakenLine({
        pages_taken: [{ path: '/devoluciones', title: 'Cambios' }],
      })
      expect(one).toContain('/devoluciones')
      const two = pagesTakenLine({
        pages_taken: [
          { path: '/devoluciones' },
          { path: '/garantias' },
          { path: '/devoluciones' },
          { path: 7 },
        ],
      })
      expect(two).toContain('/devoluciones, /garantias')
      expect(two.split('/devoluciones').length).toBe(2)
    })
  })

  describe('whether the online store takes coupons at all', () => {
    it('says it above the Cupones rules, with the way to change it', () => {
      expect(onlineCouponsNote(null)).toBe(null)
      // an older cell does not say: no line
      expect(onlineCouponsNote({ profile: 'Tienda' })).toBe(null)
      const on = onlineCouponsNote({ online_coupons: true })
      expect(on.on).toBe(true)
      expect(on.text).toBe('Your online store takes coupons.')
      // on: «Also at online checkout» is the owner's to change
      expect(on.locks).toEqual([])
      const off = onlineCouponsNote({ online_coupons: false })
      expect(off.on).toBe(false)
      // off: that rule would do nothing, so it is locked and says why
      expect(off.locks).toEqual(['online'])
      expect(off.lockedHelp).toBe(
        'It can be turned on once your online store takes coupons.',
      )
      expect(off.text).toContain('it sells at list prices')
      expect(off.link).toEqual({
        label: 'Change it in Business settings',
        to: ONLINE_COUPONS_ROUTE,
      })
      expect(ONLINE_COUPONS_ROUTE).toBe('/negocio?ajuste=doco.online_coupons')
      expect(seen.every(([, context]) => context === CTX)).toBe(true)
    })
  })
})

// «App de tus clientes» (/negocio/app-clientes): the page over the cell's
// state (doco.docoutils.storefront_customer_app_admin). What the owner sees,
// what a tap sends, a refusal that puts the switch back, the rules and legal
// sheets, the shop picker, read-only mode, and the doors from Fidelidad.
describe('appClientesPage', () => {
  const API = 'doco.docoutils.storefront_customer_app_admin.'

  const section = (key, extra = {}) => ({
    key,
    label:
      {
        puntos: 'Puntos',
        cupones: 'Cupones',
        recargas: 'Recargas',
        reparaciones: 'Reparaciones',
      }[key] || key,
    help: `Ayuda de ${key}`,
    on: false,
    available: true,
    blocked: null,
    params: [],
    ...extra,
  })

  const STATE = (extra = {}) => ({
    profile: 'Tienda Centro',
    profiles: [{ name: 'Tienda Centro', label: 'Centro' }],
    can_change: true,
    login: { channels: ['whatsapp'], ok: true, fix: null },
    enabled: true,
    sections: [
      section('puntos', { on: true }),
      section('cupones', {
        params: [
          { key: 'online', label: 'En línea', type: 'bool', value: false },
        ],
      }),
      section('reparaciones'),
      section('recargas', {
        available: false,
        blocked: {
          text: 'Necesita las recargas conectadas.',
          fix: { label: 'Ver tu tienda', route: '/crm/cuenta?tab=tienda' },
        },
      }),
    ],
    tabs: ['inicio', 'promos', 'mas'],
    store_url: 'https://tienda.example.com',
    kpis: { accounts: 12, active_30d: 5, cards: null },
    ...extra,
  })

  const copy = (value) => JSON.parse(JSON.stringify(value))

  let app

  let host

  let router

  const flush = async (n = 8) => {
    for (let i = 0; i < n; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount(component = AppClientes, query = {}) {
    host = document.createElement('div')
    document.body.appendChild(host)
    router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:all(.*)*', component: { render: () => null } }],
    })
    await router.push({ path: '/negocio/app-clientes', query })
    app = createApp({ render: () => h(component) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(host)
    await flush()
  }

  const $ = (selector) => host.querySelector(selector)

  // A sheet is an async component: its first open compiles its module, which a
  // loaded host stretches past any fixed number of turns. Wait for the element.
  async function waitFor(selector) {
    await vi.waitFor(() => {
      if (!$(selector)) throw new Error(`${selector} never showed`)
    })
    return $(selector)
  }

  const $$ = (selector) => [...host.querySelectorAll(selector)]

  const text = (el) => el?.textContent.replace(/\s+/g, ' ').trim()

  const switchOf = (key) =>
    $(`[data-app-clientes-seccion="${key}"] [role="switch"]`)

  beforeEach(() => {
    forgetState()
    for (const mock of Object.values(mocks)) mock.mockReset()
    globalThis.__ = (value, args) =>
      String(value).replace(/\{(\d+)\}/g, (m, i) => args?.[i] ?? m)
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    app = null
  })

  describe('what the owner sees', () => {
    it('reads the default shop by GET: the master and the preview first, the parts, then «Cómo va»', async () => {
      mocks.request.mockResolvedValueOnce(copy(STATE()))
      await mount()
      expect(mocks.request).toHaveBeenCalledWith({
        url: API + 'state',
        method: 'GET',
        params: undefined,
      })
      expect(text($('h1'))).toBe('Your customers’ app')
      // the owner comes to switch things: the master and the preview lead, the
      // parts follow, and the figures come after them
      const order = [
        '[data-app-clientes-principal]',
        '[data-app-clientes-vista]',
        '[data-app-clientes-grupo]',
        '[data-app-clientes-cifras]',
      ].map((selector) => $(selector))
      for (const [i, el] of order.entries()) {
        expect(el, String(i)).not.toBeNull()
        if (i)
          expect(
            order[i - 1].compareDocumentPosition(el) &
              Node.DOCUMENT_POSITION_FOLLOWING,
          ).toBeTruthy()
      }
      expect(text($('#app-clientes-como-va'))).toBe('How it is going')
      expect(
        $$('[data-cifra]').map((tile) => tile.getAttribute('data-cifra')),
      ).toEqual(['accounts', 'active_30d'])
      const accounts = $('[data-cifra="accounts"]').children
      expect([...accounts].map((el) => text(el))).toEqual([
        '12',
        'Customer accounts',
      ])
      expect($('[data-app-clientes-cifras-vacio]')).toBeNull()
      expect(text($('[data-app-clientes-vista-linea]'))).toBe(
        'They see: Puntos.',
      )
      expect($('[data-app-clientes-ver]').getAttribute('href')).toBe(
        'https://tienda.example.com/cuenta',
      )
      expect($('[data-app-clientes-ver]').getAttribute('target')).toBe('_blank')
      expect(
        $$('[data-app-clientes-grupo]').map((group) => [
          group.getAttribute('data-app-clientes-grupo'),
          [...group.querySelectorAll('[data-app-clientes-seccion]')].map(
            (row) => row.getAttribute('data-app-clientes-seccion'),
          ),
        ]),
      ).toEqual([
        ['lealtad', ['puntos', 'cupones']],
        ['servicio', ['reparaciones', 'recargas']],
      ])
      expect(switchOf('puntos').getAttribute('aria-checked')).toBe('true')
      // Only a part with rules has the pencil.
      expect(
        $$('[data-app-clientes-reglas-abrir]').map((b) =>
          b.getAttribute('data-app-clientes-reglas-abrir'),
        ),
      ).toEqual(['cupones'])
    })

    it('a part the shop cannot offer: disabled, its reason and a link to the /crm page that fixes it', async () => {
      mocks.request.mockResolvedValueOnce(copy(STATE()))
      await mount()
      const row = $('[data-app-clientes-seccion="recargas"]')
      expect(row.getAttribute('data-state')).toBe('blocked')
      expect(switchOf('recargas').disabled).toBe(true)
      expect(text(row.querySelector('[data-app-clientes-bloqueo]'))).toBe(
        'Necesita las recargas conectadas.',
      )
      const fix = row.querySelector('a[data-app-clientes-arreglar]')
      expect(text(fix)).toBe('Ver tu tienda')
      expect(fix.getAttribute('href')).toBe('/cuenta?tab=tienda')
    })

    it('no login channel: the master is off, disabled, with why and the fix', async () => {
      mocks.request.mockResolvedValueOnce(
        copy(
          STATE({
            enabled: false,
            login: {
              channels: [],
              ok: false,
              fix: { label: 'Conectar correo', route: '/crm/negocio' },
            },
          }),
        ),
      )
      await mount()
      const master = $('#app-clientes-enabled')
      expect(master.disabled).toBe(true)
      expect(master.getAttribute('aria-describedby')).toBe(
        'app-clientes-motivo',
      )
      expect(text($('[data-app-clientes-motivo] p'))).toBe(
        'Your customers sign in with a code by email or WhatsApp. Connect one so they can.',
      )
      const fix = $('[data-app-clientes-motivo] a[data-app-clientes-arreglar]')
      expect(text(fix)).toBe('Conectar correo')
      expect(fix.getAttribute('href')).toBe('/negocio')
      // Off: no figures, and the parts can be got ready.
      expect($('[data-app-clientes-cifras]')).toBeNull()
      expect($('[data-app-clientes-preparar]')).not.toBeNull()
    })

    it('every figure still at zero: one short line, no zero tiles', async () => {
      mocks.request.mockResolvedValueOnce(
        copy(STATE({ kpis: { accounts: 0, active_30d: 0, cards: null } })),
      )
      await mount()
      expect(text($('[data-app-clientes-cifras-vacio]'))).toBe(
        'No activity yet: here you will see how many customers use the app.',
      )
      expect($$('[data-cifra]')).toHaveLength(0)
    })

    it('read-only: says so, every switch is disabled', async () => {
      mocks.request.mockResolvedValueOnce(copy(STATE({ can_change: false })))
      await mount()
      expect(text($('[data-app-clientes-solo-ver]'))).toBe(
        'You see what your customers see. Whoever runs the system can change it.',
      )
      expect($$('[role="switch"]').every((one) => one.disabled)).toBe(true)
    })

    it('no online store: says so and sends the owner to turn it on', async () => {
      mocks.request.mockResolvedValueOnce({ profile: null, profiles: [] })
      await mount()
      expect($('[data-app-clientes-sin-tienda]')).not.toBeNull()
      expect(text($('[data-app-clientes-sin-tienda]'))).toContain(
        'Your online store is not ready yet',
      )
    })

    it('a read that fails says why and offers to try again', async () => {
      mocks.request.mockRejectedValueOnce(
        Object.assign(new Error('x'), { messages: ['No tienes permiso.'] }),
      )
      await mount()
      expect(text($('[data-app-clientes-problema] p'))).toBe(
        'No tienes permiso.',
      )
      mocks.request.mockResolvedValueOnce(copy(STATE()))
      $('[data-app-clientes-problema] button').click()
      await flush()
      expect($('[data-app-clientes-grupo]')).not.toBeNull()
    })
  })

  describe('a tap', () => {
    it('shows at once, sends the one change, and the server’s answer replaces the screen', async () => {
      mocks.request.mockResolvedValueOnce(copy(STATE()))
      await mount()
      let answer
      mocks.call.mockImplementationOnce(
        () => new Promise((resolve) => (answer = resolve)),
      )
      switchOf('reparaciones').click()
      await flush(2)
      expect(switchOf('reparaciones').getAttribute('aria-checked')).toBe('true')
      expect(mocks.call).toHaveBeenCalledWith(API + 'save', {
        storefront: 'Tienda Centro',
        changes: { sections: { reparaciones: true } },
      })
      const next = STATE()
      next.sections[2].on = true
      answer(next)
      await flush()
      expect(switchOf('reparaciones').getAttribute('aria-checked')).toBe('true')
      expect(text($('[data-app-clientes-vista-linea]'))).toBe(
        'They see: Puntos, Reparaciones.',
      )
      expect(mocks.success).toHaveBeenCalledWith(
        'Your customers now see Reparaciones.',
      )
    })

    it('a refusal puts it back and says why', async () => {
      mocks.request.mockResolvedValueOnce(copy(STATE()))
      await mount()
      mocks.call.mockRejectedValueOnce(
        Object.assign(new Error('x'), {
          messages: ['Solo quien administra puede cambiarlo.'],
        }),
      )
      switchOf('puntos').click()
      await flush()
      expect(switchOf('puntos').getAttribute('aria-checked')).toBe('true')
      expect(mocks.error).toHaveBeenCalledWith(
        'Solo quien administra puede cambiarlo.',
      )
    })

    it('the master sends enabled', async () => {
      mocks.request.mockResolvedValueOnce(copy(STATE()))
      await mount()
      mocks.call.mockResolvedValueOnce(copy(STATE({ enabled: false })))
      $('#app-clientes-enabled').click()
      await flush()
      expect(mocks.call).toHaveBeenCalledWith(API + 'save', {
        storefront: 'Tienda Centro',
        changes: { enabled: false },
      })
      expect($('#app-clientes-enabled').getAttribute('aria-checked')).toBe(
        'false',
      )
      expect(mocks.success).toHaveBeenCalledWith(
        'The app is off. Your store keeps its usual account.',
      )
    })

    it('two quick taps go one after the other', async () => {
      mocks.request.mockResolvedValueOnce(copy(STATE()))
      await mount()
      const order = []
      mocks.call.mockImplementation(async (method, args) => {
        order.push(args.changes.sections)
        const next = STATE()
        for (const one of next.sections)
          if (one.key in args.changes.sections)
            one.on = args.changes.sections[one.key]
        return next
      })
      switchOf('reparaciones').click()
      switchOf('cupones').click()
      await flush()
      expect(order).toEqual([{ reparaciones: true }, { cupones: true }])
    })
  })

  describe('the rules of a part', () => {
    it('the pencil opens them; «Guardar cambios» sends only what changed', async () => {
      mocks.request.mockResolvedValueOnce(copy(STATE()))
      await mount()
      $('[data-app-clientes-reglas-abrir="cupones"]').click()
      const sheet = await waitFor('[role="dialog"]')
      expect(sheet.getAttribute('aria-label')).toBe('Cupones')
      const save = sheet.querySelector('[data-app-clientes-reglas-guardar]')
      expect(save.disabled).toBe(true)
      sheet.querySelector('[data-param="online"] [role="switch"]').click()
      await flush(2)
      expect(save.disabled).toBe(false)
      const next = STATE()
      next.sections[1].params[0].value = true
      mocks.call.mockResolvedValueOnce(next)
      sheet.querySelector('form').requestSubmit()
      await flush()
      expect(mocks.call).toHaveBeenCalledWith(API + 'save', {
        storefront: 'Tienda Centro',
        changes: { params: { cupones: { online: true } } },
      })
      expect(mocks.call).toHaveBeenCalledTimes(1)
      expect($('[role="dialog"]')).toBeNull()
      expect(mocks.success).toHaveBeenCalledWith('Changes saved')
      expect(
        text(
          $(
            '[data-app-clientes-seccion="cupones"] [data-app-clientes-reglas-linea]',
          ),
        ),
      ).toBe('En línea: Yes')
    })
  })

  describe('the Cupones rules say whether the online store takes coupons', () => {
    it('a shop that sells online at list prices: the line and its way to change it', async () => {
      mocks.request.mockResolvedValueOnce(
        copy(STATE({ online_coupons: false })),
      )
      await mount()
      $('[data-app-clientes-reglas-abrir="cupones"]').click()
      const sheet = await waitFor('[role="dialog"]')
      const note = sheet.querySelector('[data-app-clientes-nota]')
      expect(note.getAttribute('data-app-clientes-nota')).toBe('no')
      expect(text(note.querySelector('p'))).toBe(
        'Your online store takes no coupons: it sells at list prices. Coupons work only at the register.',
      )
      const link = note.querySelector('[data-app-clientes-nota-cambiar]')
      expect(text(link)).toBe('Change it in Business settings')
      expect(link.getAttribute('href')).toBe(
        '/negocio?ajuste=doco.online_coupons',
      )
      // «Also at online checkout» would do nothing: locked, with why
      const online = sheet.querySelector('[data-param="online"]')
      expect(online.querySelector('[role="switch"]').disabled).toBe(true)
      expect(
        text(online.querySelector('[data-app-clientes-reglas-bloqueada]')),
      ).toBe('It can be turned on once your online store takes coupons.')
    })

    it('a shop that takes them says so; an older cell says nothing', async () => {
      mocks.request.mockResolvedValueOnce(copy(STATE({ online_coupons: true })))
      await mount()
      $('[data-app-clientes-reglas-abrir="cupones"]').click()
      const sheet = await waitFor('[role="dialog"]')
      expect(
        sheet
          .querySelector('[data-app-clientes-nota]')
          .getAttribute('data-app-clientes-nota'),
      ).toBe('si')
      // the owner changes «Also at online checkout» as before
      const online = sheet.querySelector('[data-param="online"]')
      expect(online.querySelector('[role="switch"]').disabled).toBe(false)
      expect(online.querySelector('[data-app-clientes-reglas-bloqueada]')).toBe(
        null,
      )
      app.unmount()
      host.remove()
      forgetState()
      mocks.request.mockResolvedValueOnce(copy(STATE()))
      await mount()
      $('[data-app-clientes-reglas-abrir="cupones"]').click()
      await waitFor('[role="dialog"]')
      expect($('[data-app-clientes-nota]')).toBeNull()
    })
  })

  describe('the legal texts', () => {
    it('read on open, the suggested text in grey and one tap to use it, saved whole', async () => {
      mocks.request.mockResolvedValueOnce(copy(STATE()))
      await mount()
      mocks.request.mockResolvedValueOnce({
        terms_text: '',
        returns_policy_text: 'Mis devoluciones',
        warranty_policy_text: '',
        privacy_notice: 'Aviso',
        return_window_days: 30,
        builtin: {
          terms: 'Términos sugeridos',
          returns: 'Dev',
          warranty: 'Gar',
        },
      })
      $('[data-app-clientes-legales-abrir]').click()
      await waitFor('form[data-app-clientes-legales]')
      expect(mocks.request).toHaveBeenLastCalledWith({
        url: API + 'legal_texts',
        method: 'GET',
        params: { storefront: 'Tienda Centro' },
      })
      const terms = $('#app-clientes-terms_text')
      expect(terms.getAttribute('placeholder')).toBe('Términos sugeridos')
      expect(
        $('#app-clientes-privacy_notice').getAttribute('placeholder'),
      ).toBe(null)
      $('[data-legal-sugerido="terms_text"]').click()
      await flush(2)
      expect(terms.value).toBe('Términos sugeridos')
      mocks.call.mockResolvedValueOnce({})
      $('form[data-app-clientes-legales]').requestSubmit()
      await flush()
      expect(mocks.call).toHaveBeenCalledWith(API + 'save_legal_texts', {
        storefront: 'Tienda Centro',
        texts: {
          terms_text: 'Términos sugeridos',
          returns_policy_text: 'Mis devoluciones',
          warranty_policy_text: '',
          privacy_notice: 'Aviso',
          return_window_days: 30,
        },
      })
      expect(mocks.success).toHaveBeenCalledWith('Texts saved')
    })
  })

  describe('the days to answer a privacy request', () => {
    it('shown where the cell offers them; the legal figure in one tap; saved with the texts', async () => {
      mocks.request.mockResolvedValueOnce(copy(STATE()))
      await mount()
      expect($('[data-puerta-solicitudes]')).not.toBeNull()
      mocks.request.mockResolvedValueOnce({
        terms_text: '',
        returns_policy_text: '',
        warranty_policy_text: '',
        privacy_notice: '',
        return_window_days: 30,
        arco_response_days: 15,
        arco_days_default: 20,
        arco_days_max: 20,
        builtin: { terms: 'T', returns: 'D', warranty: 'G' },
      })
      $('[data-app-clientes-legales-abrir]').click()
      await waitFor('form[data-app-clientes-legales]')
      const days = $('#app-clientes-arco')
      expect(days.value).toBe('15')
      days.value = '25'
      days.dispatchEvent(new Event('input'))
      await flush(2)
      expect(text($('#app-clientes-arco-problema'))).toBe(
        'Write the days as a whole number from 1 to 20.',
      )
      expect($('[data-app-clientes-legales-guardar]').disabled).toBe(true)
      $('[data-legal-arco-ley]').click()
      await flush(2)
      expect(days.value).toBe('20')
      expect($('#app-clientes-arco-problema')).toBeNull()
      mocks.call.mockResolvedValueOnce({})
      $('form[data-app-clientes-legales]').requestSubmit()
      await flush()
      expect(mocks.call).toHaveBeenCalledWith(API + 'save_legal_texts', {
        storefront: 'Tienda Centro',
        texts: {
          terms_text: '',
          returns_policy_text: '',
          warranty_policy_text: '',
          privacy_notice: '',
          return_window_days: 30,
          arco_response_days: 20,
        },
      })
    })
  })

  describe('several shops', () => {
    it('the title picks the shop, kept in the URL; the next read names it', async () => {
      const state = STATE({
        profiles: [
          { name: 'Tienda Centro', label: 'Centro' },
          { name: 'Tienda Norte', label: 'Norte' },
        ],
      })
      mocks.request.mockResolvedValueOnce(copy(state))
      await mount()
      mocks.request.mockResolvedValueOnce(
        copy({ ...state, profile: 'Tienda Norte' }),
      )
      $('[data-scope="Tienda Norte"]').click()
      await flush()
      expect(router.currentRoute.value.query.tienda).toBe('Tienda Norte')
      expect(mocks.request).toHaveBeenLastCalledWith({
        url: API + 'state',
        method: 'GET',
        params: { storefront: 'Tienda Norte' },
      })
      expect(
        $('[data-scope="Tienda Norte"]').getAttribute('aria-pressed'),
      ).toBe('true')
    })
  })

  describe('the door from Fidelidad', () => {
    it('shows what is on and opens the page', async () => {
      mocks.request.mockResolvedValueOnce(copy(STATE()))
      await mount(AppClientesDoor)
      const door = $('[data-testid="app-clientes-puerta"]')
      expect(text(door.querySelector('[data-ui-list-row-title]'))).toBe(
        'What your customers see in their app',
      )
      expect(text(door)).toContain('On: Puntos')
      expect(door.getAttribute('href')).toBe('/negocio/app-clientes')
    })

    it('no online store, or no right to read it: no door', async () => {
      mocks.request.mockRejectedValueOnce(new Error('403'))
      await mount(AppClientesDoor)
      expect($('[data-testid="app-clientes-puerta"]')).toBeNull()
    })
  })
})
