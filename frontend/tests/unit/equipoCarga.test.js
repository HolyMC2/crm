// Equipo › Carga: the arrows name the next day or week at the tap, and nobody's
// work shows under a day it is not of.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import EquipoCarga from '@/pages/EquipoCarga.vue'

const api = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', async () => ({
  ...(await (await import('./helpers/frappeUi.js')).frappeUi(['call'])),
  call: (...args) => api.call(...args),
}))

const person = (name) => ({
  user: name,
  name,
  juicio: 'aporta',
  motivo: '',
  extra: 0,
  days: 1,
  areas: [],
})
let app, root, router, answers
const text = (id) => root.querySelector(`[data-testid="${id}"]`)?.textContent
const press = async (label) => {
  root.querySelector(`button[aria-label="${label}"]`).click()
  await vi.waitFor(() => nextTick())
}
const answer = async (at, kind, start, end, who) => {
  answers[at]({ kind, start, end, people: [person(who)] })
  await vi.waitFor(() => expect(text('carga-people')).toContain(who))
}

beforeEach(async () => {
  answers = []
  api.call.mockImplementation(
    () => new Promise((resolve) => answers.push(resolve)),
  )
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/equipo/carga', component: EquipoCarga },
      { path: '/:any(.*)*', component: { render: () => null } },
    ],
  })
  await router.push('/equipo/carga')
  root = document.body.appendChild(document.createElement('div'))
  app = createApp({ render: () => h(RouterView) })
  app.config.globalProperties.__ = window.__
  app.use(router).mount(root)
  await vi.waitFor(() => expect(answers).toHaveLength(1))
})
afterEach(() => {
  app.unmount()
  root.remove()
  api.call.mockReset()
})

it('goes back a day at the tap, and comes back to a day it has', async () => {
  await answer(0, 'day', '2020-03-10', '2020-03-10', 'Ana')
  const today = text('carga-range')
  await press('Previous')
  await vi.waitFor(() =>
    expect(router.currentRoute.value.query.dia).toBe('2020-03-09'),
  )
  expect(text('carga-range')).toMatch(/\b0?9\b/)
  expect(text('carga-people')).toBeUndefined()
  expect(root.querySelector('[data-testid="carga-loading"]')).not.toBeNull()
  await answer(1, 'day', '2020-03-09', '2020-03-09', 'Luis')
  await press('Next')
  await vi.waitFor(() => expect(text('carga-range')).toBe(today))
  expect(text('carga-people')).toContain('Ana')
})

it('steps by the shop’s own week', async () => {
  await answer(0, 'day', '2020-03-10', '2020-03-10', 'Ana')
  await router.replace('/equipo/carga?periodo=week&dia=2020-03-10')
  await vi.waitFor(() => expect(answers).toHaveLength(2))
  await answer(1, 'week', '2020-03-08', '2020-03-14', 'Eva')
  await press('Previous')
  await vi.waitFor(() =>
    expect(router.currentRoute.value.query.dia).toBe('2020-03-01'),
  )
  expect(text('carga-range')).toMatch(/\b0?1\b.*\b0?7\b/)
})
