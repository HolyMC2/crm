import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { fmtDuration, nextSort, sortAgents } from '@/utils/agentMetricsFormat'
import { createApp, effectScope, h, nextTick, reactive, ref } from 'vue'
import ReportChart from '@/components/Reports/ReportChart.vue'
import {
  periodDelta,
  periodRange,
  previousPeriod,
  readReportDrill,
  readReportQuery,
  reportApiFilters,
  reportDrillQuery,
  reportFilterQuery,
  todayDate,
} from '@/components/Reports/reportFilters'
import {
  drillFor,
  marketingError,
  marketingFilters,
  moneyText,
  ORIGIN_GROUPS,
  originParams,
  originRows,
  scopeNote,
  sourceRows,
  useMarketingResource,
} from '../../src/components/Reports/MarketingData'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import Reports from '@/pages/Reports.vue'
import { formatDateTime } from '@/utils/display'
import Return from '@/components/SalesQueueReturn.vue'
import { safeQueueReturn } from '@/utils/salesQueueContext'
import { addonAvailable } from '@/utils/crmCapabilities'
import {
  dealProbability,
  displayValue,
  funnelDelta,
  funnelLadder,
  funnelModel,
  funnelQuery,
  isOutlier,
  metricsByStatus,
  parseFunnelQuery,
  percent,
  periodRange as periodRange2,
  previousRange,
  stageValue,
  weightedTotal,
} from '@/utils/pipelineMath'
import {
  criterionText,
  gradeHeadline,
  popoverPosition,
  signedPoints,
} from '@/utils/scoreExplain'
import {
  ageDays,
  barToken,
  barWidth,
  capPercent,
  decodeWorkloadQuery,
  dueState,
  encodeWorkloadQuery,
  formatSiteDate,
  rankCandidates,
  retainFailedSelection,
  riskLevel,
  safeWorkloadState,
  sameWorkloadQuery,
  sortByRisk,
  sortWorkload,
  workItemHref,
} from '@/utils/workloadFormat'
import { useStubs } from './helpers/mockSwitch.js'

const captured = vi.hoisted(() => ({ props: null, emit: null }))

vi.mock('frappe-ui/charts', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      reportsChart: () => ({
        BarChart: {
          props: {
            data: Array,
            x: String,
            y: [String, Array],
            horizontal: Boolean,
            xAxis: Object,
            yAxis: Object,
            seriesConfig: Object,
          },
          emits: ['select'],
          setup(props, { emit }) {
            captured.props = props
            captured.emit = emit
            return () => h('div')
          },
        },
      }),
      nativeSalesReports: () => ({
        BarChart: {
          props: ['data'],
          emits: ['select'],
          setup:
            (props, { emit }) =>
            () =>
              h('button', {
                'data-chart': 'axis',
                onClick: () =>
                  emit('select', {
                    name: 'value',
                    value: props.data[0]?.value,
                    row: props.data[0],
                  }),
              }),
        },
      }),
    },
    importOriginal,
  ),
)

const { call } = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      reportsMarketing: () => ({ call }),
      nativeSalesReports: () => ({
        call: (...args) => api.call(...args),
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/utils/numberFormat', () => ({
  money: (value, currency) => `${currency || 'DEFAULT'} ${value}`,
}))

const api = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('@/utils/crmCapabilities', () => ({ addonAvailable: ref(false) }))

vi.mock('@/components/Controls/Link.vue', () => ({
  default: {
    props: {
      doctype: { type: String, default: '' },
      modelValue: { type: String, default: '' },
      label: { type: String, default: '' },
    },
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () =>
        h('input', {
          'data-doctype': props.doctype,
          'aria-label': props.label,
          value: props.modelValue,
          onInput: (event) => emit('update:modelValue', event.target.value),
        })
    },
  },
}))

// Pure helpers behind ReportsAgents.vue (P2 S2): duration formatting + the
// client-side column sort (null-sinks-to-bottom) + header-click transition.
describe('reportsAgents', () => {
  beforeAll(() => useStubs('reportsAgents'))

  describe('fmtDuration', () => {
    it('renders — for null/undefined (no measured response)', () => {
      expect(fmtDuration(null)).toBe('—')
      expect(fmtDuration(undefined)).toBe('—')
    })
    it('0 is 0s, not — (a real zero-second response)', () => {
      expect(fmtDuration(0)).toBe('0s')
    })
    it('seconds under a minute', () => {
      expect(fmtDuration(45)).toBe('45s')
    })
    it('minutes under an hour, rounded', () => {
      expect(fmtDuration(130)).toBe('2m')
      expect(fmtDuration(59)).toBe('59s')
      expect(fmtDuration(60)).toBe('1m')
    })
    it('hours with one decimal', () => {
      expect(fmtDuration(3600)).toBe('1.0h')
      expect(fmtDuration(5400)).toBe('1.5h')
    })
  })

  describe('sortAgents', () => {
    const rows = [
      {
        agent_name: 'Beto',
        open: 3,
        won: 1,
        won_value: 500,
        median_response_secs: 300,
      },
      {
        agent_name: 'Ana',
        open: 1,
        won: 5,
        won_value: 999,
        median_response_secs: null,
      },
      {
        agent_name: 'Caro',
        open: 2,
        won: 2,
        won_value: 100,
        median_response_secs: 60,
      },
    ]

    it('never mutates the source array', () => {
      const snapshot = JSON.parse(JSON.stringify(rows))
      sortAgents(rows, 'won_value', 'desc')
      expect(rows).toEqual(snapshot)
    })
    it('numeric desc (won_value)', () => {
      expect(
        sortAgents(rows, 'won_value', 'desc').map((r) => r.agent_name),
      ).toEqual(['Ana', 'Beto', 'Caro'])
    })
    it('numeric asc (open)', () => {
      expect(sortAgents(rows, 'open', 'asc').map((r) => r.agent_name)).toEqual([
        'Ana',
        'Caro',
        'Beto',
      ])
    })
    it('null median sinks to the bottom in BOTH directions', () => {
      expect(
        sortAgents(rows, 'median_response_secs', 'asc').map(
          (r) => r.agent_name,
        ),
      ).toEqual(['Caro', 'Beto', 'Ana'])
      expect(
        sortAgents(rows, 'median_response_secs', 'desc').map(
          (r) => r.agent_name,
        ),
      ).toEqual(['Beto', 'Caro', 'Ana'])
    })
    it('text sort uses es locale (asc)', () => {
      expect(
        sortAgents(rows, 'agent_name', 'asc').map((r) => r.agent_name),
      ).toEqual(['Ana', 'Beto', 'Caro'])
    })
    it('tolerates null / empty input', () => {
      expect(sortAgents(null, 'won')).toEqual([])
      expect(sortAgents([], 'won')).toEqual([])
    })
  })

  describe('nextSort', () => {
    it('a new column starts descending', () => {
      expect(nextSort({ key: 'won', dir: 'asc' }, 'open')).toEqual({
        key: 'open',
        dir: 'desc',
      })
    })
    it('the active column toggles direction', () => {
      expect(nextSort({ key: 'won', dir: 'desc' }, 'won')).toEqual({
        key: 'won',
        dir: 'asc',
      })
      expect(nextSort({ key: 'won', dir: 'asc' }, 'won')).toEqual({
        key: 'won',
        dir: 'desc',
      })
    })
    it('no current sort → descending', () => {
      expect(nextSort(null, 'open')).toEqual({ key: 'open', dir: 'desc' })
    })
  })
})

describe('reportsChart', () => {
  beforeAll(() => useStubs('reportsChart'))

  let app

  let element

  afterEach(() => {
    app?.unmount()
    element?.remove()
  })

  const mount = (props) => {
    element = document.createElement('div')
    document.body.append(element)
    app = createApp(ReportChart, props)
    app.config.globalProperties.__ = globalThis.__
    app.mount(element)
  }

  describe('report chart on frappe-ui/charts', () => {
    it('draws horizontal bars with bounded category labels and a count axis rooted at zero', () => {
      mount({
        title: 'Source wins',
        rows: [
          {
            label: 'A very long source name that must leave room for bars',
            value: 4,
          },
        ],
      })
      expect(captured.props.horizontal).toBe(true)
      expect(captured.props.x).toBe('label')
      expect(captured.props.y).toBe('value')
      expect(captured.props.xAxis.echartOptions.axisLabel).toMatchObject({
        width: 108,
        overflow: 'truncate',
      })
      expect(captured.props.yAxis.min).toBe(0)
      expect(captured.props.data[0]).toMatchObject({ index: 0, value: 4 })
      expect(captured.props.data[0].label).toMatch(/^1\. A very long/)
    })

    it("a selected bar emits the caller's row", () => {
      const onSelect = vi.fn()
      const rows = [
        { label: 'Web', value: 2, name: 'web' },
        { label: 'Phone', value: 1, name: 'phone' },
      ]
      mount({ title: 'Sources', rows, onSelect })
      captured.emit('select', {
        name: 'value',
        value: 1,
        row: captured.props.data[1],
      })
      expect(onSelect).toHaveBeenCalledWith(rows[1])
    })

    it('does not emit when not selectable', () => {
      const onSelect = vi.fn()
      mount({
        title: 'Sources',
        rows: [{ label: 'Web', value: 2 }],
        onSelect,
        selectable: false,
      })
      captured.emit('select', {
        name: 'value',
        value: 2,
        row: captured.props.data[0],
      })
      expect(onSelect).not.toHaveBeenCalled()
    })
  })
})

describe('reportsFilters', () => {
  beforeAll(() => useStubs('reportsFilters'))

  describe('report calendar periods', () => {
    it.each([
      ['today', '2026-09-28', '2026-09-28', '2026-09-28'],
      ['7d', '2026-01-03', '2025-12-28', '2026-01-03'],
      ['30d', '2024-03-01', '2024-02-01', '2024-03-01'],
      ['month', '2024-02-29', '2024-02-01', '2024-02-29'],
      ['last-month', '2024-03-15', '2024-02-01', '2024-02-29'],
      ['last-month', '2026-01-03', '2025-12-01', '2025-12-31'],
      ['7d', '2026-03-10', '2026-03-04', '2026-03-10'],
      ['7d', '2026-11-03', '2026-10-28', '2026-11-03'],
    ])('%s on %s uses inclusive calendar dates', (preset, today, from, to) => {
      expect(periodRange(preset, today)).toEqual({
        from_date: from,
        to_date: to,
      })
    })

    it('compares an equal-length preceding cohort without dropping scope', () => {
      const filters = {
        from_date: '2024-03-01',
        to_date: '2024-03-31',
        owner: 'seller@example.test',
        pipeline: 'Retail',
        company: 'Example',
      }
      expect(previousPeriod(filters)).toEqual({
        ...filters,
        from_date: '2024-01-30',
        to_date: '2024-02-29',
      })
      expect(filters.from_date).toBe('2024-03-01')
    })

    it('compares a single day with the preceding calendar date', () => {
      expect(
        previousPeriod({ from_date: '2026-01-01', to_date: '2026-01-01' }),
      ).toEqual({ from_date: '2025-12-31', to_date: '2025-12-31' })
    })

    it.each([
      { from_date: '', to_date: '2026-09-28' },
      { from_date: '2026-02-30', to_date: '2026-03-01' },
      { from_date: '2026-09-28', to_date: '2026-09-01' },
    ])('does not invent a comparison for invalid dates %j', (filters) => {
      expect(previousPeriod(filters)).toBeNull()
    })
  })

  describe('report drill URL boundaries', () => {
    it.each([
      '[]',
      'null',
      'true',
      '"source"',
      '{',
      '{"owner":[]}',
      '{"source":{}}',
      '{"owner":null}',
      '{"unknown":"value"}',
      '{"__proto__":{"polluted":true}}',
      '{"constructor":"value"}',
      '{"prototype":"value"}',
    ])('rejects malformed or unrecognized bucket %s', (drill_bucket) => {
      expect(readReportDrill({ drill_kind: 'leads', drill_bucket })).toBeNull()
    })

    it.each(['', 'contact', ['leads'], null])(
      'rejects invalid record kind %j',
      (drill_kind) => {
        expect(readReportDrill({ drill_kind, drill_bucket: '{}' })).toBeNull()
      },
    )

    it('preserves empty source and owner buckets plus zero-valued flags exactly', () => {
      expect(
        readReportDrill({
          drill_kind: 'leads',
          drill_bucket: '{"source":"","owner":"","converted":0}',
          drill_title: 'Unassigned unknown source',
        }),
      ).toEqual({
        kind: 'leads',
        bucket: { source: '', owner: '', converted: 0 },
        title: 'Unassigned unknown source',
      })
    })

    it('uses a safe default title when the URL title is not a scalar', () => {
      expect(
        readReportDrill({ drill_kind: 'deals', drill_title: ['one', 'two'] }),
      ).toEqual({ kind: 'deals', bucket: {}, title: 'Report records' })
    })
  })

  describe('report period comparisons', () => {
    it.each([
      [12, 8, { percent: 50, difference: 4, state: 'change' }],
      [4, 8, { percent: -50, difference: -4, state: 'change' }],
      [0, 8, { percent: -100, difference: -8, state: 'change' }],
      [8, 8, { percent: 0, difference: 0, state: 'flat' }],
      [0, 0, { percent: 0, difference: 0, state: 'flat' }],
      [8, 0, { percent: null, difference: 8, state: 'new' }],
      [null, 8, { percent: null, difference: null, state: 'unavailable' }],
      [8, undefined, { percent: null, difference: null, state: 'unavailable' }],
      [NaN, 8, { percent: null, difference: null, state: 'unavailable' }],
    ])(
      'handles current %s and previous %s honestly',
      (current, previous, result) => {
        expect(periodDelta(current, previous)).toEqual(result)
      },
    )
  })

  describe('report URL filters', () => {
    it('defaults to the last 30 inclusive dates with no artificial scope', () => {
      expect(readReportQuery({}, '2026-09-28')).toEqual({
        preset: '30d',
        from_date: '2026-08-30',
        to_date: '2026-09-28',
        owner: '',
        pipeline: '',
        company: '',
      })
    })

    it('preserves explicit dates when reopening an older report link', () => {
      expect(
        readReportQuery(
          {
            from_date: '2024-02-01',
            to_date: '2024-02-29',
            owner: 'seller@example.test',
            pipeline: 'Retail',
            company: 'Example',
          },
          '2026-09-28',
        ),
      ).toEqual({
        preset: 'custom',
        from_date: '2024-02-01',
        to_date: '2024-02-29',
        owner: 'seller@example.test',
        pipeline: 'Retail',
        company: 'Example',
      })
    })

    it('normalizes non-scalar scope and invalid presets while retaining explicit dates', () => {
      expect(
        readReportQuery(
          {
            period: 'unsupported',
            from_date: '2026-09-01',
            to_date: '2026-09-10',
            owner: ['first@example.test', 'second@example.test'],
            pipeline: null,
          },
          '2026-09-28',
        ),
      ).toMatchObject({
        preset: 'custom',
        from_date: '2026-09-01',
        to_date: '2026-09-10',
        owner: '',
        pipeline: '',
      })
    })

    it('keeps the dates of a saved preset instead of silently moving its cohort', () => {
      expect(
        readReportQuery(
          { period: '7d', from_date: '2026-09-01', to_date: '2026-09-07' },
          '2026-09-28',
        ),
      ).toMatchObject({
        preset: '7d',
        from_date: '2026-09-01',
        to_date: '2026-09-07',
      })
    })

    it('strips presentation state and empty values from backend arguments', () => {
      expect(
        reportApiFilters({
          preset: 'custom',
          from_date: '2026-09-01',
          to_date: '2026-09-28',
          owner: '',
          pipeline: 'Retail',
          company: '',
        }),
      ).toEqual({
        from_date: '2026-09-01',
        to_date: '2026-09-28',
        pipeline: 'Retail',
      })
    })

    it('preserves unrelated URL context and clears obsolete drills and empty filters', () => {
      const query = {
        area: 'marketing',
        owner: 'old@example.test',
        drill_kind: 'leads',
        drill_bucket: '{"source":""}',
        drill_title: 'Unknown source',
      }
      const result = reportFilterQuery(query, {
        preset: 'custom',
        from_date: '2026-09-01',
        to_date: '2026-09-28',
        owner: '',
        pipeline: 'Retail',
        company: '',
      })
      expect(result).toMatchObject({
        area: 'marketing',
        period: 'custom',
        from_date: '2026-09-01',
        to_date: '2026-09-28',
        pipeline: 'Retail',
      })
      for (const key of [
        'owner',
        'company',
        'drill_kind',
        'drill_bucket',
        'drill_title',
      ])
        expect(result).not.toHaveProperty(key)
      expect(query.owner).toBe('old@example.test')
    })
  })

  describe('report date timezone', () => {
    it('uses the site calendar at a UTC day boundary without a fixed locale', () => {
      const original = window.sysdefaults
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-09-28T06:00:00Z'))
      try {
        window.sysdefaults = { ...original, time_zone: 'Pacific/Honolulu' }
        expect(todayDate()).toBe('2026-09-27')
        window.sysdefaults = { ...original, time_zone: 'Asia/Tokyo' }
        expect(todayDate()).toBe('2026-09-28')
      } finally {
        window.sysdefaults = original
        vi.useRealTimers()
      }
    })
  })

  describe('server record drills', () => {
    const drill = {
      doctype: 'Marketing Send Log',
      filters: [['status', '=', 'Sent']],
      or_filters: [
        ['creation', 'between', ['2026-09-01', '2026-09-28']],
        ['sent_at', 'between', ['2026-09-01', '2026-09-28']],
      ],
    }
    it('round-trips through the URL with its title', () => {
      const query = reportDrillQuery({ drill, title: 'Enviados' })
      expect(readReportDrill(query)).toEqual({ ...drill, title: 'Enviados' })
    })
    it('drops drill keys when the filters change', () => {
      const query = reportFilterQuery(
        { tab: 'marketing', ...reportDrillQuery({ drill, title: 'x' }) },
        { preset: '30d', from_date: '2026-09-01', to_date: '2026-09-28' },
      )
      expect(Object.keys(query).some((key) => key.startsWith('drill_'))).toBe(
        false,
      )
    })
    it.each([
      ['bad doctype', { drill_doctype: 'x;drop', drill_filters: '[]' }],
      ['not json', { drill_doctype: 'CRM Deal', drill_filters: '{' }],
      [
        'unknown operator',
        { drill_doctype: 'CRM Deal', drill_filters: '[["name","regexp","x"]]' },
      ],
      [
        'unsafe field',
        { drill_doctype: 'CRM Deal', drill_filters: '[["name`","=","x"]]' },
      ],
      [
        'object value',
        { drill_doctype: 'CRM Deal', drill_filters: '[["name","=",{"a":1}]]' },
      ],
      [
        'bad or_filters',
        {
          drill_doctype: 'CRM Deal',
          drill_filters: '[]',
          drill_or_filters: '"x"',
        },
      ],
    ])('rejects %s', (_label, query) => {
      expect(readReportDrill(query)).toBeNull()
    })
  })
})

describe('reportsMarketing', () => {
  beforeAll(() => useStubs('reportsMarketing'))

  const leadDrill = {
    doctype: 'CRM Lead',
    filters: [['source', '=', 'Web']],
  }

  beforeEach(() => {
    vi.stubGlobal('__', (text, args = []) =>
      text.replace(/\{(\d+)\}/g, (_match, index) => args[index]),
    )
    call.mockReset()
  })

  describe('marketing report sources', () => {
    it('combines legacy and chart rows, aggregates duplicates and keeps deal-only sources', () => {
      expect(
        sourceRows({
          leads_by_source: {
            data: [
              { name: 'Web', value: 2 },
              { name: 'Web', value: 3 },
            ],
          },
          deals_by_source: [['Call', 4]],
        }),
      ).toEqual([
        {
          name: 'Web',
          leads: 5,
          deals: 0,
          drills: { leads: null, deals: null },
        },
        {
          name: 'Call',
          leads: 0,
          deals: 4,
          drills: { leads: null, deals: null },
        },
      ])
    })
    it('retains zero values and handles empty reports', () => {
      expect(sourceRows(null)).toEqual([])
      expect(
        sourceRows({ leads_by_source: [{ source: 'Web', count: 0 }] }),
      ).toEqual([
        {
          name: 'Web',
          leads: 0,
          deals: 0,
          drills: { leads: null, deals: null },
        },
      ])
    })
    it('keeps the server drill of a single source row and drops merged ones', () => {
      const rows = sourceRows({
        leads_by_source: {
          data: [
            { source: 'Web', count: 2, drill: leadDrill },
            { source: 'Ads', count: 1, drill: leadDrill },
            { source: 'Ads', count: 1, drill: leadDrill },
          ],
        },
      })
      expect(rows[0].drills.leads).toEqual(leadDrill)
      expect(rows[1]).toMatchObject({ name: 'Ads', leads: 2 })
      expect(rows[1].drills.leads).toBeNull()
    })
  })

  describe('marketing filters, currency and drills', () => {
    it('sends the shared filters except company and empty values', () => {
      expect(
        marketingFilters({
          from_date: '2026-09-01',
          to_date: '2026-09-28',
          owner: 'seller@example.test',
          pipeline: '',
          company: 'Doco',
        }),
      ).toEqual({
        from_date: '2026-09-01',
        to_date: '2026-09-28',
        owner: 'seller@example.test',
      })
    })
    it('explains ignored and per-metric filters', () => {
      expect(
        scopeNote(
          {
            applied_filters: ['from_date', 'to_date', 'owner', 'pipeline'],
            ignored_filters: [],
            metric_filters: {
              sent: ['from_date', 'to_date'],
              won: ['from_date', 'to_date', 'owner', 'pipeline'],
              failed: ['from_date', 'to_date'],
            },
          },
          { sent: 'Enviados', won: 'Ganados', failed: 'Fallidos' },
        ),
      ).toBe('responsable, pipeline no aplica a: Enviados, Fallidos.')
      expect(
        scopeNote({
          applied_filters: ['from_date', 'to_date'],
          ignored_filters: ['owner', 'pipeline'],
        }),
      ).toBe('Sin efecto aquí: responsable, pipeline.')
      expect(scopeNote(null)).toBe('')
    })
    it('formats money in the row, response or mixed currencies', () => {
      expect(
        moneyText({ revenue: 10, currency: 'USD' }, 'revenue', 'MXN'),
      ).toBe('USD 10')
      expect(moneyText({ revenue: 10 }, 'revenue', 'MXN')).toBe('MXN 10')
      expect(
        moneyText(
          {
            revenue: 15,
            currency: null,
            amounts_by_currency: { revenue: { USD: 10, MXN: 5 } },
          },
          'revenue',
          'MXN',
        ),
      ).toBe('USD 10 + MXN 5')
    })
    it('finds per-metric drills and ignores malformed ones', () => {
      expect(drillFor({ drills: { won: leadDrill } }, 'won')).toEqual(leadDrill)
      expect(drillFor({ drill: leadDrill }, 'value')).toEqual(leadDrill)
      expect(drillFor({ drills: { won: { filters: [] } } }, 'won')).toBeNull()
      expect(drillFor({}, 'won')).toBeNull()
    })
    it('unwraps list envelopes into rows and meta', async () => {
      call.mockResolvedValueOnce({
        rows: [{ campaign: 'A' }],
        applied_filters: ['owner'],
        currency: 'MXN',
      })
      const scope = effectScope()
      const state = scope.run(() =>
        useMarketingResource('test.list', () => ({ owner: 'a' }), {
          list: true,
        }),
      )
      await nextTick()
      await nextTick()
      expect(call).toHaveBeenLastCalledWith('test.list', {
        owner: 'a',
        with_meta: 1,
      })
      expect(state.data).toEqual([{ campaign: 'A' }])
      expect(state.meta).toEqual({
        applied_filters: ['owner'],
        currency: 'MXN',
      })
      scope.stop()
    })
  })

  describe('isolated marketing requests', () => {
    it('ignores stale responses after filter changes', async () => {
      let resolveFirst
      call
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveFirst = resolve
            }),
        )
        .mockResolvedValueOnce(['new'])
      const scope = effectScope()
      const filters = reactive({ owner: 'first' })
      const state = scope.run(() =>
        useMarketingResource('test.endpoint', () => ({ user: filters.owner })),
      )
      expect(state.loading).toBe(true)
      filters.owner = 'second'
      await nextTick()
      await nextTick()
      expect(state.data).toEqual(['new'])
      resolveFirst(['old'])
      await nextTick()
      expect(state.data).toEqual(['new'])
      expect(call).toHaveBeenLastCalledWith('test.endpoint', { user: 'second' })
      scope.stop()
    })
    it('reports network failures without labeling them as permissions and retries', async () => {
      call
        .mockRejectedValueOnce(new Error('Network failed'))
        .mockResolvedValueOnce([])
      const scope = effectScope()
      const state = scope.run(() =>
        useMarketingResource('test.endpoint', () => ({})),
      )
      await nextTick()
      expect(state.loading).toBe(false)
      expect(state.error).toContain('No se pudo cargar')
      await state.reload()
      expect(state.error).toBe('')
      expect(state.data).toEqual([])
      scope.stop()
    })
    it('identifies actual permission errors', () => {
      expect(marketingError({ exc_type: 'PermissionError' })).toContain(
        'permiso',
      )
    })
  })

  describe('origin funnel card', () => {
    it('sends the shared filters and a known group, else the source', () => {
      const filters = {
        from_date: '2026-11-01',
        owner: 'a@x.test',
        company: 'Doco',
      }
      expect(originParams(filters, 'utm_campaign')).toEqual({
        from_date: '2026-11-01',
        owner: 'a@x.test',
        group: 'utm_campaign',
      })
      expect(originParams(filters, 'landing').group).toBe('utm_source')
      expect(ORIGIN_GROUPS.map((option) => option.value)).toEqual([
        'utm_source',
        'utm_campaign',
        'utm_medium',
      ])
    })
    it('labels the untagged row and keeps every number and drill', () => {
      const drills = { leads: leadDrill, deals: null, won: null }
      expect(
        originRows({
          rows: [
            { origin: 'facebook', is_empty: false, leads: 2, won: 1, drills },
            { origin: 'No origin', is_empty: true, leads: 5, drills },
          ],
        }).map(({ label, leads, drills: d }) => [label, leads, d.leads]),
      ).toEqual([
        ['facebook', 2, leadDrill],
        ['Sin etiqueta de origen', 5, leadDrill],
      ])
      expect(originRows(null)).toEqual([])
    })
  })
})

describe('nativeSalesReports', () => {
  beforeAll(() => useStubs('nativeSalesReports'))

  const filters = {
    from_date: '2026-09-01',
    to_date: '2026-09-26',
    owner: '',
    pipeline: '',
    company: '',
  }

  function report(extra = {}) {
    return {
      filters,
      date_basis: 'creation',
      as_of: '2026-09-26 12:00:00',
      timezone: 'America/Mazatlan',
      currency: 'USD',
      amounts_available: true,
      summary: {
        leads: 4,
        converted_leads: 2,
        conversion_percent: 50,
        deals: 3,
        won: 1,
        lost: 0,
        closed_win_percent: 100,
        open_expected_value: 100,
        weighted_forecast: 50,
        won_value: 20,
      },
      sources: [{ source: '', leads: 4, converted_leads: 2, deals: 3, won: 1 }],
      stages: [
        {
          pipeline: 'Retail',
          status: 'Qualified',
          type: 'Open',
          count: 2,
          average_age_days: 4,
          approximate_count: 1,
        },
      ],
      owners: [
        {
          owner: '',
          leads: 2,
          deals: 1,
          open_tasks: 3,
          overdue_tasks: 2,
          undated_tasks: 1,
        },
      ],
      definitions: {
        conversion:
          'Converted visible leads / all visible leads in the lead creation cohort.',
      },
      ...extra,
    }
  }

  const cleanups = []

  beforeEach(() => {
    api.call.mockReset()
    addonAvailable.value = false
  })

  afterEach(() => {
    cleanups.splice(0).forEach((fn) => fn())
    vi.useRealTimers()
  })

  async function flush() {
    for (let i = 0; i < 25; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  async function mount({ query = '', behavior } = {}) {
    api.call.mockImplementation((method, args) => {
      if (behavior) {
        const result = behavior(method, args)
        if (result !== undefined) return result
      }
      if (method.endsWith('get_report'))
        return Promise.resolve(
          report({ filters: { ...filters, ...args.filters } }),
        )
      if (method.endsWith('get_records'))
        return Promise.resolve({
          items: [],
          total: 0,
          has_more: false,
          next_offset: 0,
        })
      throw new Error(`Unexpected API ${method}`)
    })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/reports', name: 'Reports', component: Reports },
        { path: '/deals/:dealId', name: 'Deal', component: Return },
        { path: '/leads/:leadId', name: 'Lead', component: Return },
      ],
    })
    await router.push(`/reports${query}`)
    await router.isReady()
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(RouterView) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return { el, router }
  }

  const calls = (method) =>
    api.call.mock.calls.filter(([name]) => name.endsWith(method))

  function button(el, text) {
    return [...el.querySelectorAll('button')].find((node) =>
      node.textContent.includes(text),
    )
  }

  async function click(el, text) {
    const node = button(el, text)
    expect(node, text).toBeTruthy()
    node.click()
    await flush()
  }

  // Owner, pipeline and company wait in the «Filtros» sheet (a dialog on body).
  async function openFilters(el) {
    el.querySelector('[data-ui-filters-chip]').click()
    await flush()
    const sheet = document.querySelector('[role="dialog"]')
    expect(sheet, 'the «Filtros» sheet').toBeTruthy()
    return sheet
  }

  describe('standalone sales reporting', () => {
    it('loads native metrics without any addon calls and states its denominators', async () => {
      const { el } = await mount()
      expect(calls('get_report')).toHaveLength(2)
      const sheet = await openFilters(el)
      expect(sheet.querySelector('[data-doctype="CRM Pipeline"]')).toBeTruthy()
      expect(
        sheet.querySelector('[data-doctype="CRM Sales Pipeline"]'),
      ).toBeNull()
      expect(
        api.call.mock.calls.every(([method]) =>
          method.startsWith('crm.api.sales_reports.'),
        ),
      ).toBe(true)
      expect(button(el, 'Marketing')).toBeUndefined()
      expect(el.textContent).toContain('Won / (Won + Lost) deals')
      expect(el.textContent).toContain('Task dates do not define this cohort')
      // The as-of time reads as the shell shows times: no raw timestamp, no zone.
      expect(el.textContent).toContain(formatDateTime('2026-09-26 12:00:00'))
      expect(el.textContent).not.toContain('America/Mazatlan')
      expect(el.textContent).not.toContain('2026-09-26 12:00:00')
    })
    it('does not load optional marketing metrics until selected even with the addon', async () => {
      addonAvailable.value = true
      const { el } = await mount()
      expect(button(el, 'Marketing')).toBeTruthy()
      expect(
        api.call.mock.calls.every(([method]) =>
          method.startsWith('crm.api.sales_reports.'),
        ),
      ).toBe(true)
    })
    it('does not reload sales when its active tab is recorded in the canonical URL', async () => {
      addonAvailable.value = true
      const { el, router } = await mount()
      expect(router.currentRoute.value.query.from_date).toBeTruthy()
      expect(router.currentRoute.value.query.to_date).toBeTruthy()
      expect(calls('get_report')).toHaveLength(2)
      const nav = el.querySelector('nav[aria-label="Report area"]')
      await click(nav, 'Sales')
      expect(router.currentRoute.value.query.tab).toBe('sales')
      expect(calls('get_report')).toHaveLength(2)
      router.back()
      await flush()
      expect(calls('get_report')).toHaveLength(2)
    })
    it('loads the equal-length prior creation cohort with the same scope', async () => {
      await mount({
        query:
          '?from_date=2026-09-01&to_date=2026-09-26&owner=seller%40example.test&pipeline=Retail&company=Example',
      })
      expect(calls('get_report')).toHaveLength(2)
      expect(calls('get_report')[1][1].filters).toMatchObject({
        from_date: '2026-08-06',
        to_date: '2026-08-31',
        owner: 'seller@example.test',
        pipeline: 'Retail',
        company: 'Example',
      })
    })
    it('keeps current results when comparison fails and retries only comparison', async () => {
      let failComparison = true
      const { el } = await mount({
        query: '?from_date=2026-09-01&to_date=2026-09-26',
        behavior: (method, args) =>
          method.endsWith('get_report') &&
          args.filters.from_date === '2026-08-06' &&
          failComparison
            ? Promise.reject(new Error('Comparison unavailable'))
            : undefined,
      })
      expect(el.textContent).toContain('Current results are still shown')
      expect(el.textContent).toContain('Lead conversion')
      expect(el.querySelectorAll('[data-chart="axis"]')).toHaveLength(3)
      failComparison = false
      await click(el, 'Retry comparison')
      expect(calls('get_report')).toHaveLength(3)
      expect(calls('get_report')[2][1].filters.from_date).toBe('2026-08-06')
      expect(el.textContent).not.toContain('Current results are still shown')
    })
    it.each([
      [
        'Where are deals waiting?',
        'deals',
        { pipeline: 'Retail', status: 'Qualified' },
      ],
      [
        'Who needs follow-up help?',
        'tasks',
        { owner: '', task_state: 'overdue' },
      ],
      ['Which sources bring wins?', 'deals', { source: '', outcome: 'Won' }],
    ])(
      'drills from chart %s into its exact underlying bucket',
      async (title, kind, bucket) => {
        const { el, router } = await mount({
          query: '?owner=seller%40example.test',
        })
        el.querySelector(
          `section[aria-label="${title}"] [data-chart="axis"]`,
        ).click()
        await flush()
        expect(calls('get_records')[0][1]).toMatchObject({
          kind,
          bucket,
          filters: { owner: 'seller@example.test' },
        })
        expect(calls('get_report')).toHaveLength(2)
        router.back()
        await flush()
        expect(el.querySelector('#report-records-heading')).toBeNull()
        expect(calls('get_report')).toHaveLength(2)
      },
    )
    it('closes the record drawer through Back to report while preserving applied scope', async () => {
      const { el, router } = await mount({
        query:
          '?period=custom&from_date=2026-09-01&to_date=2026-09-26&owner=seller%40example.test&pipeline=Retail&company=Example',
      })
      const initialQuery = { ...router.currentRoute.value.query }
      await click(el, 'Converted leads')
      expect(el.querySelector('#report-records-heading')).toBeTruthy()
      await click(el, 'Back to report')
      expect(el.querySelector('#report-records-heading')).toBeNull()
      expect(router.currentRoute.value.query).toEqual(initialQuery)
      expect(calls('get_report')).toHaveLength(2)
    })
    it('distinguishes a denied report from an empty cohort and permits retry', async () => {
      let denied = true
      const { el } = await mount({
        behavior: (method) =>
          method.endsWith('get_report') && denied
            ? Promise.reject({ exc_type: 'PermissionError' })
            : undefined,
      })
      expect(el.textContent).toContain('do not have permission')
      expect(el.textContent).not.toContain('Lead conversion')
      denied = false
      await click(el, 'Retry report')
      expect(el.textContent).toContain('Lead conversion')
    })
    it('preserves exact empty-source bucket and applied filters in paged drilldowns', async () => {
      const { el } = await mount({
        query: '?pipeline=Retail&owner=owner%40example.test',
        behavior: (method, args) =>
          method.endsWith('get_records')
            ? Promise.resolve({
                items: [{ name: `LEAD-${args.offset}`, lead_name: 'Client A' }],
                total: 2,
                has_more: args.offset === 0,
                next_offset: 1,
              })
            : undefined,
      })
      const sources = el.querySelector('section[aria-label="Sources"]')
      await click(sources, 'Leads')
      expect(calls('get_records')[0][1]).toMatchObject({
        kind: 'leads',
        bucket: { source: '' },
        filters: { pipeline: 'Retail', owner: 'owner@example.test' },
        offset: 0,
      })
      await click(el, 'Load more records')
      expect(calls('get_records')[1][1]).toMatchObject({
        bucket: { source: '' },
        offset: 1,
      })
      expect(el.querySelectorAll('#report-records-heading')).toHaveLength(1)
      expect(el.textContent).toContain('2 matching records')
    })
    it('returns from the native record to the exact report drawer and filters', async () => {
      const { el, router } = await mount({
        query: '?pipeline=Retail',
        behavior: (method) =>
          method.endsWith('get_records')
            ? Promise.resolve({
                items: [{ name: 'LEAD-1', lead_name: 'Client A' }],
                total: 1,
                has_more: false,
              })
            : undefined,
      })
      await click(el, 'Converted leads')
      const origin = router.currentRoute.value.fullPath
      el.querySelector('a[href^="/leads/"]').click()
      await flush()
      expect(router.currentRoute.value.query.returnTo).toBe(origin)
      expect(el.textContent).toContain('Return to report')
      el.querySelector('a').click()
      await flush()
      expect(router.currentRoute.value.fullPath).toBe(origin)
      expect(el.querySelector('#report-records-heading')).toBeTruthy()
    })
    it('shows unavailable amounts, missing FX and truncated grouping honestly', async () => {
      const { el } = await mount({
        behavior: (method) =>
          method.endsWith('get_report')
            ? Promise.resolve(
                report({
                  amounts_available: false,
                  groups_truncated: true,
                  summary: {
                    leads: 0,
                    converted_leads: 0,
                    conversion_percent: null,
                    deals: 0,
                    won: 0,
                    lost: 0,
                    closed_win_percent: null,
                    missing_exchange_rate_count: 2,
                  },
                }),
              )
            : undefined,
      })
      expect(el.textContent).toContain('Amounts are unavailable')
      expect(el.textContent).toContain('Only the first 500 groups')
      expect(el.textContent).toContain('2 deals have no usable exchange rate')
      expect(el.textContent).not.toContain('0%')
    })
    it('drills into unassigned overdue tasks without inventing an owner identity', async () => {
      const { el } = await mount({
        behavior: (method) =>
          method.endsWith('get_records')
            ? Promise.resolve({
                items: [
                  {
                    name: '12',
                    title: 'Call customer',
                    status: 'Todo',
                    reference_doctype: 'CRM Deal',
                    reference_docname: 'DEAL-1',
                  },
                ],
                total: 1,
                has_more: false,
              })
            : undefined,
      })
      await click(el, 'Overdue')
      expect(calls('get_records')[0][1]).toMatchObject({
        kind: 'tasks',
        bucket: { owner: '', task_state: 'overdue' },
      })
      expect(el.querySelector('a[href="/app/crm-task/12"]')).toBeTruthy()
      expect(el.textContent).toContain('Open related record')
    })
    it('ignores late report responses after filters change', async () => {
      let resolveOld
      const { el, router } = await mount({
        behavior: (method, args) =>
          method.endsWith('get_report') && !args.filters.pipeline
            ? new Promise((resolve) => {
                resolveOld = resolve
              })
            : undefined,
      })
      await router.replace({ query: { pipeline: 'Retail' } })
      await flush()
      resolveOld(report({ timezone: 'Wrong late timezone' }))
      await flush()
      expect(el.textContent).not.toContain('Wrong late timezone')
      expect(calls('get_report').at(-1)[1].filters.pipeline).toBe('Retail')
    })
  })

  describe('report return boundaries', () => {
    it('accepts only the exact local report path plus its query or fragment', () => {
      for (const value of [
        '/reports',
        '/reports?pipeline=Retail&drill_bucket=%7B%7D',
        '/reports#records',
      ])
        expect(safeQueueReturn(value)).toBe(value)
      for (const value of [
        '//evil.test/reports',
        'https://evil.test/reports',
        '/reports/record',
        '/reports\\evil',
        '/reports-other',
        '/report',
        '/reports\n',
      ])
        expect(safeQueueReturn(value)).toBe('')
    })
  })

  describe('shared report filters', () => {
    async function setInput(el, selector, value) {
      const input = el.querySelector(selector)
      expect(input, selector).toBeTruthy()
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
    }

    it('applies the sheet as one navigable change and removes the old drill', async () => {
      const { el, router } = await mount({
        query:
          '?from_date=2026-09-01&to_date=2026-09-28&drill_kind=leads&drill_bucket=%7B%7D',
      })
      const initialCalls = calls('get_report').length
      const sheet = await openFilters(el)
      await setInput(sheet, '[data-doctype="User"]', 's')
      await setInput(sheet, '[data-doctype="User"]', 'seller@example.test')
      await setInput(sheet, '[data-doctype="CRM Pipeline"]', 'Retail')
      await new Promise((resolve) => setTimeout(resolve, 400))
      await flush()
      // Nothing loads while the sheet is open, however long it stays.
      expect(router.currentRoute.value.query.owner).toBeUndefined()
      expect(calls('get_report')).toHaveLength(initialCalls)
      expect(
        el.querySelector('[data-ui-filters-chip]').getAttribute('aria-label'),
      ).toBe('2 filters on')
      await click(sheet, 'Show results')
      await vi.waitFor(() =>
        expect(router.currentRoute.value.query.owner).toBe(
          'seller@example.test',
        ),
      )
      await flush()
      expect(router.currentRoute.value.query.pipeline).toBe('Retail')
      expect(router.currentRoute.value.query.drill_kind).toBeUndefined()
      expect(calls('get_report')).toHaveLength(initialCalls + 2)
      router.back()
      await flush()
      expect(router.currentRoute.value.query.owner).toBeUndefined()
      expect(router.currentRoute.value.query.drill_kind).toBe('leads')
      expect(
        el.querySelector('[data-ui-filters-chip]').getAttribute('aria-label'),
      ).toBe('Filters')
    })

    it('a period chip loads its dates at once', async () => {
      const { el, router } = await mount({
        query: '?period=30d&owner=seller%40example.test',
      })
      const initialCalls = calls('get_report').length
      el.querySelector('[data-chip="month"]').click()
      await flush()
      const query = router.currentRoute.value.query
      expect(query.period).toBe('month')
      expect(query.from_date).toBe(`${query.to_date.slice(0, 7)}-01`)
      expect(query.owner).toBe('seller@example.test')
      expect(calls('get_report')).toHaveLength(initialCalls + 2)
      expect(el.querySelector('[data-testid="report-range"]')).toBeNull()
    })

    it('coalesces typed dates of a custom range into one navigable change', async () => {
      vi.useFakeTimers()
      const { el, router } = await mount({
        query: '?period=custom&from_date=2026-09-01&to_date=2026-09-28',
      })
      const initialCalls = calls('get_report').length
      const from =
        '[data-testid="report-range"] input[aria-label="Created from"]'
      await setInput(el, from, '2026-09-1')
      await vi.advanceTimersByTimeAsync(200)
      expect(el.querySelector('[role="alert"]')).toBeTruthy()
      await setInput(el, from, '2026-09-10')
      await vi.advanceTimersByTimeAsync(349)
      expect(router.currentRoute.value.query.from_date).toBe('2026-09-01')
      expect(calls('get_report')).toHaveLength(initialCalls)
      await vi.advanceTimersByTimeAsync(1)
      await flush()
      expect(router.currentRoute.value.query.from_date).toBe('2026-09-10')
      expect(calls('get_report')).toHaveLength(initialCalls + 2)
    })

    it('cancels an unsaved filter edit when browser Back restores another cohort', async () => {
      vi.useFakeTimers()
      const from =
        '[data-testid="report-range"] input[aria-label="Created from"]'
      const { el, router } = await mount({
        query: '?period=custom&from_date=2026-09-01&to_date=2026-09-28',
      })
      await setInput(el, from, '2026-09-10')
      await vi.advanceTimersByTimeAsync(350)
      await flush()
      expect(router.currentRoute.value.query.from_date).toBe('2026-09-10')
      await setInput(el, from, '2026-09-20')
      router.back()
      await flush()
      expect(router.currentRoute.value.query.from_date).toBe('2026-09-01')
      expect(el.querySelector(from).value).toBe('2026-09-01')
      const restoredCalls = calls('get_report').length
      await vi.advanceTimersByTimeAsync(500)
      await flush()
      expect(router.currentRoute.value.query.from_date).toBe('2026-09-01')
      expect(calls('get_report')).toHaveLength(restoredCalls)
    })
  })
})

describe('pipelineAnalysisMath', () => {
  beforeAll(() => useStubs('pipelineAnalysisMath'))

  // Deliberately non-default names: outcomes must come from `type`, never names.
  const payload = {
    stages: [
      { stage: 'Nuevo', status: 'Nuevo', type: 'Open', position: 1, count: 10 },
      {
        stage: 'Cotizado',
        status: 'Cotizado',
        type: 'Ongoing',
        position: 2,
        count: 6,
      },
      {
        stage: 'Negociando',
        status: 'Negociando',
        type: 'On Hold',
        position: 3,
        count: 4,
      },
      {
        stage: 'Cerrado ok',
        status: 'Cerrado ok',
        type: 'Won',
        position: 4,
        count: 5,
      },
      {
        stage: 'Descartado',
        status: 'Descartado',
        type: 'Lost',
        position: 5,
        count: 7,
      },
      // post-outcome re-entry is not a sales rung
      {
        stage: 'Reabierto',
        status: 'Reabierto',
        type: 'Open',
        position: 6,
        count: 2,
      },
    ],
    historical_stages: [
      { stage: 'Viejo', status: 'Viejo', type: 'Lost', count: 1, hidden: true },
    ],
    unclassified_stages: [
      { stage: 'Raro', status: 'Raro', type: 'Unknown', count: 3 },
    ],
    total: 38,
  }

  describe('funnelModel: conversion and drop-off', () => {
    const model = funnelModel(payload)
    it('keeps only open rungs before the first outcome, in pipeline order', () => {
      expect(model.steps.map((s) => s.status)).toEqual([
        'Nuevo',
        'Cotizado',
        'Negociando',
      ])
    })
    it('infers "reached" from later rungs plus won, never from lost', () => {
      expect(model.steps.map((s) => s.reached)).toEqual([25, 15, 9])
      expect(model.steps.map((s) => s.stalled)).toEqual([10, 6, 4])
    })
    it('computes stage-to-stage conversion, the last rung converting to won', () => {
      expect(model.steps[0].conversion).toBeCloseTo(60)
      expect(model.steps[1].conversion).toBeCloseTo(60)
      expect(model.steps[2].conversion).toBeCloseTo(55.56, 1)
    })
    it('marks exactly one biggest drop: the lowest conversion', () => {
      expect(model.biggestDrop).toBe('Negociando')
      expect(model.steps.filter((s) => s.biggestDrop)).toHaveLength(1)
    })
    it('reads outcomes by type, including historical stages', () => {
      expect(model.won.count).toBe(5)
      expect(model.lost.count).toBe(8)
      expect(model.lost.statuses.map((s) => s.status)).toEqual([
        'Descartado',
        'Viejo',
      ])
      expect(model.winRate).toBeCloseTo((100 * 5) / 13)
    })
    it('lists off-ladder deals separately', () => {
      expect(model.others.map((s) => s.status)).toEqual(['Reabierto', 'Raro'])
      expect(model.total).toBe(38)
    })
    it('never reports a fake 0 % when a rung has no deals', () => {
      const empty = funnelModel({
        stages: [
          { stage: 'A', status: 'A', type: 'Open', position: 1, count: 0 },
          { stage: 'W', status: 'W', type: 'Won', position: 2, count: 0 },
        ],
      })
      expect(empty.steps[0].conversion).toBeNull()
      expect(empty.biggestDrop).toBeNull()
      expect(empty.winRate).toBeNull()
      expect(percent(1, 0)).toBeNull()
    })
    it('attaches server stage values only when metrics are available', () => {
      expect(model.steps[0].value).toBeNull()
      const metrics = metricsByStatus({
        currency: 'EUR',
        stages: [
          { status: 'Nuevo', commercial_value: 1000 },
          { status: 'Cerrado ok', commercial_value: 250 },
        ],
      })
      const valued = funnelModel(payload, metrics)
      expect(valued.steps[0].value).toBe(1000)
      expect(valued.steps[1].value).toBe(0)
      expect(valued.won.value).toBe(250)
      expect(metricsByStatus(null)).toBeNull()
    })
  })

  describe('funnelDelta: period over period', () => {
    it('reports count and conversion deltas per stage and overall', () => {
      const now = funnelModel(payload)
      const before = funnelModel({
        stages: [
          {
            stage: 'Nuevo',
            status: 'Nuevo',
            type: 'Open',
            position: 1,
            count: 4,
          },
          {
            stage: 'Cerrado ok',
            status: 'Cerrado ok',
            type: 'Won',
            position: 4,
            count: 4,
          },
          {
            stage: 'Descartado',
            status: 'Descartado',
            type: 'Lost',
            position: 5,
            count: 4,
          },
        ],
      })
      const delta = funnelDelta(now, before)
      expect(delta.total).toBe(38 - 12)
      expect(delta.won).toBe(1)
      expect(delta.lost).toBe(4)
      expect(delta.winRate).toBeCloseTo((100 * 5) / 13 - 50)
      expect(delta.steps.Nuevo.count).toBe(6)
      expect(delta.steps.Nuevo.conversion).toBeCloseTo(60 - 50)
      // a rung with no previous deals has no comparable conversion
      expect(delta.steps.Cotizado.count).toBe(6)
      expect(delta.steps.Cotizado.conversion).toBeNull()
      expect(delta.wonValue).toBeNull()
      expect(funnelDelta(now, null)).toBeNull()
    })
  })

  describe('period ranges', () => {
    const today = '2026-03-15'
    it('resolves every preset inclusively', () => {
      expect(periodRange2('30d', today)).toEqual({
        from: '2026-02-14',
        to: today,
      })
      expect(periodRange2('90d', today)).toEqual({
        from: '2025-12-16',
        to: today,
      })
      expect(periodRange2('month', today)).toEqual({
        from: '2026-03-01',
        to: today,
      })
      expect(periodRange2('prev_month', today)).toEqual({
        from: '2026-02-01',
        to: '2026-02-28',
      })
      expect(periodRange2('prev_month', '2026-01-10')).toEqual({
        from: '2025-12-01',
        to: '2025-12-31',
      })
      expect(periodRange2('year', today)).toEqual({
        from: '2026-01-01',
        to: today,
      })
    })
    it('rejects unusable custom ranges', () => {
      expect(
        periodRange2('custom', today, { from: '2026-02-31', to: today }),
      ).toBeNull()
      expect(
        periodRange2('custom', today, { from: '2026-03-10', to: '2026-03-01' }),
      ).toBeNull()
      expect(
        periodRange2('custom', today, { from: '2026-03-01', to: '2026-03-10' }),
      ).toEqual({ from: '2026-03-01', to: '2026-03-10' })
    })
    it('compares against the previous equal-length window', () => {
      expect(previousRange({ from: '2026-03-01', to: '2026-03-15' })).toEqual({
        from: '2026-02-14',
        to: '2026-02-28',
      })
      expect(previousRange({ from: '2026-02-01', to: '2026-02-28' })).toEqual({
        from: '2026-01-04',
        to: '2026-01-31',
      })
    })
  })

  describe('URL state', () => {
    it('round-trips a preset and a custom range', () => {
      const preset = { pipeline: 'Ventas', period: 'month', from: '', to: '' }
      expect(funnelQuery(preset)).toEqual({
        pipeline: 'Ventas',
        period: 'month',
      })
      expect(parseFunnelQuery(funnelQuery(preset))).toEqual(preset)
      const custom = {
        pipeline: 'Ventas',
        period: 'custom',
        from: '2026-01-01',
        to: '2026-01-31',
      }
      expect(parseFunnelQuery(funnelQuery(custom))).toEqual(custom)
    })
    it('falls back to defaults for unknown or broken input', () => {
      expect(parseFunnelQuery({})).toEqual({
        pipeline: '',
        period: '90d',
        from: '',
        to: '',
      })
      expect(parseFunnelQuery({ period: 'forever' }).period).toBe('90d')
      expect(
        parseFunnelQuery({ period: 'custom', from: '2026-02-10', to: 'x' })
          .period,
      ).toBe('90d')
      expect(parseFunnelQuery({ pipeline: ['A', 'B'] }).pipeline).toBe('A')
    })
  })
})

describe('pipelineMath', () => {
  beforeAll(() => useStubs('pipelineMath'))

  describe('commercial metric contract', () => {
    const rows = [
      { expected_deal_value: 100, deal_value: 10, probability: 80 },
      { expected_deal_value: 0, deal_value: 900, probability: 20 },
    ]
    it('reconciles heterogeneous deal cards with the server stage sum', () => {
      const cardTotal = rows.reduce((sum, row) => sum + displayValue(row), 0)
      expect(cardTotal).toBe(1000)
      expect(
        stageValue({
          commercial_value: 1000,
          expected_deal_value: 100,
          deal_value: 910,
        }),
      ).toBe(cardTotal)
      // MAX(SUM(expected), SUM(deal)) was 910, dropping 90 from these same cards.
    })
    it('uses each deal probability, including explicit zero, rather than weighting a whole stage', () => {
      const weighted = rows.reduce(
        (sum, row) => sum + (displayValue(row) * dealProbability(row)) / 100,
        0,
      )
      expect(weighted).toBe(260)
      expect(
        weightedTotal({ Proposal: { weighted_forecast: weighted } }, [
          { name: 'Proposal', type: 'Ongoing', probability: 50 },
        ]),
      ).toBe(260)
      expect(dealProbability({ probability: 0 }, { probability: 60 })).toBe(0)
      expect(dealProbability({ probability: null }, { probability: 60 })).toBe(
        60,
      )
    })
    it('never forecasts outcomes or archived stages even when supplied a stale aggregate', () => {
      for (const stage of [
        { type: 'Lost' },
        { type: 'Won' },
        { type: 'Unknown' },
        { type: 'Open', archived: 1 },
      ]) {
        expect(
          weightedTotal({ X: { weighted_forecast: 500 } }, [
            { name: 'X', ...stage },
          ]),
        ).toBe(0)
      }
    })
    it('shows the recorded won amount without describing it as paid', () => {
      expect(
        displayValue(
          { expected_deal_value: 100, deal_value: 68250 },
          { type: 'Won' },
        ),
      ).toBe(68250)
      expect(
        displayValue(
          { expected_deal_value: 100, deal_value: 0 },
          { type: 'Won' },
        ),
      ).toBe(100)
    })
    it('does not reconstruct a total from incompatible legacy sums', () => {
      expect(stageValue({ expected_deal_value: 100, deal_value: 910 })).toBe(0)
      expect(weightedTotal()).toBe(0)
      expect(displayValue(null)).toBe(0)
      expect(displayValue({ expected_deal_value: '1200.50' })).toBe(1200.5)
      expect(dealProbability({ probability: 150 })).toBe(100)
      expect(dealProbability({ probability: -1 })).toBe(0)
    })
  })

  describe('normal sales funnel', () => {
    it('includes Open, Ongoing and On Hold in position order', () => {
      const qualification = {
        stage: 'Qualification',
        type: 'Open',
        position: 1,
      }
      const proposal = { stage: 'Propuesta', type: 'Ongoing', position: 2 }
      const hold = { stage: 'En pausa', type: 'On Hold', position: 3 }
      expect(
        funnelLadder([
          hold,
          qualification,
          proposal,
          { type: 'Won', position: 4 },
        ]),
      ).toEqual([qualification, proposal, hold])
    })
    it.each(['Won', 'Lost'])(
      'keeps repair warranty re-entry after %s outside the normal ladder',
      (type) => {
        const ready = { stage: 'Por Entregar', type: 'Open' }
        expect(
          funnelLadder([ready, { type }, { stage: 'Garantía', type: 'Open' }]),
        ).toEqual([ready])
      },
    )
    it('keeps archived and missing stages outside the live ladder', () => {
      expect(
        funnelLadder([
          { type: 'Open', hidden: 1 },
          { type: 'Ongoing', archived: 1 },
          { type: 'Unknown' },
        ]),
      ).toEqual([])
      expect(funnelLadder()).toEqual([])
    })
  })

  describe('metric contract v2 outlier guard', () => {
    const contract = { currency: 'MXN', outlier_threshold: 300000 }
    it('flags the larger of expected and recorded amount above the threshold', () => {
      expect(isOutlier({ expected_deal_value: 100000000 }, contract)).toBe(true)
      expect(
        isOutlier({ expected_deal_value: 10, deal_value: 400000 }, contract),
      ).toBe(true)
      expect(isOutlier({ expected_deal_value: 98765 }, contract)).toBe(false)
    })
    it('converts foreign amounts and never flags an unconvertible one', () => {
      const usd = { currency: 'USD', expected_deal_value: 20000 }
      expect(isOutlier({ ...usd, exchange_rate: 20 }, contract)).toBe(true)
      expect(isOutlier({ ...usd, exchange_rate: 10 }, contract)).toBe(false)
      expect(isOutlier({ ...usd, exchange_rate: 0 }, contract)).toBe(false)
    })
    it('flags nothing without a tenant threshold', () => {
      expect(isOutlier({ expected_deal_value: 1e12 }, {})).toBe(false)
      expect(isOutlier({ expected_deal_value: 1e12 }, null)).toBe(false)
    })
  })
})

// Score-explain pure helpers. No frappe-ui mock here, so the vitest-4 spy-results
// trap (see outbox.test.js) does not apply.
describe('scoreExplain', () => {
  beforeAll(() => useStubs('scoreExplain'))

  const MINUS = '−'

  // true minus sign the badge renders

  describe('signedPoints', () => {
    it('prefixes a plus for positive contributions', () => {
      expect(signedPoints(20)).toBe('+20')
      expect(signedPoints(1)).toBe('+1')
    })

    it('uses a true minus sign for negative contributions', () => {
      expect(signedPoints(-15)).toBe(`${MINUS}15`)
      expect(signedPoints(-1)).toBe(`${MINUS}1`)
    })

    it('renders a bare zero', () => {
      expect(signedPoints(0)).toBe('0')
    })

    it('coerces and truncates non-integers / junk to a safe value', () => {
      expect(signedPoints(7.9)).toBe('+7')
      expect(signedPoints('12')).toBe('+12')
      expect(signedPoints(null)).toBe('0')
      expect(signedPoints(undefined)).toBe('0')
      expect(signedPoints('nope')).toBe('0')
    })
  })

  describe('criterionText', () => {
    it('phrases each operator compactly', () => {
      expect(criterionText('source', 'equals', 'Website')).toBe(
        'source = Website',
      )
      expect(criterionText('source', 'not equals', 'Cold')).toBe(
        'source ≠ Cold',
      )
      expect(criterionText('mobile_no', 'is set', null)).toBe(
        'mobile_no definido',
      )
      expect(criterionText('email', 'is not set', null)).toBe(
        'email sin definir',
      )
      expect(criterionText('email', 'contains', 'doco')).toBe(
        'email contiene «doco»',
      )
      expect(criterionText('territory', 'in', 'MX,US')).toBe(
        'territory ∈ MX,US',
      )
      expect(criterionText('score', 'greater than', '50')).toBe('score > 50')
      expect(criterionText('score', 'less than', '10')).toBe('score < 10')
    })

    it('falls back to a joined form for an unknown operator', () => {
      expect(criterionText('x', 'weird op', 'v')).toBe('x weird op v')
    })

    it('tolerates missing field / value', () => {
      expect(criterionText('', 'is set', null)).toBe('definido')
      expect(criterionText('source', 'equals', null)).toBe('source =')
    })
  })

  describe('gradeHeadline', () => {
    it('reads "por qué B · 62" with grade and score', () => {
      expect(gradeHeadline('B', 62)).toBe('por qué B · 62')
      expect(gradeHeadline('A', 0)).toBe('por qué A · 0')
    })

    it('drops the score when it is absent', () => {
      expect(gradeHeadline('C', '')).toBe('por qué C')
      expect(gradeHeadline('C', null)).toBe('por qué C')
    })

    it('falls back to a plain score line when ungraded', () => {
      expect(gradeHeadline('', 40)).toBe('Puntaje 40')
      expect(gradeHeadline(null, '')).toBe('Puntaje')
    })
  })

  describe('popoverPosition', () => {
    const vp = { w: 400, h: 800 }
    const card = { w: 300, h: 200 }

    it('drops below the trigger when there is room', () => {
      const rect = { top: 100, bottom: 120, left: 40 }
      expect(popoverPosition(rect, card, vp)).toEqual({ top: 126, left: 40 })
    })

    it('flips above when the card would overflow the bottom', () => {
      const rect = { top: 700, bottom: 720, left: 40 }
      // 720+6+200 = 926 > 800 → place above: 700-6-200 = 494
      expect(popoverPosition(rect, card, vp)).toEqual({ top: 494, left: 40 })
    })

    it('clamps left so the card stays on screen', () => {
      const rect = { top: 100, bottom: 120, left: 380 }
      // 380+300 = 680 > 400-6 → left = 400-6-300 = 94
      expect(popoverPosition(rect, card, vp)).toEqual({ top: 126, left: 94 })
    })

    it('never lets the card run off the left edge', () => {
      const rect = { top: 100, bottom: 120, left: -50 }
      expect(popoverPosition(rect, card, vp).left).toBe(6)
    })

    it('clamps the top when the card fits neither above nor below', () => {
      const tall = { w: 300, h: 780 }
      const rect = { top: 400, bottom: 420, left: 40 }
      // below overflows; above (400-6-780 < 6) also fails → clamp to vp.h-6-780 = 14
      expect(popoverPosition(rect, tall, vp).top).toBe(14)
    })
  })
})

// Pure helpers behind WorkloadView.vue (P2 S11): cap math (percent / bar width / color
// token) + the client-side column sort (null-sinks-to-bottom), all dependency-free.
describe('workloadFormat', () => {
  beforeAll(() => useStubs('workloadFormat'))

  describe('capPercent', () => {
    it('returns null when no cap is configured', () => {
      expect(capPercent(5, 0)).toBeNull()
      expect(capPercent(5, null)).toBeNull()
      expect(capPercent(5, undefined)).toBeNull()
    })
    it('rounds the percentage of cap consumed', () => {
      expect(capPercent(0, 10)).toBe(0)
      expect(capPercent(5, 10)).toBe(50)
      expect(capPercent(10, 10)).toBe(100)
      expect(capPercent(13, 10)).toBe(130) // over cap is not clamped here
      expect(capPercent(1, 3)).toBe(33)
    })
    it('coerces non-numeric load to 0', () => {
      expect(capPercent(undefined, 10)).toBe(0)
    })
  })

  describe('barWidth', () => {
    it('is 0 when no cap (bar hidden)', () => {
      expect(barWidth(5, 0)).toBe(0)
    })
    it('clamps to 0..100', () => {
      expect(barWidth(0, 10)).toBe(0)
      expect(barWidth(5, 10)).toBe(50)
      expect(barWidth(10, 10)).toBe(100)
      expect(barWidth(30, 10)).toBe(100) // over cap pins at full
    })
  })

  describe('barToken', () => {
    it('neutral gray when no cap', () => {
      expect(barToken(4, 0)).toBe('bg-surface-gray-4')
    })
    it('calm neutral fill under 75% of cap', () => {
      expect(barToken(7, 10)).toBe('bg-surface-gray-6') // 70%
      expect(barToken(0, 10)).toBe('bg-surface-gray-6')
    })
    it('amber from 75% up to (not incl.) 100%', () => {
      expect(barToken(8, 10)).toBe('bg-surface-amber-5') // 80%
      expect(barToken(75, 100)).toBe('bg-surface-amber-5')
    })
    it('red at or over cap', () => {
      expect(barToken(10, 10)).toBe('bg-surface-red-5') // 100%
      expect(barToken(14, 10)).toBe('bg-surface-red-5') // 140%
    })
  })

  describe('sortWorkload', () => {
    const rows = [
      {
        full_name: 'Beto',
        open_total: 6,
        open_deals: 4,
        open_leads: 2,
        sla_overdue_count: 1,
      },
      {
        full_name: 'Ana',
        open_total: 9,
        open_deals: 3,
        open_leads: 6,
        sla_overdue_count: null,
      },
      {
        full_name: 'Caro',
        open_total: 2,
        open_deals: 1,
        open_leads: 1,
        sla_overdue_count: 3,
      },
    ]

    it('never mutates the source array', () => {
      const snapshot = JSON.parse(JSON.stringify(rows))
      sortWorkload(rows, 'open_total', 'desc')
      expect(rows).toEqual(snapshot)
    })
    it('numeric desc (open_total)', () => {
      expect(
        sortWorkload(rows, 'open_total', 'desc').map((r) => r.full_name),
      ).toEqual(['Ana', 'Beto', 'Caro'])
    })
    it('numeric asc (open_deals)', () => {
      expect(
        sortWorkload(rows, 'open_deals', 'asc').map((r) => r.full_name),
      ).toEqual(['Caro', 'Ana', 'Beto'])
    })
    it('null overdue sinks to the bottom in BOTH directions', () => {
      expect(
        sortWorkload(rows, 'sla_overdue_count', 'asc').map((r) => r.full_name),
      ).toEqual(['Beto', 'Caro', 'Ana'])
      expect(
        sortWorkload(rows, 'sla_overdue_count', 'desc').map((r) => r.full_name),
      ).toEqual(['Caro', 'Beto', 'Ana'])
    })
    it('text sort uses es locale (asc)', () => {
      expect(
        sortWorkload(rows, 'full_name', 'asc').map((r) => r.full_name),
      ).toEqual(['Ana', 'Beto', 'Caro'])
    })
    it('tolerates null / empty input', () => {
      expect(sortWorkload(null, 'open_total')).toEqual([])
      expect(sortWorkload([], 'open_total')).toEqual([])
    })
  })

  describe('workload command and return continuity', () => {
    it('retains missing and failed outcomes instead of claiming that the whole batch moved', () => {
      const rows = [1, 2, 3].map((name) => ({
        doctype: 'CRM Task',
        name: String(name),
        modified: 'old-version',
      }))
      expect(
        retainFailedSelection(rows, [
          { ...rows[0], ok: true },
          { ...rows[1], ok: false },
        ]),
      ).toEqual([rows[1], rows[2]])
      expect(rows).toHaveLength(3)
    })
    it('preserves an explicit unassigned owner and rejects malformed stored paging state', () => {
      expect(
        safeWorkloadState({
          owner: '',
          kind: 'tasks',
          overdue: true,
          offset: 25,
          scroll: 172,
        }),
      ).toMatchObject({
        owner: '',
        bucket: 'overdue',
        offset: 25,
        scroll: 172,
      })
      expect(
        safeWorkloadState({
          owner: {},
          kind: 'arbitrary',
          offset: -1,
          scroll: Infinity,
        }),
      ).toMatchObject({ owner: null, kind: 'deals', offset: 0, scroll: 0 })
    })
    it('links actual native records with encoded identities', () => {
      expect(workItemHref({ doctype: 'CRM Task', name: 'task/1' })).toBe(
        '/app/crm-task/task%2F1',
      )
      expect(workItemHref({ doctype: 'CRM Deal', name: 'deal?1' })).toBe(
        '/crm/deals/deal%3F1',
      )
    })
  })

  describe('risk ordering', () => {
    const agents = [
      { user: 'calm', full_name: 'Calm', open_total: 2, overdue_tasks: 0 },
      { user: 'near', full_name: 'Near', open_total: 8, overdue_tasks: 0 },
      { user: 'late', full_name: 'Late', open_total: 3, overdue_tasks: 4 },
      { user: 'over', full_name: 'Over', open_total: 12, overdue_tasks: 0 },
      { user: 'late2', full_name: 'Late2', open_total: 1, overdue_tasks: 9 },
    ]
    it('labels one risk per person, most urgent first', () => {
      expect(riskLevel(agents[3], 10)).toBe('over')
      expect(riskLevel({ open_total: 12, overdue_tasks: 3 }, 10)).toBe('over')
      expect(riskLevel(agents[2], 10)).toBe('behind')
      expect(riskLevel(agents[1], 10)).toBe('near')
      expect(riskLevel(agents[0], 10)).toBe('ok')
      expect(riskLevel(agents[0], 0)).toBe('none')
      expect(riskLevel(agents[2], 0)).toBe('behind')
    })
    it('surfaces problems first without mutating the source', () => {
      const snapshot = agents.map((row) => row.user)
      expect(sortByRisk(agents, 10).map((row) => row.user)).toEqual([
        'over',
        'late2',
        'late',
        'near',
        'calm',
      ])
      expect(agents.map((row) => row.user)).toEqual(snapshot)
      expect(sortByRisk(null, 10)).toEqual([])
    })
    it('ranks reassignment targets by lowest visible load, unknown load last', () => {
      const ranked = rankCandidates(
        [
          { user: 'over', full_name: 'Over' },
          { user: 'hidden', full_name: 'Hidden' },
          { user: 'calm', full_name: 'Calm' },
          { user: 'late2', full_name: 'Late2' },
        ],
        agents,
      )
      expect(ranked.map((row) => [row.user, row.load])).toEqual([
        ['late2', 1],
        ['calm', 2],
        ['over', 12],
        ['hidden', null],
      ])
    })
  })

  describe('URL queue state', () => {
    it('writes only non-default keys and round-trips', () => {
      expect(encodeWorkloadQuery({})).toEqual({})
      const state = safeWorkloadState({
        pipeline: 'Ventas',
        company: 'Tienda A',
        owner: 'ana@example.test',
        kind: 'tasks',
        bucket: 'today',
        offset: 50,
        agentOffset: 25,
      })
      const query = encodeWorkloadQuery(state)
      expect(query).toEqual({
        pipeline: 'Ventas',
        company: 'Tienda A',
        owner: 'ana@example.test',
        kind: 'tasks',
        bucket: 'today',
        page: '3',
        people: '2',
      })
      expect(decodeWorkloadQuery(query)).toEqual(state)
    })
    it('distinguishes unassigned from every owner', () => {
      const unassigned = encodeWorkloadQuery({ owner: '' })
      expect(unassigned).toEqual({ unassigned: '1' })
      expect(decodeWorkloadQuery(unassigned).owner).toBe('')
      expect(decodeWorkloadQuery({ kind: 'leads' }).owner).toBeNull()
    })
    it('returns null without workload keys so the session copy can restore', () => {
      expect(decodeWorkloadQuery({})).toBeNull()
      expect(decodeWorkloadQuery({ utm: 'x' })).toBeNull()
      expect(decodeWorkloadQuery(null)).toBeNull()
    })
    it('rejects malformed values and keeps due buckets on tasks only', () => {
      expect(
        decodeWorkloadQuery({
          kind: 'deals',
          bucket: 'overdue',
          page: '0',
          people: '-3',
          owner: ['a@example.test', 'b@example.test'],
        }),
      ).toMatchObject({
        kind: 'deals',
        bucket: 'all',
        offset: 0,
        agentOffset: 0,
        owner: 'a@example.test',
      })
      expect(
        decodeWorkloadQuery({ bucket: 'weird', kind: 'tasks' }).bucket,
      ).toBe('all')
      expect(decodeWorkloadQuery({ page: '2.5' }).offset).toBe(0)
    })
    it('reads the legacy stored overdue flag as the overdue bucket', () => {
      expect(safeWorkloadState({ kind: 'tasks', overdue: true }).bucket).toBe(
        'overdue',
      )
      expect(safeWorkloadState({ kind: 'deals', overdue: true }).bucket).toBe(
        'all',
      )
    })
    it('compares states by their URL form (scroll is not navigation)', () => {
      expect(
        sameWorkloadQuery({ kind: 'tasks', scroll: 10 }, { kind: 'tasks' }),
      ).toBe(true)
      expect(sameWorkloadQuery({ owner: '' }, { owner: null })).toBe(false)
    })
  })

  describe('site-time buckets', () => {
    const asOf = '2026-09-28 10:15:00.123456'
    it('classifies due dates against the site timestamp like the server', () => {
      expect(dueState('2026-09-28 09:00:00', asOf)).toBe('overdue')
      expect(dueState('2026-09-27 23:00:00', asOf)).toBe('overdue')
      expect(dueState('2026-09-28 18:00:00', asOf)).toBe('today')
      expect(dueState('2026-09-29 08:00:00', asOf)).toBe('later')
      expect(dueState(null, asOf)).toBe('none')
      expect(dueState('2026-09-28 18:00:00', '')).toBe('none')
    })
    it('counts whole days without change', () => {
      expect(ageDays('2026-09-20 23:59:00', asOf)).toBe(8)
      expect(ageDays('2026-09-28 01:00:00', asOf)).toBe(0)
      expect(ageDays('', asOf)).toBeNull()
    })
    it('formats with the site date format, time only when present', () => {
      expect(formatSiteDate('2026-09-28 18:05:00', 'dd-mm-yyyy')).toBe(
        '28-09-2026 18:05',
      )
      expect(formatSiteDate('2026-09-28 00:00:00', 'mm/dd/yyyy')).toBe(
        '09/28/2026',
      )
      expect(formatSiteDate('2026-09-28', '')).toBe('2026-09-28')
      expect(formatSiteDate(null, 'dd-mm-yyyy')).toBe('')
    })
  })
})
