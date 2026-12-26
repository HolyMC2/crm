import { ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  NATIVE_PALETTE_PLACES,
  canManageBusiness,
  nativeHrefAllowed,
  nativePlaceAllowed,
  nativePlaceScore,
  nativePlaces,
  searchNativePlaces,
} from '@/utils/nativePlacesPalette'
import { assistantOn } from '@/components/assistant/assistantDoor'
import { SETTINGS_DOORS, settingsDoors } from '@/components/shell/settingsDoors'
import { ACCOUNTANT_POWER_TOOLS } from '@/utils/shellLayout'
import {
  createShellProviders,
  orderPaletteSections,
  resolveRecent,
} from '@/utils/shellPalette'
import {
  federatedSearch,
  groupPaletteItems,
  parsePaletteQuery,
  providersFor,
} from '@/vendor/muelle-shell/contracts'

vi.mock('frappe-ui', async () =>
  (await import('../../tests/unit/helpers/frappeUi.js')).frappeUi([
    'call',
    'getConfig',
    'setConfig',
    'toast',
  ]),
)

const apps = vi.hoisted(() => ({ list: [] }))
vi.mock('@/utils/crmCapabilities', async (original) => ({
  ...(await original()),
  hasApp: (app) => apps.list.includes(app),
}))
const screen = vi.hoisted(() => ({ width: null }))
vi.mock('@/composables/breakpoint', async () => {
  const { computed, ref } = await import('vue')
  screen.width = ref(1440)
  return {
    isMobile: computed(() => screen.width.value < 640),
    isNarrow: computed(() => screen.width.value < 768),
    isWide: computed(() => screen.width.value >= 1024),
  }
})
beforeEach(() => {
  apps.list = ['erpnext_mexico_compliance']
  screen.width.value = 1440
  assistantOn.value = null
})

const EXPECTED_ROUTES = [
  '/bancos/estados',
  '/bancos/auxiliar',
  '/bancos/pronostico',
  '/bancos/polizas',
  '/bancos/cierre',
  '/bancos/activos',
  '/bancos/monedas',
  '/bancos/consolidacion',
  '/bancos/presupuestos',
  '/bancos/fiscal-mx',
  '/equipo/asistencia',
  '/equipo/prenomina',
  '/compras/comparar',
  '/inventario/valuacion',
  '/inventario/calidad',
  '/ventas/suscripciones',
  '/ventas/ciclo',
  '/productos/precios?vista=reglas',
  '/productos/parado',
  '/proyectos/rentabilidad',
  '/manufactura/piso',
  '/negocio',
  '/negocio/modulos',
  '/negocio/integraciones',
  '/negocio/terminales',
  '/negocio/envios',
  '/negocio/avisos',
  '/tiendas',
  '/disparadores',
  '/automatizaciones/webhooks',
  '/asistente/herramientas',
  '/asistente/avisos',
  '/asistente/clientes',
  '/impresion',
  '/scripts',
  '/empezar',
]

function makeBoot({ modules = [], user = {} } = {}) {
  return {
    user: {
      name: 'ana@example.test',
      full_name: 'Ana López',
      ...user,
    },
    modules: Object.fromEntries(
      modules.map((key) => [
        key,
        { key, enabled: true, capabilities: { read: true } },
      ]),
    ),
  }
}

const fullOwnerBoot = ({ hr = true } = {}) => {
  const boot = makeBoot({
    modules: [
      'hoy',
      'bancos',
      'compras',
      'equipo',
      'inventario',
      'ventas',
      'productos',
      'proyectos',
    ],
    user: { is_admin: true, nav_role: 'dueno' },
  })
  boot.modules.equipo.capabilities.hr = hr
  return boot
}

describe('nativePlacesPalette', () => {
  it('indexes all 36 native and admin routes and the two doors that open otherwise, with unique ids, ir_a group and lucide icons', () => {
    const routes = NATIVE_PALETTE_PLACES.map((entry) => entry.href).filter(
      Boolean,
    )
    expect(routes).toHaveLength(36)
    expect(new Set(routes)).toEqual(new Set(EXPECTED_ROUTES))

    const ids = NATIVE_PALETTE_PLACES.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(38)

    const items = nativePlaces(fullOwnerBoot())
    expect(items).toHaveLength(38)
    // Ventas' settings open over Ventas; the Desk is another page.
    expect(
      items
        .filter((item) => !item.href)
        .map(({ id, action, desk }) => [id, action, desk]),
    ).toEqual([
      ['negocio.ventas', 'sales-settings', undefined],
      ['negocio.administracion', undefined, '/desk'],
    ])
    for (const item of items) {
      expect(item.group).toBe('ir_a')
      expect(item.icon).toMatch(/^lucide-[a-z0-9-]+$/)
      expect(item.title.length).toBeGreaterThan(3)
      expect(item.keywords.length).toBeGreaterThan(5)
    }
  })

  it.each([
    ['estado de resultados', '/bancos/estados'],
    ['balance', '/bancos/estados'],
    ['auxiliar', '/bancos/auxiliar'],
    ['libro mayor', '/bancos/auxiliar'],
    ['flujo', '/bancos/pronostico'],
    ['13 semanas', '/bancos/pronostico'],
    ['flujo', '/bancos/estados'],
    ['polizas', '/bancos/polizas'],
    ['cierre', '/bancos/cierre'],
    ['activos', '/bancos/activos'],
    ['depreciacion', '/bancos/activos'],
    ['monedas', '/bancos/monedas'],
    ['tipo de cambio', '/bancos/monedas'],
    ['fx', '/bancos/monedas'],
    ['consolidacion', '/bancos/consolidacion'],
    ['presupuestos', '/bancos/presupuestos'],
    ['fiscal', '/bancos/fiscal-mx'],
    ['diot', '/bancos/fiscal-mx'],
    ['cfdi', '/bancos/fiscal-mx'],
    ['nomina', '/bancos/fiscal-mx'],
    ['69-b', '/bancos/fiscal-mx'],
    ['imss', '/bancos/fiscal-mx'],
    ['asistencia', '/equipo/asistencia'],
    ['reloj', '/equipo/asistencia'],
    ['nomina', '/equipo/prenomina'],
    ['prenómina', '/equipo/prenomina'],
    ['sueldos', '/equipo/prenomina'],
    ['comparar', '/compras/comparar'],
    ['cotizaciones', '/compras/comparar'],
    ['valuacion', '/inventario/valuacion'],
    ['costos', '/inventario/valuacion'],
    ['calidad', '/inventario/calidad'],
    ['lotes', '/inventario/calidad'],
    ['suscripciones', '/ventas/suscripciones'],
    ['mrr', '/ventas/suscripciones'],
    ['ciclo', '/ventas/ciclo'],
    ['descuentos', '/productos/precios?vista=reglas'],
    ['simulador', '/productos/precios?vista=reglas'],
    ['parado', '/productos/parado'],
    ['liquidar', '/productos/parado'],
    ['remate', '/productos/parado'],
    ['proyectos', '/proyectos/rentabilidad'],
    ['horas', '/proyectos/rentabilidad'],
    ['manufactura', '/manufactura/piso'],
    ['produccion', '/manufactura/piso'],
    ['terminales', '/negocio/terminales'],
    ['clip', '/negocio/terminales'],
    ['point', '/negocio/terminales'],
    ['integraciones', '/negocio/integraciones'],
    ['webhooks', '/automatizaciones/webhooks'],
    ['mcp', '/negocio/integraciones'],
    ['modulos', '/negocio/modulos'],
    ['giro', '/negocio/modulos'],
    ['ajustes del negocio', '/negocio'],
    ['configuracion', '/negocio'],
    ['impresion', '/impresion'],
    ['disparadores', '/disparadores'],
    ['tiendas', '/tiendas'],
    ['sucursales', '/tiendas'],
    ['herramientas del asistente', '/asistente/herramientas'],
    ['avisos del asistente', '/asistente/avisos'],
    ['avisos del equipo', '/negocio/avisos'],
    ['asistente para clientes', '/asistente/clientes'],
    ['scripts', '/scripts'],
    ['empezar', '/empezar'],
    ['onboarding', '/empezar'],
  ])('resolves keyword «%s» to %s', (term, expectedHref) => {
    const matches = searchNativePlaces(term, fullOwnerBoot())
    expect(matches.map((item) => item.href)).toContain(expectedHref)
  })

  it('matches accent-insensitively and regardless of token order or casing', () => {
    const boot = fullOwnerBoot()
    expect(searchNativePlaces('PÓLIZAS', boot).map((i) => i.href)).toContain(
      '/bancos/polizas',
    )
    expect(
      searchNativePlaces('valuación inventario', boot).map((i) => i.href),
    ).toContain('/inventario/valuacion')
    expect(
      searchNativePlaces('cambio tipo', boot).map((i) => i.href),
    ).toContain('/bancos/monedas')
    expect(
      searchNativePlaces('consolidación financiera', boot).map((i) => i.href),
    ).toContain('/bancos/consolidacion')
    expect(
      searchNativePlaces('producción piso', boot).map((i) => i.href),
    ).toContain('/manufactura/piso')
    expect(
      searchNativePlaces('módulos giro', boot).map((i) => i.href),
    ).toContain('/negocio/modulos')
    expect(
      searchNativePlaces('nómina diot', boot).map((i) => i.href),
    ).toContain('/bancos/fiscal-mx')
    expect(
      searchNativePlaces('período cierre', boot).map((i) => i.href),
    ).toContain('/bancos/cierre')
  })

  it('never exposes accounting, operational or admin places without access', () => {
    expect(nativePlaces(null)).toEqual([])
    expect(nativePlaces(undefined)).toEqual([])
    expect(nativePlaces(makeBoot())).toEqual([])

    const sellerBoot = makeBoot({
      modules: ['hoy', 'ventas'],
      user: { is_admin: false, nav_role: 'vendedor' },
    })
    expect(canManageBusiness(sellerBoot)).toBe(false)
    expect(nativePlaces(sellerBoot).map((item) => item.id)).toEqual([
      'ventas.suscripciones',
      'ventas.ciclo',
      'negocio.ventas',
    ])

    const accountantBoot = makeBoot({
      modules: ['hoy', 'bancos'],
      user: { is_admin: false, nav_role: 'contador' },
    })
    const accountantRoutes = nativePlaces(accountantBoot).map((i) => i.href)
    expect(accountantRoutes).toEqual([
      '/bancos/estados',
      '/bancos/auxiliar',
      '/bancos/pronostico',
      '/bancos/polizas',
      '/bancos/cierre',
      '/bancos/activos',
      '/bancos/monedas',
      '/bancos/consolidacion',
      '/bancos/presupuestos',
      '/bancos/fiscal-mx',
    ])
    expect(accountantRoutes).not.toContain('/negocio')
    expect(accountantRoutes).not.toContain('/negocio/integraciones')
    expect(accountantRoutes).not.toContain('/negocio/modulos')
    expect(accountantRoutes).not.toContain('/negocio/terminales')
    expect(accountantRoutes).not.toContain('/negocio/envios')
    expect(accountantRoutes).not.toContain('/negocio/avisos')
    expect(accountantRoutes).not.toContain('/tiendas')
    expect(accountantRoutes).not.toContain('/disparadores')
    expect(accountantRoutes).not.toContain('/asistente/herramientas')
    expect(accountantRoutes).not.toContain('/asistente/avisos')
    expect(accountantRoutes).not.toContain('/asistente/clientes')
    expect(accountantRoutes).not.toContain('/impresion')
    expect(accountantRoutes).not.toContain('/scripts')
    expect(accountantRoutes).not.toContain('/empezar')
    expect(accountantRoutes).not.toContain('/equipo/asistencia')
    expect(accountantRoutes).not.toContain('/inventario/valuacion')
    expect(accountantRoutes).not.toContain('/manufactura/piso')
    expect(accountantRoutes).not.toContain('/proyectos/rentabilidad')
  })

  it('grants business settings and onboarding to owners (nav_role dueno) or admins, keeping admin-only routes gated', () => {
    const duenoBoot = makeBoot({
      modules: ['hoy'],
      user: { is_admin: false, nav_role: 'dueno' },
    })
    expect(canManageBusiness(duenoBoot)).toBe(true)
    expect(nativePlaces(duenoBoot).map((i) => i.href)).toEqual([
      '/negocio',
      '/negocio/modulos',
      '/negocio/integraciones',
      '/negocio/terminales',
      '/negocio/envios',
      '/negocio/avisos',
      '/tiendas',
      '/disparadores',
      '/automatizaciones/webhooks',
      '/asistente/herramientas',
      '/asistente/avisos',
      '/asistente/clientes',
      '/empezar',
    ])

    const adminWithoutHoy = makeBoot({
      modules: [],
      user: { is_admin: true },
    })
    const adminPlaces = nativePlaces(adminWithoutHoy)
    expect(adminPlaces.at(-1).desk).toBe('/desk')
    expect(adminPlaces.slice(0, -1).map((i) => i.href)).toEqual([
      '/negocio',
      '/negocio/modulos',
      '/negocio/integraciones',
      '/negocio/terminales',
      '/negocio/envios',
      '/negocio/avisos',
      '/tiendas',
      '/disparadores',
      '/automatizaciones/webhooks',
      '/asistente/herramientas',
      '/asistente/avisos',
      '/asistente/clientes',
      '/impresion',
      '/scripts',
    ])
  })

  // One list of doors feeds Más, the account menu and ⌘K (settingsDoors.js).
  describe('the settings doors', () => {
    const OWNER = [
      'negocio',
      'tiendas',
      'disparadores',
      'avisos-equipo',
      'herramientas',
      'avisos-asistente',
      'asistente-clientes',
    ]
    const doors = (boot) => settingsDoors(boot).map((door) => door.key)
    const inPalette = (boot) => {
      const shown = nativePlaces(boot).map((item) => item.id)
      return NATIVE_PALETTE_PLACES.filter(
        (entry) => entry.door && shown.includes(entry.id),
      ).map((entry) => entry.door.key)
    }

    it('every door is in the palette', () => {
      expect(
        NATIVE_PALETTE_PLACES.filter((entry) => entry.door)
          .map((entry) => entry.door.key)
          .sort(),
      ).toEqual(SETTINGS_DOORS.map((door) => door.key).sort())
    })

    it.each([
      ['the owner’s class', { nav_role: 'dueno' }, [], false, OWNER],
      [
        'who arranges the team while their module names their bar',
        { nav_role: 'inmobiliaria', arranges_team: true },
        [],
        false,
        OWNER,
      ],
      [
        'an administrator',
        { is_admin: true },
        ['ventas'],
        false,
        [...OWNER, 'impresion', 'ventas', 'scripts', 'administracion'],
      ],
      [
        'a cashier with Ventas',
        { nav_role: 'cajero' },
        ['ventas'],
        false,
        ['ventas'],
      ],
      [
        'a cashier with the assistant',
        { nav_role: 'cajero' },
        [],
        true,
        ['avisos-asistente'],
      ],
      ['a stock worker', { nav_role: 'almacen' }, [], false, []],
    ])(
      'for %s, the menus and ⌘K offer the same',
      (_who, user, modules, assistant, expected) => {
        assistantOn.value = assistant
        const boot = makeBoot({ modules, user })
        expect(doors(boot).sort()).toEqual([...expected].sort())
        expect(inPalette(boot).sort()).toEqual([...expected].sort())
      },
    )

    it('a phone never offers the Desk nor Scripts, a narrow window not Scripts', () => {
      const admin = makeBoot({ user: { is_admin: true } })
      screen.width.value = 412
      for (const offered of [doors(admin), inPalette(admin)]) {
        expect(offered).not.toContain('administracion')
        expect(offered).not.toContain('scripts')
      }
      screen.width.value = 700
      for (const offered of [doors(admin), inPalette(admin)]) {
        expect(offered).toContain('administracion')
        expect(offered).not.toContain('scripts')
      }
    })
  })

  it('supports optional capability checks via nativePlaceAllowed', () => {
    const entry = {
      id: 'custom.cap',
      href: '/custom',
      module: 'gastos',
      capability: 'presupuesto',
    }
    expect(nativePlaceAllowed(entry, makeBoot({ modules: ['gastos'] }))).toBe(
      false,
    )
    expect(
      nativePlaceAllowed(entry, {
        user: {},
        modules: {
          gastos: {
            key: 'gastos',
            enabled: true,
            capabilities: { presupuesto: true },
          },
        },
      }),
    ).toBe(true)
  })

  it('wires into shellPalette places provider and filters revoked recents', async () => {
    const boot = fullOwnerBoot()
    const providers = createShellProviders({
      boot: ref(boot),
      modules: ref([]),
    })
    const places = providers.find((provider) => provider.key === 'ir_a')

    // Empty query keeps only top-level modules (no native sub-places flood).
    expect(await places.search(parsePaletteQuery(''))).toEqual([])

    const fxResults = await places.search(parsePaletteQuery('tipo de cambio'))
    expect(fxResults.map((item) => item.href)).toContain('/bancos/monedas')

    const clipResults = await places.search(parsePaletteQuery('clip'))
    expect(clipResults.map((item) => item.href)).toContain(
      '/negocio/terminales',
    )

    const floorResults = await places.search(parsePaletteQuery('manufactura'))
    expect(floorResults.map((item) => item.href)).toContain('/manufactura/piso')

    const noAccessProviders = createShellProviders({
      boot: ref(makeBoot({ modules: ['hoy'], user: { nav_role: 'vendedor' } })),
      modules: ref([]),
    })
    const noAccessPlaces = noAccessProviders.find((p) => p.key === 'ir_a')
    expect(await noAccessPlaces.search(parsePaletteQuery('polizas'))).toEqual(
      [],
    )
    expect(await noAccessPlaces.search(parsePaletteQuery('webhooks'))).toEqual(
      [],
    )

    // Recents drop native places when access is later revoked.
    expect(nativeHrefAllowed('/bancos/polizas', boot)).toBe(true)
    expect(
      nativeHrefAllowed('/bancos/polizas', makeBoot({ modules: ['hoy'] })),
    ).toBe(false)
    expect(nativeHrefAllowed('/other', makeBoot())).toBe(true)

    const kept = await resolveRecent(
      [
        {
          id: 'bancos.polizas',
          group: 'ir_a',
          title: 'Bancos › Pólizas',
          href: '/bancos/polizas',
        },
        {
          id: 'negocio.integraciones',
          group: 'ir_a',
          title: 'Negocio › Integraciones',
          href: '/negocio/integraciones',
        },
      ],
      makeBoot({ modules: ['hoy'], user: { nav_role: 'vendedor' } }),
    )
    expect(kept).toEqual([])
  })

  it.each([
    ['fiscal', '/bancos/fiscal-mx', 'Recarga FiscalCloud 500'],
    ['flujo', '/bancos/pronostico', 'Flujo de aire adaptador'],
    ['polizas', '/bancos/polizas', 'Polizas de garantia kit'],
    ['valuacion', '/inventario/valuacion', 'Servicio de valuacion express'],
    ['comparar', '/compras/comparar', 'Guia comparar modelos'],
    ['calidad', '/inventario/calidad', 'Mica calidad premium'],
    ['auxiliar', '/bancos/auxiliar', 'Cable auxiliar 3.5mm'],
    ['libro mayor', '/bancos/auxiliar', 'Libro mayor papeleria'],
  ])(
    'ranks native workspace for «%s» (%s) in the top 3 ahead of competing product records',
    async (term, expectedHref, competingProductTitle) => {
      const boot = fullOwnerBoot()
      const allProviders = createShellProviders({
        boot: ref(boot),
        modules: ref([]),
      })
      const places = allProviders.find((p) => p.key === 'ir_a')
      const mockProducts = {
        key: 'productos',
        label: 'Productos',
        scopes: ['documents'],
        async search() {
          return Array.from({ length: 5 }, (_, idx) => ({
            id: `item:PROD-${idx + 1}`,
            group: 'registros',
            title: `${competingProductTitle} #${idx + 1}`,
            subtitle: 'Artículo · $199',
            icon: 'lucide-package',
            href: `/productos/PROD-${idx + 1}`,
          }))
        },
      }
      const q = parsePaletteQuery(term)
      const states = await federatedSearch(
        providersFor([mockProducts, places], q),
        q,
        {
          signal: new AbortController().signal,
          onUpdate() {},
        },
      )
      const flat = orderPaletteSections(groupPaletteItems(states)).flatMap(
        (section) => section.items,
      )
      const top3Hrefs = flat.slice(0, 3).map((item) => item.href)
      expect(top3Hrefs).toContain(expectedHref)
      expect(flat.findIndex((item) => item.href === expectedHref)).toBeLessThan(
        flat.findIndex((item) => item.id === 'item:PROD-1'),
      )
    },
  )

  it('names and draws each accounting tool as Más and the Bancos bar do', () => {
    const byHref = new Map(NATIVE_PALETTE_PLACES.map((p) => [p.href, p]))
    const pairs = ACCOUNTANT_POWER_TOOLS.flatMap((tool) => {
      const place = byHref.get(tool.to)
      return place ? [[place.title, place.icon, tool]] : []
    })
    expect(pairs.length).toBeGreaterThan(6)
    for (const [title, icon, tool] of pairs) {
      expect(title).toBe(`Bancos › ${tool.label}`)
      expect(icon, tool.key).toBe(tool.icon)
    }
  })

  it('offers Calidad only to a shop with lots, serials or inspections', () => {
    const entry = NATIVE_PALETTE_PLACES.find(
      (place) => place.id === 'inventario.calidad',
    )
    const boot = (uses) => ({
      modules: { inventario: { enabled: true } },
      ...(uses ? { uses } : {}),
    })
    expect(nativePlaceAllowed(entry, boot([]))).toBe(false)
    expect(nativePlaceAllowed(entry, boot(['makes']))).toBe(false)
    for (const trait of ['lots', 'serials', 'quality'])
      expect(nativePlaceAllowed(entry, boot([trait]))).toBe(true)
    // A boot kept from before the server said it hides nothing.
    expect(nativePlaceAllowed(entry, boot())).toBe(true)
  })

  it('offers the shop floor to who makes things and the comparison to who asks for quotes', () => {
    const allowed = (id, uses) =>
      nativePlaceAllowed(
        NATIVE_PALETTE_PLACES.find((place) => place.id === id),
        {
          modules: {
            inventario: { enabled: true },
            compras: { enabled: true },
          },
          uses,
        },
      )
    expect(allowed('manufactura.piso', ['makes'])).toBe(true)
    expect(allowed('manufactura.piso', ['quotes'])).toBe(false)
    expect(allowed('compras.comparar', ['quotes'])).toBe(true)
    expect(allowed('compras.comparar', [])).toBe(false)
  })

  it('offers Contador only where its app is installed', () => {
    const found = () =>
      searchNativePlaces('diot', fullOwnerBoot()).map((item) => item.title)
    expect(found()).toEqual(['Bancos › Contador'])
    apps.list = []
    expect(found()).toEqual([])
    expect(nativeHrefAllowed('/bancos/fiscal-mx', fullOwnerBoot())).toBe(false)
  })

  it('offers Pre-nómina only to who holds hr', () => {
    const hrefs = (hr) =>
      searchNativePlaces('prenómina', fullOwnerBoot({ hr })).map((i) => i.href)
    expect(hrefs(true)).toEqual(['/equipo/prenomina'])
    expect(hrefs(false)).toEqual([])
  })

  it('scores title-word prefix matches higher than keyword-only or weak matches', () => {
    const auxiliar = nativePlaces(fullOwnerBoot()).find(
      (i) => i.href === '/bancos/auxiliar',
    )
    expect(nativePlaceScore(auxiliar, 'auxiliar')).toBe(3)
    expect(nativePlaceScore(auxiliar, 'libro mayor')).toBe(2)
    expect(nativePlaceScore(auxiliar, 'bancos')).toBe(1)
    expect(nativePlaceScore(auxiliar, 'zz')).toBe(0)
  })
})
