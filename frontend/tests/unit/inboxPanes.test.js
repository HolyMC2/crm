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

const env = vi.hoisted(() => ({ width: null }))

vi.mock('@vueuse/core', async () => {
  const actual = await vi.importActual('@vueuse/core')
  return { ...actual, useElementSize: () => ({ width: env.width }) }
})

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      inboxPanes: () => ({
        useRoute: () => ({ query: {}, name: 'Inbox' }),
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
          initInbox: noop,
          reloadQueue: () => Promise.resolve(),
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
        resolvePreview: (...a) => inbox2.resolvePreview(...a),
        resolveConversation: (...a) => inbox2.resolveConversation(...a),
      }),
    },
    importOriginal,
  ),
)

const push = vi.fn()

let ids = 0

vi.mock('@/composables/useCompras', () => ({ requestId: () => `req-${++ids}` }))

const inbox2 = { resolvePreview: vi.fn(), resolveConversation: vi.fn() }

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
// opening it folds the queue instead (Marco 2026-11-12: the thread was 238 px
// wide at 1280 with the rail open).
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
    inbox2.resolvePreview.mockReset()
    inbox2.resolveConversation.mockReset()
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
          onShowMessage: () => events.push(['show-message']),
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
    it('sends back the newest message it judged with «Resolver y siguiente»', async () => {
      inbox2.resolvePreview.mockResolvedValue({
        ask: true,
        notice: { code: 'ask', message: 'We will ask', actions: [] },
        seen: '2026-10-13 10:50:00.123456',
      })
      inbox2.resolveConversation.mockResolvedValue({
        ok: true,
        cleared: true,
        asked: true,
      })
      const events = []
      const { el, open } = await mount(events)
      testid(el, 'resolve-confirm').click()
      await flush()
      expect(inbox2.resolveConversation).toHaveBeenCalledWith(
        'CRM Deal',
        'D-1',
        {
          ask: true,
          requestId: expect.any(String),
          seen: '2026-10-13 10:50:00.123456',
        },
      )
      expect(events).toEqual([
        ['resolved', { ok: true, cleared: true, asked: true }],
      ])
      expect(open.value).toBe(false)
    })

    it('opened from the URL (back from Contactos), it checks again at once', async () => {
      inbox2.resolvePreview.mockResolvedValue({
        ask: true,
        notice: { code: 'ask', message: 'We will ask', actions: [] },
        seen: '2026-10-13 10:50:00',
      })
      const { el } = await mount([], { startOpen: true })
      expect(inbox2.resolvePreview).toHaveBeenCalledWith('CRM Deal', 'D-1')
      expect(testid(el, 'resolve-notice').textContent).toContain('We will ask')
    })

    it('stays open on a refusal, never moves on, and leads to the new message', async () => {
      inbox2.resolvePreview.mockResolvedValue({
        ask: true,
        notice: { code: 'ask', message: 'We will ask', actions: [] },
        seen: '2026-10-13 10:50:00',
      })
      inbox2.resolveConversation.mockResolvedValue({
        ok: false,
        cleared: false,
        asked: false,
        notice: {
          code: 'new_message',
          message: 'The customer wrote again while you were resolving.',
          actions: [
            {
              label: 'See the new message',
              kind: 'call',
              target: 'show_message',
            },
          ],
        },
        seen: '2026-10-13 10:55:00',
      })
      const events = []
      const { el, open } = await mount(events)
      testid(el, 'resolve-confirm').click()
      await flush()
      // Nothing resolved: no «Siguiente», the sheet says why and offers the message.
      expect(events).toEqual([])
      expect(open.value).toBe(true)
      expect(testid(el, 'resolve-notice').textContent).toContain(
        'wrote again while you were resolving',
      )
      expect(testid(el, 'resolve-confirm')).toBeNull()
      testid(el, 'resolve-action-show_message').click()
      await flush()
      expect(events).toEqual([['show-message']])
      expect(open.value).toBe(false)
    })
  })
})
