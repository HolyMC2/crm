// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const mockState = vi.hoisted(() => ({
  calls: [],
  failLoad: false,
  debouncedPunch: false,
  rows: [],
  push: vi.fn(),
}))

function defaultBoard() {
  return {
    date: '2026-06-15',
    from_date: '2026-06-15',
    to_date: '2026-06-15',
    branch: '',
    company: '',
    branches: ['Centro', 'Norte'],
    companies: ['Tienda Uno'],
    can_register: true,
    weekly_limit_hours: 48,
    kpis: {
      total: 3,
      presentes: 2,
      en_turno: 1,
      tarde: 1,
      ausentes: 1,
      anomalias: 1,
      horas_extra: 1.5,
      horas_trabajadas: 9.5,
    },
    rows: mockState.rows.length
      ? mockState.rows
      : [
          {
            date: '2026-06-15',
            employee: 'EMP-1',
            employee_name: 'Ana López',
            branch: 'Centro',
            department: 'Ventas',
            designation: 'Asesora',
            first_in: '2026-06-15 09:00:00',
            last_out: '2026-06-15 18:30:00',
            worked_hours: 9.5,
            overtime_hours: 1.5,
            is_late: false,
            late_minutes: 0,
            open_shift: false,
            anomalies: [],
            status: 'completo',
            next_log_type: 'IN',
          },
          {
            date: '2026-06-15',
            employee: 'EMP-2',
            employee_name: 'Carlos Ruiz',
            branch: 'Centro',
            department: 'Taller',
            designation: 'Técnico',
            first_in: '2026-06-15 09:20:00',
            last_out: null,
            worked_hours: 0,
            overtime_hours: 0,
            is_late: true,
            late_minutes: 20,
            open_shift: true,
            anomalies: ['missing_out', 'double_in'],
            status: 'tarde',
            next_log_type: 'OUT',
          },
          {
            date: '2026-06-15',
            employee: 'EMP-3',
            employee_name: 'Sofía Méndez',
            branch: 'Norte',
            department: 'Caja',
            designation: 'Cajera',
            first_in: null,
            last_out: null,
            worked_hours: 0,
            overtime_hours: 0,
            is_late: false,
            late_minutes: 0,
            open_shift: false,
            anomalies: [],
            status: 'ausente',
            next_log_type: 'IN',
          },
        ],
  }
}

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: mockState.push }),
  RouterLink: {
    name: 'RouterLink',
    props: ['to'],
    template: '<a :href="String(to)"><slot /></a>',
  },
}))

vi.mock('@/composables/useCompras', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    requestId: () => 'req-test-fixed-1',
    comprasApi: vi.fn(async (method, args) => {
      mockState.calls.push([method, args])
      if (method === 'doco.workspaces.asistencia.resumen_asistencia') {
        if (mockState.failLoad) {
          const err = new Error('Sin permiso para ver asistencia')
          err.messages = ['Sin permiso para ver asistencia']
          throw err
        }
        return defaultBoard()
      }
      if (method === 'doco.workspaces.asistencia.registrar_checada') {
        const isOut = args.log_type === 'OUT' || args.employee === 'EMP-2'
        return {
          ok: true,
          debounced: mockState.debouncedPunch,
          checkin: 'CHK-99',
          employee: args.employee,
          employee_name:
            args.employee === 'EMP-2'
              ? 'Carlos Ruiz'
              : args.employee === 'EMP-3'
                ? 'Sofía Méndez'
                : 'Ana López',
          log_type: isOut ? 'OUT' : 'IN',
          time: '2026-06-15 17:15:00',
          next_log_type: isOut ? 'IN' : 'OUT',
          message: mockState.debouncedPunch
            ? 'Checada ya registrada hace unos segundos.'
            : isOut
              ? 'Salida registrada.'
              : 'Entrada registrada.',
        }
      }
      if (method === 'doco.workspaces.asistencia.exportar_asistencia_csv') {
        return {
          filename: `asistencia_${args.from_date}_${args.to_date}.csv`,
          csv: 'fecha,empleado,nombre\n2026-06-15,EMP-1,Ana López\n',
          rows: 1,
        }
      }
      return {}
    }),
  }
})

import Asistencia from '@/pages/Asistencia.vue'

let app
let root

async function settle() {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}

async function mountPage() {
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp(Asistencia)
  app.config.globalProperties.__ = (s) => s
  app.mount(root)
  await settle()
  return root
}

afterEach(() => {
  app?.unmount()
  root?.remove()
  app = null
  root = null
  mockState.calls = []
  mockState.failLoad = false
  mockState.debouncedPunch = false
  mockState.rows = []
  mockState.push.mockReset()
  vi.restoreAllMocks()
})

describe('Asistencia page', () => {
  it('loads the daily roster, KPI tiles, and anomaly badges', async () => {
    const el = await mountPage()
    expect(mockState.calls[0][0]).toBe(
      'doco.workspaces.asistencia.resumen_asistencia',
    )

    const kpiPresentes = el.querySelector('[data-kpi="presentes"]')
    const kpiTarde = el.querySelector('[data-kpi="tarde"]')
    const kpiAusentes = el.querySelector('[data-kpi="ausentes"]')
    const kpiExtra = el.querySelector('[data-kpi="horas_extra"]')
    expect(kpiPresentes.textContent).toContain('2')
    expect(kpiTarde.textContent).toContain('1')
    expect(kpiAusentes.textContent).toContain('1')
    expect(kpiExtra.textContent).toContain('1.5 h')

    const rosterRows = el.querySelectorAll(
      '[data-testid="asistencia-roster"] > li',
    )
    expect(rosterRows).toHaveLength(3)

    const badges = [
      ...el.querySelectorAll('[data-testid="anomaly-badge"]'),
    ].map((n) => n.textContent.trim())
    expect(badges).toEqual(['Sin salida', 'Doble entrada'])
  })

  it('registers a 1-tap Entrada/Salida from the manager roster and refreshes', async () => {
    const el = await mountPage()
    const salidaBtn = el.querySelector('[data-testid="punch-btn-EMP-2"]')
    expect(salidaBtn.textContent.trim()).toBe('Registrar salida')

    salidaBtn.click()
    await settle()

    const punchCall = mockState.calls.find(
      ([m]) => m === 'doco.workspaces.asistencia.registrar_checada',
    )
    expect(punchCall[1]).toEqual({
      employee: 'EMP-2',
      log_type: 'OUT',
      device_id: 'muelle-equipo',
      request_id: 'req-test-fixed-1',
    })
    expect(
      el.querySelector('[data-testid="asistencia-notice"]').textContent,
    ).toContain('Carlos Ruiz: Salida registrada.')
    const reloadCalls = mockState.calls.filter(
      ([m]) => m === 'doco.workspaces.asistencia.resumen_asistencia',
    )
    expect(reloadCalls.length).toBe(2)
  })

  it('switches to Kiosk mode, searches/picks an employee, and punches with confirmation', async () => {
    const el = await mountPage()
    const radios = el.querySelectorAll(
      '[data-testid="asistencia-mode"] [role="radio"]',
    )
    expect(radios).toHaveLength(2)
    radios[1].click()
    await settle()

    expect(el.querySelector('[data-testid="asistencia-kiosco"]')).not.toBeNull()

    const searchInput = el.querySelector('[data-testid="kiosco-search"]')
    searchInput.value = 'Sofía'
    searchInput.dispatchEvent(new Event('input'))
    await settle()

    const cards = el.querySelectorAll('[data-kiosco-employee]')
    expect(cards).toHaveLength(1)
    cards[0].click()
    await settle()

    const bigBtn = el.querySelector('[data-testid="kiosco-punch"]')
    expect(bigBtn.textContent).toContain('Registrar entrada')
    bigBtn.click()
    await settle()

    const punchCall = mockState.calls.find(
      ([m]) => m === 'doco.workspaces.asistencia.registrar_checada',
    )
    expect(punchCall[1]).toEqual({
      employee: 'EMP-3',
      log_type: 'AUTO',
      device_id: 'muelle-kiosco',
      request_id: 'req-test-fixed-1',
    })

    const feedback = el.querySelector('[data-testid="kiosco-feedback"]')
    expect(feedback.textContent).toContain('Entrada registrada.')
    expect(feedback.textContent).toContain('Sofía Méndez')

    // Next-person reset clears selection and feedback.
    el.querySelector('[data-testid="kiosco-next"]').click()
    await settle()
    expect(el.querySelector('[data-testid="kiosco-feedback"]')).toBeNull()
  })

  it('exports CSV ledger and downloads with the returned filename', async () => {
    const createUrl = vi.fn(() => 'blob:asistencia-csv')
    const revokeUrl = vi.fn()
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: createUrl,
      revokeObjectURL: revokeUrl,
    })
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})

    const el = await mountPage()
    el.querySelector('[data-testid="asistencia-export"]').click()
    await settle()

    const exportCall = mockState.calls.find(
      ([m]) => m === 'doco.workspaces.asistencia.exportar_asistencia_csv',
    )
    expect(exportCall).toBeTruthy()
    expect(exportCall[1].from_date).toBe(exportCall[1].to_date)
    expect(createUrl).toHaveBeenCalledTimes(1)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(revokeUrl).toHaveBeenCalledWith('blob:asistencia-csv')
    expect(
      el.querySelector('[data-testid="asistencia-notice"]').textContent,
    ).toContain('Archivo listo:')
  })

  it('reloads when navigating dates and displays errors with retry', async () => {
    const el = await mountPage()
    el.querySelector('[data-testid="date-prev"]').click()
    await settle()
    expect(
      mockState.calls.filter(
        ([m]) => m === 'doco.workspaces.asistencia.resumen_asistencia',
      ).length,
    ).toBe(2)

    app.unmount()
    root.remove()
    mockState.failLoad = true
    const errEl = await mountPage()
    expect(errEl.textContent).toContain('Sin permiso para ver asistencia')
  })

  it('filters roster by status chips, search query, and branch selector', async () => {
    const el = await mountPage()
    const filterButtons = [
      ...el.querySelectorAll('[aria-label="Filtrar estado"] button'),
    ]
    filterButtons.find((b) => b.textContent.trim() === 'Con avisos').click()
    await settle()
    expect(
      el.querySelectorAll('[data-testid="asistencia-roster"] > li'),
    ).toHaveLength(1)

    filterButtons.find((b) => b.textContent.trim() === 'Todos').click()
    await settle()
    const rosterSearch = el.querySelector('[data-testid="roster-search"]')
    rosterSearch.value = 'Norte'
    rosterSearch.dispatchEvent(new Event('input'))
    await settle()
    expect(
      el.querySelectorAll('[data-testid="asistencia-roster"] > li'),
    ).toHaveLength(1)

    const branchSelect = el.querySelector('[data-testid="asistencia-branch"]')
    branchSelect.value = 'Centro'
    branchSelect.dispatchEvent(new Event('change'))
    await settle()
    const lastCall = mockState.calls.at(-1)
    expect(lastCall[0]).toBe('doco.workspaces.asistencia.resumen_asistencia')
    expect(lastCall[1].branch).toBe('Centro')
  })

  it('shows debounce feedback in kiosk mode on repeated tap within 60s', async () => {
    mockState.debouncedPunch = true
    const el = await mountPage()
    const radios = el.querySelectorAll(
      '[data-testid="asistencia-mode"] [role="radio"]',
    )
    radios[1].click()
    await settle()

    el.querySelector('[data-kiosco-employee="EMP-2"]').click()
    await settle()
    el.querySelector('[data-testid="kiosco-punch"]').click()
    await settle()

    const feedback = el.querySelector('[data-testid="kiosco-feedback"]')
    expect(feedback.textContent).toContain(
      'Checada ya registrada hace unos segundos.',
    )
  })

  it('registers /equipo/asistencia route in router.js as EquipoAsistencia', () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const routerSrc = readFileSync(resolve(here, '../../src/router.js'), 'utf8')
    expect(routerSrc).toContain("path: '/equipo/asistencia'")
    expect(routerSrc).toContain("name: 'EquipoAsistencia'")
    expect(routerSrc).toContain("import('@/pages/Asistencia.vue')")
  })
})
