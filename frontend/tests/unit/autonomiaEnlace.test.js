// A link to «Lo que Muelle hace solo» (the tools sheet, the round, a receipt)
// opens the area or the rule it names. On the kit's real sheet and the router:
// the page cleans its address, and a navigation remounts a page or closes the
// sheets that are open.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { _openSheets, _resetSheetHistory } from '@/components/ui/sheetHistory'
import { routeKey } from '@/utils/routeKey'
import { until } from './helpers/until.js'

const state = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(
    ['Button', 'createResource', 'getConfig', 'setConfig', 'toast'],
    { call: (...args) => state.call(...args) },
  ),
)

const API = 'doco.docoutils.assistant.autonomia.api.'
const rule = (over) => ({
  estado: 'Activa',
  nivel: 1,
  describe: 'Ventas: Pregúntame',
  ...over,
})
const PAGE = {
  moneda: 'MXN',
  personas: [],
  envios_cliente: [],
  envios_apps: [],
  niveles: [],
  areas: [
    {
      key: 'ventas',
      label: 'Ventas',
      escalones: [],
      dial: null,
      reglas: [rule({ name: 'REG-1', tipo: 'Permiso', titulo: 'Cotizar' })],
    },
  ],
}

let app, root, router
beforeEach(() => {
  state.call.mockReset()
  state.call.mockImplementation(async (method) =>
    method.endsWith('hecho_solo') ? { rows: [] } : structuredClone(PAGE),
  )
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  document.body.innerHTML = ''
  _resetSheetHistory()
})

async function mount(path) {
  const { default: shell } = await import('@/router')
  const { meta } = shell.getRoutes().find((r) => r.name === 'Autonomia')
  const { default: Autonomia } = await import('@/pages/Autonomia.vue')
  router = createRouter({
    history: createMemoryHistory('/crm'),
    routes: [{ path: '/negocio/autonomia', component: Autonomia, meta }],
  })
  router.push(path)
  await router.isReady()
  root = document.createElement('div')
  document.body.appendChild(root)
  // As CrmRuntime draws the routed page: under the route's key.
  app = createApp({
    render: () =>
      h(RouterView, null, {
        default: ({ Component, route }) =>
          Component && h(Component, { key: routeKey(route) }),
      }),
  })
  app.use(router)
  app.config.globalProperties.__ = window.__
  app.mount(root)
}
const editor = () => document.querySelector('[data-autonomia-editor]')
const settled = async () => {
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}

it.each([
  ['an area', 'area=ventas', 'Ventas'],
  ['a rule', 'regla=REG-1', 'Cotizar'],
])(
  'a link to %s opens its sheet, which stays open on a clean address',
  async (_what, query, title) => {
    await mount(`/negocio/autonomia?${query}`)
    expect(
      await until(
        () => router.currentRoute.value.fullPath === '/negocio/autonomia',
      ),
    ).toBe(true)
    await settled()
    expect(await until(editor)).toBeTruthy()
    expect(editor().closest('[data-ui-sheet]').textContent).toContain(title)
    expect(_openSheets()).toHaveLength(1)
    // One visit reads the page once: it was not mounted again.
    expect(
      state.call.mock.calls.filter(([method]) => method === `${API}estado`),
    ).toHaveLength(1)
  },
)

it('the sheet of an area closes and opens again', async () => {
  await mount('/negocio/autonomia?area=ventas')
  await until(editor)
  await settled()
  document
    .querySelector('[data-ui-sheet]')
    .dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
  expect(await until(() => !editor())).toBe(true)
  await settled()
  root.querySelector('[data-autonomia-area="ventas"]').click()
  expect(await until(editor)).toBeTruthy()
})
