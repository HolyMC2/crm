// Ventas › Canales: the TikTok card (composables/useCanales.js,
// components/canales/TikTokCard.vue, pages/Canales.vue). The server
// (doco_marketing.api.tiktok) is a table of answers; leaving for TikTok is a spy.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { memoryRouter } from './helpers/memoryRouter.js'

const state = vi.hoisted(() => ({
  calls: [],
  answers: {},
  ok: vi.fn(),
  bad: vi.fn(),
  leave: vi.fn(),
  copied: [],
}))

vi.mock('frappe-ui', () => ({
  call: async (url, args) => {
    const method = url.split('.').pop()
    state.calls.push([url, args])
    const answer = state.answers[method]
    if (answer instanceof Error) throw answer
    return typeof answer === 'function' ? answer(args) : answer
  },
  toast: {
    success: (...args) => state.ok(...args),
    error: (...args) => state.bad(...args),
  },
}))
vi.mock('@/composables/useCompras', () => ({
  problemOf: (error) => ({
    kind: error?.exc_type === 'PermissionError' ? 'permission' : 'error',
    detail: error?.messages?.[0] || String(error?.message || ''),
  }),
}))
vi.mock('@/documentos/tools', () => ({
  copyText: async (text) => {
    state.copied.push(text)
    return true
  },
}))
vi.mock('@/composables/useCanales', async (importOriginal) => ({
  ...(await importOriginal()),
  leaveFor: (...args) => state.leave(...args),
}))

import TikTokCard from '@/components/canales/TikTokCard.vue'
import Canales from '@/pages/Canales.vue'
import {
  accountTitle,
  connectLabel,
  connectResult,
  linkTarget,
  needsConnect,
  shopLine,
  stateChip,
  syncLine,
} from '@/composables/useCanales'
import { navItems, routeGroup } from '@/composables/navModel'
import { DESKTOP_ONLY, ventasSection } from '@/composables/ventasSections'
import { gateRoute, isAddonOnlyRoute } from '@/utils/crmCapabilities'
import { routeKey } from '@/utils/routeKey'

const API = 'doco_marketing.api.tiktok'
const NOW = new Date('2026-12-01T12:00:00')

const CENTRO = {
  name: 'TIKTOK-0001',
  label: 'Centro',
  shop: 'Centro',
  enabled: true,
  state: 'connected',
  note: 'Al día',
  username: 'tienda.centro',
  display_name: 'Tienda Centro',
  profile_link: 'https://vm.tiktok.example/abc',
  followers: 1200,
  posts: 40,
  last_sync_at: '2026-12-01 10:00:00',
  synced_posts: 12,
  connected_at: '2026-11-30 09:00:00',
}
const NORTE = {
  ...CENTRO,
  name: 'TIKTOK-0002',
  label: 'Norte',
  shop: 'Norte',
  state: 'reconnect',
  note: 'El permiso de TikTok venció. Presiona «Reconectar».',
  username: '',
  display_name: '',
  profile_link: '',
  last_sync_at: null,
}
const PAGE = {
  available: true,
  enabled: true,
  can_manage: true,
  sync_hours: 12,
  accounts: [CENTRO],
  shops: [{ name: 'Sur', label: 'Sur' }],
}
const EMPTY = { ...PAGE, enabled: false, accounts: [], shops: [] }

let app
let host

const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise((done) => setTimeout(done, 0))
    await nextTick()
  }
}
const $ = (sel) => host.querySelector(sel)
const $$ = (sel) => [...host.querySelectorAll(sel)]
const methods = () => state.calls.map(([url]) => url.replace(`${API}.`, ''))

function mountWith(render, plugins = []) {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render })
  app.config.globalProperties.__ = globalThis.__
  for (const plugin of plugins) app.use(plugin)
  app.mount(host)
}

beforeEach(() => {
  state.calls.length = 0
  state.copied.length = 0
  state.answers = {}
  state.ok.mockReset()
  state.bad.mockReset()
  state.leave.mockReset()
})
afterEach(() => {
  app?.unmount()
  host?.remove()
})

describe('useCanales', () => {
  it('words each state as a chip and names the account by its TikTok user', () => {
    expect(stateChip(CENTRO)).toEqual({ label: 'Connected', tone: 'success' })
    expect(stateChip(NORTE)).toEqual({ label: 'Reconnect', tone: 'warning' })
    expect(stateChip({ state: 'disconnected' }).label).toBe('Disconnected')
    expect(stateChip({ state: 'new' }).label).toBe('Not connected')
    expect(stateChip({ state: '???' }).label).toBe('Not connected')
    expect(accountTitle(CENTRO)).toBe('@tienda.centro')
    expect(accountTitle(NORTE)).toBe('Norte')
    expect(shopLine(CENTRO)).toBe('Centro')
    expect(shopLine(NORTE)).toBe('')
    expect([needsConnect(CENTRO), needsConnect(NORTE)]).toEqual([false, true])
    expect(connectLabel(NORTE)).toBe('Reconnect')
    expect(connectLabel({ state: 'disconnected' })).toBe('Connect')
  })

  it('says what the sync brought, that the first one is on its way, or why it stopped', () => {
    expect(syncLine(CENTRO, NOW)).toBe('12 posts, 1,200 followers, hace 2 h')
    expect(syncLine({ ...CENTRO, last_sync_at: null }, NOW)).toBe(
      'The first posts arrive in a few minutes.',
    )
    expect(syncLine(NORTE, NOW)).toBe(NORTE.note)
    expect(syncLine({ state: 'new' }, NOW)).toBe('')
  })

  it('reads the answer TikTok sent back', () => {
    expect(connectResult('')).toBe(null)
    expect(connectResult('connected')).toEqual({
      ok: true,
      text: 'TikTok connected. Its posts arrive in a few minutes.',
    })
    for (const code of ['denied', 'expired', 'taken', 'failed', 'app_missing'])
      expect(connectResult(code).ok, code).toBe(false)
    expect(connectResult('taken').text).toContain('another branch')
    expect(connectResult('anything')).toEqual(connectResult('failed'))
  })

  it('a connect link starts only what is not a choice', () => {
    expect(linkTarget(EMPTY)).toEqual({})
    expect(linkTarget({ ...EMPTY, shops: PAGE.shops })).toEqual({ shop: 'Sur' })
    expect(linkTarget({ ...PAGE, shops: [] })).toBe(null)
    expect(linkTarget(PAGE)).toEqual({ shop: 'Sur' })
    expect(linkTarget({ ...PAGE, accounts: [NORTE], shops: [] })).toEqual({
      account: 'TIKTOK-0002',
    })
    expect(linkTarget({ ...PAGE, accounts: [CENTRO, NORTE] })).toBe(null)
    expect(linkTarget({ ...PAGE, accounts: [CENTRO, NORTE] }, 'Norte')).toEqual(
      { account: 'TIKTOK-0002' },
    )
    expect(linkTarget({ ...PAGE, accounts: [CENTRO, NORTE] }, 'Sur')).toEqual({
      shop: 'Sur',
    })
    expect(linkTarget(PAGE, 'Centro')).toBe(null)
    expect(linkTarget({ ...EMPTY, available: false })).toBe(null)
    expect(linkTarget({ ...EMPTY, can_manage: false })).toBe(null)
  })
})

describe('TikTokCard', () => {
  const events = []
  function mountCard(overview, extra = {}) {
    events.length = 0
    mountWith(() =>
      h(TikTokCard, {
        overview,
        ...extra,
        onConnect: (target) => events.push(['connect', target]),
        onDisconnect: (name) => events.push(['disconnect', name]),
        onSync: (name) => events.push(['sync', name]),
        onEnable: (on) => events.push(['enable', on]),
        onDrafts: (on) => events.push(['drafts', on]),
      }),
    )
  }

  it('lists a connected account with its sync and the branch left to connect', async () => {
    mountCard(PAGE)
    const row = $('[data-cuenta="TIKTOK-0001"]')
    expect(row.textContent).toContain('@tienda.centro')
    expect(row.textContent).toContain('Connected')
    expect(
      row.querySelector('[data-testid="tiktok-sync"]').textContent,
    ).toMatch(/12 posts, 1,200 followers/)
    expect(row.querySelector('a').getAttribute('href')).toBe(
      CENTRO.profile_link,
    )
    expect($('[data-testid="tiktok-connect-TIKTOK-0001"]')).toBe(null)
    expect($('[data-testid="tiktok-switch"]')).not.toBe(null)
    expect($('[data-sucursal="Sur"]').textContent).toContain('Sur')
    $('[data-testid="tiktok-connect-shop-Sur"]').click()
    $('[data-testid="tiktok-sync-TIKTOK-0001"]').click()
    expect(events).toEqual([
      ['connect', { shop: 'Sur' }],
      ['sync', 'TIKTOK-0001'],
    ])
  })

  it('disconnects on the second tap, in place', async () => {
    mountCard(PAGE)
    $('[data-testid="tiktok-disconnect-TIKTOK-0001"]').click()
    await nextTick()
    expect(events).toEqual([])
    expect($('[data-testid="tiktok-disconnect-TIKTOK-0001"]')).toBe(null)
    const yes = $('[data-testid="tiktok-disconnect-yes-TIKTOK-0001"]')
    expect(yes.textContent).toContain('Disconnect')
    yes.click()
    expect(events).toEqual([['disconnect', 'TIKTOK-0001']])
  })

  it('an expired account says why and offers «Reconnect»', async () => {
    mountCard({ ...PAGE, accounts: [NORTE], shops: [] })
    const row = $('[data-cuenta="TIKTOK-0002"]')
    expect(row.textContent).toContain('Reconnect')
    expect(row.textContent).toContain('El permiso de TikTok venció')
    expect($('[data-testid="tiktok-sync-TIKTOK-0002"]')).toBe(null)
    $('[data-testid="tiktok-connect-TIKTOK-0002"]').click()
    expect(events).toEqual([['connect', { account: 'TIKTOK-0002' }]])
  })

  it('a shop with nothing yet gets one connect and no switch', async () => {
    mountCard(EMPTY)
    expect($('[data-testid="tiktok-switch"]')).toBe(null)
    expect($$('[data-sucursal]').length).toBe(1)
    expect($('[data-sucursal]').textContent).toContain('Your TikTok account')
    $('[data-testid="tiktok-connect-shop-"]').click()
    expect(events).toEqual([['connect', {}]])
  })

  it('the switch reports the new value', async () => {
    mountCard(PAGE)
    $('[data-testid="tiktok-switch"]').click()
    expect(events).toEqual([['enable', false]])
  })

  it("a site without Muelle's TikTok app says so and asks support, never for a key", async () => {
    mountCard({ ...EMPTY, available: false })
    expect($('[data-testid="tiktok-unavailable"]').textContent).toContain(
      'TikTok is not available on your site yet',
    )
    expect($$('[data-sucursal]').length).toBe(0)
    expect($$('input').length).toBe(0)
    $('[data-testid="tiktok-support"]').click()
    await flush()
    expect(state.copied[0]).toContain('turn TikTok on for our site')
    expect(state.ok).toHaveBeenCalledWith('Message copied')
  })

  it('someone who is not a marketing manager reads it and changes nothing', async () => {
    mountCard({ ...PAGE, can_manage: false, shops: [] })
    expect($('[data-testid="tiktok-readonly"]').textContent).toContain(
      'Only a marketing manager connects TikTok.',
    )
    expect($('[data-cuenta="TIKTOK-0001"]').textContent).toContain('Connected')
    expect($('[data-testid="tiktok-switch"]')).toBe(null)
    expect($$('[data-testid^="tiktok-disconnect"]').length).toBe(0)
    expect($$('[data-testid^="tiktok-connect"]').length).toBe(0)
  })

  it('the drafts have their own switch, and an account that lacks the permission asks for it', () => {
    const drafts = { available: true, enabled: false }
    mountCard({ ...PAGE, drafts: { ...drafts, available: false } })
    expect($('[data-testid="tiktok-drafts"]')).toBe(null)
    app.unmount()
    host.remove()
    mountCard({ ...PAGE, drafts })
    expect($('[data-testid="tiktok-needs-drafts"]')).toBe(null)
    $('[data-testid="tiktok-drafts"]').click()
    expect(events).toEqual([['drafts', true]])
    app.unmount()
    host.remove()
    const on = { ...drafts, enabled: true }
    const given = { ...CENTRO, name: 'TIKTOK-0003', can_draft: true }
    mountCard({ ...PAGE, drafts: on, accounts: [CENTRO, given] })
    expect($$('[data-testid="tiktok-needs-drafts"]')).toHaveLength(1)
    expect($('[data-testid="tiktok-permit-TIKTOK-0003"]')).toBe(null)
    $('[data-testid="tiktok-permit-TIKTOK-0001"]').click()
    expect(events).toEqual([['connect', { account: 'TIKTOK-0001' }]])
  })

  it('shows why the last connect did not finish', async () => {
    mountCard(PAGE, { problem: 'TikTok did not answer.' })
    expect($('[data-testid="tiktok-problem"]').textContent).toContain(
      'TikTok did not answer.',
    )
  })
})

describe('Canales page', () => {
  let router
  async function mountPage(path = '/ventas/canales', overview = PAGE) {
    state.answers.overview ??= () => structuredClone(overview)
    router = memoryRouter()
    await router.push(path)
    mountWith(() => h(Canales), [router])
    await flush()
  }

  it('reads the card from doco_marketing.api.tiktok', async () => {
    await mountPage()
    expect(state.calls[0]).toEqual([`${API}.overview`, {}])
    expect($('[data-canal="tiktok"]')).not.toBe(null)
    expect($('[data-cuenta="TIKTOK-0001"]').textContent).toContain(
      '@tienda.centro',
    )
    expect(state.leave).not.toHaveBeenCalled()
  })

  it("«Connect» asks the server for TikTok's consent page and leaves for it", async () => {
    state.answers.connect_shop = { url: 'https://www.tiktok.example/auth?x=1' }
    await mountPage()
    $('[data-testid="tiktok-connect-shop-Sur"]').click()
    await flush()
    expect(state.calls.at(-1)).toEqual([`${API}.connect_shop`, { shop: 'Sur' }])
    expect(state.leave).toHaveBeenCalledWith(
      'https://www.tiktok.example/auth?x=1',
    )
  })

  it("a refused connect stays on the page with the server's sentence", async () => {
    state.answers.connect_shop = Object.assign(new Error('x'), {
      messages: ['TikTok todavía no está disponible en este sitio.'],
    })
    await mountPage()
    $('[data-testid="tiktok-connect-shop-Sur"]').click()
    await flush()
    expect(state.leave).not.toHaveBeenCalled()
    expect($('[data-testid="tiktok-problem"]').textContent).toContain(
      'TikTok todavía no está disponible en este sitio.',
    )
    expect($('[data-testid="tiktok-connect-shop-Sur"]').disabled).toBe(false)
  })

  it('back from TikTok: a connect says so and the address is cleaned', async () => {
    await mountPage('/ventas/canales?tiktok=connected')
    expect(state.ok).toHaveBeenCalledWith(
      'TikTok connected. Its posts arrive in a few minutes.',
    )
    expect(router.currentRoute.value.query).toEqual({})
    expect($('[data-testid="tiktok-problem"]')).toBe(null)
  })

  it('back from TikTok without permission: the card says why', async () => {
    await mountPage('/ventas/canales?tiktok=denied')
    expect(state.ok).not.toHaveBeenCalled()
    expect($('[data-testid="tiktok-problem"]').textContent).toContain(
      'TikTok did not get permission',
    )
    expect(router.currentRoute.value.query).toEqual({})
  })

  it("the assistant's link starts the connect, and going back does not start it again", async () => {
    state.answers.connect_shop = () => {
      expect(router.currentRoute.value.query).toEqual({})
      return { url: 'https://www.tiktok.example/auth?x=2' }
    }
    await mountPage('/ventas/canales?conectar=tiktok', EMPTY)
    expect(methods()).toEqual(['overview', 'connect_shop'])
    expect(state.calls[1][1]).toEqual({})
    expect(state.leave).toHaveBeenCalledWith(
      'https://www.tiktok.example/auth?x=2',
    )
  })

  it("the assistant's link names a branch, or leaves the choice on the card", async () => {
    state.answers.connect_shop = { url: 'https://www.tiktok.example/auth' }
    const two = { ...PAGE, accounts: [CENTRO, NORTE] }
    await mountPage('/ventas/canales?conectar=tiktok', two)
    expect(methods()).toEqual(['overview'])
    app.unmount()
    host.remove()
    state.calls.length = 0
    await mountPage('/ventas/canales?conectar=tiktok&sucursal=Norte', two)
    expect(state.calls.at(-1)).toEqual([
      `${API}.connect_shop`,
      { account: 'TIKTOK-0002' },
    ])
  })

  it('disconnects, says what stays and reads the card again', async () => {
    state.answers.disconnect = { ok: true }
    await mountPage()
    state.answers.overview = () => ({
      ...PAGE,
      accounts: [{ ...CENTRO, state: 'disconnected', note: 'Desconectada.' }],
    })
    $('[data-testid="tiktok-disconnect-TIKTOK-0001"]').click()
    await nextTick()
    $('[data-testid="tiktok-disconnect-yes-TIKTOK-0001"]').click()
    await flush()
    expect(methods()).toEqual(['overview', 'disconnect', 'overview'])
    expect(state.calls[1][1]).toEqual({ account: 'TIKTOK-0001' })
    expect(state.ok).toHaveBeenCalledWith(
      'TikTok disconnected. What it brought stays.',
    )
    expect($('[data-cuenta="TIKTOK-0001"]').textContent).toContain(
      'Disconnected',
    )
  })

  it('«Bring posts now» queues the sync', async () => {
    state.answers.sync_now = { queued: true }
    await mountPage()
    $('[data-testid="tiktok-sync-TIKTOK-0001"]').click()
    await flush()
    expect(state.calls.at(-1)).toEqual([
      `${API}.sync_now`,
      { account: 'TIKTOK-0001' },
    ])
    expect(state.ok).toHaveBeenCalledWith(
      'On its way. The posts arrive in a minute.',
    )
  })

  it('the switch saves and a refusal puts it back', async () => {
    state.answers.set_enabled = { ...PAGE, enabled: false }
    await mountPage()
    const toggle = () => $('[data-testid="tiktok-switch"]')
    toggle().click()
    await flush()
    expect(state.calls.at(-1)).toEqual([`${API}.set_enabled`, { enabled: 0 }])
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    state.answers.set_enabled = Object.assign(new Error('x'), {
      messages: ['No tienes permiso.'],
    })
    toggle().click()
    await flush()
    expect(state.calls.at(-1)).toEqual([`${API}.set_enabled`, { enabled: 1 }])
    expect(state.bad).toHaveBeenCalledWith('No tienes permiso.')
    expect(toggle().getAttribute('aria-checked')).toBe('false')
  })

  it('the switch of the drafts saves on its own', async () => {
    const page = { ...PAGE, drafts: { available: true, enabled: false } }
    state.answers.set_drafts = {
      ...PAGE,
      drafts: { available: true, enabled: true },
    }
    await mountPage('/ventas/canales', page)
    const toggle = () => $('[data-testid="tiktok-drafts"]')
    toggle().click()
    await flush()
    expect(state.calls.at(-1)).toEqual([`${API}.set_drafts`, { enabled: 1 }])
    expect(toggle().getAttribute('aria-checked')).toBe('true')
    expect($('[data-testid="tiktok-needs-drafts"]')).not.toBe(null)
  })

  it('who may not read it gets the reason, with no retry', async () => {
    state.answers.overview = Object.assign(new Error('x'), {
      exc_type: 'PermissionError',
      messages: ['No tienes permiso para ver esto.'],
    })
    await mountPage()
    expect($('[data-canal="tiktok"]')).toBe(null)
    expect(host.textContent).toContain('You cannot see the channels')
    expect(host.textContent).toContain('No tienes permiso para ver esto.')
    expect($('[data-pane-state="error"] button')).toBe(null)
  })

  it('a failed read offers to try again', async () => {
    state.answers.overview = new Error('sin conexión')
    await mountPage()
    expect(host.textContent).toContain('The channels could not open')
    state.answers.overview = () => structuredClone(PAGE)
    $('[data-pane-state="error"] button').click()
    await flush()
    expect($('[data-canal="tiktok"]')).not.toBe(null)
  })
})

describe('Canales in Ventas', () => {
  it('is a Configuración section for managers, on a phone too, lit by its own path', () => {
    const entry = ventasSection('settings').find((i) => i.key === 'canales')
    expect(entry).toMatchObject({
      to: '/ventas/canales',
      label: 'Channels',
      managerOnly: true,
      desktopOnly: false,
    })
    expect(navItems.filter((item) => item.key === 'canales').length).toBe(1)
    expect(DESKTOP_ONLY.has('canales')).toBe(false)
    expect(routeGroup('/ventas/canales')).toBe('canales')
    expect(routeGroup('/social')).toBe('social')
  })

  it("keeps its page while the address is cleaned of a link or of TikTok's answer", () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const router = readFileSync(resolve(here, '../../src/router.js'), 'utf8')
    const start = router.indexOf("path: '/ventas/canales',")
    const block = router.slice(start, router.indexOf('\n  },', start))
    expect(block).toMatch(/stableKey: true/)
    const route = (query) => ({
      path: '/ventas/canales',
      fullPath: `/ventas/canales${query}`,
      meta: { stableKey: /stableKey: true/.test(block) },
    })
    expect(routeKey(route('?tiktok=denied'))).toBe(routeKey(route('')))
  })

  it('needs the marketing app: without it the route goes home and the entry hides', () => {
    expect(isAddonOnlyRoute('Canales')).toBe(true)
    expect(gateRoute({ name: 'Canales' }, false)).toEqual({ name: 'Home' })
    expect(gateRoute({ name: 'Canales' }, true)).toBe(null)
  })
})

describe('Canales speaks es-MX', () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')
  const source = [
    'composables/useCanales.js',
    'components/canales/TikTokCard.vue',
    'pages/Canales.vue',
  ]
    .map((file) => readFileSync(resolve(here, '../../src', file), 'utf8'))
    .join('\n')

  it('names the Ventas entry and the page in Spanish', () => {
    expect(po).toMatch(/\nmsgid "Channels"\nmsgstr "Canales"/)
    expect(po).toMatch(/msgctxt "Canales"\nmsgid "Connect"\nmsgstr "Conectar"/)
  })

  it('every sentence the card can say has its es-MX entry', () => {
    const said = [...source.matchAll(/(?:tr|__)\(\s*'((?:[^'\\]|\\.)+)'/g)]
      .map((m) => m[1].replace(/\\'/g, "'"))
      .filter((text) => !text.startsWith('Ver en'))
    expect(said.length).toBeGreaterThan(20)
    for (const text of said)
      expect(
        po.includes(`msgctxt "Canales"\nmsgid "${text}"\nmsgstr "`),
        text,
      ).toBe(true)
  })
})
