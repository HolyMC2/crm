import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { setConfig } from '../../node_modules/frappe-ui/src/utils/config.ts'
import {
  canConvertPerson,
  capturePayload,
  inquiryError,
  inquiryNotificationRoute,
  newCaptureDraft,
  newPerson,
  requestGate,
  safeSourceUrl,
  toLocalDatetime,
  toSystemDatetime,
  validateCapture,
  validatePerson,
} from '@/utils/inquiries'
import { createApp, defineComponent, h, nextTick, reactive, ref } from 'vue'
import CaptureForm from '@/components/Inquiries/CaptureForm.vue'
import InquiryDetail from '@/components/Inquiries/InquiryDetail.vue'
import { useInquiryWorkspace } from '@/components/Inquiries/useInquiryWorkspace'
import { gateRoute, navItemVisible } from '@/utils/crmCapabilities'
import Workspace from '@/components/Offers/OfferWorkspace.vue'
import { useOfferState } from '@/components/Offers/offerState'
import OrderContinuation from '@/components/Commerce/OrderContinuation.vue'
import DealOrders from '@/components/Commerce/DealOrders.vue'
import {
  createCommerceState,
  persistCommand,
  restoreCommand,
  useCommerceState,
} from '@/components/Commerce/commerceState'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      inquiries: async () => {
        const dates = await import(
          '../../node_modules/frappe-ui/src/utils/dayjs.ts'
        )
        const config = await import(
          '../../node_modules/frappe-ui/src/utils/config.ts'
        )
        return {
          dayjsLocal: dates.dayjsLocal,
          dayjs: dates.dayjs,
          getConfig: config.getConfig,
        }
      },
      inquiryComponents: async () => {
        const dates = await import(
          '../../node_modules/frappe-ui/src/utils/dayjs.ts'
        )
        const config = await import(
          '../../node_modules/frappe-ui/src/utils/config.ts'
        )
        return {
          call: (...args) => {
            api.calls.push(args)
            return api.behavior(...args)
          },
          dayjsLocal: dates.dayjsLocal,
          dayjs: dates.dayjs,
          getConfig: config.getConfig,
        }
      },
      inquiryWorkspace: () => ({
        call: (...args) => {
          api.calls.push(args)
          return api.behavior(...args)
        },
        dayjsLocal: vi.fn(),
        dayjs: vi.fn(),
        getConfig: vi.fn(),
      }),
      offersWorkspace: async () => {
        // Keep the real pinned timezone parser/config; only the RPC transport is stubbed.
        const dates = await import(
          '../../node_modules/frappe-ui/src/utils/dayjs.ts'
        )
        const config = await import(
          '../../node_modules/frappe-ui/src/utils/config.ts'
        )
        return { ...dates, ...config, call: (...args) => api2.call(...args) }
      },
      orderContinuation: () => ({ call: (...args) => api3.call(...args) }),
    },
    importOriginal,
  ),
)

const api = vi.hoisted(() => ({ calls: [], behavior: async () => ({}) }))

vi.mock('@/components/Controls/Link.vue', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      inquiryComponents: () => ({
        default: defineComponent({
          props: ['modelValue', 'doctype'],
          emits: ['update:modelValue'],
          setup(props, { emit }) {
            return () =>
              h('input', {
                'data-testid': 'lead-picker',
                'data-doctype': props.doctype,
                value: props.modelValue,
                onInput: (e) => emit('update:modelValue', e.target.value),
              })
          },
        }),
      }),
      offersWorkspace: () => ({
        default: { render: () => null },
      }),
    },
    importOriginal,
  ),
)

const api2 = vi.hoisted(() => ({ call: vi.fn(), leave: null, update: null }))

vi.mock('@/stores/users', () => ({ usersStore: () => knownUsers }))

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      offersWorkspace: () => ({
        onBeforeRouteLeave: (fn) => {
          api2.leave = fn
        },
        onBeforeRouteUpdate: (fn) => {
          api2.update = fn
        },
      }),
      orderContinuation: () => ({
        onBeforeRouteLeave: (fn) => {
          api3.leave = fn
        },
        onBeforeRouteUpdate: (fn) => {
          api3.update = fn
        },
      }),
    },
    importOriginal,
  ),
)

const knownUsers = reactive({ allUsers: [] })

const api3 = vi.hoisted(() => ({ call: vi.fn(), leave: null, update: null }))

describe('inquiries', () => {
  beforeAll(() => useStubs('inquiries'))

  describe('inquiry input and identity boundaries', () => {
    it('creates independent request IDs without guessing a person', () => {
      const a = newCaptureDraft()
      const b = newCaptureDraft()
      expect(a.client_request_id).not.toBe(b.client_request_id)
      expect(a.people).toEqual([])
      expect(a.source_type).toBe('Manual')
    })

    it('requires a title and source context, validates bounded inputs and explicit roles', () => {
      const draft = newCaptureDraft()
      expect(validateCapture(draft)).toContain('título')
      draft.title = 'Consulta de servicio'
      expect(validateCapture(draft)).toContain('enlace o el texto')
      draft.source_text = 'Contexto público'
      expect(validateCapture(draft)).toBe('')
      draft.people = [
        { ...newPerson(), display_name: '@referente', role: 'Buyer' },
      ]
      expect(validateCapture(draft)).toContain('papel')
      draft.people[0].role = 'Referrer'
      expect(validateCapture(draft)).toBe('')
      draft.source_text = 'x'.repeat(20001)
      expect(validateCapture(draft)).toContain('20000')
      expect(
        validatePerson({
          ...newPerson(),
          display_name: 'Ana',
          phone: '1'.repeat(41),
        }),
      ).toContain('40')
      expect(
        validatePerson({ ...newPerson(), display_name: 'Ana', email: 'bad' }),
      ).toContain('correo')
    })

    it('accepts only http(s) source links without credentials', () => {
      for (const value of [
        'javascript:alert(1)',
        'data:text/html,test',
        '//example.com',
        'https://user:pass@example.com',
        'broken',
      ]) {
        expect(safeSourceUrl(value)).toBe('')
      }
      expect(safeSourceUrl(' https://example.com/post?id=1 ')).toBe(
        'https://example.com/post?id=1',
      )
    })

    it('omits forged child and provenance fields and preserves plain text without rendering HTML', () => {
      const payload = capturePayload({
        ...newCaptureDraft(),
        title: ' Captura ',
        source_text: '<b>Original</b>',
        capture_key: 'forged',
        owner: 'someone',
        people: [
          {
            ...newPerson(),
            display_name: ' Persona ',
            lead: 'LEAD-1',
            person_key: 'forged',
          },
        ],
      })
      expect(payload.title).toBe('Captura')
      expect(payload.source_text).toBe('<b>Original</b>')
      expect(payload).not.toHaveProperty('capture_key')
      expect(payload).not.toHaveProperty('owner')
      expect(payload.people).toEqual([
        { display_name: 'Persona', role: 'Requester', email: '', phone: '' },
      ])
    })

    it('blocks referrers, closed inquiries, linked people and redacted conversion receipts', () => {
      expect(canConvertPerson({ role: 'Referrer' }, 'New')).toBe(false)
      expect(canConvertPerson({ role: 'Requester' }, 'Closed')).toBe(false)
      expect(canConvertPerson({ role: 'Requester', lead: 'L-1' }, 'New')).toBe(
        false,
      )
      expect(
        canConvertPerson(
          {
            role: 'Requester',
            lead: null,
            converted_at: '2026-09-09 09:00:00',
          },
          'New',
        ),
      ).toBe(false)
      expect(canConvertPerson({ role: 'Requester' }, 'New')).toBe(true)
      expect(
        canConvertPerson({ role: 'Interested Person' }, 'In Progress'),
      ).toBe(true)
    })
  })

  describe('inquiry datetime conversion', () => {
    it('roundtrips from site timezone into user local time with seconds', () => {
      setConfig('systemTimezone', 'America/Mazatlan')
      setConfig('localTimezone', 'America/New_York')
      expect(toLocalDatetime('2026-09-09 09:30:15')).toBe('2026-09-09T12:30:15')
      expect(toSystemDatetime('2026-09-09T12:30:15')).toBe(
        '2026-09-09 09:30:15',
      )
      expect(toSystemDatetime('2026-09-09T12:30')).toBe('2026-09-09 09:30:00')
      expect(toSystemDatetime('')).toBeNull()
      expect(toLocalDatetime(null)).toBe('')
    })

    it('uses the local timezone seasonal offset instead of a fixed offset', () => {
      setConfig('systemTimezone', 'America/Mazatlan')
      setConfig('localTimezone', 'America/New_York')
      expect(toLocalDatetime('2026-12-09 09:30:00')).toBe('2026-12-09T11:30:00')
      expect(toSystemDatetime('2026-12-09T11:30')).toBe('2026-12-09 09:30:00')
    })
  })

  describe('inquiry request and failure handling', () => {
    it('opens inquiry assignment notifications using the native query route', () => {
      expect(
        inquiryNotificationRoute({
          route_name: 'Inquiries',
          reference_name: 'INQ-42',
        }),
      ).toEqual({ name: 'Inquiries', query: { name: 'INQ-42' } })
      expect(
        inquiryNotificationRoute({
          route_name: 'Lead',
          reference_name: 'LEAD-1',
        }),
      ).toBeNull()
      expect(inquiryNotificationRoute({ route_name: 'Inquiries' })).toBeNull()
    })
    it('rejects older requests and responses from a different actor', () => {
      let context = 'actor-a:INQ-1'
      const gate = requestGate(() => context)
      const a = gate.begin()
      const b = gate.begin()
      expect(gate.current(a)).toBe(false)
      expect(gate.current(b)).toBe(true)
      context = 'actor-b:INQ-1'
      expect(gate.current(b)).toBe(false)
      const c = gate.begin()
      gate.invalidate()
      expect(gate.current(c)).toBe(false)
    })

    it('distinguishes permission, concurrency, missing schema and transport errors', () => {
      expect(inquiryError({ exc_type: 'PermissionError' }).kind).toBe(
        'permission',
      )
      expect(inquiryError({ exc_type: 'TimestampMismatchError' }).kind).toBe(
        'conflict',
      )
      expect(
        inquiryError({
          exc_type: 'ValidationError',
          messages: ['Native inquiries are not installed yet.'],
        }).kind,
      ).toBe('unavailable')
      expect(inquiryError(new TypeError('Failed to fetch')).kind).toBe(
        'connection',
      )
      expect(
        inquiryError({
          exc_type: 'ValidationError',
          messages: ['Choose <b>a role</b>.'],
        }).message,
      ).toBe('Choose  a role .')
    })
  })
})

describe('inquiryComponents', () => {
  beforeAll(() => useStubs('inquiryComponents'))

  const mounted = []

  async function flush() {
    await Promise.resolve()
    await nextTick()
    await Promise.resolve()
  }

  function deferred() {
    let resolve, reject
    const promise = new Promise((ok, no) => {
      resolve = ok
      reject = no
    })
    return { promise, resolve, reject }
  }

  function mount(component, props) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp({ render: () => h(component, props) })
    app.component(
      'RouterLink',
      defineComponent({
        props: ['to'],
        setup(props, { slots }) {
          return () =>
            h(
              'a',
              { 'data-route': JSON.stringify(props.to) },
              slots.default?.(),
            )
        },
      }),
    )
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    mounted.push({ app, el })
    return el
  }

  async function input(el, selector, value) {
    const field = el.querySelector(selector)
    field.value = value
    field.dispatchEvent(
      new Event(
        field.tagName === 'SELECT' || field.type === 'radio'
          ? 'change'
          : 'input',
        { bubbles: true },
      ),
    )
    await nextTick()
  }

  async function submit(el, selector) {
    el.querySelector(selector).dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    )
    await flush()
  }

  const inquiry = (extra = {}) => ({
    name: 'INQ-1',
    title: 'Consulta inicial',
    status: 'New',
    can_write: true,
    source_type: 'Manual',
    source_text: 'Texto público',
    source_url: 'https://example.test/post',
    assigned_to: 'staff@example.test',
    modified: 'v1',
    people: [],
    ...extra,
  })

  beforeEach(() => {
    api.calls = []
    api.behavior = async () => inquiry()
  })

  afterEach(() => {
    mounted.splice(0).forEach(({ app, el }) => {
      app.unmount()
      el.remove()
    })
  })

  describe('manual inquiry capture', () => {
    it('keeps input and the same request ID across failed retries, then resets on success', async () => {
      let fail = true
      api.behavior = async () => {
        if (fail) throw new TypeError('Failed to fetch')
        return inquiry()
      }
      const created = []
      const el = mount(CaptureForm, {
        actor: 'staff',
        currentActor: () => 'staff',
        onCreated: (value) => created.push(value),
      })
      await input(el, '[name="title"]', 'Reparación consultada')
      await input(
        el,
        '[name="source_text"]',
        'Un vecino pregunta por una reparación',
      )
      await submit(el, 'form')
      expect(el.querySelector('[role="alert"]').textContent).toContain(
        'Conservamos tu borrador',
      )
      expect(el.querySelector('[name="title"]').value).toBe(
        'Reparación consultada',
      )
      expect(el.querySelector('fieldset').disabled).toBe(true)
      expect(created).toEqual([])
      const first = JSON.parse(JSON.stringify(api.calls[0][1].payload))
      fail = false
      await submit(el, 'form')
      expect(api.calls[1][1].payload).toEqual(first)
      expect(created).toHaveLength(1)
      expect(el.querySelector('[name="title"]').value).toBe('')
      await input(el, '[name="title"]', 'Otra consulta')
      await input(el, '[name="source_text"]', 'Otro texto')
      await submit(el, 'form')
      expect(api.calls[2][1].payload.client_request_id).not.toBe(
        first.client_request_id,
      )
    })

    it('changes request identity only through an explicit new-capture action after failure', async () => {
      api.behavior = async () => {
        throw { exc_type: 'ValidationError', messages: ['Revisa el texto.'] }
      }
      const el = mount(CaptureForm, {
        actor: 'staff',
        currentActor: () => 'staff',
      })
      await input(el, '[name="title"]', 'Consulta')
      await input(el, '[name="source_text"]', 'Texto')
      await submit(el, 'form')
      const id = api.calls[0][1].payload.client_request_id
      el.querySelector('[data-testid="capture-new-attempt"]').click()
      await nextTick()
      expect(el.querySelector('fieldset').disabled).toBe(false)
      expect(el.querySelector('[name="source_text"]').value).toBe('Texto')
      await input(el, '[name="source_text"]', 'Texto corregido')
      await submit(el, 'form')
      expect(api.calls[1][1].payload.client_request_id).not.toBe(id)
    })

    it('guards duplicate submits and never emits an old actor’s late capture response', async () => {
      const pending = deferred()
      api.behavior = () => pending.promise
      const actor = ref('staff')
      const created = []
      const el = mount(CaptureForm, {
        actor: 'staff',
        currentActor: () => actor.value,
        onCreated: (value) => created.push(value),
      })
      await input(el, '[name="title"]', 'Consulta privada')
      await input(el, '[name="source_text"]', 'Texto')
      await submit(el, 'form')
      await submit(el, 'form')
      expect(api.calls).toHaveLength(1)
      actor.value = 'other'
      pending.resolve(inquiry())
      await flush()
      expect(created).toEqual([])
      expect(el.querySelector('[name="title"]').value).toBe('')
    })

    it('collects separate people and sends their explicit roles without automatic matching', async () => {
      const el = mount(CaptureForm, {
        actor: 'staff',
        currentActor: () => 'staff',
      })
      await input(el, '[name="title"]', 'Dos personas')
      await input(el, '[name="source_text"]', 'Conversación')
      el.querySelector('[data-testid="capture-add-person"]').click()
      await nextTick()
      await input(el, '[data-field="display_name"]', '@referente')
      await input(el, '[data-field="role"]', 'Referrer')
      await submit(el, 'form')
      expect(api.calls).toHaveLength(1)
      expect(api.calls[0][1].payload.people).toEqual([
        { display_name: '@referente', role: 'Referrer', email: '', phone: '' },
      ])
    })
  })

  describe('inquiry detail actions', () => {
    it('renders source text as plain text and hides unsafe source URLs', () => {
      const el = mount(InquiryDetail, {
        inquiry: inquiry({
          source_text: '<img src=x onerror="alert(1)">',
          source_url: 'javascript:alert(1)',
        }),
        mutate: async () => null,
      })
      expect(
        el.querySelector('[data-testid="inquiry-source-text"]').textContent,
      ).toContain('<img')
      expect(el.querySelector('img')).toBeNull()
      expect(el.querySelector('[href]')).toBeNull()
    })

    it('only offers conversion for distinct unconverted prospects, including redacted lead protection', () => {
      const el = mount(InquiryDetail, {
        inquiry: inquiry({
          people: [
            { person_key: 'ref', display_name: 'Referente', role: 'Referrer' },
            {
              person_key: 'one',
              display_name: 'Interesada',
              role: 'Interested Person',
            },
            {
              person_key: 'two',
              display_name: 'Solicitante',
              role: 'Requester',
            },
            {
              person_key: 'hidden',
              display_name: 'Convertida',
              role: 'Requester',
              lead: null,
              lead_accessible: false,
              converted_at: '2026-09-09 09:00:00',
            },
          ],
        }),
        mutate: async () => null,
      })
      expect(
        el.querySelector('[data-person="ref"] [data-testid="select-prospect"]'),
      ).toBeNull()
      expect(
        el.querySelector(
          '[data-person="hidden"] [data-testid="select-prospect"]',
        ),
      ).toBeNull()
      expect(
        el.querySelectorAll('[data-testid="select-prospect"]'),
      ).toHaveLength(2)
    })

    it('creates for the selected person and links another only after explicit lead selection', async () => {
      const mutations = []
      const props = reactive({
        inquiry: inquiry({
          people: [
            { person_key: 'one', display_name: 'Primera', role: 'Requester' },
            {
              person_key: 'two',
              display_name: 'Segunda',
              role: 'Interested Person',
            },
          ],
        }),
        mutate: async (method, args) => {
          mutations.push([method, args])
          props.inquiry = {
            ...props.inquiry,
            people: props.inquiry.people.map((person) =>
              person.person_key === args.person_key
                ? {
                    ...person,
                    lead: args.existing_lead || 'NEW-LEAD',
                    lead_accessible: true,
                  }
                : person,
            ),
          }
          return {
            inquiry: props.inquiry,
            lead: args.existing_lead || 'NEW-LEAD',
            created: !args.existing_lead,
          }
        },
      })
      const el = mount(InquiryDetail, props)
      el.querySelector(
        '[data-person="one"] [data-testid="select-prospect"]',
      ).click()
      await nextTick()
      await submit(el, '[data-person="one"] form')
      expect(mutations[0]).toEqual(['convert_person', { person_key: 'one' }])
      expect(el.querySelector('[data-person="one"] a').dataset.route).toContain(
        'NEW-LEAD',
      )
      el.querySelector(
        '[data-person="two"] [data-testid="select-prospect"]',
      ).click()
      await nextTick()
      el.querySelector('[data-person="two"] [value="link"]').click()
      await nextTick()
      await submit(el, '[data-person="two"] form')
      expect(mutations).toHaveLength(1)
      expect(el.querySelector('[role="alert"]').textContent).toContain(
        'explícitamente',
      )
      await input(el, '[data-testid="lead-picker"]', 'EXISTING-42')
      await submit(el, '[data-person="two"] form')
      expect(mutations[1]).toEqual([
        'convert_person',
        { person_key: 'two', existing_lead: 'EXISTING-42' },
      ])
    })

    it('preserves follow-up drafts after a conflict and a reload of server values', async () => {
      const mutations = []
      const props = reactive({
        inquiry: inquiry(),
        mutate: async (method, args) => {
          mutations.push([method, args])
          return null
        },
        error: null,
      })
      const el = mount(InquiryDetail, props)
      await input(el, '[name="detail-title"]', 'Borrador pendiente')
      await input(el, '[name="next_action_at"]', '2026-09-12T09:30:00')
      await submit(el, 'form')
      props.error = { kind: 'conflict', message: 'Recarga la consulta.' }
      props.inquiry = inquiry({
        title: 'Otro usuario editó',
        assigned_to: 'new-owner@example.test',
        modified: 'v2',
      })
      await nextTick()
      expect(el.querySelector('h2').textContent).toBe('Otro usuario editó')
      expect(el.querySelector('[name="detail-title"]').value).toBe(
        'Borrador pendiente',
      )
      expect(el.querySelector('[name="next_action_at"]').value).toContain(
        '2026-09-12T09:30',
      )
      expect(el.querySelector('[name="assigned_to"]').value).toBe(
        'new-owner@example.test',
      )
      await submit(el, 'form')
      expect(mutations.at(-1)[1].values.title).toBe('Borrador pendiente')
      expect(mutations.at(-1)[1].values).not.toHaveProperty('assigned_to')
    })

    it('shows explicit close/reopen and prevents write controls on read-only detail', async () => {
      const calls = []
      const props = reactive({
        inquiry: inquiry(),
        mutate: async (method, args) => {
          calls.push([method, args])
          props.inquiry = { ...props.inquiry, ...args.values }
          return props.inquiry
        },
      })
      const el = mount(InquiryDetail, props)
      el.querySelector('[data-testid="detail-close"]').click()
      await flush()
      expect(calls[0]).toEqual([
        'update_inquiry',
        { values: { status: 'Closed' } },
      ])
      expect(el.querySelector('[data-testid="detail-add-person"]')).toBeNull()
      expect(el.querySelector('[data-testid="detail-close"]').textContent).toBe(
        'Reabrir consulta',
      )
      el.querySelector('[data-testid="detail-close"]').click()
      await flush()
      expect(calls[1][1]).toEqual({ values: { status: 'New' } })
      props.inquiry = inquiry({ can_write: false })
      await nextTick()
      expect(el.querySelector('fieldset').disabled).toBe(true)
      expect(el.querySelector('[data-testid="detail-add-person"]')).toBeNull()
    })
  })

  describe('inquiry source evidence', () => {
    const evidence = (extra = {}) => ({
      version: 1,
      mode: 'automatic',
      provider: 'Messenger',
      account_id: '970000000000031',
      source_kind: 'lead_ad',
      source_id: 'fictional-source-31',
      form_id: 'fictional-form-31',
      leadgen_id: 'fictional-response-31',
      purpose_statement: 'Responder a la solicitud de reparación de pantalla.',
      response_channel: 'Phone call',
      submitted_at: '2026-09-10 10:30:00',
      original_respondent: {
        display_name: 'Solicitante del formulario',
        role: 'Requester',
        email: 'original@example.test',
        phone: '+15555550131',
      },
      ...extra,
    })

    it.each([undefined, null])(
      'hides absent evidence (%s) and preserves the existing source context',
      (source_evidence) => {
        const el = mount(InquiryDetail, {
          inquiry: inquiry({ source_evidence }),
          mutate: vi.fn(),
        })
        expect(
          el.querySelector('[data-testid="inquiry-source-evidence"]'),
        ).toBeNull()
        expect(
          el.querySelector('[data-testid="inquiry-source-text"]').textContent,
        ).toBe('Texto público')
        expect(el.querySelector('a[href]').getAttribute('href')).toBe(
          'https://example.test/post',
        )
      },
    )

    it('keeps original form purpose and respondent separate when another person is added', async () => {
      const original = evidence()
      const snapshot = JSON.stringify(original)
      const mutate = vi.fn()
      const props = reactive({
        inquiry: inquiry({ source_evidence: original }),
        mutate,
      })
      const el = mount(InquiryDetail, props)
      const block = el.querySelector('[data-testid="inquiry-source-evidence"]')
      expect(block.textContent).toContain(
        'Finalidad de contacto del formulario',
      )
      expect(
        block.querySelector('[data-testid="inquiry-form-purpose"]').textContent,
      ).toContain(original.purpose_statement)
      expect(block.textContent).toContain('Llamada telefónica')
      expect(block.textContent).toContain('Captura automática')
      expect(block.textContent).toContain('Formulario de anuncio')
      expect(block.textContent).toContain(original.form_id)
      expect(block.textContent).toContain(original.leadgen_id)
      expect(block.textContent).toContain(original.submitted_at)

      props.inquiry = {
        ...props.inquiry,
        people: [
          {
            person_key: 'added',
            display_name: 'Otra persona interesada',
            role: 'Interested Person',
            email: 'added@example.test',
          },
        ],
      }
      await nextTick()
      const respondent = block.querySelector(
        '[data-testid="inquiry-original-respondent"]',
      )
      expect(respondent.textContent).toContain(
        original.original_respondent.display_name,
      )
      expect(respondent.textContent).toContain(
        original.original_respondent.email,
      )
      expect(respondent.textContent).toContain(
        original.original_respondent.phone,
      )
      expect(block.textContent).not.toContain('Otra persona interesada')
      const added = el.querySelector('[data-person="added"]')
      expect(added.textContent).toContain('Otra persona interesada')
      expect(added.textContent).not.toContain(original.purpose_statement)
      expect(added.textContent).not.toContain(
        original.original_respondent.email,
      )
      expect(block.textContent).toContain(
        'Agregar otra persona no le transfiere esa finalidad.',
      )
      expect(block.textContent).toContain(
        'no acredita consentimiento de marketing ni autoriza envíos',
      )
      expect(JSON.stringify(props.inquiry.source_evidence)).toBe(snapshot)
      expect(mutate).not.toHaveBeenCalled()
    })

    it.each([true, false])(
      'renders malicious evidence as inert read-only text when can_write=%s',
      async (can_write) => {
        const text =
          '<img src=x onerror="alert(1)"><script>alert(2)</script><svg onload="alert(3)">'
        const mutate = vi.fn()
        const el = mount(InquiryDetail, {
          inquiry: inquiry({
            can_write,
            source_evidence: evidence({
              account_id: text,
              source_id: text,
              form_id: text,
              leadgen_id: text,
              purpose_statement: text,
              submitted_at: text,
              original_respondent: {
                display_name: text,
                role: 'Requester',
                email: text,
                phone: text,
              },
            }),
          }),
          mutate,
        })
        await nextTick()
        const block = el.querySelector(
          '[data-testid="inquiry-source-evidence"]',
        )
        expect(block.textContent.split(text)).toHaveLength(10)
        expect(block.querySelector('img, script, svg, iframe')).toBeNull()
        expect(
          block.querySelector(
            'a, button, input, select, textarea, form, [contenteditable]',
          ),
        ).toBeNull()
        expect(mutate).not.toHaveBeenCalled()
        expect(api.calls).toEqual([])
      },
    )
  })
})

describe('inquiryWorkspace', () => {
  beforeAll(() => useStubs('inquiryWorkspace'))

  const mounted = []

  const detail = (name, extra = {}) => ({
    name,
    title: name,
    modified: 'v1',
    can_write: true,
    people: [],
    ...extra,
  })

  function deferred() {
    let resolve, reject
    const promise = new Promise((ok, no) => {
      resolve = ok
      reject = no
    })
    return { promise, resolve, reject }
  }

  async function flush() {
    await Promise.resolve()
    await nextTick()
    await Promise.resolve()
  }

  function mountWorkspace(name = 'INQ-1', options = {}) {
    const actor = ref('staff@example.test')
    const selected = ref(name)
    let state
    const app = createApp(
      defineComponent({
        setup() {
          state = useInquiryWorkspace(actor, selected, options)
          return () => h('div')
        },
      }),
    )
    const el = document.createElement('div')
    app.mount(el)
    mounted.push(app)
    return { state, actor, selected, app }
  }

  beforeEach(() => {
    api.calls = []
    api.behavior = async (url, args) => {
      if (url.endsWith('get_inquiry')) return detail(args.name)
      if (url.endsWith('list_inquiries')) return { items: [], has_more: false }
      if (url.endsWith('get_assignees'))
        return [{ name: 'staff@example.test', full_name: 'Staff' }]
      return detail(args.name, { modified: 'v2' })
    }
  })

  afterEach(() => {
    mounted.splice(0).forEach((app) => app.unmount())
  })

  describe('native inquiry workspace', () => {
    it('treats handoff access revocation as success and removes protected detail without retrying', async () => {
      const behavior = api.behavior
      const tombstone = { name: 'INQ-1', access_revoked: true }
      api.behavior = async (url, args) =>
        url.endsWith('update_inquiry') ? tombstone : behavior(url, args)
      const { state } = mountWorkspace()
      await flush()
      state.items.value = [{ name: 'INQ-1', title: 'Private summary' }]
      const result = await state.mutate('update_inquiry', {
        values: { assigned_to: 'new-owner@example.test' },
      })
      expect(result).toEqual(tombstone)
      expect(state.inquiry.value).toBeNull()
      expect(state.items.value).toEqual([])
      expect(state.transferNotice.value).toContain('Consulta transferida')
      expect(state.mutationError.value).toBeNull()
      expect(state.mutationBusy.value).toBe('')
      expect(state.detailUpdateAvailable.value).toBe(false)
      expect(
        api.calls.filter(([url]) => url.endsWith('list_inquiries')).length,
      ).toBeGreaterThan(1)
    })
    it('refreshes the list on realtime/focus, keeps detail untouched, and removes exact callbacks', async () => {
      const socket = { on: vi.fn(), off: vi.fn() }
      const focusTarget = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }
      const { state, app } = mountWorkspace('INQ-1', { socket, focusTarget })
      await flush()
      const before = api.calls.filter(([url]) =>
        url.endsWith('get_inquiry'),
      ).length
      const callback = socket.on.mock.calls[0][1]
      expect(socket.on.mock.calls[0][0]).toBe('crm_inquiry_updated')
      const record = state.inquiry.value
      callback({})
      await flush()
      expect(state.detailUpdateAvailable.value).toBe(true)
      expect(state.inquiry.value).toBe(record)
      expect(
        api.calls.filter(([url]) => url.endsWith('get_inquiry')),
      ).toHaveLength(before)
      expect(focusTarget.addEventListener).toHaveBeenCalledWith(
        'focus',
        callback,
      )
      await state.loadDetail()
      expect(state.detailUpdateAvailable.value).toBe(false)
      app.unmount()
      mounted.splice(mounted.indexOf(app), 1)
      expect(socket.off).toHaveBeenCalledWith('crm_inquiry_updated', callback)
      expect(focusTarget.removeEventListener).toHaveBeenCalledWith(
        'focus',
        callback,
      )
    })
    it('core route and navigation remain usable without marketing or known capabilities', () => {
      expect(gateRoute({ name: 'Inquiries' }, false)).toBeNull()
      expect(navItemVisible('Inquiries', false)).toBe(true)
      expect(gateRoute({ name: 'Inquiries' })).toBeNull()
    })

    it('paginates and resets the offset when changing a filter', async () => {
      const { state } = mountWorkspace('')
      await flush()
      state.start.value = 20
      await flush()
      expect(
        api.calls.filter(([url]) => url.endsWith('list_inquiries')).at(-1)[1],
      ).toEqual({
        start: 20,
        page_length: 20,
        status: undefined,
        assigned_to: undefined,
      })
      state.status.value = 'Closed'
      await flush()
      expect(
        api.calls.filter(([url]) => url.endsWith('list_inquiries')).at(-1)[1],
      ).toMatchObject({ start: 0, status: 'Closed' })
    })

    it('never replaces the selected detail with a slower previous selection', async () => {
      const a = deferred(),
        b = deferred()
      api.behavior = (url, args) =>
        url.endsWith('get_inquiry')
          ? args.name === 'A'
            ? a.promise
            : b.promise
          : Promise.resolve([])
      const { state, selected } = mountWorkspace('A')
      selected.value = 'B'
      b.resolve(detail('B'))
      await flush()
      a.resolve(detail('A'))
      await flush()
      expect(state.inquiry.value.name).toBe('B')
      expect(state.detailBusy.value).toBe(false)
    })

    it('does not apply an old mutation or clear another selected record’s busy state', async () => {
      const first = deferred(),
        second = deferred()
      const behavior = api.behavior
      api.behavior = (url, args) =>
        url.endsWith('update_inquiry')
          ? args.name === 'A'
            ? first.promise
            : second.promise
          : behavior(url, args)
      const { state, selected } = mountWorkspace('A')
      await flush()
      const mutatingA = state.mutate('update_inquiry', {
        values: { title: 'A changed' },
      })
      selected.value = 'B'
      await flush()
      const mutatingB = state.mutate('update_inquiry', {
        values: { title: 'B changed' },
      })
      first.resolve(detail('A', { modified: 'v2' }))
      expect(await mutatingA).toBeNull()
      expect(state.inquiry.value.name).toBe('B')
      expect(state.mutationBusy.value).toBe('update_inquiry')
      second.resolve(detail('B', { modified: 'v2' }))
      await mutatingB
      expect(state.mutationBusy.value).toBe('')
    })

    it('rejects stale actor responses and clears private state synchronously on actor change', async () => {
      const pending = deferred()
      const behavior = api.behavior
      let first = true
      api.behavior = (url, args) => {
        if (url.endsWith('get_inquiry') && first) {
          first = false
          return pending.promise
        }
        return behavior(url, args)
      }
      const { state, actor } = mountWorkspace('A')
      actor.value = 'other@example.test'
      expect(state.inquiry.value).toBeNull()
      pending.resolve(detail('SECRET'))
      await flush()
      expect(state.inquiry.value.name).toBe('A')
      expect(state.assignees.value).not.toContainEqual({ name: 'SECRET' })
    })

    it('keeps concurrency failures visible and sends the latest modified value after reload', async () => {
      const behavior = api.behavior
      let fail = true
      api.behavior = async (url, args) => {
        if (url.endsWith('update_inquiry') && fail)
          throw { exc_type: 'TimestampMismatchError' }
        if (url.endsWith('get_inquiry'))
          return detail(args.name, { modified: fail ? 'v1' : 'v2' })
        return behavior(url, args)
      }
      const { state } = mountWorkspace()
      await flush()
      expect(
        await state.mutate('update_inquiry', { values: { title: 'Draft' } }),
      ).toBeNull()
      expect(state.mutationError.value.kind).toBe('conflict')
      expect(state.inquiry.value.modified).toBe('v1')
      fail = false
      await state.loadDetail()
      expect(state.mutationError.value).toBeNull()
      await state.mutate('update_inquiry', { values: { title: 'Draft' } })
      expect(
        api.calls.filter(([url]) => url.endsWith('update_inquiry')).at(-1)[1]
          .modified,
      ).toBe('v2')
    })

    it('uses the explicit conversion response and omits modified from conversion params', async () => {
      const behavior = api.behavior
      api.behavior = async (url, args) =>
        url.endsWith('convert_person')
          ? {
              inquiry: detail(args.name, {
                people: [{ person_key: 'p2', lead: 'LEAD-9' }],
              }),
              lead: 'LEAD-9',
              created: false,
            }
          : behavior(url, args)
      const { state } = mountWorkspace()
      await flush()
      await state.mutate('convert_person', {
        person_key: 'p2',
        existing_lead: 'LEAD-9',
      })
      expect(
        api.calls.find(([url]) => url.endsWith('convert_person'))[1],
      ).toEqual({ name: 'INQ-1', person_key: 'p2', existing_lead: 'LEAD-9' })
      expect(state.inquiry.value.people[0].lead).toBe('LEAD-9')
    })

    it('surfaces unavailable schema and denies local mutations on read-only records', async () => {
      const { state } = mountWorkspace()
      await flush()
      state.inquiry.value.can_write = false
      expect(await state.mutate('add_person', {})).toBeNull()
      expect(api.calls.some(([url]) => url.endsWith('add_person'))).toBe(false)
      api.behavior = async () => {
        throw {
          exc_type: 'ValidationError',
          messages: ['Native inquiries are not installed yet.'],
        }
      }
      await state.loadList()
      expect(state.listError.value.kind).toBe('unavailable')
    })
  })
})

describe('offersWorkspace', () => {
  beforeAll(() => useStubs('offersWorkspace'))

  const draftOffer = (extra = {}) => ({
    name: 'OFFER-1',
    deal: 'DEAL-1',
    root_offer: 'OFFER-1',
    revision: 1,
    title: 'Proposal A',
    currency: 'USD',
    valid_until: '2026-10-26',
    modified: 'v1',
    status: 'Draft',
    effective_status: 'Draft',
    is_current: true,
    products: [
      {
        name: 'CHILD-1',
        product_code: 'CRM A',
        product_name: 'Service A',
        qty: 2,
        rate: 10,
        discount_percentage: 0,
        amount: 20,
        net_amount: 20,
      },
    ],
    total: 20,
    net_total: 20,
    terms: 'Original terms',
    capabilities: { can_edit: true, can_issue: true, can_export: true },
    ...extra,
  })

  const deal = () => ({
    name: 'DEAL-1',
    deal_name: 'Client A',
    currency: 'USD',
    products: draftOffer().products,
  })

  const cleanups = []

  const originalConfirm = Object.getOwnPropertyDescriptor(window, 'confirm')

  beforeEach(() => {
    api2.call.mockReset()
    knownUsers.allUsers = []
    setConfig('systemTimezone', 'America/Mazatlan')
    setConfig('localTimezone', 'America/Mazatlan')
    // happy-dom omits browser dialogs; supply only this explicit interaction seam.
    Object.defineProperty(window, 'confirm', {
      configurable: true,
      writable: true,
      value: vi.fn(() => true),
    })
  })

  afterEach(() => {
    cleanups.splice(0).forEach((fn) => fn())
    if (originalConfirm)
      Object.defineProperty(window, 'confirm', originalConfirm)
    else delete window.confirm
    setConfig('systemTimezone', null)
    setConfig('localTimezone', null)
    vi.restoreAllMocks()
  })

  async function flush() {
    for (let i = 0; i < 20; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  async function mount(offer = draftOffer(), behavior, options = {}) {
    api2.call.mockImplementation((method, args) => {
      if (behavior) {
        const result = behavior(method, args)
        if (result !== undefined) return result
      }
      if (method.endsWith('get_offers'))
        return Promise.resolve({
          offers: offer ? [offer] : [],
          can_create: true,
          total: offer ? 1 : 0,
          has_more: false,
          erp_available: false,
        })
      if (method.endsWith('get_offer')) return Promise.resolve(offer)
      if (method.endsWith('get_share_state'))
        return Promise.resolve({ url: '', view_count: 0, messages: [] })
      return Promise.resolve(offer)
    })
    const el = document.createElement('div')
    document.body.append(el)
    const shown = ref(true),
      props = reactive({ deal: deal() })
    let state
    const app = createApp({
      setup() {
        state = useOfferState()
        return () =>
          shown.value
            ? options.copies
              ? Array.from({ length: options.copies }, () =>
                  h(Workspace, { ...props, state }),
                )
              : h(Workspace, { ...props, state })
            : null
      },
    })
    app.config.globalProperties.__ = options.translate || globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return { el, state, shown, props }
  }

  function button(el, label) {
    return [...el.querySelectorAll('button')].find((node) =>
      node.textContent.includes(label),
    )
  }

  async function click(el, label) {
    const node = button(el, label)
    expect(node, label).toBeTruthy()
    node.click()
    await flush()
  }

  const calls = (method) =>
    api2.call.mock.calls.filter(([name]) => name.endsWith(method))

  async function edit(el, value) {
    const input = el.querySelector('[data-field="title"]')
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
  }

  describe('native offer lifecycle', () => {
    it('separates failed loading from a real empty list and retries', async () => {
      let failed = true
      const { el } = await mount(null, (method) =>
        method.endsWith('get_offers') && failed
          ? Promise.reject({ exc_type: 'PermissionError' })
          : undefined,
      )
      expect(el.textContent).toContain('do not have permission')
      expect(el.textContent).not.toContain('No offers yet')
      expect(button(el, 'New offer')).toBeUndefined()
      failed = false
      await click(el, 'Retry loading offers')
      expect(el.textContent).toContain('No offers yet')
      expect(button(el, 'New offer')).toBeTruthy()
    })
    it('snapshots native deal rows without child ids or computed totals and freezes uncertain save retries', async () => {
      let fail = true
      const { el, state } = await mount(null, (method) =>
        method.endsWith('save_draft')
          ? fail
            ? Promise.reject(new Error('Network unavailable'))
            : Promise.resolve(draftOffer())
          : undefined,
      )
      await click(el, 'New offer')
      state.draft.valid_until = '2026-10-26'
      await nextTick()
      await click(el, 'Save draft')
      expect(calls('save_draft')).toHaveLength(1)
      const first = JSON.parse(JSON.stringify(calls('save_draft')[0][1]))
      expect(first.values.products[0]).toEqual({
        product_code: 'CRM A',
        product_name: 'Service A',
        qty: 2,
        rate: 10,
        discount_percentage: 0,
      })
      expect(first.request_id).toMatch(/^[0-9a-f-]{36}$/)
      expect(state.pending).toBeTruthy()
      expect(
        button(el, 'Save draft').disabled ||
          button(el, 'Save draft').closest('fieldset').disabled,
      ).toBe(true)
      expect(api2.leave()).toBe(false)
      fail = false
      await click(el, 'Retry same action')
      expect(calls('save_draft')[1][1]).toEqual(first)
      expect(state.pending).toBeNull()
      expect(el.textContent).toContain('OFFER-1')
    })
    it('requires saved terms before issue and retains draft across tab unmounts', async () => {
      const { el, state, shown } = await mount()
      await click(el, 'Proposal A')
      await edit(el, 'Changed proposal')
      expect(button(el, 'Issue saved offer').disabled).toBe(true)
      shown.value = false
      await flush()
      shown.value = true
      await flush()
      expect(el.querySelector('[data-field="title"]').value).toBe(
        'Changed proposal',
      )
      expect(state.draft.title).toBe('Changed proposal')
      expect(calls('get_offers')).toHaveLength(1)
      expect(api2.leave()).toBe(true)
      expect(window.confirm).toHaveBeenCalledWith(
        'Leave this unsaved offer draft?',
      )
      window.confirm.mockReturnValue(false)
      expect(api2.leave()).toBe(false)
      expect(state.draft.title).toBe('Changed proposal')
    })
    it('retains stale edits and requires refresh before another save', async () => {
      let stale = true
      const { el, state } = await mount(draftOffer(), (method) =>
        method.endsWith('save_draft') && stale
          ? Promise.reject({
              exc_type: 'TimestampMismatchError',
              message: 'Changed elsewhere',
            })
          : undefined,
      )
      await click(el, 'Proposal A')
      await edit(el, 'My retained edit')
      await click(el, 'Save draft')
      expect(state.draft.title).toBe('My retained edit')
      expect(state.reviewRequired).toBe(true)
      expect(state.pending).toBeNull()
      stale = false
      await click(el, 'Refresh saved version')
      expect(state.reviewRequired).toBe(false)
      expect(state.draft.title).toBe('My retained edit')
      expect(button(el, 'Issue saved offer').disabled).toBe(true)
    })
    it('renders an accepted revision as immutable and creates an undecided revision', async () => {
      const accepted = draftOffer({
        status: 'Accepted',
        effective_status: 'Accepted',
        decision_by: 'seller@example.test',
        decision_at: '2026-09-26',
        decision_channel: 'Email',
        decision_evidence: '<script>literal evidence</script>',
        capabilities: { can_revise: true, can_export: true },
      })
      const revised = draftOffer({ name: 'OFFER-2', revision: 2 })
      const { el } = await mount(accepted, (method) =>
        method.endsWith('revise') ? Promise.resolve(revised) : undefined,
      )
      await click(el, 'Proposal A')
      expect(el.querySelector('form')).toBeNull()
      expect(el.querySelector('script')).toBeNull()
      expect(el.textContent).toContain('<script>literal evidence</script>')
      await click(el, 'Create new revision')
      expect(calls('revise')[0][1]).toEqual({
        name: 'OFFER-1',
        request_id: expect.any(String),
      })
      expect(el.querySelector('[data-field="title"]')).toBeTruthy()
      expect(el.textContent).not.toContain('Decision recorded by')
    })
    it('records exact revision/channel/evidence and replays the same uncertain decision', async () => {
      const issued = draftOffer({
        status: 'Issued',
        effective_status: 'Issued',
        capabilities: { can_decide: true },
      })
      let fail = true
      const { el, state } = await mount(issued, (method) =>
        method.endsWith('record_decision')
          ? fail
            ? Promise.reject(new Error('Offline'))
            : Promise.resolve({
                ...issued,
                status: 'Accepted',
                capabilities: {},
              })
          : undefined,
      )
      await click(el, 'Proposal A')
      await click(el, 'Record acceptance')
      expect(button(el, 'Save customer decision').disabled).toBe(true)
      state.evidence = 'Customer confirmed this revision by email'
      await nextTick()
      await click(el, 'Save customer decision')
      const first = JSON.parse(JSON.stringify(calls('record_decision')[0][1]))
      expect(first).toEqual({
        name: 'OFFER-1',
        modified: 'v1',
        decision: 'Accepted',
        channel: 'Email',
        evidence: state.evidence,
      })
      fail = false
      await click(el, 'Retry same action')
      expect(calls('record_decision')[1][1]).toEqual(first)
    })
    it('labels the rendered decision select without its option text and submits the selected channel', async () => {
      const issued = draftOffer({
        status: 'Issued',
        effective_status: 'Issued',
        capabilities: { can_decide: true },
      })
      const { el } = await mount(issued)
      await click(el, 'Proposal A')
      await click(el, 'Record acceptance')
      const select = el.querySelector('form select')
      expect(select.labels).toHaveLength(1)
      const label = select.labels[0]
      expect(label.textContent.trim()).toBe('Decision channel')
      expect(select.id).toBeTruthy()
      expect(label.htmlFor).toBe(select.id)
      expect(label.control).toBe(select)
      select.value = 'Other'
      select.dispatchEvent(new Event('change', { bubbles: true }))
      const evidence = el.querySelector('form textarea')
      evidence.value = 'Customer approved the exact issued revision in person'
      evidence.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
      await click(el, 'Save customer decision')
      expect(calls('record_decision')).toHaveLength(1)
      expect(calls('record_decision')[0][1]).toEqual({
        name: 'OFFER-1',
        modified: 'v1',
        decision: 'Accepted',
        channel: 'Other',
        evidence: evidence.value,
      })
    })
    it('keeps translated decision labels associated with their own workspace instances', async () => {
      const translated = {
        'Decision channel': 'Canal de decisión',
        Email: 'Correo',
        Other: 'Otro',
      }
      const { el } = await mount(
        draftOffer({ status: 'Issued', capabilities: { can_decide: true } }),
        undefined,
        { copies: 2, translate: (text) => translated[text] || text },
      )
      await click(el, 'Proposal A')
      await click(el, 'Record rejection')
      const selects = [...el.querySelectorAll('form select')]
      expect(selects).toHaveLength(2)
      expect(new Set(selects.map((select) => select.id)).size).toBe(2)
      for (const select of selects) {
        expect(select.id).toBeTruthy()
        expect(select.labels).toHaveLength(1)
        const label = select.labels[0]
        expect(label.textContent.trim()).toBe('Canal de decisión')
        expect(label.htmlFor).toBe(select.id)
        expect(label.control).toBe(select)
        expect(document.getElementById(label.htmlFor)).toBe(select)
        expect(select.querySelector('option[value="Other"]').textContent).toBe(
          'Otro',
        )
      }
      expect(calls('record_decision')).toHaveLength(0)
    })
    it('isolates the permissioned print preview from scripts', async () => {
      const { el } = await mount(draftOffer(), (method) =>
        method.endsWith('.preview')
          ? Promise.resolve({ html: '<h1>Proposal</h1>' })
          : undefined,
      )
      await click(el, 'Proposal A')
      await click(el, 'Preview / export')
      expect(calls('.preview')[0][1]).toEqual({ name: 'OFFER-1' })
      expect(el.querySelector('iframe').getAttribute('sandbox')).toBe(
        'allow-same-origin allow-modals',
      )
      expect(el.querySelector('iframe').getAttribute('srcdoc')).toBe(
        '<h1>Proposal</h1>',
      )
    })
    it('requires explicit ERP drift review and links only the resulting draft quotation', async () => {
      const accepted = draftOffer({
        status: 'Accepted',
        capabilities: { can_erp: true },
      })
      const { el, state } = await mount(accepted, (method) => {
        if (method.endsWith('preview_erp'))
          return Promise.resolve({
            available: true,
            review_hash: 'hash-1',
            currency: 'USD',
            financial_drift: true,
            grand_total: 24.04,
            net_total: 20,
            taxes: 4.04,
            rounded_total: 24,
            rounding_applied: true,
            payable_total: 24,
            total_difference: 4,
            offer_total: 20,
            items: [],
          })
        if (method.endsWith('create_erp_quotation'))
          return Promise.resolve({
            quotation: 'QUOT-1',
            offer: { ...accepted, erp_quotation: 'QUOT-1' },
          })
      })
      await click(el, 'Proposal A')
      await click(el, 'Review ERP quotation')
      expect(button(el, 'Create draft ERP quotation').disabled).toBe(true)
      expect(el.querySelector('[data-erp-payable]').textContent).toBe(
        'USD 24.00',
      )
      expect(el.querySelector('[data-erp-difference]').textContent).toBe(
        'USD 4.00',
      )
      expect(el.textContent).toContain('ERP taxes and charges')
      expect(el.textContent).toContain('USD 4.04')
      state.reviewNote = 'Tax difference reviewed'
      await nextTick()
      await click(el, 'Create draft ERP quotation')
      expect(calls('create_erp_quotation')[0][1]).toEqual({
        name: 'OFFER-1',
        review_hash: 'hash-1',
        review_note: 'Tax difference reviewed',
      })
      expect(el.querySelector('a[href="/app/quotation/QUOT-1"]')).toBeTruthy()
    })
    it('preserves a legitimate rounded zero and never inherits customer acceptance onto ERP terms', async () => {
      const accepted = draftOffer({
        status: 'Accepted',
        capabilities: { can_erp: true },
      })
      const { el } = await mount(accepted, (method) =>
        method.endsWith('preview_erp')
          ? Promise.resolve({
              available: true,
              review_hash: 'zero-rounded',
              currency: 'USD',
              offer_total: 0.4,
              net_total: 0.4,
              grand_total: 0.4,
              taxes: 0,
              rounded_total: 0,
              payable_total: 0,
              rounding_applied: true,
              total_difference: -0.4,
              financial_drift: true,
              items: [],
            })
          : undefined,
      )
      await click(el, 'Proposal A')
      await click(el, 'Review ERP quotation')
      expect(el.querySelector('[data-erp-payable]').textContent).toBe(
        'USD 0.00',
      )
      expect(el.querySelector('[data-erp-difference]').textContent).toBe(
        'USD -0.40',
      )
      expect(button(el, 'Create draft ERP quotation').disabled).toBe(true)
      expect(el.textContent).toContain(
        'ERP quotation needs its own customer approval if terms differ',
      )
    })
    it('blocks an incomplete payable preview rather than guessing its total', async () => {
      const { el } = await mount(
        draftOffer({ status: 'Accepted', capabilities: { can_erp: true } }),
        (method) =>
          method.endsWith('preview_erp')
            ? Promise.resolve({
                available: true,
                grand_total: 20,
                review_hash: 'incomplete',
              })
            : undefined,
      )
      await click(el, 'Proposal A')
      await click(el, 'Review ERP quotation')
      expect(el.textContent).toContain('ERP preview is incomplete')
      expect(button(el, 'Create draft ERP quotation')).toBeUndefined()
    })
    it('blocks a second mutation while the first request is in flight', async () => {
      let resolve
      const { el, state } = await mount(null, (method) =>
        method.endsWith('save_draft')
          ? new Promise((done) => {
              resolve = done
            })
          : undefined,
      )
      await click(el, 'New offer')
      state.draft.valid_until = '2026-10-26'
      await nextTick()
      button(el, 'Save draft').click()
      button(el, 'Save draft').click()
      await flush()
      expect(calls('save_draft')).toHaveLength(1)
      resolve(draftOffer())
      await flush()
    })
  })

  describe('offer presentation and decision provenance', () => {
    const acceptedOffer = (extra = {}) =>
      draftOffer({
        status: 'Accepted',
        effective_status: 'Accepted',
        decision_by: 'seller@example.test',
        decision_at: '2026-09-27 18:04:05.123456',
        decision_channel: 'Other',
        decision_evidence: 'Customer approved these terms.',
        capabilities: { can_export: true },
        ...extra,
      })
    it('leads with the human title and revision while retaining the stable ID and Desk link', async () => {
      const { el } = await mount(acceptedOffer({ revision: 3 }))
      await click(el, 'Proposal A')
      const heading = el.querySelector('h3')
      expect(heading.textContent).toContain('Proposal A')
      expect(heading.textContent).toContain('Revision 3')
      expect(heading.textContent).not.toContain('OFFER-1')
      expect(el.querySelector('[data-offer-id]').textContent).toContain(
        'OFFER-1',
      )
      expect(el.querySelector('a[href="/app/crm-offer/OFFER-1"]')).toBeTruthy()
    })
    it('retains a long human title as literal wrapping text without replacing or interpreting it', async () => {
      const title = (
        '<b>Annual service proposal</b> ' + 'with support '.repeat(8)
      ).trim()
      const { el } = await mount(acceptedOffer({ title }))
      await click(el, title)
      const heading = el.querySelector('h3')
      expect(heading.textContent).toContain(title)
      expect(heading.classList.contains('break-words')).toBe(true)
      expect(heading.querySelector('b')).toBeNull()
      expect(heading.textContent).not.toContain('OFFER-1')
    })
    it('uses a translated honest title fallback instead of promoting the random ID', async () => {
      const translate = (text, args) =>
        globalThis.__(
          text === 'Untitled offer' ? 'Oferta sin título' : text,
          args,
        )
      const { el } = await mount(acceptedOffer({ title: '  ' }), undefined, {
        translate,
      })
      await click(el, 'OFFER-1')
      expect(el.querySelector('h3').textContent).toContain('Oferta sin título')
      expect(el.querySelector('h3').textContent).not.toContain('OFFER-1')
      expect(el.querySelector('[data-offer-id]').textContent).toContain(
        'OFFER-1',
      )
    })
    it.each([
      [
        'America/Mazatlan',
        'Asia/Tokyo',
        '2026-09-27 18:04:05.123456',
        '28 Sep 2026, 10:04 am · Asia/Tokyo',
      ],
      [
        'UTC',
        'America/Los_Angeles',
        '2026-01-15 01:30:00.000001',
        '14 Jan 2026, 5:30 pm · America/Los_Angeles',
      ],
      [
        'UTC',
        'America/Los_Angeles',
        '2026-07-15 01:30:00',
        '14 Jul 2026, 6:30 pm · America/Los_Angeles',
      ],
    ])(
      'converts native %s time to configured %s with date/DST boundaries',
      async (site, user, raw, label) => {
        setConfig('systemTimezone', site)
        setConfig('localTimezone', user)
        const { el } = await mount(acceptedOffer({ decision_at: raw }))
        await click(el, 'Proposal A')
        const decision = el.querySelector('[data-offer-decision]')
        expect(decision.textContent).toContain(label)
        expect(decision.textContent).not.toContain(raw)
        expect(decision.title).toContain(raw)
        expect(decision.textContent).toContain('via Other')
        expect(decision.textContent).toContain('Customer approved these terms.')
      },
    )
    it('uses only already-known human actor names and retains the exact identity without another lookup', async () => {
      knownUsers.allUsers = [
        { name: 'seller@example.test', full_name: 'Ana García' },
      ]
      const { el } = await mount(acceptedOffer())
      await click(el, 'Proposal A')
      const decision = el.querySelector('[data-offer-decision]')
      expect(decision.textContent).toContain('Decision recorded by Ana García')
      expect(decision.title).toContain('seller@example.test')
      // The customer-link panel loads its own state; no user directory lookup happens.
      const offerCalls = () =>
        api2.call.mock.calls
          .map(([name]) => name)
          .filter((name) => !name.endsWith('get_share_state'))
      expect(offerCalls()).toEqual([
        'crm.api.offers.get_offers',
        'crm.api.offers.get_offer',
      ])
      knownUsers.allUsers = []
      await nextTick()
      expect(decision.textContent).toContain(
        'Decision recorded by seller@example.test',
      )
      knownUsers.allUsers = [
        { name: 'other@example.test', full_name: 'Unrelated actor' },
      ]
      await nextTick()
      expect(decision.textContent).not.toContain('Unrelated actor')
      expect(offerCalls()).toHaveLength(2)
    })
    it('shows the customer-link panel on issued offers and online decisions without raw evidence', async () => {
      const offer = acceptedOffer({
        decision_channel: 'Online',
        decision_by: 'Guest',
        decision_evidence: '{"ip": "203.0.113.9", "name": "María"}',
      })
      const { el } = await mount(offer, (method) =>
        method.endsWith('get_share_state')
          ? Promise.resolve({
              url: 'https://site.test/o/token',
              view_count: 2,
              last_viewed_at: '2026-10-05 10:00:00',
              online_decision: { name: 'María', note: '' },
              messages: [],
            })
          : undefined,
      )
      await click(el, 'Proposal A')
      const panel = el.querySelector('[aria-label="Customer link"]')
      expect(panel).toBeTruthy()
      expect(
        panel.querySelector('[data-offer-online-decision]').textContent,
      ).toContain('María')
      const decision = el.querySelector('[data-offer-decision]')
      expect(decision.textContent).toContain('the customer on their offer page')
      expect(decision.textContent).not.toContain('203.0.113.9')
    })
    it.each([null, 'not/a-site-zone'])(
      'labels unverified site timezone %s without assuming browser time',
      async (site) => {
        setConfig('systemTimezone', site)
        setConfig('localTimezone', 'Asia/Tokyo')
        const { el } = await mount(acceptedOffer())
        await click(el, 'Proposal A')
        const decision = el.querySelector('[data-offer-decision]')
        expect(decision.textContent).toContain(
          '27 Sep 2026, 6:04 pm · Timezone unavailable',
        )
        expect(decision.textContent).not.toContain('Asia/Tokyo')
        expect(decision.title).toContain('2026-09-27 18:04:05.123456')
      },
    )
    it('uses the existing browser timezone fallback when no personal zone is configured', async () => {
      setConfig('localTimezone', null)
      const options = new Intl.DateTimeFormat().resolvedOptions()
      vi.spyOn(
        Intl.DateTimeFormat.prototype,
        'resolvedOptions',
      ).mockReturnValue({
        ...options,
        timeZone: 'Asia/Tokyo',
      })
      const { el } = await mount(acceptedOffer())
      await click(el, 'Proposal A')
      expect(el.querySelector('[data-offer-decision]').textContent).toContain(
        '28 Sep 2026, 10:04 am · Asia/Tokyo',
      )
    })
    it('shows incomplete accepted decision provenance honestly when the timestamp and actor are missing', async () => {
      const { el } = await mount(
        acceptedOffer({ decision_at: null, decision_by: null }),
      )
      await click(el, 'Proposal A')
      const decision = el.querySelector('[data-offer-decision]')
      expect(decision.textContent).toContain('Unknown user')
      expect(decision.textContent).toContain('Recorded time unavailable')
      expect(decision.title).toContain('Recorded time: Not recorded')
      expect(decision.textContent).toContain('Customer approved these terms.')
      expect(calls('record_decision')).toHaveLength(0)
    })
    it('falls back to the known site timezone when the personal timezone is invalid', async () => {
      setConfig('localTimezone', 'not/a-timezone')
      const { el } = await mount(acceptedOffer())
      await click(el, 'Proposal A')
      expect(el.querySelector('[data-offer-decision]').textContent).toContain(
        '27 Sep 2026, 6:04 pm · America/Mazatlan',
      )
    })
    it.each(['2026-02-30 18:04:05', 'not a date'])(
      'preserves malformed recorded time %s as provenance without inventing a date',
      async (raw) => {
        const { el } = await mount(
          acceptedOffer({ decision_at: raw, decision_by: null }),
        )
        await click(el, 'Proposal A')
        const decision = el.querySelector('[data-offer-decision]')
        expect(decision.textContent).toContain('Recorded time unavailable')
        expect(decision.textContent).toContain('Unknown user')
        expect(decision.textContent).not.toContain('Invalid Date')
        expect(decision.title).toContain(raw)
        expect(calls('record_decision')).toHaveLength(0)
      },
    )
  })
})

describe('orderContinuation', () => {
  beforeAll(() => useStubs('orderContinuation'))

  const actor = 'seller@example.test'

  const order = (extra = {}) => ({
    name: 'SO-1',
    status: 'Draft',
    docstatus: 0,
    customer: 'Customer A',
    company: 'Company A',
    currency: 'MXN',
    total: '116',
    advance_paid: '0',
    remaining: '116',
    sales_order_url: '/app/sales-order/SO-1',
    delivery: { percent: 0, state: 'Pending' },
    billing: { percent: 0, state: 'Pending', invoices: [] },
    profiles: [{ name: 'Register A' }],
    payments: [],
    payment_available: true,
    payment_reason_code: null,
    capabilities: {
      can_pos_review: true,
      can_payment_review: true,
      can_submit: true,
    },
    ...extra,
  })

  const payment = (extra = {}) => ({
    name: 'PAY-1',
    sales_order: 'SO-1',
    state: 'Unknown',
    amount: '116',
    currency: 'MXN',
    fee_net_available: false,
    ...extra,
  })

  const review = (extra = {}) => ({
    sales_order: 'SO-1',
    customer: 'Customer A',
    company: 'Company A',
    currency: 'MXN',
    total: '116',
    taxes: '16',
    advance_paid: '0',
    amount: '116',
    requires_submit: true,
    effect: 'submit_order_and_request_link',
    review_hash: 'review-1',
    items: [
      {
        item_code: 'ITEM A',
        description: '<b>Original item</b>',
        qty: 1,
        rate: 100,
      },
    ],
    ...extra,
  })

  const cleanup = []

  beforeEach(() => {
    api3.call.mockReset()
    sessionStorage.clear()
  })

  afterEach(() => {
    cleanup.splice(0).forEach((fn) => fn())
    sessionStorage.clear()
    vi.restoreAllMocks()
  })

  async function flush() {
    for (let i = 0; i < 20; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  function calls(method) {
    return api3.call.mock.calls.filter(([name]) => name.endsWith(method))
  }

  function button(el, label) {
    return [...el.querySelectorAll('button')].find((node) =>
      node.textContent.includes(label),
    )
  }

  async function click(el, label) {
    const node = button(el, label)
    expect(node, label).toBeTruthy()
    node.click()
    await flush()
  }

  async function accept(el) {
    const checkbox = el.querySelector('input[type=checkbox]')
    expect(checkbox).toBeTruthy()
    checkbox.checked = true
    checkbox.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()
  }

  async function mount(options = {}) {
    let current = options.order || order()
    api3.call.mockImplementation((method, args) => {
      const result = options.handler?.(method, args, (value) => {
        current = value
      })
      if (result !== undefined) return result
      if (method.endsWith('get_context'))
        return Promise.resolve(
          options.context || {
            available: true,
            orders: [current],
            selected: args.sales_order ? structuredClone(current) : null,
          },
        )
      if (method.endsWith('preview_payment_link'))
        return Promise.resolve(review())
      if (method.endsWith('preview_checkout'))
        return Promise.resolve(review({ pos_profile: args.pos_profile }))
      throw new Error(`Unexpected method ${method}`)
    })
    const el = document.createElement('div')
    document.body.append(el)
    const props = reactive({
      salesOrder: 'SO-1',
      deal: 'DEAL-1',
      ...options.props,
    })
    let state = options.state || createCommerceState(actor)
    const app = createApp({
      setup() {
        if (options.route) state = useCommerceState()
        return () =>
          h(options.list ? DealOrders : OrderContinuation, { ...props, state })
      },
    })
    app.provide('session', { user: actor })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    let mounted = true
    function unmount() {
      if (mounted) {
        app.unmount()
        el.remove()
        mounted = false
      }
    }
    cleanup.push(unmount)
    await flush()
    return { el, props, state, unmount }
  }

  describe('reviewed native order continuation (synthetic API fixtures)', () => {
    it('loads only status and preserves independent order, invoice and delivery states', async () => {
      const { el } = await mount({
        order: order({
          status: 'To Deliver',
          docstatus: 1,
          advance_paid: '116',
          remaining: '0',
          billing: {
            state: 'Billed',
            percent: 100,
            invoices: [
              {
                name: 'INV-1',
                docstatus: 1,
                currency: 'MXN',
                outstanding_amount: '0',
                invoice_url: '/app/sales-invoice/INV-1',
              },
            ],
          },
          delivery: { state: 'Pending', percent: 0 },
        }),
      })
      expect(api3.call.mock.calls.map(([method]) => method)).toEqual([
        'crm.api.commerce.get_context',
      ])
      expect(el.textContent).toContain('Billed · 100%')
      expect(el.textContent).toContain('Pending · 0%')
      expect(
        el.querySelector('a[href="/app/sales-invoice/INV-1"]'),
      ).toBeTruthy()
      expect(button(el, 'Review payment link').disabled).toBe(true)
    })
    it.each([
      {
        label: 'a fully advanced order with a Paid payment receipt',
        total: '100',
        advance_paid: '100',
        docstatus: 1,
        payments: [payment({ state: 'Paid', amount: '100' })],
      },
      {
        label: 'a genuinely free order',
        total: '0',
        advance_paid: '0',
        docstatus: 0,
        payments: [],
      },
    ])(
      'allows register invoicing for $label without allowing another payment',
      async ({ total, advance_paid, docstatus, payments }) => {
        const fixture = order({
          total,
          advance_paid,
          remaining: '0',
          docstatus,
          payments,
        })
        const handoff = {
          sales_order: 'SO-1',
          charge_request: 'PCR-zero',
          state: 'Open',
          pos_profile: 'Register A',
          cashier_url: '/posapp?charge_request=PCR-zero',
        }
        const { el } = await mount({
          order: fixture,
          handler(method, args, set) {
            if (method.endsWith('preview_checkout'))
              return Promise.resolve(
                review({
                  total,
                  advance_paid,
                  taxes: '0',
                  items: [
                    {
                      item_code: 'ITEM A',
                      description: 'Reviewed item',
                      qty: 1,
                      rate: Number(total),
                    },
                  ],
                  pos_profile: args.pos_profile,
                  requires_submit: docstatus === 0,
                }),
              )
            if (method.endsWith('queue_checkout')) {
              set({ ...fixture, pos_checkout: handoff })
              return Promise.resolve(handoff)
            }
          },
        })
        expect(button(el, 'Review payment link').disabled).toBe(true)
        const select = el.querySelector('select')
        expect(select.disabled).toBe(false)
        select.value = 'Register A'
        select.dispatchEvent(new Event('change', { bubbles: true }))
        await flush()
        expect(button(el, 'Review register handoff').disabled).toBe(false)
        await click(el, 'Review register handoff')
        expect(calls('queue_checkout')).toHaveLength(0)
        await accept(el)
        const confirmation =
          docstatus === 0
            ? 'Submit order and send to register'
            : 'Send reviewed order to register'
        expect(button(el, confirmation).disabled).toBe(false)
        await click(el, confirmation)
        expect(calls('queue_checkout')).toHaveLength(1)
        expect(calls('queue_checkout')[0][1]).toEqual({
          sales_order: 'SO-1',
          deal: 'DEAL-1',
          pos_profile: 'Register A',
          review_hash: 'review-1',
        })
        expect(calls('preview_payment_link')).toHaveLength(0)
        expect(calls('request_payment_link')).toHaveLength(0)
        expect(
          el.querySelector('a[href="/posapp?charge_request=PCR-zero"]'),
        ).toBeTruthy()
      },
    )
    it('requires explicit review and consent before submitting an order for a payment link', async () => {
      const { el } = await mount({
        props: { cart: 'cart-1' },
        handler(method, args, set) {
          if (method.endsWith('request_payment_link')) {
            set(order({ payments: [payment()] }))
            return Promise.resolve(payment())
          }
        },
      })
      await click(el, 'Review payment link')
      expect(calls('request_payment_link')).toHaveLength(0)
      expect(el.textContent).toContain('<b>Original item</b>')
      expect(el.querySelector('b')).toBeNull()
      expect(button(el, 'Submit order and request payment link').disabled).toBe(
        true,
      )
      await accept(el)
      await click(el, 'Submit order and request payment link')
      expect(calls('request_payment_link')).toHaveLength(1)
      expect(calls('request_payment_link')[0][1]).toMatchObject({
        sales_order: 'SO-1',
        deal: 'DEAL-1',
        cart: 'cart-1',
        review_hash: 'review-1',
        request_id: expect.any(String),
      })
      expect(el.textContent).toContain('payment outcome is unknown')
      expect(button(el, 'Review payment link').disabled).toBe(true)
      expect(restoreCommand(actor, 'SO-1')).toBeNull()
    })
    it('persists a lost request and retries the identical command after remount', async () => {
      let sends = 0
      const handler = (method, args, set) => {
        if (method.endsWith('request_payment_link')) {
          if (++sends === 1)
            return Promise.reject(new TypeError('Lost response'))
          set(order({ payments: [payment()] }))
          return Promise.resolve(payment())
        }
      }
      const first = await mount({ handler })
      await click(first.el, 'Review payment link')
      await accept(first.el)
      await click(first.el, 'Submit order and request payment link')
      const original = structuredClone(calls('request_payment_link')[0][1])
      expect(first.state.pending.params).toEqual(original)
      first.unmount()
      const second = await mount({ handler })
      expect(second.state.pending.params).toEqual(original)
      expect(calls('request_payment_link')).toHaveLength(1)
      await click(second.el, 'Retry the same order action')
      expect(calls('request_payment_link').map(([, params]) => params)).toEqual(
        [original, original],
      )
      expect(second.state.pending).toBeNull()
      expect(second.el.textContent).toContain('Unknown')
    })
    it('keeps a pending money request across permission refusal and route navigation attempts', async () => {
      persistCommand(actor, {
        action: 'request_payment_link',
        params: {
          sales_order: 'SO-1',
          review_hash: 'old-review',
          request_id: 'a1234567-1234-1234-1234-123456789abc',
        },
      })
      const { el, state } = await mount({
        route: true,
        handler(method) {
          if (method.endsWith('request_payment_link'))
            return Promise.reject({ exc_type: 'PermissionError' })
        },
      })
      expect(api3.leave()).toBe(false)
      expect(
        api3.update(
          { params: { dealId: 'DEAL-2' } },
          { params: { dealId: 'DEAL-1' } },
        ),
      ).toBe(false)
      await click(el, 'Retry the same order action')
      expect(state.pending).toBeTruthy()
      expect(el.textContent).toContain('do not have permission')
      expect(restoreCommand(actor, 'SO-1')).toBeTruthy()
    })
    it('requires a fresh review after a definite stale-review refusal', async () => {
      const { el, state } = await mount({
        handler(method) {
          if (method.endsWith('request_payment_link'))
            return Promise.reject({
              exc_type: 'ValidationError',
              messages: ['Review the order again.'],
            })
        },
      })
      await click(el, 'Review payment link')
      await accept(el)
      await click(el, 'Submit order and request payment link')
      expect(state.review).toBeNull()
      expect(state.pending).toBeNull()
      expect(el.textContent).toContain('Review the order again.')
      expect(button(el, 'Review payment link').disabled).toBe(false)
    })
    it('does not start collection when command storage is corrupt or unavailable', async () => {
      persistCommand(actor, {
        action: 'request_payment_link',
        params: {
          sales_order: 'SO-1',
          review_hash: 'hash',
          request_id: 'a1234567-1234-1234-1234-123456789abc',
        },
      })
      sessionStorage.setItem(sessionStorage.key(0), '{')
      const { el } = await mount()
      expect(el.textContent).toContain('saved order action could not be read')
      await click(el, 'Refresh order status')
      expect(button(el, 'Review payment link').disabled).toBe(true)
      expect(calls('request_payment_link')).toHaveLength(0)
    })
    it('refuses a money action if session storage cannot retain its exact command', async () => {
      const { el, state } = await mount()
      await click(el, 'Review payment link')
      await accept(el)
      vi.spyOn(sessionStorage, 'setItem').mockImplementationOnce(() => {
        throw new Error('Storage unavailable')
      })
      await click(el, 'Submit order and request payment link')
      expect(calls('request_payment_link')).toHaveLength(0)
      expect(state.pending).toBeNull()
      expect(el.textContent).toContain('Storage unavailable')
    })
    it('recovers a register handoff and invoice from read-side context without queueing again', async () => {
      const { el } = await mount({
        order: order({
          pos_checkout: {
            sales_order: 'SO-1',
            charge_request: 'PCR-1',
            state: 'Open',
            pos_profile: 'Register A',
            cashier_url: '/posapp?charge_request=PCR-1',
            invoice_url: '/app/sales-invoice/INV-1',
            callback_status: 'Pending',
          },
        }),
      })
      expect(
        el.querySelector('a[href="/posapp?charge_request=PCR-1"]'),
      ).toBeTruthy()
      expect(calls('queue_checkout')).toHaveLength(0)
      expect(button(el, 'Review payment link').disabled).toBe(true)
    })
    it('requires an allowed profile and explicit consent before the native register queue', async () => {
      const handoff = {
        sales_order: 'SO-1',
        charge_request: 'PCR-1',
        state: 'Open',
        pos_profile: 'Register A',
        cashier_url: '/posapp?charge_request=PCR-1',
      }
      const { el } = await mount({
        handler(method, args, set) {
          if (method.endsWith('queue_checkout')) {
            set(order({ pos_checkout: handoff }))
            return Promise.resolve(handoff)
          }
        },
      })
      expect(button(el, 'Review register handoff').disabled).toBe(true)
      const select = el.querySelector('select')
      select.value = 'Register A'
      select.dispatchEvent(new Event('change', { bubbles: true }))
      await flush()
      await click(el, 'Review register handoff')
      expect(el.textContent).toContain('Taxes: 16 MXN')
      expect(calls('queue_checkout')).toHaveLength(0)
      await accept(el)
      await click(el, 'Submit order and send to register')
      expect(calls('queue_checkout')[0][1]).toEqual({
        sales_order: 'SO-1',
        deal: 'DEAL-1',
        pos_profile: 'Register A',
        review_hash: 'review-1',
      })
      expect(
        el.querySelector('a[href="/posapp?charge_request=PCR-1"]'),
      ).toBeTruthy()
    })
    it('blocks fresh collection for Unknown and explicitly reconciles the existing receipt', async () => {
      const { el } = await mount({
        order: order({ payments: [payment()] }),
        handler(method, args, set) {
          if (method.endsWith('refresh_payment')) {
            set(
              order({
                payments: [payment({ state: 'Paid', payment_entry: 'PE-1' })],
                remaining: '0',
              }),
            )
            return Promise.resolve(
              payment({ state: 'Paid', payment_entry: 'PE-1' }),
            )
          }
        },
      })
      expect(button(el, 'Review payment link').disabled).toBe(true)
      expect(calls('refresh_payment')).toHaveLength(0)
      await click(el, 'Check payment status')
      expect(calls('refresh_payment')[0][1]).toEqual({
        name: 'PAY-1',
        sales_order: 'SO-1',
        deal: 'DEAL-1',
      })
      expect(el.querySelector('a[href="/app/payment-entry/PE-1"]')).toBeTruthy()
      expect(el.textContent).toContain(
        'Provider fees and net settlement are not available',
      )
      expect(calls('request_payment_link')).toHaveLength(0)
    })
    it('requires explicit cancellation and preserves its canonical name while uncertain', async () => {
      const open = payment({
        state: 'Open',
        checkout_url:
          'https://www.mercadopago.com.mx/checkout/v1/redirect?order_id=valid',
      })
      const { el, state } = await mount({
        order: order({ payments: [open] }),
        handler(method) {
          if (method.endsWith('cancel_payment'))
            return Promise.reject(new TypeError('Lost cancellation response'))
        },
      })
      await click(el, 'Cancel payment link…')
      expect(calls('cancel_payment')).toHaveLength(0)
      await click(el, 'Confirm link cancellation')
      expect(state.pending.params).toEqual({
        name: 'PAY-1',
        sales_order: 'SO-1',
        deal: 'DEAL-1',
      })
      await click(el, 'Retry the same order action')
      expect(calls('cancel_payment').map(([, params]) => params)).toEqual([
        state.pending.params,
        state.pending.params,
      ])
    })
    it('distinguishes absent integration, configuration, denial and outage without enabling actions', async () => {
      const missing = await mount({
        context: {
          available: false,
          reason_code: 'erp_checkout_unavailable',
          selected: null,
          orders: [],
        },
      })
      expect(missing.el.textContent).toContain('not installed')
      expect(button(missing.el, 'Review payment link')).toBeUndefined()
      missing.unmount()
      const config = await mount({
        order: order({
          payment_available: false,
          payment_reason_code: 'payment_configuration_required',
        }),
      })
      expect(config.el.textContent).toContain('need configuration')
      expect(button(config.el, 'Review payment link').disabled).toBe(true)
      config.unmount()
      const denied = await mount({
        handler() {
          return Promise.reject({ exc_type: 'PermissionError' })
        },
      })
      expect(denied.el.textContent).toContain('do not have permission')
      denied.unmount()
      const outage = await mount({
        handler() {
          return Promise.reject({})
        },
      })
      expect(outage.el.textContent).toContain(
        'Orders cannot be reached right now',
      )
      expect(button(outage.el, 'Review payment link')).toBeUndefined()
    })
    it('honors submit permission and conversation ownership blockers', async () => {
      const denied = await mount({
        order: order({
          capabilities: {
            can_submit: false,
            can_pos_review: true,
            can_payment_review: true,
          },
        }),
      })
      expect(denied.el.textContent).toContain('cannot submit this draft order')
      expect(button(denied.el, 'Review payment link').disabled).toBe(true)
      denied.unmount()
      const blocked = await mount({ props: { blocked: true } })
      expect(button(blocked.el, 'Review payment link').disabled).toBe(true)
      expect(calls('request_payment_link')).toHaveLength(0)
    })
    it('fails closed when the review omits financial terms', async () => {
      const { el, state } = await mount({
        handler(method) {
          if (method.endsWith('preview_payment_link'))
            return Promise.resolve(review({ amount: undefined }))
        },
      })
      await click(el, 'Review payment link')
      expect(state.review).toBeNull()
      expect(el.textContent).toContain('review is incomplete')
      expect(calls('request_payment_link')).toHaveLength(0)
    })
    it('keeps the selected order in a deal and reports the bounded list continuation', async () => {
      const state = createCommerceState(actor)
      state.selected = 'SO-1'
      const { el } = await mount({
        state,
        list: true,
        context: {
          available: true,
          orders: [order()],
          selected: order(),
          has_more: true,
        },
      })
      expect(state.selected).toBe('SO-1')
      expect(
        el.querySelector('a[href="/app/sales-order?crm_deal=DEAL-1"]'),
      ).toBeTruthy()
      expect(el.textContent).toContain('20 most recently updated')
    })
  })
})
