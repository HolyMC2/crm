import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import '@/uiHost'
import Agenda from '@/pages/Agenda.vue'
import { searchDock } from '@/components/ui/toolDock'
import { resetAgendaPrefsForTests } from '@/composables/useAgendaPrefs'
import { pageShortcuts, useShellKeyboard } from '@/composables/shellKeyboard'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  resetAgendaMemoryForTests,
  taskArgs,
  taskRoute,
} from '@/composables/useAgenda'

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
    'Dropdown',
    'FormControl',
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

// The pendiente writes go through fetch (usePendientes' pendientesApi): the same
// handler answers them; a thrown { status, body } is the server's refusal.
async function fetchAnswer(url, init) {
  const method = String(url).split('/api/method/')[1]
  const args = JSON.parse(init?.body || '{}')
  calls.push([method, args])
  try {
    const message = await handler(method, args)
    return { ok: true, status: 200, json: async () => ({ message }) }
  } catch (error) {
    return {
      ok: false,
      status: error?.status || 500,
      json: async () => error?.body || {},
    }
  }
}
beforeEach(() => vi.stubGlobal('fetch', vi.fn(fetchAnswer)))

// The live watch of the pendientes, captured so a spec can hand it a batch.
const live = { refetch: null }
vi.mock('@/vendor/muelle-shell/live-sync/vue', async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    useLiveWatch(hub, doctypes, refetch, options) {
      if ([doctypes].flat().includes('ToDo')) live.refetch = refetch
      return real.useLiveWatch(hub, doctypes, refetch, options)
    },
  }
})

// Agenda page walk with a mocked doco.agenda transport: week view, event card, desktop
// drag-to-select (quick create) and drag-to-reschedule, soft-conflict recovery, the month
// grid, calendars and colors, and the create form's warning override.
describe('agendaPage', () => {
  const TZ = 'America/Mexico_City'

  const event = (id, start, end, extra = {}) => ({
    id,
    source: 'Event',
    title: `Cita ${id}`,
    start,
    end,
    timeZone: TZ,
    resourceIds: ['ana@example.test'],
    status: 'Scheduled',
    version: '2026-10-05 08:00:00.000001',
    draggable: true,
    actions: [],
    canEdit: true,
    kind: 'event',
    ...extra,
  })

  // Router navigation and the drag layer's click guard settle on a macrotask.
  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0)
      else await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  // A card's calendar color, whether it is filled (coming) or tinted (already ended).
  const colorOf = (element) =>
    element.style.getPropertyValue('--ag-color') || element.style.background

  const methods = () => calls.map(([method]) => method.split('.').pop())

  const last = (name) =>
    calls.filter(([m]) => m.endsWith(`.${name}`)).at(-1)?.[1]

  let app

  let root

  async function mountAt(path, { shell = false } = {}) {
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [{ path: '/agenda', component: Agenda }],
    })
    router.push(path)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    // `shell`: the shell's keyboard listener too, as inside MuelleShell.
    app = shell
      ? createApp({
          setup() {
            useShellKeyboard({
              openPalette() {},
              openHelp() {},
              modules: ref([]),
              router,
            })
            return () => h(Agenda)
          },
        })
      : createApp(Agenda)
    app.use(router)
    app.config.globalProperties.__ = window.__
    app.mount(root)
    await flush()
    return router
  }

  // Grid geometry: a 700px-wide week (100px a day) with 48px hours from the top.
  const realRect = Element.prototype.getBoundingClientRect

  function grid() {
    Element.prototype.getBoundingClientRect = function () {
      return {
        left: 0,
        top: 0,
        right: 700,
        bottom: 1152,
        width: 700,
        height: 1152,
        x: 0,
        y: 0,
      }
    }
  }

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

  beforeEach(() => {
    calls.length = 0
    localStorage.clear()
    resetAgendaPrefsForTests()
    resetAgendaMemoryForTests()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
    window.timezone = { system: TZ }
    window.innerWidth = 1440
    window.dispatchEvent(new Event('resize'))
    handler = (method) => {
      if (method === 'crm.api.agenda.get_capabilities')
        return {
          enabled: true,
          user_time_zone: TZ,
          sources: [
            { key: 'Event', enabled: true, timeZone: TZ, canCreate: true },
            { key: 'Turno', enabled: true, timeZone: TZ, readOnly: true },
          ],
        }
      if (method.endsWith('.query'))
        return {
          timeZone: TZ,
          resources: [],
          events: [
            event('EV-1', '2026-10-07T16:00:00Z', '2026-10-07T17:00:00Z'),
          ],
        }
      if (method.endsWith('.detail'))
        return {
          ...event('EV-1', '2026-10-07T16:00:00Z', '2026-10-07T17:00:00Z'),
          organizer: { user: 'ana@example.test', name: 'Ana', me: true },
          attendees: [],
          reminders: [],
          description: '',
          repeat: { on: '', till: '' },
          visibility: 'private',
        }
      return {}
    }
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    Element.prototype.getBoundingClientRect = realRect
    document.body.innerHTML = ''
  })

  describe('Agenda page', () => {
    it('declares its t/d/w/m/l/j/k/c keys for the Alt+H sheet while it is open', async () => {
      const router = await mountAt('/agenda?view=week&date=2026-10-07')
      expect(pageShortcuts.value.contexts).toEqual([])
      expect(
        pageShortcuts.value.extra.map((s) => [s.id, s.keys.join()]),
      ).toEqual([
        ['agenda.create', 'c'],
        ['agenda.today', 't'],
        ['agenda.day', 'd'],
        ['agenda.week', 'w'],
        ['agenda.month', 'm'],
        ['agenda.list', 'l'],
        ['agenda.next', 'j'],
        ['agenda.prev', 'k'],
      ])
      // Declared keys are the ones the page answers: «d» opens the day view.
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd' }))
      await flush()
      expect(router.currentRoute.value.query.view).toBe('day')
      app.unmount()
      app = null
      expect(pageShortcuts.value.extra).toEqual([])
    })

    it('«c» inside the shell opens the event form once, without the shell’s ?create=1', async () => {
      const router = await mountAt('/agenda?view=week&date=2026-10-07', {
        shell: true,
      })
      expect(pageShortcuts.value.ids).toEqual(['create'])
      const event = new KeyboardEvent('keydown', {
        key: 'c',
        bubbles: true,
        cancelable: true,
      })
      document.body.dispatchEvent(event)
      await flush()
      expect(event.defaultPrevented).toBe(true)
      // The event form loads on first use.
      await vi.waitFor(() =>
        expect(
          document.body.querySelectorAll(
            'input[placeholder="Call, visit, delivery…"]',
          ),
        ).toHaveLength(1),
      )
      expect(router.currentRoute.value.query.create).toBeUndefined()
    })

    it('closes the event form from a click outside it, and keeps a draft until confirmed', async () => {
      await mountAt('/agenda?view=week&date=2026-10-07', { shell: true })
      const title = () =>
        document.body.querySelector(
          'input[placeholder="Call, visit, delivery…"]',
        )
      const openForm = async () => {
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'c',
            bubbles: true,
            cancelable: true,
          }),
        )
        await flush()
      }
      await openForm()
      expect(title()).not.toBeNull()
      // A pointer on the page behind the dialog dismisses a pristine form.
      pointer('pointerdown', 20, 20, document.body)
      await flush()
      expect(title()).toBeNull()

      // A draft is kept: the same pointer asks before throwing it away.
      await openForm()
      title().value = 'Visita Ana'
      title().dispatchEvent(new Event('input', { bubbles: true }))
      await flush()
      pointer('pointerdown', 20, 20, document.body)
      await flush()
      expect(title()).not.toBeNull()
      const discard = [...document.body.querySelectorAll('button')].find(
        (button) => button.textContent.trim() === 'Discard',
      )
      expect(discard).toBeTruthy()
      discard.click()
      await flush()
      expect(title()).toBeNull()
    })

    it('names the business time zone in words when the worker is in another zone', async () => {
      const business = handler
      handler = (method, args) => {
        const answer = business(method, args)
        return method === 'crm.api.agenda.get_capabilities'
          ? { ...answer, user_time_zone: 'Europe/Madrid' }
          : answer
      }
      await mountAt('/agenda?view=day&date=2026-10-07')
      const note = [...root.querySelectorAll('p')].find((p) =>
        p.textContent.includes('business time zone'),
      )
      expect(note.textContent).not.toContain(TZ)
      expect(note.textContent).toMatch(/business time zone: \S/)
    })

    it('loads only the selected calendars for the URL week', async () => {
      await mountAt('/agenda?view=week&date=2026-10-07')
      expect(methods()).toContain('get_capabilities')
      const query = last('query')
      expect(query.source).toBe('Event')
      // Monday–Sunday in the business zone.
      expect(query.start).toBe('2026-10-05T06:00:00.000Z')
      expect(calls.filter(([m]) => m.endsWith('.query'))).toHaveLength(1)
      expect(root.querySelector('[data-event-id="EV-1"]')).not.toBeNull()
    })

    it('opens the panel from a chip and loads the detail', async () => {
      const router = await mountAt('/agenda?view=week&date=2026-10-07')
      root.querySelector('[data-event-id="EV-1"]').click()
      await flush()
      expect(router.currentRoute.value.query.event).toBe('Event:EV-1')
      expect(last('detail')).toEqual({ source: 'Event', name: 'EV-1' })
      expect(document.body.textContent).toContain('Reschedule')
      expect(
        document.body.querySelector('button[aria-label="Copy link"]'),
      ).not.toBeNull()
    })

    // A source from another app (Taller: Repair Order promises) carries a goal panel: the
    // fields its provider projects and one way into the order, with the way back to Agenda.
    function externalAgenda({ detail }) {
      return (method, args) => {
        if (method === 'crm.api.agenda.get_capabilities')
          return {
            enabled: true,
            user_time_zone: TZ,
            sources: [
              {
                key: 'Event',
                enabled: true,
                timeZone: TZ,
                canCreate: true,
                canDetail: true,
              },
              {
                key: 'Taller',
                enabled: true,
                timeZone: TZ,
                label: 'Taller',
                canDetail: true,
              },
            ],
          }
        if (method.endsWith('.query')) {
          if (args.source === 'Taller')
            return {
              timeZone: TZ,
              resources: [{ id: 'tec@example.test', title: 'Andrés' }],
              events: [
                event('RO-9', '2026-10-07T17:00:00Z', '2026-10-07T17:30:00Z', {
                  source: 'Taller',
                  title: 'RO-9 · Moto G53 · Luis',
                  kind: 'taller',
                  resourceIds: ['tec@example.test'],
                  status: 'En Trabajo',
                  referenceDoctype: 'Repair Order',
                  referenceName: 'RO-9',
                }),
              ],
            }
          return {
            timeZone: TZ,
            resources: [],
            events: [
              event('EV-1', '2026-10-07T16:00:00Z', '2026-10-07T17:00:00Z'),
            ],
          }
        }
        if (method.endsWith('.detail')) return detail(args)
        return {}
      }
    }

    it('shows another app’s record fields and one way into it, with the way back', async () => {
      handler = externalAgenda({
        detail: () => ({
          id: 'RO-9',
          reference: { doctype: 'Repair Order', name: 'RO-9', label: 'RO-9' },
          url: '/taller/orders/RO-9',
          fields: [
            { label: 'Estado', value: 'En Trabajo' },
            { label: 'Técnico', value: 'Andrés' },
          ],
        }),
      })
      await mountAt('/agenda?view=week&date=2026-10-07')
      root.querySelector('[data-event-id="RO-9"]').click()
      await flush()
      expect(last('detail')).toEqual({ source: 'Taller', name: 'RO-9' })
      const fields = document.body.querySelector(
        '[data-testid="source-fields"]',
      )
      expect(fields.textContent).toContain('En Trabajo')
      expect(fields.textContent).toContain('Andrés')
      const link = document.body.querySelector(
        '[data-testid="open-source-record"]',
      )
      expect(link.textContent).toContain('Go to record')
      const href = new URL(link.getAttribute('href'), 'https://crm.invalid')
      expect(href.pathname).toBe('/taller/orders/RO-9')
      const back = new URL(
        href.searchParams.get('return_to'),
        'https://crm.invalid',
      )
      expect(back.pathname).toBe('/crm/agenda')
      expect(back.searchParams.get('date')).toBe('2026-10-07')
      expect(back.searchParams.get('event')).toBe('Taller:RO-9')
      expect(href.searchParams.get('return_label')).toBe('Agenda')
      // Event-only actions never operate another app's record.
      const buttons = [...document.body.querySelectorAll('button')].map((b) =>
        b.textContent.trim(),
      )
      expect(buttons).not.toContain('Reopen')
      expect(buttons).not.toContain('Mark as done')
      expect(buttons).not.toContain('Reschedule')
    })

    it('still opens the record when the source only names it on the event', async () => {
      // An older provider returns its flat detail (no generic panel): the event's own
      // referenceDoctype/referenceName already say where the record lives.
      handler = externalAgenda({
        detail: () => ({ id: 'RO-9', orderUrl: '/taller/orders/RO-9' }),
      })
      await mountAt('/agenda?view=week&date=2026-10-07')
      root.querySelector('[data-event-id="RO-9"]').click()
      await flush()
      expect(
        document.body.querySelector('[data-testid="source-fields"]'),
      ).toBeNull()
      const link = document.body.querySelector(
        '[data-testid="open-source-record"]',
      )
      expect(
        new URL(link.getAttribute('href'), 'https://crm.invalid').pathname,
      ).toBe('/taller/orders/RO-9')
    })

    it('an unreadable source record leaks neither fields nor a link', async () => {
      handler = externalAgenda({
        detail: () => ({
          constraints: [
            { code: 'permission', message: 'No tienes acceso a esta orden.' },
          ],
        }),
      })
      await mountAt('/agenda?view=week&date=2026-10-07')
      root.querySelector('[data-event-id="RO-9"]').click()
      await flush()
      expect(
        document.body.querySelector('[data-testid="source-fields"]'),
      ).toBeNull()
      expect(
        document.body.querySelector('[data-testid="open-source-record"]'),
      ).toBeNull()
      expect(document.body.textContent).toContain(
        'No tienes acceso a esta orden.',
      )
    })

    it('drags to a slot, offers «Schedule anyway» on a warning and resends with confirm', async () => {
      await mountAt('/agenda?view=week&date=2026-10-07')
      let moves = 0
      const base = handler
      handler = (method, args) => {
        if (method.endsWith('.move')) {
          moves++
          return moves === 1
            ? {
                constraints: [
                  {
                    code: 'overlap',
                    message: 'Ya tienes «Visita»',
                    severity: 'warn',
                  },
                ],
              }
            : event('EV-1', args.start, args.end)
        }
        return base(method, args)
      }
      grid()
      const chip = root.querySelector('.ag-event[data-event-id="EV-1"]')
      // 10:00 on Wednesday (y = 10 h × 48 px) to 10:00 on Thursday (x = day 4 of 7).
      pointer('pointerdown', 250, 480, chip)
      pointer('pointermove', 350, 480)
      await nextTick()
      expect(root.querySelector('.ag-ghost.is-move')).not.toBeNull()
      pointer('pointerup', 350, 480)
      await flush()
      const first = last('move')
      // 10:00 local (16:00Z) on Thursday; one hour long.
      expect(first).toMatchObject({
        source: 'Event',
        name: 'EV-1',
        start: '2026-10-08T16:00:00.000Z',
        end: '2026-10-08T17:00:00.000Z',
        scope: 'single',
        confirm: 0,
      })
      expect(root.textContent).toContain('Ya tienes «Visita»')
      const confirm = [...document.body.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Schedule anyway'),
      )
      confirm.click()
      await flush()
      expect(last('move')).toMatchObject({
        confirm: 1,
        start: '2026-10-08T16:00:00.000Z',
      })
      expect(moves).toBe(2)
    })

    it('opens the create form from record context and carries the link', async () => {
      const router = await mountAt(
        '/agenda?view=week&date=2026-10-07&create=1&ref_doctype=CRM%20Deal&ref_name=D-1&ref_label=Trato%20Ana&return_to=%2Fcrm%2Fdeals%2FD-1&return_label=Trato',
      )
      expect(router.currentRoute.value.query.create).toBeUndefined()
      expect(router.currentRoute.value.query.return_to).toBe('/crm/deals/D-1')
      expect(document.body.textContent).toContain('Trato Ana')
      expect(root.textContent).toContain('Back to Trato')
    })

    it('defaults to the agenda list on a phone and opens the event in a sheet', async () => {
      window.innerWidth = 390
      window.dispatchEvent(new Event('resize'))
      const router = await mountAt('/agenda?date=2026-10-07')
      expect(root.textContent).toContain('Cita EV-1')
      // The phone schedule: the date on the left, each event a pill with its time.
      const day = root.querySelector('.ag-sch__day[data-day="2026-10-07"]')
      expect(day.querySelector('.ag-sch__num').textContent.trim()).toBe('7')
      expect(
        root.querySelector('.ag-sch__day[data-day="2026-10-08"]'),
      ).toBeNull()
      expect(root.querySelector('.mc-calendar')).toBeNull()
      // Two weeks load at once on a phone.
      expect(
        Date.parse(last('query').end) - Date.parse(last('query').start),
      ).toBe(14 * 86400000)
      const row = root.querySelector('.ag-sch__pill[data-event-id="EV-1"]')
      row.click()
      await flush()
      expect(router.currentRoute.value.query.event).toBe('Event:EV-1')
      expect(document.body.textContent).toContain('Reschedule')
    })

    it('on a phone reads one range, and the end asks for more only once scrolled to', async () => {
      const observers = []
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          constructor(callback) {
            this.callback = callback
            observers.push(this)
          }
          observe(target) {
            // as a browser does: the first report comes after observe()
            setTimeout(() => this.callback([{ isIntersecting: true, target }]))
          }
          disconnect() {}
        },
      )
      // slower than the 250 ms after which the list swaps in skeleton rows
      const base = handler
      handler = (method, args) =>
        method.endsWith('.query')
          ? new Promise((resolve) =>
              setTimeout(() => resolve(base(method, args)), 300),
            )
          : base(method, args)
      vi.useFakeTimers()
      try {
        window.innerWidth = 390
        window.dispatchEvent(new Event('resize'))
        await mountAt('/agenda?view=list&date=2026-10-07')
        await vi.advanceTimersByTimeAsync(700)
        await flush()
        const days = () =>
          calls
            .filter(([method]) => method.endsWith('.query'))
            .map(
              ([, args]) =>
                (Date.parse(args.end) - Date.parse(args.start)) / 86400000,
            )
        expect(root.textContent).toContain('Cita EV-1')
        expect(new Set(days())).toEqual(new Set([14]))

        const read = days().length
        const sentinel = observers.at(-1)
        sentinel.callback([{ isIntersecting: false }])
        sentinel.callback([{ isIntersecting: true }])
        await vi.advanceTimersByTimeAsync(400)
        await flush()
        expect(days().slice(read)).not.toHaveLength(0)
        expect(new Set(days().slice(read))).toEqual(new Set([28]))
      } finally {
        vi.useRealTimers()
        vi.unstubAllGlobals()
      }
    })

    it('«Today» points at today when it is already on screen', async () => {
      const moved = []
      Element.prototype.animate = function () {
        moved.push(this.className)
        return { finished: Promise.resolve(), cancel() {} }
      }
      onTestFinished(() => delete Element.prototype.animate)
      window.innerWidth = 390
      window.dispatchEvent(new Event('resize'))
      await mountAt('/agenda')
      moved.length = 0
      root.querySelector('.ag-todaybtn').click()
      await flush()
      expect(moved).toEqual([
        root.querySelector('.is-today .ag-sch__num').className,
      ])
    })

    describe('the phone schedule says which days are free', () => {
      const free = () =>
        [...root.querySelectorAll('[data-free]')].map((row) => [
          row.dataset.free,
          ...[...row.children].map((part) => part.textContent.trim()),
        ])
      const edge = (label) =>
        [...root.querySelectorAll('.ag-sch__edge')].find(
          (button) => button.textContent.trim() === label,
        )
      const openPhone = () => {
        window.innerWidth = 390
        window.dispatchEvent(new Event('resize'))
        return mountAt('/agenda?view=list&date=2026-10-07')
      }

      it('«Show more days» and «Earlier days» move what the free days say', async () => {
        await openPhone()
        const [before] = free()
        expect(free()).toHaveLength(1)
        expect(before[0]).toBe('after')
        expect(before[1]).toMatch(/8.*20/)
        expect(before[2]).toBe('Nothing scheduled')

        edge('Show more days').click()
        await flush()
        expect(free()[0][1]).toMatch(/8.*3/)
        expect(free()[0][1]).not.toBe(before[1])

        edge('Earlier days').click()
        await flush()
        expect(free().map(([name]) => name)).toEqual(['before', 'after'])
        expect(free()[0][1]).toMatch(/30.*6/)
      })

      it('days still being read are not called free', async () => {
        await openPhone()
        const base = handler
        let answer
        handler = (method, args) =>
          method.endsWith('.query')
            ? new Promise((resolve) => {
                answer = () => resolve(base(method, args))
              })
            : base(method, args)
        edge('Show more days').click()
        await flush()
        expect(free()[0][1]).toMatch(/8.*3/)
        expect(root.querySelector('[data-free]').textContent).not.toContain(
          'Nothing scheduled',
        )
        answer()
        await flush()
        expect(free()[0][2]).toBe('Nothing scheduled')
      })

      it('pendientes that could not be read leave no day called free', async () => {
        const base = handler
        handler = (method, args) => {
          if (method === 'doco.pendientes.api.bootstrap')
            return { enabled: true }
          if (method === 'doco.pendientes.api.queue')
            return Promise.reject(new Error('down'))
          return base(method, args)
        }
        await openPhone()
        expect(root.textContent).toContain('Cita EV-1')
        expect(free()).toEqual([])
      })

      it('a calendar that could not be read leaves no day called free', async () => {
        const base = handler
        handler = (method, args) => {
          if (!method.endsWith('.query')) return base(method, args)
          return Promise.reject(new Error('down'))
        }
        await openPhone()
        expect(free()).toEqual([])
      })
    })

    const DETAIL = {
      ...event('EV-1', '2026-10-07T16:00:00Z', '2026-10-07T17:00:00Z'),
      source: 'Event',
      organizer: { user: 'ana@example.test', name: 'Ana', me: true },
      description: 'Llevar catálogo',
      location: 'Mostrador',
      attendees: [
        {
          doctype: 'User',
          name: 'luis@example.test',
          label: 'Luis',
          email: 'luis@example.test',
        },
        {
          doctype: 'Contact',
          name: '',
          label: 'guest@example.test',
          email: 'guest@example.test',
        },
      ],
      reminders: [
        { type: 'Email', before: 10, interval: 'minutes' },
        { type: 'Notification', before: 1, interval: 'hours' },
      ],
      reference: { doctype: 'CRM Deal', name: 'D-1', label: 'Trato Ana' },
      repeat: { on: '', till: '', days: [] },
      visibility: 'public',
    }
    const buttonNamed = (label) =>
      [...document.body.querySelectorAll('button')].find(
        (b) =>
          b.textContent.trim() === label ||
          b.getAttribute('aria-label') === label,
      )
    const titleInput = () =>
      document.body.querySelector('input[placeholder="Call, visit, delivery…"]')
    function type(input, value) {
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    async function saveForm() {
      document.body
        .querySelector('form')
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await flush()
    }
    function withDetail(detailFn, update = () => event('EV-1', 'a', 'b')) {
      const base = handler
      handler = (method, args) => {
        if (method.endsWith('.detail')) return detailFn(args)
        if (method.endsWith('.update')) return update(args)
        return base(method, args)
      }
    }

    it('waits for the event detail before editing and keeps every native field', async () => {
      let release
      withDetail(() => new Promise((resolve) => (release = resolve)))
      await mountAt('/agenda?view=week&date=2026-10-07&event=Event:EV-1')
      buttonNamed('Edit').click()
      await flush()
      // No form built from the bare calendar row while the detail is on its way.
      expect(titleInput()).toBeNull()
      release(DETAIL)
      await flush()
      expect(titleInput().value).toBe('Cita EV-1')
      type(titleInput(), 'Visita con catálogo')
      await saveForm()
      const payload = JSON.parse(last('update').payload)
      expect(payload.title).toBe('Visita con catálogo')
      expect(payload.description).toBe('Llevar catálogo')
      expect(payload.visibility).toBe('public')
      expect(payload.reference).toEqual({ doctype: 'CRM Deal', name: 'D-1' })
      // Untouched reminders and invitations are not rewritten.
      expect(payload.reminders ?? DETAIL.reminders).toEqual(DETAIL.reminders)
      expect('attendees' in payload).toBe(false)
    })

    it('offers a retry when the event detail fails and edits once it loads', async () => {
      let fail = true
      withDetail(() => {
        if (fail) return Promise.reject(new Error('Network down'))
        return DETAIL
      })
      await mountAt('/agenda?view=week&date=2026-10-07&event=Event:EV-1')
      buttonNamed('Edit').click()
      await flush()
      expect(titleInput()).toBeNull()
      fail = false
      const retry = [...document.body.querySelectorAll('button')].filter((b) =>
        b.textContent.includes('Try again'),
      )
      expect(retry.length).toBeGreaterThan(0)
      retry.at(-1).click()
      await flush()
      expect(titleInput()?.value).toBe('Cita EV-1')
    })

    it('ignores a detail that arrives for an event no longer selected', async () => {
      const pending = {}
      withDetail(
        ({ name }) => new Promise((resolve) => (pending[name] = resolve)),
      )
      const router = await mountAt(
        '/agenda?view=week&date=2026-10-07&event=Event:EV-1',
      )
      await router.replace({
        query: { ...router.currentRoute.value.query, event: '' },
      })
      await flush()
      expect(
        document.body.querySelector('[aria-label="Event details"]'),
      ).toBeNull()
      pending['EV-1'](DETAIL)
      await flush()
      expect(
        document.body.querySelector('[aria-label="Event details"]'),
      ).toBeNull()
    })

    it('keeps several reminders unless the worker picks another one', async () => {
      withDetail(() => DETAIL)
      await mountAt('/agenda?view=week&date=2026-10-07&event=Event:EV-1')
      buttonNamed('Edit').click()
      await flush()
      await saveForm()
      const payload = JSON.parse(last('update').payload)
      expect(payload.reminders ?? DETAIL.reminders).toEqual(DETAIL.reminders)
    })

    it('keeps email-only invitations when another attendee changes', async () => {
      withDetail(() => DETAIL)
      await mountAt('/agenda?view=week&date=2026-10-07&event=Event:EV-1')
      buttonNamed('Edit').click()
      await flush()
      document.body.querySelector('button[aria-label="Remove Luis"]').click()
      await flush()
      await saveForm()
      const payload = JSON.parse(last('update').payload)
      expect(payload.attendees).toEqual([{ email: 'guest@example.test' }])
    })

    it('resolves «series_weekday» by choosing the weekdays in the form', async () => {
      const series = {
        ...DETAIL,
        id: 'EV-1@2026-10-07',
        seriesId: 'EV-1',
        repeat: { on: 'weekly', till: '', days: ['monday', 'wednesday'] },
      }
      const base = handler
      handler = (method, args) => {
        if (method.endsWith('.query'))
          return { timeZone: TZ, resources: [], events: [series] }
        if (method.endsWith('.detail')) return series
        if (method.endsWith('.update')) {
          const payload = JSON.parse(args.payload)
          return payload.repeatDays
            ? { ...series, id: 'EV-1@2026-10-08' }
            : {
                constraints: [
                  {
                    code: 'series_weekday',
                    message: 'This series repeats on several weekdays.',
                    severity: 'block',
                  },
                ],
              }
        }
        return base(method, args)
      }
      await mountAt(
        '/agenda?view=week&date=2026-10-07&event=Event:EV-1@2026-10-07',
      )
      buttonNamed('Edit').click()
      await flush()
      await saveForm()
      expect(document.body.textContent).toContain(
        'This series repeats on several weekdays.',
      )
      buttonNamed('Edit series').click()
      await flush()
      const day = (name) =>
        document.body.querySelector(`button[data-weekday="${name}"]`)
      expect(day('monday').getAttribute('aria-pressed')).toBe('true')
      day('monday').click()
      day('thursday').click()
      await flush()
      await saveForm()
      const payload = JSON.parse(last('update').payload)
      expect(payload.repeat).toBe('weekly')
      expect(payload.repeatDays).toEqual(['wednesday', 'thursday'])
      expect(document.body.querySelector('form')).toBeNull()
    })

    it('returns to a sibling app with a plain link, and to CRM with the router', async () => {
      await mountAt(
        '/agenda?view=week&date=2026-10-07&return_to=%2Ftaller%2Forden%2FRO-1&return_label=Taller',
      )
      const back = [...root.querySelectorAll('a')].find((a) =>
        a.textContent.includes('Back to Taller'),
      )
      expect(back.getAttribute('href')).toBe('/taller/orden/RO-1')
      app.unmount()
      root.remove()
      await mountAt(
        '/agenda?view=week&date=2026-10-07&return_to=%2Fcrm%2Fdeals%2FD-1&return_label=Trato',
      )
      const crm = [...root.querySelectorAll('a')].find((a) =>
        a.textContent.includes('Back to Trato'),
      )
      expect(crm.getAttribute('href')).toBe('/crm/deals/D-1')
    })

    it('draws the month from one query and drags a chip to another day', async () => {
      await mountAt('/agenda?view=month&date=2026-10-07')
      const queries = calls.filter(([m]) => m.endsWith('.query'))
      expect(queries).toHaveLength(1)
      // Monday 28 Sep to Sunday 8 Nov in the business zone.
      expect(queries[0][1].start).toBe('2026-09-28T06:00:00.000Z')
      expect(queries[0][1].end).toBe('2026-11-09T06:00:00.000Z')
      const chip = root.querySelector('.ag-month__item[data-event-id="EV-1"]')
      expect(chip).not.toBeNull()
      let moved = null
      const base = handler
      handler = (method, args) => {
        if (method.endsWith('.move')) {
          moved = args
          return event('EV-1', args.start, args.end)
        }
        return base(method, args)
      }
      const cell = (date) => root.querySelector(`[data-agenda-date="${date}"]`)
      document.elementsFromPoint = (x) => [
        cell(x < 50 ? '2026-10-07' : '2026-10-21'),
      ]
      pointer('pointerdown', 10, 10, chip)
      pointer('pointermove', 80, 120)
      await nextTick()
      expect(root.querySelector('.ag-month__ghost')).not.toBeNull()
      pointer('pointerup', 80, 120)
      await flush()
      expect(moved).toMatchObject({
        name: 'EV-1',
        start: '2026-10-21T16:00:00.000Z',
        end: '2026-10-21T17:00:00.000Z',
        scope: 'single',
        confirm: 0,
      })
    })

    it('creates on the clicked month day and opens a day from its number', async () => {
      const router = await mountAt('/agenda?view=month&date=2026-10-07')
      const day = root.querySelector('[data-agenda-date="2026-10-15"]')
      document.elementsFromPoint = () => [day]
      pointer('pointerdown', 10, 10, day)
      pointer('pointerup', 10, 10)
      await flush()
      expect(
        document.body.querySelector('input[placeholder="Add title"]'),
      ).not.toBeNull()
      root
        .querySelector(
          '[data-agenda-date="2026-10-16"] button[aria-label^="Open"]',
        )
        .click()
      await flush()
      expect(router.currentRoute.value.query).toMatchObject({
        view: 'day',
        date: '2026-10-16',
      })
    })

    it('on a phone fills the month with colored chips and a tapped day opens it', async () => {
      window.innerWidth = 390
      window.dispatchEvent(new Event('resize'))
      const router = await mountAt('/agenda?view=month&date=2026-10-01')
      const chip = root.querySelector('.ag-month__chip')
      expect(chip.textContent).toContain('Cita EV-1')
      expect(colorOf(chip)).toMatch(/#039be5|rgb\(3, 155, 229\)/)
      root.querySelector('.ag-month [data-day="2026-10-07"]').click()
      await flush()
      expect(router.currentRoute.value.query).toMatchObject({
        view: 'day',
        date: '2026-10-07',
      })
    })

    it('on a phone the drawer lists the views and the title opens a month strip', async () => {
      // a picked month opens on its 1st and the current month on today: pin the clock so
      // December is not «now»
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-10-15T18:00:00Z'),
      })
      onTestFinished(() => vi.useRealTimers())
      window.innerWidth = 390
      window.dispatchEvent(new Event('resize'))
      const router = await mountAt('/agenda?view=month&date=2026-10-07')
      expect(root.querySelector('.ag-ptitle').textContent).toContain('October')
      root.querySelector('.ag-ptitle').click()
      await flush()
      const months = [...root.querySelectorAll('.ag-strip__month')]
      months.find((b) => b.dataset.month === '2026-12').click()
      await flush()
      expect(router.currentRoute.value.query.date).toBe('2026-12-01')
      // ☰ is «Vistas y calendarios» (Google Calendar's drawer), not app navigation.
      root.querySelector('button[aria-label="Views and calendars"]').click()
      await flush()
      const views = [...document.body.querySelectorAll('.ag-drawer__item')]
      expect(views.map((b) => b.textContent.trim())).toEqual(
        expect.arrayContaining([
          'Schedule view',
          'Day',
          '3 days',
          'Week',
          'Month',
        ]),
      )
      views.find((b) => b.textContent.trim() === '3 days').click()
      await flush()
      expect(router.currentRoute.value.query.view).toBe('3day')
      expect(root.querySelectorAll('.ag-tg__dayhead')).toHaveLength(3)
      // The drawer slides away (its leave transition) once a view is picked.
      await new Promise((resolve) => setTimeout(resolve, 320))
      expect(document.body.querySelector('.ag-drawer')).toBeNull()
    })

    it('gives every doctor and technician their own calendar to filter by', async () => {
      const base = handler
      handler = (method, args) => {
        if (method === 'crm.api.agenda.get_capabilities')
          return {
            enabled: true,
            user_time_zone: TZ,
            sources: [
              { key: 'Event', enabled: true, timeZone: TZ, canCreate: true },
              { key: 'Patient Appointment', enabled: true, timeZone: TZ },
              { key: 'Taller', enabled: true, timeZone: TZ, label: 'Taller' },
            ],
          }
        if (method.endsWith('.query') && args.source === 'Patient Appointment')
          return {
            timeZone: TZ,
            resources: [
              { id: 'DR-1', title: 'Dra. Ruiz', timeZone: TZ },
              { id: 'DR-2', title: 'Dr. Soto', timeZone: TZ },
            ],
            events: [
              {
                ...event(
                  'PA-1',
                  '2026-10-07T15:00:00Z',
                  '2026-10-07T15:30:00Z',
                ),
                source: 'Patient Appointment',
                title: 'Consulta Luis',
                resourceIds: ['DR-1'],
                appointmentTypeColor: '#d50000',
              },
              {
                ...event(
                  'PA-2',
                  '2026-10-08T15:00:00Z',
                  '2026-10-08T15:30:00Z',
                ),
                source: 'Patient Appointment',
                title: 'Consulta Eva',
                resourceIds: ['DR-2'],
              },
            ],
          }
        if (method.endsWith('.query') && args.source === 'Taller')
          return {
            timeZone: TZ,
            resources: [
              { id: 'beto@example.test', title: 'Beto', timeZone: TZ },
              { id: '__unassigned__', title: 'Sin asignar', timeZone: TZ },
            ],
            events: [
              {
                ...event(
                  'RO-9',
                  '2026-10-09T18:00:00Z',
                  '2026-10-09T18:30:00Z',
                ),
                source: 'Taller',
                title: 'RO-9 · iPhone 13',
                resourceIds: ['beto@example.test'],
                kind: 'taller',
              },
            ],
          }
        return base(method, args)
      }
      await mountAt('/agenda?view=week&date=2026-10-07')
      // Doctors start hidden (a team calendar); the workshop shows.
      expect(
        calls.some(([m, a]) => m.endsWith('.query') && a.source === 'Taller'),
      ).toBe(true)
      expect(
        calls.some(
          ([m, a]) =>
            m.endsWith('.query') && a.source === 'Patient Appointment',
        ),
      ).toBe(false)
      const side = () => root.querySelector('.ag-sidebar')
      expect(side().textContent).toContain('Technicians')
      expect(side().textContent).toContain('Beto')
      expect(side().textContent).toContain('Unassigned')
      expect(root.querySelector('[data-event-id="RO-9"]')).not.toBeNull()

      // Turn the doctors on: each doctor is a calendar with their own color.
      const groupBox = [
        ...side().querySelectorAll('.ag-side__groupcheck'),
      ].find((el) => el.getAttribute('aria-label').includes('Doctors'))
      groupBox.click()
      await flush()
      expect(side().textContent).toContain('Dra. Ruiz')
      expect(side().textContent).toContain('Dr. Soto')
      const ruiz = root.querySelector('.ag-event[data-event-id="PA-1"]')
      const soto = root.querySelector('.ag-event[data-event-id="PA-2"]')
      expect(ruiz).not.toBeNull()
      expect(soto).not.toBeNull()
      // The doctor's color, not the appointment type's, names whose visit it is.
      expect(colorOf(ruiz)).not.toMatch(/#d50000|rgb\(213, 0, 0\)/)
      expect(colorOf(ruiz)).not.toBe(colorOf(soto))

      // Hide one doctor: their visits leave, the other's stay, nothing reloads.
      // (Counted on the range on screen: the next and previous ranges load in
      // the background on their own timer.)
      const shown = calls.find(([m]) => m.endsWith('.query'))[1].start
      const viewQueries = () =>
        calls.filter(([m, a]) => m.endsWith('.query') && a.start === shown)
          .length
      const queries = viewQueries()
      const sotoBox = [...side().querySelectorAll('.ag-side__label')]
        .find((el) => el.textContent.includes('Dr. Soto'))
        .querySelector('input')
      sotoBox.dispatchEvent(new Event('change'))
      await flush()
      expect(root.querySelector('[data-event-id="PA-2"]')).toBeNull()
      expect(root.querySelector('[data-event-id="PA-1"]')).not.toBeNull()
      expect(viewQueries()).toBe(queries)

      // Hand Dra. Ruiz's visit to Dr. Soto from its card.
      root.querySelector('.ag-event[data-event-id="PA-1"]').click()
      await flush()
      const select = document.body.querySelector(
        'select[aria-label="Assigned to"]',
      )
      expect([...select.options].map((o) => o.textContent.trim())).toEqual([
        'Dra. Ruiz',
        'Dr. Soto',
      ])
      select.value = 'DR-2'
      select.dispatchEvent(new Event('change'))
      // Said at the tap, before the move answers.
      expect(toast.success.mock.lastCall[0]).toBe('Assigned to Dr. Soto')
      await flush()
      expect(last('move')).toMatchObject({
        source: 'Patient Appointment',
        name: 'PA-1',
        resource_ids: JSON.stringify(['DR-2']),
        start: '2026-10-07T15:00:00Z',
      })

      // The doctors stay listed after a reload, before their calendars answer.
      app.unmount()
      root.remove()
      resetAgendaPrefsForTests()
      resetAgendaMemoryForTests()
      await mountAt('/agenda?view=week&date=2026-10-07')
      expect(root.querySelector('.ag-sidebar').textContent).toContain(
        'Dr. Soto',
      )
      expect(root.querySelector('[data-event-id="PA-2"]')).toBeNull()
      expect(root.querySelector('[data-event-id="PA-1"]')).not.toBeNull()
    })

    it('drag-selects a time range, draws it in the calendar color and saves from the quick card', async () => {
      await mountAt('/agenda?view=week&date=2026-10-07')
      grid()
      const column = root.querySelector('.ag-tg__col[data-date="2026-10-08"]')
      pointer('pointerdown', 350, 14 * 48 + 5, column)
      pointer('pointermove', 350, 15 * 48)
      pointer('pointermove', 350, 16 * 48 - 2)
      await nextTick()
      const ghost = root.querySelector('.ag-ghost')
      expect(ghost).not.toBeNull()
      expect(ghost.style.background).toMatch(/#039be5|rgb\(3, 155, 229\)/)
      expect(ghost.textContent).toContain('2 h')
      pointer('pointerup', 350, 16 * 48 - 2)
      await flush()
      // The range stays drawn while the quick card is open.
      expect(root.querySelector('.ag-ghost')).not.toBeNull()
      const title = document.body.querySelector(
        'input[placeholder="Add title"]',
      )
      title.value = 'Entrega Ana'
      title.dispatchEvent(new Event('input', { bubbles: true }))
      document.body.querySelector('[aria-label="Tomato"]').click()
      await flush()
      document.body
        .querySelector('form.ag-qc')
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await flush()
      const payload = JSON.parse(last('create').payload)
      expect(payload).toMatchObject({
        title: 'Entrega Ana',
        start: '2026-10-08T20:00:00.000Z',
        end: '2026-10-08T22:00:00.000Z',
        allDay: false,
        color: '#d50000',
      })
    })

    it('a click on an empty slot opens the quick card with the default length', async () => {
      await mountAt('/agenda?view=day&date=2026-10-07')
      grid()
      const column = root.querySelector('.ag-tg__col[data-date="2026-10-07"]')
      pointer('pointerdown', 50, 9 * 48 + 2, column)
      pointer('pointerup', 50, 9 * 48 + 2)
      await flush()
      const inputs = [
        ...document.body.querySelectorAll('.ag-qc input[type="time"]'),
      ]
      expect(inputs.map((input) => input.value)).toEqual(['09:00', '10:00'])
    })

    it('colors events by calendar and shows another calendar when it is turned on', async () => {
      await mountAt('/agenda?view=week&date=2026-10-07')
      expect(
        calls.filter(([m, a]) => m.endsWith('.query') && a.source === 'Turno'),
      ).toHaveLength(0)
      const chip = root.querySelector('.ag-event[data-event-id="EV-1"]')
      expect(colorOf(chip)).toMatch(/#039be5|rgb\(3, 155, 229\)/)
      const turnos = [...root.querySelectorAll('.ag-side__label')].find(
        (label) => label.textContent.includes('Shifts'),
      )
      turnos.querySelector('input').dispatchEvent(new Event('change'))
      await flush()
      expect(
        calls.filter(([m, a]) => m.endsWith('.query') && a.source === 'Turno'),
      ).toHaveLength(1)
      expect(
        JSON.parse(localStorage.getItem('muelle.agenda.prefs:me')).hidden,
      ).not.toContain('Turno')
    })

    it('shows my pendientes as tasks and marks one done from its card', async () => {
      const base = handler
      handler = (method, args) => {
        if (method === 'doco.pendientes.api.bootstrap') return { enabled: true }
        if (method === 'doco.pendientes.api.queue')
          return {
            rows:
              args.segment === 'range'
                ? [
                    {
                      doctype: 'ToDo',
                      name: 'TD-1',
                      date: '2026-10-08',
                      description: 'Llamar a Ana',
                      status: 'Open',
                      modified: 'm1',
                    },
                  ]
                : [],
          }
        if (method === 'doco.pendientes.api.complete')
          return { doctype: 'ToDo', name: 'TD-1' }
        return base(method, args)
      }
      await mountAt('/agenda?view=week&date=2026-10-07')
      const bar = root.querySelector('.ag-bar[data-event-id="ToDo:TD-1"]')
      expect(bar.textContent).toContain('Llamar a Ana')
      bar.click()
      await flush()
      buttonNamed('Mark as done').click()
      await flush()
      expect(last('complete')).toMatchObject({
        doctype: 'ToDo',
        name: 'TD-1',
        modified: 'm1',
      })
    })

    it('switches views from the menu and keyboard, and keeps them in the URL', async () => {
      const router = await mountAt('/agenda?view=week&date=2026-10-07')
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }))
      await flush()
      expect(router.currentRoute.value.query.view).toBe('month')
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }))
      await flush()
      expect(router.currentRoute.value.query.view).toBe('4day')
      expect(root.querySelectorAll('.ag-tg__col')).toHaveLength(4)
    })

    it('finds an event by title on any date and opens it on its day', async () => {
      const base = handler
      handler = (method, args) => {
        if (method === 'crm.api.agenda.search')
          return {
            timeZone: TZ,
            results: [
              {
                id: 'EV-9',
                source: 'Event',
                kind: 'event',
                title: 'Congreso dental',
                start: '2026-11-20T15:00:00Z',
                end: '2026-11-20T16:00:00Z',
                timeZone: TZ,
                color: '#8e24aa',
                resourceIds: [],
              },
            ],
          }
        return base(method, args)
      }
      const router = await mountAt('/agenda?view=week&date=2026-10-07')
      root.querySelector('button[aria-label="Search in the agenda"]').click()
      await flush()
      const input = root.querySelector(
        'input[aria-label="Search in the agenda"]',
      )
      input.value = 'congreso'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await vi.waitFor(() => {
        expect(root.querySelectorAll('.ag-search__row')).toHaveLength(1)
      })
      expect(last('search')).toMatchObject({
        q: 'congreso',
      })
      ;[...root.querySelectorAll('.ag-search__row')][0].click()
      await flush()
      expect(router.currentRoute.value.query).toMatchObject({
        date: '2026-11-20',
        event: 'Event:EV-9',
      })
    })

    it('on a phone removes the top-bar magnifier and docks search into the command bar', async () => {
      const panel = document.createElement('div')
      panel.id = 'shell-page-panel'
      const bar = document.createElement('div')
      const tools = document.createElement('div')
      tools.id = 'shell-page-tools'
      bar.appendChild(tools)
      document.body.appendChild(panel)
      document.body.appendChild(bar)
      searchDock.value = true
      onTestFinished(() => {
        searchDock.value = false
        panel.remove()
        bar.remove()
      })

      window.innerWidth = 390
      window.dispatchEvent(new Event('resize'))
      const base = handler
      handler = (method, args) => {
        if (method === 'crm.api.agenda.search')
          return {
            timeZone: TZ,
            results: [
              {
                id: 'RO-0042',
                source: 'Taller',
                kind: 'taller',
                title: 'RO-0042 · iPhone 13 · María López',
                start: '2026-11-20T03:00:00Z',
                end: '2026-11-20T03:30:00Z',
                timeZone: TZ,
                resourceIds: ['tec@example.com'],
              },
            ],
          }
        return base(method, args)
      }

      const router = await mountAt('/agenda?view=list&date=2026-10-07')
      const ptop = root.querySelector('.ag-ptop')
      expect(ptop).not.toBeNull()
      expect(ptop.querySelector('.lucide-search')).toBeNull()
      const input = tools.querySelector('input[data-agenda-search-input]')
      expect(input).not.toBeNull()
      input.dispatchEvent(new Event('focus'))
      input.value = 'lopez maria'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await vi.waitFor(() => {
        expect(panel.querySelectorAll('.ag-search__row')).toHaveLength(1)
      })
      panel.querySelector('.ag-search__row').click()
      await flush()
      // 03:00Z is 21:00 on the previous civil day in America/Mexico_City.
      expect(router.currentRoute.value.query).toMatchObject({
        date: '2026-11-19',
        event: 'Taller:RO-0042',
      })
    })

    it('a phone «+» opens the quick sheet on the viewed day, past what is busy', async () => {
      window.innerWidth = 390
      window.dispatchEvent(new Event('resize'))
      await mountAt('/agenda?view=day&date=2026-10-07')
      handler = ((base) => (method, args) =>
        method.endsWith('.query')
          ? {
              timeZone: TZ,
              resources: [],
              events: [
                event('EV-1', '2026-10-07T15:30:00Z', '2026-10-07T17:00:00Z'),
              ],
            }
          : base(method, args))(handler)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }))
      await flush()
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j' }))
      await flush()
      document.body.querySelector('.ag-fab').click()
      await flush()
      // The quick card, not the full form.
      expect(document.body.querySelector('.ag-qc.is-phone')).not.toBeNull()
      expect(
        document.body.querySelector(
          'input[placeholder="Call, visit, delivery…"]',
        ),
      ).toBeNull()
      const times = [
        ...document.body.querySelectorAll('.ag-qc input[type="time"]'),
      ].map((input) => input.value)
      expect(times).toEqual(['11:00', '12:00'])
      expect(
        document.body.querySelector('.ag-qc input[type="date"]').value,
      ).toBe('2026-10-07')
    })

    it('draws a quick-saved event at once and reopens the card when it is refused', async () => {
      let answer
      const base = handler
      handler = (method, args) =>
        method.endsWith('.create')
          ? new Promise((resolve) => (answer = resolve))
          : base(method, args)
      grid()
      await mountAt('/agenda?view=week&date=2026-10-07')
      const column = root.querySelector('.ag-tg__col[data-date="2026-10-08"]')
      pointer('pointerdown', 150, 480, column)
      pointer('pointerup', 150, 480)
      await flush()
      const title = document.body.querySelector('.ag-qc__title')
      title.value = 'Visita a Rosa'
      title.dispatchEvent(new Event('input'))
      document.body.querySelector('.ag-qc').requestSubmit()
      await flush()
      // Closed and drawn before the server answers.
      expect(document.body.querySelector('.ag-qc')).toBeNull()
      const drawn = [...root.querySelectorAll('.ag-event.is-pending')]
      expect(drawn.map((row) => row.textContent)).toEqual([
        expect.stringContaining('Visita a Rosa'),
      ])
      answer({
        constraints: [
          {
            code: 'overlap',
            message: 'Ya tienes algo a esa hora.',
            severity: 'warn',
          },
        ],
      })
      await flush()
      expect(root.querySelector('.ag-event.is-pending')).toBeNull()
      expect(document.body.querySelector('.ag-qc__title').value).toBe(
        'Visita a Rosa',
      )
      expect(document.body.textContent).toContain('Ya tienes algo a esa hora.')
    })

    it('reaches the guest from the card and offers a follow-up once it is done', async () => {
      const base = handler
      let release
      handler = (method, args) => {
        if (method.endsWith('.detail'))
          return {
            ...base(method, args),
            attendees: [
              {
                doctype: 'Contact',
                name: 'CT-1',
                label: 'Rosa Pérez',
                email: '',
              },
            ],
            reference: { doctype: 'CRM Deal', name: 'D-1', label: 'Minisplit' },
          }
        if (method === 'frappe.client.get_value')
          return args.doctype === 'Contact'
            ? { mobile_no: '+52 669 123 4567', full_name: 'Rosa Pérez' }
            : {}
        if (method.endsWith('.set_status'))
          return new Promise((resolve) => (release = resolve))
        const value = base(method, args)
        // Once the server took it, the agenda reads it back as done.
        if (finished && method.endsWith('.query'))
          return {
            ...value,
            events: value.events.map((row) => ({ ...row, status: 'Done' })),
          }
        if (finished && method.endsWith('.detail'))
          return { ...value, status: 'Done' }
        return value
      }
      let finished = false
      await mountAt('/agenda?view=week&date=2026-10-07&event=Event:EV-1')
      await flush()
      const card = document.body
      expect(
        card.querySelector('[data-testid="event-record"]').textContent,
      ).toContain('Minisplit')
      expect(
        card.querySelector('[data-reach="call"]').getAttribute('href'),
      ).toBe('tel:+526691234567')
      expect(
        card.querySelector('[data-reach="whatsapp"]').getAttribute('href'),
      ).toMatch(/^https:\/\/wa\.me\/526691234567/)
      // Mark it done (first or second button, whether it already ended or not).
      const done = [...card.querySelectorAll('button')].find(
        (button) => button.textContent.trim() === 'Mark as done',
      )
      done.click()
      await flush()
      // Optimistic: done before the server answers, with the follow-up ready.
      expect(
        card.querySelector('[data-testid="event-follow-up"]'),
      ).not.toBeNull()
      finished = true
      release({
        ...event('EV-1', '2026-10-07T16:00:00Z', '2026-10-07T17:00:00Z'),
        status: 'Done',
      })
      await flush()
      card.querySelector('[data-testid="event-follow-up"]').click()
      await flush()
      // A week later, same time, same person and record.
      expect(document.body.querySelector('.ag-qc__title').value).toBe(
        'Follow-up: Cita EV-1',
      )
      expect(
        document.body.querySelector('.ag-qc input[type="date"]').value,
      ).toBe('2026-10-14')
      expect(
        document.body.querySelector('[data-testid="quick-guests"]').textContent,
      ).toContain('Rosa Pérez')
    })

    it('puts the card back when marking it done is refused', async () => {
      const base = handler
      handler = (method, args) =>
        method.endsWith('.set_status')
          ? {
              constraints: [
                {
                  code: 'stale_version',
                  message: 'Cambió.',
                  severity: 'block',
                },
              ],
            }
          : base(method, args)
      await mountAt('/agenda?view=week&date=2026-10-07&event=Event:EV-1')
      await flush()
      const done = [...document.body.querySelectorAll('button')].find(
        (button) => button.textContent.trim() === 'Mark as done',
      )
      done.click()
      await flush()
      expect(
        root.querySelector('.ag-event[data-event-id="EV-1"]').className,
      ).not.toContain('is-done')
      expect(document.body.textContent).toContain('Cambió.')
    })
  })

  // Every tap answers on screen before its write: a pendiente through the shared
  // pendiente actions (fila=0), events, citas and the forms on the same queue,
  // with one quiet read of the range after a run of taps.
  describe('Agenda answers at the tap', () => {
    const todo = (name, extra = {}) => ({
      doctype: 'ToDo',
      name,
      date: '2026-10-08',
      description: `Pendiente ${name}`,
      status: 'Open',
      modified: `m-${name}`,
      ...extra,
    })
    let rows
    const tapButton = (label) =>
      [...document.body.querySelectorAll('button')].find(
        (b) =>
          b.textContent.trim() === label ||
          b.getAttribute('aria-label') === label,
      )
    const bar = (name) =>
      root.querySelector(`.ag-bar[data-event-id="ToDo:${name}"]`)
    // Reads of the week on screen (Monday 5 to Sunday 11 October).
    const weekReads = () =>
      calls.filter(
        ([method, args]) =>
          method === 'doco.pendientes.api.queue' &&
          args.segment === 'range' &&
          args.date_from === '2026-10-05',
      ).length
    const conflict = () => ({
      status: 417,
      body: {
        exc_type: 'TimestampMismatchError',
        _server_messages: JSON.stringify([
          JSON.stringify({
            message:
              'El pendiente cambió. Actualiza antes de volver a guardar.',
          }),
        ]),
      },
    })

    beforeEach(() => {
      rows = [todo('TD-1'), todo('TD-2', { time: '10:00' })]
      const base = handler
      handler = (method, args) => {
        if (method === 'doco.pendientes.api.bootstrap') return { enabled: true }
        if (method === 'doco.pendientes.api.queue')
          return { rows: args.segment === 'range' ? rows : [] }
        return base(method, args)
      }
    })

    it('«Mark as done» and «Reopen» answer before their writes, which go one after the other', async () => {
      const answers = []
      const base = handler
      handler = (method, args) =>
        ['complete', 'reopen'].includes(method.split('.').pop()) &&
        method.startsWith('doco.pendientes')
          ? new Promise((resolve) =>
              answers.push(() =>
                resolve({
                  row: {
                    doctype: 'ToDo',
                    name: 'TD-1',
                    modified: `${args.modified}+`,
                  },
                }),
              ),
            )
          : base(method, args)
      await mountAt('/agenda?view=week&date=2026-10-07&event=tasks:ToDo:TD-1')
      tapButton('Mark as done').click()
      await nextTick()
      // Done on the calendar and in the panel while the server has not answered.
      expect(bar('TD-1').className).toContain('is-done')
      expect(tapButton('Reopen')).toBeTruthy()
      await flush()
      expect(last('complete')).toMatchObject({
        doctype: 'ToDo',
        name: 'TD-1',
        modified: 'm-TD-1',
        fila: 0,
      })
      tapButton('Reopen').click()
      await nextTick()
      expect(bar('TD-1').className).not.toContain('is-done')
      expect(tapButton('Mark as done')).toBeTruthy()
      await flush()
      // «Reabrir» waits for «Hecha» and goes with the version it left.
      expect(last('reopen')).toBeUndefined()
      answers.shift()()
      await flush()
      expect(last('reopen')).toMatchObject({
        name: 'TD-1',
        modified: 'm-TD-1+',
        fila: 0,
      })
    })

    it('a refused «Mark as done» puts the pendiente back with the reason in its panel', async () => {
      let refuse
      const base = handler
      handler = (method, args) =>
        method === 'doco.pendientes.api.complete'
          ? new Promise(
              (resolve, reject) => (refuse = () => reject(conflict())),
            )
          : base(method, args)
      await mountAt('/agenda?view=week&date=2026-10-07&event=tasks:ToDo:TD-1')
      tapButton('Mark as done').click()
      await flush()
      expect(bar('TD-1').className).toContain('is-done')
      refuse()
      await flush()
      expect(bar('TD-1').className).not.toContain('is-done')
      expect(document.body.textContent).toContain(
        'El pendiente cambió. Actualiza antes de volver a guardar.',
      )
      // One filled button: the guard's way out; the task's own goes tonal.
      expect(tapButton('Refresh agenda').dataset.kitButton).toBe('solid')
      expect(tapButton('Mark as done').dataset.kitButton).toBe('subtle')
    })

    it('a «Mark as done» refused for lack of access shows the reason alone', async () => {
      let refuse
      const base = handler
      handler = (method, args) =>
        method === 'doco.pendientes.api.complete'
          ? new Promise(
              (resolve, reject) =>
                (refuse = () =>
                  reject({
                    status: 403,
                    body: {
                      exc_type: 'PermissionError',
                      _server_messages: JSON.stringify([
                        JSON.stringify({
                          message: 'Solo quien lo tiene asignado lo cierra.',
                        }),
                      ]),
                    },
                  })),
            )
          : base(method, args)
      await mountAt('/agenda?view=week&date=2026-10-07&event=tasks:ToDo:TD-1')
      tapButton('Mark as done').click()
      await flush()
      refuse()
      await flush()
      expect(bar('TD-1').className).not.toContain('is-done')
      expect(document.body.textContent).toContain(
        'Solo quien lo tiene asignado lo cierra.',
      )
      // Reloading cannot grant access: no way out but «Dismiss».
      expect(tapButton('Refresh agenda')).toBeUndefined()
      expect(tapButton('Dismiss')).toBeTruthy()
    })

    it('a lost answer to «Mark as done» offers «Retry» in a toast, which sends the same request', async () => {
      let online = false
      vi.stubGlobal(
        'fetch',
        vi.fn((url, init) => {
          if (online || !String(url).endsWith('.complete'))
            return fetchAnswer(url, init)
          calls.push([
            'doco.pendientes.api.complete',
            JSON.parse(init?.body || '{}'),
          ])
          return Promise.reject(new TypeError('Failed to fetch'))
        }),
      )
      await mountAt('/agenda?view=week&date=2026-10-07&event=tasks:ToDo:TD-1')
      tapButton('Mark as done').click()
      await flush()
      const first = last('complete')
      // Put back, and nothing in the panel claims the write was refused.
      expect(bar('TD-1').className).not.toContain('is-done')
      expect(document.body.textContent).not.toContain(
        'We could not save this change',
      )
      const [, options] = toast.error.mock.lastCall
      expect(options.action.label).toBe('Retry')
      online = true
      options.action.onClick()
      await flush()
      expect(bar('TD-1').className).toContain('is-done')
      expect(
        calls.filter(([method]) => method === 'doco.pendientes.api.complete'),
      ).toHaveLength(2)
      expect(last('complete')).toEqual(first)
    })

    it('«Undo» in the «Marked as done» toast skips its own echo too', async () => {
      await mountAt('/agenda?view=week&date=2026-10-07&event=tasks:ToDo:TD-1')
      tapButton('Mark as done').click()
      await flush()
      const [words, options] = toast.success.mock.lastCall
      expect(words).toBe('Marked as done')
      // Past the tap's own moment: the Undo's write opens its own.
      vi.useFakeTimers({ toFake: ['Date'] })
      onTestFinished(() => vi.useRealTimers())
      vi.setSystemTime(Date.now() + 5000)
      const echo = { names: ['TD-1'], full: false, reason: 'change' }
      expect(live.refetch(echo)).not.toBe(true)
      options.action.onClick()
      expect(live.refetch(echo)).toBe(true)
      await flush()
      expect(last('reopen')).toMatchObject({ name: 'TD-1', fila: 0 })
    })

    it('a dragged pendiente stays where it landed while its move saves', async () => {
      let answer
      const base = handler
      handler = (method, args) => {
        if (method !== 'doco.pendientes.api.update') return base(method, args)
        return new Promise((resolve) => {
          answer = () => {
            rows = [todo('TD-1'), todo('TD-2', { ...args.values })]
            resolve({ row: { doctype: 'ToDo', name: 'TD-2', modified: 'm2' } })
          }
        })
      }
      grid()
      await mountAt('/agenda?view=week&date=2026-10-07')
      const chip = () =>
        root.querySelector('.ag-event[data-event-id="ToDo:TD-2"]')
      // 10:00 on Thursday (x = day 4 of 7, y = 10 h × 48 px), one hour later.
      expect(chip().style.top).toBe('480px')
      pointer('pointerdown', 350, 485, chip())
      pointer('pointermove', 350, 533)
      await nextTick()
      pointer('pointerup', 350, 533)
      await nextTick()
      expect(chip().style.top).toBe('528px')
      await flush()
      expect(last('update')).toMatchObject({
        name: 'TD-2',
        values: { date: '2026-10-08', time: '11:00' },
        fila: 0,
      })
      expect(chip().style.top).toBe('528px')
      answer()
      await flush()
      expect(chip().style.top).toBe('528px')
    })

    it('a timed pendiente moved to another day of the month keeps its hour', async () => {
      await mountAt('/agenda?view=month&date=2026-10-07')
      const cell = (date) => root.querySelector(`[data-agenda-date="${date}"]`)
      const chip = () =>
        root.querySelector('.ag-month__item[data-event-id="ToDo:TD-2"]')
      const week = (date) => cell(date).closest('.ag-month__week')
      expect(week('2026-10-08').contains(chip())).toBe(true)
      document.elementsFromPoint = (x) => [
        cell(x < 50 ? '2026-10-08' : '2026-10-21'),
      ]
      pointer('pointerdown', 10, 10, chip())
      pointer('pointermove', 80, 120)
      await nextTick()
      pointer('pointerup', 80, 120)
      await nextTick()
      // On its new day at once, before the editor's writer answers.
      expect(week('2026-10-21').contains(chip())).toBe(true)
      await flush()
      expect(last('update')).toMatchObject({
        doctype: 'ToDo',
        name: 'TD-2',
        values: { date: '2026-10-21' },
        fila: 0,
      })
    })

    it('a run of three taps reads the week once; its own echo reads nothing, a teammate’s change does', async () => {
      vi.useFakeTimers()
      try {
        await mountAt('/agenda?view=week&date=2026-10-07&event=tasks:ToDo:TD-1')
        // The neighbours' prefetch settles first.
        await vi.advanceTimersByTimeAsync(600)
        await flush()
        const before = weekReads()
        const neighbours = calls.length
        tapButton('Mark as done').click()
        await flush()
        tapButton('Reopen').click()
        await flush()
        tapButton('Mark as done').click()
        await flush()
        expect(
          calls.filter(([method]) => method === 'doco.pendientes.api.complete'),
        ).toHaveLength(2)
        // The echo of this page's own write.
        expect(
          live.refetch({ names: ['TD-1'], full: false, reason: 'change' }),
        ).toBe(true)
        await flush()
        expect(weekReads()).toBe(before)
        await vi.advanceTimersByTimeAsync(1000)
        await flush()
        expect(weekReads()).toBe(before + 1)
        // Only the week the taps touched: the next and previous weeks stay kept.
        expect(
          calls
            .slice(neighbours)
            .filter(
              ([method, args]) =>
                method === 'doco.pendientes.api.queue' &&
                args.date_from !== '2026-10-05',
            ),
        ).toHaveLength(0)
        // A teammate's pendiente.
        await vi.advanceTimersByTimeAsync(4100)
        live.refetch({ names: ['TD-77'], full: false, reason: 'change' })
        await flush()
        expect(weekReads()).toBe(before + 2)
      } finally {
        vi.useRealTimers()
      }
    }, 15000)

    describe('a cita', () => {
      const cita = (extra = {}) => ({
        name: 'APT-1',
        folio: 'C-0001',
        version: 'v1',
        customer: 'Rosa Pérez',
        state: 'scheduled',
        actions: [
          { id: 'arrived', label: 'Arrived' },
          { id: 'no_show', label: 'Did not come' },
          { id: 'cancel', label: 'Cancel appointment' },
        ],
        ...extra,
      })
      function withCita(answer) {
        const base = handler
        handler = (method, args) => {
          if (method.endsWith('.query'))
            return {
              timeZone: TZ,
              resources: [],
              events: [
                event('EV-C', '2026-10-07T16:00:00Z', '2026-10-07T17:00:00Z', {
                  kind: 'cita',
                  title: 'Cita de Rosa',
                }),
              ],
            }
          if (method.endsWith('.detail'))
            return {
              ...event('EV-C', '2026-10-07T16:00:00Z', '2026-10-07T17:00:00Z', {
                kind: 'cita',
              }),
              attendees: [],
              reminders: [],
              cita: cita(),
            }
          if (method === 'doco.citas.api.arrived') return answer(args)
          return base(method, args)
        }
      }

      it('«Arrived» shows done at the tap and the server’s cita after', async () => {
        let answer
        withCita(() => new Promise((resolve) => (answer = resolve)))
        await mountAt('/agenda?view=week&date=2026-10-07&event=Event:EV-C')
        await flush()
        tapButton('Arrived').click()
        await nextTick()
        expect(tapButton('Arrived')).toBeUndefined()
        expect(
          root.querySelector('.ag-event[data-event-id="EV-C"]').className,
        ).toContain('is-done')
        await flush()
        expect(last('arrived')).toEqual({ name: 'APT-1', version: 'v1' })
        answer(cita({ state: 'done', actions: [], outcome: 'Attended' }))
        await flush()
        expect(document.body.textContent).toContain('Attended')
      })

      it('a refused «Arrived» brings the cita back with the reason', async () => {
        let refuse
        withCita(
          () =>
            new Promise(
              (resolve) =>
                (refuse = () =>
                  resolve({
                    constraints: [
                      {
                        code: 'cita',
                        message: 'La cita ya cambió.',
                        severity: 'block',
                      },
                    ],
                  })),
            ),
        )
        await mountAt('/agenda?view=week&date=2026-10-07&event=Event:EV-C')
        await flush()
        tapButton('Arrived').click()
        await flush()
        expect(tapButton('Arrived')).toBeUndefined()
        refuse()
        await flush()
        expect(tapButton('Arrived')).toBeTruthy()
        expect(
          root.querySelector('.ag-event[data-event-id="EV-C"]').className,
        ).not.toContain('is-done')
        expect(document.body.textContent).toContain('La cita ya cambió.')
      })
    })

    it('a colour is picked at the tap', async () => {
      let answer
      const base = handler
      handler = (method, args) =>
        method === 'doco.agenda.api.update'
          ? new Promise((resolve) => (answer = resolve))
          : base(method, args)
      await mountAt('/agenda?view=week&date=2026-10-07&event=Event:EV-1')
      await flush()
      const swatch = document.body.querySelector(
        '[role="radiogroup"] [role="radio"]:not([aria-checked="true"])',
      )
      swatch.click()
      await nextTick()
      expect(swatch.getAttribute('aria-checked')).toBe('true')
      answer(event('EV-1', '2026-10-07T16:00:00Z', '2026-10-07T17:00:00Z'))
      await flush()
    })

    const title = () =>
      document.body.querySelector('input[placeholder="Call, visit, delivery…"]')
    const type = (input, value) => {
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const submit = () =>
      document.body
        .querySelector('form')
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    // The event form, new, with its create answered by `answer`.
    async function newEventForm(answer, view = 'week') {
      const base = handler
      handler = (method, args) =>
        method === 'doco.agenda.api.create'
          ? new Promise((resolve) => answer(resolve))
          : base(method, args)
      // A new event starts at the next half hour: «now» is in the week on screen.
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-10-07T15:10:00Z'))
      onTestFinished(() => vi.useRealTimers())
      await mountAt(`/agenda?view=${view}&date=2026-10-07`)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }))
      await flush()
      // The event form loads on first use.
      await vi.waitFor(() => expect(title()).not.toBeNull())
    }
    const overlap = {
      constraints: [
        {
          code: 'overlap',
          message: 'Ya tienes algo a esa hora.',
          severity: 'warn',
        },
      ],
    }

    it('«Save» closes the event form at the tap; a refusal opens it again on what was typed', async () => {
      let answer
      await newEventForm((resolve) => (answer = resolve))
      type(title(), 'Visita a Rosa')
      submit()
      await nextTick()
      // Closed and drawn, still saving.
      expect(title()).toBeNull()
      expect(
        [...root.querySelectorAll('.is-pending')].map((row) => row.textContent),
      ).toEqual([expect.stringContaining('Visita a Rosa')])
      answer(overlap)
      await flush()
      expect(root.querySelector('.is-pending')).toBeNull()
      expect(title().value).toBe('Visita a Rosa')
      expect(document.body.textContent).toContain('Ya tienes algo a esa hora.')
    })

    it('a refused form comes back at the hours typed, after its start moved', async () => {
      let answer
      await newEventForm((resolve) => (answer = resolve))
      // «Starts» and «Ends» (time pickers: typed, then Enter).
      const times = () => [
        ...document.body.querySelectorAll(
          'form input[aria-haspopup="listbox"]',
        ),
      ]
      expect(times().map((input) => input.value)).toEqual(['09:30', '10:30'])
      type(times()[0], '11:00')
      times()[0].dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      )
      await flush()
      // The end keeps the hour's length.
      expect(times()[1].value).toBe('12:00')
      type(title(), 'Visita a Rosa')
      submit()
      await flush()
      answer(overlap)
      await flush()
      expect(times().map((input) => input.value)).toEqual(['11:00', '12:00'])
      // «Choose another time», then «Save»: the hours typed go.
      tapButton('Choose another time').click()
      await flush()
      submit()
      await flush()
      expect(JSON.parse(last('create').payload)).toMatchObject({
        start: '2026-10-07T17:00:00.000Z',
        end: '2026-10-07T18:00:00.000Z',
      })
    })

    it('the list draws a new event greyed while it saves', async () => {
      await newEventForm(() => {}, 'list')
      type(title(), 'Visita a Rosa')
      submit()
      await nextTick()
      expect(
        [...root.querySelectorAll('.is-pending')].map((row) => row.textContent),
      ).toEqual([expect.stringContaining('Visita a Rosa')])
    })

    it('the echo of an event made here reads nothing', async () => {
      await newEventForm((resolve) =>
        resolve(event('EV-9', '2026-10-07T15:30:00Z', '2026-10-07T16:30:00Z')),
      )
      type(title(), 'Visita a Rosa')
      submit()
      await flush()
      expect(
        live.refetch({ names: ['EV-9'], full: false, reason: 'change' }),
      ).toBe(true)
    })

    it('the quick «Task» is drawn at the tap and comes back as typed when refused', async () => {
      let refuse
      const base = handler
      handler = (method, args) =>
        method === 'doco.pendientes.api.create'
          ? new Promise(
              (resolve, reject) => (refuse = () => reject(conflict())),
            )
          : base(method, args)
      await mountAt('/agenda?view=week&date=2026-10-07')
      tapButton('Create').click()
      await flush()
      tapButton('Task').click()
      await flush()
      const title = () => document.body.querySelector('.ag-qc__title')
      title().value = 'Comprar tóner'
      title().dispatchEvent(new Event('input', { bubbles: true }))
      tapButton('High').click()
      await flush()
      document.body
        .querySelector('form.ag-qc')
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await nextTick()
      expect(title()).toBeNull()
      expect(
        [...root.querySelectorAll('.is-pending')].map((row) => row.textContent),
      ).toEqual([expect.stringContaining('Comprar tóner')])
      await flush()
      refuse()
      await flush()
      expect(root.querySelector('.is-pending')).toBeNull()
      expect(title().value).toBe('Comprar tóner')
      expect(tapButton('High').getAttribute('aria-pressed')).toBe('true')
      expect(document.body.textContent).toContain(
        'El pendiente cambió. Actualiza antes de volver a guardar.',
      )
    })
  })
})

// Agenda «Add a task»: the quick card writes the same native pendiente every other
// surface writes (ToDo or, on a deal, CRM Task), with «Para», priority and notes; the
// task chip opens that record with «Volver a Agenda», and «Más opciones» reaches the
// shared pendiente sheet instead of a bare event form.
describe('agendaTaskCreate', () => {
  const TZ = 'America/Mexico_City'

  const task = (name = 'TD-1', extra = {}) => ({
    doctype: 'ToDo',
    name,
    date: '2026-10-08',
    description: 'Llamar a Ana',
    status: 'Open',
    modified: 'm1',
    ...extra,
  })

  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0)
      else await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const methods = () => calls.map(([method]) => method.split('.').pop())

  const last = (name) =>
    calls.filter(([m]) => m.endsWith(`.${name}`)).at(-1)?.[1]

  const buttonNamed = (label) =>
    [...document.body.querySelectorAll('button')].find(
      (b) =>
        b.textContent.trim() === label ||
        b.getAttribute('aria-label') === label,
    )

  let app

  let root

  async function mountAt(path) {
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/agenda', component: Agenda },
        {
          path: '/pendientes/:source/:name',
          component: { template: '<div />' },
        },
      ],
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
    return router
  }

  // The quick card opens from the sidebar's «Create > Task», as on the lab.
  async function openTaskCard() {
    buttonNamed('Create').click()
    await flush()
    buttonNamed('Task').click()
    await flush()
  }

  beforeEach(() => {
    calls.length = 0
    localStorage.clear()
    resetAgendaPrefsForTests()
    resetAgendaMemoryForTests()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
    window.timezone = { system: TZ }
    window.innerWidth = 1440
    window.dispatchEvent(new Event('resize'))
    handler = (method, args) => {
      if (method === 'crm.api.agenda.get_capabilities')
        return {
          enabled: true,
          user: 'me@example.test',
          user_time_zone: TZ,
          sources: [
            { key: 'Event', enabled: true, timeZone: TZ, canCreate: true },
          ],
        }
      if (method === 'doco.pendientes.api.bootstrap') return { enabled: true }
      if (method === 'doco.pendientes.api.people')
        return {
          rows: [
            { user: 'me@example.test', name: 'Yo', me: true },
            { user: 'ana@example.test', name: 'Ana López', me: false },
          ],
        }
      if (method === 'doco.pendientes.api.queue') {
        return {
          rows: (args?.segment === 'range' && handler.taskRows) || [],
        }
      }
      if (method === 'doco.pendientes.api.create')
        return {
          row: task('TD-9', {
            description: args.description,
            date: args.date,
            priority: args.priority,
          }),
          created: null,
        }
      if (method.endsWith('.query'))
        return { timeZone: TZ, resources: [], events: [] }
      return {}
    }
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    document.body.innerHTML = ''
  })

  describe('the task quick card writes a native pendiente', () => {
    it('sends «Para», priority, notes and the date to the shared writer', async () => {
      const router = await mountAt('/agenda?view=week&date=2026-10-07')
      await openTaskCard()

      const title = document.body.querySelector('.ag-qc__title')
      title.value = 'Revisar pedido de Ana'
      title.dispatchEvent(new Event('input', { bubbles: true }))

      // «Para»: the coworkers list opens on demand; pick Ana.
      document.body.querySelector('.ag-qc__person').click()
      await flush()
      const ana = [...document.body.querySelectorAll('.ag-qc__option')].find(
        (option) => option.textContent.includes('Ana López'),
      )
      ana.click()
      await flush()

      // Priority: High.
      buttonNamed('High').click()
      const notes = document.body.querySelector('.ag-qc__notes')
      notes.value = 'Confirmar la entrega'
      notes.dispatchEvent(new Event('input', { bubbles: true }))
      await flush()

      document.body
        .querySelector('form.ag-qc')
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await flush()

      expect(last('people')).toBeTruthy()
      expect(last('create')).toMatchObject({
        description: 'Revisar pedido de Ana',
        date: '2026-10-07',
        priority: 'High',
        notes: 'Confirmar la entrega',
        assigned_to: 'ana@example.test',
      })
      expect(last('create').request_id).toBeTruthy()
      expect(methods()).toContain('create')
      expect(router.currentRoute.value.path).toBe('/agenda')
    })

    it('defaults «Para» to me: priority Medium, no assignee, no notes', async () => {
      await mountAt('/agenda?view=week&date=2026-10-07')
      await openTaskCard()
      const title = document.body.querySelector('.ag-qc__title')
      title.value = 'Comprar tóner'
      title.dispatchEvent(new Event('input', { bubbles: true }))
      await flush()
      document.body
        .querySelector('form.ag-qc')
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await flush()
      expect(last('create')).toMatchObject({
        description: 'Comprar tóner',
        date: '2026-10-07',
        priority: 'Medium',
        notes: '',
        assigned_to: '',
      })
    })
  })

  describe('a pendiente keeps its hour on the Agenda', () => {
    it('«Create > Task» starts with no time; unticking «No time» sends the hour', async () => {
      await mountAt('/agenda?view=week&date=2026-10-07')
      await openTaskCard()
      const title = document.body.querySelector('.ag-qc__title')
      title.value = 'Llamar al proveedor'
      title.dispatchEvent(new Event('input', { bubbles: true }))
      const noTime = [
        ...document.body.querySelectorAll('form.ag-qc label'),
      ].find((label) => label.textContent.trim() === 'No time')
      expect(noTime.querySelector('input').checked).toBe(true)
      noTime.querySelector('input').click()
      await flush()
      const time = document.body.querySelector('form.ag-qc input[type=time]')
      time.value = '11:30'
      time.dispatchEvent(new Event('input', { bubbles: true }))
      await flush()
      document.body
        .querySelector('form.ag-qc')
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await flush()
      expect(last('create')).toMatchObject({
        description: 'Llamar al proveedor',
        date: '2026-10-07',
        time: '11:30',
      })
    })

    it('draws a timed pendiente at its hour and an untimed one as a chip of its day', async () => {
      handler.taskRows = [
        task('TD-2', { time: '10:30' }),
        task('TD-3', { description: 'Sin hora' }),
      ]
      await mountAt('/agenda?view=week&date=2026-10-07')
      expect(
        document.body.querySelector('.ag-event[data-event-id="ToDo:TD-2"]'),
      ).not.toBeNull()
      expect(
        document.body.querySelector('.ag-event[data-event-id="ToDo:TD-3"]'),
      ).toBeNull()
      expect(document.body.textContent).toContain('Sin hora')
    })
  })

  describe('the task chip opens its native record and comes back', () => {
    it('«Open task» keeps the Agenda view as the way back', async () => {
      handler.taskRows = [task()]
      const router = await mountAt('/agenda?view=week&date=2026-10-07')
      const bar = root.querySelector('.ag-bar[data-event-id="ToDo:TD-1"]')
      expect(bar.textContent).toContain('Llamar a Ana')
      bar.click()
      await flush()
      buttonNamed('Open task').click()
      await flush()

      const route = router.currentRoute.value
      expect(route.path).toBe('/pendientes/todo/TD-1')
      // The way back is the very view (and selected task) the worker left.
      expect(route.query.return_to).toMatch(
        /^\/crm\/agenda\?view=week&date=2026-10-07/,
      )
      expect(route.query.return_label).toBe('Agenda')
    })
  })

  describe('«Más opciones» on a task', () => {
    it('opens the shared pendiente sheet with what the card already typed', async () => {
      await mountAt('/agenda?view=week&date=2026-10-07')
      await openTaskCard()
      const title = document.body.querySelector('.ag-qc__title')
      title.value = 'Enviar cotización'
      title.dispatchEvent(new Event('input', { bubbles: true }))
      const notes = document.body.querySelector('.ag-qc__notes')
      notes.value = 'Versión 2'
      notes.dispatchEvent(new Event('input', { bubbles: true }))
      buttonNamed('High').click()
      await flush()

      buttonNamed('More options').click()
      await flush()

      // The card is gone and the full sheet is up (loaded on first use), prefilled.
      // Its first import is transformed on demand, past waitFor's 1 s under a full run.
      expect(document.body.querySelector('form.ag-qc')).toBeNull()
      await vi.waitFor(
        () =>
          expect(
            [...document.body.querySelectorAll('textarea')].find(
              (area) => area.value === 'Enviar cotización',
            ),
          ).toBeTruthy(),
        { timeout: 8000 },
      )
      // Details and priority live behind the sheet's chips, as in Pendientes.
      buttonNamed('Details').click()
      await flush()
      const details = [...document.body.querySelectorAll('textarea')].find(
        (area) => area.value === 'Versión 2',
      )
      expect(details).toBeTruthy()
      // The card's priority chip follows the value into the sheet.
      expect(
        [...document.body.querySelectorAll('button')].some(
          (b) => b.textContent.trim() === 'Priority: high',
        ),
      ).toBe(true)
    })
    it('a pendiente saved from the sheet skips its own echo', async () => {
      await mountAt('/agenda?view=week&date=2026-10-07')
      await openTaskCard()
      const title = document.body.querySelector('.ag-qc__title')
      title.value = 'Enviar cotización'
      title.dispatchEvent(new Event('input', { bubbles: true }))
      buttonNamed('More options').click()
      await flush()
      await vi.waitFor(
        () => expect(buttonNamed('Save pendiente')).toBeTruthy(),
        {
          timeout: 8000,
        },
      )
      const saved = () =>
        toast.success.mock.calls.filter(([words]) => words === 'Task saved')
          .length
      const before = saved()
      buttonNamed('Save pendiente').click()
      await vi.waitFor(() => expect(saved()).toBe(before + 1))
      expect(
        live.refetch({ names: ['TD-9'], full: false, reason: 'change' }),
      ).toBe(true)
    })
  })

  // A visit re-read the capabilities, the pendientes flag, the worker's
  // settings and the sync status, then the events and only then the
  // pendientes; a revisit started from nothing.
  describe('the Agenda keeps its reads between visits', () => {
    const count = (name) => methods().filter((m) => m === name).length
    const never = () => new Promise(() => {})
    const timed = (id, start) => ({
      id,
      source: 'Event',
      title: `Cita ${id}`,
      start: new Date(start).toISOString(),
      end: new Date(start + 60000).toISOString(),
      timeZone: TZ,
      resourceIds: [],
      status: 'Scheduled',
      version: 'v1',
      draggable: true,
      actions: [],
      canEdit: true,
      kind: 'event',
    })

    it('the first load waits for the pendientes flag and reads the range once', async () => {
      const business = handler
      let flag
      handler = (method, args) =>
        method === 'doco.pendientes.api.bootstrap'
          ? new Promise((resolve) => (flag = resolve))
          : business(method, args)
      const mounted = mountAt('/agenda?view=week&date=2026-10-07')
      await vi.waitFor(() => expect(flag).toBeTypeOf('function'))
      await flush()
      expect(count('query')).toBe(0)
      flag({ enabled: true })
      await mounted
      await flush()
      expect(count('query')).toBe(1)
      expect(count('queue')).toBe(1)
    })

    it('reads the events and the pendientes side by side', async () => {
      const business = handler
      handler = (method, args) =>
        method.endsWith('.query') ? never() : business(method, args)
      await mountAt('/agenda?view=week&date=2026-10-07')
      expect(count('query')).toBe(1)
      expect(count('queue')).toBe(1)
    })

    it('a revisit paints the range at once and reads only the range again', async () => {
      handler.taskRows = [task()]
      await mountAt('/agenda?view=week&date=2026-10-07')
      expect(root.querySelector('[data-event-id="ToDo:TD-1"]')).not.toBeNull()
      app.unmount()
      root.remove()
      calls.length = 0
      const business = handler
      handler = (method, args) =>
        method.endsWith('.query') || method.endsWith('.queue')
          ? never()
          : business(method, args)
      await mountAt('/agenda?view=week&date=2026-10-07')
      expect(root.querySelector('[data-event-id="ToDo:TD-1"]')).not.toBeNull()
      expect(methods()).not.toContain('get_capabilities')
      expect(methods()).not.toContain('bootstrap')
      expect(methods()).not.toContain('get')
      expect(methods()).not.toContain('status')
      expect(count('query')).toBe(1)
      expect(count('queue')).toBe(1)
    })

    it('the first visit of a page load paints the copy this device kept, then reads it quietly', async () => {
      const business = handler
      const now = Date.now()
      handler = (method, args) =>
        method.endsWith('.query')
          ? { timeZone: TZ, resources: [], events: [timed('EV-7', now)] }
          : business(method, args)
      await mountAt('/agenda')
      expect(root.querySelector('[data-event-id="EV-7"]')).not.toBeNull()
      app.unmount()
      root.remove()
      // Another page load: nothing in memory, the copy on this device.
      resetAgendaMemoryForTests()
      calls.length = 0
      let capabilities
      handler = (method, args) => {
        if (method.endsWith('.query')) return never()
        if (method === 'crm.api.agenda.get_capabilities')
          return new Promise((resolve) => (capabilities = resolve))
        return business(method, args)
      }
      await mountAt('/agenda')
      expect(root.querySelector('[data-event-id="EV-7"]')).not.toBeNull()
      expect(root.querySelector('.ag-view').getAttribute('aria-busy')).toBe(
        'false',
      )
      capabilities(business('crm.api.agenda.get_capabilities'))
      await flush()
      expect(count('query')).toBe(1)
      // The quiet read keeps the copy on screen with no skeleton.
      expect(root.querySelector('[data-event-id="EV-7"]')).not.toBeNull()
    })

    it('a copy painted for an Agenda the worker can no longer open goes', async () => {
      const business = handler
      const now = Date.now()
      handler = (method, args) =>
        method.endsWith('.query')
          ? { timeZone: TZ, resources: [], events: [timed('EV-8', now)] }
          : business(method, args)
      await mountAt('/agenda')
      expect(root.querySelector('[data-event-id="EV-8"]')).not.toBeNull()
      app.unmount()
      root.remove()
      resetAgendaMemoryForTests()
      handler = (method, args) =>
        method === 'crm.api.agenda.get_capabilities'
          ? { enabled: false, reason: 'Sin permiso', sources: [] }
          : business(method, args)
      await mountAt('/agenda')
      expect(root.querySelector('[data-event-id="EV-8"]')).toBeNull()
      expect(root.textContent).toContain('We could not open the Agenda')
    })

    it('«Retry permissions» reads the capabilities again', async () => {
      const business = handler
      handler = (method, args) =>
        method === 'crm.api.agenda.get_capabilities'
          ? { enabled: false, reason: 'Sin permiso', sources: [] }
          : business(method, args)
      await mountAt('/agenda?view=week&date=2026-10-07')
      expect(count('get_capabilities')).toBe(1)
      handler = business
      buttonNamed('Retry permissions').click()
      await flush()
      expect(count('get_capabilities')).toBe(2)
      expect(count('query')).toBe(1)
    })
  })

  describe('task route and catalogue', () => {
    it('a task with no way back is still a plain pendiente', () => {
      expect(taskRoute({ task: task() })).toBe('/pendientes/todo/TD-1')
      expect(taskRoute({ task: { doctype: 'CRM Task', name: '12' } })).toBe(
        '/pendientes/crm-task/12',
      )
      // Only same-shell return paths are carried.
      expect(taskRoute({ task: task() }, 'https://evil.example/')).toBe(
        '/pendientes/todo/TD-1',
      )
    })

    it('taskArgs defaults to a medium, unassigned, deadline-only pendiente', () => {
      expect(taskArgs({ title: 'Llamar', date: '2026-10-08' })).toMatchObject({
        description: 'Llamar',
        date: '2026-10-08',
        priority: 'Medium',
        notes: '',
        assigned_to: '',
        reference_type: null,
        reference_name: null,
      })
    })

    it('every string the card shows is in the Spanish catalogue', () => {
      const here = dirname(fileURLToPath(import.meta.url))
      const po = readFileSync(
        resolve(here, '../../../crm/locale/es.po'),
        'utf8',
      )
      const entries = new Set()
      for (const m of po.matchAll(
        /^(msgctxt "((?:[^"\\]|\\.)*)"\n)?msgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)*)"/gm,
      ))
        entries.add(`${m[2] ? `${m[3]}:${m[2]}` : m[3]}`)
      for (const key of [
        'For:Pendiente',
        'Me',
        'Priority',
        'Notes',
        'Add details',
        'Search a coworker',
        'More options',
        'Open task',
        'Task saved',
        'Low',
        'Medium',
        'High',
        'No time',
        'Time',
      ])
        expect(entries.has(key), key).toBe(true)
    })
  })
})
