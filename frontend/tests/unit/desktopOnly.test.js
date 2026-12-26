// A page built for a wide screen, on a narrow one: a tablet held upright only has
// to be turned; a phone, and a narrow window of a computer, need another screen.
import { afterEach, expect, it, vi } from 'vitest'
import { createApp } from 'vue'
import DesktopOnly from '@/components/shell/DesktopOnly.vue'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['Button']),
)

vi.mock('vue-router', () => ({ useRouter: () => ({}) }))

let app
afterEach(() => {
  app.unmount()
  vi.unstubAllGlobals()
})

it.each([
  ['a tablet upright', 601, 1007, 'Turn the tablet'],
  ['a phone', 360, 800, 'Open it on a computer'],
  [
    'a small tablet that would still be narrow',
    560,
    740,
    'Open it on a computer',
  ],
])('%s', (_device, width, height, title) => {
  vi.stubGlobal('screen', { width, height })
  const root = document.createElement('div')
  app = createApp(DesktopOnly)
  app.config.globalProperties.__ = window.__
  app.mount(root)
  expect(root.textContent).toContain(title)
})
