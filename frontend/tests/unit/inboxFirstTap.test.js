import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, ref } from 'vue'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['getConfig', 'setConfig']),
)

// The first tap into the Bandeja, while the code of the space it opens on loads.
const context = vi.hoisted(() => ({ query: {}, arrive: null, phone: null }))

vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal()),
  useRoute: () => ({ query: context.query, name: 'Inbox' }),
  useRouter: () => ({ replace: vi.fn() }),
}))
vi.mock('@/composables/breakpoint', () => {
  context.phone = ref(true)
  return { isMobile: context.phone }
})
vi.mock('@/utils/crmCapabilities', () => ({
  addonAvailable: ref(true),
  loadCapabilities: async () => {},
}))
vi.mock('@/components/Layouts/CrmRuntime.vue', () => ({
  default: {},
  loadFrame: async () => {},
}))
vi.mock('@/components/Inbox/ConversationLegacyWorkspace.vue', async () => {
  await new Promise((resolve) => (context.arrive = resolve))
  return { __esModule: true, default: { render: () => h('p', 'Ana López') } }
})

async function open(query = {}) {
  context.query = query
  const Inbox = (await import('@/pages/Inbox.vue')).default
  const el = document.createElement('div')
  document.body.append(el)
  const app = createApp({ render: () => h(Inbox) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(el)
  return { el, close: () => app.unmount() }
}

describe('the first tap into the Bandeja', () => {
  let page
  afterEach(() => {
    page?.close()
    document.body.innerHTML = ''
  })

  it('has its shape in the first frame, never a blank page or a loader', async () => {
    for (const phone of [true, false]) {
      await import('@/composables/breakpoint')
      context.phone.value = phone
      page = await open()
      // no wait: what the first frame draws
      expect(page.el.querySelector('[data-inbox-shape]')).not.toBeNull()
      expect(page.el.querySelectorAll('.skel').length).toBeGreaterThan(20)
      expect(page.el.querySelector('[data-pane-state]')).toBeNull()
      page.close()
    }
  })

  it('a link to one conversation never shows the list’s shape on a phone', async () => {
    context.phone.value = true
    page = await open({ deal: 'CRM-DEAL-1' })
    expect(page.el.querySelector('[data-inbox-shape]')).toBeNull()
    expect(page.el.querySelector('[data-pane-state="loading"]')).not.toBeNull()
  })

  it('gives its place to the conversations when their code arrives', async () => {
    page = await open()
    await vi.waitFor(() => expect(context.arrive).toBeTypeOf('function'))
    context.arrive()
    await vi.waitFor(() => expect(page.el.textContent).toContain('Ana López'))
    expect(page.el.querySelector('[data-inbox-shape]')).toBeNull()
  })
})
