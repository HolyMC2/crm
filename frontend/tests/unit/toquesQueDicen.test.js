import { createApp, h, reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { at, button, refusal, settle, text } from './helpers/planeacion.js'

const { call, insert } = vi.hoisted(() => ({ call: vi.fn(), insert: vi.fn() }))
const LAYOUT = [
  {
    sections: [
      {
        columns: [
          {
            fields: [
              { fieldname: 'title', label: 'Title' },
              { fieldname: 'content', label: 'Content' },
            ],
          },
        ],
      },
    ],
  },
]
vi.mock('frappe-ui', async () => {
  const { defineComponent, h: hh, reactive: live } = await import('vue')
  return {
    call: (...args) => call(...args),
    toast: { success: vi.fn(), error: vi.fn() },
    // As frappe-ui's: onError hears the refusal and the promise rejects too.
    createResource: (options) =>
      options.auto
        ? live({ data: LAYOUT })
        : live({
            loading: false,
            async submit(params) {
              this.loading = true
              try {
                const doc = await insert(params)
                options.onSuccess?.(doc)
                return doc
              } catch (error) {
                options.onError?.(error)
                throw error
              } finally {
                this.loading = false
              }
            },
          }),
    Button: defineComponent({
      props: ['label', 'loading'],
      setup: (props) => () =>
        hh(
          'button',
          { 'aria-busy': props.loading ? 'true' : undefined },
          props.label,
        ),
    }),
    Dialog: (_, { slots }) => hh('div', slots.default?.()),
    ErrorMessage: defineComponent({
      props: ['message'],
      setup: (props) => () => hh('p', { role: 'alert' }, props.message),
    }),
  }
})
vi.mock('@/data/document', async () => {
  const { reactive: live } = await import('vue')
  return {
    useDocument: () => ({
      document: live({ doc: {}, actions: [], save: { loading: false } }),
      scripts: {},
      triggerOnRender: async () => {},
      triggerOnBeforeCreate: async () => {},
    }),
  }
})
vi.mock('@/stores/global', () => ({ globalStore: () => ({}) }))
vi.mock('@/stores/users', () => ({
  usersStore: () => ({ isManager: () => false }),
}))
vi.mock('@/composables/modals', () => ({
  showQuickEntryModal: {},
  quickEntryProps: {},
}))
vi.mock('@/composables/settings', () => ({ isMobileView: { value: true } }))
vi.mock('@/utils', () => ({ setupCustomizations: vi.fn() }))
vi.mock('@/components/FieldLayout/FieldLayout.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/components/CustomActions.vue', () => ({
  default: { render: () => null },
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({
    push: vi.fn(),
    beforeEach: vi.fn(),
    currentRoute: { value: { fullPath: '/' } },
  }),
}))
vi.mock('@/utils/frappeApi', async (original) => ({
  ...(await original()),
  postMethod: (...args) => call(...args),
}))

import { Button, Dialog, ErrorMessage } from 'frappe-ui'
import GoalSheet from '@/components/metas/GoalSheet.vue'
import DoctypeModal from '@/components/Modals/DoctypeModal.vue'

let app
async function mount(component, props) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(component, props) })
  app.config.globalProperties.__ = globalThis.__
  // main.js registers these for every page.
  app
    .component('Button', Button)
    .component('Dialog', Dialog)
    .component('ErrorMessage', ErrorMessage)
  app.mount(host)
  await settle()
}
beforeEach(() => {
  call.mockReset()
  insert.mockReset()
})
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
})

describe('creating a record with something missing', () => {
  const open = (over = {}) =>
    mount(
      DoctypeModal,
      reactive({
        doctype: 'FCRM Note',
        doctypeTitle: 'Note',
        modelValue: true,
        ...over,
      }),
    )

  it('names the fields as the form does and leaves no error loose', async () => {
    const loose = vi.fn()
    process.on('unhandledRejection', loose)
    insert.mockRejectedValue(
      refusal('[FCRM Note, abc]: title, content', {
        status: 417,
        type: 'MandatoryError',
      }),
    )
    await open()
    button('Create').click()
    await settle()
    process.off('unhandledRejection', loose)
    expect(text(document.querySelector('[role="alert"]'))).toContain(
      'Title, Content',
    )
    expect(loose).not.toHaveBeenCalled()
  })

  it('shows it is working until the server answers, and hands over the record', async () => {
    let answer
    insert.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const onAfterInsert = vi.fn()
    await open({ onAfterInsert })
    button('Create').click()
    await settle()
    expect(button('Create').getAttribute('aria-busy')).toBe('true')
    answer({ name: 'NOTE-1' })
    await settle()
    expect(onAfterInsert).toHaveBeenCalledWith({ name: 'NOTE-1' })
  })
})

describe('a goal the server refuses', () => {
  it('says why beside the button, not at the end of the form', async () => {
    call.mockRejectedValue(
      refusal('Write the goal: a number above zero.', { status: 417 }),
    )
    await mount(GoalSheet, {
      catalog: {
        indicators: [
          { key: 'ventas', label: 'Ventas', unit: 'money', better: 'higher' },
        ],
      },
    })
    at('meta-save').click()
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('a number above zero'),
    )
    const said = document.querySelector('[role="alert"]')
    expect(text(said)).toBe('Write the goal: a number above zero.')
    expect(at('meta-form').contains(said)).toBe(false)
  })
})
