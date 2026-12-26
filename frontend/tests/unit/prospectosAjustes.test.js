import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, defineComponent, h, nextTick, reactive, ref } from 'vue'
import Sheet from '@/components/ventas/ProspectosAjustesSheet.vue'
import {
  followUpSentence,
  rememberProspectSettings,
  shopProspectSettings,
} from '@/utils/prospects'
import Modal from '@/components/Modals/ConvertToDealModal.vue'
import LeadModal from '@/components/Modals/LeadModal.vue'
import {
  conversionQueueReturn,
  safeQueueReturn,
} from '@/utils/salesQueueContext'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({ call: vi.fn(), resources: [] }))

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['Dialog', 'Switch', 'call', 'createResource', 'toast'])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      prospectosAjustes: () => ({ call: (...args) => state.call(...args) }),
      leadCreate: () => ({
        call: vi.fn(),
        toast: {},
        createResource: (options) => {
          const resource = reactive({ ...options, data: null, submit: vi.fn() })
          state.resources.push(resource)
          return resource
        },
        Dialog: defineComponent({
          setup(_, { slots }) {
            return () => h('div', slots.default?.())
          },
        }),
      }),
      leadConversion: () => ({
        call: (...args) => mocks.call(...args),
        createResource: () => reactive({ data: [] }),
        Dialog: defineComponent({
          setup(_, { slots }) {
            return () =>
              h('div', [slots.title?.(), slots.default?.(), slots.actions?.()])
          },
        }),
        Switch: defineComponent({
          props: { modelValue: Boolean },
          emits: ['update:modelValue'],
          setup(props, { emit }) {
            return () =>
              h(
                'button',
                { onClick: () => emit('update:modelValue', !props.modelValue) },
                String(props.modelValue),
              )
          },
        }),
      }),
    },
    () => base,
  )
})

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    BottomSheet: {
      props: ['open', 'title', 'subtitle'],
      setup:
        (p, { slots }) =>
        () =>
          p.open
            ? h('div', { 'data-sheet': p.title }, slots.default?.())
            : null,
    },
    Segmented: {
      props: ['modelValue', 'options', 'label'],
      emits: ['update:modelValue'],
      setup:
        (p, { emit, attrs }) =>
        () =>
          h(
            'div',
            attrs,
            p.options.map((o) =>
              h(
                'button',
                {
                  'data-segment': o.value,
                  'aria-pressed': String(p.modelValue === o.value),
                  onClick: () => emit('update:modelValue', o.value),
                },
                o.label,
              ),
            ),
          ),
    },
  }
})

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  push: vi.fn(),
  modal: vi.fn(),
  route: { name: 'Leads List', fullPath: '/leads?view=mine', query: {} },
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: mocks.push }),
  useRoute: () => mocks.route,
  onBeforeRouteLeave() {},
}))

vi.mock('@framework/ui', () => ({
  useTelemetry: () => ({ capture() {} }),
}))

vi.mock('@/data/document', () => ({
  useDocument: () => ({
    triggerConvertToDeal: async () => {},
    document: reactive({ doc: {} }),
  }),
}))

vi.mock('@/stores/users', () => ({
  usersStore: () => ({
    isManager: () => false,
    getUser: () => ({ name: 'seller@example.test' }),
  }),
}))

vi.mock('@/stores/session', () => ({
  sessionStore: () => ({ user: 'seller@example.test' }),
}))

vi.mock('@/stores/statuses', () => ({
  statusesStore: () => ({ statusOptions: () => [], getDealStatus: () => ({}) }),
}))

vi.mock('@/stores/meta', () => ({
  getMeta: () => ({ doctypeMeta: ref({ fields: [] }) }),
}))

vi.mock('@/composables/modals', () => ({
  showQuickEntryModal: ref(false),
  quickEntryProps: ref({}),
}))

vi.mock('@/composables/settings', () => ({ isMobileView: ref(false) }))

vi.mock('@/composables/doctypeModal', () => ({
  useDoctypeModal: () => ({ showModal: mocks.modal }),
}))

vi.mock('@/components/Controls/Link.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/components/FieldLayout/FieldLayout.vue', () => ({
  default: { render: () => null },
}))

vi.mock('@/components/Pipeline/PipelineSelector.vue', () => ({
  default: { render: () => null },
}))

// «Cómo registras prospectos» (crm.lead.settings): what the sheet shows, what
// a tap saves, how a refusal puts the tap back, and the origins the form offers.
describe('prospectosAjustes', () => {
  beforeAll(() => useStubs('prospectosAjustes'))

  const SETTINGS = {
    companies: false,
    inquiries: true,
    phone_required: true,
    first_follow_up: 'none',
    ask_salutation: false,
    ask_gender: false,
    retry_after: 'tomorrow',
    follow_up_message: '',
  }

  const STATE = {
    settings: SETTINGS,
    sources: [
      { name: 'Walk In', label: 'Mostrador', offered: true },
      { name: 'Cold Calling', label: 'Llamada en frío', offered: false },
    ],
    can_change: true,
  }

  let app, root, changed

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount(props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    changed = vi.fn()
    app = createApp({
      render: () =>
        h(Sheet, {
          open: true,
          inquiriesAvailable: true,
          onChanged: changed,
          ...props,
        }),
    })
    app.mount(root)
    await flush()
  }

  const $ = (sel) => root.querySelector(sel)

  const $$ = (sel) => [...root.querySelectorAll(sel)]

  const switchOf = (key) => $(`[data-ajuste="${key}"]`)

  afterEach(() => {
    app?.unmount()
    root?.remove()
    state.call.mockReset()
    delete globalThis.prospect_settings
  })

  describe('Cómo registras prospectos', () => {
    it('shows each choice with what it does now', async () => {
      state.call.mockResolvedValue(STATE)
      await mount()
      expect(state.call).toHaveBeenCalledWith(
        'crm.api.prospect_settings.get_settings',
      )
      expect(switchOf('companies').getAttribute('aria-checked')).toBe('false')
      expect(root.textContent).toContain(
        'Solo personas: prospectos y tratos sin empresa.',
      )
      expect(switchOf('phone_required').getAttribute('aria-checked')).toBe(
        'true',
      )
      expect($('[data-ajustes-seguimiento]').textContent).toContain(
        'Muelle no agenda nada',
      )
      const origins = $$('[data-ajustes-origen]').map((li) =>
        li.textContent.trim(),
      )
      expect(origins).toEqual(['Mostrador', 'Llamada en frío'])
      // what the page boot carries next
      expect(globalThis.prospect_settings).toEqual(SETTINGS)
    })

    it('leaves out the Consultas switch where the site has no Consultas', async () => {
      state.call.mockResolvedValue(STATE)
      await mount({ inquiriesAvailable: false })
      expect(switchOf('inquiries')).toBeNull()
      expect(switchOf('companies')).toBeTruthy()
    })

    it('saves a tap and tells the page', async () => {
      state.call.mockResolvedValueOnce(STATE)
      await mount()
      state.call.mockResolvedValueOnce({
        ...STATE,
        settings: { ...SETTINGS, companies: true },
      })
      switchOf('companies').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'crm.api.prospect_settings.save_settings',
        { changes: { companies: true } },
      )
      expect(switchOf('companies').getAttribute('aria-checked')).toBe('true')
      expect(changed).toHaveBeenCalledWith(
        expect.objectContaining({ companies: true }),
      )
      expect(globalThis.prospect_settings.companies).toBe(true)
    })

    it('puts a refused tap back and says why', async () => {
      state.call.mockResolvedValueOnce(STATE)
      await mount()
      state.call.mockRejectedValueOnce(
        Object.assign(new Error('x'), {
          messages: [
            'Solo el dueño o un gerente de ventas cambia cómo se registran los prospectos.',
          ],
        }),
      )
      $('[data-ajuste="first_follow_up"] [data-segment="tomorrow"]').click()
      await flush()
      expect(
        $('[data-ajuste="first_follow_up"] [data-segment="none"]').getAttribute(
          'aria-pressed',
        ),
      ).toBe('true')
      expect($('[data-ajustes-problema]').textContent).toContain(
        'Solo el dueño',
      )
      expect(changed).not.toHaveBeenCalled()
    })

    it('offers an origin again and adds a new one', async () => {
      state.call.mockResolvedValueOnce(STATE)
      await mount()
      state.call.mockResolvedValueOnce(STATE)
      $('[data-ajustes-origen="Cold Calling"] [role=switch]').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'crm.api.prospect_settings.set_source_offered',
        { name: 'Cold Calling', offered: 1 },
      )
      $('[data-ajustes-abrir-origen]').click()
      await flush()
      const input = $('[data-ajustes-nuevo-origen] input')
      input.value = '  TikTok '
      input.dispatchEvent(new Event('input'))
      state.call.mockResolvedValueOnce({
        ...STATE,
        sources: [
          ...STATE.sources,
          { name: 'TikTok', label: 'TikTok', offered: true },
        ],
      })
      $('[data-ajustes-nuevo-origen]').dispatchEvent(new Event('submit'))
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'crm.api.prospect_settings.add_source',
        { name: 'TikTok' },
      )
      expect($('[data-ajustes-nuevo-origen]')).toBeNull()
      expect($('[data-ajustes-origen="TikTok"]')).toBeTruthy()
    })
  })

  describe('the shop settings the pages read', () => {
    it('keeps the upstream forms on a server without them, and the boot after a save', () => {
      expect(shopProspectSettings().companies).toBe(true)
      rememberProspectSettings({ ...SETTINGS })
      expect(shopProspectSettings()).toEqual(SETTINGS)
      delete globalThis.prospect_settings
    })

    it('says what a new prospect gets under each first follow-up', () => {
      expect(followUpSentence('2h')).toContain('2 horas después')
      expect(followUpSentence('tomorrow')).toContain('al día siguiente')
      expect(followUpSentence('none')).toContain('no agenda nada')
    })

    it('saves when a follow-up nobody answered comes back', async () => {
      state.call.mockResolvedValueOnce(STATE)
      await mount()
      expect($('[data-ajustes-reintento]').textContent).toContain('mañana')
      state.call.mockResolvedValueOnce({
        ...STATE,
        settings: { ...SETTINGS, retry_after: '2h' },
      })
      $('[data-ajuste="retry_after"] [data-segment="2h"]').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'crm.api.prospect_settings.save_settings',
        { changes: { retry_after: '2h' } },
      )
      expect($('[data-ajustes-reintento]').textContent).toContain('2 horas')
    })

    it('writes the follow-up message with the tapped words and saves it', async () => {
      state.call.mockResolvedValueOnce(STATE)
      await mount()
      const box = $('[data-ajuste="follow_up_message"]')
      expect($('[data-ajustes-guardar-mensaje]')).toBeNull()
      box.value = 'Hola'
      box.dispatchEvent(new Event('input'))
      box.setSelectionRange(4, 4)
      $('[data-ajustes-token="{nombre}"]').click()
      await flush()
      expect(box.value).toBe('Hola {nombre}')
      state.call.mockResolvedValueOnce({
        ...STATE,
        settings: { ...SETTINGS, follow_up_message: 'Hola {nombre}' },
      })
      $('[data-ajustes-guardar-mensaje]').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'crm.api.prospect_settings.save_settings',
        { changes: { follow_up_message: 'Hola {nombre}' } },
      )
      expect($('[data-ajustes-guardar-mensaje]')).toBeNull()
    })
  })
})

/* eslint-disable vue/one-component-per-file -- Render stubs isolate the real conversion modal. */
describe('leadConversion', () => {
  beforeAll(() => useStubs('leadConversion'))

  const context = () => ({
    lead: {
      name: 'LEAD-1',
      lead_owner: 'owner@example.test',
      pipeline: 'sales-a',
      sales_company: 'Company A',
    },
    modified: '2026-09-26 10:00:00',
    contacts: [],
    organizations: [],
  })

  let cleanups = []

  beforeEach(() => {
    mocks.call.mockReset()
    mocks.push.mockReset()
    mocks.modal.mockReset()
  })

  afterEach(() => {
    for (const cleanup of cleanups) cleanup()
    cleanups = []
  })

  async function flush() {
    for (let i = 0; i < 15; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  async function mount(props = {}) {
    const el = document.createElement('div')
    document.body.append(el)
    const values = reactive({
      modelValue: true,
      lead: { name: 'LEAD-1' },
      ...props,
    })
    const app = createApp({ render: () => h(Modal, values) })
    app.config.globalProperties.__ = globalThis.__
    app.component(
      // eslint-disable-next-line vue/no-reserved-component-names -- frappe-ui registers this global name.
      'Button',
      defineComponent({
        props: {
          label: { type: String, default: '' },
          disabled: Boolean,
          loading: Boolean,
        },
        setup(p, { attrs }) {
          return () =>
            h(
              'button',
              { ...attrs, disabled: p.disabled || p.loading },
              p.label || attrs.icon,
            )
        },
      }),
    )
    app.component(
      'ErrorMessage',
      defineComponent({
        props: { message: { type: String, default: '' } },
        setup(p) {
          return () => h('p', { role: 'alert' }, p.message)
        },
      }),
    )
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return { el, values }
  }

  const button = (el, label) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent === label)

  const conversions = () =>
    mocks.call.mock.calls.filter(([method]) =>
      method.endsWith('convert_to_deal'),
    )

  describe('reviewed conversion UI', () => {
    it('does not convert until the current review loads, and reports a retryable load error', async () => {
      mocks.call
        .mockRejectedValueOnce(new TypeError('offline'))
        .mockResolvedValueOnce(context())
      const { el } = await mount()
      expect(button(el, 'Convert').disabled).toBe(true)
      expect(el.textContent).toContain('Could not load conversion review')
      button(el, 'Retry review').click()
      await flush()
      expect(button(el, 'Convert').disabled).toBe(false)
      expect(conversions()).toHaveLength(0)
    })
    it('retains explicit identity, pipeline and same UUID across an unknown result', async () => {
      mocks.call
        .mockResolvedValueOnce({
          ...context(),
          contacts: [{ name: 'CONTACT-A', full_name: 'Reviewed person' }],
        })
        .mockRejectedValueOnce(new TypeError('lost response'))
        .mockResolvedValueOnce('DEAL-1')
      const converted = vi.fn()
      const { el } = await mount({ onConverted: converted })
      button(el, 'Reviewed person').click()
      await flush()
      button(el, 'Convert').click()
      await flush()
      const original = structuredClone(conversions()[0][1])
      expect(original).toMatchObject({
        lead: 'LEAD-1',
        existing_contact: 'CONTACT-A',
        create_new_contact: false,
        expected_modified: context().modified,
        deal: { pipeline: 'sales-a', sales_company: 'Company A' },
      })
      expect(el.querySelector('fieldset').disabled).toBe(true)
      button(el, 'Check conversion').click()
      await flush()
      expect(conversions()[1][1]).toEqual(original)
      expect(converted).toHaveBeenCalledWith('DEAL-1')
      expect(mocks.push).not.toHaveBeenCalled()
      button(el, 'Schedule next step').click()
      await flush()
      expect(mocks.modal).toHaveBeenCalledWith(
        expect.objectContaining({
          doctype: 'CRM Task',
          defaults: expect.objectContaining({
            reference_doctype: 'CRM Deal',
            reference_docname: 'DEAL-1',
            assigned_to: 'owner@example.test',
          }),
        }),
      )
      button(el, 'Open deal').click()
      await flush()
      expect(mocks.push).toHaveBeenCalledWith({
        name: 'Deal',
        params: { dealId: 'DEAL-1' },
        query: { returnTo: '/leads?view=mine' },
      })
    })
    it('locks a double-click and reconciles an existing result without another write', async () => {
      let resolve
      mocks.call.mockResolvedValueOnce(context()).mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolve = done
          }),
      )
      const { el } = await mount()
      button(el, 'Convert').click()
      button(el, 'Convert').click()
      await flush()
      expect(conversions()).toHaveLength(1)
      resolve('DEAL-1')
      await flush()
      expect(el.textContent).toContain('Lead converted to DEAL-1')
    })
    it('retains a refused draft and requires a fresh review after stale source data', async () => {
      mocks.call.mockResolvedValueOnce(context()).mockRejectedValueOnce({
        exc_type: 'TimestampMismatchError',
        messages: ['Lead changed'],
      })
      const failed = vi.fn()
      const { el } = await mount({ onFailed: failed })
      button(el, 'Convert').click()
      await flush()
      expect(failed).toHaveBeenCalledWith('Lead changed')
      expect(button(el, 'Convert').disabled).toBe(true)
      expect(button(el, 'Retry review')).toBeDefined()
    })
    it('returns a native record conversion to its originating work queue', async () => {
      const prior = { ...mocks.route }
      mocks.route.name = 'Lead'
      mocks.route.fullPath = '/leads/LEAD-1'
      mocks.route.query = { returnTo: '/tasks/view/list?view=today' }
      try {
        mocks.call.mockResolvedValueOnce({
          ...context(),
          existing_deal: 'DEAL-OLD',
        })
        const { el } = await mount()
        button(el, 'Return to queue').click()
        await flush()
        expect(mocks.push).toHaveBeenCalledWith('/tasks/view/list?view=today')
      } finally {
        Object.assign(mocks.route, prior)
      }
    })
    it('offers the authorized existing deal without issuing conversion again', async () => {
      mocks.call.mockResolvedValueOnce({
        ...context(),
        existing_deal: 'DEAL-OLD',
      })
      const converted = vi.fn()
      const { el } = await mount({ onConverted: converted })
      expect(button(el, 'Convert')).toBeUndefined()
      expect(converted).toHaveBeenCalledWith('DEAL-OLD')
      expect(conversions()).toHaveLength(0)
    })
  })

  describe('bounded queue return', () => {
    it('preserves list view context and rejects external or record destinations', () => {
      expect(safeQueueReturn('/tasks/view/kanban?view=mine')).toBe(
        '/tasks/view/kanban?view=mine',
      )
      for (const path of [
        'https://example.test',
        '//example.test',
        '/app/sales-order/X',
        '/leads/PRIVATE',
        '/leads\\evil',
      ])
        expect(safeQueueReturn(path)).toBe('')
      expect(
        conversionQueueReturn({
          fullPath: '/leads/LEAD-1',
          query: { view: 'Team A', viewType: 'kanban' },
        }),
      ).toBe('/leads/view/kanban?view=Team+A')
    })
  })
})

// Prospectos «Nuevo prospecto»: the new prospect opens on the record every row opens.
describe('leadCreate', () => {
  beforeAll(() => useStubs('leadCreate'))

  let app, el

  afterEach(() => {
    app?.unmount()
    el?.remove()
    state.resources = []
    mocks.push.mockReset()
  })

  describe('after «Crear»', () => {
    it('opens the new prospect in Prospecto', async () => {
      el = document.createElement('div')
      document.body.append(el)
      app = createApp({ render: () => h(LeadModal, { modelValue: true }) })
      app.config.globalProperties.__ = globalThis.__
      app.component(
        // eslint-disable-next-line vue/no-reserved-component-names -- frappe-ui registers this global name.
        'Button',
        defineComponent({
          props: { label: { type: String, default: '' } },
          setup:
            (p, { attrs }) =>
            () =>
              h('button', attrs, p.label),
        }),
      )
      app.component('ErrorMessage', { render: () => null })
      app.mount(el)
      await nextTick()
      ;[...el.querySelectorAll('button')]
        .find((b) => b.textContent === 'Create')
        .click()
      await Promise.resolve()
      await nextTick()
      const insert = state.resources.find(
        (r) => r.url === 'frappe.client.insert',
      )
      const [, handlers] = insert.submit.mock.calls[0]
      handlers.onSuccess({ name: 'CRM-LEAD-2026-00042' })
      expect(mocks.push).toHaveBeenCalledExactlyOnceWith({
        name: 'Prospecto',
        params: { leadId: 'CRM-LEAD-2026-00042' },
      })
    })
  })
})
