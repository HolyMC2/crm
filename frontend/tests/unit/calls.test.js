import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  analysisAction,
  callAgo,
  callWhen,
  GOAL,
  onShift,
  SENTIMENT,
  time12,
} from '@/components/doco/calls/calls'
import { computed, createApp, defineComponent, h, nextTick, ref } from 'vue'
import { call as frappeCall, toast } from 'frappe-ui'
import {
  hourBars,
  namesFor,
  pickupTile,
  verdictLine,
  verdictTone,
  waited,
  weekBars,
} from '@/components/doco/calls/board'
import CallsBoard from '@/components/doco/calls/CallsBoard.vue'
import RegistrarLlamadaSheet from '@/components/doco/calls/RegistrarLlamadaSheet.vue'
import {
  parseDuration,
  useRegistrarLlamada,
} from '@/components/doco/calls/registrarLlamada'
import {
  buildCadenceScaffold,
  CADENCE_TOUCH_WAITS_HOURS,
  cadenceToggleLocked,
} from '@/utils/cadenceScaffold'
import { nextTouchLabel, touchLabel } from '@/utils/cadenceStatus'
import { canSubmitNote, MAX_NOTE_LEN } from '@/utils/coachingFormat'
import { scrollWithin } from '@/utils/scrollWithin'
import {
  barPct,
  fmtLift,
  gradeRows,
  GRADES,
  monthLabel,
  pct,
} from '@/utils/backtestFormat'

// F22: a phone starts the calling SDK on its first call, not after load.
const line = vi.hoisted(() => ({ phone: false }))

const rings = vi.hoisted(() => ({ ref: null }))

const afterFirstRoute = vi.hoisted(() => vi.fn())

const setMakeCall = vi.hoisted(() => vi.fn())

const twilio = vi.hoisted(() => ({
  setup: vi.fn(async () => {}),
  makeOutgoingCall: vi.fn(),
  mounted: 0,
}))

vi.mock('@/utils/prefetch', () => ({
  afterFirstRoute,
  constrainedLine: () => line.phone,
}))

vi.mock('vue-router', () => ({ useRouter: () => ({}) }))

vi.mock('@/stores/global', () => ({ globalStore: () => ({ setMakeCall }) }))

vi.mock('@/composables/telephony', async () => {
  const { ref } = await import('vue')
  rings.ref = ref(false)
  return {
    defaultCallingMedium: ref(''),
    receivesCalls: rings.ref,
    useTelephony: () => ({
      isEnabled: (key) => key === 'twilio',
      isAnyEnabled: computed(() => true),
    }),
  }
})

// the calls page's list of calls (CallsView): `rows` is what its read brings
const callList = vi.hoisted(() => ({ rows: [] }))

vi.mock('frappe-ui', async () => {
  const { reactive } = await import('vue')
  return {
    FormControl: { render: () => null },
    call: vi.fn(),
    toast: { success: vi.fn() },
    createListResource: () => {
      const list = reactive({ data: [], loading: false, filters: {} })
      // a read answers after the page has set up, as over the network
      list.reload = async () => {
        await Promise.resolve()
        list.data = [...callList.rows]
      }
      return list
    },
  }
})

vi.mock('@/composables/liveList', () => ({
  useLiveList: () => ({ fresh: { value: new Set() }, mark: () => {} }),
}))

vi.mock('@/utils/scrollWithin', async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, scrollWithin: vi.fn() }
})

vi.mock('@/components/ui', async (importOriginal) => {
  const kit = await importOriginal()
  return {
    ...kit,
    BottomSheet: defineComponent({
      props: { open: Boolean, title: String },
      setup:
        (p, { slots }) =>
        () =>
          p.open
            ? h('div', { 'data-sheet': p.title }, [
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    }),
  }
})

vi.mock('@/components/Telephony/TwilioCallUI.vue', () => ({
  __esModule: true,
  default: defineComponent({
    setup(_, { expose }) {
      twilio.mounted++
      expose({ setup: twilio.setup, makeOutgoingCall: twilio.makeOutgoingCall })
      return () => h('div')
    },
  }),
}))

vi.mock('@/components/Telephony/ExotelCallUI.vue', () => ({
  __esModule: true,
  default: { render: () => null },
}))

// The calls page's words for a call (components/doco/calls/calls.js): the
// full time on a 12-hour clock, who was on shift, and the analysis action.
describe('callsAnalysis', () => {
  describe('call time', () => {
    it('reads on a 12-hour clock', () => {
      expect(time12('2026-10-28 16:05:00')).toBe('4:05 p. m.')
      expect(time12('2026-10-28 00:30:00')).toBe('12:30 a. m.')
      expect(time12('2026-10-28 12:00:00')).toBe('12:00 p. m.')
      expect(time12('')).toBe('')
    })

    it('names the weekday and day, then the time', () => {
      const now = new Date(2026, 9, 28, 18, 0)
      const when = callWhen('2026-10-27 09:15:00', { now })
      expect(when).toMatch(/^mar.* 27 .*oct.* · 9:15 a\. m\.$/)
      expect(when).not.toMatch(/2026/)
    })

    it('adds the year for a call from another year', () => {
      const now = new Date(2026, 9, 28, 18, 0)
      expect(callWhen('2025-12-31 20:00:00', { now })).toMatch(/2025/)
    })
  })

  describe('how long ago', () => {
    const now = new Date(2026, 9, 28, 18, 0)

    it('says it for the last week only; older calls have their date', () => {
      expect(callAgo('2026-10-28 15:00:00', { now })).toBe('hace 3 h')
      expect(callAgo('2026-10-27 15:00:00', { now })).toBe('ayer')
      expect(callAgo('2026-10-20 15:00:00', { now })).toBe('')
      expect(callAgo('', { now })).toBe('')
    })
  })

  describe('on shift', () => {
    const shifts = [
      { name: 'Ana López', start: '2026-10-28T09:00', end: '2026-10-28T17:00' },
      { name: 'Beto Ruiz', start: '2026-10-28T15:00', end: '2026-10-28T23:00' },
      { name: 'Ana López', start: '2026-10-28T09:00', end: '2026-10-28T17:00' },
      { name: 'Caro Díaz', start: '2026-10-27T22:00', end: '2026-10-28T06:00' },
    ]

    it('names everyone working when the call started, once each', () => {
      expect(onShift('2026-10-28 16:15:00', shifts)).toEqual(['Ana', 'Beto'])
    })

    it('counts a night shift past midnight and ends shifts at their end', () => {
      expect(onShift('2026-10-28 02:00:00', shifts)).toEqual(['Caro'])
      expect(onShift('2026-10-28 17:00:00', shifts)).toEqual(['Beto'])
    })

    it('is empty without a time or shifts', () => {
      expect(onShift('', shifts)).toEqual([])
      expect(onShift('2026-10-28 16:15:00')).toEqual([])
    })
  })

  describe('analysis action', () => {
    it('explains why a call without a recording cannot be transcribed', () => {
      const action = analysisAction({})
      expect(action.allowed).toBe(false)
      expect(action.hint).toMatch(/no tiene grabación/)
    })

    it('offers the first run, then a rerun', () => {
      const first = analysisAction({ recording_url_path: '/rec' })
      expect(first).toMatchObject({
        allowed: true,
        label: 'Transcribir y analizar',
      })
      const again = analysisAction({
        recording_url_path: '/rec',
        transcript: 'Hola',
      })
      expect(again).toMatchObject({ allowed: true, label: 'Volver a analizar' })
    })

    it('waits while the job runs and shows a failure note', () => {
      expect(
        analysisAction({
          recording_url_path: '/rec',
          analysis_status: 'en_proceso',
        }).allowed,
      ).toBe(false)
      const failed = analysisAction({
        recording_url_path: '/rec',
        analysis_status: 'error',
        analysis_note: 'No se pudo transcribir la grabación.',
      })
      expect(failed).toMatchObject({
        allowed: true,
        hint: 'No se pudo transcribir la grabación.',
      })
    })
  })

  describe('chips', () => {
    it('words every stored choice', () => {
      expect(Object.keys(GOAL)).toEqual(['si', 'parcial', 'no'])
      expect(Object.keys(SENTIMENT)).toEqual([
        'positivo',
        'neutral',
        'negativo',
      ])
      expect(GOAL.no.tone).toBe('danger')
    })
  })
})

// The calls page's board (components/doco/calls/board.js and CallsBoard.vue):
// pickup against the goal, what happened to each missed call, the hour bars, and
// the tiles that narrow the list.
describe('callsBoard', () => {
  const hour = (h, answered = 0, missed = 0, open = h >= 9 && h < 20) => ({
    hour: h,
    answered,
    missed,
    open,
  })

  const BOARD = {
    hours_configured: true,
    goals: { pickup_goal: 80, callback_minutes: 30 },
    totals: {
      incoming: 42,
      answered: 22,
      incoming_open: 32,
      answered_open: 22,
      pickup_pct: 52,
      pickup_open_pct: 69,
      missed_open: 10,
      missed_closed: 10,
      messages: 2,
      waiting_numbers: 6,
      on_time_pct: 25,
    },
    by_hour: Array.from({ length: 24 }, (_, h) =>
      hour(h, h === 12 ? 4 : 0, h === 8 ? 3 : 0),
    ),
    weeks: [
      { start: '2026-11-16', incoming: 10, answered: 9, missed: 1 },
      { start: '2026-11-23', incoming: 4, answered: 1, missed: 3 },
    ],
    items: {
      a: { verdict: 'returned', minutes: 2, closed: false, message: false },
      b: {
        verdict: 'not_returned',
        minutes: null,
        closed: true,
        message: true,
      },
      c: { verdict: 'late', minutes: 1440, closed: false, message: false },
    },
    waiting: ['b'],
    people: null,
  }

  describe('board figures', () => {
    it('says how long it took in words', () => {
      expect(waited(2)).toBe('2 min')
      expect(waited(65)).toBe('1 h 5 min')
      expect(waited(120)).toBe('2 h')
      expect(waited(3000)).toBe('2 d')
    })

    it('judges pickup inside office hours against the goal', () => {
      expect(pickupTile(BOARD)).toEqual({
        value: '69 %',
        hint: '22 de 32 en horario · meta 80 %',
        tone: 'danger',
      })
      const noHours = { ...BOARD, hours_configured: false }
      expect(pickupTile(noHours).value).toBe('52 %')
      expect(pickupTile(noHours).hint).toBe('22 de 42 · meta 80 %')
      expect(pickupTile({ totals: {}, goals: {} }).value).toBe('—')
    })

    it('tells what happened after each missed call', () => {
      expect(verdictLine(BOARD.items.a)).toBe('Devuelta en 2 min')
      expect(verdictLine(BOARD.items.b)).toBe(
        'Fuera de horario · Sin devolver · Dejó recado',
      )
      expect(verdictTone(BOARD.items.b)).toBe('danger')
      expect(verdictTone(BOARD.items.c)).toBe('warning')
      expect(verdictLine(null)).toBe('')
    })

    it('draws the hours from the first open or busy hour to the last', () => {
      const bars = hourBars(BOARD.by_hour)
      expect(bars[0].hour).toBe(8)
      expect(bars.at(-1).hour).toBe(19)
      expect(bars.find((b) => b.hour === 12).answeredPct).toBe(100)
      expect(bars.find((b) => b.hour === 8)).toMatchObject({
        missedPct: 75,
        open: false,
      })
      expect(hourBars([hour(3, 0, 0, false)])).toEqual([])
    })

    it('gives each week its pickup', () => {
      const weeks = weekBars(BOARD.weeks, { now: new Date(2026, 10, 26) })
      expect(weeks.map((w) => w.pct)).toEqual([90, 25])
      expect(weeks[1].label).toMatch(/23/)
    })

    it('narrows the list to a tile’s calls', () => {
      expect(namesFor(BOARD, 'waiting')).toEqual(['b'])
      expect(namesFor(BOARD, 'closed')).toEqual(['b'])
      expect(namesFor(BOARD, 'missed_open')).toEqual(['a', 'c'])
      expect(namesFor(BOARD, '')).toBeNull()
    })
  })

  describe('the board on the page', () => {
    const cleanups = []
    afterEach(() => cleanups.splice(0).forEach((c) => c()))

    async function mount(props) {
      const events = []
      const el = document.createElement('div')
      document.body.append(el)
      const app = createApp({
        render: () =>
          h(CallsBoard, {
            ...props,
            'onUpdate:focus': (v) => events.push(['focus', v]),
            onSettings: () => events.push(['settings']),
          }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      cleanups.push(() => {
        app.unmount()
        el.remove()
      })
      await nextTick()
      return { el, events }
    }

    it('a tile narrows the list and pressing it again clears it', async () => {
      const { el, events } = await mount({ board: BOARD, focus: '' })
      el.querySelector('[data-tile="waiting"]').click()
      expect(events).toEqual([['focus', 'waiting']])
      cleanups.splice(0).forEach((c) => c())
      const again = await mount({ board: BOARD, focus: 'waiting' })
      const tile = again.el.querySelector('[data-tile="waiting"]')
      expect(tile.getAttribute('aria-pressed')).toBe('true')
      tile.click()
      expect(again.events).toEqual([['focus', '']])
    })

    it('a manager without office hours is offered to set them', async () => {
      const { el, events } = await mount({
        board: { ...BOARD, hours_configured: false, people: [] },
        canSetUp: true,
      })
      el.querySelector('[data-set-hours]').click()
      expect(events).toEqual([['settings']])
      expect(el.querySelector('[data-tile="closed"]')).not.toBeNull()
    })

    it('shows who took the calls only when the server sends people', async () => {
      const { el } = await mount({
        board: {
          ...BOARD,
          people: [{ user: 'tere', name: 'Tere', answered: 12, made: 3 }],
        },
      })
      expect(el.querySelector('[data-call-people]').textContent).toContain(
        'contestó 12 · llamó 3',
      )
    })
  })

  describe('who was on shift and who a missed call rang', () => {
    it('names them in a short line', async () => {
      const { namesList, ringLine } = await import(
        '@/components/doco/calls/board'
      )
      expect(namesList(['Jennifer'])).toBe('Jennifer')
      expect(namesList(['Jennifer', 'Teresa', 'Marco'])).toBe(
        'Jennifer, Teresa y Marco',
      )
      expect(ringLine(null)).toBe('')
      expect(
        ringLine({
          mode: 'shift',
          on_shift: ['Jennifer', 'Teresa'],
          rang: ['Jennifer', 'Marco'],
          unreached: ['Teresa'],
        }),
      ).toBe(
        'En turno: Jennifer y Teresa · sonó también Marco · sin Muelle abierto: Teresa',
      )
      expect(
        ringLine({ mode: 'fallback', because: 'nobody', rang: ['Marco'] }),
      ).toBe('Nadie en turno · sonó a Marco')
      expect(ringLine({ mode: 'fallback', because: 'nobody', rang: [] })).toBe(
        'Nadie en turno · pasó directo al recado',
      )
      expect(ringLine({ mode: 'list', rang: ['Jennifer'] })).toBe(
        'Sonó a Jennifer',
      )
      const { ringShort } = await import('@/components/doco/calls/board')
      expect(
        ringShort({ mode: 'shift', on_shift: ['Ana', 'Rosa'], rang: ['Luis'] }),
      ).toBe('En turno: Ana y Rosa')
      expect(ringShort({ mode: 'fallback', because: 'nobody', rang: [] })).toBe(
        'Nadie en turno',
      )
    })
  })
})

// «Registrar llamada» (RegistrarLlamadaSheet.vue + registrarLlamada.js): the
// sheet closes at the tap with the call on top of the list, the write queues
// with a request id, a refusal opens the sheet again as typed.
describe('registrarLlamada', () => {
  const cleanups = []
  beforeEach(() => {
    frappeCall.mockReset()
    toast.success.mockReset()
    localStorage.clear()
  })
  afterEach(() => cleanups.splice(0).forEach((c) => c()))

  const flush = async () => {
    for (let i = 0; i < 6; i++) await nextTick()
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0)
    else await new Promise((r) => setTimeout(r, 0))
    for (let i = 0; i < 4; i++) await nextTick()
  }
  // the page's side: the list's rows with the ones logged here on top
  async function mount() {
    const reads = []
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(
      defineComponent({
        setup() {
          const open = ref(true)
          const registro = useRegistrarLlamada({
            reload: () => reads.push('list'),
          })
          const rows = computed(() => registro.withLocal([]))
          return () =>
            h('div', [
              h(RegistrarLlamadaSheet, {
                open: open.value,
                'onUpdate:open': (v) => (open.value = v),
                onRegistrar: registro.registrar,
              }),
              ...rows.value.map((r) =>
                h(
                  'p',
                  {
                    'data-row': r.name,
                    'data-pending': r.pending || undefined,
                  },
                  [r.to || r.from, r.pending ? ' Registrando…' : ''],
                ),
              ),
            ])
        },
      }),
    )
    app.config.globalProperties.__ = globalThis.__
    app.mount(host)
    cleanups.push(() => {
      app.unmount()
      host.remove()
    })
    await flush()
    return { host, reads }
  }
  const type = async (host, selector, value) => {
    const input = host.querySelector(selector)
    input.value = value
    input.dispatchEvent(new Event('input'))
    await flush()
  }
  const logs = () =>
    frappeCall.mock.calls.filter(([m]) => m === 'crm.api.calls.log')
  const refusal = (text) =>
    Object.assign(new Error(text), {
      exc_type: 'ValidationError',
      messages: [text],
    })
  const saved = (args) => ({
    name: args.request_id,
    type: args.direction,
    status: args.outcome,
    from: '',
    to: args.number,
    duration: args.duration,
    start_time: '2026-12-20 03:40:00',
  })

  it('closes at the tap with the call on top, still saving, before the server answers', async () => {
    let answer
    frappeCall.mockImplementation((method, args) =>
      method === 'crm.api.calls.log'
        ? new Promise((resolve) => (answer = () => resolve(saved(args))))
        : Promise.resolve([]),
    )
    const { host, reads } = await mount()
    await type(host, '[data-llamada-numero]', '669 111 2233')
    await type(host, '[data-llamada-duracion]', '3:20')
    host.querySelector('[data-llamada-guardar]').click()
    await flush()
    expect(host.querySelector('[data-llamada-registrar]')).toBeNull()
    const row = host.querySelector('[data-row]')
    expect(row.textContent).toBe('669 111 2233 Registrando…')
    expect(row.hasAttribute('data-pending')).toBe(true)
    expect(logs()).toHaveLength(1)
    expect(logs()[0][1]).toMatchObject({
      direction: 'Outgoing',
      outcome: 'Completed',
      number: '669 111 2233',
      duration: 200,
    })
    answer()
    await flush()
    expect(host.querySelector('[data-row]').hasAttribute('data-pending')).toBe(
      false,
    )
    // the row is the receipt: nothing covers the bar where the next tap goes
    expect(toast.success).not.toHaveBeenCalled()
    await new Promise((r) => setTimeout(r, 5))
    expect(reads).toEqual(['list'])
  })

  it('a refusal takes the call back and opens the sheet as typed, with the reason', async () => {
    frappeCall.mockImplementation(async (method) => {
      if (method === 'crm.api.calls.log')
        throw refusal('Escribe el número de la persona con quien hablaste.')
      return []
    })
    const { host } = await mount()
    host.querySelector('[data-llamada-chip="Incoming"]').click()
    host.querySelector('[data-llamada-chip="No Answer"]').click()
    await type(host, '[data-llamada-numero]', '669 111 2233')
    await type(host, '[data-llamada-notas]', 'Pidió precio')
    host.querySelector('[data-llamada-guardar]').click()
    await flush()
    expect(host.querySelector('[data-row]')).toBeNull()
    expect(host.querySelector('[data-llamada-registrar]')).not.toBeNull()
    expect(host.querySelector('[data-llamada-numero]').value).toBe(
      '669 111 2233',
    )
    expect(host.querySelector('[data-llamada-notas]').value).toBe(
      'Pidió precio',
    )
    expect(
      host
        .querySelector('[data-llamada-chip="Incoming"]')
        .getAttribute('aria-checked'),
    ).toBe('true')
    expect(
      host
        .querySelector('[data-llamada-chip="No Answer"]')
        .getAttribute('aria-checked'),
    ).toBe('true')
    expect(host.querySelector('[data-llamada-problema]').textContent).toContain(
      'Escribe el número',
    )
  })

  it('a retry keeps the request id; a change makes it another call', async () => {
    frappeCall.mockImplementation(async (method) => {
      if (method === 'crm.api.calls.log') throw refusal('No.')
      return []
    })
    const { host } = await mount()
    await type(host, '[data-llamada-numero]', '669 111 2233')
    host.querySelector('[data-llamada-guardar]').click()
    await flush()
    host.querySelector('[data-llamada-guardar]').click()
    await flush()
    await type(host, '[data-llamada-numero]', '669 111 2234')
    host.querySelector('[data-llamada-guardar]').click()
    await flush()
    const ids = logs().map(([, args]) => args.request_id)
    expect(ids).toHaveLength(3)
    expect(ids[1]).toBe(ids[0])
    expect(ids[2]).not.toBe(ids[0])
  })

  it('a lost answer reads the call back before saying anything', async () => {
    let kept = null
    frappeCall.mockImplementation(async (method, args) => {
      if (method === 'crm.api.calls.log') {
        kept = saved(args)
        throw new TypeError('Failed to fetch')
      }
      if (method === 'frappe.client.get_list') return [kept]
      return []
    })
    const { host } = await mount()
    await type(host, '[data-llamada-numero]', '669 111 2233')
    host.querySelector('[data-llamada-guardar]').click()
    await flush()
    const reread = frappeCall.mock.calls.find(
      ([m]) => m === 'frappe.client.get_list',
    )
    expect(reread[1].filters).toEqual({ name: kept.name })
    expect(host.querySelector('[data-llamada-registrar]')).toBeNull()
    expect(host.querySelector('[data-row]').hasAttribute('data-pending')).toBe(
      false,
    )
    expect(host.querySelector('[data-llamada-problema]')).toBeNull()
  })

  it('a lost answer the call was not kept for opens the sheet again', async () => {
    frappeCall.mockImplementation(async (method) => {
      if (method === 'crm.api.calls.log') throw new TypeError('Failed to fetch')
      return []
    })
    const { host } = await mount()
    await type(host, '[data-llamada-numero]', '669 111 2233')
    host.querySelector('[data-llamada-guardar]').click()
    await flush()
    expect(host.querySelector('[data-row]')).toBeNull()
    expect(host.querySelector('[data-llamada-problema]').textContent).toContain(
      'Revisa la conexión',
    )
  })

  it('picking someone fills the number and links the call to them', async () => {
    frappeCall.mockImplementation(async (method, args) => {
      if (method === 'crm.api.calls.people')
        return [
          {
            doctype: 'Contact',
            name: 'C-0001',
            label: 'Ana López',
            phone: '+526691112233',
          },
        ]
      if (method === 'crm.api.calls.log') return saved(args)
      return []
    })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const { host } = await mount()
      expect(
        host.querySelector('[data-llamada-guardar]').textContent,
      ).toContain('Falta el número')
      await type(host, '[data-llamada-buscar]', 'ana')
      await vi.advanceTimersByTimeAsync(300)
      await flush()
      const result = host.querySelector('[data-llamada-resultados] button')
      expect(result.textContent).toContain('Ana López')
      result.click()
      await flush()
      expect(host.querySelector('[data-llamada-numero]').value).toBe(
        '+526691112233',
      )
      expect(
        host.querySelector('[data-llamada-persona]').textContent,
      ).toContain('Contacto')
      host.querySelector('[data-llamada-guardar]').click()
      await flush()
      expect(logs()[0][1]).toMatchObject({
        number: '+526691112233',
        reference_doctype: 'Contact',
        reference_docname: 'C-0001',
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('a recent person brings their number with one read', async () => {
    localStorage.setItem(
      'muelle:llamadas-recent',
      JSON.stringify([
        {
          doctype: 'CRM Deal',
          name: 'D-1',
          label: 'Pantalla Ana',
          n: 1,
          at: 1,
        },
      ]),
    )
    frappeCall.mockImplementation(async (method, args) => {
      if (method === 'crm.api.calls.people' && args.name === 'D-1')
        return [{ ...args, label: 'Pantalla Ana', phone: '6691112233' }]
      return []
    })
    const { host } = await mount()
    const bubble = [
      ...host.querySelectorAll('[data-testid="recent-picks"] button'),
    ].find((b) => b.textContent.includes('Pantalla Ana'))
    bubble.click()
    await flush()
    expect(host.querySelector('[data-llamada-persona]').textContent).toContain(
      'Trato',
    )
    expect(host.querySelector('[data-llamada-numero]').value).toBe('6691112233')
  })

  it('reads a duration as minutes and seconds', () => {
    expect(parseDuration('3:20')).toBe(200)
    expect(parseDuration('3')).toBe(180)
    expect(parseDuration('')).toBe(0)
    expect(parseDuration('3:75')).toBeNull()
    expect(parseDuration('tres')).toBeNull()
  })

  it('a bad duration is said once, on its field', async () => {
    const { host } = await mount()
    await type(host, '[data-llamada-numero]', '669 111 2233')
    await type(host, '[data-llamada-duracion]', 'tres')
    const button = host.querySelector('[data-llamada-guardar]')
    expect(button.textContent.trim()).toBe('Registrar llamada')
    expect(button.disabled).toBe(true)
    expect(host.textContent).toContain('Escribe minutos y segundos, como 3:20.')
    button.click()
    await flush()
    expect(logs()).toHaveLength(0)
  })

  it('words the chips as the list words a call', async () => {
    const { host } = await mount()
    const chips = [...host.querySelectorAll('[data-llamada-chip]')].map((b) =>
      b.textContent.trim(),
    )
    expect(chips).toEqual([
      'Saliente',
      'Entrante',
      'Contestada',
      'Sin respuesta',
      'Ocupado',
    ])
  })

  it('a search that did not answer says nothing; an empty answer says so', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      let fails = true
      frappeCall.mockImplementation(async (method) => {
        if (method === 'crm.api.calls.people' && fails)
          throw new TypeError('Failed to fetch')
        return []
      })
      const { host } = await mount()
      await type(host, '[data-llamada-buscar]', 'ana')
      await vi.advanceTimersByTimeAsync(300)
      await flush()
      expect(host.textContent).not.toContain('Sin coincidencias')
      fails = false
      await type(host, '[data-llamada-buscar]', 'anab')
      await vi.advanceTimersByTimeAsync(300)
      await flush()
      expect(host.textContent).toContain('Sin coincidencias')
    } finally {
      vi.useRealTimers()
    }
  })

  it('a read that brings a saved call carries it from then on', async () => {
    frappeCall.mockImplementation(async (method, args) =>
      method === 'crm.api.calls.log' ? saved(args) : [],
    )
    let registro
    const app = createApp(
      defineComponent({
        setup() {
          registro = useRegistrarLlamada()
          return () => null
        },
      }),
    )
    app.mount(document.createElement('div'))
    cleanups.push(() => app.unmount())
    const args = (request_id) => ({
      request_id,
      direction: 'Outgoing',
      outcome: 'Completed',
      number: '6691112233',
      duration: 0,
    })
    await registro.registrar({ args: args('kept-0001'), reopen: () => {} })
    registro.registrar({ args: args('wait-0002'), reopen: () => {} })
    const names = (rows) => rows.map((r) => r.name)
    expect(names(registro.withLocal([]))).toEqual(['wait-0002', 'kept-0001'])
    // the list read brings the saved call: a later read without it (deleted
    // elsewhere) no longer shows it; the one still saving stays
    registro.seen([{ name: 'kept-0001' }, { name: 'wait-0002' }])
    expect(names(registro.withLocal([]))).toEqual(['wait-0002'])
  })

  describe('on the calls page', () => {
    const width = window.innerWidth
    async function page(phone) {
      window.innerWidth = phone ? 305 : 1280
      window.dispatchEvent(new Event('resize'))
      const { default: CallsView } = await import('@/pages/CallsView.vue')
      const host = document.createElement('div')
      document.body.append(host)
      const app = createApp(CallsView)
      app.config.globalProperties.__ = globalThis.__
      app.mount(host)
      cleanups.push(() => {
        app.unmount()
        host.remove()
        callList.rows = []
        window.innerWidth = width
        window.dispatchEvent(new Event('resize'))
      })
      await flush()
      return host
    }
    async function logCall(host) {
      const door = [...host.querySelectorAll('button')].find(
        (b) =>
          b.getAttribute('aria-label') === 'Registrar llamada' ||
          b.textContent.trim() === 'Registrar llamada',
      )
      door.click()
      await vi.waitFor(() =>
        expect(host.querySelector('[data-llamada-registrar]')).not.toBeNull(),
      )
    }
    beforeEach(() => scrollWithin.mockClear())

    it('brings the new call into view, still saving, when the board hides it', async () => {
      frappeCall.mockImplementation((method) =>
        method === 'crm.api.calls.log' ? new Promise(() => {}) : [],
      )
      callList.rows = [
        {
          name: 'CL-1',
          type: 'Incoming',
          status: 'Completed',
          from: '6690001111',
          start_time: '2026-12-19 10:00:00',
        },
      ]
      const host = await page(true)
      await logCall(host)
      await type(host, '[data-llamada-numero]', '669 111 2233')
      host.querySelector('[data-llamada-guardar]').click()
      await flush()
      const id = logs()[0][1].request_id
      const [row, options] = scrollWithin.mock.calls[0]
      expect(row.dataset.call).toBe(id)
      expect(row.hasAttribute('data-pending')).toBe(true)
      expect(row.textContent).toContain('Registrando…')
      expect(options).toEqual({ block: 'nearest', behavior: 'smooth' })
      const order = [...host.querySelectorAll('[data-call]')].map(
        (el) => el.dataset.call,
      )
      expect(order).toEqual([id, 'CL-1'])
    })

    it('a tab that leaves the call out says it was kept with a toast; on «Todas» the row says it', async () => {
      const answers = []
      frappeCall.mockImplementation((method, args) =>
        method === 'crm.api.calls.log'
          ? new Promise((resolve) => answers.push(() => resolve(saved(args))))
          : [],
      )
      const boardReads = () =>
        frappeCall.mock.calls.filter(([m]) => m === 'crm.api.calls.board')
          .length
      const tab = (host, label) =>
        [...host.querySelectorAll('button')]
          .find((b) => b.textContent.trim().startsWith(label))
          .click()
      const host = await page(true)
      tab(host, 'Perdidas')
      await flush()
      await logCall(host)
      await type(host, '[data-llamada-numero]', '669 111 2233')
      host.querySelector('[data-llamada-guardar]').click()
      await flush()
      const first = logs()[0][1].request_id
      // an answered call is no missed call: no row on «Perdidas»
      expect(host.querySelector(`[data-call="${first}"]`)).toBeNull()
      expect(toast.success).not.toHaveBeenCalled()
      const before = boardReads()
      answers[0]()
      await flush()
      await new Promise((r) => setTimeout(r, 5))
      expect(toast.success).toHaveBeenCalledWith('Llamada registrada')
      // the run's read takes the board too: its tiles count the call
      expect(boardReads()).toBe(before + 1)

      toast.success.mockClear()
      tab(host, 'Todas')
      await flush()
      await logCall(host)
      await type(host, '[data-llamada-numero]', '669 111 4455')
      host.querySelector('[data-llamada-guardar]').click()
      await flush()
      const second = logs()[1][1].request_id
      expect(host.querySelector(`[data-call="${second}"]`)).not.toBeNull()
      answers[1]()
      await flush()
      expect(
        host
          .querySelector(`[data-call="${second}"]`)
          .hasAttribute('data-pending'),
      ).toBe(false)
      expect(toast.success).not.toHaveBeenCalled()
    })

    it('a call on a deal reads the name the list gives that deal', async () => {
      localStorage.setItem(
        'muelle:llamadas-recent',
        JSON.stringify([
          {
            doctype: 'CRM Deal',
            name: 'D-1',
            label: 'Pantalla Ana',
            n: 1,
            at: 1,
          },
        ]),
      )
      callList.rows = [
        {
          name: 'CL-1',
          type: 'Outgoing',
          status: 'Completed',
          to: '6691112233',
          start_time: '2026-12-19 10:00:00',
          reference_doctype: 'CRM Deal',
          reference_docname: 'D-1',
        },
      ]
      frappeCall.mockImplementation(async (method, args) => {
        if (method === 'crm.api.calls.log') return new Promise(() => {})
        if (method === 'crm.api.calls.people')
          return [{ ...args, label: 'Pantalla Ana', phone: '6691112233' }]
        if (method === 'frappe.client.get_list' && args.doctype === 'CRM Deal')
          return [{ name: 'D-1', lead_name: 'Ana López' }]
        return []
      })
      const host = await page(false)
      await logCall(host)
      const bubble = [
        ...host.querySelectorAll('[data-testid="recent-picks"] button'),
      ].find((b) => b.textContent.includes('Pantalla Ana'))
      bubble.click()
      await flush()
      host.querySelector('[data-llamada-guardar]').click()
      await flush()
      const rows = [...host.querySelectorAll('[data-call]')]
      expect(rows).toHaveLength(2)
      for (const row of rows) {
        expect(row.textContent).toContain('Ana López')
        expect(row.textContent).not.toContain('Pantalla Ana')
      }
      expect(scrollWithin.mock.calls[0][0]).toBe(rows[0])
    })
  })
})

describe('callUIOnDemand', async () => {
  const { default: CallUI } = await import('@/components/Telephony/CallUI.vue')

  let app

  function mount() {
    const host = document.createElement('div')
    document.body.append(host)
    app = createApp(CallUI)
    app.config.globalProperties.__ = (text) => text
    // The Make Call dialog is a global component the app registers; unused here.
    app.config.warnHandler = () => {}
    app.mount(host)
  }

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  afterEach(() => {
    app?.unmount()
    document.body.innerHTML = ''
    vi.clearAllMocks()
    twilio.mounted = 0
    rings.ref.value = false
  })

  describe('CallUI on a phone or a slow line', () => {
    it('loads nothing until the first call', async () => {
      line.phone = true
      mount()
      await flush()
      expect(afterFirstRoute).not.toHaveBeenCalled()
      expect(twilio.mounted).toBe(0)
      expect(twilio.setup).not.toHaveBeenCalled()
      expect(setMakeCall).toHaveBeenCalledTimes(1)
    })

    it('starts the SDK on the first call, then places it', async () => {
      line.phone = true
      mount()
      await flush()
      const makeCall = setMakeCall.mock.calls.at(-1)[0]
      const placed = makeCall('+5215550000000')
      await flush()
      await placed
      expect(twilio.mounted).toBe(1)
      expect(twilio.setup).toHaveBeenCalledTimes(1)
      expect(twilio.makeOutgoingCall).toHaveBeenCalledWith('+5215550000000')
      expect(twilio.setup.mock.invocationCallOrder[0]).toBeLessThan(
        twilio.makeOutgoingCall.mock.invocationCallOrder[0],
      )
      await makeCall('+5215550000001')
      expect(twilio.setup).toHaveBeenCalledTimes(1)
      expect(twilio.makeOutgoingCall).toHaveBeenCalledTimes(2)
    })
  })

  describe('CallUI with a default the shop switched off', () => {
    it('places the call on the medium that is on', async () => {
      const { defaultCallingMedium } = await import('@/composables/telephony')
      defaultCallingMedium.value = 'Exotel'
      line.phone = true
      mount()
      await flush()
      const placed = setMakeCall.mock.calls.at(-1)[0]('+5215550000000')
      await flush()
      await placed
      expect(twilio.makeOutgoingCall).toHaveBeenCalledWith('+5215550000000')
      defaultCallingMedium.value = ''
    })
  })

  describe('CallUI on a wide screen', () => {
    it('starts the SDK after the first route, as before', async () => {
      line.phone = false
      mount()
      await flush()
      expect(afterFirstRoute).toHaveBeenCalledTimes(1)
      expect(twilio.mounted).toBe(0)
      afterFirstRoute.mock.calls[0][1]()
      await flush()
      expect(twilio.mounted).toBe(1)
      expect(twilio.setup).toHaveBeenCalledTimes(1)
    })
  })

  describe('CallUI on the phone of someone the line rings', () => {
    it('starts the SDK after the first route, or the phone could never ring', async () => {
      line.phone = true
      mount()
      await flush()
      expect(afterFirstRoute).not.toHaveBeenCalled()
      rings.ref.value = true
      await flush()
      expect(afterFirstRoute).toHaveBeenCalledTimes(1)
      afterFirstRoute.mock.calls[0][1]()
      await flush()
      expect(twilio.mounted).toBe(1)
      expect(twilio.setup).toHaveBeenCalledTimes(1)
      rings.ref.value = false
      rings.ref.value = true
      await flush()
      expect(twilio.setup).toHaveBeenCalledTimes(1)
    })
  })
})

// Cadence authoring helpers: the day-1/3/7 scaffold builder and the
// enrollment-flip guard. Pure logic — no frappe-ui mock, so the vitest-4
// spy-results trap (see outbox.test.js) does not apply here.
describe('cadenceScaffold', () => {
  const SEND_TYPES = new Set(['send_whatsapp', 'send_email'])

  describe('buildCadenceScaffold', () => {
    it('alternates wait → send_whatsapp, one pair per touch', () => {
      const steps = buildCadenceScaffold()
      // 3 touches (24/48/96) → 6 steps
      expect(steps).toHaveLength(CADENCE_TOUCH_WAITS_HOURS.length * 2)
      steps.forEach((s, i) => {
        expect(s.step_type).toBe(i % 2 === 0 ? 'wait' : 'send_whatsapp')
      })
    })

    it('spaces the waits at día 1 / 3 / 7 (24 / 48 / 96 h inter-step gaps)', () => {
      const waits = buildCadenceScaffold()
        .filter((s) => s.step_type === 'wait')
        .map((s) => s.wait_hours)
      expect(waits).toEqual([24, 48, 96])
    })

    it('leaves every send step with a BLANK template for the operator to fill', () => {
      const sends = buildCadenceScaffold().filter((s) =>
        SEND_TYPES.has(s.step_type),
      )
      expect(sends).toHaveLength(3)
      for (const s of sends) {
        expect(s.template).toBe('')
        expect(s.channel).toBe('whatsapp')
        expect(s.wait_hours).toBe(0)
      }
    })

    it('gives wait steps no channel and no template (valid Draft rows)', () => {
      for (const s of buildCadenceScaffold().filter(
        (x) => x.step_type === 'wait',
      )) {
        expect(s.channel).toBe('')
        expect(s.template).toBe('')
        expect(Number.isInteger(s.wait_hours)).toBe(true)
      }
    })

    it('honors a custom wait schedule', () => {
      const steps = buildCadenceScaffold([12])
      expect(steps).toHaveLength(2)
      expect(steps[0]).toMatchObject({ step_type: 'wait', wait_hours: 12 })
      expect(steps[1]).toMatchObject({
        step_type: 'send_whatsapp',
        template: '',
      })
    })

    it('returns a fresh array each call (no shared step objects)', () => {
      const a = buildCadenceScaffold()
      const b = buildCadenceScaffold()
      expect(a).not.toBe(b)
      a[1].template = 'mutated'
      expect(b[1].template).toBe('') // no aliasing between builds
    })
  })

  describe('cadenceToggleLocked', () => {
    it('unlocks when there are no enrollments', () => {
      expect(cadenceToggleLocked(0)).toBe(false)
      expect(cadenceToggleLocked(undefined)).toBe(false)
      expect(cadenceToggleLocked(null)).toBe(false)
      expect(cadenceToggleLocked('')).toBe(false)
    })

    it('locks the moment a deal is enrolled', () => {
      expect(cadenceToggleLocked(1)).toBe(true)
      expect(cadenceToggleLocked(42)).toBe(true)
      expect(cadenceToggleLocked('2')).toBe(true) // stringified count from the API
    })

    it('fails safe (locked) on a non-numeric truthy value', () => {
      expect(cadenceToggleLocked('many')).toBe(true)
    })
  })
})

// Pure label helpers for the Cadencia 1:1 picker. No clock/i18n/Vue — the numeric
// buckets and the server-date parsing that feed «paso 2/3 · próx. en 2 d».
describe('cadenceStatus', () => {
  describe('touchLabel', () => {
    it('points at the NEXT touch, 1-based', () => {
      expect(touchLabel(0, 3)).toBe('paso 1/3') // freshly enrolled, nothing sent
      expect(touchLabel(1, 3)).toBe('paso 2/3') // one touch sent → on the 2nd
    })

    it('clamps a finished sequence to N/N (never N+1/N)', () => {
      expect(touchLabel(3, 3)).toBe('paso 3/3')
      expect(touchLabel(5, 3)).toBe('paso 3/3')
    })

    it('is empty when the cadence has no send steps', () => {
      expect(touchLabel(0, 0)).toBe('')
      expect(touchLabel(2, null)).toBe('')
    })
  })

  describe('nextTouchLabel', () => {
    const now = Date.parse('2026-07-26T12:00:00')

    it('reads "en breve" when the touch is due or overdue', () => {
      expect(nextTouchLabel('2026-07-26 12:00:30', now)).toBe('en breve')
      expect(nextTouchLabel('2026-07-26 09:00:00', now)).toBe('en breve') // past → never negative
    })

    it('buckets a future touch into min / h / d', () => {
      expect(nextTouchLabel('2026-07-26 12:30:00', now)).toBe('en 30 min')
      expect(nextTouchLabel('2026-07-26 15:00:00', now)).toBe('en 3 h')
      expect(nextTouchLabel('2026-07-28 12:00:00', now)).toBe('en 2 d')
    })

    it('accepts an epoch as well as a server datetime string', () => {
      expect(nextTouchLabel(now + 3 * 3600000, now)).toBe('en 3 h')
    })

    it('is empty when there is no schedule', () => {
      expect(nextTouchLabel(null, now)).toBe('')
      expect(nextTouchLabel('', now)).toBe('')
      expect(nextTouchLabel(undefined, now)).toBe('')
    })
  })
})

// Pure input guard for the Coaching notes composer. No Vue/i18n/clock — just the
// empty/oversized submit gate the send button binds :disabled to.
describe('coachingFormat', () => {
  describe('canSubmitNote', () => {
    it('accepts a normal note', () => {
      expect(canSubmitNote('aquí ofrece el combo')).toBe(true)
    })

    it('rejects empty / whitespace-only input', () => {
      expect(canSubmitNote('')).toBe(false)
      expect(canSubmitNote('   ')).toBe(false)
      expect(canSubmitNote('\n\t ')).toBe(false)
    })

    it('rejects null / undefined without throwing', () => {
      expect(canSubmitNote(null)).toBe(false)
      expect(canSubmitNote(undefined)).toBe(false)
    })

    it('counts the trimmed length against the cap', () => {
      expect(canSubmitNote('a'.repeat(MAX_NOTE_LEN))).toBe(true)
      expect(canSubmitNote('a'.repeat(MAX_NOTE_LEN + 1))).toBe(false)
      // surrounding whitespace does not count toward the cap
      expect(canSubmitNote('  ' + 'a'.repeat(MAX_NOTE_LEN) + '  ')).toBe(true)
    })
  })
})

// Pure helpers behind ScoreBacktest.vue (P2 S17): percentage + lift formatting,
// es-MX month labels, and the grade-row shaping that guarantees four bands.
describe('backtestFormat', () => {
  describe('pct', () => {
    it('formats a 0..1 ratio as a whole percent', () => {
      expect(pct(0)).toBe('0%')
      expect(pct(0.5)).toBe('50%')
      expect(pct(1)).toBe('100%')
      expect(pct(0.333)).toBe('33%')
    })
    it('honours a decimal-places argument', () => {
      expect(pct(0.125, 1)).toBe('12.5%')
    })
    it('renders — for null/undefined/NaN (no data)', () => {
      expect(pct(null)).toBe('—')
      expect(pct(undefined)).toBe('—')
      expect(pct(NaN)).toBe('—')
    })
  })

  describe('fmtLift', () => {
    it('one decimal, trailing .0 trimmed', () => {
      expect(fmtLift(4.2)).toBe('4.2×')
      expect(fmtLift(3)).toBe('3×')
      expect(fmtLift(10)).toBe('10×')
      expect(fmtLift(2.25)).toBe('2.3×') // rounds to one dp
    })
    it('returns null when the lift is absent (div-zero / thin data)', () => {
      expect(fmtLift(null)).toBeNull()
      expect(fmtLift(undefined)).toBeNull()
      expect(fmtLift(NaN)).toBeNull()
    })
  })

  describe('monthLabel', () => {
    it('maps YYYY-MM to an es-MX abbreviated label', () => {
      expect(monthLabel('2026-07')).toBe('jul 2026')
      expect(monthLabel('2026-01')).toBe('ene 2026')
      expect(monthLabel('2025-12')).toBe('dic 2025')
    })
    it('returns a malformed key unchanged (never throws)', () => {
      expect(monthLabel('nope')).toBe('nope')
      expect(monthLabel('')).toBe('')
      expect(monthLabel(null)).toBe('')
    })
  })

  describe('gradeRows', () => {
    it('always returns the four bands in order, even from a partial object', () => {
      const rows = gradeRows({
        A: { leads: 3, converted: 2, win_rate: 0.6667 },
      })
      expect(rows.map((r) => r.grade)).toEqual(GRADES)
      expect(rows[0]).toEqual({
        grade: 'A',
        leads: 3,
        converted: 2,
        win_rate: 0.6667,
      })
      // B/C/D absent → zero rows
      expect(rows[3]).toEqual({
        grade: 'D',
        leads: 0,
        converted: 0,
        win_rate: 0,
      })
    })
    it('tolerates null / undefined input', () => {
      expect(gradeRows(null).map((r) => r.grade)).toEqual(GRADES)
      expect(gradeRows(undefined).every((r) => r.leads === 0)).toBe(true)
    })
    it('coerces missing win_rate to 0, not NaN', () => {
      const rows = gradeRows({ C: { leads: 1, converted: 0 } })
      const c = rows.find((r) => r.grade === 'C')
      expect(c.win_rate).toBe(0)
    })
  })

  describe('barPct', () => {
    it('scales a 0..1 ratio to an integer 0..100', () => {
      expect(barPct(0)).toBe(0)
      expect(barPct(0.5)).toBe(50)
      expect(barPct(1)).toBe(100)
    })
    it('clamps out-of-range and non-finite values', () => {
      expect(barPct(1.5)).toBe(100)
      expect(barPct(-0.2)).toBe(0)
      expect(barPct(NaN)).toBe(0)
      expect(barPct(null)).toBe(0)
    })
  })
})
