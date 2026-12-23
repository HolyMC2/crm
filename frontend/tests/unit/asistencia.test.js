// Equipo › Asistencia: the words of a person's own page on the team board, and
// a clock whose tap answers at once and loses no mark when the network dies.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Asistencia from '@/pages/Asistencia.vue'
import {
  clockGap,
  headline,
  ordered,
  person,
  stamp,
  withMark,
} from '@/components/equipo/asistencia/equipoHoy'
import {
  $,
  $$,
  chip,
  flush,
  mountPage,
  pending,
  tap,
  text,
  type,
  until,
} from './recurrentes'

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}))
vi.mock('frappe-ui', async (importOriginal) => ({
  ...(await importOriginal()),
  toast: mocks.toast,
}))
vi.mock('@/composables/useCompras', async (importOriginal) => ({
  ...(await importOriginal()),
  comprasApi: (...args) => mocks.api(...args),
}))

const DAY = '2026-06-15'
const at = (minute) =>
  `${DAY} ${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00`
const row = (employee, employee_name, now, over = {}) => {
  const work = over.work || []
  return {
    date: DAY,
    employee,
    employee_name,
    branch: 'Centro',
    department: 'Ventas',
    anomalies: [],
    overtime_hours: 0,
    open_shift: now?.status === 'dentro',
    next_log_type: now?.status === 'dentro' ? 'OUT' : 'IN',
    now,
    day: {
      date: DAY,
      status: 'trabaja',
      plan: [540, 1080],
      work,
      hours: 0,
      late: 0,
      missing: false,
      ...over.day,
    },
    ...over.row,
  }
}
const ROWS = [
  row(
    'E-1',
    'Ana López',
    { status: 'dentro', since: 560, until: 1080 },
    { work: [[560, null]], day: { late: 20 } },
  ),
  row('E-2', 'Beto Ruiz', { status: 'sin_entrada', since: 540, until: 1080 }),
  row(
    'E-3',
    'Carla Solís',
    { status: 'descansa', since: null, until: null },
    { day: { plan: null } },
  ),
  row(
    'E-4',
    'Dora Paz',
    { status: 'salio', since: 780, until: null },
    { work: [[540, 780]] },
  ),
]
const board = (over = {}) => ({
  date: DAY,
  now: `${DAY} 10:00:00`,
  branches: ['Centro', 'Norte'],
  companies: ['Tienda Uno'],
  can_register: true,
  rows: ROWS,
  ...over,
})
const offline = () =>
  Object.assign(new Error('Failed to fetch'), { offline: true })

let page
let answers
const calls = (method) =>
  mocks.api.mock.calls
    .filter(([name]) => name.endsWith(method))
    .map(([, args]) => args)
async function open(view = '') {
  page = await mountPage(Asistencia, 'EquipoAsistencia', '/equipo/asistencia')
  if (!view) return
  await page.router.replace({ query: { vista: view } })
  await flush()
}
const names = () => $$('[data-employee]').map((li) => li.dataset.employee)
const where = (employee) => text(`[data-employee="${employee}"] [data-donde]`)
const mark = async (employee) => {
  await tap(`[data-kiosco-employee="${employee}"]`)
  await tap('[data-testid="kiosco-punch"]')
}
const answer = (over = {}) => ({
  debounced: false,
  log_type: 'IN',
  time: at(600),
  ...over,
})

beforeEach(() => {
  localStorage.clear()
  vi.resetAllMocks()
  answers = {
    resumen_asistencia: () => board(),
    registrar_checada: () => answer(),
    exportar_asistencia_csv: () => ({ filename: 'a.csv', csv: 'x' }),
    listar_turnos_semana: () => WEEK(),
    asignar_turno_empleado: () => ({ message: 'Turno guardado en borrador.' }),
    resumen_prenomina_asistencia: () => HOURS,
    listar_gastos_reembolso: () => EXPENSES,
    crear_borrador_gasto_empleado: () => ({ message: 'ok' }),
  }
  mocks.api.mockImplementation(async (method, args) =>
    answers[method.split('.').pop()](args),
  )
})
afterEach(async () => {
  // a refused or waiting mark outlives its page on purpose: read them all here
  for (const button of $$('[data-rechazada] button')) button.click()
  answers.registrar_checada = () => answer()
  window.dispatchEvent(new Event('online'))
  await flush()
  page?.end()
})

const DAYS = [15, 16, 17, 18, 19, 20, 21].map((d) => `2026-06-${d}`)
const WEEK = () => ({
  week_start: DAY,
  company: 'Tienda Uno',
  can_assign: true,
  kpis: { coverage_gaps: 1 },
  coverage_gaps: [{ date: DAYS[6] }],
  rest_warnings: [],
  shift_overlaps: [],
  shift_types: [{ name: 'Mañana', start_time: '09:00', end_time: '14:30' }],
  coverage_by_day: DAYS.map((date) => ({
    date,
    assigned_count: 1,
    gap: date === DAYS[6],
  })),
  rows: [
    {
      employee: 'E-1',
      employee_name: 'Ana López',
      days_scheduled: 1,
      days: DAYS.map((date, i) => ({
        date,
        overlap: false,
        shifts: i
          ? []
          : [
              {
                shift_type: 'Mañana',
                start_time: '09:00',
                end_time: '14:30',
                docstatus: 1,
              },
            ],
      })),
    },
  ],
})
const HOURS = {
  kpis: {
    regular_hours: 40,
    double_overtime_hours: 2,
    triple_overtime_hours: 1,
  },
  csv: 'x',
  filename: 'h.csv',
  rows: [
    {
      employee: 'E-1',
      employee_name: 'Ana López',
      days_worked: 5,
      regular_hours: 40,
      double_overtime_hours: 2,
      triple_overtime_hours: 1,
      overtime_pay_units: 7,
      late_count: 0,
      absences: 0,
    },
    {
      employee: 'E-2',
      employee_name: 'Beto Ruiz',
      days_worked: 4,
      regular_hours: 32,
      late_count: 2,
      late_minutes: 35,
      absences: 1,
    },
  ],
}
const EXPENSES = {
  can_create: true,
  currency: 'MXN',
  company: 'Tienda Uno',
  kpis: { monto_pendiente: 180 },
  categories: ['Transporte'],
  employees: [{ name: 'E-1', employee_name: 'Ana López' }],
  items: [
    {
      name: 'G-1',
      doctype: 'Expense Claim',
      employee_name: 'Ana López',
      category: 'Transporte',
      amount: 180,
      estado: 'pendiente',
      expense_date: DAY,
      has_receipt: false,
    },
  ],
}

describe('the board', () => {
  it('puts who is missing first and says where each one is as their own page does', async () => {
    await open()
    expect(names()).toEqual(['E-2', 'E-1', 'E-4', 'E-3'])
    expect(text('[data-titular]')).toBe('1 in, 1 missing')
    expect(where('E-2')).toMatch(/^Not in yet, expected at 9:00/u)
    expect(where('E-1')).toMatch(/^In since 9:20.*20 min late$/u)
    expect(where('E-3')).toBe('Off today')
  })

  it('narrows to a queue and to a name without asking again', async () => {
    await open()
    const reads = calls('resumen_asistencia').length
    await chip('Late')
    expect(names()).toEqual(['E-1'])
    expect(calls('resumen_asistencia')).toHaveLength(reads)
  })

  it('marks for someone with one tap, and only today', async () => {
    const slow = pending()
    answers.registrar_checada = () => slow.promise
    await open()
    await tap('[data-testid="punch-btn-E-2"]')
    expect(where('E-2')).toMatch(/^In since 10:0/u)
    expect(calls('registrar_checada')[0]).toMatchObject({
      employee: 'E-2',
      log_type: 'IN',
      device_id: 'muelle-equipo',
    })
    slow.resolve(answer())
    await flush()
    await tap('[data-testid="date-prev"]')
    expect(calls('resumen_asistencia').at(-1)).toEqual({ date: '2026-06-14' })
    expect($('[data-testid="punch-btn-E-2"]')).toBeNull()
  })

  it('a shop without shifts is told from its marks, never as late', () => {
    const bare = {
      ...row('E-9', 'Eva', null),
      first_in: at(840),
      open_shift: true,
      is_late: true,
      late_minutes: 300,
    }
    delete bare.day
    delete bare.now
    expect(person(bare, DAY)).toMatchObject({ status: 'dentro', late: false })
    expect(headline(ordered([person(bare, DAY)]), true)).toBe(
      '1 in, nobody missing',
    )
  })

  it('takes off the screen what the person may no longer see', async () => {
    answers.resumen_asistencia = () =>
      Promise.reject(
        Object.assign(new Error('x'), {
          status: 403,
          exc_type: 'PermissionError',
          messages: ['Pide permiso.'],
        }),
      )
    await open()
    expect(text('[role="alert"]')).toContain('Pide permiso.')
    expect(names()).toEqual([])
  })
})

describe('the clock', () => {
  it('answers at the tap, before the server, and is ready for the next person', async () => {
    const slow = pending()
    answers.registrar_checada = () => slow.promise
    await open('reloj')
    await until(() => $('[data-kiosco-employee]'))
    await mark('E-2')
    expect(text('[data-testid="kiosco-feedback"]')).toMatch(
      /^Beto Ruiz ?In at 10:0/u,
    )
    expect($('[data-testid="kiosco-panel"]')).toBeNull()
    await tap('[data-kiosco-employee="E-1"]')
    expect(text('[data-testid="kiosco-punch"]')).toBe('Mark exit')
    slow.resolve(answer())
  })

  it('marks with the shop’s hour, whatever this device says', () => {
    const device = new Date(2026, 5, 15, 13, 7, 0).getTime()
    const gap = clockGap(`${DAY} 10:00:00`, device)
    expect(stamp(new Date(device + 60000 + gap))).toBe(`${DAY} 10:01:00`)
  })

  it('without a network it says so, keeps the mark and sends the same one later', async () => {
    answers.registrar_checada = () => Promise.reject(offline())
    await open('reloj')
    await until(() => $('[data-kiosco-employee]'))
    await mark('E-2')
    expect($('[data-testid="kiosco-feedback"]').dataset.estado).toBe('espera')
    expect(text('[data-testid="kiosco-feedback"]')).toContain('no connection')
    expect(text('[data-kiosco-employee="E-2"]')).toContain('In since')
    expect(
      JSON.parse(localStorage.getItem('muelle:asistencia:por-mandar')),
    ).toHaveLength(1)

    answers.registrar_checada = () => answer()
    window.dispatchEvent(new Event('online'))
    await flush()
    const [first, second] = calls('registrar_checada')
    expect(second).toEqual(first)
    expect(first.timestamp).toMatch(/^2026-06-15 10:0/u)
    expect($('[data-testid="kiosco-feedback"]').dataset.estado).toBe('ya')
    expect(localStorage.getItem('muelle:asistencia:por-mandar')).toBeNull()
  })

  it('sends the kept marks in the order they were tapped', async () => {
    answers.registrar_checada = () => Promise.reject(offline())
    await open('reloj')
    await until(() => $('[data-kiosco-employee]'))
    await mark('E-2')
    await mark('E-4')
    await mark('E-2')
    expect(text('[data-sin-mandar]')).toContain('2 marks')
    mocks.api.mockClear()
    answers.registrar_checada = () => answer()
    window.dispatchEvent(new Event('online'))
    await flush()
    expect(calls('registrar_checada').map((args) => args.employee)).toEqual([
      'E-2',
      'E-4',
      'E-2',
    ])
  })

  it('a refusal takes the mark off, stays in sight and keeps its reason', async () => {
    answers.registrar_checada = () =>
      Promise.reject(
        Object.assign(new Error('x'), {
          status: 417,
          exc_type: 'ValidationError',
          messages: ['Ya no trabaja aquí.'],
        }),
      )
    await open('reloj')
    await until(() => $('[data-kiosco-employee]'))
    await mark('E-2')
    expect(text('[data-testid="kiosco-feedback"]')).toContain(
      'Ya no trabaja aquí.',
    )
    expect(text('[data-kiosco-employee="E-2"]')).toContain('Not in yet')
    await mark('E-4')
    expect(text('[data-rechazada="E-2"]')).toContain('Ya no trabaja aquí.')
  })

  it('says when it was already marked', async () => {
    answers.registrar_checada = () => answer({ debounced: true, time: at(599) })
    await open('reloj')
    await until(() => $('[data-kiosco-employee]'))
    await mark('E-2')
    expect(text('[data-testid="kiosco-feedback"]')).toContain(
      'It was already marked at 9:59',
    )
  })

  it('puts an exit on the stretch that was open', () => {
    const left = withMark(ROWS[0], { type: 'OUT', at: at(1000) })
    expect(left.day.work).toEqual([[560, 1000]])
    expect(left).toMatchObject({
      next_log_type: 'IN',
      now: { status: 'salio', since: 1000 },
    })
  })
})

describe('shifts, hours and expenses', () => {
  it('gives a day its shift from its cell; a refusal takes it off and opens the form again', async () => {
    answers.asignar_turno_empleado = () =>
      Promise.reject({ messages: ['Se cruza con otro turno.'] })
    await open('turnos')
    await until(() => $('[data-dia]'))
    expect(text('[data-titular]')).toBe('1 day with nobody')
    await tap(`[data-dia="E-1 ${DAYS[1]}"]`)
    await tap('[data-testid="assign-submit"]')
    await flush()
    expect(calls('asignar_turno_empleado')[0]).toEqual({
      employee: 'E-1',
      shift_type: 'Mañana',
      start_date: DAYS[1],
      end_date: DAYS[1],
      company: 'Tienda Uno',
    })
    expect(text('[role="dialog"]')).toContain('Se cruza con otro turno.')
    expect(text(`[data-dia="E-1 ${DAYS[1]}"]`)).not.toContain('14:30')
  })

  it('adds up the period and says who has extra, late or missing days', async () => {
    await open('horas')
    await until(() => $('[data-prenomina-employee]'))
    expect(text('[data-titular]')).toBe('3 h extra')
    expect(text('[data-prenomina-employee="E-1"] [data-avisos]')).toBe(
      '2 h double, 1 h triple, paid as 7 h',
    )
    await chip('Absences')
    expect($$('[data-prenomina-employee]')).toHaveLength(1)
    expect($('[data-testid="asistencia-export"]')).not.toBeNull()
  })

  it('writes an expense down at the tap', async () => {
    const slow = pending()
    answers.crear_borrador_gasto_empleado = () => slow.promise
    await open('gastos')
    await until(() => $('[data-nuevo]'))
    expect(text('[data-titular]')).toBe('$180.00 to pay back')
    await tap('[data-nuevo]')
    await type('[data-testid="gasto-amount"]', '95')
    await tap('[data-testid="gasto-submit"]')
    expect(text('[data-gasto-name="nuevo"]')).toContain('$95.00')
    expect(calls('crear_borrador_gasto_empleado')[0]).toMatchObject({
      employee: 'E-1',
      category: 'Transporte',
      amount: 95,
      expense_date: DAY,
    })
    slow.resolve({ message: 'ok' })
  })
})
