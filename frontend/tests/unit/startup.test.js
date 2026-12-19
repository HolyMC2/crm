import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  _reset,
  installLinkPrefetch,
  prefetchDocument,
} from '@/utils/speculate'
import {
  DAY_MS,
  MAX_BUILDS,
  planRetention,
} from '../../scripts/retain-builds.mjs'
import { versionJson } from '../../scripts/version-json.mjs'
import {
  recentSelfSend,
  SELF_SEND_WINDOW_MS,
  shouldPingMessenger,
  shouldPingWa,
} from '@/utils/pingLogic'

const native = vi.hoisted(() => ({ calls: [], behavior: async () => ({}) }))

vi.mock('frappe-ui', () => ({
  call: (...args) => {
    native.calls.push(args)
    return native.behavior(...args)
  },
}))

// Frontend error telemetry: pure scrubbing/hash/sampling logic plus the send
// path (mocked fetch; sendBeacon only as the no-fetch fallback — a beacon
// can't carry the CSRF header, so Frappe 400s it and nothing lands). Real
// installed-app capability resolver; only its native RPC transport is
// replaced. Rejections use a plain function to avoid spy promise bookkeeping.
describe('telemetry', () => {
  let capabilities

  let telemetry

  let djb2,
    scrubUrl,
    capStack,
    isNoise,
    topFrame,
    hashError,
    buildPayload,
    shouldSend,
    encodeBody,
    reportError,
    _onError,
    _onRejection,
    _resetSession,
    initTelemetry

  async function site({
    boot = ['frappe', 'crm', 'doco_marketing'],
    resolve = true,
  } = {}) {
    vi.resetModules()
    delete window.installed_apps
    if (boot !== null) window.installed_apps = boot
    capabilities = await import('@/utils/crmCapabilities')
    telemetry = await import('@/composables/telemetry')
    ;({
      djb2,
      scrubUrl,
      capStack,
      isNoise,
      topFrame,
      hashError,
      buildPayload,
      shouldSend,
      encodeBody,
      reportError,
      _onError,
      _onRejection,
      _resetSession,
      initTelemetry,
    } = telemetry)
    if (resolve) await capabilities.loadCapabilities()
  }

  const ENDPOINT = '/api/method/doco_marketing.api.client_error.report'

  let beacon

  let fetchSpy

  let realFetch

  beforeEach(async () => {
    native.calls = []
    native.behavior = async () => ({})
    await site()
    _resetSession()
    beacon = vi.fn(() => true)
    Object.defineProperty(globalThis.navigator, 'sendBeacon', {
      value: beacon,
      configurable: true,
      writable: true,
    })
    realFetch = globalThis.fetch
    fetchSpy = vi.fn(() => Promise.resolve({ ok: true }))
    globalThis.fetch = fetchSpy
  })

  afterEach(() => {
    globalThis.fetch = realFetch
    delete window.installed_apps
    vi.restoreAllMocks()
  })

  describe('optional Marketing reporting owner', () => {
    it('drops real error and rejection events on native standalone boot without another lookup', async () => {
      await site({ boot: ['frappe', 'crm'] })
      _onError({ message: 'TypeError: real rendering error' })
      _onRejection({ reason: new Error('Failed to fetch') })
      expect(capabilities.appState('doco_marketing')).toBe('missing')
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(beacon).not.toHaveBeenCalled()
      expect(native.calls).toEqual([])
    })

    it('does not fall back to beacon when the owner is absent', async () => {
      await site({ boot: ['frappe', 'crm'] })
      globalThis.fetch = undefined
      reportError('boom', '', '/crm')
      expect(beacon).not.toHaveBeenCalled()
    })

    it('keeps pending availability inert and preserves first-report sampling after native resolution', async () => {
      await site({ boot: null, resolve: false })
      native.behavior = async () => ({
        installed_apps: ['frappe', 'crm', 'doco_marketing'],
      })
      vi.spyOn(Math, 'random').mockReturnValue(0.99)
      reportError(
        'same error',
        'at f (app.js:1:1)',
        '/crm?secret=value#private',
      )
      expect(capabilities.appState('doco_marketing')).toBe('pending')
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(native.calls).toEqual([])
      await capabilities.loadCapabilities()
      reportError(
        'same error',
        'at f (app.js:1:1)',
        '/crm?secret=value#private',
      )
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      expect(native.calls).toEqual([['crm.api.capabilities.get_capabilities']])
      const options = fetchSpy.mock.calls[0][1]
      expect(options.credentials).toBe('same-origin')
      expect(
        JSON.parse(new URLSearchParams(options.body).get('payload')).url,
      ).toBe('/crm')
    })

    it('drops reports after a failed capability lookup without retrying from the error handler', async () => {
      native.behavior = async () => {
        throw new Error('native capability unavailable')
      }
      await site({ boot: null })
      expect(capabilities.appState('doco_marketing')).toBe('unknown')
      expect(() =>
        _onRejection({ reason: new Error('Failed to fetch') }),
      ).not.toThrow()
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(beacon).not.toHaveBeenCalled()
      expect(native.calls).toHaveLength(1)
    })

    it('does not treat malformed native availability as permission to report', async () => {
      native.behavior = async () => ({ installed_apps: 'doco_marketing' })
      await site({ boot: null })
      reportError('boom', '', '/crm')
      expect(capabilities.appState('doco_marketing')).toBe('unknown')
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(beacon).not.toHaveBeenCalled()
    })

    it('uses integrated native boot without another RPC and retains never-throw transport behavior', () => {
      expect(capabilities.appState('doco_marketing')).toBe('present')
      expect(native.calls).toEqual([])
      globalThis.fetch = () => {
        throw new Error('transport failed')
      }
      expect(() => reportError('boom', '', '/crm')).not.toThrow()
    })
  })

  describe('djb2', () => {
    it('is stable for the same input', () => {
      expect(djb2('TypeError: x')).toBe(djb2('TypeError: x'))
    })
    it('differs for different input', () => {
      expect(djb2('a')).not.toBe(djb2('b'))
    })
    it('handles null/empty without throwing', () => {
      expect(typeof djb2(null)).toBe('string')
      expect(typeof djb2('')).toBe('string')
    })
  })

  describe('scrubUrl', () => {
    it('strips the query string', () => {
      expect(scrubUrl('https://x.com/crm/inbox?deal=D-1&q=juan')).toBe(
        'https://x.com/crm/inbox',
      )
    })
    it('strips the fragment', () => {
      expect(scrubUrl('https://x.com/crm/leads#L-9')).toBe(
        'https://x.com/crm/leads',
      )
    })
    it('leaves a clean url alone', () => {
      expect(scrubUrl('https://x.com/crm/inbox')).toBe(
        'https://x.com/crm/inbox',
      )
    })
    it('cuts at the earliest of ? or #', () => {
      expect(scrubUrl('https://x.com/p?a=1#f')).toBe('https://x.com/p')
      expect(scrubUrl('https://x.com/p#f?a=1')).toBe('https://x.com/p')
    })
  })

  describe('capStack', () => {
    it('truncates to the cap', () => {
      expect(capStack('y'.repeat(9000)).length).toBe(4000)
    })
    it('leaves short stacks intact', () => {
      expect(capStack('at foo (a.js:1:1)')).toBe('at foo (a.js:1:1)')
    })
  })

  describe('isNoise', () => {
    it('flags ResizeObserver loop notifications', () => {
      expect(isNoise('ResizeObserver loop limit exceeded')).toBe(true)
      expect(
        isNoise(
          'ResizeObserver loop completed with undelivered notifications.',
        ),
      ).toBe(true)
    })
    it('flags opaque cross-origin "Script error"', () => {
      expect(isNoise('Script error.')).toBe(true)
    })
    it('does not flag a real error', () => {
      expect(isNoise('TypeError: x is undefined')).toBe(false)
    })
    it('treats empty as not noise', () => {
      expect(isNoise('')).toBe(false)
    })
  })

  describe('topFrame', () => {
    it('picks the first "at ..." frame after the message line', () => {
      const stack =
        'TypeError: boom\n    at foo (app.js:10:5)\n    at bar (app.js:20:1)'
      expect(topFrame(stack)).toBe('at foo (app.js:10:5)')
    })
    it('picks a file:line:col frame when there is no "at "', () => {
      expect(topFrame('boom\napp.js:10:5')).toBe('app.js:10:5')
    })
    it('is empty for an empty stack', () => {
      expect(topFrame('')).toBe('')
    })
  })

  describe('hashError', () => {
    it('same message + same top frame → same hash', () => {
      const a = hashError('boom', 'x\nat foo (a.js:1:1)')
      const b = hashError('boom', 'x\nat foo (a.js:1:1)')
      expect(a).toBe(b)
    })
    it('same message, different frame → different hash', () => {
      const a = hashError('boom', 'x\nat foo (a.js:1:1)')
      const b = hashError('boom', 'x\nat bar (b.js:2:2)')
      expect(a).not.toBe(b)
    })
  })

  describe('buildPayload', () => {
    it('assembles hash/message/stack/url/release and scrubs the url', () => {
      const p = buildPayload(
        'TypeError: boom',
        'at foo (a.js:1:1)',
        '/crm/inbox?deal=D-1',
      )
      expect(p.hash).toBe(hashError('TypeError: boom', 'at foo (a.js:1:1)'))
      expect(p.message).toBe('TypeError: boom')
      expect(p.url).toBe('/crm/inbox')
      expect(typeof p.release).toBe('string') // '' under vitest (no __BUILD_ID__)
    })
    it('caps the message length', () => {
      const p = buildPayload('z'.repeat(2000), '', '/crm')
      expect(p.message.length).toBe(500)
    })
  })

  describe('shouldSend (session sampling)', () => {
    it('always sends the first sighting of a hash', () => {
      expect(shouldSend('h1', () => 0.99)).toBe(true)
    })
    it('samples repeats within the session at 10%', () => {
      shouldSend('h2', () => 0) // first: seen
      expect(shouldSend('h2', () => 0.5)).toBe(false) // repeat above the gate
      expect(shouldSend('h2', () => 0.05)).toBe(true) // repeat under the gate
    })
    it('_resetSession forgets prior sightings', () => {
      shouldSend('h3', () => 0)
      _resetSession()
      expect(shouldSend('h3', () => 0.99)).toBe(true) // first again after reset
    })
  })

  describe('encodeBody', () => {
    it('form-encodes the payload under a single "payload" field', () => {
      const body = encodeBody({ hash: 'h', message: 'm' })
      const parsed = new URLSearchParams(body)
      expect(JSON.parse(parsed.get('payload'))).toEqual({
        hash: 'h',
        message: 'm',
      })
    })
  })

  describe('reportError (send path)', () => {
    it('sends a real error via keepalive fetch to the endpoint (never beacon)', () => {
      reportError('TypeError: boom', 'at foo (a.js:1:1)', '/crm/inbox?deal=D-1')
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      expect(fetchSpy.mock.calls[0][0]).toBe(ENDPOINT)
      expect(fetchSpy.mock.calls[0][1]).toMatchObject({
        method: 'POST',
        keepalive: true,
      })
      expect(beacon).not.toHaveBeenCalled()
    })
    it('includes the CSRF header when window.csrf_token is set', () => {
      window.csrf_token = 'tok-123'
      try {
        reportError('TypeError: boom', 'at foo (a.js:1:1)', '/crm')
        expect(fetchSpy.mock.calls[0][1].headers['X-Frappe-CSRF-Token']).toBe(
          'tok-123',
        )
      } finally {
        delete window.csrf_token
      }
    })
    it('falls back to sendBeacon only when fetch is unavailable', () => {
      globalThis.fetch = undefined
      reportError('TypeError: boom', 'at foo (a.js:1:1)', '/crm')
      expect(beacon).toHaveBeenCalledTimes(1)
      expect(beacon.mock.calls[0][0]).toBe(ENDPOINT)
    })
    it('drops noise without sending', () => {
      reportError('ResizeObserver loop limit exceeded', '', '/crm')
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(beacon).not.toHaveBeenCalled()
    })
    it('sends the first repeat only, then samples', () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5) // repeats above the 10% gate
      reportError('TypeError: boom', 'at foo (a.js:1:1)', '/crm')
      reportError('TypeError: boom', 'at foo (a.js:1:1)', '/crm')
      expect(fetchSpy).toHaveBeenCalledTimes(1) // second repeat gated out
    })
    it('never throws even if the payload build hits a bad url', () => {
      expect(() => reportError('boom', null, undefined)).not.toThrow()
    })
  })

  describe('window handlers', () => {
    it('_onError reports from ev.message + ev.error.stack', () => {
      _onError({
        message: 'TypeError: boom',
        error: { stack: 'at foo (a.js:1:1)' },
      })
      expect(fetchSpy).toHaveBeenCalledTimes(1)
    })
    it('_onRejection reports from ev.reason', () => {
      _onRejection({
        reason: { message: 'rejected', stack: 'at g (b.js:2:2)' },
      })
      expect(fetchSpy).toHaveBeenCalledTimes(1)
    })
    it('_onRejection tolerates a string reason', () => {
      _onRejection({ reason: 'plain string reason' })
      expect(fetchSpy).toHaveBeenCalledTimes(1)
    })
    it('handlers never throw on a malformed event', () => {
      expect(() => _onError(undefined)).not.toThrow()
      expect(() => _onRejection(undefined)).not.toThrow()
    })
  })

  describe('initTelemetry', () => {
    it('is inert under vitest (no wiring) and never throws', () => {
      expect(() => initTelemetry()).not.toThrow()
      expect(initTelemetry()).toBeUndefined()
    })
  })
})

describe('prefetch', () => {
  // F22: a phone on a slow line warms only the view its next tap opens.
  const loaded = []

  const CHUNKS = {
    '@/pages/Inbox.vue': 'Inbox',
    '@/pages/Deal360.vue': 'Deal360',
    '@/pages/Prospectos.vue': 'Prospectos',
    '@/pages/DealsView.vue': 'DealsView',
    '@/components/Activities/Activities.vue': 'Activities',
    '@/components/doco/inbox/DealContextPanel.vue': 'DealContextPanel',
  }

  // A fresh module registry and fresh mocks per test, so every dynamic import
  // the test triggers is recorded.
  let constrainedLine, prefetchHotChunks, warmAfterFirstRoute, warmBarChunks

  beforeEach(async () => {
    vi.resetModules()
    for (const [path, name] of Object.entries(CHUNKS))
      vi.doMock(path, () => (loaded.push(name), {}))
    ;({
      constrainedLine,
      prefetchHotChunks,
      warmAfterFirstRoute,
      warmBarChunks,
    } = await import('@/utils/prefetch'))
  })

  const media = (matches) => () => ({ matches })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    for (const path of Object.keys(CHUNKS)) vi.doUnmock(path)
    loaded.length = 0
  })

  describe('constrainedLine', () => {
    it('is a wide screen on a fast line', () => {
      expect(
        constrainedLine({
          connection: { effectiveType: '4g' },
          matchMedia: media(false),
        }),
      ).toBe(false)
    })

    it('is data saver, a line below 4g, or the phone layout', () => {
      const wide = media(false)
      expect(
        constrainedLine({ connection: { saveData: true }, matchMedia: wide }),
      ).toBe(true)
      for (const effectiveType of ['slow-2g', '2g', '3g'])
        expect(
          constrainedLine({ connection: { effectiveType }, matchMedia: wide }),
        ).toBe(true)
      expect(
        constrainedLine({
          connection: { effectiveType: '4g' },
          matchMedia: media(true),
        }),
      ).toBe(true)
    })

    it('asks for the shell phone breakpoint', () => {
      const matchMedia = vi.fn(() => ({ matches: false }))
      constrainedLine({ connection: undefined, matchMedia })
      expect(matchMedia).toHaveBeenCalledWith('(max-width: 639.98px)')
    })

    it('is false without the Network Information API or matchMedia', () => {
      expect(
        constrainedLine({ connection: undefined, matchMedia: undefined }),
      ).toBe(false)
    })
  })

  function phone(matches) {
    vi.stubGlobal('matchMedia', media(matches))
  }

  const on = (name) => ({ currentRoute: { value: { name } } })

  describe('prefetchHotChunks', () => {
    it('warms every hot chunk on a wide screen', async () => {
      vi.useFakeTimers()
      phone(false)
      prefetchHotChunks(on('Deals'), { delay: 10 })
      await vi.advanceTimersByTimeAsync(30000)
      expect(loaded).toEqual([
        'Inbox',
        'Deal360',
        'Prospectos',
        'DealsView',
        'Activities',
      ])
    })

    it.each(['Deals List', 'Deals'])(
      'warms only the deal a phone opens from %s',
      async (name) => {
        vi.useFakeTimers()
        phone(true)
        prefetchHotChunks(on(name), { delay: 10 })
        await vi.advanceTimersByTimeAsync(30000)
        expect(loaded).toEqual(['Deal360'])
      },
    )

    it('warms the conversation of a deal a phone opens inside the app, once', async () => {
      vi.useFakeTimers()
      phone(true)
      const pages = []
      const router = { ...on('Deals List'), afterEach: (fn) => pages.push(fn) }
      prefetchHotChunks(router, { delay: 10 })
      await vi.advanceTimersByTimeAsync(30000)
      expect(loaded).toEqual(['Deal360'])
      for (const name of ['Deal 360', 'Deals List', 'Deal 360', 'Leads'])
        pages.forEach((fn) => fn({ name }))
      await vi.advanceTimersByTimeAsync(30000)
      expect(loaded).toEqual(['Deal360', 'Activities'])
    })

    it('leaves later pages alone on a wide screen', async () => {
      vi.useFakeTimers()
      phone(false)
      const afterEach = vi.fn()
      prefetchHotChunks({ ...on('Deals List'), afterEach }, { delay: 10 })
      await vi.advanceTimersByTimeAsync(30000)
      expect(afterEach).not.toHaveBeenCalled()
    })

    it('warms the conversation a phone opens from Inbox, not «Datos y contacto»', async () => {
      vi.useFakeTimers()
      phone(true)
      prefetchHotChunks(on('Inbox'), { delay: 10 })
      await vi.advanceTimersByTimeAsync(30000)
      expect(loaded).toEqual(['Activities'])
    })

    it('warms the deal panel a wide screen on a slow line opens from Inbox', async () => {
      vi.useFakeTimers()
      phone(false)
      vi.stubGlobal('navigator', { connection: { effectiveType: '3g' } })
      prefetchHotChunks(on('Inbox'), { delay: 10 })
      await vi.advanceTimersByTimeAsync(30000)
      expect(loaded).toEqual(['DealContextPanel'])
    })

    it.each([
      ['a phone', true, undefined],
      ['a wide screen on a slow line', false, { effectiveType: '3g' }],
    ])(
      'warms the conversation %s opens from a deal page',
      async (_, matches, connection) => {
        vi.useFakeTimers()
        phone(matches)
        if (connection) vi.stubGlobal('navigator', { connection })
        prefetchHotChunks(on('Deal 360'), { delay: 10 })
        await vi.advanceTimersByTimeAsync(30000)
        expect(loaded).toEqual(['Activities'])
      },
    )

    it('warms nothing on a phone elsewhere', async () => {
      vi.useFakeTimers()
      phone(true)
      prefetchHotChunks(on('Leads'), { delay: 10 })
      await vi.advanceTimersByTimeAsync(30000)
      expect(loaded).toEqual([])
    })

    it('reads the route when it starts, not when it is called', async () => {
      vi.useFakeTimers()
      phone(true)
      const router = on(undefined)
      prefetchHotChunks(router, { delay: 1000 })
      router.currentRoute.value = { name: 'Deals' }
      await vi.advanceTimersByTimeAsync(30000)
      expect(loaded).toEqual(['Deal360'])
    })
  })

  describe('warmAfterFirstRoute', () => {
    const ready = { isReady: () => Promise.resolve() }

    it('runs the warm-up on a wide screen', async () => {
      vi.useFakeTimers()
      phone(false)
      const work = vi.fn()
      warmAfterFirstRoute(ready, work, { delay: 10 })
      await vi.advanceTimersByTimeAsync(10000)
      expect(work).toHaveBeenCalledTimes(1)
    })

    it('leaves it to first use on a phone', async () => {
      vi.useFakeTimers()
      phone(true)
      const work = vi.fn()
      warmAfterFirstRoute(ready, work, { delay: 10 })
      await vi.advanceTimersByTimeAsync(20000)
      expect(work).not.toHaveBeenCalled()
    })
  })

  // A phone never fetched the bar's pages ahead: a first tap on Agenda or
  // Productos waited for 40-140 KB of code before its page could start.
  describe('warmBarChunks', () => {
    const page = (name) => () => (loaded.push(name), Promise.resolve({}))
    const routerFor = (pages) => ({
      isReady: () => Promise.resolve(),
      resolve: (to) => ({
        matched: [
          { components: { default: { name: 'Shell' } } },
          { components: { default: pages[to] } },
        ],
      }),
    })
    const bar = [
      { key: 'hoy', to: '/hoy' },
      { key: 'scan', app: true, href: '/scan/pick' },
      { key: 'agenda', to: '/agenda' },
      { key: 'productos', to: '/productos' },
    ]
    const pages = () => ({
      '/hoy': { name: 'Hoy', props: {} },
      '/agenda': page('Agenda'),
      '/productos': page('Productos'),
    })

    it('fetches the pages of the bar on a phone after the first route, one per idle slot', async () => {
      vi.useFakeTimers()
      phone(true)
      vi.stubGlobal('navigator', { connection: { effectiveType: '4g' } })
      warmBarChunks(routerFor(pages()), () => bar)
      await vi.advanceTimersByTimeAsync(1000)
      expect(loaded).toEqual([])
      await vi.advanceTimersByTimeAsync(30000)
      // A page already loaded (a component) and a docked app are left alone.
      expect(loaded).toEqual(['Agenda', 'Productos'])
    })

    it('reads the bar when it starts, once per page load', async () => {
      vi.useFakeTimers()
      phone(true)
      let places = []
      warmBarChunks(routerFor(pages()), () => places)
      warmBarChunks(routerFor(pages()), () => bar)
      places = bar.slice(2, 3)
      await vi.advanceTimersByTimeAsync(30000)
      expect(loaded).toEqual(['Agenda'])
    })

    it.each([[{ saveData: true }], [{ effectiveType: '2g' }]])(
      'fetches nothing on data saver or a 2g line (%o)',
      async (connection) => {
        vi.useFakeTimers()
        phone(true)
        vi.stubGlobal('navigator', { connection })
        warmBarChunks(routerFor(pages()), () => bar)
        await vi.advanceTimersByTimeAsync(30000)
        expect(loaded).toEqual([])
      },
    )
  })
})

// Prefetch of the next full page load (utils/speculate.js).
describe('speculate', () => {
  const rules = () =>
    [...document.head.querySelectorAll('script[type="speculationrules"]')].map(
      (script) => JSON.parse(script.textContent),
    )

  describe('speculate', () => {
    beforeEach(() => {
      vi.useFakeTimers()
      globalThis.HTMLScriptElement.supports = (type) =>
        type === 'speculationrules'
    })
    afterEach(() => {
      _reset()
      vi.useRealTimers()
      delete globalThis.HTMLScriptElement.supports
    })

    it('prefetches a same-origin path once, then drops the rule', () => {
      expect(prefetchDocument('/taller/orders/RO-1')).toBe(true)
      expect(prefetchDocument('/taller/orders/RO-1')).toBe(false)
      expect(rules()).toEqual([
        { prefetch: [{ source: 'list', urls: ['/taller/orders/RO-1'] }] },
      ])
      vi.advanceTimersByTime(30000)
      expect(rules()).toEqual([])
      expect(prefetchDocument('/taller/orders/RO-1')).toBe(true)
    })

    it('never prefetches another origin', () => {
      for (const href of [
        '//evil.invalid/x',
        'https://evil.invalid',
        '/\\evil',
      ])
        expect(prefetchDocument(href)).toBe(false)
      expect(rules()).toEqual([])
    })

    it('caps the pages kept at once', () => {
      for (let i = 0; i < 10; i++) prefetchDocument(`/desk/todo/T-${i}`)
      expect(rules()).toHaveLength(6)
    })

    it('does nothing where the browser has no speculation rules', () => {
      delete globalThis.HTMLScriptElement.supports
      expect(prefetchDocument('/desk')).toBe(false)
      expect(installLinkPrefetch()).toBe(false)
      expect(rules()).toEqual([])
    })

    it('installs the hover rule for marked links once', () => {
      expect(installLinkPrefetch()).toBe(true)
      expect(installLinkPrefetch()).toBe(false)
      expect(rules()).toEqual([
        {
          prefetch: [
            {
              source: 'document',
              where: {
                selector_matches: 'a[data-muelle-prefetch], a[data-sibling]',
              },
              eagerness: 'moderate',
            },
          ],
        },
      ])
    })
  })
})

describe('retainBuilds', () => {
  // Deploy-safe chunks (D5): a rebuild never deletes the chunks an open tab runs.
  const now = 10 * DAY_MS

  const disk = (files, mtimeMs = now) =>
    files.map((file) => ({ file, mtimeMs }))

  describe('planRetention', () => {
    it('keeps the previous build however old it is', () => {
      const history = [
        {
          entry: 'assets/index-A.js',
          builtAt: 0,
          replacedAt: null,
          files: ['assets/index-A.js', 'assets/Palette-A.js'],
        },
      ]
      const { ledger, remove } = planRetention({
        history,
        current: ['assets/index-B.js', 'assets/Palette-B.js'],
        entry: 'assets/index-B.js',
        onDisk: disk(
          [
            'assets/index-A.js',
            'assets/Palette-A.js',
            'assets/index-B.js',
            'assets/Palette-B.js',
          ],
          0,
        ),
        now,
      })
      expect(remove).toEqual([])
      expect(ledger.map((b) => b.entry)).toEqual([
        'assets/index-B.js',
        'assets/index-A.js',
      ])
      expect(ledger[1].replacedAt).toBe(now)
    })

    it('keeps builds replaced within 24 h and prunes older ones', () => {
      const history = [
        {
          entry: 'assets/index-C.js',
          replacedAt: null,
          files: ['assets/index-C.js'],
        },
        {
          entry: 'assets/index-B.js',
          replacedAt: now - DAY_MS / 2,
          files: ['assets/index-B.js', 'assets/shared.js'],
        },
        {
          entry: 'assets/index-A.js',
          replacedAt: now - 2 * DAY_MS,
          files: ['assets/index-A.js', 'assets/shared.js'],
        },
      ]
      const { ledger, remove } = planRetention({
        history,
        current: ['assets/index-D.js'],
        entry: 'assets/index-D.js',
        onDisk: disk([
          'assets/index-A.js',
          'assets/index-B.js',
          'assets/index-C.js',
          'assets/index-D.js',
          'assets/shared.js',
        ]),
        now,
      })
      expect(remove).toEqual(['assets/index-A.js'])
      expect(ledger.map((b) => b.entry)).toEqual([
        'assets/index-D.js',
        'assets/index-C.js',
        'assets/index-B.js',
      ])
    })

    it('a rebuild of the same sources does not push the previous build out', () => {
      const history = [
        {
          entry: 'assets/index-B.js',
          replacedAt: null,
          files: ['assets/index-B.js'],
        },
        {
          entry: 'assets/index-A.js',
          replacedAt: now - 5 * DAY_MS,
          files: ['assets/index-A.js'],
        },
      ]
      const { ledger, remove } = planRetention({
        history,
        current: ['assets/index-B.js'],
        entry: 'assets/index-B.js',
        onDisk: disk(['assets/index-A.js', 'assets/index-B.js']),
        now,
      })
      expect(remove).toEqual([])
      expect(ledger.map((b) => b.entry)).toEqual([
        'assets/index-B.js',
        'assets/index-A.js',
      ])
    })

    it('the first build with a ledger keeps what was on disk as the previous build', () => {
      const { ledger, remove } = planRetention({
        history: [],
        current: ['assets/index-B.js'],
        entry: 'assets/index-B.js',
        onDisk: disk(
          ['assets/index-A.js', 'assets/index-A.js.map', 'assets/index-B.js'],
          0,
        ),
        now,
      })
      expect(remove).toEqual(['assets/index-A.js.map'])
      expect(ledger[1]).toMatchObject({
        replacedAt: now,
        files: ['assets/index-A.js'],
      })
    })

    it('prunes files no build names once they are older than 24 h, and old source maps at once', () => {
      const { remove } = planRetention({
        history: [
          {
            entry: 'assets/index-A.js',
            replacedAt: null,
            files: ['assets/index-A.js'],
          },
        ],
        current: ['assets/index-B.js', 'assets/index-B.js.map'],
        entry: 'assets/index-B.js',
        onDisk: [
          { file: 'assets/old.js', mtimeMs: now - 2 * DAY_MS },
          { file: 'assets/recent.js', mtimeMs: now - 1000 },
          { file: 'assets/recent.js.map', mtimeMs: now - 1000 },
          { file: 'assets/index-B.js', mtimeMs: now },
          { file: 'assets/index-B.js.map', mtimeMs: now },
          { file: 'assets/index-A.js', mtimeMs: 0 },
        ],
        now,
      })
      expect(remove.sort()).toEqual(['assets/old.js', 'assets/recent.js.map'])
    })

    it('keeps at most maxBuilds previous builds inside the 24 h window', () => {
      const build = (name, hoursAgo) => ({
        entry: `assets/index-${name}.js`,
        replacedAt: hoursAgo === null ? null : now - hoursAgo * 3600 * 1000,
        files: [`assets/index-${name}.js`, `assets/page-${name}.js`],
      })
      const history = [
        build('F', null),
        build('E', 1),
        build('D', 2),
        build('C', 3),
        build('B', 4),
        build('A', 5),
      ]
      const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].flatMap((n) => [
        `assets/index-${n}.js`,
        `assets/page-${n}.js`,
      ])
      const { ledger, remove } = planRetention({
        history,
        current: ['assets/index-G.js', 'assets/page-G.js'],
        entry: 'assets/index-G.js',
        onDisk: disk(names),
        now,
        maxBuilds: 3,
      })
      // F is the build open tabs run; E and D fill the cap; C, B, A go.
      expect(ledger.map((b) => b.entry)).toEqual([
        'assets/index-G.js',
        'assets/index-F.js',
        'assets/index-E.js',
        'assets/index-D.js',
      ])
      expect(remove.sort()).toEqual(
        ['A', 'B', 'C']
          .flatMap((n) => [`assets/index-${n}.js`, `assets/page-${n}.js`])
          .sort(),
      )
    })

    it('the default cap holds four previous builds', () => {
      const history = ['E', 'D', 'C', 'B', 'A'].map((n, i) => ({
        entry: `assets/index-${n}.js`,
        replacedAt: i === 0 ? null : now - i * 1000,
        files: [`assets/index-${n}.js`],
      }))
      const { ledger } = planRetention({
        history,
        current: ['assets/index-F.js'],
        entry: 'assets/index-F.js',
        onDisk: [],
        now,
      })
      expect(MAX_BUILDS).toBe(4)
      expect(ledger).toHaveLength(1 + MAX_BUILDS)
    })

    it('never retains a source map: an older ledger that listed one loses it', () => {
      const { ledger, remove } = planRetention({
        history: [
          {
            entry: 'assets/index-A.js',
            replacedAt: null,
            files: ['assets/index-A.js', 'assets/index-A.js.map'],
          },
        ],
        // A build without CRM_SOURCEMAP names no map.
        current: ['assets/index-B.js'],
        entry: 'assets/index-B.js',
        onDisk: disk([
          'assets/index-A.js',
          'assets/index-A.js.map',
          'assets/index-B.js',
        ]),
        now,
      })
      expect(remove).toEqual(['assets/index-A.js.map'])
      expect(ledger[1].files).toEqual(['assets/index-A.js'])
      expect(
        ledger.flatMap((b) => b.files).some((f) => f.endsWith('.map')),
      ).toBe(false)
    })

    it('a build with maps on keeps its own and ledgers none', () => {
      const { ledger, remove } = planRetention({
        history: [],
        current: ['assets/index-B.js', 'assets/index-B.js.map'],
        entry: 'assets/index-B.js',
        onDisk: disk(['assets/index-B.js', 'assets/index-B.js.map']),
        now,
      })
      expect(remove).toEqual([])
      expect(ledger[0].files).toEqual(['assets/index-B.js'])
    })
  })
})

describe('versionJson', () => {
  const MAIN = '/app/frontend/src/main.js'

  const chunk = (fileName, moduleIds, extra = {}) => ({
    type: 'chunk',
    fileName,
    moduleIds,
    isEntry: false,
    ...extra,
  })

  function emitted(bundle) {
    const files = []
    const context = {
      emitFile: (file) => files.push(file),
      error: (message) => {
        throw new Error(message)
      },
    }
    versionJson(MAIN).generateBundle.call(context, {}, bundle)
    return JSON.parse(files.find((f) => f.fileName === 'version.json').source)
  }

  describe('version.json', () => {
    it('names the entry chunk when it holds main.js', () => {
      const bundle = {
        'assets/index-A.js': chunk('assets/index-A.js', [MAIN], {
          isEntry: true,
        }),
        'assets/Hoy-A.js': chunk('assets/Hoy-A.js', ['/app/src/pages/Hoy.vue']),
      }
      expect(emitted(bundle)).toEqual({ entry: 'assets/index-A.js' })
    })

    it('names the chunk main.js runs from when the entry is a facade', () => {
      const bundle = {
        'assets/index-B.js': chunk('assets/index-B.js', [], { isEntry: true }),
        'assets/frontend-B.js': chunk('assets/frontend-B.js', [
          '/app/frontend/node_modules/vue/index.js',
          MAIN,
        ]),
        'assets/index-B.css': { type: 'asset', fileName: 'assets/index-B.css' },
      }
      expect(emitted(bundle)).toEqual({ entry: 'assets/frontend-B.js' })
    })

    it('fails the build when no chunk holds main.js', () => {
      const bundle = {
        'assets/index-C.js': chunk('assets/index-C.js', [], { isEntry: true }),
      }
      expect(() => emitted(bundle)).toThrow(/main\.js is in no output chunk/)
    })
  })
})

// Install nudge: visit counting (one per calendar day), the ≥3-visit bar,
// permanent dismissal, and the standalone-app skip. Module has window listeners
// → fresh import per scenario.
describe('installNudge', () => {
  async function fresh({ standalone = false } = {}) {
    vi.resetModules()
    localStorage.clear()
    window.matchMedia = vi.fn(() => ({ matches: standalone }))
    return await import('@/composables/installNudge')
  }

  function fireInstallable() {
    const e = new Event('beforeinstallprompt')
    e.preventDefault = vi.fn()
    e.prompt = vi.fn()
    e.userChoice = Promise.resolve({ outcome: 'accepted' })
    window.dispatchEvent(e)
    return e
  }

  describe('installNudge', () => {
    beforeEach(() => localStorage.clear())

    it('counts one visit per calendar day, not per reload', async () => {
      let m = await fresh()
      m.initInstallNudge()
      m = await fresh() // same day reload — must not increment
      // preserve the same-day stamp across the fresh() localStorage.clear()
      localStorage.setItem('doco-install-last-visit', new Date().toDateString())
      localStorage.setItem('doco-install-visits', '1')
      m.initInstallNudge()
      expect(localStorage.getItem('doco-install-visits')).toBe('1')
    })

    it('stays hidden below the visit bar even when installable', async () => {
      const m = await fresh()
      localStorage.setItem('doco-install-visits', '1')
      localStorage.setItem('doco-install-last-visit', new Date().toDateString())
      m.initInstallNudge()
      fireInstallable()
      expect(m.installNudgeVisible.value).toBe(false)
    })

    it('shows once installable and past the visit bar', async () => {
      const m = await fresh()
      localStorage.setItem('doco-install-visits', '5')
      localStorage.setItem('doco-install-last-visit', new Date().toDateString())
      m.initInstallNudge()
      const e = fireInstallable()
      expect(e.preventDefault).toHaveBeenCalled() // suppresses Chrome's mini-infobar
      expect(m.installNudgeVisible.value).toBe(true)
    })

    it('accept prompts the deferred event and hides the banner', async () => {
      const m = await fresh()
      localStorage.setItem('doco-install-visits', '5')
      localStorage.setItem('doco-install-last-visit', new Date().toDateString())
      m.initInstallNudge()
      const e = fireInstallable()
      await m.acceptInstall()
      expect(e.prompt).toHaveBeenCalled()
      expect(m.installNudgeVisible.value).toBe(false)
    })

    it('dismissal is permanent — later inits never re-arm', async () => {
      let m = await fresh()
      localStorage.setItem('doco-install-visits', '5')
      localStorage.setItem('doco-install-last-visit', new Date().toDateString())
      m.initInstallNudge()
      fireInstallable()
      m.dismissInstallNudge()
      expect(localStorage.getItem('doco-install-dismissed')).toBe('1')
      // fresh module, same storage (minus the clear) → simulate by re-setting flag
      const dismissed = localStorage.getItem('doco-install-dismissed')
      m = await fresh()
      localStorage.setItem('doco-install-dismissed', dismissed)
      localStorage.setItem('doco-install-visits', '9')
      m.initInstallNudge()
      fireInstallable()
      expect(m.installNudgeVisible.value).toBe(false)
    })

    it('never arms inside an installed (standalone) app', async () => {
      const m = await fresh({ standalone: true })
      localStorage.setItem('doco-install-visits', '9')
      m.initInstallNudge()
      fireInstallable()
      expect(m.installNudgeVisible.value).toBe(false)
    })
  })
})

// Notification-ping decisions.
describe('pingLogic', () => {
  const T = 1_000_000

  describe('pingLogic', () => {
    it('pings when unread count rises and no recent self-send', () => {
      expect(shouldPingWa(3, 2, T - 10_000, T)).toBe(true)
    })

    it('never pings on equal or falling unread (status echoes, reads)', () => {
      expect(shouldPingWa(2, 2, T - 10_000, T)).toBe(false)
      expect(shouldPingWa(1, 2, T - 10_000, T)).toBe(false)
    })

    it('suppresses within the self-send window (own outbound echo)', () => {
      expect(shouldPingWa(3, 2, T - (SELF_SEND_WINDOW_MS - 1), T)).toBe(false)
      expect(shouldPingWa(3, 2, T - (SELF_SEND_WINDOW_MS + 1), T)).toBe(true)
    })

    it('messenger pings only on Incoming outside the window', () => {
      expect(shouldPingMessenger('Incoming', T - 10_000, T)).toBe(true)
      expect(shouldPingMessenger('Outgoing', T - 10_000, T)).toBe(false)
      expect(shouldPingMessenger('Incoming', T - 1000, T)).toBe(false)
      expect(shouldPingMessenger(undefined, T - 10_000, T)).toBe(false)
    })

    it('recentSelfSend boundary is inclusive', () => {
      expect(recentSelfSend(T - SELF_SEND_WINDOW_MS, T)).toBe(true)
    })
  })
})
