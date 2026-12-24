import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  hostedModules,
  isNeutralModule,
  moduleKeyFor,
} from '../../src/composables/muelleShell.js'
import {
  createPrefill,
  dueLabel,
  dueTheme,
  handoffQuery,
  kindLabel,
  liveOutcome,
  normalizeSegment,
  primaryAction,
  recordRoute,
  remedyLabel,
  sourceOptions,
  stateLabel,
  tallerIntakeUrl,
  tallerOrderUrl,
} from '../../src/composables/useGarantias.js'
import { recoveryModule } from '../../src/utils/shellRoutes.js'
import { createApp, h, nextTick, ref } from 'vue'
import {
  ageLabel,
  bulkAssignPlan,
  caseStep,
  listMemoryKey,
  nextStepLabel,
  QUEUE_KEYS,
  queueShortcuts,
  queueState,
  RECORD_KEYS,
  recordShortcuts,
} from '@/composables/useGarantias'
import { pageShortcuts } from '@/composables/shellKeyboard'
import { KEYMAP, RESERVED_COMBOS } from '@/vendor/muelle-shell/contracts'
import Garantias from '@/pages/Garantias.vue'
import Garantia from '@/pages/Garantia.vue'

const state = vi.hoisted(() => ({
  api: vi.fn(),
  route: null,
  router: null,
  mobile: null,
  hub: null,
  toast: null,
  newDialog: null,
  actual: null,
}))

vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  state.route = reactive({
    name: 'Garantias',
    params: {},
    query: {},
    fullPath: '/garantias',
  })
  state.router = {
    push: vi.fn(),
    replace: vi.fn(({ query }) => {
      state.route.query = { ...query }
    }),
    back: vi.fn(),
    // The «Filtros» sheet (S1 BottomSheet) guards back navigation.
    beforeEach: vi.fn(() => () => {}),
    currentRoute: { value: state.route },
  }
  return { useRoute: () => state.route, useRouter: () => state.router }
})

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  state.mobile = ref(false)
  return { isMobile: state.mobile, isWide: ref(true) }
})

vi.mock('@/composables/useHoy', () => ({
  hoyLive: () => {
    state.hub = {
      watches: [],
      watch(doctypes, refetch, options) {
        this.watches.push({ doctypes, refetch, options })
        return () => {}
      },
    }
    return state.hub
  },
}))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  const labelled = (tag) => ({
    props: ['label', 'theme', 'variant', 'loading', 'disabled'],
    setup: (props) => () => h(tag, props.label),
  })
  state.toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() })
  return {
    Badge: labelled('span'),
    Button: labelled('button'),
    BottomSheet: { render: () => null },
    Dialog: { render: () => null },
    FeatherIcon: { render: () => null },
    FormControl: { render: () => null },
    call: vi.fn(),
    toast: state.toast,
  }
})

vi.mock('@/composables/useCompras', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, comprasApi: (...args) => state.api(...args) }
})

vi.mock('@/components/shell/ModuleLayout.vue', () => ({
  default: {
    setup:
      (_p, { slots }) =>
      () =>
        h('div', slots.default?.()),
  },
}))

function sheet(name) {
  return {
    default: {
      props: ['modelValue', 'name', 'rows', 'action'],
      setup: (props) => () =>
        props.modelValue
          ? h('div', {
              'data-sheet': name,
              'data-name': props.name || '',
              'data-rows': props.rows?.length ?? '',
              'data-action': props.action || '',
            })
          : null,
    },
  }
}

vi.mock('@/components/garantias/BulkAssignSheet.vue', () => sheet('bulk'))
// The case page's dialogs and side blocks read nothing here.
vi.mock('@/components/garantias/NoticeDialog.vue', () => sheet('notice'))
vi.mock('@/components/garantias/SourceDialog.vue', () => sheet('source'))
vi.mock('@/components/compras/ComprasPicker.vue', () => sheet('picker'))
vi.mock('@/components/pendientes/RecordPendientes.vue', () =>
  sheet('pendientes'),
)

vi.mock('@/components/garantias/AssignDialog.vue', () => ({
  default: {
    props: ['modelValue', 'claim'],
    setup: (props) => () =>
      props.modelValue
        ? h('div', { 'data-sheet': 'assign', 'data-name': props.claim })
        : null,
  },
}))

vi.mock('@/components/garantias/NewClaimDialog.vue', () => ({
  default: {
    props: ['modelValue', 'prefill'],
    emits: ['created', 'update:modelValue'],
    setup: (props, { emit }) => {
      state.newDialog = { emit }
      return () => (props.modelValue ? h('div', { 'data-sheet': 'new' }) : null)
    },
  },
}))

vi.mock('@/composables/useGarantias', async (importOriginal) => {
  const actual = await importOriginal()
  state.actual = actual
  return {
    ...actual,
    garantiasApi: (...args) => state.api(...args),
    loadGarantiasBoot: async () =>
      (actual.garantiasBoot.value = {
        enabled: true,
        user: 'ana@example.test',
        capabilities: { read: true, create: true, repair: false },
      }),
  }
})

describe('garantias', () => {
  describe('Garantías boot', () => {
    it('is its own module and boots without the sales runtime', () => {
      expect(isNeutralModule('garantias')).toBe(true)
      expect(hostedModules.find((m) => m.key === 'garantias')?.to).toBe(
        '/garantias',
      )
      expect(moduleKeyFor({ path: '/garantias/SER-WRN-1', meta: {} })).toBe(
        'garantias',
      )
    })
    it('a refused case link recovers into Garantías, not Ventas', () => {
      expect(recoveryModule('/garantias/SER-WRN-2026-00001')).toBe('garantias')
      expect(recoveryModule('/garantias?segment=cerradas')).toBe('garantias')
    })
  })

  describe('hand-off way back', () => {
    it('is the safe return_to with its label cut to 40 characters, or nothing', () => {
      expect(handoffQuery({ return_to: '/posapp/returns/1' })).toEqual({
        return_to: '/posapp/returns/1',
      })
      expect(
        handoffQuery({
          return_to: '/taller/orders/1',
          return_label: 'x'.repeat(50),
        }),
      ).toEqual({ return_to: '/taller/orders/1', return_label: 'x'.repeat(40) })
      expect(handoffQuery({ return_to: 'https://evil.example/' })).toBeNull()
      expect(handoffQuery({})).toBeNull()
    })
  })

  describe('queue', () => {
    it('keeps unknown segments on Nuevas', () => {
      expect(normalizeSegment('en-revision')).toBe('en-revision')
      expect(normalizeSegment('x')).toBe('nuevas')
      expect(normalizeSegment(undefined)).toBe('nuevas')
    })
    it('labels native values and leaves unknown ones as they are', () => {
      expect(kindLabel('Reingreso')).toBe('Back for repair')
      expect(kindLabel('Otro')).toBe('Otro')
      expect(stateLabel('En revisión')).toBe('In review')
      expect(recordRoute('SER-WRN-1')).toEqual({
        name: 'Garantia',
        params: { name: 'SER-WRN-1' },
      })
    })
    it('turns the native SLA due time into a chip', () => {
      const now = new Date('2026-10-06T10:00:00')
      expect(dueLabel('2026-10-06 13:00:00', now)).toBe('Due in 3 h')
      expect(dueTheme('2026-10-06 13:00:00', now)).toBe('orange')
      expect(dueLabel('2026-10-06 08:00:00', now)).toBe('Overdue by 2 h')
      expect(dueTheme('2026-10-06 08:00:00', now)).toBe('red')
      expect(dueLabel('2026-10-04 11:00:00', now)).toBe('Overdue by 47 h')
      expect(dueLabel('2026-08-11 04:00:00', now)).toBe('Overdue by 56 days')
      expect(dueLabel(null, now)).toBe('')
    })
  })

  describe('record', () => {
    it('hands off to Taller with the way back to the case', () => {
      const url = new URL(tallerOrderUrl('RO-0001', 'SER-WRN-1'), 'https://x')
      expect(url.pathname).toBe('/taller/orders/RO-0001')
      expect(url.searchParams.get('return_to')).toBe('/crm/garantias/SER-WRN-1')
      expect(url.searchParams.get('return_label')).toBe('Garantías')
      expect(new URL(tallerIntakeUrl('SER-WRN-1'), 'https://x').pathname).toBe(
        '/taller/orders/new',
      )
    })
    it('offers one primary next step for the state', () => {
      expect(primaryAction(null)).toBeNull()
      expect(
        primaryAction({ can_write: false, repair: { available: true } }),
      ).toBeNull()
      expect(
        primaryAction({
          can_write: true,
          repair: { available: true },
          transitions: [],
        }),
      ).toEqual({ kind: 'repair' })
      expect(
        primaryAction({
          can_write: true,
          repair: { open: 'RO-2' },
          transitions: [],
        }),
      ).toEqual({ kind: 'open_repair' })
      expect(
        primaryAction({
          can_write: true,
          repair: { available: false },
          outcome: { name: 'RO-2' },
          transitions: [{ action: 'Resolver' }],
        }),
      ).toEqual({ kind: 'transition', action: 'Resolver' })
      expect(
        primaryAction({
          can_write: true,
          repair: { available: false },
          transitions: [{ action: 'Revisar' }, { action: 'Cancelar' }],
        }),
      ).toEqual({ kind: 'transition', action: 'Revisar' })
    })
  })

  describe('fix: picker, hand-off and remedies', () => {
    it('a cancelled visit is no outcome, so the case does not offer to resolve with it', () => {
      const claim = {
        can_write: true,
        repair: { available: true },
        outcome: { name: 'RO-2', void: true },
        transitions: [{ action: 'Resolver' }],
      }
      expect(liveOutcome(claim)).toBeNull()
      expect(primaryAction(claim)).toEqual({ kind: 'repair' })
      expect(
        primaryAction({ ...claim, repair: { available: false } }),
      ).toBeNull()
    })
    it('does not offer to resolve with an unrepaired visit without a reason', () => {
      expect(
        primaryAction({
          can_write: true,
          repair: { available: false },
          outcome: { name: 'RO-3' },
          transitions: [{ action: 'Resolver', needs_details: true }],
        }),
      ).toBeNull()
    })
    it('asks for the purchase before anything else when the case has none', () => {
      expect(
        primaryAction({
          can_write: true,
          can_pick_source: true,
          against: null,
          repair: { available: false, pick_source: true },
          transitions: [{ action: 'Revisar' }],
        }),
      ).toEqual({ kind: 'pick_source' })
    })
    it('links a refund already made instead of refunding twice', () => {
      expect(
        primaryAction({
          can_write: true,
          against: { name: 'SINV-1' },
          repair: { hidden: true },
          remedies: { refund: { returns: [{ name: 'SINV-RET-1' }] } },
          transitions: [{ action: 'Revisar' }],
        }),
      ).toEqual({ kind: 'link_return' })
    })
    it('turns sales lines and delivered orders into picker choices', () => {
      const options = sourceOptions({
        sales: [
          {
            doctype: 'POS Invoice',
            name: 'PINV-1',
            date: '2026-10-01',
            items: [
              {
                row: 'r1',
                item_code: 'CARG',
                item_name: 'Cargador',
                serial_no: ['SN1'],
                batch_no: [],
              },
              {
                row: 'r2',
                item_code: 'FUN',
                item_name: 'Funda',
                serial_no: [],
                batch_no: ['B1'],
              },
            ],
          },
        ],
        orders: [
          {
            name: 'RO-1',
            title: 'iPhone 12',
            date: '2026-09-30',
            serial_no: ['IMEI1', 'IMEI2'],
          },
        ],
      })
      expect(
        options.map((o) => [
          o.against_doctype,
          o.against_name,
          o.against_row,
          o.serial_no,
          o.batch_no,
        ]),
      ).toEqual([
        ['POS Invoice', 'PINV-1', 'r1', 'SN1', ''],
        ['POS Invoice', 'PINV-1', 'r2', '', 'B1'],
        ['Repair Order', 'RO-1', '', '', ''],
      ])
      expect(options[2].serials).toEqual(['IMEI1', 'IMEI2'])
      expect(options[0].hint).toContain('PINV-1')
    })
    it('reads a Taller or POS hand-off and ignores anything else', () => {
      expect(
        createPrefill({
          create: '1',
          against_doctype: 'Repair Order',
          against_name: 'RO-9',
          return_to: '/taller/orders/RO-9',
          evil: 'x',
          serial_no: ['a', 'b'],
        }),
      ).toEqual({ against_doctype: 'Repair Order', against_name: 'RO-9' })
    })
    it('labels the remedy under way', () => {
      expect(remedyLabel('Reembolso')).toBe('Refund at the register')
      expect(remedyLabel('Otro')).toBe('Otro')
    })
  })
})

// Garantías as a power app, mounted with the real page: the URL keeps list,
// attention chip and focus, the keyboard takes, assigns and reviews the focused
// case, several cases are assigned in one go, a case taken can be undone, each
// row says how old it is and its next step, live changes reload quietly, and a
// phone gets its own app bar with what needs attention in sight.
describe('garantiasPower', () => {
  const claim = (name, extra = {}) => ({
    name,
    customer: `C-${name}`,
    customer_name: `Cliente ${name}`,
    state: 'Nueva',
    kind: 'Garantía',
    item_name: 'Cargador',
    complaint: 'No carga',
    assignees: [],
    due: null,
    age_days: 3,
    next: 'review',
    remedy: null,
    ...extra,
  })

  let QUEUE

  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const press = (key, extra = {}, target = window) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...extra,
      }),
    )

  const calls = (method) =>
    state.api.mock.calls.filter(([m]) => m === method).map(([, args]) => args)

  let app, root

  function mount() {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(Garantias) })
    app.config.globalProperties.__ = globalThis.__
    app.component('RouterLink', {
      setup:
        (_p, { slots }) =>
        () =>
          h('a', slots.default?.()),
    })
    app.mount(root)
  }

  beforeEach(() => {
    QUEUE = {
      rows: [
        claim('GAR-1', { age_days: 15 }),
        claim('GAR-2', {
          state: 'En revisión',
          next: 'decide',
          assignees: [{ user: 'ana@example.test', full_name: 'Ana' }],
        }),
      ],
      has_more: false,
      counts: {
        'mis-casos': 1,
        nuevas: 1,
        'en-revision': 1,
        'con-proveedor': 0,
        cerradas: 4,
      },
      attention: { vencidas: 2, 'sin-asignar': 1 },
      sla: true,
      count_cap: 100,
    }
    state.api.mockReset()
    state.api.mockImplementation(async (method) =>
      method === 'queue' ? QUEUE : {},
    )
    if (state.actual.manualPlace) state.actual.manualPlace.value = null
    state.router.push.mockReset()
    state.router.replace.mockClear()
    state.route.name = 'Garantias'
    state.route.query = {}
    state.mobile.value = false
    state.toast.success.mockReset()
    state.toast.error.mockReset()
    sessionStorage.clear()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  describe('Garantías list as a power app', () => {
    it('j/k move a focus the URL keeps; Enter opens the case with a return to the same row', async () => {
      mount()
      await flush()
      press('j')
      press('j')
      await flush()
      expect(state.route.query).toEqual({ foco: 'GAR-2' })
      press('Enter')
      await flush()
      expect(state.router.push).toHaveBeenCalledWith({
        name: 'Garantia',
        params: { name: 'GAR-2' },
        query: { list: '/garantias?foco=GAR-2' },
      })
    })

    it('each row says how old it is, its next step and whether nobody has it', async () => {
      mount()
      await flush()
      const first = root.querySelector('[data-row-key="GAR-1"]')
      expect(first.querySelector('[data-age]').textContent).toBe('Open 15 days')
      expect(first.querySelector('[data-next-step]').textContent).toBe(
        'Next: start the review',
      )
      expect(first.textContent).toContain('Unassigned')
      const second = root.querySelector('[data-row-key="GAR-2"]')
      expect(second.querySelector('[data-next-step]').textContent).toContain(
        'decide',
      )
      expect(second.textContent).not.toContain('Unassigned')
    })

    it('t takes the focused case with «Deshacer»; undo gives it back', async () => {
      state.route.query = { foco: 'GAR-1' }
      mount()
      await flush()
      press('t')
      await flush()
      expect(calls('assign')[0]).toEqual({
        name: 'GAR-1',
        user: 'ana@example.test',
      })
      const [message, options] = state.toast.success.mock.calls.at(-1)
      expect(message).toBe('Case GAR-1 is yours')
      // The take's answer is the case: the queue is not read again.
      expect(calls('queue')).toHaveLength(1)
      options.action.onClick()
      await flush()
      expect(calls('unassign')[0]).toEqual({
        name: 'GAR-1',
        user: 'ana@example.test',
      })
      expect(calls('queue')).toHaveLength(2)
      // Already mine: says so, assigns nothing.
      state.route.query = { foco: 'GAR-2' }
      await flush()
      press('t')
      await flush()
      expect(calls('assign')).toHaveLength(1)
      expect(state.toast.success).toHaveBeenLastCalledWith(
        'This case is already yours.',
      )
    })

    it('a assigns the focused case; with a selection, a assigns them in one go', async () => {
      state.route.query = { foco: 'GAR-1' }
      mount()
      await flush()
      press('a')
      await flush()
      expect(root.querySelector('[data-sheet="assign"]').dataset.name).toBe(
        'GAR-1',
      )
      root.querySelector('[data-sheet="assign"]').remove()
      press('x')
      press('j')
      press('x')
      await flush()
      expect(root.querySelector('[data-power-bulkbar]')).toBeTruthy()
      press('a')
      await flush()
      expect(root.querySelector('[data-sheet="bulk"]').dataset.rows).toBe('2')
    })

    it('r starts the review of a new case; a case in progress says to open it', async () => {
      state.route.query = { foco: 'GAR-1' }
      mount()
      await flush()
      press('r')
      await flush()
      expect(calls('transition')[0]).toMatchObject({
        name: 'GAR-1',
        action: 'Revisar',
      })
      state.route.query = { foco: 'GAR-2' }
      await flush()
      press('r')
      await flush()
      expect(calls('transition')).toHaveLength(1)
      expect(state.toast.error).toHaveBeenLastCalledWith(
        'This case is already in progress. Open it for its next step.',
        expect.objectContaining({
          action: expect.objectContaining({ label: 'Open case' }),
        }),
      )
    })

    it('attention chips push a history entry and carry their counts; the list reloads from the URL', async () => {
      mount()
      await flush()
      const chip = [
        ...root.querySelectorAll('[data-garantias-chips] button'),
      ].find((b) => b.textContent.includes('Overdue'))
      expect(chip.textContent).toContain('2')
      chip.click()
      expect(state.router.push).toHaveBeenCalledWith({
        query: { chip: 'vencidas' },
      })
      state.route.query = { chip: 'vencidas' }
      await flush()
      expect(calls('queue').at(-1)).toMatchObject({
        chip: 'vencidas',
        start: 0,
      })
    })

    it('reloads quietly on a live change, and a visit back restores the loaded rows', async () => {
      sessionStorage.setItem(
        listMemoryKey({}),
        JSON.stringify({ top: 0, count: 50 }),
      )
      mount()
      await flush()
      expect(calls('queue')[0]).toMatchObject({ page_length: 50 })
      const live = state.hub.watches.at(-1)
      expect(live.doctypes).toEqual(['Warranty Claim'])
      expect(live.options.minIntervalMs).toBeGreaterThanOrEqual(5000)
      live.refetch({ full: true, reason: 'change' })
      await flush()
      expect(calls('queue')).toHaveLength(2)
    })

    it('lists its keys in Alt+H; a phone gets its app bar with what needs attention', async () => {
      state.mobile.value = true
      mount()
      await flush()
      expect(pageShortcuts.value.extra.map((s) => s.id)).toEqual(
        expect.arrayContaining([
          'garantias.assign',
          'garantias.take',
          'garantias.review',
        ]),
      )
      expect(root.querySelector('[data-power-appbar]').textContent).toContain(
        'New',
      )
      // No counts strip and no chip row under the bar: the filters live in
      // the search panel.
      expect(root.querySelector('[data-power-summary]')).toBeNull()
      expect(root.querySelector('[data-garantias-chips]')).toBeNull()
      root.querySelector('[data-appbar-search-open]').click()
      await flush()
      const panel = () => root.querySelector('[data-appbar-search-panel]')
      expect(panel().textContent).toContain('Overdue')
      expect(panel().textContent).toContain('Unassigned')
      // «Mine» sits on top of the chosen chip; another chip replaces it.
      const tap = async (value) => {
        panel().querySelector(`[data-chip="${value}"]`).click()
        state.route.query = { ...state.router.push.mock.calls.at(-1)[0].query }
        await flush()
      }
      await tap('mine')
      expect(state.route.query).toMatchObject({ mine: '1' })
      await tap('sin-asignar')
      expect(state.route.query).toMatchObject({
        mine: '1',
        chip: 'sin-asignar',
      })
      await tap('sin-asignar')
      expect(state.route.query.chip || '').toBe('')
      expect(state.route.query).toMatchObject({ mine: '1' })
      // One filter mechanism: the kind is a chip group in the same panel.
      expect(root.querySelector('[aria-label="Kind"] select')).toBeNull()
      const kinds = [
        ...panel().querySelectorAll('[data-garantias-kind] button'),
      ]
      expect(kinds.length).toBeGreaterThan(1)
      kinds[1].click()
      state.route.query = { ...state.router.push.mock.calls.at(-1)[0].query }
      await flush()
      expect(state.route.query.kind).toBeTruthy()
      // Closed, the bar keeps what narrows the list as removable chips.
      root.querySelector('[data-appbar-scrim]')?.click()
      root.querySelector('[aria-label="Close search"]')?.click()
      await flush()
      expect(root.querySelector('[data-appbar-active]')?.textContent).toContain(
        'Mine',
      )
    })
  })

  describe('row «Tomar» and «Revisar» answer at the tap', () => {
    const deferred = () => {
      const out = {}
      out.promise = new Promise((resolve, reject) =>
        Object.assign(out, { resolve, reject }),
      )
      return out
    }
    const ANA = { user: 'ana@example.test', full_name: 'Ana' }
    const view = (extra = {}) => ({
      name: 'GAR-1',
      state: 'Nueva',
      assignees: [],
      remedy: null,
      outcome: null,
      sla: null,
      ...extra,
    })
    const meta = () =>
      root.querySelector('[data-row-key="GAR-1"] [data-garantias-meta]')
        ?.textContent || ''
    const chipCount = (label) =>
      [...root.querySelectorAll('[data-garantias-chips] button')]
        .find((b) => b.textContent.includes(label))
        ?.textContent.replace(label, '')
        .trim()
    const rowButton = (label) =>
      [...root.querySelectorAll('[data-row-actions] button')].find((b) =>
        b.textContent.startsWith(label),
      )
    let write
    beforeEach(() => {
      write = deferred()
      state.api.mockImplementation(async (method) =>
        method === 'queue'
          ? QUEUE
          : ['assign', 'transition'].includes(method)
            ? write.promise
            : {},
      )
      state.route.query = { foco: 'GAR-1' }
    })

    it('«Tomar» names me on the row at the tap and moves the counts; its answer is the case, no queue read', async () => {
      mount()
      await flush()
      expect(meta()).toContain('Unassigned')
      expect(chipCount('Unassigned')).toBe('1')
      rowButton('Take the case').click()
      await flush()
      expect(meta()).toContain('Ana')
      expect(meta()).not.toContain('Unassigned')
      expect(chipCount('Unassigned')).toBe('0')
      expect(state.toast.success).not.toHaveBeenCalled()
      write.resolve(view({ assignees: [ANA] }))
      await flush()
      expect(meta()).toContain('Ana')
      expect(state.toast.success.mock.calls.at(-1)[0]).toBe(
        'Case GAR-1 is yours',
      )
      expect(calls('queue')).toHaveLength(1)
    })

    it('«Revisar» takes the row out of «Nuevas» at the tap; the answer keeps it out, no queue read', async () => {
      mount()
      await flush()
      rowButton('Start the review').click()
      await flush()
      expect(root.querySelector('[data-row-key="GAR-1"]')).toBeNull()
      expect(chipCount('Unassigned')).toBe('0')
      expect(chipCount('Overdue')).toBe('2')
      expect(calls('transition')[0]).toMatchObject({
        name: 'GAR-1',
        action: 'Revisar',
      })
      write.resolve(view({ state: 'En revisión' }))
      await flush()
      expect(root.querySelector('[data-row-key="GAR-1"]')).toBeNull()
      expect(state.toast.success.mock.calls.at(-1)[0]).toBe(
        'Case GAR-1 is in review',
      )
      expect(calls('queue')).toHaveLength(1)
    })

    it('a refused «Revisar» puts the row back where it was, with the reason', async () => {
      mount()
      await flush()
      rowButton('Start the review').click()
      await flush()
      expect(root.querySelector('[data-row-key="GAR-1"]')).toBeNull()
      write.reject(
        Object.assign(new Error('transition'), {
          exc_type: 'ValidationError',
          status: 417,
          messages: ['Tu rol no puede mover este caso.'],
        }),
      )
      await flush()
      const rowsNow = [...root.querySelectorAll('[data-row-key]')].map(
        (row) => row.dataset.rowKey,
      )
      expect(rowsNow).toEqual(['GAR-1', 'GAR-2'])
      expect(meta()).toContain('Unassigned')
      expect(chipCount('Unassigned')).toBe('1')
      expect(root.querySelector('[role="alert"]').textContent).toContain(
        'Tu rol no puede mover este caso.',
      )
      expect(state.toast.success).not.toHaveBeenCalled()
    })

    it('a lost answer reads the case before saying anything: a take that landed stays', async () => {
      mount()
      await flush()
      state.api.mockImplementation(async (method) => {
        if (method === 'queue') return QUEUE
        if (method === 'get_claim') return view({ assignees: [ANA] })
        if (method === 'assign')
          throw Object.assign(new Error('assign'), { offline: true })
        return {}
      })
      rowButton('Take the case').click()
      await flush()
      expect(calls('get_claim')).toEqual([{ name: 'GAR-1' }])
      expect(meta()).toContain('Ana')
      expect(root.querySelector('[role="alert"]')).toBeNull()
      expect(state.toast.success.mock.calls.at(-1)[0]).toBe(
        'Case GAR-1 is yours',
      )
    })

    it('a queue read that started before the take ended keeps the row as the tap left it', async () => {
      mount()
      await flush()
      rowButton('Take the case').click()
      await flush()
      // a teammate's change reads the queue while the take is on its way
      state.hub.watches.at(-1).refetch({ full: true, reason: 'change' })
      await flush()
      expect(calls('queue')).toHaveLength(2)
      expect(meta()).toContain('Ana')
      expect(chipCount('Unassigned')).toBe('0')
      write.resolve(view({ assignees: [ANA] }))
      await flush()
      expect(meta()).toContain('Ana')
    })
  })

  describe('a case step and «Tomar» answer at the tap', () => {
    const deferred = () => {
      const out = {}
      out.promise = new Promise((resolve, reject) =>
        Object.assign(out, { resolve, reject }),
      )
      return out
    }
    const ANA = { user: 'ana@example.test', full_name: 'Ana' }
    const T = (action, next_state) => ({
      action,
      next_state,
      needs_details: false,
      needs_note: false,
    })
    const caseView = (extra = {}) => ({
      name: 'GAR-1',
      modified: '2026-12-01 10:00:00.000001',
      state: 'Nueva',
      kind: 'Garantía',
      customer: 'C-1',
      customer_name: 'Cliente GAR-1',
      complaint: 'No carga',
      complaint_date: '2026-12-01',
      item_name: 'Cargador',
      company: 'Tienda',
      against: null,
      outcome: null,
      remedy: null,
      policy: null,
      resolution_details: '',
      sla: null,
      assignees: [],
      timeline: [],
      can_write: true,
      transitions: [T('Revisar', 'En revisión'), T('Cancelar', 'Cancelada')],
      actions_note: null,
      repair: { available: true, warranty_eligible: true },
      supplier: { supplier: null, rma_parts: [], hint: null },
      remedies: null,
      return_review: null,
      can_pick_source: false,
      last_send: null,
      ...extra,
    })
    const REFUSED = () =>
      Object.assign(new Error('transition'), {
        exc_type: 'ValidationError',
        status: 417,
        messages: ['Tu rol no puede mover este caso.'],
      })
    const chip = () =>
      root.querySelector('[data-testid="garantia-status"]')?.textContent.trim()
    const confirm = () =>
      document.querySelector('[data-testid="garantia-transition-confirm"]')
    // the bar's state line: the chip and the kind · number, nothing added
    // while a write saves (on a desk the island follows its width)
    const barMarks = () =>
      root.querySelector('[data-testid="garantia-status"]').parentElement
        .childElementCount
    let write
    // `on` names the case on screen; changing it opens another case in place
    function mountCase(on = ref('GAR-1')) {
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ render: () => h(Garantia, { name: on.value }) })
      app.config.globalProperties.__ = globalThis.__
      app.mount(root)
    }
    async function startReview() {
      mountCase()
      await flush()
      root.querySelector('[data-step="transition:Revisar"]').click()
      await flush()
      confirm().click()
      await flush()
    }
    beforeEach(() => {
      write = deferred()
      state.route.name = 'Garantia'
      state.api.mockImplementation(async (method) => {
        if (method === 'get_claim') return caseView()
        if (['assign', 'transition', 'repair'].includes(method))
          return write.promise
        return {}
      })
    })

    it('«Revisar» closes its sheet and moves the case at the tap; the answer replaces the case with no read', async () => {
      await startReview()
      expect(confirm()).toBeNull()
      expect(chip()).toBe('In review')
      // the old state's steps leave; the next state's come with the answer
      expect(root.querySelector('[data-step^="transition:"]')).toBeNull()
      expect(barMarks()).toBe(2)
      expect(calls('transition')[0]).toMatchObject({
        name: 'GAR-1',
        action: 'Revisar',
        modified: '2026-12-01 10:00:00.000001',
      })
      write.resolve(
        caseView({
          state: 'En revisión',
          transitions: [T('Resolver', 'Resuelta')],
        }),
      )
      await flush()
      expect(chip()).toBe('In review')
      expect(
        root.querySelector('[data-step="transition:Resolver"]'),
      ).toBeTruthy()
      expect(barMarks()).toBe(2)
      expect(calls('get_claim')).toHaveLength(1)
    })

    it('a refused step puts the case back and opens its sheet again with the reason', async () => {
      await startReview()
      expect(chip()).toBe('In review')
      write.reject(REFUSED())
      await flush()
      expect(chip()).toBe('New')
      expect(
        root.querySelector('[data-step="transition:Revisar"]'),
      ).toBeTruthy()
      expect(confirm()).toBeTruthy()
      expect(document.body.textContent).toContain(
        'Tu rol no puede mover este caso.',
      )
    })

    it('a lost answer reads the case first: a step that landed stays, with no refusal', async () => {
      state.api.mockImplementation(async (method) => {
        if (method === 'get_claim')
          return calls('transition').length
            ? caseView({ state: 'En revisión', transitions: [] })
            : caseView()
        if (method === 'transition')
          throw Object.assign(new Error('transition'), { offline: true })
        return {}
      })
      await startReview()
      expect(calls('get_claim')).toHaveLength(2)
      expect(chip()).toBe('In review')
      expect(confirm()).toBeNull()
      expect(root.querySelector('[role="alert"]')).toBeNull()
    })

    it('a step refused after the worker left names the case and offers to open it', async () => {
      await startReview()
      app.unmount()
      app = null
      write.reject(REFUSED())
      await flush()
      expect(state.toast.error).toHaveBeenCalledWith(
        'GAR-1: Tu rol no puede mover este caso.',
        expect.objectContaining({
          action: expect.objectContaining({ label: 'Open case' }),
        }),
      )
    })

    it('«Tomar» (T) names me on the case at the tap; «Deshacer» once it is saved', async () => {
      mountCase()
      await flush()
      const assigned = () => root.querySelector('aside button').textContent
      expect(assigned()).toContain('Nobody yet')
      const marks = barMarks()
      press('t')
      await flush()
      expect(assigned()).toContain('Ana')
      expect(barMarks()).toBe(marks)
      expect(state.toast.success).not.toHaveBeenCalled()
      write.resolve(caseView({ assignees: [ANA] }))
      await flush()
      expect(assigned()).toContain('Ana')
      expect(barMarks()).toBe(marks)
      expect(state.toast.success.mock.calls.at(-1)[0]).toBe(
        'Case GAR-1 is yours',
      )
      expect(calls('get_claim')).toHaveLength(1)
    })

    it('a refused «Tomar» takes my name off again with the reason', async () => {
      mountCase()
      await flush()
      press('t')
      await flush()
      expect(root.querySelector('aside button').textContent).toContain('Ana')
      write.reject(
        Object.assign(new Error('assign'), {
          exc_type: 'PermissionError',
          status: 403,
          messages: ['Ana no puede atender este caso.'],
        }),
      )
      await flush()
      expect(root.querySelector('aside button').textContent).toContain(
        'Nobody yet',
      )
      expect(root.querySelector('[role="alert"]').textContent).toContain(
        'Ana no puede atender este caso.',
      )
    })

    it('«Reparar» still waits for the server: the sheet stays open and the case as it was', async () => {
      mountCase()
      await flush()
      root.querySelector('[data-step="repair"]').click()
      await flush()
      const receive = [
        ...document.querySelectorAll('[data-ui-sheet] button'),
      ].find((b) => b.textContent.includes('Receive in Taller'))
      receive.click()
      await flush()
      expect(calls('repair')).toHaveLength(1)
      expect(receive.disabled).toBe(true)
      expect(chip()).toBe('New')
      write.reject(REFUSED())
      await flush()
      expect(receive.disabled).toBe(false)
      expect(document.body.textContent).toContain(
        'Tu rol no puede mover este caso.',
      )
    })

    it('the step row keeps its places while a step is on its way; the answer fills them in one change', async () => {
      mountCase()
      await flush()
      const next = () => root.querySelector('[data-testid="garantia-next"]')
      const place = (key) =>
        [...next().children].indexOf(
          root.querySelector(`[data-step="${key}"]`)?.parentElement,
        )
      const before = place('assign')
      expect(before).toBeGreaterThan(0)
      const more = [...next().children].indexOf(
        root.querySelector('[data-testid="garantia-more"]'),
      )
      root.querySelector('[data-step="transition:Revisar"]').click()
      await flush()
      confirm().click()
      await flush()
      expect(place('assign')).toBe(before)
      expect(
        [...next().children].indexOf(
          root.querySelector('[data-testid="garantia-more"]'),
        ),
      ).toBe(more)
      expect(next().getAttribute('aria-busy')).toBe('true')
      expect(root.querySelector('[data-step^="transition:"]')).toBeNull()
      const empty = [...next().children].filter((spot) =>
        spot.classList.contains('invisible'),
      )
      expect(empty).toHaveLength(2)
      for (const spot of empty) expect(spot.hasAttribute('inert')).toBe(true)
      write.resolve(
        caseView({
          state: 'En revisión',
          transitions: [T('Resolver', 'Resuelta'), T('Cancelar', 'Cancelada')],
        }),
      )
      await flush()
      expect(next().getAttribute('aria-busy')).toBeNull()
      expect(next().querySelector('.invisible')).toBeNull()
      expect(
        root.querySelector('[data-step="transition:Resolver"]'),
      ).toBeTruthy()
    })

    it('«Enlazar devolución» tapped while a step saves goes after its answer, with the case it answered', async () => {
      const RETURN = {
        doctype: 'POS Invoice',
        name: 'RET-1',
        total: -150,
        currency: 'MXN',
      }
      const withReturn = (extra = {}) =>
        caseView({
          repair: { available: false, hidden: true },
          remedies: { refund: { available: true, returns: [RETURN] } },
          ...extra,
        })
      state.api.mockImplementation(async (method) => {
        if (method === 'get_claim') return withReturn()
        if (method === 'transition') return write.promise
        if (method === 'link_outcome')
          return withReturn({
            state: 'En revisión',
            modified: '2026-12-01 10:00:09.000001',
          })
        return {}
      })
      mountCase()
      await flush()
      root.querySelector('[data-step="transition:Revisar"]').click()
      await flush()
      confirm().click()
      await flush()
      const link = root.querySelector('[data-step="return:RET-1"]')
      link.click()
      await flush()
      expect(calls('link_outcome')).toEqual([])
      expect(link.disabled).toBe(true)
      write.resolve(
        withReturn({
          state: 'En revisión',
          modified: '2026-12-01 10:00:05.000001',
          transitions: [T('Resolver', 'Resuelta')],
        }),
      )
      await flush()
      expect(calls('link_outcome')).toEqual([
        {
          name: 'GAR-1',
          outcome_doctype: 'POS Invoice',
          outcome_name: 'RET-1',
          modified: '2026-12-01 10:00:05.000001',
        },
      ])
    })

    it('a money step the answered case no longer offers is not sent, and the page says why', async () => {
      const credit = () =>
        [...root.querySelectorAll('button')].find((b) =>
          b.textContent.includes('Supplier credited it'),
        )
      const withSupplier = (extra = {}) =>
        caseView({
          state: 'Con proveedor',
          repair: { available: false, hidden: true },
          supplier: { supplier: 'SUP-1', rma_parts: [], hint: null },
          remedies: {
            rma: { moved: 'STE-1', warehouse: 'RMA' },
            supplier_return: {
              available: true,
              purchases: [{ name: 'PR-1', supplier_name: 'Prov' }],
            },
          },
          transitions: [T('Respuesta del proveedor', 'En revisión')],
          ...extra,
        })
      state.api.mockImplementation(async (method) => {
        if (method === 'get_claim') return withSupplier()
        if (method === 'transition') return write.promise
        return {}
      })
      mountCase()
      await flush()
      const button = credit()
      expect(button).toBeTruthy()
      root
        .querySelector('[data-step="transition:Respuesta del proveedor"]')
        .click()
      await flush()
      confirm().click()
      // the credit was tapped just before the sheet's step painted
      button.click()
      await flush()
      // out of «Con proveedor» the supplier's credit leaves with the step
      expect(credit()).toBeUndefined()
      write.resolve(
        withSupplier({
          state: 'En revisión',
          remedies: { rma: { moved: 'STE-1', warehouse: 'RMA' } },
          transitions: [],
        }),
      )
      await flush()
      expect(calls('transition')).toHaveLength(1)
      expect(calls('doco.garantias.sales.supplier_return')).toEqual([])
      expect(root.querySelector('[role="alert"]').textContent).toContain(
        'The case changed: this step is not available now.',
      )
    })

    it('«Reparar» tapped while a step saves, on a case that then no longer offers it: nothing sent, the sheet stays with why', async () => {
      mountCase()
      await flush()
      root.querySelector('[data-step="transition:Revisar"]').click()
      await flush()
      confirm().click()
      await flush()
      root.querySelector('[data-step="repair"]').click()
      await flush()
      const receive = [
        ...document.querySelectorAll('[data-ui-sheet] button'),
      ].find((b) => b.textContent.includes('Receive in Taller'))
      receive.click()
      await flush()
      expect(receive.disabled).toBe(true)
      write.resolve(
        caseView({
          state: 'En revisión',
          repair: { available: false, reason: 'Ya hay una orden abierta.' },
          transitions: [],
        }),
      )
      await flush()
      expect(calls('repair')).toEqual([])
      expect(receive.isConnected).toBe(true)
      expect(receive.disabled).toBe(false)
      expect(document.querySelector('[data-ui-sheet]').textContent).toContain(
        'The case changed: this step is not available now.',
      )
    })

    it('a step refused on another case does not drop a refund waiting on this one', async () => {
      const on = ref('GAR-1')
      const refundable = (name) =>
        caseView({
          name,
          repair: { available: false, hidden: true },
          remedies: { refund: { available: true, returns: [] } },
        })
      state.api.mockImplementation(async (method, args) => {
        if (method === 'get_claim') return refundable(args.name)
        if (method === 'transition') return write.promise
        if (method === 'doco.garantias.sales.start_refund')
          return { claim: refundable(args.name), url: '#pos' }
        return {}
      })
      mountCase(on)
      await flush()
      root.querySelector('[data-step="transition:Revisar"]').click()
      await flush()
      confirm().click()
      await flush()
      on.value = 'GAR-2'
      await flush()
      root.querySelector('[data-step="refund"]').click()
      await flush()
      expect(calls('doco.garantias.sales.start_refund')).toEqual([])
      write.reject(REFUSED())
      await flush()
      expect(state.toast.error).toHaveBeenCalledWith(
        'GAR-1: Tu rol no puede mover este caso.',
        expect.anything(),
      )
      expect(calls('doco.garantias.sales.start_refund')).toEqual([
        { name: 'GAR-2', modified: '2026-12-01 10:00:00.000001' },
      ])
    })

    it('«Reembolso en caja» that waited for a refused step is not sent; the step says why', async () => {
      state.api.mockImplementation(async (method) => {
        if (method === 'get_claim')
          return caseView({
            repair: { available: false, hidden: true },
            remedies: { refund: { available: true, returns: [] } },
          })
        if (method === 'transition') return write.promise
        return {}
      })
      mountCase()
      await flush()
      root.querySelector('[data-step="transition:Revisar"]').click()
      await flush()
      confirm().click()
      await flush()
      root.querySelector('[data-step="refund"]').click()
      await flush()
      write.reject(REFUSED())
      await flush()
      expect(calls('doco.garantias.sales.start_refund')).toEqual([])
      expect(chip()).toBe('New')
      expect(confirm()).toBeTruthy()
      expect(document.body.textContent).toContain(
        'Tu rol no puede mover este caso.',
      )
      expect(root.querySelector('[data-step="refund"]').disabled).toBe(false)
    })

    it('a second tap on the closing sheet sends no second step', async () => {
      mountCase()
      await flush()
      root.querySelector('[data-step="transition:Revisar"]').click()
      await flush()
      const button = confirm()
      button.click()
      button.click()
      write.resolve(caseView({ state: 'En revisión', transitions: [] }))
      await flush()
      expect(calls('transition')).toHaveLength(1)
    })

    it('a «Tomar» still saving on the last case does not stop this one hearing a teammate', async () => {
      const on = ref('GAR-1')
      state.api.mockImplementation(async (method, args) => {
        if (method === 'get_claim') return caseView({ name: args.name })
        if (method === 'assign') return write.promise
        return {}
      })
      mountCase(on)
      await flush()
      press('t')
      await flush()
      on.value = 'GAR-2'
      await flush()
      expect(calls('get_claim')).toHaveLength(2)
      state.hub.watches.at(-1).refetch({ full: false, names: ['GAR-2'] })
      await flush()
      expect(calls('get_claim')).toHaveLength(3)
      write.resolve(caseView({ assignees: [ANA] }))
      await flush()
    })

    it('after a step, a teammate’s change to the case is read again', async () => {
      await startReview()
      write.resolve(caseView({ state: 'En revisión', transitions: [] }))
      await flush()
      expect(calls('get_claim')).toHaveLength(1)
      state.hub.watches.at(-1).refetch({ full: false, names: ['GAR-1'] })
      await flush()
      expect(calls('get_claim')).toHaveLength(2)
    })
  })

  describe('a hand-off brings its way back', () => {
    const back = '/posapp/returns/SINV-1'
    const saved = () => {
      state.newDialog.emit('update:modelValue', false)
      state.newDialog.emit('created', 'GAR-9')
    }
    it('keeps return_to in the URL while the case is written, and the saved case carries it', async () => {
      state.route.query = {
        create: '1',
        serial_no: 'SN-1',
        return_to: back,
        return_label: 'Caja',
      }
      mount()
      await flush()
      expect(root.querySelector('[data-sheet="new"]')).not.toBeNull()
      expect(state.route.query).toEqual({
        return_to: back,
        return_label: 'Caja',
      })
      saved()
      await flush()
      expect(state.router.push).toHaveBeenCalledWith({
        name: 'Garantia',
        params: { name: 'GAR-9' },
        query: { return_to: back, return_label: 'Caja' },
      })
      expect(state.router.replace).toHaveBeenCalledTimes(1)
    })
    it('a reload between opening the dialog and saving still returns to the register', async () => {
      state.route.query = { return_to: back }
      mount()
      await flush()
      expect(root.querySelector('[data-sheet="new"]')).toBeNull()
      const button = [...root.querySelectorAll('button')].find(
        (b) => b.textContent === 'New case',
      )
      button.click()
      await flush()
      expect(root.querySelector('[data-sheet="new"]')).not.toBeNull()
      saved()
      await flush()
      expect(state.router.push).toHaveBeenCalledWith({
        name: 'Garantia',
        params: { name: 'GAR-9' },
        query: { return_to: back },
      })
    })
    it('closing the dialog without a case drops the way back', async () => {
      state.route.query = { create: '1', return_to: back, return_label: 'Caja' }
      mount()
      await flush()
      state.newDialog.emit('update:modelValue', false)
      await flush()
      expect(state.route.query).toEqual({})
      expect(state.router.push).not.toHaveBeenCalled()
    })
  })

  describe('the shop manual for this screen', () => {
    const manual = () => root.querySelector('a[href^="/crm/manual"]')
    const withArticles = (count) =>
      state.api.mockImplementation(async (method) => {
        if (method === 'queue') return QUEUE
        if (method === 'doco.manual.api.for_place') return { count }
        return {}
      })
    it('links «Shop manual» with the way back once the manual has an article for Garantías', async () => {
      withArticles(2)
      mount()
      await flush()
      const link = manual()
      expect(link.textContent).toContain('Shop manual')
      const url = new URL(link.getAttribute('href'), 'http://shop')
      expect(url.pathname).toBe('/crm/manual')
      expect(url.searchParams.get('lugar')).toBe('garantias')
      expect(url.searchParams.get('return_to')).toBe('/crm/garantias')
      expect(url.searchParams.get('return_label')).toBe('Garantías')
      expect(calls('doco.manual.api.for_place')).toEqual([
        { place: 'garantias' },
      ])
      link.click()
      expect(state.router.push).toHaveBeenCalledWith(
        expect.stringMatching(/^\/manual\?lugar=garantias&/),
      )
    })
    it('shows nothing without an article, and nothing when the manual refuses the reader', async () => {
      withArticles(0)
      mount()
      await flush()
      expect(manual()).toBeNull()
      app.unmount()
      root.remove()
      state.actual.manualPlace.value = null
      state.api.mockImplementation(async (method) => {
        if (method === 'queue') return QUEUE
        throw new Error('refused')
      })
      mount()
      await flush()
      expect(manual()).toBeNull()
    })
    it('on a phone the app bar carries it as an icon named for the reader', async () => {
      state.mobile.value = true
      withArticles(1)
      mount()
      await flush()
      expect(manual().getAttribute('aria-label')).toBe('Shop manual')
    })
  })

  describe('Garantías helpdesk rules, pure parts', () => {
    it('reads the list from the URL; a closed list has no attention chip', () => {
      expect(
        queueState({ segment: 'mis-casos', chip: 'vencidas', foco: 'G' }),
      ).toMatchObject({ segment: 'mis-casos', chip: 'vencidas', foco: 'G' })
      expect(queueState({ segment: 'cerradas', chip: 'vencidas' }).chip).toBe(
        '',
      )
      expect(queueState({ chip: 'otra' }).chip).toBe('')
      expect(listMemoryKey({ foco: 'A' })).toBe(listMemoryKey({ foco: 'B' }))
    })

    it('says age and next step in words', () => {
      expect(ageLabel(0)).toBe('Opened today')
      expect(ageLabel(1)).toBe('Open 1 day')
      expect(ageLabel(9)).toBe('Open 9 days')
      expect(ageLabel(null)).toBe('')
      expect(
        nextStepLabel({ next: 'follow_remedy', remedy: 'Reparación' }),
      ).toBe('Next: follow the repair in Taller')
      expect(nextStepLabel({ next: 'follow_remedy', remedy: 'x' })).toBe(
        'Next: follow the remedy chosen',
      )
      expect(nextStepLabel({ next: null })).toBe('')
    })

    it('assigns only open cases and says why the rest are left out', () => {
      expect(caseStep(claim('A', { state: 'Resuelta' }), 'assign').kind).toBe(
        'closed',
      )
      const plan = bulkAssignPlan([
        claim('A'),
        claim('B', { state: 'Cancelada' }),
      ])
      expect(plan.ready.map((r) => r.name)).toEqual(['A'])
      expect(plan.skipped.map((s) => s.row.name)).toEqual(['B'])
    })

    it('never claims a reserved combo or a global key', () => {
      const globalKeys = new Set(
        KEYMAP.filter((s) => s.context === 'global').flatMap((s) => s.keys),
      )
      const listOnly = new Set(
        KEYMAP.filter((s) => s.context === 'list').flatMap((s) => s.keys),
      )
      for (const s of [...queueShortcuts(), ...recordShortcuts()].filter(
        (s) => s.id !== 'garantias.back',
      ))
        for (const combo of s.keys) {
          expect(RESERVED_COMBOS).not.toContain(combo)
          expect(globalKeys.has(combo)).toBe(false)
          expect(listOnly.has(combo)).toBe(false)
        }
      for (const s of queueShortcuts())
        for (const combo of s.keys) expect(QUEUE_KEYS[combo]).toBeTruthy()
      for (const s of recordShortcuts())
        for (const combo of s.keys) expect(RECORD_KEYS[combo]).toBeTruthy()
    })
  })
})
