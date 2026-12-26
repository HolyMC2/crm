// Equipo › Pre-nómina: who came late or was missing, the views and the search
// over one table, free dates that never offer pay, and the period as a file.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { periodFrom } from '@/composables/usePeriodRead'
import EquipoPrenomina from '@/pages/EquipoPrenomina.vue'
import {
  cutsAWeek,
  inView,
  noticeText,
  prenominaCsv,
  viewChips,
} from '@/components/equipo/prenomina'
import { $, $$, chip, flush, mountPage, tap, text, until } from './recurrentes'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['Button', 'call', 'toast']),
)

const mocks = vi.hoisted(() => ({ api: vi.fn(), file: vi.fn(), phone: null }))
vi.mock('@/composables/useEquipo', async (importOriginal) => ({
  ...(await importOriginal()),
  equipoApi: (...args) => mocks.api(...args),
}))
vi.mock('@/utils/csv', async (importOriginal) => ({
  ...(await importOriginal()),
  downloadCsv: (...args) => mocks.file(...args),
}))
vi.mock('@/composables/breakpoint', async (importOriginal) => {
  const { ref } = await import('vue')
  mocks.phone = ref(false)
  return { ...(await importOriginal()), isMobile: mocks.phone }
})

const POLICY = { name: 'Reglas de la tienda' }
const hours = (worked, dobles = 0, triples = 0) => ({
  policy: POLICY,
  worked,
  ordinary: worked - dobles - triples,
  overtime: dobles + triples,
  paid_as: dobles * 2 + triples * 3,
  over_cap: 0,
  tiers: [
    { label: 'Dobles', multiplier: 2, hours: dobles },
    { label: 'Triples', multiplier: 3, hours: triples },
  ],
})
const row = (employee, employee_name, over = {}) => ({
  employee,
  employee_name,
  designation: 'Ventas',
  branch: 'Centro',
  department: null,
  days_present: 6,
  days_from_checkins: 0,
  days_absent: 0,
  days_unrecorded: 0,
  late: { days: 0, minutes: 0 },
  leave_days: 0,
  unpaid_leave_days: 0,
  advances: [],
  hours: hours(48),
  faltantes: [],
  ...over,
})
const ANA = row('E-1', 'Ana López', {
  hours: hours(60, 9, 3),
  late: { days: 2, minutes: 65 },
})
const BETO = row('E-2', 'Beto Ruiz', { days_absent: 1, hours: hours(40) })
const CARLA = row('E-3', 'Carla Solís', { days_unrecorded: 2 })
const DORA = row('E-4', 'Dora Paz', { late: null })
const ROWS = [ANA, BETO, CARLA, DORA]
const PERIODS = [
  { value: 'week', label: 'Semana' },
  { value: 'fortnight', label: 'Quincena' },
]
const WEEK = {
  kind: 'week',
  start: '2026-11-09',
  end: '2026-11-15',
  previous: '2026-11-02',
  next: '2026-11-16',
}
const answerOf = (rows, over = {}) => ({
  period: WEEK,
  periods: PERIODS,
  stamping: { enabled: true, message: null },
  hr: true,
  hr_reason: null,
  rows,
  totals: {
    people: rows.length,
    with_faltantes: 0,
    days_present: 24,
    days_absent: 1,
    late_days: 2,
    late_minutes: 65,
    leave_days: 0,
    hours_worked: 196,
    hours_overtime: 12,
    advances: [],
    ...over.totals,
  },
  guard: null,
  bonuses: false,
  ...over.answer,
})
const money = (le_toca, pagado) => ({
  le_toca,
  pagado,
  le_falta: le_toca - pagado,
  pagos: [],
})
const PAID = () =>
  answerOf(
    [
      { ...ANA, ...money(3400.5, 500) },
      { ...BETO, ...money(1600, 0) },
    ],
    { totals: { le_toca: 5000.5, pagado: 500, le_falta: 4500.5 } },
  )
const PREVIEW = {
  company: 'Tienda',
  configured: true,
  on: true,
  calcular: true,
  periodo: { inicio: WEEK.start, fin: WEEK.end },
  filas: [],
  lineas: [
    { employee: 'E-1', monto: 2900.5, origen: 'Caja', concepto: 'Sueldo' },
    { employee: 'E-2', monto: 1600, origen: 'Caja', concepto: 'Sueldo' },
  ],
}
const table = (csv) =>
  csv
    .trim()
    .split('\r\n')
    .map((line) => line.split(','))
const column = (csv, title) => {
  const [head, ...rows] = table(csv)
  expect(head).toContain(title)
  return rows.map((cells) => cells[head.indexOf(title)])
}

describe('the views and the words', () => {
  it('counts who has extra hours, came late or was missing', () => {
    expect(viewChips(ROWS, '').map((c) => [c.value, c.count])).toEqual([
      ['', 4],
      ['extra', 1],
      ['retardos', 1],
      ['faltas', 2],
    ])
  })
  it('keeps the view in use when the next period has nobody in it', () => {
    expect(viewChips([DORA], 'retardos').map((c) => c.value)).toEqual([
      '',
      'retardos',
    ])
    expect(inView(DORA, 'retardos')).toBe(false)
  })
  it('says what sets a person apart, and what extra hours are paid as only when no pay says it', () => {
    expect(noticeText(ANA)).toBe(
      'Dobles ×2: 9 h, Triples ×3: 3 h, paid as 27\u00a0h, 2 late arrivals (65\u00a0min)',
    )
    expect(noticeText(ANA, true)).not.toContain('paid as')
    expect(noticeText(BETO)).toBe('1 absence')
    expect(noticeText(DORA)).toBe('')
  })
  it('knows a free range that cuts an hours week', () => {
    const cut = { ...ANA, hours: { ...ANA.hours, ordinary: null } }
    const range = { answer: { period: { ...WEEK, kind: 'range' } } }
    expect(cutsAWeek(answerOf([cut], range))).toBe(true)
    expect(cutsAWeek(answerOf([ANA], range))).toBe(false)
    expect(cutsAWeek(answerOf([cut]))).toBe(false)
  })
})

describe('the file', () => {
  it("carries doco's own figures, one column per tier", () => {
    const csv = prenominaCsv(answerOf(ROWS))
    expect(column(csv, 'Name')).toEqual(ROWS.map((r) => r.employee_name))
    expect(column(csv, 'Late arrivals')).toEqual(['2', '0', '0', ''])
    expect(column(csv, 'Minutes late')).toEqual(['65', '0', '0', ''])
    expect(column(csv, 'Absent days')).toEqual(['0', '1', '0', '0'])
    expect(column(csv, 'Days without a record')).toEqual(['0', '0', '2', '0'])
    expect(column(csv, 'Hours worked')).toEqual(['60', '40', '48', '48'])
    expect(column(csv, 'Ordinary hours')).toEqual(['48', '40', '48', '48'])
    expect(column(csv, 'Dobles ×2')).toEqual(['9', '0', '0', '0'])
    expect(column(csv, 'Triples ×3')).toEqual(['3', '0', '0', '0'])
    expect(column(csv, 'Extra hours as paid')).toEqual(['27', '0', '0', '0'])
  })
  it('has pay columns only when doco sent pay, to the cent', () => {
    expect(prenominaCsv(answerOf(ROWS))).not.toMatch(/Le toca|Le falta|dio/)
    const csv = prenominaCsv(PAID())
    expect(column(csv, 'Le toca')).toEqual(['3400.5', '1600'])
    expect(column(csv, 'Ya se le dio')).toEqual(['500', '0'])
    expect(column(csv, 'Le falta')).toEqual(['2900.5', '1600'])
  })
  it('leaves empty what could not be read, and one column per currency owed', () => {
    const csv = prenominaCsv(
      answerOf([
        row('E-5', 'Eva', { advances: null, hours: null, days_absent: null }),
        row('E-6', 'Fer', {
          advances: [
            { currency: 'MXN', count: 1, pending: 750 },
            { currency: 'USD', count: 1, pending: 20 },
          ],
        }),
      ]),
    )
    expect(column(csv, 'Hours worked')).toEqual(['', '48'])
    expect(column(csv, 'Absent days')).toEqual(['', '0'])
    expect(column(csv, 'Open advances (MXN)')).toEqual(['', '750'])
    expect(column(csv, 'Open advances (USD)')).toEqual(['', '20'])
  })
  it('never hands a spreadsheet a formula, and quotes a comma', () => {
    const csv = prenominaCsv(
      answerOf([row('E-7', '=CMD()', { branch: 'Centro, Sinaloa' })]),
    )
    expect(csv).toContain("'=CMD()")
    expect(csv).toContain('"Centro, Sinaloa"')
  })
})

describe('the page', () => {
  let page
  let answers
  const calls = (method) =>
    mocks.api.mock.calls.filter(([m]) => m.endsWith(method)).map(([, a]) => a)
  const people = () => $$('[data-employee]').map((el) => el.dataset.employee)
  async function open({ phone = false, query = '' } = {}) {
    mocks.phone.value = phone
    page = await mountPage(
      EquipoPrenomina,
      'EquipoPrenomina',
      '/equipo/prenomina',
      ['EquipoPersona', 'EquipoComoPago', 'EquipoBonos'],
    )
    if (query) await page.router.replace(`/equipo/prenomina${query}`)
    await flush()
  }
  beforeEach(() => {
    vi.resetAllMocks()
    answers = {
      'prenomina.get_period': () => answerOf(ROWS),
      ajustes_get: () => null,
      pagar_preview: () => structuredClone(PREVIEW),
      aguinaldo_preview: () => null,
      get_list: () => [],
    }
    mocks.api.mockImplementation(async (method, args) => {
      const key = Object.keys(answers).find((name) => method.endsWith(name))
      return key ? answers[key](args) : null
    })
  })
  afterEach(() => page?.end())

  it('shows lateness beside the absences, and the totals of everyone', async () => {
    await open()
    expect(text('[data-faltas="E-1"]')).toBe('0 2 late arrivals65 min')
    expect(text('[data-faltas="E-2"]')).toBe('1')
    expect(text('[data-faltas="E-4"]')).toBe('0')
    expect(text('tfoot')).toContain('2 late arrivals')
  })
  it('narrows to a view and to a name, and hides the totals of everyone then', async () => {
    await open()
    await chip('Absences')
    expect(people()).toEqual(['E-2', 'E-3'])
    expect($('tfoot')).toBeNull()
    await chip('Everyone')
    expect(people()).toHaveLength(4)
    await tap('[data-appbar-search-open]')
    const field = $('[data-appbar-search]')
    field.value = 'dora'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()
    expect(people()).toEqual(['E-4'])
  })
  it('a phone reads people, never a table that scrolls sideways', async () => {
    await open({ phone: true })
    expect($('table')).toBeNull()
    expect(people()).toEqual(['E-1', 'E-2', 'E-3', 'E-4'])
    expect(text('[data-employee="E-1"]')).toContain('2 late arrivals')
    expect(text('[data-employee="E-1"]')).not.toContain('Ya se le dio')
  })
  it('downloads everyone in the period, whatever is narrowed on screen', async () => {
    await open()
    await chip('Late arrivals')
    await tap('[data-testid="prenomina-csv"]')
    const [name, csv] = mocks.file.mock.calls[0]
    expect(name).toBe('prenomina_2026-11-09_2026-11-15.csv')
    expect(column(csv, 'Employee')).toEqual(['E-1', 'E-2', 'E-3', 'E-4'])
  })
  it('offers to pay everyone only with everyone on screen', async () => {
    answers['prenomina.get_period'] = PAID
    answers.ajustes_get = () => ({
      available: true,
      configured: true,
      company: 'Tienda',
      values: { calcular: 1 },
    })
    await open()
    await until(() => $('[data-testid="prenomina-pagar"]'))
    await chip('Late arrivals')
    expect($('[data-testid="prenomina-pagar"]')).toBeNull()
    expect($$('[data-testid="prenomina-pagar-persona"]')).toHaveLength(1)
    // None of these people was paid yet, which is not «no payments this week».
    expect($('[data-testid="prenomina-pagos"]')).toBeNull()
    await chip('Everyone')
    expect($('[data-testid="prenomina-pagar"]')).not.toBeNull()
  })
  it('sees any dates from the period button, without pay, and goes back to the week', async () => {
    answers.ajustes_get = () => ({
      available: true,
      configured: true,
      company: 'Tienda',
      values: { calcular: 1 },
    })
    answers['prenomina.get_period'] = ({ period, start, end }) =>
      period === 'range'
        ? answerOf(ROWS, {
            answer: {
              period: { kind: 'range', start, end, previous: null, next: null },
            },
          })
        : PAID()
    await open()
    await until(() => $('[data-testid="prenomina-pagar"]'))
    const asked = calls('pagar_preview').length
    await tap('[data-testid="prenomina-periodo"]')
    await until(() => $('[data-testid="prenomina-ver-fechas"]'))
    expect(text('[data-regla="jornada"]')).toContain('Reglas de la tienda')
    // Same first day as the week on screen: still not a pay period.
    await tap('[data-testid="prenomina-ver-fechas"]')
    await until(() => !$('[data-testid="prenomina-anterior"]'))
    expect(page.router.currentRoute.value.query).toEqual({
      desde: WEEK.start,
      hasta: WEEK.end,
    })
    expect(calls('prenomina.get_period').at(-1)).toEqual({
      period: 'range',
      start: WEEK.start,
      end: WEEK.end,
    })
    expect($('[data-testid="prenomina-pagar"]')).toBeNull()
    expect($('[data-testid="prenomina-totales"]')).toBeNull()
    expect(calls('pagar_preview')).toHaveLength(asked)
    await chip('Semana')
    await until(() => $('[data-testid="prenomina-pagar"]'))
    expect($('[data-testid="prenomina-anterior"]')).not.toBeNull()
  })
  it('names the week before at the tap, with no figure of the week that was on screen', async () => {
    await open()
    await until(() => people().length)
    let arrive
    answers['prenomina.get_period'] = ({ start }) =>
      new Promise((resolve) => {
        const period = periodFrom('week', start)
        arrive = () => resolve(answerOf(ROWS, { answer: { period } }))
      })
    const before = text('[data-testid="prenomina-periodo"]')
    await tap('[data-testid="prenomina-anterior"]')
    expect(text('[data-testid="prenomina-periodo"]')).not.toBe(before)
    expect(people()).toEqual([])
    expect($('tfoot')).toBeNull()
    expect($('[data-testid="prenomina-loading"]')).not.toBeNull()
    arrive()
    await until(() => people().length)
    expect($('[data-testid="prenomina-loading"]')).toBeNull()
    // The week that was on screen is back at once, while it is read again.
    await tap('[data-testid="prenomina-siguiente"]')
    expect(people().length).toBeGreaterThan(0)
  })
  it('lets the dates be corrected when the first ones are refused', async () => {
    answers['prenomina.get_period'] = ({ period }) => {
      if (period === 'range')
        throw Object.assign(new Error('x'), {
          messages: ['Choose at most 366 days.'],
        })
      return answerOf(ROWS)
    }
    await open({ query: '?desde=2024-01-01&hasta=2026-11-15' })
    expect(text('[role="alert"]')).toContain('Choose at most 366 days.')
    expect($('[data-testid="prenomina-periodo"]').disabled).toBe(false)
  })
  it('goes back to the person it was opened from after changing the period', async () => {
    await open({ query: '?list=/equipo/persona/E-1' })
    await tap('[data-testid="prenomina-anterior"]')
    expect(page.router.currentRoute.value.query).toEqual({
      desde: '2026-11-02',
      list: '/equipo/persona/E-1',
    })
    expect($('[data-appbar-back]').getAttribute('href')).toContain(
      '/equipo/persona/E-1',
    )
  })
})
