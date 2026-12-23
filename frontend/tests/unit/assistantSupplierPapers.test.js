// Ajustes › Asistente: the suppliers known by their paper (AssistantSupplierPapers.vue over doco
// books/paper_memory.py): what each row says, and the bin that forgets on the second tap.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({ calls: [], data: null, fail: null }))

vi.mock('@/utils/crmCapabilities', () => ({ hasApp: () => true }))
vi.mock('frappe-ui', async () => {
  const { h, reactive } = await import('vue')
  return {
    toast: { success: vi.fn() },
    ErrorMessage: {
      props: ['message'],
      setup: (p) => () => h('p', { role: 'alert' }, p.message),
    },
    Button: {
      props: ['label', 'loading'],
      setup:
        (p, { attrs, slots }) =>
        () =>
          h('button', attrs, p.label || slots.icon?.()),
    },
    call: vi.fn(async (method, args) => {
      state.calls.push([method.split('.').at(-1), args])
      if (state.fail) throw state.fail
    }),
    createResource: () =>
      reactive({
        data: state.data,
        reload: async () => state.calls.push(['reload']),
      }),
  }
})

const { default: AssistantSupplierPapers } = await import(
  '@/components/Settings/AssistantSupplierPapers.vue'
)

const row = (over) => ({
  name: 'p1',
  supplier: 'Mostrador Norte',
  supplier_name: 'Mostrador Norte',
  papers: 7,
  last: '2026-12-09',
  twins: [],
  ...over,
})

let app, root
async function mount(rows) {
  state.data = { rows }
  root = document.body.appendChild(document.createElement('div'))
  app = createApp({ render: () => h(AssistantSupplierPapers) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(root)
  await nextTick()
}
const flush = () => new Promise((resolve) => setTimeout(resolve))

beforeEach(() => {
  globalThis.__ = (text, args = []) =>
    text.replace(/\{(\d)\}/g, (_, i) => args[i])
  state.calls = []
  state.fail = null
})
afterEach(() => {
  app.unmount()
  root.remove()
})

describe('AssistantSupplierPapers', () => {
  it('says how many papers taught each supplier and who sends the same one', async () => {
    await mount([
      row({ twins: ['Mostrador SA'] }),
      row({ name: 'p2', supplier_name: 'Mayorista', papers: 1, last: null }),
    ])
    const rows = [...root.querySelectorAll('li')].map((li) => li.textContent)
    expect(rows[0]).toContain('Mostrador Norte')
    expect(rows[0]).toContain('7 papers, the last on')
    expect(rows[0]).toContain('Mostrador SA sends the same paper')
    expect(rows[1]).toContain('1 paper')
    expect(rows[1]).not.toContain('sends the same paper')
  })

  it('forgets on the second tap', async () => {
    await mount([row()])
    root.querySelector('li button').click()
    await nextTick()
    expect(state.calls).toEqual([])
    expect(root.querySelector('li button').textContent).toBe('Forget')
    root.querySelector('li button').click()
    await flush()
    expect(state.calls).toEqual([['olvidar', { name: 'p1' }], ['reload']])
  })

  it('a refusal is said and nothing is reloaded', async () => {
    await mount([row()])
    state.fail = { messages: ['Not yours to change'] }
    root.querySelector('li button').click()
    await nextTick()
    root.querySelector('li button').click()
    await flush()
    expect(root.querySelector('[role=alert]').textContent).toBe(
      'Not yours to change',
    )
    expect(state.calls.map(([name]) => name)).toEqual(['olvidar'])
  })

  it('shows nothing on a shop that has not learned any', async () => {
    await mount([])
    expect(root.textContent).toBe('')
  })
})
