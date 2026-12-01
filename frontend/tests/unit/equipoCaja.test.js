// «Supervisa la caja» on a person in Equipo: the owner's switch that gives the
// register's supervisor role on top of the person's puesto, with its one-line
// explanation. It moves on the tap and the server follows, its answer said beside it; a
// refusal puts it back and says why. A role the person's profile gives is on and locked
// with its sentence; nobody but the owner sees it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({
  person: null,
  calls: [],
  answer: null,
}))

vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  const route = reactive({ name: '', params: {}, query: {}, fullPath: '/' })
  const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn() }
  return { useRoute: () => route, useRouter: () => router }
})
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(true) }
})
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  const labelled = (tag) => ({
    props: ['label', 'theme', 'variant', 'loading', 'disabled', 'iconLeft'],
    setup: (props) => () => h(tag, props.label),
  })
  return {
    Avatar: { render: () => h('span') },
    Badge: labelled('span'),
    Button: labelled('button'),
    Dialog: { render: () => null },
    FormControl: { render: () => null },
    call: vi.fn(),
    toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
  }
})
vi.mock('@/composables/useEquipo', async (importOriginal) => {
  const { ref } = await import('vue')
  return {
    ...(await importOriginal()),
    equipoBoot: ref({ capabilities: {} }),
    loadEquipoBoot: async () => {},
    equipoApi: async (method, args) => {
      state.calls.push([method, args])
      if (method.endsWith('set_register_supervisor')) {
        if (state.answer instanceof Error) throw state.answer
        return state.answer
      }
      return state.person
    },
  }
})
vi.mock('@/composables/whatsapp', async () => {
  const { ref } = await import('vue')
  return { whatsappMode: ref('off') }
})
vi.mock('@/composables/useHoy', () => ({ hoyLive: () => ({}) }))
vi.mock('@/vendor/muelle-shell/live-sync/vue', () => ({
  useLiveWatch: () => {},
}))
vi.mock('@/composables/shellKeyboard', () => ({
  appleKeys: false,
  registerPageShortcuts: () => {},
  registerPageKeys: () => () => {},
  keyOwner: () => null,
}))
const stub = { default: { render: () => null } }
vi.mock('@/components/compras/ComprasPicker.vue', () => stub)
vi.mock('@/components/pendientes/RecordPendientes.vue', () => stub)

let app
let host
async function mount() {
  const page = (await import('@/pages/EquipoPersona.vue')).default
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(page, { employee: 'HR-EMP-00007' }) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
  await settle()
  return host
}
async function settle() {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r))
  await nextTick()
}
const toggle = (root) =>
  root.querySelector('[data-testid="equipo-caja"] [role="switch"]')
const said = (root) =>
  root.querySelector(
    '[data-testid="equipo-caja"] [data-testid="equipo-caja-dicho"]',
  )

beforeEach(() => {
  state.calls = []
  state.answer = null
  state.person = {
    user: 'jessica@example.test',
    full_name: 'Jessica Cajera',
    hr: false,
    hr_reason: 'Sin módulo de personal.',
    billing: null,
    dinero: null,
    fotos: null,
    caja: { on: false, can_change: true, reason: null },
  }
})
afterEach(() => {
  app?.unmount()
  host?.remove()
})

describe('Supervisa la caja', () => {
  it('says what a supervisor does and gives it at the tap', async () => {
    state.answer = {
      message: 'Jessica Cajera supervises the register now.',
      caja: { on: true, can_change: true, reason: null },
    }
    const root = await mount()
    const section = root.querySelector('[data-testid="equipo-caja"]')
    expect(section.textContent).toContain('Supervises the register')
    expect(section.textContent).toContain(
      "Sees every cashier's sales, continues their tickets, closes their shift and authorizes what the register asks a supervisor for.",
    )
    expect(toggle(root).getAttribute('aria-checked')).toBe('false')
    toggle(root).click()
    await nextTick()
    expect(toggle(root).getAttribute('aria-checked')).toBe('true')
    await settle()
    expect(state.calls.at(-1)).toEqual([
      'doco.erp_experience.equipo.set_register_supervisor',
      { user: 'jessica@example.test', allow: 1 },
    ])
    expect(said(root).textContent).toContain(
      'Jessica Cajera supervises the register now.',
    )
    expect(said(root).getAttribute('aria-live')).toBe('polite')
  })

  it('a refusal puts the switch back and says why', async () => {
    state.answer = Object.assign(
      new Error('Only the owner decides who supervises the register.'),
      { messages: ['Only the owner decides who supervises the register.'] },
    )
    const root = await mount()
    toggle(root).click()
    await settle()
    expect(toggle(root).getAttribute('aria-checked')).toBe('false')
    expect(said(root).getAttribute('role')).toBe('alert')
    expect(said(root).textContent).toContain(
      'Only the owner decides who supervises the register.',
    )
  })

  it('a role the profile gives is on and locked, with the reason', async () => {
    state.person.caja = {
      on: true,
      can_change: false,
      reason:
        'Their role profile «Equipo · Encargado» includes it; change it in that profile.',
    }
    const root = await mount()
    const button = toggle(root)
    expect(button.disabled).toBe(true)
    expect(
      root.querySelector('[data-testid="equipo-caja"]').textContent,
    ).toContain('Equipo · Encargado')
    button.click()
    await settle()
    expect(
      state.calls.some(([m]) => m.endsWith('set_register_supervisor')),
    ).toBe(false)
  })

  it('without the owner’s switch the section is not there', async () => {
    state.person.caja = null
    const root = await mount()
    expect(root.querySelector('[data-testid="equipo-caja"]')).toBeNull()
  })
})
