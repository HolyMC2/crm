// Proyectos › Rentabilidad: the hours nobody invoiced first, what each project
// leaves, and hours that show at the tap.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ProyectosRentabilidad from '@/pages/ProyectosRentabilidad.vue'
import { kept } from '@/components/ventas/recurrentes/proyectos'
import {
  $,
  $$,
  chip,
  flush,
  mountPage,
  tap,
  text,
  type,
  until,
} from './recurrentes'

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}))
vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['call', 'createResource', 'toast'])),
  call: (...args) => mocks.call(...args),
  toast: mocks.toast,
}))

const project = (name, project_name, over = {}) => ({
  name,
  project_name,
  customer: 'Comercial Alfa',
  status: 'Open',
  status_label: 'Activo',
  is_active: true,
  budget: 0,
  labor_cost: 0,
  supplier_expenses: 0,
  actual_cost: 0,
  billed_revenue: 0,
  unbilled_hours: 0,
  unbilled_amount: 0,
  logged_hours: 0,
  gross_margin: 0,
  gross_margin_pct: 0,
  budget_utilization_pct: 0,
  health: 'saludable',
  ...over,
})
const answer = (over = {}) => ({
  company: 'Taller Norte',
  currency: 'USD',
  today: '2026-06-16',
  can_log_hours: true,
  can_create_invoice: true,
  cost_visible: true,
  activity_types: ['Servicio', 'Visita'],
  kpis: {
    unbilled_hours: 6,
    unbilled_amount: 600,
    billed_revenue: 9000,
    average_margin_pct: 40,
  },
  projects: [
    project('P-1', 'Sin tocar'),
    project('P-2', 'Página web', {
      billed_revenue: 5000,
      actual_cost: 6000,
      gross_margin: -1000,
      gross_margin_pct: -20,
      budget: 5000,
      budget_utilization_pct: 120,
      health: 'excedido',
    }),
    project('P-3', 'Cámaras', {
      billed_revenue: 4000,
      actual_cost: 1000,
      gross_margin: 3000,
      gross_margin_pct: 75,
      unbilled_hours: 6,
      unbilled_amount: 600,
      logged_hours: 6,
    }),
  ],
  ...over,
})

let page
let answers
const calls = (method) =>
  mocks.call.mock.calls
    .filter(([name]) => name.endsWith(method))
    .map(([, args]) => args)
const open = async () => {
  page = await mountPage(
    ProyectosRentabilidad,
    'ProyectosRentabilidad',
    '/proyectos/rentabilidad',
  )
}
const rows = () => $$('[data-project]').map((row) => row.dataset.project)

beforeEach(() => {
  kept.data = null
  vi.clearAllMocks()
  answers = {
    resumen_proyectos: () => answer(),
    registrar_horas: () => ({ hours: 2 }),
    facturar_horas_borrador: () => ({
      sales_invoice: 'INV-1',
      total_amount: 600,
    }),
  }
  mocks.call.mockImplementation(async (method, args) =>
    answers[method.split('.').pop()]?.(args),
  )
})
afterEach(() => page?.end())

describe('Horas y margen', () => {
  it('orders by what asks for something, and gives no margin to a project with nothing on it', async () => {
    await open()
    expect(rows()).toEqual(['P-3', 'P-2', 'P-1'])
    expect(text('[data-project="P-3"] [data-estado]')).toBe(
      '6 h to invoice, USD 600.00',
    )
    expect(text('[data-project="P-2"] [data-estado]')).toBe(
      '120 % of its budget spent',
    )
    expect(text('[data-project="P-1"]')).not.toContain('%')
    expect(text('[data-project="P-1"] [data-estado]')).toBe(
      'No hours or invoices yet',
    )
  })

  it('says a project went over its budget also when it has hours to invoice', async () => {
    const over = answer()
    Object.assign(
      over.projects.find((row) => row.name === 'P-3'),
      { budget: 1000, budget_utilization_pct: 116 },
    )
    answers.resumen_proyectos = () => over
    await open()
    expect(text('[data-project="P-3"] [data-excedido]')).toBe(
      '116 % of its budget spent',
    )
    expect($$('[data-project="P-2"] [data-excedido]')).toHaveLength(0)
  })

  it('filters what it already has', async () => {
    await open()
    await chip('Over budget')
    expect(rows()).toEqual(['P-2'])
    expect(calls('resumen_proyectos')).toHaveLength(1)
  })

  it('logs hours on the chosen project, and a refusal opens the form again as it was', async () => {
    answers.registrar_horas = () =>
      Promise.reject({ messages: ['Ese día ya está cerrado.'] })
    await open()
    await tap('[data-project="P-3"]')
    await tap('[data-registrar]')
    await until(() => $('[data-horas-campo]'))
    await type('[data-horas-campo]', '2.5')
    await type('[data-tarifa]', '400')
    expect(text('[data-guardar]')).toContain('USD 1,000.00')
    await tap('[data-guardar]')
    await flush()
    expect(calls('registrar_horas')[0]).toMatchObject({
      project: 'P-3',
      hours: 2.5,
      billable: 1,
      billing_rate: 400,
      activity_type: 'Servicio',
      date: '2026-06-16',
    })
    expect(text('[role="dialog"]')).toContain('Ese día ya está cerrado.')
    await tap('[data-guardar]')
    const [first, second] = calls('registrar_horas')
    expect(second.request_id).toBe(first.request_id)
  })

  it('drafts the invoice of the hours, or says the project needs a customer', async () => {
    await open()
    await tap('[data-project="P-3"]')
    await tap('[data-facturar]')
    expect(calls('facturar_horas_borrador')[0]).toMatchObject({
      project: 'P-3',
      company: 'Taller Norte',
    })
    page.end()
    kept.data = null
    answers.resumen_proyectos = () =>
      answer({
        projects: [
          project('P-4', 'Inventario', {
            customer: '',
            unbilled_hours: 3,
            unbilled_amount: 90,
          }),
        ],
      })
    await open()
    await tap('[data-project="P-4"]')
    expect($('[data-facturar]')).toBeNull()
    expect($('[data-sin-cliente]')).not.toBeNull()
  })

  it('shows no cost, margin or budget to who the server keeps them from', async () => {
    const bare = project('P-3', 'Cámaras', {
      billed_revenue: 4000,
      unbilled_hours: 6,
      unbilled_amount: 600,
    })
    for (const key of [
      'budget',
      'labor_cost',
      'supplier_expenses',
      'actual_cost',
      'gross_margin',
      'gross_margin_pct',
      'budget_utilization_pct',
    ])
      delete bare[key]
    answers.resumen_proyectos = () =>
      answer({
        cost_visible: false,
        kpis: { unbilled_hours: 6, unbilled_amount: 600, billed_revenue: 4000 },
        projects: [bare],
      })
    await open()
    await tap('[data-project="P-3"]')
    expect(text()).not.toMatch(/NaN|Margin|Cost|Budget/)
    await tap('[data-registrar]')
    await until(() => $('[data-horas-campo]'))
    expect($('[data-costo]')).toBeNull()
  })
})
