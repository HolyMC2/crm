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
  forgetPeople,
  openAccessAfterLeaving,
  rememberPerson,
} from '@/composables/useEquipo'

// Equipo › persona, the page: the name at the tap, the week, the figures with
// their doors, who left, and a position changed in place.
const state = vi.hoisted(() => ({
  replies: {},
  calls: [],
  route: null,
  router: null,
}))

vi.mock('vue-router', async (importOriginal) => {
  const { reactive } = await import('vue')
  state.route = reactive({ params: {}, query: {}, fullPath: '/equipo/persona' })
  state.router = {
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    beforeEach: vi.fn(() => () => {}),
    currentRoute: { value: { fullPath: '/' } },
  }
  const { h } = await import('vue')
  return {
    ...(await importOriginal()),
    useRoute: () => state.route,
    useRouter: () => state.router,
    RouterLink: {
      props: ['to'],
      setup:
        (props, { slots }) =>
        () =>
          h('a', { 'data-to': JSON.stringify(props.to) }, slots.default?.()),
    },
  }
})
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(true), isWide: ref(false) }
})
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    Avatar: { render: () => h('span') },
    Dialog: { render: () => null },
    call: vi.fn(),
    toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
  }
})
vi.mock('@/composables/useEquipo', async (importOriginal) => {
  const { ref } = await import('vue')
  return {
    ...(await importOriginal()),
    equipoBoot: ref({ capabilities: { hr: true } }),
    loadEquipoBoot: async () => {},
    equipoApi: async (method, args) => {
      state.calls.push([method.split('.').at(-1), args])
      const reply = state.replies[method.split('.').at(-1)]
      if (reply instanceof Error) throw reply
      return typeof reply === 'function' ? reply(args) : reply ?? null
    },
  }
})
const stub = { default: { render: () => null } }
vi.mock('@/components/documentos/compras/RecordKit.vue', () => stub)
vi.mock('@/components/pendientes/RecordPendientes.vue', () => stub)

const PERSON = {
  user: 'ana@example.test',
  enabled: true,
  full_name: 'Ana Ríos',
  designation: 'Vendedora',
  company: 'Tienda',
  employment: 'Active',
  puesto: 'Cajero',
  hr: true,
  week: [],
  requests: [],
  vacation: { year: 1, balance: { days: 8, to_date: '2027-03-10' } },
  actions: ['change_puesto'],
}
const WEEK = {
  employee: 'HR-EMP-1',
  period: {
    kind: 'week',
    start: '2026-12-21',
    end: '2026-12-27',
    previous: '2026-12-14',
    next: '2026-12-28',
  },
  today: '2026-12-22',
  minute: 840,
  days: [
    {
      date: '2026-12-22',
      status: 'trabaja',
      plan: [540, 1080],
      work: [[545, null]],
      hours: 0,
      late: 0,
      missing: false,
    },
  ],
  now: { status: 'dentro', since: 545, until: 1080 },
  hours: { clocks: true, worked: 9, planned: 48, late: 2 },
  pay: {
    period: { kind: 'week', start: '2026-12-21', end: '2026-12-27' },
    currency: 'MXN',
    le_toca: 2000,
    le_falta: 1500,
    pagado: 500,
    bonus: 0,
  },
}

describe('Equipo › persona', () => {
  let app
  let host

  async function settle() {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r))
    await nextTick()
  }
  async function mount({ wait = true } = {}) {
    const page = (await import('@/pages/EquipoPersona.vue')).default
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(page, { employee: 'HR-EMP-1' }) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(host)
    if (wait) await settle()
    return host
  }
  const byTestId = (id) => document.querySelector(`[data-testid="${id}"]`)
  const figure = (key) => host.querySelector(`[data-cifra="${key}"]`)
  const words = (el) => el?.textContent.replace(/\s+/g, ' ').trim()

  beforeAll(() => import('vue-router'))
  beforeEach(() => {
    forgetPeople()
    state.calls = []
    state.route.query = {}
    state.router.push.mockClear()
    state.replies = {
      get_person: structuredClone(PERSON),
      get_week: structuredClone(WEEK),
    }
  })
  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  it('names them from the row that was tapped, before any answer', async () => {
    state.replies.get_person = () => new Promise(() => {})
    rememberPerson('HR-EMP-1', { full_name: 'Ana Ríos', puesto: 'Cajero' })
    await mount({ wait: false })
    await nextTick()
    expect(words(host.querySelector('[data-appbar-title]'))).toBe('Ana Ríos')
  })

  it('leads with the week and gives each figure its door', async () => {
    await mount()
    expect(words(byTestId('semana-ahora'))).toContain('In since')
    expect(words(figure('pago'))).toMatch(/Left to pay.*1,500.*500.*given/)
    expect(JSON.parse(figure('pago').dataset.to)).toMatchObject({
      name: 'EquipoPrenomina',
      query: { desde: '2026-12-21' },
    })
    expect(words(figure('horas'))).toContain('2 late days')
    expect(words(figure('vacaciones'))).toContain('8')
  })

  it('never says «0 h» of someone who does not use the clock', async () => {
    state.replies.get_week.hours = {
      clocks: false,
      worked: 0,
      planned: 48,
      late: 0,
    }
    await mount()
    expect(words(figure('horas'))).toBe('Scheduled hours48 h')
  })

  it('without pay in the answer there is no pay figure', async () => {
    state.replies.get_week.pay = null
    await mount()
    expect(figure('pago')).toBeNull()
  })

  it('an older server or a refused week leaves the rest of the page', async () => {
    state.replies.get_week = new Error('no such method')
    await mount()
    expect(byTestId('equipo-semana')).toBeNull()
    expect(byTestId('equipo-ajustes')).not.toBeNull()
  })

  it('says how long someone who left was here, and that they can still sign in', async () => {
    Object.assign(state.replies.get_person, {
      employment: 'Left',
      joined: '2025-08-03',
      relieved: '2026-12-12',
    })
    await mount()
    expect(words(byTestId('equipo-estancia'))).toMatch(
      /^Worked here from .*2025/,
    )
    expect(words(byTestId('equipo-status'))).toBe('Left, and can still sign in')
    expect(byTestId('equipo-semana')).toBeNull()
    expect(openAccessAfterLeaving({ employment: 'Left', user: 'a' })).toBe(
      false,
    )
  })

  it('goes back to the list it came from, in Equipo or in Documentos', async () => {
    const list = '/documentos/tipo/Employee?chip=left'
    state.route.query = { list }
    await mount()
    host.querySelector('[aria-label="Back to Equipo"]').click()
    expect(state.router.push).toHaveBeenLastCalledWith(list)
    state.route.query = { list: 'https://otro.example' }
    await nextTick()
    host.querySelector('[aria-label="Back to Equipo"]').click()
    expect(state.router.push).toHaveBeenLastCalledWith('/equipo')
  })

  it('the owner sees who signs in with fingerprint and opens their devices', async () => {
    await mount()
    expect(byTestId('equipo-huella')).toBeNull()
    app.unmount()
    host.remove()
    state.replies.get_person.huella = {
      devices: [{ id: 'r1', device: 'Chrome en Android', added: '2026-12-01' }],
    }
    await mount()
    expect(words(byTestId('equipo-huella'))).toContain('1 device')
    byTestId('equipo-huella-ver').click()
    await vi.waitFor(() =>
      expect(words(byTestId('huella-lista'))).toContain('Chrome en Android'),
    )
  })

  it('changes the position in place, with what changes read first', async () => {
    state.replies.list_team = {
      authority: 'encargado',
      puestos: [
        { puesto: 'Cajero' },
        { puesto: 'Técnico' },
        { puesto: 'Dueño' },
      ],
    }
    state.replies.preview_change = {
      token: 'tok',
      before: { landing: 'Hoy' },
      after: { landing: 'Taller' },
      gains: ['Reparar equipos'],
      losses: ['Cobrar', 'rol «Employee Self Service»'],
      keeps: [],
      warnings: [],
    }
    state.replies.set_puesto = { user: PERSON.user }
    await mount()
    byTestId('equipo-puesto-cambiar').click()
    // the sheet is its own chunk
    await vi.waitFor(() => expect(byTestId('puesto-Técnico')).not.toBeNull())
    // an encargado never names an owner
    expect(byTestId('puesto-Dueño')).toBeNull()
    expect(byTestId('puesto-guardar').disabled).toBe(true)
    byTestId('puesto-Técnico').click()
    await settle()
    expect(words(byTestId('puesto-cambios'))).toMatch(
      /Reparar equipos.*Cobrar, 1 more permission.*Taller/,
    )
    byTestId('puesto-guardar').click()
    await settle()
    expect(state.calls).toContainEqual([
      'set_puesto',
      { user: PERSON.user, puesto: 'Técnico', token: 'tok' },
    ])
    expect(state.calls.filter(([m]) => m === 'get_person')).toHaveLength(2)
  })
})
