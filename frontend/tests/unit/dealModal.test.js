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
  createApp,
  defineComponent,
  h,
  isRef,
  nextTick,
  reactive,
  ref,
} from 'vue'
import DealModal from '@/components/Modals/DealModal.vue'
import CommercialDocsPanel from '@/components/ventas/CommercialDocsPanel.vue'
import { normalizeCommercialDocs } from '@/utils/ventasDocs'
import FollowUpCell from '@/components/doco/deals/FollowUpCell.vue'
import { useStubs } from './helpers/mockSwitch.js'

const api = vi.hoisted(() => ({
  resources: [],
  push: vi.fn(),
  assign: vi.fn(),
  toast: vi.fn(),
  hasTaller: null,
}))

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Badge',
    'Button',
    'Dialog',
    'ErrorMessage',
    'Switch',
    'call',
    'createDocumentResource',
    'createListResource',
    'createResource',
    'dayjs',
    'dayjsLocal',
    'getConfig',
    'setConfig',
    'toast',
  ])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      dealModalRepairIntake: () => ({
        createResource: (options) => {
          const resource = reactive({
            ...options,
            data: [],
            fetch: vi.fn(),
            reload: vi.fn(),
          })
          api.resources.push(resource)
          return resource
        },
        call: vi.fn(),
        toast: { error: (...args) => api.toast(...args) },
        Switch: { render: () => null },
        FormControl: { render: () => null },
        Badge: { render: () => null },
      }),
      commercialDocsPanel: () => ({
        toast: mocks.toast,
        Badge: {
          props: ['label'],
          render() {
            return h('span', this.label)
          },
        },
        Button: {
          props: ['label', 'disabled', 'loading'],
          emits: ['click'],
          render() {
            return h(
              'button',
              { disabled: this.disabled, onClick: () => this.$emit('click') },
              this.label,
            )
          },
        },
        Dialog: { render: () => null },
      }),
      followUpCell: () => ({
        call: (...args) => {
          api2.calls.push(args)
          return api2.behavior(...args)
        },
        toast: {
          success: (m) => toasts.success.push(m),
          error: (m) => toasts.error.push(m),
        },
      }),
    },
    () => base,
  )
})

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      dealModalRepairIntake: () => ({
        useRouter: () => ({
          push: api.push,
          resolve: (to) => ({
            fullPath: `/${to.name === 'Deal 360' ? 'deal' : 'deals'}/${encodeURIComponent(to.params.dealId)}`,
          }),
        }),
      }),
      commercialDocsPanel: () => ({
        useRoute: () => ({ fullPath: '/ventas/deal/D-1?tab=overview' }),
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/composables/inbox', async () => {
  const { ref } = await import('vue')
  api.hasTaller = ref(true)
  return { hasTaller: api.hasTaller }
})

vi.mock('@/utils/repairOrders', async (importOriginal) => ({
  ...(await importOriginal()),
  goToTallerIntake: (href) => api.assign(href),
}))

vi.mock('@framework/ui', () => ({
  useTelemetry: () => ({ capture: vi.fn() }),
}))

vi.mock('@/stores/users', () => ({
  usersStore: () => ({
    getUser: () => ({ name: 'seller@example.test' }),
    isManager: () => false,
  }),
}))

vi.mock('@/stores/meta', () => ({
  getMeta: () => ({ doctypeMeta: ref({ fields: [] }) }),
}))

vi.mock('@/stores/statuses', () => ({
  statusesStore: () => ({
    getDealStatus: () => ({}),
    statusOptions: () => [{ value: 'Open' }],
  }),
}))

vi.mock('@/utils/crmCapabilities', () => ({ hasApp: () => true }))

vi.mock('@/composables/settings', () => ({ isMobileView: false }))

vi.mock('@/composables/modals', () => ({
  showQuickEntryModal: ref(false),
  quickEntryProps: ref({}),
}))

vi.mock('@/data/document', () => ({
  useDocument: () => ({
    document: reactive({
      doc: { status: 'Open', name: 'DEAL-NEW' },
      get: { loading: false },
      save: { loading: false },
      originalDoc: {},
    }),
    triggerOnBeforeCreate: vi.fn(),
  }),
}))

vi.mock('@/components/Pipeline/PipelineSelector.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/components/FieldLayout/FieldLayout.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/components/Controls/Link.vue', () => ({
  default: { render: () => null },
}))

const mocks = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}))

const api2 = vi.hoisted(() => ({ calls: [], behavior: async () => ({}) }))

const toasts = vi.hoisted(() => ({ success: [], error: [] }))

/* eslint-disable vue/one-component-per-file, vue/no-reserved-component-names -- Test-local rendering and API boundaries. */
describe('dealModalRepairIntake', () => {
  beforeAll(() => useStubs('dealModalRepairIntake'))

  const Button = defineComponent({
    props: {
      label: { type: String, default: '' },
      loading: Boolean,
      disabled: Boolean,
    },
    setup:
      (props, { slots }) =>
      () =>
        h(
          'button',
          { disabled: props.loading || props.disabled },
          props.label || slots.default?.(),
        ),
  })

  let app, root

  const settle = async () => {
    for (let i = 0; i < 12; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  const button = (label) =>
    [...root.querySelectorAll('button')].find(
      (node) => node.textContent.trim() === label,
    )

  beforeEach(() => {
    api.resources = []
    api.push.mockReset()
    api.assign.mockReset()
    api.toast.mockReset()
    api.hasTaller.value = true
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
  })

  async function mount(redirect = { name: 'Deal' }) {
    root = document.createElement('div')
    document.body.append(root)
    app = createApp(DealModal, { modelValue: true, redirect })
    app.config.globalProperties.__ = globalThis.__
    app.component('Button', Button)
    app.component('Dialog', {
      props: { open: Boolean },
      setup:
        (props, { slots }) =>
        () =>
          props.open ? h('div', slots.default?.()) : null,
    })
    app.component('ErrorMessage', {
      props: { message: { type: String, default: '' } },
      setup: (props) => () => h('p', props.message),
    })
    app.mount(root)
    await settle()
  }

  async function submit(label, redirect) {
    await mount(redirect)
    button(label).click()
    await settle()
    const command = api.resources.find((row) => row.url.endsWith('create_deal'))
    command.validate()
    command.onSuccess('DEAL NEW/1')
    await settle()
    return api.resources.find((row) =>
      row.url.endsWith('sync_deal_contacts_to_erpnext'),
    )
  }

  // Taller Intake reads the deal and the shell's return_to (never the legacy `return`).
  function intakeParams(href) {
    const url = new URL(href, 'https://crm.invalid')
    const params = Object.fromEntries(url.searchParams)
    return { path: url.pathname, ...params }
  }

  describe('DealModal hands repair intake to taller', () => {
    it('offers «Crear y recibir equipo» only when taller runs on the tenant', async () => {
      await mount()
      expect(button('Crear y recibir equipo')).toBeTruthy()
      expect(button('Create')).toBeTruthy()
      expect(root.querySelector('input[type="checkbox"]')).toBeNull()
      app.unmount()
      root.remove()
      api.hasTaller.value = false
      await mount()
      expect(button('Crear y recibir equipo')).toBeUndefined()
      expect(button('Create')).toBeTruthy()
    })

    it('creates the deal, waits for the customer sync, then opens taller Intake for it', async () => {
      const sync = await submit('Crear y recibir equipo')
      expect(sync.params.deal_name).toBe('DEAL NEW/1')
      expect(api.assign).not.toHaveBeenCalled()
      expect(api.push).not.toHaveBeenCalled()
      expect(button('Create').disabled).toBe(true)
      sync.onSuccess()
      await settle()
      expect(api.assign).toHaveBeenCalledOnce()
      expect(intakeParams(api.assign.mock.calls[0][0])).toEqual({
        path: '/taller/intake',
        deal: 'DEAL NEW/1',
        return_to: '/crm/deals/DEAL%20NEW%2F1',
      })
      expect(api.push).not.toHaveBeenCalled()
      expect(
        api.resources.some((row) => /repair_orders\.create/.test(row.url)),
      ).toBe(false)
    })

    it('still hands off after a failed sync and keeps the error visible', async () => {
      const sync = await submit('Crear y recibir equipo', { name: 'Deal 360' })
      sync.onError({ messages: ['ERP offline'] })
      await settle()
      expect(api.toast).toHaveBeenCalledOnce()
      expect(intakeParams(api.assign.mock.calls[0][0])).toEqual({
        path: '/taller/intake',
        deal: 'DEAL NEW/1',
        return_to: '/crm/deal/DEAL%20NEW%2F1',
      })
    })

    it('asks for the tax ID in the shop’s own word, with no example', async () => {
      window.tax_id_label = 'NIT'
      try {
        await mount()
        const labels = [...root.querySelectorAll('[data-kit-field] label')].map(
          (label) => label.textContent.trim(),
        )
        expect(labels[0]).toBe('NIT')
        expect(root.innerHTML).not.toContain('XAXX010101000')
        expect(root.textContent).not.toContain('for the customer record')
      } finally {
        delete window.tax_id_label
      }
      app.unmount()
      root.remove()
      await mount()
      expect(root.querySelector('[data-kit-field] label').textContent).toBe(
        'Tax ID',
      )
    })

    it('keeps plain «Create» on the immediate deal redirect', async () => {
      await submit('Create')
      expect(api.push).toHaveBeenCalledWith({
        name: 'Deal',
        params: { dealId: 'DEAL NEW/1' },
      })
      expect(api.assign).not.toHaveBeenCalled()
    })
  })
})

describe('commercialDocsPanel', () => {
  beforeAll(() => useStubs('commercialDocsPanel'))

  const CAPS = {
    can_write: true,
    can_confirm_order: true,
    can_invoice: false,
    can_issue_invoice: true,
    has_pos: true,
  }

  const payload = (caps = CAPS) => ({
    quotations: [],
    sales_orders: [
      {
        name: 'SO-1',
        docstatus: 0,
        status: 'Draft',
        grand_total: 300,
        currency: 'MXN',
        modified: '2026-10-05 09:00:00.000001',
      },
      {
        name: 'SO-2',
        docstatus: 1,
        status: 'To Deliver and Bill',
        grand_total: 100,
        currency: 'MXN',
        per_billed: 0,
      },
    ],
    invoices: [],
    payments: [],
    rollup: { invoiced: 0, paid: 0, outstanding: 0, currency: 'MXN' },
    capabilities: caps,
  })

  const cleanup = []

  afterEach(() => {
    cleanup.splice(0).forEach((fn) => fn())
    vi.clearAllMocks()
  })

  async function mount(source, model = normalizeCommercialDocs(payload())) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const current = isRef(model) ? model : ref(model)
    // a wrapper keeps the model reactive, as the real hosts' computed is
    const app = createApp({
      render: () =>
        h(CommercialDocsPanel, {
          scope: 'deal',
          model: current.value,
          scopeLabel: 'D-1',
          source,
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanup.push(() => {
      app.unmount()
      el.remove()
    })
    await nextTick()
    const button = (label) =>
      [...el.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === label,
      )
    return { el, button }
  }

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

  describe('commercial docs panel', () => {
    it('shows smart counters and one primary step per document', async () => {
      const source = { reload: vi.fn(), act: vi.fn(), render: vi.fn() }
      const ui = await mount(source)
      expect(ui.el.textContent).toContain('Orders')
      expect(ui.button('Confirm order')).toBeTruthy()
      // the invoice step is visible but explains the missing right
      const invoice = ui.button('Create invoice')
      expect(invoice.disabled).toBe(true)
      expect(ui.el.textContent).toContain('Your role cannot create invoices.')
      expect(ui.button('Copy access request')).toBeTruthy()
    })

    it('confirms through the source with the version and a stable request id', async () => {
      const source = {
        reload: vi.fn(),
        act: vi
          .fn()
          .mockRejectedValueOnce({
            exc_type: 'ValidationError',
            messages: ['Falta la fecha de entrega'],
          })
          .mockResolvedValueOnce({ sales_order: 'SO-1', already: false }),
        render: vi.fn(),
      }
      const ui = await mount(source)
      ui.button('Confirm order').click()
      await flush()
      await nextTick()
      // native validation is shown with its own words and a way forward
      expect(ui.el.textContent).toContain('Falta la fecha de entrega')
      expect(ui.button('View document')).toBeTruthy()
      ui.button('Corrected: try again').click()
      await flush()
      await flush()
      const [first, second] = source.act.mock.calls
      expect(first[0]).toBe('confirm_sales_order')
      expect(first[1]).toMatchObject({
        name: 'SO-1',
        modified: '2026-10-05 09:00:00.000001',
      })
      // a retry replays the same request id, so the server cannot act twice
      expect(second[2]).toBe(first[2])
      expect(source.reload).toHaveBeenCalled()
      expect(mocks.toast.success).toHaveBeenCalled()
    })

    it('a step with no answer says there is no connection, not that ERPNext stopped it', async () => {
      const source = {
        reload: vi.fn(),
        act: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
        render: vi.fn(),
      }
      const ui = await mount(source)
      ui.button('Confirm order').click()
      await flush()
      await nextTick()
      expect(navigator.onLine).toBe(true)
      expect(ui.el.textContent).toContain('No connection')
      expect(ui.el.textContent).not.toContain('ERPNext stopped')
      ui.button('Try again').click()
      await flush()
      const [first, second] = source.act.mock.calls
      expect(second[2]).toBe(first[2])
    })

    it('turns a version conflict into «see current version»', async () => {
      const source = {
        reload: vi.fn(),
        act: vi.fn().mockRejectedValue({ exc_type: 'TimestampMismatchError' }),
        render: vi.fn(),
      }
      const ui = await mount(source)
      ui.button('Confirm order').click()
      await flush()
      await nextTick()
      ui.button('See current version').click()
      expect(source.reload).toHaveBeenCalled()
    })

    it('renders load errors with a retry, never a blank panel', async () => {
      const source = { reload: vi.fn(), act: vi.fn(), render: vi.fn() }
      const el = document.createElement('div')
      const app = createApp(CommercialDocsPanel, {
        scope: 'contact',
        model: null,
        error: 'Sin acceso',
        source,
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      cleanup.push(() => app.unmount())
      await nextTick()
      expect(el.textContent).toContain('Sin acceso')
      ;[...el.querySelectorAll('button')]
        .find((b) => b.textContent.includes('Try loading again'))
        .click()
      expect(source.reload).toHaveBeenCalled()
    })

    it('a native guard links to the correction, then retries the current version', async () => {
      const fresh = payload()
      fresh.sales_orders[0].modified = '2026-10-05 10:00:00.000002'
      const model = ref(normalizeCommercialDocs(payload()))
      const open = vi.spyOn(window, 'open').mockImplementation(() => null)
      cleanup.push(() => open.mockRestore())
      const source = {
        reload: vi.fn(async () => {
          model.value = normalizeCommercialDocs(fresh)
        }),
        act: vi
          .fn()
          .mockRejectedValueOnce({
            exc_type: 'ValidationError',
            messages: ['Falta la fecha de entrega'],
          })
          .mockResolvedValueOnce({ sales_order: 'SO-1', already: false }),
        render: vi.fn(),
      }
      const ui = await mount(source, model)
      ui.button('Confirm order').click()
      await flush()
      await nextTick()
      // the guard names the requirement and opens the order to fix it
      expect(ui.el.textContent).toContain('Falta la fecha de entrega')
      ui.button('Correct the order').click()
      expect(open).toHaveBeenCalledWith(
        '/app/sales-order/SO-1',
        '_blank',
        'noopener',
      )
      expect(ui.button('Ask for the correction')).toBeTruthy()
      // after the fix: reload, then act on the CURRENT version
      ui.button('Corrected: try again').click()
      await flush()
      await flush()
      expect(source.reload).toHaveBeenCalled()
      expect(source.act.mock.calls[1][1].modified).toBe(
        '2026-10-05 10:00:00.000002',
      )
      expect(mocks.toast.success).toHaveBeenCalled()
    })

    it('resumes a held order with a reason, through the source', async () => {
      const held = payload()
      held.sales_orders[1].status = 'On Hold'
      const source = {
        reload: vi.fn(),
        act: vi.fn().mockResolvedValue({ sales_order: 'SO-2', already: false }),
        render: vi.fn(),
      }
      const ui = await mount(source, normalizeCommercialDocs(held))
      ui.button('Resume order').click()
      await nextTick()
      const input = ui.el.querySelector('[data-testid="action-reason"]')
      input.value = 'El cliente pagó'
      input.dispatchEvent(new Event('input'))
      ui.button('Resume').click()
      await flush()
      expect(source.act).toHaveBeenCalledWith(
        'reopen_sales_order',
        expect.objectContaining({ name: 'SO-2' }),
        expect.any(String),
        { reason: 'El cliente pagó' },
      )
      expect(source.reload).toHaveBeenCalled()
    })

    it('collection explains the register step and copies the folio before leaving', async () => {
      const unpaid = payload()
      unpaid.invoices = [
        {
          doctype: 'Sales Invoice',
          name: 'SI-7',
          docstatus: 1,
          status: 'Unpaid',
          grand_total: 50,
          outstanding_amount: 50,
          currency: 'MXN',
          customer: 'Ana',
        },
      ]
      const assign = vi.fn()
      const location = window.location
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: { ...location, assign },
      })
      cleanup.push(() =>
        Object.defineProperty(window, 'location', {
          configurable: true,
          value: location,
        }),
      )
      const writeText = vi.fn().mockResolvedValue()
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText },
      })
      const source = { reload: vi.fn(), act: vi.fn(), render: vi.fn() }
      const ui = await mount(source, normalizeCommercialDocs(unpaid))
      ui.button('Collect at the register').click()
      await nextTick()
      // nothing leaves the page before the worker reads which invoice to pick
      expect(assign).not.toHaveBeenCalled()
      expect(ui.el.textContent).toContain('SI-7')
      ui.button('Copy invoice number and open the register').click()
      await flush()
      expect(writeText).toHaveBeenCalledWith('SI-7')
      expect(assign.mock.calls[0][0]).toContain('/posapp/payments?')
    })
  })
})

// The inline «Próximo paso» cell: what a rep sees on the row, and what the row
// does when they schedule from it.
describe('followUpCell', () => {
  beforeAll(() => useStubs('followUpCell'))

  const ACTIVITY = {
    next_activity_task: '77',
    next_activity_at: '2026-09-16 09:15:00',
    next_activity_title: 'Confirmar entrega',
    next_activity_type: 'Call',
  }

  const DEAL = {
    name: 'CRM-DEAL-2026-00042',
    deal_name: 'Pantalla iPhone 13',
    deal_owner: 'ana@example.invalid',
  }

  const mounted = []

  const saved = []

  const rowClicks = { count: 0 }

  function mount(row) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const rowRef = ref({ ...row })
    const app = createApp(
      defineComponent({
        setup: () => () =>
          // a stand-in for the list row: clicking it opens the deal, which the
          // cell must not trigger
          h('div', { onClick: () => (rowClicks.count += 1) }, [
            h(FollowUpCell, {
              row: rowRef.value,
              today: '2026-09-15',
              onSaved: (activity) => saved.push(activity),
            }),
          ]),
      }),
    )
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    mounted.push({ app, el })
    return { el, row: rowRef }
  }

  const panel = () => document.querySelector('[role="dialog"]')

  const button = (root, text) =>
    [...root.querySelectorAll('button')].find((b) =>
      b.textContent.trim().startsWith(text),
    )

  const type = (input, value) => {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }

  async function flush() {
    for (let i = 0; i < 6; i += 1) await Promise.resolve()
    await nextTick()
  }

  beforeEach(() => {
    api2.calls = []
    toasts.success = []
    toasts.error = []
    saved.length = 0
    rowClicks.count = 0
    api2.behavior = async () => ({
      task: ACTIVITY.next_activity_task,
      at: ACTIVITY.next_activity_at,
      title: ACTIVITY.next_activity_title,
      type: ACTIVITY.next_activity_type,
    })
  })

  afterEach(() => {
    mounted.splice(0).forEach(({ app, el }) => {
      app.unmount()
      el.remove()
    })
  })

  describe('the follow-up cell on the row', () => {
    it('says a deal has no follow-up and names the deal for a screen reader', () => {
      const { el } = mount(DEAL)
      const trigger = el.querySelector('button[aria-haspopup="dialog"]')
      expect(trigger.textContent).toContain('Sin seguimiento')
      expect(trigger.getAttribute('aria-label')).toBe(
        'Programar seguimiento de Pantalla iPhone 13',
      )
      expect(trigger.getAttribute('aria-expanded')).toBe('false')
    })

    it('distinguishes a task that exists but carries no date', () => {
      const { el } = mount({
        ...DEAL,
        next_activity_task: '77',
        next_activity_title: 'Llamar',
      })
      expect(
        el.querySelector('button[aria-haspopup="dialog"]').textContent,
      ).toContain('Pendiente sin fecha')
    })

    it('opens the popover without opening the deal behind it', async () => {
      const { el } = mount(DEAL)
      el.querySelector('button[aria-haspopup="dialog"]').click()
      await nextTick()
      expect(panel()).toBeTruthy()
      expect(rowClicks.count).toBe(0)
    })

    it('offers the site’s today, not the browser’s, as the default and as shortcuts', async () => {
      const { el } = mount(DEAL)
      el.querySelector('button[aria-haspopup="dialog"]').click()
      await nextTick()
      expect(panel().querySelector('input[type="date"]').value).toBe(
        '2026-09-15',
      )
      button(panel(), 'En 3 d').click()
      await nextTick()
      expect(panel().querySelector('input[type="date"]').value).toBe(
        '2026-09-18',
      )
    })

    it('refuses an empty title and writes nothing', async () => {
      const { el } = mount(DEAL)
      el.querySelector('button[aria-haspopup="dialog"]').click()
      await nextTick()
      type(panel().querySelector('input[type="text"]'), '   ')
      button(panel(), 'Guardar').click()
      await flush()
      expect(api2.calls).toEqual([])
      expect(panel().querySelector('[role="alert"]').textContent).toContain(
        'Escribe qué sigue',
      )
    })

    it('creates the task, updates the row from the derived fields and closes', async () => {
      const { el, row } = mount(DEAL)
      el.querySelector('button[aria-haspopup="dialog"]').click()
      await nextTick()
      type(panel().querySelector('input[type="text"]'), 'Confirmar entrega')
      type(panel().querySelector('input[type="date"]'), '2026-09-16')
      type(panel().querySelector('input[type="time"]'), '09:15')
      button(panel(), 'Llamada').click()
      await nextTick()
      button(panel(), 'Guardar').click()
      await flush()

      expect(api2.calls[0][0]).toBe('crm.api.next_step.schedule')
      expect(api2.calls[0][1]).toMatchObject({
        deal: 'CRM-DEAL-2026-00042',
        owner: 'ana@example.invalid',
        activity_type: 'Call',
        title: 'Confirmar entrega',
        at: '2026-09-16 09:15:00',
      })
      expect(saved).toEqual([ACTIVITY])
      expect(panel()).toBeFalsy()
      // the row now reads the scheduled activity without a list reload
      Object.assign(row.value, saved[0])
      await nextTick()
      expect(el.textContent).toContain('Confirmar entrega')
    })

    it('reschedules the task the deal already points at', async () => {
      const { el } = mount({ ...DEAL, ...ACTIVITY })
      el.querySelector('button[aria-haspopup="dialog"]').click()
      await nextTick()
      expect(panel().querySelector('input[type="text"]').value).toBe(
        'Confirmar entrega',
      )
      expect(panel().querySelector('input[type="date"]').value).toBe(
        '2026-09-16',
      )
      expect(panel().querySelector('input[type="time"]').value).toBe('09:15')
      button(panel(), 'Guardar').click()
      await flush()
      expect(api2.calls[0][0]).toBe('crm.api.next_step.schedule')
      expect(api2.calls[0][1]).toMatchObject({
        deal: 'CRM-DEAL-2026-00042',
        task: '77',
      })
      expect(api2.calls[0][1]).not.toHaveProperty('owner')
    })

    it('keeps the draft and explains a refused write', async () => {
      api2.behavior = async () => {
        throw { messages: ['No tienes permiso para editar la tarea'] }
      }
      const { el } = mount(DEAL)
      el.querySelector('button[aria-haspopup="dialog"]').click()
      await nextTick()
      type(panel().querySelector('input[type="text"]'), 'Confirmar entrega')
      button(panel(), 'Guardar').click()
      await flush()
      expect(panel()).toBeTruthy()
      expect(panel().querySelector('[role="alert"]').textContent).toContain(
        'No tienes permiso',
      )
      expect(saved).toEqual([])
    })

    it('closes on Escape and returns focus to the cell', async () => {
      const { el } = mount(DEAL)
      const trigger = el.querySelector('button[aria-haspopup="dialog"]')
      trigger.click()
      await nextTick()
      panel().dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      )
      await nextTick()
      expect(panel()).toBeFalsy()
      expect(document.activeElement).toBe(trigger)
    })
  })
})
