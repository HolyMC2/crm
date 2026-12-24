import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h } from 'vue'
import ListFooter from '@/components/ListViews/ListFooter.vue'

vi.mock('frappe-ui', () => ({
  Button: {
    props: ['label'],
    setup: (p) => () => h('button', p.label),
  },
}))
vi.mock('frappe-ui/experimental', () => ({
  ListFooter: {
    setup:
      (_, { slots }) =>
      () =>
        h('footer', slots.right?.()),
  },
}))

const words = { 'Load More': 'Cargar más', '{0} of {1}': '{0} de {1}' }
let app
function open(options, loadMore = vi.fn()) {
  const root = document.createElement('div')
  app = createApp({
    render: () =>
      h(ListFooter, { modelValue: 20, options, onLoadMore: loadMore }),
  })
  app.config.globalProperties.__ = (text, args = []) =>
    args.reduce((said, value, i) => said.replace(`{${i}}`, value), words[text])
  app.mount(root)
  return root
}
afterEach(() => app?.unmount())

it('says how many of all in the reader’s language, and brings more', () => {
  const more = vi.fn()
  const root = open({ rowCount: 20, totalCount: 229 }, more)
  expect(root.textContent).toBe('Cargar más20 de 229')
  root.querySelector('button').click()
  expect(more).toHaveBeenCalledOnce()
})

it('has no button when all of them are here', () => {
  expect(open({ rowCount: 7, totalCount: 7 }).textContent).toBe('7 de 7')
})
