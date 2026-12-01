// «Mejorar el texto» in a composer: shown only with a draft and Marketing AI on,
// it asks the server for the rewrite and puts the answer in the draft, with
// «Deshacer». A draft changed while the server answers keeps the person's words.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive, ref } from 'vue'

const context = vi.hoisted(() => ({
  call: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  features: { data: { enable_ai: true }, loading: false, fetch: vi.fn() },
}))
vi.mock('frappe-ui', () => ({
  call: (...args) => context.call(...args),
  createResource: () => context.features,
  toast: { success: context.success, error: context.error },
  // The menu as plain buttons: what a tap on each choice does is the contract.
  Dropdown: {
    props: ['options'],
    setup(props, { slots }) {
      return () =>
        h('div', [
          slots.default?.({ open: false }),
          ...props.options.map((option) =>
            h(
              'button',
              { 'data-option': option.label, onClick: option.onClick },
              option.label,
            ),
          ),
        ])
    },
  },
}))
vi.mock('@/utils/crmCapabilities', async () => {
  const { ref } = await import('vue')
  return { addonAvailable: ref(true) }
})
import RewriteMenu from '@/components/doco/inbox/RewriteMenu.vue'

const cleanups = []
beforeEach(() => {
  context.call.mockReset()
  context.success.mockReset()
  context.error.mockReset()
  context.features.data = { enable_ai: true }
})
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

async function flush() {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
function mount(values) {
  const props = reactive({
    referenceDoctype: 'CRM Deal',
    referenceName: 'CRM-DEAL-0001',
    text: '',
    ...values,
  })
  const updates = ref([])
  const el = document.createElement('div')
  document.body.append(el)
  const app = createApp({
    render: () =>
      h(RewriteMenu, {
        ...props,
        onUpdate: (text) => {
          updates.value.push(text)
          props.text = text
        },
      }),
  })
  app.config.globalProperties.__ = globalThis.__
  app.mount(el)
  cleanups.push(() => {
    app.unmount()
    el.remove()
  })
  return { el, props, updates }
}
const pick = async (el, label) => {
  el.querySelector(`[data-option="${label}"]`).click()
  await flush()
}

describe('RewriteMenu', () => {
  it('shows only while there is a draft and Marketing AI is on', async () => {
    const { el, props } = mount({ text: '   ' })
    expect(el.querySelector('[data-testid="rewrite-menu"]')).toBeNull()
    props.text = 'ya esta tu equipo'
    await nextTick()
    expect(el.querySelector('[data-testid="rewrite-menu"]')).not.toBeNull()
    expect(
      [...el.querySelectorAll('[data-option]')].map((b) => b.textContent),
    ).toEqual([
      'Que se entienda mejor',
      'Corregir ortografía',
      'Más corto',
      'Más amable',
      'Más formal',
    ])
    context.features.data = { enable_ai: false }
    props.text = 'otra cosa'
    await nextTick()
    expect(el.querySelector('[data-testid="rewrite-menu"]')).toBeNull()
  })

  it('puts the rewritten text in the draft and «Deshacer» brings the old one back', async () => {
    context.call.mockResolvedValue({
      text: 'Buenas tardes, su equipo ya está listo.',
    })
    const { el, updates } = mount({ text: 'ya esta tu equipo' })
    await pick(el, 'Más formal')
    expect(context.call).toHaveBeenCalledWith(
      'doco_marketing.api.inbox.rewrite_reply',
      {
        reference_doctype: 'CRM Deal',
        reference_name: 'CRM-DEAL-0001',
        text: 'ya esta tu equipo',
        action: 'formal',
      },
    )
    expect(updates.value).toEqual(['Buenas tardes, su equipo ya está listo.'])
    const [, options] = context.success.mock.calls[0]
    expect(options.action.label).toBe('Deshacer')
    options.action.onClick()
    expect(updates.value.at(-1)).toBe('ya esta tu equipo')
  })

  it('keeps the person’s words when they typed while the server answered', async () => {
    let answer
    context.call.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const { el, props, updates } = mount({ text: 'hola' })
    el.querySelector('[data-option="Más corto"]').click()
    props.text = 'hola, ¿cómo estás?'
    answer({ text: 'Hola.' })
    await flush()
    expect(updates.value).toEqual([])
    expect(context.success).not.toHaveBeenCalled()
  })

  it('says why when the server refuses, and leaves the draft alone', async () => {
    context.call.mockRejectedValue({
      messages: [
        'La IA no pudo reescribirla sin cambiar un dato. Tu texto sigue igual.',
      ],
    })
    const { el, updates } = mount({ text: 'llega en 3 días' })
    await pick(el, 'Más amable')
    expect(updates.value).toEqual([])
    expect(context.error).toHaveBeenCalledWith(
      'La IA no pudo reescribirla sin cambiar un dato. Tu texto sigue igual.',
    )
  })
})
