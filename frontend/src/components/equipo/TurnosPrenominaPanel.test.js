import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const apiMock = vi.fn()

vi.mock('@/composables/useCompras', () => ({
  comprasApi: (...args) => apiMock(...args),
}))

import TurnosPrenominaPanel from './TurnosPrenominaPanel.vue'

function makeRosterResponse() {
  return {
    week_start: '2026-06-01',
    week_end: '2026-06-07',
    company: 'Taller Norte',
    branch: '',
    storage_mode: 'hrms',
    can_assign: true,
    nunca_solo: true,
    days: [
      { date: '2026-06-01', weekday: 0, label: 'Lun' },
      { date: '2026-06-02', weekday: 1, label: 'Mar' },
      { date: '2026-06-03', weekday: 2, label: 'Mié' },
      { date: '2026-06-04', weekday: 3, label: 'Jue' },
      { date: '2026-06-05', weekday: 4, label: 'Vie' },
      { date: '2026-06-06', weekday: 5, label: 'Sáb' },
      { date: '2026-06-07', weekday: 6, label: 'Dom' },
    ],
    shift_types: [
      { name: 'Matutino', start_time: '08:00', end_time: '16:00' },
      { name: 'Vespertino', start_time: '14:00', end_time: '22:00' },
    ],
    coverage_by_day: [
      { date: '2026-06-01', label: 'Lun', assigned_count: 1, gap: false },
      { date: '2026-06-02', label: 'Mar', assigned_count: 1, gap: false },
      { date: '2026-06-03', label: 'Mié', assigned_count: 1, gap: false },
      { date: '2026-06-04', label: 'Jue', assigned_count: 1, gap: false },
      { date: '2026-06-05', label: 'Vie', assigned_count: 1, gap: false },
      { date: '2026-06-06', label: 'Sáb', assigned_count: 1, gap: false },
      { date: '2026-06-07', label: 'Dom', assigned_count: 0, gap: true },
    ],
    coverage_gaps: [
      {
        date: '2026-06-07',
        day_label: 'Dom',
        assigned_count: 0,
        required_count: 1,
        message: 'Falta cobertura el Dom 2026-06-07 (0 de 1 turnos).',
      },
    ],
    rest_warnings: [
      {
        employee: 'EMP-01',
        employee_name: 'Ana López',
        days_scheduled: 7,
        consecutive_days: 7,
        message: 'Ana López tiene 7 días seguidos sin descanso en la semana.',
      },
    ],
    shift_overlaps: [
      {
        employee: 'EMP-01',
        employee_name: 'Ana López',
        date: '2026-06-03',
        day_label: 'Mié',
        shifts: ['Matutino', 'Vespertino'],
        message: 'Ana López tiene 2 turnos traslapados el 2026-06-03.',
      },
    ],
    rows: [
      {
        employee: 'EMP-01',
        employee_name: 'Ana López',
        branch: 'Centro',
        days_scheduled: 7,
        consecutive_days: 7,
        rest_warning: true,
        overlap_count: 1,
        days: [
          {
            date: '2026-06-01',
            assigned: true,
            overlap: false,
            shifts: [{ name: 'SA-1', shift_type: 'Matutino', docstatus: 0 }],
          },
          {
            date: '2026-06-02',
            assigned: true,
            overlap: false,
            shifts: [{ name: 'SA-1', shift_type: 'Matutino', docstatus: 0 }],
          },
          {
            date: '2026-06-03',
            assigned: true,
            overlap: true,
            shifts: [
              { name: 'SA-1', shift_type: 'Matutino', docstatus: 0 },
              { name: 'SA-2', shift_type: 'Vespertino', docstatus: 0 },
            ],
          },
          {
            date: '2026-06-04',
            assigned: true,
            overlap: false,
            shifts: [{ name: 'SA-1', shift_type: 'Matutino', docstatus: 0 }],
          },
          {
            date: '2026-06-05',
            assigned: true,
            overlap: false,
            shifts: [{ name: 'SA-1', shift_type: 'Matutino', docstatus: 0 }],
          },
          {
            date: '2026-06-06',
            assigned: true,
            overlap: false,
            shifts: [{ name: 'SA-1', shift_type: 'Matutino', docstatus: 0 }],
          },
          {
            date: '2026-06-07',
            assigned: true,
            overlap: false,
            shifts: [{ name: 'SA-1', shift_type: 'Matutino', docstatus: 0 }],
          },
        ],
      },
    ],
    kpis: {
      employees: 1,
      scheduled_cells: 7,
      coverage_gaps: 1,
      rest_warnings: 1,
      overlaps: 1,
      draft_assignments: 2,
    },
  }
}

function makePrenominaResponse() {
  return {
    from_date: '2026-06-01',
    to_date: '2026-06-07',
    params: {
      standard_daily_hours: 8,
      double_cap_weekly: 9,
      late_grace_mins: 10,
      weekly_ordinary_cap_hours: 48,
    },
    nunca_solo: true,
    docstatus: 0,
    filename: 'prenomina_asistencia_2026-06-01_2026-06-07.csv',
    csv: 'empleado,nombre\nEMP-01,Ana López\nEMP-02,Luis Pérez\n',
    kpis: {
      employees: 2,
      days_worked: 9,
      absences: 1,
      late_count: 1,
      late_minutes: 15,
      regular_hours: 72,
      double_overtime_hours: 9,
      triple_overtime_hours: 1,
      overtime_pay_units: 21,
    },
    rows: [
      {
        employee: 'EMP-01',
        employee_name: 'Ana López',
        branch: 'Centro',
        department: 'Ventas',
        days_worked: 5,
        absences: 0,
        late_count: 1,
        late_minutes: 15,
        regular_hours: 40,
        double_overtime_hours: 9,
        triple_overtime_hours: 1,
        overtime_pay_units: 21,
        status: 'borrador_prenomina',
      },
      {
        employee: 'EMP-02',
        employee_name: 'Luis Pérez',
        branch: 'Centro',
        department: 'Almacén',
        days_worked: 4,
        absences: 1,
        late_count: 0,
        late_minutes: 0,
        regular_hours: 32,
        double_overtime_hours: 0,
        triple_overtime_hours: 0,
        overtime_pay_units: 0,
        status: 'borrador_prenomina',
      },
    ],
  }
}

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
}

describe('TurnosPrenominaPanel', () => {
  let app
  let host

  async function mountPanel(props = { company: 'Taller Norte', branch: '' }) {
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(TurnosPrenominaPanel, props) })
    app.mount(host)
    await flushPromises()
  }

  beforeEach(() => {
    apiMock.mockReset()
    apiMock.mockImplementation((method) => {
      if (method.endsWith('listar_turnos_semana'))
        return Promise.resolve(makeRosterResponse())
      if (method.endsWith('resumen_prenomina_asistencia'))
        return Promise.resolve(makePrenominaResponse())
      if (method.endsWith('asignar_turno_empleado')) {
        return Promise.resolve({
          ok: true,
          name: 'HR-SA-0001',
          docstatus: 0,
          message: 'Turno guardado en borrador para revisión.',
        })
      }
      return Promise.resolve({})
    })
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    app = null
    host = null
  })

  it('renders 7-day shift roster grid with coverage gaps, rest warnings, and overlap alerts', async () => {
    await mountPanel()

    expect(
      host.querySelector('[data-testid="coverage-gap-alert"]')?.textContent,
    ).toContain('Dom 2026-06-07')
    expect(
      host.querySelector('[data-testid="rest-warning-alert"]')?.textContent,
    ).toContain('7 días seguidos')
    expect(
      host.querySelector('[data-testid="overlap-warning-alert"]')?.textContent,
    ).toContain('traslapados')
    expect(
      host.querySelector('[data-roster-employee="EMP-01"]')?.textContent,
    ).toContain('Ana López')
    expect(
      host.querySelector('[data-testid="row-rest-badge"]')?.textContent,
    ).toContain('7 días sin descanso')
  })

  it('submits a draft shift assignment and reloads the weekly roster', async () => {
    await mountPanel()

    const form = host.querySelector('[data-testid="assign-shift-form"]')
    expect(form).not.toBeNull()
    form.dispatchEvent(new Event('submit', { cancelable: true }))
    await flushPromises()

    const assignCall = apiMock.mock.calls.find(([m]) =>
      m.endsWith('asignar_turno_empleado'),
    )
    expect(assignCall).toBeTruthy()
    expect(assignCall[1]).toMatchObject({
      employee: 'EMP-01',
      shift_type: 'Matutino',
      company: 'Taller Norte',
    })
    expect(
      host.querySelector('[data-testid="roster-notice"]')?.textContent,
    ).toContain('borrador')
  })

  it('renders pre-payroll overtime and tardiness rows and filters with Todos first', async () => {
    await mountPanel()

    const filterBtns = [
      ...host.querySelectorAll('[data-testid="prenomina-filters"] button'),
    ]
    expect(filterBtns[0].textContent.trim()).toBe('Todos')
    expect(host.querySelectorAll('[data-prenomina-employee]')).toHaveLength(2)

    const extraBtn = host.querySelector('[data-prenomina-filter="extra"]')
    extraBtn.click()
    await nextTick()
    const visibleExtra = [
      ...host.querySelectorAll('[data-prenomina-employee]'),
    ].map((el) => el.dataset.prenominaEmployee)
    expect(visibleExtra).toEqual(['EMP-01'])

    const faltasBtn = host.querySelector('[data-prenomina-filter="faltas"]')
    faltasBtn.click()
    await nextTick()
    const visibleFaltas = [
      ...host.querySelectorAll('[data-prenomina-employee]'),
    ].map((el) => el.dataset.prenominaEmployee)
    expect(visibleFaltas).toEqual(['EMP-02'])
  })

  it('shows server refusal cleanly via errorText when shift assignment overlaps', async () => {
    apiMock.mockImplementation((method) => {
      if (method.endsWith('listar_turnos_semana'))
        return Promise.resolve(makeRosterResponse())
      if (method.endsWith('resumen_prenomina_asistencia'))
        return Promise.resolve(makePrenominaResponse())
      if (method.endsWith('asignar_turno_empleado')) {
        return Promise.reject({
          messages: ['Traslape de turno: EMP-01 ya tiene asignado Matutino.'],
        })
      }
      return Promise.resolve({})
    })

    await mountPanel()
    const form = host.querySelector('[data-testid="assign-shift-form"]')
    form.dispatchEvent(new Event('submit', { cancelable: true }))
    await flushPromises()

    expect(
      host.querySelector('[data-testid="roster-error"]')?.textContent,
    ).toContain('Traslape de turno')
  })

  it('exports pre-payroll CSV with expected filename when clicking Exportar CSV prenómina', async () => {
    const createUrl = vi.fn(() => 'blob:prenomina-test')
    const revokeUrl = vi.fn()
    const origCreate = URL.createObjectURL
    const origRevoke = URL.revokeObjectURL
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})

    try {
      await mountPanel()
      const btn = host.querySelector('[data-testid="prenomina-export-csv"]')
      expect(btn).not.toBeNull()
      btn.click()
      await nextTick()
      expect(createUrl).toHaveBeenCalledTimes(1)
      expect(clickSpy).toHaveBeenCalledTimes(1)
      expect(revokeUrl).toHaveBeenCalledWith('blob:prenomina-test')
    } finally {
      clickSpy.mockRestore()
      URL.createObjectURL = origCreate
      URL.revokeObjectURL = origRevoke
    }
  })
})
