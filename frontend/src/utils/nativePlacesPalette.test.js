import { ref } from 'vue'
import { describe, expect, it } from 'vitest'
import {
  NATIVE_PALETTE_PLACES,
  canManageBusiness,
  nativeHrefAllowed,
  nativePlaceAllowed,
  nativePlaces,
  searchNativePlaces,
} from '@/utils/nativePlacesPalette'
import { createShellProviders, resolveRecent } from '@/utils/shellPalette'
import { parsePaletteQuery } from '@/vendor/muelle-shell/contracts'

const EXPECTED_ROUTES = [
  '/bancos/estados',
  '/bancos/polizas',
  '/bancos/cierre',
  '/bancos/activos',
  '/bancos/monedas',
  '/bancos/consolidacion',
  '/bancos/presupuestos',
  '/bancos/fiscal-mx',
  '/cartera',
  '/equipo/asistencia',
  '/inventario/valuacion',
  '/ventas/suscripciones',
  '/proyectos/rentabilidad',
  '/manufactura/piso',
  '/negocio/modulos',
  '/negocio/integraciones',
  '/negocio/terminales',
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

const fullOwnerBoot = () =>
  makeBoot({
    modules: ['hoy', 'bancos', 'equipo', 'inventario', 'ventas', 'proyectos'],
    user: { is_admin: true, nav_role: 'dueno' },
  })

describe('nativePlacesPalette', () => {
  it('indexes all 18 Wave 1-3 native routes with unique ids, ir_a group and lucide icons', () => {
    const routes = NATIVE_PALETTE_PLACES.map((entry) => entry.href)
    expect(routes).toHaveLength(18)
    expect(new Set(routes)).toEqual(new Set(EXPECTED_ROUTES))

    const ids = NATIVE_PALETTE_PLACES.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(18)

    const items = nativePlaces(fullOwnerBoot())
    expect(items).toHaveLength(18)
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
    ['cartera', '/cartera'],
    ['despacho', '/cartera'],
    ['asistencia', '/equipo/asistencia'],
    ['reloj', '/equipo/asistencia'],
    ['valuacion', '/inventario/valuacion'],
    ['costos', '/inventario/valuacion'],
    ['suscripciones', '/ventas/suscripciones'],
    ['mrr', '/ventas/suscripciones'],
    ['proyectos', '/proyectos/rentabilidad'],
    ['horas', '/proyectos/rentabilidad'],
    ['manufactura', '/manufactura/piso'],
    ['produccion', '/manufactura/piso'],
    ['terminales', '/negocio/terminales'],
    ['clip', '/negocio/terminales'],
    ['point', '/negocio/terminales'],
    ['integraciones', '/negocio/integraciones'],
    ['webhooks', '/negocio/integraciones'],
    ['mcp', '/negocio/integraciones'],
    ['modulos', '/negocio/modulos'],
    ['giro', '/negocio/modulos'],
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
    expect(nativePlaces(sellerBoot).map((item) => item.href)).toEqual([
      '/ventas/suscripciones',
    ])

    const accountantBoot = makeBoot({
      modules: ['hoy', 'bancos'],
      user: { is_admin: false, nav_role: 'contador' },
    })
    const accountantRoutes = nativePlaces(accountantBoot).map((i) => i.href)
    expect(accountantRoutes).toEqual([
      '/bancos/estados',
      '/bancos/polizas',
      '/bancos/cierre',
      '/bancos/activos',
      '/bancos/monedas',
      '/bancos/consolidacion',
      '/bancos/presupuestos',
      '/bancos/fiscal-mx',
      '/cartera',
    ])
    expect(accountantRoutes).not.toContain('/negocio/integraciones')
    expect(accountantRoutes).not.toContain('/negocio/modulos')
    expect(accountantRoutes).not.toContain('/negocio/terminales')
    expect(accountantRoutes).not.toContain('/empezar')
    expect(accountantRoutes).not.toContain('/equipo/asistencia')
    expect(accountantRoutes).not.toContain('/inventario/valuacion')
    expect(accountantRoutes).not.toContain('/manufactura/piso')
    expect(accountantRoutes).not.toContain('/proyectos/rentabilidad')
  })

  it('grants business settings and onboarding to owners (nav_role dueno) or admins', () => {
    const duenoBoot = makeBoot({
      modules: ['hoy'],
      user: { is_admin: false, nav_role: 'dueno' },
    })
    expect(canManageBusiness(duenoBoot)).toBe(true)
    expect(nativePlaces(duenoBoot).map((i) => i.href)).toEqual([
      '/negocio/modulos',
      '/negocio/integraciones',
      '/negocio/terminales',
      '/empezar',
    ])

    const adminWithoutHoy = makeBoot({
      modules: [],
      user: { is_admin: true },
    })
    expect(nativePlaces(adminWithoutHoy).map((i) => i.href)).toEqual([
      '/negocio/modulos',
      '/negocio/integraciones',
      '/negocio/terminales',
    ])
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
    expect(nativeHrefAllowed('/cartera', boot)).toBe(true)
    expect(nativeHrefAllowed('/cartera', makeBoot({ modules: ['hoy'] }))).toBe(
      false,
    )
    expect(nativeHrefAllowed('/other', makeBoot())).toBe(true)

    const kept = await resolveRecent(
      [
        {
          id: 'bancos.cartera',
          group: 'ir_a',
          title: 'Bancos › Cartera de empresas',
          href: '/cartera',
        },
        {
          id: 'negocio.integraciones',
          group: 'ir_a',
          title: 'Negocio › Integraciones y API',
          href: '/negocio/integraciones',
        },
      ],
      makeBoot({ modules: ['hoy'], user: { nav_role: 'vendedor' } }),
    )
    expect(kept).toEqual([])
  })
})
