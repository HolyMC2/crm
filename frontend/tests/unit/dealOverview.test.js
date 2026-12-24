import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, defineComponent, h, nextTick, reactive, ref } from 'vue'
import DealOverview from '@/components/doco/inbox/DealOverview.vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import Deal360 from '@/pages/Deal360.vue'
import { mobileView, openContext } from '@/composables/inbox'
import {
  completeFollowUp,
  readNextActivity,
  saveFollowUp,
} from '@/utils/followUpService'
import { useStubs } from './helpers/mockSwitch.js'
import { until } from './helpers/until.js'

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  open: vi.fn(),
  snooze: vi.fn(),
  changed: null,
  resources: [],
  reload: vi.fn(),
  hasTaller: { value: false },
  repairs: [],
  loadRepairs: vi.fn(),
  toastError: vi.fn(),
  requestStage: vi.fn(),
  openContext: vi.fn(),
}))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      dealOverview: () => ({
        call: mocks.call,
        createResource: () => mocks.resources.shift(),
        toast: { success: vi.fn(), error: mocks.toastError },
        Button: { render: () => null },
        // a menu with its options in sight, so a test reads and taps them
        Dropdown: {
          props: ['options'],
          render() {
            return h('div', [
              this.$slots.default?.(),
              ...this.options.map((o) =>
                h('button', { 'data-option': o.label, onClick: o.onClick }),
              ),
            ])
          },
        },
      }),
      deal360Context: () => ({ call: async () => ({ name: 'CRM-DEAL-1' }) }),
      followUpService: () => ({
        call: (...args) => {
          api.calls.push(args)
          return api.behavior(...args)
        },
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/stores/users', () => ({
  usersStore: () => ({ getUser: () => ({ full_name: 'Ana' }) }),
}))

vi.mock('@/stores/statuses', () => ({
  statusesStore: () => ({ getDealStatus: () => ({ type: 'Open' }) }),
}))

vi.mock('@/composables/useNextStep', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      dealOverview: async () => {
        const { shallowRef } = await import('vue')
        return {
          nextStepChanged: (mocks.changed = shallowRef(null)),
          openNextStep: mocks.open,
          snoozeNextStep: mocks.snooze,
        }
      },
      deal360Context: () => ({
        useNextStepKeys: () => {},
        requestNextStep: () => {},
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/composables/inbox', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      dealOverview: async () => {
        const { reactive, shallowRef } = await import('vue')
        // the deal's writes run one after another, as on its queue
        let tail = Promise.resolve()
        return {
          hasTaller: mocks.hasTaller,
          salesDocsEnabled: { value: false },
          reloadQueueOnBandeja: mocks.reload,
          dealSaved: (mocks.saved = shallowRef(null)),
          stageShown: (mocks.stageShown = reactive(new Map())),
          stageChoices: (mocks.stageChoices = shallowRef([])),
          requestStage: mocks.requestStage,
          openContext: mocks.openContext,
          shownStage: (doctype, name, status) =>
            mocks.stageShown.get(`${doctype}:${name}`) ?? status,
          dealWrites: () => ({
            run: (task) => (tail = tail.then(task)),
          }),
        }
      },
      deal360Context: () => {
        const activeDeal = ref(null)
        const mobileView = ref('list')
        const activeTab = ref('conversation')
        return {
          activeDeal,
          mobileView,
          activeTab,
          selectDeal: (name) => {
            activeDeal.value = name
            mobileView.value = 'thread'
          },
          openContext: () => {
            mobileView.value = 'context'
          },
          onPresenceEvent: () => {},
          onCallEnded: () => {},
        }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/composables/salesDocs', () => ({
  ensureSalesSummary: vi.fn(),
  reloadSalesSummary: vi.fn(),
}))

// The deal's Repair Orders are one read shared with the deal header.
vi.mock('@/composables/dealRepairs', () => ({
  dealRepairs: () => ({ data: mocks.repairs, loading: false, error: null }),
  loadDealRepairs: mocks.loadRepairs,
}))

vi.mock('@/components/doco/NextActivityChip.vue', () => ({
  default: { template: '<span />' },
}))

vi.mock('@/components/doco/inbox/DealConversations.vue', () => ({
  default: { template: '<div />' },
}))

// the deal's pendientes and projects load after the card; a test that waits on a
// queued write would otherwise see them load the whole shell
vi.mock('@/components/pendientes/RecordPendientes.vue', () => ({
  __esModule: true,
  default: { template: '<div />' },
}))
vi.mock('@/components/proyectos/RecordProyectos.vue', () => ({
  __esModule: true,
  default: { template: '<div />' },
}))

vi.mock('@/components/ventas/DealCommercialDocs.vue', () => ({
  default: { template: '<div />' },
}))

const state = vi.hoisted(() => ({ panelSetups: 0 }))

vi.mock('@/components/doco/inbox/DealContextPanel.vue', () => ({
  // The page imports this module lazily; the loader reads the ES-module marker.
  __esModule: true,
  default: defineComponent({
    name: 'DealContextPanel',
    setup() {
      state.panelSetups++
      return () => h('div', { class: 'ctx' })
    },
  }),
}))

vi.mock('@/components/doco/inbox/DealWorkspace.vue', () => ({
  default: { template: '<div class="ws" />' },
}))

vi.mock('@/components/ui/PaneState.vue', () => ({
  default: { template: '<div class="pane-state" />' },
}))

vi.mock('@/composables/breakpoint', () => ({ isMobile: ref(true) }))

vi.mock('@/composables/pageKeys', () => ({ useFormKeys: () => {} }))

vi.mock('@/composables/useRecordPower', () => ({ useRecordPower: () => {} }))

vi.mock('@/composables/swipeBack', () => ({ swipeBackHandlers: {} }))

vi.mock('@/vendor/muelle-shell/contracts', () => ({
  isTypingTarget: () => false,
}))

vi.mock('@/stores/global', () => ({ globalStore: () => ({ $socket: null }) }))

vi.mock('@/utils/ventasRoutes', () => ({
  dealReturnLink: () => ({ to: '/deals', label: 'Deals' }),
  dealTab: (tab) =>
    ['overview', 'conversation', 'activity', 'repair'].includes(tab) ? tab : '',
}))

const api = vi.hoisted(() => ({ calls: [], behavior: async () => ({}) }))

describe('dealOverview', () => {
  beforeAll(() => useStubs('dealOverview'))

  const cleanup = []

  afterEach(() => {
    cleanup.splice(0).forEach((fn) => fn())
    vi.clearAllMocks()
  })

  async function mount(doc = {}, repairs = [], amounts = null) {
    const record = reactive({
      data: { deal_owner: 'ana@example.invalid', ...doc },
      fetch: vi.fn(),
      setData: (data) => (record.data = data),
      loading: false,
    })
    mocks.repairs = repairs
    mocks.resources = [
      record,
      // crm.pipeline.api.get_deal_amounts (metric contract v2)
      reactive({ data: amounts, fetch: vi.fn() }),
    ]
    const el = document.createElement('div')
    document.body.appendChild(el)
    const navigated = []
    const app = createApp(DealOverview, {
      name: 'DEAL-42',
      onNavigate: (tab) => navigated.push(tab),
    })
    app.config.globalProperties.__ = (s) => s
    app.mount(el)
    cleanup.push(() => {
      app.unmount()
      el.remove()
    })
    await nextTick()
    return {
      el,
      record,
      navigated,
      button: (label) =>
        [...el.querySelectorAll('button')].find(
          (b) => b.textContent.trim() === label,
        ),
    }
  }

  describe('deal overview value (metric contract v2)', () => {
    it('shows the contract value and its weighted forecast, not the raw field', async () => {
      const ui = await mount({ expected_deal_value: 0, currency: 'MXN' }, [], {
        deals: {
          'DEAL-42': {
            currency: 'MXN',
            commercial_value: 1800,
            weighted_forecast: 900,
            open: true,
            outlier: false,
          },
        },
      })
      expect(ui.el.textContent).toContain('1,800')
      expect(ui.el.textContent).toContain('Pronóstico ponderado')
      expect(ui.el.textContent).not.toContain('Sin estimar')
    })
    it('marks an outlier instead of passing it off as a normal value', async () => {
      const ui = await mount({ expected_deal_value: 100000000 }, [], {
        deals: {
          'DEAL-42': {
            currency: 'MXN',
            commercial_value: null,
            size: 100000000,
            open: true,
            outlier: true,
          },
        },
      })
      expect(ui.el.textContent).toContain('⚠')
      expect(ui.el.textContent).not.toContain('Pronóstico ponderado')
    })
  })

  describe('deal overview follow-up workflow', () => {
    const press = (ui, label) =>
      [...ui.el.querySelectorAll('button')]
        .find((b) => b.textContent.trim().startsWith(label))
        .click()

    it('schedules through the next-step dialog, keys shown on the buttons', async () => {
      const ui = await mount()
      expect(ui.el.textContent).toContain('Sin seguimiento programado')
      press(ui, 'Programar seguimiento')
      expect(mocks.open).toHaveBeenCalledWith({
        deal: 'DEAL-42',
        mode: 'schedule',
      })
      const keys = [...ui.el.querySelectorAll('[aria-keyshortcuts]')].map((b) =>
        b.getAttribute('aria-keyshortcuts'),
      )
      expect(keys).toEqual(['p', 'n'])
    })

    it('done asks for the next step; snooze moves the date at the tap, one snooze after another', async () => {
      const finish = []
      mocks.snooze.mockImplementation(
        () => new Promise((resolve) => finish.push(resolve)),
      )
      const ui = await mount({
        next_activity_task: 'TASK-9',
        next_activity_title: 'Confirmar presupuesto',
        next_activity_at: '2099-03-10 16:30:00',
      })
      press(ui, 'Marcar como hecha')
      expect(mocks.open).toHaveBeenCalledWith({
        deal: 'DEAL-42',
        mode: 'complete',
      })
      press(ui, 'Snooze one day')
      // the card moved before the server answered, the buttons stay live
      expect(ui.record.data.next_activity_at).toBe('2099-03-11 16:30:00')
      expect(ui.button('Snooze one day P')?.disabled ?? false).toBe(false)
      press(ui, 'Snooze one day')
      expect(ui.record.data.next_activity_at).toBe('2099-03-12 16:30:00')
      await Promise.resolve()
      expect(mocks.snooze).toHaveBeenCalledTimes(1)
      expect(mocks.snooze).toHaveBeenCalledWith('DEAL-42')
      // each snooze announces its answer before it returns, as useNextStep does
      const answer = (i, at) => {
        const step = { task: 'TASK-9', title: 'Confirmar presupuesto', at }
        mocks.changed.value = { deal: 'DEAL-42', state: step }
        finish[i](step)
      }
      answer(0, '2099-03-11 16:30:00')
      await nextTick()
      // the first answer does not step the card back while the second is on its way
      expect(ui.record.data.next_activity_at).toBe('2099-03-12 16:30:00')
      await vi.waitFor(() => expect(mocks.snooze).toHaveBeenCalledTimes(2))
      answer(1, '2099-03-12 16:30:00')
      await nextTick()
      expect(ui.record.data.next_activity_at).toBe('2099-03-12 16:30:00')
    })

    it('a late step moves to the day after the site’s today, not the phone’s', async () => {
      let finish
      mocks.snooze.mockImplementation(
        () => new Promise((resolve) => (finish = resolve)),
      )
      vi.useFakeTimers({ toFake: ['Date'] })
      // noon UTC on the 10th is already the 11th on a site at UTC+14
      vi.setSystemTime(new Date('2099-03-10T12:00:00Z'))
      const zone = window.timezone
      window.timezone = { system: 'Pacific/Kiritimati' }
      try {
        const ui = await mount({
          next_activity_task: 'TASK-9',
          next_activity_title: 'Confirmar presupuesto',
          next_activity_at: '2099-03-01 16:30:00',
        })
        press(ui, 'Snooze one day')
        expect(ui.record.data.next_activity_at).toBe('2099-03-12 16:30:00')
      } finally {
        window.timezone = zone
        vi.useRealTimers()
        // the deal's write queue is shared: let the snooze end before the next test
        await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
        finish({ task: 'TASK-9', at: '2099-03-12 16:30:00' })
        await nextTick()
      }
    })

    it('a refused snooze puts the step back', async () => {
      mocks.snooze.mockResolvedValue(null)
      const ui = await mount({
        next_activity_task: 'TASK-9',
        next_activity_title: 'Confirmar presupuesto',
        next_activity_at: '2099-03-10 16:30:00',
      })
      press(ui, 'Snooze one day')
      expect(ui.record.data.next_activity_at).toBe('2099-03-11 16:30:00')
      await vi.waitFor(() =>
        expect(ui.record.data.next_activity_at).toBe('2099-03-10 16:30:00'),
      )
      expect(ui.record.data.next_activity_title).toBe('Confirmar presupuesto')
    })

    it('takes this deal’s saved step from the answer, with no read of the deal', async () => {
      const ui = await mount()
      ui.record.fetch.mockClear()
      mocks.changed.value = { deal: 'OTHER', state: {} }
      await nextTick()
      expect(mocks.reload).not.toHaveBeenCalled()
      mocks.changed.value = {
        deal: 'DEAL-42',
        state: {
          task: 'TASK-3',
          title: 'Llamar',
          at: '2099-01-02 10:00:00',
          type: 'Call',
        },
      }
      await nextTick()
      expect(ui.record.fetch).not.toHaveBeenCalled()
      expect(ui.record.data).toMatchObject({
        next_activity_task: 'TASK-3',
        next_activity_title: 'Llamar',
        next_activity_at: '2099-01-02 10:00:00',
      })
      expect(ui.el.textContent).toContain('Llamar')
      // the Bandeja's list follows only where it is on screen
      expect(mocks.reload).toHaveBeenCalled()
    })
  })

  describe('the deal’s four facts change it', () => {
    const fact = (ui, name) => ui.el.querySelector(`[data-fact="${name}"]`)

    it('the stage offers the deal’s own stages, on a phone too', async () => {
      const ui = await mount({ status: 'Nuevo' })
      expect(fact(ui, 'etapa').disabled).toBe(true)
      mocks.stageChoices.value = [
        { name: 'Nuevo', type: 'Open' },
        { name: 'Perdido', type: 'Lost' },
      ]
      await nextTick()
      const options = [...ui.el.querySelectorAll('[data-option]')]
      expect(options).toHaveLength(2)
      // the one it has already asks for nothing
      options[0].click()
      expect(mocks.requestStage).not.toHaveBeenCalled()
      options[1].click()
      expect(mocks.requestStage).toHaveBeenCalledWith('Perdido', 'Lost', {
        from: 'Nuevo',
      })
    })

    it('the closing date shows at the tap, and a refusal puts it back and says why', async () => {
      const ui = await mount({ expected_closure_date: '2026-12-20' })
      const pick = async (value) => {
        const input = fact(ui, 'cierre').querySelector('input')
        input.value = value
        input.dispatchEvent(new Event('change'))
        await nextTick()
      }
      let answer
      mocks.call.mockImplementationOnce(
        () => new Promise((_, reject) => (answer = reject)),
      )
      await pick('2026-12-31')
      expect(fact(ui, 'cierre').textContent).toContain('31')
      await vi.waitFor(() =>
        expect(mocks.call).toHaveBeenCalledWith('frappe.client.set_value', {
          doctype: 'CRM Deal',
          name: 'DEAL-42',
          fieldname: 'expected_closure_date',
          value: '2026-12-31',
        }),
      )
      answer(Object.assign(new Error('no'), { messages: ['Sin permiso.'] }))
      await vi.waitFor(() =>
        expect(mocks.toastError).toHaveBeenCalledWith('Sin permiso.'),
      )
      expect(fact(ui, 'cierre').textContent).toContain('20')
    })

    it('the value leads to its quote and the owner to the deal’s data', async () => {
      const ui = await mount({})
      fact(ui, 'valor').click()
      expect(ui.navigated).toEqual(['items'])
      fact(ui, 'responsable').click()
      expect(mocks.openContext).toHaveBeenCalledOnce()
    })
  })

  describe('deal overview stage', () => {
    const identity = globalThis.__
    afterEach(() => {
      globalThis.__ = identity
      delete window.translated_doctypes
    })
    it('shows a picked stage at the tap and keeps the saved one', async () => {
      const ui = await mount({ status: 'Negociación' })
      ui.record.fetch.mockClear()
      mocks.stageShown.set('CRM Deal:DEAL-42', 'Cotizado')
      await nextTick()
      expect(ui.el.textContent).toContain('Cotizado')
      mocks.saved.value = {
        doctype: 'CRM Deal',
        name: 'DEAL-42',
        doc: { status: 'Cotizado' },
      }
      mocks.stageShown.delete('CRM Deal:DEAL-42')
      await nextTick()
      expect(ui.record.data.status).toBe('Cotizado')
      expect(ui.el.textContent).toContain('Cotizado')
      expect(ui.record.fetch).not.toHaveBeenCalled()
    })

    it('names a standard stage in Spanish and a tenant stage as written', async () => {
      window.translated_doctypes = ['CRM Deal Status']
      globalThis.__ = (text) =>
        ({ 'Proposal/Quotation': 'Propuesta/Cotización' })[text] || text
      let ui = await mount({ status: 'Proposal/Quotation' })
      expect(ui.el.textContent).toContain('Propuesta/Cotización')
      expect(ui.el.textContent).not.toContain('Proposal/Quotation')
      cleanup.splice(0).forEach((fn) => fn())
      ui = await mount({ status: 'Esperando Recepción' })
      expect(ui.el.textContent).toContain('Esperando Recepción')
    })
  })

  describe('deal overview repair links', () => {
    afterEach(() => {
      mocks.hasTaller.value = false
      window.history.replaceState(null, '', '/')
    })
    it('returns to the Deal on screen, not the one the inbox URL first named', async () => {
      mocks.hasTaller.value = true
      // Entered with ?deal=DEAL-1, then DEAL-42 was selected in memory.
      window.history.replaceState(
        null,
        '',
        '/crm/inbox?deal=DEAL-1&doctype=CRM%20Deal&stage=Abierto',
      )
      const ui = await mount({ deal_name: 'Ana' }, [
        { name: 'RO-7', status: 'Recibido' },
      ])
      const href = new URL(
        ui.el
          .querySelector('a[href^="/taller/orders/RO-7"]')
          .getAttribute('href'),
        'https://x.invalid',
      )
      const back = new URL(
        href.searchParams.get('crm_return_to'),
        'https://x.invalid',
      )
      expect(back.pathname).toBe('/crm/inbox')
      expect(back.searchParams.get('deal')).toBe('DEAL-42')
      expect(back.searchParams.get('stage')).toBe('Abierto')
      expect(href.searchParams.has('return_to')).toBe(false)
    })
  })
})

// On the phone, Deal 360 mounts «Datos y contacto» the first time it opens
// (its reads stay off the cold open) and keeps it mounted afterwards.
describe('deal360Context', () => {
  beforeAll(() => useStubs('deal360Context'))

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  let app

  let root

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  describe('Deal 360 context pane on the phone', () => {
    it('mounts the pane on first open and keeps it afterwards', async () => {
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [
          {
            path: '/ventas/deal/:dealId',
            component: Deal360,
            props: true,
            meta: { stableKey: true },
          },
        ],
      })
      await router.push('/ventas/deal/CRM-DEAL-1')
      await router.isReady()
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ render: () => h(Deal360, { dealId: 'CRM-DEAL-1' }) })
      app.use(router)
      app.config.globalProperties.__ = globalThis.__
      app.mount(root)
      await flush()

      expect(root.querySelector('.ws')).not.toBeNull()
      expect(root.querySelector('.ctx')).toBeNull()
      expect(state.panelSetups).toBe(0)

      openContext()
      await until(() => root.querySelector('.ctx'))
      expect(root.querySelector('.ctx')).not.toBeNull()
      expect(state.panelSetups).toBe(1)

      mobileView.value = 'thread'
      await flush()
      expect(root.querySelector('.ctx')).not.toBeNull()
      expect(state.panelSetups).toBe(1)
    })
  })
})

// The list writes a follow-up through the one next-step API (crm.api.next_step)
// and takes back what the crm/pipeline hooks derived instead of writing it.
describe('followUpService', () => {
  beforeAll(() => useStubs('followUpService'))

  const DRAFT = {
    deal: 'CRM-DEAL-2026-00042',
    owner: 'ana@example.invalid',
    title: 'Confirmar entrega',
    date: '2026-09-16',
    time: '09:15',
    type: 'Call',
  }

  const STATE = {
    deal: 'CRM-DEAL-2026-00042',
    task: '77',
    at: '2026-09-16 09:15:00',
    title: 'Confirmar entrega',
    type: 'Call',
  }

  const ACTIVITY = {
    next_activity_task: '77',
    next_activity_at: '2026-09-16 09:15:00',
    next_activity_title: 'Confirmar entrega',
    next_activity_type: 'Call',
  }

  beforeEach(() => {
    api.calls = []
    api.behavior = async () => ({ ...STATE })
  })

  describe('saving a follow-up from the list', () => {
    it('a new step goes to the deal owner, in one call, and the row takes what came back', async () => {
      const activity = await saveFollowUp({ ...DRAFT, task: '' })
      expect(api.calls).toEqual([
        [
          'crm.api.next_step.schedule',
          {
            deal: 'CRM-DEAL-2026-00042',
            title: 'Confirmar entrega',
            at: '2026-09-16 09:15:00',
            activity_type: 'Call',
            owner: 'ana@example.invalid',
          },
        ],
      ])
      expect(activity).toEqual(ACTIVITY)
    })

    it('reschedules the step the deal already points at and keeps its assignee', async () => {
      await saveFollowUp({ ...DRAFT, task: '77', date: '2026-09-20', time: '' })
      expect(api.calls[0][1]).toEqual({
        deal: 'CRM-DEAL-2026-00042',
        title: 'Confirmar entrega',
        at: '2026-09-20 00:00:00',
        activity_type: 'Call',
        task: '77',
      })
    })

    it('never writes a next_activity field on the deal', async () => {
      await saveFollowUp({ ...DRAFT, task: '77' })
      expect(JSON.stringify(api.calls)).not.toContain('next_activity')
    })

    it('lets a refused write reach the caller', async () => {
      api.behavior = async () => {
        throw { messages: ['No tienes permiso'] }
      }
      await expect(
        saveFollowUp({ ...DRAFT, task: '77' }),
      ).rejects.toMatchObject({
        messages: ['No tienes permiso'],
      })
    })

    it('completing with no next step clears the row', async () => {
      api.behavior = async () => ({ deal: DRAFT.deal, task: '' })
      expect(await completeFollowUp({ deal: DRAFT.deal, task: '77' })).toEqual({
        next_activity_task: '',
        next_activity_at: '',
        next_activity_title: '',
        next_activity_type: '',
      })
      expect(api.calls[0]).toEqual([
        'crm.api.next_step.complete',
        { deal: DRAFT.deal, task: '77' },
      ])
    })

    it('reads an empty next activity as empty strings, not undefined', async () => {
      api.behavior = async () => ({})
      expect(await readNextActivity('CRM-DEAL-2026-00042')).toEqual({
        next_activity_task: '',
        next_activity_at: '',
        next_activity_title: '',
        next_activity_type: '',
      })
    })
  })
})
