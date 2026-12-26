import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

// A deal's data pane and header answer at the tap (composables/inbox.js stage queue,
// components/doco/inbox/DealContextPanel.vue, DealHeader.vue, LostStagePrompt.vue):
// the stage, the assignees, the etiquetas and a lead's next task show the change at
// once, the writes run in order on the deal's queue, a refusal puts the change back
// with the server's reason, and a stage is sent only as the last one picked.

// frappe-ui: resources answer what the test set for their url (`answers`), `call`
// routes through a swappable behavior, the menus render their options as buttons.
const state = vi.hoisted(() => ({
  made: [],
  calls: [],
  answers: {},
  lists: {},
  behavior: async () => ({}),
  toasts: 0,
}))
vi.mock('frappe-ui', async () => {
  const { reactive, h: hh } = await import('vue')
  const toast = {
    success: vi.fn(() => `toast-${++state.toasts}`),
    error: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(() => `toast-${++state.toasts}`),
    dismiss: vi.fn(),
  }
  const answer = (url, params) => {
    const a = state.answers[url]
    return typeof a === 'function' ? a(params) : a
  }
  return {
    createResource: (opts = {}) => {
      const r = reactive({
        url: opts.url,
        data: opts.initialData ?? null,
        loading: false,
        params: opts.params || null,
        submit: vi.fn((params) => {
          r.params = params
          const out = answer(opts.url, params)
          if (out !== undefined) r.data = out
          return Promise.resolve(r.data)
        }),
        reload: vi.fn(() => r.submit(r.params)),
        fetch: vi.fn(() => r.submit(r.params)),
        setData: (data) => {
          r.data = data
        },
      })
      state.made.push(r)
      return r
    },
    createListResource: (opts = {}) => {
      const r = reactive({
        doctype: opts.doctype,
        data: null,
        filters: {},
        reload: vi.fn(() => {
          r.data = state.lists[opts.doctype] || []
          return Promise.resolve(r.data)
        }),
      })
      return r
    },
    call: (...a) => {
      state.calls.push(a)
      return state.behavior(...a)
    },
    toast,
    Dropdown: {
      props: ['options'],
      setup(props, { slots }) {
        const flat = () =>
          (props.options || []).flatMap((o) => (o?.options ? o.options : [o]))
        return () =>
          hh('div', [
            slots.default?.(),
            ...flat()
              .filter(Boolean)
              .map((o) =>
                hh(
                  'button',
                  { 'data-option': o.label, onClick: () => o.onClick?.() },
                  o.label,
                ),
              ),
          ])
      },
    },
    Avatar: {
      props: ['label'],
      setup: (props) => () => hh('span', { 'data-avatar': props.label }),
    },
    Button: {
      props: ['label'],
      emits: ['click'],
      setup:
        (props, { emit }) =>
        () =>
          hh('button', { onClick: () => emit('click') }, props.label),
    },
    Dialog: { render: () => null },
    FormControl: { render: () => null },
    ErrorMessage: { render: () => null },
  }
})
const blank = vi.hoisted(() => () => ({
  __esModule: true,
  default: { render: () => null },
}))
vi.mock('@/components/Pipeline/PipelineSelector.vue', blank)
vi.mock('@/components/SidePanelLayout.vue', blank)
vi.mock('@/components/doco/inbox/DealContactsSection.vue', blank)
vi.mock('@/components/doco/inbox/ContactCardEditable.vue', blank)
vi.mock('@/components/ventas/ClientePanel.vue', blank)
vi.mock('@/components/ventas/DealCommercialDocs.vue', blank)
vi.mock('@/components/doco/inbox/DuplicateBanner.vue', blank)
vi.mock('@/components/doco/inbox/CoachingPanel.vue', blank)
vi.mock('@/components/doco/inbox/ConversationMedia.vue', blank)
vi.mock('@/components/doco/inbox/RecordProofs.vue', blank)
vi.mock('@/components/doco/inbox/InboxLostSales.vue', blank)
vi.mock('@/components/doco/inbox/CadencePicker.vue', blank)
vi.mock('@/components/doco/inbox/ResolveSheet.vue', blank)
vi.mock('@/components/doco/channel/ChannelComposer.vue', blank)
vi.mock('@/components/doco/ScoreExplainPopover.vue', blank)
vi.mock('@/components/archivos', () => ({
  ArchivosRegistroPanel: { render: () => null },
}))
// the header's stage stepper: a button per stage
vi.mock('@/components/doco/StageStepper.vue', async () => {
  const { h: hh } = await import('vue')
  return {
    default: {
      props: ['statuses', 'current'],
      emits: ['change'],
      setup:
        (props, { emit }) =>
        () =>
          hh(
            'div',
            (props.statuses || []).map((s) =>
              hh(
                'button',
                {
                  'data-stage': s.name,
                  'aria-current': s.name === props.current ? 'step' : undefined,
                  onClick: () => emit('change', s.name),
                },
                s.name,
              ),
            ),
          ),
    },
  }
})
vi.mock('@/composables/muelleShell', async () => {
  const { ref } = await import('vue')
  return {
    shellBoot: ref({}),
    currentScope: () => 'site:ana',
    refused: () => false,
  }
})
vi.mock('@/vendor/muelle-shell/contracts', () => ({
  moduleEnabled: () => false,
}))
vi.mock('@/stores/global', () => ({
  globalStore: () => ({ makeCall: vi.fn() }),
}))
const STAGES = vi.hoisted(() => [
  { name: 'Negociación', type: 'Open' },
  { name: 'Cotizado', type: 'Open' },
  { name: 'Listo para Entregar', type: 'Open' },
  { name: 'Ganado', type: 'Won' },
  { name: 'Perdido', type: 'Lost' },
])
vi.mock('@/stores/statuses', () => ({
  statusesStore: () => ({
    dealStatuses: { data: STAGES },
    getDealStatus: (name) => STAGES.find((s) => s.name === name),
    getLeadStatus: () => null,
    visibleDealStatuses: STAGES,
    visibleLeadStatuses: STAGES,
  }),
}))
// as Pinia hands a setup store's computed: the value, never a ref
const TEAM = vi.hoisted(() => [
  { name: 'ana@x.com', full_name: 'Ana Ruiz' },
  { name: 'beto@x.com', full_name: 'Beto Gil' },
  // no full name: the users store falls back to the login
  { name: 'carla.mendez@x.com', full_name: 'carla.mendez@x.com' },
])
vi.mock('@/stores/users', () => ({
  usersStore: () => ({
    crmUsers: TEAM,
    isManager: () => false,
    getUser: (user) => TEAM.find((u) => u.name === user) || { full_name: user },
  }),
}))
vi.mock('@/utils/statusGuard', () => ({
  // the guard's confirm answered «Cambiar y avisar»
  guardStatusChange: vi.fn(async (_, onConfirm) => {
    await onConfirm()
    return 'changed'
  }),
  setStatusSilent: vi.fn(),
  isGuardedStatus: () => false,
}))
vi.mock('@/composables/useNextStep', () => ({
  requestNextStep: vi.fn(),
  openNextStep: vi.fn(),
}))
vi.mock('@/composables/recordActions', () => ({ useRecordActions: () => {} }))
vi.mock('@/composables/doctypeModal', () => ({
  useDoctypeModal: () => ({ showModal: vi.fn() }),
}))
vi.mock('@/composables/salesDocs', async () => {
  const { ref } = await import('vue')
  return {
    ensureSalesSummary: vi.fn(),
    salesOutstanding: ref(0),
    salesRollup: ref(null),
  }
})
vi.mock('@/composables/dealRepairs', () => ({
  dealRepairs: () => ({ data: [] }),
  loadDealRepairs: vi.fn(),
}))
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})

const DEAL = 'CRM-DEAL-9'
const failure = (status, message) =>
  Object.assign(new Error('failed'), { status, messages: [message] })
const sent = (method) => state.calls.filter(([m]) => m === method)

let inbox, frappe
async function fresh() {
  vi.resetModules()
  localStorage.clear()
  state.made.length = 0
  state.calls.length = 0
  state.answers = {}
  state.lists = {}
  state.behavior = async () => ({})
  inbox = await import('@/composables/inbox')
  frappe = await import('frappe-ui')
  for (const fn of Object.values(frappe.toast)) fn.mockClear?.()
}
const queueRes = () =>
  state.made.find(
    (r) => r.url === 'doco_marketing.api.inbox.get_conversation_queue',
  )

describe('tratoDatosAlToque', () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    await fresh()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  describe('a deal’s stage on its queue', () => {
    beforeEach(() => {
      inbox.activeDealDoctype.value = 'CRM Deal'
      inbox.activeDeal.value = DEAL
    })

    it('shows the stage at the tap, sends it once after the hold, and reads no list off the Bandeja', async () => {
      state.behavior = async (method, args) =>
        method === 'frappe.client.set_value'
          ? { name: DEAL, status: args.value, modified: '2026-12-20 01:00:00' }
          : {}
      inbox.setStage('Cotizado', { from: 'Negociación' })
      expect(inbox.shownStage('CRM Deal', DEAL, 'Negociación')).toBe('Cotizado')
      expect(sent('frappe.client.set_value')).toHaveLength(0)
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
      expect(sent('frappe.client.set_value').map(([, a]) => a)).toEqual([
        {
          doctype: 'CRM Deal',
          name: DEAL,
          fieldname: 'status',
          value: 'Cotizado',
        },
      ])
      // the header and the pane take the answer's fields, no read of the deal
      expect(inbox.dealSaved.value).toMatchObject({
        doctype: 'CRM Deal',
        name: DEAL,
        doc: { status: 'Cotizado', modified: '2026-12-20 01:00:00' },
      })
      expect(inbox.stageShown.size).toBe(0)
      await vi.advanceTimersByTimeAsync(2000)
      expect(queueRes().submit).not.toHaveBeenCalled()
      expect(sent('frappe.client.get_value')).toHaveLength(0)
    })

    it('on the Bandeja the list is read once after the stage is saved', async () => {
      const { setAppRouter } = await import('@/utils/appRouter')
      setAppRouter({ currentRoute: { value: { name: 'Inbox' } } })
      inbox.setStage('Cotizado', { from: 'Negociación' })
      await vi.advanceTimersByTimeAsync(
        inbox.STAGE_HOLD_MS + inbox.QUEUE_RELOAD_DEBOUNCE_MS + 100,
      )
      expect(queueRes().submit).toHaveBeenCalledTimes(1)
      setAppRouter(null)
    })

    it('A→B→A sends nothing: the stage the deal had shows again', async () => {
      inbox.setStage('Cotizado', { from: 'Negociación' })
      inbox.setStage('Negociación', { from: 'Cotizado' })
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS * 3)
      expect(sent('frappe.client.set_value')).toHaveLength(0)
      expect(sent('doco_marketing.api.inbox.set_status')).toHaveLength(0)
      expect(inbox.shownStage('CRM Deal', DEAL, 'Negociación')).toBe(
        'Negociación',
      )
      expect(inbox.stageShown.size).toBe(0)
    })

    it('A→B→C sends only C', async () => {
      inbox.setStage('Cotizado', { from: 'Negociación' })
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS / 2)
      inbox.setStage('Ganado', { from: 'Cotizado' })
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
      expect(sent('frappe.client.set_value').map(([, a]) => a.value)).toEqual([
        'Ganado',
      ])
    })

    it('a stage picked while another is saving goes after it, in order, and the newer one stays on screen', async () => {
      const held = []
      state.behavior = (method, args) =>
        new Promise((resolve) =>
          held.push(() => resolve({ status: args.value })),
        )
      inbox.setStage('Cotizado', { from: 'Negociación' })
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
      inbox.setStage('Ganado', { from: 'Cotizado' })
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
      expect(held).toHaveLength(1)
      held[0]()
      await vi.advanceTimersByTimeAsync(0)
      expect(inbox.shownStage('CRM Deal', DEAL, 'Negociación')).toBe('Ganado')
      expect(held).toHaveLength(2)
      held[1]()
      await vi.advanceTimersByTimeAsync(0)
      expect(sent('frappe.client.set_value').map(([, a]) => a.value)).toEqual([
        'Cotizado',
        'Ganado',
      ])
    })

    it('a stage picked while the last one waits behind an etiqueta is sent once, after its own hold, and then asks for the next step', async () => {
      const { requestNextStep } = await import('@/composables/useNextStep')
      requestNextStep.mockClear()
      let tagged
      state.behavior = (method, args) =>
        method === 'doco_marketing.api.inbox.tag_conversation'
          ? new Promise((resolve) => (tagged = resolve))
          : Promise.resolve({ status: args.value })
      inbox.setStage('Cotizado', { from: 'Negociación' })
      inbox.tagConversation('CRM Deal', DEAL, 'garantía')
      // Cotizado's hold ends while the etiqueta is saving: its send waits in the queue
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
      inbox.setStage('Ganado', { from: 'Cotizado' })
      tagged({})
      await vi.advanceTimersByTimeAsync(0)
      expect(sent('frappe.client.set_value')).toHaveLength(0)
      expect(inbox.shownStage('CRM Deal', DEAL, 'Negociación')).toBe('Ganado')
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
      expect(sent('frappe.client.set_value').map(([, a]) => a.value)).toEqual([
        'Ganado',
      ])
      expect(inbox.stageShown.size).toBe(0)
      expect(requestNextStep).toHaveBeenCalledTimes(1)
      expect(requestNextStep).toHaveBeenCalledWith({
        deal: DEAL,
        reason: 'stage',
      })
    })

    it('a saved stage leaves the list row as it is: the open header reads nothing more', async () => {
      inbox.queueRows.value = [
        {
          name: DEAL,
          deal: DEAL,
          ref_doctype: 'CRM Deal',
          status: 'Negociación',
        },
      ]
      state.behavior = async (method, args) => ({ status: args.value })
      inbox.setStage('Cotizado', { from: 'Negociación' })
      const picked = inbox.queueRows.value[0]
      expect(picked.status).toBe('Cotizado')
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
      expect(sent('frappe.client.set_value')).toHaveLength(1)
      expect(inbox.queueRows.value[0]).toBe(picked)
    })

    it('a refused stage puts the list row back', async () => {
      inbox.queueRows.value = [
        {
          name: DEAL,
          deal: DEAL,
          ref_doctype: 'CRM Deal',
          status: 'Negociación',
        },
      ]
      state.behavior = async () => {
        throw failure(403, 'No tienes permiso para cambiar la etapa.')
      }
      inbox.setStage('Cotizado', { from: 'Negociación' })
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
      expect(inbox.queueRows.value[0].status).toBe('Negociación')
    })

    it('a refused stage comes back with the server’s reason and is never sent again', async () => {
      state.behavior = async () => {
        throw failure(403, 'No tienes permiso para cambiar la etapa.')
      }
      inbox.setStage('Cotizado', { from: 'Negociación' })
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
      expect(frappe.toast.error).toHaveBeenCalledWith(
        'No tienes permiso para cambiar la etapa.',
        expect.objectContaining({ action: undefined }),
      )
      expect(inbox.shownStage('CRM Deal', DEAL, 'Negociación')).toBe(
        'Negociación',
      )
      await vi.advanceTimersByTimeAsync(60000)
      expect(sent('frappe.client.set_value')).toHaveLength(1)
    })

    it('a lost answer reads the deal before saying anything: the stage went in', async () => {
      state.behavior = async (method) => {
        if (method === 'frappe.client.set_value') throw failure(502, '')
        return { status: 'Cotizado', modified: '2026-12-20 01:00:00' }
      }
      inbox.setStage('Cotizado', { from: 'Negociación' })
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
      expect(sent('frappe.client.get_value')).toHaveLength(1)
      expect(frappe.toast.error).not.toHaveBeenCalled()
      expect(inbox.dealSaved.value.doc.status).toBe('Cotizado')
      expect(sent('frappe.client.set_value')).toHaveLength(1)
    })

    it('a lost answer that did not go in: the stage comes back, «Reintentar» is the worker’s, nothing goes again by itself', async () => {
      state.behavior = async (method) => {
        if (method === 'frappe.client.set_value')
          throw Object.assign(new TypeError('Failed to fetch'), { status: 0 })
        return { status: 'Negociación' }
      }
      inbox.setStage('Cotizado', { from: 'Negociación' })
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
      expect(inbox.shownStage('CRM Deal', DEAL, 'Negociación')).toBe(
        'Negociación',
      )
      const [, opts] = frappe.toast.error.mock.calls[0]
      expect(opts.action.label).toBe('Retry')
      await vi.advanceTimersByTimeAsync(60000)
      expect(sent('frappe.client.set_value')).toHaveLength(1)
    })

    it('a stage waiting out its hold leaves when the page is hidden, as a keepalive write', async () => {
      const fetch = vi.fn(async () => ({
        ok: true,
        json: async () => ({ message: { status: 'Cotizado' } }),
      }))
      vi.stubGlobal('fetch', fetch)
      inbox.setStage('Cotizado', { from: 'Negociación' })
      window.dispatchEvent(new Event('pagehide'))
      await vi.advanceTimersByTimeAsync(0)
      expect(fetch).toHaveBeenCalledTimes(1)
      const [url, init] = fetch.mock.calls[0]
      expect(url).toBe('/api/method/frappe.client.set_value')
      expect(init.keepalive).toBe(true)
      vi.unstubAllGlobals()
    })

    it('«Cambiar SIN avisar» waits out the hold too, and leaves silent with the page', async () => {
      const { setStatusSilent } = await import('@/utils/statusGuard')
      setStatusSilent.mockResolvedValue({ status: 'Completado' })
      inbox.setStageSilent('Completado', { from: 'Negociación' })
      expect(inbox.shownStage('CRM Deal', DEAL, 'Negociación')).toBe(
        'Completado',
      )
      expect(setStatusSilent).not.toHaveBeenCalled()
      window.dispatchEvent(new Event('pagehide'))
      await vi.advanceTimersByTimeAsync(0)
      expect(setStatusSilent).toHaveBeenCalledWith(
        'CRM Deal',
        DEAL,
        'Completado',
        { keepalive: true },
      )
      expect(sent('frappe.client.set_value')).toHaveLength(0)
    })

    it('the reason prompt closes at the tap; a refusal opens it again with what was typed and why', async () => {
      state.behavior = async () => {
        throw failure(417, 'Elige un motivo válido.')
      }
      inbox.requestStage('Perdido', 'Lost', { from: 'Negociación' })
      expect(inbox.lostStagePrompt.value).toMatchObject({ status: 'Perdido' })
      inbox.commitLostStage('Precio', 'muy caro')
      expect(inbox.lostStagePrompt.value).toBeNull()
      expect(inbox.shownStage('CRM Deal', DEAL, 'Negociación')).toBe('Perdido')
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
      expect(inbox.lostStagePrompt.value).toMatchObject({
        status: 'Perdido',
        reason: 'Precio',
        notes: 'muy caro',
        error: 'Elige un motivo válido.',
      })
      expect(inbox.shownStage('CRM Deal', DEAL, 'Negociación')).toBe(
        'Negociación',
      )
    })
  })

  describe('etiquetas, shared by the header and the pane', () => {
    it('the list row shows the tag at the tap; a refusal takes it off with why', async () => {
      inbox.queueRows.value = [
        { name: DEAL, deal: DEAL, ref_doctype: 'CRM Deal', tags: ['vip'] },
      ]
      let fail
      state.behavior = () => new Promise((_, reject) => (fail = reject))
      const saved = inbox.tagConversation('CRM Deal', DEAL, 'garantía')
      expect(inbox.queueRows.value[0].tags).toEqual(['vip', 'garantía'])
      await vi.advanceTimersByTimeAsync(0)
      fail(failure(403, 'Sin permiso para etiquetar.'))
      expect(await saved).toBe(false)
      expect(inbox.queueRows.value[0].tags).toEqual(['vip'])
      expect(frappe.toast.error).toHaveBeenCalledWith(
        'Sin permiso para etiquetar.',
      )
      expect(sent('doco_marketing.api.inbox.tag_conversation')).toHaveLength(1)
    })
  })

  describe('Datos del trato (DealContextPanel) on Deal 360', () => {
    const cleanup = []
    afterEach(() => cleanup.splice(0).forEach((fn) => fn()))

    async function mountPane(deal = {}) {
      state.answers['frappe.client.get_value'] = {
        name: DEAL,
        status: 'Negociación',
        modified: '2026-12-19 10:00:00',
        _assign: '["ana@x.com"]',
        _user_tags: 'vip',
        ...deal,
      }
      inbox.activeDealDoctype.value = 'CRM Deal'
      inbox.activeDeal.value = DEAL
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [
          {
            path: '/ventas/deal/:dealId',
            name: 'Deal 360',
            component: { render: () => null },
          },
        ],
      })
      router.push(`/ventas/deal/${DEAL}`)
      await router.isReady()
      const { default: DealContextPanel } = await import(
        '@/components/doco/inbox/DealContextPanel.vue'
      )
      const el = document.createElement('div')
      document.body.appendChild(el)
      const app = createApp({ render: () => h(DealContextPanel) })
      app.use(router)
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      cleanup.push(() => {
        app.unmount()
        el.remove()
      })
      await vi.advanceTimersByTimeAsync(0)
      await nextTick()
      const dealRes = state.made.find((r) => r.data?.name === DEAL)
      const option = (label) =>
        [...el.querySelectorAll('[data-option]')].find(
          (b) => b.dataset.option === label,
        )
      const avatars = () =>
        [...el.querySelectorAll('[data-avatar]')].map((a) => a.dataset.avatar)
      const estado = () =>
        [...el.querySelectorAll('span')]
          .find((s) => s.textContent.trim() === 'Estado')
          .parentElement.querySelector('button')
          .textContent.replace('⌄', '')
          .trim()
      return { el, dealRes, option, avatars, estado }
    }

    it('Estado shows the new stage at the tap and keeps the answer, with no read of the deal after it', async () => {
      state.behavior = async (method, args) =>
        method === 'frappe.client.set_value'
          ? { name: DEAL, status: args.value, modified: '2026-12-20 01:00:00' }
          : {}
      const ui = await mountPane()
      const reads = ui.dealRes.submit.mock.calls.length
      ui.option('Cotizado').click()
      await nextTick()
      expect(ui.estado()).toBe('Cotizado')
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
      expect(ui.estado()).toBe('Cotizado')
      expect(ui.dealRes.data.status).toBe('Cotizado')
      // the next pipeline change carries the deal's new «modified»
      expect(ui.dealRes.data.modified).toBe('2026-12-20 01:00:00')
      expect(ui.dealRes.submit.mock.calls.length).toBe(reads)
      expect(queueRes().submit).not.toHaveBeenCalled()
    })

    it('a refused Estado puts the old stage back with the reason', async () => {
      state.behavior = async () => {
        throw failure(403, 'No tienes permiso para cambiar la etapa.')
      }
      const ui = await mountPane()
      ui.option('Cotizado').click()
      await nextTick()
      expect(ui.estado()).toBe('Cotizado')
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
      expect(ui.estado()).toBe('Negociación')
      expect(frappe.toast.error).toHaveBeenCalledWith(
        'No tienes permiso para cambiar la etapa.',
        expect.anything(),
      )
    })

    it('the team is listed to assign, the avatar shows at the tap and the answer says who is on it', async () => {
      let answer
      state.behavior = () => new Promise((resolve) => (answer = resolve))
      const ui = await mountPane()
      // who is on it already is not offered again
      expect(ui.option('Ana Ruiz')).toBeFalsy()
      expect(ui.option('Beto Gil')).toBeTruthy()
      // a teammate without a full name reads as a name, not a login
      expect(ui.option('Carla Mendez')).toBeTruthy()
      expect(ui.option('carla.mendez@x.com')).toBeFalsy()
      ui.option('Beto Gil').click()
      await nextTick()
      expect(ui.avatars()).toEqual(['Ana Ruiz', 'Beto Gil'])
      expect(ui.option('Beto Gil')).toBeFalsy()
      await vi.advanceTimersByTimeAsync(0)
      answer([{ owner: 'ana@x.com' }, { owner: 'beto@x.com' }])
      await vi.advanceTimersByTimeAsync(0)
      expect(ui.avatars()).toEqual(['Ana Ruiz', 'Beto Gil'])
      expect(sent('frappe.desk.form.assign_to.add')[0][1]).toEqual({
        doctype: 'CRM Deal',
        name: DEAL,
        assign_to: ['beto@x.com'],
      })
      expect(sent('frappe.client.get_value')).toHaveLength(0)
    })

    it('a refused assignment takes the avatar off and says why (no unhandled rejection)', async () => {
      state.behavior = async () => {
        throw failure(403, 'No tienes permiso para asignar este trato.')
      }
      const ui = await mountPane()
      ui.option('Beto Gil').click()
      await nextTick()
      expect(ui.avatars()).toEqual(['Ana Ruiz', 'Beto Gil'])
      await vi.advanceTimersByTimeAsync(0)
      expect(ui.avatars()).toEqual(['Ana Ruiz'])
      expect(frappe.toast.error).toHaveBeenCalledWith(
        'No tienes permiso para asignar este trato.',
      )
    })

    it('«×» on an assignee takes the avatar off at the tap; a refusal brings it back', async () => {
      let fail
      state.behavior = () => new Promise((_, reject) => (fail = reject))
      const ui = await mountPane()
      ui.el.querySelector('[aria-label^="Quitar asignado"]').click()
      await nextTick()
      expect(ui.avatars()).toEqual([])
      await vi.advanceTimersByTimeAsync(0)
      fail(failure(403, 'Sin permiso.'))
      await vi.advanceTimersByTimeAsync(0)
      expect(ui.avatars()).toEqual(['Ana Ruiz'])
      expect(frappe.toast.error).toHaveBeenCalledWith('Sin permiso.')
    })

    it('an etiqueta chip shows at the tap and leaves again when refused', async () => {
      let fail
      state.behavior = () => new Promise((_, reject) => (fail = reject))
      const ui = await mountPane()
      ui.el.querySelector('[aria-label="Añadir etiqueta"]').click()
      await nextTick()
      const field = ui.el.querySelector('input')
      field.value = 'garantía'
      field.dispatchEvent(new Event('input'))
      field.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }))
      await nextTick()
      expect(ui.el.textContent).toContain('garantía')
      await vi.advanceTimersByTimeAsync(0)
      fail(failure(403, 'Sin permiso para etiquetar.'))
      await vi.advanceTimersByTimeAsync(0)
      await nextTick()
      expect(ui.el.textContent).not.toContain('garantía')
      expect(sent('doco_marketing.api.inbox.tag_conversation')).toHaveLength(1)
    })

    it('«Listo para entregar» opens the template review at the tap, names the stage as the chip does, and the stage write follows', async () => {
      // the stored stage is drawn through its catalog entry, here a tenant's wording
      const identity = globalThis.__
      window.translated_doctypes = ['CRM Deal Status']
      globalThis.__ = (msg, args) =>
        identity(
          msg === 'Listo para Entregar' ? 'Listo para recoger' : msg,
          args,
        )
      cleanup.push(() => {
        globalThis.__ = identity
        delete window.translated_doctypes
      })
      let answer
      state.behavior = () => new Promise((resolve) => (answer = resolve))
      const ui = await mountPane()
      const listo = [...ui.el.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Listo para entregar'),
      )
      listo.click()
      await vi.advanceTimersByTimeAsync(0)
      expect(ui.estado()).toBe('Listo para recoger')
      expect(frappe.toast.success).toHaveBeenCalledWith(
        'Estado actualizado: Listo para recoger. Revisa y envía la plantilla.',
      )
      expect(inbox.activeTab.value).toBe('conversation')
      expect(inbox.convoTemplateOpen.value).toBe(true)
      expect(sent('frappe.client.set_value')).toHaveLength(0)
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
      expect(sent('frappe.client.set_value')[0][1].value).toBe(
        'Listo para Entregar',
      )
      answer({ status: 'Listo para Entregar' })
    })

    it('renders score as one row without «Bajo» or «Reglas de score →», drops «Acciones» and «→», and uses tonal hero pills on mobile', async () => {
      const { isMobile } = await import('@/composables/breakpoint')
      isMobile.value = true
      try {
        const ui = await mountPane({
          lead_name: 'Sofía Castro',
          mobile_no: '5216691234567',
          lead_score: 0,
          score_grade: 'D',
        })
        expect(ui.el.textContent).not.toContain('Acciones')
        expect(ui.el.textContent).not.toContain('→')
        const openRow = ui.el.querySelector(
          '[data-testid="context-open-record"]',
        )
        expect(openRow?.textContent.trim()).toBe('Abrir en Bandeja')
        const heroButtons = [
          ...ui.el.querySelectorAll('[data-testid="context-hero"] button'),
        ]
        expect(heroButtons).toHaveLength(3)
        expect(
          heroButtons.every(
            (b) =>
              b.className.includes('rounded-full') &&
              b.className.includes('bg-surface-gray-2') &&
              !b.className.includes('border-outline-gray-2'),
          ),
        ).toBe(true)
        const scoreRow = ui.el.querySelector('[data-testid="context-score"]')
        expect(
          scoreRow?.querySelector('[data-ui-list-row-title]')?.textContent,
        ).toBe('Puntuación')
        expect(scoreRow?.querySelector('.text-ink-red-7')?.textContent).toBe(
          'D',
        )
        expect(scoreRow?.textContent).toContain('·')
        expect(scoreRow?.textContent).toContain('0')
        expect(ui.el.textContent).not.toContain('Bajo')
        expect(ui.el.textContent).not.toContain('Reglas de score')
      } finally {
        isMobile.value = false
      }
    })
  })

  describe('a lead’s next task in the header (DealHeader)', () => {
    const cleanup = []
    afterEach(() => cleanup.splice(0).forEach((fn) => fn()))

    async function mountHeader({ doctype = 'CRM Lead' } = {}) {
      state.answers['frappe.client.get_value'] = {
        status: 'Negociación',
        lead_name: 'Prueba',
        deal_name: 'Prueba',
        pipeline: null,
      }
      state.answers['crm.pipeline.api.get_pipelines'] = []
      state.lists['CRM Task'] = [
        { name: 'T-1', title: 'Llamar', status: 'Todo', due_date: null },
        { name: 'T-2', title: 'Mandar foto', status: 'Todo', due_date: null },
      ]
      inbox.activeDealDoctype.value = doctype
      inbox.activeDeal.value = DEAL
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [
          {
            path: '/ventas/deal/:dealId',
            name: 'Deal 360',
            component: { render: () => null },
          },
        ],
      })
      router.push(`/ventas/deal/${DEAL}`)
      await router.isReady()
      const { default: DealHeader } = await import(
        '@/components/doco/inbox/DealHeader.vue'
      )
      const el = document.createElement('div')
      document.body.appendChild(el)
      const app = createApp({ render: () => h(DealHeader) })
      app.use(router)
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      cleanup.push(() => {
        app.unmount()
        el.remove()
      })
      await vi.advanceTimersByTimeAsync(0)
      await nextTick()
      const button = (text) =>
        [...el.querySelectorAll('button')].find(
          (b) => b.textContent.trim() === text,
        )
      return { el, button }
    }

    it('«Marcar hecho» shows the next task at the tap with «Deshacer»; a refusal brings the task back', async () => {
      let fail
      state.behavior = () => new Promise((_, reject) => (fail = reject))
      const ui = await mountHeader()
      expect(ui.el.textContent).toContain('Llamar')
      ui.button('Marcar hecho').click()
      await nextTick()
      expect(ui.el.textContent).not.toContain('Llamar')
      expect(ui.el.textContent).toContain('Mandar foto')
      const [words, opts] = frappe.toast.success.mock.calls.at(-1)
      expect(words).toBe('Task done')
      expect(opts.action.label).toBe('Undo')
      await vi.advanceTimersByTimeAsync(0)
      fail(failure(403, 'No puedes cerrar esta tarea.'))
      await vi.advanceTimersByTimeAsync(0)
      expect(ui.el.textContent).toContain('Llamar')
      // the refusal replaces «Tarea hecha» without its «Deshacer»
      expect(frappe.toast.error).toHaveBeenCalledWith(
        'No puedes cerrar esta tarea.',
        expect.objectContaining({
          id: expect.anything(),
          action: undefined,
          duration: undefined,
        }),
      )
    })

    it('«Deshacer» puts the task back at the tap and its status goes back', async () => {
      const ui = await mountHeader()
      ui.button('Marcar hecho').click()
      await vi.advanceTimersByTimeAsync(0)
      const [, opts] = frappe.toast.success.mock.calls.at(-1)
      opts.action.onClick()
      await nextTick()
      expect(ui.el.textContent).toContain('Llamar')
      await vi.advanceTimersByTimeAsync(0)
      expect(
        sent('frappe.client.set_value').map(([, a]) => [a.name, a.value]),
      ).toEqual([
        ['T-1', 'Done'],
        ['T-1', 'Todo'],
      ])
    })

    it('a refused «Deshacer» leaves the task done and its toast offers no «Deshacer»', async () => {
      const ui = await mountHeader()
      ui.button('Marcar hecho').click()
      await vi.advanceTimersByTimeAsync(0)
      const [, opts] = frappe.toast.success.mock.calls.at(-1)
      state.behavior = async () => {
        throw failure(403, 'No puedes abrir esta tarea.')
      }
      opts.action.onClick()
      await nextTick()
      expect(ui.el.textContent).toContain('Llamar')
      await vi.advanceTimersByTimeAsync(0)
      await nextTick()
      expect(ui.el.textContent).not.toContain('Llamar')
      expect(frappe.toast.error).toHaveBeenCalledWith(
        'No puedes abrir esta tarea.',
        expect.objectContaining({
          id: expect.anything(),
          action: undefined,
          duration: undefined,
        }),
      )
    })

    it('«Deshacer» after the tasks were read again brings the task back with one read', async () => {
      const ui = await mountHeader()
      ui.button('Marcar hecho').click()
      await vi.advanceTimersByTimeAsync(0)
      const [, opts] = frappe.toast.success.mock.calls.at(-1)
      // the worker went to another lead and back: the read no longer has the task
      const all = state.lists['CRM Task']
      state.lists['CRM Task'] = all.slice(1)
      inbox.activeDeal.value = 'CRM-LEAD-2'
      await nextTick()
      inbox.activeDeal.value = DEAL
      await vi.advanceTimersByTimeAsync(0)
      expect(ui.el.textContent).not.toContain('Llamar')
      state.lists['CRM Task'] = all
      opts.action.onClick()
      await vi.advanceTimersByTimeAsync(0)
      await nextTick()
      expect(ui.el.textContent).toContain('Llamar')
      expect(
        sent('frappe.client.set_value').map(([, a]) => [a.name, a.value]),
      ).toEqual([
        ['T-1', 'Done'],
        ['T-1', 'Todo'],
      ])
    })

    it('off the Bandeja the deal’s stepper shows the new stage at the tap and keeps the answer', async () => {
      state.behavior = async (method, args) =>
        method === 'frappe.client.set_value' ? { status: args.value } : {}
      const ui = await mountHeader({ doctype: 'CRM Deal' })
      const current = () =>
        ui.el.querySelector('[aria-current="step"]')?.dataset.stage
      expect(current()).toBe('Negociación')
      ui.el.querySelector('[data-stage="Cotizado"]').click()
      await nextTick()
      expect(current()).toBe('Cotizado')
      await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS + 1000)
      expect(current()).toBe('Cotizado')
      expect(inbox.stageShown.size).toBe(0)
      expect(queueRes().submit).not.toHaveBeenCalled()
    })

    it('drops the score chip from the conversation header and gives Resumir its own icon', async () => {
      state.answers['frappe.client.get_value'] = {
        status: 'Negociación',
        lead_name: 'Prueba',
        lead_score: 12,
        score_grade: 'D',
      }
      const ui = await mountHeader({ doctype: 'CRM Lead' })
      expect(ui.el.textContent).not.toContain('D · 12')

      inbox.features.data = { enable_ai: true }
      const { default: ThreadSummary } = await import(
        '@/components/doco/inbox/ThreadSummary.vue'
      )
      const root = document.createElement('div')
      document.body.appendChild(root)
      const app = createApp({ render: () => h(ThreadSummary) })
      app.config.globalProperties.__ = globalThis.__
      app.mount(root)
      await nextTick()
      expect(
        root.querySelector('[data-testid="summary-toggle"] .lucide-list'),
      ).not.toBeNull()
      expect(root.querySelector('.lucide-sparkles')).toBeNull()
      app.unmount()
      root.remove()
    })
  })
})
