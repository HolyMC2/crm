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
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parsePo } from './helpers/spanishCopy.js'
import {
  forgetPeople,
  pagarMonto,
  PAGO_FIELDS,
  SET_SUELDO,
  shopChanged,
  shopGrants,
  shopLevelChoices,
  shopLevelFor,
  shopLevelLabel,
  shopPreselect,
  shopRegions,
  sinSueldo,
  SUELDO_SIN_ANOTAR,
  sueldoAjustesDe,
  sueldoDraft,
  sueldoLine,
  sueldoNota,
  sueldoOf,
  sueldoOrigenes,
  sueldoPlan,
  sueldoShown,
} from '@/composables/useEquipo'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({
  person: null,
  calls: [],
  answer: null,
}))

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      equipoCaja: async () => {
        const { reactive } = await import('vue')
        const route = reactive({
          name: '',
          params: {},
          query: {},
          fullPath: '/',
        })
        const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn() }
        return { useRoute: () => route, useRouter: () => router }
      },
      equipoDinero: async () => {
        const { reactive } = await import('vue')
        const route = reactive({
          name: '',
          params: {},
          query: {},
          fullPath: '/',
        })
        const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn() }
        return { useRoute: () => route, useRouter: () => router }
      },
      equipoFacturacion: async () => {
        const { reactive } = await import('vue')
        const route = reactive({
          name: '',
          params: {},
          query: {},
          fullPath: '/',
        })
        const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn() }
        return { useRoute: () => route, useRouter: () => router }
      },
      equipoFotos: async () => {
        const { reactive } = await import('vue')
        const route = reactive({
          name: '',
          params: {},
          query: {},
          fullPath: '/',
        })
        const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn() }
        return { useRoute: () => route, useRouter: () => router }
      },
      equipoLimites: async () => {
        const { reactive } = await import('vue')
        const route = reactive({
          name: '',
          params: {},
          query: {},
          fullPath: '/',
        })
        const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn() }
        return { useRoute: () => route, useRouter: () => router }
      },
      equipoSueldo: async () => {
        const { reactive } = await import('vue')
        const route = reactive({
          name: '',
          params: {},
          query: {},
          fullPath: '/',
        })
        const router = {
          push: vi.fn(),
          replace: vi.fn(),
          back: vi.fn(),
          // BottomSheet's history hook (sheetHistory.js) registers a guard.
          beforeEach: vi.fn(() => () => {}),
          currentRoute: { value: { fullPath: '/' } },
        }
        return { useRoute: () => route, useRouter: () => router }
      },
      equipoTienda: async () => {
        const { reactive } = await import('vue')
        const route = reactive({
          name: '',
          params: {},
          query: {},
          fullPath: '/',
        })
        const router = {
          push: vi.fn(),
          replace: vi.fn(),
          back: vi.fn(),
          // BottomSheet's history hook (sheetHistory.js) registers a guard.
          beforeEach: vi.fn(() => () => {}),
          currentRoute: { value: { fullPath: '/' } },
        }
        return { useRoute: () => route, useRouter: () => router }
      },
    },
    importOriginal,
  ),
)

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

vi.mock('@/composables/useEquipo', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      equipoCaja: async (importOriginal) => {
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
      },
      equipoDinero: async (importOriginal) => {
        const { ref } = await import('vue')
        return {
          ...(await importOriginal()),
          equipoBoot: ref({ capabilities: {} }),
          loadEquipoBoot: async () => {},
          equipoApi: async (method, args) => {
            state.calls.push([method, args])
            if (method.endsWith('set_money_access')) {
              if (state.answer instanceof Error) throw state.answer
              return state.answer
            }
            return state.person
          },
        }
      },
      equipoFacturacion: async (importOriginal) => {
        const { ref } = await import('vue')
        return {
          ...(await importOriginal()),
          equipoBoot: ref({ capabilities: {} }),
          loadEquipoBoot: async () => {},
          equipoApi: async (method, args) => {
            state.calls.push([method, args])
            if (method.endsWith('set_billing_access')) {
              if (state.answer instanceof Error) throw state.answer
              return state.answer
            }
            return state.person
          },
        }
      },
      equipoFotos: async (importOriginal) => {
        const { ref } = await import('vue')
        return {
          ...(await importOriginal()),
          equipoBoot: ref({ capabilities: {} }),
          loadEquipoBoot: async () => {},
          equipoApi: async (method, args) => {
            state.calls.push([method, args])
            if (method.endsWith('set_photo_access')) {
              if (state.answer instanceof Error) throw state.answer
              return state.answer
            }
            return state.person
          },
        }
      },
      equipoLimites: async (importOriginal) => {
        const { ref } = await import('vue')
        return {
          ...(await importOriginal()),
          equipoBoot: ref({ capabilities: {} }),
          loadEquipoBoot: async () => {},
          equipoApi: async (method, args) => {
            state.calls.push([method, args])
            if (method.endsWith('set_limit')) {
              if (state.answer instanceof Error) throw state.answer
              return state.answer
            }
            return state.person
          },
        }
      },
      equipoSueldo: async (importOriginal) => {
        const { ref } = await import('vue')
        return {
          ...(await importOriginal()),
          equipoBoot: ref({ capabilities: {} }),
          loadEquipoBoot: async () => {},
          equipoApi: async (method, args) => {
            state2.calls.push([method, args])
            const reply = (value) => {
              if (value instanceof Error) throw value
              return value
            }
            if (method.endsWith('equipo.get_person')) return state2.person
            if (method.endsWith('ajustes_get')) return reply(state2.ajustes)
            if (method === 'frappe.client.get_list') return reply(state2.rows)
            if (method.endsWith('set_sueldo')) return reply(state2.answer)
            return null
          },
        }
      },
      equipoTienda: async (importOriginal) => {
        const { ref } = await import('vue')
        return {
          ...(await importOriginal()),
          equipoBoot: ref({ capabilities: {} }),
          loadEquipoBoot: async () => {},
          equipoApi: async (method, args) => {
            state.calls.push([method, args])
            if (method.endsWith('set_shop_access')) {
              if (state.answer instanceof Error) throw state.answer
              return state.answer
            }
            return state.person
          },
        }
      },
    },
    importOriginal,
  ),
)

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

const state2 = vi.hoisted(() => ({
  person: null,
  ajustes: null,
  rows: null,
  answer: null,
  calls: [],
}))

// «Supervisa la caja» on a person in Equipo: the owner's switch that gives the
// register's supervisor role on top of the person's puesto, as one row
// of what the shop decided for them. It moves on the tap and the server follows, its answer said beside it; a
// refusal puts it back and says why. A role the person's profile gives is on and locked
// with its sentence; nobody but the owner sees it.
// What the tab remembers of a person never crosses from one test to the next.
beforeEach(() => forgetPeople())

describe('equipoCaja', () => {
  beforeAll(() => useStubs('equipoCaja'))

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
})

// «Ve el dinero del negocio» on a person in Equipo: the owner's switch that keeps
// Bancos, Resultados, today's sales and costs from that person, as one row
// of what the shop decided for them. It moves on the tap and the server follows, its answer said beside
// it; a refusal puts it back and says why. A switch the owner cannot use is on with
// its sentence beside it; nobody else sees it.
describe('equipoDinero', () => {
  beforeAll(() => useStubs('equipoDinero'))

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
    root.querySelector('[data-testid="equipo-dinero"] [role="switch"]')

  const said = (root) =>
    root.querySelector(
      '[data-testid="equipo-dinero"] [data-testid="equipo-dinero-dicho"]',
    )

  beforeEach(() => {
    state.calls = []
    state.answer = null
    state.person = {
      user: 'jenni@example.test',
      full_name: 'Jenni Encargada',
      hr: false,
      hr_reason: 'Sin módulo de personal.',
      billing: null,
      dinero: { on: true, can_change: true, reason: null },
    }
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  describe('Ve el dinero del negocio', () => {
    it('says what it covers and hides the money on the tap', async () => {
      state.answer = {
        message:
          'Jenni Encargada no longer sees Bancos, Resultados, today’s sales or costs.',
        dinero: { on: false, can_change: true, reason: null },
      }
      const root = await mount()
      const section = root.querySelector('[data-testid="equipo-dinero"]')
      expect(section.textContent).toContain('Sees the money of the business')
      expect(toggle(root).getAttribute('aria-checked')).toBe('true')
      toggle(root).click()
      await nextTick()
      expect(toggle(root).getAttribute('aria-checked')).toBe('false')
      await settle()
      expect(state.calls.at(-1)).toEqual([
        'doco.erp_experience.equipo.set_money_access',
        { user: 'jenni@example.test', allow: 0 },
      ])
      expect(said(root).textContent).toContain(
        'Jenni Encargada no longer sees Bancos, Resultados, today’s sales or costs.',
      )
      expect(said(root).getAttribute('aria-live')).toBe('polite')
    })

    it('a refusal puts the switch back and says why', async () => {
      state.answer = Object.assign(
        new Error('Only the owner decides who sees the business’s money.'),
        {
          messages: ['Only the owner decides who sees the business’s money.'],
        },
      )
      const root = await mount()
      toggle(root).click()
      await settle()
      expect(state.calls.at(-1)[1]).toEqual({
        user: 'jenni@example.test',
        allow: 0,
      })
      expect(toggle(root).getAttribute('aria-checked')).toBe('true')
      expect(said(root).getAttribute('role')).toBe('alert')
      expect(said(root).textContent).toContain(
        'Only the owner decides who sees the business’s money.',
      )
    })

    it('a switch the owner cannot use stays on with its reason beside it', async () => {
      state.person.dinero = {
        on: true,
        can_change: false,
        reason: 'Jenni Encargada runs the system and always sees the money.',
      }
      const root = await mount()
      const button = toggle(root)
      expect(button.disabled).toBe(true)
      const reason = document.getElementById(
        button.getAttribute('aria-describedby'),
      )
      expect(reason.textContent.trim()).toBe(
        'Jenni Encargada runs the system and always sees the money.',
      )
      button.click()
      await settle()
      expect(state.calls.some(([m]) => m.endsWith('set_money_access'))).toBe(
        false,
      )
    })

    it('without the owner’s switch the section is not there', async () => {
      state.person.dinero = null
      const root = await mount()
      expect(root.querySelector('[data-testid="equipo-dinero"]')).toBeNull()
    })
  })
})

// «Puede ver facturación» on a person in Equipo: the owner's one switch for the
// «Mi Plan» role, with its one-line explanation. It moves on the tap and the
// server follows, its answer said beside it; a refusal puts it back and says why. A switch the owner
// cannot use is off with its sentence beside it; nobody else sees it.
describe('equipoFacturacion', () => {
  beforeAll(() => useStubs('equipoFacturacion'))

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
    root.querySelector('[data-testid="equipo-facturacion"] [role="switch"]')

  const said = (root) =>
    root.querySelector(
      '[data-testid="equipo-facturacion"] [data-testid="equipo-facturacion-dicho"]',
    )

  beforeEach(() => {
    state.calls = []
    state.answer = null
    state.person = {
      user: 'lupita@example.test',
      full_name: 'Lupita Técnica',
      hr: false,
      hr_reason: 'Sin módulo de personal.',
      billing: { on: false, can_change: true, reason: null },
    }
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  describe('Puede ver facturación', () => {
    it('says what it gives and switches the role on the tap', async () => {
      state.answer = {
        message:
          'Lupita Técnica now sees the plan and the invoices, and can pay.',
        billing: { on: true, can_change: true, reason: null },
      }
      const root = await mount()
      const section = root.querySelector('[data-testid="equipo-facturacion"]')
      expect(section.textContent).toContain('Can see billing')
      expect(toggle(root).getAttribute('aria-checked')).toBe('false')
      toggle(root).click()
      await nextTick()
      expect(toggle(root).getAttribute('aria-checked')).toBe('true')
      await settle()
      expect(state.calls.at(-1)).toEqual([
        'doco.erp_experience.equipo.set_billing_access',
        { user: 'lupita@example.test', allow: 1 },
      ])
      // Said beside the switch: on the phone the page's notice is a screen away.
      expect(said(root).textContent).toContain(
        'Lupita Técnica now sees the plan and the invoices, and can pay.',
      )
      expect(said(root).getAttribute('aria-live')).toBe('polite')
    })

    it('a refusal puts the switch back and says why', async () => {
      state.person.billing.on = true
      state.answer = Object.assign(
        new Error(
          'Someone must keep seeing billing: give it to another person first.',
        ),
        {
          messages: [
            'Someone must keep seeing billing: give it to another person first.',
          ],
        },
      )
      const root = await mount()
      toggle(root).click()
      await settle()
      expect(state.calls.at(-1)[1]).toEqual({
        user: 'lupita@example.test',
        allow: 0,
      })
      expect(toggle(root).getAttribute('aria-checked')).toBe('true')
      expect(said(root).getAttribute('role')).toBe('alert')
      expect(said(root).textContent).toContain(
        'Someone must keep seeing billing: give it to another person first.',
      )
    })

    it('a switch the owner cannot use is off with its reason beside it', async () => {
      state.person.billing = {
        on: true,
        can_change: false,
        reason: 'Lupita Técnica runs the system and already sees billing.',
      }
      const root = await mount()
      const button = toggle(root)
      expect(button.disabled).toBe(true)
      const reason = document.getElementById(
        button.getAttribute('aria-describedby'),
      )
      expect(reason.textContent.trim()).toBe(
        'Lupita Técnica runs the system and already sees billing.',
      )
      button.click()
      await settle()
      expect(state.calls.some(([m]) => m.endsWith('set_billing_access'))).toBe(
        false,
      )
    })

    it('without the owner’s switch the section is not there', async () => {
      state.person.billing = null
      const root = await mount()
      expect(
        root.querySelector('[data-testid="equipo-facturacion"]'),
      ).toBeNull()
    })
  })
})

// «Toma fotos de productos» on a person in Equipo: the owner's switch that lets
// that person add and change product photos without editing products, with its
// one-line explanation. It moves on the tap and the server follows, its answer said beside
// it; a refusal puts it back and says why. A switch the owner cannot use is on with
// its sentence beside it; nobody else sees it.
describe('equipoFotos', () => {
  beforeAll(() => useStubs('equipoFotos'))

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
    root.querySelector('[data-testid="equipo-fotos"] [role="switch"]')

  const said = (root) =>
    root.querySelector(
      '[data-testid="equipo-fotos"] [data-testid="equipo-fotos-dicho"]',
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
      fotos: { on: false, can_change: true, reason: null },
    }
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  describe('Toma fotos de productos', () => {
    it('says what it opens and turns photos on at the tap', async () => {
      state.answer = {
        message:
          'Jessica Cajera can add and change product photos now, without editing the products.',
        fotos: { on: true, can_change: true, reason: null },
      }
      const root = await mount()
      const section = root.querySelector('[data-testid="equipo-fotos"]')
      expect(section.textContent).toContain('Takes product photos')
      expect(toggle(root).getAttribute('aria-checked')).toBe('false')
      toggle(root).click()
      await nextTick()
      expect(toggle(root).getAttribute('aria-checked')).toBe('true')
      await settle()
      expect(state.calls.at(-1)).toEqual([
        'doco.erp_experience.equipo.set_photo_access',
        { user: 'jessica@example.test', allow: 1 },
      ])
      expect(said(root).textContent).toContain(
        'Jessica Cajera can add and change product photos now, without editing the products.',
      )
      expect(said(root).getAttribute('aria-live')).toBe('polite')
    })

    it('a refusal puts the switch back and says why', async () => {
      state.answer = Object.assign(
        new Error('Only the owner decides who takes product photos.'),
        { messages: ['Only the owner decides who takes product photos.'] },
      )
      const root = await mount()
      toggle(root).click()
      await settle()
      expect(toggle(root).getAttribute('aria-checked')).toBe('false')
      expect(said(root).getAttribute('role')).toBe('alert')
      expect(said(root).textContent).toContain(
        'Only the owner decides who takes product photos.',
      )
    })

    it('someone who already edits products has it on and locked', async () => {
      state.person.fotos = {
        on: true,
        can_change: false,
        reason: 'Jessica Cajera already edits products, photos included.',
      }
      const root = await mount()
      const button = toggle(root)
      expect(button.disabled).toBe(true)
      button.click()
      await settle()
      expect(state.calls.some(([m]) => m.endsWith('set_photo_access'))).toBe(
        false,
      )
    })

    it('without the owner’s switch the section is not there', async () => {
      state.person.fotos = null
      const root = await mount()
      expect(root.querySelector('[data-testid="equipo-fotos"]')).toBeNull()
    })
  })
})

// «Límites» on a person in Equipo: how far they go on their own (the discount at
// the register), from the apps that enforce them. A tap saves through Equipo,
// the answer is said under the rows, a refusal puts the chip back.
describe('equipoLimites', () => {
  beforeAll(() => useStubs('equipoLimites'))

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

  const ROW = {
    key: 'discount',
    provider: 'posawesome.posawesome.api.person_limits',
    label: 'Descuento que da sin pedir',
    value: 0,
    unit: '%',
    choices: [
      { value: 0, label: 'Como la caja' },
      { value: 10, label: '10 %' },
    ],
    said: 'Sigue el límite de la caja.',
  }

  const chip = (root, value) =>
    root.querySelector(`[data-testid="equipo-limite-discount-${value}"]`)

  const said = (root) =>
    root.querySelector('[data-testid="equipo-limites-dicho"]')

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
      limites: { rows: [{ ...ROW }] },
    }
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  describe('Límites', () => {
    it('shows each limit with what it means now', async () => {
      const root = await mount()
      const section = root.querySelector('[data-testid="equipo-limites"]')
      expect(section.textContent).toContain('Descuento que da sin pedir')
      expect(chip(root, 0).getAttribute('aria-pressed')).toBe('true')
    })

    it('saves a tapped limit through Equipo and says the answer', async () => {
      state.answer = {
        message: 'Guardado. Da hasta 10 % por su cuenta.',
        limites: { rows: [{ ...ROW, value: 10, said: 'Da hasta 10 %.' }] },
      }
      const root = await mount()
      chip(root, 10).click()
      await settle()
      expect(state.calls.at(-1)).toEqual([
        'doco.erp_experience.equipo.set_limit',
        {
          user: 'jessica@example.test',
          provider: 'posawesome.posawesome.api.person_limits',
          key: 'discount',
          value: 10,
        },
      ])
      expect(chip(root, 10).getAttribute('aria-pressed')).toBe('true')
      expect(said(root).textContent).toContain('Da hasta 10 %')
    })

    it('puts the chip back and says why when the server refuses', async () => {
      state.answer = Object.assign(new Error('nope'), {
        messages: ['Solo el dueño pone los límites de una persona.'],
      })
      const root = await mount()
      chip(root, 10).click()
      await settle()
      expect(chip(root, 0).getAttribute('aria-pressed')).toBe('true')
      expect(said(root).getAttribute('role')).toBe('alert')
    })

    it('has no section when no app sets a limit for the person', async () => {
      state.person.limites = null
      const root = await mount()
      expect(root.querySelector('[data-testid="equipo-limites"]')).toBeNull()
    })
  })
})

// «¿Cuánto gana?» on Equipo › persona. The «Sueldo» row shows only where the
// person's company has Muelle calculate or the aguinaldo on (ajustes_get), and
// only to who may read pay: the Employee pay fields sit on their own
// permission level, so for anyone else frappe.client returns the row without
// them and no amount reaches the page. The pencil (or «+») opens the sheet:
// how they are paid, how much, every how long, commission, where from; saving
// posts doco.nomina.api.set_sueldo and the row shows what the server stored.
describe('equipoSueldo', () => {
  beforeAll(() => useStubs('equipoSueldo'))

  const here = dirname(fileURLToPath(import.meta.url))

  const catalog = parsePo(
    readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8'),
  )

  const spanish = (msgid, context = '') =>
    catalog.get(`${context}\u0004${msgid}`)

  const fmt = (value) => `$${value}`

  const EMPLOYEE = 'HR-EMP-00007'

  const ORIGENES = [
    { value: 'Caja', field: 'origen_caja', label: 'Caja' },
    { value: 'Caja fuerte', field: 'origen_caja_fuerte', label: 'Caja fuerte' },
    { value: 'Lo pongo yo', field: 'origen_dueno', label: 'Lo pongo yo' },
    {
      value: 'Transferencia',
      field: 'origen_transferencia',
      label: 'Transferencia',
    },
  ]

  function ajustes(values = {}) {
    return {
      available: true,
      company: 'Empresa',
      configured: true,
      can_edit: true,
      values: {
        calcular: 1,
        aguinaldo: 0,
        frecuencia: 'Semanal',
        base_default: 'Fijo',
        origen_caja: 1,
        origen_caja_fuerte: 0,
        origen_dueno: 0,
        origen_transferencia: 0,
        ...values,
      },
      options: { origenes: ORIGENES },
    }
  }

  function payRow(extra = {}) {
    return {
      name: EMPLOYEE,
      doco_pago_base: null,
      doco_pago_monto: 0,
      doco_pago_unidad: null,
      doco_pago_comision: 0,
      doco_pago_origen: null,
      ...extra,
    }
  }

  describe('when «¿Cuánto gana?» shows', () => {
    it('needs the setup to calculate or to have the aguinaldo on', () => {
      expect(sueldoShown(null)).toBe(false)
      expect(sueldoShown({ available: false, values: { calcular: 1 } })).toBe(
        false,
      )
      expect(sueldoShown(ajustes({ calcular: 0, aguinaldo: 0 }))).toBe(false)
      expect(sueldoShown(ajustes({ calcular: 1 }))).toBe(true)
      expect(sueldoShown(ajustes({ calcular: 0, aguinaldo: 1 }))).toBe(true)
      // An older answer without its values (or a refusal) shows nothing.
      expect(sueldoShown({ available: true, configured: true })).toBe(false)
    })
    it('reads no pay from a row the permission level stripped', () => {
      expect(sueldoOf({ name: EMPLOYEE })).toBeNull()
      expect(sueldoOf(null)).toBeNull()
      expect(sinSueldo(null)).toBe(false)
      const empty = sueldoOf(payRow())
      expect(empty).toEqual({
        base: '',
        monto: 0,
        unidad: '',
        comision: false,
        origen: '',
      })
      expect(sinSueldo(empty)).toBe(true)
      expect(sinSueldo(sueldoOf(payRow({ doco_pago_base: 'Fijo' })))).toBe(true)
      expect(
        sinSueldo(sueldoOf(payRow({ doco_pago_base: 'Solo comisión' }))),
      ).toBe(false)
      expect(
        sinSueldo(
          sueldoOf(payRow({ doco_pago_base: 'Por día', doco_pago_monto: 350 })),
        ),
      ).toBe(false)
    })
    it('reads a missing pay as doco.nomina.diario.tasa does', () => {
      const pago = (extra) => sueldoOf(payRow(extra))
      // A fixed pay needs its unit; a daily one does not.
      expect(
        sinSueldo(pago({ doco_pago_base: 'Fijo', doco_pago_monto: 2100 })),
      ).toBe(true)
      expect(
        sinSueldo(
          pago({
            doco_pago_base: 'Fijo',
            doco_pago_monto: 2100,
            doco_pago_unidad: 'Semana',
          }),
        ),
      ).toBe(false)
      // Under half a cent rounds to nothing.
      expect(
        sinSueldo(pago({ doco_pago_base: 'Por día', doco_pago_monto: 0.004 })),
      ).toBe(true)
      expect(
        sinSueldo(pago({ doco_pago_base: 'Por día', doco_pago_monto: 0.005 })),
      ).toBe(false)
    })
    it('tells doco’s «Escribe cuánto gana» from HRMS’s «No salary assigned»', () => {
      expect(
        sueldoNota({
          key: 'sin_sueldo',
          label: 'Escribe cuánto gana',
          detalle: null,
        }),
      ).toBe(true)
      expect(
        sueldoNota({
          key: 'sin_sueldo',
          label: 'No salary assigned',
          detalle:
            'No submitted salary structure assignment on or before 22-11-2026.',
        }),
      ).toBe(false)
      expect(sueldoNota({ key: 'sin_registro', detalle: null })).toBe(false)
    })
    it('takes the pay setup of the person’s company', () => {
      const otra = ajustes({ calcular: 0, aguinaldo: 1 })
      const setups = { Empresa: ajustes(), Otra: otra }
      expect(sueldoAjustesDe({ company: 'Otra' }, setups, null)).toBe(otra)
      expect(sueldoAjustesDe({ company: 'Nueva' }, setups, 'page')).toBe('page')
      expect(sueldoAjustesDe({ company: '' }, setups, 'page')).toBe('page')
      expect(sueldoAjustesDe({ company: 'Otra' }, { Otra: null }, 'page')).toBe(
        null,
      )
    })
    it('asks frappe.client for the pay fields by name', () => {
      expect(PAGO_FIELDS).toEqual([
        'doco_pago_base',
        'doco_pago_monto',
        'doco_pago_unidad',
        'doco_pago_comision',
        'doco_pago_origen',
      ])
    })
  })

  describe('the pay in words', () => {
    it('says the amount per unit, commission, or that none is written', () => {
      const pago = (extra) => sueldoOf(payRow(extra))
      expect(sueldoLine(pago({}), fmt)).toBe('No pay written yet')
      expect(
        sueldoLine(
          pago({
            doco_pago_base: 'Fijo',
            doco_pago_monto: 2100,
            doco_pago_unidad: 'Semana',
          }),
          fmt,
        ),
      ).toBe('$2100 per week')
      expect(
        sueldoLine(
          pago({
            doco_pago_base: 'Por día',
            doco_pago_monto: 350,
            doco_pago_unidad: 'Día',
            doco_pago_comision: 1,
          }),
          fmt,
        ),
      ).toBe('$350 per day plus commission')
      expect(
        sueldoLine(
          pago({ doco_pago_base: 'Solo comisión', doco_pago_comision: 1 }),
          fmt,
        ),
      ).toBe('Commission only')
      // Cents show when the pay has them.
      const withPrecision = (value, currency, precision) =>
        `$${value}/${precision}`
      expect(
        sueldoLine(
          pago({ doco_pago_base: 'Por día', doco_pago_monto: 287.5 }),
          withPrecision,
        ),
      ).toBe('$287.5/2 per day')
      expect(
        sueldoLine(
          pago({
            doco_pago_base: 'Fijo',
            doco_pago_monto: 2100,
            doco_pago_unidad: 'Semana',
          }),
          withPrecision,
        ),
      ).toBe('$2100/0 per week')
      // A fixed pay without its unit says what is missing.
      expect(
        sueldoLine(
          pago({ doco_pago_base: 'Fijo', doco_pago_monto: 2100 }),
          fmt,
        ),
      ).toBe('$2100, how often is missing')
      expect(spanish('{0}, how often is missing', 'Equipo')).toBe(
        '{0}, falta cada cuánto',
      )
      expect(spanish('Not written down', 'Equipo')).toBe('Sin anotar')
      expect(spanish('{0} per week', 'Equipo')).toBe('{0} por semana')
      expect(spanish('{0} plus commission', 'Equipo')).toBe('{0} más comisión')
      expect(spanish('No pay written yet', 'Equipo')).toBe('Sin sueldo anotado')
      expect(spanish('How much does {0} earn?', 'Equipo')).toBe(
        '¿Cuánto gana {0}?',
      )
      expect(spanish('How much do they earn?', 'Equipo')).toBe('¿Cuánto gana?')
    })
  })

  describe('the form', () => {
    it('starts a new person on the company’s usual basis and pay frequency', () => {
      expect(sueldoDraft(null, ajustes())).toEqual({
        base: 'Fijo',
        monto: '',
        unidad: 'Semana',
        comision: false,
        origen: '',
      })
      expect(
        sueldoDraft(
          null,
          ajustes({ base_default: 'Mixto', frecuencia: 'Quincenal' }),
        ),
      ).toMatchObject({ base: 'Fijo', unidad: 'Quincena', comision: true })
      expect(
        sueldoDraft(null, ajustes({ base_default: 'Por día' })),
      ).toMatchObject({ base: 'Por día', unidad: 'Día' })
      expect(
        sueldoDraft(null, ajustes({ base_default: 'Comisión' })),
      ).toMatchObject({ base: 'Solo comisión', comision: false })
      expect(sueldoDraft(null, ajustes({ base_default: null })).base).toBe('')
    })
    it('opens on the person’s own pay', () => {
      const pago = sueldoOf(
        payRow({
          doco_pago_base: 'Fijo',
          doco_pago_monto: 9000,
          doco_pago_unidad: 'Mes',
          doco_pago_comision: 1,
          doco_pago_origen: 'Transferencia',
        }),
      )
      expect(sueldoDraft(pago, ajustes())).toEqual({
        base: 'Fijo',
        monto: '9000',
        unidad: 'Mes',
        comision: true,
        origen: 'Transferencia',
      })
    })
    it('names the field that still needs an answer', () => {
      expect(sueldoPlan({ base: '' }).errors).toEqual({
        base: 'Choose how they are paid.',
      })
      expect(
        sueldoPlan({ base: 'Fijo', monto: 'mucho', unidad: '' }).errors,
      ).toEqual({
        monto: 'Write how much they earn.',
        unidad: 'Choose whether it is per day, week, fortnight or month.',
      })
      expect(
        sueldoPlan({ base: 'Fijo', monto: '0', unidad: 'Mes' }).values,
      ).toBeNull()
    })
    it('sends what set_sueldo stores', () => {
      expect(
        sueldoPlan({
          base: 'Fijo',
          monto: '$2,100.50',
          unidad: 'Semana',
          comision: true,
          origen: 'Caja',
        }),
      ).toEqual({
        values: {
          base: 'Fijo',
          monto: 2100.5,
          unidad: 'Semana',
          comision: 1,
          origen: 'Caja',
        },
        errors: {},
      })
      expect(
        sueldoPlan({ base: 'Por día', monto: '350', unidad: 'Mes', origen: '' })
          .values,
      ).toEqual({
        base: 'Por día',
        monto: 350,
        unidad: 'Día',
        comision: 0,
        origen: null,
      })
      expect(
        sueldoPlan({ base: 'Solo comisión', monto: '', comision: false })
          .values,
      ).toEqual({
        base: 'Solo comisión',
        monto: 0,
        unidad: null,
        comision: 1,
        origen: null,
      })
    })
    it('reads the amount in the site’s number format', () => {
      const before = window.sysdefaults
      try {
        window.sysdefaults = { ...before, number_format: '#.###,##' }
        expect(
          sueldoPlan({ base: 'Fijo', monto: '460,00', unidad: 'Mes' }).values
            .monto,
        ).toBe(460)
        expect(
          sueldoPlan({ base: 'Fijo', monto: '1.300.000', unidad: 'Mes' }).values
            .monto,
        ).toBe(1300000)
        expect(pagarMonto('$ 2.100,50')).toBe(2100.5)
        // A stored amount opens as the owner would type it.
        expect(
          sueldoDraft(
            sueldoOf(
              payRow({
                doco_pago_base: 'Por día',
                doco_pago_monto: 287.5,
                doco_pago_unidad: 'Día',
              }),
            ),
            ajustes(),
          ).monto,
        ).toBe('287,5')
        expect(pagarMonto('287,5')).toBe(287.5)
        window.sysdefaults = { ...before, number_format: '#,###.##' }
        expect(pagarMonto('1,300')).toBe(1300)
        expect(pagarMonto('460,00')).toBe(460)
        expect(pagarMonto('1,300.50')).toBe(1300.5)
        expect(pagarMonto('1,30,000')).toBeNull()
        window.sysdefaults = { ...before, number_format: '#,##,###.##' }
        expect(pagarMonto('1,30,000')).toBe(130000)
        window.sysdefaults = { ...before, number_format: '# ###,##' }
        expect(pagarMonto('1 300,5')).toBe(1300.5)
      } finally {
        window.sysdefaults = before
      }
    })
    it('«Sin anotar» clears the pay', () => {
      expect(sueldoPlan({ base: SUELDO_SIN_ANOTAR, monto: '900' })).toEqual({
        values: { base: '', monto: 0, unidad: null, comision: 0, origen: null },
        errors: {},
      })
    })
    it('offers the sources the company pays from, and keeps the person’s own', () => {
      expect(sueldoOrigenes(ajustes()).map((o) => o.value)).toEqual(['Caja'])
      expect(
        sueldoOrigenes(ajustes({ origen_dueno: 1 }), 'Transferencia').map(
          (o) => o.value,
        ),
      ).toEqual(['Caja', 'Lo pongo yo', 'Transferencia'])
    })
  })

  let app

  let host

  async function mount() {
    const page = (await import('@/pages/EquipoPersona.vue')).default
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(page, { employee: EMPLOYEE }) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(host)
    await settle()
    return host
  }

  async function settle() {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r))
    await nextTick()
  }

  const section = () => host.querySelector('[data-testid="equipo-sueldo"]')

  const words = (el) => el?.textContent.replace(/\s+/g, ' ').trim() ?? ''

  const sheet = () => document.querySelector('[data-testid="sueldo-hoja"]')

  const byTestId = (id) => document.querySelector(`[data-testid="${id}"]`)

  const current = () =>
    words(section().querySelector('[data-testid="equipo-sueldo-actual"]'))

  async function openSheet() {
    section().querySelector('[data-testid="equipo-sueldo-cambiar"]').click()
    await vi.waitFor(() => expect(sheet()).not.toBeNull())
    await settle()
  }

  async function type(id, value) {
    const input = byTestId(id)
    input.value = value
    input.dispatchEvent(new Event('input'))
    await settle()
  }

  async function tap(id) {
    byTestId(id).click()
    await settle()
  }

  const calls = (method) => state2.calls.filter(([m]) => m === method)

  beforeEach(() => {
    state2.calls = []
    state2.answer = null
    state2.ajustes = ajustes()
    state2.rows = [payRow()]
    state2.person = {
      user: 'jessica@example.test',
      full_name: 'Jessica Cajera',
      company: 'Empresa',
      hr: false,
      hr_reason: 'Sin módulo de personal.',
      billing: null,
      dinero: null,
      fotos: null,
    }
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    document.body.innerHTML = ''
  })

  describe('Equipo › persona, «Sueldo»', () => {
    it('shows nothing where the setup neither calculates nor has the aguinaldo on', async () => {
      state2.ajustes = ajustes({ calcular: 0, aguinaldo: 0 })
      await mount()
      expect(section()).toBeNull()
      expect(calls('frappe.client.get_list')).toHaveLength(0)
      expect(calls('doco.nomina.api.ajustes_get')[0][1]).toEqual({
        company: 'Empresa',
      })
    })

    it('shows nothing to someone the setup refuses (a cashier)', async () => {
      state2.ajustes = Object.assign(new Error('No permitido'), {
        exc_type: 'PermissionError',
      })
      await mount()
      expect(section()).toBeNull()
      expect(calls('frappe.client.get_list')).toHaveLength(0)
    })

    it('never shows an amount to who cannot read the pay level', async () => {
      // Frappe drops the fields of a level the reader lacks: the row has no pay.
      state2.rows = [{ name: EMPLOYEE }]
      await mount()
      expect(section()).toBeNull()
      expect(host.textContent).not.toMatch(/\$/)
    })

    it('reads the pay through frappe.client and says it in words', async () => {
      state2.rows = [
        payRow({
          doco_pago_base: 'Fijo',
          doco_pago_monto: 2100,
          doco_pago_unidad: 'Semana',
        }),
      ]
      await mount()
      const [, args] = calls('frappe.client.get_list')[0]
      expect(args).toMatchObject({
        doctype: 'Employee',
        filters: { name: ['in', [EMPLOYEE]] },
        fields: ['name', 'company', ...PAGO_FIELDS],
      })
      expect(words(section())).toMatch(/^Pay/)
      expect(current()).toMatch(/2,100.* per week/)
      expect(
        section()
          .querySelector('[data-testid="equipo-sueldo-cambiar"]')
          .getAttribute('aria-label'),
      ).toBe('Change pay')
    })

    it('also shows where only the aguinaldo is on', async () => {
      state2.ajustes = ajustes({ calcular: 0, aguinaldo: 1 })
      await mount()
      expect(current()).toBe('No pay written yet')
      expect(
        section()
          .querySelector('[data-testid="equipo-sueldo-cambiar"]')
          .getAttribute('aria-label'),
      ).toBe('How much do they earn?')
    })

    it('saves a salary from the sheet and shows what the server stored', async () => {
      state2.answer = {
        employee: EMPLOYEE,
        employee_name: 'Jessica Cajera',
        pago: {
          doco_pago_base: 'Fijo',
          doco_pago_monto: 1800,
          doco_pago_unidad: 'Semana',
          doco_pago_comision: 1,
          doco_pago_origen: 'Caja',
        },
        changed: ['doco_pago_base', 'doco_pago_monto'],
      }
      await mount()
      await openSheet()
      expect(document.body.textContent).toContain(
        'How much does Jessica Cajera earn?',
      )
      // The company pays weekly on a fixed salary: both come picked.
      expect(byTestId('sueldo-base-Fijo').getAttribute('aria-pressed')).toBe(
        'true',
      )
      expect(
        byTestId('sueldo-unidad-Semana').getAttribute('aria-pressed'),
      ).toBe('true')
      // Without an amount nothing is sent and the field says why.
      await tap('sueldo-guardar')
      expect(calls(SET_SUELDO)).toHaveLength(0)
      expect(sheet().textContent).toContain('Write how much they earn.')
      await type('sueldo-monto', '1,800')
      await tap('sueldo-comision')
      await tap('sueldo-guardar')
      expect(calls(SET_SUELDO)).toEqual([
        [
          SET_SUELDO,
          {
            employee: EMPLOYEE,
            values: {
              base: 'Fijo',
              monto: 1800,
              unidad: 'Semana',
              comision: 1,
              origen: null,
            },
          },
        ],
      ])
      await vi.waitFor(() => expect(sheet()).toBeNull())
      expect(current()).toMatch(/1,800.* per week plus commission/)
      expect(
        words(section().querySelector('[data-testid="equipo-sueldo-dicho"]')),
      ).toBe('Pay saved.')
    })

    it('offers «Sin anotar» only to clear a pay already written', async () => {
      await mount()
      await openSheet()
      expect(byTestId(`sueldo-base-${SUELDO_SIN_ANOTAR}`)).toBeNull()
      app.unmount()
      host.remove()
      document.body.innerHTML = ''
      state2.rows = [
        payRow({
          doco_pago_base: 'Fijo',
          doco_pago_monto: 2100,
          doco_pago_unidad: 'Semana',
        }),
      ]
      state2.answer = {
        employee: EMPLOYEE,
        employee_name: 'Jessica Cajera',
        pago: payRow(),
        changed: ['doco_pago_base'],
      }
      await mount()
      await openSheet()
      await tap(`sueldo-base-${SUELDO_SIN_ANOTAR}`)
      expect(byTestId('sueldo-monto')).toBeNull()
      await tap('sueldo-guardar')
      expect(calls(SET_SUELDO)[0][1].values).toEqual({
        base: '',
        monto: 0,
        unidad: null,
        comision: 0,
        origen: null,
      })
      await vi.waitFor(() => expect(sheet()).toBeNull())
      expect(current()).toBe('No pay written yet')
    })

    it('a daily wage needs no unit, and a refusal stays in the sheet', async () => {
      state2.answer = Object.assign(new Error('refused'), {
        messages: ['Solo el dueño o el encargado anotan sueldos.'],
      })
      await mount()
      await openSheet()
      await tap('sueldo-base-Por día')
      expect(byTestId('sueldo-unidad-Semana')).toBeNull()
      await type('sueldo-monto', '350')
      await tap('sueldo-guardar')
      expect(calls(SET_SUELDO)[0][1].values).toMatchObject({
        base: 'Por día',
        monto: 350,
        unidad: 'Día',
      })
      expect(sheet()).not.toBeNull()
      expect(byTestId('sueldo-problema')).not.toBeNull()
      expect(current()).toBe('No pay written yet')
    })
  })
})

// «Tienda» on a person in Equipo: on a tenant with shops the owner sees which
// shop the person works in and at what level, in words, or «Sin tienda: no ve
// existencias ni precios». The pencil (or «+») opens the sheet: the only shop
// comes picked, the level reads «Vende y cobra» / «Encarga la tienda», and
// «Quitar de la tienda» takes them out in two taps. Saving posts
// set_shop_access and the row shows the view the server sends back, its
// message beside it; a refusal stays in the sheet with «Volver a intentar».
// A doco without `tiendas` in get_person shows no row.
describe('equipoTienda', () => {
  beforeAll(() => useStubs('equipoTienda'))

  const here = dirname(fileURLToPath(import.meta.url))

  const catalog = parsePo(
    readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8'),
  )

  const spanish = (msgid, context = '') =>
    catalog.get(`${context}\u0004${msgid}`)

  const SET = 'doco.erp_experience.equipo.set_shop_access'

  const CENTRO = { name: 'DOCO-CENTRO', label: 'Doco Centro' }

  const NORTE = { name: 'DOCO-NORTE', label: 'Doco Norte' }

  const grant = (shop, extra = {}) => ({
    shop: shop.name,
    shop_label: shop.label,
    level: 'User',
    is_default: false,
    enabled: true,
    ...extra,
  })

  const tiendas = (extra = {}) => ({
    can_change: true,
    reason: null,
    shops: [CENTRO],
    grants: [],
    ...extra,
  })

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

  const row = (root) => root.querySelector('[data-testid="equipo-tienda"]')

  const words = (el) => el?.textContent.replace(/\s+/g, ' ').trim() ?? ''

  // One shop line of the row: its name, whether it is the default, its level.
  const shopLines = (root) =>
    [...row(root).querySelectorAll('li[data-tienda]')].map((li) =>
      [
        words(li.querySelector('[data-tienda-nombre]')),
        li.querySelector('[data-testid="equipo-tienda-principal"]')
          ? words(li.querySelector('[data-testid="equipo-tienda-principal"]'))
          : null,
        words(li.querySelector('[data-tienda-nivel]')),
      ].filter(Boolean),
    )

  const sheet = () => document.querySelector('[data-testid="tienda-hoja"]')

  async function openSheet(root) {
    root.querySelector('[data-testid="equipo-tienda-cambiar"]').click()
    await vi.waitFor(() => expect(sheet()).not.toBeNull())
    await settle()
    return sheet()
  }

  const inSheet = (selector) => sheet().querySelector(selector)

  const saveButton = () =>
    document.querySelector('[data-testid="tienda-guardar"]')

  const shopCalls = () => state.calls.filter(([m]) => m === SET)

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
      tiendas: tiendas(),
    }
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    document.body.innerHTML = ''
  })

  describe('the shop helpers', () => {
    it('reads each level in the owner’s words', () => {
      expect(shopLevelLabel('User')).toBe('Sells and charges')
      expect(shopLevelLabel('Shop Manager')).toBe('Runs the shop')
      expect(shopLevelLabel('Region Manager')).toBe('Runs the region')
      expect(spanish('Sells and charges', 'Equipo')).toBe('Vende y cobra')
      expect(spanish('Runs the shop', 'Equipo')).toBe('Encarga la tienda')
      expect(spanish('Runs the region', 'Equipo')).toBe('Encarga la región')
      expect(spanish('No shop: does not see stock or prices')).toBe(
        'Sin tienda: no ve existencias ni precios',
      )
      expect(spanish('Remove from the shop', 'Equipo')).toBe(
        'Quitar de la tienda',
      )
      expect(spanish('Try again', 'Equipo')).toBe('Volver a intentar')
    })

    it('lists the shops that are on, the default first, and picks the only shop', () => {
      const view = tiendas({
        shops: [CENTRO, NORTE],
        grants: [
          grant(CENTRO, { enabled: false }),
          grant(NORTE, { is_default: true }),
        ],
      })
      expect(shopGrants(view).map((g) => g.shop)).toEqual(['DOCO-NORTE'])
      expect(shopPreselect(view)).toBe('DOCO-NORTE')
      expect(shopPreselect(tiendas())).toBe('DOCO-CENTRO')
      expect(shopPreselect(tiendas({ shops: [CENTRO, NORTE] }))).toBe('')
      // A level made elsewhere stays offered beside the two handed out here.
      expect(shopLevelChoices('Region Manager')).toEqual([
        'User',
        'Shop Manager',
        'Region Manager',
      ])
      expect(shopLevelChoices('User')).toEqual(['User', 'Shop Manager'])
      const on = tiendas({ grants: [grant(CENTRO)] })
      expect(shopChanged(on, 'DOCO-CENTRO', 'User')).toBe(false)
      expect(shopChanged(on, 'DOCO-CENTRO', 'Shop Manager')).toBe(true)
    })

    it('offers somebody without a shop the one doco suggests, at the level of their puesto', () => {
      const sugerida = { shop: 'DOCO-NORTE', level: 'Shop Manager' }
      const none = tiendas({ shops: [CENTRO, NORTE], sugerida })
      expect(shopPreselect(none)).toBe('DOCO-NORTE')
      expect(shopLevelFor(none, 'DOCO-CENTRO')).toBe('Shop Manager')
      // A shop that closed since is not offered.
      expect(
        shopPreselect(
          tiendas({ shops: [CENTRO, NORTE], sugerida: { shop: 'VIEJA' } }),
        ),
      ).toBe('')
      // Whoever is in a shop keeps what they have.
      const placed = tiendas({
        shops: [CENTRO, NORTE],
        grants: [grant(CENTRO)],
      })
      expect(shopPreselect(placed)).toBe('DOCO-CENTRO')
      expect(shopLevelFor(placed, 'DOCO-CENTRO')).toBe('User')
    })

    it('never preselects a closed shop nor offers a region level on a grant that is off', () => {
      const CERRADA = { name: 'DOCO-VIEJA', label: 'Doco Vieja' }
      const view = tiendas({
        shops: [CENTRO],
        grants: [
          grant(CERRADA, { is_default: true }),
          grant(NORTE, { enabled: false, level: 'Region Manager' }),
        ],
      })
      expect(shopPreselect(view)).toBe('DOCO-CENTRO')
      expect(shopLevelFor(view, 'DOCO-NORTE')).toBe('User')
      expect(
        shopLevelFor(
          tiendas({ grants: [grant(NORTE, { level: 'Region Manager' })] }),
          'DOCO-NORTE',
        ),
      ).toBe('Region Manager')
      expect(
        shopRegions(
          tiendas({
            regions: [
              {
                territory: 'Sur',
                label: 'Sur',
                level: 'Region Manager',
                enabled: true,
              },
              {
                territory: 'Norte',
                label: 'Norte',
                level: 'Region Manager',
                enabled: false,
              },
            ],
          }),
        ).map((r) => r.label),
      ).toEqual(['Sur'])
      expect(spanish('Runs the region {0}')).toBe('Encarga la región {0}')
    })
  })

  describe('Tienda on a person', () => {
    it('a doco that sends no tiendas shows no row', async () => {
      delete state.person.tiendas
      const root = await mount()
      expect(row(root)).toBeNull()
      app.unmount()
      host.remove()
      state.person.tiendas = null
      const again = await mount()
      expect(row(again)).toBeNull()
    })

    it('without a shop it says they see no stock or prices', async () => {
      const root = await mount()
      expect(words(row(root))).toMatch(/^Shop/)
      expect(
        words(root.querySelector('[data-testid="equipo-tienda-actual"]')),
      ).toBe('No shop: does not see stock or prices')
      const button = root.querySelector('[data-testid="equipo-tienda-cambiar"]')
      expect(button.getAttribute('aria-label')).toBe('Add to a shop')
    })

    it('shows each shop they are in with its level in words, the default marked', async () => {
      state.person.tiendas = tiendas({
        shops: [CENTRO, NORTE],
        grants: [
          grant(CENTRO),
          grant(NORTE, { level: 'Shop Manager', is_default: true }),
          grant({ name: 'DOCO-SUR', label: 'Doco Sur' }, { enabled: false }),
        ],
      })
      const root = await mount()
      expect(shopLines(root)).toEqual([
        ['Doco Norte', 'Main', 'Runs the shop'],
        ['Doco Centro', 'Sells and charges'],
      ])
      expect(row(root).textContent).not.toContain('Doco Sur')
      expect(
        root
          .querySelector('[data-testid="equipo-tienda-cambiar"]')
          .getAttribute('aria-label'),
      ).toBe('Change shop')
    })

    it('choosing a shop and a level posts them and shows the view sent back', async () => {
      state.person.tiendas = tiendas({ shops: [CENTRO, NORTE] })
      state.answer = {
        message: 'Jessica Cajera now runs Doco Norte.',
        tiendas: tiendas({
          shops: [CENTRO, NORTE],
          grants: [grant(NORTE, { level: 'Shop Manager', is_default: true })],
        }),
      }
      const root = await mount()
      await openSheet(root)
      // Two shops and none of theirs: nothing is picked and nothing saves yet.
      expect(sheet().querySelectorAll('[aria-checked="true"]')).toHaveLength(0)
      expect(saveButton().disabled).toBe(true)

      inSheet('[data-tienda="DOCO-NORTE"]').click()
      await nextTick()
      expect(
        inSheet('[data-tienda="DOCO-NORTE"]').getAttribute('aria-checked'),
      ).toBe('true')
      // «Vende y cobra» comes first; the owner picks «Encarga la tienda».
      expect(inSheet('[data-nivel="User"]').getAttribute('aria-checked')).toBe(
        'true',
      )
      expect(words(inSheet('[data-nivel="Shop Manager"]'))).toContain(
        'Runs the shop',
      )
      inSheet('[data-nivel="Shop Manager"]').click()
      await nextTick()
      saveButton().click()
      await settle()

      expect(shopCalls()).toEqual([
        [
          SET,
          {
            user: 'jessica@example.test',
            shop: 'DOCO-NORTE',
            level: 'Shop Manager',
            enabled: 1,
          },
        ],
      ])
      expect(shopLines(root)).toEqual([['Doco Norte', 'Main', 'Runs the shop']])
      const said = root.querySelector('[data-testid="equipo-tienda-dicho"]')
      expect(words(said)).toBe('Jessica Cajera now runs Doco Norte.')
      expect(said.getAttribute('aria-live')).toBe('polite')
      await vi.waitFor(() => expect(sheet()).toBeNull())
    })

    it('the only shop comes picked with «Vende y cobra»', async () => {
      state.answer = {
        message: 'Jessica Cajera now sells at Doco Centro.',
        tiendas: tiendas({ grants: [grant(CENTRO, { is_default: true })] }),
      }
      const root = await mount()
      await openSheet(root)
      expect(
        inSheet('[data-tienda="DOCO-CENTRO"]').getAttribute('aria-checked'),
      ).toBe('true')
      expect(inSheet('[data-nivel="User"]').getAttribute('aria-checked')).toBe(
        'true',
      )
      // Nobody there yet: no «Quitar de la tienda».
      expect(document.querySelector('[data-testid="tienda-quitar"]')).toBeNull()
      expect(saveButton().disabled).toBe(false)
      saveButton().click()
      await settle()
      expect(shopCalls().at(-1)).toEqual([
        SET,
        {
          user: 'jessica@example.test',
          shop: 'DOCO-CENTRO',
          level: 'User',
          enabled: 1,
        },
      ])
      expect(shopLines(root)).toEqual([
        ['Doco Centro', 'Main', 'Sells and charges'],
      ])
    })

    it('«Quitar de la tienda» asks in place, then takes them out', async () => {
      state.person.tiendas = tiendas({
        grants: [grant(CENTRO, { level: 'Shop Manager', is_default: true })],
      })
      state.answer = {
        message: 'Jessica Cajera no longer works at Doco Centro.',
        tiendas: tiendas({
          grants: [
            grant(CENTRO, {
              level: 'Shop Manager',
              is_default: true,
              enabled: false,
            }),
          ],
        }),
      }
      const root = await mount()
      await openSheet(root)
      expect(
        inSheet('[data-nivel="Shop Manager"]').getAttribute('aria-checked'),
      ).toBe('true')
      document.querySelector('[data-testid="tienda-quitar"]').click()
      await nextTick()
      // The first tap only asks.
      expect(shopCalls()).toHaveLength(0)
      expect(sheet().textContent).toContain(
        'They stop seeing the stock and prices of Doco Centro.',
      )
      document.querySelector('[data-testid="tienda-quitar-si"]').click()
      await settle()
      expect(shopCalls()).toEqual([
        [
          SET,
          {
            user: 'jessica@example.test',
            shop: 'DOCO-CENTRO',
            level: 'Shop Manager',
            enabled: 0,
          },
        ],
      ])
      expect(
        words(root.querySelector('[data-testid="equipo-tienda-actual"]')),
      ).toBe('No shop: does not see stock or prices')
      expect(
        words(root.querySelector('[data-testid="equipo-tienda-dicho"]')),
      ).toBe('Jessica Cajera no longer works at Doco Centro.')
    })

    it('a refusal stays in the sheet and the button reads «Volver a intentar»', async () => {
      state.answer = Object.assign(
        new Error('Only the owner decides who works at a shop.'),
        { messages: ['Only the owner decides who works at a shop.'] },
      )
      const root = await mount()
      await openSheet(root)
      saveButton().click()
      await settle()
      expect(sheet()).not.toBeNull()
      expect(
        words(document.querySelector('[data-testid="tienda-problema"]')),
      ).toBe('Only the owner decides who works at a shop.')
      expect(words(saveButton())).toBe('Try again')
      // The page's row did not change.
      expect(
        words(root.querySelector('[data-testid="equipo-tienda-actual"]')),
      ).toBe('No shop: does not see stock or prices')
    })

    it('when the owner cannot change it, the row says why and opens nothing', async () => {
      state.person.tiendas = tiendas({
        can_change: false,
        reason: 'Jessica Cajera runs every shop as the owner.',
      })
      const root = await mount()
      expect(
        root.querySelector('[data-testid="equipo-tienda-cambiar"]'),
      ).toBeNull()
      expect(words(row(root))).toContain(
        'Jessica Cajera runs every shop as the owner.',
      )
      // The reason is the row's text: no «Sin tienda» beside «sees every shop».
      expect(words(row(root))).not.toContain(
        'No shop: does not see stock or prices',
      )
    })

    it('a region manager reads «Encarga la región», not «Sin tienda»', async () => {
      state.person.tiendas = tiendas({
        regions: [
          {
            territory: 'Sur',
            label: 'Sur',
            level: 'Region Manager',
            enabled: true,
          },
        ],
      })
      const root = await mount()
      expect(words(row(root))).toContain('Runs the region Sur')
      expect(words(row(root))).not.toContain(
        'No shop: does not see stock or prices',
      )
    })
  })
})
