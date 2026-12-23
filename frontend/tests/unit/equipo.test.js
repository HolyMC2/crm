// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  hostedModules,
  isNeutralModule,
  moduleKeyFor,
} from '../../src/composables/muelleShell.js'
import {
  advancesText,
  balanceLine,
  daysText,
  decisions,
  hoursText,
  lftLabel,
  liftAction,
  nextRequest,
  normalizeSegment,
  overtimeLines,
  periodFromQuery,
  periodQuery,
  periodRange,
  personRoute,
  PRENOMINA,
  readyEmployees,
  segmentsFor,
  todayLabel,
  vacationCompanies,
  weekLabel,
} from '../../src/composables/useEquipo.js'
import { recoveryModule } from '../../src/utils/shellRoutes.js'
import {
  ABOVE,
  AMOUNT,
  blankRule,
  BONOS,
  bonosPeriodFromQuery,
  bonosPeriodQuery,
  COUNT,
  example,
  FIXED,
  missingText,
  OPTION_KINDS,
  optionDefaults,
  optionShown,
  optionsSummary,
  payeesLabel,
  pays,
  PER_PIECE,
  PERCENT,
  progressText,
  progressWidth,
  ruleSummary,
  TEAM,
  withWord,
  wordsFrom,
} from '../../src/composables/useBonos.js'
import {
  extraLabel,
  levelClass,
  shiftDay,
  verdictLabel,
  verdictTone,
} from '@/components/equipo/carga'
import {
  countLine,
  kindsLine,
  noteArgs,
  rowLine,
} from '@/components/equipo/errores'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  AJUSTES_APPLY,
  AJUSTES_GET,
  AJUSTES_PREVIEW,
  answersKey,
  CALCULA,
  levelOf,
  missingAnswers,
  origenesOn,
  origenOptions,
  payloadOf,
  pickLevel,
  prenominaDoor,
  setOrigenes,
  SOLO,
  TODO,
  visibleQuestions,
  withAnswer,
} from '../../src/composables/useComoPago.js'

describe('equipo', () => {
  describe('Equipo boot', () => {
    it('is its own module and boots without the sales runtime', () => {
      expect(isNeutralModule('equipo')).toBe(true)
      expect(hostedModules.find((m) => m.key === 'equipo')?.to).toBe('/equipo')
      expect(moduleKeyFor({ path: '/equipo/persona/HR-EMP-1', meta: {} })).toBe(
        'equipo',
      )
    })
    it('a refused person link recovers into Equipo, not Ventas', () => {
      expect(recoveryModule('/equipo/persona/HR-EMP-00001')).toBe('equipo')
      expect(recoveryModule('/equipo?segment=por-revisar')).toBe('equipo')
    })
  })

  describe('queues', () => {
    it('without HRMS only the whole team remains', () => {
      expect(segmentsFor(true).map((s) => s.value)).toEqual([
        'hoy',
        'por-revisar',
        'sin-horario',
        'todos',
      ])
      expect(segmentsFor(false).map((s) => s.value)).toEqual(['todos'])
      expect(normalizeSegment('por-revisar', false)).toBe('todos')
      expect(normalizeSegment('por-revisar', true)).toBe('por-revisar')
      expect(normalizeSegment('x', true)).toBe('hoy')
    })
    it('labels the native board, schedule and law states', () => {
      expect(todayLabel('retardo')).toBe('Late')
      expect(todayLabel('otro')).toBe('otro')
      expect(weekLabel('sin_confirmar')).toBe('No schedule')
      expect(lftLabel('manual')).toBe('Assigned by hand')
      expect(personRoute('HR-EMP-1', { request: 'LA-1' })).toEqual({
        name: 'EquipoPersona',
        params: { employee: 'HR-EMP-1' },
        query: { request: 'LA-1' },
      })
    })
  })

  describe('review chain', () => {
    const queue = [
      { name: 'LA-1', employee: 'E1' },
      { name: 'LA-2', employee: 'E2' },
      { name: 'LA-3', employee: 'E3' },
    ]
    it('after a decision focuses the request that followed it', () => {
      expect(nextRequest(queue, 'LA-2')?.name).toBe('LA-3')
      expect(nextRequest(queue, 'LA-3')?.name).toBe('LA-2')
      // The decided one already left the queue: start from the top.
      expect(nextRequest(queue.slice(1), 'LA-1')?.name).toBe('LA-2')
      expect(nextRequest([{ name: 'LA-1' }], 'LA-1')).toBeNull()
      expect(nextRequest(null, 'LA-1')).toBeNull()
    })
    it('only offers the decisions the server allows', () => {
      expect(decisions({ actions: ['approve', 'reject', 'reassign'] })).toEqual(
        ['approve', 'reject'],
      )
      expect(decisions({ actions: ['withdraw'] })).toEqual([])
      expect(decisions(null)).toEqual([])
    })
    it('says the balance and when it ends', () => {
      expect(
        balanceLine({ balance: { days: 14, to_date: '2027-03-14' } }),
      ).toMatch(/^14 days left · until /)
      expect(balanceLine({ balance: null })).toBe('')
    })
    it('assigns statutory days only to rows the server marked ready', () => {
      expect(
        readyEmployees([
          { employee: 'E1', status: 'ready' },
          { employee: 'E2', status: 'manual' },
          { employee: 'E3', status: 'first_year' },
        ]),
      ).toEqual(['E1'])
    })
  })
})

describe('equipoBonos', () => {
  const repairs = {
    key: 'reparaciones',
    one: 'repair',
    many: 'repairs',
    options: [{ key: 'count_warranty', type: 'check', default: 0 }],
  }

  const usd = (v) => `$${Number(v).toLocaleString('en-US')}`

  const marco = { ...blankRule([repairs]), bono_name: 'Weekly' }

  describe('a new bonus', () => {
    it('starts as Marco’s rule: 20 in the week at $20 each, orders from $250', () => {
      expect(marco).toMatchObject({
        source: 'reparaciones',
        period: 'Semana',
        goal_in: COUNT,
        goal: 20,
        pays: PER_PIECE,
        amount: 20,
        min_amount: 250,
        options: { count_warranty: 0 },
        people: [],
      })
      expect(BONOS).toBe('doco.erp_experience.bonos')
    })
  })

  describe('what a rule pays (the form’s example; the server decides)', () => {
    it('per repair: all of them at the goal, or only the ones past it', () => {
      expect([19, 20, 22].map((n) => pays(marco, n, 300))).toEqual([
        0, 400, 440,
      ])
      const above = { ...marco, pays_from: ABOVE }
      expect([20, 22].map((n) => pays(above, n, 300))).toEqual([0, 40])
    })
    it('a percentage of what passes a money goal', () => {
      const rule = {
        ...marco,
        goal_in: AMOUNT,
        goal: 10000,
        pays: PERCENT,
        percent: 5,
        pays_from: ABOVE,
      }
      expect(pays(rule, 40, 300)).toBe(100)
      expect(
        pays({ ...rule, pays_from: 'Todas al llegar a la meta' }, 40, 300),
      ).toBe(600)
    })
    it('a fixed amount for the team at its goal', () => {
      const rule = {
        ...marco,
        scope: TEAM,
        goal: 100,
        pays: FIXED,
        amount: 200,
      }
      expect([99, 100, 150].map((n) => pays(rule, n, 300))).toEqual([
        0, 200, 200,
      ])
    })
    it('says it with two examples in the measure’s words', () => {
      expect(example(marco, repairs, usd)).toBe(
        'If a person does 20 repairs, it pays $400; with 25 repairs, $500.',
      )
      const team = {
        ...marco,
        scope: TEAM,
        goal: 100,
        pays: FIXED,
        amount: 200,
      }
      expect(example(team, repairs, usd)).toBe(
        'If the team does 100 repairs, it pays $200; with 105 repairs, $200.',
      )
      const percent = {
        ...marco,
        goal: 0,
        pays: PERCENT,
        percent: 10,
        min_amount: 0,
      }
      expect(example(percent, repairs, usd)).toBe(
        'If a person does 1 repair of $300, it pays $30; with 6 repairs of $300, $180.',
      )
    })
  })

  describe('the rules list', () => {
    it('reads each rule in one line', () => {
      expect(ruleSummary(marco, repairs, usd)).toBe(
        'Goal 20 repairs, $20 per repair, each person their own, each one from $250',
      )
      const tier = { ...marco, pays_from: ABOVE, stacks: 0, min_amount: 0 }
      expect(ruleSummary(tier, repairs, usd)).toBe(
        'Goal 20 repairs, $20 per repair past the goal, each person their own, the best one is paid',
      )
      const manager = {
        ...marco,
        scope: TEAM,
        goal: 0,
        amount: 5,
        min_amount: 0,
        period: 'Mes',
      }
      expect(ruleSummary(manager, repairs, usd)).toBe(
        'No goal, $5 per repair, whole team',
      )
    })
    it('names who it pays', () => {
      const people = [{ employee: 'HR-EMP-1', name: 'Andrés' }]
      expect(payeesLabel({ ...marco, people: ['HR-EMP-1'] }, people)).toBe(
        'Andrés',
      )
      expect(payeesLabel(marco, people)).toBe('Whoever did the work')
      expect(payeesLabel({ ...marco, scope: TEAM }, people)).toBe(
        'Everybody active in Equipo',
      )
    })
  })

  describe('what a measure’s options say (paid, minimum, quick jobs, financed)', () => {
    const paidRepairs = {
      ...repairs,
      options: [
        { key: 'count_warranty', type: OPTION_KINDS.CHECK, default: 0 },
        { key: 'only_paid', label: 'Only paid', type: 'check', default: 0 },
        {
          key: 'min_paid',
          label: 'Minimum paid',
          type: OPTION_KINDS.MONEY,
          default: 0,
          depends_on: 'only_paid',
        },
        {
          key: 'skip_quick',
          label: 'No quick jobs',
          type: 'check',
          default: 0,
        },
        {
          key: 'quick_words',
          label: 'Quick jobs',
          type: OPTION_KINDS.WORDS,
          default: ['Revisión', 'Diagnóstico'],
          depends_on: 'skip_quick',
        },
      ],
    }

    it('reads a list of words from text or a list, once each', () => {
      expect(wordsFrom('Payjoy, payjoy\n  Otra  financiera ;')).toEqual([
        'Payjoy',
        'Otra financiera',
      ])
      expect(wordsFrom(['Revisión', 'revision', '', null])).toEqual([
        'Revisión',
      ])
      expect(withWord(['Revisión'], 'Virus')).toEqual(['Revisión', 'Virus'])
      expect(withWord(['Revisión', 'Virus'], 'REVISION', false)).toEqual([
        'Virus',
      ])
    })
    it('starts each rule with its own copy of the defaults', () => {
      const a = optionDefaults(paidRepairs)
      const b = optionDefaults(paidRepairs)
      a.quick_words.push('Virus')
      expect(b.quick_words).toEqual(['Revisión', 'Diagnóstico'])
      expect(a).toMatchObject({ only_paid: 0, min_paid: 0, skip_quick: 0 })
    })
    it('shows an option that hangs from a switch only while it is on', () => {
      const minimum = paidRepairs.options[2]
      expect(optionShown(minimum, { only_paid: 0 })).toBe(false)
      expect(optionShown(minimum, { only_paid: 1 })).toBe(true)
      expect(optionShown(paidRepairs.options[1], {})).toBe(true)
    })
    it('says in the rules list what a rule leaves out', () => {
      const rule = {
        options: {
          ...optionDefaults(paidRepairs),
          only_paid: 1,
          min_paid: 250,
          skip_quick: 1,
        },
      }
      expect(optionsSummary(rule, paidRepairs, usd)).toBe(
        'Only paid · Minimum paid $250 · No quick jobs',
      )
      rule.options.quick_words = ['Exprés']
      expect(optionsSummary(rule, paidRepairs, usd)).toBe(
        'Only paid · Minimum paid $250 · No quick jobs · Quick jobs: Exprés',
      )
      // An emptied list says that nothing is left out, in the measure's words.
      rule.options.quick_words = []
      expect(optionsSummary(rule, paidRepairs, usd)).toBe(
        'Only paid · Minimum paid $250 · No quick jobs · Quick jobs: —',
      )
      const withEmpty = {
        ...paidRepairs,
        options: paidRepairs.options.map((o) =>
          o.key === 'quick_words' ? { ...o, empty: 'None: all count' } : o,
        ),
      }
      expect(optionsSummary(rule, withEmpty, usd)).toBe(
        'Only paid · Minimum paid $250 · No quick jobs · Quick jobs: None: all count',
      )
      // A minimum left behind with its switch off says nothing.
      expect(
        optionsSummary(
          { options: { only_paid: 0, min_paid: 250 } },
          paidRepairs,
          usd,
        ),
      ).toBe('')
    })
  })

  describe('a person’s progress', () => {
    const bono = {
      goal_in: COUNT,
      goal: 20,
      value: 18,
      missing: 2,
      reached: false,
      one: 'repair',
      many: 'repairs',
    }
    it('counts toward the goal and says what is missing', () => {
      expect(progressText(bono, usd)).toBe('18 of 20 repairs')
      expect(missingText(bono, usd)).toBe('2 repairs to go')
      expect(progressWidth(bono)).toBe('90%')
      expect(missingText({ ...bono, reached: true }, usd)).toBe('')
    })
    it('in money, and without a goal', () => {
      const money = {
        ...bono,
        goal_in: AMOUNT,
        goal: 10000,
        value: 9000,
        missing: 1000,
      }
      expect(progressText(money, usd)).toBe('$9,000 of $10,000')
      expect(missingText(money, usd)).toBe('$1,000 to go')
      expect(progressText({ ...bono, goal: 0, value: 7 }, usd)).toBe(
        '7 repairs',
      )
      expect(progressWidth({ ...bono, goal: 0 })).toBe('100%')
    })
  })

  describe('the period in the address', () => {
    it('opens on the week and keeps a month across a reload', () => {
      expect(bonosPeriodFromQuery({})).toEqual({ period: 'week', start: null })
      expect(
        bonosPeriodFromQuery({ periodo: 'mes', desde: '2026-11-01' }),
      ).toEqual({
        period: 'month',
        start: '2026-11-01',
      })
      expect(bonosPeriodQuery('week', '2026-11-02')).toEqual({
        desde: '2026-11-02',
      })
      expect(bonosPeriodQuery('month', null)).toEqual({ periodo: 'mes' })
    })
  })
})

describe('equipoCarga', () => {
  describe('Equipo › Carga', () => {
    it('names each judgment and colours only what needs a look (StatusChip tones)', () => {
      expect(verdictLabel('sin_aporte')).toBe('Nothing done')
      expect(verdictTone('sin_aporte')).toBe('danger')
      expect(verdictTone('bajo')).toBe('warning')
      expect(verdictTone('aporta')).toBe('neutral')
      expect(verdictLabel('compensa')).toBe('Makes up for it')
      expect(verdictTone('compensa')).toBe('info')
      expect(verdictLabel('whatever')).toBe('No data yet')
    })

    it('shows a strong area on the secondary container', () => {
      expect(levelClass('alto')).toContain('secondary-container')
      expect(levelClass('nada')).toContain('amber')
    })

    it('counts extra tasks', () => {
      expect(extraLabel(1)).toBe('1 extra task')
      expect(extraLabel(3)).toBe('3 extra tasks')
    })

    it('moves a day without drifting across time zones', () => {
      expect(shiftDay('2026-11-30', 1)).toBe('2026-12-01')
      expect(shiftDay('2026-11-26', -7)).toBe('2026-11-19')
    })
  })
})

// Equipo › persona «Errores»: how the page words a person's mistakes and what
// «Anotar error» sends.
describe('equipoErrores', () => {
  describe('the mistakes section', () => {
    it('counts the month and the window, or says there are none', () => {
      expect(countLine({ mes: 2, en_dias: 5, dias: 90 })).toBe(
        '2 this month · 5 in 90 days',
      )
      expect(countLine({ mes: 0, en_dias: 0, dias: 90 })).toBe(
        'No mistakes in 90 days',
      )
      expect(kindsLine({ por_tipo: [{ tipo: 'Recepción', n: 3 }] })).toBe(
        'Recepción 3',
      )
    })
    it('a row says when, what kind, the document and who noticed', () => {
      expect(
        rowLine({
          fecha: '2026-11-27 18:53',
          tipo: 'Recepción',
          documento: { doctype: 'Repair Order', name: 'RO-00751' },
          detectado_por: 'Dueño',
        }),
      ).toBe('2026-11-27 · Recepción · RO-00751 · noticed by Dueño')
    })
    it('a note sends what happened and only the optional parts given', () => {
      expect(
        noteArgs('ana@x', { que_paso: ' Cobró sin ticket ', tipo: 'Cobro' }),
      ).toEqual({ user: 'ana@x', que_paso: 'Cobró sin ticket', tipo: 'Cobro' })
      expect(
        noteArgs('ana@x', {
          que_paso: 'x',
          tipo: 'Recepción',
          documento: 'RO-1',
          costo: '150',
        }),
      ).toMatchObject({ documento: 'RO-1', costo: 150 })
    })
  })
})

describe('equipoLimit', () => {
  describe('a decider limited to their own employee record', () => {
    it('a refusal that offers the lift carries its label and the record to lift', () => {
      expect(
        liftAction({
          ok: false,
          code: 'own_record_only',
          employee: 'HR-EMP-9',
          actions: [{ id: 'lift_own_limit', label: 'Ver a todo el equipo' }],
        }),
      ).toEqual({ label: 'Ver a todo el equipo', employee: 'HR-EMP-9' })
    })
    it('without lift rights, or on any other refusal, there is nothing to lift', () => {
      expect(
        liftAction({
          code: 'own_record_only',
          employee: 'HR-EMP-9',
          actions: [],
        }),
      ).toBeNull()
      expect(
        liftAction({ code: 'stale', actions: [{ id: 'refresh', label: 'x' }] }),
      ).toBeNull()
      expect(liftAction(null)).toBeNull()
    })
  })
})

describe('equipoPrenomina', () => {
  describe('pre-nómina period in the address', () => {
    it('opens on the week, and a fortnight survives a reload', () => {
      expect(periodFromQuery({})).toEqual({ period: 'week', start: null })
      expect(
        periodFromQuery({ periodo: 'quincena', desde: '2026-10-16' }),
      ).toEqual({ period: 'fortnight', start: '2026-10-16' })
    })
    it('ignores an unknown period or a malformed day', () => {
      expect(periodFromQuery({ periodo: 'siglo', desde: 'ayer' })).toEqual({
        period: 'week',
        start: null,
      })
    })
    it('keeps a month, for a shop that pays by the month', () => {
      const query = periodQuery('month', '2026-10-01')
      expect(query).toEqual({ periodo: 'mes', desde: '2026-10-01' })
      expect(periodFromQuery(query)).toEqual({
        period: 'month',
        start: '2026-10-01',
      })
    })
    it('holds two free dates, and reads them only the right way round', () => {
      const query = periodQuery('range', '2026-10-05', '2026-10-20')
      expect(query).toEqual({ desde: '2026-10-05', hasta: '2026-10-20' })
      expect(periodFromQuery(query)).toEqual({
        period: 'range',
        start: '2026-10-05',
        end: '2026-10-20',
      })
      expect(
        periodFromQuery({ desde: '2026-10-20', hasta: '2026-10-05' }),
      ).toEqual({ period: 'week', start: '2026-10-20' })
    })
    it('writes the period back with Spanish keys and drops the default week', () => {
      expect(periodQuery('week', '2026-10-19')).toEqual({ desde: '2026-10-19' })
      expect(periodQuery('fortnight', '2026-10-16')).toEqual({
        periodo: 'quincena',
        desde: '2026-10-16',
      })
    })
  })

  describe('pre-nómina cells', () => {
    it('names the service it reads', () => {
      expect(PRENOMINA).toBe('doco.erp_experience.prenomina.get_period')
    })
    it('shows a dash for what the reader cannot see, not a zero', () => {
      expect(daysText(null)).toBe('—')
      expect(daysText(0)).toBe('0')
      expect(daysText(4.5)).toBe('4.5')
      expect(advancesText(null)).toBe('—')
    })
    it('lists open advances per currency with their count', () => {
      const format = (value, currency) => `${currency} ${value}`
      expect(advancesText([], format)).toBe('0')
      expect(
        advancesText(
          [
            { currency: 'MXN', count: 2, pending: 750 },
            { currency: 'USD', count: 1, pending: 20 },
          ],
          format,
        ),
      ).toBe('MXN 750 (2) · USD 20 (1)')
    })
    it('shows worked hours and only the overtime tiers that have hours', () => {
      expect(hoursText(null)).toBe('—')
      expect(hoursText({ worked: 47.5 })).toBe('47.5 h')
      expect(
        overtimeLines({
          tiers: [
            { label: 'Dobles', multiplier: 2, hours: 9 },
            { label: 'Triples', multiplier: 3, hours: 0 },
          ],
        }),
      ).toEqual(['Dobles ×2: 9 h'])
      expect(overtimeLines(null)).toEqual([])
    })
    it('spells the period as a date range', () => {
      expect(periodRange({ start: '2026-10-19', end: '2026-10-25' })).toMatch(
        /19.*25/,
      )
      expect(periodRange(null)).toBe('')
    })
  })
})

describe('equipoShellS6', () => {
  describe('Vacaciones de ley opens on a company where the law applies', () => {
    const companies = [
      { company: '_Test Company', mexico: false },
      { company: 'Best Test', mexico: false },
      { company: 'Grupo Doco', mexico: true },
    ]

    it('drops ERPNext test companies and opens on the first Mexican one', () => {
      const { list, pick } = vacationCompanies(companies, '')
      expect(list.map((c) => c.company)).toEqual(['Best Test', 'Grupo Doco'])
      expect(pick).toBe('Grupo Doco')
    })

    it('keeps the company the worker already picked', () => {
      expect(vacationCompanies(companies, 'Best Test').pick).toBe('Best Test')
    })

    it('falls back to the first company when none is Mexican', () => {
      expect(vacationCompanies([{ company: 'Acme' }], '').pick).toBe('Acme')
      expect(vacationCompanies([], '').pick).toBe('')
    })
  })
})

// «¿Cómo pagas a tu equipo?» (pages/EquipoComoPago.vue) paints what
// composables/useComoPago.js decides: which question shows for which answer,
// what each level card switches, what «Guardar» still waits for, and whether
// Prenómina shows the door at all. The page is not mounted here
// (@vue/test-utils is not a dependency); the taps are walked through the same
// functions the page's buttons call.
describe('equipoComoPago', () => {
  const here = dirname(fileURLToPath(import.meta.url))

  const src = (path) => readFileSync(resolve(here, '../../src', path), 'utf8')

  // What ajustes_get answers for a company with no row yet (doco defaults).
  const DEFAULTS = {
    calcular: 0,
    frecuencia: null,
    dia_pago: null,
    origen_caja: 1,
    origen_caja_fuerte: 0,
    origen_dueno: 0,
    origen_transferencia: 0,
    quien_entrega: 'Los dos',
    cajero_ve_montos: 0,
    base_default: null,
    dias_fuente: 'Lo escribo yo',
    dias_mes: 30,
    paga_descanso: 0,
    horas_extra: 0,
    descontar_faltas: 0,
    arrastrar_saldo: 1,
    prestamos: 0,
    cuota_default: 0,
    aguinaldo: 0,
    aguinaldo_dias: 15,
    prima_vacacional: 0,
    prima_pct: 25,
    ptu: 0,
    finiquito: 0,
    retenciones: 0,
    recibos: 0,
    cfdi_nomina: 0,
    recibo_trabajador: 0,
    mis_pagos: 0,
  }

  const SHOW_MX = {
    caja: true,
    caja_fuerte: true,
    quien_entrega: true,
    mx: true,
    retenciones: true,
    recibos: true,
    cfdi_nomina: true,
    prestamos: true,
  }

  const SHOW_PLAIN = {
    caja: false,
    caja_fuerte: false,
    quien_entrega: false,
    mx: false,
    retenciones: false,
    recibos: false,
    cfdi_nomina: false,
    prestamos: false,
  }

  const LEY = [
    'aguinaldo',
    'prima_vacacional',
    'ptu',
    'finiquito',
    'retenciones',
    'recibos',
    'cfdi_nomina',
  ]

  describe('the doco endpoints', () => {
    it('names the three nomina services', () => {
      expect(AJUSTES_GET).toBe('doco.nomina.api.ajustes_get')
      expect(AJUSTES_PREVIEW).toBe('doco.nomina.api.ajustes_preview')
      expect(AJUSTES_APPLY).toBe('doco.nomina.api.ajustes_apply')
    })
  })

  describe('Prenómina stays as it is unless doco offers the setup (dark)', () => {
    it('shows nothing without an answer, on a refusal, or without the setup', () => {
      expect(prenominaDoor(null)).toBeNull()
      expect(prenominaDoor(undefined)).toBeNull()
      expect(prenominaDoor({})).toBeNull()
      expect(
        prenominaDoor({ available: false, can_edit: true, configured: false }),
      ).toBeNull()
    })
    it('shows nothing to an encargado, who reads but cannot save', () => {
      expect(
        prenominaDoor({ available: true, can_edit: false, configured: false }),
      ).toBeNull()
    })
    it('shows the first-run card before the first save, a quiet link after', () => {
      expect(
        prenominaDoor({ available: true, can_edit: true, configured: false }),
      ).toBe('card')
      expect(
        prenominaDoor({ available: true, can_edit: true, configured: true }),
      ).toBe('link')
    })
    it('keeps every Prenómina element the dark path had, the door behind its v-if', () => {
      const page = src('pages/EquipoPrenomina.vue')
      expect(page).toMatch(/v-if="door === 'card'"/)
      expect(page).toMatch(/v-else-if="door === 'link'"/)
      // The door's read failing leaves it null; the period read is untouched.
      expect(page).toMatch(/\.catch\(\(\) => \(ajustes\.value = null\)\)/)
      expect(page).toMatch(
        /watch\(wanted, load, \{ immediate: true, deep: true \}\)/,
      )
    })
  })

  describe('level cards only set switches', () => {
    it('reads no level before the first save, so the owner picks one', () => {
      expect(levelOf(DEFAULTS, false)).toBeNull()
      expect(levelOf(DEFAULTS, true)).toBe(SOLO)
      expect(levelOf({ ...DEFAULTS, calcular: 1 }, true)).toBe(CALCULA)
      expect(levelOf({ ...DEFAULTS, calcular: 1, aguinaldo: 1 }, true)).toBe(
        TODO,
      )
    })
    it('«Solo anoto» turns calculating and every legal piece off', () => {
      const before = {
        ...DEFAULTS,
        calcular: 1,
        horas_extra: 1,
        aguinaldo: 1,
        recibos: 1,
      }
      const after = pickLevel(before, SOLO, SHOW_MX)
      expect(after.calcular).toBe(0)
      expect(after.horas_extra).toBe(0)
      for (const field of LEY) expect(after[field]).toBe(0)
      expect(levelOf(after)).toBe(SOLO)
    })
    it('«Muelle me dice» calculates with no legal piece on', () => {
      const after = pickLevel(DEFAULTS, CALCULA, SHOW_MX)
      expect(after.calcular).toBe(1)
      for (const field of LEY) expect(after[field]).toBe(0)
      expect(levelOf(after)).toBe(CALCULA)
    })
    it('«Lleva todo» ticks each legal piece only where this site allows it', () => {
      const mx = pickLevel(DEFAULTS, TODO, SHOW_MX)
      for (const field of LEY) expect(mx[field]).toBe(1)
      const noFiscal = pickLevel(DEFAULTS, TODO, {
        ...SHOW_MX,
        retenciones: false,
        cfdi_nomina: false,
      })
      expect(noFiscal.retenciones).toBe(0)
      expect(noFiscal.cfdi_nomina).toBe(0)
      expect(noFiscal.aguinaldo).toBe(1)
      // A shop outside Mexico: no Mexican piece, recibos only with HRMS.
      const abroad = pickLevel(DEFAULTS, TODO, { ...SHOW_PLAIN, recibos: true })
      for (const field of LEY.filter((f) => f !== 'recibos'))
        expect(abroad[field]).toBe(0)
      expect(abroad.recibos).toBe(1)
      expect(abroad.calcular).toBe(1)
    })
    it('never touches the answers that are not switches', () => {
      const answered = {
        ...DEFAULTS,
        frecuencia: 'Semanal',
        dia_pago: 'Sábado',
        origen_dueno: 1,
      }
      const after = pickLevel(answered, TODO, SHOW_MX)
      expect(after.frecuencia).toBe('Semanal')
      expect(after.dia_pago).toBe('Sábado')
      expect(origenesOn(after)).toEqual(['origen_caja', 'origen_dueno'])
    })
  })

  describe('questions show per answer', () => {
    it('asks the weekday only for a weekly pay', () => {
      expect(visibleQuestions({ frecuencia: 'Semanal' }).dia_pago).toBe(true)
      expect(visibleQuestions({ frecuencia: 'Quincenal' }).dia_pago).toBe(false)
      expect(visibleQuestions({ frecuencia: 'Mensual' }).dia_pago).toBe(false)
      expect(visibleQuestions({}).dia_pago).toBe(false)
    })
    it('hides the calculation questions while the shop only notes', () => {
      const solo = visibleQuestions(
        { ...DEFAULTS, frecuencia: 'Quincenal' },
        SHOW_MX,
      )
      expect(solo.calcula).toBe(false)
      expect(solo.dias_mes).toBe(false)
      expect(solo.prestamos).toBe(false)
      expect(solo.prima_vacacional).toBe(false)
      const calcula = visibleQuestions(
        { ...DEFAULTS, calcular: 1, frecuencia: 'Quincenal' },
        SHOW_MX,
      )
      expect(calcula.calcula).toBe(true)
      expect(calcula.dias_mes).toBe(true)
      expect(calcula.prestamos).toBe(true)
      expect(calcula.prima_vacacional).toBe(true)
      expect(
        visibleQuestions(
          { ...DEFAULTS, calcular: 1, frecuencia: 'Semanal' },
          SHOW_MX,
        ).dias_mes,
      ).toBe(false)
    })
    it('asks who hands the money over only where there is a register', () => {
      expect(visibleQuestions(DEFAULTS, SHOW_PLAIN).quien_entrega).toBe(false)
      expect(visibleQuestions(DEFAULTS, SHOW_PLAIN).cajero_ve_montos).toBe(
        false,
      )
      expect(visibleQuestions(DEFAULTS, SHOW_MX).cajero_ve_montos).toBe(true)
      expect(
        visibleQuestions(
          { ...DEFAULTS, quien_entrega: 'Yo desde Muelle' },
          SHOW_MX,
        ).cajero_ve_montos,
      ).toBe(false)
    })
    it('offers the Mexican pieces only to a Mexican company', () => {
      const plain = visibleQuestions({ ...DEFAULTS, calcular: 1 }, SHOW_PLAIN)
      for (const field of LEY) expect(plain[field]).toBe(false)
      expect(plain.ley).toBe(false)
      const mx = visibleQuestions({ ...DEFAULTS, calcular: 1 }, SHOW_MX)
      for (const field of [
        'aguinaldo',
        'prima_vacacional',
        'ptu',
        'finiquito',
        'retenciones',
        'recibos',
      ])
        expect(mx[field]).toBe(true)
    })
    it('asks the days and the percentage only when their piece is on', () => {
      expect(visibleQuestions(DEFAULTS, SHOW_MX).aguinaldo_dias).toBe(false)
      expect(
        visibleQuestions({ ...DEFAULTS, aguinaldo: 1 }, SHOW_MX).aguinaldo_dias,
      ).toBe(true)
      expect(
        visibleQuestions(
          { ...DEFAULTS, calcular: 1, prima_vacacional: 1 },
          SHOW_MX,
        ).prima_pct,
      ).toBe(true)
    })
    it('offers stamping only after the payroll receipts', () => {
      expect(visibleQuestions(DEFAULTS, SHOW_MX).cfdi_nomina).toBe(false)
      expect(
        visibleQuestions({ ...DEFAULTS, recibos: 1 }, SHOW_MX).cfdi_nomina,
      ).toBe(true)
    })
    it('offers the loan installment only with loans on', () => {
      const calc = { ...DEFAULTS, calcular: 1 }
      expect(visibleQuestions(calc, SHOW_MX).cuota_default).toBe(false)
      expect(
        visibleQuestions({ ...calc, prestamos: 1 }, SHOW_MX).cuota_default,
      ).toBe(true)
      expect(
        visibleQuestions({ ...calc, prestamos: 1 }, SHOW_PLAIN).cuota_default,
      ).toBe(false)
    })
    it('offers to create the owner account only for «Lo pongo yo» without one', () => {
      expect(visibleQuestions({ origen_dueno: 1 }).crear_aportacion).toBe(true)
      expect(
        visibleQuestions({ origen_dueno: 1, cuenta_aportacion_dueno: 'X' })
          .crear_aportacion,
      ).toBe(false)
      expect(visibleQuestions({ origen_dueno: 0 }).crear_aportacion).toBe(false)
    })
    it('lists only the money sources the site has', () => {
      const options = {
        origenes: [
          { value: 'Caja', field: 'origen_caja', label: 'Caja' },
          {
            value: 'Caja fuerte',
            field: 'origen_caja_fuerte',
            label: 'Caja fuerte',
          },
          { value: 'Lo pongo yo', field: 'origen_dueno', label: 'Lo pongo yo' },
          {
            value: 'Transferencia',
            field: 'origen_transferencia',
            label: 'Transferencia',
          },
        ],
      }
      const none = { ...DEFAULTS, origen_caja: 0 }
      expect(
        origenOptions(options, none, SHOW_PLAIN).map((o) => o.field),
      ).toEqual(['origen_dueno', 'origen_transferencia'])
      expect(origenOptions(options, none, SHOW_MX)).toHaveLength(4)
    })
  })

  describe('what «Guardar» waits for', () => {
    it('names the first unanswered question', () => {
      expect(missingAnswers(DEFAULTS, null)[0].key).toBe('nivel')
      expect(missingAnswers(DEFAULTS, SOLO)[0].key).toBe('frecuencia')
      expect(
        missingAnswers({ ...DEFAULTS, frecuencia: 'Semanal' }, SOLO)[0].key,
      ).toBe('dia_pago')
      expect(
        missingAnswers({ ...DEFAULTS, frecuencia: 'Quincenal' }, SOLO),
      ).toEqual([])
      expect(
        missingAnswers(
          setOrigenes({ ...DEFAULTS, frecuencia: 'Mensual' }, []),
          SOLO,
        )[0].key,
      ).toBe('origen')
    })
    it('sends «Crear Aportaciones del dueño» only when ticked and still needed', () => {
      expect(payloadOf({ origen_dueno: 1 }, true).crear_aportacion_dueno).toBe(
        1,
      )
      expect(payloadOf({ origen_dueno: 1 }, false).crear_aportacion_dueno).toBe(
        0,
      )
      expect(payloadOf({ origen_dueno: 0 }, true).crear_aportacion_dueno).toBe(
        0,
      )
    })
    it('previews again only when an answer changed', () => {
      const a = { ...DEFAULTS, frecuencia: 'Semanal' }
      expect(answersKey(a)).toBe(answersKey({ ...a }))
      expect(answersKey(a)).not.toBe(answersKey({ ...a, dia_pago: 'Sábado' }))
    })
  })

  // Tap counts (WAVE2 §1.4): every tap is one call the page's controls make.
  function walk(show, steps) {
    let values = { ...DEFAULTS, origen_caja: show.caja ? 1 : 0 }
    let level = null
    let taps = 1 // open the setup from Prenómina's card
    for (const [kind, value] of steps) {
      taps += 1
      if (kind === 'nivel') {
        level = value
        values = pickLevel(values, value, show)
      } else if (kind === 'origen') {
        values = setOrigenes(values, [...origenesOn(values), value])
      } else values = { ...values, [kind]: value }
    }
    taps += 1 // «Guardar»
    return { taps, values, level, missing: missingAnswers(values, level) }
  }

  describe('tap counts', () => {
    it('«Solo anoto» saves in 5 taps for a weekly shop with a register', () => {
      const done = walk(SHOW_MX, [
        ['nivel', SOLO],
        ['frecuencia', 'Semanal'],
        ['dia_pago', 'Sábado'],
      ])
      expect(done.missing).toEqual([])
      expect(done.taps).toBe(5)
      expect(done.values.calcular).toBe(0)
    })
    it('«Muelle lleva todo» saves in 6 taps, the legal pieces ticked for review', () => {
      const done = walk(SHOW_MX, [
        ['nivel', TODO],
        ['frecuencia', 'Semanal'],
        ['dia_pago', 'Sábado'],
        ['base_default', 'Fijo'],
      ])
      expect(done.missing).toEqual([])
      expect(done.taps).toBe(6)
      expect(done.taps).toBeLessThanOrEqual(8)
      for (const field of LEY) expect(done.values[field]).toBe(1)
    })
    it('a shop with no register picks where the money comes from: one tap more', () => {
      const solo = walk(SHOW_PLAIN, [
        ['nivel', SOLO],
        ['frecuencia', 'Semanal'],
        ['dia_pago', 'Sábado'],
      ])
      expect(solo.missing.map((m) => m.key)).toEqual(['origen'])
      const fixed = walk(SHOW_PLAIN, [
        ['nivel', SOLO],
        ['frecuencia', 'Semanal'],
        ['dia_pago', 'Sábado'],
        ['origen', 'origen_dueno'],
      ])
      expect(fixed.missing).toEqual([])
      expect(fixed.taps).toBe(6)
    })
  })

  describe('the page', () => {
    it('is routed under Equipo at /equipo/como-pago', () => {
      expect(src('router.js')).toMatch(
        /path: '\/equipo\/como-pago',\n\s+name: 'EquipoComoPago'/,
      )
    })
    it('shows the setup only when doco answers `available`', () => {
      const page = src('pages/EquipoComoPago.vue')
      expect(page).toMatch(/v-else-if="!answer\.available"/)
      expect(page).toMatch(/answer\?\.available && answer\.can_edit/)
    })
    it('does not ask how much each person earns (lane pay-field privacy)', () => {
      expect(src('pages/EquipoComoPago.vue')).not.toMatch(
        /set_sueldo|doco_pago_/,
      )
    })
  })

  describe('answers that follow from another', () => {
    it('turning receipts off also stops stamping them', () => {
      const todo = { ...DEFAULTS, recibos: 1, cfdi_nomina: 1 }
      const off = withAnswer(todo, 'recibos', 0)
      expect(off).toMatchObject({ recibos: 0, cfdi_nomina: 0 })
      expect(withAnswer(todo, 'recibos', 1).cfdi_nomina).toBe(1)
      expect(withAnswer(todo, 'ptu', 0).cfdi_nomina).toBe(1)
    })

    it('a fortnight or month pay day does not answer a weekly one', () => {
      const weekdays = ['Lunes', 'Sábado']
      const was = {
        ...DEFAULTS,
        frecuencia: 'Semanal',
        dia_pago: '15 y fin de mes',
      }
      expect(missingAnswers(was, SOLO, weekdays)[0].key).toBe('dia_pago')
      expect(
        missingAnswers({ ...was, dia_pago: 'Sábado' }, SOLO, weekdays),
      ).toEqual([])
    })

    it('offers the caja fuerte where the chart has its account', () => {
      expect(visibleQuestions(DEFAULTS, {}).origen_caja_fuerte).toBe(false)
      expect(
        visibleQuestions(
          { ...DEFAULTS, cuenta_caja_fuerte: 'Caja fuerte - D' },
          {},
        ).origen_caja_fuerte,
      ).toBe(true)
    })
  })
})
