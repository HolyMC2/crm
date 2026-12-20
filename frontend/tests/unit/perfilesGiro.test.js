import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import PerfilesGiro from '@/pages/PerfilesGiro.vue'

const server = vi.hoisted(() => ({
  call: vi.fn(),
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

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  const wrap = {
    props: ['tag'],
    setup(props, { slots, attrs }) {
      return () => h(props.tag || 'div', attrs, slots.default?.())
    },
  }
  return {
    AppBar: { render: () => null },
    EmptyState: {
      props: ['title'],
      setup(props) {
        return () => h('p', { 'data-empty': '' }, props.title)
      },
    },
    ListGroup: wrap,
    ListRow: {
      props: ['title', 'subtitle', 'to'],
      setup(props, { attrs }) {
        const path =
          typeof props.to === 'string' ? props.to : props.to?.path || ''
        return () =>
          h('a', { ...attrs, 'data-to': path }, [
            h('span', props.title),
            props.subtitle ? h('small', props.subtitle) : null,
          ])
      },
    },
    StatusChip: {
      props: ['label', 'tone'],
      setup(props, { attrs }) {
        return () =>
          h('span', { ...attrs, 'data-tone': props.tone }, props.label)
      },
    },
    Switch: {
      props: ['modelValue', 'disabled'],
      emits: ['update:modelValue'],
      setup(props, { emit, attrs }) {
        return () =>
          h('input', {
            ...attrs,
            type: 'checkbox',
            checked: props.modelValue,
            disabled: props.disabled,
            onChange: (event) =>
              emit('update:modelValue', Boolean(event.target.checked)),
          })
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

async function mountPage() {
  const el = document.createElement('div')
  document.body.append(el)
  const app = createApp({ render: () => h(PerfilesGiro) })
  app.mount(el)
  cleanups.push(() => {
    app.unmount()
    el.remove()
  })
  await flush()
  return el
}

function sampleState({
  activos = ['retail'],
  puedeCambiar = true,
  campoInstalled = true,
  healthcareInstalled = false,
} = {}) {
  const activeSet = new Set(activos)
  const doctypesByProfile = {
    retail: [
      {
        doctype: 'POS Invoice',
        app: 'erpnext',
        label: 'Tickets de caja',
        description: 'Ventas de mostrador cobradas en caja.',
        icon: 'lucide-shopping-bag',
        route: '/crm/documentos/tickets',
        primary_fields: ['customer_name', 'posting_date', 'grand_total'],
        quick_create: {
          label: 'Nuevo ticket',
          route: '/crm/documentos/tickets/nuevo',
        },
      },
    ],
    services: [
      {
        doctype: 'Project',
        app: 'erpnext',
        label: 'Proyectos',
        description: 'Seguimiento de proyectos y entregas.',
        icon: 'lucide-folder-kanban',
        route: '/crm/documentos/tipo/Project',
        primary_fields: ['project_name', 'customer', 'status'],
        quick_create: {
          label: 'Nuevo proyecto',
          route: '/crm/documentos/tipo/Project/nuevo',
        },
      },
      {
        doctype: 'Timesheet',
        app: 'erpnext',
        label: 'Hojas de tiempo',
        description: 'Registro de horas trabajadas.',
        icon: 'lucide-clock',
        route: '/crm/documentos/tipo/Timesheet',
        primary_fields: ['employee_name', 'total_hours'],
        quick_create: {
          label: 'Registrar horas',
          route: '/crm/documentos/tipo/Timesheet/nuevo',
        },
      },
      {
        doctype: 'Subscription',
        app: 'erpnext',
        label: 'Suscripciones',
        description: 'Cobros recurrentes.',
        icon: 'lucide-repeat',
        route: '/crm/documentos/tipo/Subscription',
        primary_fields: ['party', 'status'],
        quick_create: {
          label: 'Nueva suscripción',
          route: '/crm/documentos/tipo/Subscription/nuevo',
        },
      },
    ],
    manufacturing: [
      {
        doctype: 'BOM',
        app: 'erpnext',
        label: 'Listas de materiales',
        description: 'Recetas e insumos para fabricar.',
        icon: 'lucide-layers',
        route: '/crm/documentos/tipo/BOM',
        primary_fields: ['item', 'quantity', 'total_cost'],
        quick_create: {
          label: 'Nueva lista de materiales',
          route: '/crm/documentos/tipo/BOM/nuevo',
        },
      },
      {
        doctype: 'Work Order',
        app: 'erpnext',
        label: 'Órdenes de producción',
        description: 'Control de fabricación.',
        icon: 'lucide-cog',
        route: '/crm/documentos/tipo/Work%20Order',
        primary_fields: ['production_item', 'qty', 'status'],
        quick_create: {
          label: 'Nueva orden de producción',
          route: '/crm/documentos/tipo/Work%20Order/nuevo',
        },
      },
      {
        doctype: 'Quality Inspection',
        app: 'erpnext',
        label: 'Inspecciones de calidad',
        description: 'Revisiones de calidad.',
        icon: 'lucide-shield-check',
        route: '/crm/documentos/tipo/Quality%20Inspection',
        primary_fields: ['item_code', 'status'],
        quick_create: {
          label: 'Nueva inspección',
          route: '/crm/documentos/tipo/Quality%20Inspection/nuevo',
        },
      },
    ],
    field_service: [
      {
        doctype: 'Visita de Servicio',
        app: 'campo',
        label: 'Visitas de servicio',
        description: 'Visitas a domicilio y firma del cliente.',
        icon: 'lucide-calendar-check',
        route: '/crm/documentos/tipo/Visita%20de%20Servicio',
        primary_fields: ['customer_name', 'tecnico', 'fecha', 'estatus'],
        quick_create: {
          label: 'Nueva visita',
          route: '/crm/documentos/tipo/Visita%20de%20Servicio/nuevo',
        },
      },
    ],
    healthcare: [],
    distribution: [
      {
        doctype: 'Blanket Order',
        app: 'erpnext',
        label: 'Pedidos marco',
        description: 'Acuerdos de volumen.',
        icon: 'lucide-scroll-text',
        route: '/crm/documentos/tipo/Blanket%20Order',
        primary_fields: ['customer_name', 'from_date', 'to_date'],
        quick_create: {
          label: 'Nuevo pedido marco',
          route: '/crm/documentos/tipo/Blanket%20Order/nuevo',
        },
      },
    ],
  }

  const perfiles = [
    {
      key: 'retail',
      label: 'Comercio / Tienda',
      description: 'Ventas de mostrador y existencias.',
      icon: 'lucide-store',
      highlights: ['Punto de venta', 'Caja diaria'],
      activo: activeSet.has('retail'),
      disponible: true,
      apps_faltantes: [],
    },
    {
      key: 'services',
      label: 'Servicios / Agencia',
      description: 'Proyectos, horas trabajadas y suscripciones.',
      icon: 'lucide-briefcase',
      highlights: ['Proyectos y tareas', 'Hojas de tiempo'],
      activo: activeSet.has('services'),
      disponible: true,
      apps_faltantes: [],
    },
    {
      key: 'manufacturing',
      label: 'Manufactura / Taller de producción',
      description: 'Listas de materiales, órdenes y calidad.',
      icon: 'lucide-factory',
      highlights: ['Listas de materiales', 'Inspecciones de calidad'],
      activo: activeSet.has('manufacturing'),
      disponible: true,
      apps_faltantes: [],
    },
    {
      key: 'field_service',
      label: 'Servicio en campo',
      description: 'Visitas a domicilio y rutas por técnico.',
      icon: 'lucide-truck',
      highlights: ['Visitas y despacho', 'Firma del cliente'],
      activo: activeSet.has('field_service'),
      disponible: campoInstalled,
      apps_faltantes: campoInstalled ? [] : ['campo'],
    },
    {
      key: 'healthcare',
      label: 'Clínica / Salud',
      description: 'Pacientes, citas médicas y consultas.',
      icon: 'lucide-stethoscope',
      highlights: ['Pacientes', 'Citas médicas'],
      activo: activeSet.has('healthcare'),
      disponible: healthcareInstalled,
      apps_faltantes: healthcareInstalled ? [] : ['healthcare'],
    },
    {
      key: 'distribution',
      label: 'Mayoreo / Distribución',
      description: 'Multi-almacén y listas de precios.',
      icon: 'lucide-warehouse',
      highlights: ['Multi-almacén', 'Pedidos marco'],
      activo: activeSet.has('distribution'),
      disponible: true,
      apps_faltantes: [],
    },
  ]

  const doctypes_activos = activos.flatMap(
    (key) => doctypesByProfile[key] || [],
  )

  return {
    perfiles,
    activos,
    doctypes_activos,
    puede_cambiar: puedeCambiar,
  }
}

beforeEach(() => {
  server.call.mockReset()
  server.toast.success.mockReset()
  server.toast.error.mockReset()
})

afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn())
})

describe('PerfilesGiro', () => {
  it('lists all industry profiles and disables unavailable apps', async () => {
    server.call.mockResolvedValueOnce(sampleState())
    const el = await mountPage()

    expect(server.call).toHaveBeenCalledWith(
      'doco.workspaces.perfiles_giro.listar_perfiles_giro',
    )
    expect(el.querySelectorAll('[data-perfil-card]').length).toBe(6)
    expect(el.querySelector('[data-perfil-switch="retail"]').checked).toBe(true)
    expect(
      el.querySelector('[data-perfil-switch="manufacturing"]').checked,
    ).toBe(false)

    const healthSwitch = el.querySelector('[data-perfil-switch="healthcare"]')
    expect(healthSwitch.disabled).toBe(true)
    expect(
      el.querySelector('[data-perfil-faltante="healthcare"]').textContent,
    ).toContain('healthcare')
  })

  it('toggles an industry profile in 1 tap and surfaces deep links without Desk', async () => {
    server.call
      .mockResolvedValueOnce(sampleState({ activos: ['retail'] }))
      .mockResolvedValueOnce(
        sampleState({
          activos: ['retail', 'manufacturing', 'services', 'field_service'],
        }),
      )

    const el = await mountPage()
    const toggle = el.querySelector('[data-perfil-switch="manufacturing"]')
    toggle.checked = true
    toggle.dispatchEvent(new Event('change'))
    await flush()

    expect(server.call).toHaveBeenLastCalledWith(
      'doco.workspaces.perfiles_giro.activar_perfil_giro',
      { perfil: 'manufacturing', activo: 1 },
    )
    expect(server.toast.success).toHaveBeenCalledWith(
      'Se activó Manufactura / Taller de producción.',
    )

    const bomLink = el.querySelector('[data-doctype-link="BOM"]')
    const woLink = el.querySelector('[data-doctype-link="Work Order"]')
    const qiLink = el.querySelector('[data-doctype-link="Quality Inspection"]')
    const projectLink = el.querySelector('[data-doctype-link="Project"]')
    const timesheetLink = el.querySelector('[data-doctype-link="Timesheet"]')
    const subLink = el.querySelector('[data-doctype-link="Subscription"]')
    const visitLink = el.querySelector(
      '[data-doctype-link="Visita de Servicio"]',
    )

    expect(bomLink.dataset.to).toBe('/documentos/tipo/BOM')
    expect(woLink.dataset.to).toBe('/documentos/tipo/Work%20Order')
    expect(qiLink.dataset.to).toBe('/documentos/tipo/Quality%20Inspection')
    expect(projectLink.dataset.to).toBe('/documentos/tipo/Project')
    expect(timesheetLink.dataset.to).toBe('/documentos/tipo/Timesheet')
    expect(subLink.dataset.to).toBe('/documentos/tipo/Subscription')
    expect(visitLink.dataset.to).toBe('/documentos/tipo/Visita%20de%20Servicio')

    const bomNew = el.querySelector('[data-doctype-nuevo="BOM"]')
    expect(bomNew.dataset.to).toBe('/documentos/tipo/BOM/nuevo')
  })

  it('locks switches in read-only mode when user cannot manage settings', async () => {
    server.call.mockResolvedValueOnce(sampleState({ puedeCambiar: false }))
    const el = await mountPage()

    expect(el.querySelector('[data-perfiles-solo-lectura]')).toBeTruthy()
    for (const input of el.querySelectorAll('[data-perfil-switch]')) {
      expect(input.disabled).toBe(true)
    }
  })

  it('reverts optimistic toggle and notifies when save fails', async () => {
    server.call
      .mockResolvedValueOnce(sampleState({ activos: ['retail'] }))
      .mockRejectedValueOnce(new Error('Sin permiso'))

    const el = await mountPage()
    const toggle = el.querySelector('[data-perfil-switch="services"]')
    toggle.checked = true
    toggle.dispatchEvent(new Event('change'))
    await flush()

    expect(el.querySelector('[data-perfil-switch="services"]').checked).toBe(
      false,
    )
    expect(server.toast.error).toHaveBeenCalled()
  })

  it('shows retry action when initial load fails', async () => {
    server.call
      .mockRejectedValueOnce(new Error('Sin conexión'))
      .mockResolvedValueOnce(sampleState())

    const el = await mountPage()
    expect(el.querySelector('[data-perfiles-error]')).toBeTruthy()
    el.querySelector('[data-perfiles-retry]').click()
    await flush()

    expect(el.querySelectorAll('[data-perfil-card]').length).toBe(6)
  })
})
