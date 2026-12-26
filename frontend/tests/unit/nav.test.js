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
import {
  navItemsBottom,
  routeGroup,
  suiteApps,
  visibleSuiteApps,
} from '@/composables/navModel'
import { routeKey } from '@/utils/routeKey'
import { canReturnToReferrer } from '@/utils/historyBack'
import { takeWorkspaceRead } from '@/utils/automationWorkspace'
import { ref } from 'vue'
import { swipeBackHandlers } from '@/composables/swipeBack'
import { noteVisit, takeVisits } from '@/utils/visited'
import { recentWithVisits, visitedRef } from '@/utils/shellPalette'
import { createModuleBoot } from '@/utils/moduleBoot'
import { readCachedList, writeCachedList } from '@/utils/listCache'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { scan } from '../../scripts/codemods/check-legacy-overlays.mjs'
import {
  keyboardCramps,
  keyboardOpen,
  measureKeyboard,
} from '@/composables/keyboard'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async () => {
  const { createResource } = await import(
    '../../node_modules/frappe-ui/src/resources/index.ts'
  )
  const base = { createResource, toast: {} }
  return (await import('./helpers/mockSwitch.js')).switchable({
    routeHomes: () => ({ ...base, call: vi.fn(async () => null) }),
    routerSession: () => ({ ...base, call: (...args) => state.call(...args) }),
    routerBeforeUsers: () => ({
      ...base,
      call: (...args) => state.call(...args),
    }),
    visited: () => ({ call: vi.fn(), toast: {} }),
    routerAutomations: () => ({
      ...base,
      call: (...args) => state.call(...args),
    }),
  })
})

const state = vi.hoisted(() => ({
  call: vi.fn(),
  usersStore: null,
  loadFrame: vi.fn(),
}))

vi.mock('@/stores/session', () => ({
  sessionStore: () => ({ isLoggedIn: true, user: 'ana@example.test' }),
}))

vi.mock('@/stores/users', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      routerSession: () => ({
        usersStore: () => {
          throw new Error('past the shell refusal branch')
        },
      }),
      routerBeforeUsers: () => ({ usersStore: () => state.usersStore }),
      routerVentas: () => ({
        usersStore: () => ({
          users: {
            fetched: true,
            data: { crmUsers: [{ name: 'ana@example.test' }] },
          },
          isCrmUser: () => true,
          isAdmin: () => false,
          isManager: () => false,
        }),
      }),
      routerAutomations: () => ({
        usersStore: () => ({
          users: {
            fetched: true,
            data: { crmUsers: [{ name: 'ana@example.test' }] },
          },
          isCrmUser: () => true,
          isManager: () => true,
        }),
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/utils/hoyPrefetch', () => ({ prefetchHoy: () => {} }))

vi.mock('@/pages/Hoy.vue', () => ({ default: { render: () => null } }))

vi.mock('@/pages/Inbox.vue', () => ({ default: { render: () => null } }))

vi.mock('@/components/Layouts/CrmRuntime.vue', () => ({
  default: { render: () => null },
  loadFrame: () => state.loadFrame(),
}))

vi.mock('@/pages/Forms.vue', () => ({ default: { render: () => null } }))

vi.mock('@/pages/AutomationWorkspace.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/pages/TuDinero.vue', () => ({ default: { render: () => null } }))

vi.mock('@/pages/Gastos.vue', () => ({ default: { render: () => null } }))

vi.mock('@/pages/Asistencia.vue', () => ({ default: { render: () => null } }))

vi.mock('@/pages/Disparadores.vue', () => ({ default: { render: () => null } }))

vi.mock('@/pages/Bancos.vue', () => ({ default: { render: () => null } }))

vi.mock('@/composables/breakpoint', () => ({ isMobile: ref(true) }))

// Suite app quick access (composables/navModel.js): the sibling-app links the
// profile panel and mobile drawer render, gated per tenant by installed app.
describe('navModel', () => {
  beforeAll(() => useStubs('navModel'))

  const installed = (apps) => (name) => apps.includes(name)

  const keys = (list) => list.map((app) => app.key)

  describe('navModel: suiteApps', () => {
    it('links the muelle routes (Desk at /desk, POS web entry at /posapp)', () => {
      const routes = Object.fromEntries(
        suiteApps.map((app) => [app.key, app.route]),
      )
      expect(routes).toEqual({
        taller: '/taller',
        pos: '/posapp',
        desk: '/desk',
      })
    })

    it('shows every active sibling app on a full-suite tenant, omitting retired mercado', () => {
      const full = installed([
        'frappe',
        'erpnext',
        'crm',
        'mercado',
        'taller',
        'posawesome',
      ])
      expect(keys(visibleSuiteApps(full))).toEqual(['taller', 'pos', 'desk'])
    })

    it('hides apps the tenant does not have (no dead links)', () => {
      const clinic = installed([
        'frappe',
        'erpnext',
        'crm',
        'posawesome',
        'healthcare',
      ])
      expect(keys(visibleSuiteApps(clinic))).toEqual(['pos', 'desk'])
    })

    it('keeps Desk while the capability lookup is pending or unknown', () => {
      const pending = () => false
      expect(keys(visibleSuiteApps(pending))).toEqual(['desk'])
    })
  })

  // Pipeline Analysis had a route but no way in (gaps doc §Gap 3). It is now a
  // bottom-rail entry with its OWN nav group, so opening the funnel no longer
  // lights up Leads.
  describe('navModel: funnel entry', () => {
    it('puts «Embudo» in the bottom rail pointing at /pipeline-analysis', () => {
      const funnel = navItemsBottom.find((item) => item.key === 'funnel')
      expect(funnel).toBeTruthy()
      expect(funnel.to).toBe('/pipeline-analysis')
      expect(funnel.group).toBe('funnel')
      expect(funnel.icon).toBeTruthy()
    })

    it('lights the funnel group, not leads, on /pipeline-analysis', () => {
      expect(routeGroup('/pipeline-analysis')).toBe('funnel')
      expect(routeGroup('/pipeline-analysis/')).toBe('funnel')
    })

    it('lights Prospectos on the leads-family routes («Lista de leads» is retired into it)', () => {
      expect(routeGroup('/leads')).toBe('prospectos')
      expect(routeGroup('/leads/CRM-LEAD-1')).toBe('prospectos')
      expect(routeGroup('/pipeline')).toBe('prospectos')
      expect(routeGroup('/stage-scripts')).toBe('prospectos')
      expect(routeGroup('/enrichment')).toBe('prospectos')
    })
  })
})

// Every route has exactly one home: the module whose rail item a deep link
// lights (moduleKeyFor) is the route's own meta.app, the module its path sits
// under, or Ventas, never two of them at odds, and never Ventas by accident.
describe('routeHomes', async () => {
  beforeAll(() => useStubs('routeHomes'))

  const { default: router } = await import('@/router')

  const { hostedModules, isNeutralModule, moduleKeyFor } = await import(
    '@/composables/muelleShell'
  )

  const { moduleForPath } = await import('@/vendor/muelle-shell/contracts')

  const { ACCOUNT_PAGES, NO_MODULE } = await import('@/utils/shellRoutes')

  const { routeGroup } = await import('@/composables/navModel')

  const { ventasSectionOf } = await import('@/composables/ventasNav')

  const HOSTED = new Set(hostedModules.map((module) => module.key))

  // The shell's own pages outside every module (Mi cuenta, Mi perfil).
  const ACCOUNT = new Set(ACCOUNT_PAGES)

  // Ventas pages no list leads to (reached from a record, a setting or a link):
  // Ventas is their home on purpose. A new route lands here only by choice.
  const VENTAS_WITHOUT_A_LIST = new Set([
    '/',
    '/notes',
    '/notes/view/:viewType?',
    '/scripts',
    '/data-import',
    '/data-import/:importName',
    '/data-import/doctype/:doctype',
    '/ajustes/:slug/:name',
  ])

  const pages = router.getRoutes().filter((route) => !route.redirect)

  describe('every route has exactly one home', () => {
    it('a route’s own module is one the shell hosts, or an account page', () => {
      const strays = pages
        .filter(
          (route) =>
            route.meta?.app &&
            route.meta.app !== NO_MODULE &&
            !HOSTED.has(route.meta.app) &&
            !ACCOUNT.has(route.meta.app),
        )
        .map((route) => `${route.path} → ${route.meta.app}`)
      expect(strays).toEqual([])
    })

    it('its module and the module its path sits under never disagree', () => {
      const torn = pages.flatMap((route) => {
        const byPath = moduleForPath(route.path, hostedModules)?.key
        return route.meta?.app && byPath && byPath !== route.meta.app
          ? [`${route.path}: ${route.meta.app} or ${byPath}`]
          : []
      })
      expect(torn).toEqual([])
    })

    it('a route that names no module is a Ventas page, so a deep link lights Ventas and opens its section', () => {
      const orphans = []
      for (const route of pages) {
        if (route.meta?.app || moduleForPath(route.path, hostedModules))
          continue
        expect(moduleKeyFor({ path: route.path, meta: route.meta })).toBe(
          'ventas',
        )
        if (VENTAS_WITHOUT_A_LIST.has(route.path)) continue
        if (!routeGroup(route.path) || !ventasSectionOf(route.path))
          orphans.push(route.path)
      }
      expect(orphans).toEqual([])
    })

    it('the Ventas pages without a list still exist', () => {
      const paths = new Set(pages.map((route) => route.path))
      expect(
        [...VENTAS_WITHOUT_A_LIST].filter((path) => !paths.has(path)),
      ).toEqual([])
    })

    it('each rail item opens a page of its own module', () => {
      const wrong = hostedModules.flatMap((module) => {
        const to = router.resolve(module.to)
        const page = to.matched.at(-1)
        const home = moduleKeyFor({ path: to.path, meta: to.meta })
        return !page || page.path === '/:invalidpath' || home !== module.key
          ? [`${module.key}: ${module.to} → ${page?.path} (${home})`]
          : []
      })
      expect(wrong).toEqual([])
    })

    it('every accountant power tool and hub shortcut resolves to a real route in router.js', async () => {
      const { ACCOUNTANT_POWER_TOOLS } = await import('@/utils/shellLayout')
      const broken = ACCOUNTANT_POWER_TOOLS.flatMap((tool) => {
        const resolved = router.resolve(tool.to)
        const page = resolved.matched.at(-1)
        return !page ||
          page.path === '/:invalidpath' ||
          resolved.name === 'Invalid Page'
          ? [`${tool.key}: ${tool.to} → ${page?.path}`]
          : []
      })
      expect(broken).toEqual([])
      expect(ACCOUNTANT_POWER_TOOLS.map((tool) => tool.to)).toEqual(
        expect.arrayContaining([
          '/bancos/estados',
          '/bancos/activos',
          '/bancos/monedas',
          '/bancos/consolidacion',
          '/bancos/presupuestos',
          '/bancos/fiscal-mx',
        ]),
      )
      for (const path of [
        '/negocio/modulos',
        '/negocio/integraciones',
        '/negocio/terminales',
        '/negocio/envios',
        '/empezar',
        '/equipo/asistencia',
        '/inventario/valuacion',
        '/manufactura/piso',
        '/proyectos/rentabilidad',
        '/ventas/suscripciones',
      ]) {
        const resolved = router.resolve(path)
        const page = resolved.matched.at(-1)
        expect(page && page.path !== '/:invalidpath', path).toBe(true)
        expect(resolved.name, path).not.toBe('Invalid Page')
      }
    })
  })

  describe('the pages of no module', () => {
    it('the 404 and the refusal boot neutral and light nothing', () => {
      const none = pages.filter((route) => route.meta?.app === NO_MODULE)
      expect(none.map((route) => route.name).sort()).toEqual([
        'Invalid Page',
        'Not Permitted',
      ])
      for (const route of none) {
        expect(isNeutralModule(route.meta.app)).toBe(true)
        expect(moduleKeyFor({ path: route.path, meta: route.meta })).toBe('')
      }
    })
  })

  describe('the account pages', () => {
    it('are one route each (plus the owner’s pages under «Ajustes del negocio»), outside every module and every rail item', () => {
      const account = pages.filter((route) => ACCOUNT.has(route.meta?.app))
      expect(account.map((route) => [route.path, route.meta.app])).toEqual([
        ['/perfil/avisos', 'perfil'],
        ['/negocio/modulos', 'negocio'],
        ['/negocio/avisos', 'negocio'],
        ['/negocio/autonomia', 'negocio'],
        ['/negocio/campos', 'negocio'],
        ['/negocio/app-clientes', 'negocio'],
        ['/negocio/solicitudes-clientes', 'negocio'],
        ['/negocio/terminales', 'negocio'],
        ['/negocio/cobros', 'negocio'],
        ['/negocio/envios', 'negocio'],
        ['/cuenta', 'cuenta'],
        ['/perfil', 'perfil'],
        ['/recibido', 'recibido'],
        ['/negocio', 'negocio'],
      ])
      for (const route of account) {
        expect(moduleForPath(route.path, hostedModules)).toBeNull()
        expect(moduleKeyFor({ path: route.path, meta: route.meta })).toBe(
          route.meta.app,
        )
      }
    })
  })
})

// The page key a frame gives a routed page: path for stableKey pages, the
// split key when a page declares one, the full path otherwise.
describe('routeKey', () => {
  beforeAll(() => useStubs('routeKey'))

  const route = (path, query = {}, meta = {}) => ({
    path,
    fullPath: Object.keys(query).length
      ? `${path}?${new URLSearchParams(query)}`
      : path,
    query,
    meta,
  })

  describe('routeKey', () => {
    it('keeps a stableKey page on its path when only the query changes', () => {
      const a = routeKey(route('/ventas/deal/A', {}, { stableKey: true }))
      const b = routeKey(
        route('/ventas/deal/A', { tab: 'overview' }, { stableKey: true }),
      )
      expect(a).toBe('/ventas/deal/A')
      expect(b).toBe(a)
      expect(
        routeKey(route('/ventas/deal/B', {}, { stableKey: true })),
      ).not.toBe(a)
    })
    it('remounts other pages on their full path', () => {
      expect(routeKey(route('/deals', { view: 'kanban' }))).toBe(
        '/deals?view=kanban',
      )
      expect(routeKey(route('/deals', { view: 'kanban' }))).not.toBe(
        routeKey(route('/deals')),
      )
    })
    it('lets a split page name its own key', () => {
      const meta = { splitKey: (r) => `split:${r.path.split('/')[1]}` }
      expect(routeKey(route('/documentos/facturas/F-1', {}, meta))).toBe(
        'split:documentos',
      )
    })
  })
})

// PROD-4-a: a Ventas route on a refused shell boot goes to Not Permitted, which
// offers sign-in instead of «Pedir acceso» when the server said Guest; once it
// did, every route waits there.
describe('routerSession', async () => {
  beforeAll(() => useStubs('routerSession'))

  const { default: router } = await import('@/router')

  const { resetShellForTests, shellBoot } = await import(
    '@/composables/muelleShell'
  )

  const { resetSessionGuardForTests, sessionEnded } = await import(
    '@/utils/sessionGuard'
  )

  const refusal = () =>
    Object.assign(new Error('not whitelisted'), {
      status: 403,
      exc_type: 'PermissionError',
    })

  const answer = (status, body) => ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  })

  beforeEach(() => {
    localStorage.clear()
    resetShellForTests()
    resetSessionGuardForTests()
    window.muelle_module = 'hoy'
    state.call.mockReset()
    state.call.mockRejectedValue(refusal())
    vi.unstubAllGlobals()
  })

  describe('the door of the unseen customers’ messages', () => {
    const door = () =>
      router.getRoutes().find((route) => route.name === 'Sin ver')
    it('opens the inbox on what waits, or Avisos for whoever has no Ventas', async () => {
      shellBoot.value = { modules: { ventas: { enabled: true } } }
      const inbox = await door().beforeEnter()
      expect(router.resolve(inbox).name).toBe('Inbox')
      expect(inbox.query).toEqual({ sin_ver: '1' })
      shellBoot.value = { modules: { ventas: { enabled: false } } }
      const avisos = await door().beforeEnter()
      expect(router.resolve(avisos).name).toBe('Avisos')
      expect(avisos.query).toBeUndefined()
    })
  })

  describe('the router after a refused shell boot', () => {
    it('Guest: Not Permitted with the route to come back to, and the session marked ended', async () => {
      const fetch = vi.fn(async () => answer(403, {}))
      vi.stubGlobal('fetch', fetch)
      await router.push('/deals?view=list')
      expect(router.currentRoute.value.name).toBe('Not Permitted')
      expect(router.currentRoute.value.query.intended).toBe('/deals?view=list')
      expect(fetch).toHaveBeenCalledWith(
        '/api/method/frappe.auth.get_logged_user',
        expect.objectContaining({ method: 'GET' }),
      )
      expect(sessionEnded.value).toBe(true)
    })

    it('still signed in: Not Permitted as before, the session untouched', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => answer(200, { message: 'ana@example.test' })),
      )
      await router.push('/leads?view=list')
      expect(router.currentRoute.value.name).toBe('Not Permitted')
      expect(sessionEnded.value).toBe(false)
    })

    it('once the session ended, every route waits behind the sign-in, with no boot call', async () => {
      const fetch = vi.fn()
      vi.stubGlobal('fetch', fetch)
      sessionEnded.value = true
      await router.push('/hoy')
      expect(router.currentRoute.value.name).toBe('Not Permitted')
      expect(router.currentRoute.value.query.intended).toBe('/hoy')
      await router.push('/deals?view=group_by')
      expect(router.currentRoute.value.query.intended).toBe(
        '/deals?view=group_by',
      )
      expect(state.call).not.toHaveBeenCalled()
      expect(fetch).not.toHaveBeenCalled()
    })

    it('a signed-in refusal asks who this browser is once', async () => {
      const fetch = vi.fn(async () =>
        answer(200, { message: 'ana@example.test' }),
      )
      vi.stubGlobal('fetch', fetch)
      await router.push('/leads?view=kanban')
      expect(router.currentRoute.value.name).toBe('Not Permitted')
      expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('a server blip is no refusal: the route goes on and nobody asks', async () => {
      const fetch = vi.fn()
      vi.stubGlobal('fetch', fetch)
      state.call.mockRejectedValue(new TypeError('Failed to fetch'))
      await expect(router.push('/deals?view=kanban')).rejects.toThrow(
        'past the shell refusal branch',
      )
      expect(router.currentRoute.value.query.intended).not.toBe(
        '/deals?view=kanban',
      )
      expect(fetch).not.toHaveBeenCalled()
    })
  })

  describe('a link to nowhere', () => {
    const noVentas = {
      user: { name: 'ana@example.test' },
      modules: {
        hoy: { key: 'hoy', enabled: true, capabilities: {} },
        gastos: { key: 'gastos', enabled: true, capabilities: {} },
      },
    }

    it('is the 404 for a worker without Ventas, never a Ventas refusal', async () => {
      state.call.mockResolvedValue(noVentas)
      await router.push('/no-existe-esta-pagina')
      expect(router.currentRoute.value.name).toBe('Invalid Page')
      expect(router.currentRoute.value.path).toBe('/no-existe-esta-pagina')
      expect(state.call).not.toHaveBeenCalled()
    })

    it('at any depth, keeping its words', async () => {
      state.call.mockResolvedValue(noVentas)
      await router.push('/no-existe/esta-tampoco?x=1')
      expect(router.currentRoute.value.name).toBe('Invalid Page')
      expect(router.currentRoute.value.params.invalidpath).toBe(
        'no-existe/esta-tampoco',
      )
      expect(router.currentRoute.value.query).toEqual({ x: '1' })
      expect(state.call).not.toHaveBeenCalled()
    })
  })
})

// The first tap into Ventas moves with what the shell's boot says; the list of
// users arrives behind the page. Only without a boot is the list waited for.
describe('routerBeforeUsers', async () => {
  beforeAll(() => useStubs('routerBeforeUsers'))

  window.installed_apps = ['frappe', 'erpnext', 'crm', 'doco_marketing']

  const { default: router } = await import('@/router')

  const { resetShellForTests } = await import('@/composables/muelleShell')

  const boot = (ventas, user) => ({
    modules: { hoy: { enabled: true }, ventas: { enabled: ventas } },
    user: { name: 'ana@example.test', ...user },
  })

  let listArrives
  const listOf = (role) => {
    state.usersStore.users.fetched = true
    state.usersStore.users.data = { crmUsers: role ? [{ role }] : [] }
    listArrives()
  }

  beforeEach(async () => {
    localStorage.clear()
    resetShellForTests()
    delete window.muelle_shell_boot
    window.muelle_module = 'hoy'
    state.call.mockReset()
    state.loadFrame.mockReset()
    const users = { fetched: false, data: [] }
    users.promise = new Promise((resolve) => (listArrives = resolve))
    const role = () => users.data.crmUsers?.[0]?.role
    state.usersStore = {
      users,
      isCrmUser: () => !!role(),
      isManager: () => role() === 'Sales Manager',
    }
    await router.push('/hoy')
  })

  afterAll(() => {
    delete window.muelle_module
    resetShellForTests()
    localStorage.clear()
  })

  it('opens the Inbox while the list of users is still on its way', async () => {
    state.call.mockResolvedValue(boot(true, { manages_sales: false }))
    await router.push('/ventas')
    expect(router.currentRoute.value.name).toBe('Inbox')
    expect(state.usersStore.users.fetched).toBe(false)
  })

  it('leaves Hoy only when the frame Ventas opens inside is in, never for a blank screen', async () => {
    state.call.mockResolvedValue(boot(true, { manages_sales: false }))
    let frameArrives
    state.loadFrame.mockReturnValue(
      new Promise((resolve) => (frameArrives = resolve)),
    )
    const going = router.push('/ventas')
    await vi.waitFor(() => expect(state.loadFrame).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve))
    expect(router.currentRoute.value.name).toBe('Hoy')
    frameArrives({})
    await going
    expect(router.currentRoute.value.name).toBe('Inbox')
  })

  it('a frame that cannot load holds nobody', async () => {
    state.call.mockResolvedValue(boot(true, { manages_sales: false }))
    state.loadFrame.mockRejectedValue(new TypeError('Failed to fetch'))
    await router.push('/ventas')
    expect(router.currentRoute.value.name).toBe('Inbox')
  })

  it('still refuses who has no Ventas', async () => {
    state.call.mockResolvedValue(boot(false, { manages_sales: false }))
    await router.push('/inbox')
    expect(router.currentRoute.value.name).toBe('Not Permitted')
  })

  it('still refuses a manager’s page to a seller, and opens it to a manager', async () => {
    state.call.mockResolvedValue(boot(true, { manages_sales: false }))
    await router.push('/forms')
    expect(router.currentRoute.value.name).toBe('Not Permitted')
    resetShellForTests()
    state.call.mockResolvedValue(boot(true, { manages_sales: true }))
    await router.push('/forms')
    expect(router.currentRoute.value.name).toBe('Forms')
  })

  it.each([
    ['the boot did not load', () => Promise.reject(new Error('502'))],
    ['the boot is from an older version', async () => boot(true, {})],
  ])('waits for the list when %s, and it decides', async (_why, answer) => {
    state.call.mockImplementation(answer)
    let settled = false
    const going = router.push('/forms').finally(() => (settled = true))
    await vi.waitFor(() => expect(state.call).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve))
    expect(settled).toBe(false)
    listOf('Sales User')
    await going
    expect(router.currentRoute.value.name).toBe('Not Permitted')
  })
})

// The desktop rail's Ventas tile links to /ventas. Since everyone lands on Hoy
// (Home → Hoy), /ventas has its own landing: through the real router it opens
// the Inbox, never Hoy (which carries no Ventas sidebar).
describe('routerVentas', async () => {
  beforeAll(() => useStubs('routerVentas'))

  window.installed_apps = ['frappe', 'erpnext', 'crm', 'doco_marketing']

  const { default: router } = await import('@/router')

  beforeEach(async () => {
    delete window.muelle_module
    await router.push('/hoy')
  })

  describe('the Ventas module home', () => {
    it('/ventas opens the Inbox, not Hoy', async () => {
      await router.push('/ventas')
      expect(router.currentRoute.value.name).toBe('Inbox')
    })

    it('/ (Home) still lands on Hoy', async () => {
      await router.push('/inbox')
      await router.push('/')
      expect(router.currentRoute.value.name).toBe('Hoy')
    })
  })
})

// Ventas › Configuración › Automatizaciones (and Disparadores' link) opens the
// automation workspace itself; the page shows only why it can't.
describe('routerAutomations', async () => {
  beforeAll(() => useStubs('routerAutomations'))

  window.installed_apps = ['frappe', 'erpnext', 'crm', 'doco', 'doco_marketing']

  const { default: router } = await import('@/router')

  const WORKSPACE = '/desk/automatizaciones?view=automatizaciones&dept=sales'

  const leaves = { assign: vi.fn(), replace: vi.fn() }

  beforeEach(async () => {
    delete window.muelle_module
    state.call.mockReset()
    leaves.assign.mockReset()
    leaves.replace.mockReset()
    await router.push('/hoy')
  })

  afterEach(() => vi.unstubAllGlobals())

  // The 13-week page became a horizon of Pronóstico: its old address still works.
  it('the old 13-week address lands on Pronóstico’s 13 weeks, on the same company', async () => {
    await router.push('/bancos/flujo-13-semanas?empresa=Tienda%20Sur')
    const { name, path, query } = router.currentRoute.value
    expect([name, path]).toEqual(['TuDinero', '/bancos/pronostico'])
    expect(query).toEqual({ empresa: 'Tienda Sur', dias: '90' })
  })

  // What the team paid has one home, Gastos: Asistencia's old view leads there.
  it('Asistencia’s old expenses address lands on Gastos › De empleados', async () => {
    await router.push('/equipo/asistencia?vista=gastos')
    const { name, query } = router.currentRoute.value
    expect(name).toBe('Gastos')
    expect(query).toEqual({ segment: 'empleados', chip: 'todos' })
    await router.push('/equipo/asistencia?vista=turnos')
    expect(router.currentRoute.value.fullPath).toBe(
      '/equipo/asistencia?vista=turnos',
    )
  })

  describe('the Automatizaciones row', () => {
    it('opens the workspace in one tap, coming back to where the worker was', async () => {
      state.call.mockResolvedValue({
        available: true,
        workspace_url: WORKSPACE,
      })
      vi.stubGlobal('location', { ...window.location, ...leaves })
      await router.push('/disparadores')
      await router.push('/automations')
      expect(state.call).toHaveBeenCalledWith(
        'crm.api.automation_workspace.get_context',
        {
          reference_doctype: undefined,
          reference_name: undefined,
          return_to: '/crm/disparadores',
        },
      )
      expect(leaves.assign).toHaveBeenCalledWith(WORKSPACE)
      expect(router.currentRoute.value.name).toBe('Disparadores')
    })

    it('keeps a deal’s source and return for the workspace', async () => {
      state.call.mockResolvedValue({
        available: true,
        workspace_url: WORKSPACE,
      })
      vi.stubGlobal('location', { ...window.location, ...leaves })
      await router.push({
        name: 'Automations',
        query: {
          reference_doctype: 'CRM Deal',
          reference_name: 'DEAL-1',
          return_to: '/crm/deals/DEAL-1',
        },
      })
      expect(state.call.mock.calls[0][1]).toEqual({
        reference_doctype: 'CRM Deal',
        reference_name: 'DEAL-1',
        return_to: '/crm/deals/DEAL-1',
      })
      expect(leaves.assign).toHaveBeenCalledWith(WORKSPACE)
    })

    it('shows the page when the workspace is not there, and never leaves for another site', async () => {
      state.call.mockResolvedValueOnce({
        available: false,
        reason: 'not_installed',
      })
      await router.push('/automations')
      expect(router.currentRoute.value.name).toBe('Automations')
      // The page draws its guard from this read instead of asking again.
      expect(state.call).toHaveBeenCalledOnce()
      expect(takeWorkspaceRead('/automations')).toMatchObject({
        returnTo: '/crm/hoy',
        context: { available: false, reason: 'not_installed' },
      })
      state.call.mockResolvedValueOnce({
        available: true,
        workspace_url: 'https://evil.invalid/',
      })
      vi.stubGlobal('location', { ...window.location, ...leaves })
      await router.push('/hoy')
      await router.push('/automations')
      expect(router.currentRoute.value.name).toBe('Automations')
      expect(leaves.assign).not.toHaveBeenCalled()
    })

    it('leaves a phone on the desktop-only guard, with no call', async () => {
      vi.stubGlobal('innerWidth', 412)
      await router.push('/automations')
      expect(router.currentRoute.value.name).toBe('Automations')
      expect(state.call).not.toHaveBeenCalled()
    })
  })

  // In its own router: the capabilities answer once per page load.
  describe('/bancos/fiscal-mx', () => {
    const apps = window.installed_apps
    async function freshRouter(installed) {
      vi.resetModules()
      window.installed_apps = installed
      const own = (await import('@/router')).default
      vi.stubGlobal('location', { ...window.location, ...leaves })
      return own
    }
    afterEach(() => {
      window.installed_apps = apps
      vi.resetModules()
    })
    const HREF = '/contador'

    it('opens Contador, and leaves no entry behind on a first load', async () => {
      const own = await freshRouter([...apps, 'erpnext_mexico_compliance'])
      own.push('/bancos/fiscal-mx').catch(() => {})
      await vi.waitFor(() => expect(leaves.replace).toHaveBeenCalledWith(HREF))
      expect(leaves.assign).not.toHaveBeenCalled()
      await own.push('/hoy')
      await own.push('/bancos/fiscal-mx')
      expect(leaves.assign).toHaveBeenCalledWith(HREF)
      expect(own.currentRoute.value.name).toBe('Hoy')
    })

    it('lands on Bancos where Contador is not installed', async () => {
      const own = await freshRouter(apps)
      await own.push('/bancos/fiscal-mx')
      expect(own.currentRoute.value.name).toBe('Bancos')
      expect(leaves.assign).not.toHaveBeenCalled()
      expect(leaves.replace).not.toHaveBeenCalled()
    })
  })

  describe('the retired persona wizard', () => {
    it('/onboarding lands on Hoy', async () => {
      await router.push('/inbox')
      await router.push('/onboarding')
      expect(router.currentRoute.value.name).toBe('Hoy')
    })
  })
})

// The arrow's second case: a page opened from another page of this origin goes back to that page.
describe('historyBack', () => {
  beforeAll(() => useStubs('historyBack'))

  const HERE = { origin: 'https://muelle.test', historyLength: 3 }

  const from = (referrer, extra) =>
    canReturnToReferrer({ ...HERE, referrer, ...extra })

  describe('canReturnToReferrer', () => {
    it('goes back to the page of this origin that opened this one', () => {
      expect(from('https://muelle.test/desk')).toBe(true)
    })
    it('has no referrer for a typed address or a bookmark', () => {
      expect(from('')).toBe(false)
    })
    it('does not go back in a window with one entry (opened from a page)', () => {
      expect(from('https://muelle.test/desk', { historyLength: 1 })).toBe(false)
    })
    it('does not go back to another site', () => {
      expect(from('https://mail.example.com/inbox')).toBe(false)
    })
    it('does not go back to the sign-in step', () => {
      expect(from('https://muelle.test/login?redirect-to=/crm/impresion')).toBe(
        false,
      )
    })
  })
})

// Edge swipe-back: start band, trigger distance, vertical-drift cancel,
// OS edge-gesture dead zone (iOS double-pop mitigation).
describe('swipeBack', () => {
  beforeAll(() => useStubs('swipeBack'))

  const t = (x, y) => ({ touches: [{ clientX: x, clientY: y }] })

  describe('swipeBack', () => {
    let back
    beforeEach(() => {
      back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
      back.mockClear()
    })

    it('fires history.back on a rightward edge swipe past 72px', () => {
      swipeBackHandlers.touchstart(t(20, 300))
      swipeBackHandlers.touchmove(t(100, 305))
      expect(back).toHaveBeenCalledTimes(1)
      swipeBackHandlers.touchend()
    })

    it('fires only once per gesture', () => {
      swipeBackHandlers.touchstart(t(20, 300))
      swipeBackHandlers.touchmove(t(100, 305))
      swipeBackHandlers.touchmove(t(200, 305))
      expect(back).toHaveBeenCalledTimes(1)
    })

    it('ignores swipes starting outside the edge band (>40px)', () => {
      swipeBackHandlers.touchstart(t(60, 300))
      swipeBackHandlers.touchmove(t(200, 300))
      expect(back).not.toHaveBeenCalled()
    })

    it('ignores the OS edge-gesture dead zone (<14px)', () => {
      swipeBackHandlers.touchstart(t(5, 300))
      swipeBackHandlers.touchmove(t(150, 300))
      expect(back).not.toHaveBeenCalled()
    })

    it('cancels on vertical drift (scroll wins)', () => {
      swipeBackHandlers.touchstart(t(20, 300))
      swipeBackHandlers.touchmove(t(60, 380)) // 80px vertical drift before trigger
      swipeBackHandlers.touchmove(t(160, 380))
      expect(back).not.toHaveBeenCalled()
    })

    it('short swipes below the 72px trigger do nothing', () => {
      swipeBackHandlers.touchstart(t(20, 300))
      swipeBackHandlers.touchmove(t(80, 300)) // dx = 60
      swipeBackHandlers.touchend()
      expect(back).not.toHaveBeenCalled()
    })
  })
})

// Record pages opened in the shell join the palette's Recientes (the
// awesomebar's recent pages): paths in this tab, references in the palette.
describe('visited', () => {
  beforeAll(() => useStubs('visited'))

  beforeEach(() => {
    sessionStorage.clear()
    localStorage.clear()
  })

  describe('noteVisit keeps record pages only', () => {
    it('a contact, a deal, a document and a product; never a list, a new form or another page', () => {
      for (const path of [
        '/hoy',
        '/contactos',
        '/contactos/customer/Juan%20P%C3%A9rez?tab=actividad',
        '/ventas/deal/CRM-DEAL-2026-00012',
        '/documentos/facturas',
        '/documentos/facturas/ACC-SINV-2026-00058',
        '/documentos/facturas/nuevo',
        '/documentos/tipo/Employee',
        '/documentos/tipo/Employee/HR-EMP-00007',
        '/inventario/movimientos',
        '/productos/SKU-1',
        '/productos/SKU-1/ajustes',
        '/pendientes/todo/abc',
      ])
        noteVisit(path)
      expect(takeVisits()).toEqual([
        '/contactos/customer/Juan%20P%C3%A9rez',
        '/ventas/deal/CRM-DEAL-2026-00012',
        '/documentos/facturas/ACC-SINV-2026-00058',
        '/documentos/tipo/Employee/HR-EMP-00007',
        '/productos/SKU-1',
      ])
      // Taken once.
      expect(takeVisits()).toEqual([])
    })

    it('a page opened again moves to the end; twelve are kept; the page on screen waits', () => {
      for (let i = 0; i < 15; i += 1) noteVisit(`/productos/SKU-${i}`)
      noteVisit('/productos/SKU-5')
      const here = '/productos/SKU-14'
      const taken = takeVisits(`${here}?tab=1`)
      expect(taken).toHaveLength(11)
      expect(taken.at(-1)).toBe('/productos/SKU-5')
      expect(taken).not.toContain(here)
      expect(taken).not.toContain('/productos/SKU-0')
      // Once the worker leaves it, it is somewhere to go back to.
      expect(takeVisits('/hoy')).toEqual([here])
    })

    it('unreadable storage is an empty log', () => {
      noteVisit('/productos/SKU-1')
      const [key] = Object.keys(sessionStorage)
      sessionStorage.setItem(key, '{not json')
      expect(takeVisits()).toEqual([])
    })
  })

  describe('a visited page as a recent reference', () => {
    it.each([
      [
        '/contactos/customer/Juan%20P%C3%A9rez',
        { source: 'customer', name: 'Juan Pérez' },
      ],
      [
        '/ventas/deal/CRM-DEAL-2026-00012',
        { source: 'deal', name: 'CRM-DEAL-2026-00012' },
      ],
      [
        '/documentos/facturas/ACC-SINV-2026-00058',
        { doctype: 'Sales Invoice', name: 'ACC-SINV-2026-00058' },
      ],
      [
        '/documentos/tipo/Employee/HR-EMP-00007',
        { doctype: 'Employee', name: 'HR-EMP-00007' },
      ],
      ['/productos/SKU-1', { doctype: 'Item', name: 'SKU-1' }],
    ])('%s', (path, record) => {
      expect(visitedRef(path)).toMatchObject({ href: path, record })
    })

    it('a list, a new form, an unknown slug or a broken address is none', () => {
      for (const path of [
        '/documentos/facturas',
        '/documentos/facturas/nuevo',
        '/documentos/no-such-list/X-1',
        '/documentos/tipo/Employee',
        '/contactos/customer/%E0%A4%A',
        '/hoy',
        '',
      ])
        expect(visitedRef(path), path).toBeNull()
    })

    it('joins Recientes newest first, once each, with what the palette opened', () => {
      const picked = [
        {
          id: 'documentos:Sales Invoice:ACC-SINV-2026-00058',
          href: '/documentos/facturas/ACC-SINV-2026-00058',
          record: { doctype: 'Sales Invoice', name: 'ACC-SINV-2026-00058' },
        },
      ]
      const next = recentWithVisits(picked, [
        '/productos/SKU-1',
        '/documentos/facturas/ACC-SINV-2026-00058',
        '/ventas/deal/D-1',
        '/hoy',
      ])
      expect(next.map((ref) => ref.href)).toEqual([
        '/ventas/deal/D-1',
        '/documentos/facturas/ACC-SINV-2026-00058',
        '/productos/SKU-1',
      ])
      // References only: no title is stored.
      for (const ref of next)
        expect(Object.keys(ref).sort()).toEqual(['href', 'id', 'record'])
    })
  })
})

describe('moduleBoot', () => {
  beforeAll(() => useStubs('moduleBoot'))

  beforeEach(() => {
    // currentScope() reads the page boot's scope and the user cookie.
    window.site_name = 'muelle.test'
    window.shell_scope = 'abc123'
    document.cookie = 'user_id=ana%40example.test'
    localStorage.clear()
  })

  const deferred = () => {
    let resolve, reject
    const promise = new Promise((yes, no) => {
      resolve = yes
      reject = no
    })
    return { promise, resolve, reject }
  }

  const flush = () => new Promise((done) => setTimeout(done))

  describe('a module boot is kept like the shell boot', () => {
    it('a first visit waits for the server and keeps its answer', async () => {
      const fetch = vi.fn().mockResolvedValue({ enabled: true, can_buy: true })
      const { boot, load } = createModuleBoot('compras', fetch)
      await expect(load()).resolves.toEqual({ enabled: true, can_buy: true })
      expect(boot.value).toEqual({ enabled: true, can_buy: true })
      expect(readCachedList('boot:compras')).toEqual({
        enabled: true,
        can_buy: true,
      })
      // The same page load asks once.
      await load()
      expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('a fresh visit answers from the saved copy while the server answers', async () => {
      writeCachedList('boot:compras', { enabled: true, can_buy: false })
      const server = deferred()
      const fetch = vi.fn(() => server.promise)
      const { boot, load } = createModuleBoot('compras', fetch)
      await expect(load()).resolves.toEqual({ enabled: true, can_buy: false })
      expect(fetch).toHaveBeenCalledTimes(1)
      server.resolve({ enabled: true, can_buy: true })
      await flush()
      expect(boot.value).toEqual({ enabled: true, can_buy: true })
      expect(readCachedList('boot:compras')).toEqual({
        enabled: true,
        can_buy: true,
      })
      await load()
      expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('a refusal drops the copy and shows the module as unavailable', async () => {
      writeCachedList('boot:gastos', { enabled: true })
      const fetch = vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error('no'), { exc_type: 'PermissionError' }),
        )
      const { boot, load } = createModuleBoot('gastos', fetch)
      await load()
      await flush()
      expect(boot.value).toEqual({ enabled: false, failed: true })
      expect(readCachedList('boot:gastos')).toBeNull()
    })

    it('offline keeps the saved copy; without one the page sees the failure', async () => {
      writeCachedList('boot:equipo', { enabled: true })
      const offline = Object.assign(new Error('offline'), { offline: true })
      const kept = createModuleBoot('equipo', () => Promise.reject(offline))
      await kept.load()
      await flush()
      expect(kept.boot.value).toEqual({ enabled: true })
      expect(readCachedList('boot:equipo')).toEqual({ enabled: true })

      const fresh = createModuleBoot(
        'productos',
        () => Promise.reject(Object.assign(offline, { messages: ['Sin red'] })),
        {
          failed: (error) => ({
            enabled: false,
            failed: true,
            reason: error.messages.join(' '),
          }),
        },
      )
      await expect(fresh.load()).resolves.toEqual({
        enabled: false,
        failed: true,
        reason: 'Sin red',
      })
    })

    it('a retry waits for the server even with a copy on screen', async () => {
      writeCachedList('boot:manual', { enabled: false })
      const fetch = vi.fn().mockResolvedValue({ enabled: true })
      const { load } = createModuleBoot('manual', fetch)
      await expect(load({ refresh: true })).resolves.toEqual({ enabled: true })
    })

    it('another user never sees the copy', async () => {
      writeCachedList('boot:cobranza', { enabled: true })
      document.cookie = 'user_id=beto%40example.test'
      const server = deferred()
      const { load } = createModuleBoot('cobranza', () => server.promise)
      const answer = load()
      server.resolve({ enabled: false })
      await expect(answer).resolves.toEqual({ enabled: false })
    })

    it('a blank answer stands in with the module default', async () => {
      const { load } = createModuleBoot(
        'captura',
        () => Promise.resolve(null),
        {
          empty: { targets: {} },
        },
      )
      await expect(load()).resolves.toEqual({ targets: {} })
      expect(readCachedList('boot:captura')).toBeNull()
    })
  })
})

describe('legacyOverlays', () => {
  beforeAll(() => useStubs('legacyOverlays'))

  // frappe-ui 1.0.2 drops these beta.29 surfaces silently (docs/FRAPPE_UI_1.md §6);
  // the scanner keeps them from creeping back. The fixture proves it still bites.
  const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-overlays-'))

  afterAll(() => fs.rmSync(fixtureDir, { recursive: true, force: true }))

  describe('legacy frappe-ui overlay surfaces', () => {
    it('finds none under src/', () => {
      const found = scan([path.resolve(__dirname, '../../src')])
      expect(found.map((f) => `${f.file}:${f.line} ${f.what}`)).toEqual([])
    })

    it('still flags each beta.29 surface in a fixture', () => {
      fs.writeFileSync(
        path.join(fixtureDir, 'Legacy.vue'),
        `<template>
  <Dialog ref="dlg" :options="{ title: 'x' }" :disableOutsideClickToClose="busy">
    <template #body-content>hi</template>
  </Dialog>
  <Popover placement="bottom-end" v-model:show="open">
    <template #target="{ togglePopover }"><button @click="togglePopover" /></template>
  </Popover>
  <Tooltip text="t" placement="right" :hover-delay="1"><span /></Tooltip>
  <HoverCard :hover-delay="0.5"><span /></HoverCard>
  <Dropdown :options="[]" placement="right" />
  <DatePicker v-model="d"><template #suffix="{ togglePopover }"><i /></template></DatePicker>
  <Link doctype="X"><template #target="{ togglePopover }"><b /></template></Link>
</template>
<script setup>
function closeIt() { dlg.value.close() }
</script>
`,
      )
      const what = scan([fixtureDir]).map((f) => f.what)
      expect(what).toEqual([
        'Dialog :options → flat props',
        'Dialog disableOutsideClickToClose → dismissible',
        'Dialog #body-content (legacy slot)',
        'Popover placement → side / align',
        'Popover v-model:show → v-model:open',
        'Popover #target (legacy slot)',
        'Popover #target reads { togglePopover } (1.0.2 passes { open, close, setOpen })',
        'Tooltip placement → side / align',
        'Tooltip hover-delay 1 is in seconds (1.0.2 takes ms)',
        'HoverCard hover-delay 0.5 is in seconds (1.0.2 takes ms)',
        'Dropdown placement → side / align',
        'DatePicker #suffix reads { togglePopover } (1.0.2 passes { open, close, setOpen })',
        'Dialog ref dlg.close() (1.0.2 exposes nothing; drive v-model:open)',
      ])
    })
  })
})

describe('keyboard', () => {
  beforeAll(() => useStubs('keyboard'))

  function viewport(inner, visual, width = 390) {
    Object.defineProperty(window, 'innerHeight', {
      value: inner,
      configurable: true,
    })
    Object.defineProperty(window, 'innerWidth', {
      value: width,
      configurable: true,
    })
    Object.defineProperty(window, 'visualViewport', {
      value: { height: visual, addEventListener() {} },
      configurable: true,
    })
  }

  describe('on-screen keyboard', () => {
    afterEach(() => (keyboardCramps.value = keyboardOpen.value = false))

    // A tablet lying down keeps about 110 px over its keyboard; a phone upright, half.
    it.each([
      ['a tablet lying down', 1006, 460, 109, true],
      ['a tablet upright', 601, 865, 548, false],
      ['a phone upright', 360, 704, 378, false],
    ])('%s', (_device, width, tall, left, cramped) => {
      viewport(tall, tall, width)
      expect(measureKeyboard()).toBe(false)
      viewport(left, left, width)
      expect(measureKeyboard()).toBe(true)
      expect(keyboardCramps.value).toBe(cramped)
      viewport(tall, tall, width)
      measureKeyboard()
      expect(keyboardCramps.value).toBe(false)
    })

    it('opens when the content resizes with the keyboard (resizes-content)', () => {
      viewport(844, 844)
      expect(measureKeyboard()).toBe(false)
      // innerHeight shrinks together with the visual viewport
      viewport(480, 480)
      expect(measureKeyboard()).toBe(true)
      viewport(844, 844)
      expect(measureKeyboard()).toBe(false)
    })

    it('opens when only the visual viewport shrinks (older browsers)', () => {
      viewport(844, 844)
      measureKeyboard()
      viewport(844, 470)
      expect(measureKeyboard()).toBe(true)
    })

    it('a rotation starts a new baseline instead of reading as a keyboard', () => {
      viewport(844, 844)
      measureKeyboard()
      viewport(390, 390, 844)
      expect(measureKeyboard()).toBe(false)
    })
  })
})
