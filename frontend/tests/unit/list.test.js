import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import {
  createListCache,
  LIST_CACHE_MAX_AGE_MS,
  LIST_CACHE_MAX_CHARS,
  LIST_CACHE_MAX_ENTRIES,
  LIST_CACHE_PREFIX,
  listKey,
  readCachedList,
  writeCachedList,
} from '@/utils/listCache'
import {
  chipToneClass,
  columnFromOption,
  isVirtualKey,
  mergeColumnOptions,
  normalizeVirtualColumns,
  resolveChip,
  virtualText,
  withoutVirtual,
} from '@/utils/listColumns'
import {
  buildExportParams,
  downloadListExport,
  EXPORT_METHOD,
  exportListUrl,
  filenameFromDisposition,
  legacyExportUrl,
  shouldFallbackToLegacyExport,
} from '@/utils/listExport'
import {
  creationFilter,
  initialListParams,
  isBackToSource,
  nextDay,
  parseDealListQuery,
  withoutRouteQuery,
} from '@/utils/listRouteQuery'
import {
  clearListState,
  LIST_STATE_MAX_AGE_MS,
  listStateKey,
  readListState,
  restoreListParams,
  snapshotListState,
  writeListState,
} from '@/utils/listViewState'
import {
  captureScroll,
  readScroll,
  scrollTarget,
  settleScroll,
  writeScroll,
} from '@/utils/listScroll'
import { createApp, defineComponent, h, nextTick, reactive, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import ListSummary from '@/components/documentos/ListSummary.vue'
import ModuleLayout from '@/components/shell/ModuleLayout.vue'
import { WARMERS, WARM_FRESH_MS, warmLists } from '@/utils/listWarmup'
import {
  planRange,
  rangeKey,
  readAgendaCopy,
  resetAgendaMemoryForTests,
  writeAgendaCopy,
} from '@/composables/useAgenda'
import KanbanView from '@/components/Kanban/KanbanView.vue'
import SavedViewPicker from '@/components/doco/deals/SavedViewPicker.vue'
import { viewPayload } from '@/utils/dealViewSettings'
import {
  addDays,
  bulkCounts,
  daysBetween,
  keyAction,
  listKeys,
  loadLength,
  moveFocus,
  patchQuery,
  pathWithQuery,
  rangeKeys,
  runBulk,
  verbShortcuts,
} from '@/utils/powerList'
import {
  bulkAccounts,
  bulkPayMissing,
  bulkPayPlan,
  QUEUE_KEYS as GASTOS_KEYS,
  RECORD_KEYS as GASTOS_RECORD_KEYS,
  listHref,
  listMemoryKey,
  payStep,
  queueShortcuts,
  queueState,
  recordShortcuts,
} from '@/composables/useGastos'
import * as gastos from '@/composables/useGastos'
import { KEYMAP, RESERVED_COMBOS } from '@/vendor/muelle-shell/contracts'
import PowerBulkBar from '@/components/power/PowerBulkBar.vue'
import { fileURLToPath } from 'node:url'
import * as compras from '@/composables/useCompras'
import * as garantias from '@/composables/useGarantias'
import { createLiveSync } from '@/vendor/muelle-shell/live-sync'
import { useLiveList } from '@/composables/liveList'
import { useStubs } from './helpers/mockSwitch.js'

const api = vi.hoisted(() => ({
  pendientes: vi.fn(),
  compras: vi.fn(),
  comprasBoot: vi.fn(),
  call: vi.fn(),
}))

vi.mock('@/composables/usePendientes', async (original) => ({
  ...(await original()),
  pendientesApi: api.pendientes,
}))

vi.mock('@/composables/useCompras', async (original) => ({
  ...(await original()),
  comprasApi: api.compras,
  loadComprasBoot: api.comprasBoot,
}))

vi.mock('@/utils', () => ({
  isTouchScreenDevice: () => false,
  colors: ['blue'],
  parseColor: () => '',
}))

vi.mock('@/composables/breakpoint', () => ({ isMobile: ref(true) }))

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Button',
    'Combobox',
    'Dropdown',
    'Popover',
    'call',
    'createResource',
    'dayjs',
    'dayjsLocal',
    'getConfig',
    'setConfig',
    'toast',
  ])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      kanbanPager: () => ({
        Combobox: { render: () => null },
        Dropdown: { render: () => null },
        Popover: { render: () => null },
      }),
      savedViewPicker: () => ({
        call: (...args) => {
          api2.calls.push(args)
          if (api2.fail) return Promise.reject(api2.fail)
          return Promise.resolve({ name: 99 })
        },
        toast: { success() {}, error() {} },
        createResource: (options) => {
          const resource = reactive({
            data: null,
            loading: false,
            error: null,
            reload,
          })
          async function reload() {
            resource.loading = true
            try {
              const rows = options.transform
                ? options.transform(api2.rows)
                : api2.rows
              resource.data = rows
              resource.error = null
              options.onSuccess?.(rows)
            } finally {
              resource.loading = false
            }
          }
          if (options.auto) reload()
          return resource
        },
      }),
      listWarmup: () => ({ call: (...args) => api.call(...args) }),
      powerBulkBar: async () => {
        const { h } = await import('vue')
        return {
          Button: {
            props: ['label'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  { type: 'button', onClick: () => emit('click') },
                  props.label,
                ),
          },
        }
      },
    },
    () => base,
  )
})

vi.mock('vuedraggable', () => ({
  default: defineComponent({
    props: { list: { type: Array, default: () => [] } },
    setup(props, { slots }) {
      return () =>
        h(
          'div',
          props.list.map((element) => slots.item({ element })),
        )
    },
  }),
}))

const api2 = vi.hoisted(() => ({ calls: [], rows: [], fail: null }))

const session = vi.hoisted(() => ({ manager: false }))

const dialogs = vi.hoisted(() => ({ input: [], confirm: [] }))

vi.mock('@/stores/users', () => ({
  usersStore: () => ({ isManager: () => session.manager }),
}))

vi.mock('@/utils/dialogs', () => ({
  inputDialog: (options) => dialogs.input.push(options),
  confirmDialog: (options) => dialogs.confirm.push(options),
}))

vi.mock('@/stores/global', () => ({ globalStore: () => ({ $socket: null }) }))

vi.mock('@/stores/session', () => ({
  sessionStore: () => ({ user: 'me@shop' }),
}))

describe('listCache', () => {
  beforeAll(() => useStubs('listCache'))

  const SCOPE = 'muelle.test:ana%40example.test:abc123'

  beforeEach(() => {
    // currentScope() reads the page boot's scope and the user cookie.
    window.site_name = 'muelle.test'
    window.shell_scope = 'abc123'
    document.cookie = 'user_id=ana%40example.test'
  })

  const LIST = listKey('compras', ['por-recibir', ''])

  const page = (extra = {}) => ({
    rows: [{ name: 'PUR-ORD-0001' }],
    has_more: false,
    counts: { 'por-recibir': 1 },
    ...extra,
  })

  const stored = () =>
    Object.keys(localStorage).filter(
      (key) => key.startsWith(LIST_CACHE_PREFIX) && !key.endsWith('index'),
    )

  beforeEach(() => {
    localStorage.clear()
  })

  describe('a shell list keeps its last answer per scope, module and filters', () => {
    it('the saved answer comes back for the same list and scope', () => {
      writeCachedList(LIST, page(), SCOPE)
      expect(readCachedList(LIST, SCOPE)).toMatchObject({
        rows: [{ name: 'PUR-ORD-0001' }],
        counts: { 'por-recibir': 1 },
      })
    })

    it('another filter, user or roles scope does not see it', () => {
      writeCachedList(LIST, page(), SCOPE)
      expect(
        readCachedList(listKey('compras', ['historial', '']), SCOPE),
      ).toBeNull()
      expect(
        readCachedList(LIST, 'muelle.test:otro%40example.test:abc123'),
      ).toBeNull()
      expect(
        readCachedList(LIST, 'muelle.test:ana%40example.test:xyz789'),
      ).toBeNull()
    })

    it('a write under a new roles scope drops the same user’s older copies', () => {
      writeCachedList(LIST, page(), 'muelle.test:ana%40example.test:old111')
      writeCachedList(listKey('gastos', []), page(), SCOPE)
      expect(
        readCachedList(LIST, 'muelle.test:ana%40example.test:old111'),
      ).toBeNull()
      expect(stored()).toHaveLength(1)
    })

    it('past the cap the least recently saved lists go', () => {
      for (let i = 0; i < LIST_CACHE_MAX_ENTRIES + 3; i++)
        writeCachedList(listKey('m', [i]), page(), SCOPE)
      expect(stored()).toHaveLength(LIST_CACHE_MAX_ENTRIES)
      expect(readCachedList(listKey('m', [0]), SCOPE)).toBeNull()
      expect(
        readCachedList(listKey('m', [LIST_CACHE_MAX_ENTRIES + 2]), SCOPE),
      ).not.toBeNull()
    })

    it('a too big answer is not kept, and drops the older copy of that list', () => {
      writeCachedList(LIST, page(), SCOPE)
      writeCachedList(
        LIST,
        page({ rows: [{ name: 'x'.repeat(LIST_CACHE_MAX_CHARS) }] }),
        SCOPE,
      )
      expect(readCachedList(LIST, SCOPE)).toBeNull()
    })

    it('a copy older than the window is not painted', () => {
      writeCachedList(LIST, page(), SCOPE)
      const [key] = stored()
      localStorage.setItem(
        key,
        JSON.stringify({
          at: Date.now() - LIST_CACHE_MAX_AGE_MS - 1,
          answer: page(),
        }),
      )
      expect(readCachedList(LIST, SCOPE)).toBeNull()
    })

    it('a copy saved under an older shape is never painted', () => {
      localStorage.setItem(
        LIST_CACHE_PREFIX + 'v0:' + SCOPE + '|' + LIST,
        JSON.stringify({ at: Date.now(), answer: page() }),
      )
      expect(readCachedList(LIST, SCOPE)).toBeNull()
    })

    it('logout sweeps the saved lists with the other per-user copies', () => {
      const session = readFileSync(
        resolve(__dirname, '../../src/stores/session.js'),
        'utf8',
      )
      expect(session).toContain("k.startsWith('muelle:list:')")
      // Unsent replies: this person's only (composables/outbox forgetOutbox).
      expect(session).toContain('forgetOutbox()')
      expect(session).not.toContain('doco-wa-outbox')
    })
  })

  describe('a page paints its list’s last answer once, then the read replaces it', () => {
    function page(filters) {
      let current = filters
      const shown = []
      const cache = createListCache('cobranza', () => current)
      return {
        cache,
        shown,
        show: (answer) => shown.push(answer),
        move: (next) => (current = next),
      }
    }

    it('nothing saved: nothing painted, the page waits for its read', () => {
      const p = page(['vencidas'])
      expect(p.cache.paint(p.show)).toBe(false)
      expect(p.shown).toEqual([])
      expect(p.cache.showing()).toBe(false)
    })

    it('a saved answer paints once; a second paint of the same list is a no-op', () => {
      const first = page(['vencidas'])
      first.cache.save(first.cache.key(), { rows: [{ name: 'A' }] })
      const visit = page(['vencidas'])
      expect(visit.cache.paint(visit.show)).toBe(true)
      expect(visit.cache.paint(visit.show)).toBe(true)
      expect(visit.shown).toEqual([{ rows: [{ name: 'A' }] }])
      expect(visit.cache.showing()).toBe(true)
    })

    it('the fresh answer ends the copy, and is what the next visit paints', () => {
      const p = page(['vencidas'])
      p.cache.save(p.cache.key(), { rows: [{ name: 'old' }] })
      p.cache.paint(p.show)
      p.cache.save(p.cache.key(), { rows: [{ name: 'new' }] })
      expect(p.cache.showing()).toBe(false)
      const next = page(['vencidas'])
      next.cache.paint(next.show)
      expect(next.shown).toEqual([{ rows: [{ name: 'new' }] }])
    })

    it('a search is not kept', () => {
      const p = page(null)
      expect(p.cache.key()).toBeNull()
      p.cache.save(p.cache.key(), { rows: [{ name: 'X' }] })
      expect(stored()).toHaveLength(0)
      expect(p.cache.paint(p.show)).toBe(false)
    })

    it('a copy painted for one filter is stale once the filter moves', () => {
      const p = page(['vencidas'])
      p.cache.save(p.cache.key(), { rows: [] })
      p.cache.paint(p.show)
      p.move(['por-vencer'])
      expect(p.cache.stale()).toBe(true)
      expect(p.cache.showing()).toBe(false)
    })
  })

  describe('Gastos names its saved list from the URL, not the boot', () => {
    it('passes a cacheKey that reads only URL values', () => {
      const gastos = readFileSync(
        resolve(__dirname, '../../src/pages/Gastos.vue'),
        'utf8',
      )
      expect(gastos).toMatch(
        /cacheKey: \(query\) => \[query\.segment, query\.chip, query\.po\]\.map\(textParam\)/,
      )
      const power = readFileSync(
        resolve(__dirname, '../../src/composables/usePowerList.js'),
        'utf8',
      )
      expect(power).toContain(
        '(options.cacheKey || options.filters)(route.query)',
      )
    })
  })
})

describe('listColumns', () => {
  beforeAll(() => useStubs('listColumns'))

  describe('virtual column keys', () => {
    it('recognises only the _v_ prefix', () => {
      expect(isVirtualKey('_v_next_step')).toBe(true)
      expect(isVirtualKey('next_step')).toBe(false)
      expect(isVirtualKey('_assign')).toBe(false)
      expect(isVirtualKey(null)).toBe(false)
    })

    it('drops virtual keys from filter, sort and group-by options', () => {
      const filterable = [
        { fieldname: 'status', label: 'Status' },
        { fieldname: '_v_repair_status', label: 'Repair status' },
      ]
      const sortable = [
        { fieldname: 'modified', value: 'modified' },
        { value: '_v_customer' },
      ]
      const groupable = [{ fieldname: 'deal_owner' }, { key: '_v_device' }]
      expect(withoutVirtual(filterable).map((o) => o.fieldname)).toEqual([
        'status',
      ])
      expect(withoutVirtual(sortable)).toHaveLength(1)
      expect(withoutVirtual(groupable)).toEqual([{ fieldname: 'deal_owner' }])
      expect(withoutVirtual(null)).toEqual([])
    })
  })

  describe('column picker merge', () => {
    const native = [
      { fieldname: 'status', label: 'Status', fieldtype: 'Link' },
      { fieldname: 'deal_value', label: 'Value', fieldtype: 'Currency' },
    ]
    const descriptors = [
      { key: '_v_next_step', label: 'Next step', fieldtype: 'Data' },
      { key: '_v_repair_status', label: 'Repair status', width: '9rem' },
      { key: 'not_virtual', label: 'Rejected' },
      { key: '_v_next_step', label: 'Duplicate' },
    ]

    it('keeps only well-formed, unique virtual descriptors', () => {
      expect(normalizeVirtualColumns(descriptors).map((d) => d.key)).toEqual([
        '_v_next_step',
        '_v_repair_status',
      ])
      expect(normalizeVirtualColumns(undefined)).toEqual([])
    })

    it('appends virtual columns after native fields, minus shown columns', () => {
      const options = mergeColumnOptions(native, descriptors, [
        'status',
        '_v_next_step',
      ])
      expect(options.map((o) => o.fieldname)).toEqual([
        'deal_value',
        '_v_repair_status',
      ])
      expect(options[1]).toMatchObject({
        value: '_v_repair_status',
        virtual: 1,
        width: '9rem',
      })
    })

    it('shows only native fields when the endpoint gave nothing', () => {
      expect(mergeColumnOptions(native, [], [])).toEqual(native)
    })

    it('turns a picked option into a stored column', () => {
      expect(
        columnFromOption({
          label: 'Value',
          fieldname: 'deal_value',
          fieldtype: 'Currency',
        }),
      ).toMatchObject({ key: 'deal_value', align: 'right', width: '10rem' })
      const virtual = columnFromOption({
        label: 'Next step',
        fieldname: '_v_next_step',
        fieldtype: 'Data',
        width: '12rem',
        virtual: 1,
      })
      expect(virtual).toMatchObject({
        key: '_v_next_step',
        virtual: 1,
        width: '12rem',
        align: 'left',
      })
    })
  })

  describe('repair chip colour', () => {
    it('takes the colour from the provider object', () => {
      expect(resolveChip({ label: 'Listo', color: 'green' })).toEqual({
        label: 'Listo',
        class: 'bg-surface-green-2 text-ink-green-8',
      })
      expect(resolveChip({ label: 'Esperando', color: 'Orange' }).class).toBe(
        'bg-surface-amber-1 text-ink-amber-9',
      )
    })

    it('renders a plain string as a neutral chip', () => {
      expect(resolveChip('Recibido')).toEqual({
        label: 'Recibido',
        class: 'bg-surface-gray-2 text-ink-gray-7',
      })
    })

    it('never lets a hex or unknown colour through', () => {
      expect(chipToneClass('#2563eb')).toBe('bg-surface-gray-2 text-ink-gray-7')
      expect(resolveChip({ label: 'X', color: 'rgb(0,0,0)' }).class).toBe(
        'bg-surface-gray-2 text-ink-gray-7',
      )
    })

    it('renders nothing for an empty value', () => {
      expect(resolveChip(null)).toBeNull()
      expect(resolveChip('')).toBeNull()
      expect(resolveChip({ color: 'red' })).toBeNull()
    })

    it('reads generic virtual values as text', () => {
      expect(virtualText({ label: 'iPhone 13' })).toBe('iPhone 13')
      expect(virtualText(['a', { label: 'b' }])).toBe('a, b')
      expect(virtualText(null)).toBe('')
      expect(virtualText(3)).toBe('3')
    })
  })
})

describe('listExport', () => {
  beforeAll(() => useStubs('listExport'))

  const columns = [
    { key: 'name' },
    { key: 'status' },
    { key: '_v_next_step' },
    { key: 'deal_value' },
  ]

  function base(overrides = {}) {
    return buildExportParams({
      doctype: 'CRM Deal',
      columns,
      defaultFilters: { converted: 0 },
      filters: { status: 'Open', next_activity_at: ['<', '@today'] },
      orderBy: 'modified desc',
      pageLength: 20,
      totalCount: 340,
      ...overrides,
    })
  }

  function params(url) {
    return new URL(url, 'https://x.test').searchParams
  }

  describe('export params', () => {
    it('carries the list columns, filters and order', () => {
      const p = base()
      expect(p).toEqual({
        doctype: 'CRM Deal',
        fields: ['name', 'status', '_v_next_step', 'deal_value'],
        filters: {
          converted: 0,
          status: 'Open',
          next_activity_at: ['<', '@today'],
        },
        order_by: 'modified desc',
        page_length: 20,
        file_format: 'Excel',
      })
    })

    it('exports every record when asked, ignoring the selection', () => {
      const p = base({ exportAll: true, selectedItems: ['D-1'] })
      expect(p.page_length).toBe(340)
      expect(p.selected_items).toBeUndefined()
    })

    it('exports only the selection otherwise', () => {
      const p = base({ selectedItems: ['D-1', 'D-2'], fileFormat: 'CSV' })
      expect(p.selected_items).toEqual(['D-1', 'D-2'])
      expect(p.file_format).toBe('CSV')
    })

    it('passes search and view only when set', () => {
      expect(base().or_filters).toBeUndefined()
      const p = base({
        orFilters: { deal_name: ['LIKE', '%ana%'] },
        view: 'VIEW-1',
      })
      expect(p.or_filters).toEqual({ deal_name: ['LIKE', '%ana%'] })
      expect(p.view).toBe('VIEW-1')
    })
  })

  describe('export urls', () => {
    it('calls export_list with JSON-encoded arguments', () => {
      const url = exportListUrl(base({ selectedItems: ['D-1'] }))
      expect(url.startsWith(`/api/method/${EXPORT_METHOD}?`)).toBe(true)
      const q = params(url)
      expect(JSON.parse(q.get('fields'))).toContain('_v_next_step')
      expect(JSON.parse(q.get('filters')).next_activity_at).toEqual([
        '<',
        '@today',
      ])
      expect(q.get('file_format')).toBe('Excel')
      expect(JSON.parse(q.get('selected_items'))).toEqual(['D-1'])
    })

    it('falls back to export_query without virtual columns', () => {
      const q = params(legacyExportUrl(base({ selectedItems: ['D-1'] })))
      expect(JSON.parse(q.get('fields'))).toEqual([
        'name',
        'status',
        'deal_value',
      ])
      expect(q.get('file_format_type')).toBe('Excel')
      expect(q.get('doctype')).toBe('CRM Deal')
      expect(q.get('view')).toBe('Report')
      expect(q.get('page_length')).toBe('20')
      expect(JSON.parse(q.get('selected_items'))).toEqual(['D-1'])
    })

    it('omits the selection from the legacy url when there is none', () => {
      expect(params(legacyExportUrl(base())).has('selected_items')).toBe(false)
    })
  })

  describe('fallback decision', () => {
    it('falls back when the method does not exist', () => {
      expect(shouldFallbackToLegacyExport(404, '')).toBe(true)
      expect(
        shouldFallbackToLegacyExport(
          417,
          '{"exception":"Failed to get method for command crm.api.list_export.export_list"}',
        ),
      ).toBe(true)
      expect(
        shouldFallbackToLegacyExport(
          500,
          "No module named 'crm.api.list_export'",
        ),
      ).toBe(true)
    })

    it('reports a real refusal instead of falling back', () => {
      expect(
        shouldFallbackToLegacyExport(403, '{"exc_type":"PermissionError"}'),
      ).toBe(false)
    })

    it('reads the file name from the response', () => {
      expect(
        filenameFromDisposition('attachment; filename="CRM Deal.xlsx"', 'x'),
      ).toBe('CRM Deal.xlsx')
      expect(
        filenameFromDisposition(
          "attachment; filename*=UTF-8''Tratos%20hoy.csv",
          'x',
        ),
      ).toBe('Tratos hoy.csv')
      expect(filenameFromDisposition(null, 'fallback.xlsx')).toBe(
        'fallback.xlsx',
      )
    })
  })

  describe('download', () => {
    function response(status, body, headers = {}) {
      return {
        ok: status >= 200 && status < 300,
        status,
        text: async () => body,
        blob: async () => ({ size: 3 }),
        headers: { get: (k) => headers[k] ?? null },
      }
    }

    it('saves the export_list file when the site has it', async () => {
      const navigate = vi.fn()
      const saveBlob = vi.fn()
      const fetchImpl = vi.fn(async () =>
        response(200, '', {
          'Content-Disposition': 'attachment; filename="Deals.xlsx"',
        }),
      )
      const how = await downloadListExport(base(), {
        fetchImpl,
        navigate,
        saveBlob,
      })
      expect(how).toBe('export_list')
      expect(fetchImpl.mock.calls[0][0]).toContain(EXPORT_METHOD)
      expect(saveBlob).toHaveBeenCalledWith({ size: 3 }, 'Deals.xlsx')
      expect(navigate).not.toHaveBeenCalled()
    })

    it('falls back to the legacy url on a 404', async () => {
      const navigate = vi.fn()
      const how = await downloadListExport(base(), {
        fetchImpl: async () => response(404, 'Not Found'),
        navigate,
        saveBlob: vi.fn(),
      })
      expect(how).toBe('legacy')
      expect(navigate.mock.calls[0][0]).toContain(
        'frappe.desk.reportview.export_query',
      )
    })

    it('throws on a permission error', async () => {
      await expect(
        downloadListExport(base(), {
          fetchImpl: async () =>
            response(403, '{"exc_type":"PermissionError"}'),
          navigate: vi.fn(),
          saveBlob: vi.fn(),
        }),
      ).rejects.toMatchObject({ status: 403 })
    })
  })
})

describe('listRouteQuery', () => {
  beforeAll(() => useStubs('listRouteQuery'))

  // the query PipelineAnalysis (origin and the embudo lane) pushes
  const PIPELINE_DRILL = {
    report: 'pipeline',
    status: 'Qualification',
    pipeline: 'Ventas',
    created_from: '2026-09-01',
    created_to: '2026-09-28',
  }

  const viewParams = {
    doctype: 'CRM Deal',
    filters: { status: ['not in', ['Won', 'Lost']] },
    order_by: 'modified desc',
    view: { custom_view_name: 'todos', view_type: 'list', group_by_field: '' },
    page_length: 20,
    page_length_count: 20,
  }

  describe('parseDealListQuery', () => {
    it('maps the pipeline report query onto list filters', () => {
      const drill = parseDealListQuery(PIPELINE_DRILL)
      expect(drill.filters).toEqual({
        status: 'Qualification',
        pipeline: 'Ventas',
        creation: ['between', ['2026-09-01', '2026-09-28']],
      })
      expect(drill.source.name).toBe('Pipeline Analysis')
      expect(drill.keys).toEqual([
        'report',
        'status',
        'pipeline',
        'created_from',
        'created_to',
      ])
    })

    it('reads the owner and repeated values as `in` filters', () => {
      const drill = parseDealListQuery({
        report: 'pipeline',
        status: ['Won', 'Lost'],
        owner: 'ana@example.com',
      })
      expect(drill.filters).toEqual({
        status: ['in', ['Won', 'Lost']],
        deal_owner: 'ana@example.com',
      })
      expect(
        parseDealListQuery({ report: 'pipeline', owner: ['a@x.mx', 'b@x.mx'] })
          .filters,
      ).toEqual({ deal_owner: ['in', ['a@x.mx', 'b@x.mx']] })
    })

    it('keeps an open-ended creation window in site dates', () => {
      expect(
        parseDealListQuery({ report: 'pipeline', created_to: '2026-09-30' })
          .filters,
      ).toEqual({ creation: ['<', '2026-10-01'] })
      expect(
        parseDealListQuery({ report: 'pipeline', created_from: '2026-09-01' })
          .filters,
      ).toEqual({ creation: ['>=', '2026-09-01'] })
    })

    it('ignores bad dates and orders a reversed window', () => {
      expect(
        parseDealListQuery({
          report: 'pipeline',
          status: 'Won',
          created_from: '2026-02-30',
          created_to: 'yesterday',
        }).filters,
      ).toEqual({ status: 'Won' })
      expect(
        parseDealListQuery({
          report: 'pipeline',
          created_from: '2026-09-28',
          created_to: '2026-09-01',
        }).filters.creation,
      ).toEqual(['between', ['2026-09-01', '2026-09-28']])
    })

    it('is null without a known report or without any filter', () => {
      expect(parseDealListQuery({})).toBeNull()
      expect(parseDealListQuery({ status: 'Won' })).toBeNull()
      expect(parseDealListQuery({ report: 'other', status: 'Won' })).toBeNull()
      expect(parseDealListQuery({ report: 'pipeline' })).toBeNull()
      expect(parseDealListQuery({ report: 'pipeline', status: '' })).toBeNull()
    })

    it('gives the same query the same key and another query another', () => {
      const a = parseDealListQuery(PIPELINE_DRILL)
      const b = parseDealListQuery({ ...PIPELINE_DRILL, view: 'todos' })
      const c = parseDealListQuery({ ...PIPELINE_DRILL, status: 'Won' })
      expect(a.key).toBe(b.key)
      expect(a.key).not.toBe(c.key)
    })
  })

  describe('creationFilter / nextDay', () => {
    it('rolls over month and year ends', () => {
      expect(nextDay('2026-12-31')).toBe('2027-01-01')
      expect(nextDay('2028-02-28')).toBe('2028-02-29')
      expect(creationFilter('', '')).toBeNull()
    })
  })

  describe('initialListParams', () => {
    const drill = parseDealListQuery(PIPELINE_DRILL)
    const stored = snapshotListState(
      {
        ...viewParams,
        filters: { status: 'Won' },
        or_filters: { deal_name: ['LIKE', '%ana%'] },
        order_by: 'deal_value desc',
      },
      { scrollTop: 400, viewUpdated: true },
    )
    const opts = { restore: restoreListParams }

    it('without a drill, lays the stored state over the view as before', () => {
      const out = initialListParams(viewParams, { ...opts, restored: stored })
      expect(out.params.filters).toEqual({ status: 'Won' })
      expect(out.params.order_by).toBe('deal_value desc')
      expect(out.state).toBe(stored)
      expect(out.viewUpdated).toBe(true)
      expect(initialListParams(viewParams, opts)).toEqual({
        params: viewParams,
        state: null,
        viewUpdated: false,
      })
    })

    it('an explicit drill replaces the filters and ignores the stored state', () => {
      const out = initialListParams(viewParams, {
        ...opts,
        restored: stored,
        incoming: drill,
        returning: false,
      })
      expect(out.params.filters).toEqual(drill.filters)
      expect(out.params.filters).not.toBe(drill.filters)
      expect(out.params.or_filters).toBeUndefined()
      expect(out.params.order_by).toBe('modified desc')
      expect(out.state).toBeNull()
      expect(out.viewUpdated).toBe(true)
    })

    it('state saved under another drill never overrides the incoming one', () => {
      const other = { ...stored, routeKey: 'another drill' }
      const out = initialListParams(viewParams, {
        ...opts,
        restored: other,
        incoming: drill,
        returning: true,
      })
      expect(out.params.filters).toEqual(drill.filters)
      expect(out.state).toBeNull()
    })

    it('coming back to the same drill entry keeps what the worker did since', () => {
      const same = snapshotListState(
        { ...viewParams, filters: { ...drill.filters, deal_owner: 'ana' } },
        { scrollTop: 250, viewUpdated: true, routeKey: drill.key },
      )
      const back = initialListParams(viewParams, {
        ...opts,
        restored: same,
        incoming: drill,
        returning: true,
      })
      expect(back.params.filters).toEqual({
        ...drill.filters,
        deal_owner: 'ana',
      })
      expect(back.state.scrollTop).toBe(250)
      // the same link opened afresh (a new history entry) starts from the drill
      const fresh = initialListParams(viewParams, {
        ...opts,
        restored: same,
        incoming: drill,
        returning: false,
      })
      expect(fresh.params.filters).toEqual(drill.filters)
    })
  })

  describe('withoutRouteQuery / isBackToSource', () => {
    it('drops only the drill keys', () => {
      expect(withoutRouteQuery({ ...PIPELINE_DRILL, view: 'todos' })).toEqual({
        view: 'todos',
      })
    })

    it('matches the previous entry by path, ignoring its query', () => {
      expect(
        isBackToSource(
          '/pipeline-analysis?period=month&pipeline=Ventas',
          '/pipeline-analysis',
        ),
      ).toBe(true)
      expect(isBackToSource('/deals/view/list', '/pipeline-analysis')).toBe(
        false,
      )
      expect(isBackToSource(null, '/pipeline-analysis')).toBe(false)
    })
  })
})

describe('listScroll', () => {
  beforeAll(() => useStubs('listScroll'))

  // A scroller the way the browser treats it: scrollTop is clamped to
  // scrollHeight - clientHeight, and rows sit at fixed offsets in the content.
  function fakeScroller({
    height = 400,
    content = 400,
    top = 0,
    rows = [],
  } = {}) {
    const listeners = {}
    const el = {
      clientHeight: height,
      scrollHeight: content,
      _top: top,
      boxTop: 100,
      rows: rows.map(([key, offset, rowHeight = 56]) => ({
        key,
        offset,
        rowHeight,
      })),
      get scrollTop() {
        return this._top
      },
      set scrollTop(value) {
        const max = Math.max(0, this.scrollHeight - this.clientHeight)
        this._top = Math.min(Math.max(0, value), max)
      },
      // what the browser does to scrollTop when the box resizes
      reclamp() {
        this.scrollTop = this._top
      },
      getBoundingClientRect() {
        return { top: this.boxTop, bottom: this.boxTop + this.clientHeight }
      },
      querySelectorAll() {
        return this.rows.map((row) => ({
          getAttribute: (name) => (name === 'data-scroll-key' ? row.key : null),
          getBoundingClientRect: () => ({
            top: el.boxTop + row.offset - el._top,
            bottom: el.boxTop + row.offset + row.rowHeight - el._top,
          }),
        }))
      },
      addEventListener(type, fn) {
        ;(listeners[type] ||= []).push(fn)
      },
      removeEventListener(type, fn) {
        listeners[type] = (listeners[type] || []).filter((f) => f !== fn)
      },
      fire(type) {
        for (const fn of [...(listeners[type] || [])]) fn()
      },
      listeners,
    }
    return el
  }

  // Animation frames driven by the test; `now` advances 16 ms per frame.
  function frames() {
    let queue = []
    let clock = 0
    return {
      raf: (fn) => (queue.push(fn), queue.length),
      caf: () => (queue = []),
      now: () => clock,
      step(times = 1) {
        for (let i = 0; i < times; i++) {
          clock += 16
          const run = queue
          queue = []
          run.forEach((fn) => fn())
        }
      },
      pending: () => queue.length,
    }
  }

  describe('list scroll memory', () => {
    it('remembers the first visible row and how far it is scrolled past', () => {
      const el = fakeScroller({
        content: 1000,
        top: 120,
        rows: [
          ['ToDoa', 0],
          ['ToDob', 56],
          ['ToDoc', 112],
          ['ToDod', 168],
        ],
      })
      expect(captureScroll(el)).toEqual({ top: 120, key: 'ToDoc', offset: -8 })
    })

    it('puts the remembered row back at the same place, else the raw position', () => {
      const el = fakeScroller({
        content: 1000,
        rows: [
          ['ToDoa', 0],
          ['ToDob', 56],
          // a row above it was completed elsewhere: ToDoc moved up 56 px
          ['ToDoc', 56 + 56],
        ],
      })
      expect(scrollTarget(el, { top: 176, key: 'ToDoc', offset: -8 })).toBe(120)
      expect(scrollTarget(el, { top: 176, key: 'gone', offset: 0 })).toBe(176)
      expect(scrollTarget(el, null)).toBe(0)
    })

    it('reads the old plain-number entries and survives blocked storage', () => {
      const store = new Map([['k', '98']])
      const storage = {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, v),
      }
      expect(readScroll(storage, 'k')).toEqual({
        top: 98,
        key: null,
        offset: 0,
      })
      writeScroll(storage, 'k', { top: 120, key: 'ToDoc', offset: -8 })
      expect(readScroll(storage, 'k')).toEqual({
        top: 120,
        key: 'ToDoc',
        offset: -8,
      })
      expect(readScroll(storage, 'missing')).toBe(null)
      const blocked = {
        getItem: () => {
          throw new Error('denied')
        },
        setItem: () => {
          throw new Error('denied')
        },
      }
      expect(readScroll(blocked, 'k')).toBe(null)
      expect(() => writeScroll(blocked, 'k', { top: 1 })).not.toThrow()
    })
  })

  describe('settleScroll', () => {
    it('waits for the rows to render instead of landing short (P1)', () => {
      // Back from a record: the list was at 120/120. Right after the data
      // arrives the rows are not laid out yet, so a one-shot restore clamps.
      const el = fakeScroller({ height: 447, content: 447 })
      const f = frames()
      settleScroll(el, () => 120, f)
      expect(el.scrollTop).toBe(0) // clamped: nothing to scroll yet
      el.scrollHeight = 545 // sections rendered, 22 px short of the end
      f.step()
      expect(el.scrollTop).toBe(98)
      el.scrollHeight = 567 // last section grows
      f.step()
      expect(el.scrollTop).toBe(120)
      f.step(30)
      expect(el.scrollTop).toBe(120)
      expect(f.pending()).toBe(0) // settled and stopped
    })

    it('keeps the position while the phone header slides away', () => {
      const el = fakeScroller({ height: 399, content: 567 })
      const f = frames()
      settleScroll(el, () => 120, f)
      expect(el.scrollTop).toBe(120)
      // the header hides over a few frames: the list grows by 48 px
      for (const height of [415, 431, 447]) {
        el.clientHeight = height
        el.reclamp()
        f.step()
      }
      f.step(30)
      expect(el.scrollTop).toBe(120)
      expect(f.pending()).toBe(0)
    })

    it('stops as soon as the worker scrolls or taps', () => {
      const el = fakeScroller({ height: 447, content: 447 })
      const f = frames()
      const done = vi.fn()
      settleScroll(el, () => 300, { ...f, onDone: done })
      el.fire('touchstart')
      el.scrollHeight = 1200
      f.step(5)
      expect(el.scrollTop).toBe(0)
      expect(done).toHaveBeenCalledOnce()
      expect(Object.values(el.listeners).flat()).toHaveLength(0)
    })

    it('gives up on a position the list can no longer reach', () => {
      const el = fakeScroller({ height: 447, content: 500 })
      const f = frames()
      const done = vi.fn()
      settleScroll(el, () => 400, { ...f, onDone: done })
      f.step(200)
      expect(el.scrollTop).toBe(53)
      expect(done).toHaveBeenCalledOnce()
      expect(f.pending()).toBe(0)
    })

    it('can be cancelled by the caller', () => {
      const el = fakeScroller({ height: 447, content: 447 })
      const f = frames()
      const stop = settleScroll(el, () => 120, f)
      stop()
      el.scrollHeight = 1000
      f.step(3)
      expect(el.scrollTop).toBe(0)
    })
  })
})

// One list-and-record shape: with no record open, the split's right pane sums
// up the list (by status, and the way into its first document); a module can
// drop its side column for chips and Vistas.
describe('listShape', () => {
  beforeAll(() => useStubs('listShape'))

  let app

  let root

  async function mount(component, props) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:p(.*)*', component: { render: () => null } }],
    })
    app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(root)
    await router.isReady()
    await nextTick()
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  const summary = (over = {}) => ({
    title: 'Pedidos',
    icon: 'lucide-clipboard-check',
    chips: [
      { value: 'por-entregar', label: 'Por entregar', count: 24 },
      { value: 'borrador', label: 'Borradores', count: 0 },
      { value: '', label: 'Todos', count: 47 },
    ],
    chip: 'por-entregar',
    setChip: vi.fn(),
    shown: 24,
    more: false,
    first: '/documentos/pedidos/SO-1',
    firstTitle: 'Ana López',
    loading: false,
    ...over,
  })

  const text = () => root.textContent.replace(/\s+/g, ' ')

  describe('the list summary', () => {
    it('counts the list by status and marks the status on screen', async () => {
      await mount(ListSummary, { summary: summary() })
      expect(text()).toContain('Pedidos')
      expect(text()).toContain('24 documentos en esta vista')
      const tiles = [...root.querySelectorAll('[data-summary-chip]')]
      const words = (t) => [...t.children].map((c) => c.textContent.trim())
      expect(tiles.map((t) => words(t).join(' '))).toEqual([
        'Por entregar 24',
        'Borradores 0',
        'Todos 47',
      ])
      expect(tiles.map((t) => t.getAttribute('aria-pressed'))).toEqual([
        'true',
        'false',
        'false',
      ])
    })

    it('narrows the list from a status tile and opens the first document', async () => {
      const s = summary()
      await mount(ListSummary, { summary: s })
      root.querySelector('[data-summary-chip="todos"]').click()
      expect(s.setChip).toHaveBeenCalledWith('')
      const first = root.querySelector(
        '[data-testid="documentos-summary-first"]',
      )
      expect(first.getAttribute('href')).toBe('/documentos/pedidos/SO-1')
      expect(text()).toContain('Ana López')
    })

    it('says how to get rows back when the filters leave none', async () => {
      await mount(ListSummary, {
        summary: summary({ shown: 0, first: null, firstTitle: '' }),
      })
      expect(text()).toContain('Sin documentos en esta vista')
      expect(text()).toContain('Cambia el estado o quita los filtros')
      expect(
        root.querySelector('[data-testid="documentos-summary-first"]'),
      ).toBe(null)
    })

    it('reads «más de» when the list has another page', async () => {
      await mount(ListSummary, { summary: summary({ shown: 30, more: true }) })
      expect(text()).toContain('Más de 30 documentos en esta vista')
    })
  })

  describe('a module without its side column', () => {
    it('drops the column and keeps the page', async () => {
      await mount(ModuleLayout, {
        title: 'Contactos',
        entries: [{ value: 'all', label: 'Todos' }],
        aside: false,
      })
      expect(root.querySelector('aside')).toBe(null)
      app.unmount()
      root.remove()
      await mount(ModuleLayout, {
        title: 'Contactos',
        entries: [{ value: 'all', label: 'Todos' }],
      })
      expect(root.querySelector('aside')).not.toBe(null)
    })

    it('a count is a figure at the row’s end, never part of the name', async () => {
      await mount(ModuleLayout, {
        title: 'Productos',
        entries: [
          { value: 'all', label: 'Todos' },
          { value: 'price', label: 'Sin precio', count: '500+' },
          { value: 'none', label: 'Por revisar', count: '0' },
        ],
      })
      expect(
        [...root.querySelectorAll('aside button')].map((row) => [
          row.querySelector('.line-clamp-2').textContent,
          row.querySelector('[data-entry-count]')?.textContent,
        ]),
      ).toEqual([
        ['Todos', undefined],
        ['Sin precio', '500+'],
        ['Por revisar', '0'],
      ])
    })

    it('the saved lists stand under a rule, named only for a screen reader', async () => {
      await mount(ModuleLayout, {
        title: 'Productos',
        entries: [{ value: 'all', label: 'Todos' }],
        savedEntries: [{ value: 'bin', label: 'Sin cajón', count: '4' }],
        savedLabel: 'Inventario',
        activeKey: 'bin',
      })
      const lists = [...root.querySelectorAll('aside nav')]
      expect(lists.map((list) => list.getAttribute('aria-label'))).toEqual([
        'Productos',
        'Inventario',
      ])
      expect(root.querySelector('aside').textContent).not.toContain(
        'Inventario',
      )
      expect(
        lists[1].querySelector('[aria-current="page"]').textContent,
      ).toContain('Sin cajón')
    })
  })

  describe('the list summary by facets', () => {
    const facets = () => [
      {
        fieldname: 'log_type',
        label: 'Tipo de registro',
        selected: '',
        more: false,
        values: [
          { value: 'IN', label: 'Entrada', count: 812, share: 1 },
          { value: 'OUT', label: 'Salida', count: 406, share: 0.5 },
        ],
      },
      {
        fieldname: 'employee',
        label: 'Empleado',
        selected: 'HR-EMP-00003',
        more: true,
        values: [
          {
            value: 'HR-EMP-00003',
            label: 'Jennifer Corona',
            count: 812,
            share: 1,
          },
        ],
      },
    ]

    it('shows each facet with its counts, the exact size, and narrows on a tap', async () => {
      const setFilter = vi.fn()
      await mount(ListSummary, {
        summary: summary({
          chips: [],
          total: 1615,
          shown: 30,
          more: true,
          facets: facets(),
          setFilter,
        }),
      })
      expect(text()).toContain('1,615 documentos en esta vista')
      const groups = [...root.querySelectorAll('[data-facet]')]
      expect(groups.map((g) => g.getAttribute('data-facet'))).toEqual([
        'log_type',
        'employee',
      ])
      const cells = [...root.querySelectorAll('[data-facet-value]')].map((b) =>
        [...b.querySelectorAll('span')]
          .filter((s) => !s.children.length)
          .map((s) => s.textContent.trim())
          .filter(Boolean)
          .join(' '),
      )
      expect(cells).toEqual([
        'Entrada 812',
        'Salida 406',
        'Jennifer Corona 812',
      ])
      expect(text()).toContain('Los más frecuentes')
      const salida = root.querySelector('[data-facet-value="OUT"]')
      expect(salida.getAttribute('aria-pressed')).toBe('false')
      salida.click()
      expect(setFilter).toHaveBeenCalledWith('log_type', 'OUT')
      const picked = root.querySelector('[data-facet-value="HR-EMP-00003"]')
      expect(picked.getAttribute('aria-pressed')).toBe('true')
      picked.click()
      expect(setFilter).toHaveBeenCalledWith('employee', '')
    })

    it('shows no facets block and the loaded count without them', async () => {
      await mount(ListSummary, { summary: summary({ facets: [] }) })
      expect(root.querySelector('[data-testid="documentos-facets"]')).toBeNull()
      expect(text()).toContain('24 documentos en esta vista')
    })
  })
})

describe('listViewState', () => {
  beforeAll(() => useStubs('listViewState'))

  function memoryStorage() {
    const data = new Map()
    return {
      getItem: (k) => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => data.set(k, String(v)),
      removeItem: (k) => data.delete(k),
    }
  }

  const params = {
    doctype: 'CRM Deal',
    filters: { status: 'Open', next_activity_at: ['<', '@today'] },
    or_filters: { deal_name: ['LIKE', '%ana%'] },
    order_by: 'next_activity_at asc',
    view: {
      custom_view_name: 'V1',
      view_type: 'list',
      group_by_field: 'owner',
    },
    page_length: 60,
    page_length_count: 20,
  }

  describe('list state key', () => {
    it('separates users, doctypes, views and view types', () => {
      const a = listStateKey('ana@x', 'CRM Deal', 'V1', 'list')
      expect(a).not.toBe(listStateKey('bea@x', 'CRM Deal', 'V1', 'list'))
      expect(a).not.toBe(listStateKey('ana@x', 'CRM Lead', 'V1', 'list'))
      expect(a).not.toBe(listStateKey('ana@x', 'CRM Deal', '', 'list'))
      expect(a).not.toBe(listStateKey('ana@x', 'CRM Deal', 'V1', 'group_by'))
    })
  })

  describe('save and restore', () => {
    it('round-trips filters, search, sort, pages and scroll', () => {
      const storage = memoryStorage()
      const key = listStateKey('ana@x', 'CRM Deal', 'V1', 'list')
      const snap = snapshotListState(params, {
        scrollTop: 812.4,
        viewUpdated: true,
        now: 1000,
      })
      expect(writeListState(storage, key, snap)).toBe(true)
      const state = readListState(storage, key, { now: 2000 })
      expect(state).toMatchObject({
        scrollTop: 812,
        viewUpdated: true,
        page_length: 60,
        page_length_count: 20,
      })

      const fresh = {
        ...params,
        filters: {},
        or_filters: undefined,
        order_by: 'modified desc',
        page_length: undefined,
        page_length_count: undefined,
        view: { ...params.view, group_by_field: 'deal_owner' },
      }
      const restored = restoreListParams(fresh, state)
      expect(restored.filters).toEqual(params.filters)
      expect(restored.or_filters).toEqual(params.or_filters)
      expect(restored.order_by).toBe('next_activity_at asc')
      expect(restored.page_length).toBe(60)
      expect(restored.page_length_count).toBe(20)
      expect(restored.view.group_by_field).toBe('owner')
      // the stored snapshot is a copy, never the live params object
      restored.filters.status = 'Won'
      expect(params.filters.status).toBe('Open')
    })

    it('ignores stale, missing and unreadable state', () => {
      const storage = memoryStorage()
      const key = 'k'
      expect(readListState(storage, key)).toBeNull()
      storage.setItem(key, '{not json')
      expect(readListState(storage, key)).toBeNull()
      writeListState(storage, key, snapshotListState(params, { now: 0 }))
      expect(
        readListState(storage, key, { now: LIST_STATE_MAX_AGE_MS + 1 }),
      ).toBeNull()
      clearListState(storage, key)
      expect(storage.getItem(key)).toBeNull()
    })

    it('survives a storage that throws', () => {
      const broken = {
        getItem() {
          throw new Error('blocked')
        },
        setItem() {
          throw new Error('full')
        },
        removeItem() {
          throw new Error('blocked')
        },
      }
      expect(writeListState(broken, 'k', {})).toBe(false)
      expect(readListState(broken, 'k')).toBeNull()
      expect(() => clearListState(broken, 'k')).not.toThrow()
    })

    it('leaves params alone without state', () => {
      expect(restoreListParams(params, null)).toBe(params)
    })
  })
})

describe('listWarmup', () => {
  beforeAll(() => useStubs('listWarmup'))

  const page = (name) => ({ rows: [{ name }], has_more: false })

  beforeEach(() => {
    // currentScope() reads the page boot's scope and the user cookie.
    window.site_name = 'muelle.test'
    window.shell_scope = 'abc123'
    document.cookie = 'user_id=ana%40example.test'
    localStorage.clear()
    Object.values(api).forEach((fn) => fn.mockReset())
  })

  afterEach(() => {
    delete navigator.connection
  })

  describe('the main lists are warmed once in idle time', () => {
    it('reads each default list and saves it under the key the page reads', async () => {
      api.pendientes.mockResolvedValue(page('TODO-1'))
      api.comprasBoot.mockResolvedValue({ enabled: true })
      api.compras.mockResolvedValue(page('PUR-ORD-1'))
      const warmed = await warmLists(['hoy', 'pendientes', 'compras'])
      expect(warmed).toEqual(['pendientes', 'compras'])
      // Pendientes: segment, source, priority, from, to (pages/Pendientes.vue).
      expect(
        readCachedList(listKey('pendientes', ['mine', 'all', '', '', ''])),
      ).toEqual(page('TODO-1'))
      expect(api.pendientes).toHaveBeenCalledWith(
        'queue',
        expect.objectContaining({ segment: 'mine', start: 0, page_length: 30 }),
      )
      // Compras: usePowerList's filters, [segment, q].
      expect(readCachedList(listKey('compras', ['por-comprar', '']))).toEqual(
        page('PUR-ORD-1'),
      )
    })

    it('skips the list on screen, a fresh copy and a module the worker cannot use', async () => {
      writeCachedList(
        listKey('pendientes', ['mine', 'all', '', '', '']),
        page('x'),
      )
      api.comprasBoot.mockResolvedValue({ enabled: false })
      expect(await warmLists(['pendientes', 'compras'])).toEqual([])
      expect(api.pendientes).not.toHaveBeenCalled()
      expect(api.compras).not.toHaveBeenCalled()

      localStorage.clear()
      api.pendientes.mockResolvedValue(page('TODO-1'))
      expect(await warmLists(['pendientes'], { except: 'pendientes' })).toEqual(
        [],
      )
      expect(api.pendientes).not.toHaveBeenCalled()
    })

    it('data saver or a 2g line warms nothing', async () => {
      navigator.connection = { saveData: true }
      expect(await warmLists(['pendientes'])).toEqual([])
      navigator.connection = { effectiveType: '2g' }
      expect(await warmLists(['pendientes'])).toEqual([])
      expect(api.pendientes).not.toHaveBeenCalled()
    })

    it('a failure is ignored; the next module still warms', async () => {
      const warmers = {
        a: async () => ({
          list: 'a:[]',
          read: () => Promise.reject(new Error('x')),
        }),
        b: async () => ({
          list: 'b:[]',
          read: () => Promise.resolve(page('B')),
        }),
      }
      expect(await warmLists(['a', 'b'], { warmers })).toEqual(['b'])
      expect(readCachedList('b:[]')).toEqual(page('B'))
    })

    it('a user switch while reading saves nothing', async () => {
      const warmers = {
        a: async () => ({
          list: 'a:[]',
          read: async () => {
            document.cookie = 'user_id=beto%40example.test'
            return page('A')
          },
        }),
      }
      expect(await warmLists(['a'], { warmers })).toEqual([])
      document.cookie = 'user_id=ana%40example.test'
      expect(readCachedList('a:[]')).toBeNull()
    })

    it('every warmer names a shell module', () => {
      expect(Object.keys(WARMERS).sort()).toEqual([
        'agenda',
        'compras',
        'pendientes',
        'productos',
      ])
    })

    // The Agenda's first visit re-read its capabilities and the pendientes
    // flag, then its range, before anything showed.
    describe('Agenda', () => {
      const TZ = 'America/Mexico_City'
      const caps = {
        enabled: true,
        batch_query: true,
        sources: [
          { key: 'Event', enabled: true, timeZone: TZ },
          { key: 'Turno', enabled: true, timeZone: TZ },
        ],
      }
      const plan = {
        view: 'list',
        weekStart: 1,
        listDays: 14,
        timeZone: TZ,
        sources: ['Event', 'Turno'],
        tasks: true,
      }
      const answer = (method) => {
        if (method === 'crm.api.agenda.get_capabilities') return caps
        if (method === 'doco.pendientes.api.bootstrap') return { enabled: true }
        if (method === 'doco.agenda.api.query_many')
          return {
            results: {
              Event: {
                timeZone: TZ,
                events: [{ id: 'EV-1', source: 'Event' }],
              },
              Turno: { timeZone: TZ, events: [] },
            },
          }
        if (method === 'doco.pendientes.api.queue') return { rows: [] }
        return {}
      }
      const methods = () => api.call.mock.calls.map(([method]) => method)

      beforeEach(() => {
        resetAgendaMemoryForTests()
        api.call.mockImplementation(async (method) => answer(method))
      })
      afterEach(() => vi.useRealTimers())

      it('before any visit keeps the capabilities and the pendientes flag', async () => {
        expect(await warmLists(['agenda'])).toEqual(['agenda'])
        expect(methods().sort()).toEqual([
          'crm.api.agenda.get_capabilities',
          'doco.pendientes.api.bootstrap',
        ])
        expect(readAgendaCopy()).toEqual({ caps, tasks: true })
      })

      it("reads today's range of the plan the last visit kept, the way the page keys it", async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        writeAgendaCopy({ caps, tasks: true, plan })
        vi.setSystemTime(Date.now() + WARM_FRESH_MS + 1000)
        expect(await warmLists(['agenda'])).toEqual(['agenda'])
        const range = planRange(plan)
        expect(api.call).toHaveBeenCalledWith('doco.agenda.api.query_many', {
          sources: ['Event', 'Turno'],
          start: range.start,
          end: range.end,
        })
        const copy = readAgendaCopy()
        expect(copy.key).toBe(rangeKey(range, plan.sources, true))
        expect(copy.events.map((event) => event.id)).toEqual(['EV-1'])
        expect(copy.plan).toEqual(plan)
      })

      it('a fresh copy is not read again, but the capabilities are, once per page load', async () => {
        writeAgendaCopy({ caps, tasks: true, plan })
        expect(await warmLists(['agenda'])).toEqual([])
        expect(methods().sort()).toEqual([
          'crm.api.agenda.get_capabilities',
          'doco.pendientes.api.bootstrap',
        ])
        await warmLists(['agenda'])
        expect(methods()).toHaveLength(2)
      })

      it('a calendar that fails keeps no range, so the page never paints a gap', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        writeAgendaCopy({ caps, tasks: true, plan })
        vi.setSystemTime(Date.now() + WARM_FRESH_MS + 1000)
        api.call.mockImplementation(async (method) =>
          method === 'doco.agenda.api.query_many'
            ? { constraints: [{ code: 'x', message: 'no', severity: 'block' }] }
            : answer(method),
        )
        await warmLists(['agenda'])
        expect(readAgendaCopy().key).toBeUndefined()
        expect(readAgendaCopy().events).toBeUndefined()
      })
    })
  })
})

/* eslint-disable vue/one-component-per-file -- Small render stubs isolate the real Kanban component. */
describe('kanbanPager', () => {
  beforeAll(() => useStubs('kanbanPager'))

  let app, root, model

  let viewportWidth

  const column = (name, all_count = 10, data = []) => ({
    column: { name, all_count, color: 'blue' },
    data,
    fields: [],
  })

  const board = () =>
    root.querySelector('[data-kanban-column]')?.parentElement.parentElement

  const pager = () => root.querySelector('[role="group"], [role="tablist"]')

  const chips = () => Array.from(pager()?.querySelectorAll('button') || [])

  const currentChip = () =>
    pager()?.querySelector('[aria-current="true"], [aria-selected="true"]')

  const rect = (left, width) => ({
    left,
    right: left + width,
    width,
    top: 0,
    bottom: 44,
    height: 44,
  })

  beforeEach(() => {
    viewportWidth = 390
    // happy-dom has no layout. Model the two independently scrolling containers;
    // selectors and rendered reactive state still come from the real component.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function () {
        if (this === board() || this === pager()) return rect(0, viewportWidth)
        if (this.hasAttribute('data-kanban-column')) {
          const elements = Array.from(
            board().querySelectorAll('[data-kanban-column]'),
          )
          return rect(
            8 + elements.indexOf(this) * 335 - board().scrollLeft,
            335,
          )
        }
        if (this.parentElement === pager()) {
          return rect(chips().indexOf(this) * 126 - pager().scrollLeft, 120)
        }
        return rect(0, 0)
      },
    )
    vi.spyOn(Element.prototype, 'scrollTo').mockImplementation(function ({
      left,
    }) {
      this.scrollLeft = left
    })
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    vi.restoreAllMocks()
  })

  async function mount(columns) {
    model = ref({ data: { view_type: 'kanban', data: columns } })
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({
      render: () => h(KanbanView, { modelValue: model.value }),
    })
    // eslint-disable-next-line vue/no-reserved-component-names -- frappe-ui registers this name globally.
    app.component('Button', { render: () => h('button') })
    app.config.globalProperties.__ = (text) => text
    app.mount(root)
    await nextTick()
  }

  async function select(index) {
    chips()[index].click()
    await nextTick()
  }

  describe('phone Kanban pager', () => {
    it('uses a labelled button group and exposes only the current column', async () => {
      await mount([column('New'), column('Working')])
      expect(pager()?.getAttribute('aria-label')).toBe('Columns')
      expect(pager()?.getAttribute('role')).toBe('group')
      expect(root.querySelector('[role="tablist"], [role="tab"]')).toBeNull()
      expect(currentChip()?.textContent).toContain('New')
      expect(chips()[1].hasAttribute('aria-current')).toBe(false)
      await select(1)
      expect(currentChip()?.textContent).toContain('Working')
      expect(board().scrollLeft).toBe(343)
    })

    it('uses server totals including zero and falls back only for nullish totals', async () => {
      await mount([
        column('Total', 120, [{ name: 'one' }]),
        column('Zero', 0, [{ name: 'one' }]),
        column('Null', null, [{ name: 'one' }, { name: 'two' }]),
        { ...column('Missing'), column: { name: 'Missing', color: 'blue' } },
      ])
      expect(
        chips().map((chip) => chip.querySelector('.tabular-nums').textContent),
      ).toEqual(['120', '0', '2', '0'])
    })

    it('keeps the active chip visible when the board scrolls across 24 columns', async () => {
      await mount(
        Array.from({ length: 24 }, (_, i) => column(`Stage ${i + 1}`)),
      )
      board().scrollLeft = 8 + 21 * 335
      board().dispatchEvent(new Event('scroll'))
      await nextTick()
      expect(currentChip()?.textContent).toContain('Stage 22')
      expect(pager().scrollLeft).toBeGreaterThan(0)
      expect(currentChip().getBoundingClientRect().left).toBeGreaterThanOrEqual(
        0,
      )
      expect(currentChip().getBoundingClientRect().right).toBeLessThanOrEqual(
        390,
      )
      viewportWidth = 320
      window.dispatchEvent(new Event('resize'))
      expect(currentChip().getBoundingClientRect().right).toBeLessThanOrEqual(
        320,
      )
      board().scrollLeft = 8
      board().dispatchEvent(new Event('scroll'))
      await nextTick()
      expect(currentChip()?.textContent).toContain('Stage 1')
      expect(pager().scrollLeft).toBe(0)
    })

    it('preserves the selected column through reorder, insertion and deletion before it', async () => {
      await mount([column('New'), column('Working'), column('Done')])
      await select(1)
      model.value.data.data.push(model.value.data.data.shift())
      await nextTick()
      expect(currentChip()?.textContent).toContain('Working')
      expect(board().scrollLeft).toBe(8)
      model.value.data.data.unshift(column('Added'))
      await nextTick()
      expect(currentChip()?.textContent).toContain('Working')
      expect(board().scrollLeft).toBe(343)
      model.value.data.data[0].column.delete = true
      await nextTick()
      expect(currentChip()?.textContent).toContain('Working')
      expect(board().scrollLeft).toBe(8)
    })

    it('clamps a deleted selection, handles an empty board, and selects the first new column', async () => {
      await mount([column('New'), column('Working'), column('Done')])
      await select(1)
      model.value.data.data[1].column.delete = true
      await nextTick()
      expect(currentChip()?.textContent).toContain('Done')
      model.value.data.data[2].column.delete = true
      await nextTick()
      expect(currentChip()?.textContent).toContain('New')
      model.value.data.data = []
      await nextTick()
      expect(pager()).toBeNull()
      model.value.data.data = [column('Fresh')]
      await nextTick()
      expect(currentChip()?.textContent).toContain('Fresh')
    })
  })
})

// Shared saved views for the deals list: which rows the picker claims, what it
// sends to the upstream view API, and who may publish one.
describe('savedViewPicker', () => {
  beforeAll(() => useStubs('savedViewPicker'))

  const SETTINGS = 'crm.fcrm.doctype.crm_view_settings.crm_view_settings'

  const CONTEXT = {
    status: ['Aprobado'],
    source: [],
    owner: [],
    followUp: 'overdue',
    search: '',
    view: 'list',
    groupBy: 'status',
    sort: { field: 'next_activity_at', dir: 'asc' },
    columns: ['customer', 'next_activity'],
  }

  const row = (name, label, extra = {}) => ({
    ...viewPayload(CONTEXT, { label }),
    name,
    ...extra,
  })

  const CLASSIC = {
    name: 4,
    label: 'Clásica',
    route_name: 'Deals',
    filters: '{}',
    kanban_fields: '[]',
  }

  const mounted = []

  const events = {
    apply: [],
    selected: [],
    defaults: [],
    legacy: [],
    deleteLegacy: [],
  }

  function mount(props = {}) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp(
      defineComponent({
        setup: () => () =>
          h(SavedViewPicker, {
            context: CONTEXT,
            selected: '',
            legacyViews: [],
            ...props,
            onApply: (context) => events.apply.push(context),
            'onUpdate:selected': (name) => events.selected.push(name),
            'onDefault-view': (payload) => events.defaults.push(payload),
            'onApply-legacy': (view) => events.legacy.push(view),
            'onDelete-legacy': (label) => events.deleteLegacy.push(label),
          }),
      }),
    )
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    mounted.push({ app, el })
    return el
  }

  const buttons = (root) => [...root.querySelectorAll('button')]

  const byText = (root, text) =>
    buttons(root).find((b) => b.textContent.trim().startsWith(text))

  const byLabel = (root, label) =>
    buttons(root).find((b) => b.getAttribute('aria-label') === label)

  async function open(props) {
    const el = mount(props)
    await nextTick()
    byText(el, 'Vistas').click()
    await nextTick()
    return el
  }

  async function flush() {
    for (let i = 0; i < 6; i += 1) await Promise.resolve()
    await nextTick()
  }

  beforeEach(() => {
    api2.calls = []
    api2.fail = null
    api2.rows = [
      row(11, 'Vencidos de Ana'),
      row(12, 'Del equipo', { public: 1 }),
      CLASSIC,
    ]
    session.manager = false
    dialogs.input = []
    dialogs.confirm = []
    Object.keys(events).forEach((k) => (events[k].length = 0))
  })

  afterEach(() => {
    mounted.splice(0).forEach(({ app, el }) => {
      app.unmount()
      el.remove()
    })
  })

  describe('listing views', () => {
    it('shows this list’s views and leaves the classic list’s own where they were made', async () => {
      const el = await open()
      expect(byText(el, 'Vencidos de Ana')).toBeTruthy()
      expect(byText(el, 'Del equipo')).toBeTruthy()
      expect(byText(el, 'Clásica')).toBeFalsy()
    })

    it('marks a published view as the team’s', async () => {
      const el = await open()
      expect(byText(el, 'Del equipo').textContent).toContain('Pública')
    })

    it('applies a view: the selection and the whole stored context', async () => {
      const el = await open()
      byText(el, 'Vencidos de Ana').click()
      await nextTick()
      expect(events.selected).toEqual(['11'])
      expect(events.apply[0]).toEqual(CONTEXT)
    })

    it('announces the worker’s default view once, on load', async () => {
      api2.rows = [row(11, 'Vencidos de Ana', { is_default: 1 })]
      const el = await open()
      expect(events.defaults).toEqual([{ name: '11', context: CONTEXT }])
      byLabel(el, 'Fijar').click()
      await flush()
      expect(events.defaults).toHaveLength(1)
    })

    it('offers the browser-only views this list used to save', async () => {
      const el = await open({
        legacyViews: [{ label: 'Vieja', status: ['Aprobado'] }],
      })
      byText(el, 'Vieja').click()
      await nextTick()
      expect(events.legacy).toEqual([{ label: 'Vieja', status: ['Aprobado'] }])
      expect(events.selected).toEqual([''])
    })
  })

  describe('writing views through the upstream API', () => {
    it('creates a view from the current context under the name the worker types', async () => {
      const el = await open()
      byText(el, '＋').click()
      await nextTick()
      await dialogs.input.at(-1).onConfirm('Mis vencidos')
      await flush()
      const [method, args] = api2.calls[0]
      expect(method).toBe(`${SETTINGS}.create`)
      expect(args.view).toEqual(viewPayload(CONTEXT, { label: 'Mis vencidos' }))
      expect(events.selected).toEqual(['99'])
    })

    it('updates the selected view in place, keeping its name and label', async () => {
      const el = await open({ selected: '11' })
      byText(el, 'Actualizar').click()
      await flush()
      const [method, args] = api2.calls[0]
      expect(method).toBe(`${SETTINGS}.update`)
      expect([args.view.name, args.view.label]).toEqual([11, 'Vencidos de Ana'])
    })

    it('pins and unpins through the shared endpoint', async () => {
      api2.rows = [row(11, 'Vencidos de Ana'), row(12, 'Fijada', { pinned: 1 })]
      const el = await open()
      byLabel(el, 'Fijar').click()
      await flush()
      expect(api2.calls[0]).toEqual([`${SETTINGS}.pin`, { name: 11, value: 1 }])
      byLabel(el, 'Quitar de fijadas').click()
      await flush()
      expect(api2.calls[1]).toEqual([`${SETTINGS}.pin`, { name: 12, value: 0 }])
    })

    it('sets a default, which the server clears from the worker’s other views', async () => {
      const el = await open()
      byLabel(el, 'Usar como predeterminada').click()
      await flush()
      expect(api2.calls[0]).toEqual([
        `${SETTINGS}.set_as_default`,
        { name: 11 },
      ])
    })

    it('offers a team view’s pin, default and delete to a manager only', async () => {
      const labelled = (root, label) =>
        buttons(root).filter((b) => b.getAttribute('aria-label') === label)
      const ACTIONS = ['Fijar', 'Usar como predeterminada', 'Eliminar vista']
      let el = await open()
      expect(ACTIONS.map((label) => labelled(el, label).length)).toEqual([
        1, 1, 1,
      ])
      session.manager = true
      el = await open()
      expect(ACTIONS.map((label) => labelled(el, label).length)).toEqual([
        2, 2, 2,
      ])
      labelled(el, 'Usar como predeterminada')[1].click()
      await flush()
      expect(api2.calls[0]).toEqual([
        `${SETTINGS}.set_as_default`,
        { name: 12 },
      ])
    })

    it('offers publishing to a manager only', async () => {
      let el = await open()
      expect(byLabel(el, 'Publicar para el equipo')).toBeFalsy()
      session.manager = true
      el = await open()
      byLabel(el, 'Publicar para el equipo').click()
      await flush()
      expect(api2.calls[0]).toEqual([
        `${SETTINGS}.public`,
        { name: 11, value: 1 },
      ])
    })

    it('confirms a delete before asking the server', async () => {
      const el = await open({ selected: '11' })
      byLabel(el, 'Eliminar vista').click()
      await nextTick()
      expect(api2.calls).toEqual([])
      await dialogs.confirm.at(-1).onConfirm()
      await flush()
      expect(api2.calls[0]).toEqual([`${SETTINGS}.delete`, { name: 11 }])
      expect(events.selected).toEqual([''])
    })

    it('leaves the picker usable when the server refuses a write', async () => {
      api2.fail = { messages: ['Not permitted'] }
      const el = await open()
      byLabel(el, 'Fijar').click()
      await flush()
      expect(byText(el, 'Vencidos de Ana')).toBeTruthy()
    })
  })
})

// The power worklist's shared pure parts (utils/powerList.js) and the Gastos
// rules built on them: URL patches, the page size of a load, the bulk run with
// one result per row, and which bills «Pagar» pays in one go.
describe('powerList', () => {
  beforeAll(() => useStubs('powerList'))

  describe('power list, pure parts', () => {
    it('patches the URL and leaves empty values out', () => {
      expect(
        patchQuery({ segment: 'a', q: 'x', foco: 'B' }, { q: '' }),
      ).toEqual({
        segment: 'a',
        foco: 'B',
      })
      expect(pathWithQuery('/gastos', { chip: 'vencidas', foco: 'PI 1' })).toBe(
        '/gastos?chip=vencidas&foco=PI%201',
      )
      expect(pathWithQuery('/gastos', { q: '' })).toBe('/gastos')
    })

    it('loads the next page, the rows shown, or what was loaded before a visit', () => {
      const base = { page: 30, max: 100, shown: 0, remembered: 0 }
      expect(loadLength({ ...base, more: true, shown: 60 })).toBe(30)
      expect(loadLength({ ...base, quiet: true, shown: 60 })).toBe(60)
      expect(loadLength({ ...base, remembered: 75 })).toBe(75)
      expect(loadLength({ ...base, remembered: 500 })).toBe(100)
      expect(loadLength(base)).toBe(30)
    })

    it('moves the focus and extends a range like a mail list', () => {
      expect(moveFocus(['a', 'b'], '', 1)).toBe('a')
      expect(moveFocus(['a', 'b'], 'b', 1)).toBe('b')
      expect(rangeKeys(['a', 'b', 'c'], 'c', 'a')).toEqual(['a', 'b', 'c'])
      expect(keyAction({ key: 'j', isComposing: true }, listKeys())).toBeNull()
      expect(keyAction({ key: 'j' }, listKeys())).toBe('next')
      expect(keyAction({ key: '$', shiftKey: true }, GASTOS_KEYS)).toBe('pay')
    })

    it('runs a bulk action one row at a time with one result each', async () => {
      const seen = []
      const results = await runBulk(
        ['a', 'b', 'c', 'd'],
        async (item) => {
          if (item === 'b') throw Object.assign(new Error('Ya está pagada'), {})
          if (item === 'c')
            throw Object.assign(new Error('x'), { offline: true })
          if (item === 'd') return { status: 'already' }
          return { detail: 'ok' }
        },
        {
          unknown: (error) => Boolean(error.offline),
          onProgress: (partial) => seen.push(partial.length),
        },
      )
      expect(results.map((r) => [r.item, r.status])).toEqual([
        ['a', 'done'],
        ['b', 'blocked'],
        ['c', 'unknown'],
        ['d', 'already'],
      ])
      expect(results[1].detail).toBe('Ya está pagada')
      expect(seen).toEqual([1, 2, 3, 4])
      expect(bulkCounts(results)).toEqual({
        done: 1,
        already: 1,
        blocked: 1,
        unknown: 1,
      })
    })

    it('counts days between site dates', () => {
      expect(daysBetween('2026-10-01', '2026-10-14')).toBe(13)
      expect(daysBetween('2026-10-14 18:00:00', '2026-10-14')).toBe(0)
      expect(daysBetween('', '2026-10-14')).toBeNull()
      expect(addDays('2026-10-31', 1)).toBe('2026-11-01')
      expect(
        verbShortcuts('x', [
          { action: 'a', keys: ['a'], description: 'A' },
          { action: 'b', keys: ['b'], description: 'B', allowed: false },
        ]),
      ).toEqual([{ id: 'x.a', keys: ['a'], description: 'A' }])
    })
  })

  const bill = (name, extra = {}) => ({
    name,
    company: 'Tienda',
    currency: 'MXN',
    owed_currency: 'MXN',
    docstatus: 1,
    outstanding_amount: 100.1,
    on_hold: false,
    ...extra,
  })

  describe('Gastos power list rules', () => {
    it('reads its state from the URL and remembers scroll per list, not per bill', () => {
      expect(
        queueState({ segment: 'por-pagar', chip: 'semana', foco: 'PI-1' }),
      ).toMatchObject({ segment: 'por-pagar', chip: 'semana', foco: 'PI-1' })
      expect(
        queueState({ segment: 'por-registrar', chip: 'semana' }).chip,
      ).toBe('')
      expect(listMemoryKey({ foco: 'A' })).toBe(listMemoryKey({ foco: 'B' }))
      expect(listHref({ chip: 'vencidas', foco: 'PI-1' })).toBe(
        '/gastos?chip=vencidas&foco=PI-1',
      )
    })

    it('says what «$» does on each bill, with the step that resolves it', () => {
      expect(payStep(bill('A'), { pay: true }).kind).toBe('pay')
      expect(payStep(bill('A'), {}).kind).toBe('ask')
      expect(payStep(bill('A', { docstatus: 0 }), { pay: true }).kind).toBe(
        'register',
      )
      expect(payStep(bill('A', { on_hold: true }), { pay: true }).kind).toBe(
        'held',
      )
      expect(
        payStep(bill('A', { outstanding_amount: 0 }), { pay: true }).kind,
      ).toBe('paid')
    })

    it('pays in one go only bills of one company and currency, and says why the rest stay out', () => {
      const plan = bulkPayPlan([
        bill('A'),
        bill('B', { outstanding_amount: 200.2 }),
        bill('C', { docstatus: 0 }),
        bill('D', { on_hold: true }),
      ])
      expect(plan.payable.map((r) => r.name)).toEqual(['A', 'B'])
      expect(plan.total).toBe(300.3)
      expect(plan.mixed).toBe(false)
      expect(plan.skipped.map((s) => s.row.name)).toEqual(['C', 'D'])
      const mixed = bulkPayPlan([bill('A'), bill('E', { company: 'Otra' })])
      expect(mixed.mixed).toBe(true)
      expect(mixed.groups.map((g) => [g.company, g.rows.length])).toEqual([
        ['Tienda', 1],
        ['Otra', 1],
      ])
      const accounts = bulkAccounts(
        {
          accounts: [
            { account: 'Banco', currency: 'MXN', type: 'Bank' },
            { account: 'USD', currency: 'USD', type: 'Bank' },
          ],
        },
        'MXN',
      )
      expect(accounts.map((a) => a.account)).toEqual(['Banco'])
      expect(
        bulkPayMissing(
          {
            account: 'Banco',
            reference_no: '',
            reference_date: '2026-10-14',
            posting_date: '2026-10-14',
          },
          accounts,
        ),
      ).toEqual(['reference_no'])
    })

    it('never claims a reserved combo or a global key', () => {
      const globalKeys = new Set(
        KEYMAP.filter((s) => s.context === 'global').flatMap((s) => s.keys),
      )
      const listOnly = new Set(
        KEYMAP.filter((s) => s.context === 'list').flatMap((s) => s.keys),
      )
      const all = { pay: true, submit: true }
      for (const s of recordShortcuts(all).filter(
        (s) => s.id !== 'gastos.back',
      ))
        for (const combo of s.keys) {
          expect(RESERVED_COMBOS).not.toContain(combo)
          expect(globalKeys.has(combo)).toBe(false)
          expect(listOnly.has(combo)).toBe(false)
          expect(GASTOS_KEYS[combo]).toBeTruthy()
          expect(GASTOS_RECORD_KEYS[combo]).toBeTruthy()
        }
      expect(queueShortcuts({}).map((s) => s.id)).toEqual([
        'gastos.pay',
        'gastos.ask',
      ])
    })
  })
})

// The selection bar: what it says the selection holds, and whether it offers
// its own way out when the page's bar already has one (Efectivo's bags).
describe('powerBulkBar', () => {
  beforeAll(() => useStubs('powerBulkBar'))

  let app

  let root

  function mount(props) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const cleared = vi.fn()
    app = createApp({
      render: () =>
        h(PowerBulkBar, { ...props, onClear: cleared }, () =>
          h('button', { type: 'button', 'data-main': '' }, 'Contar juntas'),
        ),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    return cleared
  }

  const buttons = () =>
    [...root.querySelectorAll('button')].map((b) => b.textContent)

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  describe('PowerBulkBar', () => {
    it('says how many are chosen and clears them by default', () => {
      const cleared = mount({ count: 3 })
      expect(
        root.querySelector('[data-power-bulkbar-summary]').textContent.trim(),
      ).toBe('3 selected')
      expect(buttons()).toEqual(['Contar juntas', 'Clear selection'])
      root.querySelectorAll('button')[1].click()
      expect(cleared).toHaveBeenCalledOnce()
    })

    it("names the page's summary and leaves clearing to the page's bar", () => {
      mount({
        count: 4,
        summary: '4 bolsas · $8,171.50',
        stacked: true,
        clearable: false,
      })
      expect(
        root.querySelector('[data-power-bulkbar-summary]').textContent.trim(),
      ).toBe('4 bolsas · $8,171.50')
      expect(buttons()).toEqual(['Contar juntas'])
    })
  })
})

// The power worklists of Compras, Gastos and Garantías pick some strings from
// tables at run time (shortcut descriptions in the Alt+H sheet, next-step and
// segment labels, chips), which spanishCatalog.test.js cannot read in the
// source: each one has its es-MX entry under the context it is asked with.
describe('powerSpanish', () => {
  beforeAll(() => useStubs('powerSpanish'))

  const here = dirname(fileURLToPath(import.meta.url))

  const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')

  const catalog = new Set()

  for (const m of po.matchAll(
    /^(?:msgctxt "((?:[^"\\]|\\.)*)"\n)?msgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)+)"/gm,
  ))
    catalog.add(`${m[1] || ''}\u0004${m[2].replace(/\\"/g, '"')}`)

  // Strings picked from a table at run time: ask the helpers themselves.
  function pickedStrings() {
    const strings = new Set()
    const all = {
      pay: true,
      submit: true,
      confirm: true,
      receive: true,
      write: true,
    }
    for (const s of [
      ...compras.recordShortcuts(all),
      ...gastos.recordShortcuts(all),
      ...gastos.queueShortcuts({}),
      ...garantias.recordShortcuts(all),
    ])
      strings.add(`\u0004${s.description}`)

    const asked = []
    const previous = globalThis.window.__
    globalThis.window.__ = (message, _replace, context) => {
      asked.push(`${context || ''}\u0004${message}`)
      return message
    }
    for (const next of [
      'review',
      'decide',
      'resolve',
      'supplier_answer',
      'follow_remedy',
    ])
      for (const remedy of [
        'Reparación',
        'Cambio',
        'Reembolso',
        'Proveedor',
        '',
      ])
        garantias.nextStepLabel({ next, remedy })
    compras.SEGMENTS.forEach((s) => compras.segmentLabel(s.value))
    gastos.SEGMENTS.forEach((s) => gastos.segmentLabel(s.value))
    garantias.SEGMENTS.forEach((s) => garantias.segmentLabel(s.value))
    globalThis.window.__ = previous
    for (const entry of asked) strings.add(entry)
    for (const chip of garantias.CHIPS)
      strings.add(`Garantías\u0004${chip.label}`)
    return strings
  }

  describe('Spanish for the Compras, Gastos and Garantías power lists', () => {
    it('has an entry for every string the lists pick at run time', () => {
      const strings = pickedStrings()
      expect(strings.size).toBeGreaterThan(30)
      const missing = [...strings]
        .filter((key) => !catalog.has(key))
        .map((key) => key.replace('\u0004', ' | '))
      expect(missing).toEqual([])
    })
  })
})

// Live lists (composables/liveList.js): a teammate's save refreshes the list
// once, the worker's own does not, a hidden tab waits, a reconnect catches up,
// and two lists of one doctype share its room through the tab's hub.
describe('liveList', () => {
  beforeAll(() => useStubs('liveList'))

  function fakeSocket() {
    const handlers = {}
    return {
      connected: true,
      emitted: [],
      on: (event, fn) => ((handlers[event] ||= []).push(fn), undefined),
      off: (event, fn) =>
        (handlers[event] = (handlers[event] || []).filter((f) => f !== fn)),
      emit(...args) {
        this.emitted.push(args)
      },
      fire: (event, data) => (handlers[event] || []).forEach((fn) => fn(data)),
      count: (event) => (handlers[event] || []).length,
    }
  }

  const save = (doctype, name, user = 'ana@shop') => ({ doctype, name, user })

  let apps = []

  let socket

  let hub

  // The hub as the app runs it, minus the sibling-tab channel and the
  // reconciliation timer; its first connect happens before any list mounts.
  async function connect() {
    socket = fakeSocket()
    hub = createLiveSync({
      socket,
      channel: false,
      reconcileMs: 0,
      env: { random: () => 0 },
    })
    await Promise.resolve()
    await Promise.resolve()
  }

  function mount(doctype, refresh, extra = {}) {
    let live
    const app = createApp({
      setup() {
        live = useLiveList(doctype, refresh, {
          socket,
          hub,
          delay: 100,
          freshFor: 500,
          ...extra,
        })
        return () => h('div')
      },
    })
    app.mount(document.createElement('div'))
    apps.push(app)
    return { live, app }
  }

  function unmount(app) {
    app.unmount()
    apps = apps.filter((a) => a !== app)
  }

  beforeEach(async () => {
    vi.useFakeTimers()
    await connect()
  })

  afterEach(() => {
    apps.forEach((app) => app.unmount())
    apps = []
    hub.destroy()
    vi.useRealTimers()
  })

  describe('live list', () => {
    it('joins the doctype room and refreshes once for a burst of saves by others', () => {
      const refresh = vi.fn()
      mount('Stock Entry', refresh)
      expect(socket.emitted).toEqual([['doctype_subscribe', 'Stock Entry']])
      socket.fire('list_update', save('Stock Entry', 'A'))
      socket.fire('list_update', save('Stock Entry', 'B'))
      socket.fire('list_update', save('Item', 'X'))
      vi.advanceTimersByTime(150)
      expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('ignores the worker’s own saves', () => {
      const refresh = vi.fn()
      mount('Stock Entry', refresh)
      socket.fire('list_update', save('Stock Entry', 'A', 'me@shop'))
      vi.advanceTimersByTime(150)
      expect(refresh).not.toHaveBeenCalled()
    })

    it('with ownSaves, a save under the worker’s own login refreshes too (the assistant, another tab)', () => {
      const refresh = vi.fn()
      mount('Purchase Order', refresh, { ownSaves: true })
      socket.fire('list_update', save('Purchase Order', 'PO-1', 'me@shop'))
      vi.advanceTimersByTime(150)
      expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('refreshes when a teammate saved in the same burst as the worker', () => {
      const refresh = vi.fn()
      mount('Stock Entry', refresh)
      socket.fire('list_update', save('Stock Entry', 'A', 'me@shop'))
      socket.fire('list_update', save('Stock Entry', 'B'))
      vi.advanceTimersByTime(150)
      expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('waits while the tab is hidden and refreshes on return', () => {
      const refresh = vi.fn()
      mount('CRM Deal', refresh)
      const state = vi
        .spyOn(document, 'visibilityState', 'get')
        .mockReturnValue('hidden')
      socket.fire('list_update', save('CRM Deal', 'D'))
      vi.advanceTimersByTime(150)
      expect(refresh).not.toHaveBeenCalled()
      state.mockReturnValue('visible')
      document.dispatchEvent(new Event('visibilitychange'))
      vi.advanceTimersByTime(150)
      expect(refresh).toHaveBeenCalledTimes(1)
      state.mockRestore()
    })

    it('follows the doctype, joins several, and leaves on unmount', async () => {
      const doctype = ref(['Contact', 'Customer'])
      const { app } = mount(doctype, vi.fn())
      const listeners = socket.count('list_update')
      doctype.value = ['Customer', 'Supplier']
      await nextTick()
      unmount(app)
      expect(socket.emitted).toEqual([
        ['doctype_subscribe', 'Contact'],
        ['doctype_subscribe', 'Customer'],
        ['doctype_subscribe', 'Supplier'],
        ['doctype_unsubscribe', 'Contact'],
        ['doctype_unsubscribe', 'Customer'],
        ['doctype_unsubscribe', 'Supplier'],
      ])
      expect(socket.count('list_update')).toBe(listeners - 1)
    })

    it('keeps a room another list still shows when one of them leaves', () => {
      const leaving = mount('ToDo', vi.fn())
      const refresh = vi.fn()
      mount('ToDo', refresh)
      unmount(leaving.app)
      expect(socket.emitted).toEqual([['doctype_subscribe', 'ToDo']])
      socket.fire('list_update', save('ToDo', 'T1'))
      vi.advanceTimersByTime(150)
      expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('after a dropped connection joins again and catches up', () => {
      const refresh = vi.fn()
      mount('CRM Call Log', refresh)
      socket.fire('connect')
      expect(socket.emitted.at(-1)).toEqual([
        'doctype_subscribe',
        'CRM Call Log',
      ])
      vi.advanceTimersByTime(150)
      expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('waits for the socket before reading the list again', async () => {
      const refresh = vi.fn()
      mount('Communication', refresh)
      socket.connected = false
      hub.resync(false, 'reconcile')
      await vi.advanceTimersByTimeAsync(150)
      expect(refresh).not.toHaveBeenCalled()
      socket.connected = true
      socket.fire('connect')
      await vi.advanceTimersByTimeAsync(150)
      expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('is not live without a doctype', () => {
      const refresh = vi.fn()
      mount('', refresh)
      socket.fire('connect')
      vi.advanceTimersByTime(150)
      expect(socket.emitted).toEqual([])
      expect(refresh).not.toHaveBeenCalled()
    })

    it('highlights only the rows that just appeared, for a moment', () => {
      const { live } = mount('CRM Lead', vi.fn())
      live.mark(['a', 'b'], ['c', 'a', 'b'])
      expect([...live.fresh.value]).toEqual(['c'])
      vi.advanceTimersByTime(600)
      expect(live.fresh.value.size).toBe(0)
    })
  })

  // A cold page reads its list before the deferred socket joins the room. On
  // the first connect the hub asks the server how long ago each doctype last
  // changed (liveHub's probe) and reads again only a list that is behind; the
  // check each minute does the same.
  describe('read once on a cold open', () => {
    // The server's memory of when each doctype last changed (crm.live_sync).
    let changedAt, probe
    const changed = (doctype) => (changedAt[doctype] = Date.now())

    async function cold() {
      hub.destroy()
      socket = fakeSocket()
      socket.connected = false
      changedAt = {}
      const began = Date.now() - 3_600_000
      probe = vi.fn(async (doctypes) =>
        Object.fromEntries(
          doctypes.map((d) => [d, Date.now() - (changedAt[d] ?? began)]),
        ),
      )
      hub = createLiveSync({
        socket,
        channel: false,
        reconcileMs: 60_000,
        probe,
        env: { random: () => 0.5 },
      })
      await Promise.resolve()
      await Promise.resolve()
    }

    async function connectLate() {
      await vi.advanceTimersByTimeAsync(1_700)
      socket.connected = true
      socket.fire('connect')
      await vi.advanceTimersByTimeAsync(500)
    }

    it('does not read the list again when nothing changed since it read', async () => {
      await cold()
      const refresh = vi.fn(async () => {})
      mount('Bank Transaction', refresh)
      await connectLate()
      expect(probe).toHaveBeenCalledWith(['Bank Transaction'])
      expect(socket.emitted).toEqual([
        ['doctype_subscribe', 'Bank Transaction'],
      ])
      expect(refresh).not.toHaveBeenCalled()
    })

    it('reads it again when a teammate saved before the room was joined', async () => {
      await cold()
      const refresh = vi.fn(async () => {})
      mount('Bank Transaction', refresh)
      await vi.advanceTimersByTimeAsync(800)
      changed('Bank Transaction') // its announcement went out before the join
      await connectLate()
      expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('a list that read is not read again by the minute check, a behind one is', async () => {
      await cold()
      const refresh = vi.fn(async () => {})
      mount('ToDo', refresh)
      await connectLate()
      changed('ToDo')
      socket.fire('list_update', save('ToDo', 'T1'))
      await vi.advanceTimersByTimeAsync(150)
      expect(refresh).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(probe).toHaveBeenCalledTimes(2)
      expect(refresh).toHaveBeenCalledTimes(1)
      changed('ToDo') // a save whose announcement never came
      await vi.advanceTimersByTimeAsync(60_000)
      expect(refresh).toHaveBeenCalledTimes(2)
    })

    it('the worker’s own save counts as read', async () => {
      await cold()
      const refresh = vi.fn(async () => {})
      mount('ToDo', refresh)
      await connectLate()
      changed('ToDo')
      socket.fire('list_update', save('ToDo', 'T1', 'me@shop'))
      await vi.advanceTimersByTimeAsync(60_000)
      expect(probe).toHaveBeenCalledTimes(2)
      expect(refresh).not.toHaveBeenCalled()
    })
  })
})
