/* eslint-disable vue/one-component-per-file -- Test-local UI boundary doubles. */
// WhatsApp realtime event handling in Activities + Workspace:
// - Status-only events (sent/delivered/read) patch the bubble in place with 0 reads.
// - Insert events fetch only that single message (get_whatsapp_message), preserve
//   sibling bubble identities, reconcile optimistic sends, skip reloadUnassigned for
//   assigned deals, and coalesce queue merge reloads to one read per 2 s burst.
// - catchUpInbox heals the open Activities thread via THREAD_RELOAD without calling
//   get_communications.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, reactive, ref } from 'vue'
import { THREAD_RELOAD } from '@/utils/atencion'

const hState = vi.hoisted(() => ({
  requests: [],
  resources: {},
  calls: [],
  callHandler: null,
  handlers: {},
  addon: null,
  whatsapp: null,
  manual: null,
  playPing: null,
  bubbleRenders: 0,
}))

vi.mock('@/utils/crmCapabilities', async () => {
  const { ref } = await import('vue')
  hState.addon = ref(true)
  return {
    addonAvailable: hState.addon,
    loadCapabilities: () => Promise.resolve(),
    hasApp: () => true,
    ADDON_APP: 'doco_marketing',
  }
})
vi.mock('@/composables/whatsapp', async () => {
  const { ref } = await import('vue')
  hState.whatsapp = ref(true)
  hState.manual = ref(false)
  return {
    whatsappEnabled: hState.whatsapp,
    whatsappManual: hState.manual,
    whatsappModeKnown: { value: true },
  }
})
vi.mock('@/composables/notificationSound', () => ({
  playPing: (...a) => hState.playPing?.(...a),
}))
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})
vi.mock('@/composables/swipeBack', () => ({ swipeBackHandlers: {} }))
vi.mock('@/utils/idleWarm', () => ({
  warmChunks: () => () => {},
  whenIdle: () => () => {},
}))
vi.mock('@/utils', () => ({
  startCase: (s) => s,
  formatDateTime: (s) => String(s || ''),
  formatTimestampFull: (s) => String(s || ''),
  formatClock: (s) => String(s || '').slice(11, 16),
  formatDayAndClock: (s) => String(s || ''),
  sanitizeHTML: (s) => String(s || ''),
}))
vi.mock('@/stores/users', () => ({
  usersStore: () => ({
    getUser: () => ({ name: 'me@x.com', full_name: 'Yo' }),
  }),
}))
vi.mock('@/stores/global', () => ({
  globalStore: () => ({
    $socket: {
      on: (name, fn) => {
        if (!hState.handlers[name]) hState.handlers[name] = []
        hState.handlers[name].push(fn)
      },
      off: (name, fn) => {
        if (!hState.handlers[name]) return
        hState.handlers[name] = fn
          ? hState.handlers[name].filter((x) => x !== fn)
          : []
      },
      emit: () => {},
    },
  }),
}))
vi.mock('@/composables/useTimelinePreferences', () => ({
  useTimelinePreferences: () => ({ isNewestFirst: false }),
}))
vi.mock('@/data/document', () => ({
  useDocument: () => ({
    document: {
      doc: { name: 'DEAL-1', mobile_no: '5215551112222' },
      reload: () => {},
    },
  }),
}))
vi.mock('vue-router', () => ({
  useRoute: () => ({ name: 'Inbox', query: {}, params: {}, hash: '' }),
  useRouter: () => ({
    currentRoute: { value: { name: 'Inbox' } },
    push: vi.fn(),
  }),
}))
vi.mock('@framework/ui', () => ({
  useTelemetry: () => ({ capture: () => {} }),
}))
vi.mock('@/composables/muelleShell', async () => {
  const { ref } = await import('vue')
  return { shellBoot: ref(null), currentScope: () => 'scope-1' }
})
vi.mock('@/composables/useConversationArchivos', () => ({
  useConversationArchivos: () => ({
    saved: {},
    isBusy: () => false,
    refreshSaved: () => {},
    save: () => {},
    linkTo: () => {},
  }),
  whatsappSaveArgs: () => ({}),
  collectFileUrls: () => [],
  isWhatsappAttachment: () => false,
}))
vi.mock('@/composables/useArchivos', () => ({
  archivosHref: () => '/archivos',
}))
vi.mock('frappe-ui', async () => {
  const { reactive } = await import('vue')
  return {
    Button: { inheritAttrs: false, template: '<button><slot /></button>' },
    Tooltip: { inheritAttrs: false, template: '<span><slot /></span>' },
    Dropdown: { inheritAttrs: false, template: '<span><slot /></span>' },
    toast: { error: vi.fn(), success: vi.fn() },
    call: (url, params) => {
      hState.calls.push({ url, params })
      if (hState.callHandler)
        return Promise.resolve(hState.callHandler(url, params))
      return Promise.resolve(null)
    },
    createResource: (options) => {
      const record = (params) => {
        hState.requests.push({
          url: options.url,
          params: params ?? options.params,
        })
        return Promise.resolve(resource.data)
      }
      const resource = reactive({
        data:
          options.url === 'crm.api.activities.get_activities'
            ? options.transform([[], [], [], [], []])
            : null,
        loading: false,
        error: null,
        fetch: vi.fn((p) => record(p)),
        reload: vi.fn((p) => record(p)),
        submit: vi.fn((p) => record(p)),
        setData: (v) => {
          resource.data = v
        },
      })
      if (options.auto) record(options.params)
      hState.resources[options.url] = { resource, options }
      return resource
    },
  }
})

// Stub heavy non-tested child panels for Activities / Workspace (top-level vi.mock for hoisting)
vi.mock('@/components/Activities/ActivityHeader.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/Activities/EventArea.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/Activities/WhatsAppBox.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/Activities/WhatsAppManualBox.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/Activities/MessengerArea.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/Activities/MessengerBox.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/Activities/AllModals.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/Activities/TimelineTimestamp.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/Activities/WhatsappTemplateReview.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/Modals/WhatsappTemplateSelectorModal.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/CommunicationArea.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/FadedScrollableDiv.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div><slot /></div>' },
}))
vi.mock('@/components/FilesUploader/FilesUploader.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/ListViews/EmptyState.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/doco/ConversationReviewStrip.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/doco/inbox/CatalogPicker.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/doco/inbox/ConversationControlStrip.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/doco/inbox/ConversationAutoAckStrip.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/doco/inbox/LegacyConversationQueue.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/doco/inbox/DealWorkspace.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/doco/inbox/PaneFold.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/doco/inbox/LedgerModal.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/doco/inbox/PostCallSheet.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/doco/inbox/UnassignedWorkspace.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/doco/inbox/CommentWorkspace.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/doco/inbox/DealContextPanel.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))
vi.mock('@/components/WhatsApp/AskNumber.vue', () => ({
  __esModule: true,
  default: { inheritAttrs: false, template: '<div />' },
}))

vi.mock('@/components/Activities/WhatsAppArea.vue', () => ({
  default: defineComponent({
    name: 'WhatsAppAreaStub',
    props: { messages: { type: Array, default: () => [] } },
    setup(props) {
      return () =>
        h(
          'div',
          { 'data-wa-area': '1' },
          props.messages.map((m) =>
            h(
              'div',
              {
                key: m.name,
                'data-bubble': m.name,
                'data-status': m.status || '',
                'data-opt': m._optimistic ? '1' : '0',
                'data-failed': m._failed ? '1' : '0',
              },
              m.message || '',
            ),
          ),
        )
    },
  }),
}))

import Activities from '@/components/Activities/Activities.vue'
import ConversationLegacyWorkspace from '@/components/Inbox/ConversationLegacyWorkspace.vue'
import * as inbox from '@/composables/inbox'
import {
  conversationKey,
  discardSend,
  pendingSends,
  queueSends,
  sendMessage,
  threadSeen,
} from '@/composables/threadSends'

function emitSocket(event, payload) {
  for (const fn of hState.handlers[event] || []) fn(payload)
}

async function flush() {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

describe('inbox-tiempo-real: Activities + Workspace realtime fan-out & optimistic send', () => {
  let root
  let apps = []

  beforeEach(() => {
    vi.useFakeTimers()
    hState.requests = []
    hState.resources = {}
    hState.calls = []
    hState.callHandler = null
    hState.handlers = {}
    hState.addon.value = true
    hState.whatsapp.value = true
    hState.manual.value = false
    hState.playPing = vi.fn()
    root = document.createElement('div')
    document.body.append(root)
    inbox.resetInbox()
    inbox.queueRows.value = []
    inbox.lastSendAt.value = 0
  })

  afterEach(() => {
    for (const app of apps) app.unmount()
    apps = []
    root?.remove()
    vi.useRealTimers()
  })

  function mountApp(component, props = {}) {
    const el = document.createElement('div')
    root.append(el)
    const app = createApp(
      defineComponent({ render: () => h(component, props) }),
    )
    app.config.globalProperties.__ = (s) => s
    app.mount(el)
    apps.push(app)
    return el
  }

  it('status-only events (sent → delivered → read) patch in place with 0 reads across Activities and Workspace', async () => {
    const el = mountApp(Activities, {
      doctype: 'CRM Deal',
      docname: 'DEAL-1',
      tabs: [{ name: 'WhatsApp' }],
    })
    mountApp(ConversationLegacyWorkspace)
    await flush()

    const waRes =
      hState.resources['crm.api.whatsapp.get_whatsapp_messages'].resource
    const firstRow = {
      name: 'WA-1',
      type: 'Incoming',
      message: 'Hola',
      status: '',
      creation: '2026-12-25 10:00:00',
    }
    const outRow = {
      name: 'WA-2',
      type: 'Outgoing',
      message: 'Listo',
      status: 'Success',
      creation: '2026-12-25 10:01:00',
    }
    waRes.data = [firstRow, outRow]
    const keptFirst = waRes.data[0]
    await flush()

    // Clear initial mount requests
    hState.requests.length = 0
    hState.calls.length = 0

    for (const status of ['sent', 'delivered', 'read']) {
      emitSocket('whatsapp_message', {
        name: 'WA-2',
        type: 'Outgoing',
        status,
        inserted: false,
        reference_doctype: 'CRM Deal',
        reference_name: 'DEAL-1',
        phone: '5215551112222',
      })
      await flush()
      expect(el.querySelector('[data-bubble="WA-2"]').dataset.status).toBe(
        status,
      )
    }

    // Advance past the 2 s debounce window to verify no deferred reload was scheduled either.
    await vi.advanceTimersByTimeAsync(3000)
    await flush()

    expect(hState.requests).toEqual([])
    expect(hState.calls).toEqual([])
    expect(waRes.data[0]).toBe(keptFirst) // untouched sibling keeps object identity
    expect(hState.playPing).not.toHaveBeenCalled()
  })

  it('one outgoing message lifecycle (optimistic send + insert + sent + delivered + read) costs only 2 targeted reads and 0 dead reads', async () => {
    inbox.queueRows.value = [
      {
        name: 'DEAL-1',
        ref_doctype: 'CRM Deal',
        unread_dot: false,
        unread: false,
        last_message_ts: '2026-12-25 10:00:00',
      },
    ]
    inbox.activeDeal.value = 'DEAL-1'
    inbox.activeDealDoctype.value = 'CRM Deal'

    const el = mountApp(Activities, {
      doctype: 'CRM Deal',
      docname: 'DEAL-1',
      tabs: [{ name: 'WhatsApp' }],
    })
    mountApp(ConversationLegacyWorkspace)
    await flush()

    const waRes =
      hState.resources['crm.api.whatsapp.get_whatsapp_messages'].resource
    const existing = {
      name: 'WA-10',
      type: 'Incoming',
      message: '¿Precio?',
      status: '',
      creation: '2026-12-25 10:00:00',
    }
    waRes.data = [existing]
    const keptExisting = waRes.data[0]
    await flush()

    // No dead get_communications call ever happened on mount or selectDeal
    expect(
      hState.requests.filter(
        (r) =>
          r.url === 'doco_marketing.api.inbox.get_communications' &&
          !r.params?.channel,
      ),
    ).toEqual([])

    hState.requests.length = 0
    hState.calls.length = 0

    // 1. Optimistic send appears immediately before server answers
    const key = conversationKey('CRM Deal', 'DEAL-1')
    let resolveSend
    hState.callHandler = (url, params) => {
      if (url === 'crm.api.whatsapp.create_whatsapp_message') {
        return new Promise((r) => {
          resolveSend = r
        })
      }
      if (
        url === 'crm.api.whatsapp.get_whatsapp_message' &&
        params.name === 'WA-11'
      ) {
        return {
          name: 'WA-11',
          type: 'Outgoing',
          message: 'En $650',
          status: 'Success',
          creation: '2026-12-25 10:01:00',
        }
      }
      return null
    }
    queueSends(
      key,
      [{ message: 'En $650', content_type: 'text', to: '5215551112222' }],
      async () => [await sendMessage({ message: 'En $650' })],
    )
    await flush()

    expect(el.querySelectorAll('[data-bubble]')).toHaveLength(2)
    expect(el.querySelector('[data-opt="1"]').textContent).toBe('En $650')

    // 2. Echo arrives even BEFORE create_whatsapp_message resolves (echo-before-resolve race!)
    emitSocket('whatsapp_message', {
      name: 'WA-11',
      type: 'Outgoing',
      status: 'Success',
      inserted: true,
      reference_doctype: 'CRM Deal',
      reference_name: 'DEAL-1',
      phone: '5215551112222',
    })
    await flush()

    // Deduplicated: still exactly 2 bubbles (existing + real WA-11, optimistic hidden)
    expect(el.querySelectorAll('[data-bubble]')).toHaveLength(2)
    expect(el.querySelector('[data-bubble="WA-11"]')).not.toBeNull()
    expect(el.querySelector('[data-opt="1"]')).toBeNull()
    expect(waRes.data[0]).toBe(keptExisting)

    // 3. HTTP create resolves -> optimistic bubble fully cleaned from pendingSends
    resolveSend('WA-11')
    await flush()
    expect(pendingSends(key)).toHaveLength(0)

    // 4. Three status ticks (sent, delivered, read) -> 0 additional reads
    for (const status of ['sent', 'delivered', 'read']) {
      emitSocket('whatsapp_message', {
        name: 'WA-11',
        type: 'Outgoing',
        status,
        inserted: false,
        reference_doctype: 'CRM Deal',
        reference_name: 'DEAL-1',
        phone: '5215551112222',
      })
      await flush()
    }
    expect(el.querySelector('[data-bubble="WA-11"]').dataset.status).toBe(
      'read',
    )

    // 5. Debounced queue reload fires once after 2 s window
    await vi.advanceTimersByTimeAsync(inbox.QUEUE_RELOAD_DEBOUNCE_MS + 100)
    await flush()

    const readCalls = [
      ...hState.calls
        .filter((c) => c.url !== 'crm.api.whatsapp.create_whatsapp_message')
        .map((c) => c.url),
      ...hState.requests.map((r) => r.url),
    ]
    expect(readCalls).toEqual([
      'crm.api.whatsapp.get_whatsapp_message',
      'doco_marketing.api.inbox.get_conversation_queue',
    ])
    // Zero full-thread reloads, zero unassigned reloads, zero catalogSuggest on outgoing
    expect(readCalls).not.toContain('crm.api.whatsapp.get_whatsapp_messages')
    expect(readCalls).not.toContain(
      'doco_marketing.api.inbox.get_unassigned_conversations',
    )
    expect(readCalls).not.toContain('doco_marketing.api.catalog.suggest')
  })

  it('failure rollback keeps bubble with reason and discardSend removes it without full reload', async () => {
    const key = conversationKey('CRM Deal', 'DEAL-FAIL')
    const el = mountApp(Activities, {
      doctype: 'CRM Deal',
      docname: 'DEAL-FAIL',
      tabs: [{ name: 'WhatsApp' }],
    })
    await flush()
    hState.requests.length = 0
    hState.calls.length = 0

    hState.callHandler = () =>
      Promise.reject({ status: 417, messages: ['Fuera de ventana de 24 h'] })
    const [bubble] = queueSends(
      key,
      [{ message: 'Hola de nuevo', content_type: 'text', to: '5215551112222' }],
      async () => [await sendMessage({ message: 'Hola de nuevo' })],
    )
    await flush()

    expect(bubble._failed).toBe(true)
    expect(el.querySelector('[data-failed="1"]')).not.toBeNull()
    discardSend(bubble)
    await flush()
    expect(el.querySelector('[data-failed="1"]')).toBeNull()
    expect(hState.requests).toEqual([])
  })

  it('single-message echo does not prematurely drop a second concurrent in-flight send', async () => {
    const key = conversationKey('CRM Deal', 'DEAL-CONC')
    const el = mountApp(Activities, {
      doctype: 'CRM Deal',
      docname: 'DEAL-CONC',
      tabs: [{ name: 'WhatsApp' }],
    })
    await flush()

    const waRes =
      hState.resources['crm.api.whatsapp.get_whatsapp_messages'].resource
    waRes.data = []

    hState.callHandler = (url, params) => {
      if (
        url === 'crm.api.whatsapp.get_whatsapp_message' &&
        params.name === 'WA-A'
      ) {
        return {
          name: 'WA-A',
          type: 'Outgoing',
          message: 'Primero',
          status: 'Success',
          creation: '2026-12-25 10:01:00',
        }
      }
      return null
    }
    // Both sends answered with server IDs, but only WA-A's echo arrived so far
    queueSends(
      key,
      [{ message: 'Primero', content_type: 'text', to: '5215551112222' }],
      async () => [{ ok: true, serverId: 'WA-A' }],
    )
    queueSends(
      key,
      [{ message: 'Segundo', content_type: 'text', to: '5215551112222' }],
      async () => [{ ok: true, serverId: 'WA-B' }],
    )
    await flush()

    emitSocket('whatsapp_message', {
      name: 'WA-A',
      type: 'Outgoing',
      status: 'Success',
      inserted: true,
      reference_doctype: 'CRM Deal',
      reference_name: 'DEAL-CONC',
      phone: '5215551112222',
    })
    await flush()

    // WA-A reconciled, while WA-B's optimistic bubble stays visible!
    expect(pendingSends(key)).toHaveLength(1)
    expect(pendingSends(key)[0].message).toBe('Segundo')
    expect(el.querySelectorAll('[data-bubble]')).toHaveLength(2)
  })

  it('reloads unassigned only for orphan inserts and self-heals missed inserts via single-row fetch or catchUpInbox', async () => {
    const el = mountApp(Activities, {
      doctype: 'CRM Deal',
      docname: 'DEAL-1',
      tabs: [{ name: 'WhatsApp' }],
    })
    mountApp(ConversationLegacyWorkspace)
    await flush()

    const waRes =
      hState.resources['crm.api.whatsapp.get_whatsapp_messages'].resource
    waRes.data = []
    hState.requests.length = 0
    hState.calls.length = 0

    // Orphan insert (no reference_name) triggers reloadUnassigned, NOT queue reload
    emitSocket('whatsapp_message', {
      name: 'WA-ORPHAN-1',
      type: 'Incoming',
      status: 'received',
      inserted: true,
      reference_doctype: null,
      reference_name: null,
      phone: '5215559998888',
    })
    await vi.advanceTimersByTimeAsync(inbox.QUEUE_RELOAD_DEBOUNCE_MS + 100)
    await flush()

    expect(hState.requests.map((r) => r.url)).toContain(
      'doco_marketing.api.inbox.get_unassigned_conversations',
    )
    expect(hState.requests.map((r) => r.url)).not.toContain(
      'doco_marketing.api.inbox.get_conversation_queue',
    )

    // Self-heal: status update for a row whose insert was missed fetches just that row
    hState.requests.length = 0
    hState.calls.length = 0
    hState.callHandler = (url, params) =>
      url === 'crm.api.whatsapp.get_whatsapp_message' &&
      params.name === 'WA-MISSED'
        ? {
            name: 'WA-MISSED',
            type: 'Outgoing',
            message: 'Recuperado',
            status: 'delivered',
            creation: '2026-12-25 10:05:00',
          }
        : null
    emitSocket('whatsapp_message', {
      name: 'WA-MISSED',
      type: 'Outgoing',
      status: 'delivered',
      inserted: false,
      reference_doctype: 'CRM Deal',
      reference_name: 'DEAL-1',
      phone: '5215551112222',
    })
    await flush()
    expect(el.querySelector('[data-bubble="WA-MISSED"]')).not.toBeNull()
    expect(hState.calls.map((c) => c.url)).toEqual([
      'crm.api.whatsapp.get_whatsapp_message',
    ])

    // catchUpInbox dispatches THREAD_RELOAD for the open deal (no dead get_communications)
    const reloaded = vi.fn()
    window.addEventListener(THREAD_RELOAD, reloaded)
    inbox.activeDeal.value = 'DEAL-1'
    inbox.activeDealDoctype.value = 'CRM Deal'
    hState.requests.length = 0
    inbox.catchUpInbox()
    await flush()
    window.removeEventListener(THREAD_RELOAD, reloaded)
    expect(reloaded).toHaveBeenCalledTimes(1)
    expect(
      hState.requests.filter(
        (r) =>
          r.url === 'doco_marketing.api.inbox.get_communications' &&
          !r.params?.channel,
      ),
    ).toEqual([])
  })
})
