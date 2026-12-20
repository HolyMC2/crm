import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { toast } from 'frappe-ui'
import EquipoPrenomina from '@/pages/EquipoPrenomina.vue'
import EquipoBonosReglas from '@/pages/EquipoBonosReglas.vue'
import {
  AGUINALDO_APPLY,
  AGUINALDO_PREVIEW,
  aguinaldoBlockers,
  aguinaldoCanApply,
  aguinaldoCard,
  aguinaldoFaltante,
  aguinaldoReceipt,
  aguinaldoSeason,
  faltaText,
  origenLabel,
  owedShown,
  PAGAR_APPLY,
  PAGAR_PREVIEW,
  pagarButtonLabel,
  pagarDraft,
  pagarMontos,
  pagarMonto,
  pagarOrigenLabel,
  pagarPatchRows,
  pagarPersonaShown,
  pagarPlan,
  pagarPorEntregar,
  pagarReceipt,
  pagarRemove,
  pagarResumen,
  pagarShown,
  pagarSplit,
  pagarStale,
  pagoLine,
  paidPagos,
  paidShown,
  payDay,
  paymentsTitle,
  payTotals,
  periodPayments,
  PRENOMINA,
  SET_SUELDO,
} from '@/composables/useEquipo'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({
  api: vi.fn(),
  phone: null,
  pagarPhone: null,
}))

// The receipt and a refusal after leaving arrive as the shell's notice.
vi.mock('frappe-ui', async (importOriginal) => ({
  ...(await importOriginal()),
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  }),
}))

vi.mock('@/composables/breakpoint', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      equipoPagar: async (importOriginal) => {
        const { ref } = await import('vue')
        // Its own handle: the later stubs take over state.phone.
        state.pagarPhone = state.phone = ref(true)
        return { ...(await importOriginal()), isMobile: state.phone }
      },
      equipoAguinaldo: async (importOriginal) => {
        const { ref } = await import('vue')
        state.phone = ref(true)
        return { ...(await importOriginal()), isMobile: state.phone }
      },
      equipoPrenominaPagado: async (importOriginal) => {
        const { ref } = await import('vue')
        state.phone = ref(false)
        return { ...(await importOriginal()), isMobile: state.phone }
      },
      equipoSueldoPrenomina: async (importOriginal) => {
        const { ref } = await import('vue')
        state2.phone = ref(false)
        return { ...(await importOriginal()), isMobile: state2.phone }
      },
      equipoBonosReglas: async (importOriginal) => {
        const { ref } = await import('vue')
        return { ...(await importOriginal()), isMobile: ref(false) }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/composables/useEquipo', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      equipoPagar: async (importOriginal) => {
        const real = await importOriginal()
        return {
          ...real,
          equipoApi: (...args) => state.api(...args),
          // A lost answer is asked again at once (RESEND_MS has its own case).
          pagarEnviar: (send, waits = [0, 0, 0]) =>
            real.pagarEnviar(
              send,
              waits.map(() => 0),
            ),
        }
      },
      equipoAguinaldo: async (importOriginal) => {
        const real = await importOriginal()
        return {
          ...real,
          equipoApi: (...args) => state.api(...args),
          pagarEnviar: (send) => real.pagarEnviar(send, [0, 0, 0]),
        }
      },
      equipoPrenominaPagado: async (importOriginal) => ({
        ...(await importOriginal()),
        equipoApi: (...args) => state.api(...args),
      }),
      equipoSueldoPrenomina: async (importOriginal) => ({
        ...(await importOriginal()),
        equipoApi: (...args) => state2.api(...args),
      }),
      equipoBonosReglas: async (importOriginal) => ({
        ...(await importOriginal()),
        equipoApi: (...args) => state3.api(...args),
      }),
    },
    importOriginal,
  ),
)

const state3 = vi.hoisted(() => ({ api: vi.fn() }))

const state2 = vi.hoisted(() => ({
  api: vi.fn(),
  phone: null,
  ajustes: null,
  rows: null,
  previews: [],
  answer: null,
}))

// «Pagar lo que falta» on Prenómina. The button and each row's «Pagar» show
// only when doco's pagar_preview answers on, the shop has Muelle calculate and
// there is a suggested line. Without a saved pay setup the preview is never
// asked and Prenómina renders as before.
describe('equipoPagar', () => {
  beforeAll(() => useStubs('equipoPagar'))

  const fmt = (value) => `$${value}`

  function row(employee, extra = {}) {
    return {
      employee,
      employee_name: `Persona ${employee}`,
      designation: null,
      days_present: 6,
      days_from_checkins: 0,
      hours: null,
      days_absent: 0,
      leave_days: 0,
      advances: [],
      faltantes: [],
      ...extra,
    }
  }

  const PRENOMINA = {
    period: {
      kind: 'week',
      start: '2026-11-08',
      end: '2026-11-14',
      previous: '2026-11-01',
      next: '2026-11-15',
    },
    periods: [{ value: 'week', label: 'Semana' }],
    stamping: { enabled: true, message: null },
    hr: true,
    hr_reason: null,
    rows: [row('E1'), row('E2')],
    totals: {
      people: 2,
      with_faltantes: 0,
      days_present: 12,
      leave_days: 0,
      hours_worked: 0,
      advances: [],
    },
    guard: null,
    bonuses: false,
  }

  // The same period once doco counts what was given and what is owed.
  const PAID = {
    ...PRENOMINA,
    rows: [
      row('E1', { pagado: 800, pagos: [], le_toca: 2400, le_falta: 1600 }),
      row('E2', { pagado: 0, pagos: [], le_toca: 1000, le_falta: 1000 }),
    ],
    totals: { ...PRENOMINA.totals, pagado: 800 },
  }

  const ORIGENES = [
    { value: 'Caja', label: 'Caja', available: true, modo: 'por_entregar' },
    {
      value: 'Caja fuerte',
      label: 'Caja fuerte',
      available: true,
      modo: 'asiento',
      cuenta: 'Caja fuerte - E',
    },
    {
      value: 'Lo pongo yo',
      label: 'Lo pongo yo',
      available: false,
      modo: null,
      motivo: 'Falta la cuenta de aportaciones del dueño.',
      action: 'crear_aportacion',
    },
    {
      value: 'Transferencia',
      label: 'Transferencia',
      available: true,
      modo: 'asiento',
      cuenta: 'Banco A - E',
    },
  ]

  function fila(employee, extra = {}) {
    return {
      employee,
      employee_name: `Persona ${employee}`,
      le_toca: 2400,
      ya_se_le_dio: 800,
      pagado: 800,
      por_entregar: 0,
      le_falta: 1600,
      sugerido: 1600,
      lineas_le_toca: [],
      faltantes: [],
      origen: 'Caja fuerte',
      pagos: [],
      ...extra,
    }
  }

  function preview(extra = {}) {
    return {
      company: 'Empresa',
      configured: true,
      on: true,
      calcular: true,
      periodo: {
        inicio: '2026-11-08',
        fin: '2026-11-14',
        label: 'Semana del 8 al 14 nov',
      },
      quien_entrega: 'Los dos',
      concepto: 'Sueldo',
      conceptos: [
        { value: 'Sueldo', label: 'Sueldo' },
        { value: 'A cuenta', label: 'A cuenta' },
        { value: 'Bono o comisión', label: 'Bono o comisión' },
      ],
      origenes: ORIGENES,
      filas: [
        fila('E1'),
        fila('E2', {
          le_toca: 1000,
          ya_se_le_dio: 0,
          pagado: 0,
          le_falta: 1000,
          sugerido: 1000,
        }),
      ],
      lineas: [
        {
          employee: 'E1',
          monto: 1600,
          origen: 'Caja fuerte',
          concepto: 'Sueldo',
        },
        {
          employee: 'E2',
          monto: 1000,
          origen: 'Caja fuerte',
          concepto: 'Sueldo',
        },
      ],
      totales: { personas: 2, con_saldo: 2, sugerido: 2600 },
      warnings: [],
      token: 'tok-1',
      ...extra,
    }
  }

  const OWNER = {
    available: true,
    configured: true,
    can_edit: true,
    company: 'Empresa',
  }

  describe('when Prenómina offers to pay', () => {
    it('shows the button only for a shop that calculates with something to pay', () => {
      expect(pagarShown(null)).toBe(false)
      expect(pagarShown({ on: false, message: 'Primero contesta…' })).toBe(
        false,
      )
      expect(pagarShown(preview({ calcular: false }))).toBe(false)
      expect(pagarShown(preview({ lineas: [] }))).toBe(false)
      expect(pagarShown(preview())).toBe(true)
    })
    it('offers a row its own «Pagar» only when doco suggests a line for it', () => {
      const one = preview({ lineas: preview().lineas.slice(0, 1) })
      expect(pagarPersonaShown(one, 'E1')).toBe(true)
      expect(pagarPersonaShown(one, 'E2')).toBe(false)
      expect(pagarPersonaShown(preview({ calcular: false }), 'E1')).toBe(false)
    })
    it('shows nothing when the preview pays another period than the one on screen', () => {
      const week = { start: '2026-11-08', end: '2026-11-14' }
      const quincena = preview({
        periodo: { inicio: '2026-11-01', fin: '2026-11-15', label: 'Quincena' },
      })
      expect(pagarShown(preview(), week)).toBe(true)
      expect(pagarPersonaShown(preview(), 'E1', week)).toBe(true)
      expect(pagarShown(quincena, week)).toBe(false)
      expect(pagarPersonaShown(quincena, 'E1', week)).toBe(false)
      // A weekly payer on a month view: doco answers the first week only.
      const month = { start: '2026-11-01', end: '2026-11-30' }
      const firstWeek = preview({
        periodo: { inicio: '2026-11-01', fin: '2026-11-07', label: 'Semana' },
      })
      expect(pagarShown(firstWeek, month)).toBe(false)
    })
    it('says the total and the people on the button', () => {
      expect(pagarButtonLabel(preview(), fmt)).toBe(
        'Pagar lo que falta · $2600 · 2 personas',
      )
      const one = preview({ lineas: preview().lineas.slice(0, 1) })
      expect(pagarButtonLabel(one, fmt)).toBe(
        'Pagar lo que falta · $1600 · 1 persona',
      )
    })
    it('calls «Caja» «Dejar para la caja» while paying', () => {
      expect(pagarOrigenLabel('Caja')).toBe('Dejar para la caja')
      expect(pagarOrigenLabel(ORIGENES[1])).toBe('Caja fuerte')
      expect(pagarOrigenLabel({ value: 'Otro', label: 'Otro origen' })).toBe(
        'Otro origen',
      )
    })
  })

  describe('the lines of the sheet', () => {
    it('reads amounts as the owner types them', () => {
      expect(pagarMonto('1,600')).toBe(1600)
      expect(pagarMonto('$ 250.5')).toBe(250.5)
      expect(pagarMonto('0')).toBeNull()
      expect(pagarMonto('12.345')).toBeNull()
      expect(pagarMonto('abc')).toBeNull()
      expect(pagarMonto('')).toBeNull()
    })
    it('starts from the suggested lines, for the team or one person', () => {
      const all = pagarDraft(preview())
      expect(
        all.map((l) => [l.employee, l.monto, l.origen, l.concepto]),
      ).toEqual([
        ['E1', '1600', 'Caja fuerte', 'Sueldo'],
        ['E2', '1000', 'Caja fuerte', 'Sueldo'],
      ])
      expect(pagarDraft(preview(), 'E2').map((l) => l.employee)).toEqual(['E2'])
    })
    it('splits a person over two origins and never drops their last line', () => {
      const p = preview()
      let lines = pagarDraft(p)
      lines = pagarSplit(lines, lines[0].key, p)
      expect(lines.map((l) => [l.employee, l.origen, l.monto])).toEqual([
        ['E1', 'Caja fuerte', '1600'],
        ['E1', 'Caja', ''],
        ['E2', 'Caja fuerte', '1000'],
      ])
      lines = pagarRemove(lines, lines[1].key)
      expect(lines).toHaveLength(2)
      expect(pagarRemove(lines, lines[0].key)).toHaveLength(2)
    })
    it('sends doco only the included lines, and says what is missing', () => {
      const p = preview()
      const lines = pagarDraft(p)
      lines[1].incluir = false
      expect(pagarPlan(lines, p)).toEqual({
        lineas: [
          {
            employee: 'E1',
            monto: 1600,
            origen: 'Caja fuerte',
            concepto: 'Sueldo',
          },
        ],
        problemas: [],
      })
      lines[0].monto = ''
      expect(pagarPlan(lines, p).problemas).toEqual([
        'Escribe cuánto le das a Persona E1.',
      ])
      lines[0].monto = '100'
      lines[0].origen = 'Lo pongo yo'
      expect(pagarPlan(lines, p).problemas).toEqual([
        'Elige de dónde sale el pago de Persona E1.',
      ])
      lines[0].incluir = false
      expect(pagarPlan(lines, p).problemas).toEqual(['Elige a quién le pagas.'])
    })
    it('names the bank only for a transfer', () => {
      const p = preview()
      const lines = pagarDraft(p, 'E1')
      lines[0].origen = 'Transferencia'
      lines[0].cuenta = 'Banco B - E'
      expect(pagarPlan(lines, p).lineas[0].cuenta).toBe('Banco B - E')
      lines[0].origen = 'Caja fuerte'
      expect(pagarPlan(lines, p).lineas[0].cuenta).toBeUndefined()
    })
    it('sums per origin and warns about paying past what is missing', () => {
      const p = preview()
      const resumen = pagarResumen(
        [
          {
            employee: 'E1',
            monto: 1000,
            origen: 'Caja fuerte',
            concepto: 'Sueldo',
          },
          { employee: 'E1', monto: 800, origen: 'Caja', concepto: 'Sueldo' },
          { employee: 'E2', monto: 300, origen: 'Caja', concepto: 'Aguinaldo' },
        ],
        p,
      )
      expect(resumen.total).toBe(2100)
      expect(resumen.personas).toBe(2)
      expect(resumen.porOrigen).toEqual([
        { origen: 'Caja', label: 'Dejar para la caja', monto: 1100 },
        { origen: 'Caja fuerte', label: 'Caja fuerte', monto: 1000 },
      ])
      // E1 gets 1,800 of pay against 1,600 missing; E2's aguinaldo is not pay.
      expect(resumen.deMas).toEqual([
        { employee: 'E1', nombre: 'Persona E1', monto: 200 },
      ])
    })
  })

  describe('the answer of apply', () => {
    it('a stale answer is no receipt', () => {
      const stale = { applied: false, stale: true, message: 'Algo cambió.' }
      expect(pagarStale(stale)).toBe(true)
      expect(pagarReceipt(stale)).toBeNull()
    })
    it('lists what was booked and what was left for the register', () => {
      const receipt = pagarReceipt(
        {
          applied: true,
          stale: false,
          filas: [
            { name: 'P1', employee: 'E1', estado: 'Pagado', monto: 1600 },
            { name: 'P2', employee: 'E2', estado: 'Por entregar', monto: 1000 },
          ],
          pagado: 1600,
          por_entregar: 1000,
          message: '',
        },
        fmt,
      )
      expect(receipt.pagados.map((f) => f.name)).toEqual(['P1'])
      expect(receipt.porEntregar.map((f) => f.name)).toEqual(['P2'])
      expect(receipt.message).toBe(
        'Pagaste $1600. Quedan $1000 por entregar en la caja.',
      )
    })
    it('sums what each person is being paid, to the cent', () => {
      const montos = pagarMontos([
        { employee: 'E1', monto: 1000.1 },
        { employee: 'E1', monto: 600.2 },
        { employee: 'E2', monto: 1000 },
      ])
      expect([...montos]).toEqual([
        ['E1', 1600.3],
        ['E2', 1000],
      ])
    })
    it('says what waits at the register only from doco’s preview', () => {
      const p = preview({
        filas: [fila('E1', { por_entregar: 1000 }), fila('E2')],
      })
      expect(pagarPorEntregar(p, 'E1')).toBe(1000)
      expect(pagarPorEntregar(p, 'E2')).toBe(0)
      expect(pagarPorEntregar(null, 'E1')).toBe(0)
    })
    it('patches the rows of the people paid from the preview apply answered', () => {
      const answer = structuredClone(PAID)
      answer.totals.le_falta = 2600
      const after = preview({
        filas: [
          fila('E1', {
            pagado: 2400,
            le_falta: 0,
            pagos: [
              {
                name: 'P1',
                fecha: '2026-11-14',
                concepto: 'Sueldo',
                origen: 'Caja fuerte',
                monto: 1600,
                estado: 'Pagado',
              },
            ],
          }),
          fila('E2', { pagado: 0, le_falta: 1000, por_entregar: 1000 }),
        ],
      })
      expect(pagarPatchRows(answer, after, new Set(['E1']))).toBe(true)
      expect(answer.rows[0]).toMatchObject({ pagado: 2400, le_falta: 0 })
      expect(answer.rows[0].pagos).toEqual([
        {
          name: 'P1',
          fecha: '2026-11-14',
          concepto: 'Sueldo',
          origen: 'Caja fuerte',
          monto: 1600,
        },
      ])
      // E2 was not in this payment: its row stays as read.
      expect(answer.rows[1]).toMatchObject({ pagado: 0, le_falta: 1000 })
      expect(answer.totals).toMatchObject({ pagado: 2400, le_falta: 1000 })
      // A preview without the person paid (an older doco) patches nothing.
      expect(pagarPatchRows(answer, null, new Set(['E1']))).toBe(false)
    })
    it('asks a lost answer again after 1, 3 and 8 s, a refusal never', async () => {
      const real = await vi.importActual('@/composables/useEquipo')
      expect(real.RESEND_MS).toEqual([1000, 3000, 8000])
      vi.useFakeTimers()
      try {
        const lost = Object.assign(new Error('gateway'), { status: 504 })
        const send = vi.fn().mockRejectedValue(lost)
        const sent = real.pagarEnviar(send)
        await vi.advanceTimersByTimeAsync(999)
        expect(send).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(1)
        expect(send).toHaveBeenCalledTimes(2)
        await vi.advanceTimersByTimeAsync(3000 + 8000)
        expect(send).toHaveBeenCalledTimes(4)
        expect((await sent).status).toBe('unknown')
        const no = Object.assign(new Error('no'), { status: 417 })
        const refused = vi.fn().mockRejectedValue(no)
        expect((await real.pagarEnviar(refused)).status).toBe('refused')
        expect(refused).toHaveBeenCalledTimes(1)
      } finally {
        vi.useRealTimers()
      }
    })
  })

  let app, root

  const flush = async () => {
    for (let i = 0; i < 15; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount({
    ajustes = OWNER,
    pagar = preview(),
    prenomina = PAID,
    apply,
  } = {}) {
    state.api.mockImplementation(async (method, args) => {
      if (method.endsWith('ajustes_get')) {
        if (ajustes instanceof Error) throw ajustes
        return ajustes
      }
      if (method === PAGAR_PREVIEW) {
        if (pagar instanceof Error) throw pagar
        return typeof pagar === 'function' ? pagar(args) : pagar
      }
      if (method === PAGAR_APPLY) return apply?.(args)
      if (method.endsWith('aguinaldo_preview')) return null
      if (method === 'frappe.client.get_list') return []
      return typeof prenomina === 'function' ? prenomina(args) : prenomina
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

  const calls = (method) =>
    state.api.mock.calls.filter(([name]) => name === method)

  async function openSheet(id = 'prenomina-pagar') {
    q(id).click()
    await vi.waitFor(() => expect(q('pagar-hoja')).not.toBeNull(), {
      timeout: 5000,
    })
    await flush()
  }

  async function click(id) {
    q(id).click()
    await flush()
  }

  beforeEach(() => {
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    state.api.mockReset()
    state.phone.value = true
    state.pagarPhone.value = true
    toast.success.mockReset()
    toast.error.mockReset()
    toast.warning.mockReset()
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = root = null
  })

  describe('Prenómina without «Pagar lo que falta» (dark)', () => {
    it('a company without a saved setup is never asked and shows no button', async () => {
      await mount({
        ajustes: { ...OWNER, configured: false },
        prenomina: PRENOMINA,
      })
      expect(calls(PAGAR_PREVIEW)).toHaveLength(0)
      expect(q('prenomina-pagar')).toBeNull()
      expect(q('prenomina-pagar-persona')).toBeNull()
      expect(all('prenomina-fila')).toHaveLength(2)
    })
    it('a site without doco.nomina shows the page as before', async () => {
      await mount({ ajustes: new Error('not found'), prenomina: PRENOMINA })
      expect(calls(PAGAR_PREVIEW)).toHaveLength(0)
      expect(root.textContent).not.toContain('Pagar')
      expect(all('prenomina-fila')).toHaveLength(2)
    })
    it('someone who may not pay, or a shop that only notes, gets no button', async () => {
      const refused = Object.assign(new Error('no'), { status: 403 })
      await mount({ pagar: refused })
      expect(calls(PAGAR_PREVIEW)).toHaveLength(1)
      expect(q('prenomina-pagar')).toBeNull()
      expect(q('prenomina-pagar-persona')).toBeNull()
      app.unmount()
      root.remove()
      await mount({ pagar: preview({ calcular: false }) })
      expect(q('prenomina-pagar')).toBeNull()
    })
  })

  describe('Prenómina on another period than the pay calendar', () => {
    it('a fortnight payer on the default week view gets no «Pagar»', async () => {
      await mount({
        pagar: preview({
          periodo: {
            inicio: '2026-11-01',
            fin: '2026-11-15',
            label: 'Quincena del 1 al 15 nov',
          },
        }),
      })
      expect(calls(PAGAR_PREVIEW)).toHaveLength(1)
      expect(q('prenomina-pagar')).toBeNull()
      expect(q('prenomina-pagar-persona')).toBeNull()
      // The week's rows still say what is owed.
      expect(all('prenomina-le-falta').length).toBeGreaterThan(0)
    })
  })

  describe('Prenómina, paying the week', () => {
    it('asks for the period on screen and offers the team and each person', async () => {
      await mount()
      expect(calls(PAGAR_PREVIEW)[0][1]).toEqual({
        company: 'Empresa',
        period: '2026-11-08',
      })
      expect(q('prenomina-pagar').textContent).toMatch(
        /Pagar lo que falta · \$ ?2,600(\.00)? · 2 personas/,
      )
      expect(all('prenomina-pagar-persona')).toHaveLength(2)
    })
    // What doco answers once E1 got 1,600 from the safe and E2's 1,000 waits
    // at the register: the receipt and the preview it leaves.
    function paidAnswer(extra = {}) {
      return {
        applied: true,
        stale: false,
        replay: false,
        filas: [
          {
            name: 'P1',
            employee: 'E1',
            employee_name: 'Persona E1',
            monto: 1600,
            concepto: 'Sueldo',
            origen: 'Caja fuerte',
            estado: 'Pagado',
          },
          {
            name: 'P2',
            employee: 'E2',
            employee_name: 'Persona E2',
            monto: 1000,
            concepto: 'Sueldo',
            origen: 'Caja',
            estado: 'Por entregar',
          },
        ],
        pagado: 1600,
        por_entregar: 1000,
        message:
          'Pagaste $1,600.00 a 1 persona(s): $1,600.00 de la caja fuerte. Quedan $1,000.00 por entregar en la caja para 1 persona(s).',
        preview: preview({
          token: 'tok-2',
          lineas: [],
          filas: [
            fila('E1', {
              ya_se_le_dio: 2400,
              pagado: 2400,
              le_falta: 0,
              sugerido: 0,
              pagos: [
                {
                  name: 'P1',
                  fecha: '2026-11-14',
                  concepto: 'Sueldo',
                  origen: 'Caja fuerte',
                  monto: 1600,
                  estado: 'Pagado',
                },
              ],
            }),
            fila('E2', {
              le_toca: 1000,
              ya_se_le_dio: 0,
              pagado: 0,
              por_entregar: 1000,
              le_falta: 1000,
              sugerido: 0,
            }),
          ],
        }),
        ...extra,
      }
    }

    function later() {
      let resolve, reject
      const promise = new Promise((yes, no) => ((resolve = yes), (reject = no)))
      return { promise, resolve, reject }
    }

    const persona = (employee) =>
      document.querySelector(
        `[data-testid="prenomina-persona"][data-employee="${employee}"]`,
      )

    async function payReviewed({ cashE2 = true } = {}) {
      await openSheet()
      // E2 is left for the register.
      if (cashE2) {
        all('pagar-linea')[1].querySelector('[data-origen="Caja"]').click()
        await flush()
      }
      await click('pagar-revisar')
      q('pagar-confirmar').click()
      await flush()
    }

    it('«Pagar» closes the sheet at the tap; each person reads «Pagando» until the receipt', async () => {
      const answer = later()
      const apply = vi.fn(() => answer.promise)
      await mount({ apply })
      await openSheet()
      all('pagar-linea')[1].querySelector('[data-origen="Caja"]').click()
      await flush()
      await click('pagar-revisar')
      expect(all('pagar-revision-linea')).toHaveLength(2)
      expect(all('pagar-por-origen').map((d) => d.textContent)).toEqual([
        expect.stringContaining('Dejar para la caja'),
        expect.stringContaining('Caja fuerte'),
      ])
      q('pagar-confirmar').click()
      await flush()
      // Closed before doco answers.
      expect(q('pagar-hoja')).toBeNull()
      expect(apply).toHaveBeenCalledTimes(1)
      expect(apply.mock.calls[0][0]).toMatchObject({
        company: 'Empresa',
        token: 'tok-1',
        period: '2026-11-08',
        with_preview: 1,
        lineas: [
          {
            employee: 'E1',
            monto: 1600,
            origen: 'Caja fuerte',
            concepto: 'Sueldo',
          },
          { employee: 'E2', monto: 1000, origen: 'Caja', concepto: 'Sueldo' },
        ],
      })
      await flush()
      // Asked, never claimed: «Pagando», no «Pagado», nothing «Por entregar»
      // and «Ya se le dio» as it was.
      expect(
        persona('E1').querySelector('[data-testid="prenomina-pagando"]')
          .textContent,
      ).toMatch(/Pagando \$ ?1,600(\.00)?…/)
      expect(
        persona('E2').querySelector('[data-testid="prenomina-pagando"]')
          .textContent,
      ).toMatch(/Pagando \$ ?1,000(\.00)?…/)
      expect(root.textContent).not.toMatch(/Pagado|Por entregar/)
      expect(
        persona('E1').querySelector('[data-testid="prenomina-pagado"]')
          .textContent,
      ).toMatch(/800/)
      expect(q('prenomina-pagar').textContent).toMatch(
        /Pagando \$ ?2,600(\.00)?…/,
      )
      expect(q('prenomina-pagar-persona')).toBeNull()
      expect(toast.success).not.toHaveBeenCalled()
      answer.resolve(paidAnswer())
      await flush()
      expect(q('prenomina-pagando')).toBeNull()
      expect(toast.success).toHaveBeenCalledTimes(1)
    })
    it('a second tap on «Pagar» while the sheet slides away pays nothing more', async () => {
      const answer = later()
      const apply = vi.fn(() => answer.promise)
      await mount({ apply })
      await openSheet()
      all('pagar-linea')[1].querySelector('[data-origen="Caja"]').click()
      await flush()
      await click('pagar-revisar')
      q('pagar-confirmar').click()
      q('pagar-confirmar').click()
      await flush()
      expect(apply).toHaveBeenCalledTimes(1)
      expect(
        persona('E1').querySelector('[data-testid="prenomina-pagando"]')
          .textContent,
      ).toMatch(/Pagando \$ ?1,600(\.00)?…/)
      expect(
        persona('E2').querySelector('[data-testid="prenomina-pagando"]')
          .textContent,
      ).toMatch(/Pagando \$ ?1,000(\.00)?…/)
      answer.resolve(paidAnswer())
      await flush()
      expect(apply).toHaveBeenCalledTimes(1)
      expect(q('pagar-aviso')).toBeNull()
      expect(toast.warning).not.toHaveBeenCalled()
      expect(toast.success).toHaveBeenCalledTimes(1)
    })
    it('on a desktop row «Pagando» stands where «Pagar» was; the page announces the payment once', async () => {
      state.pagarPhone.value = false
      const answer = later()
      const apply = vi.fn(() => answer.promise)
      await mount({ apply })
      await payReviewed()
      const fila = (employee) =>
        document.querySelector(
          `[data-testid="prenomina-fila"][data-employee="${employee}"]`,
        )
      const cell = fila('E1').querySelector(
        '[data-testid="prenomina-le-falta"]',
      )
      expect(
        cell.querySelector('[data-testid="prenomina-pagando"]').textContent,
      ).toMatch(/Pagando \$\u00a0?1,600(\.00)?…/)
      expect(
        cell.querySelector('[data-testid="prenomina-pagar-persona"]'),
      ).toBeNull()
      expect(
        [...root.querySelectorAll('[role="status"]')].filter((el) =>
          el.textContent.includes('Pagando'),
        ),
      ).toHaveLength(1)
      expect(q('prenomina-pagando-aviso').textContent).toMatch(
        /Pagando \$ ?2,600(\.00)?…/,
      )
      answer.resolve(paidAnswer())
      await flush()
      expect(q('prenomina-pagando-aviso').textContent.trim()).toBe('')
      // What waits at the register: its words above the amount.
      const waits = fila('E2').querySelector(
        '[data-testid="prenomina-por-entregar"]',
      )
      expect([...waits.children].map((el) => el.textContent)).toEqual([
        'Por entregar',
        expect.stringMatching(/^\$\u00a0?1,000(\.00)?$/),
      ])
    })
    it('the receipt is a notice with each line and patches the rows; nothing is read again', async () => {
      const apply = vi.fn(async () => paidAnswer())
      await mount({ apply })
      const reads = state.api.mock.calls.length
      await payReviewed()
      await flush()
      // Only the payment went out: no period, preview or sueldos read after it.
      expect(state.api.mock.calls.slice(reads).map(([m]) => m)).toEqual([
        PAGAR_APPLY,
      ])
      const [message, options] = toast.success.mock.calls[0]
      expect(message).toContain('Pagaste $1,600.00')
      const notice = document.createElement('div')
      createApp({ render: options.description }).mount(notice)
      expect(notice.textContent).toMatch(/Persona E1: \$ ?1,600(\.00)?/)
      expect(notice.textContent).toMatch(
        /Persona E2: \$ ?1,000(\.00)? por entregar/,
      )
      // E1: given and nothing missing; E2: waits at the register.
      expect(
        persona('E1').querySelector('[data-testid="prenomina-pagado"]')
          .textContent,
      ).toMatch(/2,400/)
      expect(
        persona('E1').querySelector('[data-testid="prenomina-le-falta"]')
          .textContent,
      ).toMatch(/Nada/)
      expect(
        persona('E2').querySelector('[data-testid="prenomina-por-entregar"]')
          .textContent,
      ).toMatch(/1,000/)
      expect(
        persona('E1').querySelector('[data-testid="prenomina-por-entregar"]'),
      ).toBeNull()
      expect(q('prenomina-total-pagado').textContent).toMatch(/2,400/)
      // Nothing left to pay: no button, and the next payment has doco's new token.
      expect(q('prenomina-pagar')).toBeNull()
      expect(q('prenomina-pagar-persona')).toBeNull()
    })
    it('a refusal brings the sheet back as reviewed with the reason, and the rows as they were', async () => {
      const no = Object.assign(new Error('no'), {
        status: 417,
        messages: ['No se puede pagar de ahí: falta la cuenta de sueldos.'],
      })
      const apply = vi
        .fn()
        .mockRejectedValueOnce(no)
        .mockResolvedValueOnce(paidAnswer())
      await mount({ apply })
      await payReviewed()
      await flush()
      expect(q('pagar-hoja')).not.toBeNull()
      expect(q('pagar-problema').textContent).toBeTruthy()
      expect(all('pagar-revision-linea')).toHaveLength(2)
      expect(all('pagar-revision-linea')[1].textContent).toContain(
        'Dejar para la caja',
      )
      expect(q('prenomina-pagando')).toBeNull()
      expect(all('prenomina-pagar-persona')).toHaveLength(2)
      expect(toast.success).not.toHaveBeenCalled()
      // The same reviewed lines go again with the same request id.
      await click('pagar-confirmar')
      expect(apply).toHaveBeenCalledTimes(2)
      expect(apply.mock.calls[1][0].request_id).toBe(
        apply.mock.calls[0][0].request_id,
      )
      expect(toast.success).toHaveBeenCalledTimes(1)
    })
    it('a greyed origin says why instead of being picked', async () => {
      await mount()
      await openSheet()
      const line = all('pagar-linea')[0]
      line.querySelector('[data-origen="Lo pongo yo"]').click()
      await flush()
      expect(q('pagar-origen-motivo').textContent).toContain(
        'Falta la cuenta de aportaciones del dueño.',
      )
      await click('pagar-revisar')
      expect(all('pagar-revision-linea')[0].textContent).toContain(
        'Caja fuerte',
      )
    })
    it('a row’s «Pagar» opens the sheet for that person only', async () => {
      await mount()
      all('prenomina-pagar-persona')[1].click()
      await vi.waitFor(() => expect(q('pagar-hoja')).not.toBeNull(), {
        timeout: 5000,
      })
      await flush()
      expect(all('pagar-linea').map((li) => li.dataset.employee)).toEqual([
        'E2',
      ])
    })
    it('a stale review brings the sheet back on the fresh preview with doco’s notice', async () => {
      const fresh = preview({
        token: 'tok-2',
        lineas: [
          {
            employee: 'E1',
            monto: 900,
            origen: 'Caja fuerte',
            concepto: 'Sueldo',
          },
        ],
      })
      const apply = vi
        .fn()
        .mockResolvedValueOnce({
          applied: false,
          stale: true,
          message: 'Algo cambió desde la revisión. Revisa los pagos otra vez.',
          preview: fresh,
        })
        .mockResolvedValueOnce(paidAnswer())
      await mount({ apply })
      await payReviewed({ cashE2: false })
      await flush()
      expect(toast.success).not.toHaveBeenCalled()
      expect(q('pagar-aviso').textContent).toContain('Algo cambió')
      expect(all('pagar-linea').map((li) => li.dataset.employee)).toEqual([
        'E1',
      ])
      expect(all('pagar-monto')[0].value).toBe('900')
      // The page keeps its button with the fresh preview.
      expect(q('prenomina-pagar').textContent).toMatch(
        /\$ ?900(\.00)? · 1 persona/,
      )
      await click('pagar-revisar')
      await click('pagar-confirmar')
      expect(apply.mock.calls[1][0].token).toBe('tok-2')
      expect(apply.mock.calls[1][0].request_id).not.toBe(
        apply.mock.calls[0][0].request_id,
      )
      expect(toast.success).toHaveBeenCalledTimes(1)
    })
    it('a lost answer is asked again with the same request id; the rows stay «Pagando» until the receipt', async () => {
      const lost = Object.assign(new Error('gateway'), { status: 504 })
      const answer = later()
      const apply = vi
        .fn()
        .mockRejectedValueOnce(lost)
        .mockReturnValueOnce(answer.promise)
      await mount({ apply })
      await payReviewed()
      await flush()
      expect(apply).toHaveBeenCalledTimes(2)
      expect(apply.mock.calls[1][0].request_id).toBe(
        apply.mock.calls[0][0].request_id,
      )
      expect(all('prenomina-pagando')).toHaveLength(2)
      expect(q('pagar-hoja')).toBeNull()
      answer.resolve(paidAnswer({ replay: true }))
      await flush()
      expect(q('prenomina-pagando')).toBeNull()
      expect(toast.success).toHaveBeenCalledTimes(1)
    })
    it('with no answer after the resends and one last ask the sheet comes back saying so, and the retry keeps the request id', async () => {
      const lost = Object.assign(new Error('gateway'), { status: 504 })
      const apply = vi
        .fn()
        .mockRejectedValueOnce(lost)
        .mockRejectedValueOnce(lost)
        .mockRejectedValueOnce(lost)
        .mockRejectedValueOnce(lost)
        .mockRejectedValueOnce(lost)
        .mockResolvedValueOnce(paidAnswer({ replay: true }))
      await mount({ apply })
      await payReviewed()
      await flush()
      expect(apply).toHaveBeenCalledTimes(5)
      expect(q('pagar-problema').textContent).toContain('no se duplica')
      expect(q('prenomina-pagando')).toBeNull()
      await click('pagar-confirmar')
      expect(apply).toHaveBeenCalledTimes(6)
      expect(
        new Set(apply.mock.calls.map(([args]) => args.request_id)).size,
      ).toBe(1)
      expect(toast.success).toHaveBeenCalledTimes(1)
    })
    it('with no answer after the resends, the last ask brings doco’s receipt of a payment it kept, and nothing comes back to pay', async () => {
      const lost = Object.assign(new Error('gateway'), { status: 504 })
      const apply = vi
        .fn()
        .mockRejectedValueOnce(lost)
        .mockRejectedValueOnce(lost)
        .mockRejectedValueOnce(lost)
        .mockRejectedValueOnce(lost)
        .mockResolvedValueOnce(paidAnswer({ replay: true }))
      let paidNow = false
      await mount({
        apply,
        pagar: () => (paidNow ? paidAnswer().preview : preview()),
      })
      await openSheet()
      all('pagar-linea')[1].querySelector('[data-origen="Caja"]').click()
      await flush()
      await click('pagar-revisar')
      paidNow = true
      q('pagar-confirmar').click()
      await flush()
      expect(apply).toHaveBeenCalledTimes(5)
      expect(
        new Set(apply.mock.calls.map(([args]) => args.request_id)).size,
      ).toBe(1)
      expect(q('pagar-hoja')).toBeNull()
      expect(q('prenomina-pagando')).toBeNull()
      expect(toast.error).not.toHaveBeenCalled()
      expect(toast.success).toHaveBeenCalledTimes(1)
      const [message, options] = toast.success.mock.calls[0]
      expect(message).toContain('Pagaste $1,600.00')
      const notice = document.createElement('div')
      createApp({ render: options.description }).mount(notice)
      expect(notice.textContent).toMatch(
        /Persona E2: \$ ?1,000(\.00)? por entregar/,
      )
      // The rows hold doco's answer: nothing left to pay.
      expect(q('prenomina-pagar')).toBeNull()
    })
    it('with no answer after the resends, a payment doco did not keep while someone else paid comes back on the fresh preview with doco’s notice', async () => {
      const lost = Object.assign(new Error('gateway'), { status: 504 })
      const fresh = preview({
        token: 'tok-3',
        lineas: [
          {
            employee: 'E2',
            monto: 1000,
            origen: 'Caja fuerte',
            concepto: 'Sueldo',
          },
        ],
      })
      const apply = vi
        .fn()
        .mockRejectedValueOnce(lost)
        .mockRejectedValueOnce(lost)
        .mockRejectedValueOnce(lost)
        .mockRejectedValueOnce(lost)
        .mockResolvedValueOnce({
          applied: false,
          stale: true,
          message: 'Algo cambió desde la revisión. Revisa los pagos otra vez.',
          preview: fresh,
        })
      let movedNow = false
      await mount({
        apply,
        pagar: () => (movedNow ? fresh : preview()),
      })
      await openSheet()
      await click('pagar-revisar')
      movedNow = true
      q('pagar-confirmar').click()
      await flush()
      expect(apply).toHaveBeenCalledTimes(5)
      expect(toast.success).not.toHaveBeenCalled()
      expect(q('pagar-aviso').textContent).toContain('Algo cambió')
      expect(all('pagar-linea').map((li) => li.dataset.employee)).toEqual([
        'E2',
      ])
      expect(q('prenomina-pagando')).toBeNull()
      expect(q('prenomina-pagar').textContent).toMatch(
        /\$ ?1,000(\.00)? · 1 persona/,
      )
    })
    it('a receipt the rows cannot take keeps them «Pagando» until the period is read again', async () => {
      const apply = vi.fn(async () => paidAnswer({ preview: undefined }))
      let reread = null
      await mount({
        apply,
        prenomina: () => (reread ? reread.promise : PAID),
      })
      let answerRows
      reread = { promise: new Promise((resolve) => (answerRows = resolve)) }
      await payReviewed()
      await flush()
      expect(apply).toHaveBeenCalledTimes(1)
      expect(all('prenomina-pagando')).toHaveLength(2)
      expect(all('prenomina-pagar-persona')).toHaveLength(0)
      answerRows({
        ...PAID,
        rows: [
          row('E1', { pagado: 2400, pagos: [], le_toca: 2400, le_falta: 0 }),
          row('E2', { pagado: 0, pagos: [], le_toca: 1000, le_falta: 1000 }),
        ],
      })
      await flush()
      expect(q('prenomina-pagando')).toBeNull()
      expect(
        persona('E1').querySelector('[data-testid="prenomina-pagado"]')
          .textContent,
      ).toMatch(/2,400/)
      expect(toast.success).toHaveBeenCalledTimes(1)
    })
    it('another week on screen while a payment saves shows its own rows, not «Pagando»', async () => {
      const answer = later()
      const apply = vi.fn(() => answer.promise)
      const NEXT = {
        ...PAID,
        period: {
          ...PAID.period,
          start: '2026-11-15',
          end: '2026-11-21',
          previous: '2026-11-08',
          next: '2026-11-22',
        },
      }
      await mount({
        apply,
        prenomina: (args) => (args?.start === '2026-11-15' ? NEXT : PAID),
        pagar: (args) =>
          args.period === '2026-11-15'
            ? preview({
                periodo: {
                  inicio: '2026-11-15',
                  fin: '2026-11-21',
                  label: 'Semana del 15 al 21 nov',
                },
              })
            : preview(),
      })
      await payReviewed()
      expect(all('prenomina-pagando')).toHaveLength(2)
      root.querySelector('[aria-label="Next period"]').click()
      await flush()
      expect(
        state.api.mock.calls.some(
          ([m, args]) =>
            m.endsWith('get_period') && args.start === '2026-11-15',
        ),
      ).toBe(true)
      expect(q('prenomina-pagando')).toBeNull()
      expect(q('prenomina-pagar').textContent).not.toMatch(/Pagando/)
      expect(q('prenomina-pagar').disabled).toBe(true)
      root.querySelector('[aria-label="Previous period"]').click()
      await flush()
      expect(all('prenomina-pagando')).toHaveLength(2)
      answer.resolve(paidAnswer())
      await flush()
      expect(q('prenomina-pagando')).toBeNull()
      expect(toast.success).toHaveBeenCalledTimes(1)
    })
    it('a refusal after the worker left Prenómina is a notice with the way back', async () => {
      const answer = later()
      const apply = vi.fn(() => answer.promise)
      await mount({ apply })
      await payReviewed()
      app.unmount()
      answer.reject(
        Object.assign(new Error('no'), {
          status: 417,
          messages: ['No se puede pagar de ahí.'],
        }),
      )
      await flush()
      const [text, options] = toast.error.mock.calls.at(-1)
      expect(text).toBeTruthy()
      expect(options.action.label).toBe('Revisar')
      root.remove()
      app = root = null
    })
  })
})

// Aguinaldo card and sheet on Prenómina. The card shows from 15 Nov to 20 Dec
// only when doco answers aguinaldo_preview: an offer for a Mexican company with
// the switch off (owner only), a summary when it is on. Outside the season
// nothing is asked; a site without doco.nomina, a refusal or a non-Mexican
// company renders Prenómina exactly as before.
describe('equipoAguinaldo', () => {
  beforeAll(() => useStubs('equipoAguinaldo'))

  const fmt = (value) => `$${value}`

  const day = (iso) => new Date(`${iso}T12:00:00`)

  const PRENOMINA = {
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
      {
        employee: 'E1',
        employee_name: 'Persona E1',
        designation: 'Técnico',
        days_present: 5,
        days_from_checkins: 0,
        hours: { worked: 40, tiers: [] },
        days_absent: 0,
        leave_days: 0,
        advances: [],
        faltantes: [],
      },
    ],
    totals: {
      people: 1,
      with_faltantes: 0,
      days_present: 5,
      leave_days: 0,
      hours_worked: 40,
      hours_overtime: 0,
      advances: [],
    },
    guard: null,
    bonuses: false,
  }

  const OFF_MX = {
    company: 'Empresa',
    year: 2026,
    on: false,
    mexico: true,
    configured: true,
    message: 'El cálculo del aguinaldo está apagado.',
  }

  const OFF_OTHER = { ...OFF_MX, mexico: false }

  function fila(employee, extra = {}) {
    return {
      employee,
      employee_name: `Persona ${employee}`,
      ingreso: '2026-07-01',
      baja: null,
      dias_trabajados: 184,
      dias: 7.5616,
      diario: 300,
      diario_fuente: 'pago',
      sugerido: false,
      diario_sugerido: null,
      importe: 2268.49,
      porque: ['7.56 días × $300.00 = $2,268.49'],
      faltantes: [],
      base: 'Fijo',
      ...extra,
    }
  }

  function on(
    pago = {
      available: false,
      message: 'Por ahora Muelle solo calcula el aguinaldo.',
    },
  ) {
    return {
      company: 'Empresa',
      year: 2026,
      on: true,
      mexico: true,
      configured: true,
      fecha_limite: '2026-12-20',
      dias_aguinaldo: 15,
      motor: 'doco',
      retenciones: false,
      warnings: [],
      filas: [
        fila('E1'),
        fila('E2', {
          dias_trabajados: 365,
          dias: 15,
          diario: null,
          importe: null,
          porque: ['Trabajó todo 2026: 15 días de aguinaldo'],
          faltantes: [
            { key: 'sin_sueldo', label: 'Escribe cuánto gana', detalle: null },
          ],
        }),
      ],
      totales: { personas: 2, con_monto: 1, faltan_datos: 1, importe: 2268.49 },
      pago,
    }
  }

  // The preview from doco's aguinaldo-pagar: paid, pending and due per row.
  function pagar(extra = {}) {
    const base = on({ available: true, message: null })
    base.filas[0] = {
      ...base.filas[0],
      a_pagar: 2268.49,
      pagado: 500,
      por_entregar: 500,
      falta: 1268.49,
      activo: true,
      omitido: null,
    }
    base.filas[1] = {
      ...base.filas[1],
      a_pagar: null,
      pagado: 0,
      por_entregar: 0,
      falta: null,
      activo: true,
      omitido: { key: 'faltan_datos', label: 'Completa sus datos.' },
    }
    base.totales = {
      ...base.totales,
      pagado: 500,
      por_entregar: 500,
      falta: 1268.49,
      por_dejar: 1,
      por_dejar_importe: 1268.49,
    }
    return { ...base, blockers: [], token: 'tok', ...extra }
  }

  const OWNER = { available: true, configured: true, can_edit: true }

  const MANAGER = { available: true, configured: true, can_edit: false }

  describe('season', () => {
    it('opens on 15 Nov and closes after 20 Dec', () => {
      expect(aguinaldoSeason(day('2026-11-14'))).toBe(false)
      expect(aguinaldoSeason(day('2026-11-15'))).toBe(true)
      expect(aguinaldoSeason(day('2026-12-01'))).toBe(true)
      expect(aguinaldoSeason(day('2026-12-20'))).toBe(true)
      expect(aguinaldoSeason(day('2026-12-21'))).toBe(false)
      expect(aguinaldoSeason(day('2027-06-15'))).toBe(false)
    })
  })

  describe('what the card shows', () => {
    it('shows nothing without a preview answer, or for a payload it does not know', () => {
      expect(aguinaldoCard(null)).toBeNull()
      expect(aguinaldoCard(PRENOMINA, { canEdit: true })).toBeNull()
      expect(aguinaldoCard({ on: true }, { canEdit: true })).toBeNull()
    })
    it('offers the switch only to the owner of a Mexican company', () => {
      expect(aguinaldoCard(OFF_MX, { canEdit: true })).toEqual({
        kind: 'offer',
      })
      expect(aguinaldoCard(OFF_MX, { canEdit: false })).toBeNull()
      expect(aguinaldoCard(OFF_OTHER, { canEdit: true })).toBeNull()
    })
    it('sums the year when the switch is on', () => {
      expect(aguinaldoCard(on(), { canEdit: false })).toEqual({
        kind: 'summary',
        year: 2026,
        personas: 2,
        conMonto: 1,
        faltanDatos: 1,
        importe: 2268.49,
        fechaLimite: '2026-12-20',
        falta: null,
        faltaPersonas: null,
        pagado: null,
        porEntregar: null,
      })
    })
    it('counts what is still due when doco sends paid and pending', () => {
      const card = aguinaldoCard(pagar(), { canEdit: false })
      expect(card).toMatchObject({
        falta: 1268.49,
        faltaPersonas: 1,
        pagado: 500,
        porEntregar: 500,
      })
    })
    it('names a faltante by the server label, else its key', () => {
      expect(
        aguinaldoFaltante({ key: 'sin_baja', label: 'Del servidor' }),
      ).toBe('Del servidor')
      expect(aguinaldoFaltante({ key: 'sin_baja' })).toBe(
        'Falta la fecha de baja',
      )
      expect(aguinaldoFaltante({ key: 'sin_ingreso' })).toBe(
        'Falta su fecha de ingreso',
      )
      expect(aguinaldoFaltante({ key: 'sin_sueldo' })).toBe(
        'Escribe cuánto gana',
      )
      expect(aguinaldoFaltante({ key: 'otro' })).toBe('Falta un dato')
    })
    it('lets only the owner apply, and only when doco can record the payment', () => {
      const ready = on({ available: true, message: null })
      expect(aguinaldoCanApply(ready, { canEdit: true })).toBe(true)
      expect(aguinaldoCanApply(ready, { canEdit: false })).toBe(false)
      expect(aguinaldoCanApply(on(), { canEdit: true })).toBe(false)
      expect(
        aguinaldoCanApply(
          { ...ready, totales: { ...ready.totales, con_monto: 0 } },
          { canEdit: true },
        ),
      ).toBe(false)
      expect(aguinaldoCanApply(OFF_MX, { canEdit: true })).toBe(false)
    })
    it('does not offer apply with a blocker or nobody left to leave at the register', () => {
      expect(aguinaldoCanApply(pagar(), { canEdit: true })).toBe(true)
      const blocked = pagar({
        blockers: [{ code: 'sin_caja', message: 'Activa «Caja».' }],
      })
      expect(aguinaldoCanApply(blocked, { canEdit: true })).toBe(false)
      expect(aguinaldoBlockers(blocked)).toEqual(['Activa «Caja».'])
      const done = pagar()
      done.totales.por_dejar = 0
      expect(aguinaldoCanApply(done, { canEdit: true })).toBe(false)
    })
    it('writes the receipt from doco or from the totals', () => {
      expect(aguinaldoReceipt({ message: 'Hecho.' }, on(), fmt)).toBe('Hecho.')
      expect(aguinaldoReceipt({}, on(), fmt)).toBe(
        'Quedó listo para pagar el aguinaldo de 1 persona por $2268.49.',
      )
      expect(aguinaldoReceipt({ personas: 3, importe: 900 }, on(), fmt)).toBe(
        'Quedó listo para pagar el aguinaldo de 3 personas por $900.',
      )
      expect(
        aguinaldoReceipt(
          { applied: true, filas: [{}, {}], total: 700 },
          on(),
          fmt,
        ),
      ).toBe('Quedó listo para pagar el aguinaldo de 2 personas por $700.')
    })
    it('writes no receipt for a stale answer', () => {
      const stale = { applied: false, stale: true, message: 'Algo cambió.' }
      expect(aguinaldoReceipt(stale, on(), fmt)).toBeNull()
    })
  })

  let app, root

  const flush = async () => {
    for (let i = 0; i < 15; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount({ today, preview, ajustes = OWNER, apply } = {}) {
    vi.setSystemTime(day(today))
    state.api.mockImplementation(async (method, args) => {
      if (method.endsWith('ajustes_get')) return ajustes
      if (method === AGUINALDO_PREVIEW) {
        if (preview instanceof Error) throw preview
        return typeof preview === 'function' ? preview() : preview
      }
      if (method === AGUINALDO_APPLY) return apply?.(args)
      return PRENOMINA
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

  // The sheet is an async component: its first open waits on the chunk import.
  async function openSheet() {
    q('aguinaldo-tarjeta').click()
    await vi.waitFor(() => expect(q('aguinaldo-hoja')).not.toBeNull(), {
      timeout: 5000,
    })
    await flush()
  }

  const calls = (method) =>
    state.api.mock.calls.filter(([name]) => name === method)

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    state.api.mockReset()
    toast.success.mockReset()
    toast.error.mockReset()
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = root = null
    vi.useRealTimers()
  })

  describe('Prenómina without the aguinaldo (dark)', () => {
    it('outside the season asks nothing and shows no card', async () => {
      await mount({ today: '2026-11-14', preview: on() })
      expect(calls(AGUINALDO_PREVIEW)).toHaveLength(0)
      expect(q('aguinaldo-oferta')).toBeNull()
      expect(q('aguinaldo-tarjeta')).toBeNull()
      expect(all('prenomina-fila')).toHaveLength(1)
      expect(root.textContent).not.toContain('guinaldo')
    })
    it('in season shows nothing for a site without doco.nomina or a refusal', async () => {
      await mount({ today: '2026-11-20', preview: new Error('not found') })
      expect(calls(AGUINALDO_PREVIEW)).toHaveLength(1)
      expect(q('aguinaldo-oferta')).toBeNull()
      expect(q('aguinaldo-tarjeta')).toBeNull()
      expect(root.textContent).not.toContain('guinaldo')
    })
    it('in season shows nothing for a company outside Mexico', async () => {
      await mount({ today: '2026-11-20', preview: OFF_OTHER })
      expect(root.textContent).not.toContain('guinaldo')
    })
  })

  describe('Prenómina, aguinaldo switch off (Mexico)', () => {
    it('offers the owner one tap to the pay setup', async () => {
      await mount({ today: '2026-12-01', preview: OFF_MX })
      const card = q('aguinaldo-oferta')
      expect(card.textContent).toContain(
        '¿Quieres que Muelle calcule el aguinaldo?',
      )
      expect(card.getAttribute('href')).toMatch(/\/equipo\/como-pago/)
    })
    it('shows no offer to an encargado, who cannot turn it on', async () => {
      await mount({ today: '2026-12-01', preview: OFF_MX, ajustes: MANAGER })
      expect(q('aguinaldo-oferta')).toBeNull()
    })
  })

  describe('Prenómina, aguinaldo on', () => {
    it('sums the year on the card and lists each person in the sheet', async () => {
      await mount({ today: '2026-11-20', preview: on() })
      expect(q('aguinaldo-tarjeta').textContent).toContain('Aguinaldo 2026')
      expect(q('aguinaldo-tarjeta-resumen').textContent).toMatch(
        /2,?268.*para 1 persona; vence el/,
      )
      expect(q('aguinaldo-tarjeta-faltan').textContent).toBe(
        'A 1 persona le falta un dato',
      )
      await openSheet()
      const filas = all('aguinaldo-fila')
      expect(filas.map((li) => li.dataset.employee)).toEqual(['E1', 'E2'])
      expect(filas[0].textContent).toMatch(/184 días trabajados/)
      expect(filas[0].textContent).toMatch(/7\.56 días de aguinaldo/)
      expect(filas[0].textContent).toMatch(/300.* diario/)
      expect(filas[0].textContent).toMatch(/× \$300\.00/)
      expect(
        filas[1].querySelector('[data-testid="aguinaldo-importe"]').textContent,
      ).toBe('—')
      expect(all('aguinaldo-faltante')[0].textContent).toMatch(
        /Escribe cuánto gana/,
      )
      expect(q('aguinaldo-totales').textContent).toMatch(/1 \/ 2/)
    })
    it('without a payment index in doco shows the preview only', async () => {
      await mount({ today: '2026-11-20', preview: on() })
      await openSheet()
      expect(q('aguinaldo-aplicar')).toBeNull()
      expect(q('aguinaldo-solo-calculo').textContent).toMatch(
        /solo calcula el aguinaldo/,
      )
      expect(calls(AGUINALDO_APPLY)).toHaveLength(0)
    })
    it('an encargado sees the sheet but cannot leave it ready to pay', async () => {
      await mount({
        today: '2026-11-20',
        preview: on({ available: true, message: null }),
        ajustes: MANAGER,
      })
      await openSheet()
      expect(all('aguinaldo-fila')).toHaveLength(2)
      expect(q('aguinaldo-aplicar')).toBeNull()
    })
    it('«Dejar listo para pagar» closes at the tap; the card says what it is leaving until the receipt and the read after it, a notice', async () => {
      let answer
      const apply = vi.fn(() => new Promise((resolve) => (answer = resolve)))
      const ready = { ...on({ available: true, message: null }), token: 'tok' }
      let reread = null
      await mount({
        today: '2026-11-20',
        preview: () => (reread ? reread.promise : ready),
        apply,
      })
      await openSheet()
      const before = calls(AGUINALDO_PREVIEW).length
      q('aguinaldo-aplicar').click()
      await flush()
      expect(q('aguinaldo-hoja')).toBeNull()
      expect(apply).toHaveBeenCalledTimes(1)
      expect(apply.mock.calls[0][0]).toMatchObject({
        company: 'Empresa',
        year: 2026,
        token: 'tok',
      })
      expect(apply.mock.calls[0][0].request_id).toBeTruthy()
      // No amount to leave from doco: the card names none (never the gross).
      expect(q('aguinaldo-tarjeta-resumen').textContent).toBe(
        'Dejando listo para pagar…',
      )
      expect(toast.success).not.toHaveBeenCalled()
      let leave
      reread = { promise: new Promise((resolve) => (leave = resolve)) }
      answer({ personas: 1, importe: 2268.49 })
      await flush()
      expect(toast.success.mock.calls[0][0]).toMatch(
        /Quedó listo para pagar el aguinaldo de 1 persona por/,
      )
      // The old debt never shows again while the card reads what is left.
      expect(calls(AGUINALDO_PREVIEW).length).toBeGreaterThan(before)
      expect(q('aguinaldo-tarjeta-resumen').textContent).toBe(
        'Dejando listo para pagar…',
      )
      leave(ready)
      await flush()
      expect(q('aguinaldo-tarjeta-resumen').textContent).not.toMatch(/Dejando/)
    })
    it('the card names doco’s amount to leave at the register, not the gross', async () => {
      let answer
      const apply = vi.fn(() => new Promise((resolve) => (answer = resolve)))
      await mount({ today: '2026-11-20', preview: pagar(), apply })
      await openSheet()
      q('aguinaldo-aplicar').click()
      await flush()
      expect(q('aguinaldo-tarjeta-resumen').textContent).toMatch(
        /Dejando \$ ?1,268(\.49)? listo para pagar…/,
      )
      answer({ personas: 1, importe: 1268.49 })
      await flush()
    })
    it('a refusal while the worker opened the sheet again shows in it', async () => {
      const no = Object.assign(new Error('no'), {
        status: 417,
        messages: ['Activa «Caja».'],
      })
      let refuse
      const apply = vi.fn(
        () => new Promise((resolve, reject) => (refuse = () => reject(no))),
      )
      await mount({ today: '2026-11-20', preview: pagar(), apply })
      await openSheet()
      q('aguinaldo-aplicar').click()
      await flush()
      expect(q('aguinaldo-hoja')).toBeNull()
      q('aguinaldo-tarjeta').click()
      await flush()
      expect(q('aguinaldo-problema')).toBeNull()
      refuse()
      await flush()
      expect(q('aguinaldo-problema').textContent).toContain('Activa «Caja».')
    })
    it('a refusal brings the aguinaldo sheet back with the reason; the retry keeps the request id', async () => {
      const no = Object.assign(new Error('no'), {
        status: 417,
        messages: ['Activa «Caja».'],
      })
      const apply = vi
        .fn()
        .mockRejectedValueOnce(no)
        .mockResolvedValueOnce({ personas: 1, importe: 2268.49 })
      await mount({ today: '2026-11-20', preview: pagar(), apply })
      await openSheet()
      q('aguinaldo-aplicar').click()
      await flush()
      expect(q('aguinaldo-hoja')).not.toBeNull()
      expect(q('aguinaldo-problema').textContent).toBeTruthy()
      expect(q('aguinaldo-tarjeta-resumen').textContent).not.toMatch(/Dejando/)
      q('aguinaldo-aplicar').click()
      await flush()
      expect(apply).toHaveBeenCalledTimes(2)
      expect(apply.mock.calls[1][0].request_id).toBe(
        apply.mock.calls[0][0].request_id,
      )
      expect(toast.success).toHaveBeenCalledTimes(1)
    })
    it('shows what is still due on the card and per person in the sheet', async () => {
      await mount({ today: '2026-11-20', preview: pagar() })
      expect(q('aguinaldo-tarjeta-resumen').textContent).toMatch(
        /Te falta pagar .*1,?268 a 1 persona; vence el/,
      )
      await openSheet()
      const line = all('aguinaldo-pagos')
      expect(line).toHaveLength(1)
      expect(line[0].textContent).toMatch(
        /Le toca .*2,?268 · Ya se le dio .*500 · Por entregar .*500 · Le falta .*1,?268/,
      )
      expect(q('aguinaldo-falta').textContent).toMatch(/1,?268/)
    })
    it("shows doco's blocker and no apply button", async () => {
      await mount({
        today: '2026-11-20',
        preview: pagar({
          blockers: [{ code: 'sin_caja', message: 'Activa «Caja».' }],
        }),
      })
      await openSheet()
      expect(q('aguinaldo-aplicar')).toBeNull()
      expect(q('aguinaldo-bloqueo').textContent).toMatch(/Activa «Caja»/)
    })
    it('a stale answer is a notice, loads the fresh preview and keeps the button', async () => {
      const fresh = pagar({ token: 'tok2' })
      const apply = vi.fn(() => ({
        applied: false,
        stale: true,
        message: 'Algo cambió desde la revisión.',
        preview: fresh,
      }))
      await mount({ today: '2026-11-20', preview: pagar(), apply })
      await openSheet()
      const before = calls(AGUINALDO_PREVIEW).length
      q('aguinaldo-aplicar').click()
      await flush()
      expect(q('aguinaldo-recibo')).toBeNull()
      expect(q('aguinaldo-aviso').textContent).toBe(
        'Algo cambió desde la revisión.',
      )
      expect(q('aguinaldo-aplicar')).not.toBeNull()
      expect(calls(AGUINALDO_PREVIEW)).toHaveLength(before)
      q('aguinaldo-aplicar').click()
      await flush()
      expect(apply).toHaveBeenCalledTimes(2)
      expect(apply.mock.calls[1][0].token).toBe('tok2')
      expect(apply.mock.calls[1][0].request_id).not.toBe(
        apply.mock.calls[0][0].request_id,
      )
    })
  })
})

// Prenómina «Ya se le dio» and «Le toca / Le falta». doco adds `pagado` and
// `pagos` only for a company with a pay setup, and `le_toca` / `le_falta` only
// when that setup calculates. A payload without them renders the page exactly as
// before: the same subtitle, the same columns, no payments list.
describe('equipoPrenominaPagado', () => {
  beforeAll(() => useStubs('equipoPrenominaPagado'))

  const fmt = (value) => `$${value}`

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
      ...extra,
    }
  }

  const TOTALS = {
    people: 2,
    with_faltantes: 0,
    days_present: 10,
    leave_days: 0,
    hours_worked: 80,
    hours_overtime: 0,
    advances: [],
  }

  function payload(rows, totals = {}) {
    return {
      period: {
        kind: 'week',
        start: '2026-11-09',
        end: '2026-11-15',
        previous: '2026-11-02',
        next: '2026-11-16',
      },
      periods: [{ value: 'week', label: 'Semana' }],
      stamping: { enabled: true, message: null },
      hr: true,
      hr_reason: null,
      rows,
      totals: { ...TOTALS, ...totals },
      guard: null,
      bonuses: false,
    }
  }

  const pago = (name, fecha, monto, concepto = 'Sueldo', origen = 'Caja') => ({
    name,
    fecha,
    periodo_fin: '2026-11-15',
    concepto,
    origen,
    monto,
    documento_tipo: 'POS Cash Movement',
    documento: `MOV-${name}`,
  })

  const DARK = payload([row('E1'), row('E2')])

  const SOLO = payload(
    [
      row('E1', {
        pagado: 800,
        pagos: [
          pago('P1', '2026-11-11', 500, 'A cuenta'),
          pago('P3', '2026-11-13', 300, 'Sueldo', 'Lo pongo yo'),
        ],
      }),
      row('E2', { pagado: 0, pagos: [] }),
    ],
    { pagado: 800 },
  )

  const CALCULA = payload(
    [
      row('E1', {
        pagado: 800,
        pagos: [pago('P1', '2026-11-11', 800, 'A cuenta')],
        le_toca: 2400,
        le_falta: 1600,
        le_toca_lineas: [
          { clave: 'base', monto: 1800, porque: '6 días × $300' },
        ],
      }),
      row('E2', {
        pagado: 1000,
        pagos: [pago('P2', '2026-11-10', 1000)],
        le_toca: 900,
        le_falta: -100,
      }),
    ],
    { pagado: 1800 },
  )

  const PRESTAMO = payload(
    [
      row('E1', {
        pagado: 500,
        pagos: [
          pago('P1', '2026-11-11', 500, 'A cuenta'),
          pago('P4', '2026-11-12', 2000, 'Préstamo'),
          pago('P5', '2026-11-13', 200, 'Descuento de préstamo'),
        ],
      }),
    ],
    { pagado: 500 },
  )

  describe('what the payload carries', () => {
    it('keeps a loan and its discount out of «Ya se le dio»', () => {
      expect(paidPagos(PRESTAMO.rows[0]).map((p) => p.name)).toEqual(['P1'])
      expect(paidPagos({})).toEqual([])
      expect(payTotals(PRESTAMO).pagos).toBe(1)
      expect(periodPayments(PRESTAMO.rows).map((p) => p.name)).toEqual([
        'P1',
        'P4',
        'P5',
      ])
    })
    it('shows «Ya se le dio» only when doco sends pagado', () => {
      expect(paidShown(null)).toBe(false)
      expect(paidShown(DARK)).toBe(false)
      expect(paidShown(SOLO)).toBe(true)
      expect(paidShown(payload([], { pagado: 0 }))).toBe(true)
    })
    it('shows «Le toca» only when a row carries an amount', () => {
      expect(owedShown(SOLO)).toBe(false)
      expect(owedShown(CALCULA)).toBe(true)
      expect(owedShown(payload([row('E1', { le_toca: null })]))).toBe(false)
    })
  })

  describe('money words', () => {
    it('reads «Le falta» as an amount, «Nada» or what was given beyond', () => {
      expect(faltaText(1600, fmt)).toEqual({ text: '$1600', tone: 'due' })
      expect(faltaText(0, fmt)).toEqual({ text: 'Nada', tone: 'done' })
      expect(faltaText(-100, fmt)).toEqual({
        text: 'Se le dio $100 de más',
        tone: 'over',
      })
      expect(faltaText(undefined, fmt)).toEqual({ text: '—', tone: null })
    })
    it('names the owner’s own money in their words and keeps unknown origins', () => {
      expect(origenLabel('Lo pongo yo')).toBe('Lo pusiste tú')
      expect(origenLabel('Caja fuerte')).toBe('Caja fuerte')
      expect(origenLabel('Vales')).toBe('Vales')
    })
    it('writes a payment as day, amount and origin', () => {
      expect(payDay('2026-11-11')).toMatch(/11/)
      expect(payDay('')).toBe('')
      expect(pagoLine(pago('P1', '2026-11-11', 500), fmt)).toMatch(
        /11.* · \$500 · Caja$/,
      )
    })
    it('titles the list by the period the server answered', () => {
      expect(paymentsTitle('week')).toBe('Pagos de la semana')
      expect(paymentsTitle('fortnight')).toBe('Pagos de la quincena')
      expect(paymentsTitle('month')).toBe('Pagos del mes')
    })
    it('lists every payment oldest first with the person', () => {
      expect(
        periodPayments(CALCULA.rows).map((p) => [p.name, p.employee]),
      ).toEqual([
        ['P2', 'E2'],
        ['P1', 'E1'],
      ])
    })
    it('totals «Le falta» without letting an overpayment cancel what others are owed', () => {
      expect(payTotals(CALCULA)).toEqual({
        pagado: 1800,
        pagos: 2,
        le_toca: 3300,
        le_falta: 1600,
      })
      expect(payTotals(SOLO).le_toca).toBeNull()
      expect(
        payTotals(payload(CALCULA.rows, { le_toca: 1, le_falta: 2 })),
      ).toMatchObject({ le_toca: 1, le_falta: 2 })
    })
  })

  let app, root

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount(answer, { phone = false } = {}) {
    state.phone.value = phone
    state.api.mockImplementation(async (method) =>
      method.endsWith('ajustes_get') ? null : answer,
    )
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

  const q = (id) => root.querySelector(`[data-testid="${id}"]`)

  const all = (id) => [...root.querySelectorAll(`[data-testid="${id}"]`)]

  beforeEach(() => {
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    state.api.mockReset()
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = root = null
  })

  describe('Prenómina without a pay setup (dark)', () => {
    for (const phone of [false, true]) {
      it(`renders the read-only table as before (${phone ? 'phone' : 'desktop'})`, async () => {
        await mount(DARK, { phone })
        expect(root.textContent).toContain('Nothing here changes payroll.')
        expect(q('prenomina-tabla')).not.toBeNull()
        expect(all('prenomina-fila')).toHaveLength(2)
        const heads = [...root.querySelectorAll('thead th')].map((th) =>
          th.textContent.trim(),
        )
        expect(heads).toEqual([
          'Person',
          'Days present',
          'Hours worked',
          'Absent days',
          'Vacation days',
          'Open advances',
          'Missing to pay',
        ])
        expect(root.querySelector('table').className).toContain('min-w-[50rem]')
        expect(root.querySelector('.max-w-5xl')).not.toBeNull()
        expect(root.querySelector('.max-w-7xl')).toBeNull()
        for (const id of [
          'prenomina-subtitulo',
          'prenomina-totales',
          'prenomina-personas',
          'prenomina-pagos',
          'prenomina-col-pagado',
          'prenomina-col-le-toca',
        ])
          expect(q(id)).toBeNull()
        expect(root.textContent).not.toContain('Ya se le dio')
      })
    }
  })

  describe('Prenómina, «Solo anoto»', () => {
    for (const phone of [false, true]) {
      it(`lists a loan only under the period's payments, with its concept (${phone ? 'phone' : 'desktop'})`, async () => {
        await mount(PRESTAMO, { phone })
        const paid = q('prenomina-pagado')
        const cell = phone ? paid.parentElement : paid
        expect(cell.textContent).toMatch(/A cuenta: /)
        expect(cell.textContent).not.toMatch(/Préstamo/)
        expect(q('prenomina-total-pagado').textContent).toMatch(/1 pago/)
        const items = all('prenomina-pago')
        expect(items).toHaveLength(3)
        expect(items[1].textContent).toMatch(/Préstamo, Caja/)
      })
    }

    it('adds «Ya se le dio» and the week’s payments, and drops the read-only line', async () => {
      await mount(SOLO)
      expect(root.textContent).not.toContain('Nothing here changes payroll.')
      expect(q('prenomina-subtitulo')).not.toBeNull()
      expect(q('prenomina-col-pagado').textContent.trim()).toBe('Ya se le dio')
      expect(q('prenomina-col-le-toca')).toBeNull()
      expect(q('prenomina-col-le-falta')).toBeNull()
      expect(
        [...root.querySelectorAll('thead th')].map((th) =>
          th.textContent.trim(),
        ),
      ).toContain('Por revisar')
      const paid = all('prenomina-pagado')
      expect(paid).toHaveLength(2)
      expect(paid[0].textContent).toMatch(/800/)
      expect(paid[0].textContent).toMatch(/Lo pusiste tú/)
      expect(q('prenomina-total-pagado').textContent).toMatch(/800/)
      expect(q('prenomina-total-pagado').textContent).toMatch(/2 pagos/)
      expect(q('prenomina-pagos').querySelector('h2').textContent.trim()).toBe(
        'Pagos de la semana',
      )
      const items = all('prenomina-pago')
      expect(items.map((li) => li.dataset.employee)).toEqual(['E1', 'E1'])
      expect(items[0].textContent).toMatch(/Persona E1/)
      expect(items[0].textContent).toMatch(/A cuenta, Caja/)
      expect(items[0].textContent).toMatch(/500/)
    })
    it('says where the list starts when nothing is paid yet', async () => {
      await mount(payload([row('E1', { pagado: 0, pagos: [] })], { pagado: 0 }))
      expect(q('prenomina-pagos-vacio').textContent).toMatch(
        /Lo que pagaste antes no se cuenta/,
      )
      expect(all('prenomina-pago')).toHaveLength(0)
    })
  })

  describe('Prenómina, «Muelle me dice cuánto le toca»', () => {
    it('adds «Le toca» and «Le falta» per person and in the totals', async () => {
      await mount(CALCULA)
      expect(q('prenomina-col-le-toca')).not.toBeNull()
      expect(q('prenomina-col-le-falta')).not.toBeNull()
      const toca = all('prenomina-le-toca')
      expect(toca[0].textContent).toMatch(/2,?400/)
      expect(toca[0].textContent).toMatch(/6 días × \$300/)
      const falta = all('prenomina-le-falta')
      expect(falta[0].textContent).toMatch(/1,?600/)
      expect(falta[1].textContent).toMatch(/Se le dio .*100 de más/)
      expect(q('prenomina-total-le-falta').textContent).toMatch(/1,?600/)
      expect(q('prenomina-total-le-toca').textContent).toMatch(/3,?300/)
    })
    it('on a phone each person is a row with the money first, no table', async () => {
      await mount(CALCULA, { phone: true })
      expect(q('prenomina-tabla')).toBeNull()
      const people = all('prenomina-persona')
      expect(people.map((li) => li.dataset.employee)).toEqual(['E1', 'E2'])
      expect(
        people[0].querySelector('[data-testid="prenomina-le-falta"]')
          .textContent,
      ).toMatch(/1,?600/)
      expect(people[0].textContent).toMatch(/A cuenta:/)
      expect(people[0].textContent).toMatch(/5 días, 40 h/)
      expect(all('prenomina-pago')).toHaveLength(2)
    })
  })
})

// «¿Cuánto gana?» from Prenómina and from the aguinaldo sheet. Where the pay
// setup has Muelle calculate or the aguinaldo on, a row whose person has no pay
// (or a fixed one without an amount) offers «¿Cuánto gana?» in place of its
// «sin_sueldo» faltante: a sheet on Prenómina, and inside the aguinaldo sheet
// the form takes the sheet's place (never a second sheet). Saving posts
// set_sueldo, and the period and the aguinaldo preview are read again, so the
// row leaves «sin_sueldo» and shows its amount. A reader the pay level keeps
// out gets the rows without pay, and no row offers it.
describe('equipoSueldoPrenomina', () => {
  beforeAll(() => useStubs('equipoSueldoPrenomina'))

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
    state2.phone.value = phone
    state2.api.mockImplementation(async (method, args) => {
      if (method.endsWith('ajustes_get'))
        return (
          (args?.company && state2.ajustesDe?.[args.company]) || state2.ajustes
        )
      if (method === 'frappe.client.get_list') return state2.rows
      if (method === AGUINALDO_PREVIEW)
        return state2.previews.length > 1
          ? state2.previews.shift()
          : state2.previews[0]
      if (method === PAGAR_PREVIEW) return { on: false }
      if (method === SET_SUELDO) {
        if (state2.answer instanceof Error) throw state2.answer
        return state2.answer
      }
      if (method === PRENOMINA) return state2.period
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
    state2.api.mock.calls.filter(([name]) => name === method)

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
    state2.api.mockReset()
    state2.ajustes = ajustes()
    state2.ajustesDe = null
    state2.rows = [FIJO_E1, pay('E2')]
    state2.period = period()
    state2.previews = [null]
    state2.answer = null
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
      expect(
        rowOf('E1').querySelector('[data-testid="prenomina-sueldo"]'),
      ).toBe(null)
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
      expect(
        e2.querySelector('[data-testid="prenomina-sueldo"]'),
      ).not.toBeNull()
      expect(e2.textContent).not.toContain('Escribe cuánto gana')
    })

    it('offers it to a person without any pay even when no faltante says so', async () => {
      state2.period = period({ faltantes: [] })
      await mount()
      expect(
        rowOf('E2').querySelector('[data-testid="prenomina-sueldo"]'),
      ).not.toBeNull()
    })

    it('shows nothing new where the setup neither calculates nor has the aguinaldo on', async () => {
      state2.ajustes = ajustes({ calcular: 0, aguinaldo: 0 })
      await mount()
      expect(all('prenomina-sueldo')).toHaveLength(0)
      expect(rowOf('E2').textContent).toContain('Escribe cuánto gana')
      // Everyone is of the page's company: no other setup is asked.
      expect(calls('doco.nomina.api.ajustes_get')).toHaveLength(1)
    })

    it('follows the setup of each person’s company', async () => {
      // The page's company does not calculate; the other one has the aguinaldo on.
      state2.ajustes = ajustes({ calcular: 0, aguinaldo: 0 })
      state2.ajustesDe = {
        Otra: {
          ...ajustes({ calcular: 0, aguinaldo: 1, frecuencia: 'Quincenal' }),
          company: 'Otra',
        },
      }
      state2.rows = [
        { ...pay('E1'), company: 'Empresa' },
        { ...pay('E2'), company: 'Otra' },
      ]
      state2.period = period()
      await mount()
      expect(
        calls('doco.nomina.api.ajustes_get').map(([, args]) => args?.company),
      ).toEqual([undefined, 'Otra'])
      expect(
        rowOf('E1').querySelector('[data-testid="prenomina-sueldo"]'),
      ).toBe(null)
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
      state2.period = period({ faltantes: [estructura, SIN_SUELDO] })
      await mount()
      const e2 = rowOf('E2')
      expect(
        e2.querySelector('[data-testid="prenomina-sueldo"]'),
      ).not.toBeNull()
      expect(e2.textContent).toContain('No salary assigned')
      expect(e2.textContent).not.toContain('Escribe cuánto gana')
    })

    it('offers nothing to a reader the pay level keeps out', async () => {
      state2.rows = [{ name: 'E1' }, { name: 'E2' }]
      await mount()
      expect(all('prenomina-sueldo')).toHaveLength(0)
      expect(rowOf('E2').textContent).toContain('Escribe cuánto gana')
    })

    it('saves from the sheet and reads the period again', async () => {
      state2.answer = {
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
      state2.rows = [FIJO_E1, { ...FIJO_E1, name: 'E2' }]
      state2.period = period({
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
      state2.ajustes = { available: true, configured: true, can_edit: true }
      state2.previews = [aguinaldo(missing)]
      await mount()
      await openAguinaldo()
      expect(q('aguinaldo-sueldo')).toBeNull()
      expect(filaOf('E2').textContent).toContain('Escribe cuánto gana')
    })

    it('takes the sheet’s place, saves, and the row leaves «sin_sueldo» with an amount', async () => {
      state2.ajustes = ajustes({ calcular: 0, aguinaldo: 1 })
      state2.previews = [aguinaldo(missing)]
      state2.answer = {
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
      state2.previews = [aguinaldo({ diario: 300, importe: 4500 })]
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
      state2.ajustes = ajustes({ aguinaldo: 1 })
      state2.previews = [aguinaldo({ ...missing, activo: false })]
      await mount()
      await openAguinaldo()
      expect(q('aguinaldo-sueldo')).toBeNull()
      expect(filaOf('E2').textContent).toContain('Escribe cuánto gana')
    })

    it('Cancel goes back to the list without saving', async () => {
      state2.ajustes = ajustes({ aguinaldo: 1 })
      state2.previews = [aguinaldo(missing)]
      await mount()
      await openAguinaldo()
      await tap('aguinaldo-sueldo')
      await tap('sueldo-cancelar')
      expect(q('aguinaldo-hoja')).not.toBeNull()
      expect(calls(SET_SUELDO)).toHaveLength(0)
    })
  })
})

// Equipo › Bonos › Reglas: the editor renders each kind of option a measure
// describes (a switch, an amount, a list of words) and hides the ones that hang
// from a switch that is off; what it saves is the options as typed.
describe('equipoBonosReglas', () => {
  beforeAll(() => useStubs('equipoBonosReglas'))

  const REPAIRS = {
    key: 'reparaciones',
    label: 'Reparaciones',
    one: 'reparación',
    many: 'reparaciones',
    options: [
      {
        key: 'count_warranty',
        label: 'Contar garantías',
        type: 'check',
        default: 0,
      },
      {
        key: 'only_paid',
        label: 'Solo reparaciones pagadas',
        type: 'check',
        default: 0,
      },
      {
        key: 'min_paid',
        label: 'Pago mínimo',
        type: 'money',
        default: 0,
        depends_on: 'only_paid',
      },
      {
        key: 'skip_quick',
        label: 'Excluir trabajos rápidos',
        type: 'check',
        default: 0,
      },
      {
        key: 'quick_words',
        label: 'Trabajos rápidos',
        type: 'words',
        default: ['Revisión', 'Diagnóstico'],
        depends_on: 'skip_quick',
        empty: 'Ninguno: cuentan todas',
        suggestions: ['Revisión', 'Formateo'],
      },
    ],
  }
  const RULES = {
    rules: [],
    sources: [REPAIRS],
    people: [],
    companies: ['Empresa'],
    can_edit: true,
  }

  let app, root

  const flush = async () => {
    for (let i = 0; i < 15; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount() {
    state3.api.mockImplementation(async (method) =>
      method.endsWith('list_rules') ? RULES : { name: 'B-1' },
    )
    const page = { render: () => h('p', 'page') }
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/equipo/bonos/reglas', component: EquipoBonosReglas },
        { path: '/equipo/bonos', name: 'EquipoBonos', component: page },
      ],
    })
    router.push('/equipo/bonos/reglas?nuevo=1')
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

  const option = (key) => root.querySelector(`[data-option="${key}"]`)
  const words = () =>
    [...root.querySelectorAll('[data-option="quick_words"] [data-word]')].map(
      (el) => el.dataset.word,
    )

  async function tick(key) {
    option(key).click()
    await flush()
  }

  beforeEach(() => {
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    state3.api.mockReset()
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = root = null
  })

  it('shows the amount and the list only while their switch is on', async () => {
    await mount()
    expect(option('only_paid')).not.toBeNull()
    expect(option('min_paid')).toBeNull()
    expect(option('quick_words')).toBeNull()
    await tick('only_paid')
    expect(option('min_paid').type).toBe('number')
    await tick('skip_quick')
    expect(words()).toEqual(['Revisión', 'Diagnóstico'])
    expect(
      [...root.querySelectorAll('datalist option')].map((o) => o.value),
    ).toEqual(['Revisión', 'Formateo'])
  })

  it('adds and removes words, and saves the options as typed', async () => {
    await mount()
    await tick('only_paid')
    const minimum = option('min_paid')
    minimum.value = '250'
    minimum.dispatchEvent(new Event('input'))
    await tick('skip_quick')
    root
      .querySelector('[data-word="Diagnóstico"] button')
      .dispatchEvent(new Event('click'))
    await flush()
    const add = root.querySelector('[data-add="quick_words"]')
    add.value = 'Virus, revisión'
    add.dispatchEvent(new Event('input'))
    add.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    await flush()
    expect(words()).toEqual(['Revisión', 'Virus'])
    // A name typed and not added yet goes in with the save.
    add.value = 'Formateo'
    add.dispatchEvent(new Event('input'))
    root
      .querySelector('[data-testid="bono-form"]')
      .dispatchEvent(new Event('submit'))
    await flush()
    const saved = state3.api.mock.calls.find(([m]) => m.endsWith('save_rule'))
    expect(saved[1].rule.options).toMatchObject({
      only_paid: 1,
      min_paid: 250,
      skip_quick: 1,
      quick_words: ['Revisión', 'Virus', 'Formateo'],
    })
  })

  it('shows the empty list in its own words', async () => {
    await mount()
    await tick('skip_quick')
    root
      .querySelectorAll('[data-option="quick_words"] [data-word] button')
      .forEach((b) => b.dispatchEvent(new Event('click')))
    await flush()
    expect(words()).toEqual([])
    expect(
      root.querySelector('[data-option="quick_words"] [data-empty]')
        .textContent,
    ).toContain('Ninguno: cuentan todas')
  })
})
