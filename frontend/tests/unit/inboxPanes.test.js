import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import { inboxPanes, ROOM_W } from '@/utils/inboxPanes'
import * as inbox from '@/composables/inbox'
import ConversationLegacyWorkspace from '@/components/Inbox/ConversationLegacyWorkspace.vue'
import ResolveSheet from '@/components/doco/inbox/ResolveSheet.vue'
import { useStubs } from './helpers/mockSwitch.js'

const env = vi.hoisted(() => ({
  width: null,
  query: {},
  initInbox: vi.fn(),
  resetInbox: vi.fn(),
}))

vi.mock('@vueuse/core', async () => {
  const actual = await vi.importActual('@vueuse/core')
  return { ...actual, useElementSize: () => ({ width: env.width }) }
})

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      inboxPanes: () => ({
        useRoute: () => ({ query: env.query, name: 'Inbox' }),
      }),
      resolveSheet: () => ({ useRouter: () => ({ push }) }),
    },
    importOriginal,
  ),
)

vi.mock('@/stores/global', () => ({ globalStore: () => ({ $socket: null }) }))

vi.mock('@/utils/idleWarm', () => ({ warmChunks: () => () => {} }))

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})

const { stub } = vi.hoisted(() => ({
  // h is read at render time, after the imports ran. __esModule lets
  // defineAsyncComponent take the default export of a mocked module.
  stub: (attr, text) => ({
    __esModule: true,
    default: { render: () => h('div', { [attr]: '' }, text) },
  }),
}))

vi.mock('@/components/doco/inbox/LegacyConversationQueue.vue', () =>
  stub('data-queue', 'Bandeja'),
)

vi.mock('@/components/doco/inbox/DealWorkspace.vue', () =>
  stub('data-thread', 'Conversación'),
)

vi.mock('@/components/doco/inbox/DealContextPanel.vue', () =>
  stub('data-context', 'Datos'),
)

vi.mock('@/components/doco/inbox/LedgerModal.vue', () => stub('data-ledger'))

vi.mock('@/components/doco/inbox/PostCallSheet.vue', () => stub('data-call'))

vi.mock('@/composables/inbox', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      inboxPanes: async () => {
        const { ref, computed } = await import('vue')
        const { inboxPanes, ROOM_W } = await import('@/utils/inboxPanes')
        const queueCollapsed = ref(false),
          paneRoom = ref(true),
          panelChoice = ref(null)
        const noop = () => {}
        return {
          ROOM_W,
          activeDeal: ref('CRM-DEAL-1'),
          activeDealDoctype: ref('CRM Deal'),
          activeUnassigned: ref(null),
          activeCommentPost: ref(null),
          activeUnassignedChannel: ref('whatsapp'),
          queue: { data: [] },
          queueRows: ref([]),
          queueCollapsed,
          paneRoom,
          panelChoice,
          panes: computed(() =>
            inboxPanes({
              room: paneRoom.value,
              queueFolded: queueCollapsed.value,
              panelChoice: panelChoice.value,
            }),
          ),
          showQueue() {
            queueCollapsed.value = false
            if (!paneRoom.value) panelChoice.value = false
          },
          mobileView: ref('list'),
          lastSendAt: ref(0),
          initInbox: env.initInbox,
          resetInbox: env.resetInbox,
          reloadQueue: () => Promise.resolve(),
          scheduleQueueReload: noop,
          patchQueueFromWa: noop,
          patchUnassignedStatus: noop,
          reloadUnassigned: noop,
          reloadUnassignedThread: noop,
          selectDeal: noop,
          markRead: noop,
          onThreadUpdate: noop,
          onPresenceEvent: noop,
          onCommentUpdate: noop,
          onMessengerInbound: noop,
          catchUpInbox: noop,
        }
      },
      resolveSheet: () => ({
        forgetResolvePreview: (...a) => inbox2.forgetResolvePreview(...a),
        keptPreview: (...a) => inbox2.keptPreview(...a),
        readResolvePreview: (...a) => inbox2.readResolvePreview(...a),
        resolveConversation: (...a) => inbox2.resolveConversation(...a),
        resolveRequested: (...a) => inbox2.resolveRequested(...a),
      }),
    },
    importOriginal,
  ),
)

const push = vi.fn()

const inbox2 = {
  forgetResolvePreview: vi.fn(),
  keptPreview: vi.fn(),
  readResolvePreview: vi.fn(),
  resolveConversation: vi.fn(),
  resolveRequested: vi.fn(),
}

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: vi.fn(),
    FeatherIcon: { render: () => h('span') },
    Button: {
      props: ['label', 'variant', 'loading', 'disabled'],
      emits: ['click'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h(
            'button',
            {
              'data-testid': attrs['data-testid'],
              disabled: props.disabled,
              onClick: () => emit('click'),
            },
            props.label,
          ),
    },
    Dialog: {
      props: ['modelValue', 'title'],
      setup:
        (props, { slots }) =>
        () =>
          props.modelValue
            ? h('div', { role: 'dialog' }, [
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
  }
})

// The desktop inbox keeps the WhatsApp thread readable: where queue, thread and
// «Datos del trato» don't fit side by side, the data pane folds to a strip and
// opening it folds the queue instead.
describe('inboxPanes', () => {
  beforeAll(() => useStubs('inboxPanes'))

  const cleanups = []

  afterEach(() => {
    cleanups.splice(0).forEach((cleanup) => cleanup())
    inbox.queueCollapsed.value = false
    inbox.panelChoice.value = null
  })

  const flush = async () => {
    for (let i = 0; i < 5; i++) await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }

  async function mountAt(width) {
    env.width = ref(width)
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(ConversationLegacyWorkspace) })
    app.config.globalProperties.__ = (s) => s
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return el
  }

  const shown = (el) => ({
    queue: !!el.querySelector('[data-queue]'),
    thread: !!el.querySelector('[data-thread]'),
    context: !!el.querySelector('[data-context]'),
  })

  describe('what it opens on', () => {
    afterEach(() => (env.query = {}))

    it('goes back to the chat left open, but not for whoever comes to see what waits', async () => {
      env.initInbox.mockClear()
      await mountAt(1280)
      expect(env.initInbox).toHaveBeenLastCalledWith({ skipRestore: false })
      expect(env.resetInbox).not.toHaveBeenCalled()
      env.query = { sin_ver: '1' }
      await mountAt(1280)
      expect(env.initInbox).toHaveBeenLastCalledWith({ skipRestore: true })
      expect(env.resetInbox).toHaveBeenCalledTimes(1)
    })
  })

  describe('inboxPanes', () => {
    it('shows every pane where they fit, and honours a folded queue', () => {
      expect(
        inboxPanes({ room: true, queueFolded: false, panelChoice: null }),
      ).toEqual({ queue: true, panel: true, fold: false })
      expect(
        inboxPanes({ room: true, queueFolded: true, panelChoice: false }),
      ).toEqual({ queue: false, panel: true, fold: false })
    })

    it('folds the data pane without room, and its opening folds the queue', () => {
      expect(
        inboxPanes({ room: false, queueFolded: false, panelChoice: null }),
      ).toEqual({ queue: true, panel: false, fold: true })
      expect(
        inboxPanes({ room: false, queueFolded: false, panelChoice: true }),
      ).toEqual({ queue: false, panel: true, fold: true })
      expect(
        inboxPanes({ room: false, queueFolded: false, panelChoice: false }),
      ).toEqual({ queue: true, panel: false, fold: true })
    })
  })

  describe('desktop inbox panes', () => {
    it('keeps queue, conversation and data side by side on a wide screen', async () => {
      const el = await mountAt(ROOM_W + 40)
      expect(shown(el)).toEqual({ queue: true, thread: true, context: true })
      expect(el.querySelector('[data-testid="context-fold"]')).toBeNull()
    })

    it('gives the conversation the data pane’s room on a narrower screen', async () => {
      // 1280 px with the rail and Ventas' sections open: 844 px for the panes.
      const el = await mountAt(844)
      expect(shown(el)).toEqual({ queue: true, thread: true, context: false })
      const fold = el.querySelector('[data-testid="context-fold"]')
      expect(fold.getAttribute('aria-label')).toBe('Datos del trato')
      expect(fold.getAttribute('aria-expanded')).toBe('false')

      fold.click()
      await flush()
      expect(shown(el)).toEqual({ queue: false, thread: true, context: true })
      expect(fold.getAttribute('aria-label')).toBe('Ocultar datos')

      // «Mostrar bandeja» brings the list back and folds the data again.
      el.querySelector('[aria-label="Mostrar bandeja"]').click()
      await flush()
      expect(shown(el)).toEqual({ queue: true, thread: true, context: false })
    })

    it('shows every pane before the row is measured', async () => {
      const el = await mountAt(0)
      expect(shown(el)).toEqual({ queue: true, thread: true, context: true })
    })
  })
})

// «Resolver» sheet (Atención a clientes): what it sends back and what it does when the
// server refuses because the customer wrote while the sheet was open.
describe('resolveSheet', () => {
  beforeAll(() => useStubs('resolveSheet'))

  const flush = async () => {
    for (let i = 0; i < 6; i++) await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }

  const cleanups = []

  afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

  beforeEach(() => {
    push.mockReset()
    for (const fn of Object.values(inbox2)) fn.mockReset()
  })

  async function mount(events, { startOpen = false } = {}) {
    // Closed first, as in the header: opening is what loads the preview.
    const open = ref(startOpen)
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({
      render: () =>
        h(ResolveSheet, {
          modelValue: open.value,
          'onUpdate:modelValue': (value) => (open.value = value),
          doctype: 'CRM Deal',
          name: 'D-1',
          next: 'queue',
          onResolved: (out) => events.push(['resolved', out]),
          onReply: () => events.push(['reply']),
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    open.value = true
    await flush()
    return { el, open }
  }

  const testid = (el, id) => el.querySelector(`[data-testid="${id}"]`)

  describe('Resolver sheet', () => {
    const asks = {
      ask: true,
      notice: { code: 'ask', message: 'We will ask', actions: [] },
      seen: '2026-10-13 10:50:00.123456',
    }

    it('closes at «Resolver y siguiente» and sends back the newest message it judged', async () => {
      inbox2.readResolvePreview.mockResolvedValue(asks)
      // the write is still on its way: the sheet does not wait for it
      inbox2.resolveConversation.mockReturnValue(new Promise(() => {}))
      const events = []
      const { el, open } = await mount(events)
      testid(el, 'resolve-confirm').click()
      await nextTick()
      expect(inbox2.resolveConversation).toHaveBeenCalledWith(
        'CRM Deal',
        'D-1',
        {
          ask: true,
          requestId: expect.any(String),
          seen: '2026-10-13 10:50:00.123456',
          announce: true,
        },
      )
      expect(events).toEqual([
        ['resolved', { asked: true, answer: expect.any(Promise) }],
      ])
      expect(open.value).toBe(false)
    })

    it('draws the preview read with the conversation at the tap, with no «Checking…»', async () => {
      inbox2.keptPreview.mockReturnValue(asks)
      // the quiet re-read has not answered yet
      inbox2.readResolvePreview.mockReturnValue(new Promise(() => {}))
      const el = document.createElement('div')
      document.body.append(el)
      const open = ref(false)
      const app = createApp({
        render: () =>
          h(ResolveSheet, {
            modelValue: open.value,
            'onUpdate:modelValue': (value) => (open.value = value),
            doctype: 'CRM Deal',
            name: 'D-1',
            next: 'queue',
          }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      cleanups.push(() => {
        app.unmount()
        el.remove()
      })
      open.value = true
      await nextTick()
      expect(el.textContent).not.toContain('Checking')
      expect(testid(el, 'resolve-notice').textContent).toContain('We will ask')
      expect(testid(el, 'resolve-confirm').disabled).toBe(false)
    })

    it('back from a guard screen (?resolve=1), it reads again before «Resolver» can be tapped', async () => {
      // the preview from before «Configurar» is still in memory
      inbox2.keptPreview.mockReturnValue({
        ask: false,
        notice: {
          code: 'not_ready',
          message: 'The question is off',
          actions: [],
        },
      })
      inbox2.resolveRequested.mockReturnValue(true)
      let answer
      inbox2.readResolvePreview.mockReturnValue(
        new Promise((resolve) => (answer = resolve)),
      )
      const { el } = await mount([], { startOpen: true })
      expect(inbox2.readResolvePreview).toHaveBeenCalledWith(
        'CRM Deal',
        'D-1',
        {
          fresh: true,
        },
      )
      expect(el.textContent).not.toContain('The question is off')
      expect(el.querySelector('[role="status"]')).not.toBeNull()
      expect(testid(el, 'resolve-confirm').disabled).toBe(true)
      answer(asks)
      await flush()
      expect(testid(el, 'resolve-notice').textContent).toContain('We will ask')
      expect(testid(el, 'resolve-confirm').disabled).toBe(false)
    })

    it('a guard action that leaves forgets the preview first', async () => {
      inbox2.readResolvePreview.mockResolvedValue({
        ask: false,
        notice: {
          code: 'not_ready',
          message: 'The question is off',
          actions: [
            {
              label: 'Configure',
              kind: 'route',
              target: '/encuestas?setup=service',
            },
          ],
        },
      })
      const { el, open } = await mount([])
      testid(el, 'resolve-action-route').click()
      await nextTick()
      expect(inbox2.forgetResolvePreview).toHaveBeenCalledWith(
        'CRM Deal',
        'D-1',
      )
      expect(push).toHaveBeenCalledTimes(1)
      expect(push.mock.calls[0][0]).toMatch(
        /^\/encuestas\?setup=service&return_to=/,
      )
      expect(open.value).toBe(false)
    })

    it('with nothing in memory it says it is checking, and «Resolver» waits for the answer', async () => {
      let answer
      inbox2.readResolvePreview.mockReturnValue(
        new Promise((resolve) => (answer = resolve)),
      )
      const { el } = await mount([])
      expect(el.querySelector('[role="status"]')).not.toBeNull()
      expect(testid(el, 'resolve-confirm').disabled).toBe(true)
      answer(asks)
      await flush()
      expect(el.querySelector('[role="status"]')).toBeNull()
      expect(testid(el, 'resolve-confirm').disabled).toBe(false)
    })
  })
})
