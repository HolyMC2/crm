import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  datePresets,
  draftCall,
  draftFor,
  draftProblem,
  joinAt,
  NEXT_STEP_KEYS,
  nextStepAction,
  rowNextStep,
  splitAt,
} from '@/utils/nextStep'
import {
  ASK_AGAIN_MS,
  nextStepChanged,
  nextStepDialog,
  openNextStep,
  requestNextStep,
  runNextStep,
  snoozeNextStep,
} from '@/composables/useNextStep'
import { createApp, h, nextTick } from 'vue'
import NextActivityChip from '@/components/doco/NextActivityChip.vue'
import { formatDay } from '@/utils/contactos'
import { nextStepDisplay } from '@/utils/activityState'
import { nextStepRow } from '@/utils/dealsListSummary'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEAL_STATUS,
  LEAD_STATUS,
  pipelineLabel,
  recordStageLabel,
  stageLabel,
  STANDARD_PIPELINES,
} from '@/utils/stageLabel'
import {
  FLOW_TYPES,
  orderByPosition,
  outcomeOf,
  paletteOf,
  partitionStages,
  stageInk,
  stageSurface,
  stepperModel,
} from '@/utils/stagePartition'
import StageStepper from '@/components/doco/StageStepper.vue'
import { repairReadyStage } from '../../src/utils/repairReadyStage'
import {
  activePipelineStages,
  pipelineSelection,
  pipelineStageOptions,
} from '@/utils/pipelineConfiguration'
import { dealListState } from '@/utils/dealListState'
import { filtersToContext, viewFilters } from '@/utils/dealViewSettings'
import { boardStages, pipelineStages, stageMove } from '@/utils/pipelineStages'
import { useStubs } from './helpers/mockSwitch.js'

const api = vi.hoisted(() => ({ calls: [], answers: {}, toasts: [] }))

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['Button', 'Dropdown', 'Tooltip', 'call', 'toast'])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      nextStep: async (importOriginal) => ({
        ...(await importOriginal()),
        call: vi.fn(async (method, args) => {
          api.calls.push([method, args])
          const answer = api.answers[method.split('.').pop()]
          if (answer instanceof Error) throw answer
          return typeof answer === 'function' ? answer(args) : answer
        }),
        toast: {
          success: (text, options) =>
            api.toasts.push(['success', text, options]),
          error: (text) => api.toasts.push(['error', text]),
        },
      }),
      stageStepperLabels: () => ({
        Button: {
          props: ['label'],
          emits: ['click'],
          setup:
            (props, { emit }) =>
            () =>
              h('button', { onClick: () => emit('click') }, props.label),
        },
        Dropdown: {
          props: ['options'],
          setup:
            (props, { slots }) =>
            () =>
              h(
                'div',
                { 'data-options': props.options.map((o) => o.label).join('|') },
                slots.default?.(),
              ),
        },
        Tooltip: {
          props: ['text'],
          setup:
            (props, { slots }) =>
            () =>
              h('span', { 'data-tip': props.text }, slots.default?.()),
        },
      }),
    },
    () => base,
  )
})

// A deal's next step: one key each (n · p · r · h), tomorrow 10:00 and the same
// owner by default, asked after a call, a quote or a stage change (not Won/Lost).
describe('nextStep', () => {
  beforeAll(() => useStubs('nextStep'))

  const FRESH = {
    deal: 'D-1',
    open: true,
    owner: 'ana@x.mx',
    task: '',
    title: '',
    at: '',
    type: '',
    assigned_to: '',
    modified: '',
    default_at: '2026-10-16 10:00:00',
    types: ['Task', 'Call', 'WhatsApp'],
  }

  const CURRENT = {
    ...FRESH,
    task: '77',
    title: 'Llamar',
    at: '2026-10-20 16:30:00',
    type: 'Call',
    assigned_to: 'luis@x.mx',
    modified: '2026-10-15 09:00:00.123',
  }

  function key(k, extra = {}) {
    return { key: k, target: { tagName: 'DIV' }, ...extra }
  }

  beforeEach(() => {
    api.calls = []
    api.answers = {}
    api.toasts = []
    Object.assign(nextStepDialog, { open: false, deal: '', state: null })
  })

  describe('keys', () => {
    it('n · p · r · h, one action each', () => {
      expect(NEXT_STEP_KEYS).toEqual({
        n: 'schedule',
        p: 'snooze',
        r: 'reschedule',
        h: 'complete',
      })
      expect(nextStepAction(key('n'))).toBe('schedule')
      expect(nextStepAction(key('P'))).toBe('snooze')
    })

    it('never while typing, with a modifier or when already handled', () => {
      expect(nextStepAction(key('n', { target: { tagName: 'INPUT' } }))).toBe(
        null,
      )
      expect(
        nextStepAction(
          key('n', { target: { tagName: 'DIV', isContentEditable: true } }),
        ),
      ).toBe(null)
      expect(nextStepAction(key('n', { ctrlKey: true }))).toBe(null)
      expect(nextStepAction(key('r', { metaKey: true }))).toBe(null)
      expect(nextStepAction(key('h', { defaultPrevented: true }))).toBe(null)
      expect(nextStepAction(key('x'))).toBe(null)
    })
  })

  describe('dates', () => {
    it('splits and joins site-time datetimes', () => {
      expect(splitAt('2026-10-16 10:00:00')).toEqual({
        date: '2026-10-16',
        time: '10:00',
      })
      expect(splitAt('2026-10-16')).toEqual({
        date: '2026-10-16',
        time: '10:00',
      })
      expect(splitAt('')).toBe(null)
      expect(joinAt('2026-10-16', '09:15')).toBe('2026-10-16 09:15:00')
      expect(joinAt('2026-10-16', '')).toBe('2026-10-16 10:00:00')
      expect(joinAt('', '09:15')).toBe('')
    })

    it('quick picks count from tomorrow, across a month end', () => {
      expect(datePresets('2026-10-30 10:00:00').map((p) => p.date)).toEqual([
        '2026-10-30',
        '2026-11-01',
        '2026-11-05',
      ])
    })
  })

  describe('the draft', () => {
    it('a new step: tomorrow 10:00, the deal owner, titled by what just happened', () => {
      const draft = draftFor(FRESH, { reason: 'call' })
      expect(draft).toMatchObject({
        mode: 'schedule',
        task: '',
        title: 'Call again',
        date: '2026-10-16',
        time: '10:00',
        type: 'Call',
        owner: 'ana@x.mx',
      })
      expect(draftFor(FRESH, { reason: 'quote' }).title).toBe(
        'Follow up on the quote',
      )
      expect(draftFor(FRESH).title).toBe('Follow up')
    })

    it('editing keeps the current step, its date and its assignee', () => {
      expect(draftFor(CURRENT, { mode: 'reschedule' })).toMatchObject({
        mode: 'reschedule',
        task: '77',
        title: 'Llamar',
        date: '2026-10-20',
        time: '16:30',
        type: 'Call',
        owner: 'luis@x.mx',
      })
    })

    it('complete closes the current step and drafts the next from the defaults', () => {
      const draft = draftFor(CURRENT, { mode: 'complete' })
      expect(draft).toMatchObject({
        mode: 'complete',
        task: '',
        date: '2026-10-16',
        owner: 'ana@x.mx',
        scheduleNext: true,
      })
      const [method, args] = draftCall('D-1', CURRENT, { ...draft, note: 'Ok' })
      expect(method).toBe('complete')
      expect(args).toMatchObject({ deal: 'D-1', task: '77', note: 'Ok' })
      expect(args.modified).toBe(CURRENT.modified)
      expect(JSON.parse(args.next_step)).toMatchObject({
        title: 'Follow up',
        at: '2026-10-16 10:00:00',
        type: 'Task',
      })
      expect(
        draftCall('D-1', CURRENT, { ...draft, scheduleNext: false })[1]
          .next_step,
      ).toBe('')
    })

    it('complete or reschedule with no current step is a new step', () => {
      expect(draftFor(FRESH, { mode: 'complete' }).mode).toBe('schedule')
      expect(draftFor(FRESH, { mode: 'reschedule' }).mode).toBe('schedule')
    })

    it('a reschedule sends the step and the version it was read at', () => {
      const draft = draftFor(CURRENT, { mode: 'reschedule' })
      expect(draftCall('D-1', CURRENT, draft)).toEqual([
        'schedule',
        {
          deal: 'D-1',
          title: 'Llamar',
          at: '2026-10-20 16:30:00',
          activity_type: 'Call',
          owner: 'luis@x.mx',
          task: '77',
          modified: CURRENT.modified,
        },
      ])
    })

    it('explains what is missing', () => {
      expect(
        draftProblem({ mode: 'schedule', title: ' ', date: '2026-10-16' }),
      ).toBe('Write what the next step is.')
      expect(draftProblem({ mode: 'schedule', title: 'x', date: '' })).toBe(
        'Choose the date of the next step.',
      )
      expect(draftProblem({ mode: 'complete', scheduleNext: false })).toBe('')
    })

    it('maps a saved step onto the deal row', () => {
      expect(rowNextStep(CURRENT)).toEqual({
        next_activity_task: '77',
        next_activity_at: '2026-10-20 16:30:00',
        next_activity_title: 'Llamar',
        next_activity_type: 'Call',
      })
      expect(rowNextStep({ task: '' }).next_activity_task).toBe('')
    })
  })

  describe('asking after an action', () => {
    it('opens for an open deal, prefilled, and only once per action', async () => {
      api.answers.get = FRESH
      const now = 1_000_000
      await requestNextStep({ deal: 'D-1', reason: 'stage', now })
      expect(nextStepDialog).toMatchObject({
        open: true,
        deal: 'D-1',
        mode: 'schedule',
        reason: 'stage',
      })
      nextStepDialog.open = false
      await requestNextStep({ deal: 'D-1', reason: 'stage', now: now + 1000 })
      expect(nextStepDialog.open).toBe(false)
      await requestNextStep({
        deal: 'D-1',
        reason: 'stage',
        now: now + ASK_AGAIN_MS,
      })
      expect(nextStepDialog.open).toBe(true)
    })

    it('never for a Won or Lost deal, and never blocks the action on an error', async () => {
      api.answers.get = { ...FRESH, open: false }
      await requestNextStep({ deal: 'D-2', reason: 'stage' })
      expect(nextStepDialog.open).toBe(false)
      api.answers.get = new Error('offline')
      await expect(
        requestNextStep({ deal: 'D-3', reason: 'call' }),
      ).resolves.toBeUndefined()
      expect(nextStepDialog.open).toBe(false)
    })

    it('opens on demand with the mode the key asked for', async () => {
      api.answers.get = CURRENT
      await runNextStep('reschedule', 'D-1')
      expect(nextStepDialog).toMatchObject({ open: true, mode: 'reschedule' })
      expect(nextStepDialog.state.task).toBe('77')
      await openNextStep({ deal: '' })
      expect(api.calls.length).toBe(1)
    })
  })

  describe('snooze', () => {
    it('moves the step it read, announces it, and offers Undo to the old date', async () => {
      api.answers.get = CURRENT
      api.answers.snooze = {
        ...CURRENT,
        at: '2026-10-21 16:30:00',
        modified: 'm2',
      }
      api.answers.schedule = CURRENT
      await snoozeNextStep('D-1')
      expect(api.calls[1]).toEqual([
        'crm.api.next_step.snooze',
        { deal: 'D-1', days: 1, task: '77', modified: CURRENT.modified },
      ])
      expect(nextStepChanged.value).toMatchObject({ deal: 'D-1' })
      const [, , options] = api.toasts[0]
      await options.action.onClick()
      expect(api.calls[2]).toEqual([
        'crm.api.next_step.schedule',
        {
          deal: 'D-1',
          title: 'Llamar',
          at: '2026-10-20 16:30:00',
          activity_type: 'Call',
          task: '77',
          modified: 'm2',
        },
      ])
    })

    it('a closed deal is not snoozed; a refusal is shown', async () => {
      api.answers.get = { ...CURRENT, open: false }
      expect(await snoozeNextStep('D-1')).toBe(null)
      expect(api.toasts[0][0]).toBe('error')
      api.answers.get = CURRENT
      api.answers.snooze = Object.assign(new Error('x'), {
        messages: ['Stale'],
      })
      expect(await snoozeNextStep('D-1')).toBe(null)
      expect(api.toasts[1]).toEqual(['error', 'Stale'])
    })
  })

  describe('es-MX catalog', () => {
    it('translates every string of the next-step dialog, keys and helpers', async () => {
      const { readFileSync } = await import('node:fs')
      const { dirname, resolve } = await import('node:path')
      const { fileURLToPath } = await import('node:url')
      const here = dirname(fileURLToPath(import.meta.url))
      const read = (path) => readFileSync(resolve(here, path), 'utf8')
      const po = read('../../../crm/locale/es.po')
      const catalog = new Set(
        [
          ...po.matchAll(
            /^msgid "((?:[^"\\]|\\.)*)"\nmsgstr "(?:[^"\\]|\\.)+"/gm,
          ),
        ].map((m) => m[1]),
      )
      const strings = new Set()
      for (const file of [
        '../../src/components/doco/deals/NextStepDialog.vue',
        '../../src/composables/useNextStep.js',
        '../../src/utils/nextStep.js',
      ]) {
        const text = read(file)
        for (const m of text.matchAll(/(?:__|\bt)\(\s*'((?:[^'\\]|\\.)*)'/g))
          strings.add(m[1])
        for (const m of text.matchAll(
          /(?:description|label|call|quote|stage): '([^']+)'/g,
        ))
          strings.add(m[1])
      }
      for (const kind of ['Task', 'Call', 'WhatsApp', 'Email', 'Meeting'])
        strings.add(kind)
      const missing = [...strings].filter((text) => !catalog.has(text))
      expect(missing).toEqual([])
      expect(strings.size).toBeGreaterThan(30)
    })
  })

  describe('the deals list (S2.3)', () => {
    it('remembers the opened row and loads enough pages to show it again', async () => {
      const { readListReturn, writeListReturn, listReturnPageLength } =
        await import('@/utils/nextStep')
      const store = new Map()
      const storage = {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, v),
      }
      writeListReturn(storage, 'k', {
        deal: 'D-7',
        scrollTop: 840,
        loaded: 120,
      })
      const saved = readListReturn(storage, 'k')
      expect(saved).toEqual({ deal: 'D-7', scrollTop: 840, loaded: 120 })
      expect(listReturnPageLength(saved)).toBe(150)
      expect(listReturnPageLength({ deal: 'D', loaded: 40 })).toBe(50)
      expect(listReturnPageLength({ deal: 'D', loaded: 9000 })).toBe(500)
      expect(listReturnPageLength(readListReturn(storage, 'none'))).toBe(50)
      storage.setItem('bad', '{oops')
      expect(readListReturn(storage, 'bad')).toEqual({ deal: '' })
    })

    it('bulk scheduling sends the selected deals once, each to its own owner', () => {
      const draft = draftFor(FRESH, { mode: 'bulk', deals: ['D-1', 'D-2'] })
      expect(draft).toMatchObject({
        mode: 'bulk',
        owner: '',
        title: 'Follow up',
      })
      expect(draftCall('D-1', FRESH, draft)).toEqual([
        'schedule_many',
        {
          deals: '["D-1","D-2"]',
          title: 'Follow up',
          at: '2026-10-16 10:00:00',
          activity_type: 'Task',
        },
      ])
    })

    it('the bulk toast says how many and why some were left out', async () => {
      const { bulkSummary } = await import('@/composables/useNextStep')
      expect(
        bulkSummary({
          scheduled: [{}, {}],
          skipped: [
            { reason: 'has_step' },
            { reason: 'closed' },
            { reason: 'denied' },
          ],
        }),
      ).toBe(
        '2 deals scheduled · 1 already had a next step · 1 closed · 1 you cannot change',
      )
    })

    it('«Sin seguimiento» is the first queue after Todos', async () => {
      const { FOLLOW_UP_QUEUES } = await import('@/utils/dealFollowUp')
      expect(FOLLOW_UP_QUEUES.map((q) => q.key).slice(0, 2)).toEqual([
        'all',
        'missing',
      ])
    })
  })

  describe('nextStepShortcuts', () => {
    it('lists n · p · r · h for the Alt+H sheet, as copies', async () => {
      const { nextStepShortcuts } = await import('@/composables/useNextStep')
      const list = nextStepShortcuts()
      expect(list.map((s) => s.keys[0])).toEqual(['n', 'p', 'r', 'h'])
      list[0].keys = ['z']
      expect(nextStepShortcuts()[0].keys).toEqual(['n'])
    })
  })
})

// The follow-up chip's hover text says what, which kind and when in words:
// «Send proposal document · Tarea · dom, 11 oct», never «Task · 2026-10-11 00:00:00».
describe('nextActivityChip', () => {
  beforeAll(() => useStubs('nextActivityChip'))

  const mounted = []

  async function chip(props) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp({ render: () => h(NextActivityChip, props) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    mounted.push(() => {
      app.unmount()
      el.remove()
    })
    await nextTick()
    return el.querySelector('[title]')?.getAttribute('title')
  }

  afterEach(() => mounted.splice(0).forEach((fn) => fn()))

  describe('next activity chip hover text', () => {
    it('names the kind in Spanish and shows a date-only due without an hour', async () => {
      const title = await chip({
        at: '2026-10-11 00:00:00',
        title: 'Send proposal document',
        type: 'Task',
        overdue: true,
        days: -2,
      })
      expect(title).toBe(
        `Send proposal document · Tarea · ${formatDay('2026-10-11')}`,
      )
      expect(title).not.toMatch(/Task|00:00|2026-10-11/)
    })
    it('adds the hour when the follow-up has one', async () => {
      const title = await chip({
        at: '2026-10-19 15:30:00',
        title: 'Confirm annual plan details',
        type: 'Call',
        overdue: false,
        days: 6,
      })
      expect(title).toBe(
        `Confirm annual plan details · Llamada · ${formatDay('2026-10-19')}, 15:30`,
      )
    })
    it('keeps a kind it does not know as written', async () => {
      const title = await chip({
        at: '2026-10-19 09:00:00',
        title: 'Revisar',
        type: 'Visita',
        overdue: false,
        days: 6,
      })
      expect(title).toBe(`Revisar · Visita · ${formatDay('2026-10-19')}, 09:00`)
    })
  })
})

// The next-step chip trusts the server's `_v_next_step.overdue` (site clock)
// and only falls back to the browser clock when the row has no verdict.
describe('nextStepOverdue', () => {
  beforeAll(() => useStubs('nextStepOverdue'))

  const NOW = new Date(2026, 8, 11, 10, 0, 0)

  describe('nextStepDisplay', () => {
    it('falls back to the client computation without a flag', () => {
      expect(nextStepDisplay('2026-09-09 12:00:00', { now: NOW })).toEqual({
        state: 'overdue',
        label: 'Vencida · 2 d',
      })
      expect(
        nextStepDisplay('2026-09-11 15:00:00', { overdue: null, now: NOW }),
      ).toEqual({ state: 'today', label: 'Hoy 15:00' })
      expect(nextStepDisplay('', { now: NOW }).state).toBe('none')
    })

    it('shows overdue when the server says so, though the browser clock is behind', () => {
      // browser thinks it is 10:00, the site already passed 15:00
      expect(
        nextStepDisplay('2026-09-11 15:00:00', {
          overdue: true,
          days: 0,
          now: NOW,
        }),
      ).toEqual({ state: 'overdue', label: 'Vencida' })
      // a day late on the site calendar, browser still on the due day
      expect(
        nextStepDisplay('2026-09-11 15:00:00', {
          overdue: true,
          days: -1,
          now: NOW,
        }),
      ).toEqual({ state: 'overdue', label: 'Vencida · 1 d' })
    })

    it('keeps the client wording (hours) when both clocks agree it is late', () => {
      expect(
        nextStepDisplay('2026-09-11 07:00:00', {
          overdue: true,
          days: 0,
          now: NOW,
        }),
      ).toEqual({ state: 'overdue', label: 'Vencida · 3 h' })
    })

    it('never turns red when the server says it is not overdue', () => {
      // browser clock ahead of the site: due 09:00 today looks past to it
      expect(
        nextStepDisplay('2026-09-11 09:00:00', {
          overdue: false,
          days: 0,
          now: NOW,
        }),
      ).toEqual({ state: 'today', label: 'Hoy 09:00' })
      expect(
        nextStepDisplay('2026-09-12 09:00:00', {
          overdue: false,
          days: 1,
          now: NOW,
        }),
      ).toEqual({ state: 'planned', label: 'Mañana' })
      expect(
        nextStepDisplay('2026-09-15 09:00:00', {
          overdue: false,
          days: 4,
          now: NOW,
        }).label,
      ).toBe('En 4 d')
      expect(
        nextStepDisplay('2026-10-20 09:00:00', { overdue: false, now: NOW }),
      ).toEqual({ state: 'planned', label: '20 oct' })
    })
  })

  describe('nextStepRow carries the verdict to the cell', () => {
    it('passes overdue/days when present and null when absent', () => {
      const row = nextStepRow(
        { name: 'D-1' },
        { at: '2026-09-11 15:00:00', task: 'T-1', overdue: true, days: -2 },
      )
      expect(row.next_activity_overdue).toBe(true)
      expect(row.next_activity_days).toBe(-2)
      const plain = nextStepRow(
        { name: 'D-1' },
        { at: '2026-09-11 15:00:00', task: 'T-1' },
      )
      expect(plain.next_activity_overdue).toBeNull()
      expect(plain.next_activity_days).toBeNull()
    })
  })

  describe('NextActivityChip', () => {
    const apps = []
    afterEach(() => {
      apps.splice(0).forEach((a) => a.unmount())
      vi.useRealTimers()
    })

    async function render(props) {
      const el = document.createElement('div')
      document.body.appendChild(el)
      const app = createApp({ render: () => h(NextActivityChip, props) })
      app.mount(el)
      apps.push(app)
      await nextTick()
      return el
    }

    it('paints the server verdict, not the browser clock', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(NOW)
      const flagged = await render({
        at: '2026-09-11 15:00:00',
        overdue: true,
        days: 0,
      })
      expect(flagged.innerHTML).toContain('bg-surface-red-1')
      expect(flagged.textContent).toContain('Vencida')

      const unflagged = await render({ at: '2026-09-11 15:00:00' })
      expect(unflagged.innerHTML).toContain('bg-surface-amber-1')
      expect(unflagged.textContent).toContain('Hoy 15:00')

      const notLate = await render({
        at: '2026-09-11 09:00:00',
        overdue: false,
        days: 0,
      })
      expect(notLate.innerHTML).toContain('bg-surface-amber-1')
      expect(notLate.innerHTML).not.toContain('bg-surface-red-1')
    })
  })
})

// Stage names are data (CRM Deal Status / CRM Lead Status IDs a tenant may
// rename); the standard ones are translated where they are drawn.
describe('stageLabel', () => {
  beforeAll(() => useStubs('stageLabel'))

  const here = dirname(fileURLToPath(import.meta.url))

  const CATALOG = {
    Qualification: 'Calificación',
    New: 'Nuevo',
    Won: 'Ganado',
    'Existing sales (compatibility)': 'Ventas generales',
    Repairs: 'Reparaciones',
  }

  const identity = globalThis.__

  beforeEach(() => {
    globalThis.__ = (text) => CATALOG[text] || text
    window.translated_doctypes = [DEAL_STATUS, LEAD_STATUS]
  })

  afterEach(() => {
    globalThis.__ = identity
    delete window.translated_doctypes
  })

  describe('stageLabel', () => {
    it('shows a standard stage in the worker language', () => {
      expect(stageLabel('Qualification')).toBe('Calificación')
      expect(stageLabel('New', LEAD_STATUS)).toBe('Nuevo')
    })
    it('passes a renamed or custom stage through unchanged', () => {
      expect(stageLabel('Esperando Recepción')).toBe('Esperando Recepción')
      expect(stageLabel('')).toBe('')
      expect(stageLabel(null)).toBe('')
    })
    it('keeps the stored name where the site does not translate the doctype', () => {
      window.translated_doctypes = [LEAD_STATUS]
      expect(stageLabel('Qualification')).toBe('Qualification')
      expect(stageLabel('New', LEAD_STATUS)).toBe('Nuevo')
    })
    it('reads the stage of a lead or a deal row', () => {
      window.translated_doctypes = [LEAD_STATUS]
      expect(recordStageLabel('New', 'CRM Lead')).toBe('Nuevo')
      expect(recordStageLabel('Won', 'CRM Deal')).toBe('Won')
      expect(recordStageLabel('Won')).toBe('Won')
    })
  })

  // A pipeline name is data too (CRM Pipeline.pipeline_name, editable). Only the
  // name CRM itself creates (the pipeline migration's «Existing sales
  // (compatibility)») is drawn through the catalog; what a manager typed reads
  // exactly as typed, even when it matches a catalog word.
  describe('pipelineLabel', () => {
    it('shows the pipeline CRM creates in the worker language', () => {
      expect(
        pipelineLabel({
          name: 'legacy-sales',
          pipeline_name: 'Existing sales (compatibility)',
        }),
      ).toBe('Ventas generales')
      expect(pipelineLabel('Existing sales (compatibility)')).toBe(
        'Ventas generales',
      )
    })
    it('keeps a renamed or custom pipeline as typed', () => {
      expect(
        pipelineLabel({ name: 'legacy-sales', pipeline_name: 'Mostrador' }),
      ).toBe('Mostrador')
      expect(pipelineLabel({ name: 'p1', pipeline_name: 'Repairs' })).toBe(
        'Repairs',
      )
    })
    it('falls back to the record name, and to nothing', () => {
      expect(pipelineLabel({ name: 'p-123' })).toBe('p-123')
      expect(pipelineLabel(null)).toBe('')
      expect(pipelineLabel('')).toBe('')
    })
    it('has a Spanish name for every pipeline CRM creates', () => {
      const migration = readFileSync(
        resolve(here, '../../../crm/pipeline/services/configuration.py'),
        'utf8',
      )
      const po = readFileSync(
        resolve(here, '../../../crm/locale/es.po'),
        'utf8',
      )
      for (const name of STANDARD_PIPELINES) {
        expect(migration, name).toContain(`"${name}"`)
        expect(po, name).toMatch(
          new RegExp(
            `\\nmsgid "${name.replace(/[()]/g, '\\$&')}"\\nmsgstr "[^"]+"`,
          ),
        )
      }
    })
  })

  describe('standard stage catalog', () => {
    // crm/install.py add_default_deal_statuses / add_default_lead_statuses
    const STANDARD = [
      'Qualification',
      'Demo/Making',
      'Proposal/Quotation',
      'Negotiation',
      'Ready to Close',
      'Won',
      'Lost',
      'New',
      'Contacted',
      'Nurture',
      'Qualified',
      'Converted',
      'Unqualified',
      'Junk',
    ]
    it('gives every stage CRM installs a Spanish name', () => {
      const install = readFileSync(
        resolve(here, '../../../crm/install.py'),
        'utf8',
      )
      const po = readFileSync(
        resolve(here, '../../../crm/locale/es.po'),
        'utf8',
      )
      // context-free entries only: a stage label is looked up without context
      const catalog = new Map()
      for (const m of po.matchAll(
        /^(msgctxt .*\n)?msgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)*)"/gm,
      ))
        if (!m[1]) catalog.set(m[2], m[3])
      for (const name of STANDARD) {
        expect(install, name).toContain(`"${name}": {`)
        expect(catalog.get(name), name).toBeTruthy()
      }
    })
  })
})

// StageStepper's pure model (utils/stagePartition.js). @vue/test-utils is not a
// dependency of this frontend, so the component itself is not mounted here — the
// whole decision surface lives in these functions and StageStepper.vue only paints
// what they return.
//
// The contract under test: NOTHING keys off a status NAME. taller seeds the stage
// taxonomy in two languages, so «Approved» and «Aprobado» are one stage and a
// clinic tenant has neither; type + position are the only inputs.
describe('stageStepper', () => {
  beforeAll(() => useStubs('stageStepper'))

  // Shaped like the taller seed (taller/repair/seed/deal_statuses.py), shuffled to
  // prove the helper orders rather than trusting the caller.
  const SEED = [
    {
      name: 'Completado',
      type: 'Won',
      position: 6,
      probability: 100,
      color: 'green',
    },
    {
      name: 'En Cotización',
      type: 'Open',
      position: 3,
      probability: 50,
      color: 'orange',
    },
    {
      name: 'Por Contactar',
      type: 'Open',
      position: 1,
      probability: 10,
      color: 'blue',
    },
    {
      name: 'Cancelado',
      type: 'Lost',
      position: 7,
      probability: 0,
      color: 'red',
    },
    {
      name: 'Aprobado',
      type: 'Open',
      position: 4,
      probability: 75,
      color: 'purple',
    },
    {
      name: 'Esperando Recepción',
      type: 'Open',
      position: 2,
      probability: 30,
      color: 'yellow',
    },
    {
      name: 'Por Entregar',
      type: 'Open',
      position: 5,
      probability: 90,
      color: 'green',
    },
    {
      name: 'Abandonado',
      type: 'Lost',
      position: 8,
      probability: 0,
      color: 'gray',
    },
  ]

  const names = (list) => list.map((s) => s.name)

  describe('stagePartition: ordering', () => {
    it('orders by position regardless of the input order', () => {
      expect(names(orderByPosition(SEED))).toEqual([
        'Por Contactar',
        'Esperando Recepción',
        'En Cotización',
        'Aprobado',
        'Por Entregar',
        'Completado',
        'Cancelado',
        'Abandonado',
      ])
    })

    it('keeps the caller order for equal positions (stable)', () => {
      const tied = [
        { name: 'B', type: 'Open', position: 2 },
        { name: 'A', type: 'Open', position: 2 },
        { name: 'C', type: 'Open', position: 1 },
      ]
      expect(names(orderByPosition(tied))).toEqual(['C', 'B', 'A'])
    })

    it('does not mutate the array it was given', () => {
      const input = [...SEED]
      orderByPosition(input)
      expect(names(input)).toEqual(names(SEED))
    })
  })

  describe('stagePartition: partition by type, never by name', () => {
    it('splits flow stages from the won and lost outcomes', () => {
      const { steps, won, lost } = partitionStages(SEED)
      expect(names(steps)).toEqual([
        'Por Contactar',
        'Esperando Recepción',
        'En Cotización',
        'Aprobado',
        'Por Entregar',
      ])
      expect(names(won)).toEqual(['Completado'])
      expect(names(lost)).toEqual(['Cancelado', 'Abandonado'])
    })

    it('treats Ongoing and On Hold as flow stages', () => {
      expect(FLOW_TYPES).toEqual(['Open', 'Ongoing', 'On Hold'])
      const mixed = [
        { name: 'Working', type: 'Ongoing', position: 1 },
        { name: 'Paused', type: 'On Hold', position: 2 },
        { name: 'Sold', type: 'Won', position: 3 },
      ]
      expect(names(partitionStages(mixed).steps)).toEqual(['Working', 'Paused'])
    })

    it('partitions an English twin set identically — no name lookup anywhere', () => {
      const english = SEED.map((s, i) => ({ ...s, name: `EN-${i}` }))
      const es = partitionStages(SEED)
      const en = partitionStages(english)
      expect(en.steps.map((s) => s.position)).toEqual(
        es.steps.map((s) => s.position),
      )
      expect(en.won.map((s) => s.position)).toEqual(
        es.won.map((s) => s.position),
      )
      expect(en.lost.map((s) => s.position)).toEqual(
        es.lost.map((s) => s.position),
      )
    })

    it('survives an empty or junk status list', () => {
      expect(partitionStages()).toEqual({ steps: [], won: [], lost: [] })
      expect(partitionStages([{ name: 'X' }]).steps).toEqual([])
    })
  })

  describe('stagePartition: outcome', () => {
    it('reads the outcome off the type of the current status', () => {
      expect(outcomeOf(SEED, 'Completado')).toBe('won')
      expect(outcomeOf(SEED, 'Abandonado')).toBe('lost')
      expect(outcomeOf(SEED, 'Aprobado')).toBe('')
      expect(outcomeOf(SEED, 'Approved')).toBe('')
      expect(outcomeOf(SEED, '')).toBe('')
    })
  })

  describe('stagePartition: stepperModel', () => {
    const stateOf = (model) => model.steps.map((s) => s.state)

    it('marks earlier stages past, the current one current, later ones future', () => {
      const m = stepperModel(SEED, 'En Cotización')
      expect(stateOf(m)).toEqual([
        'past',
        'past',
        'current',
        'future',
        'future',
      ])
      expect(m.outcome).toBe('')
      expect(m.unknown).toBe(false)
    })

    it('fills every flow stage once the deal is won', () => {
      const m = stepperModel(SEED, 'Completado')
      expect(stateOf(m)).toEqual(['past', 'past', 'past', 'past', 'past'])
      expect(m.outcome).toBe('won')
    })

    it('leaves the flow unfilled on a lost deal — we cannot know how far it got', () => {
      const m = stepperModel(SEED, 'Cancelado')
      expect(stateOf(m)).toEqual([
        'future',
        'future',
        'future',
        'future',
        'future',
      ])
      expect(m.outcome).toBe('lost')
    })

    it('flags a deal parked on a status outside the visible set', () => {
      // A hidden English twin, or a stage retired after the deal was created.
      const m = stepperModel(SEED, 'Approved')
      expect(m.unknown).toBe(true)
      expect(stateOf(m)).toEqual([
        'future',
        'future',
        'future',
        'future',
        'future',
      ])
    })

    it('is not unknown when the deal has no status at all', () => {
      expect(stepperModel(SEED, '').unknown).toBe(false)
    })

    it('offers the first Won status as the Ganado action and every Lost one', () => {
      const m = stepperModel(SEED, 'Aprobado')
      expect(m.won[0].name).toBe('Completado')
      expect(names(m.lost)).toEqual(['Cancelado', 'Abandonado'])
    })

    it('carries probability through for the tooltip', () => {
      const m = stepperModel(SEED, 'Aprobado')
      expect(m.steps.find((s) => s.name === 'Aprobado').probability).toBe(75)
    })
  })

  describe('stagePartition: colour tokens', () => {
    it('recovers the palette from the raw Desk value', () => {
      expect(paletteOf('green')).toBe('green')
      expect(paletteOf('violet')).toBe('violet')
    })

    it('recovers it from the tailwind class the statuses store builds', () => {
      // statusesStore runs parseColor() over every row: 'green' → '!text-green-700'.
      expect(paletteOf('!text-green-700')).toBe('green')
      expect(paletteOf('!text-ink-gray-9')).toBe('gray')
    })

    it('folds anything unmapped (black, empty, a custom seed) to gray', () => {
      expect(paletteOf('black')).toBe('gray')
      expect(paletteOf('')).toBe('gray')
      expect(paletteOf(undefined)).toBe('gray')
    })

    it('emits design tokens so the stepper works in dark mode too', () => {
      expect(stageInk('green', 8)).toBe('var(--ink-green-8)')
      expect(stageSurface('green', 3)).toBe('var(--surface-green-3)')
    })

    it('tints a hex colour instead of pretending it is a token ramp', () => {
      expect(stageInk('#1c2230')).toBe('#1c2230')
      expect(stageSurface('#1c2230')).toBe('#1c22301a')
      expect(stageSurface('#abc')).toBe('#aabbcc1a')
    })
  })
})

// Deal 360 stage stepper: a standard stage reads in Spanish, a tenant's own
// stage reads as written, and a pick still emits the stored stage name.
describe('stageStepperLabels', () => {
  beforeAll(() => useStubs('stageStepperLabels'))

  const CATALOG = {
    Qualification: 'Calificación',
    'Proposal/Quotation': 'Propuesta/Cotización',
    Negotiation: 'Negociación',
    Won: 'Ganado',
    Lost: 'Perdido',
  }

  const identity = globalThis.__

  const STAGES = [
    { name: 'Qualification', type: 'Open', position: 1, probability: 10 },
    {
      name: 'Proposal/Quotation',
      type: 'Ongoing',
      position: 2,
      probability: 50,
    },
    { name: 'Esperando Recepción', type: 'Open', position: 3, probability: 30 },
    { name: 'Won', type: 'Won', position: 4, probability: 100 },
    { name: 'Lost', type: 'Lost', position: 5, probability: 0 },
  ]

  let app

  let el

  let changes

  function mount(current) {
    changes = []
    el = document.createElement('div')
    document.body.appendChild(el)
    app = createApp({
      render: () =>
        h(StageStepper, {
          statuses: STAGES,
          current,
          onChange: (name) => changes.push(name),
        }),
    })
    app.config.globalProperties.__ = (text) => globalThis.__(text)
    app.mount(el)
  }

  beforeEach(() => {
    globalThis.__ = (text) => CATALOG[text] || text
    window.translated_doctypes = ['CRM Deal Status', 'CRM Lead Status']
  })

  afterEach(() => {
    app?.unmount()
    el?.remove()
    globalThis.__ = identity
    delete window.translated_doctypes
  })

  describe('stage stepper labels', () => {
    it('draws standard stages in Spanish and keeps custom ones as written', async () => {
      mount('Qualification')
      await nextTick()
      const segments = [...el.querySelectorAll('[data-tip] button')].map((b) =>
        b.textContent.trim(),
      )
      expect(segments).toEqual([
        'Calificación',
        'Propuesta/Cotización',
        'Esperando Recepción',
      ])
      expect(el.querySelector('[data-tip]').dataset.tip).toBe(
        'Calificación · 10%',
      )
      expect(el.querySelector('[data-options]').dataset.options).toBe('Perdido')
    })
    it('emits the stored stage name when a translated segment is picked', async () => {
      mount('Qualification')
      await nextTick()
      const proposal = [...el.querySelectorAll('[data-tip] button')].find(
        (b) => b.textContent.trim() === 'Propuesta/Cotización',
      )
      proposal.click()
      expect(changes).toEqual(['Proposal/Quotation'])
    })
    it('names the lost stage a closed deal sits on in Spanish', async () => {
      mount('Lost')
      await nextTick()
      const buttons = [...el.querySelectorAll('button')].map((b) =>
        b.textContent.trim(),
      )
      expect(buttons).toContain('Perdido · Perdido')
    })
    it('shows a legacy stage outside the visible set by its Spanish name', async () => {
      mount('Negotiation')
      await nextTick()
      expect(el.textContent).toContain('Negociación')
      expect(el.textContent).not.toContain('Negotiation')
    })
  })
})

describe('repairReadyStage', () => {
  beforeAll(() => useStubs('repairReadyStage'))

  const stage = (name, hidden = 0, type = 'Open') => ({ name, hidden, type })

  describe('repair ready quick action', () => {
    it('uses Listo para Entregar when the canonical stage exists', () => {
      expect(
        repairReadyStage([stage('Por Entregar'), stage('Listo para Entregar')])
          .name,
      ).toBe('Listo para Entregar')
    })
    it('still works before the site rename', () => {
      expect(repairReadyStage([stage('Por Entregar')]).name).toBe(
        'Por Entregar',
      )
    })
    it('respects the visible tenant language and excludes legacy aliases', () => {
      expect(
        repairReadyStage([
          stage('Listo para Entregar', 1),
          stage('Por Entregar', 1),
          stage('Ready for Pickup', '0'),
        ]).name,
      ).toBe('Ready for Pickup')
    })
    it('supports mail-in workshops', () => {
      expect(repairReadyStage([stage('Ready to Ship')]).name).toBe(
        'Ready to Ship',
      )
    })
    it('does not select a missing, hidden or terminal stage', () => {
      expect(
        repairReadyStage([
          stage('Por Entregar', 1),
          stage('Listo para Entregar', 0, 'Won'),
        ]),
      ).toBeNull()
      expect(repairReadyStage()).toBeNull()
    })
  })
})

describe('pipelineConfiguration', () => {
  beforeAll(() => useStubs('pipelineConfiguration'))

  const pipeline = {
    name: 'sales-a',
    sales_company: 'Company A',
    currency: 'USD',
    stages: [
      { name: 'Historic', archived: 1, type: 'Ongoing' },
      { name: 'Qualification', archived: 0, type: 'Open' },
      { name: 'Negotiation', archived: 0, type: 'Ongoing' },
      { name: 'Won', archived: 0, type: 'Won' },
    ],
  }

  describe('pipeline selection', () => {
    it('offers only active stages for new entry', () => {
      expect(activePipelineStages(pipeline).map((s) => s.name)).toEqual([
        'Qualification',
        'Negotiation',
        'Won',
      ])
    })
    it('preserves a compatible stage and company context on explicit selection', () => {
      expect(pipelineSelection(pipeline, 'Negotiation')).toEqual({
        pipeline: 'sales-a',
        sales_company: 'Company A',
        currency: 'USD',
        status: 'Negotiation',
      })
    })
    it('chooses an open starting stage instead of entering archived history', () => {
      expect(pipelineSelection(pipeline, 'Historic').status).toBe(
        'Qualification',
      )
    })
    it('shows archived current history without allowing new entry', () => {
      expect(pipelineStageOptions(pipeline, 'Historic')[0]).toEqual({
        label: 'Historic · Archived',
        value: 'Historic',
        disabled: true,
      })
      expect(
        pipelineStageOptions(pipeline).some(
          (option) => option.value === 'Historic',
        ),
      ).toBe(false)
    })
    it('keeps pipeline filters through saved views and record return', () => {
      expect(dealListState({ pipeline: 'sales-a' }).pipeline).toBe('sales-a')
      expect(
        filtersToContext(viewFilters({ pipeline: 'sales-a' })).pipeline,
      ).toBe('sales-a')
    })
  })
})

describe('pipelineStages', () => {
  beforeAll(() => useStubs('pipelineStages'))

  const pipelines = [
    {
      name: 'shop-sales',
      is_default: 1,
      archived: 0,
      stages: [
        { name: 'Nuevo', type: 'Open', probability: 10 },
        { name: 'Cotizado', type: 'Ongoing', probability: 50 },
        { name: 'Viejo', type: 'Ongoing', archived: 1 },
        { name: 'Ganado', type: 'Won', probability: 100 },
        { name: 'Perdido', type: 'Lost', probability: 0 },
      ],
    },
    {
      name: 'legacy-sales',
      is_default: 0,
      stages: [{ name: 'Approved', type: 'Open' }],
    },
  ]

  const option = (value, type) => ({ value, label: value, type })

  describe('a deal moves through its pipeline stages', () => {
    it('lists the live stages of the deal pipeline', () => {
      expect(
        pipelineStages(pipelines, 'shop-sales').map((s) => s.name),
      ).toEqual(['Nuevo', 'Cotizado', 'Ganado', 'Perdido'])
    })
    it('falls back (null) without a pipeline or for one the user cannot see', () => {
      expect(pipelineStages(pipelines, '')).toBeNull()
      expect(pipelineStages(pipelines, 'secret')).toBeNull()
    })
  })

  describe('board drops', () => {
    const columns = [
      option('Nuevo', 'Open'),
      option('Ganado', 'Won'),
      option('Perdido', 'Lost'),
    ]
    it('asks for a reason on a Lost column and treats Won as an outcome', () => {
      expect(stageMove(columns, 'Perdido')).toBe('lost')
      expect(stageMove(columns, 'Ganado')).toBe('outcome')
      expect(stageMove(columns, 'Nuevo')).toBe('flow')
    })
    it('shows the default pipeline first and only other stages that hold deals', () => {
      const options = [
        option('Approved', 'Open'),
        option('Ready for Pickup', 'Open'),
        option('Nuevo', 'Open'),
        option('Cotizado', 'Ongoing'),
        option('Ganado', 'Won'),
        option('Perdido', 'Lost'),
      ]
      const counts = {
        Approved: { count: 3 },
        'Ready for Pickup': { count: 0 },
      }
      expect(
        boardStages(options, pipelines, '', counts).map((o) => o.value),
      ).toEqual(['Nuevo', 'Cotizado', 'Ganado', 'Perdido', 'Approved'])
    })
    it('keeps a chosen pipeline exactly as configured', () => {
      const options = [option('Approved', 'Open')]
      expect(boardStages(options, pipelines, 'legacy-sales', {})).toEqual(
        options,
      )
    })
  })
})
