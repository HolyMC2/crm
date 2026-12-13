import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import PipelineAnalysis from '@/pages/PipelineAnalysis.vue'
import { workloadError } from '@/utils/workloadError'
import WorkloadView from '@/pages/WorkloadView.vue'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({
  call: null,
  route: null,
  push: null,
  replace: null,
  pipelines: null,
}))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      pipelineAnalysisPage: async () => {
        const { reactive } = await import('vue')
        return {
          call: (...args) => state.call(...args),
          createResource: () => reactive({ ...state.pipelines }),
        }
      },
      workloadRecovery: () => ({ call: mocks.call }),
      workloadUrlState: () => ({ call: mocks2.call }),
    },
    importOriginal,
  ),
)

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      pipelineAnalysisPage: () => ({
        useRoute: () => state.route,
        // beforeEach and currentRoute: what the «Filtros» sheet's history reads
        useRouter: () => ({
          push: state.push,
          replace: state.replace,
          beforeEach: () => {},
          currentRoute: { value: { fullPath: '/pipeline-analysis' } },
        }),
      }),
      workloadRecovery: async () => {
        const { reactive } = await import('vue')
        const route = reactive({ path: '/workload', query: {} })
        mocks.route = route
        const go = (method) => (location) => {
          mocks.navigations.push([method, location.query])
          route.query = { ...location.query }
          return Promise.resolve()
        }
        return {
          onBeforeRouteLeave: (callback) => {
            mocks.leave = callback
          },
          useRoute: () => route,
          useRouter: () => ({
            push: go('push'),
            replace: go('replace'),
            beforeEach: () => {},
            currentRoute: { value: { fullPath: '/workload' } },
          }),
        }
      },
      workloadUrlState: async () => {
        const { reactive } = await import('vue')
        const route = reactive({ path: '/workload', query: {} })
        mocks2.route = route
        const go = (method) => (location) => {
          mocks2.navigations.push([method, location.query])
          route.query = { ...location.query }
          return Promise.resolve()
        }
        return {
          onBeforeRouteLeave: () => {},
          useRoute: () => route,
          useRouter: () => ({
            push: go('push'),
            replace: go('replace'),
            beforeEach: () => {},
            currentRoute: { value: { fullPath: '/workload' } },
          }),
        }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/utils', () => ({ formatDate: (d) => d }))

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  leave: null,
  route: null,
  navigations: [],
}))

// live refresh rides the app socket; its own unit covers it
vi.mock('@/composables/liveList', () => ({ useLiveList: () => ({}) }))

const mocks2 = vi.hoisted(() => ({
  call: vi.fn(),
  route: null,
  navigations: [],
}))

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  mocks2.mobile = ref(false)
  return { isMobile: mocks2.mobile }
})

describe('pipelineAnalysisPage', () => {
  beforeAll(() => useStubs('pipelineAnalysisPage'))

  const FUNNEL = {
    stages: [
      { stage: 'Nuevo', status: 'Nuevo', type: 'Open', position: 1, count: 6 },
      {
        stage: 'Propuesta',
        status: 'Propuesta',
        type: 'Ongoing',
        position: 2,
        count: 2,
      },
      { stage: 'Cierre', status: 'Cierre', type: 'Won', position: 3, count: 2 },
      { stage: 'Baja', status: 'Baja', type: 'Lost', position: 4, count: 3 },
    ],
    historical_stages: [],
    unclassified_stages: [],
    total: 13,
  }

  const PIPELINES = [
    { name: 'P-OLD', pipeline_name: 'Viejo', archived: 1, is_default: 0 },
    { name: 'P-1', pipeline_name: 'Ventas', archived: 0, is_default: 1 },
  ]

  let app, root

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  async function mount({ query = {}, call, pipelines = PIPELINES } = {}) {
    state.route = reactive({ path: '/pipeline-analysis', query })
    state.push = vi.fn()
    state.replace = vi.fn((to) => (state.route.query = to.query))
    state.pipelines = { data: pipelines, fetched: true }
    state.call = vi.fn(
      call ||
        ((method) =>
          Promise.resolve(
            method === 'crm.api.doc.aggregate_deal_metrics'
              ? {
                  currency: 'EUR',
                  stages: [{ status: 'Cierre', commercial_value: 500 }],
                }
              : FUNNEL,
          )),
    )
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({ render: () => h(PipelineAnalysis) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    await flush()
  }

  describe('Embudo page', () => {
    it('pins the default pipeline in the URL and loads current + previous period', async () => {
      await mount({
        query: { period: 'custom', from: '2026-03-01', to: '2026-03-10' },
      })
      expect(state.replace).toHaveBeenCalledWith({
        path: '/pipeline-analysis',
        query: {
          pipeline: 'P-1',
          period: 'custom',
          from: '2026-03-01',
          to: '2026-03-10',
        },
      })
      const funnels = state.call.mock.calls.filter(
        ([m]) => m === 'crm.api.dashboard.get_pipeline_funnel',
      )
      expect(funnels.map(([, p]) => p)).toEqual([
        {
          from_date: '2026-03-01',
          to_date: '2026-03-10',
          filters: { pipeline: 'P-1' },
        },
        {
          from_date: '2026-02-19',
          to_date: '2026-02-28',
          filters: { pipeline: 'P-1' },
        },
      ])
      const metrics = state.call.mock.calls.find(
        ([m]) => m === 'crm.api.doc.aggregate_deal_metrics',
      )[1]
      expect(metrics.filters).toEqual([
        ['creation', '>=', '2026-03-01'],
        ['creation', '<', '2026-03-11'],
        ['pipeline', '=', 'P-1'],
      ])
    })

    it('renders the ladder, marks one biggest drop and drills into Deals with the cohort', async () => {
      await mount({
        query: {
          pipeline: 'P-1',
          period: 'custom',
          from: '2026-03-01',
          to: '2026-03-10',
        },
      })
      const stages = [...root.querySelectorAll('[data-drill="stage"]')]
      expect(stages.map((b) => b.dataset.status)).toEqual([
        'Nuevo',
        'Propuesta',
      ])
      const biggest = root.querySelectorAll('[data-biggest]')
      expect(biggest).toHaveLength(1)
      // Nuevo: 4 of 10 move on (40 %) · Propuesta: 2 of 4 (50 %)
      expect(biggest[0].dataset.status).toBe('Nuevo')
      root.querySelector('[data-drill="drop"][data-status="Propuesta"]').click()
      expect(state.push).toHaveBeenLastCalledWith({
        path: '/deals',
        query: {
          report: 'pipeline',
          status: 'Propuesta',
          pipeline: 'P-1',
          created_from: '2026-03-01',
          created_to: '2026-03-10',
        },
      })
      root.querySelector('[data-drill="lost"][data-status="Baja"]').click()
      expect(state.push.mock.lastCall[0].query.status).toBe('Baja')
    })

    it('keeps period changes in the URL so Back restores them', async () => {
      await mount({ query: { pipeline: 'P-1', period: '90d' } })
      root.querySelector('[data-chip="month"]').click()
      expect(state.push).toHaveBeenLastCalledWith({
        path: '/pipeline-analysis',
        query: { pipeline: 'P-1', period: 'month' },
      })
    })

    it('names the pipeline on the page and changes it from the «Filtros» sheet', async () => {
      await mount({ query: { pipeline: 'P-1', period: '90d' } })
      expect(
        root.querySelector('[data-testid="pipeline-name"]').textContent,
      ).toBe('Ventas')
      const filters = root.querySelector('[data-ui-filters-chip]')
      expect(filters.getAttribute('aria-label')).toBe('Filters')
      filters.click()
      await flush()
      const sheet = document.querySelector('[role="dialog"]')
      expect(sheet.textContent).toContain('Viejo · Archivado')
      sheet.querySelector('[data-testid="pipeline-P-OLD"]').click()
      expect(state.push).toHaveBeenLastCalledWith({
        path: '/pipeline-analysis',
        query: { pipeline: 'P-OLD', period: '90d' },
      })
    })

    it('counts a pipeline other than the default as one filter, and one pipeline needs no sheet', async () => {
      await mount({ query: { pipeline: 'P-OLD', period: '90d' } })
      expect(
        root.querySelector('[data-ui-filters-chip]').getAttribute('aria-label'),
      ).toBe('1 filters on')
      app.unmount()
      root.remove()
      await mount({
        query: { pipeline: 'P-1' },
        pipelines: [PIPELINES[1]],
      })
      expect(root.querySelector('[data-ui-filters-chip]')).toBeNull()
      expect(root.querySelector('[data-testid="pipeline-name"]')).toBeNull()
    })

    it('shows a skeleton while loading, then an empty state for a pipeline without deals', async () => {
      const pending = []
      await mount({
        query: { pipeline: 'P-1' },
        call: (method) =>
          method === 'crm.api.dashboard.get_pipeline_funnel'
            ? new Promise((r) => pending.push(r))
            : Promise.resolve(null),
      })
      expect(
        root.querySelector('[data-testid="funnel-skeleton"]'),
      ).not.toBeNull()
      pending.forEach((r) => r({ stages: [], total: 0 }))
      await flush()
      expect(root.querySelector('[data-testid="funnel-empty"]')).not.toBeNull()
    })

    it('shows an error with retry and stays count-only when amounts are denied', async () => {
      await mount({
        query: { pipeline: 'P-1' },
        call: () => Promise.reject(new Error('denied')),
      })
      expect(root.querySelector('[role="alert"]')).not.toBeNull()

      await mount({
        query: { pipeline: 'P-1' },
        call: (method) =>
          method === 'crm.api.doc.aggregate_deal_metrics'
            ? Promise.reject(new Error('amounts'))
            : Promise.resolve(FUNNEL),
      })
      expect(root.querySelector('[role="alert"]')).toBeNull()
      expect(root.textContent).toContain('Valores no disponibles')
      expect(root.textContent).not.toContain('Valor ganado')
    })
  })
})

describe('workloadRecovery', () => {
  beforeAll(() => useStubs('workloadRecovery'))

  const cleanups = []

  beforeEach(() => {
    mocks.call.mockReset()
    mocks.leave = null
    mocks.navigations.length = 0
    if (mocks.route) mocks.route.query = {}
    sessionStorage.clear()
  })

  afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

  async function mount() {
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp(WorkloadView)
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await vi.waitFor(() => expect(mocks.call).toHaveBeenCalled())
    await nextTick()
    return el
  }

  const workload = {
    agents: [{ user: 'seller@example.test', full_name: 'Ana', open_total: 1 }],
    capacity: { cap: 5 },
    unassigned: {},
    candidates: [
      { user: 'target@example.test', full_name: 'Beto', eligible: true },
    ],
  }

  describe('workload recovery', () => {
    it.each([
      [{ exc_type: 'PermissionError' }, 'permission'],
      [{ status: 403 }, 'permission'],
      [{ status: 401 }, 'session'],
      [{ exc_type: 'AuthenticationError' }, 'session'],
      [{ exc_type: 'ModuleNotFoundError' }, 'unavailable'],
      [{ status: 503 }, 'unavailable'],
      [
        { status: 500, message: 'Permission lookup failed internally' },
        'transient',
      ],
      [new TypeError('Failed to fetch'), 'transient'],
    ])(
      'classifies structured errors without mistaking server failures for denied access',
      (error, kind) => {
        expect(workloadError(error)).toBe(kind)
      },
    )

    it('shows connection recovery, retries, then displays the real empty state', async () => {
      mocks.call
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce({ agents: [] })
      const el = await mount()
      expect(el.textContent).toContain('Revisa tu conexión')
      expect(el.textContent).not.toContain('requiere un rol de CRM')
      expect(el.textContent).not.toContain('Nadie en la rotación')
      el.querySelector('[role="alert"] button').click()
      await vi.waitFor(() =>
        expect(el.textContent).toContain('Nadie en la rotación'),
      )
      expect(el.querySelector('[role="alert"]')).toBeNull()
    })

    it('shows a true CRM role denial and can recover after permissions change', async () => {
      mocks.call
        .mockRejectedValueOnce({ exc_type: 'PermissionError', status: 403 })
        .mockResolvedValueOnce(workload)
      const el = await mount()
      expect(el.textContent).toContain('requiere un rol de CRM')
      el.querySelector('[role="alert"] button').click()
      await vi.waitFor(() => expect(el.textContent).toContain('Ana'))
      expect(el.querySelector('[role="alert"]')).toBeNull()
    })

    it('separates unavailable service from an empty rotation', async () => {
      mocks.call.mockRejectedValueOnce({ exc_type: 'ModuleNotFoundError' })
      const el = await mount()
      expect(el.textContent).toContain('El servicio no está disponible')
      expect(el.textContent).not.toContain('Nadie en la rotación')
    })

    it('keeps a failed conversation load out of the empty state and allows retry', async () => {
      let itemCalls = 0
      mocks.call.mockImplementation(async (url) => {
        if (url.endsWith('get_workload')) return workload
        if (++itemCalls === 1) throw new TypeError('Failed to fetch')
        return { items: [], total: 0 }
      })
      const el = await mount()
      await vi.waitFor(() =>
        expect(el.textContent).toContain(
          'No se pudieron cargar las conversaciones',
        ),
      )
      expect(el.textContent).not.toContain('Sin conversaciones')
      el.querySelector('[role="alert"] button').click()
      await vi.waitFor(() =>
        expect(el.textContent).toContain('Sin conversaciones'),
      )
      expect(itemCalls).toBe(2)
    })

    it('retains only failed commands with their original version after partial reassignment', async () => {
      const records = [1, 2].map((number) => ({
        doctype: 'CRM Deal',
        name: `deal-${number}`,
        label: `Deal ${number}`,
        owner: 'seller@example.test',
        modified: `2026-09-26 10:00:0${number}`,
      }))
      const commands = records.map(({ doctype, name, owner, modified }) => ({
        doctype,
        name,
        owner,
        modified,
      }))
      mocks.call.mockImplementation(async (url) => {
        if (url.endsWith('get_workload')) return workload
        if (url.endsWith('get_work_items')) return { items: records, total: 2 }
        return {
          results: [
            { ...commands[0], ok: true },
            {
              ...commands[1],
              ok: false,
              error: 'This record changed. Reload it before reassigning.',
            },
          ],
        }
      })
      const el = await mount()
      await vi.waitFor(() =>
        expect(el.querySelectorAll('input[type="checkbox"]')).toHaveLength(2),
      )
      el.querySelectorAll('input[type="checkbox"]').forEach((input) =>
        input.click(),
      )
      // The reassignment bar appears once something is selected.
      await nextTick()
      const target = [...el.querySelectorAll('select')].at(-1)
      target.value = 'target@example.test'
      target.dispatchEvent(new Event('change', { bubbles: true }))
      await nextTick()
      const move = [...el.querySelectorAll('button')].find((button) =>
        button.textContent.includes('Reasignar selección'),
      )
      move.click()
      await vi.waitFor(() =>
        expect(el.textContent).toContain('This record changed.'),
      )
      expect(el.textContent).toContain('1 seleccionados')
      expect(el.textContent).toContain(
        'Responsables de tareas vinculadas conservados',
      )
      expect(mocks.call).toHaveBeenCalledWith(
        'crm.api.workload.reassign_bulk',
        {
          items: commands,
          target: 'target@example.test',
          filters: { pipeline: '', company: '' },
        },
      )
      const moveAgain = () =>
        [...el.querySelectorAll('button')].find((button) =>
          button.textContent.includes('Reasignar selección'),
        )
      await vi.waitFor(() => expect(moveAgain()?.disabled).toBe(false))
      moveAgain().click()
      await vi.waitFor(() =>
        expect(
          mocks.call.mock.calls.filter(([url]) =>
            url.endsWith('reassign_bulk'),
          ),
        ).toHaveLength(2),
      )
      expect(
        mocks.call.mock.calls.filter(([url]) =>
          url.endsWith('reassign_bulk'),
        )[1][1].items,
      ).toEqual([commands[1]])
    })

    it('opens unassigned tasks with exact scope, and preserves pagination for return', async () => {
      sessionStorage.setItem(
        'crm.workload.queue.v2',
        JSON.stringify({
          pipeline: 'team-a',
          company: 'company-a',
          kind: 'tasks',
          owner: '',
          offset: 25,
        }),
      )
      mocks.call.mockImplementation(async (url) =>
        url.endsWith('get_workload')
          ? workload
          : { items: [], total: 26, has_more: false },
      )
      const el = await mount()
      await vi.waitFor(() =>
        expect(mocks.call).toHaveBeenCalledWith(
          'crm.api.workload.get_work_items',
          {
            filters: { pipeline: 'team-a', company: 'company-a' },
            kind: 'tasks',
            owner: '',
            overdue: false,
            due_today: false,
            offset: 25,
          },
        ),
      )
      expect(el.textContent).toContain('Página 2')
      expect(el.textContent).toContain('Cola · Sin asignar')
      expect(el.querySelector('a[href="/app/assignment-rule"]')).not.toBeNull()
    })
    it('does not fabricate empty totals or capacity while the first response is delayed', async () => {
      let resolve
      mocks.call.mockImplementation(
        () =>
          new Promise((done) => {
            resolve = done
          }),
      )
      const el = await mount()
      expect(el.querySelector('[role="status"]')?.textContent).toContain(
        'Cargando el alcance seleccionado',
      )
      expect(el.textContent).not.toContain('Sin límite orientativo')
      expect(el.textContent).not.toContain('Prospectos abiertos')
      resolve({ agents: [] })
    })

    it('hides prior counts and rows while a new scope response is delayed', async () => {
      let resolveScope
      mocks.call.mockImplementation(async (url, args) => {
        if (url.endsWith('get_workload')) {
          if (args.filters.pipeline === 'next')
            return new Promise((resolve) => {
              resolveScope = resolve
            })
          return {
            ...workload,
            summary: { open_deals: 41 },
            pipelines: [{ name: 'next', label: 'Next scope' }],
          }
        }
        if (args.filters.pipeline === 'next') return { items: [], total: 0 }
        return {
          items: [
            {
              doctype: 'CRM Deal',
              name: 'old-scope',
              label: 'Old scope row',
              modified: 'old',
              owner: '',
            },
          ],
          total: 1,
        }
      })
      const el = await mount()
      await vi.waitFor(() => expect(el.textContent).toContain('Old scope row'))
      el.querySelector(
        '[data-testid="workload-filters"] [data-chip="next"]',
      ).click()
      await nextTick()
      expect(el.querySelector('[role="status"]')).not.toBeNull()
      expect(el.textContent).not.toContain('Old scope row')
      expect(el.textContent).not.toContain('41')
      resolveScope({ agents: [], summary: { open_deals: 0 } })
    })

    it('blocks route/record leave and warns before unload while reassignment is uncertain', async () => {
      let finish
      const record = {
        doctype: 'CRM Deal',
        name: 'pending',
        label: 'Pending record',
        owner: '',
        modified: 'old',
      }
      mocks.call.mockImplementation(async (url) => {
        if (url.endsWith('get_workload')) return workload
        if (url.endsWith('get_work_items')) return { items: [record], total: 1 }
        return new Promise((resolve) => {
          finish = resolve
        })
      })
      const el = await mount()
      await vi.waitFor(() =>
        expect(el.querySelector('input[type="checkbox"]')).not.toBeNull(),
      )
      el.querySelector('input[type="checkbox"]').click()
      await nextTick()
      const target = [...el.querySelectorAll('select')].at(-1)
      target.value = 'target@example.test'
      target.dispatchEvent(new Event('change', { bubbles: true }))
      await nextTick()
      ;[...el.querySelectorAll('button')]
        .find((button) => button.textContent.includes('Reasignar selección'))
        .click()
      await nextTick()
      expect(mocks.leave()).toBe(false)
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
      const click = new MouseEvent('click', { bubbles: true, cancelable: true })
      el.querySelector('a[href="/crm/deals/pending"]').dispatchEvent(click)
      expect(click.defaultPrevented).toBe(true)
      expect(el.textContent).toContain('1 seleccionados')
      finish({
        results: [{ ...record, ok: false, error: 'Reload this record' }],
      })
      await vi.waitFor(() => expect(mocks.leave()).toBe(true))
      expect(el.textContent).toContain('1 seleccionados')
    })
  })
})

describe('workloadUrlState', () => {
  beforeAll(() => useStubs('workloadUrlState'))

  const asOf = '2026-09-28 10:00:00'

  const workload = {
    as_of: asOf,
    agents: [
      {
        user: 'calm@example.test',
        full_name: 'Calm',
        open_total: 1,
        open_tasks: 0,
        overdue_tasks: 0,
        due_today: 0,
      },
      {
        user: 'late@example.test',
        full_name: 'Late',
        open_total: 2,
        open_tasks: 3,
        overdue_tasks: 2,
        due_today: 1,
      },
    ],
    total_agents: 2,
    capacity: { cap: 10 },
    unassigned: {},
    summary: { open_tasks: 3, overdue_tasks: 2, due_today: 1 },
    candidates: [],
    scope: 'team',
    can_reassign: true,
  }

  const itemCalls = () =>
    mocks2.call.mock.calls
      .filter(([url]) => url.endsWith('get_work_items'))
      .map(([, args]) => args)

  const cleanups = []

  beforeEach(() => {
    mocks2.call.mockReset()
    mocks2.navigations.length = 0
    mocks2.route.query = {}
    sessionStorage.clear()
  })

  afterEach(() => {
    cleanups.splice(0).forEach((cleanup) => cleanup())
    mocks2.mobile.value = false
  })

  async function mount() {
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp(WorkloadView)
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await vi.waitFor(() => expect(el.textContent).toContain('Cola'))
    return el
  }

  describe('workload URL state', () => {
    beforeEach(() => {
      mocks2.call.mockImplementation(async (url, args) => {
        if (url.endsWith('get_workload')) return workload
        // Due-today queue: one task due later today for Late.
        if (args.due_today)
          return {
            items: [
              {
                doctype: 'CRM Task',
                name: '7',
                label: 'Call back',
                owner: 'late@example.test',
                status: 'Todo',
                modified: '2026-09-20 09:00:00',
                due_date: '2026-09-28 16:00:00',
              },
            ],
            total: 1,
            has_more: false,
          }
        return { items: [], total: 2, has_more: false }
      })
    })

    it('surfaces the person with overdue work first and shows the server due-today counts', async () => {
      const el = await mount()
      const people = [...el.querySelectorAll('[data-person]')].map((row) =>
        row.getAttribute('data-person'),
      )
      expect(people).toEqual(['late@example.test', 'calm@example.test'])
      const late = el.querySelector('[data-person="late@example.test"]')
      expect(
        late.querySelector('[aria-label="Late: Vencen hoy 1"]'),
      ).not.toBeNull()
      const calm = el.querySelector('[data-person="calm@example.test"]')
      expect(
        calm.querySelector('[aria-label="Calm: Vencen hoy 0"]'),
      ).not.toBeNull()
      // No client-side scan: the only item request is the visible queue.
      await vi.waitFor(() => expect(itemCalls()).toHaveLength(1))
      expect(itemCalls()[0]).toMatchObject({ kind: 'deals', due_today: false })
      expect(el.textContent).not.toContain('parcial')
      expect(el.textContent).not.toContain('1+')
    })

    it('shows — and keeps the bucket closed when the server sends no due-today count', async () => {
      const legacy = {
        ...workload,
        agents: workload.agents.map((agent) => {
          const copy = { ...agent }
          delete copy.due_today
          return copy
        }),
        summary: { open_tasks: 3, overdue_tasks: 2 },
      }
      mocks2.call.mockImplementation(async (url) =>
        url.endsWith('get_workload')
          ? legacy
          : { items: [], total: 0, has_more: false },
      )
      const el = await mount()
      const stat = el.querySelector('[aria-label="Late: Vencen hoy —"]')
      expect(stat).not.toBeNull()
      expect(stat.disabled).toBe(true)
      await vi.waitFor(() => expect(itemCalls()).toHaveLength(1))
    })

    it('opens a person bucket, writes it to the URL, and Back restores the previous queue', async () => {
      const el = await mount()
      const late = el.querySelector('[data-person="late@example.test"]')
      late.querySelector('[aria-label="Late: Vencidas 2"]').click()
      await vi.waitFor(() =>
        expect(itemCalls().at(-1)).toEqual({
          filters: { pipeline: '', company: '' },
          kind: 'tasks',
          owner: 'late@example.test',
          overdue: true,
          due_today: false,
          offset: 0,
        }),
      )
      expect(mocks2.navigations.at(-1)).toEqual([
        'push',
        { owner: 'late@example.test', kind: 'tasks', bucket: 'overdue' },
      ])
      expect(el.textContent).toContain('Cola · Late')
      expect(
        JSON.parse(sessionStorage.getItem('crm.workload.queue.v2')),
      ).toMatchObject({ owner: 'late@example.test', bucket: 'overdue' })

      // Browser Back: the route query returns to the default queue.
      mocks2.route.query = {}
      await vi.waitFor(() => expect(el.textContent).toContain('Cola · Todos'))
      expect(itemCalls().at(-1)).toMatchObject({
        kind: 'deals',
        owner: null,
        overdue: false,
      })
    })

    it('restores a shared link, including the due-today bucket', async () => {
      mocks2.route.query = {
        owner: 'late@example.test',
        kind: 'tasks',
        bucket: 'today',
      }
      const el = await mount()
      await vi.waitFor(() => expect(el.textContent).toContain('Call back'))
      const calls = itemCalls().filter(
        (args) => args.owner === 'late@example.test',
      )
      // One server-filtered request for the bucket; no scan past overdue rows.
      expect(calls).toEqual([
        {
          filters: { pipeline: '', company: '' },
          kind: 'tasks',
          owner: 'late@example.test',
          overdue: false,
          due_today: true,
          offset: 0,
        },
      ])
      expect(el.textContent).toContain('1 registros en total')
      expect(mocks2.navigations).toEqual([])
    })
  })

  describe('workload on a phone', () => {
    beforeEach(() => {
      mocks2.mobile.value = true
      mocks2.call.mockImplementation(async (url) =>
        url.endsWith('get_workload')
          ? workload
          : { items: [], total: 0, has_more: false },
      )
    })

    it('narrows by pipeline from a chip and by company from the «Filtros» sheet', async () => {
      mocks2.call.mockImplementation(async (url) =>
        url.endsWith('get_workload')
          ? {
              ...workload,
              pipelines: [
                { name: 'P-A', label: 'Retail', company: 'Alfa' },
                { name: 'P-B', label: 'Mayoreo', company: 'Beta' },
              ],
            }
          : { items: [], total: 0, has_more: false },
      )
      const el = await mount()
      const row = el.querySelector('[data-testid="workload-filters"]')
      expect(row.querySelector('[data-chip=""]').textContent.trim()).toBe(
        'All pipelines',
      )
      row.querySelector('[data-chip="P-B"]').click()
      await vi.waitFor(() =>
        expect(mocks2.navigations.at(-1)).toEqual([
          'push',
          { pipeline: 'P-B' },
        ]),
      )
      expect(
        mocks2.call.mock.calls.findLast(([url]) =>
          url.endsWith('get_workload'),
        )[1].filters,
      ).toEqual({ pipeline: 'P-B', company: '' })
      row.querySelector('[data-ui-filters-chip]').click()
      await nextTick()
      const sheet = await vi.waitFor(() => {
        const dialog = document.querySelector('[role="dialog"]')
        expect(dialog).toBeTruthy()
        return dialog
      })
      sheet.querySelector('[data-testid="workload-company-Beta"]').click()
      await vi.waitFor(() =>
        expect(mocks2.navigations.at(-1)).toEqual([
          'push',
          { pipeline: 'P-B', company: 'Beta' },
        ]),
      )
      await vi.waitFor(() =>
        expect(
          el.querySelector('[data-ui-filters-chip]').getAttribute('aria-label'),
        ).toBe('1 filters on'),
      )
    })

    it('offers no filter row with one pipeline choice and one company', async () => {
      mocks2.call.mockImplementation(async (url) =>
        url.endsWith('get_workload')
          ? { ...workload, companies: ['Alfa'] }
          : { items: [], total: 0, has_more: false },
      )
      const el = await mount()
      expect(el.querySelector('[data-testid="workload-filters"]')).toBeNull()
    })

    it('reads one line per person, worst first, and the row opens their queue', async () => {
      const el = await mount()
      const rows = [...el.querySelectorAll('[data-person]')]
      expect(rows.map((row) => row.getAttribute('data-person'))).toEqual([
        'late@example.test',
        'calm@example.test',
      ])
      expect(rows[0].textContent).toContain(
        '2 abiertos · 2 vencidas · 1 vence hoy · 3 tareas',
      )
      // zeros say nothing
      expect(rows[1].textContent).toContain('1 abierto')
      expect(rows[1].textContent).not.toContain('vencidas')
      // no per-count buttons in a phone row: the row is the one target
      expect(rows[0].querySelectorAll('button, a')).toHaveLength(1)
      rows[0].querySelector('button, a').click()
      await vi.waitFor(() =>
        expect(mocks2.navigations.at(-1)?.[1]).toMatchObject({
          owner: 'late@example.test',
        }),
      )
      // the shell bar has the title; the page does not repeat it
      expect(el.querySelector('h1')).toBeNull()
    })
  })

  describe('workload for a person without the manager role', () => {
    const own = {
      ...workload,
      agents: [
        { ...workload.agents[1], user: 'me@example.test', full_name: 'Yo' },
      ],
      total_agents: 1,
      candidates: [],
      scope: 'self',
      can_reassign: false,
    }
    const row = {
      doctype: 'CRM Deal',
      name: 'CRM-DEAL-1',
      label: 'Mi deal',
      owner: 'me@example.test',
      status: 'Open',
      modified: '2026-09-27 09:00:00',
    }
    beforeEach(() => {
      mocks2.call.mockImplementation(async (url) =>
        url.endsWith('get_workload')
          ? own
          : { items: [row], total: 1, has_more: false },
      )
    })

    it('shows only their own row and queue, without selection or reassignment', async () => {
      mocks2.route.query = { owner: 'late@example.test' }
      const el = await mount()
      await vi.waitFor(() => expect(el.textContent).toContain('Mi deal'))
      expect(el.querySelector('h1').textContent).toContain(
        'Tu carga de trabajo',
      )
      expect(
        el.querySelector('[data-testid="self-view-note"]').textContent,
      ).toContain('Reasignar registros a otra persona es tarea de un gerente')
      expect(el.textContent).toContain('Tu resumen')
      expect(el.textContent).not.toContain('Personas ·')
      expect(
        [...el.querySelectorAll('[data-person]')].map((r) => r.dataset.person),
      ).toEqual(['me@example.test'])
      expect(el.textContent).toContain('Cola · Yo')
      expect(el.textContent).not.toContain('Todos los propietarios')
      expect(el.querySelector('[data-row-check]')).toBeNull()
      expect(el.querySelector('[role="checkbox"]')).toBeNull()
      expect(el.textContent).not.toContain('Reasignar a')
      expect(
        mocks2.call.mock.calls.some(([url]) => url.endsWith('reassign_bulk')),
      ).toBe(false)
    })
  })
})
