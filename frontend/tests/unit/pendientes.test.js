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
  boardColumn,
  countText,
  datePresets,
  dueText,
  legacyTasksRoute,
  notesView,
  parseQuery,
  pendienteError,
  pendienteRoute,
  queueArgs,
  referenceTarget,
  segmentEntries,
  sourceFromSlug,
  toQuery,
} from '@/composables/usePendientes'
import { isNeutralModule, shellBoot } from '@/composables/muelleShell'
import { usePendienteActions } from '@/composables/usePendienteActions'
import { createApp, h, nextTick, reactive } from 'vue'
import { call } from 'frappe-ui'
import DayPeek from '@/components/pendientes/DayPeek.vue'
import { freeHours, peekItems } from '@/components/pendientes/dayPeek'
import { isBar } from '@/components/agenda/agendaGrid'
import { taskToEvent } from '@/composables/useAgenda'
import PendienteRow from '@/components/pendientes/PendienteRow.vue'
import PendientesBoard from '@/components/pendientes/PendientesBoard.vue'
import CreateDialog from '@/components/pendientes/CreateDialog.vue'
import CompleteDialog from '@/components/pendientes/CompleteDialog.vue'
import RecordPendientes from '@/components/pendientes/RecordPendientes.vue'
import { useStubs } from './helpers/mockSwitch.js'
import {
  ENCARGO_ACTION,
  WAITING_MS,
  WORKING_MS,
  continueMuelle,
  handToMuelle,
  muelleBeat,
  muelleChip,
  muelleLine,
  muelleOpen,
} from '@/components/pendientes/pendienteMuelle'
import PendienteMuelleDoor from '@/components/pendientes/PendienteMuelleDoor.vue'
import PendienteMuelleStatus from '@/components/pendientes/PendienteMuelleStatus.vue'
import { assistantOn } from '@/components/assistant/assistantDoor'
import Proyecto from '@/pages/Proyecto.vue'
import Proyectos from '@/pages/Proyectos.vue'
import Pendientes from '@/pages/Pendientes.vue'
import Pendiente from '@/pages/Pendiente.vue'
import PendienteDetail from '@/components/pendientes/PendienteDetail.vue'
import QuickAdd from '@/components/pendientes/QuickAdd.vue'
import ApprovalAsk from '@/components/pendientes/ApprovalAsk.vue'
import {
  SCOPES as PROYECTOS_SCOPES,
  normalizeScope,
} from '@/composables/useProyectos'

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Button',
    'Dialog',
    'Dropdown',
    'FormControl',
    'call',
    'createResource',
    'getConfig',
    'setConfig',
    'toast',
  ])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      pendienteDayPeek: () => ({ call: vi.fn() }),
      pendienteRow: async () => {
        const { h } = await import('vue')
        return {
          Button: {
            props: ['icon'],
            setup:
              (_p, { attrs }) =>
              () =>
                h('button', attrs),
          },
          Dropdown: {
            setup:
              (_p, { slots }) =>
              () =>
                h('div', { 'data-menu': '' }, slots.default?.()),
          },
          FeatherIcon: { render: () => null },
        }
      },
      pendientesBoard: async () => {
        const { h } = await import('vue')
        return {
          Button: {
            props: ['ariaLabel'],
            setup: (props) => () =>
              h('button', { 'aria-label': props.ariaLabel }),
          },
          // The menu's options as plain buttons, so a test can choose one.
          Dropdown: {
            props: ['options'],
            setup:
              (props, { slots }) =>
              () =>
                h('div', [
                  slots.default?.(),
                  ...(props.options || []).map((option) =>
                    h(
                      'button',
                      { 'data-option': option.label, onClick: option.onClick },
                      option.label,
                    ),
                  ),
                ]),
          },
        }
      },
      pendientesFollow: async () => {
        const { h } = await import('vue')
        return {
          Button: {
            props: ['label', 'disabled', 'loading', 'variant', 'type', 'form'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  {
                    type: props.type || 'button',
                    disabled: !!props.disabled,
                    'data-label': props.label,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
          // A textarea that answers every keystroke, like frappe-ui's own.
          FormControl: {
            props: ['modelValue', 'type', 'label'],
            emits: ['update:modelValue'],
            setup:
              (props, { emit }) =>
              () =>
                h('textarea', {
                  'data-control': props.label,
                  value: props.modelValue,
                  onInput: (event) =>
                    emit('update:modelValue', event.target.value),
                }),
          },
          FeatherIcon: { render: () => null },
          toast: state.toast,
          call: vi.fn(async () => []),
        }
      },
      pendienteMuelle: async () => {
        const { h } = await import('vue')
        return {
          Button: {
            props: ['label', 'disabled', 'loading', 'variant', 'icon'],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    'data-testid': attrs['data-testid'],
                    disabled: !!props.disabled,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
          // The menu's options as plain buttons, so a test can choose one.
          Dropdown: {
            props: ['options'],
            setup:
              (props, { slots }) =>
              () =>
                h('div', [
                  slots.default?.(),
                  ...(props.options || []).map((option) =>
                    h(
                      'button',
                      { 'data-option': option.label, onClick: option.onClick },
                      option.label,
                    ),
                  ),
                ]),
          },
          call: vi.fn(async () => ({})),
        }
      },
      completeDialog: async () => {
        const { h } = await import('vue')
        return {
          Button: {
            props: ['label', 'type'],
            setup: (props) => () =>
              h('button', { type: props.type || 'button' }, props.label),
          },
          Dialog: {
            props: ['modelValue', 'title'],
            setup:
              (props, { slots }) =>
              () =>
                props.modelValue
                  ? h('div', [slots.default?.(), slots.actions?.()])
                  : null,
          },
          // A checkbox, a select with its options, or a text box.
          FormControl: {
            props: ['modelValue', 'type', 'label', 'options'],
            emits: ['update:modelValue'],
            setup:
              (props, { emit }) =>
              () =>
                props.type === 'checkbox'
                  ? h('input', {
                      type: 'checkbox',
                      'data-control': props.label,
                      checked: !!props.modelValue,
                      onChange: (event) =>
                        emit('update:modelValue', event.target.checked),
                    })
                  : props.type === 'select'
                    ? h(
                        'select',
                        { 'data-control': props.label },
                        (props.options || []).map((option) =>
                          h('option', { value: option.value }, option.label),
                        ),
                      )
                    : h('textarea', {
                        'data-control': props.label,
                        value: props.modelValue,
                        onInput: (event) =>
                          emit('update:modelValue', event.target.value),
                      }),
          },
          FeatherIcon: { render: () => null },
          toast: state.toast,
          call: vi.fn(async () => ({})),
        }
      },
      proyecto: async () => {
        const { h } = await import('vue')
        return {
          Button: {
            props: ['label', 'disabled', 'loading', 'variant', 'icon', 'type'],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    type: props.type || 'button',
                    disabled: !!props.disabled,
                    'aria-label': attrs['aria-label'],
                    'data-variant': props.variant || 'subtle',
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
          // The menu's options as plain buttons, so a test can choose one.
          Dropdown: {
            props: ['options'],
            setup:
              (props, { slots }) =>
              () =>
                h('div', [
                  slots.default?.(),
                  ...(props.options || []).map((option) =>
                    h(
                      'button',
                      { 'data-option': option.label, onClick: option.onClick },
                      option.label,
                    ),
                  ),
                ]),
          },
          Dialog: {
            props: ['modelValue', 'title'],
            setup:
              (props, { slots }) =>
              () =>
                props.modelValue
                  ? h('div', { 'data-dialog': props.title }, [
                      slots.default?.(),
                    ])
                  : null,
          },
          // A text box that answers keystrokes (the dialog's «¿Qué sigue?»).
          FormControl: {
            props: ['modelValue', 'type', 'label'],
            emits: ['update:modelValue'],
            setup:
              (props, { emit }) =>
              () =>
                props.type === 'checkbox'
                  ? null
                  : h('textarea', {
                      'data-control': props.label,
                      value: props.modelValue,
                      onInput: (event) =>
                        emit('update:modelValue', event.target.value),
                    }),
          },
          FeatherIcon: { render: () => null },
          toast: state.toast,
          call: (...args) => state.call(...args),
        }
      },
    },
    () => base,
  )
})

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      pendienteRow: async () => {
        const { h } = await import('vue')
        return {
          RouterLink: {
            props: ['to'],
            setup:
              (_p, { slots, attrs }) =>
              () =>
                h('a', attrs, slots.default?.()),
          },
        }
      },
      pendientesFollow: () => ({
        useRoute: () => ({ fullPath: '/contactos/ana', params: {}, query: {} }),
        useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
      }),
      proyecto: async () => {
        const { h } = await import('vue')
        return {
          useRoute: () => state.route,
          useRouter: () => state.router,
          onBeforeRouteLeave: () => {},
          RouterLink: {
            props: ['to'],
            setup:
              (_p, { slots, attrs }) =>
              () =>
                h('a', attrs, slots.default?.()),
          },
        }
      },
    },
    importOriginal,
  ),
)

const state = vi.hoisted(() => ({
  api: vi.fn(),
  call: vi.fn(),
  aprobaciones: vi.fn(),
  prepare: vi.fn(async (file) => file),
  upload: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  route: { fullPath: '/proyectos/PROJ-1', params: {}, query: {} },
  router: { push: vi.fn(), replace: vi.fn() },
}))

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  const plain = { render: () => null }
  return {
    BottomSheet: {
      props: ['open'],
      setup:
        (props, { slots }) =>
        () =>
          props.open ? h('div', [slots.default?.(), slots.actions?.()]) : null,
    },
    AppBar: {
      props: [
        'title',
        'context',
        'back',
        'backLabel',
        'scopes',
        'scope',
        'searchable',
        'bell',
      ],
      setup:
        (props, { slots }) =>
        () =>
          h(
            'header',
            {
              'data-appbar': '',
              'data-scopes': (props.scopes || []).map((s) => s.value).join(','),
            },
            [
              h('span', { 'data-appbar-title': '' }, props.title),
              slots.actions
                ? h('div', { 'data-appbar-actions': '' }, slots.actions())
                : null,
              slots.summary
                ? h('div', { 'data-appbar-summary': '' }, slots.summary())
                : null,
            ],
          ),
    },
    EmptyState: {
      props: ['title', 'message', 'state', 'action'],
      setup: (props) => () =>
        h(
          'p',
          { 'data-empty': props.state || 'empty' },
          [props.title, props.message].filter(Boolean).join(' '),
        ),
    },
    PaneState: {
      props: ['title', 'message', 'state'],
      setup: (props) => () =>
        h(
          'div',
          { 'data-pane-state': props.state },
          [props.title, props.message].filter(Boolean).join(' '),
        ),
    },
    ExpandTransition: {
      setup:
        (_p, { slots }) =>
        () =>
          slots.default?.(),
    },
    Fab: {
      props: ['label', 'icon', 'dock', 'disabled'],
      emits: ['click'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h(
            'button',
            {
              type: 'button',
              disabled: !!props.disabled,
              'data-ui-fab': '',
              'data-dock': props.dock || 'icon',
              'data-icon': props.icon || '',
              'data-testid': attrs['data-testid'],
              onClick: () => emit('click'),
            },
            props.label,
          ),
    },
    FilterChips: {
      props: ['chips', 'modelValue', 'filtersCount', 'label'],
      emits: ['update:modelValue', 'clear-filters'],
      setup:
        (props, { emit, slots }) =>
        () =>
          h('div', { 'data-ui-filter-chips': '' }, [
            slots.filters
              ? h(
                  'button',
                  {
                    type: 'button',
                    'data-ui-filters-chip': '',
                    'data-filters-count': String(props.filtersCount || 0),
                  },
                  'Filters',
                )
              : null,
            ...(props.chips || []).map((chip) =>
              h(
                'button',
                {
                  type: 'button',
                  'data-chip': chip.value,
                  'aria-pressed': String(props.modelValue === chip.value),
                  onClick: () => emit('update:modelValue', chip.value),
                },
                chip.count ? `${chip.label} ${chip.count}` : chip.label,
              ),
            ),
          ]),
    },
    ListRow: {
      props: ['title', 'meta', 'to'],
      setup:
        (props, { slots }) =>
        () =>
          h('div', { 'data-list-row': '' }, [
            h('span', props.title),
            slots.subtitle ? slots.subtitle() : null,
            props.meta ? h('span', props.meta) : null,
          ]),
    },
    Segmented: plain,
    StatusChip: {
      props: ['label', 'tone'],
      setup: (props) => () =>
        h(
          'span',
          { 'data-ui-status': '', 'data-tone': props.tone || 'neutral' },
          props.label,
        ),
    },
    chipClass: (on = false) => (on ? 'ui-chip ui-chip-on' : 'ui-chip'),
  }
})

vi.mock('@/composables/useAprobaciones', async (importOriginal) => ({
  ...(await importOriginal()),
  aprobacionesApi: (...args) => state.aprobaciones(...args),
}))

vi.mock('@/components/ui/imageFiles', async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    prepareImage: (...args) => state.prepare(...args),
  }
})

vi.mock('@/documentos/tools', async (importOriginal) => ({
  ...(await importOriginal()),
  uploadAttachment: (...args) => state.upload(...args),
}))

vi.mock('@/documentos/api', async (importOriginal) => ({
  ...(await importOriginal()),
  docApi: vi.fn(async () => ({
    events: [],
    assigned: [],
    attachments: [],
    tags: [],
    shared: [],
    can: { tag: true, share: true, email: false },
  })),
}))

vi.mock('@/components/correo/correo', async (importOriginal) => ({
  ...(await importOriginal()),
  hilo: vi.fn(async () => ({ correos: [], puede_enviar: false })),
}))

vi.mock('@/components/ui/MediaViewer.vue', async () => {
  const { h } = await import('vue')
  return {
    __esModule: true,
    default: {
      props: ['open', 'index', 'items', 'title'],
      emits: ['update:open', 'update:index'],
      setup: (props) => () =>
        props.open
          ? h('div', {
              'data-ui-viewer': '',
              'data-viewer-index': String(props.index),
              'data-viewer-url': props.items?.[props.index]?.url || '',
            })
          : null,
    },
  }
})

// DateField stand-in: an input per mode that emits the stored form directly.
vi.mock('@/components/ui/DateField.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['modelValue', 'mode', 'label'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h('input', {
            'data-date-field': props.mode,
            value: props.modelValue,
            onInput: (event) => emit('update:modelValue', event.target.value),
          }),
    },
  }
})

vi.mock('@/composables/usePendientes', async (importOriginal) => ({
  ...(await importOriginal()),
  pendientesApi: (...args) => state.api(...args),
}))

// The real drag; the spec keeps the page's drop handler to drop a row by hand.
const drops = vi.hoisted(() => [])
vi.mock('@/composables/useReorder', async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    useReorder: (container, options = {}) => {
      drops.push(options.onDrop)
      return real.useReorder(container, options)
    },
  }
})

// The Pendientes page on its own: the shell's frame and boot read are not here.
vi.mock('@/components/shell/ModuleLayout.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: { aside: { type: Boolean, default: true }, title: String },
      setup:
        (props, { slots }) =>
        () =>
          h(
            'div',
            { 'data-module-layout': '', 'data-aside': String(props.aside) },
            slots.default?.(),
          ),
    },
  }
})
vi.mock('@/composables/muelleShell', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, loadShell: async () => actual.shellBoot.value }
})

describe('pendientes', () => {
  beforeAll(() => useStubs('pendientes'))

  describe('Pendientes URL state', () => {
    it('round-trips list state and drops defaults', () => {
      const state = parseQuery({
        segment: 'today',
        q: ' cotización ',
        source: 'CRM Task',
        priority: 'High',
        from: '2026-10-01',
        to: '2026-10-07',
      })
      expect(state).toEqual({
        segment: 'today',
        q: 'cotización',
        source: 'CRM Task',
        priority: 'High',
        from: '2026-10-01',
        to: '2026-10-07',
      })
      expect(toQuery(state)).toEqual({
        segment: 'today',
        q: 'cotización',
        source: 'CRM Task',
        priority: 'High',
        from: '2026-10-01',
        to: '2026-10-07',
      })
      expect(toQuery(parseQuery({}))).toEqual({})
      // The desktop board is part of the list state; approvals have none.
      expect(
        toQuery(parseQuery({ segment: 'delegated', view: 'board' })),
      ).toEqual({ segment: 'delegated', view: 'board' })
      expect(parseQuery({ segment: 'approve', view: 'board' }).view).toBe(
        undefined,
      )
    })
    it('rejects unknown segments, sources and malformed dates', () => {
      expect(
        parseQuery({
          segment: 'everything',
          source: 'Event',
          priority: 'Urgent',
          from: '01/10/2026',
          q: ['a'],
        }),
      ).toEqual({
        segment: 'mine',
        q: '',
        source: 'all',
        priority: '',
        from: '',
        to: '',
      })
    })
    it('maps state to the queue service arguments', () => {
      expect(queueArgs(parseQuery({ segment: 'done', q: 'x' }), 30)).toEqual({
        segment: 'done',
        search: 'x',
        source: 'all',
        priority: '',
        date_from: '',
        date_to: '',
        start: 30,
        page_length: 30,
      })
    })
    it("narrows other people's work to one person, and nothing else", () => {
      const team = parseQuery({ segment: 'team', person: ' ana@shop.test ' })
      expect(team.person).toBe('ana@shop.test')
      expect(toQuery(team)).toEqual({
        segment: 'team',
        person: 'ana@shop.test',
      })
      expect(queueArgs(team)).toMatchObject({
        segment: 'team',
        assignee: 'ana@shop.test',
      })
      expect(
        queueArgs(
          parseQuery({ segment: 'delegated', person: 'ana@shop.test' }),
        ),
      ).toMatchObject({ assignee: 'ana@shop.test' })
      // My own lists have no person: an old link drops it.
      const mine = parseQuery({ segment: 'mine', person: 'ana@shop.test' })
      expect(mine.person).toBe(undefined)
      expect(queueArgs(mine)).not.toHaveProperty('assignee')
      expect(toQuery({ ...team, segment: 'done' })).toEqual({ segment: 'done' })
    })
    it('hides the sales team list without CRM task access', () => {
      expect(segmentEntries().map((e) => e.value)).not.toContain('team')
      expect(segmentEntries({ team: true }).map((e) => e.value)).toContain(
        'team',
      )
    })
  })

  describe('Pendientes routes', () => {
    it('redirects both CRM task lists into Pendientes', () => {
      expect(legacyTasksRoute({ path: '/tasks', query: {} })).toEqual({
        name: 'Pendientes',
        query: {},
      })
      expect(
        legacyTasksRoute({ path: '/tasks/view/kanban', query: { view: 'V' } }),
      ).toEqual({ name: 'Pendientes', query: { segment: 'team' } })
    })
    it('opens the linked CRM Task a legacy link selected, keeping its scope', () => {
      // LinkedDocsListView still links /crm/tasks/view?open=<task>.
      expect(
        legacyTasksRoute({ path: '/tasks/view', query: { open: '73' } }),
      ).toEqual({
        name: 'Pendiente',
        params: { source: 'crm-task', name: '73' },
        query: { list: 'segment=team' },
      })
      expect(
        legacyTasksRoute({ path: '/tasks', query: { open: '9' } }),
      ).toEqual({
        name: 'Pendiente',
        params: { source: 'crm-task', name: '9' },
        query: {},
      })
      expect(
        legacyTasksRoute({ path: '/tasks/view', query: { open: '../x' } }),
      ).toEqual({ name: 'Pendientes', query: { segment: 'team' } })
    })
    it('keeps the native source in the record URL', () => {
      expect(
        pendienteRoute({ doctype: 'CRM Task', name: 42 }, { list: 'q=a' }),
      ).toEqual({
        name: 'Pendiente',
        params: { source: 'crm-task', name: '42' },
        query: { list: 'q=a' },
      })
      expect(sourceFromSlug('todo')).toBe('ToDo')
      expect(sourceFromSlug('event')).toBeUndefined()
    })
    it('opens linked records in their owning module', () => {
      expect(
        referenceTarget({ reference_type: 'Customer', reference_name: 'C 1' }),
      ).toEqual({
        to: { name: 'Contacto', params: { source: 'customer', name: 'C 1' } },
      })
      expect(
        referenceTarget({ reference_type: 'CRM Deal', reference_name: 'D-1' }),
      ).toEqual({ to: { name: 'Deal 360', params: { dealId: 'D-1' } } })
      expect(
        referenceTarget({
          reference_type: 'Sales Invoice',
          reference_name: 'SINV/1',
        }),
      ).toEqual({ href: '/app/sales-invoice/SINV%2F1' })
      expect(referenceTarget({ reference_type: null })).toBeNull()
    })
    it('treats Pendientes as a neutral shell module', () => {
      expect(isNeutralModule('pendientes')).toBe(true)
      expect(isNeutralModule('ventas')).toBe(false)
    })
  })

  describe('Pendientes due language', () => {
    const today = '2026-10-05'
    it('offers presets from the shop date, not the browser clock', () => {
      expect(datePresets(today).map((p) => p.value)).toEqual([
        '2026-10-05',
        '2026-10-06',
        '2026-10-08',
        '2026-10-12',
      ])
      expect(datePresets('')).toEqual([])
    })
    it('describes due dates relative to today', () => {
      expect(dueText({ status: 'Open', date: '2026-10-05' }, today)).toBe(
        'Today',
      )
      expect(dueText({ status: 'Open', date: '2026-10-06' }, today)).toBe(
        'Tomorrow',
      )
      expect(dueText({ status: 'Open', date: '2026-10-04' }, today)).toBe(
        'Overdue · yesterday',
      )
      expect(dueText({ status: 'Open', date: '2026-10-01' }, today)).toBe(
        'Overdue · 4 days',
      )
      expect(dueText({ status: 'Open', date: '2026-10-15' }, today)).toBe(
        'In 10 days',
      )
      expect(dueText({ status: 'Open', date: null }, today)).toBe('No date')
      expect(dueText({ status: 'Closed', cancelled: true }, today)).toBe(
        'Cancelled',
      )
    })
    it('never presents a capped count as a total', () => {
      expect(countText({ value: 99, capped: true })).toBe('99+')
      expect(countText({ value: 3, capped: false })).toBe('3')
      expect(countText(null)).toBe('')
    })
    it('no answer is a lost connection, whatever the browser says about it', () => {
      expect(navigator.onLine).toBe(true)
      for (const error of [new TypeError('Failed to fetch'), { status: 502 }])
        expect(pendienteError(error).kind).toBe('network')
      expect(pendienteError(new Error('Falta el título.'))).toMatchObject({
        kind: 'error',
        detail: 'Falta el título.',
      })
    })
    it('turns a version conflict into a reload action', () => {
      const error = Object.assign(new Error('El pendiente cambió.'), {
        exc_type: 'TimestampMismatchError',
      })
      expect(pendienteError(error).kind).toBe('conflict')
      const denied = Object.assign(
        new Error('Solo puedes cambiar tus propios pendientes.'),
        {
          exc_type: 'PermissionError',
        },
      )
      expect(pendienteError(denied)).toMatchObject({
        kind: 'permission',
        detail: 'Solo puedes cambiar tus propios pendientes.',
      })
    })
    it('reads notes as the server does: the text, the whole checklist, and the row’s first 30 steps cut at 140', () => {
      const long = 'x'.repeat(150)
      const lines = Array.from({ length: 32 }, (_, at) =>
        at === 1 ? `* [x] ${long}` : `- [ ] paso ${at}`,
      )
      const view = notesView(`Llevar el cable\n${lines.join('\n')}\n`)
      expect(view.notes).toBe('Llevar el cable')
      expect(view.checklist).toHaveLength(32)
      expect(view.checklist[1]).toEqual({ index: 1, text: long, checked: true })
      expect(view.steps).toHaveLength(30)
      expect(view.steps[1].text).toHaveLength(140)
      expect(view.steps[0]).toEqual({
        index: 0,
        text: 'paso 0',
        checked: false,
      })
    })
  })
})

// The pendiente editor's day peek: that day's Agenda by hour and the free hours a tap
// can take; a timed pendiente sits at its hour on the calendar.
describe('pendienteDayPeek', () => {
  beforeAll(() => useStubs('pendienteDayPeek'))

  const MX = 'America/Mexico_City'

  const ev = (id, start, end, extra = {}) => ({
    id,
    source: 'Event',
    title: id,
    start,
    end,
    status: 'Scheduled',
    ...extra,
  })

  describe('the day peek', () => {
    it('lists the day by hour, whole-day items last, without the pendiente being edited', () => {
      const items = peekItems(
        [
          ev('Junta', '2026-10-20T17:00:00Z', '2026-10-20T18:00:00Z'),
          ev('Inventario', '2026-10-20T06:00:00Z', '2026-10-21T06:00:00Z', {
            allDay: true,
          }),
          ev('Visita', '2026-10-20T15:30:00Z', '2026-10-20T16:00:00Z'),
          ev('Cancelada', '2026-10-20T16:00:00Z', '2026-10-20T17:00:00Z', {
            status: 'Cancelled',
          }),
          ev('ToDo:7', '2026-10-20T19:00:00Z', '2026-10-20T19:30:00Z', {
            source: 'tasks',
            kind: 'task',
          }),
        ],
        MX,
        'ToDo:7',
      )
      expect(items.map((item) => [item.time, item.title])).toEqual([
        ['09:30', 'Visita'],
        ['11:00', 'Junta'],
        ['', 'Inventario'],
      ])
      expect(items[1].until).toBe('12:00')
    })

    it('offers the free hours of the working day, from the next hour today', () => {
      const items = [
        { time: '09:30', until: '10:00' },
        { time: '11:00', until: '12:30' },
        { time: '15:00', until: '', done: true },
        { time: '', until: '' },
      ]
      expect(
        freeHours(items, { date: '2026-10-20', today: '2026-10-19' }),
      ).toEqual(['10:00', '13:00', '14:00', '15:00'])
      expect(
        freeHours(items, {
          date: '2026-10-20',
          today: '2026-10-20',
          nowMinutes: 13 * 60 + 10,
          max: 9,
        }),
      ).toEqual(['14:00', '15:00', '16:00', '17:00', '18:00'])
    })
  })

  describe('the day peek in the editor', () => {
    const open = () => {
      const app = createApp({
        render: () => h(DayPeek, { date: '2026-10-20' }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(document.createElement('div'))
      return app
    }

    it('reads the day after a short wait, and nothing when the sheet closed first', async () => {
      vi.useFakeTimers()
      try {
        call.mockReset()
        call.mockResolvedValue({})
        const closed = open()
        closed.unmount()
        await vi.advanceTimersByTimeAsync(1000)
        expect(call).not.toHaveBeenCalled()

        const kept = open()
        await vi.advanceTimersByTimeAsync(1000)
        expect(call).toHaveBeenCalled()
        kept.unmount()
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe('a pendiente with a time on the calendar', () => {
    const row = (extra = {}) => ({
      doctype: 'ToDo',
      name: '7',
      date: '2026-10-20',
      description: 'Llamar a Ana',
      status: 'Open',
      modified: 'm1',
      ...extra,
    })

    it('sits at its hour for half an hour; without a time it stays a chip of its day', () => {
      const timed = taskToEvent(row({ time: '10:30' }), MX)
      expect(timed).toMatchObject({
        allDay: false,
        timed: true,
        time: '10:30',
        start: '2026-10-20T16:30:00.000Z',
        end: '2026-10-20T17:00:00.000Z',
      })
      expect(isBar(timed)).toBe(false)
      const day = taskToEvent(row({ time: null }), MX)
      expect(day).toMatchObject({ allDay: true, timed: false, time: '' })
      expect(isBar(day)).toBe(true)
    })
  })
})

// A Pendientes row reads like Google Tasks: people by name (never a login),
// the source chip only where sources mix, and the row menu reachable on a phone.
describe('pendienteRow', () => {
  beforeAll(() => useStubs('pendienteRow'))

  function mount(props) {
    const el = document.createElement('div')
    const app = createApp({ render: () => h(PendienteRow, props) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    return { el, app }
  }

  const base = {
    doctype: 'CRM Task',
    name: '1079',
    description: 'Dar seguimiento',
    date: null,
    status: 'Open',
    group: 'undated',
    reference_type: 'CRM Deal',
    reference_name: 'CRM-DEAL-2026-00001',
    reference_label: 'Ana López',
  }

  describe('PendienteRow', () => {
    it('names the assignee of team work, never by e-mail, without a source chip', async () => {
      const { el, app } = mount({
        row: {
          ...base,
          mine: false,
          assigned_to: 'jeydici01@gmail.com',
          assigned_to_name: 'Jeydi Díaz',
        },
        showAssignee: true,
      })
      await nextTick()
      expect(el.textContent).toContain('Assigned to Jeydi Díaz')
      expect(el.textContent).not.toContain('@')
      expect(el.textContent).not.toContain('Sales task')
      expect(el.textContent).toContain('JD')
      app.unmount()
    })

    it('says Muelle has it, and that it waits on you', async () => {
      const { el, app } = mount({
        row: {
          ...base,
          mine: true,
          muelle: { estado: 'Esperando', espera: 'Respuesta' },
        },
      })
      await nextTick()
      expect(el.querySelector('[data-row-muelle]').textContent).toContain(
        'Muelle is waiting for you',
      )
      app.unmount()
      const plain = mount({ row: { ...base, mine: true } })
      await nextTick()
      expect(plain.el.querySelector('[data-row-muelle]')).toBeNull()
      plain.app.unmount()
    })

    it('falls back to a name built from the login', async () => {
      const { el, app } = mount({
        row: { ...base, mine: false, assigned_to: 'rosa.magana@example.com' },
        showAssignee: true,
      })
      await nextTick()
      expect(el.textContent).toContain('Assigned to Rosa Magana')
      app.unmount()
    })

    it('offers its own work a round check and the row menu at every width', async () => {
      const { el, app } = mount({ row: { ...base, mine: true } })
      await nextTick()
      const check = el.querySelector('[role="checkbox"]')
      expect(check).not.toBeNull()
      expect(check.getAttribute('aria-checked')).toBe('false')
      const menu = el.querySelector('[data-menu]').parentElement
      expect(menu.className).not.toMatch(/(^|\s)hidden(\s|$)/)
      app.unmount()
    })
  })
})

// Tablero (Shell D8): the list's rows in columns by state; a card moves by
// drag and drop or by its «Move to…» menu, and only work I may move moves.
describe('pendientesBoard', () => {
  beforeAll(() => useStubs('pendientesBoard'))

  const row = (name, values = {}) => ({
    doctype: 'ToDo',
    name,
    description: `Tarea ${name}`,
    status: 'Open',
    state: 'open',
    date: '2026-10-05',
    modified: 'v1',
    mine: true,
    ...values,
  })

  let app, root

  function mount(props) {
    const moves = []
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({
      render: () =>
        h(PendientesBoard, {
          today: '2026-10-05',
          ...props,
          onMove: (item, state) => moves.push([item.name, state]),
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.component('RouterLink', {
      setup:
        (_p, { slots }) =>
        () =>
          h('a', slots.default?.()),
    })
    app.mount(root)
    return moves
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  const column = (state) => root.querySelector(`[data-board-column="${state}"]`)

  const card = (key) => root.querySelector(`[data-board-card="${key}"]`)

  describe('Pendientes board', () => {
    it('puts each row in its state column; someday is «to do», cancelled stays off', () => {
      expect(boardColumn(row('a', { state: 'backlog' }))).toBe('open')
      expect(boardColumn(row('b', { state: 'blocked' }))).toBe('blocked')
      expect(
        boardColumn(row('c', { status: 'Closed', state: undefined })),
      ).toBe('done')
      expect(boardColumn(row('d', { cancelled: true }))).toBe('')
      mount({
        rows: [
          row('1'),
          row('2', { state: 'in_progress' }),
          row('3', { state: 'blocked' }),
          row('4', { status: 'Closed', state: 'done' }),
          row('5', { cancelled: true, state: 'cancelled' }),
        ],
      })
      expect(column('open').textContent).toContain('Tarea 1')
      expect(column('in_progress').textContent).toContain('Tarea 2')
      expect(column('blocked').textContent).toContain('Tarea 3')
      expect(column('done').textContent).toContain('Tarea 4')
      expect(root.textContent).not.toContain('Tarea 5')
    })

    it('moves a card by drag and drop and by «Move to…», never onto its own column', async () => {
      const moves = mount({ rows: [row('1'), row('2', { state: 'blocked' })] })
      const transfer = { setData: vi.fn(), effectAllowed: '' }
      const drag = new Event('dragstart', { bubbles: true })
      drag.dataTransfer = transfer
      card('ToDo1').dispatchEvent(drag)
      column('in_progress').dispatchEvent(new Event('drop', { bubbles: true }))
      card('ToDo1').dispatchEvent(drag)
      column('open').dispatchEvent(new Event('drop', { bubbles: true }))
      await nextTick()
      card('ToDo2').querySelector('[data-option]').click()
      expect(moves).toEqual([
        ['1', 'in_progress'],
        ['2', 'open'],
      ])
    })

    it("offers no move on someone else's work unless I asked for it", () => {
      mount({ rows: [row('9', { mine: false })] })
      expect(card('ToDo9').getAttribute('draggable')).toBe('false')
      expect(card('ToDo9').querySelector('[data-option]')).toBeNull()
      app.unmount()
      root.remove()
      mount({ rows: [row('9', { mine: false })], movableAll: true })
      expect(card('ToDo9').getAttribute('draggable')).toBe('true')
    })
  })
})

// Shell D8 follow-up: a record that can't hold pendientes hides its card, a
// record with only done work names the toggle, and the editor's Vence/Hora
// (D1's DateField) bridge Frappe's «HH:MM:SS» to the pendiente's «HH:MM».
describe('pendientesFollow', () => {
  beforeAll(() => useStubs('pendientesFollow'))

  const flush = async () => {
    for (let i = 0; i < 6; i++) await nextTick()
    await new Promise((done) => setTimeout(done, 0))
  }

  function type(node, value) {
    node.value = value
    node.dispatchEvent(new Event('input'))
  }

  let app, root

  function mount(component, props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const bound = reactive({ ...props })
    app = createApp({ render: () => h(component, bound) })
    app.config.globalProperties.__ = globalThis.__
    app.component('RouterLink', {
      setup:
        (_p, { slots }) =>
        () =>
          h('a', slots.default?.()),
    })
    app.mount(root)
    return bound
  }

  beforeEach(() => {
    state.api.mockReset()
    shellBoot.value = {
      modules: {
        pendientes: {
          key: 'pendientes',
          enabled: true,
          user: 'vendedor@example.test',
          today: '2026-10-18',
          capabilities: { read: true, create: true },
        },
      },
    }
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  describe('RecordPendientes', () => {
    it('hides the whole card when the server says the record cannot hold pendientes', async () => {
      state.api.mockResolvedValue({
        linkable: false,
        rows: [],
        done: [],
        has_more: false,
      })
      mount(RecordPendientes, { referenceType: 'Note', referenceName: 'n-1' })
      await flush()
      expect(state.api).toHaveBeenCalledWith('on_record', {
        reference_type: 'Note',
        reference_name: 'n-1',
      })
      expect(root.querySelector('[data-record-pendientes]')).toBeNull()
    })

    it('hides the whole card when I may not read the record (403)', async () => {
      state.api.mockRejectedValue(
        Object.assign(new Error('No permission'), {
          exc_type: 'PermissionError',
          status: 403,
        }),
      )
      mount(RecordPendientes, {
        referenceType: 'Contact',
        referenceName: 'ana',
      })
      await flush()
      expect(root.querySelector('[data-record-pendientes]')).toBeNull()
    })

    it('keeps the card and says why on any other failure', async () => {
      state.api.mockRejectedValue(new Error('Servidor ocupado'))
      mount(RecordPendientes, {
        referenceType: 'Contact',
        referenceName: 'ana',
      })
      await flush()
      const card = root.querySelector('[data-record-pendientes]')
      expect(card).not.toBeNull()
      expect(card.querySelector('[role="alert"]').textContent).toContain(
        'Servidor ocupado',
      )
    })

    it('names a bare list with only done rows in its toggle, without an empty heading', async () => {
      state.api.mockResolvedValue({
        rows: [],
        done: [
          { doctype: 'ToDo', name: '1', description: 'Llamar', mine: false },
        ],
        has_more: false,
      })
      mount(RecordPendientes, {
        referenceType: 'Contact',
        referenceName: 'ana',
        title: 'Encargados a otros',
        othersOnly: true,
        bare: true,
      })
      await flush()
      const card = root.querySelector('[data-record-pendientes]')
      expect(card.querySelector('h3')).toBeNull()
      expect(card.querySelector('button').textContent).toMatch(
        /^\s*Encargados a otros · /,
      )
    })
  })

  describe('CreateDialog Vence/Hora', () => {
    it('enables Guardar on the first keystroke and sends «HH:MM» from the time field', async () => {
      state.api.mockResolvedValue({ row: { name: 'new' } })
      mount(CreateDialog, { modelValue: true, today: '2026-10-18' })
      await flush()
      const save = () => root.querySelector('button[type="submit"]')
      expect(save().disabled).toBe(true)
      type(root.querySelector('textarea'), 'L')
      await nextTick()
      expect(save().disabled).toBe(false)
      type(root.querySelector('textarea'), 'Llamar a Ana')

      // Today is preset, so Hora shows; DateField speaks «HH:MM:SS».
      const time = root.querySelector('[data-date-field="time"]')
      expect(time.value).toBe('')
      type(time, '18:30:00')
      await nextTick()
      expect(root.querySelector('[data-date-field="time"]').value).toBe(
        '18:30:00',
      )
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await flush()
      const [method, args] = state.api.mock.calls.at(-1)
      expect(method).toBe('create')
      expect(args).toMatchObject({
        description: 'Llamar a Ana',
        date: '2026-10-18',
        time: '18:30',
      })
    })

    it('shows a stored «HH:MM» as «HH:MM:SS» and «No time» (Sin hora) clears only the time', async () => {
      mount(CreateDialog, {
        modelValue: true,
        today: '2026-10-18',
        row: {
          doctype: 'ToDo',
          name: '7',
          description: 'Llevar mica',
          date: '2026-10-20',
          time: '09:15',
          modified: '2026-10-18 10:00:00',
        },
      })
      await flush()
      expect(root.querySelector('[data-date-field="time"]').value).toBe(
        '09:15:00',
      )
      root.querySelector('button[data-label="No time"]').click()
      await nextTick()
      expect(root.querySelector('[data-date-field="time"]').value).toBe('')
      expect(root.querySelector('[data-date-field="date"]').value).toBe(
        '2026-10-20',
      )
      expect(root.querySelector('button[data-label="No time"]')).toBeNull()
    })

    it('clearing Vence clears the time and hides Hora', async () => {
      mount(CreateDialog, {
        modelValue: true,
        today: '2026-10-18',
        row: {
          doctype: 'ToDo',
          name: '8',
          description: 'Ordenar vitrina',
          date: '2026-10-20',
          time: '09:15',
          modified: '2026-10-18 10:00:00',
        },
      })
      await flush()
      type(root.querySelector('[data-date-field="date"]'), '')
      await flush()
      expect(root.querySelector('[data-date-field="time"]')).toBeNull()
      type(root.querySelector('[data-date-field="date"]'), '2026-10-21')
      await flush()
      expect(root.querySelector('[data-date-field="time"]').value).toBe('')
    })
  })

  describe('CreateDialog «Para» in one tap', () => {
    const people = [
      { user: 'ana@example.test', name: 'Ana López', often: true },
      { user: 'beto@example.test', name: 'Beto Ruiz', often: true },
      { user: 'vendedor@example.test', name: 'Vero Vendedora', me: true },
      { user: 'carla@example.test', name: 'Carla Díaz' },
      { user: 'dani@example.test', name: 'Dani Paz' },
      { user: 'eva@example.test', name: 'Eva Sol' },
    ]
    const answer = (rows = people) =>
      state.api.mockImplementation(async (method) =>
        method === 'people' ? { rows } : { row: { name: 'new' } },
      )
    const quickRow = () =>
      [
        ...root.querySelectorAll('[data-testid=pendiente-para] [role=radio]'),
      ].map((chip) => [
        chip.querySelector('.truncate').textContent.trim(),
        chip.getAttribute('aria-checked'),
      ])

    it('shows me first, then the people I hand pendientes to most; one tap assigns', async () => {
      answer()
      mount(CreateDialog, { modelValue: true, today: '2026-10-18' })
      await flush()
      expect(state.api).toHaveBeenCalledWith('people', { search: '' })
      expect(quickRow()).toEqual([
        ['Me', 'true'],
        ['Ana L.', 'false'],
        ['Beto R.', 'false'],
        ['Carla D.', 'false'],
        ['Dani P.', 'false'],
      ])
      type(root.querySelector('textarea'), 'Mandar la cotización')
      ;[
        ...root.querySelectorAll('[data-testid=pendiente-para] [role=radio]'),
      ][1].click()
      await nextTick()
      expect(quickRow()[1][1]).toBe('true')
      expect(quickRow()[0][1]).toBe('false')
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await flush()
      const [method, args] = state.api.mock.calls.at(-1)
      expect(method).toBe('create')
      expect(args.assigned_to).toBe('ana@example.test')
    })

    it('keeps the current assignee in the row and searches everyone else from «Otra persona»', async () => {
      answer()
      mount(CreateDialog, {
        modelValue: true,
        today: '2026-10-18',
        row: {
          doctype: 'ToDo',
          name: '9',
          description: 'Cerrar caja',
          date: '2026-10-20',
          assigned_to: 'zoe@example.test',
          assigned_to_name: 'Zoe Mar',
          modified: '2026-10-18 10:00:00',
        },
      })
      await flush()
      expect(quickRow()[1]).toEqual(['Zoe M.', 'true'])
      expect(quickRow()).toHaveLength(5)
      expect(root.querySelector('[data-control="For"]')).toBeNull()
      root.querySelector('[data-testid=pendiente-para-otro]').click()
      await flush()
      expect(root.querySelector('[data-control="For"]')).not.toBeNull()
      // Back to me: the edit sends me as the one who does it.
      ;[
        ...root.querySelectorAll('[data-testid=pendiente-para] [role=radio]'),
      ][0].click()
      root.querySelector('form').dispatchEvent(new Event('submit'))
      await flush()
      const [method, args] = state.api.mock.calls.at(-1)
      expect(method).toBe('update')
      expect(args.values).toEqual({ assigned_to: 'vendedor@example.test' })
    })

    it('still offers «Me» and «Otra persona» when the coworkers cannot be read', async () => {
      state.api.mockRejectedValue(new Error('offline'))
      mount(CreateDialog, { modelValue: true, today: '2026-10-18' })
      await flush()
      expect(quickRow()).toEqual([['Me', 'true']])
      expect(
        root.querySelector('[data-testid=pendiente-para-otro]'),
      ).not.toBeNull()
    })
  })

  // The editor closes at the tap: the page shows the save at once (the
  // page's actions), the write queues, and a refusal opens it again as typed.
  describe('CreateDialog answers at the tap', () => {
    const ROW = {
      doctype: 'ToDo',
      name: '9',
      description: 'Cerrar caja',
      date: '2026-10-20',
      priority: 'Medium',
      status: 'Open',
      mine: true,
      modified: '2026-10-18 10:00:00',
    }
    const key = (row) => `${row.doctype}:${row.name}`
    function deferred() {
      let resolve, reject
      const promise = new Promise((done, fail) => {
        resolve = done
        reject = fail
      })
      return { promise, resolve, reject }
    }
    const refusal = () =>
      Object.assign(new Error('ValidationError'), {
        exc_type: 'ValidationError',
        status: 417,
        messages: ['Revisa los cambios del pendiente.'],
      })
    let page, writes
    // The page around the sheet: its row, its new rows, and the list's actions.
    function mountPage({ create = false } = {}) {
      writes = []
      state.api.mockImplementation((method) => {
        if (method === 'people') return Promise.resolve({ rows: [] })
        const write = deferred()
        writes.push(write)
        return write.promise
      })
      page = reactive({ row: { ...ROW }, open: true, list: [], done: [] })
      const Page = {
        setup() {
          usePendienteActions({
            locate: (at) => (key(page.row) === at ? page.row : null),
            replace: (at, patch) => {
              if (key(page.row) !== at) return () => {}
              const kept = Object.fromEntries(
                Object.keys(patch).map((field) => [field, page.row[field]]),
              )
              page.row = { ...page.row, ...patch }
              return () => (page.row = { ...page.row, ...kept })
            },
            place: (temp) => {
              page.list.unshift(temp)
              return (real) => {
                const at = page.list.findIndex((row) => key(row) === key(temp))
                if (real) page.list.splice(at, 1, real)
                else page.list.splice(at, 1)
              }
            },
            settleMs: 0,
          })
          return () =>
            h('div', [
              h('p', { 'data-page': '' }, page.row.priority),
              h(CreateDialog, {
                modelValue: page.open,
                'onUpdate:modelValue': (open) => (page.open = open),
                today: '2026-10-18',
                row: create ? null : page.row,
                onSaved: (row) => page.done.push(row),
                onCreated: (row) => page.done.push(row),
              }),
            ])
        },
      }
      mount(Page)
    }
    const chip = (label) =>
      [...root.querySelectorAll('[aria-expanded]')].find((node) =>
        node.textContent.includes(label),
      )
    const submit = () =>
      root.querySelector('form').dispatchEvent(new Event('submit'))
    const calls = (method) =>
      state.api.mock.calls.filter(([name]) => name === method)
    async function pickHigh() {
      await flush()
      chip('Priority').click()
      await nextTick()
      root.querySelector('button[data-label="High"]').click()
      await nextTick()
    }

    it('«Guardar cambios» closes the sheet and the page shows the edit before the write answers', async () => {
      mountPage()
      await pickHigh()
      submit()
      await nextTick()
      expect(page.open).toBe(false)
      expect(root.querySelector('[data-page]').textContent).toBe('High')
      await vi.waitFor(() => expect(calls('update')).toHaveLength(1))
      expect(calls('update')[0][1]).toMatchObject({
        name: '9',
        modified: '2026-10-18 10:00:00',
        values: { priority: 'High' },
        fila: 0,
      })
      expect(page.done).toEqual([])
      writes[0].resolve({ row: { doctype: 'ToDo', name: '9', modified: 'v2' } })
      await flush()
      expect(page.done).toHaveLength(1)
      expect(page.row).toMatchObject({ priority: 'High', modified: 'v2' })
    })

    it('a refused save puts the page back and opens the sheet again as typed, with the reason in its foot', async () => {
      mountPage()
      await pickHigh()
      submit()
      await nextTick()
      expect(page.open).toBe(false)
      await vi.waitFor(() => expect(writes).toHaveLength(1))
      writes[0].reject(refusal())
      await flush()
      expect(page.open).toBe(true)
      expect(page.row.priority).toBe('Medium')
      expect(chip('Priority').textContent).toContain('high')
      expect(root.querySelector('[role="alert"]').textContent).toContain(
        'Revisa los cambios del pendiente.',
      )
      // The server said no: the next try is a new request.
      submit()
      await vi.waitFor(() => expect(calls('update')).toHaveLength(2))
      expect(calls('update')[1][1].request_id).not.toBe(
        calls('update')[0][1].request_id,
      )
    })

    it('after a lost answer the same words go again as the same request', async () => {
      mountPage()
      await pickHigh()
      submit()
      await nextTick()
      expect(page.open).toBe(false)
      await vi.waitFor(() => expect(writes).toHaveLength(1))
      writes[0].reject(new Error('lost'))
      await flush()
      expect(page.open).toBe(true)
      expect(page.row.priority).toBe('Medium')
      submit()
      await vi.waitFor(() => expect(calls('update')).toHaveLength(2))
      // Same id and same version: a save the server kept answers from its receipt.
      expect(calls('update')[1][1]).toEqual(calls('update')[0][1])
    })

    it('a refused edit with the sheet on another pendiente by then says it in a toast, and Retry edits the saved one', async () => {
      mountPage()
      await pickHigh()
      submit()
      await vi.waitFor(() => expect(writes).toHaveLength(1))
      const first = { ...calls('update')[0][1] }
      page.row = { ...ROW, name: '12', description: 'Pagar la luz' }
      page.open = true
      await flush()
      page.open = false
      await nextTick()
      state.toast.error.mockReset()
      writes[0].reject(new TypeError('Failed to fetch'))
      await vi.waitFor(() => expect(state.toast.error).toHaveBeenCalled())
      await nextTick()
      expect(page.open).toBe(false)
      const { action } = state.toast.error.mock.calls.at(-1)[1]
      expect(action.label).toBe('Retry')
      action.onClick()
      await vi.waitFor(() => expect(calls('update')).toHaveLength(2))
      expect(calls('update')[1][1]).toEqual(first)
    })

    it('a new pendiente is on the page at the tap, still saving, and the server’s row takes its place', async () => {
      mountPage({ create: true })
      await flush()
      type(root.querySelector('textarea'), 'Llamar a Ana')
      await nextTick()
      submit()
      await nextTick()
      expect(page.open).toBe(false)
      expect(page.list).toEqual([
        expect.objectContaining({
          description: 'Llamar a Ana',
          date: '2026-10-18',
          mine: true,
          pending: true,
          group: 'today',
        }),
      ])
      await vi.waitFor(() => expect(calls('create')).toHaveLength(1))
      writes[0].resolve({
        row: { doctype: 'ToDo', name: 'TD-9', description: 'Llamar a Ana' },
      })
      await flush()
      expect(page.list.map((row) => row.name)).toEqual(['TD-9'])
      expect(page.done).toEqual([expect.objectContaining({ name: 'TD-9' })])
    })

    it('a refused new pendiente leaves the page and comes back to the sheet as typed', async () => {
      mountPage({ create: true })
      await flush()
      type(root.querySelector('textarea'), 'Llamar a Ana')
      await nextTick()
      submit()
      await nextTick()
      expect(page.list).toHaveLength(1)
      await vi.waitFor(() => expect(writes).toHaveLength(1))
      writes[0].reject(refusal())
      await flush()
      expect(page.list).toEqual([])
      expect(page.open).toBe(true)
      expect(root.querySelector('textarea').value).toBe('Llamar a Ana')
      expect(root.querySelector('[role="alert"]').textContent).toContain(
        'Revisa los cambios del pendiente.',
      )
    })
  })
})

// «Que lo haga Muelle» (doco pendientes/muelle.py): the pendiente's door hands
// it to the assistant or opens the chat about it, and the page says how the
// assistant's encargo goes and follows it while it is open.
describe('pendienteMuelle', () => {
  beforeAll(() => useStubs('pendienteMuelle'))
  beforeEach(() => {
    state.api = vi.fn(async () => ({ started: true }))
    call.mockClear()
    assistantOn.value = true
  })
  afterEach(() => {
    assistantOn.value = null
  })

  function mount(component, props) {
    const el = document.createElement('div')
    const app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    return { el, app }
  }
  const options = (el) =>
    [...el.querySelectorAll('[data-option]')].map((b) => b.dataset.option)
  const OPEN_ROW = { doctype: 'ToDo', name: 'TD-1', status: 'Open' }

  describe('muelleLine', () => {
    it('says nothing without an encargo, or of a cancelled one', () => {
      expect(muelleLine(null)).toBe(null)
      expect(muelleLine({ estado: 'Cancelado' })).toBe(null)
    })

    it('working, with the step it is on', () => {
      expect(
        muelleLine({
          estado: 'En curso',
          paso: 2,
          pasos: 4,
          paso_texto: 'Pedir RMA',
        }),
      ).toEqual({
        tone: 'working',
        title: 'Muelle is working on it',
        detail: 'Step 2 of 4: Pedir RMA',
      })
      expect(muelleLine({ estado: 'Programado' }).title).toBe(
        'Muelle is starting',
      )
    })

    it('its question is answered in the chat; its proposal decided there', () => {
      expect(
        muelleLine({
          estado: 'Esperando',
          espera: 'Respuesta',
          pregunta: '¿Tienes el número de serie?',
        }),
      ).toMatchObject({
        tone: 'ask',
        detail: '«¿Tienes el número de serie?»',
        action: 'answer',
      })
      expect(
        muelleLine({ estado: 'Esperando', espera: 'Tarjeta' }).action,
      ).toBe('review')
    })

    it('a date or a record it waits for', () => {
      expect(
        muelleLine({
          estado: 'Esperando',
          espera: 'Fecha',
          cuando_es: 'mañana 9:00',
        }).title,
      ).toBe('Muelle continues mañana 9:00')
      expect(
        muelleLine({
          estado: 'Esperando',
          espera: 'Registro',
          pregunta: 'la guía',
        }).detail,
      ).toBe('la guía')
    })

    it('paused or stopped goes on with Continue', () => {
      expect(
        muelleLine({ estado: 'Pospuesto', ultimo_error: 'no contestó' }),
      ).toMatchObject({
        tone: 'stopped',
        detail: 'no contestó',
        action: 'continue',
      })
      expect(
        muelleLine({ estado: 'Programado', ultimo_error: 'Se detuvo' }).action,
      ).toBe('continue')
    })

    it('done, with what it did', () => {
      expect(muelleLine({ estado: 'Hecho', resultado: 'Pedí el RMA' })).toEqual(
        { tone: 'done', title: 'Muelle finished', detail: 'Pedí el RMA' },
      )
    })
  })

  describe('muelleChip', () => {
    it('a list row says in a word whether Muelle has it and if it waits on you', () => {
      expect(muelleChip(null)).toBe(null)
      expect(muelleChip({ estado: 'Cancelado' })).toBe(null)
      expect(muelleChip({ estado: 'En curso' })).toEqual({
        label: 'Muelle is on it',
        tone: 'working',
      })
      expect(muelleChip({ estado: 'Esperando', espera: 'Tarjeta' }).tone).toBe(
        'ask',
      )
      expect(muelleChip({ estado: 'Esperando', espera: 'Fecha' }).tone).toBe(
        'waiting',
      )
      expect(muelleChip({ estado: 'Pospuesto' }).tone).toBe('stopped')
      expect(muelleChip({ estado: 'Hecho' }).label).toBe('Muelle finished')
    })
  })

  describe('muelleBeat', () => {
    it('often while working, less while waiting, never once over', () => {
      expect(muelleBeat({ estado: 'En curso' })).toBe(WORKING_MS)
      expect(muelleBeat({ estado: 'Programado' })).toBe(WORKING_MS)
      expect(muelleBeat({ estado: 'Esperando', espera: 'Respuesta' })).toBe(
        WAITING_MS,
      )
      expect(muelleBeat({ estado: 'Pospuesto' })).toBe(WAITING_MS)
      expect(muelleBeat({ estado: 'Hecho' })).toBe(0)
      expect(muelleBeat(null)).toBe(0)
      expect(muelleOpen({ estado: 'Hecho' })).toBe(false)
    })
  })

  describe('calls', () => {
    it('hands the pendiente over with a request id, the first one again after a lost answer', async () => {
      await handToMuelle({ doctype: 'CRM Task', name: 12 })
      expect(state.api).toHaveBeenCalledWith('encargar', {
        doctype: 'CRM Task',
        name: '12',
        request_id: expect.any(String),
      })
      await handToMuelle({ doctype: 'CRM Task', name: 12 }, 'first-id')
      expect(state.api).toHaveBeenLastCalledWith('encargar', {
        doctype: 'CRM Task',
        name: '12',
        request_id: 'first-id',
      })
    })

    it('Continue is the agenda’s own «seguir»', async () => {
      await continueMuelle('abc123')
      expect(call).toHaveBeenCalledWith(ENCARGO_ACTION, {
        encargo: 'abc123',
        accion: 'seguir',
      })
    })
  })

  describe('PendienteMuelleDoor', () => {
    it('is not there while the assistant is off for this person', async () => {
      assistantOn.value = false
      const { el, app } = mount(PendienteMuelleDoor, { row: OPEN_ROW })
      await nextTick()
      expect(el.querySelector('[data-testid="pendiente-muelle"]')).toBeNull()
      app.unmount()
    })

    it('an open pendiente: hand it over, or ask about it', async () => {
      const hand = vi.fn()
      const chat = vi.fn()
      const { el, app } = mount(PendienteMuelleDoor, {
        row: OPEN_ROW,
        onHand: hand,
        onChat: chat,
      })
      await nextTick()
      expect(
        el.querySelector('[data-testid="pendiente-muelle"]'),
      ).not.toBeNull()
      expect(options(el)).toEqual(['Let Muelle do it', 'Ask Muelle about it'])
      el.querySelector('[data-option="Let Muelle do it"]').click()
      el.querySelector('[data-option="Ask Muelle about it"]').click()
      expect(hand).toHaveBeenCalledTimes(1)
      expect(chat).toHaveBeenCalledTimes(1)
      app.unmount()
    })

    it('one Muelle already has: see how it goes, never a second hand-off', async () => {
      const { el, app } = mount(PendienteMuelleDoor, {
        row: { ...OPEN_ROW, muelle: { estado: 'En curso' } },
      })
      await nextTick()
      expect(options(el)[0]).toBe('See how Muelle is doing')
      app.unmount()
    })

    it('a closed pendiente can still be asked about, not handed over', async () => {
      const { el, app } = mount(PendienteMuelleDoor, {
        row: { ...OPEN_ROW, status: 'Closed' },
      })
      await nextTick()
      expect(options(el)).toEqual(['Ask Muelle about it'])
      app.unmount()
    })
  })

  describe('PendienteMuelleStatus', () => {
    it('a question: the chat answers it, nothing to continue', async () => {
      const chat = vi.fn()
      const { el, app } = mount(PendienteMuelleStatus, {
        muelle: {
          estado: 'Esperando',
          espera: 'Respuesta',
          pregunta: '¿Serie?',
        },
        onChat: chat,
      })
      await nextTick()
      expect(el.textContent).toContain('Muelle asked you')
      expect(el.textContent).toContain('«¿Serie?»')
      el.querySelector('[data-testid="pendiente-muelle-chat"]').click()
      expect(chat).toHaveBeenCalledTimes(1)
      expect(
        el.querySelector('[data-testid="pendiente-muelle-continue"]'),
      ).toBeNull()
      app.unmount()
    })

    it('a paused one offers Continue', async () => {
      const go = vi.fn()
      const { el, app } = mount(PendienteMuelleStatus, {
        muelle: { estado: 'Pospuesto' },
        onContinue: go,
      })
      await nextTick()
      el.querySelector('[data-testid="pendiente-muelle-continue"]').click()
      expect(go).toHaveBeenCalledTimes(1)
      app.unmount()
    })

    it('nothing without an encargo', async () => {
      const { el, app } = mount(PendienteMuelleStatus, { muelle: null })
      await nextTick()
      expect(
        el.querySelector('[data-testid="pendiente-muelle-status"]'),
      ).toBeNull()
      app.unmount()
    })
  })
})

// «Hecho y programar siguiente»: the next pendiente's priority reads as on the
// list and in the Agenda (a pendiente's «Media»), never the bare «Medio».
describe('completeDialog', () => {
  beforeAll(() => useStubs('completeDialog'))

  it('the next pendiente offers Alta, Media, Baja, in the list’s words', async () => {
    const saved = { global: globalThis.__, window: globalThis.window.__ }
    const words = (text, args, context) =>
      text === 'Medium'
        ? context === 'Pendientes'
          ? 'Media'
          : 'Medio'
        : saved.global(text, args)
    globalThis.__ = words
    globalThis.window.__ = words
    const el = document.createElement('div')
    const app = createApp({
      render: () =>
        h(CompleteDialog, {
          modelValue: true,
          row: { doctype: 'ToDo', name: 'TD-1', description: 'Llamar' },
          today: '2026-12-18',
        }),
    })
    app.config.globalProperties.__ = words
    try {
      app.mount(el)
      await nextTick()
      const box = el.querySelector('input[type="checkbox"]')
      box.checked = true
      box.dispatchEvent(new Event('change'))
      await nextTick()
      const select = el.querySelector('select[data-control="Priority"]')
      expect([...select.options].map((option) => option.textContent)).toEqual([
        'High',
        'Media',
        'Low',
      ])
    } finally {
      app.unmount()
      globalThis.__ = saved.global
      globalThis.window.__ = saved.window
    }
  })

  // «Hecho y programar»: the row is done and its next one in place at the
  // tap; the dialog closes; a refusal opens it again as typed.
  describe('answers at the tap', () => {
    const ROW = {
      doctype: 'ToDo',
      name: 'TD-1',
      description: 'Llamar',
      status: 'Open',
      modified: 'v1',
      reference_type: 'Contact',
      reference_name: 'ana',
    }
    let page, app, el, writes
    function mountPage() {
      writes = []
      state.api = vi.fn(() => {
        let resolve, reject
        const promise = new Promise((done, fail) => {
          resolve = done
          reject = fail
        })
        writes.push({ resolve, reject })
        return promise
      })
      page = reactive({ row: { ...ROW }, open: true, list: [], done: [] })
      const key = (row) => `${row.doctype}:${row.name}`
      const Page = {
        setup() {
          usePendienteActions({
            locate: (at) => (key(page.row) === at ? page.row : null),
            replace: (at, patch) => {
              if (key(page.row) !== at) return () => {}
              const kept = Object.fromEntries(
                Object.keys(patch).map((field) => [field, page.row[field]]),
              )
              page.row = { ...page.row, ...patch }
              return () => (page.row = { ...page.row, ...kept })
            },
            place: (temp) => {
              page.list.push(temp)
              return (real) => {
                const at = page.list.findIndex((row) => key(row) === key(temp))
                if (real) page.list.splice(at, 1, real)
                else page.list.splice(at, 1)
              }
            },
            settleMs: 0,
          })
          return () =>
            h(CompleteDialog, {
              modelValue: page.open,
              'onUpdate:modelValue': (open) => (page.open = open),
              row: page.row,
              today: '2026-12-18',
              withNext: true,
              onDone: (answer) => page.done.push(answer),
            })
        },
      }
      el = document.createElement('div')
      app = createApp({ render: () => h(Page) })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
    }
    afterEach(() => app?.unmount())
    async function fillAndSave() {
      await nextTick()
      const next = el.querySelector('textarea[data-control="What comes next?"]')
      next.value = 'Mandar la factura'
      next.dispatchEvent(new Event('input'))
      await nextTick()
      el.querySelector('form').dispatchEvent(new Event('submit'))
      await nextTick()
    }

    it('closes at the tap with the row done and the next one in place, still saving', async () => {
      mountPage()
      await fillAndSave()
      expect(page.open).toBe(false)
      expect(page.row.status).toBe('Closed')
      expect(page.list).toEqual([
        expect.objectContaining({
          description: 'Mandar la factura',
          reference_name: 'ana',
          pending: true,
        }),
      ])
      await vi.waitFor(() => expect(writes).toHaveLength(1))
      expect(state.api).toHaveBeenCalledWith(
        'complete',
        expect.objectContaining({
          name: 'TD-1',
          modified: 'v1',
          fila: 0,
          next_task: expect.objectContaining({
            description: 'Mandar la factura',
          }),
        }),
      )
      writes[0].resolve({
        row: { doctype: 'ToDo', name: 'TD-1', modified: 'v2' },
        created: { doctype: 'ToDo', name: 'TD-2' },
      })
      await vi.waitFor(() => expect(page.done).toHaveLength(1))
      // Its real name, still greyed until the read brings its version.
      expect(page.list).toEqual([
        expect.objectContaining({ name: 'TD-2', pending: true }),
      ])
    })

    it('a refusal opens the row and the dialog again as typed, with the reason', async () => {
      mountPage()
      await fillAndSave()
      expect(page.open).toBe(false)
      await vi.waitFor(() => expect(writes).toHaveLength(1))
      writes[0].reject(
        Object.assign(new Error('ValidationError'), {
          exc_type: 'ValidationError',
          status: 417,
          messages: ['Este pendiente ya está cerrado.'],
        }),
      )
      await vi.waitFor(() => expect(page.open).toBe(true))
      await nextTick()
      expect(page.row.status).toBe('Open')
      expect(page.list).toEqual([])
      expect(
        el.querySelector('textarea[data-control="What comes next?"]').value,
      ).toBe('Mandar la factura')
      expect(el.querySelector('[role="alert"]').textContent).toContain(
        'Este pendiente ya está cerrado.',
      )
    })

    it('a refusal after another row’s dialog opened and closed comes as a toast aimed at the saved row', async () => {
      mountPage()
      await fillAndSave()
      await vi.waitFor(() => expect(writes).toHaveLength(1))
      const first = { ...state.api.mock.calls[0][1] }
      // Another row's dialog, opened and cancelled while the answer is out.
      page.row = { ...ROW, name: 'TD-5', description: 'Pagar la luz' }
      page.open = true
      await nextTick()
      page.open = false
      await nextTick()
      state.toast.error.mockReset()
      writes[0].reject(new TypeError('Failed to fetch'))
      await vi.waitFor(() => expect(state.toast.error).toHaveBeenCalled())
      await nextTick()
      // The sheet stays shut: TD-5's words are not TD-1's.
      expect(page.open).toBe(false)
      expect(page.list).toEqual([])
      const [text, options] = state.toast.error.mock.calls.at(-1)
      expect(text).toBeTruthy()
      expect(options.action.label).toBe('Retry')
      // «Reintentar» sends TD-1's same request; TD-5 is never written.
      options.action.onClick()
      await vi.waitFor(() => expect(writes).toHaveLength(2))
      expect(state.api.mock.calls[1]).toEqual(['complete', first])
      expect(page.list).toEqual([
        expect.objectContaining({
          description: 'Mandar la factura',
          pending: true,
        }),
      ])
      expect(
        state.api.mock.calls.filter(([, args]) => args.name === 'TD-5'),
      ).toEqual([])
    })
  })
})

// Proyecto: a project's rows are Pendientes rows and act like them. Every «⋯» entry and subtask does something, a tick and a star
// answer at the tap, done work folds into «Completados», a refusal comes back.
describe('proyecto', () => {
  beforeAll(() => useStubs('proyecto'))

  const TODAY = '2026-12-18'
  const row = (name, values = {}) => ({
    doctype: 'ToDo',
    name,
    description: `Tarea ${name}`,
    status: 'Open',
    state: 'open',
    priority: 'Medium',
    modified: 'v1',
    mine: true,
    steps: [],
    ...values,
  })
  let capped = false
  const answer = () => ({
    rows_capped: capped,
    project: {
      name: 'PROJ-1',
      project_name: 'Campaña',
      status: 'Open',
      // At the server's cap its totals count past the rows it sent.
      ...(capped
        ? { total: 600, done: 200, overdue: 10 }
        : { total: 3, done: 1, overdue: 1 }),
      late: true,
      can_write: true,
    },
    rows: [
      row('A', {
        doctype: 'CRM Task',
        date: '2026-12-10',
        group: 'overdue',
        reference_type: 'CRM Deal',
        reference_name: 'D-1',
        reference_label: 'Ana López',
      }),
      row('B', {
        steps: [{ index: 0, text: 'Imprimir', checked: false }],
      }),
      row('C', { status: 'Closed', state: 'done', date: '2026-12-01' }),
    ],
    today: TODAY,
    capabilities: { pendientes: true },
  })

  let app, root, reads
  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }
  const article = (name) =>
    [...root.querySelectorAll('[data-key-row]')].find((node) =>
      node.textContent.includes(`Tarea ${name}`),
    )
  const option = (name, label) =>
    article(name).querySelector(`[data-option="${label}"]`)
  const section = (key) =>
    root.querySelector(`[data-proyecto-section="${key}"]`)
  const calls = (method) =>
    state.api.mock.calls.filter(([name]) => name === method)

  async function mount() {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(Proyecto, { name: 'PROJ-1' }) })
    app.config.globalProperties.__ = globalThis.__
    app.component('RouterLink', {
      setup:
        (_p, { slots }) =>
        () =>
          h('a', slots.default?.()),
    })
    app.mount(root)
    await vi.waitFor(() => expect(article('A')).toBeTruthy())
  }

  beforeEach(() => {
    reads = 0
    capped = false
    let version = 1
    state.api.mockReset()
    state.api.mockImplementation(async (method, args) => ({
      row: {
        doctype: args.doctype,
        name: args.name,
        modified: `v${++version}`,
      },
    }))
    state.call.mockReset()
    state.call.mockImplementation(async (method) => {
      if (method.endsWith('.proyecto')) {
        reads++
        return answer()
      }
      return { task: 'A', title: 'Llamar', actions: [] }
    })
    state.toast.success.mockReset()
    state.toast.error.mockReset()
    shellBoot.value = {
      modules: {
        proyectos: { enabled: true, capabilities: { pendientes: true } },
        pendientes: { enabled: true, today: TODAY, capabilities: {} },
      },
    }
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  it('reads overdue one way, red on the end date only, and folds done work', async () => {
    await mount()
    expect(root.querySelector('[data-proyecto-progress]').textContent).toMatch(
      /1 of 3 done\s+·\s+1 overdue/,
    )
    expect(
      root.querySelector('[data-proyecto-progress] .text-ink-red-7'),
    ).toBeNull()
    expect(section('overdue').querySelector('h2').textContent).toContain(
      'Overdue',
    )
    // «Completados 1», folded: no struck row and no «Completado» line under it.
    const fold = root.querySelector('[data-proyecto-done]')
    expect(fold.getAttribute('aria-expanded')).toBe('false')
    expect(fold.textContent).toMatch(/Completed\s*1/)
    expect(article('C')).toBeUndefined()
    fold.click()
    await flush()
    expect(article('C').textContent).not.toContain('Completed')
  })

  it('makes a call from every «⋯» entry and subtask of my open rows', async () => {
    await mount()
    // ¿Qué pasó? on a follow-up of a deal opens its outcomes.
    option('A', 'What happened?').click()
    await vi.waitFor(() =>
      expect(state.call).toHaveBeenCalledWith(
        'crm.api.follow_up_outcomes.options',
        { task: 'A' },
      ),
    )
    // Destacar: the star shows at the tap, then the write goes.
    option('B', 'Star').click()
    await nextTick()
    expect(article('B').querySelector('[aria-pressed="true"]')).not.toBeNull()
    await vi.waitFor(() =>
      expect(state.api).toHaveBeenCalledWith(
        'update',
        expect.objectContaining({
          name: 'B',
          values: { priority: 'High' },
          fila: 0,
        }),
      ),
    )
    // A subtask ticks at the tap, with the version the star's answer left.
    article('B').querySelector('[aria-expanded]').click()
    await nextTick()
    article('B').querySelector('li [role="checkbox"]').click()
    await nextTick()
    expect(
      article('B')
        .querySelector('li [role="checkbox"]')
        .getAttribute('aria-checked'),
    ).toBe('true')
    await vi.waitFor(() => expect(calls('check')).toHaveLength(1))
    expect(calls('check')[0][1]).toMatchObject({
      index: 0,
      checked: true,
      modified: 'v2',
    })
    // A reschedule moves the row to its day at the tap, with Undo.
    option('B', 'Reschedule: Tomorrow').click()
    await nextTick()
    expect(section('upcoming').textContent).toContain('Tarea B')
    expect(state.toast.success.mock.calls.at(-1)[1].action.label).toBe('Undo')
    await vi.waitFor(() =>
      expect(state.api).toHaveBeenCalledWith(
        'reschedule',
        expect.objectContaining({ name: 'B', date: '2026-12-19' }),
      ),
    )
    // Hecho y programar siguiente: one tap opens its dialog on that row.
    option('A', 'Done and schedule next').click()
    await vi.waitFor(() =>
      expect(
        root.querySelector('[data-dialog="Done and schedule next"]'),
      ).not.toBeNull(),
    )
    const next = root.querySelector(
      '[data-dialog] textarea[data-control="What comes next?"]',
    )
    next.value = 'Mandar la factura'
    next.dispatchEvent(new Event('input'))
    await nextTick()
    root.querySelector('[data-dialog] form').dispatchEvent(new Event('submit'))
    await vi.waitFor(() =>
      expect(state.api).toHaveBeenCalledWith(
        'complete',
        expect.objectContaining({ doctype: 'CRM Task', name: 'A' }),
      ),
    )
  })

  it('ticks at once, slides into Completados with Undo, and reads once after the run', async () => {
    await mount()
    article('B').querySelector('[data-row-complete]').click()
    await nextTick()
    expect(
      article('B')
        .querySelector('[data-row-complete]')
        .getAttribute('aria-checked'),
    ).toBe('true')
    await vi.waitFor(() =>
      expect(root.querySelector('[data-proyecto-done]').textContent).toMatch(
        /Completed\s*2/,
      ),
    )
    expect(root.querySelector('[data-proyecto-progress]').textContent).toMatch(
      /2 of 3 done/,
    )
    expect(calls('complete')[0][1]).toMatchObject({ name: 'B', fila: 0 })
    // Undo from the toast: back to its section, after the complete's version.
    state.toast.success.mock.calls.at(-1)[1].action.onClick()
    await nextTick()
    expect(section('undated').textContent).toContain('Tarea B')
    await vi.waitFor(() => expect(calls('reopen')).toHaveLength(1))
    expect(calls('reopen')[0][1].modified).toBe('v2')
    // One read of the project after the run, not one per tap.
    await vi.waitFor(() => expect(reads).toBe(2))
  })

  it('puts a refused star back and says why', async () => {
    await mount()
    state.api.mockImplementation(async () => {
      throw Object.assign(new Error('nope'), {
        exc_type: 'PermissionError',
        messages: ['Solo quien lo tiene asignado puede cambiarlo.'],
      })
    })
    option('B', 'Star').click()
    await nextTick()
    expect(article('B').querySelector('[aria-pressed="true"]')).not.toBeNull()
    await vi.waitFor(() => expect(state.toast.error).toHaveBeenCalled())
    expect(article('B').querySelector('[aria-pressed="true"]')).toBeNull()
    // Trying again cannot help a refusal: no «Reintentar» on it.
    expect(state.toast.error.mock.calls.at(-1)[1].action).toBeUndefined()
  })

  it('a reasoned «no» from the server puts the row back with its words and no Retry', async () => {
    await mount()
    state.api.mockImplementation(async () => {
      throw Object.assign(new Error('x'), {
        exc_type: 'ValidationError',
        status: 417,
        messages: ['Reabre el pendiente antes de cambiar su fecha.'],
      })
    })
    option('B', 'Reschedule: Tomorrow').click()
    await nextTick()
    expect(section('upcoming').textContent).toContain('Tarea B')
    await vi.waitFor(() => expect(state.toast.error).toHaveBeenCalled())
    await nextTick()
    expect(section('upcoming')?.textContent || '').not.toContain('Tarea B')
    expect(section('undated').textContent).toContain('Tarea B')
    const [text, options] = state.toast.error.mock.calls.at(-1)
    expect(text).toContain('Reabre el pendiente antes de cambiar su fecha.')
    expect(options.action).toBeUndefined()
  })

  it('a newer save by someone else puts the run on that row back, offers Refresh and sends nothing more for it', async () => {
    await mount()
    state.api.mockImplementation(async (method, args) => {
      if (method === 'complete')
        throw Object.assign(new Error('changed'), {
          exc_type: 'TimestampMismatchError',
          status: 417,
          messages: ['Otra persona lo guardó antes.'],
        })
      return { row: { doctype: args.doctype, name: args.name, modified: 'v9' } }
    })
    const check = () => article('B').querySelector('[data-row-complete]')
    // «Hecho», then the star from «⋯» on the same row while the first write is out.
    check().click()
    option('B', 'Star').click()
    await nextTick()
    expect(check().getAttribute('aria-checked')).toBe('true')
    await vi.waitFor(() => expect(state.toast.error).toHaveBeenCalled())
    await flush()
    // Both answers are taken back: open and unstarred, one toast to re-read.
    expect(check().getAttribute('aria-checked')).toBe('false')
    expect(article('B').querySelector('[aria-pressed="true"]')).toBeNull()
    expect(state.toast.error).toHaveBeenCalledTimes(1)
    expect(state.toast.error.mock.calls[0][1].action.label).toBe('Refresh')
    // The star would meet the same newer version: it is never sent.
    expect(calls('update')).toHaveLength(0)
    expect(root.querySelector('[data-proyecto-done]').textContent).toMatch(
      /Completed\s*1/,
    )
  })

  it('«Retry» after a lost answer sends the same request again', async () => {
    await mount()
    let lost = true
    state.api.mockImplementation(async (method, args) => {
      if (method === 'complete' && lost) {
        lost = false
        throw Object.assign(new Error('lost'), {
          guard: { code: 'network', message: 'No connection', actions: [] },
        })
      }
      return { row: { doctype: args.doctype, name: args.name, modified: 'v9' } }
    })
    const check = () => article('B').querySelector('[data-row-complete]')
    check().click()
    await vi.waitFor(() => expect(state.toast.error).toHaveBeenCalled())
    await nextTick()
    expect(check().getAttribute('aria-checked')).toBe('false')
    const retry = state.toast.error.mock.calls.at(-1)[1].action
    expect(retry.label).toBe('Retry')
    retry.onClick()
    await nextTick()
    expect(check().getAttribute('aria-checked')).toBe('true')
    await vi.waitFor(() => expect(calls('complete')).toHaveLength(2))
    const [first, second] = calls('complete').map(([, args]) => args)
    expect(second.request_id).toBeTruthy()
    expect(second).toEqual(first)
    await vi.waitFor(() =>
      expect(root.querySelector('[data-proyecto-done]').textContent).toMatch(
        /Completed\s*2/,
      ),
    )
  })

  // The sheets close at the tap: the page shows the save at once and the one
  // quiet read after the run is the only read of the project.
  const newPendienteButton = () =>
    [...root.querySelectorAll('button')].find(
      (node) => node.textContent === 'New pendiente',
    )
  const stillOneReadAfter = async () => {
    await flush()
    expect(reads).toBe(1)
    await vi.waitFor(() => expect(reads).toBe(2))
    await new Promise((done) => setTimeout(done, 120))
    expect(reads).toBe(2)
  }

  it('«Guardar pendiente» puts the new pendiente in its section at the tap, greyed, and reads the project once after', async () => {
    await mount()
    let created
    state.api.mockImplementation((method) =>
      method === 'create'
        ? new Promise((done) => (created = done))
        : Promise.resolve({ rows: [] }),
    )
    newPendienteButton().click()
    await vi.waitFor(() =>
      expect(
        root.querySelector('textarea[data-control="What needs to happen?"]'),
      ).not.toBeNull(),
    )
    const title = root.querySelector(
      'textarea[data-control="What needs to happen?"]',
    )
    title.value = 'Pedir cotización'
    title.dispatchEvent(new Event('input'))
    await nextTick()
    title.closest('form').dispatchEvent(new Event('submit'))
    await nextTick()
    const shown = () =>
      [...section('today').querySelectorAll('[data-key-row]')].find((node) =>
        node.textContent.includes('Pedir cotización'),
      )
    expect(shown().className).toContain('opacity-70')
    expect(root.querySelector('[data-proyecto-progress]').textContent).toMatch(
      /1 of 4 done/,
    )
    await vi.waitFor(() => expect(calls('create')).toHaveLength(1))
    expect(calls('create')[0][1]).toMatchObject({
      description: 'Pedir cotización',
      project: 'PROJ-1',
      date: TODAY,
    })
    created({
      row: row('N', {
        description: 'Pedir cotización',
        date: TODAY,
        project: 'PROJ-1',
      }),
    })
    await flush()
    expect(shown().className).not.toContain('opacity-70')
    expect(root.querySelector('[data-empty="loading"]')).toBeNull()
    await stillOneReadAfter()
  })

  it('«Hecho y programar» marks the row done at the tap and reads the project once after', async () => {
    await mount()
    let done
    state.api.mockImplementation((method) =>
      method === 'complete'
        ? new Promise((resolve) => (done = resolve))
        : Promise.resolve({ rows: [] }),
    )
    option('B', 'Done and schedule next').click()
    await vi.waitFor(() =>
      expect(
        root.querySelector('[data-dialog="Done and schedule next"]'),
      ).not.toBeNull(),
    )
    const next = root.querySelector(
      '[data-dialog] textarea[data-control="What comes next?"]',
    )
    next.value = 'Mandar la factura'
    next.dispatchEvent(new Event('input'))
    await nextTick()
    root.querySelector('[data-dialog] form').dispatchEvent(new Event('submit'))
    await nextTick()
    expect(root.querySelector('[data-dialog]')).toBeNull()
    expect(root.querySelector('[data-proyecto-done]').textContent).toMatch(
      /Completed\s*2/,
    )
    await vi.waitFor(() => expect(calls('complete')).toHaveLength(1))
    expect(calls('complete')[0][1]).toMatchObject({ name: 'B', fila: 0 })
    done({
      row: { doctype: 'ToDo', name: 'B', modified: 'v2' },
      created: { doctype: 'ToDo', name: 'N' },
    })
    await stillOneReadAfter()
    expect(state.toast.success.mock.calls.at(-1)[0]).toBe(
      'Done. Next pendiente scheduled.',
    )
  })

  it('counts from the project when the server cut its rows', async () => {
    capped = true
    await mount()
    // Three rows on screen, but the server's totals say how the project stands.
    expect(root.querySelector('[data-proyecto-progress]').textContent).toMatch(
      /200 of 600 done\s+·\s+10 overdue/,
    )
    article('B').querySelector('[data-row-complete]').click()
    await vi.waitFor(() => expect(calls('complete')).toHaveLength(1))
    expect(root.querySelector('[data-proyecto-progress]').textContent).toMatch(
      /200 of 600 done/,
    )
  })
})

// Pendientes: a run of taps costs its writes and one read of the list, and a
// reschedule moves the row to its section at the tap, with Undo.
describe('pendientesLista', () => {
  beforeAll(() => useStubs('proyecto'))

  const TODAY = '2026-12-18'
  const row = (name, values = {}) => ({
    doctype: 'ToDo',
    name,
    description: `Tarea ${name}`,
    status: 'Open',
    state: 'open',
    priority: 'Medium',
    date: TODAY,
    group: 'today',
    modified: 'v1',
    mine: true,
    steps: [],
    ...values,
  })
  const queue = () => ({
    sections: {
      overdue: { rows: [], count: { value: 0 }, has_more: false },
      today: {
        rows: ['1', '2', '3', '4', '5'].map((name) => row(name)),
        count: { value: 5 },
        has_more: false,
      },
      upcoming: {
        rows: later.map(([name, date]) =>
          row(name, { date, group: 'upcoming' }),
        ),
        count: { value: later.length },
        has_more: false,
      },
      undated: { rows: [], count: { value: 0 }, has_more: false },
    },
    done: { value: 2, capped: false },
  })

  let app, root, reads
  // «Próximos» rows ([name, day]) a spec drags among.
  let later = []
  const article = (name) =>
    [...root.querySelectorAll('[data-key-row]')].find((node) =>
      node.textContent.includes(`Tarea ${name}`),
    )
  const section = (group) =>
    root.querySelector(`section[aria-labelledby="pendientes-${group}"]`)
  const calls = (method) =>
    state.api.mock.calls.filter(([name]) => name === method)

  beforeEach(() => {
    reads = 0
    later = []
    let version = 1
    sessionStorage.clear()
    state.api.mockReset()
    state.api.mockImplementation(async (method, args) => {
      if (method === 'queue') {
        reads++
        return queue()
      }
      return {
        row: {
          doctype: args.doctype,
          name: args.name,
          modified: `v${++version}`,
        },
      }
    })
    state.toast.success.mockReset()
    state.toast.error.mockReset()
    shellBoot.value = {
      modules: {
        pendientes: {
          key: 'pendientes',
          enabled: true,
          user: 'vendedor@example.test',
          today: TODAY,
          sources: { ToDo: true },
          capabilities: { read: true, create: false },
        },
      },
    }
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(Pendientes) })
    app.config.globalProperties.__ = globalThis.__
    app.component('RouterLink', {
      setup:
        (_p, { slots }) =>
        () =>
          h('a', slots.default?.()),
    })
    app.mount(root)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  it('five ticks in a row: five writes and one read of the list', async () => {
    await vi.waitFor(() => expect(article('5')).toBeTruthy())
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      for (const name of ['1', '2', '3', '4', '5'])
        article(name).querySelector('[data-row-complete]').click()
      // the rows slide into «Completados» before any answer is read
      await vi.advanceTimersByTimeAsync(400)
      expect(root.querySelectorAll('[data-key-row]')).toHaveLength(0)
      // the writes run one after another, then the run settles: one read
      await vi.advanceTimersByTimeAsync(2000)
      expect(calls('complete')).toHaveLength(5)
      expect(calls('complete').every(([, args]) => args.fila === 0)).toBe(true)
      expect(reads).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('moves a rescheduled row to its section at the tap, and Undo brings it back', async () => {
    await vi.waitFor(() => expect(article('3')).toBeTruthy())
    article('3').querySelector('[data-option="Reschedule: Tomorrow"]').click()
    await nextTick()
    expect(section('upcoming').textContent).toContain('Tarea 3')
    expect(section('today').textContent).not.toContain('Tarea 3')
    state.toast.success.mock.calls.at(-1)[1].action.onClick()
    await nextTick()
    expect(section('today').textContent).toContain('Tarea 3')
    await vi.waitFor(() => expect(calls('reschedule')).toHaveLength(2))
    expect(calls('reschedule').map(([, args]) => args.date)).toEqual([
      '2026-12-19',
      TODAY,
    ])
    // The way back carries the version the first move left.
    expect(calls('reschedule')[1][1].modified).toBe('v2')
  })

  it('a row dragged among another day takes that day like any reschedule, then the order', async () => {
    app.unmount()
    later = [
      ['U1', '2026-12-20'],
      ['U2', '2026-12-21'],
    ]
    drops.length = 0
    root.replaceChildren()
    app = createApp({ render: () => h(Pendientes) })
    app.config.globalProperties.__ = globalThis.__
    app.component('RouterLink', {
      setup:
        (_p, { slots }) =>
        () =>
          h('a', slots.default?.()),
    })
    app.mount(root)
    await vi.waitFor(() => expect(article('U2')).toBeTruthy())
    // U2 dropped above U1: it joins U1's day.
    await drops.at(-1)({
      list: 'upcoming',
      key: 'ToDo:U2',
      keys: ['ToDo:U2', 'ToDo:U1'],
    })
    expect(calls('reschedule')).toHaveLength(1)
    expect(calls('reschedule')[0][1]).toMatchObject({
      name: 'U2',
      date: '2026-12-20',
      modified: 'v1',
      fila: 0,
    })
    expect(calls('reschedule')[0][1].request_id).toBeTruthy()
    // The order goes after the day, with both rows of that day.
    const order = calls('reorder')
    expect(order).toHaveLength(1)
    expect(order[0][1].rows.map((item) => item.name)).toEqual(['U2', 'U1'])
    expect(state.api.mock.calls.map(([method]) => method).slice(-2)).toEqual([
      'reschedule',
      'reorder',
    ])
    // Undo, as every reschedule has: back to its day, after the version it left.
    const toastArgs = state.toast.success.mock.calls.at(-1)
    expect(toastArgs[1].action.label).toBe('Undo')
    toastArgs[1].action.onClick()
    await vi.waitFor(() => expect(calls('reschedule')).toHaveLength(2))
    expect(calls('reschedule')[1][1]).toMatchObject({
      date: '2026-12-21',
      modified: 'v2',
    })
  })

  it('drops the desktop side column, puts «Todos» first in chips and scopes, and cancels the search timer on unmount', async () => {
    state.router.replace.mockReset()
    await vi.waitFor(() => expect(article('1')).toBeTruthy())
    expect(
      root.querySelector('[data-module-layout]').getAttribute('data-aside'),
    ).toBe('false')
    expect(
      root
        .querySelector('[data-appbar]')
        .getAttribute('data-scopes')
        .split(',')[0],
    ).toBe('mine')
    const chips = [
      ...root.querySelectorAll(
        '[data-pendientes-herramientas] [data-ui-filter-chips] [data-chip]',
      ),
    ]
    expect(chips.map((node) => node.getAttribute('data-chip'))).toEqual([
      '',
      'hoy',
      'upcoming',
      'assigned',
    ])
    expect(
      root.querySelector(
        '[data-pendientes-herramientas] [data-ui-filters-chip]',
      ),
    ).not.toBeNull()
    // Type into search, unmount (opening a Pendiente), advance 300 ms: route stays.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const input = root.querySelector('input[data-list-search]')
      expect(input).not.toBeNull()
      input.value = 'cotización'
      input.dispatchEvent(new Event('input'))
      await nextTick()
      app.unmount()
      app = null
      await vi.advanceTimersByTimeAsync(300)
      expect(state.router.replace).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows «Todos» first in phone FilterChips at 305 px and uses a tenant-neutral QuickAdd placeholder', async () => {
    const savedWidth = window.innerWidth
    Object.defineProperty(window, 'innerWidth', {
      value: 305,
      configurable: true,
      writable: true,
    })
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    try {
      const phoneChips = [
        ...root.querySelectorAll(
          '[data-pendientes-views] [data-ui-filter-chips] [data-chip]',
        ),
      ]
      expect(phoneChips.map((node) => node.getAttribute('data-chip'))).toEqual([
        '',
        'hoy',
        'upcoming',
        'assigned',
      ])
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        value: savedWidth,
        configurable: true,
        writable: true,
      })
      window.dispatchEvent(new Event('resize'))
    }
    const qaEl = document.createElement('div')
    const qaApp = createApp({
      render: () => h(QuickAdd, { today: TODAY, me: 'vendedor@example.test' }),
    })
    qaApp.config.globalProperties.__ = globalThis.__
    qaApp.mount(qaEl)
    await nextTick()
    const placeholder = qaEl
      .querySelector('[data-quick-add-input]')
      .getAttribute('placeholder')
    expect(placeholder).toBe(
      'Add a pendiente: «Call the supplier tomorrow 5 pm»',
    )
    expect(placeholder).not.toMatch(/Olga/i)
    qaApp.unmount()
  })

  it('uses secondary-container selection and StatusChip in PendienteRow', async () => {
    const rowEl = document.createElement('div')
    const rowApp = createApp({
      render: () =>
        h(PendienteRow, {
          row: row('S', {
            doctype: 'CRM Task',
            state: 'blocked',
          }),
          today: TODAY,
          selected: true,
        }),
    })
    rowApp.config.globalProperties.__ = globalThis.__
    rowApp.mount(rowEl)
    await nextTick()
    const card = rowEl.querySelector('[data-key-row]')
    expect(card.className).toContain('bg-[var(--muelle-secondary-container)]')
    expect(card.className).toContain(
      'text-[var(--muelle-on-secondary-container)]',
    )
    const chips = [...rowEl.querySelectorAll('[data-ui-status]')]
    expect(chips.map((c) => c.getAttribute('data-tone'))).toEqual([
      'danger',
      'neutral',
    ])
    rowApp.unmount()
  })

  it('Proyectos puts «all» first with open default, drops aside and lede, and cancels search timer on unmount', async () => {
    expect(PROYECTOS_SCOPES).toEqual(['all', 'open', 'hold', 'done'])
    expect(normalizeScope(undefined)).toBe('open')
    state.router.replace.mockReset()
    state.call.mockReset()
    state.call.mockResolvedValue({
      rows: [],
      counts: { all: { value: 8 }, open: { value: 2 }, done: { value: 6 } },
      today: TODAY,
    })
    shellBoot.value = {
      ...shellBoot.value,
      modules: {
        ...shellBoot.value.modules,
        proyectos: { enabled: true, capabilities: { create: true } },
      },
    }
    const pEl = document.createElement('div')
    document.body.appendChild(pEl)
    const pApp = createApp({ render: () => h(Proyectos) })
    pApp.config.globalProperties.__ = globalThis.__
    pApp.component('RouterLink', {
      setup:
        (_p, { slots }) =>
        () =>
          h('a', slots.default?.()),
    })
    pApp.mount(pEl)
    await vi.waitFor(() =>
      expect(state.call).toHaveBeenCalledWith('doco.proyectos.api.lista', {
        scope: 'open',
        search: '',
      }),
    )
    expect(
      pEl.querySelector('[data-module-layout]').getAttribute('data-aside'),
    ).toBe('false')
    expect(pEl.querySelector('[data-appbar]').getAttribute('data-scopes')).toBe(
      'all,open,hold,done',
    )
    const pChips = [
      ...pEl.querySelectorAll(
        '[data-proyectos-herramientas] [data-ui-filter-chips] [data-chip]',
      ),
    ]
    expect(pChips.map((node) => node.getAttribute('data-chip'))).toEqual([
      '',
      'open',
      'hold',
      'done',
    ])
    expect(pEl.textContent).not.toContain('A project groups the pendientes')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const input = pEl.querySelector('input[data-list-search]')
      input.value = 'campaña'
      input.dispatchEvent(new Event('input'))
      await nextTick()
      pApp.unmount()
      await vi.advanceTimersByTimeAsync(300)
      expect(state.router.replace).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
      pEl.remove()
    }
  })
})

// Lane `pendiente-registro`: phone record docks «Marcar hecho» / «Reabrir» via
// <Fab dock="extended">, keeps Edit + «⋯» in AppBar #actions and the state chip
// in #summary, drops duplicate h1 and bottom-14 bars, cuts photos with
// prepareImage + uploadAttachment and opens images in MediaViewer.
describe('pendienteRegistro', () => {
  beforeAll(() => useStubs('proyecto'))

  let app, root
  const initialWidth = window.innerWidth

  function setWidth(px) {
    Object.defineProperty(window, 'innerWidth', {
      value: px,
      configurable: true,
      writable: true,
    })
    window.dispatchEvent(new Event('resize'))
  }

  function mount(component, props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.component('RouterLink', {
      setup:
        (_p, { slots }) =>
        () =>
          h('a', slots.default?.()),
    })
    app.mount(root)
  }

  const baseRow = (extra = {}) => ({
    doctype: 'ToDo',
    name: 'TD-1',
    description: 'Revisar exhibición de mostrador',
    status: 'Open',
    state: 'open',
    date: '2026-10-18',
    group: 'overdue',
    modified: '2026-12-18 09:00:00',
    mine: true,
    can_change: true,
    can_comment: true,
    cancelled: false,
    next: [],
    files: [],
    ...extra,
  })

  beforeEach(() => {
    state.api.mockReset()
    state.aprobaciones.mockReset()
    state.prepare.mockReset().mockImplementation(async (file) => file)
    state.upload.mockReset()
    state.toast.success.mockReset()
    state.toast.error.mockReset()
    shellBoot.value = {
      modules: {
        pendientes: {
          key: 'pendientes',
          enabled: true,
          user: 'vero@shop.test',
          full_name: 'Vero',
          today: '2026-12-18',
          capabilities: { read: true, create: true },
        },
      },
    }
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    setWidth(initialWidth)
  })

  it('phone Pendiente docks Mark done in Fab dock="extended", puts pencil and «⋯» in AppBar, drops h1 and bottom-14', async () => {
    setWidth(412)
    state.api.mockResolvedValueOnce(baseRow())
    mount(Pendiente, { source: 'todo', name: 'TD-1' })
    await vi.waitFor(() =>
      expect(
        root.querySelector('[data-testid="pendiente-primary-action"]'),
      ).not.toBeNull(),
    )
    // Title once (in AppBar, no in-page h1) and state chip in AppBar #summary.
    expect(root.querySelector('h1')).toBeNull()
    expect(root.querySelector('[data-appbar-title]').textContent).toContain(
      'Revisar exhibición de mostrador',
    )
    expect(
      root.querySelector(
        '[data-appbar-summary] [data-testid="pendiente-summary"]',
      ).textContent,
    ).toContain('Late')
    // Pencil and «⋯» in AppBar #actions.
    const editBtn = root.querySelector(
      '[data-appbar-actions] [data-testid="pendiente-edit"]',
    )
    const moreBtn = root.querySelector(
      '[data-appbar-actions] [data-testid="pendiente-more"]',
    )
    expect(editBtn.getAttribute('aria-label')).toBe('Edit pendiente')
    expect(moreBtn.getAttribute('aria-label')).toBe('More actions')
    // No private fixed bottom-14 bar; Fab dock="extended" carries Mark done.
    expect(root.querySelector('.bottom-14')).toBeNull()
    const fab = root.querySelector('[data-testid="pendiente-primary-action"]')
    expect(fab.getAttribute('data-dock')).toBe('extended')
    expect(fab.textContent.trim()).toBe('Mark done')
    state.api.mockResolvedValueOnce({
      row: baseRow({ status: 'Closed', modified: 'v2' }),
    })
    fab.click()
    await vi.waitFor(() =>
      expect(state.api).toHaveBeenCalledWith(
        'complete',
        expect.objectContaining({ doctype: 'ToDo', name: 'TD-1' }),
      ),
    )
  })

  it('overdue «Vence» reads in red without «Overdue», hides unlinked «Registro», and keeps «Para» in ink', async () => {
    setWidth(1280)
    state.api.mockResolvedValueOnce(baseRow({ reference_name: null }))
    mount(PendienteDetail, { doctype: 'ToDo', name: 'TD-1', docked: true })
    await vi.waitFor(() =>
      expect(root.querySelector('[data-pendiente-due]')).not.toBeNull(),
    )
    const due = root.querySelector('[data-pendiente-due]')
    expect(due.className).toContain('text-ink-red-7')
    expect(due.textContent).toContain('61 days ago')
    expect(due.textContent).not.toContain('Overdue')
    expect(root.querySelector('[data-pendiente-record]')).toBeNull()
    expect(root.textContent).not.toContain('Not linked to a record')
    const assignee = root.querySelector('[data-pendiente-assignee]')
    expect(assignee.className).toContain('text-ink-gray-9')
    expect(assignee.className).not.toContain('text-ink-blue-link')
  })

  it('uses tonal Mark done in the desktop split (:primary="false") and filled on the full page', async () => {
    setWidth(1280)
    state.api.mockResolvedValueOnce(baseRow())
    mount(PendienteDetail, {
      doctype: 'ToDo',
      name: 'TD-1',
      wide: false,
      primary: false,
    })
    await vi.waitFor(() =>
      expect(root.querySelector('[data-pendiente-actions]')).not.toBeNull(),
    )
    const splitBtn = [
      ...root.querySelectorAll('[data-pendiente-actions] button'),
    ].find((b) => b.textContent.trim() === 'Mark done')
    expect(splitBtn.getAttribute('data-variant')).toBe('subtle')
    app.unmount()
    root.remove()

    state.api.mockResolvedValueOnce(baseRow())
    mount(PendienteDetail, { doctype: 'ToDo', name: 'TD-1', docked: true })
    await vi.waitFor(() =>
      expect(root.querySelector('[data-pendiente-actions]')).not.toBeNull(),
    )
    const pageBtn = [
      ...root.querySelectorAll('[data-pendiente-actions] button'),
    ].find((b) => b.textContent.trim() === 'Mark done')
    expect(pageBtn.getAttribute('data-variant')).toBe('solid')
  })

  it('ApprovalAsk removes the fixed bottom-14 bar and docks settleable decisions in Fab dock="extended" on a phone', async () => {
    setWidth(412)
    state.aprobaciones.mockResolvedValueOnce({
      asks: [
        {
          todo: 'TODO-5',
          kind: 'compras.review',
          requested_by_name: 'Ana',
          text: 'Revisar compra',
        },
      ],
    })
    mount(ApprovalAsk, {
      doctype: 'Purchase Order',
      name: 'PO-5',
      settleKinds: ['compras.review'],
      settleLabel: 'Reviewed',
    })
    await vi.waitFor(() =>
      expect(
        root.querySelector('[data-testid="approval-ask-settle"]'),
      ).not.toBeNull(),
    )
    expect(root.querySelector('.bottom-14')).toBeNull()
    const fab = root.querySelector('[data-testid="approval-ask-settle"]')
    expect(fab.getAttribute('data-dock')).toBe('extended')
    expect(fab.textContent.trim()).toBe('Reviewed')
  })

  it('runs prepareImage before uploadAttachment and opens photos in MediaViewer', async () => {
    setWidth(1280)
    const created = URL.createObjectURL
    URL.createObjectURL = vi.fn(() => 'blob:resized')
    const resized = new File(['small'], 'vitrina.jpg', { type: 'image/jpeg' })
    state.prepare.mockResolvedValueOnce(resized)
    state.upload.mockResolvedValueOnce({
      name: 'F-9',
      file_name: 'vitrina.jpg',
      file_url: '/private/files/vitrina.jpg',
    })
    state.api.mockResolvedValueOnce(baseRow())
    try {
      mount(PendienteDetail, { doctype: 'ToDo', name: 'TD-1', docked: true })
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-testid="record-activity"]'),
        ).not.toBeNull(),
      )
      const input = root.querySelector('input[type="file"]:not([capture])')
      const raw = new File(['huge'], 'vitrina.jpg', { type: 'image/jpeg' })
      Object.defineProperty(input, 'files', {
        value: [raw],
        configurable: true,
      })
      input.dispatchEvent(new Event('change'))
      await vi.waitFor(() => expect(state.upload).toHaveBeenCalledTimes(1))
      expect(state.prepare).toHaveBeenCalledWith(raw)
      expect(state.upload).toHaveBeenCalledWith({
        doctype: 'ToDo',
        name: 'TD-1',
        file: resized,
      })
      await vi.waitFor(() =>
        expect(root.querySelector('[data-attachment-media]')).not.toBeNull(),
      )
      expect(root.querySelector('a[target="_blank"]')).toBeNull()
      root.querySelector('[data-attachment-media]').click()
      await vi.waitFor(() =>
        expect(root.querySelector('[data-ui-viewer]')).not.toBeNull(),
      )
      expect(
        root.querySelector('[data-ui-viewer]').getAttribute('data-viewer-url'),
      ).toBe('/private/files/vitrina.jpg')
    } finally {
      URL.createObjectURL = created
    }
  })
})
