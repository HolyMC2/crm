import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import ContabilidadPowerBar, {
  POWER_BAR_LINKS,
} from './ContabilidadPowerBar.vue'
import { resetShellForTests, shellBoot } from '@/composables/muelleShell'
import appRouter from '@/router'

vi.mock('frappe-ui', async () =>
  (await import('../../../tests/unit/helpers/frappeUi.js')).frappeUi([
    'call',
    'createResource',
    'getConfig',
    'setConfig',
  ]),
)

const apps = vi.hoisted(() => ({ list: [] }))
vi.mock('@/utils/crmCapabilities', async (original) => ({
  ...(await original()),
  hasApp: (app) => apps.list.includes(app),
}))

const EXPECTED_ROUTES = [
  { key: 'estados-financieros', path: '/bancos/estados' },
  { key: 'polizas', path: '/bancos/polizas' },
  { key: 'cierre', path: '/bancos/cierre' },
  { key: 'activos', path: '/bancos/activos' },
  { key: 'monedas', path: '/bancos/monedas' },
  { key: 'consolidacion', path: '/bancos/consolidacion' },
  { key: 'presupuestos', path: '/bancos/presupuestos' },
  { key: 'contador', path: '/bancos/fiscal-mx' },
]

describe('ContabilidadPowerBar', () => {
  let app
  let host

  async function mountBar(initialPath = '/bancos') {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/bancos', component: { render: () => null } },
        { path: '/:any(.*)', component: { render: () => null } },
      ],
    })
    await router.push(initialPath)
    await router.isReady()

    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(ContabilidadPowerBar) })
    app.use(router)
    app.mount(host)
    await nextTick()
    return { router }
  }

  beforeEach(() => {
    apps.list = ['erpnext_mexico_compliance']
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    app = null
    host = null
    resetShellForTests()
  })

  it('is strictly hidden in starter tier without accountant lens', async () => {
    shellBoot.value = {
      operation_tier: 'starter',
      accountant_lens: false,
      user: { nav_role: 'dueno' },
    }
    await mountBar()
    expect(
      host.querySelector('[data-testid="contabilidad-power-bar"]'),
    ).toBeNull()
    expect(host.querySelectorAll('a')).toHaveLength(0)
  })

  it('stays hidden in starter tier even for contador role when accountant lens is off', async () => {
    shellBoot.value = {
      operation_tier: 'starter',
      accountant_lens: false,
      user: { nav_role: 'contador' },
    }
    await mountBar()
    expect(
      host.querySelector('[data-testid="contabilidad-power-bar"]'),
    ).toBeNull()
  })

  it('stays hidden in growing tier for non-accounting owner without accountant lens', async () => {
    shellBoot.value = {
      operation_tier: 'growing',
      accountant_lens: false,
      user: { nav_role: 'dueno' },
    }
    await mountBar()
    expect(
      host.querySelector('[data-testid="contabilidad-power-bar"]'),
    ).toBeNull()
  })

  it('shows every accounting shortcut when accountant_lens is active (even on starter tier)', async () => {
    shellBoot.value = {
      operation_tier: 'starter',
      accountant_lens: true,
      user: { nav_role: 'dueno' },
    }
    await mountBar()
    const bar = host.querySelector('[data-testid="contabilidad-power-bar"]')
    expect(bar).not.toBeNull()

    const links = [...bar.querySelectorAll('a[data-power-link]')].map((el) => ({
      key: el.dataset.powerLink,
      path: el.getAttribute('href'),
    }))
    expect(links).toEqual(EXPECTED_ROUTES)
  })

  it('shows every accounting shortcut in controller tier without explicit accountant_lens', async () => {
    shellBoot.value = {
      operation_tier: 'controller',
      accountant_lens: false,
      user: { nav_role: 'dueno' },
    }
    await mountBar()
    const bar = host.querySelector('[data-testid="contabilidad-power-bar"]')
    expect(bar).not.toBeNull()
    expect(bar.querySelectorAll('a[data-power-link]')).toHaveLength(
      EXPECTED_ROUTES.length,
    )
  })

  it('leaves Contador out where its app is not installed', async () => {
    apps.list = []
    shellBoot.value = {
      operation_tier: 'controller',
      user: { nav_role: 'dueno' },
    }
    await mountBar()
    const keys = [...host.querySelectorAll('[data-power-link]')].map(
      (el) => el.dataset.powerLink,
    )
    expect(keys).toEqual(
      EXPECTED_ROUTES.map((item) => item.key).filter((k) => k !== 'contador'),
    )
  })

  it('shows for contador role outside starter tier', async () => {
    shellBoot.value = {
      operation_tier: 'growing',
      accountant_lens: false,
      user: { nav_role: 'contador' },
    }
    await mountBar()
    expect(
      host.querySelector('[data-testid="contabilidad-power-bar"]'),
    ).not.toBeNull()
  })

  it('preserves the active empresa query on every link', async () => {
    shellBoot.value = {
      operation_tier: 'controller',
      accountant_lens: false,
      user: { nav_role: 'contador' },
    }
    await mountBar('/bancos?empresa=Taller%20Norte')

    const estados = host.querySelector(
      'a[data-power-link="estados-financieros"]',
    )
    expect(estados.getAttribute('href')).toBe(
      '/bancos/estados?empresa=Taller+Norte',
    )
  })

  it('resolves every shortcut path to an exact valid route in the app router', () => {
    expect(POWER_BAR_LINKS.map(({ key, to }) => ({ key, path: to }))).toEqual(
      EXPECTED_ROUTES,
    )
    for (const item of POWER_BAR_LINKS) {
      const resolved = appRouter.resolve(item.to)
      expect(resolved.matched.length, `route ${item.to}`).toBeGreaterThan(0)
      expect(resolved.path, `path ${item.to}`).toBe(item.to)
      expect(resolved.name, `named route for ${item.to}`).toBeTruthy()
      expect(resolved.name, `not a 404 fallback for ${item.to}`).not.toBe(
        'NotFound',
      )
    }
  })
})
