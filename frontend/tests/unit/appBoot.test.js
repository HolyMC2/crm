import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick } from 'vue'
import {
  AVATAR_CLASSES,
  avatarClass,
  avatarColor,
  gradeFill,
} from '@/composables/crmFormat'
import MobileRecordCard from '@/components/doco/MobileRecordCard.vue'
import GitHubIcon from '@/components/Icons/GitHubIcon.vue'
import InstagramIcon from '@/components/Icons/InstagramIcon.vue'
import AboutModal from '@/components/Modals/AboutModal.vue'
import CommentWorkspace from '@/components/doco/inbox/CommentWorkspace.vue'
import DashboardItem from '@/components/Dashboard/DashboardItem.vue'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      avatarClass: () => ({
        Dropdown: {
          setup:
            (_, { slots }) =>
            () =>
              slots.default?.(),
        },
      }),
      brandIcons: async () => {
        const { reactive } = await import('vue')
        return {
          toast: { success: vi.fn(), error: vi.fn() },
          createResource: ({ url }) => {
            const resource = reactive({
              data: null,
              loading: false,
              submit: vi.fn(async () => {
                resource.data = url.endsWith('get_post_preview')
                  ? { channel: fixture.channel, comments: 0 }
                  : { comments: [], has_more: false }
                return resource.data
              }),
            })
            return resource
          },
        }
      },
      bootstrapSocket: async () => {
        // Exercise the pinned plugin's real option defaults and socket initializer.
        const { default: FrappeUI } = await import(
          '../../node_modules/frappe-ui/src/utils/plugin'
        )
        const component = { render: () => null }
        return {
          FrappeUI,
          Button: component,
          TextInput: component,
          FormControl: component,
          ErrorMessage: component,
          Dialog: component,
          Alert: component,
          Badge: component,
          setConfig: fixture2.setConfig,
          frappeRequest: fixture2.request,
          getCachedResource: fixture2.cachedResource,
          getCachedListResource: fixture2.cachedList,
        }
      },
      crmCapabilities: () => ({
        call: (...args) => {
          h2.calls++
          return h2.behavior(...args)
        },
      }),
      dashboardUnavailable: () => ({
        Tooltip: {
          render() {
            return this.$slots.default()
          },
        },
      }),
    },
    importOriginal,
  ),
)

const fixture = vi.hoisted(() => ({ channel: 'FB' }))

vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})

vi.mock('@/composables/inbox', async () => {
  const { ref } = await import('vue')
  return {
    activeCommentPost: ref('synthetic-post'),
    catalogOpen: ref(false),
    mobileBack: vi.fn(),
    replyComment: vi.fn(),
    convertCommentToLead: vi.fn(),
    hideComment: vi.fn(),
    openMessengerForPsid: vi.fn(),
    openCatalog: vi.fn(),
    timeAgo: vi.fn(),
  }
})

vi.mock('@/components/doco/social/FbPostCard.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/components/doco/inbox/CannedReplyPicker.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/components/doco/inbox/CatalogPicker.vue', () => ({
  default: { render: () => null },
}))

const fixture2 = vi.hoisted(() => ({
  sockets: [],
  roots: [],
  mountedSockets: [],
  request: vi.fn(),
  setConfig: vi.fn(),
  cachedResource: vi.fn(),
  cachedList: vi.fn(),
  pushNavigation: vi.fn(),
  dialog: vi.fn(),
  // main.js registers the dictionary guard and loads the whole dictionary
  // once the first route is in (utils/translationsReady.js).
  router: {
    install: vi.fn(),
    beforeEach: vi.fn(),
    isReady: vi.fn(() => Promise.resolve()),
  },
  translation: { install: vi.fn() },
  sprite: '<svg></svg>',
  startupTelemetry: vi.fn(),
  resources: { install: vi.fn() },
}))

// The resource plugin imports extensionless JavaScript that Node cannot load
// when Vitest externalizes dependencies. Verify its real parent delegation;
// resource behavior itself is outside this bootstrap test.
vi.mock('../../node_modules/frappe-ui/src/resources/plugin', () => ({
  default: fixture2.resources,
}))

vi.mock('socket.io-client', () => ({
  io: vi.fn((url, options) => {
    const socket = {
      url,
      options,
      on: vi.fn(),
      connect: vi.fn(),
      io: { on: vi.fn() },
    }
    fixture2.sockets.push(socket)
    return socket
  }),
}))

vi.mock('@/utils/startupTelemetry', () => ({
  installTelemetry: fixture2.startupTelemetry,
}))

vi.mock('@/utils/silentUpdate', () => ({ installSilentUpdate: () => null }))

vi.mock('lucide-static/sprite.svg?raw', () => ({ default: fixture2.sprite }))

vi.mock('@/router', () => ({ default: fixture2.router }))

vi.mock('@/translation', () => ({
  default: fixture2.translation,
  dictionaryRevision: { value: 0 },
  noteMisses: vi.fn(),
  takeMisses: vi.fn(() => null),
}))

vi.mock('@/utils/dialogs', () => ({ createDialog: fixture2.dialog }))

vi.mock('@/utils/pushNavigate', () => ({
  listenForPushNavigation: fixture2.pushNavigation,
}))

vi.mock('@/App.vue', async () => {
  const { getCurrentInstance, h } = await import('vue')
  return {
    default: {
      setup() {
        const root = getCurrentInstance()
        fixture2.roots.push(root)
        fixture2.mountedSockets.push(root.proxy.$socket)
        return () => h('div', 'CRM bootstrap fixture')
      },
    },
  }
})

// `call` routes through a swappable plain behavior fn (NOT a vi.fn returning
// rejections — vitest-4 false-unhandled trap, see outbox.test.js).
const h2 = vi.hoisted(() => ({ behavior: async () => ({}), calls: 0 }))

vi.mock('frappe-ui/charts', async () => {
  const { h } = await import('vue')
  const chart = {
    render() {
      return h('span', { 'data-chart': '' })
    },
  }
  return {
    NumberCard: {
      props: ['value'],
      render() {
        return h('span', { 'data-chart': '' }, String(this.value))
      },
    },
    BarChart: chart,
    LineChart: chart,
    DonutChart: chart,
  }
})

// Avatar colours as theme token classes (MobileRecordCard): a name always gets
// the same pair, from the same small palette the inline-style helper uses.
describe('avatarClass', () => {
  beforeAll(() => useStubs('avatarClass'))

  const NAMES = ['Ana López', 'Bruno', 'Carla Díaz', 'Taller Centro', '?', '']

  describe('avatarClass', () => {
    it('is deterministic and always from the token palette', () => {
      for (const name of NAMES) {
        expect(avatarClass(name)).toBe(avatarClass(name))
        expect(AVATAR_CLASSES).toContain(avatarClass(name))
      }
    })

    it('picks the same palette slot as avatarColor', () => {
      for (const name of NAMES) {
        const i = AVATAR_CLASSES.indexOf(avatarClass(name))
        const [bg, ink] = avatarColor(name)
        expect(AVATAR_CLASSES[i]).toBe(
          `bg-${bg.slice(6, -1)} text-${ink.slice(6, -1)}`,
        )
      }
    })

    it('gives every name the same neutral circle', () => {
      const used = new Set(
        Array.from({ length: 40 }, (_, i) => avatarClass(`Cliente ${i}`)),
      )
      expect([...used]).toEqual(['bg-surface-gray-2 text-ink-gray-7'])
    })

    it('uses theme token classes only, never a raw colour', () => {
      for (const cls of AVATAR_CLASSES)
        expect(cls).toMatch(/^bg-surface-[a-z]+-\d+ text-ink-[a-z]+-\d+$/)
    })
  })

  describe('gradeFill', () => {
    it('grade A is the shop accent with its own ink, never white', () => {
      expect(gradeFill('A')).toBe(
        'background:var(--muelle-accent);color:var(--muelle-accent-ink)',
      )
    })

    it('the fixed grades keep white, and an unknown grade is gray', () => {
      expect(gradeFill('B')).toBe('background:#2f6fed;color:#ffffff')
      expect(gradeFill('Z')).toBe('background:#9aa2ae;color:#ffffff')
    })
  })

  describe('MobileRecordCard avatar', () => {
    const apps = []
    afterEach(() => apps.splice(0).forEach((a) => a.unmount()))

    it('renders the token class and no inline colour style', async () => {
      const el = document.createElement('div')
      document.body.appendChild(el)
      const app = createApp({
        render: () => h(MobileRecordCard, { title: 'Ana López' }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      apps.push(app)
      await nextTick()
      const avatar = el.querySelector('[aria-hidden="true"]')
      expect(avatar.className).toContain(avatarClass('Ana López'))
      expect(avatar.getAttribute('style') || '').not.toMatch(/background|color/)
      expect(avatar.textContent.trim()).toBe('AL')
    })
  })
})

describe('brandIcons', () => {
  beforeAll(() => useStubs('brandIcons'))

  const cleanups = []

  afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

  const DialogBody = (_, { slots }) => h('section', slots.default?.())

  DialogBody.props = { open: Boolean, size: String }

  function mount(component, props = {}) {
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    // eslint-disable-next-line vue/no-reserved-component-names -- Match Frappe UI's global component name.
    app.component('Dialog', DialogBody)
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    return el
  }

  function expectDecorative(svg) {
    expect(svg).not.toBeNull()
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('focusable')).toBe('false')
    expect(svg.querySelector('path')).not.toBeNull()
    expect(svg.hasAttribute('data-lucide-missing')).toBe(false)
  }

  describe('local brand icons in worker surfaces', () => {
    it.each([
      ['GitHub', GitHubIcon],
      ['Instagram', InstagramIcon],
    ])(
      'renders the %s mark with caller sizing and inherited color',
      (_, icon) => {
        const el = mount(icon, { class: 'size-4', style: { color: '#123456' } })
        const svg = el.querySelector('svg')
        expectDecorative(svg)
        expect(svg.getAttribute('viewBox')).toBe('0 0 24 24')
        expect(svg.getAttribute('stroke')).toBe('currentColor')
        expect(svg.classList.contains('size-4')).toBe(true)
        expect(svg.style.color).toBe('#123456')
        expect(el.querySelector('[id]')).toBeNull()
        if (icon === InstagramIcon) {
          expect(svg.querySelector('rect').getAttribute('rx')).toBe('5')
          expect(svg.querySelector('line')).not.toBeNull()
        } else {
          expect(svg.querySelector('path').getAttribute('d')).toMatch(/^M9 19/)
        }
      },
    )

    it('renders the GitHub mark beside the existing named repository link', () => {
      const el = mount(AboutModal, { modelValue: true })
      const link = [...el.querySelectorAll('a')].find((node) =>
        node.textContent.includes('GitHub Repository'),
      )
      expect(link.getAttribute('href')).toBe('https://github.com/HolyMC2/crm')
      expect(link.getAttribute('rel')).toBe('noopener noreferrer')
      expectDecorative(link.querySelector('svg'))
      expect(link.querySelector('svg path').getAttribute('d')).toMatch(/^M9 19/)
    })

    it.each([
      ['FB', 'Facebook'],
      ['IG', 'Instagram'],
    ])(
      'renders the %s comment header mark with its visible label',
      async (channel, label) => {
        fixture.channel = channel
        const el = mount(CommentWorkspace)
        await nextTick()
        expect(el.textContent).toContain(`Publicación de ${label}`)
        expect(el.textContent).toContain('Sin comentarios')
        const svg = el.querySelector('svg')
        expectDecorative(svg)
        if (channel === 'IG') {
          expect(svg.querySelector('rect').getAttribute('rx')).toBe('5')
        } else {
          // The existing local Facebook asset, not an unavailable Lucide brand.
          expect(svg.querySelector('path[style*="#0866ff"]')).not.toBeNull()
          expect(svg.querySelector('path[style*="#ffffff"]')).not.toBeNull()
        }
      },
    )
  })
})

describe('bootstrapSocket', () => {
  beforeAll(() => useStubs('bootstrapSocket'))

  let listeners

  let priorSite, priorPort, priorApps

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.useFakeTimers()
    fixture2.sockets.length = 0
    fixture2.roots.length = 0
    fixture2.mountedSockets.length = 0
    vi.spyOn(window, 'location', 'get').mockReturnValue({
      protocol: 'http:',
      hostname: 'crm-roadmap.localhost',
      port: '18771',
      pathname: '/crm/inbox',
      reload: vi.fn(),
    })
    priorSite = window.site_name
    priorPort = window.socketio_port
    priorApps = window.installed_apps
    delete window.installed_apps
    document.body.innerHTML = '<div id="app"></div>'
    listeners = vi.spyOn(document, 'addEventListener')
  })

  afterEach(() => {
    fixture2.roots.forEach((root) => root.appContext.app.unmount())
    for (const [name, handler] of listeners.mock.calls) {
      if (name === 'visibilitychange')
        document.removeEventListener(name, handler)
    }
    document
      .querySelectorAll('script[src*="printing_runtime.js"]')
      .forEach((el) => el.remove())
    document.body.innerHTML = ''
    window.site_name = priorSite
    window.socketio_port = priorPort
    window.installed_apps = priorApps
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  function expectCanonicalSocket() {
    expect(fixture2.sockets).toHaveLength(1)
    const socket = fixture2.sockets[0]
    expect(socket.url).toBe(
      'http://crm-roadmap.localhost:18060/crm-roadmap.localhost',
    )
    expect(socket.options).toEqual({
      withCredentials: true,
      reconnectionDelayMax: 30000,
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      autoConnect: false,
    })
    // The handshake waits for the first screen (main.js connectAfterFirstRoute).
    expect(socket.connect).not.toHaveBeenCalled()
    const root = fixture2.roots[0]
    expect(root.proxy.$socket).toBe(socket)
    expect(fixture2.mountedSockets).toEqual([socket])
    // 1.0: no $call global and no v1 `resources` option API unless asked for.
    expect(fixture2.resources.install).not.toHaveBeenCalled()
    expect(root.proxy.$dialog).toBe(fixture2.dialog)
    expect(Object.keys(root.appContext.components)).toEqual([
      'Button',
      'TextInput',
      'FormControl',
      'ErrorMessage',
      'Dialog',
      'Alert',
      'Badge',
    ])
    expect(fixture2.setConfig).toHaveBeenCalledWith(
      'resourceFetcher',
      fixture2.request,
    )
    expect(fixture2.pushNavigation).toHaveBeenCalledWith(fixture2.router)
    // Telemetry asks boot_config after the first route, not during its load.
    expect(fixture2.startupTelemetry).not.toHaveBeenCalled()
    for (const plugin of [fixture2.router, fixture2.translation]) {
      expect(plugin.install).toHaveBeenCalledOnce()
    }
    // The lucide sprite is deferred to idle / first Icon.vue use (first-load budget).
    expect(document.getElementById('lucide-sprite')).toBeNull()
    return socket
  }

  const printRuntimeUrl = '/assets/doco/js/printing_runtime.js?v=20260926a'

  const printingScripts = () =>
    document.querySelectorAll(
      'script[src*="/assets/doco/js/printing_runtime.js"]',
    )

  describe('CRM socket bootstrap ownership', () => {
    it.each([
      [
        'https:',
        '18062',
        18062,
        'https://crm-roadmap.localhost:18062/crm-roadmap.localhost',
      ],
      [
        'https:',
        '',
        9000,
        'https://crm-roadmap.localhost/crm-roadmap.localhost',
      ],
      ['http:', '', 9000, 'http://crm-roadmap.localhost/crm-roadmap.localhost'],
      [
        'http:',
        '5173',
        9000,
        'http://crm-roadmap.localhost:9000/crm-roadmap.localhost',
      ],
      [
        'http:',
        '5173',
        undefined,
        'http://crm-roadmap.localhost:9000/crm-roadmap.localhost',
      ],
    ])(
      'uses the page protocol %s with page port %s and boot port %s',
      async (protocol, port, socketPort, expected) => {
        vi.spyOn(window, 'location', 'get').mockReturnValue({
          protocol,
          hostname: 'crm-roadmap.localhost',
          port,
        })
        window.site_name = 'crm-roadmap.localhost'
        window.socketio_port = socketPort
        const { initSocket } = await import('@/socket')
        const socket = initSocket()
        expect(socket.url).toBe(expected)
        expect(fixture2.sockets).toEqual([socket])
        expect(socket.options).toEqual({
          withCredentials: true,
          reconnectionDelayMax: 30000,
          transports: ['websocket', 'polling'],
          tryAllTransports: true,
          autoConnect: false,
        })
      },
    )

    it('starts only the boot-aware CRM socket in production, preserving plugin services', async () => {
      vi.stubEnv('DEV', false)
      window.site_name = 'crm-roadmap.localhost'
      window.socketio_port = 18060
      window.installed_apps = ['frappe', 'crm']
      await import('@/main')
      expectCanonicalSocket()
      expect(fixture2.request).not.toHaveBeenCalled()
      expect(printingScripts()).toHaveLength(0)
    })

    it.each([
      ['standalone', ['frappe', 'crm'], 0],
      ['Doco', ['frappe', 'crm', 'doco'], 1],
    ])(
      'waits for %s development boot before sockets, printing or consumers',
      async (_, installedApps, scripts) => {
        vi.stubEnv('DEV', true)
        delete window.site_name
        delete window.socketio_port
        let resolveBoot
        fixture2.request.mockReturnValueOnce(
          new Promise((resolve) => {
            resolveBoot = resolve
          }),
        )
        await import('@/main')
        // The dev boot is path-aware: Contactos routes get the neutral boot.
        expect(fixture2.request).toHaveBeenCalledWith({
          url: '/api/method/crm.www.crm.get_shell_context_for_dev',
          params: { path: '/crm/inbox' },
        })
        expect(fixture2.sockets).toHaveLength(0)
        expect(fixture2.roots).toHaveLength(0)
        expect(printingScripts()).toHaveLength(0)
        resolveBoot({
          site_name: 'crm-roadmap.localhost',
          socketio_port: 18060,
          installed_apps: installedApps,
        })
        // The guest fallback (.catch) adds promise hops before mounting.
        for (let i = 0; i < 3; i++) await Promise.resolve()
        expectCanonicalSocket()
        expect(printingScripts()).toHaveLength(scripts)
      },
    )

    it('loads the unchanged printing runtime once for an installed Doco owner', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'requestIdleCallback'] })
      vi.stubEnv('DEV', false)
      window.site_name = 'crm-roadmap.localhost'
      window.socketio_port = 18060
      window.installed_apps = ['frappe', 'crm', 'doco']
      await import('@/main')
      expectCanonicalSocket()
      // It starts after the first route, not during its load.
      expect(printingScripts()).toHaveLength(0)
      await vi.advanceTimersByTimeAsync(20000)
      vi.useRealTimers()
      expect(printingScripts()).toHaveLength(1)
      expect(printingScripts()[0].getAttribute('src')).toBe(printRuntimeUrl)
    })

    it('installs telemetry once the first route is up', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'requestIdleCallback'] })
      vi.stubEnv('DEV', false)
      window.site_name = 'crm-roadmap.localhost'
      window.socketio_port = 18060
      window.installed_apps = ['frappe', 'crm']
      await import('@/main')
      const root = fixture2.roots[0]
      expect(fixture2.startupTelemetry).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(20000)
      vi.useRealTimers()
      expect(fixture2.startupTelemetry).toHaveBeenCalledExactlyOnceWith(
        root.appContext.app,
      )
    })

    it.each(['relative', 'absolute'])(
      'preserves an existing %s printing script without duplicating it',
      async (kind) => {
        vi.stubEnv('DEV', false)
        window.site_name = 'crm-roadmap.localhost'
        window.socketio_port = 18060
        window.installed_apps = ['frappe', 'crm', 'doco']
        const script = document.createElement('script')
        script.src =
          kind === 'absolute'
            ? new URL(printRuntimeUrl, document.baseURI).href
            : printRuntimeUrl
        document.head.append(script)
        await import('@/main')
        expectCanonicalSocket()
        expect(printingScripts()).toHaveLength(1)
        expect(printingScripts()[0]).toBe(script)
      },
    )

    it.each([undefined, 'doco'])(
      'keeps optional printing unloaded for absent or malformed boot apps (%s)',
      async (apps) => {
        vi.stubEnv('DEV', false)
        window.site_name = 'crm-roadmap.localhost'
        window.socketio_port = 18060
        window.installed_apps = apps
        await import('@/main')
        expectCanonicalSocket()
        expect(printingScripts()).toHaveLength(0)
      },
    )

    it('retains resource refresh and reconnect recovery on the published socket', async () => {
      vi.stubEnv('DEV', false)
      window.site_name = 'crm-roadmap.localhost'
      window.socketio_port = 18060
      const cached = { reload: vi.fn() }
      fixture2.cachedResource.mockReturnValue(cached)
      await import('@/main')
      const socket = expectCanonicalSocket()
      const handlers = Object.fromEntries(socket.on.mock.calls)
      handlers.refetch_resource({ cache_key: 'synthetic-resource' })
      expect(fixture2.cachedResource).toHaveBeenCalledWith('synthetic-resource')
      expect(cached.reload).toHaveBeenCalledOnce()
      const dispatch = vi.spyOn(window, 'dispatchEvent')
      handlers.disconnect()
      socket.io.on.mock.calls.find(([event]) => event === 'reconnect')[1]()
      expect(dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'socket:reconnected' }),
      )
      // socket.io's own reconnect already announced it: its `connect` is quiet.
      dispatch.mockClear()
      handlers.connect()
      expect(dispatch).not.toHaveBeenCalled()
      // The shell's «Reconectar» opens a new connection, with no `reconnect`.
      handlers.disconnect()
      handlers.connect()
      expect(dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'socket:reconnected' }),
      )
    })
  })
})

// Installed-app capability source + shell route gates (utils/crmCapabilities.js):
// boot-provided vs fetched lists, present / missing / unknown semantics, and the
// native fallbacks the router and nav rail apply without doco_marketing.
describe('crmCapabilities', () => {
  beforeAll(() => useStubs('crmCapabilities'))

  const WITH_ADDON = ['frappe', 'erpnext', 'crm', 'doco_marketing']

  const DEMO_SITE = [
    'frappe',
    'erpnext',
    'doco',
    'posawesome',
    'crm',
    'print_designer',
  ]

  async function fresh({ boot, apps } = {}) {
    vi.resetModules()
    delete window.installed_apps
    if (boot) window.installed_apps = boot
    h2.calls = 0
    h2.behavior = async () => (apps ? { installed_apps: apps } : {})
    return await import('@/utils/crmCapabilities')
  }

  describe('crmCapabilities: source', () => {
    beforeEach(() => delete window.installed_apps)
    afterEach(() => vi.useRealTimers())

    it('bounds a stalled lookup and ignores its late successful answer', async () => {
      const m = await fresh()
      vi.useFakeTimers()
      let finish
      h2.behavior = () =>
        new Promise((resolve) => {
          finish = resolve
        })
      const waiting = m.loadCapabilities()
      await vi.advanceTimersByTimeAsync(m.CAPABILITIES_TIMEOUT_MS)
      await waiting
      expect(m.capabilitiesState.value).toBe('unknown')
      expect(m.gateRoute({ name: 'Home' })).toEqual({ name: 'Hoy' })
      finish({ installed_apps: WITH_ADDON })
      await Promise.resolve()
      expect(m.hasApp('doco_marketing')).toBe(false)
    })

    it('starts pending; nothing counts as present before the answer lands', async () => {
      const m = await fresh({ apps: WITH_ADDON })
      expect(m.capabilitiesState.value).toBe('pending')
      expect(m.appState('doco_marketing')).toBe('pending')
      expect(m.hasApp('doco_marketing')).toBe(false)
      expect(m.addonAvailable.value).toBe(false)
    })

    it('uses the boot-exported list when present, without a round-trip', async () => {
      const m = await fresh({ boot: WITH_ADDON })
      await m.loadCapabilities()
      expect(h2.calls).toBe(0)
      expect(m.capabilitiesState.value).toBe('resolved')
      expect(m.hasApp('doco_marketing')).toBe(true)
      expect(m.hasApp('taller')).toBe(false)
    })

    it('fetches once and reports present / missing from the site list', async () => {
      const m = await fresh({ apps: DEMO_SITE })
      await Promise.all([m.loadCapabilities(), m.loadCapabilities()])
      await m.loadCapabilities()
      expect(h2.calls).toBe(1)
      expect(m.appState('doco_marketing')).toBe('missing')
      expect(m.appState('posawesome')).toBe('present')
      expect(m.addonAvailable.value).toBe(false)
    })

    it('calls the capabilities endpoint by name', async () => {
      const m = await fresh({ apps: WITH_ADDON })
      let url = null
      h2.behavior = async (u) => {
        url = u
        return { installed_apps: WITH_ADDON }
      }
      await m.loadCapabilities()
      expect(url).toBe(m.CAPABILITIES_URL)
      expect(m.addonAvailable.value).toBe(true)
    })

    it('a failed lookup is unknown (never present) and the next call retries', async () => {
      const m = await fresh()
      h2.behavior = async () => {
        throw new Error('boom')
      }
      await m.loadCapabilities()
      expect(m.capabilitiesState.value).toBe('unknown')
      expect(m.appState('doco_marketing')).toBe('unknown')
      expect(m.hasApp('doco_marketing')).toBe(false)
      h2.behavior = async () => ({ installed_apps: WITH_ADDON })
      await m.loadCapabilities()
      expect(h2.calls).toBe(2)
      expect(m.hasApp('doco_marketing')).toBe(true)
    })

    it('a malformed answer is unknown, not an empty site', async () => {
      const m = await fresh()
      h2.behavior = async () => ({ installed_apps: 'doco_marketing' })
      await m.loadCapabilities()
      expect(m.appState('doco_marketing')).toBe('unknown')
      expect(m.hasApp('doco_marketing')).toBe(false)
    })
  })

  describe('crmCapabilities: route gates', () => {
    it('preserves native saved-view filters when redirecting a custom list', async () => {
      const m = await fresh({ boot: DEMO_SITE })
      await m.loadCapabilities()
      expect(
        m.gateRoute({ name: 'Deals List', query: { view: 'My deals' } }),
      ).toEqual({
        name: 'Deals',
        query: { view: 'My deals' },
      })
    })
    it('with the addon: Home lands on Hoy and every surface proceeds', async () => {
      const m = await fresh({ boot: WITH_ADDON })
      await m.loadCapabilities()
      expect(m.gateRoute({ name: 'Home' })).toEqual({ name: 'Hoy' })
      for (const name of Object.keys(m.GATED_ROUTES)) {
        expect(m.gateRoute({ name, params: { dealId: 'D-1' } })).toBeNull()
      }
    })

    it('without the addon: Home lands on Hoy too', async () => {
      const m = await fresh({ boot: DEMO_SITE })
      await m.loadCapabilities()
      expect(m.gateRoute({ name: 'Home' })).toEqual({ name: 'Hoy' })
    })

    // The desktop rail's Ventas tile is /ventas: it must open Ventas, not Hoy.
    it('Ventas opens the Inbox, or the native Leads list without the addon', async () => {
      const withAddon = await fresh({ boot: WITH_ADDON })
      await withAddon.loadCapabilities()
      expect(withAddon.gateRoute({ name: 'Ventas' })).toEqual({ name: 'Inbox' })
      const demo = await fresh({ boot: DEMO_SITE })
      await demo.loadCapabilities()
      expect(demo.gateRoute({ name: 'Ventas' })).toEqual({ name: 'Leads' })
    })

    it('without the addon: custom lists fall back to the upstream list routes', async () => {
      const m = await fresh({ boot: DEMO_SITE })
      await m.loadCapabilities()
      expect(m.gateRoute({ name: 'Deals List' })).toEqual({ name: 'Deals' })
      expect(m.gateRoute({ name: 'Tasks List' })).toEqual({ name: 'Tasks' })
      expect(m.gateRoute({ name: 'Calls List' })).toEqual({ name: 'Call Logs' })
    })

    it('without the addon: Deal 360 keeps the record and opens the upstream Deal page', async () => {
      const m = await fresh({ boot: DEMO_SITE })
      await m.loadCapabilities()
      expect(
        m.gateRoute({ name: 'Deal 360', params: { dealId: 'CRM-DEAL-7' } }),
      ).toEqual({
        name: 'Deal',
        params: { dealId: 'CRM-DEAL-7' },
      })
    })

    it('without the addon: addon-only surfaces go Home; native routes are untouched', async () => {
      const m = await fresh({ boot: DEMO_SITE })
      await m.loadCapabilities()
      for (const name of [
        'Campaigns',
        'Chatflows',
        'Social',
        'Score Rules',
        'Webshop',
        'WhatsApp Queue',
      ]) {
        expect(m.gateRoute({ name })).toEqual({ name: 'Home' })
        expect(m.isAddonOnlyRoute(name)).toBe(true)
      }
      for (const name of [
        'Inbox',
        'Leads',
        'Deals',
        'Deal',
        'Lead',
        'Contacts',
        'Organizations',
        'Notes',
        'Tasks',
        'Call Logs',
        'Calendar',
        'Dashboard',
        'Workload',
        'Reports',
        'Pipeline Analysis',
        'Notifications',
      ]) {
        expect(m.gateRoute({ name })).toBeNull()
        expect(m.isAddonOnlyRoute(name)).toBe(false)
      }
    })

    it('unknown availability gates like missing: native pages, never the addon ones', async () => {
      const m = await fresh()
      h2.behavior = async () => {
        throw new Error('boom')
      }
      await m.loadCapabilities()
      expect(m.gateRoute({ name: 'Home' })).toEqual({ name: 'Hoy' })
      expect(m.gateRoute({ name: 'Deals List' })).toEqual({ name: 'Deals' })
      expect(m.gateRoute({ name: 'Inbox' })).toBeNull()
    })

    it('accepts an explicit availability answer (router/tests decoupled from state)', async () => {
      const m = await fresh()
      expect(m.gateRoute({ name: 'Inbox' }, true)).toBeNull()
      expect(m.gateRoute({ name: 'Inbox' }, false)).toBeNull()
    })
  })

  describe('crmCapabilities: navigation visibility', () => {
    it('hides addon-only entries without the addon, keeps entries with a native fallback', async () => {
      const m = await fresh({ boot: DEMO_SITE })
      await m.loadCapabilities()
      expect(m.navItemVisible('Inbox')).toBe(true)
      expect(m.navItemVisible('Campaigns')).toBe(false)
      expect(m.navItemVisible('Score Rules')).toBe(false)
      expect(m.navItemVisible('Prospectos')).toBe(true)
      expect(m.navItemVisible('Calls List')).toBe(true)
      expect(m.navItemVisible('Dashboard')).toBe(true)
      expect(m.navItemVisible('Calendar')).toBe(true)
    })

    it('shows everything with the addon, and hides addon-only entries while pending', async () => {
      const m = await fresh({ apps: WITH_ADDON })
      expect(m.navItemVisible('Inbox')).toBe(true) // native Inbox is available even while addon state is pending
      expect(m.navItemVisible('Prospectos')).toBe(true)
      await m.loadCapabilities()
      expect(m.navItemVisible('Inbox')).toBe(true)
      expect(m.navItemVisible('Score Rules')).toBe(true)
    })
  })
})

describe('dashboardUnavailable', () => {
  beforeAll(() => useStubs('dashboardUnavailable'))

  describe('dashboard metric availability', () => {
    const mounted = []
    afterEach(() => {
      mounted.splice(0).forEach(({ app, el }) => {
        app.unmount()
        el.remove()
      })
    })
    const render = (data) => {
      const el = document.createElement('div')
      document.body.appendChild(el)
      const app = createApp(DashboardItem, {
        index: 0,
        item: { type: 'number_chart', data },
      })
      app.config.globalProperties.__ = (text) => text
      app.mount(el)
      mounted.push({ app, el })
      return el
    }

    it('does not render a denied or absent metric as a zero chart', () => {
      const view = render({
        unavailable: true,
        reason: 'This metric requires record permission.',
      })
      expect(view.querySelector('[role="status"]').textContent).toContain(
        'requires record permission',
      )
      expect(view.querySelector('[data-chart]')).toBeNull()
    })

    it('still renders a real permitted zero', () => {
      const view = render({
        title: 'Deals',
        tooltip: 'Visible deals',
        value: 0,
      })
      expect(view.querySelector('[data-chart]').textContent).toBe('0')
      expect(view.querySelector('[role="status"]')).toBeNull()
    })

    it('keeps missing-rate and commercial-amount definitions visible alongside the chart', () => {
      const view = render({
        value: 252.5,
        metric_note:
          'Open expected amount. Excluded 1 deals with missing exchange rates.',
      })
      expect(view.querySelector('[data-chart]').textContent).toBe('252.5')
      expect(view.querySelector('[role="note"]').textContent).toContain(
        'Excluded 1',
      )
      expect(view.querySelector('[role="note"]').textContent).toContain(
        'Open expected amount',
      )
    })

    it('cuts the note to the tile and opens all of it over the tile on a tap', async () => {
      const view = render({
        value: 252.5,
        metric_note:
          'Open expected amount. Excluded 1 deals with missing exchange rates.',
      })
      const note = view.querySelector('[data-testid="metric-note"]')
      expect(note.className).toContain('truncate')
      expect(note.getAttribute('title')).toContain('Excluded 1')
      expect(note.getAttribute('aria-expanded')).toBe('false')
      note.click()
      await nextTick()
      expect(note.className).not.toContain('truncate')
      expect(note.getAttribute('aria-expanded')).toBe('true')
      expect(view.querySelector('[role="note"]').className).toContain(
        'absolute inset-0',
      )
      note.click()
      await nextTick()
      expect(note.className).toContain('truncate')
    })

    it('does not show a chart or a second note when every rate is unknown', () => {
      const view = render({
        unavailable: true,
        value: 0,
        reason: 'Excluded 2 deals with missing exchange rates.',
        metric_note: 'Open expected amount.',
      })
      expect(view.querySelector('[role="status"]').textContent).toContain(
        'Excluded 2',
      )
      expect(view.querySelector('[data-chart]')).toBeNull()
      expect(view.querySelector('[role="note"]')).toBeNull()
    })
  })
})
