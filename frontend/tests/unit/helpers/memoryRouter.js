// A router for a page mounted alone in a test: its RouterLinks resolve, nothing renders.
import { createMemoryHistory, createRouter } from 'vue-router'

export function memoryRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:rest(.*)*', component: { render: () => null } }],
  })
}
