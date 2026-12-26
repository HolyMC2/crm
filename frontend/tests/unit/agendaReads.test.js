// What the Agenda reads again after a change, and what a kept week may show: a
// change reads its own calendar for the range on screen, the other weeks stay
// to paint at once, and a week that may be stale is read again when it shows.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import '@/uiHost'
import Agenda from '@/pages/Agenda.vue'
import { resetAgendaMemoryForTests } from '@/composables/useAgenda'
import { resetAgendaPrefsForTests } from '@/composables/useAgendaPrefs'

const TZ = 'America/Mexico_City'
const calls = []
let handler

vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Badge',
    'BottomSheet',
    'Button',
    'Dialog',
    'call',
    'debounce',
    'getConfig',
    'setConfig',
    'toast',
  ])),
  call: vi.fn((method, args) => {
    calls.push([method, args])
    return Promise.resolve(handler(method, args))
  }),
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  }),
}))

// The live hub of the tab: the spec says when it is connected and what it announces.
const live = vi.hoisted(() => ({
  connected: true,
  watchers: new Set(),
  reconnects: new Set(),
}))
vi.mock('@/composables/liveHub', () => ({
  liveHub: () => ({
    watch(doctypes, refetch) {
      const watcher = { doctypes: [doctypes].flat(), refetch }
      live.watchers.add(watcher)
      return () => live.watchers.delete(watcher)
    },
    status: () => ({ connected: live.connected, rooms: [], overCap: [] }),
    onReconnect(listener) {
      live.reconnects.add(listener)
      return () => live.reconnects.delete(listener)
    },
    notify() {},
  }),
}))
const announce = (doctype, name) => {
  for (const { doctypes, refetch } of [...live.watchers])
    if (doctypes.includes(doctype))
      refetch({ names: [name], full: false, reason: 'change' })
}
const resync = (names = []) => {
  for (const { refetch } of [...live.watchers])
    refetch({ names, full: true, reason: 'resync' })
}

const event = (id, day, extra = {}) => ({
  id,
  source: 'Event',
  title: `Cita ${id}`,
  start: `2026-10-${day}T16:00:00Z`,
  end: `2026-10-${day}T17:00:00Z`,
  timeZone: TZ,
  resourceIds: ['ana@example.test'],
  status: 'Scheduled',
  version: 'v1',
  draggable: true,
  actions: [],
  canEdit: true,
  kind: 'event',
  ...extra,
})
const order = (id, day, extra = {}) =>
  event(id, day, {
    source: 'Taller',
    kind: 'taller',
    resourceIds: ['beto@example.test'],
    ...extra,
  })
const TECHNICIANS = [
  { id: 'beto@example.test', title: 'Beto', active: true },
  { id: 'caro@example.test', title: 'Caro', active: true },
  { id: '__unassigned__', title: 'Sin asignar', active: true },
]

let server
let app
let root
let router

const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const flush = async () => {
  for (let i = 0; i < 4; i++) {
    await settle()
    await nextTick()
  }
}
// The neighbours' prefetch (400 ms) and the read after a run (800 ms) have gone.
const quiet = async (ms = 550) => {
  await settle(ms)
  await flush()
}
const chip = (id) => root.querySelector(`[data-event-id="${id}"]`)
const busy = () =>
  root.querySelector('.ag-view').getAttribute('aria-busy') === 'true'
const press = async (key) => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key }))
  await flush()
}
// Each request as «calendars week»: «Event+Taller 10-05».
const read = ([method, args]) => {
  const day = String(args.start || '').slice(5, 10)
  if (method.endsWith('.query_many')) return `${args.sources.join('+')} ${day}`
  if (method.endsWith('.query')) return `${args.source} ${day}`
  if (method.endsWith('.queue')) return `tasks ${args.date_from.slice(5)}`
  return null
}
const reads = () => calls.map(read).filter(Boolean)
const writes = () =>
  calls.map(([m]) => m.split('.').pop()).filter((m) => m === 'move')

async function open(path = '/agenda?view=week&date=2026-10-07') {
  router = createRouter({
    history: createMemoryHistory('/crm'),
    routes: [{ path: '/agenda', component: Agenda }],
  })
  router.push(path)
  await router.isReady()
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp(Agenda)
  app.use(router)
  app.config.globalProperties.__ = window.__
  app.mount(root)
  await flush()
  await quiet()
  calls.length = 0
}

// A 700 px week (100 px a day) with 48 px hours from the top.
const realRect = Element.prototype.getBoundingClientRect
const pointer = (type, x, y, target = window) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      button: 0,
      clientX: x,
      clientY: y,
      pointerType: 'mouse',
    }),
  )
/** Drags a chip one day to the right at the hour it has. */
async function dragADay(id) {
  Element.prototype.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    right: 700,
    bottom: 1152,
    width: 700,
    height: 1152,
    x: 0,
    y: 0,
  })
  pointer('pointerdown', 250, 485, chip(id))
  pointer('pointermove', 350, 485)
  await nextTick()
  pointer('pointerup', 350, 485)
  await flush()
  Element.prototype.getBoundingClientRect = realRect
}
const columnOf = (id) =>
  [...root.querySelectorAll('.ag-tg__col')].findIndex((column) =>
    column.contains(chip(id)),
  )

beforeEach(() => {
  vi.useFakeTimers()
  calls.length = 0
  live.connected = true
  live.watchers.clear()
  live.reconnects.clear()
  localStorage.clear()
  resetAgendaPrefsForTests()
  resetAgendaMemoryForTests()
  window.__ = (text, values) =>
    String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
  window.timezone = { system: TZ }
  window.innerWidth = 1440
  window.dispatchEvent(new Event('resize'))
  server = {
    sources: ['Event', 'Taller'],
    Event: [event('EV-1', '07'), event('EV-2', '14')],
    Taller: [
      order('RO-1', '07', {
        start: '2026-10-07T20:00:00Z',
        end: '2026-10-07T20:30:00Z',
      }),
    ],
    Turno: [],
    tasks: [
      {
        doctype: 'ToDo',
        name: 'TD-1',
        date: '2026-10-08',
        description: 'Llamar a Ana',
        status: 'Open',
        modified: 'm1',
      },
    ],
  }
  const answer = (source, args) => ({
    timeZone: TZ,
    resources: source === 'Taller' ? TECHNICIANS : [],
    events: server[source].filter(
      (row) => row.start < args.end && row.end > args.start,
    ),
  })
  handler = (method, args) => {
    const name = method.split('.').pop()
    if (name === 'get_capabilities')
      return {
        enabled: true,
        batch_query: true,
        user_time_zone: TZ,
        sources: server.sources.map((key) => ({
          key,
          enabled: true,
          timeZone: TZ,
          canCreate: key === 'Event',
          canDetail: false,
        })),
      }
    if (name === 'bootstrap') return { enabled: true }
    if (name === 'query_many')
      return {
        results: Object.fromEntries(
          args.sources.map((source) => [source, answer(source, args)]),
        ),
      }
    if (name === 'query') return answer(args.source, args)
    if (name === 'queue')
      return {
        rows: server.tasks.filter(
          (row) => row.date >= args.date_from && row.date <= args.date_to,
        ),
      }
    if (name === 'move') {
      const row = server[args.source].find((entry) => entry.id === args.name)
      const next = {
        ...row,
        start: args.start,
        end: args.end,
        resourceIds: JSON.parse(args.resource_ids),
        version: `${args.version}+`,
      }
      server[args.source] = server[args.source].map((entry) =>
        entry.id === args.name ? next : entry,
      )
      return next
    }
    return {}
  }
})

afterEach(() => {
  app?.unmount()
  app = null
  root?.remove()
  document.body.innerHTML = ''
  Element.prototype.getBoundingClientRect = realRect
  vi.useRealTimers()
})

describe('the Agenda after someone else saves', () => {
  it('reads that calendar alone, for the week on screen, and the rest stays', async () => {
    await open()
    server.Event.push(event('EV-9', '08'))
    announce('Event', 'EV-9')
    await quiet()
    expect(reads()).toEqual(['Event 10-05'])
    for (const id of ['EV-1', 'EV-9', 'RO-1', 'ToDo:TD-1'])
      expect(chip(id), id).not.toBeNull()
  })

  it('reads the pendientes alone after a pendiente', async () => {
    await open()
    announce('ToDo', 'TD-7')
    await quiet()
    expect(reads()).toEqual(['tasks 10-05'])
    expect(chip('EV-1')).not.toBeNull()
  })

  it('reads nothing for a calendar the worker does not show', async () => {
    server.sources = ['Event']
    await open()
    announce('Repair Order', 'RO-9')
    await quiet()
    expect(reads()).toEqual([])
  })

  it('two calendars changed at once share one request', async () => {
    await open()
    announce('Event', 'EV-9')
    announce('Repair Order', 'RO-9')
    await quiet()
    expect(reads()).toEqual(['Event+Taller 10-05'])
  })

  it('a save while its calendar is being read reads it again, and the older answer is not painted over it', async () => {
    await open()
    const answers = []
    const base = handler
    handler = (method, args) =>
      method.endsWith('.query')
        ? new Promise((resolve) => {
            const now = base(method, args)
            answers.push(() => resolve(now))
          })
        : base(method, args)
    server.Event = [event('EV-1', '07', { title: 'Antes' })]
    announce('Event', 'EV-1')
    await flush()
    server.Event = [event('EV-1', '07', { title: 'Después' })]
    announce('Event', 'EV-1')
    await flush()
    expect(answers).toHaveLength(2)
    answers[1]()
    await flush()
    answers[0]()
    await flush()
    expect(chip('EV-1').textContent).toContain('Después')
  })
})

describe('a kept week', () => {
  it('shows with no request while nothing in it changed', async () => {
    await open()
    await press('j')
    expect(chip('EV-2')).not.toBeNull()
    expect(busy()).toBe(false)
    expect(reads()).toEqual([])
    // Only the week after the one shown is warmed.
    await quiet()
    expect(reads()).toEqual(['Event+Taller 10-19', 'tasks 10-19'])
  })

  it('that may be stale paints at once, says it is loading and is read again in its changed calendar', async () => {
    await open()
    announce('Event', 'EV-2')
    await quiet()
    calls.length = 0
    server.Event = [event('EV-1', '07'), event('EV-2', '15')]
    let answer
    const base = handler
    handler = (method, args) =>
      method.endsWith('.query')
        ? new Promise((resolve) => (answer = () => resolve(base(method, args))))
        : base(method, args)
    await press('j')
    // Monday 12 is column 0: the kept copy has it on Wednesday 14.
    expect(columnOf('EV-2')).toBe(2)
    expect(busy()).toBe(true)
    expect(reads()).toEqual(['Event 10-12'])
    answer()
    await flush()
    expect(columnOf('EV-2')).toBe(3)
    expect(busy()).toBe(false)
  })

  it('is read again when nobody was listening, or after a minute', async () => {
    await open()
    live.connected = false
    await press('j')
    expect(reads()).toEqual(['Event+Taller 10-12', 'tasks 10-12'])
    live.connected = true
    await quiet()
    // Read while disconnected: a change then would not have been heard.
    await press('k')
    await press('j')
    calls.length = 0
    await press('k')
    expect(reads()).toEqual([])
    vi.setSystemTime(Date.now() + 61_000)
    await press('j')
    expect(reads()).toEqual(['Event+Taller 10-12', 'tasks 10-12'])
  })

  it('is read again after a reconnection and after the tab was hidden', async () => {
    await open()
    for (const listener of live.reconnects) listener()
    await press('j')
    expect(reads()).toEqual(['Event+Taller 10-12', 'tasks 10-12'])
    await quiet()
    calls.length = 0
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    hidden.mockRestore()
    await press('k')
    expect(reads()).toEqual(['Event+Taller 10-05', 'tasks 10-05'])
  })

  it('is read again on the next visit, also what was still being read when the person left', async () => {
    await open()
    const answers = []
    const base = handler
    handler = (method, args) =>
      method.includes('.query')
        ? new Promise((resolve) =>
            answers.push(() => resolve(base(method, args))),
          )
        : base(method, args)
    announce('Event', 'EV-9')
    await flush()
    app.unmount()
    root.remove()
    answers.forEach((answer) => answer())
    await quiet()
    // Nothing is warmed for a page nobody is on.
    expect(reads()).toEqual(['Event 10-05'])
    handler = base
    // Someone saves while nobody listens.
    server.Event = [event('EV-1', '08'), event('EV-2', '15')]
    await open()
    expect(columnOf('EV-1')).toBe(3)
    await press('j')
    expect(reads()).toEqual(['Event+Taller 10-12', 'tasks 10-12'])
    expect(columnOf('EV-2')).toBe(3)
  })

  it('always reads again a calendar whose changes are not all announced', async () => {
    server.sources = ['Event', 'Turno', 'Taller']
    await open('/agenda?view=week&date=2026-10-07&cal=Event,Turno,Taller,tasks')
    await press('j')
    expect(reads()).toEqual(['Turno 10-12'])
  })

  it('stands no longer when the calendars shown are others', async () => {
    server.sources = ['Event', 'Turno', 'Taller']
    await open('/agenda?view=week&date=2026-10-07&cal=Event,Taller,tasks')
    await router.replace(
      '/agenda?view=week&date=2026-10-07&cal=Event,Turno,Taller,tasks',
    )
    await flush()
    expect(reads()).toEqual(['Event+Turno+Taller 10-05', 'tasks 10-05'])
    // What was on screen stays while they are read.
    expect(chip('EV-1')).not.toBeNull()
  })

  it('a return to the tab soon after a read reads nothing, unless a change came with it', async () => {
    await open()
    resync()
    await quiet()
    expect(reads()).toEqual([])
    resync(['EV-9'])
    await quiet()
    expect(reads()).toEqual(['Event+Taller 10-05', 'tasks 10-05'])
  })
})

describe('a calendar nobody announces (absences, another app’s)', () => {
  const back = async () => {
    vi.setSystemTime(Date.now() + 300_000)
    resync()
    await quiet(700)
  }

  it('is read again with the rest on a return to the tab', async () => {
    server.sources = ['Event', 'Taller', 'Redes']
    server.Redes = [event('PUB-1', '09', { source: 'Redes' })]
    await open()
    server.Redes = [event('PUB-1', '10', { source: 'Redes' })]
    await back()
    expect(reads()).toEqual(['Event+Taller+Redes 10-05', 'tasks 10-05'])
    expect(columnOf('PUB-1')).toBe(5)
  })

  it('also when it is the only one shown', async () => {
    server.sources = ['Event', 'Redes']
    server.Redes = [event('PUB-1', '09', { source: 'Redes' })]
    await open('/agenda?view=week&date=2026-10-07&cal=Redes')
    await back()
    expect(reads()).toEqual(['Redes 10-05'])
  })

  it('stays as it is when a teammate saves in another calendar', async () => {
    server.sources = ['Event', 'Redes']
    server.Redes = [event('PUB-1', '09', { source: 'Redes' })]
    await open()
    vi.setSystemTime(Date.now() + 300_000)
    announce('Event', 'EV-9')
    await quiet()
    expect(reads()).toEqual(['Event 10-05'])
    expect(chip('PUB-1')).not.toBeNull()
  })
})

describe('the Agenda after a drag', () => {
  it('writes once and reads its own calendar once, for the week on screen', async () => {
    await open()
    await dragADay('EV-1')
    expect(columnOf('EV-1')).toBe(3)
    // The echo of the page's own write.
    announce('Event', 'EV-1')
    await quiet(1400)
    expect(writes()).toEqual(['move'])
    expect(reads()).toEqual(['Event 10-05'])
    expect(columnOf('EV-1')).toBe(3)
    // The other weeks are still there to paint; this calendar is checked there.
    calls.length = 0
    await press('j')
    expect(chip('EV-2')).not.toBeNull()
    expect(reads()).toEqual(['Event 10-12'])
  })

  it('a refused move goes back with the reason; its calendar is read once', async () => {
    const base = handler
    handler = (method, args) =>
      method.endsWith('.move')
        ? {
            constraints: [
              {
                code: 'organizer_only',
                message: 'Solo Ana puede cambiarla.',
                severity: 'block',
              },
            ],
          }
        : base(method, args)
    await open()
    await dragADay('EV-1')
    expect(columnOf('EV-1')).toBe(2)
    expect(root.textContent).toContain('Solo Ana puede cambiarla.')
    await quiet(1400)
    expect(reads()).toEqual(['Event 10-05'])
  })

  it('a teammate’s save while the move is on its way leaves the event where it landed', async () => {
    let answer
    const base = handler
    handler = (method, args) =>
      method.endsWith('.move')
        ? new Promise((resolve) => (answer = () => resolve(base(method, args))))
        : base(method, args)
    await open()
    await dragADay('EV-1')
    announce('ToDo', 'TD-7')
    announce('Event', 'EV-9')
    await quiet()
    // The server still has it on Wednesday; the screen keeps the drop.
    expect(columnOf('EV-1')).toBe(3)
    expect(chip('ToDo:TD-1')).not.toBeNull()
    answer()
    await quiet(1400)
    expect(columnOf('EV-1')).toBe(3)
    expect(reads().at(-1)).toBe('Event 10-05')
  })

  it('a move to another week is gone from the kept week it left and there in the one it went to', async () => {
    await open()
    // The three weeks of 5, 12 and 19 October are kept; the month moves EV-1 two weeks on.
    await press('j')
    await quiet()
    await press('m')
    await quiet()
    const cell = (date) => root.querySelector(`[data-agenda-date="${date}"]`)
    document.elementsFromPoint = (x) => [
      cell(x < 50 ? '2026-10-07' : '2026-10-21'),
    ]
    pointer('pointerdown', 10, 10, chip('EV-1'))
    pointer('pointermove', 80, 120)
    await nextTick()
    pointer('pointerup', 80, 120)
    await quiet(1400)
    expect(writes()).toEqual(['move'])
    let hold = true
    const base = handler
    handler = (method, args) =>
      hold && method.includes('.query')
        ? new Promise(() => {})
        : base(method, args)
    calls.length = 0
    await router.replace('/agenda?view=week&date=2026-10-07')
    await flush()
    // Its old place is never painted again, answer or no answer.
    expect(chip('EV-1')).toBeNull()
    expect(chip('RO-1')).not.toBeNull()
    expect(reads()).toEqual(['Event 10-05'])
    hold = false
    await router.replace('/agenda?view=week&date=2026-10-21')
    await flush()
    expect(columnOf('EV-1')).toBe(2)
  })

  it('an order given to someone else reads Taller alone and wears the new calendar', async () => {
    await open('/agenda?view=week&date=2026-10-07&event=Taller:RO-1')
    const colour = () => chip('RO-1').style.getPropertyValue('--ag-color')
    const before = colour()
    const select = [...document.body.querySelectorAll('select')].find((el) =>
      [...el.options].some((option) => option.value === 'caro@example.test'),
    )
    select.value = 'caro@example.test'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()
    expect(colour()).not.toBe(before)
    await quiet(1400)
    expect(
      JSON.parse(calls.find(([m]) => m.endsWith('.move'))[1].resource_ids),
    ).toEqual(['caro@example.test'])
    expect(reads()).toEqual(['Taller 10-05'])
    expect(toast.success).toHaveBeenCalled()
    expect(colour()).not.toBe(before)
  })
})
