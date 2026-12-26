import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import VentasFrame from '@/components/shell/VentasFrame.vue'
import {
  dealTab,
  dealTabFromHash,
  legacyVentasRoute,
} from '@/utils/ventasRoutes'
import { GATED_ROUTES, gateRoute } from '@/utils/crmCapabilities'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['call']),
)

const state = vi.hoisted(() => ({ setups: 0 }))

const stub = vi.hoisted(() => (name) => ({
  default: { name, template: '<span />' },
}))

vi.mock('@/components/Layouts/AppHeader.vue', () => stub('AppHeader'))

vi.mock('@/components/Modals/GlobalModals.vue', () => stub('GlobalModals'))

vi.mock('@/components/Telephony/CallUI.vue', () => stub('CallUI'))

vi.mock('@/components/shell/VentasSidebar.vue', () => stub('VentasSidebar'))

vi.mock('@/composables/breakpoint', () => ({ isMobile: ref(true) }))

// On the phone the Ventas frame resets its scroll container per page with the
// same key the runtime gives the page: a record that rewrites its query
// (?tab=) stays mounted; another record remounts.
describe('ventasFrameKey', () => {
  const Page = defineComponent({
    setup() {
      state.setups++
      return () => h('div', { class: 'page' })
    },
  })

  let app

  let root

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  async function mountAt(routes, path) {
    state.setups = 0
    const router = createRouter({ history: createMemoryHistory(), routes })
    await router.push(path)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({
      render: () => h(VentasFrame, null, { default: () => h(Page) }),
    })
    app.use(router)
    app.mount(root)
    await nextTick()
    return router
  }

  describe('VentasFrame page key on the phone', () => {
    it('keeps a stableKey record mounted through a query rewrite, remounts on another record', async () => {
      const router = await mountAt(
        [
          {
            path: '/ventas/deal/:dealId',
            component: { template: '<div />' },
            meta: { stableKey: true },
          },
        ],
        '/ventas/deal/A',
      )
      expect(state.setups).toBe(1)
      await router.replace({ query: { tab: 'overview' } })
      await nextTick()
      expect(state.setups).toBe(1)
      await router.push('/ventas/deal/B')
      await nextTick()
      expect(state.setups).toBe(2)
    })
    it('still remounts a page without stableKey when its query changes', async () => {
      const router = await mountAt(
        [{ path: '/deals', component: { template: '<div />' } }],
        '/deals',
      )
      expect(state.setups).toBe(1)
      await router.replace({ query: { view: 'kanban' } })
      await nextTick()
      expect(state.setups).toBe(2)
    })
  })
})

describe('ventasRoutes', () => {
  describe('legacyVentasRoute', () => {
    it('sends the legacy Deal page to the one deal record, hash → section', () => {
      expect(
        legacyVentasRoute(
          {
            name: 'Deal',
            params: { dealId: 'CRM-DEAL-1' },
            query: { a: '1' },
            hash: '#orders',
          },
          true,
        ),
      ).toEqual({
        name: 'Deal 360',
        params: { dealId: 'CRM-DEAL-1' },
        query: { a: '1', tab: 'items' },
      })
      expect(
        legacyVentasRoute(
          { name: 'Deal', params: { dealId: 'D' }, hash: '#tasks' },
          true,
        ).query,
      ).toEqual({ tab: 'activity' })
      // an explicit valid tab wins over the hash; an unknown hash adds nothing
      expect(
        legacyVentasRoute(
          {
            name: 'Deal',
            params: { dealId: 'D' },
            query: { tab: 'repair' },
            hash: '#notes',
          },
          true,
        ).query.tab,
      ).toBe('repair')
      expect(
        legacyVentasRoute(
          { name: 'Deal', params: { dealId: 'D' }, hash: '#nope' },
          true,
        ).query,
      ).toEqual({})
    })

    it('folds the upstream list families into the redesigned lists', () => {
      expect(
        legacyVentasRoute(
          {
            name: 'Deals',
            params: { viewType: 'kanban' },
            query: { view: 'Mine', owner: 'me' },
          },
          true,
        ),
      ).toBe(null)
      // a saved upstream view stays on the classic list; plain links fold
      expect(
        legacyVentasRoute(
          {
            name: 'Deals',
            params: { viewType: 'kanban' },
            query: { owner: 'me' },
          },
          true,
        ),
      ).toEqual({ name: 'Deals List', query: { owner: 'me', layout: 'board' } })
      // «Lista de leads» is retired into Prospectos: only the search carries over
      expect(
        legacyVentasRoute(
          { name: 'Leads', params: { viewType: 'list' } },
          true,
        ),
      ).toEqual({ name: 'Prospectos', query: {} })
      expect(
        legacyVentasRoute(
          {
            name: 'Leads',
            params: { viewType: 'kanban' },
            query: { q: 'ana', status: 'New' },
          },
          true,
        ),
      ).toEqual({ name: 'Prospectos', query: { q: 'ana' } })
      expect(
        legacyVentasRoute({ name: 'Call Logs', params: {}, query: {} }, true),
      ).toEqual({ name: 'Calls List', query: {} })
    })

    it('never redirects without the addon (native pages are the product)', () => {
      for (const to of [
        { name: 'Deal', params: { dealId: 'D' } },
        { name: 'Deals', params: {} },
        { name: 'Leads', params: {} },
        { name: 'Call Logs', params: {} },
      ])
        expect(legacyVentasRoute(to, false)).toBe(null)
      expect(
        legacyVentasRoute({ name: 'Deal 360', params: { dealId: 'D' } }, true),
      ).toBe(null)
    })

    it('cannot loop with the capability gate', () => {
      // without the addon the gate sends Deal 360 → Deal and legacy stays put
      const gated = gateRoute(
        { name: 'Deal 360', params: { dealId: 'D' }, query: {} },
        false,
      )
      expect(gated.name).toBe('Deal')
      expect(legacyVentasRoute(gated, false)).toBe(null)
      // with the addon the gate lets Deal 360 through and legacy redirects to it
      expect(
        gateRoute({ name: 'Deal 360', params: { dealId: 'D' } }, true),
      ).toBe(null)
      for (const [name, target] of Object.entries(GATED_ROUTES)) {
        if (typeof target === 'function' || target.name === 'Home') continue
        const back = legacyVentasRoute(
          { name: target.name, params: {}, query: {} },
          true,
        )
        if (back) expect(back.name).toBe(name)
      }
    })
  })

  describe('deal sections', () => {
    it('accepts only known sections', () => {
      expect(dealTab('items')).toBe('items')
      expect(dealTab('desk')).toBe(null)
      expect(dealTabFromHash('#WhatsApp')).toBe('conversation')
      expect(dealTabFromHash('')).toBe(null)
    })
  })
})
