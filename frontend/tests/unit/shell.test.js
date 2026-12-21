import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import {
  bootScope,
  federatedSearch,
  groupPaletteItems,
  parsePaletteQuery,
  providersFor,
  SHELL_MODULES,
  SIBLING_APPS,
} from '@/vendor/muelle-shell/contracts'
import {
  createShellProviders,
  orderPaletteSections,
  resolveRecent,
  toRecentRef,
} from '@/utils/shellPalette'
import { createTiposProvider, documentosPlaces } from '@/documentos/palette'
import { pushRecent } from '@/vendor/muelle-shell/contracts/palette'
import { _resetPaletteReach } from '@/utils/paletteReach'
import { _resetAssistant } from '@/components/assistant/useAssistant'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { applyShellAppearance, brandPalette } from '@/utils/shellAppearance'
import {
  FRAPPE_THEMES,
  MIN_CONTRAST,
  appearanceFrom,
  contrast,
  materialRoles,
  shellAccent,
} from '@/vendor/muelle-shell/tokens'
import AppFrames from '@/components/shell/AppFrames.vue'
import {
  currentApp,
  openApp,
  resetAppStripForTests,
} from '@/composables/appStrip'
import {
  BOOT_CACHE_PREFIX,
  loadShell,
  resetShellForTests,
  shellBoot,
  shellBootStale,
  shellError,
} from '@/composables/muelleShell'
import { call } from 'frappe-ui'
import ShellBottomNav from '@/components/shell/ShellBottomNav.vue'
import { _resetBarTap, barPending } from '@/composables/shellBarTap'
import {
  placeHref,
  railCounts,
  resetRailCountsForTests,
  siblingHref,
} from '@/composables/shellRail'
import {
  arrangeSections,
  arrangeShell,
  barRoom,
  layoutOf,
} from '@/utils/shellLayout'
import {
  legacyIdentityRoute,
  moduleRefusal,
  recoveryModule,
  recoveryReady,
  safeIntendedRoute,
  sourceHref,
  sourceRoute,
} from '@/utils/shellRoutes'
import { fileURLToPath } from 'node:url'
import {
  createBundleWatcher,
  swapBlocker,
} from '@/vendor/muelle-shell/live-sync'
import { installSwapBlockers } from '@/utils/silentUpdate'
import {
  callInProgress,
  registerCallSwapBlocker,
} from '@/utils/callSwapBlocker'
import { useEditSwapBlocker } from '@/utils/editSwapBlocker'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({ call: vi.fn(), status: { enabled: true } }))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      shellPalette: () => ({
        call: (...args) => state.call(...args),
        toast: { success: vi.fn(), error: vi.fn() },
        useColorScheme: () => ({
          colorScheme: ref('light'),
          setColorScheme: vi.fn(),
        }),
        createResource: () => ({ data: null, fetch: vi.fn() }),
      }),
      shellBootCache: () => ({ call: (...args) => state2.call(...args) }),
      shellBottomNav: () => ({ call: vi.fn(async () => ({})) }),
    },
    importOriginal,
  ),
)

vi.mock('@/composables/breakpoint', async () => {
  const { computed, ref } = await import('vue')
  const mobile = ref(false)
  return {
    isMobile: mobile,
    isNarrow: mobile,
    isWide: computed(() => !mobile.value),
  }
})

const push = vi.fn()

vi.mock('vue-router', () => ({
  useRouter: () => ({ push, resolve: (to) => ({ href: to }) }),
}))

const state2 = vi.hoisted(() => ({ call: vi.fn() }))

// The palette reaches what Desk reaches (Shell E7, DE9): Listas, Reportes,
// Desk rows from one registry, the assistant as a place and the `?` scope,
// Recientes for any stable row.
describe('shellPalette', () => {
  beforeAll(() => useStubs('shellPalette'))

  const boot = (overrides = {}) => ({
    user: { name: 'ana@example.test', full_name: 'Ana López' },
    modules: {
      contactos: {
        key: 'contactos',
        enabled: true,
        capabilities: { read: true, create: true },
      },
      ventas: { key: 'ventas', enabled: true, capabilities: { read: true } },
      documentos: {
        key: 'documentos',
        enabled: true,
        capabilities: {
          doctypes: ['Sales Invoice'],
          create: ['Sales Invoice'],
        },
      },
      resultados: {
        key: 'resultados',
        enabled: true,
        capabilities: { read: true },
      },
      ...overrides,
    },
  })

  const modules = [
    { key: 'hoy', label: 'Hoy', icon: 'lucide-sun', to: '/hoy', go: 'h' },
    {
      key: 'compras',
      label: 'Compras',
      icon: 'lucide-truck',
      to: '/compras',
      go: 'p',
    },
    {
      key: 'resultados',
      label: 'Resultados',
      icon: 'lucide-bar-chart-3',
      to: '/resultados',
      go: 'r',
    },
  ]

  const query = (raw) => parsePaletteQuery(raw)

  const doctypes = [
    {
      doctype: 'Warehouse',
      label: 'Almacén',
      module: 'Inventario',
      create: true,
    },
    {
      doctype: 'Sales Invoice',
      label: 'Factura de venta',
      module: 'Cuentas',
      create: true,
    },
    {
      doctype: 'Item Group',
      label: 'Grupo de artículos',
      module: 'Inventario',
      create: false,
    },
  ]

  beforeEach(() => {
    globalThis.__ = (text, args) =>
      args ? text.replace(/{(\d+)}/g, (_, i) => args[i]) : text
    _resetAssistant()
    _resetPaletteReach()
    state.call.mockReset()
    state.call.mockImplementation(async (method, args) => {
      if (method.endsWith('shell_api.status')) return state.status
      if (method === 'crm.api.shell.palette_reach')
        return {
          reports: state.reports || reports,
          workspaces,
          lists: state.lists || doctypes,
        }
      throw new Error(`unexpected ${method} ${JSON.stringify(args)}`)
    })
  })

  afterEach(() => {
    localStorage.clear()
    state.lists = null
    state.reports = null
  })

  const reports = [
    {
      name: 'Stock Ledger',
      title: 'Mayor de Inventarios',
      report_type: 'Script Report',
      ref_doctype: 'Stock Ledger Entry',
      ref_label: 'Movimiento de inventario',
      href: '/app/query-report/Stock%20Ledger',
    },
    {
      name: 'Sales Register',
      title: 'Registro de ventas',
      report_type: 'Report Builder',
      ref_doctype: 'Sales Invoice',
      ref_label: 'Factura de venta',
      href: '/app/sales-invoice/view/report/Sales%20Register',
    },
  ]

  const workspaces = [
    {
      name: 'Compras',
      title: 'Compras',
      label: 'Compras',
      href: '/app/compras',
    },
    {
      name: 'Muelle Inventario',
      title: 'Muelle Inventario',
      label: 'Inventario Muelle',
      href: '/app/muelle-inventario',
    },
  ]

  describe('Listas: every readable DocType through the generic floor', () => {
    it('lists a doctype without a profile on the floor, with «Crear» only where the worker may create', async () => {
      const tipos = createTiposProvider({ boot: ref(boot()) })
      const items = await tipos.search(query('almac'))
      expect(state.call).toHaveBeenCalledWith('crm.api.shell.palette_reach')
      const almacen = items.find((i) => i.id === 'tipos:Warehouse')
      expect(almacen).toMatchObject({
        group: 'listas',
        title: 'Almacén',
        subtitle: 'Inventario',
        keywords: 'Warehouse',
        href: '/documentos/tipo/Warehouse',
      })
      expect(items.find((i) => i.id === 'tipos:Warehouse:nuevo')).toMatchObject(
        {
          group: 'acciones',
          title: 'Create Almacén',
          href: '/documentos/tipo/Warehouse/nuevo',
        },
      )
      const grupos = await tipos.search(query('grupo'))
      expect(grupos.some((i) => i.id === 'tipos:Item Group:nuevo')).toBe(false)
      expect(grupos.some((i) => i.id === 'tipos:Item Group')).toBe(true)
      expect(grupos.some((i) => i.id.startsWith('tipos:Warehouse'))).toBe(false)
      // One read of the reach answers both searches.
      expect(state.call).toHaveBeenCalledTimes(1)
    })

    it('a curated list stays a place (no duplicate row) and its English name matches there', async () => {
      const tipos = createTiposProvider({ boot: ref(boot()) })
      const items = await tipos.search(query('sales invoice'))
      expect(items.some((i) => i.id.startsWith('tipos:Sales Invoice'))).toBe(
        false,
      )
      const place = documentosPlaces(boot()).find(
        (i) => i.id === 'documentos.facturas',
      )
      expect(place.keywords).toContain('Sales Invoice')
    })

    it("the kardex is the shell's own Movimientos place, under Inventario", () => {
      const on = boot({
        inventario: { key: 'inventario', enabled: true, capabilities: {} },
      })
      const place = documentosPlaces(on).find(
        (i) => i.id === 'inventario.movimientos',
      )
      expect(place).toMatchObject({
        group: 'ir_a',
        title: 'Inventario › Movimientos',
        href: '/inventario/movimientos',
      })
      expect(place.keywords).toContain('kardex')
      expect(
        documentosPlaces(boot()).some((i) => i.id === 'inventario.movimientos'),
      ).toBe(false)
    })

    it('answers nothing on an empty or one-letter query, nor without the Documentos module', async () => {
      const tipos = createTiposProvider({ boot: ref(boot()) })
      expect(await tipos.search(query(''))).toEqual([])
      expect(await tipos.search(query('a'))).toEqual([])
      const off = createTiposProvider({
        boot: ref(
          boot({
            documentos: { key: 'documentos', enabled: false, capabilities: {} },
          }),
        ),
      })
      expect(await off.search(query('almac'))).toEqual([])
      expect(state.call).not.toHaveBeenCalled()
    })
  })

  describe('sections', () => {
    it('shell places sort before Listas, Reportes and Desk; the assistant question still leads', () => {
      const grouped = [
        {
          group: 'desk',
          items: [{ id: 'd', group: 'desk', title: 'Compras' }],
        },
        {
          group: 'reportes',
          items: [{ id: 'r', group: 'reportes', title: 'Ventas' }],
        },
        {
          group: 'listas',
          items: [{ id: 'l', group: 'listas', title: 'Almacén' }],
        },
        {
          group: 'ir_a',
          items: [
            { id: 'm', group: 'ir_a', title: 'Ventas', href: '/ventas' },
            {
              id: 'asistente.abrir',
              group: 'ir_a',
              title: 'Ask Muelle',
              action: 'assistant',
              args: { text: '' },
            },
          ],
        },
        {
          group: 'acciones',
          items: [
            {
              id: 'asistente.preguntar',
              group: 'acciones',
              title: 'Ask',
              action: 'assistant',
              args: { text: 'qué vendí' },
            },
          ],
        },
      ]
      const ordered = orderPaletteSections(grouped)
      expect(ordered.map((s) => s.group)).toEqual([
        'acciones',
        'ir_a',
        'listas',
        'reportes',
        'desk',
      ])
      expect(ordered[0].lead).toBe(true)
      expect(ordered[0].items.map((i) => i.id)).toEqual(['asistente.preguntar'])
      // The place row «Pregúntale a Muelle» stays in Ir a, not in the lead.
      expect(ordered[1].items.map((i) => i.id)).toEqual([
        'm',
        'asistente.abrir',
      ])
    })
  })

  describe('the assistant is a place and owns the ? scope', () => {
    const asistente = () =>
      createShellProviders({ boot: ref(boot()), modules: ref(modules) }).find(
        (p) => p.key === 'asistente',
      )

    it('?qué vendí ayer reaches only the assistant, which asks the question', async () => {
      const providers = createShellProviders({
        boot: ref(boot()),
        modules: ref(modules),
      })
      const q = query('?qué vendí ayer')
      expect(providersFor(providers, q).map((p) => p.key)).toEqual([
        'asistente',
      ])
      const items = await asistente().search(q)
      expect(items).toHaveLength(1)
      expect(items[0]).toMatchObject({
        action: 'assistant',
        args: { text: 'qué vendí ayer' },
        group: 'acciones',
      })
    })

    it('a bare ?, the empty palette or a door word list «Pregúntale a Muelle» in Ir a', async () => {
      for (const raw of ['?', '', 'asistente', 'ayuda', 'muelle']) {
        const items = await asistente().search(query(raw))
        expect(
          items.map((i) => i.id),
          raw,
        ).toContain('asistente.abrir')
        expect(items.find((i) => i.id === 'asistente.abrir')).toMatchObject({
          group: 'ir_a',
          title: 'Ask Muelle',
          action: 'assistant',
          args: { text: '' },
        })
      }
      expect(await asistente().search(query('factura 123'))).toEqual([])
    })

    it('lists nothing when the status is off', async () => {
      state.status = { enabled: false }
      _resetAssistant()
      expect(await asistente().search(query('?qué vendí'))).toEqual([])
      expect(await asistente().search(query(''))).toEqual([])
      state.status = { enabled: true }
    })
  })

  describe('support actions in the command palette', () => {
    const actionsProvider = () =>
      createShellProviders({ boot: ref(boot()), modules: ref(modules) }).find(
        (p) => p.key === 'acciones',
      )

    afterEach(() => {
      delete window.docoSupport
    })

    it('finds Help & support, Report a problem and My support reports for soporte, ayuda, reportar and ticket', async () => {
      window.docoSupport = {
        openHelp: vi.fn(),
        openReport: vi.fn(),
        openReports: vi.fn(),
      }
      const actions = actionsProvider()

      for (const term of ['soporte', 'ayuda', 'ticket']) {
        const ids = (await actions.search(query(term))).map((i) => i.id)
        expect(ids, term).toContain('support.help')
        expect(ids, term).toContain('support.report')
        expect(ids, term).toContain('support.reports')
      }

      const reportItems = await actions.search(query('reportar'))
      expect(reportItems.map((i) => i.id)).toContain('support.report')
      expect(reportItems.find((i) => i.id === 'support.report')).toMatchObject({
        action: 'support',
        args: { method: 'openReport' },
      })
    })

    it('keeps native Help & support and omits ticket actions when docoSupport is not installed', async () => {
      delete window.docoSupport
      const items = await actionsProvider().search(query('soporte'))
      const ids = items.map((i) => i.id)
      expect(ids).toContain('support.help')
      expect(items.find((i) => i.id === 'support.help')).toMatchObject({
        action: 'help',
      })
      expect(ids).not.toContain('support.report')
      expect(ids).not.toContain('support.reports')
    })
  })

  describe('Recientes remember any stable row', () => {
    it('survives the choose() round trip: pushRecent regroups the row as recientes', () => {
      const list = {
        id: 'tipos:Warehouse',
        group: 'listas',
        title: 'Almacén',
        href: '/documentos/tipo/Warehouse',
      }
      const refs = pushRecent([], toRecentRef(list)).map(toRecentRef)
      expect(refs).toEqual([
        {
          id: 'tipos:Warehouse',
          group: 'recientes',
          title: 'Almacén',
          href: '/documentos/tipo/Warehouse',
        },
      ])
    })

    it('keeps a place, a list, a report and a workspace by label; never an action or a sibling app', () => {
      expect(
        toRecentRef({
          id: 'tipos:Warehouse',
          group: 'listas',
          title: 'Almacén',
          subtitle: 'Inventario',
          href: '/documentos/tipo/Warehouse',
        }),
      ).toEqual({
        id: 'tipos:Warehouse',
        group: 'listas',
        title: 'Almacén',
        subtitle: 'Inventario',
        href: '/documentos/tipo/Warehouse',
      })
      expect(
        toRecentRef({
          id: 'reporte:Stock Ledger',
          group: 'reportes',
          title: 'Mayor',
          desk: '/app/query-report/Stock%20Ledger',
        }),
      ).toEqual({
        id: 'reporte:Stock Ledger',
        group: 'reportes',
        title: 'Mayor',
        desk: '/app/query-report/Stock%20Ledger',
      })
      expect(
        toRecentRef({
          id: 'module.compras',
          group: 'ir_a',
          title: 'Compras',
          href: '/compras',
        }),
      ).toMatchObject({ href: '/compras' })
      expect(
        toRecentRef({
          id: 'tipos:Warehouse:nuevo',
          group: 'acciones',
          title: 'Crear',
          href: '/documentos/tipo/Warehouse/nuevo',
        }),
      ).toBeNull()
      expect(
        toRecentRef({
          id: 'asistente.abrir',
          group: 'ir_a',
          title: 'Ask',
          action: 'assistant',
        }),
      ).toBeNull()
      expect(
        toRecentRef({
          id: 'app.pos',
          group: 'ir_a',
          title: 'POS',
          external: '/pos',
        }),
      ).toBeNull()
    })

    it('a documentos record is a {doctype, name} reference the server resolves; a revoked one is dropped', async () => {
      const ref1 = toRecentRef({
        id: 'documentos:Sales Invoice:ACC-SINV-1',
        group: 'registros',
        title: 'Ana López',
        href: '/documentos/facturas/ACC-SINV-1',
        record: { doctype: 'Sales Invoice', name: 'ACC-SINV-1' },
      })
      expect(ref1).toEqual({
        id: 'documentos:Sales Invoice:ACC-SINV-1',
        href: '/documentos/facturas/ACC-SINV-1',
        record: { doctype: 'Sales Invoice', name: 'ACC-SINV-1' },
      })
      const gone = {
        ...ref1,
        id: 'documentos:Sales Invoice:ACC-SINV-2',
        record: { doctype: 'Sales Invoice', name: 'ACC-SINV-2' },
      }
      const place = {
        id: 'tipos:Warehouse',
        group: 'listas',
        title: 'Almacén',
        href: '/documentos/tipo/Warehouse',
      }
      const report = {
        id: 'reporte:Stock Ledger',
        group: 'reportes',
        title: 'Mayor',
        desk: '/app/query-report/Stock%20Ledger',
      }
      state.call.mockImplementation(async (method, args) => {
        if (method === 'crm.api.shell.resolve_documents') {
          expect(args.records).toEqual([ref1.record, gone.record])
          return [
            {
              doctype: 'Sales Invoice',
              name: 'ACC-SINV-1',
              title: 'Ana López',
              status: 'Paid',
              amount: 100,
              currency: 'MXN',
            },
          ]
        }
        throw new Error(`unexpected ${method}`)
      })
      const rows = await resolveRecent([ref1, gone, place, report], boot())
      expect(rows.map((r) => r.id)).toEqual([
        'documentos:Sales Invoice:ACC-SINV-1',
        'tipos:Warehouse',
        'reporte:Stock Ledger',
      ])
      expect(rows[0]).toMatchObject({
        group: 'recientes',
        title: 'Ana López',
        icon: 'lucide-history',
      })
      expect(rows[1]).toMatchObject({
        group: 'recientes',
        title: 'Almacén',
        href: '/documentos/tipo/Warehouse',
      })
      expect(rows[2].desk).toBe('/app/query-report/Stock%20Ledger')
      expect(state.call).not.toHaveBeenCalledWith(
        'crm.api.shell.resolve_recent',
        expect.anything(),
      )
    })

    it('a list of a module the worker lost is dropped without asking the server', async () => {
      const place = {
        id: 'tipos:Warehouse',
        group: 'listas',
        title: 'Almacén',
        href: '/documentos/tipo/Warehouse',
      }
      const rows = await resolveRecent(
        [place],
        boot({
          documentos: { key: 'documentos', enabled: false, capabilities: {} },
        }),
      )
      expect(rows).toEqual([])
      expect(state.call).not.toHaveBeenCalled()
    })
  })

  describe('rank (E7b): a shell place matching the term outranks generic fan-out', () => {
    // The lists the reach carries; the palette keeps those holding every word of the term.
    const catalog = [
      ['CRM Sales Hierarchy', 'Jerarquía de ventas CRM', 'CRM', true],
      [
        'Sales Taxes and Charges Template',
        'Plantilla de impuestos (ventas)',
        'Cuentas',
        true,
      ],
      ['Postventa', 'Postventas', 'Ventas', true],
      ['Sales Forecast', 'Pronóstico de ventas', 'Ventas', true],
      ['Sales Partner', 'Socio de ventas', 'Ventas', true],
      ['Sales Person Type', 'Tipo de socio de ventas', 'Ventas', true],
      ['Warehouse', 'Almacén', 'Inventario', true],
      ['Stock Ledger Entry', 'Registro del kárdex', 'Inventario', false],
    ].map(([doctype, label, module, create]) => ({
      doctype,
      label,
      module,
      create,
    }))
    const rail = [
      ...modules,
      {
        key: 'ventas',
        label: 'Ventas',
        icon: 'lucide-handshake',
        to: '/ventas',
      },
      {
        key: 'inventario',
        label: 'Inventario',
        icon: 'lucide-package-open',
        to: '/inventario',
      },
    ]

    beforeEach(() => {
      state.lists = catalog
      // The kárdex as a Desk report too, by its Spanish title.
      state.reports = [
        ...reports,
        {
          name: 'Stock Ledger Variance',
          title: 'Diferencias del kárdex',
          ref_doctype: 'Stock Ledger Entry',
          ref_label: 'Registro del kárdex',
          href: '/app/query-report/Stock%20Ledger%20Variance',
        },
      ]
      const base = state.call.getMockImplementation()
      state.call.mockImplementation(async (method, args) => {
        if (
          method === 'crm.api.palette.search_deals' ||
          method === 'crm.api.documentos.search'
        )
          return []
        return base(method, args)
      })
    })
    afterEach(() => {
      delete window.installed_apps
    })

    // Every row the palette shows for the term, in order, as «group/title».
    async function rows(raw) {
      const providers = createShellProviders({
        boot: ref(
          boot({
            inventario: { key: 'inventario', enabled: true, capabilities: {} },
          }),
        ),
        modules: ref(rail),
      })
      const q = query(raw)
      const states = await federatedSearch(providersFor(providers, q), q, {
        signal: new AbortController().signal,
        onUpdate() {},
      })
      return orderPaletteSections(groupPaletteItems(states)).flatMap(
        (section) =>
          section.items.map((item) => `${section.group}/${item.title}`),
      )
    }
    const firstOf = (list, group) =>
      list.findIndex((row) => row.startsWith(`${group}/`))

    it('«ventas»: the Ventas places lead, then at most three «Crear» rows that start a word', async () => {
      const list = await rows('ventas')
      expect(list[0]).toBe('ir_a/Ventas')
      const places = list.slice(0, firstOf(list, 'acciones'))
      expect(places).toEqual(places.filter((row) => row.startsWith('ir_a/')))
      expect(places).toEqual(
        expect.arrayContaining([
          'ir_a/Ventas › Deals',
          'ir_a/Ventas › Prospectos',
        ]),
      )
      const acciones = list.filter((row) => row.startsWith('acciones/'))
      // The three closest names: the least left untyped after «ventas».
      expect(acciones).toEqual([
        'acciones/New contact «ventas»',
        'acciones/Create Socio de ventas',
        'acciones/Create Pronóstico de ventas',
        'acciones/Create Jerarquía de ventas CRM',
      ])
      // No list is called «ventas…»: the free-text actions keep their place above Listas.
      expect(firstOf(list, 'listas')).toBeGreaterThan(firstOf(list, 'acciones'))
      // «Postventas» is still a list (the term is inside a word), after the
      // five that have «ventas» as a word; only its «Crear» row needs a word start.
      const tipos = createTiposProvider({ boot: ref(boot()) })
      const found = (await tipos.search(query('ventas')))
        .filter((item) => item.group === 'listas')
        .map((item) => item.title)
      expect(found.at(-1)).toBe('Postventas')
      expect(found).toHaveLength(6)
      expect(list).not.toContain('listas/Postventas')
    })

    it('«stock ledger»: Inventario › Movimientos leads, then the list and the reports it names, the free-text actions last', async () => {
      window.installed_apps = ['scanner_kit']
      const list = await rows('stock ledger')
      // Stock Ledger Entry and the Stock Ledger reports start with the term.
      expect(list).toEqual([
        'ir_a/Inventario › Movimientos',
        'listas/Registro del kárdex',
        'reportes/Mayor de Inventarios',
        'reportes/Diferencias del kárdex',
        'acciones/New contact «stock ledger»',
        'acciones/Find «stock ledger» in Escáner',
      ])
    })

    it("«almac»: the Inventario hub, the list it names, then «Nuevo contacto» and the DocType's «Crear Almacén»", async () => {
      const list = await rows('almac')
      expect(list).toEqual([
        'ir_a/Inventario',
        'listas/Almacén',
        'acciones/New contact «almac»',
        'acciones/Create Almacén',
      ])
    })

    it('«alm» is still a name being typed: the free-text actions stay above the list', async () => {
      const list = await rows('alm')
      expect(list.slice(-3)).toEqual([
        'acciones/New contact «alm»',
        'acciones/Create Almacén',
        'listas/Almacén',
      ])
    })

    it('«nuevo almacén», «new warehouse»: the first row creates it, as the awesomebar’s «New X», and its list follows', async () => {
      for (const raw of ['nuevo almacén', 'new warehouse', 'crear almac']) {
        const list = await rows(raw)
        expect(list[0], raw).toBe('acciones/Create Almacén')
        expect(list, raw).toContain('listas/Almacén')
      }
      // Only the closest lists' «Crear» leads: for «nuevo socio de ventas» the
      // list of that name, while «Tipo de socio de ventas» only mentions it.
      expect(await rows('nuevo socio de ventas')).toEqual([
        'acciones/Create Socio de ventas',
        'acciones/New contact «nuevo socio de ventas»',
        'acciones/Create Tipo de socio de ventas',
        'listas/Socio de ventas',
        'listas/Tipo de socio de ventas',
      ])
      // A worker who may not create one still gets the list, first, and no «Crear».
      const kardex = await rows('nuevo kardex')
      expect(kardex).toContain('listas/Registro del kárdex')
      expect(kardex).not.toContain('acciones/Create Registro del kárdex')
      // A create word alone asks nothing.
      expect(
        (await rows('nuevo')).some((row) => row.startsWith('acciones/Create')),
      ).toBe(false)
    })

    it('a slip in a long word still finds the list, without its «Crear», below the free-text actions', async () => {
      const list = await rows('pronsotico ventas')
      expect(list).toEqual([
        'acciones/New contact «pronsotico ventas»',
        'listas/Pronóstico de ventas',
      ])
      // A short word has too many neighbours to guess from.
      expect(
        (await rows('almaecn')).some((row) => row.startsWith('listas/')),
      ).toBe(true)
      expect(
        (await rows('socoi')).some((row) => row.startsWith('listas/')),
      ).toBe(false)
    })

    it("«kardex»: the shell's Movimientos page is the first row, before any Desk report", async () => {
      const list = await rows('kardex')
      expect(list[0]).toBe('ir_a/Inventario › Movimientos')
      expect(list).toContain('listas/Registro del kárdex')
      expect(list.some((row) => row.startsWith('acciones/Create'))).toBe(false)
      expect(firstOf(list, 'reportes')).toBeGreaterThan(0)
    })

    it('a hand-written action specific to the term («New Deal») keeps its place above Ir a and leads its section', async () => {
      const list = await rows('deal')
      expect(list).toContain('ir_a/Ventas › Deals')
      expect(firstOf(list, 'acciones')).toBeLessThan(firstOf(list, 'ir_a'))
      expect(list.filter((row) => row.startsWith('acciones/'))).toEqual([
        'acciones/New Deal',
        'acciones/New contact «deal»',
      ])
    })
  })

  describe('Formularios and Encuestas are one place in the palette (Q7 = B)', () => {
    const encuestas = (enabled) => ({
      encuestas: { key: 'encuestas', enabled, capabilities: { read: enabled } },
    })
    async function places(raw, overrides) {
      const providers = createShellProviders({
        boot: ref(boot(overrides)),
        modules: ref(modules),
      })
      const q = query(raw)
      const states = await federatedSearch(providersFor(providers, q), q, {
        signal: new AbortController().signal,
        onUpdate() {},
      })
      return groupPaletteItems(states)
        .flatMap((section) => section.items)
        .filter((item) => item.group === 'ir_a')
        .map((item) => [item.title, item.href])
    }

    it('«formularios» finds Formularios under Encuestas', async () => {
      expect(await places('formularios', encuestas(true))).toContainEqual([
        'Encuestas › Formularios',
        '/forms',
      ])
    })

    it('«encuestas» lists the survey views and Formularios together', async () => {
      const titles = (await places('encuestas', encuestas(true))).map(
        ([title]) => title,
      )
      expect(titles).toEqual(
        expect.arrayContaining([
          'Encuestas › Por atender',
          'Encuestas › Formularios',
        ]),
      )
    })

    it('without Encuestas there is no shared place', async () => {
      const titles = (await places('formularios', encuestas(false))).map(
        ([title]) => title,
      )
      expect(titles).not.toContain('Encuestas › Formularios')
    })
  })

  describe('«Scan a code» in the palette', () => {
    beforeEach(() => {
      const base = state.call.getMockImplementation()
      state.call.mockImplementation(async (method, args) => {
        if (
          method === 'crm.api.palette.search_deals' ||
          method === 'crm.api.documentos.search'
        )
          return []
        return base(method, args)
      })
    })
    afterEach(() => {
      delete window.installed_apps
    })

    async function scanRow(overrides) {
      const providers = createShellProviders({
        boot: ref(boot(overrides)),
        modules: ref(modules),
      })
      const q = query('escanear')
      const states = await federatedSearch(providersFor(providers, q), q, {
        signal: new AbortController().signal,
        onUpdate() {},
      })
      return groupPaletteItems(states)
        .flatMap((section) => section.items)
        .find((item) => item.id === 'escaner.pick')
    }
    const productos = {
      productos: { key: 'productos', enabled: true, capabilities: {} },
    }

    it('with Productos it opens the shell scanner, Escáner or not', async () => {
      const row = await scanRow(productos)
      expect(row.action).toBe('scan')
      expect(row.scanPick).toBeUndefined()
      window.installed_apps = ['scanner_kit']
      expect((await scanRow(productos)).action).toBe('scan')
    })

    it("without Productos it keeps Escáner's picker, only where Escáner is installed", async () => {
      expect(await scanRow()).toBeUndefined()
      window.installed_apps = ['scanner_kit']
      const row = await scanRow()
      expect(row.scanPick).toBe(true)
      expect(row.action).toBeUndefined()
    })
  })
})

describe('shellAppearance', () => {
  beforeAll(() => useStubs('shellAppearance'))

  // The shop's colour reaches the shell as a <style id="muelle-accent"> written
  // at boot. Since @muelle/tokens 0.2.0 it carries the Material roles derived
  // from that colour (tonal surfaces, the selected pair, the hairline) beside
  // the accent, so the kit's tone follows the shop's palette, not only Gris.
  const ROLES = [
    'surface-container-low',
    'surface-container',
    'surface-container-high',
    'surface-container-highest',
    'secondary-container',
    'on-secondary-container',
    'on-surface-variant',
    'outline',
    'outline-variant',
    'accent-hover',
    'inverse-surface',
    'inverse-on-surface',
  ]

  const MORADO = {
    accent: '#6e399d',
    accent_light: '#6e399d',
    accent_light_ink: '#ffffff',
    accent_dark: '#b168e8',
    accent_dark_ink: '#16222a',
    tone: 'neutral',
  }

  const sheet = () => document.getElementById('muelle-accent').textContent

  const blocks = (css) => css.split(":root[data-theme='dark']")

  beforeEach(() => document.getElementById('muelle-accent')?.remove())

  describe('applyShellAppearance', () => {
    it('writes the accent and every Material role for both themes', () => {
      applyShellAppearance(MORADO)
      const [light, dark] = blocks(sheet())
      const roles = materialRoles(appearanceFrom(MORADO))
      expect(light).toContain('--muelle-accent: #6e399d;')
      expect(dark).toContain('--muelle-accent: #b168e8;')
      for (const name of ROLES) {
        expect(light).toContain(`--muelle-${name}: ${roles.light[name]};`)
        expect(dark).toContain(`--muelle-${name}: ${roles.dark[name]};`)
      }
      // A coloured shop tints its surfaces; the page itself stays in tokens.css.
      expect(roles.light['surface-container-low']).toBe('#f9f7fb')
      expect(sheet()).not.toContain('--muelle-surface-base')
    })

    it('keeps one style element and replaces it on the next palette', () => {
      applyShellAppearance(MORADO)
      applyShellAppearance({ accent: '#0070cc' })
      expect(document.querySelectorAll('#muelle-accent')).toHaveLength(1)
      expect(sheet()).toContain('--muelle-accent: #0070cc;')
      expect(sheet()).not.toContain('#6e399d')
    })

    it('without a palette it is Gris, the same values tokens.css ships', () => {
      applyShellAppearance(null)
      const css = readFileSync(
        resolve(__dirname, '../../src/vendor/muelle-shell/tokens/tokens.css'),
        'utf8',
      )
      const lines = sheet()
        .split('\n')
        .filter((line) => line.includes('--muelle-'))
      expect(lines).toHaveLength(2 * (4 + ROLES.length))
      for (const line of lines) expect(css).toContain(line)
      expect(shellAccent(appearanceFrom(null)).light.accent).toBe('#171717')
    })

    it('a value that is not a colour paints the default, not a broken sheet', () => {
      applyShellAppearance({ accent: 'red;' })
      expect(sheet()).toContain('--muelle-accent: #171717;')
    })
  })

  // Every shop colour gets ink that reads, in both themes: the accent on the
  // page and the sidebar, the label on a filled accent, the ink on its tint.
  describe('brandPalette', () => {
    const PAGES = {
      light: [
        FRAPPE_THEMES.light['surface-base'],
        FRAPPE_THEMES.light['surface-gray-1'],
      ],
      dark: [
        FRAPPE_THEMES.dark['surface-base'],
        FRAPPE_THEMES.dark['surface-gray-1'],
      ],
    }
    const NAMED = {
      gris: '#171717',
      azul: '#0070cc',
      verde: '#137949',
      morado: '#6e399d',
      rosa: '#9c2671',
      muelle: '#0f7a8f',
      'product teal': '#0f6b78',
    }
    // What a shop may pick in the colour well: the extremes and the hard ones.
    const OWN = {
      white: '#ffffff',
      black: '#000000',
      'mid gray': '#808080',
      yellow: '#ffee00',
      'pale pink': '#ffd6e7',
      lime: '#b6ff00',
      red: '#ff0000',
      navy: '#000080',
      orange: '#ff7a00',
      'pale blue': '#cfe8ff',
    }
    const hex = (channels) =>
      '#' + channels.map((c) => c.toString(16).padStart(2, '0')).join('')
    // Every corner and mid step of the colour cube: 125 colours.
    const STEPS = [0, 64, 128, 191, 255]
    const CUBE = STEPS.flatMap((r) =>
      STEPS.flatMap((g) => STEPS.map((b) => hex([r, g, b]))),
    )

    function failures(color, palette = brandPalette(color)) {
      const bad = []
      for (const theme of ['light', 'dark']) {
        const t = palette[theme]
        const pairs = [
          ...PAGES[theme].map((page) => [
            'accent on the page',
            t['--muelle-accent'],
            page,
          ]),
          ['ink on the accent', t['--muelle-accent-ink'], t['--muelle-accent']],
          [
            'ink on the tint',
            t['--muelle-accent-soft-ink'],
            t['--muelle-accent-soft'],
          ],
        ]
        for (const [what, ink, fill] of pairs)
          if (contrast(ink, fill) < MIN_CONTRAST)
            bad.push(
              `${color} ${theme}: ${what} ${ink} on ${fill} = ${contrast(ink, fill).toFixed(2)}`,
            )
      }
      return bad
    }

    it.each(Object.entries(NAMED))(
      '%s reads in light and dark',
      (_name, color) => {
        expect(failures(color)).toEqual([])
      },
    )

    it.each(Object.entries(OWN))(
      'a colour of the shop’s own, %s, reads in light and dark',
      (_name, color) => {
        expect(failures(color)).toEqual([])
      },
    )

    it('any colour of the cube reads in light and dark', () => {
      expect(CUBE).toHaveLength(125)
      expect(CUBE.flatMap((color) => failures(color))).toEqual([])
    })

    it('keeps a colour that already reads and moves one that does not', () => {
      const teal = brandPalette('#0f7a8f')
      expect(teal.light['--muelle-accent']).toBe('#0f7a8f')
      expect(teal.light['--muelle-accent-ink']).toBe('#ffffff')
      // The same teal is too dark for the dark page: its lift, with dark ink.
      expect(teal.dark['--muelle-accent']).toBe('#5cb8ca')
      expect(teal.dark['--muelle-accent-ink']).toBe('#16222a')
      const yellow = brandPalette('#ffee00')
      expect(yellow.light['--muelle-accent']).not.toBe('#ffee00')
      expect(yellow.dark['--muelle-accent']).toBe('#ffee00')
      expect(yellow.dark['--muelle-accent-ink']).toBe('#16222a')
    })

    it('the default accent takes dark ink in dark mode, where white would not read', () => {
      const gris = brandPalette(null).dark
      expect(gris['--muelle-accent']).toBe('#ededed')
      expect(contrast('#ffffff', gris['--muelle-accent'])).toBeLessThan(
        MIN_CONTRAST,
      )
      expect(
        contrast(gris['--muelle-accent-ink'], gris['--muelle-accent']),
      ).toBeGreaterThanOrEqual(MIN_CONTRAST)
    })

    it('re-checks a palette the server resolved, ink included', () => {
      const hostile = {
        accent: '#ffee00',
        accent_light: '#ffee00',
        accent_light_ink: '#ffffff',
        accent_dark: '#101010',
        accent_dark_ink: '#000000',
      }
      expect(failures('hostile', brandPalette(hostile))).toEqual([])
    })

    it('a value that is not a colour is the default palette', () => {
      expect(brandPalette('red;')).toEqual(brandPalette(null))
      expect(brandPalette({ accent: 'javascript:1' })).toEqual(
        brandPalette(null),
      )
    })

    it('is what the shell sheet writes', () => {
      applyShellAppearance({ accent: '#ff7a00' })
      const [light, dark] = blocks(sheet())
      const tokens = brandPalette('#ff7a00')
      for (const [name, value] of Object.entries(tokens.light))
        expect(light).toContain(`${name}: ${value};`)
      for (const [name, value] of Object.entries(tokens.dark))
        expect(dark).toContain(`${name}: ${value};`)
    })
  })

  describe('the vendored token sheet', () => {
    const css = readFileSync(
      resolve(__dirname, '../../src/vendor/muelle-shell/tokens/tokens.css'),
      'utf8',
    )
    const [light, dark] = blocks(css)

    it('declares the Material roles in both themes', () => {
      for (const name of ROLES) {
        expect(light).toContain(`--muelle-${name}:`)
        expect(dark).toContain(`--muelle-${name}:`)
      }
    })

    it('declares the shape scale and the two elevation tokens', () => {
      for (const declaration of [
        '--muelle-shape-xs: 4px;',
        '--muelle-shape-sm: 8px;',
        '--muelle-shape-md: 12px;',
        '--muelle-shape-lg: 16px;',
        '--muelle-shape-xl: 20px;',
        '--muelle-shape-2xl: 28px;',
        '--muelle-shape-chip: 8px;',
        '--muelle-elevation-edge: 0 0 0 1px var(--muelle-outline-variant);',
      ])
        expect(light).toContain(declaration)
      expect(light).toContain('--muelle-elevation-float:')
      expect(dark).toContain(
        '--muelle-elevation-float: 0 0 0 1px var(--muelle-outline), 0 8px 24px 4px rgba(0, 0, 0, 0.55);',
      )
    })
  })
})

// The app strip's frames talk back (Shell-S12, Escáner hostedWorkspace.ts): a
// framed app asks the shell to open one of its pages (`muelle:open`) and hands
// it the shell's keys pressed inside the frame (`muelle:workspace-shortcut`).
// Only a frame of the strip, on this origin, is heard.
describe('shellAppFrames', () => {
  beforeAll(() => useStubs('shellAppFrames'))

  let app

  let host

  beforeEach(async () => {
    push.mockClear()
    resetAppStripForTests()
    // No src: the test frame loads nothing, its window is enough.
    openApp({ key: 'scan', label: 'Escáner', icon: 'lucide-scan' }, undefined)
    host = document.createElement('div')
    document.body.append(host)
    app = createApp({ render: () => h(AppFrames) })
    app.mount(host)
    await nextTick()
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    resetAppStripForTests()
  })

  function frameWindow() {
    return host.querySelector('[data-app-frame="scan"]').contentWindow
  }

  function post(
    data,
    { origin = window.location.origin, source = frameWindow() } = {},
  ) {
    window.dispatchEvent(new MessageEvent('message', { data, origin, source }))
  }

  describe('a framed app opening a shell page', () => {
    it('shows the shell and opens the page, the app keeping its place', () => {
      expect(currentApp.value).toBe('scan')
      post({
        type: 'muelle:open',
        path: '/crm/productos/ITEM-1?done=Item%3AITEM-1',
      })
      expect(currentApp.value).toBe('')
      expect(push).toHaveBeenCalledWith('/productos/ITEM-1?done=Item%3AITEM-1')
      expect(host.querySelector('[data-app-frame="scan"]')).not.toBeNull()
    })

    it('opens the shell home for a bare /crm', () => {
      post({ type: 'muelle:open', path: '/crm' })
      expect(push).toHaveBeenCalledWith('/')
    })

    it('ignores a path outside the shell, another origin, or a window that is not a frame', () => {
      post({ type: 'muelle:open', path: '/app/item/ITEM-1' })
      post({ type: 'muelle:open', path: '//evil.example/crm' })
      post(
        { type: 'muelle:open', path: '/crm/hoy' },
        { origin: 'https://evil.example' },
      )
      post({ type: 'muelle:open', path: '/crm/hoy' }, { source: window })
      expect(push).not.toHaveBeenCalled()
      expect(currentApp.value).toBe('scan')
    })
  })

  describe('a shell key pressed inside a frame', () => {
    it('reaches the shell as a keydown on its window (Ctrl+K opens the palette)', () => {
      const seen = []
      const listen = (event) => seen.push(event)
      window.addEventListener('keydown', listen)
      post({
        type: 'muelle:workspace-shortcut',
        key: 'k',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: false,
      })
      window.removeEventListener('keydown', listen)
      expect(seen).toHaveLength(1)
      expect(seen[0].key).toBe('k')
      expect(seen[0].ctrlKey).toBe(true)
      expect(seen[0].shiftKey).toBe(false)
    })

    it('drops a malformed key', () => {
      const listen = vi.fn()
      window.addEventListener('keydown', listen)
      post({
        type: 'muelle:workspace-shortcut',
        key: 'Escape-and-more',
        ctrlKey: true,
      })
      post({ type: 'muelle:workspace-shortcut', ctrlKey: true })
      window.removeEventListener('keydown', listen)
      expect(listen).not.toHaveBeenCalled()
    })
  })
})

describe('shellBootCache', () => {
  beforeAll(() => useStubs('shellBootCache'))

  const fresh = (extra = {}) => ({
    user: { name: 'ana@example.test' },
    modules: { productos: { key: 'productos', enabled: true } },
    ...extra,
  })

  const key = () =>
    BOOT_CACHE_PREFIX + bootScope(window.site_name || location.host, '')

  function save(boot, at = Date.now()) {
    localStorage.setItem(key(), JSON.stringify({ at, boot }))
  }

  function deferred() {
    let resolve, reject
    const promise = new Promise((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }

  beforeEach(() => {
    localStorage.clear()
    resetShellForTests()
    state2.call.mockReset()
  })

  afterEach(() => vi.unstubAllGlobals())

  describe('the shell boots from the saved boot, then the fresh one', () => {
    it('a reload paints the saved modules at once and swaps in the fresh boot', async () => {
      save(fresh({ company: 'Old' }))
      const answer = deferred()
      state2.call.mockReturnValue(answer.promise)
      const loading = loadShell({ refresh: true })
      // Before the server answers: the worker already has their modules.
      expect(shellBoot.value.company).toBe('Old')
      expect(shellBootStale.value).toBe(true)
      answer.resolve(fresh({ company: 'New' }))
      await loading
      expect(shellBoot.value.company).toBe('New')
      expect(shellBootStale.value).toBe(false)
      expect(JSON.parse(localStorage.getItem(key())).boot.company).toBe('New')
    })

    it('without a saved boot it waits for the server, as before', async () => {
      state2.call.mockResolvedValue(fresh())
      const loading = loadShell()
      expect(shellBoot.value).toBeNull()
      await loading
      expect(shellBoot.value.user.name).toBe('ana@example.test')
    })

    it('a saved boot older than a week is ignored', async () => {
      save(fresh(), Date.now() - 8 * 24 * 3600 * 1000)
      state2.call.mockReturnValue(new Promise(() => {}))
      loadShell()
      expect(shellBoot.value).toBeNull()
    })

    it('a refusal from the server drops the saved boot and shows the reason', async () => {
      save(fresh())
      // Still signed in (utils/sessionGuard asks who this browser is after a refusal).
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
          status: 200,
          ok: true,
          json: async () => ({ message: 'ana@example.test' }),
        })),
      )
      const error = Object.assign(new Error('nope'), {
        status: 403,
        exc_type: 'PermissionError',
        messages: ['No tienes permiso para abrir esta app.'],
      })
      state2.call.mockRejectedValue(error)
      await expect(loadShell({ refresh: true })).rejects.toBe(error)
      expect(shellBoot.value).toBeNull()
      expect(shellError.value).toBe('No tienes permiso para abrir esta app.')
      expect(localStorage.getItem(key())).toBeNull()
    })

    it('offline, the worker keeps working on the saved boot without an error', async () => {
      save(fresh({ company: 'Saved' }))
      state2.call.mockRejectedValue(new TypeError('Failed to fetch'))
      await expect(loadShell({ refresh: true })).resolves.toMatchObject({
        company: 'Saved',
      })
      expect(shellBoot.value.company).toBe('Saved')
      expect(shellError.value).toBe('')
      expect(localStorage.getItem(key())).not.toBeNull()
    })

    it('sign-out sweeps the saved boot with the other per-user shell keys', () => {
      const session = readFileSync(
        resolve(__dirname, '../../src/stores/session.js'),
        'utf8',
      )
      expect(session).toContain("k.startsWith('muelle:boot:')")
    })
  })

  describe('the saved boot follows the roles+permissions scope (DD18)', () => {
    const site = () => window.site_name || location.host
    const scoped = (scope) => BOOT_CACHE_PREFIX + bootScope(site(), '', scope)
    afterEach(() => {
      delete window.shell_scope
    })

    it('after a role change the old copy is not painted and is dropped', async () => {
      localStorage.setItem(
        scoped('old123'),
        JSON.stringify({ at: Date.now(), boot: fresh({ company: 'Old' }) }),
      )
      window.shell_scope = 'new456'
      const answer = deferred()
      state2.call.mockReturnValue(answer.promise)
      const loading = loadShell({ refresh: true })
      expect(shellBoot.value).toBeNull()
      answer.resolve(fresh({ company: 'New' }))
      await loading
      expect(shellBoot.value.company).toBe('New')
      expect(localStorage.getItem(scoped('new456'))).not.toBeNull()
      expect(localStorage.getItem(scoped('old123'))).toBeNull()
    })

    it('the same scope paints the saved copy at once', () => {
      window.shell_scope = 'same789'
      localStorage.setItem(
        scoped('same789'),
        JSON.stringify({ at: Date.now(), boot: fresh({ company: 'Saved' }) }),
      )
      state2.call.mockReturnValue(new Promise(() => {}))
      loadShell({ refresh: true })
      expect(shellBoot.value.company).toBe('Saved')
    })
  })
})

// The phone bottom bar (Shell program S1.2): «Más» is lit while the page is a
// module the bar does not hold. Mounted with its real template; assertions are
// on ARIA state, not on Tailwind classes.
describe('shellBottomNav', () => {
  beforeAll(() => useStubs('shellBottomNav'))

  const bar = [
    { key: 'hoy', label: 'Hoy', icon: 'lucide-house', to: '/hoy' },
    {
      key: 'contactos',
      label: 'Contactos',
      icon: 'lucide-users',
      to: '/contactos',
    },
  ]

  let app

  let host

  afterEach(() => {
    app?.unmount()
    host?.remove()
    resetRailCountsForTests()
    _resetBarTap()
    push.mockReset()
  })

  function mountNav(active, modules = []) {
    host = document.createElement('div')
    document.body.append(host)
    app = createApp({
      render: () => h(ShellBottomNav, { slots: bar, active, modules }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(host)
    return host
  }

  // The tab lit only once the route had moved: after the page's chunk
  // downloaded and rendered, up to two seconds on a slow phone.
  describe('ShellBottomNav answers the tap', () => {
    const click = (element, init = {}) => {
      const event = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        button: 0,
        ...init,
      })
      element.dispatchEvent(event)
      return event
    }

    it('lights the tapped tab at once and opens its place after that frame', async () => {
      push.mockResolvedValue(undefined)
      const root = mountNav('hoy')
      const tab = root.querySelector('a[href="/contactos"]')
      expect(click(tab).defaultPrevented).toBe(true)
      expect(push).not.toHaveBeenCalled()
      await nextTick()
      expect(tab.hasAttribute('data-lit')).toBe(true)
      expect(tab.querySelector('.opacity-100')).not.toBeNull()
      expect(root.querySelector('a[href="/hoy"] .opacity-100')).toBeNull()
      // Lit is not current: the route is still Hoy's.
      expect(tab.getAttribute('aria-current')).toBeNull()
      expect(
        root.querySelector('a[href="/hoy"]').getAttribute('aria-current'),
      ).toBe('page')
      await vi.waitFor(() => expect(push).toHaveBeenCalledWith('/contactos'))
      await vi.waitFor(() => expect(barPending.value).toBeNull())
    })

    it.each([
      ['a refusal', () => Promise.resolve({ type: 4 })],
      ['a failed chunk', () => Promise.reject(new Error('chunk'))],
    ])('%s puts the route’s tab back', async (_, answer) => {
      push.mockImplementation(answer)
      const root = mountNav('hoy')
      click(root.querySelector('a[href="/contactos"]'))
      await nextTick()
      expect(barPending.value?.key).toBe('contactos')
      await vi.waitFor(() => expect(barPending.value).toBeNull())
      await nextTick()
      expect(
        root.querySelector('a[href="/hoy"]').hasAttribute('data-lit'),
      ).toBe(true)
      expect(
        root.querySelector('a[href="/contactos"]').hasAttribute('data-lit'),
      ).toBe(false)
    })

    it('a later tap owns the bar while the first navigation settles', async () => {
      let first
      push
        .mockImplementationOnce(() => new Promise((done) => (first = done)))
        .mockImplementationOnce(() => new Promise(() => {}))
      const root = mountNav('contactos')
      click(root.querySelector('a[href="/hoy"]'))
      await vi.waitFor(() => expect(first).toBeTypeOf('function'))
      click(root.querySelector('a[href="/contactos"]'))
      await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(2))
      first({ type: 8 })
      await new Promise((done) => setTimeout(done, 0))
      expect(barPending.value?.key).toBe('contactos')
    })

    it('a new tab, a modified click or another button is the browser’s', () => {
      const root = mountNav('hoy')
      const tab = root.querySelector('a[href="/contactos"]')
      for (const init of [{ ctrlKey: true }, { metaKey: true }, { button: 1 }])
        expect(click(tab, init).defaultPrevented).toBe(false)
      expect(barPending.value).toBeNull()
      expect(push).not.toHaveBeenCalled()
    })

    it('«Más» lights while a sheet place is current, and gives way to a tapped tab', async () => {
      push.mockImplementation(() => new Promise(() => {}))
      const root = mountNav('cobranza')
      const more = root.querySelector('button')
      expect(more.querySelector('.opacity-100')).not.toBeNull()
      click(root.querySelector('a[href="/hoy"]'))
      await nextTick()
      expect(more.querySelector('.opacity-100')).toBeNull()
      expect(more.getAttribute('aria-current')).toBe('page')
    })
  })

  describe('ShellBottomNav «Más»', () => {
    it('a bar module is current and «Más» is not lit', () => {
      const root = mountNav('contactos')
      const current = root.querySelector('[aria-current="page"]')
      expect(current.textContent).toContain('Contactos')
      expect(
        root.querySelector('button').getAttribute('aria-current'),
      ).toBeNull()
    })

    it('a module from «Más» lights «Más» and no bar tab', () => {
      const root = mountNav('cobranza')
      const more = root.querySelector('button')
      expect(more.getAttribute('aria-current')).toBe('page')
      expect(root.querySelectorAll('[aria-current="page"]')).toHaveLength(1)
      expect(root.querySelector('a[aria-current]')).toBeNull()
    })

    it('no active module lights nothing', () => {
      const root = mountNav('')
      expect(root.querySelector('[aria-current]')).toBeNull()
    })
  })

  // The staff queue's «14» showed on the desktop rail only: a phone mounts no
  // rail. The bar reads the same counts, on its tabs and summed on «Más».
  describe('ShellBottomNav counts', () => {
    const modules = [
      ...bar,
      { key: 'ventas', label: 'Ventas', icon: 'lucide-inbox', to: '/ventas' },
      {
        key: 'pendientes',
        label: 'Pendientes',
        icon: 'lucide-check',
        to: '/p',
      },
      { key: 'avisos', label: 'Avisos', icon: 'lucide-bell', to: '/avisos' },
    ]

    it('reads the counts itself when it mounts', async () => {
      mountNav('hoy', modules)
      await nextTick()
      expect(call).toHaveBeenCalledWith('crm.api.shell.rail_counts')
    })

    it('a bar module shows what waits in it', async () => {
      call.mockResolvedValueOnce({ contactos: { count: 3, urgent: false } })
      const root = mountNav('hoy', modules)
      await vi.waitFor(() =>
        expect(root.querySelectorAll('[data-bar-count]')).toHaveLength(1),
      )
      const tab = root.querySelector('a[href="/contactos"]')
      expect(tab.querySelector('[data-bar-count]').textContent).toBe('3')
    })

    it('a count stays inside the nav, where the command bar cannot cover it', async () => {
      call.mockResolvedValueOnce({ contactos: { count: 3, urgent: false } })
      const root = mountNav('hoy', modules)
      await vi.waitFor(() =>
        expect(root.querySelector('[data-bar-count]')).not.toBeNull(),
      )
      // The bar above is z-10.
      const badge = root
        .querySelector('[data-bar-count]')
        .className.split(/\s+/)
      expect(badge.some((c) => /^-top-/.test(c))).toBe(false)
    })

    it('«Más» adds up the modules the bar leaves out, never Avisos', async () => {
      call.mockResolvedValueOnce({
        ventas: { count: 14, urgent: false },
        pendientes: { count: 2, urgent: true },
        avisos: { count: 9, urgent: false },
      })
      const root = mountNav('hoy', modules)
      const more = root.querySelector('button')
      await vi.waitFor(() =>
        expect(more.querySelector('[data-bar-count]')?.textContent).toBe('16'),
      )
      expect(more.textContent).toContain('· 16')
      expect(more.querySelector('[data-bar-count]').className).toContain(
        'bg-surface-red-7',
      )
      expect(railCounts.value.ventas.count).toBe(14)
    })
  })
})

// Where each place sits (Más › Personalizar): the bar, Más in the saved
// order, and the hidden ones. Frappe decides what exists; a layout arranges.
describe('shellLayout', () => {
  beforeAll(() => useStubs('shellLayout'))

  const modules = (...keys) =>
    keys.map((key) => {
      const meta = SHELL_MODULES.find((module) => module.key === key)
      return { ...meta, to: meta.basePath }
    })

  const scan = { key: 'scan', label: 'Escáner', icon: 'lucide-scan-barcode' }

  const pos = { key: 'pos', label: 'POS', icon: 'lucide-receipt' }

  const keys = (list) => list.map((place) => place.key)

  describe('arrangeShell', () => {
    const stock = modules(
      'hoy',
      'pendientes',
      'contactos',
      'compras',
      'productos',
      'inventario',
      'avisos',
    )

    it('a stock worker gets Inventario, Compras and Escáner on the bar by default', () => {
      const arranged = arrangeShell({
        role: 'almacen',
        modules: stock,
        apps: [scan, pos],
      })
      expect(keys(arranged.bar)).toEqual([
        'hoy',
        'inventario',
        'compras',
        'scan',
      ])
      // Más keeps the rest in registry order, the apps after the modules;
      // Avisos is the bell and never a place.
      expect(keys(arranged.more)).toEqual([
        'pendientes',
        'contactos',
        'productos',
        'pos',
      ])
      expect(arranged.hidden).toEqual([])
      expect(arranged.bar.find((place) => place.key === 'scan').app).toBe(true)
    })

    it('an accountant gets Bancos, Efectivo and Gastos', () => {
      const arranged = arrangeShell({
        role: 'contador',
        modules: modules('hoy', 'gastos', 'resultados', 'bancos', 'efectivo'),
      })
      expect(keys(arranged.bar)).toEqual([
        'hoy',
        'bancos',
        'efectivo',
        'gastos',
      ])
      expect(keys(arranged.more)).toEqual(['resultados'])
    })

    it('follows the saved dock, Más order and hidden places', () => {
      const arranged = arrangeShell({
        role: 'almacen',
        modules: stock,
        apps: [scan, pos],
        layout: {
          dock: ['productos', 'pos'],
          order: ['contactos', 'scan'],
          hidden: ['compras', 'hoy'],
        },
      })
      // Hoy is never hidden; the saved dock leads, the registry fills the rest.
      expect(keys(arranged.bar)).toEqual([
        'hoy',
        'productos',
        'pos',
        'pendientes',
      ])
      // The saved order first, then what it does not name in registry order.
      expect(keys(arranged.more)).toEqual(['contactos', 'scan', 'inventario'])
      expect(keys(arranged.hidden)).toEqual(['compras'])
    })

    it('a hidden place keeps its spot in Más: Personalizar lists it where it was', () => {
      const arranged = arrangeShell({
        role: 'almacen',
        modules: stock,
        apps: [scan],
        layout: {
          dock: ['inventario', 'pendientes', 'scan'],
          order: ['productos', 'compras', 'contactos'],
          hidden: ['compras'],
        },
      })
      expect(keys(arranged.more)).toEqual(['productos', 'contactos'])
      expect(keys(arranged.hidden)).toEqual(['compras'])
      expect(keys(arranged.rest)).toEqual(['productos', 'compras', 'contactos'])
    })

    it('a hidden place never fills the bar, and a saved place I lost drops out', () => {
      const arranged = arrangeShell({
        role: 'almacen',
        modules: stock,
        apps: [],
        layout: { dock: ['scan', 'bancos'], hidden: ['inventario'] },
      })
      expect(keys(arranged.bar)).toEqual([
        'hoy',
        'pendientes',
        'contactos',
        'compras',
      ])
      expect(keys(arranged.hidden)).toEqual(['inventario'])
    })

    it('without a layout the class decides; without a class the fallback', () => {
      const arranged = arrangeShell({
        role: null,
        modules: modules('hoy', 'pendientes', 'agenda', 'contactos', 'ventas'),
      })
      // Agenda, Contactos, then Productos; without a catalog the registry
      // fills the last place.
      expect(keys(arranged.bar)).toEqual([
        'hoy',
        'agenda',
        'contactos',
        'pendientes',
      ])
      expect(keys(arranged.more)).toEqual(['ventas'])
    })
  })

  describe('layoutOf and barRoom', () => {
    it('saves keys without Hoy, from places or keys', () => {
      expect(
        layoutOf({
          bar: modules('hoy', 'ventas'),
          more: ['contactos', scan],
          hidden: [],
        }),
      ).toEqual({ dock: ['ventas'], order: ['contactos', 'scan'], hidden: [] })
    })

    it('Más keeps hidden places in its order; the flags follow that order', () => {
      expect(
        layoutOf({
          bar: ['hoy', 'ventas'],
          more: ['contactos', 'compras', 'scan'],
          hidden: ['scan', 'compras'],
        }),
      ).toEqual({
        dock: ['ventas'],
        order: ['contactos', 'compras', 'scan'],
        hidden: ['compras', 'scan'],
      })
    })

    it('the bar holds three after Hoy, four without it', () => {
      expect(barRoom(modules('hoy', 'ventas'))).toBe(3)
      expect(barRoom(modules('ventas'))).toBe(4)
    })
  })

  describe('arrangeSections', () => {
    const items = [
      'deals',
      'prospectos',
      'inbox',
      'leads',
      'tasks',
      'calls',
    ].map((key) => ({ key }))
    const top = ['deals', 'prospectos', 'inbox']

    it('without a layout the module keeps the order it ships with', () => {
      const arranged = arrangeSections({ items, top })
      expect(keys(arranged.top)).toEqual(['deals', 'prospectos', 'inbox'])
      expect(keys(arranged.rest)).toEqual(['leads', 'tasks', 'calls'])
      expect([...arranged.hidden]).toEqual([])
    })

    it('a saved layout moves sections between the parts and hides in place', () => {
      const arranged = arrangeSections({
        items,
        top,
        layout: {
          dock: ['inbox', 'tasks'],
          order: ['calls', 'deals', 'leads'],
          hidden: ['deals', 'inbox'],
        },
      })
      // Prospectos is not named: it keeps its suggested part, after the saved ones.
      expect(keys(arranged.top)).toEqual(['inbox', 'tasks', 'prospectos'])
      expect(keys(arranged.rest)).toEqual(['calls', 'deals', 'leads'])
      // A leading section is never hidden.
      expect([...arranged.hidden]).toEqual(['deals'])
    })

    it('a one-list module (Inmobiliaria homes) orders and hides only', () => {
      const homes = ['inmobiliaria', 'corretaje', 'cobranza'].map((key) => ({
        key,
      }))
      const arranged = arrangeSections({
        items: homes,
        layout: { order: ['cobranza', 'gone'], hidden: ['corretaje', 'gone'] },
      })
      expect(arranged.top).toEqual([])
      expect(keys(arranged.rest)).toEqual([
        'cobranza',
        'inmobiliaria',
        'corretaje',
      ])
      expect([...arranged.hidden]).toEqual(['corretaje'])
    })
  })
})

// frappe-ui's Select shows its English default «Select option» whenever the
// value matches no option (an empty first choice does not count as a label).
// Shell pickers that can start empty name their own placeholder.
describe('shellPickers', () => {
  beforeAll(() => useStubs('shellPickers'))

  const source = (path) =>
    readFileSync(resolve(__dirname, '../../src', path), 'utf8')

  // The FormControl tag that binds `model` (attributes up to its closing `/>`).
  function picker(path, model) {
    const text = source(path)
    const at = text.indexOf(model)
    expect(at, `${path}: ${model}`).toBeGreaterThan(-1)
    const start = text.lastIndexOf('<FormControl', at)
    return text.slice(start, text.indexOf('/>', at))
  }

  describe('shell pickers never fall back to «Select option»', () => {
    it.each([
      ['components/cobranza/PaymentSheet.vue', 'v-model="form.mode"'],
      ['components/cobranza/AutoSetupSheet.vue', ':model-value="form.account"'],
      ['components/archivos/ArchivoDetail.vue', 'v-model="manual.doctype"'],
      ['components/archivos/ArchivoDetail.vue', 'v-model="form.document_kind"'],
      ['pages/Garantia.vue', 'v-model="purchaseReceipt"'],
      ['pages/EquipoVacaciones.vue', 'v-model="leaveType"'],
      ['pages/ManualEditor.vue', 'v-model="form.company"'],
      ['components/manual/TemplatesSheet.vue', 'v-model="company"'],
    ])('%s %s', (path, model) => {
      const tag = picker(path, model)
      expect(tag).toContain('type="select"')
      expect(tag).toMatch(/:placeholder="/)
    })

    // Hoy has no select for the technician: «Asignar» opens a sheet of choices
    // whose subtitle says what to choose, in the catalog's words (SHELL-S3.3).
    it('the Hoy technician picker is a sheet named in the catalog’s words', () => {
      const text = source('pages/Hoy.vue')
      expect(text).not.toContain('v-model="picks[')
      expect(text).toMatch(/<BottomSheet[^>]*:subtitle="assignField"/)
      expect(text).toContain('action.field_label || action.label')
    })
  })
})

describe('shellRoutes', () => {
  beforeAll(() => useStubs('shellRoutes'))

  describe('Muelle shell source routes', () => {
    it('encodes source names without permitting arbitrary doctypes', () => {
      expect(sourceHref('Contact', 'A/B #?')).toBe(
        '/crm/contactos/contact/A%2FB%20%23%3F',
      )
      expect(sourceHref('User', 'Administrator')).toBe('/crm/contactos')
      expect(sourceRoute('Supplier', 'S')).toEqual({
        name: 'Contacto',
        params: { source: 'supplier', name: 'S' },
        query: {},
      })
    })
    it('keeps intended navigation local', () => {
      for (const route of [
        '//evil.invalid/crm/contactos',
        '/login',
        '/crm\\evil',
        'https://evil.invalid/crm/contactos',
      ])
        expect(safeIntendedRoute(route)).toBe('/crm')
      // A caller that knows the boot resumes in the worker's first module.
      expect(safeIntendedRoute('//evil.invalid/crm', '/crm/pendientes')).toBe(
        '/crm/pendientes',
      )
      expect(safeIntendedRoute('/crm/contactos?segment=people#notes')).toBe(
        '/crm/contactos?segment=people#notes',
      )
    })
    it('retains unknown legacy filters for explicit review', () => {
      expect(
        legacyIdentityRoute(
          {
            params: { viewType: 'kanban' },
            query: { view: 'Private', filters: 'unknown' },
            hash: '#documents',
          },
          'organization',
        ),
      ).toEqual({
        name: 'Contactos',
        query: {
          view: 'Private',
          filters: 'unknown',
          legacy_view: 'Private',
          legacy_source: 'organization',
          segment: 'companies',
        },
        hash: '#documents',
      })
    })
  })

  describe('Permission recovery follows the module the worker meant to open', () => {
    it('reads the intended module from the refused route', () => {
      expect(recoveryModule('/avisos')).toBe('avisos')
      expect(recoveryModule('/notifications')).toBe('avisos')
      expect(recoveryModule('/avisos?view=history')).toBe('avisos')
      expect(recoveryModule('/compras/orden/PO-1')).toBe('compras')
      expect(recoveryModule('/productos/SKU-1?accion=precio')).toBe('productos')
      expect(recoveryModule('/cobranza?segment=vencidas')).toBe('cobranza')
      expect(recoveryModule('/cobranza/cliente/Ana?company=X')).toBe('cobranza')
      expect(recoveryModule('/archivos?view=ayuda')).toBe('archivos')
      expect(recoveryModule('/contactos/customer/C-1')).toBe('contactos')
      expect(recoveryModule('/organizations')).toBe('contactos')
      expect(recoveryModule('/deals/view/list')).toBe('ventas')
      expect(recoveryModule(undefined)).toBe('ventas')
    })
    it('lets a Website User converted to staff resume Avisos without Sales or Contactos', () => {
      const converted = {
        modules: {
          contactos: { key: 'contactos', enabled: false },
          ventas: { key: 'ventas', enabled: false },
          avisos: { key: 'avisos', enabled: true },
        },
      }
      expect(recoveryReady('avisos', converted)).toBe(true)
      expect(recoveryReady('ventas', converted)).toBe(false)
      expect(recoveryReady('contactos', converted)).toBe(false)
      expect(
        recoveryReady('avisos', { modules: { avisos: { enabled: false } } }),
      ).toBe(false)
      expect(recoveryReady('avisos', { modules: {} })).toBe(false)
      expect(recoveryReady('avisos', null)).toBe(false)
    })
    it('a module whose builder failed carries the server reason, its code, retry and resolve', () => {
      const boot = {
        modules: {
          contactos: {
            enabled: false,
            state: 'unavailable',
            reason_code: 'error',
            reason: 'No se pudo cargar Contactos.',
            reason_text: 'No se pudo cargar Contactos.',
            resolve: null,
            retry: true,
            detail: 'RuntimeError: x',
          },
          agenda: {
            enabled: false,
            state: 'unavailable',
            reason_code: 'missing_app',
            reason_text: 'Esta tienda aún no tiene Agenda.',
            resolve: { label: 'Ver Hoy', route: '/hoy' },
            retry: false,
          },
        },
      }
      expect(
        moduleRefusal({ meta: { app: 'contactos' } }, 'contactos', {
          boot,
          error: '',
        }),
      ).toEqual({
        reason: 'No se pudo cargar Contactos.',
        code: 'error',
        retry: true,
        resolve: null,
        detail: 'RuntimeError: x',
      })
      expect(
        moduleRefusal({ meta: { app: 'agenda' } }, 'agenda', {
          boot,
          error: '',
        }),
      ).toEqual({
        reason: 'Esta tienda aún no tiene Agenda.',
        code: 'missing_app',
        retry: false,
        resolve: { label: 'Ver Hoy', route: '/hoy' },
        detail: '',
      })
    })
    it('refuses only the module the route belongs to, never over the recovery screen', () => {
      const boot = {
        modules: {
          contactos: { enabled: false, reason: 'Sin Contactos' },
          ventas: { enabled: false },
          avisos: { enabled: true },
        },
      }
      const recovery = { meta: { app: 'contactos', recovery: true } }
      expect(moduleRefusal(recovery, 'contactos', { boot, error: '' })).toBe(
        null,
      )
      expect(
        moduleRefusal(recovery, 'contactos', {
          boot: null,
          error: 'Sin permiso',
        }),
      ).toBe(null)
      const contactos = { meta: { app: 'contactos' } }
      const refusal = (reason) => ({
        reason,
        code: null,
        retry: true,
        resolve: null,
        detail: '',
      })
      expect(
        moduleRefusal(contactos, 'contactos', { boot, error: '' }),
      ).toEqual(refusal('Sin Contactos'))
      const avisos = { meta: { app: 'avisos' } }
      expect(moduleRefusal(avisos, 'avisos', { boot, error: '' })).toBe(null)
      expect(
        moduleRefusal(avisos, 'avisos', {
          boot: { modules: { avisos: { enabled: false } } },
          error: '',
        }),
      ).toEqual(refusal(''))
      expect(
        moduleRefusal(avisos, 'avisos', { boot: { modules: {} }, error: '' }),
      ).toEqual(refusal(''))
      expect(moduleRefusal(avisos, 'avisos', { boot: null, error: '' })).toBe(
        null,
      )
      expect(moduleRefusal({ meta: {} }, 'ventas', { boot, error: '' })).toBe(
        null,
      )
    })
    it('the account pages guard themselves, except from a boot that never came', () => {
      const failed = 'No pudimos cargar tus permisos.'
      for (const key of ['cuenta', 'perfil']) {
        const route = { meta: { app: key } }
        // No module of that name is ever enabled: the page answers for itself.
        expect(
          moduleRefusal(route, key, { boot: { modules: {} }, error: '' }),
        ).toBe(null)
        expect(moduleRefusal(route, key, { boot: null, error: '' })).toBe(null)
        expect(
          moduleRefusal(route, key, { boot: null, error: failed }),
        ).toEqual({
          reason: failed,
          code: null,
          retry: true,
          resolve: null,
          detail: '',
        })
        expect(
          moduleRefusal(route, key, { boot: { modules: {} }, error: failed }),
        ).toBe(null)
      }
    })
    it('a refused Mi perfil recovers as a team account, Mi cuenta as the plan', () => {
      expect(recoveryModule('/perfil')).toBe('hoy')
      expect(recoveryModule('/cuenta?activar=1')).toBe('cuenta')
      expect(recoveryReady('cuenta', { account: { cuenta: true } })).toBe(true)
      expect(recoveryReady('cuenta', { account: { cuenta: false } })).toBe(
        false,
      )
    })
  })
})

describe('shellS6Encuestas', () => {
  beforeAll(() => useStubs('shellS6Encuestas'))

  describe('Encuestas «off» banner', () => {
    it('has an es-MX entry for the single banner shown when both surveys are off', () => {
      const here = dirname(fileURLToPath(import.meta.url))
      const po = readFileSync(
        resolve(here, '../../../crm/locale/es.po'),
        'utf8',
      )
      const m = po.match(
        /msgctxt "Encuestas"\nmsgid "The surveys are off: nobody is asked after buying or after a conversation\."\nmsgstr "([^"]+)"/,
      )
      expect(m?.[1]).toMatch(/^Las encuestas están apagadas/)
    })
  })
})

// Sibling app links from the shell rail (composables/shellRail.siblingHref).
describe('shellSiblingHref', () => {
  beforeAll(() => useStubs('shellSiblingHref'))

  const app = (key) => SIBLING_APPS.find((entry) => entry.key === key)

  describe('siblingHref', () => {
    it('opens app roots bare: /taller/ would cost a 301 and void the prefetch', () => {
      for (const [key, path] of [
        ['taller', '/taller'],
        ['pos', '/posapp'],
        ['mercado', '/mercado'],
        ['clinica', '/clinica'],
      ]) {
        const url = new URL(
          siblingHref(app(key), '/hoy', 'Hoy'),
          'https://x.test',
        )
        expect(url.pathname).toBe(path)
        expect(url.searchParams.get('return_to')).toBe('/crm/hoy')
      }
    })

    it('keeps Escáner on its offline-ready home alias', () => {
      const url = new URL(siblingHref(app('scan'), '/hoy'), 'https://x.test')
      expect(url.pathname).toBe('/scan/inicio')
    })
  })

  describe('placeHref', () => {
    it('opens a Desk place from Más with the way back to the page left', () => {
      const url = new URL(
        placeHref({ href: '/desk/asistencia' }, '/hoy', 'Hoy'),
        'https://x.test',
      )
      expect(url.pathname).toBe('/desk/asistencia')
      expect(url.searchParams.get('return_to')).toBe('/crm/hoy')
      expect(url.searchParams.get('return_label')).toBe('Hoy')
    })

    it('keeps the place as given when the way back cannot be built', () => {
      expect(
        placeHref({ href: 'https://elsewhere.test/x' }, '/hoy', 'Hoy'),
      ).toBe('https://elsewhere.test/x')
    })
  })
})

describe('shellSwapBlockers', () => {
  beforeAll(() => useStubs('shellSwapBlockers'))

  // A silent update must never reload over a half-written comment or a live call.
  let release = []

  afterEach(() => {
    release.forEach((fn) => fn())
    release = []
    document.body.innerHTML = ''
  })

  function editor(text) {
    const el = document.createElement('div')
    el.setAttribute('contenteditable', 'true')
    el.className = 'ProseMirror'
    el.innerHTML = `<p>${text}</p>`
    document.body.append(el)
    return el
  }

  // Mounts a component that owns an inline edit, as CommentArea does.
  function mountEdit(dirty) {
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      setup() {
        useEditSwapBlocker('comment-edit:C-1', () => dirty.value)
        return () => h('div')
      },
    })
    app.mount(host)
    return app
  }

  describe('unsaved inline edits block the swap', () => {
    it('a saved description in an always-editable editor does not block', () => {
      release.push(...installSwapBlockers())
      editor('Descripción guardada del trato')
      expect(swapBlocker(window, Infinity)).toBeNull()
    })

    it('a dirty comment edit blocks, focused or not, until saved or cancelled', async () => {
      release.push(...installSwapBlockers())
      const dirty = ref(false)
      const app = mountEdit(dirty)
      const el = editor('Cliente pidió otra cotización')
      expect(swapBlocker(window, Infinity)).toBeNull()
      dirty.value = true
      const button = document.createElement('button')
      document.body.append(button)
      button.focus()
      expect(swapBlocker(window, Infinity)).toBe('comment-edit:C-1')
      el.focus()
      expect(swapBlocker(window, Infinity)).toBe('comment-edit:C-1')
      dirty.value = false
      // live-sync's own gate still treats a focused editor as typing.
      expect(swapBlocker(window, Infinity)).toBe('page-not-clean')
      button.focus()
      expect(swapBlocker(window, Infinity)).toBeNull()
      dirty.value = true
      app.unmount()
      await nextTick()
      expect(swapBlocker(window, Infinity)).toBeNull()
    })

    it('a hidden tab with a dirty comment edit is not reloaded', async () => {
      const dirty = ref(true)
      const app = mountEdit(dirty)
      const navigate = vi.fn()
      const watcher = createBundleWatcher({
        versionUrl: '/version.json',
        runningEntry: '/assets/index-old.js',
        app: 'crm-test',
        channel: false,
        fetchEntry: async () => 'index-new.js',
        navigate,
      })
      await watcher.check(true)
      expect(watcher.isStale()).toBe(true)
      const visibility = vi
        .spyOn(document, 'visibilityState', 'get')
        .mockReturnValue('hidden')
      document.dispatchEvent(new Event('visibilitychange'))
      expect(navigate).not.toHaveBeenCalled()
      dirty.value = false
      document.dispatchEvent(new Event('visibilitychange'))
      expect(navigate).toHaveBeenCalledTimes(1)
      visibility.mockRestore()
      watcher.destroy()
      app.unmount()
    })
  })

  describe('telephony blocks the swap until the call ends', () => {
    const idle = {
      call: null,
      onCall: false,
      calling: false,
      popup: false,
      minimized: false,
    }
    it.each([
      ['ringing incoming', { call: {}, popup: true }],
      ['dialing out', { call: {}, calling: true, popup: true }],
      ['active', { call: {}, onCall: true, popup: true }],
      ['minimized', { call: {}, onCall: true, minimized: true }],
    ])('%s call is in progress', (_, state) => {
      expect(callInProgress({ ...idle, ...state })).toBe(true)
    })

    it('a completed call releases the swap', () => {
      expect(callInProgress(idle)).toBe(false)
      let state = { ...idle, call: {}, onCall: true, popup: true }
      release.push(registerCallSwapBlocker('twilio-call', () => state))
      expect(swapBlocker(window, Infinity)).toBe('twilio-call')
      state = { ...idle }
      expect(swapBlocker(window, Infinity)).toBeNull()
    })

    it('leaving Ventas mid-call keeps the blocker until the call ends', () => {
      let state = { ...idle, call: {}, onCall: true, popup: true }
      const releaseOnUnmount = registerCallSwapBlocker(
        'twilio-call',
        () => state,
      )
      releaseOnUnmount() // CallUI unmounts while the WebRTC call is still live
      expect(swapBlocker(window, Infinity)).toBe('twilio-call')
      state = { ...idle } // the call's disconnect handler resets the state
      expect(swapBlocker(window, Infinity)).toBeNull()
      // Re-entering Ventas registers the same name again, replacing the old one.
      release.push(registerCallSwapBlocker('twilio-call', () => idle))
      expect(swapBlocker(window, Infinity)).toBeNull()
    })

    it('a release with no call in progress removes the blocker', () => {
      let state = { ...idle }
      const releaseOnUnmount = registerCallSwapBlocker(
        'exotel-call',
        () => state,
      )
      releaseOnUnmount()
      state = { ...idle, popup: true } // stale state of an unmounted popup
      expect(swapBlocker(window, Infinity)).toBeNull()
    })
  })
})
