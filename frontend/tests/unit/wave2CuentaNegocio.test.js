import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  mutate: vi.fn(),
  seam: vi.fn(),
  call: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  loadShell: vi.fn(),
  shellBoot: null,
}))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => mocks.call(...args),
    frappeRequest: vi.fn(async () => ({})),
    toast: {
      success: (...args) => mocks.toastSuccess(...args),
      error: (...args) => mocks.toastError(...args),
    },
    Button: {
      props: ['label', 'variant', 'loading', 'disabled', 'theme'],
      emits: ['click'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h(
            'button',
            {
              ...attrs,
              type: 'button',
              disabled: props.disabled || props.loading,
              onClick: () => emit('click'),
            },
            props.label,
          ),
    },
  }
})

vi.mock('@/components/ui', async (importOriginal) => {
  const { h } = await import('vue')
  return {
    ...(await importOriginal()),
    AppBar: { render: () => null },
    BottomSheet: {
      props: ['open', 'title'],
      emits: ['update:open'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('section', { role: 'dialog', 'aria-label': props.title }, [
                h('h2', props.title),
                slots.header?.(),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
  }
})

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})

vi.mock('@/composables/muelleShell', async () => {
  const { ref } = await import('vue')
  mocks.shellBoot = ref(null)
  return {
    shellBoot: mocks.shellBoot,
    loadShell: (...args) => mocks.loadShell(...args),
    firstModuleRoute: () => '/hoy',
  }
})

vi.mock('@/components/cuenta/api', () => ({
  read: (...args) => mocks.read(...args),
  mutate: (...args) => mocks.mutate(...args),
  seam: (...args) => mocks.seam(...args),
  storeReadiness: () => new Promise(() => {}),
  turnOnStore: vi.fn(),
  onlineCoupons: vi.fn(async () => ({})),
  saveOnlineCoupons: vi.fn(),
  exportStatus: vi.fn(async () => ({})),
  requestExport: vi.fn(),
  exportDownloadPath: () => '',
  downloadPath: () => '',
  receiptPath: () => '',
}))

vi.mock('@/components/primeros/NegocioSheet.vue', async () => {
  const { h } = await import('vue')
  return {
    __esModule: true,
    default: {
      props: ['open'],
      emits: ['close', 'saved'],
      setup:
        (props, { emit }) =>
        () =>
          h('div', { 'data-sheet-negocio': String(props.open) }, [
            h(
              'button',
              {
                type: 'button',
                'data-testid': 'mock-negocio-save',
                onClick: () => emit('saved', { ok: true }),
              },
              'Save',
            ),
          ]),
    },
  }
})

vi.mock('@/components/ajustes/FacturacionSheet.vue', async (orig) => orig())

import Cuenta from '@/pages/Cuenta.vue'
import DatosFiscales from '@/components/cuenta/DatosFiscales.vue'
import Almacenamiento from '@/components/cuenta/Almacenamiento.vue'
import UsuariosCajas from '@/components/cuenta/UsuariosCajas.vue'
import Aplicaciones from '@/components/cuenta/Aplicaciones.vue'
import TiendaEnLinea from '@/components/cuenta/TiendaEnLinea.vue'
import SaludSistema from '@/components/cuenta/SaludSistema.vue'
import FacturacionSheet from '@/components/ajustes/FacturacionSheet.vue'
import AjustesNegocio from '@/pages/AjustesNegocio.vue'
import { createPagos } from '@/components/cuenta/pagos'

const flush = async () => {
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}

async function find(selector) {
  for (let i = 0; i < 200; i++) {
    const found = document.querySelector(selector)
    if (found) return found
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  return null
}

function makeRouter(initialPath = '/') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { render: () => null } },
      { path: '/:any(.*)', component: { render: () => null } },
    ],
  })
  router.push(initialPath)
  return router
}

describe('Wave 2B — Cuenta IA, trial activation, fiscal cross-links, skeletons, Negocio & Settings cleanup', () => {
  let app, root

  beforeEach(() => {
    mocks.read.mockReset()
    mocks.mutate.mockReset()
    mocks.seam.mockReset()
    mocks.call.mockReset()
    mocks.toastSuccess.mockReset()
    mocks.toastError.mockReset()
    mocks.loadShell.mockReset()
    mocks.loadShell.mockResolvedValue(null)
    mocks.shellBoot.value = null
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
  })

  async function mountWithRouter(component, props = {}, initialPath = '/') {
    const router = makeRouter(initialPath)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.use(router)
    app.mount(root)
    await flush()
    return router
  }

  it('on a trial with activation_choice, clicking «Change to this plan» opens ActivarSheet pre-selected to that plan', async () => {
    const trialBoot = {
      site: { name: 'shop', status: 'Active', plan: 'basico', is_trial: 1 },
      meters: { billing: { is_trial: true, monthly_price_mxn: 299 } },
      invoices: [],
      capabilities: ['activation_choice'],
      store: {
        current_plan: 'basico',
        requested_plan: null,
        plans: [
          { name: 'basico', plan_name: 'Básico', monthly_price_mxn: 299 },
          { name: 'pro', plan_name: 'Pro', monthly_price_mxn: 499 },
          { name: 'premium', plan_name: 'Premium', monthly_price_mxn: 899 },
        ],
        addons: [],
      },
      payment_state: { status: 'ready', authoritative: true, invoices: {} },
    }
    mocks.shellBoot.value = {
      user: { name: 'owner@example.com' },
      account: { cuenta: true, available: true },
    }
    mocks.read.mockImplementation(async (fn, params) => {
      if (fn === 'bootstrap') return trialBoot
      if (fn === 'payment_methods') return { ok: true, cards: [] }
      if (fn === 'activation_quote')
        return {
          ok: true,
          amount_mxn: params?.plan === 'premium' ? 899 : 299,
          choice: {
            plan: params?.plan || 'basico',
            billing_cycle: params?.billing_cycle || 'Mensual',
          },
          options: [
            {
              plan: 'basico',
              plan_name: 'Básico',
              monthly_price_mxn: 299,
              yearly_price_mxn: 2990,
              available: true,
              current: true,
            },
            {
              plan: 'premium',
              plan_name: 'Premium',
              monthly_price_mxn: 899,
              yearly_price_mxn: 8990,
              available: true,
              current: false,
            },
          ],
          lines: [],
        }
      return null
    })

    await mountWithRouter(Cuenta, {}, '/cuenta?tab=tienda')
    await find('[data-testid="cuenta-planes"]')
    await flush()

    // Tab label renamed to Plan
    const tabLabels = [...root.querySelectorAll('[role="radio"]')].map((el) =>
      el.textContent.trim(),
    )
    expect(tabLabels).toEqual(['Summary', 'Billing', 'Plan'])

    // Click «Change to this plan» on Premium (2nd plan-cambiar button)
    const buttons = root.querySelectorAll('[data-testid="plan-cambiar"]')
    buttons[1].click()
    await find('[data-testid="cuenta-activacion"]')
    await flush()

    expect(mocks.read).toHaveBeenCalledWith('activation_quote', {
      plan: 'premium',
      billing_cycle: 'Mensual',
      choose: 1,
    })
    const premiumRadio = document.querySelector(
      '[data-testid="activar-planes"] [data-plan="premium"] input',
    )
    expect(premiumRadio.checked).toBe(true)
    expect(
      document.querySelector('[data-testid="cuenta-confirmar"]'),
    ).toBeNull()
    expect(mocks.mutate).not.toHaveBeenCalled()
  })

  it('cross-links DatosFiscales (/cuenta) and FacturacionSheet (/negocio?hoja=facturacion)', async () => {
    mocks.seam.mockResolvedValue({
      ok: true,
      can_save: true,
      fiscal_ready: false,
      profile: {},
    })
    const door = createPagos({
      read: (...args) => mocks.read(...args),
      mutate: (...args) => mocks.mutate(...args),
      timers: { set: () => 0, clear: () => {} },
    })
    door.boot.value = {
      site: { name: 'shop' },
      capabilities: ['billing_profile'],
    }
    await mountWithRouter(DatosFiscales, { door })
    const toNegocio = root.querySelector('[data-testid="fiscal-link-negocio"]')
    expect(toNegocio).not.toBeNull()
    expect(toNegocio.getAttribute('href')).toBe('/negocio?hoja=facturacion')
    expect(
      root.querySelector('[data-testid="fiscal-ayuda-cfdi"]').textContent,
    ).toContain('invoices Muelle sends you')

    app.unmount()
    root.remove()

    mocks.call.mockResolvedValue({
      disponible: true,
      puede_cambiar: true,
      modo: 'test',
      company: 'Shop',
      estado: { titulo: 'En pruebas' },
      datos: { rfc_editable: true, con_direccion: true },
      regimenes: [],
      pasos: [
        { clave: 'datos', requerido: true, hecho: false, bloqueado: false },
      ],
    })
    await mountWithRouter(FacturacionSheet, { open: true })
    await flush()
    const toCuenta = document.querySelector('[data-fe-link-cuenta]')
    expect(toCuenta).not.toBeNull()
    expect(toCuenta.getAttribute('href')).toBe('/cuenta?tab=facturacion')
    expect(
      document.querySelector('[data-fe-ayuda-cuenta]').textContent,
    ).toContain('invoices you issue to your customers')
  })

  it('renders accessible pulse skeletons instead of bare loading text in /crm/cuenta sections', async () => {
    mocks.seam.mockImplementation(() => new Promise(() => {}))
    const door = createPagos({
      read: () => new Promise(() => {}),
      mutate: vi.fn(),
      timers: { set: () => 0, clear: () => {} },
    })
    door.boot.value = {
      site: { name: 'shop' },
      capabilities: [
        'storage_blocks',
        'seats',
        'apps',
        'storefront_address',
        'billing_profile',
        'health',
      ],
    }

    for (const [Comp, testid, srText] of [
      [Almacenamiento, 'almacenamiento-cargando', 'Checking your storage'],
      [UsuariosCajas, 'usuarios-cargando', 'Checking your users and registers'],
      [Aplicaciones, 'apps-cargando', 'Checking your apps'],
      [TiendaEnLinea, 'tienda-en-linea-cargando', 'Checking your online store'],
      [DatosFiscales, 'fiscal-cargando', 'Checking your tax details'],
      [SaludSistema, 'salud-cargando', 'Checking your system'],
    ]) {
      await mountWithRouter(Comp, { door })
      const skel = root.querySelector(`[data-testid="${testid}"]`)
      expect(skel, testid).not.toBeNull()
      expect(skel.getAttribute('role')).toBe('status')
      expect(skel.querySelector('.sr-only')?.textContent).toContain(srText)
      expect(skel.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0)
      app.unmount()
      root.remove()
    }

    // Cuenta.vue page-level loading skeleton when shellBoot is null
    mocks.shellBoot.value = null
    await mountWithRouter(Cuenta, {}, '/cuenta')
    const pageSkel = root.querySelector('[data-testid="cuenta-cargando"]')
    expect(pageSkel).not.toBeNull()
    expect(pageSkel.getAttribute('role')).toBe('status')
    expect(pageSkel.querySelector('.sr-only')?.textContent).toContain(
      'Loading your plan',
    )
    expect(pageSkel.querySelectorAll('.animate-pulse').length).toBeGreaterThan(
      0,
    )
  })

  it('AjustesNegocio mounts permanent Business details row, Other configuration areas with guards, and collapsed Advanced options', async () => {
    mocks.call.mockResolvedValue({
      areas: [],
      curated: [],
      advanced: [
        {
          key: 'X:y',
          doctype: 'X',
          doctype_label: 'X',
          label: 'Switch Y',
          value: false,
          can_change: true,
        },
      ],
    })
    mocks.shellBoot.value = {
      user: { is_admin: true, nav_role: 'dueno' },
      modules: { equipo: { enabled: true } },
    }

    await mountWithRouter(AjustesNegocio, {}, '/negocio')

    // Permanent Business details row opens NegocioSheet
    const openBtn = root.querySelector('[data-testid="negocio-datos-abrir"]')
    expect(openBtn).not.toBeNull()
    expect(openBtn.textContent).toContain('Business details')
    expect(root.querySelector('[data-sheet-negocio]')).toBeNull()
    openBtn.click()
    await vi.dynamicImportSettled()
    await flush()
    expect(
      root.querySelector('[data-sheet-negocio]')?.dataset.sheetNegocio,
    ).toBe('true')
    root.querySelector('[data-testid="mock-negocio-save"]').click()
    await flush()
    expect(
      root.querySelector('[data-sheet-negocio]')?.dataset.sheetNegocio,
    ).toBe('false')
    expect(mocks.toastSuccess).toHaveBeenCalledWith('Business details saved')

    // Other configuration areas: all 13 links visible for admin owner with equipo enabled
    const otherLinks = [
      ...root.querySelectorAll('[data-negocio-otras-areas] a'),
    ].map((a) => a.getAttribute('href'))
    expect(otherLinks).toEqual([
      '/equipo',
      '/tiendas',
      '/impresion',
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

    // Non-admin manager: /impresion hidden, businessAdmin routes kept
    mocks.shellBoot.value = {
      user: { is_admin: false, nav_role: 'dueno' },
      modules: { equipo: { enabled: true } },
    }
    await flush()
    const nonAdminLinks = [
      ...root.querySelectorAll('[data-negocio-otras-areas] a'),
    ].map((a) => a.getAttribute('href'))
    expect(nonAdminLinks).not.toContain('/impresion')
    expect(nonAdminLinks).toContain('/tiendas')
    expect(nonAdminLinks).toContain('/equipo')

    // Regular staff without business management: only /equipo when enabled
    mocks.shellBoot.value = {
      user: { is_admin: false, nav_role: 'caja' },
      modules: { equipo: { enabled: true } },
    }
    await flush()
    const staffLinks = [
      ...root.querySelectorAll('[data-negocio-otras-areas] a'),
    ].map((a) => a.getAttribute('href'))
    expect(staffLinks).toEqual(['/equipo'])

    // Advanced options disclosure starts collapsed with new label
    const advBtn = root.querySelector('#negocio-todos')
    expect(advBtn.textContent).toContain('Advanced options (1)')
    expect(advBtn.getAttribute('aria-expanded')).toBe('false')
    expect(root.querySelector('[data-negocio="X:y"]')).toBeNull()
    advBtn.click()
    await flush()
    expect(advBtn.getAttribute('aria-expanded')).toBe('true')
    expect(root.querySelector('[data-negocio="X:y"]')).not.toBeNull()
  })

  it('strips external docs.frappe.io link from ERPNextSettings.vue', () => {
    const src = readFileSync(
      resolve(__dirname, '../../src/components/Settings/ERPNextSettings.vue'),
      'utf8',
    )
    expect(src).not.toContain('docs.frappe.io')
  })
})
