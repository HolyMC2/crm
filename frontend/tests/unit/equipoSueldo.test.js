// «¿Cuánto gana?» on Equipo › persona. The «Sueldo» row shows only where the
// person's company has Muelle calculate or the aguinaldo on (ajustes_get), and
// only to who may read pay: the Employee pay fields sit on their own
// permission level, so for anyone else frappe.client returns the row without
// them and no amount reaches the page. The pencil (or «+») opens the sheet:
// how they are paid, how much, every how long, commission, where from; saving
// posts doco.nomina.api.set_sueldo and the row shows what the server stored.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parsePo } from './helpers/spanishCopy.js'

const state = vi.hoisted(() => ({
  person: null,
  ajustes: null,
  rows: null,
  answer: null,
  calls: [],
}))

vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  const route = reactive({ name: '', params: {}, query: {}, fullPath: '/' })
  const router = {
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    // BottomSheet's history hook (sheetHistory.js) registers a guard.
    beforeEach: vi.fn(() => () => {}),
    currentRoute: { value: { fullPath: '/' } },
  }
  return { useRoute: () => route, useRouter: () => router }
})
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(true) }
})
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  const labelled = (tag) => ({
    props: ['label', 'theme', 'variant', 'loading', 'disabled', 'iconLeft'],
    setup: (props) => () => h(tag, props.label),
  })
  return {
    Avatar: { render: () => h('span') },
    Badge: labelled('span'),
    Button: labelled('button'),
    Dialog: { render: () => null },
    FormControl: { render: () => null },
    call: vi.fn(),
    toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
  }
})
vi.mock('@/composables/useEquipo', async (importOriginal) => {
  const { ref } = await import('vue')
  return {
    ...(await importOriginal()),
    equipoBoot: ref({ capabilities: {} }),
    loadEquipoBoot: async () => {},
    equipoApi: async (method, args) => {
      state.calls.push([method, args])
      const reply = (value) => {
        if (value instanceof Error) throw value
        return value
      }
      if (method.endsWith('equipo.get_person')) return state.person
      if (method.endsWith('ajustes_get')) return reply(state.ajustes)
      if (method === 'frappe.client.get_list') return reply(state.rows)
      if (method.endsWith('set_sueldo')) return reply(state.answer)
      return null
    },
  }
})
vi.mock('@/composables/whatsapp', async () => {
  const { ref } = await import('vue')
  return { whatsappMode: ref('off') }
})
vi.mock('@/composables/useHoy', () => ({ hoyLive: () => ({}) }))
vi.mock('@/vendor/muelle-shell/live-sync/vue', () => ({
  useLiveWatch: () => {},
}))
vi.mock('@/composables/shellKeyboard', () => ({
  appleKeys: false,
  registerPageShortcuts: () => {},
  registerPageKeys: () => () => {},
  keyOwner: () => null,
}))
const stub = { default: { render: () => null } }
vi.mock('@/components/compras/ComprasPicker.vue', () => stub)
vi.mock('@/components/pendientes/RecordPendientes.vue', () => stub)

import {
  PAGO_FIELDS,
  SET_SUELDO,
  SUELDO_SIN_ANOTAR,
  pagarMonto,
  sinSueldo,
  sueldoAjustesDe,
  sueldoDraft,
  sueldoNota,
  sueldoLine,
  sueldoOf,
  sueldoOrigenes,
  sueldoPlan,
  sueldoShown,
} from '@/composables/useEquipo'

const here = dirname(fileURLToPath(import.meta.url))
const catalog = parsePo(
  readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8'),
)
const spanish = (msgid, context = '') => catalog.get(`${context}\u0004${msgid}`)
const fmt = (value) => `$${value}`

const EMPLOYEE = 'HR-EMP-00007'
const ORIGENES = [
  { value: 'Caja', field: 'origen_caja', label: 'Caja' },
  { value: 'Caja fuerte', field: 'origen_caja_fuerte', label: 'Caja fuerte' },
  { value: 'Lo pongo yo', field: 'origen_dueno', label: 'Lo pongo yo' },
  {
    value: 'Transferencia',
    field: 'origen_transferencia',
    label: 'Transferencia',
  },
]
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
      origen_caja_fuerte: 0,
      origen_dueno: 0,
      origen_transferencia: 0,
      ...values,
    },
    options: { origenes: ORIGENES },
  }
}
function payRow(extra = {}) {
  return {
    name: EMPLOYEE,
    doco_pago_base: null,
    doco_pago_monto: 0,
    doco_pago_unidad: null,
    doco_pago_comision: 0,
    doco_pago_origen: null,
    ...extra,
  }
}

describe('when «¿Cuánto gana?» shows', () => {
  it('needs the setup to calculate or to have the aguinaldo on', () => {
    expect(sueldoShown(null)).toBe(false)
    expect(sueldoShown({ available: false, values: { calcular: 1 } })).toBe(
      false,
    )
    expect(sueldoShown(ajustes({ calcular: 0, aguinaldo: 0 }))).toBe(false)
    expect(sueldoShown(ajustes({ calcular: 1 }))).toBe(true)
    expect(sueldoShown(ajustes({ calcular: 0, aguinaldo: 1 }))).toBe(true)
    // An older answer without its values (or a refusal) shows nothing.
    expect(sueldoShown({ available: true, configured: true })).toBe(false)
  })
  it('reads no pay from a row the permission level stripped', () => {
    expect(sueldoOf({ name: EMPLOYEE })).toBeNull()
    expect(sueldoOf(null)).toBeNull()
    expect(sinSueldo(null)).toBe(false)
    const empty = sueldoOf(payRow())
    expect(empty).toEqual({
      base: '',
      monto: 0,
      unidad: '',
      comision: false,
      origen: '',
    })
    expect(sinSueldo(empty)).toBe(true)
    expect(sinSueldo(sueldoOf(payRow({ doco_pago_base: 'Fijo' })))).toBe(true)
    expect(
      sinSueldo(sueldoOf(payRow({ doco_pago_base: 'Solo comisión' }))),
    ).toBe(false)
    expect(
      sinSueldo(
        sueldoOf(payRow({ doco_pago_base: 'Por día', doco_pago_monto: 350 })),
      ),
    ).toBe(false)
  })
  it('reads a missing pay as doco.nomina.diario.tasa does', () => {
    const pago = (extra) => sueldoOf(payRow(extra))
    // A fixed pay needs its unit; a daily one does not.
    expect(
      sinSueldo(pago({ doco_pago_base: 'Fijo', doco_pago_monto: 2100 })),
    ).toBe(true)
    expect(
      sinSueldo(
        pago({
          doco_pago_base: 'Fijo',
          doco_pago_monto: 2100,
          doco_pago_unidad: 'Semana',
        }),
      ),
    ).toBe(false)
    // Under half a cent rounds to nothing.
    expect(
      sinSueldo(pago({ doco_pago_base: 'Por día', doco_pago_monto: 0.004 })),
    ).toBe(true)
    expect(
      sinSueldo(pago({ doco_pago_base: 'Por día', doco_pago_monto: 0.005 })),
    ).toBe(false)
  })
  it('tells doco’s «Escribe cuánto gana» from HRMS’s «No salary assigned»', () => {
    expect(
      sueldoNota({
        key: 'sin_sueldo',
        label: 'Escribe cuánto gana',
        detalle: null,
      }),
    ).toBe(true)
    expect(
      sueldoNota({
        key: 'sin_sueldo',
        label: 'No salary assigned',
        detalle:
          'No submitted salary structure assignment on or before 22-11-2026.',
      }),
    ).toBe(false)
    expect(sueldoNota({ key: 'sin_registro', detalle: null })).toBe(false)
  })
  it('takes the pay setup of the person’s company', () => {
    const otra = ajustes({ calcular: 0, aguinaldo: 1 })
    const setups = { Empresa: ajustes(), Otra: otra }
    expect(sueldoAjustesDe({ company: 'Otra' }, setups, null)).toBe(otra)
    expect(sueldoAjustesDe({ company: 'Nueva' }, setups, 'page')).toBe('page')
    expect(sueldoAjustesDe({ company: '' }, setups, 'page')).toBe('page')
    expect(sueldoAjustesDe({ company: 'Otra' }, { Otra: null }, 'page')).toBe(
      null,
    )
  })
  it('asks frappe.client for the pay fields by name', () => {
    expect(PAGO_FIELDS).toEqual([
      'doco_pago_base',
      'doco_pago_monto',
      'doco_pago_unidad',
      'doco_pago_comision',
      'doco_pago_origen',
    ])
  })
})

describe('the pay in words', () => {
  it('says the amount per unit, commission, or that none is written', () => {
    const pago = (extra) => sueldoOf(payRow(extra))
    expect(sueldoLine(pago({}), fmt)).toBe('No pay written yet')
    expect(
      sueldoLine(
        pago({
          doco_pago_base: 'Fijo',
          doco_pago_monto: 2100,
          doco_pago_unidad: 'Semana',
        }),
        fmt,
      ),
    ).toBe('$2100 per week')
    expect(
      sueldoLine(
        pago({
          doco_pago_base: 'Por día',
          doco_pago_monto: 350,
          doco_pago_unidad: 'Día',
          doco_pago_comision: 1,
        }),
        fmt,
      ),
    ).toBe('$350 per day plus commission')
    expect(
      sueldoLine(
        pago({ doco_pago_base: 'Solo comisión', doco_pago_comision: 1 }),
        fmt,
      ),
    ).toBe('Commission only')
    // Cents show when the pay has them.
    const withPrecision = (value, currency, precision) =>
      `$${value}/${precision}`
    expect(
      sueldoLine(
        pago({ doco_pago_base: 'Por día', doco_pago_monto: 287.5 }),
        withPrecision,
      ),
    ).toBe('$287.5/2 per day')
    expect(
      sueldoLine(
        pago({
          doco_pago_base: 'Fijo',
          doco_pago_monto: 2100,
          doco_pago_unidad: 'Semana',
        }),
        withPrecision,
      ),
    ).toBe('$2100/0 per week')
    // A fixed pay without its unit says what is missing.
    expect(
      sueldoLine(pago({ doco_pago_base: 'Fijo', doco_pago_monto: 2100 }), fmt),
    ).toBe('$2100, how often is missing')
    expect(spanish('{0}, how often is missing', 'Equipo')).toBe(
      '{0}, falta cada cuánto',
    )
    expect(spanish('Not written down', 'Equipo')).toBe('Sin anotar')
    expect(spanish('{0} per week', 'Equipo')).toBe('{0} por semana')
    expect(spanish('{0} plus commission', 'Equipo')).toBe('{0} más comisión')
    expect(spanish('No pay written yet', 'Equipo')).toBe('Sin sueldo anotado')
    expect(spanish('How much does {0} earn?', 'Equipo')).toBe(
      '¿Cuánto gana {0}?',
    )
    expect(spanish('How much do they earn?', 'Equipo')).toBe('¿Cuánto gana?')
  })
})

describe('the form', () => {
  it('starts a new person on the company’s usual basis and pay frequency', () => {
    expect(sueldoDraft(null, ajustes())).toEqual({
      base: 'Fijo',
      monto: '',
      unidad: 'Semana',
      comision: false,
      origen: '',
    })
    expect(
      sueldoDraft(
        null,
        ajustes({ base_default: 'Mixto', frecuencia: 'Quincenal' }),
      ),
    ).toMatchObject({ base: 'Fijo', unidad: 'Quincena', comision: true })
    expect(
      sueldoDraft(null, ajustes({ base_default: 'Por día' })),
    ).toMatchObject({ base: 'Por día', unidad: 'Día' })
    expect(
      sueldoDraft(null, ajustes({ base_default: 'Comisión' })),
    ).toMatchObject({ base: 'Solo comisión', comision: false })
    expect(sueldoDraft(null, ajustes({ base_default: null })).base).toBe('')
  })
  it('opens on the person’s own pay', () => {
    const pago = sueldoOf(
      payRow({
        doco_pago_base: 'Fijo',
        doco_pago_monto: 9000,
        doco_pago_unidad: 'Mes',
        doco_pago_comision: 1,
        doco_pago_origen: 'Transferencia',
      }),
    )
    expect(sueldoDraft(pago, ajustes())).toEqual({
      base: 'Fijo',
      monto: '9000',
      unidad: 'Mes',
      comision: true,
      origen: 'Transferencia',
    })
  })
  it('names the field that still needs an answer', () => {
    expect(sueldoPlan({ base: '' }).errors).toEqual({
      base: 'Choose how they are paid.',
    })
    expect(
      sueldoPlan({ base: 'Fijo', monto: 'mucho', unidad: '' }).errors,
    ).toEqual({
      monto: 'Write how much they earn.',
      unidad: 'Choose whether it is per day, week, fortnight or month.',
    })
    expect(
      sueldoPlan({ base: 'Fijo', monto: '0', unidad: 'Mes' }).values,
    ).toBeNull()
  })
  it('sends what set_sueldo stores', () => {
    expect(
      sueldoPlan({
        base: 'Fijo',
        monto: '$2,100.50',
        unidad: 'Semana',
        comision: true,
        origen: 'Caja',
      }),
    ).toEqual({
      values: {
        base: 'Fijo',
        monto: 2100.5,
        unidad: 'Semana',
        comision: 1,
        origen: 'Caja',
      },
      errors: {},
    })
    expect(
      sueldoPlan({ base: 'Por día', monto: '350', unidad: 'Mes', origen: '' })
        .values,
    ).toEqual({
      base: 'Por día',
      monto: 350,
      unidad: 'Día',
      comision: 0,
      origen: null,
    })
    expect(
      sueldoPlan({ base: 'Solo comisión', monto: '', comision: false }).values,
    ).toEqual({
      base: 'Solo comisión',
      monto: 0,
      unidad: null,
      comision: 1,
      origen: null,
    })
  })
  it('reads the amount in the site’s number format', () => {
    const before = window.sysdefaults
    try {
      window.sysdefaults = { ...before, number_format: '#.###,##' }
      expect(
        sueldoPlan({ base: 'Fijo', monto: '460,00', unidad: 'Mes' }).values
          .monto,
      ).toBe(460)
      expect(
        sueldoPlan({ base: 'Fijo', monto: '1.300.000', unidad: 'Mes' }).values
          .monto,
      ).toBe(1300000)
      expect(pagarMonto('$ 2.100,50')).toBe(2100.5)
      // A stored amount opens as the owner would type it.
      expect(
        sueldoDraft(
          sueldoOf(
            payRow({
              doco_pago_base: 'Por día',
              doco_pago_monto: 287.5,
              doco_pago_unidad: 'Día',
            }),
          ),
          ajustes(),
        ).monto,
      ).toBe('287,5')
      expect(pagarMonto('287,5')).toBe(287.5)
      window.sysdefaults = { ...before, number_format: '#,###.##' }
      expect(pagarMonto('1,300')).toBe(1300)
      expect(pagarMonto('460,00')).toBe(460)
      expect(pagarMonto('1,300.50')).toBe(1300.5)
      expect(pagarMonto('1,30,000')).toBeNull()
      window.sysdefaults = { ...before, number_format: '#,##,###.##' }
      expect(pagarMonto('1,30,000')).toBe(130000)
      window.sysdefaults = { ...before, number_format: '# ###,##' }
      expect(pagarMonto('1 300,5')).toBe(1300.5)
    } finally {
      window.sysdefaults = before
    }
  })
  it('«Sin anotar» clears the pay', () => {
    expect(sueldoPlan({ base: SUELDO_SIN_ANOTAR, monto: '900' })).toEqual({
      values: { base: '', monto: 0, unidad: null, comision: 0, origen: null },
      errors: {},
    })
  })
  it('offers the sources the company pays from, and keeps the person’s own', () => {
    expect(sueldoOrigenes(ajustes()).map((o) => o.value)).toEqual(['Caja'])
    expect(
      sueldoOrigenes(ajustes({ origen_dueno: 1 }), 'Transferencia').map(
        (o) => o.value,
      ),
    ).toEqual(['Caja', 'Lo pongo yo', 'Transferencia'])
  })
})

let app
let host
async function mount() {
  const page = (await import('@/pages/EquipoPersona.vue')).default
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(page, { employee: EMPLOYEE }) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
  await settle()
  return host
}
async function settle() {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r))
  await nextTick()
}
const section = () => host.querySelector('[data-testid="equipo-sueldo"]')
const words = (el) => el?.textContent.replace(/\s+/g, ' ').trim() ?? ''
const sheet = () => document.querySelector('[data-testid="sueldo-hoja"]')
const byTestId = (id) => document.querySelector(`[data-testid="${id}"]`)
const current = () =>
  words(section().querySelector('[data-testid="equipo-sueldo-actual"]'))
async function openSheet() {
  section().querySelector('[data-testid="equipo-sueldo-cambiar"]').click()
  await vi.waitFor(() => expect(sheet()).not.toBeNull())
  await settle()
}
async function type(id, value) {
  const input = byTestId(id)
  input.value = value
  input.dispatchEvent(new Event('input'))
  await settle()
}
async function tap(id) {
  byTestId(id).click()
  await settle()
}
const calls = (method) => state.calls.filter(([m]) => m === method)

beforeEach(() => {
  state.calls = []
  state.answer = null
  state.ajustes = ajustes()
  state.rows = [payRow()]
  state.person = {
    user: 'jessica@example.test',
    full_name: 'Jessica Cajera',
    company: 'Empresa',
    hr: false,
    hr_reason: 'Sin módulo de personal.',
    billing: null,
    dinero: null,
    fotos: null,
  }
})
afterEach(() => {
  app?.unmount()
  host?.remove()
  document.body.innerHTML = ''
})

describe('Equipo › persona, «Sueldo»', () => {
  it('shows nothing where the setup neither calculates nor has the aguinaldo on', async () => {
    state.ajustes = ajustes({ calcular: 0, aguinaldo: 0 })
    await mount()
    expect(section()).toBeNull()
    expect(calls('frappe.client.get_list')).toHaveLength(0)
    expect(calls('doco.nomina.api.ajustes_get')[0][1]).toEqual({
      company: 'Empresa',
    })
  })

  it('shows nothing to someone the setup refuses (a cashier)', async () => {
    state.ajustes = Object.assign(new Error('No permitido'), {
      exc_type: 'PermissionError',
    })
    await mount()
    expect(section()).toBeNull()
    expect(calls('frappe.client.get_list')).toHaveLength(0)
  })

  it('never shows an amount to who cannot read the pay level', async () => {
    // Frappe drops the fields of a level the reader lacks: the row has no pay.
    state.rows = [{ name: EMPLOYEE }]
    await mount()
    expect(section()).toBeNull()
    expect(host.textContent).not.toMatch(/\$/)
  })

  it('reads the pay through frappe.client and says it in words', async () => {
    state.rows = [
      payRow({
        doco_pago_base: 'Fijo',
        doco_pago_monto: 2100,
        doco_pago_unidad: 'Semana',
      }),
    ]
    await mount()
    const [, args] = calls('frappe.client.get_list')[0]
    expect(args).toMatchObject({
      doctype: 'Employee',
      filters: { name: ['in', [EMPLOYEE]] },
      fields: ['name', 'company', ...PAGO_FIELDS],
    })
    expect(words(section().querySelector('h2'))).toBe('Pay')
    expect(current()).toMatch(/2,100.* per week/)
    expect(
      section()
        .querySelector('[data-testid="equipo-sueldo-cambiar"]')
        .getAttribute('aria-label'),
    ).toBe('Change pay')
  })

  it('also shows where only the aguinaldo is on', async () => {
    state.ajustes = ajustes({ calcular: 0, aguinaldo: 1 })
    await mount()
    expect(current()).toBe('No pay written yet')
    expect(
      section()
        .querySelector('[data-testid="equipo-sueldo-cambiar"]')
        .getAttribute('aria-label'),
    ).toBe('How much do they earn?')
  })

  it('saves a salary from the sheet and shows what the server stored', async () => {
    state.answer = {
      employee: EMPLOYEE,
      employee_name: 'Jessica Cajera',
      pago: {
        doco_pago_base: 'Fijo',
        doco_pago_monto: 1800,
        doco_pago_unidad: 'Semana',
        doco_pago_comision: 1,
        doco_pago_origen: 'Caja',
      },
      changed: ['doco_pago_base', 'doco_pago_monto'],
    }
    await mount()
    await openSheet()
    expect(document.body.textContent).toContain(
      'How much does Jessica Cajera earn?',
    )
    // The company pays weekly on a fixed salary: both come picked.
    expect(byTestId('sueldo-base-Fijo').getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(byTestId('sueldo-unidad-Semana').getAttribute('aria-pressed')).toBe(
      'true',
    )
    // Without an amount nothing is sent and the field says why.
    await tap('sueldo-guardar')
    expect(calls(SET_SUELDO)).toHaveLength(0)
    expect(sheet().textContent).toContain('Write how much they earn.')
    await type('sueldo-monto', '1,800')
    await tap('sueldo-comision')
    await tap('sueldo-guardar')
    expect(calls(SET_SUELDO)).toEqual([
      [
        SET_SUELDO,
        {
          employee: EMPLOYEE,
          values: {
            base: 'Fijo',
            monto: 1800,
            unidad: 'Semana',
            comision: 1,
            origen: null,
          },
        },
      ],
    ])
    await vi.waitFor(() => expect(sheet()).toBeNull())
    expect(current()).toMatch(/1,800.* per week plus commission/)
    expect(
      words(section().querySelector('[data-testid="equipo-sueldo-dicho"]')),
    ).toBe('Pay saved.')
  })

  it('offers «Sin anotar» only to clear a pay already written', async () => {
    await mount()
    await openSheet()
    expect(byTestId(`sueldo-base-${SUELDO_SIN_ANOTAR}`)).toBeNull()
    app.unmount()
    host.remove()
    document.body.innerHTML = ''
    state.rows = [
      payRow({
        doco_pago_base: 'Fijo',
        doco_pago_monto: 2100,
        doco_pago_unidad: 'Semana',
      }),
    ]
    state.answer = {
      employee: EMPLOYEE,
      employee_name: 'Jessica Cajera',
      pago: payRow(),
      changed: ['doco_pago_base'],
    }
    await mount()
    await openSheet()
    await tap(`sueldo-base-${SUELDO_SIN_ANOTAR}`)
    expect(byTestId('sueldo-monto')).toBeNull()
    await tap('sueldo-guardar')
    expect(calls(SET_SUELDO)[0][1].values).toEqual({
      base: '',
      monto: 0,
      unidad: null,
      comision: 0,
      origen: null,
    })
    await vi.waitFor(() => expect(sheet()).toBeNull())
    expect(current()).toBe('No pay written yet')
  })

  it('a daily wage needs no unit, and a refusal stays in the sheet', async () => {
    state.answer = Object.assign(new Error('refused'), {
      messages: ['Solo el dueño o el encargado anotan sueldos.'],
    })
    await mount()
    await openSheet()
    await tap('sueldo-base-Por día')
    expect(byTestId('sueldo-unidad-Semana')).toBeNull()
    await type('sueldo-monto', '350')
    await tap('sueldo-guardar')
    expect(calls(SET_SUELDO)[0][1].values).toMatchObject({
      base: 'Por día',
      monto: 350,
      unidad: 'Día',
    })
    expect(sheet()).not.toBeNull()
    expect(byTestId('sueldo-problema')).not.toBeNull()
    expect(current()).toBe('No pay written yet')
  })
})
