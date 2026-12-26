import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, nextTick, ref } from 'vue'
import { createLiveSync } from '@/vendor/muelle-shell/live-sync'
import {
  PROBE_METHOD,
  changedSince,
  muelleChange,
  scopedDoctypes,
} from '@/composables/liveHub'
import {
  installNetworkRecovery,
  isNetworkFailure,
  retryViews,
} from '@/utils/networkRecovery'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { translationCalls } from './helpers/spanishCopy.js'
import {
  isNavigateMessage,
  listenForPushNavigation,
  toInAppRoute,
} from '@/utils/pushNavigate'
import {
  handleServerMessages,
  parseServerMessages,
} from '@/utils/serverMessages'
import { useStubs } from './helpers/mockSwitch.js'

const fixture = vi.hoisted(() => ({
  socket: null,
  noSignal: null,
  asked: null,
}))

vi.mock('@/stores/global', () => ({
  globalStore: () => ({ $socket: fixture.socket }),
}))

vi.mock('@/utils/signal', async () => {
  const { ref } = await import('vue')
  fixture.noSignal ||= ref(false)
  fixture.asked = vi.fn(async () => !fixture.noSignal.value)
  return { noSignal: fixture.noSignal, serverAnswers: fixture.asked }
})

const call = vi.fn()

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      push: () => ({
        call: (...a) => call(...a),
        toast,
      }),
      serverMessages: () => {
        const rec = (type) => (message, data) =>
          calls.push([type, message, data])
        return {
          toast: {
            success: rec('success'),
            error: rec('error'),
            warning: rec('warning'),
            info: rec('info'),
          },
        }
      },
    },
    importOriginal,
  ),
)

const calls = vi.hoisted(() => [])

// The shell's live sign (composables/liveConnection.js, shell/LiveSign.vue):
// nothing while the lists follow along or after a short drop; past the grace
// a grey cloud with the time they stopped; a tap reconnects at once.
describe('liveConnection', () => {
  beforeAll(() => useStubs('liveConnection'))

  function fakeSocket() {
    const handlers = {}
    return {
      connected: true,
      on: (event, fn) => (handlers[event] ||= []).push(fn),
      off: (event, fn) =>
        (handlers[event] = (handlers[event] || []).filter((f) => f !== fn)),
      fire(event) {
        this.connected = event === 'connect'
        for (const fn of handlers[event] || []) fn()
      },
      disconnect: vi.fn(),
      connect: vi.fn(),
    }
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 10, 26, 12, 41, 30))
    vi.resetModules()
    fixture.socket = fakeSocket()
    fixture.noSignal ||= ref(false)
    fixture.noSignal.value = false
  })

  let app

  afterEach(() => {
    app?.unmount()
    vi.useRealTimers()
  })

  async function shell(props = {}) {
    const { default: LiveSign } = await import(
      '@/components/shell/LiveSign.vue'
    )
    const root = document.createElement('div')
    app = createApp(LiveSign, props)
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    return root
  }

  const sign = (root) => root.querySelector('[data-testid="live-sign"]')

  const label = (root) => sign(root)?.getAttribute('aria-label')

  async function tap(root) {
    sign(root).click()
    await nextTick()
  }

  describe('the live sign', () => {
    it('stays away while connected and through a drop shorter than the grace', async () => {
      const root = await shell()
      expect(sign(root)).toBeNull()
      fixture.socket.fire('disconnect')
      vi.advanceTimersByTime(9_000)
      fixture.socket.fire('connect')
      vi.advanceTimersByTime(5_000)
      await nextTick()
      expect(sign(root)).toBeNull()
    })

    it('shows the time the lists stopped once the drop outlasts the grace', async () => {
      const root = await shell()
      fixture.socket.fire('disconnect')
      vi.advanceTimersByTime(4_000)
      // socket.io's own attempts fail meanwhile; the drop keeps its first time.
      fixture.socket.fire('connect_error')
      vi.advanceTimersByTime(6_000)
      await nextTick()
      expect(label(root)).toBe('Reconnect: lists have not updated since 12:41')
      fixture.socket.fire('connect')
      await nextTick()
      expect(sign(root)).toBeNull()
    })

    it('reads its words in the desktop’s top bar', async () => {
      const root = await shell({ bar: true })
      fixture.socket.fire('disconnect')
      vi.advanceTimersByTime(10_000)
      await nextTick()
      const words = [
        ...sign(root).querySelectorAll('span:not([class*=lucide])'),
      ]
      expect(words.map((span) => span.textContent.trim())).toEqual([
        'Not updating',
      ])
      expect(label(root)).toContain('12:41')
    })

    it('asks the server which of the two was lost, and leaves a lost signal to the amber banner', async () => {
      const root = await shell()
      fixture.noSignal.value = true
      fixture.asked.mockClear()
      fixture.socket.fire('disconnect')
      vi.advanceTimersByTime(10_000)
      await nextTick()
      expect(fixture.asked).toHaveBeenCalledTimes(1)
      expect(sign(root)).toBeNull()
      fixture.noSignal.value = false
      await nextTick()
      expect(sign(root)).not.toBeNull()
    })

    it('reconnects at once on a tap instead of waiting for the next attempt', async () => {
      const root = await shell()
      fixture.socket.fire('disconnect')
      vi.advanceTimersByTime(10_000)
      await nextTick()
      await tap(root)
      expect(fixture.socket.disconnect).toHaveBeenCalledOnce()
      expect(fixture.socket.connect).toHaveBeenCalledOnce()
      expect(label(root)).toBe('Reconnecting…')
      // A second tap while it tries does not start another attempt.
      await tap(root)
      expect(fixture.socket.connect).toHaveBeenCalledOnce()
      // The attempt fails: the cloud and its first time come back.
      fixture.socket.fire('connect_error')
      await nextTick()
      expect(label(root)).toBe('Reconnect: lists have not updated since 12:41')
    })

    it('is never down without the app socket', async () => {
      fixture.socket = null
      const root = await shell()
      vi.advanceTimersByTime(60_000)
      await nextTick()
      expect(sign(root)).toBeNull()
    })
  })
})

// The tab's live hub (composables/liveHub.js): invoices and payments join no
// room where Mercado or Taller announces them per reader, and their
// `muelle_change` envelopes reach the views that show those doctypes.
describe('liveHub', () => {
  beforeAll(() => useStubs('liveHub'))

  describe('live hub', () => {
    it('scopes the doctypes the installed apps announce per reader', () => {
      expect(scopedDoctypes(['frappe', 'crm'])).toEqual([])
      expect(scopedDoctypes(['crm', 'doco'])).toEqual([
        'Sales Invoice',
        'POS Invoice',
        'Payment Entry',
      ])
      expect(scopedDoctypes(['crm', 'mercado'])).toEqual([
        'Sales Invoice',
        'POS Invoice',
        'Payment Entry',
      ])
      expect(scopedDoctypes(['doco', 'mercado', 'taller']).sort()).toEqual([
        'POS Invoice',
        'Payment Entry',
        'Repair Order',
        'Sales Invoice',
        'Trade In',
      ])
      expect(scopedDoctypes(undefined)).toEqual([])
    })

    it('reads a muelle_change envelope as the record it announces', () => {
      expect(
        muelleChange({
          v: 1,
          id: 'e1',
          doctype: 'Sales Invoice',
          name: 'SINV-1',
          op: 'submit',
          modified: '2026-11-06 14:00:00',
        }),
      ).toEqual({
        doctype: 'Sales Invoice',
        name: 'SINV-1',
        op: 'submit',
        modified: '2026-11-06 14:00:00',
        id: 'e1',
      })
      expect(muelleChange({ doctype: 'Sales Invoice', op: 'bulk' }).name).toBe(
        undefined,
      )
      expect(muelleChange(null)).toBe(null)
    })

    it('asks the server how long ago the watched doctypes last changed', async () => {
      call.mockReset()
      call.mockResolvedValueOnce({ ToDo: 120_000 })
      await expect(changedSince(['ToDo'])).resolves.toEqual({ ToDo: 120_000 })
      expect(call).toHaveBeenCalledWith('crm.api.live_sync.changed_since', {
        doctypes: ['ToDo'],
      })
    })

    it('the tab’s hub asks once on the first connect and leaves a current view alone', async () => {
      vi.useFakeTimers()
      vi.resetModules()
      const { liveHub } = await import('@/composables/liveHub')
      const handlers = {}
      const socket = {
        connected: false,
        on: (event, fn) => (handlers[event] ||= []).push(fn),
        off: () => {},
        emit: () => {},
      }
      call.mockReset()
      call.mockResolvedValue({ 'Bank Transaction': 3_600_000 })
      const hub = liveHub(socket)
      try {
        await vi.advanceTimersByTimeAsync(0)
        const refetch = vi.fn()
        hub.watch('Bank Transaction', refetch)
        await vi.advanceTimersByTimeAsync(1_500)
        socket.connected = true
        handlers.connect.forEach((fn) => fn())
        await vi.advanceTimersByTimeAsync(1_000)
        expect(call.mock.calls).toEqual([
          [PROBE_METHOD, { doctypes: ['Bank Transaction'] }],
        ])
        expect(refetch).not.toHaveBeenCalled()
      } finally {
        hub.destroy()
        vi.useRealTimers()
      }
    })

    describe('on a site with Mercado', () => {
      let socket, hub
      beforeEach(async () => {
        vi.useFakeTimers()
        const handlers = {}
        socket = {
          connected: true,
          emitted: [],
          on: (event, fn) => (handlers[event] ||= []).push(fn),
          off: () => {},
          emit(...args) {
            this.emitted.push(args)
          },
          fire: (event, data) =>
            (handlers[event] || []).forEach((f) => f(data)),
        }
        hub = createLiveSync({
          socket,
          channel: false,
          reconcileMs: 0,
          events: { muelle_change: muelleChange },
          scopedDoctypes: scopedDoctypes(['mercado']),
          env: { random: () => 0 },
        })
        await Promise.resolve()
        await Promise.resolve()
      })
      afterEach(() => {
        hub.destroy()
        vi.useRealTimers()
      })

      it('joins no invoice room and hears the per-reader announcement', async () => {
        const refetch = vi.fn()
        hub.watch(['Sales Invoice', 'POS Closing Shift'], refetch)
        expect(socket.emitted).toEqual([
          ['doctype_subscribe', 'POS Closing Shift'],
        ])
        socket.fire('muelle_change', {
          id: 'e2',
          doctype: 'Sales Invoice',
          name: 'SINV-2',
          op: 'submit',
        })
        await vi.advanceTimersByTimeAsync(1000)
        expect(refetch).toHaveBeenCalledTimes(1)
        expect(refetch.mock.calls[0][0].names).toEqual(['SINV-2'])
      })
    })
  })
})

describe('networkRecovery', () => {
  beforeAll(() => useStubs('networkRecovery'))

  describe('network recovery', () => {
    it('recognizes dropped connections, not server answers or aborts', () => {
      expect(isNetworkFailure(new TypeError('Failed to fetch'))).toBe(true)
      expect(
        isNetworkFailure(
          new TypeError('NetworkError when attempting to fetch resource.'),
        ),
      ).toBe(true)
      expect(
        isNetworkFailure(
          new TypeError('Failed to fetch dynamically imported module: /x.js'),
        ),
      ).toBe(true)
      expect(
        isNetworkFailure({ name: 'AbortError', message: 'Failed to fetch' }),
      ).toBe(false)
      expect(
        isNetworkFailure({
          status: 500,
          messages: ['Failed to fetch upstream'],
        }),
      ).toBe(false)
      expect(
        isNetworkFailure(new Error('Cannot read properties of undefined')),
      ).toBe(false)
      expect(isNetworkFailure(null)).toBe(false)
    })

    it('turns an unhandled network rejection into one retry notice', () => {
      const notify = vi.fn()
      expect(installNetworkRecovery({ notify })).toBe(true)
      expect(installNetworkRecovery({ notify })).toBe(false) // once per page
      const fire = (reason) => {
        const event = new Event('unhandledrejection', { cancelable: true })
        event.reason = reason
        window.dispatchEvent(event)
        return event
      }
      const first = fire(new TypeError('Failed to fetch'))
      expect(first.defaultPrevented).toBe(true)
      fire(new TypeError('Failed to fetch')) // same outage: no second notice
      expect(notify).toHaveBeenCalledTimes(1)
      expect(fire(new Error('real bug')).defaultPrevented).toBe(false)
      // «Retry» re-runs reload-on-return views (they listen to focus)
      const onFocus = vi.fn()
      window.addEventListener('focus', onFocus)
      notify.mock.calls[0][0]()
      window.dispatchEvent(new Event('online'))
      expect(onFocus).toHaveBeenCalledTimes(2)
      window.removeEventListener('focus', onFocus)
      expect(typeof retryViews).toBe('function')
    })
  })
})

// Web-push state machine — the prod bug class: SW scope vs page control.
// refreshPushState must resolve via getRegistration(scope), never .ready.
describe('push', () => {
  beforeAll(() => useStubs('push'))

  function mockSW({ reg = null, registerOk = true } = {}) {
    const registration = reg === undefined ? null : reg
    const sw = {
      getRegistration: vi.fn(async () => registration),
      register: vi.fn(async () => {
        if (!registerOk) throw new Error('nope')
        return {
          active: {},
          pushManager: { getSubscription: async () => null },
        }
      }),
    }
    Object.defineProperty(globalThis.navigator, 'serviceWorker', {
      value: sw,
      configurable: true,
    })
    return sw
  }

  function mockNotification(permission = 'default') {
    globalThis.Notification = {
      permission,
      requestPermission: vi.fn(async () => 'granted'),
    }
  }

  function mockPushManager() {
    globalThis.PushManager = function () {}
  }

  async function fresh() {
    vi.resetModules()
    return await import('@/composables/push')
  }

  beforeEach(() => {
    call.mockReset()
    toast.success.mockReset()
    toast.error.mockReset()
  })

  describe('refreshPushState', () => {
    it('unsupported when the browser lacks push APIs', async () => {
      delete globalThis.PushManager
      const push = await fresh()
      await push.refreshPushState()
      expect(push.pushState.value).toBe('unsupported')
    })

    it('unconfigured when the server has no VAPID keys', async () => {
      mockPushManager()
      mockNotification('default')
      mockSW({})
      call.mockResolvedValueOnce({ configured: false })
      const push = await fresh()
      await push.refreshPushState()
      expect(push.pushState.value).toBe('unconfigured')
    })

    it('denied when browser-level permission is blocked', async () => {
      mockPushManager()
      mockNotification('denied')
      mockSW({})
      call.mockResolvedValueOnce({ configured: true, subscribed: false })
      const push = await fresh()
      await push.refreshPushState()
      expect(push.pushState.value).toBe('denied')
    })

    it('resolves the SW by SCOPE (not .ready) and lands on off when unsubscribed', async () => {
      mockPushManager()
      mockNotification('default')
      const sw = mockSW({
        reg: { active: {}, pushManager: { getSubscription: async () => null } },
      })
      call.mockResolvedValueOnce({ configured: true, subscribed: false })
      const push = await fresh()
      await push.refreshPushState()
      expect(push.pushState.value).toBe('off')
      expect(sw.getRegistration).toHaveBeenCalledWith('/assets/crm/frontend/')
    })

    it('self-registers the SW when the scope registration is missing', async () => {
      mockPushManager()
      mockNotification('default')
      const sw = mockSW({ reg: null })
      call.mockResolvedValueOnce({ configured: true, subscribed: false })
      const push = await fresh()
      await push.refreshPushState()
      expect(sw.register).toHaveBeenCalledWith('/assets/crm/frontend/sw.js', {
        scope: '/assets/crm/frontend/',
      })
    })

    it('on when both a browser subscription and a server row exist', async () => {
      mockPushManager()
      mockNotification('granted')
      mockSW({
        reg: {
          active: {},
          pushManager: { getSubscription: async () => ({ endpoint: 'e' }) },
        },
      })
      call.mockResolvedValueOnce({ configured: true, subscribed: true })
      const push = await fresh()
      await push.refreshPushState()
      expect(push.pushState.value).toBe('on')
    })
  })

  describe('enablePush', () => {
    const subscribed = () => ({
      active: {},
      pushManager: {
        getSubscription: async () => null,
        subscribe: vi.fn(async () => ({ toJSON: () => ({ endpoint: 'e' }) })),
      },
    })

    function serverAnswers() {
      call.mockImplementation(async (method) =>
        method === 'doco_marketing.api.push.vapid_public_key' ? 'AAAA' : {},
      )
    }

    afterEach(() => vi.useRealTimers())

    it('asks for the service worker again on its own until it is active', async () => {
      mockPushManager()
      mockNotification('default')
      serverAnswers()
      const sw = mockSW({ reg: null })
      sw.register
        .mockRejectedValueOnce(new Error('install failed'))
        .mockResolvedValueOnce(subscribed())
      vi.useFakeTimers()
      const push = await fresh()
      const enabling = push.enablePush()
      await vi.runAllTimersAsync()
      await enabling
      expect(sw.register).toHaveBeenCalledTimes(2)
      expect(push.pushState.value).toBe('on')
      expect(toast.error).not.toHaveBeenCalled()
    })

    it('never asks to reload the page when the worker stays off', async () => {
      mockPushManager()
      mockNotification('default')
      serverAnswers()
      const sw = mockSW({ reg: null, registerOk: false })
      vi.useFakeTimers()
      const push = await fresh()
      const enabling = push.enablePush()
      await vi.runAllTimersAsync()
      await enabling
      expect(sw.register).toHaveBeenCalledTimes(1 + push.SW_RETRY_MS.length)
      expect(push.pushState.value).toBe('off')
      const [message] = toast.error.mock.calls[0]
      expect(message).not.toMatch(/recarga|reload|refresh|actualiza/i)
    })

    it('carries no reload copy at all', () => {
      const source = readFileSync(
        resolve(__dirname, '../../src/composables/push.js'),
        'utf8',
      )
      const copy = translationCalls(source).map((call) => call.msgid)
      expect(copy.length).toBeGreaterThan(0)
      expect(
        copy.filter((text) => /recarga|reload|refresh/i.test(text)),
      ).toEqual([])
    })
  })
})

// Push click → in-app route (utils/pushNavigate.js). The SW cannot navigate the
// uncontrolled /crm tab, so it posts the URL and the page routes itself.
describe('pushNavigate', () => {
  beforeAll(() => useStubs('pushNavigate'))

  const ORIGIN = 'https://ventas.example.com'

  describe('toInAppRoute', () => {
    it('strips the /crm base and keeps query + hash', () => {
      expect(toInAppRoute('/crm/inbox?deal=CRM-DEAL-1', ORIGIN)).toBe(
        '/inbox?deal=CRM-DEAL-1',
      )
      expect(
        toInAppRoute(`${ORIGIN}/crm/inbox?deal=X&doctype=CRM%20Lead`, ORIGIN),
      ).toBe('/inbox?deal=X&doctype=CRM%20Lead')
      expect(toInAppRoute('/crm/deals/D-1#tasks', ORIGIN)).toBe(
        '/deals/D-1#tasks',
      )
    })
    it('maps the bare /crm to the SPA root', () => {
      expect(toInAppRoute('/crm', ORIGIN)).toBe('/')
    })
    it('refuses foreign origins, Desk paths and garbage', () => {
      expect(toInAppRoute('https://evil.example/crm/inbox', ORIGIN)).toBeNull()
      expect(toInAppRoute('/app/crm-deal/D-1', ORIGIN)).toBeNull()
      expect(toInAppRoute('/crmx/inbox', ORIGIN)).toBeNull()
      expect(toInAppRoute('', ORIGIN)).toBeNull()
      expect(toInAppRoute(null, ORIGIN)).toBeNull()
    })
  })

  describe('listenForPushNavigation', () => {
    function fakeContainer() {
      const handlers = {}
      return {
        addEventListener: (t, fn) => (handlers[t] = fn),
        removeEventListener: vi.fn(),
        emit: (data) => handlers.message && handlers.message({ data }),
      }
    }

    it('routes a crm:navigate message and ignores everything else', () => {
      const router = { push: vi.fn(() => Promise.resolve()) }
      const c = fakeContainer()
      vi.stubGlobal('location', { origin: ORIGIN })
      listenForPushNavigation(router, c)
      c.emit({ type: 'crm:navigate', url: '/crm/inbox?deal=CRM-DEAL-9' })
      expect(router.push).toHaveBeenCalledWith('/inbox?deal=CRM-DEAL-9')
      c.emit({ type: 'other', url: '/crm/inbox' })
      c.emit({ type: 'crm:navigate', url: 'https://evil.example/crm/inbox' })
      c.emit(null)
      expect(router.push).toHaveBeenCalledTimes(1)
      vi.unstubAllGlobals()
    })

    it('swallows NavigationDuplicated (same conversation clicked twice)', async () => {
      const router = { push: vi.fn(() => Promise.reject(new Error('dup'))) }
      const c = fakeContainer()
      vi.stubGlobal('location', { origin: ORIGIN })
      listenForPushNavigation(router, c)
      expect(() =>
        c.emit({ type: 'crm:navigate', url: '/crm/inbox?deal=A' }),
      ).not.toThrow()
      await Promise.resolve()
      vi.unstubAllGlobals()
    })

    it('is a no-op without a service worker container', () => {
      expect(listenForPushNavigation({ push: vi.fn() }, undefined)).toBeTypeOf(
        'function',
      )
    })

    it('isNavigateMessage guards shape', () => {
      expect(isNavigateMessage({ type: 'crm:navigate', url: '/crm' })).toBe(
        true,
      )
      expect(isNavigateMessage({ type: 'crm:navigate' })).toBe(false)
      expect(isNavigateMessage(undefined)).toBe(false)
    })
  })
})

describe('serverMessages', () => {
  beforeAll(() => useStubs('serverMessages'))

  // B7: frappe-ui 1.0.2 hands `_server_messages` of a successful call to the
  // configured handler (beta.29 dropped them). crm toasts them by indicator.
  beforeEach(() => calls.splice(0))

  describe('serverMessages', () => {
    it('keeps what the server styled for the person, once, without Desk title', () => {
      expect(
        parseServerMessages([
          JSON.stringify({ message: 'User x removed.', indicator: 'green' }),
          JSON.stringify({
            message: 'Careful',
            indicator: 'orange',
            title: 'Stock',
          }),
          JSON.stringify({ message: 'Careful', indicator: 'orange' }),
          JSON.stringify({ message: '  ', indicator: 'red' }),
          JSON.stringify({ message: 'Heads up', indicator: 'blue' }),
          JSON.stringify({ message: 'Bad', indicator: 'red' }),
        ]),
      ).toEqual([
        { type: 'success', message: 'User x removed.' },
        { type: 'warning', message: 'Careful' },
        { type: 'info', message: 'Heads up' },
        { type: 'error', message: 'Bad' },
      ])
      expect(parseServerMessages(undefined)).toEqual([])
    })

    // F16-3/F16-4: these rode a 200 and toasted across the bottom nav.
    it('drops what the server only logged on the way to a successful answer', () => {
      expect(
        parseServerMessages([
          // Frappe's permission-check note when an actions probe or an optional read is denied.
          JSON.stringify({
            message:
              'El usuario <strong>x@y</strong> no tiene acceso a este documento: Orden de compra - PUR-ORD-1',
            as_table: false,
            title: 'Mensaje',
          }),
          // A refusal the server raised and caught (the encargado's boot).
          JSON.stringify({
            message: 'Esta acción requiere rol Sales Manager…',
            title: 'Mensaje',
            indicator: 'red',
            raise_exception: 1,
          }),
          'plain text',
          '{not json',
        ]),
      ).toEqual([])
    })

    it('toasts one per message with no description line', () => {
      handleServerMessages([
        JSON.stringify({ message: 'Saved', indicator: 'green' }),
        JSON.stringify({
          message: 'Heads up',
          indicator: 'blue',
          title: 'Nota',
        }),
        JSON.stringify({
          message: 'Caught',
          indicator: 'red',
          raise_exception: 1,
        }),
      ])
      expect(calls).toEqual([
        ['success', 'Saved', undefined],
        ['info', 'Heads up', undefined],
      ])
    })
  })
})
