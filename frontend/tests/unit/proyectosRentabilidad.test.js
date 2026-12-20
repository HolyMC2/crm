import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import ProyectosRentabilidad from '@/pages/ProyectosRentabilidad.vue'

const apiMock = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('frappe-ui', () => ({
  call: (...args) => apiMock.call(...args),
}))

vi.mock('@/components/ui', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    BottomSheet: {
      name: 'BottomSheet',
      props: ['open', 'title', 'subtitle', 'dismissible'],
      emits: ['update:open'],
      setup(props, { slots }) {
        return () =>
          props.open
            ? h('div', { 'data-ui-sheet': '', role: 'dialog' }, [
                props.title ? h('h2', props.title) : null,
                slots.default?.(),
                slots.actions
                  ? h('div', { 'data-ui-sheet-actions': '' }, slots.actions())
                  : null,
              ])
            : null
      },
    },
  }
})

const SAMPLE_RESUMEN = {
  company: 'Taller Norte',
  currency: 'USD',
  today: '2026-05-10',
  can_log_hours: true,
  can_create_invoice: true,
  activity_types: ['Servicio', 'Diseño', 'Desarrollo'],
  kpis: {
    active_projects: 2,
    total_projects: 3,
    healthy_projects: 1,
    at_risk_projects: 1,
    over_budget_projects: 1,
    unbilled_hours: 25.5,
    unbilled_amount: 3060,
    billed_revenue: 9000,
    actual_cost: 6400,
    gross_margin: 2600,
    average_margin_pct: 28.9,
  },
  projects: [
    {
      name: 'PROJ-0002',
      project_name: 'Migración de tienda',
      customer: 'Cliente Beta',
      company: 'Taller Norte',
      status: 'Open',
      status_label: 'Activo',
      is_active: true,
      budget: 5000,
      labor_cost: 4200,
      supplier_expenses: 1200,
      actual_cost: 5400,
      billed_revenue: 4000,
      unbilled_hours: 15,
      unbilled_amount: 1800,
      unbilled_count: 2,
      logged_hours: 45,
      billable_hours: 45,
      gross_margin: -1400,
      gross_margin_pct: -35,
      budget_utilization_pct: 108,
      budget_remaining: -400,
      health: 'excedido',
      health_label: 'Excedido',
    },
    {
      name: 'PROJ-0001',
      project_name: 'Rediseño web comercial',
      customer: 'Cliente Alfa',
      company: 'Taller Norte',
      status: 'Open',
      status_label: 'Activo',
      is_active: true,
      budget: 10000,
      labor_cost: 800,
      supplier_expenses: 200,
      actual_cost: 1000,
      billed_revenue: 5000,
      unbilled_hours: 10.5,
      unbilled_amount: 1260,
      unbilled_count: 1,
      logged_hours: 15.5,
      billable_hours: 15.5,
      gross_margin: 4000,
      gross_margin_pct: 80,
      budget_utilization_pct: 10,
      budget_remaining: 9000,
      health: 'saludable',
      health_label: 'Saludable',
    },
    {
      name: 'PROJ-0003',
      project_name: 'Auditoría interna',
      customer: '',
      company: 'Taller Norte',
      status: 'Completed',
      status_label: 'Completado',
      is_active: false,
      budget: 0,
      labor_cost: 0,
      supplier_expenses: 0,
      actual_cost: 0,
      billed_revenue: 0,
      unbilled_hours: 0,
      unbilled_amount: 0,
      unbilled_count: 0,
      logged_hours: 0,
      billable_hours: 0,
      gross_margin: 0,
      gross_margin_pct: 0,
      budget_utilization_pct: 0,
      budget_remaining: 0,
      health: 'saludable',
      health_label: 'Saludable',
    },
  ],
}

let app
let root

async function flush() {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

async function mountPage(path = '/proyectos/rentabilidad') {
  root = document.createElement('div')
  document.body.appendChild(root)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/proyectos',
        name: 'Proyectos',
        component: { render: () => null },
      },
      {
        path: '/proyectos/rentabilidad',
        name: 'ProyectosRentabilidad',
        component: ProyectosRentabilidad,
      },
    ],
  })
  await router.push(path)
  await router.isReady()
  app = createApp(ProyectosRentabilidad)
  app.use(router)
  app.mount(root)
  await flush()
  return { root, router }
}

describe('ProyectosRentabilidad.vue', () => {
  beforeEach(() => {
    apiMock.call.mockReset()
    window.sysdefaults = { currency: 'USD' }
    window.country_code = 'US'
  })

  afterEach(() => {
    if (app) app.unmount()
    if (root) root.remove()
    app = null
    root = null
  })

  it('renders KPI strip, health badges, budget bars, and unbilled pills', async () => {
    apiMock.call.mockResolvedValueOnce(SAMPLE_RESUMEN)

    await mountPage()

    expect(apiMock.call).toHaveBeenCalledWith(
      'doco.workspaces.proyectos_rentabilidad.resumen_proyectos',
      {},
    )
    expect(root.querySelector('[data-kpi-activos]').textContent).toContain('2')
    expect(root.querySelector('[data-kpi-horas]').textContent).toContain(
      '25.5 h',
    )
    expect(root.querySelector('[data-kpi-margen]').textContent).toContain(
      '28.9%',
    )

    const cards = root.querySelectorAll('[data-project-card]')
    expect(cards).toHaveLength(3)
    expect(
      root.querySelector('[data-health-badge="PROJ-0002"]').textContent,
    ).toContain('Excedido')
    expect(
      root.querySelector('[data-margin-badge="PROJ-0001"]').textContent,
    ).toContain('80%')
    expect(
      root.querySelector('[data-unbilled-pill="PROJ-0001"]').textContent,
    ).toContain('10.5 h sin facturar')
    expect(
      root.querySelector('[data-invoice-draft-btn="PROJ-0001"]'),
    ).toBeTruthy()
    expect(
      root.querySelector('[data-invoice-draft-btn="PROJ-0003"]'),
    ).toBeNull()
  })

  it('filters by status chip via backend and filters by search client-side', async () => {
    apiMock.call.mockResolvedValueOnce(SAMPLE_RESUMEN).mockResolvedValueOnce({
      ...SAMPLE_RESUMEN,
      projects: [SAMPLE_RESUMEN.projects[0]],
    })

    await mountPage()

    const searchInput = root.querySelector('[data-rentabilidad-search]')
    searchInput.value = 'Rediseño'
    searchInput.dispatchEvent(new Event('input'))
    await flush()
    expect(root.querySelectorAll('[data-project-card]')).toHaveLength(1)
    expect(root.querySelector('[data-project-card="PROJ-0001"]')).toBeTruthy()

    searchInput.value = ''
    searchInput.dispatchEvent(new Event('input'))
    await flush()

    const excedidosChip = root.querySelector('[data-chip="excedido"]')
    excedidosChip.click()
    await flush()

    expect(apiMock.call).toHaveBeenLastCalledWith(
      'doco.workspaces.proyectos_rentabilidad.resumen_proyectos',
      { status: 'excedido' },
    )
    expect(root.querySelectorAll('[data-project-card]')).toHaveLength(1)
    expect(root.querySelector('[data-project-card="PROJ-0002"]')).toBeTruthy()
  })

  it('logs hours through the 1-tap sheet and refreshes portfolio data', async () => {
    apiMock.call
      .mockResolvedValueOnce(SAMPLE_RESUMEN)
      .mockResolvedValueOnce({
        timesheet: 'TS-2026-0001',
        hours: 3.5,
        replayed: false,
      })
      .mockResolvedValueOnce(SAMPLE_RESUMEN)

    await mountPage()

    root.querySelector('[data-log-hours-btn="PROJ-0001"]').click()
    await flush()

    expect(root.querySelector('[data-ui-sheet]')).toBeTruthy()

    const hoursInput = root.querySelector('[data-hours-input]')
    hoursInput.value = '3.5'
    hoursInput.dispatchEvent(new Event('input'))

    const rateInput = root.querySelector('[data-hours-billing-rate]')
    rateInput.value = '120'
    rateInput.dispatchEvent(new Event('input'))

    const descInput = root.querySelector('[data-hours-description]')
    descInput.value = 'Ajustes finales'
    descInput.dispatchEvent(new Event('input'))
    await flush()

    expect(root.querySelector('[data-hours-preview]').textContent).toContain(
      'Por cobrar',
    )

    root.querySelector('[data-hours-submit]').click()
    await flush()

    const callArgs = apiMock.call.mock.calls.find(
      ([method]) =>
        method === 'doco.workspaces.proyectos_rentabilidad.registrar_horas',
    )
    expect(callArgs).toBeTruthy()
    expect(callArgs[1]).toMatchObject({
      project: 'PROJ-0001',
      hours: 3.5,
      billable: 1,
      billing_rate: 120,
      description: 'Ajustes finales',
    })
    expect(callArgs[1].request_id).toMatch(/^hrs-/)
    expect(root.querySelector('[data-ui-sheet]')).toBeNull()
    expect(
      root.querySelector('[data-rentabilidad-banner]').textContent,
    ).toContain('Rediseño web comercial')
  })

  it('validates positive hours inside the sheet before calling the server', async () => {
    apiMock.call.mockResolvedValueOnce(SAMPLE_RESUMEN)

    await mountPage()

    root.querySelector('[data-log-hours-btn="PROJ-0001"]').click()
    await flush()

    root.querySelector('[data-hours-submit]').click()
    await flush()

    expect(root.querySelector('[data-hours-error]').textContent).toContain(
      'mayor que cero',
    )
    expect(apiMock.call).toHaveBeenCalledTimes(1)
  })

  it('creates a draft Sales Invoice on 1-tap button and shows confirmation banner', async () => {
    apiMock.call
      .mockResolvedValueOnce(SAMPLE_RESUMEN)
      .mockResolvedValueOnce({
        sales_invoice: 'ACC-SINV-2026-0007',
        docstatus: 0,
        status: 'Borrador',
        total_hours: 10.5,
        total_amount: 1260,
      })
      .mockResolvedValueOnce(SAMPLE_RESUMEN)

    await mountPage()

    root.querySelector('[data-invoice-draft-btn="PROJ-0001"]').click()
    await flush()

    const invoiceCall = apiMock.call.mock.calls.find(
      ([method]) =>
        method ===
        'doco.workspaces.proyectos_rentabilidad.facturar_horas_borrador',
    )
    expect(invoiceCall).toBeTruthy()
    expect(invoiceCall[1]).toMatchObject({
      project: 'PROJ-0001',
      company: 'Taller Norte',
    })
    expect(invoiceCall[1].request_id).toMatch(/^borrador-/)
    expect(
      root.querySelector('[data-rentabilidad-banner]').textContent,
    ).toContain('ACC-SINV-2026-0007')
    expect(
      root.querySelector('[data-rentabilidad-banner]').textContent,
    ).toContain('Revísalo antes de emitirlo')
  })

  it('displays server refusal messages cleanly when loading fails', async () => {
    const serverError = Object.assign(
      new Error('/api/method/x PermissionError'),
      {
        exc_type: 'PermissionError',
        messages: ['Pide acceso de lectura a proyectos.'],
      },
    )
    apiMock.call.mockRejectedValueOnce(serverError)

    await mountPage()

    expect(
      root.querySelector('[data-rentabilidad-error]').textContent,
    ).toContain('Pide acceso de lectura a proyectos.')
  })

  it('shows empty state on unmatched search and reports draft invoice refusals', async () => {
    const serverError = Object.assign(
      new Error('/api/method/x ValidationError'),
      {
        exc_type: 'ValidationError',
        messages: [
          'Este proyecto no tiene horas facturables pendientes por cobrar.',
        ],
      },
    )
    apiMock.call
      .mockResolvedValueOnce(SAMPLE_RESUMEN)
      .mockRejectedValueOnce(serverError)

    await mountPage()

    const searchInput = root.querySelector('[data-rentabilidad-search]')
    searchInput.value = 'Inexistente'
    searchInput.dispatchEvent(new Event('input'))
    await flush()

    expect(
      root.querySelector('[data-rentabilidad-empty]').textContent,
    ).toContain('Ningún proyecto coincide')

    searchInput.value = ''
    searchInput.dispatchEvent(new Event('input'))
    await flush()

    root.querySelector('[data-invoice-draft-btn="PROJ-0001"]').click()
    await flush()

    expect(
      root.querySelector('[data-rentabilidad-error]').textContent,
    ).toContain('no tiene horas facturables pendientes')
  })
})
