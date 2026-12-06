import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  addDays,
  followUpDraftError,
  followUpDue,
  followUpFilters,
  followUpParts,
  followUpTaskDoc,
  followUpTaskValues,
} from '@/utils/dealFollowUp'
import {
  DEAL_GROUP_BYS,
  groupByLabel,
  groupRows,
  isGroupBy,
} from '@/utils/dealGroups'
import { dealListState } from '@/utils/dealListState'
import { dealQueues, queueKey, queueRoute } from '@/utils/dealQueues'
import {
  DEAL_VIEW_DOCTYPE,
  DEAL_VIEW_ROUTE,
  dealListViews,
  filtersToContext,
  isDealListView,
  viewContext,
  viewFilters,
  viewPayload,
} from '@/utils/dealViewSettings'
import {
  dealRowRoute,
  filterValues,
  nextStepRow,
  nextStepValue,
  pipelineStageOptions,
  selectedEquals,
  summarizeDealMetrics,
  withEqualsFilter,
  withMultiFilter,
  withPipelineFilter,
} from '@/utils/dealsListSummary'
import { dealRepairs, loadDealRepairs } from '@/composables/dealRepairs'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { call } from 'frappe-ui'
import DealConversations from '@/components/doco/inbox/DealConversations.vue'
import { useStubs } from './helpers/mockSwitch.js'

const api = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      dealRepairs: () => ({ call: api.call }),
      dealConversations: () => ({ call: vi.fn() }),
    },
    importOriginal,
  ),
)

describe('dealFollowUp', () => {
  beforeAll(() => useStubs('dealFollowUp'))

  describe('follow-up work queues', () => {
    it('distinguishes a missing task from a task awaiting a date', () => {
      expect(
        followUpFilters('missing', '2026-09-13', ['Ganado', 'Lost']),
      ).toEqual([
        ['next_activity_task', 'is', 'not set'],
        ['status', 'not in', ['Ganado', 'Lost']],
      ])
      expect(followUpFilters('undated')).toEqual([
        ['next_activity_task', 'is', 'set'],
        ['next_activity_at', 'is', 'not set'],
      ])
    })
    it('uses the supplied site day for disjoint overdue and today boundaries', () => {
      expect(followUpFilters('overdue', '2026-12-31')).toContainEqual([
        'next_activity_at',
        '<',
        '2026-12-31 00:00:00',
      ])
      expect(followUpFilters('today', '2026-12-31')).toContainEqual([
        'next_activity_at',
        'between',
        ['2026-12-31 00:00:00', '2026-12-31 23:59:59.999999'],
      ])
    })
    it('leaves all deals unconstrained and accepts a tenant with no closed statuses', () => {
      expect(followUpFilters('all')).toEqual([])
      expect(followUpFilters('missing')).toEqual([
        ['next_activity_task', 'is', 'not set'],
      ])
    })
  })

  describe('follow-up due date', () => {
    it('pins an hourless follow-up to the midnight the queues cut on', () => {
      expect(followUpDue('2026-09-16', '')).toBe('2026-09-16 00:00:00')
      expect(followUpDue('2026-09-16', '10:30')).toBe('2026-09-16 10:30:00')
      expect(followUpDue('2026-09-16', '10:30:45')).toBe('2026-09-16 10:30:45')
    })
    it('refuses anything that is not a date', () => {
      expect(followUpDue('', '10:30')).toBe('')
      expect(followUpDue('16/09/2026', '')).toBe('')
      expect(followUpDue('2026-09-16', 'a las diez')).toBe(
        '2026-09-16 00:00:00',
      )
    })
    it('splits a stored due date back into the fields the popover edits', () => {
      expect(followUpParts('2026-09-16 10:30:00')).toEqual({
        date: '2026-09-16',
        time: '10:30',
      })
      // midnight is the "no hour" marker, not a choice to show back
      expect(followUpParts('2026-09-16 00:00:00')).toEqual({
        date: '2026-09-16',
        time: '',
      })
      expect(followUpParts('')).toEqual({ date: '', time: '' })
      expect(followUpParts(null)).toEqual({ date: '', time: '' })
    })
    it('walks days on the site date, not the browser clock', () => {
      expect(addDays('2026-09-15', 1)).toBe('2026-09-16')
      expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
      expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
      expect(addDays('', 3)).toBe('')
    })
  })

  describe('the canonical follow-up task', () => {
    const draft = {
      deal: 'CRM-DEAL-2026-00042',
      owner: 'ana@example.invalid',
      title: '  Confirmar entrega  ',
      date: '2026-09-16',
      time: '09:15',
      type: 'Call',
    }

    it('inserts the same document Deal 360 does', () => {
      expect(followUpTaskDoc(draft)).toEqual({
        doctype: 'CRM Task',
        reference_doctype: 'CRM Deal',
        reference_docname: 'CRM-DEAL-2026-00042',
        assigned_to: 'ana@example.invalid',
        status: 'Todo',
        activity_type: 'Call',
        title: 'Confirmar entrega',
        due_date: '2026-09-16 09:15:00',
      })
    })
    it('never writes next_activity_* — those are derived from the task', () => {
      const doc = followUpTaskDoc(draft)
      expect(Object.keys(doc).some((k) => k.startsWith('next_activity'))).toBe(
        false,
      )
    })
    it('leaves an unowned deal unassigned instead of assigning an empty user', () => {
      expect('assigned_to' in followUpTaskDoc({ ...draft, owner: '' })).toBe(
        false,
      )
    })
    it('defaults the activity type and drops an undated due date', () => {
      const doc = followUpTaskDoc({
        deal: 'D',
        title: 'Llamar',
        date: '',
        type: '',
      })
      expect(doc.activity_type).toBe('Task')
      expect('due_date' in doc).toBe(false)
    })
    it('reschedules only what the popover edits', () => {
      expect(followUpTaskValues(draft)).toEqual({
        title: 'Confirmar entrega',
        activity_type: 'Call',
        due_date: '2026-09-16 09:15:00',
      })
      // clearing the date must null the column, not write an empty string
      expect(followUpTaskValues({ title: 'X', date: '' }).due_date).toBeNull()
    })
  })

  describe('follow-up draft validation', () => {
    it('names the rule that is broken so the caller owns the wording', () => {
      expect(followUpDraftError({ title: '', date: '2026-09-16' })).toBe(
        'title',
      )
      expect(followUpDraftError({ title: '   ', date: '2026-09-16' })).toBe(
        'title',
      )
      expect(followUpDraftError({ title: 'Llamar', date: '' })).toBe('date')
      expect(
        followUpDraftError({
          title: 'Llamar',
          date: '2026-09-16',
          time: '25:00',
        }),
      ).toBe('time')
      expect(
        followUpDraftError({ title: 'Llamar', date: '2026-09-16', time: '' }),
      ).toBe('')
    })
  })
})

describe('dealGroups', () => {
  beforeAll(() => useStubs('dealGroups'))

  const ROWS = [
    { name: 'D1', status: 'Aprobado', deal_owner: 'ana@example.invalid' },
    { name: 'D2', status: 'Por Contactar', deal_owner: 'beto@example.invalid' },
    { name: 'D3', status: 'Aprobado', deal_owner: 'ana@example.invalid' },
    { name: 'D4', status: '', deal_owner: '' },
  ]

  const STAGE_ORDER = ['Por Contactar', 'En Cotización', 'Aprobado']

  const names = (groups) => groups.map((g) => g.key)

  describe('group-by options', () => {
    it('offers no grouping as the default and rejects it as a dimension', () => {
      expect(DEAL_GROUP_BYS[0].key).toBe('none')
      expect(isGroupBy('none')).toBe(false)
      expect(isGroupBy('status')).toBe(true)
      expect(isGroupBy('currency')).toBe(false)
      expect(groupByLabel('currency')).toBe('Sin agrupar')
    })
    it('returns nothing to render when the list is not grouped', () => {
      expect(groupRows(ROWS, 'none')).toEqual([])
    })
  })

  describe('grouping by stage', () => {
    it('follows the visible stage order and leaves the unset group last', () => {
      expect(names(groupRows(ROWS, 'status', { order: STAGE_ORDER }))).toEqual([
        'Por Contactar',
        'Aprobado',
        '',
      ])
    })
    it('keeps a deal parked on a stage the taxonomy no longer shows', () => {
      const rows = [...ROWS, { name: 'D5', status: 'Abandonado' }]
      expect(names(groupRows(rows, 'status', { order: STAGE_ORDER }))).toEqual([
        'Por Contactar',
        'Aprobado',
        'Abandonado',
        '',
      ])
    })
    it('prefers the server count over the loaded rows and marks it exact', () => {
      const groups = groupRows(ROWS, 'status', {
        order: STAGE_ORDER,
        counts: { Aprobado: { count: 137 }, 'Por Contactar': { count: 12 } },
        complete: false,
      })
      const approved = groups.find((g) => g.key === 'Aprobado')
      expect([approved.count, approved.exact]).toEqual([137, true])
      expect(approved.rows.map((r) => r.name)).toEqual(['D1', 'D3'])
    })
    it('says a derived count is only the loaded page', () => {
      const [first] = groupRows(ROWS, 'status', {
        order: STAGE_ORDER,
        complete: false,
      })
      expect([first.count, first.exact]).toEqual([1, false])
      const [whole] = groupRows(ROWS, 'status', {
        order: STAGE_ORDER,
        complete: true,
      })
      expect([whole.count, whole.exact]).toEqual([1, true])
    })
  })

  describe('grouping by owner and by repair status', () => {
    it('labels an owner by name while keeping the email as the key', () => {
      const groups = groupRows(ROWS, 'deal_owner', {
        complete: true,
        labelOf: (email) =>
          ({ 'ana@example.invalid': 'Ana Ruiz' })[email] || email,
        emptyLabel: 'Sin responsable',
      })
      expect(groups.map((g) => [g.key, g.label, g.count])).toEqual([
        ['ana@example.invalid', 'Ana Ruiz', 2],
        ['beto@example.invalid', 'beto@example.invalid', 1],
        ['', 'Sin responsable', 1],
      ])
    })
    it('reads a value that is not on the row, like the repair enrichment', () => {
      const repair = { D1: 'En Trabajo', D2: 'En Trabajo', D3: 'Entregado' }
      const groups = groupRows(ROWS, 'repair_status', {
        complete: true,
        groupValue: (row) => repair[row.name] || '',
      })
      expect(groups.map((g) => [g.key, g.count])).toEqual([
        ['En Trabajo', 2],
        ['Entregado', 1],
        ['', 1],
      ])
    })
    it('groups nothing into nothing', () => {
      expect(groupRows([], 'status', { order: STAGE_ORDER })).toEqual([])
    })
  })
})

describe('dealListState', () => {
  beforeAll(() => useStubs('dealListState'))

  describe('deal list return context', () => {
    it('retains the worker’s filters, search, board, grouping, view and sort', () => {
      const state = {
        status: ['Aprobado'],
        source: [],
        owner: ['sales@example.invalid'],
        deals: [],
        followUp: 'today',
        search: 'pantalla',
        view: 'board',
        groupBy: 'deal_owner',
        viewName: '7',
        sort: { field: 'deal_name', dir: 'asc' },
      }
      expect(dealListState(state)).toEqual(state)
    })
    it('recovers from obsolete or malformed saved state', () => {
      expect(
        dealListState({
          status: 'Aprobado',
          owner: [null, 'sales'],
          view: 'missing',
          groupBy: 'none',
          sort: { field: 'not-a-field' },
        }),
      ).toEqual({
        status: [],
        source: [],
        owner: ['sales'],
        deals: [],
        followUp: 'all',
        search: '',
        view: 'list',
        groupBy: 'none',
        viewName: '',
        sort: { field: 'modified', dir: 'desc' },
      })
      expect(dealListState(null).view).toBe('list')
    })
    it('preserves a report creation cohort across record return', () => {
      expect(
        dealListState({
          pipeline: 'sales',
          status: ['Proposal'],
          createdFrom: '2040-02-01',
          createdTo: '2040-02-29',
        }),
      ).toMatchObject({
        pipeline: 'sales',
        status: ['Proposal'],
        createdFrom: '2040-02-01',
        createdTo: '2040-02-29',
      })
      expect(
        dealListState({ createdFrom: ['2040-02-01'], createdTo: 'invalid' }),
      ).not.toHaveProperty('createdTo')
    })
    it('keeps the deals an aviso names, at most 50', () => {
      const many = Array.from({ length: 60 }, (_, i) => `CRM-DEAL-2026-${i}`)
      expect(
        dealListState({ deals: ['CRM-DEAL-2026-00248', 7] }).deals,
      ).toEqual(['CRM-DEAL-2026-00248'])
      expect(dealListState({ deals: many }).deals).toHaveLength(50)
    })
    it('drops a grouping the list no longer offers', () => {
      expect(dealListState({ groupBy: 'currency' }).groupBy).toBe('none')
      expect(dealListState({ groupBy: 'repair_status' }).groupBy).toBe(
        'repair_status',
      )
    })
  })
})

describe('dealQueues', () => {
  beforeAll(() => useStubs('dealQueues'))

  const view = (name, key, extra = {}) => ({
    name,
    dt: 'CRM Deal',
    public: 1,
    crm_seed_key: key,
    label: name,
    ...extra,
  })

  describe('dealQueues', () => {
    it('reads the server namespaced seed key (crm.deal_queue.<key>)', () => {
      expect(queueKey('crm.deal_queue.vencidos')).toBe('vencidos')
      expect(queueKey('todos')).toBe('todos')
      const out = dealQueues([
        view('40', 'crm.deal_queue.sin_seguimiento'),
        view('36', 'crm.deal_queue.todos'),
      ])
      expect(out.map((v) => v.name)).toEqual(['36', '40'])
    })

    it('orders seeded queues for the daily chain, whatever the server order', () => {
      const out = dealQueues([
        view('5', 'sin_seguimiento'),
        view('2', 'vencidos'),
        view('1', 'todos'),
        view('4', 'sin_fecha'),
        view('3', 'para_hoy'),
      ])
      expect(out.map((v) => v.name)).toEqual(['1', '2', '3', '4', '5'])
    })

    it('ignores private, other-doctype, unseeded and unknown-key views', () => {
      const out = dealQueues([
        view('a', 'todos', { public: 0 }),
        view('b', 'todos', { dt: 'CRM Lead' }),
        view('c', ''),
        view('d', 'mystery'),
        view('e', 'vencidos'),
      ])
      expect(out.map((v) => v.name)).toEqual(['e'])
    })

    it('keeps the first view per key and tolerates empty input', () => {
      expect(dealQueues(null)).toEqual([])
      const out = dealQueues([view('x', 'todos'), view('y', 'todos')])
      expect(out.map((v) => v.name)).toEqual(['x'])
    })

    it('routes to the view by name in its own view type', () => {
      expect(queueRoute(view('7', 'todos', { type: 'kanban' }))).toEqual({
        name: 'Deals',
        params: { viewType: 'kanban' },
        query: { view: '7' },
      })
      expect(queueRoute(view('8', 'todos')).params.viewType).toBe('list')
    })
  })
})

// A saved view of this list is a "CRM View Settings" row. Two things must hold:
// it round-trips this list's whole context, and it stays safe to open in the
// classic list, which feeds `filters`, `order_by`, `columns`, `rows` and
// `group_by_field` straight to frappe.get_list.
describe('dealViewSettings', () => {
  beforeAll(() => useStubs('dealViewSettings'))

  const CONTEXT = {
    status: ['Aprobado', 'Por Contactar'],
    source: ['WhatsApp'],
    owner: ['ana@example.invalid'],
    followUp: 'overdue',
    search: 'pantalla',
    view: 'board',
    groupBy: 'repair_status',
    sort: { field: 'next_activity_at', dir: 'asc' },
    columns: ['customer', 'phone', 'next_activity'],
  }

  // what the server hands back for the payload above
  const asRow = (payload, extra = {}) => ({
    ...payload,
    name: 12,
    dt: DEAL_VIEW_DOCTYPE,
    ...extra,
  })

  describe('what a saved view stores', () => {
    it('writes the multi-selects as Frappe filters and the sort as an order by', () => {
      const payload = viewPayload(CONTEXT, { label: 'Vencidos de Ana' })
      expect(payload.filters).toEqual({
        status: ['in', ['Aprobado', 'Por Contactar']],
        source: ['in', ['WhatsApp']],
        deal_owner: ['in', ['ana@example.invalid']],
      })
      expect(payload.order_by).toBe('next_activity_at asc')
      expect([payload.type, payload.doctype, payload.route_name]).toEqual([
        'list',
        DEAL_VIEW_DOCTYPE,
        DEAL_VIEW_ROUTE,
      ])
    })
    it('omits an empty selection instead of storing an `in` that matches nothing', () => {
      expect(viewFilters({ status: [], source: [], owner: [] })).toEqual({})
      expect(viewFilters({})).toEqual({})
    })
    it('only lets a real CRM Deal column reach group_by_field', () => {
      // the classic list adds group_by_field to the fields it selects
      expect(
        viewPayload({ ...CONTEXT, groupBy: 'repair_status' }, { label: 'X' })
          .group_by_field,
      ).toBe('')
      expect(
        viewPayload({ ...CONTEXT, groupBy: 'status' }, { label: 'X' })
          .group_by_field,
      ).toBe('status')
      expect(
        viewPayload({ ...CONTEXT, groupBy: 'deal_owner' }, { label: 'X' })
          .group_by_field,
      ).toBe('deal_owner')
    })
    it('leaves columns and rows to the classic list defaults', () => {
      const payload = viewPayload(CONTEXT, { label: 'X' })
      expect(payload.columns).toEqual([])
      expect(payload.rows).toEqual([])
    })
    it('carries the name only when an existing view is being updated', () => {
      expect('name' in viewPayload(CONTEXT, { label: 'X' })).toBe(false)
      expect(viewPayload(CONTEXT, { label: 'X', name: 12 }).name).toBe(12)
    })
  })

  describe('what a saved view restores', () => {
    it('round-trips the whole list context', () => {
      const context = viewContext(
        asRow(viewPayload(CONTEXT, { label: 'Vencidos de Ana' })),
      )
      expect(context).toEqual(CONTEXT)
    })
    it('survives the server handing the JSON columns back as strings', () => {
      const payload = viewPayload(CONTEXT, { label: 'X' })
      const stored = asRow({
        ...payload,
        filters: JSON.stringify(payload.filters),
      })
      expect(viewContext(stored).status).toEqual(['Aprobado', 'Por Contactar'])
    })
    it('falls back to this list’s defaults for anything missing or unknown', () => {
      const context = viewContext({
        name: 3,
        route_name: DEAL_VIEW_ROUTE,
        kanban_fields:
          '{"doco_deal_list":1,"followUp":"gone","view":"gantt","groupBy":"currency","columns":[1,"phone"]}',
      })
      expect(context).toEqual({
        status: [],
        source: [],
        owner: [],
        followUp: 'all',
        search: '',
        view: 'list',
        groupBy: 'none',
        sort: { field: 'modified', dir: 'desc' },
        columns: ['phone'],
      })
    })
    it('reads a single value written by the classic list as one selection', () => {
      expect(
        filtersToContext({
          status: 'Aprobado',
          deal_owner: ['in', ['ana@example.invalid']],
        }),
      ).toEqual({
        status: ['Aprobado'],
        source: [],
        owner: ['ana@example.invalid'],
      })
      expect(filtersToContext('not json')).toEqual({
        status: [],
        source: [],
        owner: [],
      })
    })
  })

  describe('which rows belong to this list', () => {
    const mine = asRow(viewPayload(CONTEXT, { label: 'Mía' }))
    const classic = {
      name: 4,
      label: 'Upstream',
      route_name: 'Deals',
      filters: '{}',
      kanban_fields: '[]',
    }

    it('claims only the rows this list wrote', () => {
      expect(isDealListView(mine)).toBe(true)
      expect(isDealListView(classic)).toBe(false)
      expect(isDealListView({ ...mine, kanban_fields: '[]' })).toBe(false)
      expect(isDealListView(null)).toBe(false)
    })
    it('leaves the classic list’s own views where they were made', () => {
      expect(dealListViews([mine, classic, null]).map((v) => v.label)).toEqual([
        'Mía',
      ])
      expect(dealListViews(undefined)).toEqual([])
    })
  })
})

describe('dealsListSummary', () => {
  beforeAll(() => useStubs('dealsListSummary'))

  describe('summary strip', () => {
    const statuses = [
      { value: 'Nuevo', type: 'Open' },
      { value: 'Negociación', type: 'Ongoing' },
      { value: 'Ganado', type: 'Won' },
    ]
    it('adds counts and values and weighs only open stages', () => {
      const s = summarizeDealMetrics(
        [
          {
            status: 'Nuevo',
            count: 3,
            commercial_value: 300,
            weighted_forecast: 30,
          },
          {
            status: 'Negociación',
            count: 2,
            commercial_value: 500,
            weighted_forecast: 250,
            missing_exchange_rate_count: 1,
            outlier_count: 2,
          },
          {
            status: 'Ganado',
            count: 1,
            commercial_value: 900,
            weighted_forecast: 900,
          },
        ],
        statuses,
      )
      expect(s.count).toBe(6)
      expect(s.value).toBe(1700)
      expect(s.weighted).toBe(280)
      expect(s.missingFx).toBe(1)
      expect(s.outliers).toBe(2)
      expect(s.byStatus.Nuevo.count).toBe(3)
    })

    it('is zero with no data', () => {
      expect(summarizeDealMetrics(undefined, statuses)).toMatchObject({
        count: 0,
        value: 0,
        weighted: 0,
      })
    })
  })

  describe('pipeline quick filter', () => {
    const pipelines = [
      {
        name: 'P-Ventas',
        stages: [
          { name: 'Nuevo', type: 'Open' },
          { name: 'Viejo', type: 'Open', archived: 1 },
          { name: 'Ganado', type: 'Won' },
        ],
      },
    ]
    const statuses = [
      { name: 'Nuevo', type: 'Open' },
      { name: 'Oculto', type: 'Open', hidden: 1 },
      { name: 'Perdido', type: 'Lost' },
    ]

    it('offers the chosen pipeline stages, minus archived ones', () => {
      expect(
        pipelineStageOptions(pipelines, 'P-Ventas', statuses).map(
          (o) => o.value,
        ),
      ).toEqual(['Nuevo', 'Ganado'])
    })

    it('offers every visible status without a pipeline', () => {
      expect(
        pipelineStageOptions(pipelines, '', statuses).map((o) => o.value),
      ).toEqual(['Nuevo', 'Perdido'])
    })

    it('offers nothing for an unknown pipeline', () => {
      expect(pipelineStageOptions(pipelines, 'P-X', statuses)).toEqual([])
    })

    it('drops a stage the new pipeline does not have', () => {
      expect(
        withPipelineFilter({ status: 'Perdido', x: 1 }, 'P-Ventas', ['Nuevo']),
      ).toEqual({ pipeline: 'P-Ventas', x: 1 })
      expect(
        withPipelineFilter({ status: 'Nuevo' }, 'P-Ventas', ['Nuevo']),
      ).toEqual({ pipeline: 'P-Ventas', status: 'Nuevo' })
      expect(
        withPipelineFilter({ pipeline: 'P', status: 'A' }, '', []),
      ).toEqual({
        status: 'A',
      })
    })

    it('reads only plain equality filters', () => {
      expect(selectedEquals({ pipeline: 'P' }, 'pipeline')).toBe('P')
      expect(selectedEquals({ pipeline: ['in', ['P']] }, 'pipeline')).toBe('')
      expect(withEqualsFilter({ status: 'A' }, 'status', '')).toEqual({})
      expect(withEqualsFilter({}, 'status', 'B')).toEqual({ status: 'B' })
    })
  })

  describe('next-step cell adapter', () => {
    it('maps the provider value onto the next_activity fields', () => {
      const row = nextStepRow(
        {
          name: 'D-1',
          deal_name: 'Ana',
          deal_owner: { name: 'ana@x', full_name: 'Ana', label: 'Ana' },
        },
        {
          at: '2026-09-28 10:00:00',
          task: 'TASK-9',
          type: 'Call',
          overdue: true,
        },
      )
      expect(row).toMatchObject({
        name: 'D-1',
        deal_name: 'Ana',
        deal_owner: 'ana@x',
        next_activity_task: 'TASK-9',
        next_activity_at: '2026-09-28 10:00:00',
        next_activity_type: 'Call',
        next_activity_title: '',
      })
    })

    it('reads an empty value as no follow-up', () => {
      expect(nextStepRow({ name: 'D-1' }, null).next_activity_task).toBe('')
    })

    it('turns a saved activity back into the provider shape', () => {
      expect(
        nextStepValue({
          next_activity_task: 'TASK-2',
          next_activity_at: '',
          next_activity_title: 'Llamar',
          next_activity_type: 'Task',
        }),
      ).toEqual({ at: '', task: 'TASK-2', title: 'Llamar', type: 'Task' })
      expect(nextStepValue({ next_activity_task: '' })).toBeNull()
    })
  })

  describe('row route', () => {
    it('opens Deal 360 when the route exists', () => {
      expect(dealRowRoute((n) => n === 'Deal 360', 'D-1')).toEqual({
        name: 'Deal 360',
        params: { dealId: 'D-1' },
        query: {},
      })
      expect(dealRowRoute(() => false, 'D-1', { view: 'V' }).name).toBe('Deal')
    })
  })

  describe('phone filter sheet', () => {
    it('reads single and in-list filters', () => {
      expect(filterValues({ status: 'Nuevo' }, 'status')).toEqual(['Nuevo'])
      expect(filterValues({ status: ['in', ['A', 'B']] }, 'status')).toEqual([
        'A',
        'B',
      ])
      expect(filterValues({ status: ['like', '%a%'] }, 'status')).toEqual([])
      expect(filterValues({}, 'status')).toEqual([])
    })

    it('writes the smallest filter for the picked values', () => {
      expect(withMultiFilter({ x: 1 }, 'status', ['A'])).toEqual({
        x: 1,
        status: 'A',
      })
      expect(withMultiFilter({}, 'status', ['A', 'B', 'A'])).toEqual({
        status: ['in', ['A', 'B']],
      })
      expect(withMultiFilter({ status: 'A' }, 'status', [])).toEqual({})
    })
  })
})

// The deal header's chips and Resumen's list share one Repair Order read per
// deal; a late answer for the deal the worker left never shows on the next one.
describe('dealRepairs', () => {
  beforeAll(() => useStubs('dealRepairs'))

  const deferred = () => {
    let resolve
    const promise = new Promise((r) => (resolve = r))
    return { promise, resolve }
  }

  describe('dealRepairs', () => {
    it('reads a deal once, again only when forced', async () => {
      api.call.mockResolvedValue([{ name: 'RO-1', status: 'Recibido' }])
      await loadDealRepairs('DEAL-1')
      await loadDealRepairs('DEAL-1')
      expect(api.call).toHaveBeenCalledTimes(1)
      expect(dealRepairs('DEAL-1').data).toEqual([
        { name: 'RO-1', status: 'Recibido' },
      ])
      await loadDealRepairs('DEAL-1', { force: true })
      expect(api.call).toHaveBeenCalledTimes(2)
    })

    it('drops a late answer for the deal left behind', async () => {
      api.call.mockReset()
      const first = deferred()
      api.call
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce([{ name: 'RO-B' }])
      const a = loadDealRepairs('DEAL-A')
      await loadDealRepairs('DEAL-B')
      first.resolve([{ name: 'RO-A' }])
      await a
      expect(dealRepairs('DEAL-B').data).toEqual([{ name: 'RO-B' }])
      // a deal not yet read shows as loading, never another deal's rows
      expect(dealRepairs('DEAL-A')).toMatchObject({ data: null, loading: true })
    })
  })
})

describe('dealConversations', () => {
  beforeAll(() => useStubs('dealConversations'))

  const cleanups = []

  afterEach(() => {
    cleanups.splice(0).forEach((fn) => fn())
    vi.resetAllMocks()
  })

  async function mount(extra = {}) {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/inbox', name: 'Inbox', component: { template: '<div />' } },
      ],
    })
    await router.push('/inbox')
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp(DealConversations, {
      doctype: 'CRM Deal',
      name: 'DEAL-1',
      ...extra,
    })
    app.config.globalProperties.__ = (s) => s
    app.use(router).mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await vi.waitFor(() =>
      expect(el.querySelector('[role="status"]')).toBeNull(),
    )
    return { el, router }
  }

  const linked = {
    name: 'exact-thread',
    provider: 'WhatsApp',
    account_id: '123',
    peer_id: '5215550198766',
    display_name: 'Pablo',
    materialized: true,
    control_state: 'Human',
    preview: 'Muy bien gracias',
    last_message_at: '2026-09-09 16:17:59',
  }

  const implied = {
    name: null,
    provider: 'WhatsApp',
    account_id: '123',
    peer_id: '5215550198766',
    display_name: 'Pablo',
    materialized: false,
    control_state: 'Human',
    preview: 'Muy bien gracias',
    last_message_at: '2026-09-09 16:17:59',
  }

  describe('deal native conversations', () => {
    it('opens the exact conversation in the conversation space and keeps unrelated deal query parameters out', async () => {
      call.mockResolvedValue({ items: [linked], next_cursor: null })
      const { el } = await mount()
      expect(call).toHaveBeenCalledWith(
        'crm.api.conversation_threads.list_for_reference',
        { doctype: 'CRM Deal', name: 'DEAL-1', cursor: null },
      )
      expect(el.querySelector('li a').getAttribute('href')).toBe(
        '/inbox?workspace=conversations&conversation=exact-thread',
      )
      expect(el.querySelector('li').textContent).toContain('Pablo')
      expect(el.querySelector('li').textContent).toContain('Muy bien gracias')
    })
    it('materializes a thread implied by the record messages through the explicit open, then navigates to it', async () => {
      call.mockImplementation(async (method) => {
        if (method.endsWith('list_for_reference'))
          return { items: [implied], next_cursor: null }
        if (method.endsWith('open_thread')) return { name: 'opened-thread' }
        throw new Error('unexpected ' + method)
      })
      const { el, router } = await mount()
      const button = el.querySelector('li button')
      expect(button.textContent).toContain('Abrir historial')
      button.click()
      await vi.waitFor(() =>
        expect(call).toHaveBeenCalledWith(
          'crm.api.conversation_threads.open_thread',
          { provider: 'WhatsApp', account_id: '123', peer_id: '5215550198766' },
        ),
      )
      await vi.waitFor(() =>
        expect(router.currentRoute.value.query).toEqual({
          workspace: 'conversations',
          conversation: 'opened-thread',
        }),
      )
    })
    it('explains an empty list and offers the conversation queue', async () => {
      call.mockResolvedValue({ items: [], next_cursor: null })
      const { el } = await mount()
      expect(el.textContent).toContain('todavía no tiene conversaciones')
      expect(el.querySelector('a').getAttribute('href')).toBe(
        '/inbox?workspace=conversations',
      )
    })
    it('recovers from a denied or failed request with an explicit retry', async () => {
      call
        .mockRejectedValueOnce(new Error('denied'))
        .mockResolvedValueOnce({ items: [], next_cursor: null })
      const { el } = await mount()
      expect(el.querySelector('[role="alert"]')).not.toBeNull()
      el.querySelector('button').click()
      await nextTick()
      await vi.waitFor(() =>
        expect(el.querySelector('[role="alert"]')).toBeNull(),
      )
      expect(call).toHaveBeenCalledTimes(2)
    })
    it('compact line above the deal thread links each thread and stays hidden when there are none', async () => {
      call.mockResolvedValueOnce({ items: [linked], next_cursor: null })
      const { el } = await mount({ compact: true })
      await vi.waitFor(() => expect(el.querySelector('nav a')).not.toBeNull())
      expect(el.querySelector('nav a').getAttribute('href')).toBe(
        '/inbox?workspace=conversations&conversation=exact-thread',
      )
      expect(el.querySelector('nav').textContent).toContain('Pablo')
      expect(el.querySelector('section')).toBeNull()

      call.mockResolvedValueOnce({ items: [], next_cursor: null })
      const empty = await mount({ compact: true })
      await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(2))
      await nextTick()
      expect(empty.el.querySelector('nav').style.display).toBe('none')
      expect(empty.el.textContent).not.toContain(
        'todavía no tiene conversaciones',
      )
    })
  })
})
