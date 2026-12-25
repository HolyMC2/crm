import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { SHELL_MODULES } from '@/vendor/muelle-shell/contracts'
import {
  ACCOUNTANT_POWER_TOOLS,
  FISCAL_MX_APP,
  OPERATION_TIERS,
  OPERATION_TIER_META,
  arrangeShell,
} from '@/utils/shellLayout'
import AjustesNegocio from '@/pages/AjustesNegocio.vue'

const uiState = vi.hoisted(() => ({
  call: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  loadShell: vi.fn(),
}))

vi.mock('frappe-ui', async () => {
  const { h: render } = await import('vue')
  return {
    call: (...args) => uiState.call(...args),
    toast: {
      success: (...args) => uiState.toastSuccess(...args),
      error: (...args) => uiState.toastError(...args),
    },
    Button: {
      props: ['label'],
      setup: (p) => () => render('button', p.label),
    },
  }
})

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})

vi.mock('@/components/ui', async () => {
  const { chipClass } = await import('@/components/ui/chipClass')
  return { AppBar: { render: () => null }, chipClass }
})

vi.mock('@/composables/muelleShell', async () => {
  const { ref } = await import('vue')
  uiState.shellBoot = ref(null)
  return {
    loadShell: (...args) => uiState.loadShell(...args),
    shellBoot: uiState.shellBoot,
  }
})

vi.mock('@/components/ajustes/FacturacionSheet.vue', () => ({
  default: { render: () => null },
}))

const modulesOf = (...keys) =>
  keys.map((key) => {
    const meta = SHELL_MODULES.find((module) => module.key === key)
    return { ...meta, to: meta.basePath }
  })

const keysOf = (list) => list.map((place) => place.key)

const POS = { key: 'pos', label: 'POS', icon: 'lucide-receipt' }
const TALLER = { key: 'taller', label: 'Taller', icon: 'lucide-wrench' }
const CLINICA = { key: 'clinica', label: 'Clínica', icon: 'lucide-stethoscope' }
const SCAN = { key: 'scan', label: 'Escáner', icon: 'lucide-scan-barcode' }

const FULL_SHOP_MODULES = modulesOf(
  'hoy',
  'pendientes',
  'proyectos',
  'agenda',
  'contactos',
  'ventas',
  'cobranza',
  'compras',
  'gastos',
  'resultados',
  'bancos',
  'efectivo',
  'productos',
  'garantias',
  'encuestas',
  'equipo',
  'archivos',
  'manual',
  'documentos',
  'inventario',
  'avisos',
)

describe('progressive disclosure tiers — arrangeShell', () => {
  it('exposes all four canonical operational tiers and Spanish metadata', () => {
    expect(OPERATION_TIERS).toEqual([
      'starter',
      'growing',
      'multi_branch',
      'controller',
    ])
    expect(OPERATION_TIERS.map((k) => OPERATION_TIER_META[k].label)).toEqual([
      'Empezar',
      'En marcha',
      'Cadena',
      'Modo Contador',
    ])
  })

  it('starter: gives a focused 4-slot dock (Hoy, POS, Productos, Dinero) and folds advanced modules cleanly without losing access', () => {
    const arranged = arrangeShell({
      role: 'dueno',
      modules: FULL_SHOP_MODULES,
      apps: [POS, SCAN],
      operationTier: 'starter',
      accountantLens: false,
    })

    expect(keysOf(arranged.bar)).toEqual(['hoy', 'pos', 'productos', 'bancos'])
    // Advanced modules are folded into hidden (Más › Ocultos & search), never removed.
    const hiddenKeys = keysOf(arranged.hidden)
    for (const key of [
      'ventas',
      'compras',
      'inventario',
      'equipo',
      'resultados',
    ]) {
      expect(hiddenKeys).toContain(key)
      expect(keysOf(arranged.rest)).toContain(key)
    }
    expect(arranged.accountantTools).toEqual([])
  })

  it('starter: adapts to active vertical (Taller or Clínica) while keeping Dinero on the 4-slot dock', () => {
    const tallerShop = arrangeShell({
      role: 'dueno',
      modules: FULL_SHOP_MODULES,
      apps: [POS, TALLER],
      operationTier: 'starter',
      activeVertical: 'taller',
    })
    expect(keysOf(tallerShop.bar)).toEqual(['hoy', 'pos', 'taller', 'bancos'])

    const clinicWithoutPos = arrangeShell({
      role: 'dueno',
      modules: modulesOf(
        'hoy',
        'agenda',
        'contactos',
        'bancos',
        'ventas',
        'equipo',
      ),
      apps: [CLINICA],
      operationTier: 'starter',
    })
    expect(keysOf(clinicWithoutPos.bar)).toEqual([
      'hoy',
      'clinica',
      'bancos',
      'contactos',
    ])
  })

  it('growing: unfolds Ventas, Compras, Inventario, Equipo, and Resultados into visible navigation', () => {
    const arranged = arrangeShell({
      role: 'dueno',
      modules: FULL_SHOP_MODULES,
      apps: [POS, SCAN],
      operationTier: 'growing',
      accountantLens: false,
    })

    expect(arranged.hidden).toEqual([])
    const visible = [...keysOf(arranged.bar), ...keysOf(arranged.more)]
    for (const key of [
      'ventas',
      'compras',
      'inventario',
      'equipo',
      'resultados',
    ]) {
      expect(visible).toContain(key)
    }
    // Growing modules lead Más in clean priority order.
    expect(keysOf(arranged.more).slice(0, 5)).toEqual([
      'ventas',
      'compras',
      'inventario',
      'equipo',
      'resultados',
    ])
  })

  it('multi_branch: elevates Tiendas and multi-branch ops for owners without granting Tiendas to cashiers', () => {
    const owner = arrangeShell({
      role: 'dueno',
      modules: FULL_SHOP_MODULES,
      apps: [POS, SCAN],
      operationTier: 'multi_branch',
    })
    expect(keysOf(owner.bar)).toEqual([
      'hoy',
      'tiendas',
      'resultados',
      'inventario',
    ])
    expect(owner.bar.find((p) => p.key === 'tiendas')?.to).toBe('/tiendas')
    expect(keysOf(owner.more).slice(0, 3)).toEqual([
      'compras',
      'equipo',
      'efectivo',
    ])

    // DD18: a cashier never gets Tiendas elevated on multi_branch.
    const cashier = arrangeShell({
      role: 'cajero',
      modules: modulesOf('hoy', 'productos', 'documentos', 'pendientes'),
      apps: [POS],
      operationTier: 'multi_branch',
    })
    expect(keysOf(cashier.bar)).not.toContain('tiendas')
    expect(keysOf(cashier.more)).not.toContain('tiendas')
  })

  it('accountantLens: surfaces full Contabilidad/Bancos power tools on ANY tier (including starter)', () => {
    const expectedToolKeys = [
      'estados-financieros',
      'polizas',
      'cierre',
      'balanza',
      'catalogo',
      'activos',
      'monedas',
      'consolidacion',
      'presupuestos',
    ]
    for (const tier of OPERATION_TIERS) {
      const arranged = arrangeShell({
        role: 'dueno',
        modules: FULL_SHOP_MODULES,
        apps: [POS],
        operationTier: tier,
        accountantLens: true,
      })
      expect(arranged.accountantLens).toBe(true)
      expect(arranged.accountantTools.map((t) => t.key)).toEqual(
        expectedToolKeys,
      )
      expect(
        arranged.accountantTools.find((t) => t.key === 'estados-financieros')
          ?.to,
      ).toBe('/bancos/estados')
      // Even on starter, accounting modules are never auto-folded when accountantLens is on.
      const hiddenKeys = keysOf(arranged.hidden)
      for (const accKey of [
        'bancos',
        'efectivo',
        'gastos',
        'cobranza',
        'resultados',
      ]) {
        expect(hiddenKeys).not.toContain(accKey)
      }
    }
  })

  it.each(
    OPERATION_TIERS.flatMap((tier) =>
      [true, false].flatMap((lens) =>
        [true, false].map((emc) => ({ tier, lens, emc })),
      ),
    ),
  )(
    'tier $tier, lens $lens, Contador installed $emc: exactly its accounting doors',
    ({ tier, lens, emc }) => {
      const { accountantTools } = arrangeShell({
        role: 'dueno',
        modules: FULL_SHOP_MODULES,
        apps: [POS],
        operationTier: tier,
        accountantLens: lens,
        hasApp: (app) => emc && app === FISCAL_MX_APP,
      })
      const books = [
        'estados-financieros',
        'polizas',
        'cierre',
        'balanza',
        'catalogo',
        'activos',
        'monedas',
        'consolidacion',
        'presupuestos',
      ]
      const shows = lens || tier === 'controller'
      expect(keysOf(accountantTools)).toEqual(
        shows ? [...books, ...(emc ? ['contador'] : [])] : [],
      )
      const labels = accountantTools.map((tool) => tool.label)
      expect(new Set(labels).size).toBe(labels.length)
    },
  )

  it('ACCOUNTANT_POWER_TOOLS points only to real routes declared in router.js with zero broken links', () => {
    const routerSource = readFileSync(
      resolve(__dirname, '../../src/router.js'),
      'utf8',
    )
    const declaredPaths = new Set(
      [...routerSource.matchAll(/path:\s*'([^']+)'/g)].map((m) => m[1]),
    )
    const toolPaths = ACCOUNTANT_POWER_TOOLS.map((tool) => tool.to)
    expect(toolPaths).not.toContain('/bancos/estados-financieros')
    for (const expectedPath of [
      '/bancos/estados',
      '/bancos/polizas',
      '/bancos/cierre',
      '/bancos/balanza',
      '/bancos/catalogo',
      '/bancos/activos',
      '/bancos/monedas',
      '/bancos/consolidacion',
      '/bancos/presupuestos',
      '/bancos/fiscal-mx',
    ]) {
      expect(toolPaths).toContain(expectedPath)
      expect(declaredPaths.has(expectedPath), expectedPath).toBe(true)
    }
    for (const tool of ACCOUNTANT_POWER_TOOLS) {
      expect(declaredPaths.has(tool.to), `${tool.key} -> ${tool.to}`).toBe(true)
    }
  })

  it('controller tier automatically surfaces full accounting dock and power tools', () => {
    const arranged = arrangeShell({
      role: 'dueno',
      modules: FULL_SHOP_MODULES,
      apps: [POS],
      operationTier: 'controller',
      accountantLens: false,
      hasApp: () => true,
    })
    expect(arranged.accountantLens).toBe(true)
    expect(keysOf(arranged.bar)).toEqual([
      'hoy',
      'bancos',
      'efectivo',
      'gastos',
    ])
    expect(arranged.accountantTools.length).toBe(ACCOUNTANT_POWER_TOOLS.length)
  })

  it('accountantLens respects DD18 permissions: no power tools when worker lacks Bancos', () => {
    const arranged = arrangeShell({
      role: 'cajero',
      modules: modulesOf('hoy', 'productos', 'pendientes'),
      apps: [POS],
      operationTier: 'starter',
      accountantLens: true,
    })
    expect(arranged.accountantTools).toEqual([])
  })

  it('respects user explicit custom pins, order, and hidden preferences across tiers', () => {
    const arranged = arrangeShell({
      role: 'dueno',
      modules: FULL_SHOP_MODULES,
      apps: [POS, SCAN],
      operationTier: 'starter',
      accountantLens: false,
      layout: {
        source: 'personal',
        dock: ['ventas', 'compras', 'inventario'],
        order: ['equipo', 'resultados', 'productos'],
        hidden: ['encuestas'],
      },
    })
    expect(keysOf(arranged.bar)).toEqual([
      'hoy',
      'ventas',
      'compras',
      'inventario',
    ])
    expect(keysOf(arranged.more).slice(0, 3)).toEqual([
      'equipo',
      'resultados',
      'productos',
    ])
    // Personal layout owns hidden: starter does not clobber it.
    expect(keysOf(arranged.hidden)).toEqual(['encuestas'])
  })
})

describe('AjustesNegocio — Nivel de operación selector', () => {
  let app
  let host

  const flush = async () => {
    await Promise.resolve()
    await nextTick()
    await Promise.resolve()
    await nextTick()
  }

  async function mountPage(pageOverride = {}, query = {}) {
    uiState.call.mockReset()
    uiState.toastSuccess.mockReset()
    uiState.toastError.mockReset()
    uiState.loadShell.mockReset()
    uiState.loadShell.mockResolvedValue({})

    const page = {
      areas: [{ key: 'ventas', label: 'Ventas' }],
      curated: [
        {
          key: 'crm.prospectos',
          area: 'ventas',
          kind: 'screen',
          label: 'Cómo registras prospectos',
          to: '/prospectos?ajustes=1',
        },
      ],
      advanced: [],
      operation_tier: {
        tier: 'growing',
        can_change: true,
        accountant_lens: false,
      },
      ...pageOverride,
    }
    uiState.call.mockResolvedValueOnce(page)

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/negocio', component: AjustesNegocio },
        { path: '/prospectos', component: { render: () => null } },
      ],
    })
    await router.push({ path: '/negocio', query })
    await router.isReady()

    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(AjustesNegocio) })
    app.config.globalProperties.__ = (s) => s
    app.use(router)
    app.mount(host)
    await flush()
  }

  afterEach(() => {
    app?.unmount()
    host?.remove()
    app = null
    host = null
  })

  it('renders Empezar · En marcha · Cadena · Modo Contador and switches tier in 1 tap', async () => {
    await mountPage()
    const radios = [
      ...host.querySelectorAll('[data-negocio-nivel] [role="radio"]'),
    ]
    expect(radios.map((el) => el.dataset.tier)).toEqual([
      'starter',
      'growing',
      'multi_branch',
      'controller',
    ])
    expect(
      host.querySelector('[data-tier="growing"]').getAttribute('aria-checked'),
    ).toBe('true')
    expect(host.textContent).toContain('Empezar')
    expect(host.textContent).toContain('En marcha')
    expect(host.textContent).toContain('Cadena')
    expect(host.textContent).toContain('Modo Contador')

    uiState.call.mockResolvedValueOnce({ operation_tier: 'multi_branch' })
    host.querySelector('[data-tier="multi_branch"]').click()
    await flush()

    expect(uiState.call).toHaveBeenLastCalledWith(
      'crm.api.shell.set_operation_tier',
      { tier: 'multi_branch' },
    )
    expect(
      host
        .querySelector('[data-tier="multi_branch"]')
        .getAttribute('aria-checked'),
    ).toBe('true')
    expect(uiState.loadShell).toHaveBeenCalledWith({ refresh: true })
    expect(uiState.toastSuccess).toHaveBeenCalledWith(
      'Nivel de operación: Cadena',
    )
  })

  it('rolls back tier selection and notifies when server refuses', async () => {
    await mountPage()
    uiState.call.mockRejectedValueOnce({
      messages: ['Solo el dueño cambia esto.'],
    })
    host.querySelector('[data-tier="starter"]').click()
    await flush()

    expect(
      host.querySelector('[data-tier="growing"]').getAttribute('aria-checked'),
    ).toBe('true')
    expect(uiState.toastError).toHaveBeenCalled()
    expect(uiState.loadShell).not.toHaveBeenCalled()
  })

  it('toggles per-user Vista Contador independently on any tier', async () => {
    await mountPage({
      operation_tier: {
        tier: 'starter',
        can_change: false,
        accountant_lens: false,
      },
    })
    // Non-owner cannot switch tenant tier, but CAN toggle their own Vista Contador!
    expect(host.querySelector('[data-tier="growing"]').disabled).toBe(true)

    uiState.call.mockResolvedValueOnce({ accountant_lens: true })
    const lensSwitch = host.querySelector(
      '[data-negocio-vista-contador] [role="switch"]',
    )
    lensSwitch.click()
    await flush()

    expect(uiState.call).toHaveBeenLastCalledWith(
      'crm.api.shell.set_accountant_lens',
      { enabled: 1 },
    )
    expect(lensSwitch.getAttribute('aria-checked')).toBe('true')
    expect(uiState.loadShell).toHaveBeenCalledWith({ refresh: true })
  })

  it('lists every configuration door once, and only to who manages the business', async () => {
    const doors = () =>
      [...host.querySelectorAll('[data-negocio-otras-areas] a')].map((el) =>
        el.getAttribute('href'),
      )
    uiState.shellBoot.value = { user: { nav_role: 'dueno' }, modules: {} }
    await mountPage()
    expect(doors()).toEqual([
      '/tiendas',
      '/disparadores',
      '/negocio/terminales',
      '/negocio/cobros',
      '/negocio/envios',
      '/negocio/modulos',
      '/negocio/campos',
      '/negocio/autonomia',
      '/negocio/avisos',
      '/negocio/integraciones',
      '/empezar',
    ])
    expect(host.querySelector('[data-negocio-herramientas]')).toBeNull()
    app.unmount()
    host.remove()

    uiState.shellBoot.value = { user: { nav_role: 'vendedor' }, modules: {} }
    await mountPage()
    expect(doors()).toEqual([])
    uiState.shellBoot.value = null
  })
})
