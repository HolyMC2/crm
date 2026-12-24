import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import Deudas from '@/pages/Deudas.vue'

// Deudas (pages/Deudas.vue): with several companies the title says whose debts
// these are and opens the way to another; one company has nothing to choose.

const state = vi.hoisted(() => ({
  books: [],
  route: null,
  replace: vi.fn(),
}))
vi.mock('frappe-ui', () => ({
  call: async () => ({
    company: 'Taller Norte',
    books: state.books,
    settings: {},
    debts: [],
    suggestions: [],
    owed: 0,
    currency: 'MXN',
  }),
  toast: { success: vi.fn(), error: vi.fn() },
  Button: { setup: () => () => null },
}))
vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  const nothing = { setup: () => () => null }
  return {
    AppBar: {
      props: ['title', 'context', 'scopes', 'scope'],
      emits: ['update:scope'],
      setup: (p, { emit }) => {
        const entry = (s) =>
          h('button', {
            'data-scope': s.value,
            'aria-current': String(s.value === p.scope),
            onClick: () => emit('update:scope', s.value),
          })
        return () =>
          h('header', [h('small', p.context), ...(p.scopes || []).map(entry)])
      },
    },
    EmptyState: nothing,
    ListGroup: nothing,
    Segmented: {
      props: ['label'],
      setup: (p) => () => h('i', { 'data-segmented': p.label }),
    },
  }
})
vi.mock('vue-router', () => ({
  RouterLink: { setup: () => () => null },
  useRoute: () => state.route,
  useRouter: () => ({ replace: state.replace }),
}))

let app, root
async function open(names) {
  state.books = names.map((company) => ({ company, personal: false }))
  root = document.createElement('div')
  app = createApp({ render: () => h(Deudas) })
  app.config.globalProperties.__ = (text) => text
  app.mount(root)
  for (let i = 0; i < 5; i++) await nextTick()
}
beforeEach(() => {
  state.route = reactive({ query: { mes: '2026-12' } })
  state.replace.mockClear()
})
afterEach(() => app?.unmount())

it('twenty companies are a list behind the title, which says whose debts these are', async () => {
  const names = Array.from({ length: 19 }, (_, i) => `Empresa ${i + 1}`)
  await open(['Taller Norte', ...names])
  expect(root.querySelector('small').textContent).toBe('Taller Norte')
  expect(root.querySelectorAll('[data-scope]')).toHaveLength(20)
  expect(root.querySelector('[data-segmented="Libro"]')).toBeNull()
  root.querySelector('[data-scope="Empresa 7"]').click()
  expect(state.replace).toHaveBeenCalledWith({
    query: { mes: '2026-12', empresa: 'Empresa 7' },
  })
})

it('one company has nothing to choose', async () => {
  await open(['Taller Norte'])
  expect(root.querySelector('small').textContent).toBe('Plan de pago')
  expect(root.querySelectorAll('[data-scope]')).toHaveLength(0)
})
