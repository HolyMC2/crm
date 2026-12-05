// «¿Cuánto gana?» from Prenómina and from the aguinaldo sheet. Where the pay
// setup has Muelle calculate or the aguinaldo on, a row whose person has no pay
// (or a fixed one without an amount) offers «¿Cuánto gana?» in place of its
// «sin_sueldo» faltante: a sheet on Prenómina, and inside the aguinaldo sheet
// the form takes the sheet's place (never a second sheet). Saving posts
// set_sueldo, and the period and the aguinaldo preview are read again, so the
// row leaves «sin_sueldo» and shows its amount. A reader the pay level keeps
// out gets the rows without pay, and no row offers it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

const state = vi.hoisted(() => ({
  api: vi.fn(),
  phone: null,
  ajustes: null,
  rows: null,
  previews: [],
  answer: null,
}))
vi.mock('@/composables/breakpoint', async (importOriginal) => {
  const { ref } = await import('vue')
  state.phone = ref(false)
  return { ...(await importOriginal()), isMobile: state.phone }
})
vi.mock('@/composables/useEquipo', async (importOriginal) => ({
  ...(await importOriginal()),
  equipoApi: (...args) => state.api(...args),
}))

import EquipoPrenomina from '@/pages/EquipoPrenomina.vue'
import {
  AGUINALDO_PREVIEW,
  PAGAR_PREVIEW,
  PRENOMINA,
  SET_SUELDO,
} from '@/composables/useEquipo'

const day = (iso) => new Date(`${iso}T12:00:00`)
const SIN_SUELDO = {
  key: 'sin_sueldo',
  label: 'Escribe cuánto gana',
  detalle: null,
}

function row(employee, extra = {}) {
  return {
    employee,
    employee_name: `Persona ${employee}`,
    designation: 'Técnico',
    days_present: 5,
    days_from_checkins: 0,
    hours: { worked: 40, tiers: [] },
    days_absent: 0,
    leave_days: 0,
    advances: [],
    faltantes: [],
    pagado: 0,
    pagos: [],
    ...extra,
  }
}
function period(extraRows = {}) {
  return {
    period: {
      kind: 'week',
      start: '2026-11-16',
      end: '2026-11-22',
      previous: '2026-11-09',
      next: '2026-11-23',
    },
    periods: [{ value: 'week', label: 'Semana' }],
    stamping: { enabled: true, message: null },
    hr: true,
    hr_reason: null,
    rows: [
      row('E1', { le_toca: 2100, le_falta: 2100, le_toca_lineas: [] }),
      row('E2', {
        le_toca: null,
        le_falta: null,
        le_toca_lineas: [],
        faltantes: [SIN_SUELDO],
        ...extraRows,
      }),
    ],
    totals: {
      people: 2,
      with_faltantes: 1,
      days_present: 10,
      leave_days: 0,
      hours_worked: 80,
      advances: [],
      pagado: 0,
      le_toca: 2100,
      le_falta: 2100,
    },
    guard: null,
    bonuses: false,
  }
}
function ajustes(values = {}) {
  return {
    available: true,
    company: 'Empresa',
    configured: true,
    can_edit: true,
    values: {
      calcular: 1,
      aguinaldo: 0,
      frecuencia: 'Semanal',
      base_default: 'Fijo',
      origen_caja: 1,
      ...values,
    },
    options: {
      origenes: [{ value: 'Caja', field: 'origen_caja', label: 'Caja' }],
    },
  }
}
const pay = (name, extra = {}) => ({
  name,
  doco_pago_base: null,
  doco_pago_monto: 0,
  doco_pago_unidad: null,
  doco_pago_comision: 0,
  doco_pago_origen: null,
  ...extra,
})
const FIJO_E1 = pay('E1', {
  doco_pago_base: 'Fijo',
  doco_pago_monto: 2100,
  doco_pago_unidad: 'Semana',
})
function fila(employee, extra = {}) {
  return {
    employee,
    employee_name: `Persona ${employee}`,
    ingreso: '2026-01-01',
    baja: null,
    dias_trabajados: 365,
    dias: 15,
    diario: 300,
    sugerido: false,
    importe: 4500,
    porque: [],
    faltantes: [],
    ...extra,
  }
}
function aguinaldo(e2 = {}) {
  return {
    company: 'Empresa',
    year: 2026,
    on: true,
    mexico: true,
    configured: true,
    fecha_limite: '2026-12-20',
    retenciones: false,
    warnings: [],
    filas: [fila('E1'), fila('E2', e2)],
    totales: { personas: 2, con_monto: 1, faltan_datos: 1, importe: 4500 },
    pago: { available: false, message: null },
    token: 'tok',
  }
}

let app, root
const flush = async () => {
  for (let i = 0; i < 15; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
async function mount({ today = '2026-11-20', phone = false } = {}) {
  vi.setSystemTime(day(today))
  state.phone.value = phone
  state.api.mockImplementation(async (method, args) => {
    if (method.endsWith('ajustes_get'))
      return (args?.company && state.ajustesDe?.[args.company]) || state.ajustes
    if (method === 'frappe.client.get_list') return state.rows
    if (method === AGUINALDO_PREVIEW)
      return state.previews.length > 1
        ? state.previews.shift()
        : state.previews[0]
    if (method === PAGAR_PREVIEW) return { on: false }
    if (method === SET_SUELDO) {
      if (state.answer instanceof Error) throw state.answer
      return state.answer
    }
    if (method === PRENOMINA) return state.period
    return null
  })
  const page = { render: () => h('p', 'page') }
  const router = createRouter({
    history: createMemoryHistory('/crm'),
    routes: [
      { path: '/equipo/prenomina', component: EquipoPrenomina },
      { path: '/equipo/bonos', name: 'EquipoBonos', component: page },
      { path: '/equipo/como-pago', name: 'EquipoComoPago', component: page },
      { path: '/equipo/:employee', name: 'EquipoPersona', component: page },
    ],
  })
  router.push('/equipo/prenomina')
  await router.isReady()
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp({ render: () => h(RouterView) })
  app.use(router)
  app.config.globalProperties.__ = (text, values) =>
    String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  app.mount(root)
  await flush()
}
const q = (id) => document.querySelector(`[data-testid="${id}"]`)
const all = (id) => [...document.querySelectorAll(`[data-testid="${id}"]`)]
const rowOf = (employee) =>
  root.querySelector(
    `[data-testid="prenomina-fila"][data-employee="${employee}"]`,
  )
const calls = (method) =>
  state.api.mock.calls.filter(([name]) => name === method)
async function type(id, value) {
  const input = q(id)
  input.value = value
  input.dispatchEvent(new Event('input'))
  await flush()
}
async function tap(id) {
  q(id).click()
  await flush()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  window.__ = (text, values) =>
    String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  state.api.mockReset()
  state.ajustes = ajustes()
  state.ajustesDe = null
  state.rows = [FIJO_E1, pay('E2')]
  state.period = period()
  state.previews = [null]
  state.answer = null
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  document.body.innerHTML = ''
  app = root = null
  vi.useRealTimers()
})

describe('Prenómina, «¿Cuánto gana?» on a row', () => {
  it('offers it where Muelle calculates, in place of the «sin_sueldo» faltante', async () => {
    await mount()
    const [, args] = calls('frappe.client.get_list')[0]
    expect(args.filters).toEqual({ name: ['in', ['E1', 'E2']] })
    expect(rowOf('E1').querySelector('[data-testid="prenomina-sueldo"]')).toBe(
      null,
    )
    const e2 = rowOf('E2')
    expect(
      e2.querySelector('[data-testid="prenomina-sueldo"]').textContent.trim(),
    ).toBe('How much do they earn?')
    expect(e2.textContent).not.toContain('Escribe cuánto gana')
    expect(e2.textContent).not.toContain('Nothing missing')
  })

  it('offers it on the phone too', async () => {
    await mount({ phone: true })
    const e2 = root.querySelector(
      '[data-testid="prenomina-persona"][data-employee="E2"]',
    )
    expect(e2.querySelector('[data-testid="prenomina-sueldo"]')).not.toBeNull()
    expect(e2.textContent).not.toContain('Escribe cuánto gana')
  })

  it('offers it to a person without any pay even when no faltante says so', async () => {
    state.period = period({ faltantes: [] })
    await mount()
    expect(
      rowOf('E2').querySelector('[data-testid="prenomina-sueldo"]'),
    ).not.toBeNull()
  })

  it('shows nothing new where the setup neither calculates nor has the aguinaldo on', async () => {
    state.ajustes = ajustes({ calcular: 0, aguinaldo: 0 })
    await mount()
    expect(all('prenomina-sueldo')).toHaveLength(0)
    expect(rowOf('E2').textContent).toContain('Escribe cuánto gana')
    // Everyone is of the page's company: no other setup is asked.
    expect(calls('doco.nomina.api.ajustes_get')).toHaveLength(1)
  })

  it('follows the setup of each person’s company', async () => {
    // The page's company does not calculate; the other one has the aguinaldo on.
    state.ajustes = ajustes({ calcular: 0, aguinaldo: 0 })
    state.ajustesDe = {
      Otra: {
        ...ajustes({ calcular: 0, aguinaldo: 1, frecuencia: 'Quincenal' }),
        company: 'Otra',
      },
    }
    state.rows = [
      { ...pay('E1'), company: 'Empresa' },
      { ...pay('E2'), company: 'Otra' },
    ]
    state.period = period()
    await mount()
    expect(
      calls('doco.nomina.api.ajustes_get').map(([, args]) => args?.company),
    ).toEqual([undefined, 'Otra'])
    expect(rowOf('E1').querySelector('[data-testid="prenomina-sueldo"]')).toBe(
      null,
    )
    rowOf('E2').querySelector('[data-testid="prenomina-sueldo"]').click()
    await vi.waitFor(() => expect(q('sueldo-hoja')).not.toBeNull())
    await flush()
    // The form starts on that company's pay frequency.
    expect(q('sueldo-unidad-Quincena').getAttribute('aria-pressed')).toBe(
      'true',
    )
  })

  it('keeps HRMS’s «No salary assigned», which pay typed here does not fix', async () => {
    const estructura = {
      key: 'sin_sueldo',
      label: 'No salary assigned',
      detalle:
        'No submitted salary structure assignment on or before 22-11-2026.',
    }
    state.period = period({ faltantes: [estructura, SIN_SUELDO] })
    await mount()
    const e2 = rowOf('E2')
    expect(e2.querySelector('[data-testid="prenomina-sueldo"]')).not.toBeNull()
    expect(e2.textContent).toContain('No salary assigned')
    expect(e2.textContent).not.toContain('Escribe cuánto gana')
  })

  it('offers nothing to a reader the pay level keeps out', async () => {
    state.rows = [{ name: 'E1' }, { name: 'E2' }]
    await mount()
    expect(all('prenomina-sueldo')).toHaveLength(0)
    expect(rowOf('E2').textContent).toContain('Escribe cuánto gana')
  })

  it('saves from the sheet and reads the period again', async () => {
    state.answer = {
      employee: 'E2',
      employee_name: 'Persona E2',
      pago: {},
      changed: [],
    }
    await mount()
    const before = calls(PRENOMINA).length
    rowOf('E2').querySelector('[data-testid="prenomina-sueldo"]').click()
    await vi.waitFor(() => expect(q('sueldo-hoja')).not.toBeNull())
    await flush()
    expect(document.body.textContent).toContain(
      'How much does Persona E2 earn?',
    )
    // The form opens on the pay already read for the row, with no second read.
    expect(calls('frappe.client.get_list')).toHaveLength(1)
    await type('sueldo-monto', '2000')
    state.rows = [FIJO_E1, { ...FIJO_E1, name: 'E2' }]
    state.period = period({
      le_toca: 2000,
      le_falta: 2000,
      faltantes: [],
    })
    await tap('sueldo-guardar')
    expect(calls(SET_SUELDO)).toEqual([
      [
        SET_SUELDO,
        {
          employee: 'E2',
          values: {
            base: 'Fijo',
            monto: 2000,
            unidad: 'Semana',
            comision: 0,
            origen: null,
          },
        },
      ],
    ])
    await vi.waitFor(() => expect(q('sueldo-hoja')).toBeNull())
    expect(calls(PRENOMINA).length).toBeGreaterThan(before)
    expect(root.textContent).toContain('Pay of Persona E2 saved.')
    expect(all('prenomina-sueldo')).toHaveLength(0)
    expect(
      rowOf('E2').querySelector('[data-testid="prenomina-le-toca"]')
        .textContent,
    ).toMatch(/2,?000/)
  })
})

describe('Aguinaldo sheet, «¿Cuánto gana?» on a «sin_sueldo» row', () => {
  const missing = {
    diario: null,
    importe: null,
    faltantes: [SIN_SUELDO],
  }
  async function openAguinaldo() {
    q('aguinaldo-tarjeta').click()
    await vi.waitFor(() => expect(q('aguinaldo-hoja')).not.toBeNull(), {
      timeout: 5000,
    })
    await flush()
  }
  const filaOf = (employee) =>
    document.querySelector(
      `[data-testid="aguinaldo-fila"][data-employee="${employee}"]`,
    )

  it('keeps the faltante as text where the setup answer has no values', async () => {
    state.ajustes = { available: true, configured: true, can_edit: true }
    state.previews = [aguinaldo(missing)]
    await mount()
    await openAguinaldo()
    expect(q('aguinaldo-sueldo')).toBeNull()
    expect(filaOf('E2').textContent).toContain('Escribe cuánto gana')
  })

  it('takes the sheet’s place, saves, and the row leaves «sin_sueldo» with an amount', async () => {
    state.ajustes = ajustes({ calcular: 0, aguinaldo: 1 })
    state.previews = [aguinaldo(missing)]
    state.answer = {
      employee: 'E2',
      employee_name: 'Persona E2',
      pago: {},
      changed: ['doco_pago_base', 'doco_pago_monto'],
    }
    await mount()
    await openAguinaldo()
    expect(filaOf('E2').textContent).not.toContain('Escribe cuánto gana')
    await tap('aguinaldo-sueldo')
    // One sheet: the list steps aside for the form, with its own title.
    expect(q('aguinaldo-hoja')).toBeNull()
    expect(q('aguinaldo-sueldo-paso')).not.toBeNull()
    expect(all('sueldo-hoja')).toHaveLength(0)
    expect(document.body.textContent).toContain(
      'How much does Persona E2 earn?',
    )
    await tap('sueldo-base-Por día')
    await type('sueldo-monto', '300')
    state.previews = [aguinaldo({ diario: 300, importe: 4500 })]
    const asked = calls(AGUINALDO_PREVIEW).length
    await tap('sueldo-guardar')
    expect(calls(SET_SUELDO)[0][1]).toEqual({
      employee: 'E2',
      values: {
        base: 'Por día',
        monto: 300,
        unidad: 'Día',
        comision: 0,
        origen: null,
      },
    })
    await vi.waitFor(() => expect(q('aguinaldo-hoja')).not.toBeNull())
    await flush()
    expect(calls(AGUINALDO_PREVIEW).length).toBeGreaterThan(asked)
    expect(q('aguinaldo-sueldo-dicho').textContent).toContain(
      'Pay of Persona E2 saved.',
    )
    const e2 = filaOf('E2')
    expect(e2.querySelector('[data-testid="aguinaldo-faltante"]')).toBeNull()
    expect(
      e2.querySelector('[data-testid="aguinaldo-importe"]').textContent,
    ).toMatch(/4,?500/)
  })

  it('keeps the faltante as text for someone who left', async () => {
    state.ajustes = ajustes({ aguinaldo: 1 })
    state.previews = [aguinaldo({ ...missing, activo: false })]
    await mount()
    await openAguinaldo()
    expect(q('aguinaldo-sueldo')).toBeNull()
    expect(filaOf('E2').textContent).toContain('Escribe cuánto gana')
  })

  it('Cancel goes back to the list without saving', async () => {
    state.ajustes = ajustes({ aguinaldo: 1 })
    state.previews = [aguinaldo(missing)]
    await mount()
    await openAguinaldo()
    await tap('aguinaldo-sueldo')
    await tap('sueldo-cancelar')
    expect(q('aguinaldo-hoja')).not.toBeNull()
    expect(calls(SET_SUELDO)).toHaveLength(0)
  })
})
