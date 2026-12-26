// Automatizaciones › Aprobaciones: the switch turns at the tap, and goes back
// where it was, saying why, if the server refuses.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import Aprobaciones from '@/pages/AutomatizacionesAprobaciones.vue'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['call', 'toast']),
)

const api = vi.hoisted(() => ({ auto: vi.fn() }))
vi.mock(
  '@/components/automatizaciones/automatizaciones',
  async (importOriginal) => ({
    ...(await importOriginal()),
    autoApi: (...args) => api.auto(...args),
  }),
)

let app, root, settle
const control = () => root.querySelector('[role="switch"]')
const state = () => control().getAttribute('aria-checked')

beforeEach(async () => {
  api.auto.mockImplementation((method) =>
    method === 'aprobaciones'
      ? Promise.resolve({
          manager: true,
          flujos: [
            {
              name: 'Garantía',
              documento: 'Garantía',
              activo: false,
              estados: ['Nueva', 'Lista'],
            },
          ],
        })
      : new Promise((resolve, reject) => (settle = { resolve, reject })),
  )
  vi.spyOn(toast, 'success').mockImplementation(() => {})
  vi.spyOn(toast, 'error').mockImplementation(() => {})
  root = document.body.appendChild(document.createElement('div'))
  app = createApp(Aprobaciones)
  app.config.globalProperties.__ = window.__
  app.use(
    createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:any(.*)*', component: { render: () => null } }],
    }),
  )
  app.mount(root)
  await vi.waitFor(() => expect(control()).not.toBeNull())
})
afterEach(() => {
  app.unmount()
  root.remove()
  vi.restoreAllMocks()
})

it('turns before the server answers', async () => {
  expect(state()).toBe('false')
  control().click()
  await nextTick()
  expect(state()).toBe('true')
  settle.resolve({ activo: true })
  await vi.waitFor(() => expect(toast.success).toHaveBeenCalled())
  expect(state()).toBe('true')
})

it('goes back when it is refused, and says so', async () => {
  control().click()
  await nextTick()
  settle.reject(new Error('no'))
  await vi.waitFor(() => expect(toast.error).toHaveBeenCalled())
  expect(state()).toBe('false')
})
