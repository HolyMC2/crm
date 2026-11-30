// Ajustes › Usuarios: who doesn't see a module the owner sees, and «Mostrar los módulos que tú ves».
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'

const state = vi.hoisted(() => ({ admin: true, hidden: {}, calls: [] }))

vi.mock('frappe-ui', () => {
  const plain = (tag) => ({
    props: ['label'],
    setup:
      (props, { slots }) =>
      () =>
        h(tag, {}, [props.label, slots.default?.()]),
  })
  return {
    Avatar: plain('span'),
    TextInput: plain('input'),
    Select: plain('select'),
    Tooltip: plain('span'),
    Dropdown: {
      props: ['options', 'button'],
      setup: (props) => () =>
        h(
          'div',
          { 'data-testid': 'menu' },
          (props.options || [])
            .filter((option) => !option.condition || option.condition())
            .map((option) =>
              option.component
                ? h(option.component, { active: false })
                : h('button', { onClick: option.onClick }, option.label),
            ),
        ),
    },
    toast: { success: vi.fn(), error: vi.fn() },
    call: (method, args) => {
      state.calls.push([method, args])
      return Promise.resolve()
    },
    createResource: ({ url }) => {
      const resource = reactive({
        data: url === 'crm.api.user.hidden_modules' ? state.hidden : null,
        reload: () => state.calls.push(['reload', url]),
      })
      return resource
    },
  }
})
vi.mock('@/stores/users', () => ({
  usersStore: () => ({
    users: reactive({
      loading: false,
      data: {
        crmUsers: [
          {
            name: 'Administrator',
            full_name: 'Administrator',
            role: 'System Manager',
          },
          { name: 'ana@example.com', full_name: 'Ana', role: 'Sales User' },
          { name: 'beto@example.com', full_name: 'Beto', role: 'Sales User' },
        ],
      },
      reload: () => {},
    }),
    isAdmin: () => state.admin,
    isManager: () => true,
  }),
}))
vi.mock('@/utils', () => ({
  DropdownOption: ({ option }) => h('span', option),
  TemplateOption: ({ option, onClick }) => h('button', { onClick }, option),
  ConfirmDelete: () => [],
}))
vi.mock('@/components/Modals/AddExistingUserModal.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/components/ListViews/EmptyState.vue', () => ({
  default: { render: () => null },
}))

import Users from '@/components/Settings/Users.vue'

const mounted = []
function mount() {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const app = createApp(Users)
  app.config.globalProperties.__ = globalThis.__
  app.component('Button', { render: () => null })
  app.mount(el)
  mounted.push({ app, el })
  return el
}
const row = (el, name) =>
  [...el.querySelectorAll('li')].find((li) => li.textContent.includes(name))
const showAll = (li) =>
  [...li.querySelectorAll('button')].find(
    (b) => b.textContent === 'Show the modules you see',
  )

afterEach(() => {
  mounted.splice(0).forEach(({ app, el }) => {
    app.unmount()
    el.remove()
  })
  state.calls = []
})

describe('modules a person does not see, in the users settings', () => {
  it('says how many modules each person misses that the owner sees', async () => {
    state.hidden = { 'ana@example.com': 43, 'beto@example.com': 1 }
    const el = mount()
    await nextTick()
    expect(row(el, 'Ana').textContent).toContain(
      "Doesn't see 43 modules you see",
    )
    expect(row(el, 'Beto').textContent).toContain(
      "Doesn't see 1 module you see",
    )
  })

  it('offers the owner to show them, and nobody else', async () => {
    state.hidden = { 'ana@example.com': 43 }
    state.admin = false
    let el = mount()
    await nextTick()
    expect(showAll(row(el, 'Ana'))).toBeUndefined()
    state.admin = true
    el = mount()
    await nextTick()
    expect(showAll(row(el, 'Beto'))).toBeUndefined()
    showAll(row(el, 'Ana')).click()
    await Promise.resolve()
    await Promise.resolve()
    expect(state.calls).toEqual([
      ['crm.api.user.show_my_modules', { user: 'ana@example.com' }],
      ['reload', 'crm.api.user.hidden_modules'],
    ])
  })
})
