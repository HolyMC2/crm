import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, effectScope, h, nextTick, reactive, ref } from 'vue'
import WeekHours from '@/components/Settings/Inbox/WeekHours.vue'
import InboxPeople from '@/components/Settings/Inbox/InboxPeople.vue'
import InboxMacros from '@/components/Settings/Inbox/InboxMacros.vue'
import AutomationConnection from '@/components/Settings/Automations/AutomationConnection.vue'
import List from '@/components/Settings/AssignmentRules/AssignmentRules.vue'
import Row from '@/components/Settings/AssignmentRules/AssignmentRuleListItem.vue'
import SettingsPage from '@/components/Settings/SettingsPage.vue'
import Pipeline from '@/components/Settings/PipelineSettings.vue'
import {
  emptyReceipt,
  isStageConflictMessage,
  mergeBatchReceipt,
  sampleLabels,
} from '@/utils/shopSalesAdopt'
import Users from '@/components/Settings/Users.vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import CompraReglas from '@/pages/CompraReglas.vue'
import '@/pages/CompraEnvios.vue'
import '@/pages/CompraEnvio.vue'
import '@/components/compras/EnviosResumen.vue'
import '@/pages/CompraDescuentos.vue'
import '@/pages/CompraDescuento.vue'
import '@/components/compras/DescuentosResumen.vue'
import {
  resolveVerticalSections,
  verticalSlotEligible,
  verticalUnavailable,
} from '@/utils/verticalSections'
import { useVerticalConfig } from '@/composables/verticalConfig'
import { useStubs } from './helpers/mockSwitch.js'
import { until } from './helpers/until.js'

const api = vi.hoisted(() => ({
  call: vi.fn(),
  resource: null,
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Avatar',
    'Badge',
    'Button',
    'Dialog',
    'Dropdown',
    'ErrorMessage',
    'FormControl',
    'LoadingIndicator',
    'Popover',
    'Select',
    'Switch',
    'TextInput',
    'Tooltip',
    'call',
    'createDocumentResource',
    'createResource',
    'dayjs',
    'dayjsLocal',
    'getCachedDocumentResource',
    'getConfig',
    'toast',
  ])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      settingsInbox: () => ({
        call: (...args) => api.call(...args),
        toast: api.toast,
        createDocumentResource: () => api.resource,
        getCachedDocumentResource: () => null,
        Button: {
          props: ['label', 'disabled', 'loading', 'type'],
          emits: ['click'],
          setup(p, { emit }) {
            return () =>
              h(
                'button',
                {
                  type: p.type || 'button',
                  disabled: p.disabled || p.loading,
                  onClick: () => emit('click'),
                },
                p.label,
              )
          },
        },
        FormControl: {
          props: ['modelValue', 'label', 'type'],
          emits: ['update:modelValue'],
          setup(p, { emit }) {
            return () =>
              h('input', {
                'aria-label': p.label,
                value: p.modelValue ?? '',
                onInput: (e) => emit('update:modelValue', e.target.value),
              })
          },
        },
      }),
      settingsAssignment: () => ({
        createResource: ({ url }) =>
          url.endsWith('get_assignment_rule_access') ? api2.access : api2.list,
        call: (...args) => api2.call(...args),
        createDocumentResource: vi.fn(),
        getCachedDocumentResource: vi.fn(),
        Button: {
          props: ['label', 'disabled', 'loading'],
          emits: ['click'],
          setup(p, { emit }) {
            return () =>
              h(
                'button',
                {
                  disabled: p.disabled || p.loading,
                  onClick: () => emit('click'),
                },
                p.label,
              )
          },
        },
        Switch: {
          props: ['disabled'],
          render() {
            return h('input', { type: 'checkbox', disabled: this.disabled })
          },
        },
        Dialog: {
          render() {
            return null
          },
        },
        Dropdown: {
          render() {
            return h('div', { 'data-actions': true })
          },
        },
        FormControl: {
          render() {
            return null
          },
        },
        toast: { success: vi.fn(), error: vi.fn() },
      }),
      settingsPage: () => ({
        call: (...args) => api3.call(...args),
        createResource: () => api3.fields,
        createDocumentResource: () => api3.doc,
        getCachedDocumentResource: () => null,
        Button: {
          props: ['label', 'disabled', 'loading'],
          emits: ['click'],
          setup(props, { emit }) {
            return () =>
              h(
                'button',
                {
                  disabled: props.disabled || props.loading,
                  onClick: () => emit('click'),
                },
                props.label,
              )
          },
        },
        LoadingIndicator: {
          render() {
            return null
          },
        },
        Badge: {
          render() {
            return null
          },
        },
        ErrorMessage: {
          props: ['message'],
          render() {
            return h('p', this.message?.message || this.message)
          },
        },
        toast: { error: vi.fn(), success: vi.fn() },
      }),
      settingsPipeline: () => ({
        call: (...args) => api4.call(...args),
        createResource: ({ url, onSuccess }) => {
          const data = url.endsWith('get_pipelines')
            ? [
                { name: 'P1', pipeline_name: 'First' },
                { name: 'P2', pipeline_name: 'Second' },
              ]
            : url.endsWith('get_pipeline_editor_options')
              ? { stages: [], roles: [] }
              : url.endsWith('get_shop_sales_status')
                ? api4.shopStatus
                : null
          if (url.endsWith('get_shop_sales_status') && onSuccess && data)
            Promise.resolve().then(() => onSuccess(data))
          return {
            data,
            reload: api4.reload,
          }
        },
        createDocumentResource: vi.fn(),
        getCachedDocumentResource: vi.fn(),
        Button: {
          props: ['label', 'disabled', 'loading'],
          emits: ['click'],
          setup(p, { emit }) {
            return () =>
              h(
                'button',
                {
                  disabled: p.disabled || p.loading,
                  onClick: () => emit('click'),
                },
                p.label,
              )
          },
        },
        FormControl: {
          props: ['modelValue', 'label', 'type'],
          emits: ['update:modelValue'],
          setup(p, { emit }) {
            return () =>
              h('input', {
                'aria-label': p.label,
                value: p.modelValue,
                type: p.type === 'checkbox' ? 'checkbox' : 'text',
                onInput: (e) => emit('update:modelValue', e.target.value),
              })
          },
        },
        toast: { success: vi.fn() },
      }),
      settingsUsersHiddenModules: () => {
        const plain = (tag) => ({
          props: ['label'],
          setup:
            (props, { slots }) =>
            () =>
              h(tag, {}, [props.label, slots.default?.()]),
        })
        return {
          Avatar: plain('span'),
          TextInput: plain('input'),
          Select: plain('select'),
          Tooltip: plain('span'),
          Dropdown: {
            props: ['options', 'button'],
            setup: (props) => () =>
              h(
                'div',
                {
                  'data-testid': 'menu',
                  'data-options': (props.options || [])
                    .map((option) => option.label)
                    .join(','),
                },
                (props.options || [])
                  .filter((option) => !option.condition || option.condition())
                  .map((option) =>
                    option.component
                      ? h(option.component, { active: false })
                      : h('button', { onClick: option.onClick }, option.label),
                  ),
              ),
          },
          toast: { success: vi.fn(), error: vi.fn() },
          call: (method, args) => {
            state.calls.push([method, args])
            return Promise.resolve()
          },
          createResource: ({ url }) => {
            const resource = reactive({
              data: url === 'crm.api.user.hidden_modules' ? state.hidden : null,
              reload: () => state.calls.push(['reload', url]),
            })
            return resource
          },
        }
      },
      userSettingsCoalesce: () => ({ call: (...args) => call(...args) }),
      reglas: async (importOriginal) => ({
        ...(await importOriginal()),
        toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
      }),
      verticalConfig: () => ({
        call: (...args) => {
          h2.calls.push(args)
          return h2.behavior(...args)
        },
      }),
    },
    () => base,
  )
})

vi.mock('@/components/Controls/Link.vue', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      settingsInbox: () => ({
        default: {
          props: ['modelValue', 'label'],
          emits: ['update:modelValue'],
          setup(p, { emit }) {
            return () =>
              h('input', {
                'aria-label': p.label,
                value: p.modelValue ?? '',
                onInput: (e) => emit('update:modelValue', e.target.value),
              })
          },
        },
      }),
      settingsPipeline: () => ({
        default: {
          render() {
            return null
          },
        },
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/composables/settings', () => ({
  activeSettingsPage: { value: '' },
  showSettings: { value: false },
}))

const api2 = vi.hoisted(() => ({
  list: null,
  access: null,
  call: vi.fn(),
  step: vi.fn(),
}))

vi.mock('@framework/ui', () => ({
  useTelemetry: () => ({ capture: vi.fn() }),
}))

vi.mock('@/utils', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      settingsAssignment: () => ({
        ConfirmDelete: () => [{ label: 'Delete' }],
      }),
      settingsPage: () => ({ getRandom: () => 'stable-test' }),
      settingsUsersHiddenModules: () => ({
        DropdownOption: ({ option }) => h('span', option),
        TemplateOption: ({ option, onClick }) =>
          h('button', { onClick }, option),
        ConfirmDelete: () => [],
      }),
    },
    importOriginal,
  ),
)

vi.mock(
  '@/components/Settings/AssignmentRules/AssignmentRulesList.vue',
  () => ({
    default: {
      render() {
        return h('div', { 'data-rule-list': true }, 'Allowed rules')
      },
    },
  }),
)

const api3 = vi.hoisted(() => ({ call: vi.fn(), fields: null, doc: null }))

vi.mock('@/components/FieldLayout/FieldLayout.vue', () => ({
  default: {
    props: ['data'],
    render() {
      return h('input', {
        value: this.data.title,
        onInput: (e) => (this.data.title = e.target.value),
      })
    },
  },
}))

const api4 = vi.hoisted(() => ({
  call: vi.fn(),
  reload: vi.fn(),
  shopStatus: null,
}))

const state = vi.hoisted(() => ({ admin: true, hidden: {}, calls: [] }))

vi.mock('@/stores/users', () => ({
  usersStore: () => ({
    users: reactive({
      loading: false,
      data: {
        crmUsers: [
          {
            name: 'Administrator',
            full_name: 'Administrator',
            role: 'System Manager',
          },
          { name: 'ana@example.com', full_name: 'Ana', role: 'Sales User' },
          { name: 'beto@example.com', full_name: 'Beto', role: 'Sales User' },
        ],
      },
      reload: () => {},
    }),
    isAdmin: () => state.admin,
    isManager: () => true,
  }),
}))

vi.mock('@/components/Modals/AddExistingUserModal.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/components/ListViews/EmptyState.vue', () => ({
  default: { render: () => null },
}))

const call = vi.fn()

const h2 = vi.hoisted(() => ({
  available: true,
  calls: [],
  behavior: async () => ({ schemaVersion: 1, providers: [] }),
}))

vi.mock('@/utils/crmCapabilities', () => ({ hasApp: () => h2.available }))

describe('settingsInbox', () => {
  beforeAll(() => useStubs('settingsInbox'))

  const cleanups = []

  async function flush() {
    for (let i = 0; i < 12; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  async function mount(component, props = {}) {
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return el
  }

  const buttons = (el, text) =>
    [...el.querySelectorAll('button')].filter((b) =>
      b.textContent.trim().startsWith(text),
    )

  async function click(el, text) {
    buttons(el, text)[0].click()
    await flush()
  }

  function documentResource(doc) {
    const state = reactive({
      doc,
      originalDoc: JSON.parse(JSON.stringify(doc)),
      get isDirty() {
        return JSON.stringify(state.doc) !== JSON.stringify(state.originalDoc)
      },
      save: {
        loading: false,
        submit: vi.fn((_, { onSuccess }) => {
          state.originalDoc = JSON.parse(JSON.stringify(state.doc))
          onSuccess()
        }),
      },
      reload: vi.fn(),
    })
    return state
  }

  beforeEach(() => {
    api.call.mockReset()
    api.toast.success.mockReset()
  })

  afterEach(() => cleanups.splice(0).forEach((fn) => fn()))

  describe('office hours', () => {
    it('shows the times Frappe sends without a leading zero', async () => {
      const doc = ref({
        working_hours: [
          {
            name: 'r1',
            workday: 'Monday',
            start_time: '9:00:00',
            end_time: '18:30:00',
          },
        ],
      })
      const el = await mount(WeekHours, {
        doc: doc.value,
        'onUpdate:doc': (v) => (doc.value = v),
      })
      const [start, end] = el.querySelectorAll('input[type="time"]')
      expect([start.value, end.value]).toEqual(['09:00', '18:30'])
      expect(el.textContent).not.toContain('Ends before it starts')
      start.value = '08:15'
      start.dispatchEvent(new Event('input'))
      await flush()
      expect(doc.value.working_hours[0].start_time).toBe('08:15')
    })
    it('opens a day with the hours of the day before and flags a backwards range', async () => {
      const doc = ref({
        working_hours: [
          {
            name: 'r1',
            workday: 'Monday',
            start_time: '09:00:00',
            end_time: '14:00:00',
          },
          {
            name: 'r2',
            workday: 'Monday',
            start_time: '16:00:00',
            end_time: '19:00:00',
          },
        ],
      })
      const el = await mount(WeekHours, {
        doc: doc.value,
        'onUpdate:doc': (v) => (doc.value = v),
      })
      const tuesday = el.querySelectorAll('[role="switch"]')[1]
      expect(tuesday.getAttribute('aria-checked')).toBe('false')
      tuesday.click()
      await flush()
      const copied = doc.value.working_hours.filter(
        (r) => r.workday === 'Tuesday',
      )
      expect(copied.map((r) => [r.start_time, r.end_time])).toEqual([
        ['09:00:00', '14:00:00'],
        ['16:00:00', '19:00:00'],
      ])
      copied[0].end_time = '08:00'
      await flush()
      expect(el.textContent).toContain('Ends before it starts')
      el.querySelectorAll('[role="switch"]')[0].click()
      await flush()
      expect(doc.value.working_hours.some((r) => r.workday === 'Monday')).toBe(
        false,
      )
    })
  })

  describe('who receives conversations', () => {
    const person = {
      user: 'ana@example.com',
      full_name: 'Ana Ficticia',
      receives_new: true,
      department: '',
      max_open: 0,
      open: 3,
    }
    it('shows each person with their open conversations and saves a change at once', async () => {
      api.call.mockImplementation((method, args) =>
        Promise.resolve(
          method.endsWith('save_agent')
            ? [{ ...person, receives_new: !!args.receives_new }]
            : [person],
        ),
      )
      const el = await mount(InboxPeople, { doc: { auto_assign_enabled: 1 } })
      expect(el.textContent).toContain('Ana Ficticia')
      expect(el.textContent).toContain('3 open')
      expect(el.textContent).toContain('1 of 1 available')
      el.querySelector(
        '[aria-label="Ana Ficticia: Receives new conversations"]',
      ).click()
      await flush()
      expect(api.call).toHaveBeenCalledWith('crm.api.inbox.save_agent', {
        user: 'ana@example.com',
        receives_new: 0,
        department: '',
        max_open: 0,
      })
      expect(el.textContent).toContain('0 of 1 available')
    })
    it('removes a person only on the second tap', async () => {
      api.call.mockImplementation((method) =>
        Promise.resolve(method.endsWith('remove_agent') ? [] : [person]),
      )
      const el = await mount(InboxPeople, { doc: { auto_assign_enabled: 1 } })
      const bin = el.querySelector('[aria-label="Remove from the list"]')
      bin.click()
      await flush()
      expect(api.call).not.toHaveBeenCalledWith(
        'crm.api.inbox.remove_agent',
        expect.anything(),
      )
      await click(el, 'Remove')
      expect(api.call).toHaveBeenCalledWith('crm.api.inbox.remove_agent', {
        user: 'ana@example.com',
      })
      expect(el.textContent).toContain('Nobody is on the list yet')
    })
  })

  describe('macros', () => {
    it('builds a macro step by step and saves the steps in order', async () => {
      api.call.mockImplementation((method) =>
        Promise.resolve(method.endsWith('list_macros') ? [] : {}),
      )
      const el = await mount(InboxMacros, {
        labels: [{ name: 'Garantía', color: 'amber' }],
      })
      await click(el, 'New macro')
      const title = el.querySelector('[aria-label="Name"]')
      title.value = 'Garantía recibida'
      title.dispatchEvent(new Event('input'))
      const reply = el.querySelector('textarea')
      reply.value = 'Recibimos tu equipo.'
      reply.dispatchEvent(new Event('input'))
      await click(el, 'Add a step')
      const label = el.querySelector('[aria-label="Label"]')
      label.value = 'Garantía'
      label.dispatchEvent(new Event('change'))
      await flush()
      await click(el, 'Save macro')
      const [, args] = api.call.mock.calls.find(
        ([m]) => m === 'frappe.client.insert',
      )
      expect(args.doc.title).toBe('Garantía recibida')
      expect(args.doc.actions.map((s) => [s.idx, s.action, s.value])).toEqual([
        [1, 'Send reply', 'Recibimos tu equipo.'],
        [2, 'Add label', 'Garantía'],
      ])
    })
  })

  describe('automation connection', () => {
    const catalog = [
      {
        event: 'lead.created',
        record: 'CRM Lead',
        label: 'A lead was created.',
      },
      {
        event: 'lead.updated',
        record: 'CRM Lead',
        label: 'A lead was changed.',
        watches_fields: true,
      },
      {
        event: 'conversation.updated',
        record: 'CRM Conversation',
        label: 'Team, labels or snooze changed.',
      },
      {
        event: 'conversation.created',
        record: 'CRM Conversation',
        label: 'A customer conversation was opened.',
      },
      ...['created', 'updated', 'submitted', 'cancelled', 'deleted'].map(
        (v) => ({
          event: `document.${v}`,
          record: 'Any record type',
          label: v,
          needs_document_type: true,
          ...(v === 'updated' ? { watches_fields: true } : {}),
        }),
      ),
    ]
    function respond(overrides = {}) {
      api.call.mockImplementation((method, args) => {
        if (method in overrides) return Promise.resolve(overrides[method](args))
        if (method.endsWith('.events')) return Promise.resolve(catalog)
        if (method.endsWith('.summary'))
          return Promise.resolve({
            counts: { Delivered: 4 },
            problems: [],
            blocker: null,
            api_key_ready: false,
          })
        if (method.endsWith('.document_types'))
          return Promise.resolve([
            {
              name: 'Sales Invoice',
              label: 'Sales Invoice',
              module: 'Accounts',
              submittable: true,
            },
          ])
        return Promise.resolve({})
      })
    }
    beforeEach(() => {
      api.resource = documentResource({
        name: 'INT-0001',
        title: 'Fictional flow',
        enabled: 0,
        webhook_url: 'https://hooks.example.com/n8n',
        integration_user: 'n8n@example.com',
        subscriptions: [],
        skip_own_changes: 1,
      })
    })
    it('groups events by what they describe and adds a record type with its usual events', async () => {
      respond()
      vi.useFakeTimers()
      const el = await mount(AutomationConnection, { name: 'INT-0001' })
      expect(el.textContent).toContain('Contacts, leads, deals and inquiries')
      expect(el.textContent).toContain('lead.created')
      const lead = [...el.querySelectorAll('label')].find((l) =>
        l.textContent.includes('lead.created'),
      )
      lead.querySelector('input').click()
      await flush()
      expect(api.resource.doc.subscriptions).toEqual([
        expect.objectContaining({ event: 'lead.created', document_type: null }),
      ])
      const search = el.querySelector('[aria-label="Add a record type"]')
      search.value = 'invoice'
      search.dispatchEvent(new Event('input'))
      vi.advanceTimersByTime(300)
      vi.useRealTimers()
      await flush()
      await click(el, 'Sales Invoice')
      const chosen = api.resource.doc.subscriptions
        .filter((r) => r.document_type === 'Sales Invoice')
        .map((r) => r.event)
      expect(chosen).toEqual([
        'document.created',
        'document.updated',
        'document.submitted',
      ])
      expect(buttons(el, 'Save').length).toBe(1)
    })
    it('lets an update event wait for chosen fields, and only the events that can', async () => {
      respond()
      const el = await mount(AutomationConnection, { name: 'INT-0001' })
      const tick = async (event) => {
        ;[...el.querySelectorAll('label')]
          .find((l) => l.textContent.includes(event))
          .querySelector('input')
          .click()
        await flush()
      }
      const watched = () =>
        [...el.querySelectorAll('label')].filter((l) =>
          l.textContent.includes('Only when these fields change'),
        )
      await tick('lead.created')
      await tick('conversation.updated')
      expect(watched()).toHaveLength(0)
      await tick('lead.updated')
      expect(watched()).toHaveLength(1)
      const input = watched()[0].querySelector('input')
      input.value = ' status, priority '
      input.dispatchEvent(new Event('change'))
      await flush()
      const row = () =>
        api.resource.doc.subscriptions.find((r) => r.event === 'lead.updated')
      expect(row().only_fields).toBe('status, priority')
      input.value = '  '
      input.dispatchEvent(new Event('change'))
      await flush()
      expect(row().only_fields).toBeNull()
      api.resource.doc.subscriptions.push({
        event: 'document.updated',
        document_type: 'ToDo',
        only_fields: 'status',
      })
      await flush()
      expect(watched()).toHaveLength(2)
      expect(watched()[1].querySelector('input').value).toBe('status')
    })
    it('saves pending changes before the test event and reports what n8n answered', async () => {
      respond({
        'crm.api.integration.send_test': () => ({
          status: 'Delivered',
          response_code: 200,
        }),
      })
      const el = await mount(AutomationConnection, { name: 'INT-0001' })
      api.resource.doc.title = 'Renamed flow'
      await flush()
      await click(el, 'Send test event')
      expect(api.resource.save.submit).toHaveBeenCalled()
      expect(api.call).toHaveBeenCalledWith('crm.api.integration.send_test', {
        name: 'INT-0001',
      })
      expect(el.textContent).toContain(
        'n8n answered 200. The connection works.',
      )
    })
    it('shows a stored error in the reader’s language', async () => {
      const original = globalThis.__
      globalThis.__ = (msg, args) =>
        msg === 'The connection is disabled or was removed.'
          ? 'La conexión está deshabilitada o se borró.'
          : original(msg, args)
      try {
        respond({
          'crm.api.integration.send_test': () => ({
            status: 'Dead',
            response_code: 0,
            last_error: 'The connection is disabled or was removed.',
          }),
        })
        const el = await mount(AutomationConnection, { name: 'INT-0001' })
        await click(el, 'Send test event')
        expect(el.textContent).toContain(
          'It did not arrive: La conexión está deshabilitada o se borró.',
        )
      } finally {
        globalThis.__ = original
      }
    })
    it('creates an API key for the connection user and shows the header once', async () => {
      respond({
        'frappe.core.doctype.user.user.generate_keys': () => ({
          api_key: 'k1',
          api_secret: 's1',
        }),
      })
      const el = await mount(AutomationConnection, { name: 'INT-0001' })
      await click(el, 'Create API key')
      expect(api.call).toHaveBeenCalledWith(
        'frappe.core.doctype.user.user.generate_keys',
        { user: 'n8n@example.com' },
      )
      expect(el.textContent).toContain('token k1:s1')
      expect(el.textContent).toContain('the secret is shown only once')
    })
    it('says how long the old signature keeps going out after the secret is replaced', async () => {
      respond()
      const el = await mount(AutomationConnection, { name: 'INT-0001' })
      expect(el.textContent).not.toContain('also carry the old signature')
      api.resource.doc.previous_secret_until = '2999-01-01 10:00:00'
      await flush()
      expect(el.textContent).toContain(
        'Events also carry the old signature until',
      )
      api.resource.doc.previous_secret_until = '2000-01-01 10:00:00'
      await flush()
      expect(el.textContent).not.toContain('also carry the old signature')
    })
  })
})

describe('settingsAssignment', () => {
  beforeAll(() => useStubs('settingsAssignment'))

  const cleanups = []

  async function flush() {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  async function mount(component, props = {}) {
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(component, props) })
    app.provide('updateStep', api2.step)
    app.provide('assignmentRulesList', api2.list)
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return el
  }

  beforeEach(() => {
    api2.call.mockReset()
    api2.step.mockReset()
    api2.list = reactive({
      loading: false,
      error: null,
      data: [],
      reload: vi.fn(async () => {
        api2.list.error = null
      }),
    })
    api2.access = reactive({
      loading: false,
      error: null,
      data: { can_create: true, document_types: ['CRM Lead', 'CRM Deal'] },
      reload: vi.fn(async () => {
        api2.access.error = null
      }),
    })
  })

  afterEach(() => cleanups.splice(0).forEach((fn) => fn()))

  describe('assignment settings scope and recovery', () => {
    it('shows permission denial rather than an empty list or create action', async () => {
      api2.list.error = { exc_type: 'PermissionError' }
      const el = await mount(List)
      expect(el.textContent).toContain('do not have permission')
      expect(el.querySelector('[data-rule-list]')).toBeNull()
      expect(
        [...el.querySelectorAll('button')].find((n) => n.textContent === 'New')
          .disabled,
      ).toBe(true)
    })
    it('retries a transient read failure and restores the native list', async () => {
      api2.list.error = { status: 503 }
      const el = await mount(List)
      expect(el.textContent).toContain('could not be loaded')
      expect(el.textContent).not.toContain('do not have permission')
      ;[...el.querySelectorAll('button')]
        .find((n) => n.textContent === 'Retry')
        .click()
      await flush()
      expect(api2.list.reload).toHaveBeenCalledOnce()
      expect(el.querySelector('[data-rule-list]')).toBeTruthy()
    })
    it('keeps a readable rule accessible without offering unauthorized mutations', async () => {
      const data = {
        name: 'RULE-1',
        priority: 1,
        disabled: 0,
        users_exists: true,
        can_write: false,
        can_delete: false,
        can_duplicate: false,
      }
      const el = await mount(Row, { data })
      expect(el.querySelector('select').disabled).toBe(true)
      expect(el.querySelector('input[type=checkbox]').disabled).toBe(true)
      expect(el.querySelector('[data-actions]')).toBeNull()
      el.querySelector('button').click()
      expect(api2.step).toHaveBeenCalledWith('view', data)
      expect(api2.call).not.toHaveBeenCalled()
    })
  })
})

describe('settingsPage', () => {
  beforeAll(() => useStubs('settingsPage'))

  const cleanups = []

  async function flush() {
    for (let i = 0; i < 15; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  async function mount() {
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({
      render: () => h(SettingsPage, { doctype: 'Marketing Settings' }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return el
  }

  beforeEach(() => {
    api3.call.mockReset()
    api3.fields = reactive({
      data: null,
      fetch: vi.fn(async () => {
        api3.fields.data = [{ fieldname: 'title', type: 'Data' }]
      }),
    })
    api3.doc = reactive({
      doc: null,
      isDirty: false,
      save: { loading: false, submit: vi.fn() },
      get: {
        fetch: vi.fn(async () => {
          api3.doc.doc = { title: 'Original' }
        }),
      },
    })
  })

  afterEach(() => cleanups.splice(0).forEach((fn) => fn()))

  describe('native settings document loading', () => {
    it('checks native read permission before metadata and does not expose a write control', async () => {
      api3.call.mockResolvedValue({ has_permission: false })
      const el = await mount()
      expect(el.textContent).toContain('do not have permission')
      expect(api3.fields.fetch).not.toHaveBeenCalled()
      expect(api3.doc.get.fetch).not.toHaveBeenCalled()
      expect(el.querySelector('button').disabled).toBe(true)
    })
    it('loads allowed read-only settings while keeping Save disabled', async () => {
      api3.call.mockImplementation((method, args) =>
        Promise.resolve({ has_permission: args.perm_type === 'read' }),
      )
      const el = await mount()
      expect(api3.doc.get.fetch).toHaveBeenCalledOnce()
      expect(el.textContent).toContain('Saving requires additional permission')
      expect(el.querySelector('fieldset').disabled).toBe(true)
      expect(el.querySelector('button').disabled).toBe(true)
    })
    it.each([
      ['DoesNotExistError', 'not configured'],
      ['NetworkError', 'could not be loaded'],
    ])('offers honest %s recovery', async (type, copy) => {
      api3.call.mockRejectedValueOnce({ exc_type: type })
      const el = await mount()
      expect(el.textContent).toContain(copy)
      api3.call.mockResolvedValue({ has_permission: true })
      ;[...el.querySelectorAll('button')]
        .find((n) => n.textContent === 'Retry')
        .click()
      await flush()
      expect(el.querySelector('input').value).toBe('Original')
      expect(el.querySelector('button').disabled).toBe(false)
    })
  })
})

describe('settingsPipeline', () => {
  beforeAll(() => useStubs('settingsPipeline'))

  const cleanups = []

  const originalConfirm = Object.getOwnPropertyDescriptor(window, 'confirm')

  async function flush() {
    for (let i = 0; i < 12; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  const data = (name) => ({ name, pipeline_name: name, roles: [], stages: [] })

  async function mount() {
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(Pipeline) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return el
  }

  async function click(el, label) {
    ;[...el.querySelectorAll('button')]
      .find((n) => n.textContent === label)
      .click()
    await flush()
  }

  beforeEach(() => {
    api4.call.mockReset()
    api4.reload.mockResolvedValue()
    api4.shopStatus = {
      pipeline: 'shop-sales',
      pipeline_name: 'Ventas',
      exists: false,
      is_default: false,
      archived: false,
      stages: [
        'Nuevo',
        'Contactado',
        'Cotizado',
        'Negociación',
        'Ganado',
        'Perdido',
      ],
    }
    Object.defineProperty(window, 'confirm', {
      configurable: true,
      writable: true,
      value: vi.fn(() => false),
    })
  })

  afterEach(() => {
    cleanups.splice(0).forEach((fn) => fn())
    if (originalConfirm)
      Object.defineProperty(window, 'confirm', originalConfirm)
    else delete window.confirm
  })

  describe('pipeline editor continuity', () => {
    it('does not replace a newer selection when an older read arrives late', async () => {
      let first, second
      api4.call.mockImplementation(
        (m, a) =>
          new Promise((resolve) => {
            if (a.name === 'P1') first = resolve
            else second = resolve
          }),
      )
      const el = await mount()
      await click(el, 'First')
      await click(el, 'Second')
      second(data('P2'))
      await flush()
      first(data('P1'))
      await flush()
      expect(el.querySelector('[aria-label="Pipeline name"]').value).toBe('P2')
    })
    it('retains a dirty draft when switching is cancelled', async () => {
      api4.call.mockImplementation((m, a) => Promise.resolve(data(a.name)))
      const el = await mount()
      await click(el, 'First')
      const input = el.querySelector('[aria-label="Pipeline name"]')
      input.value = 'Local draft'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await flush()
      await click(el, 'Second')
      expect(input.value).toBe('Local draft')
      expect(api4.call).toHaveBeenCalledOnce()
      expect(window.confirm).toHaveBeenCalledOnce()
    })
    it('retains invalid edits and blocks repeat submission while a save is pending', async () => {
      let rejectSave
      api4.call.mockImplementation((m, a) =>
        m.endsWith('save_pipeline')
          ? new Promise((resolve, reject) => {
              rejectSave = reject
            })
          : Promise.resolve(data(a.name)),
      )
      const el = await mount()
      await click(el, 'First')
      const input = el.querySelector('[aria-label="Pipeline name"]')
      input.value = 'Draft'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await flush()
      await click(el, 'Save pipeline')
      await click(el, 'Save pipeline')
      expect(
        api4.call.mock.calls.filter(([m]) => m.endsWith('save_pipeline')),
      ).toHaveLength(1)
      rejectSave({ messages: ['This stage cannot be removed'] })
      await flush()
      expect(input.value).toBe('Draft')
      expect(el.textContent).toContain('This stage cannot be removed')
    })
  })

  describe('shop sales pipeline adoption and backfill', () => {
    const previewPayload = (overrides = {}) => ({
      pipeline: 'shop-sales',
      pipeline_exists: true,
      pipeline_is_default: true,
      deals: 3,
      ready: 3,
      batch_size: 2,
      blocked_count: 0,
      next_step: '',
      to_stage: { Nuevo: 1, Cotizado: 2 },
      mappings: [
        {
          from: 'New Lead',
          to: 'Nuevo',
          count: 1,
          samples: [{ name: 'D-1', deal_name: 'Funda iPhone' }],
        },
        {
          from: 'Quote Sent',
          to: 'Cotizado',
          count: 2,
          samples: [{ name: 'D-2', deal_name: 'Pantalla Moto' }],
        },
      ],
      expected_from_repair_quotes: { deals: 1, amount: 450 },
      ...overrides,
    })

    it('adopts the shop sales pipeline as default and reloads pipelines', async () => {
      api4.call.mockResolvedValueOnce({
        pipeline: 'shop-sales',
        pipeline_name: 'Ventas',
        created: true,
        is_default: true,
        stages: [
          'Nuevo',
          'Contactado',
          'Cotizado',
          'Negociación',
          'Ganado',
          'Perdido',
        ],
      })
      const el = await mount()
      expect(el.textContent).toContain('Not adopted yet')
      expect(
        [...el.querySelectorAll('button')].some(
          (b) => b.textContent === 'Move deals in batches',
        ),
      ).toBe(false)
      await click(el, 'Adopt and set as default')
      expect(api4.call).toHaveBeenCalledWith(
        'crm.pipeline.api.adopt_shop_sales_pipeline',
        { make_default: 1 },
      )
      expect(api4.reload).toHaveBeenCalled()
      expect(el.textContent).toContain('Active and default')
    })

    it('previews counts per mapping with sample deals before allowing batch move', async () => {
      api4.call.mockResolvedValueOnce(
        previewPayload({
          pipeline_exists: false,
          pipeline_is_default: false,
          next_step:
            'Adopt the sales pipeline «Ventas» first, then move the deals onto it.',
        }),
      )
      const el = await mount()
      await click(el, 'Preview deal move')
      expect(api4.call).toHaveBeenCalledWith(
        'crm.pipeline.api.preview_shop_sales_backfill',
        { samples: 5, include_repair_quotes: 1 },
      )
      expect(el.textContent).toContain('New Lead')
      expect(el.textContent).toContain('Funda iPhone')
      expect(el.textContent).toContain('Pantalla Moto')
      expect(el.textContent).toContain(
        'Adopt the sales pipeline «Ventas» first',
      )
      expect(
        [...el.querySelectorAll('button')].some(
          (b) => b.textContent === 'Move deals in batches',
        ),
      ).toBe(false)
    })

    it('applies deal moves in batches after confirmation and renders the receipt', async () => {
      window.confirm.mockReturnValue(true)
      api4.shopStatus.exists = true
      api4.shopStatus.is_default = true
      api4.call
        .mockResolvedValueOnce(previewPayload())
        .mockResolvedValueOnce({
          moved: 2,
          skipped_blocked: 0,
          remaining: 1,
          done: false,
          to_stage: { Cotizado: 2 },
          at: '2026-12-25 01:10:00',
        })
        .mockResolvedValueOnce({
          moved: 1,
          skipped_blocked: 0,
          remaining: 0,
          done: true,
          to_stage: { Nuevo: 1 },
          at: '2026-12-25 01:10:02',
        })
        .mockResolvedValueOnce(
          previewPayload({ deals: 0, ready: 0, mappings: [], to_stage: {} }),
        )

      const el = await mount()
      await click(el, 'Preview deal move')
      await click(el, 'Move deals in batches')

      const applyCalls = api4.call.mock.calls.filter(([m]) =>
        m.endsWith('apply_shop_sales_backfill'),
      )
      expect(applyCalls).toHaveLength(2)
      expect(applyCalls[0][1]).toEqual({
        batch_size: 2,
        include_repair_quotes: 1,
      })
      expect(el.textContent).toContain(
        'Move receipt: 3 deals moved in 2 batches',
      )
    })

    it('shows the refusal and next step when permission is denied or a stage conflicts', async () => {
      api4.call.mockRejectedValueOnce({
        exc_type: 'PermissionError',
        status: 403,
      })
      const el = await mount()
      await click(el, 'Adopt and set as default')
      expect(el.textContent).toContain(
        'Only the shop owner or system administrator',
      )
      expect(el.textContent).toContain(
        'Ask the shop owner to adopt the sales pipeline',
      )

      api4.call.mockRejectedValueOnce({
        messages: [
          'Stage Ganado already exists with outcome Open; rename it before adopting the sales pipeline.',
        ],
      })
      await click(el, 'Adopt and set as default')
      expect(el.textContent).toContain('Stage Ganado already exists')
      expect(el.textContent).toContain('Rename the conflicting stage first')
    })

    it('accumulates receipts and detects stage conflicts in pure helpers', () => {
      let receipt = emptyReceipt()
      receipt = mergeBatchReceipt(receipt, {
        moved: 2,
        remaining: 1,
        done: false,
        skipped_blocked: 1,
        to_stage: { Cotizado: 2 },
        at: '2026-12-25 01:00:00',
      })
      receipt = mergeBatchReceipt(receipt, {
        moved: 1,
        remaining: 0,
        done: true,
        skipped_blocked: 1,
        to_stage: { Nuevo: 1, Cotizado: 0 },
        at: '2026-12-25 01:00:05',
      })
      expect(receipt).toMatchObject({
        moved: 3,
        batches: 2,
        remaining: 0,
        done: true,
        skipped_blocked: 1,
        to_stage: { Cotizado: 2, Nuevo: 1 },
      })
      expect(
        sampleLabels({
          samples: [
            { name: 'D-1', deal_name: 'Funda' },
            { name: 'D-2', deal_name: '' },
          ],
        }),
      ).toEqual(['Funda', 'D-2'])
      expect(
        isStageConflictMessage(
          'La etapa Ganado ya existe con el resultado Open',
        ),
      ).toBe(true)
      expect(isStageConflictMessage('Algo más')).toBe(false)
    })
  })
})

// Ajustes › Usuarios: who doesn't see a module the owner sees, and «Mostrar los módulos que tú ves».
describe('settingsUsersHiddenModules', () => {
  beforeAll(() => useStubs('settingsUsersHiddenModules'))

  const mounted = []

  function mount() {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp(Users)
    app.config.globalProperties.__ = globalThis.__
    app.component('Button', { render: () => null })
    app.mount(el)
    mounted.push({ app, el })
    return el
  }

  const row = (el, name) =>
    [...el.querySelectorAll('li')].find((li) => li.textContent.includes(name))

  const showAll = (li) =>
    [...li.querySelectorAll('button')].find(
      (b) => b.textContent === 'Show the modules you see',
    )

  afterEach(() => {
    mounted.splice(0).forEach(({ app, el }) => {
      app.unmount()
      el.remove()
    })
    state.calls = []
  })

  describe('modules a person does not see, in the users settings', () => {
    it('says how many modules each person misses that the owner sees', async () => {
      state.hidden = { 'ana@example.com': 43, 'beto@example.com': 1 }
      const el = mount()
      await nextTick()
      expect(row(el, 'Ana').textContent).toContain(
        "Doesn't see 43 modules you see",
      )
      expect(row(el, 'Beto').textContent).toContain(
        "Doesn't see 1 module you see",
      )
    })

    it('offers the owner to show them, and nobody else', async () => {
      state.hidden = { 'ana@example.com': 43 }
      state.admin = false
      let el = mount()
      await nextTick()
      expect(showAll(row(el, 'Ana'))).toBeUndefined()
      state.admin = true
      el = mount()
      await nextTick()
      expect(showAll(row(el, 'Beto'))).toBeUndefined()
      showAll(row(el, 'Ana')).click()
      await Promise.resolve()
      await Promise.resolve()
      expect(state.calls).toEqual([
        ['crm.api.user.show_my_modules', { user: 'ana@example.com' }],
        ['reload', 'crm.api.user.hidden_modules'],
      ])
    })

    it('filters Admin and Manager role options out for non-admin managers', async () => {
      state.hidden = {}
      state.admin = false
      let el = mount()
      await nextTick()
      const nonAdminRoleMenu = [
        ...row(el, 'Ana').querySelectorAll('[data-testid="menu"]'),
      ].find((menu) => menu.dataset.options.includes('Sales User'))
      expect(nonAdminRoleMenu.dataset.options).toBe('Sales User')

      state.admin = true
      el = mount()
      await nextTick()
      const adminRoleMenu = [
        ...row(el, 'Ana').querySelectorAll('[data-testid="menu"]'),
      ].find((menu) => menu.dataset.options.includes('Sales User'))
      expect(adminRoleMenu.dataset.options).toBe('Admin,Manager,Sales User')
    })
  })
})

describe('userSettingsCoalesce', async () => {
  beforeAll(() => useStubs('userSettingsCoalesce'))

  const { getUserSettings, useUserSettings } = await import(
    '@/data/userSettings'
  )

  // SPEC §4: no API called twice for one render. The event popup and the
  // notifications panel both read the Event settings at mount.
  describe('user settings reads', () => {
    beforeEach(() => {
      call.mockReset()
      useUserSettings().clearCache()
    })

    it('two readers at once share one request', async () => {
      let resolve
      call.mockReturnValue(new Promise((r) => (resolve = r)))
      const first = getUserSettings('Event', 'notifications')
      const second = getUserSettings('Event', 'notifications')
      resolve(JSON.stringify({ notifications: { completedEvents: ['E-1'] } }))
      expect(await first).toEqual({ completedEvents: ['E-1'] })
      expect(await second).toEqual({ completedEvents: ['E-1'] })
      expect(call).toHaveBeenCalledTimes(1)
    })

    it('a later read after a failure asks again', async () => {
      call.mockRejectedValueOnce(new Error('502'))
      await expect(useUserSettings().get('Event')).rejects.toThrow('502')
      call.mockResolvedValueOnce('{}')
      await expect(useUserSettings().get('Event')).resolves.toEqual({})
      expect(call).toHaveBeenCalledTimes(2)
    })
  })
})

// Compras' rules side by side (≥1024): the list on the left, the comparison
// table or the open rule on the right, closing back to the table.
describe('reglas', () => {
  beforeAll(() => useStubs('reglas'))

  const RULE = {
    name: 'Paquetería local',
    label: 'Paquetería local',
    state: 'activo',
    disabled: false,
    company: 'DC',
    currency: 'MXN',
    account: { name: 'Fletes - DC', label: 'Fletes y acarreos' },
    cost_center: null,
    based_on: 'fixed',
    amount: 189,
    steps: [],
    ranges: [],
    extras: [],
    selling: false,
    desk_ranges: false,
    editable: true,
    modified: '2026-11-06 10:00:00',
  }

  const DISCOUNT = {
    name: 'PRLE-0003',
    title: 'Tecnomaxx 10 % en pantallas',
    state: 'activo',
    disabled: 0,
    who: { kind: 'supplier', name: 'SUP-0007', label: 'Tecnomaxx' },
    what: {
      kind: 'groups',
      targets: [{ name: 'Pantallas', label: 'Pantallas' }],
    },
    discount: { kind: 'percent', value: 10 },
    apply_discount_on: 'Grand Total',
    min_qty: 0,
    max_qty: 0,
    min_amt: 0,
    max_amt: 0,
    valid_from: null,
    valid_upto: null,
    company: 'DC',
    warehouse: null,
    priority: 0,
    currency: 'MXN',
    extras: [],
    editable: true,
    modified: '2026-11-06 10:00:00',
  }

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  // Async panes load their chunks: wait until what the test reads is there.
  let app, root, calls

  beforeEach(() => {
    calls = []
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = String(url).split('.').pop()
        calls.push({ method, args: JSON.parse(init?.body || '{}') })
        const message = {
          rules: {
            rows: String(url).includes('descuentos') ? [DISCOUNT] : [RULE],
            counts: { activo: 1, desactivado: 0 },
            has_more: false,
            capped: false,
            can_create: true,
          },
          rule: String(url).includes('descuentos')
            ? {
                rule: DISCOUNT,
                can_write: true,
                companies: [],
                overlaps: [{ name: 'PRLE-0009', title: 'Pantallas 8 %' }],
              }
            : { rule: RULE, can_write: true, companies: [] },
        }[method]
        return { ok: true, status: 200, json: async () => ({ message }) }
      }),
    )
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    vi.unstubAllGlobals()
  })

  async function open(path) {
    const envios = { reglas: 'envios' }
    const descuentos = { reglas: 'descuentos' }
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        {
          path: '/compras',
          name: 'Compras',
          component: { render: () => null },
        },
        {
          path: '/compras/envios',
          name: 'CompraEnvios',
          component: CompraReglas,
          meta: envios,
        },
        {
          path: '/compras/envio/:name',
          name: 'CompraEnvio',
          component: CompraReglas,
          meta: envios,
        },
        {
          path: '/compras/descuentos',
          name: 'CompraDescuentos',
          component: CompraReglas,
          meta: descuentos,
        },
        {
          path: '/compras/descuento/:name',
          name: 'CompraDescuento',
          component: CompraReglas,
          meta: descuentos,
        },
      ],
    })
    router.push(path)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ template: '<RouterView />' })
    app.use(router)
    app.config.globalProperties.__ = window.__
    app.mount(root)
    await flush()
    return router
  }

  describe('shipping rules on a wide screen', () => {
    it('compares them all, opens one beside the list and closes back', async () => {
      expect(window.innerWidth).toBeGreaterThanOrEqual(1024)
      const router = await open('/compras/envios')
      expect(root.querySelector('[data-testid="reglas-split"]')).not.toBeNull()
      const table = await until('[data-testid="envios-resumen"] table')
      expect(table.textContent).toContain('Per purchase')
      expect(table.textContent).toContain('Fletes y acarreos')
      // The row's figure is what it charges.
      const row = root.querySelector('[data-envio="Paquetería local"]')
      expect(row.textContent).toContain('189')
      await router.push(row.getAttribute('href').replace(/^\/crm/u, ''))
      await until('[data-testid="envio-monto"]')
      // The list stayed: one read of it, the rule read beside it.
      expect(calls.filter((c) => c.method === 'rules')).toHaveLength(1)
      expect(
        root
          .querySelector('[data-envio="Paquetería local"]')
          .getAttribute('aria-current'),
      ).toBe('true')
      root.querySelector('[data-testid="envio-cerrar"]').click()
      await flush()
      expect(router.currentRoute.value.name).toBe('CompraEnvios')
      await until('[data-testid="envios-resumen"]')
    })
  })

  describe('supplier discounts on a wide screen', () => {
    it('compares them, and an open one names what it collides with', async () => {
      const router = await open('/compras/descuentos?supplier=SUP-0007')
      const table = await until('[data-testid="descuentos-resumen"] table')
      expect(table.textContent).toContain('10 %')
      expect(table.textContent).toContain('Tecnomaxx')
      const row = root.querySelector('[data-descuento="PRLE-0003"]')
      // The list's supplier stays with the discount opened beside it.
      expect(row.getAttribute('href')).toContain('supplier=SUP-0007')
      await router.push(row.getAttribute('href').replace(/^\/crm/u, ''))
      const warning = await until('[data-testid="descuento-empalmes"]')
      expect(warning.textContent).toContain('Pantallas 8 %')
      root.querySelector('[data-testid="descuento-cerrar"]').click()
      await flush()
      expect(router.currentRoute.value.query.supplier).toBe('SUP-0007')
    })
  })
})

describe('verticalConfig', () => {
  beforeAll(() => useStubs('verticalConfig'))

  const provider = (app) => ({
    id: `${app}:workspace`,
    app,
    schemaVersion: 1,
    label: app,
    modules: [],
    slots: [
      {
        id: 'workspace',
        slot: 'data_tab',
        component: 'ProviderWorkspace',
        route: `/${app}`,
      },
    ],
  })

  const flush = async () => {
    await nextTick()
    await Promise.resolve()
    await nextTick()
  }

  describe('vertical discovery lifecycle', () => {
    let scope
    beforeEach(() => {
      h2.calls = []
      h2.available = true
      h2.behavior = async () => ({
        schemaVersion: 1,
        providers: [provider('clinica')],
      })
      scope = effectScope()
    })
    afterEach(() => {
      scope.stop()
      vi.useRealTimers()
    })

    it('does not request an optional registry on core-only CRM', async () => {
      h2.available = false
      const config = scope.run(() => useVerticalConfig(() => 'deal-1'))
      await flush()
      expect(h2.calls).toEqual([])
      expect(config.value).toBeNull()
    })

    it('calls CRM-owned endpoint with only the authorized record context', async () => {
      const config = scope.run(() => useVerticalConfig(() => 'deal-1'))
      await flush()
      expect(h2.calls).toEqual([
        [
          'crm.api.capabilities.get_vertical_config',
          {
            entity: { doctype: 'CRM Deal', name: 'deal-1' },
          },
        ],
      ])
      expect(config.value.providers).toHaveLength(1)
    })

    it('discards an earlier reply after navigating to another deal', async () => {
      const finish = []
      h2.behavior = () => new Promise((resolve) => finish.push(resolve))
      const name = ref('old')
      const config = scope.run(() => useVerticalConfig(() => name.value))
      name.value = 'new'
      await flush()
      finish[1]({ schemaVersion: 1, providers: [] })
      await flush()
      finish[0]({ schemaVersion: 1, providers: [provider('clinica')] })
      await flush()
      expect(config.value.providers).toEqual([])
    })

    it('retains same-record cards during refresh and keeps late replies out', async () => {
      const config = scope.run(() => useVerticalConfig(() => 'deal-1'))
      await flush()
      const finish = []
      h2.behavior = () => new Promise((resolve) => finish.push(resolve))
      window.dispatchEvent(new Event('focus'))
      expect(config.value.providers).toHaveLength(1)
      window.dispatchEvent(new Event('focus'))
      finish[1]({ schemaVersion: 1, providers: [] })
      await flush()
      finish[0]({ schemaVersion: 1, providers: [provider('clinica')] })
      await flush()
      expect(config.value.providers).toEqual([])
    })

    it('contains a failed lookup, refreshes a continuously open view and cleans up', async () => {
      vi.useFakeTimers()
      const config = scope.run(() => useVerticalConfig(() => 'deal-1'))
      await flush()
      h2.behavior = async () => {
        throw new Error('provider unavailable')
      }
      await vi.advanceTimersByTimeAsync(60_000)
      expect(h2.calls).toHaveLength(2)
      expect(config.value.providers).toHaveLength(1)
      scope.stop()
      window.dispatchEvent(new Event('focus'))
      await vi.advanceTimersByTimeAsync(60_000)
      expect(h2.calls).toHaveLength(2)
    })

    it('preserves a same-record legacy draft on transport errors but clears it on access denial', async () => {
      const sections = [
        { section_key: 'repair', vue_component: 'RepairOrdersSection' },
      ]
      h2.behavior = async () => ({
        schemaVersion: 1,
        sections,
        providers: [provider('clinica')],
      })
      const config = scope.run(() => useVerticalConfig(() => 'deal-1'))
      await flush()
      h2.behavior = async () => {
        throw new Error('Network disconnected')
      }
      window.dispatchEvent(new Event('focus'))
      await flush()
      expect(config.value.sections).toEqual(sections)
      expect(config.value.providers).toHaveLength(1)
      h2.behavior = async () => {
        throw Object.assign(new Error('Denied'), { status: 403 })
      }
      window.dispatchEvent(new Event('focus'))
      await flush()
      expect(config.value).toBeNull()
    })
  })

  describe('compiled vertical contributions', () => {
    it('renders both authorized providers without a selected vertical', () => {
      const result = resolveVerticalSections(
        {
          schemaVersion: 1,
          providers: [provider('clinica'), provider('taller')],
        },
        'data_tab',
        () => true,
      )
      expect(result.map((s) => s.config.route)).toEqual(['/clinica', '/taller'])
    })

    it('filters unsupported routes/components and missing app dependencies', () => {
      const bad = provider('clinica')
      bad.slots[0].route = '//external.invalid'
      const result = resolveVerticalSections(
        {
          schemaVersion: 1,
          providers: [bad, provider('taller')],
          sections: [
            {
              enabled: 1,
              render_in: 'data_tab',
              vue_component: 'DealDocumentsSection',
            },
            {
              enabled: 1,
              render_in: 'data_tab',
              vue_component: 'ArbitraryComponent',
            },
          ],
        },
        'data_tab',
        (app) => app === 'clinica',
      )
      expect(result).toEqual([])
    })

    it('preserves existing repair layout order and hides marketing documents without marketing', () => {
      const result = resolveVerticalSections(
        {
          schemaVersion: 1,
          sections: [
            {
              section_key: 'docs',
              enabled: 1,
              render_in: 'data_tab',
              vue_component: 'DealDocumentsSection',
              idx: 1,
            },
            {
              section_key: 'repair',
              enabled: 1,
              render_in: 'data_tab',
              vue_component: 'RepairOrdersSection',
              idx: 2,
            },
          ],
        },
        'data_tab',
        (app) => ['doco', 'taller', 'erpnext'].includes(app),
      )
      expect(result.map((s) => s.section_key)).toEqual(['legacy:repair'])
    })
  })

  describe('clinic entry points and optional slots', () => {
    it('passes Lead and Contact context without assuming a Deal', async () => {
      h2.calls = []
      h2.available = true
      h2.behavior = async () => ({ schemaVersion: 1, providers: [] })
      const scope = effectScope()
      const type = ref('CRM Lead')
      scope.run(() =>
        useVerticalConfig(
          () => 'record-1',
          () => type.value,
        ),
      )
      await flush()
      expect(h2.calls[0][1].entity).toEqual({
        doctype: 'CRM Lead',
        name: 'record-1',
      })
      type.value = 'Contact'
      await flush()
      expect(h2.calls[1][1].entity).toEqual({
        doctype: 'Contact',
        name: 'record-1',
      })
      scope.stop()
    })

    it('does not discover a deals-list slot when no compiled provider can use it', async () => {
      h2.calls = []
      h2.available = true
      const apps = (app) => ['doco', 'clinica'].includes(app)
      const scope = effectScope()
      scope.run(() =>
        useVerticalConfig(
          () => '',
          () => 'CRM Deal',
          () => verticalSlotEligible('deals_list_header', 'CRM Deal', apps),
        ),
      )
      await flush()
      expect(h2.calls).toEqual([])
      scope.stop()
    })

    it('keeps repair and deal document components Deal-only', () => {
      const config = {
        schemaVersion: 1,
        providers: [provider('clinica'), provider('taller')],
        sections: [
          {
            section_key: 'repair',
            enabled: 1,
            render_in: 'data_tab',
            vue_component: 'RepairOrdersSection',
          },
          {
            section_key: 'docs',
            enabled: 1,
            render_in: 'data_tab',
            vue_component: 'DealDocumentsSection',
          },
        ],
      }
      for (const doctype of ['CRM Lead', 'Contact']) {
        expect(
          resolveVerticalSections(config, 'data_tab', () => true, doctype).map(
            (row) => row.config.route,
          ),
        ).toEqual(['/clinica'])
      }
    })

    it('shows only a generic configuration note for recognized authorized unavailable providers', () => {
      const apps = (app) => ['doco', 'clinica'].includes(app)
      const config = {
        schemaVersion: 1,
        unavailable: [{ id: 'clinica:clinic', reason: 'provider_unavailable' }],
      }
      expect(verticalUnavailable(config, 'data_tab', 'Contact', apps)).toBe(
        true,
      )
      expect(
        verticalUnavailable(config, 'deals_list_header', 'CRM Deal', apps),
      ).toBe(false)
      expect(
        verticalUnavailable(
          {
            ...config,
            unavailable: [
              { id: 'clinica:clinic', reason: 'permission_denied' },
            ],
          },
          'data_tab',
          'Contact',
          apps,
        ),
      ).toBe(false)
    })
  })
})
