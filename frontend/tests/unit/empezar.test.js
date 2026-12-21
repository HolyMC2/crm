import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import Empezar from '@/pages/Empezar.vue'

const server = vi.hoisted(() => ({
  call: vi.fn(),
  loadShell: vi.fn(() => Promise.resolve()),
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => server.call(...args),
    toast: server.toast,
    Button: {
      props: ['label'],
      setup(props, { attrs }) {
        return () => h('button', { type: 'button', ...attrs }, props.label)
      },
    },
  }
})

vi.mock('vue-router', async () => {
  const { h } = await import('vue')
  return {
    RouterLink: {
      props: ['to'],
      setup(props, { slots, attrs }) {
        const href =
          typeof props.to === 'string' ? props.to : props.to?.path || ''
        return () => h('a', { ...attrs, 'data-to': href }, slots.default?.())
      },
    },
  }
})

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})

vi.mock('@/composables/muelleShell', () => ({
  loadShell: (...args) => server.loadShell(...args),
}))

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    AppBar: { render: () => null },
    StatusChip: {
      props: ['label', 'tone'],
      setup(props, { attrs }) {
        return () =>
          h('span', { ...attrs, 'data-tone': props.tone }, props.label)
      },
    },
  }
})

const cleanups = []

async function flush() {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

function sampleCatalog() {
  return {
    countries: [
      {
        code: 'CO',
        name: 'Colombia',
        frappe_country: 'Colombia',
        currency: 'COP',
        timezone: 'America/Bogota',
        tax_id_label: 'NIT',
        tax_id_hint: '900123456-8',
        tax_label: 'IVA',
        tax_rate: 19.0,
      },
      {
        code: 'PE',
        name: 'Perú',
        frappe_country: 'Peru',
        currency: 'PEN',
        timezone: 'America/Lima',
        tax_id_label: 'RUC',
        tax_id_hint: '20100047218',
        tax_label: 'IGV',
        tax_rate: 18.0,
      },
      {
        code: 'US',
        name: 'Estados Unidos',
        frappe_country: 'United States',
        currency: 'USD',
        timezone: 'America/New_York',
        tax_id_label: 'EIN',
        tax_id_hint: '12-3456789',
        tax_label: 'Sales Tax',
        tax_rate: 0.0,
      },
      {
        code: 'GLOBAL',
        name: 'Otro país',
        frappe_country: 'Other',
        currency: 'USD',
        timezone: 'UTC',
        tax_id_label: 'ID fiscal',
        tax_id_hint: 'Opcional',
        tax_label: 'Impuesto',
        tax_rate: 0.0,
      },
    ],
    currencies: ['COP', 'PEN', 'USD', 'EUR'],
    verticals: [
      {
        code: 'retail',
        label: 'Tienda o comercio',
        description: 'Ventas en mostrador, inventario y lista de precios.',
        icon: 'lucide-store',
        industry_profiles: ['retail'],
        recommended_route: '/pos',
      },
      {
        code: 'services',
        label: 'Servicios o agencia',
        description: 'Cotizaciones, proyectos, cobros y seguimiento.',
        icon: 'lucide-briefcase',
        industry_profiles: ['services'],
        recommended_route: '/hoy',
      },
      {
        code: 'healthcare',
        label: 'Clínica o consultorio',
        description: 'Pacientes, citas, recepción y cobro en mostrador.',
        icon: 'lucide-heart-pulse',
        industry_profiles: ['healthcare'],
        recommended_route: '/hoy',
      },
    ],
    team_sizes: [
      { code: '1-3', label: '1 a 3 personas', recommended_tier: 'starter' },
      { code: '4-15', label: '4 a 15 personas', recommended_tier: 'growing' },
      {
        code: '16+',
        label: 'Más de 15 personas',
        recommended_tier: 'growing',
      },
    ],
    tiers: {
      starter: {
        code: 'starter',
        label: 'Empezar',
        description: 'Operación ágil para arrancar hoy sin opciones de más.',
      },
      growing: {
        code: 'growing',
        label: 'En marcha',
        description: 'Equipo en crecimiento con permisos claros.',
      },
      multi_branch: {
        code: 'multi_branch',
        label: 'Cadena',
        description: 'Control por sucursal y traslados.',
      },
    },
    current: {
      company_name: '',
      country: 'CO',
      currency: 'COP',
      tax_id: '',
      wizard_state: 'pendiente',
    },
  }
}

async function mountPage() {
  const el = document.createElement('div')
  document.body.append(el)
  const app = createApp({ render: () => h(Empezar) })
  app.mount(el)
  cleanups.push(() => {
    app.unmount()
    el.remove()
  })
  await flush()
  return el
}

function setInputValue(input, value) {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

beforeEach(() => {
  server.call.mockReset()
  server.loadShell.mockReset()
  server.loadShell.mockResolvedValue()
  server.toast.success.mockReset()
  server.toast.error.mockReset()
})

afterEach(() => {
  while (cleanups.length) cleanups.pop()()
})

describe('Empezar.vue', () => {
  it('switches country and currency automatically and validates tax IDs live', async () => {
    server.call.mockImplementation(async (method, payload) => {
      if (method === 'abordo.onboarding_spa.obtener_catalogo_inicio') {
        return sampleCatalog()
      }
      if (method === 'abordo.onboarding_spa.validar_identificador_fiscal') {
        if (payload.tax_id === '20100047218') {
          return {
            valid: true,
            empty: false,
            country: 'PE',
            normalized: '20100047218',
            label: 'RUC',
            message: '',
          }
        }
        return {
          valid: false,
          empty: false,
          country: payload.country,
          normalized: payload.tax_id,
          label: 'RUC',
          message: 'El dígito verificador del RUC no coincide.',
        }
      }
      return null
    })

    const el = await mountPage()
    const currencySelect = el.querySelector('[data-select-currency]')
    expect(currencySelect.value).toBe('COP')

    el.querySelector('[data-country-card="PE"]').click()
    await flush()
    expect(currencySelect.value).toBe('PEN')

    const taxInput = el.querySelector('[data-input-tax-id]')
    setInputValue(taxInput, '20100047219')
    taxInput.dispatchEvent(new Event('blur'))
    await flush()
    expect(el.querySelector('[data-tax-invalid]').textContent).toContain(
      'no coincide',
    )

    setInputValue(taxInput, '20100047218')
    taxInput.dispatchEvent(new Event('blur'))
    await flush()
    expect(el.querySelector('[data-tax-valid]').textContent).toContain(
      '20100047218',
    )
  })

  it('completes the 3-step wizard, previews tiers and shows /hoy, /pos and /bancos links', async () => {
    server.call.mockImplementation(async (method, payload) => {
      if (method === 'abordo.onboarding_spa.obtener_catalogo_inicio') {
        return sampleCatalog()
      }
      if (method === 'abordo.onboarding_spa.validar_identificador_fiscal') {
        return {
          valid: true,
          empty: false,
          country: payload.country,
          normalized: '800197268-4',
          label: 'NIT',
          message: '',
        }
      }
      if (method === 'abordo.onboarding_spa.completar_inicio_rapido') {
        return {
          ok: true,
          company: payload.company_name,
          company_name: payload.company_name,
          country: payload.country,
          country_name: 'Colombia',
          currency: payload.currency,
          operation_tier: 'multi_branch',
          operation_tier_label: 'Cadena',
          next_route: '/hoy',
          quick_links: [
            {
              label: 'Ir a Hoy',
              route: '/hoy',
              description: 'Resumen diario y próximos pasos.',
              external: false,
            },
            {
              label: 'Abrir punto de venta',
              route: '/pos',
              description: 'Empieza a cobrar en mostrador.',
              external: true,
            },
            {
              label: 'Ver bancos y caja',
              route: '/bancos',
              description: 'Consulta tus saldos y movimientos.',
              external: false,
            },
          ],
        }
      }
      return null
    })

    const el = await mountPage()

    // Step 1 requires business name before advancing.
    el.querySelector('[data-btn-next-1]').click()
    await flush()
    expect(el.querySelector('[data-empezar-step-error]').textContent).toContain(
      'nombre de tu negocio',
    )

    setInputValue(el.querySelector('[data-input-company]'), 'Bodega Bogotá')
    setInputValue(el.querySelector('[data-input-tax-id]'), '800197268-4')
    el.querySelector('[data-btn-next-1]').click()
    await flush()

    // Step 2: tier preview responds to team size and branch pills.
    expect(el.querySelector('[data-empezar-paso-2]')).toBeTruthy()
    expect(el.querySelector('[data-tier-badge]').textContent).toBe('Empezar')

    el.querySelector('[data-team-size="4-15"]').click()
    await flush()
    expect(el.querySelector('[data-tier-badge]').textContent).toBe('En marcha')

    el.querySelector('[data-branch-pill="2"]').click()
    await flush()
    expect(el.querySelector('[data-tier-badge]').textContent).toBe('Cadena')

    el.querySelector('[data-vertical-card="services"]').click()
    el.querySelector('[data-btn-next-2]').click()
    await flush()

    // Step 3: summary + opening cash + 1-tap activation.
    expect(el.querySelector('[data-empezar-paso-3]')).toBeTruthy()
    expect(el.querySelector('[data-empezar-resumen]').textContent).toContain(
      'Bodega Bogotá',
    )
    setInputValue(el.querySelector('[data-input-opening-cash]'), '150000')
    el.querySelector('[data-empezar-activar]').click()
    await flush()

    const submitCall = server.call.mock.calls.find(
      ([method]) => method === 'abordo.onboarding_spa.completar_inicio_rapido',
    )
    expect(submitCall).toBeTruthy()
    expect(submitCall[1]).toMatchObject({
      company_name: 'Bodega Bogotá',
      country: 'CO',
      currency: 'COP',
      vertical: 'services',
      team_size: '4-15',
      branches: 2,
      tax_id: '800197268-4',
      opening_cash: 150000,
    })

    expect(el.querySelector('[data-empezar-exito]')).toBeTruthy()
    expect(el.querySelector('[data-quick-link="/hoy"]')).toBeTruthy()
    expect(el.querySelector('[data-quick-link="/pos"]')).toBeTruthy()
    expect(el.querySelector('[data-quick-link="/bancos"]')).toBeTruthy()
    expect(server.loadShell).toHaveBeenCalledWith({ refresh: true })
    expect(server.toast.success).toHaveBeenCalled()
  })

  it('uses /posapp/ in fallback quick links when server returns none', async () => {
    server.call.mockImplementation(async (method, payload) => {
      if (method === 'abordo.onboarding_spa.obtener_catalogo_inicio') {
        return sampleCatalog()
      }
      if (method === 'abordo.onboarding_spa.completar_inicio_rapido') {
        return {
          ok: true,
          company: payload.company_name,
          company_name: payload.company_name,
          country: payload.country,
          country_name: 'Colombia',
          currency: payload.currency,
          operation_tier: 'starter',
          operation_tier_label: 'Empezar',
          quick_links: [],
        }
      }
      return null
    })

    const el = await mountPage()
    setInputValue(el.querySelector('[data-input-company]'), 'Café Central')
    el.querySelector('[data-btn-next-1]').click()
    await flush()
    el.querySelector('[data-btn-next-2]').click()
    await flush()
    el.querySelector('[data-empezar-activar]').click()
    await flush()

    expect(server.loadShell).toHaveBeenCalledWith({ refresh: true })
    expect(el.querySelector('[data-quick-link="/posapp/"]')).toBeTruthy()
    expect(el.querySelector('[data-quick-link="/pos"]')).toBeNull()
  })

  it('recovers cleanly from catalog load and submission errors', async () => {
    let attempts = 0
    server.call.mockImplementation(async (method) => {
      if (method === 'abordo.onboarding_spa.obtener_catalogo_inicio') {
        attempts += 1
        if (attempts === 1) {
          throw Object.assign(new Error('load failed'), {
            messages: ['No se pudo conectar con el servidor.'],
          })
        }
        return sampleCatalog()
      }
      if (method === 'abordo.onboarding_spa.completar_inicio_rapido') {
        throw Object.assign(new Error('save failed'), {
          messages: ['No se pudo activar todavía. Intenta de nuevo.'],
        })
      }
      return null
    })

    const el = await mountPage()
    expect(el.querySelector('[data-empezar-load-error]').textContent).toContain(
      'No se pudo conectar',
    )

    el.querySelector('[data-empezar-retry]').click()
    await flush()
    expect(el.querySelector('[data-empezar-paso-1]')).toBeTruthy()

    setInputValue(el.querySelector('[data-input-company]'), 'Mi Tienda')
    el.querySelector('[data-btn-next-1]').click()
    await flush()
    el.querySelector('[data-btn-next-2]').click()
    await flush()
    el.querySelector('[data-empezar-activar]').click()
    await flush()

    expect(el.querySelector('[data-empezar-step-error]').textContent).toContain(
      'No se pudo activar todavía.',
    )
    expect(el.querySelector('[data-empezar-paso-3]')).toBeTruthy()
    expect(server.toast.error).toHaveBeenCalled()
  })

  it('preserves state when navigating back and blocks negative opening cash', async () => {
    server.call.mockImplementation(async (method) => {
      if (method === 'abordo.onboarding_spa.obtener_catalogo_inicio') {
        return sampleCatalog()
      }
      return null
    })

    const el = await mountPage()
    el.querySelector('[data-country-card="GLOBAL"]').click()
    await flush()

    const currencySelect = el.querySelector('[data-select-currency]')
    expect(currencySelect.value).toBe('USD')
    currencySelect.value = 'EUR'
    currencySelect.dispatchEvent(new Event('change', { bubbles: true }))
    setInputValue(el.querySelector('[data-input-company]'), 'Studio Global')
    el.querySelector('[data-btn-next-1]').click()
    await flush()

    el.querySelector('[data-vertical-card="healthcare"]').click()
    el.querySelector('[data-btn-next-2]').click()
    await flush()

    setInputValue(el.querySelector('[data-input-opening-cash]'), '-10')
    el.querySelector('[data-empezar-activar]').click()
    await flush()
    expect(el.querySelector('[data-empezar-step-error]').textContent).toContain(
      'negativo',
    )
    expect(
      server.call.mock.calls.filter(
        ([method]) =>
          method === 'abordo.onboarding_spa.completar_inicio_rapido',
      ),
    ).toHaveLength(0)

    el.querySelector('[data-btn-back-3]').click()
    await flush()
    expect(el.querySelector('[data-empezar-paso-2]')).toBeTruthy()

    el.querySelector('[data-btn-back-2]').click()
    await flush()
    expect(el.querySelector('[data-input-company]').value).toBe('Studio Global')
    expect(el.querySelector('[data-select-currency]').value).toBe('EUR')
  })
})
