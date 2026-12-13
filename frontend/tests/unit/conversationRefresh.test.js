import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import Workspace from '@/components/Inbox/ConversationWorkspace.vue'
import Composer from '@/components/Inbox/ConversationComposer.vue'
import Outbox from '@/components/Inbox/ConversationOutbox.vue'
import { useStubs } from './helpers/mockSwitch.js'

const context = vi.hoisted(() => ({
  call: vi.fn(),
  listeners: {},
  replace: vi.fn(),
}))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      conversationRefresh: () => ({ call: (...args) => context.call(...args) }),
      conversationSocialComposer: () => ({
        call: (...args) => context2.call(...args),
      }),
    },
    importOriginal,
  ),
)

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      conversationRefresh: () => ({
        useRoute: () => ({ query: { conversation: 'conv1' } }),
        // beforeEach and currentRoute: what the queue's «Filtros» sheet reads
        useRouter: () => ({
          replace: context.replace,
          beforeEach: () => {},
          currentRoute: { value: { fullPath: '/inbox' } },
        }),
        onBeforeRouteLeave: vi.fn(),
        onBeforeRouteUpdate: vi.fn(),
      }),
      conversationSocialComposer: () => ({
        useRoute: () => ({ query: { conversation: 'conv-ig' } }),
        // beforeEach and currentRoute: what the queue's «Filtros» sheet reads
        useRouter: () => ({
          replace: context2.replace,
          beforeEach: () => {},
          currentRoute: { value: { fullPath: '/inbox' } },
        }),
        onBeforeRouteLeave: vi.fn(),
        onBeforeRouteUpdate: vi.fn(),
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/stores/session', () => ({
  sessionStore: () => ({ user: 'agent@example.invalid' }),
}))

vi.mock('@/stores/global', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      conversationRefresh: () => ({
        globalStore: () => ({
          $socket: {
            on: (name, handler) => {
              context.listeners[name] = handler
            },
            off: (name) => {
              delete context.listeners[name]
            },
          },
        }),
      }),
      conversationSocialComposer: () => ({
        globalStore: () => ({
          $socket: {
            on: (name, handler) => {
              context2.listeners[name] = handler
            },
            off: (name) => {
              delete context2.listeners[name]
            },
          },
        }),
      }),
    },
    importOriginal,
  ),
)

const context2 = vi.hoisted(() => ({
  call: vi.fn(),
  listeners: {},
  replace: vi.fn(),
  conversation: null,
}))

// «Escribiendo…» and «Visto» have their own test (contact.test.js › customerSignals); the
// sends here count only the composer's own calls.
vi.mock('@/composables/customerSignals', () => ({
  sendCustomerSignal: () => false,
}))

describe('conversationRefresh', () => {
  beforeAll(() => useStubs('conversationRefresh'))

  const account = {
    provider: 'Webchat',
    account_id: 'a'.repeat(64),
    label: 'Test store',
    active: true,
  }

  const conversation = {
    ...account,
    name: 'conv1',
    peer_id: 'b'.repeat(64),
    generation: 1,
    control_state: 'Human',
    human_owner: 'agent@example.invalid',
    allowed_actions: ['release'],
    send_available: true,
    display_name: 'Visitante BBBBBBBB',
  }

  const history = { conversation, messages: [], next_cursor: null }

  const cleanups = []

  async function flush() {
    for (let i = 0; i < 12; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  function deferred() {
    let resolve
    const promise = new Promise((done) => {
      resolve = done
    })
    return { promise, resolve }
  }

  function base(method) {
    if (method.endsWith('list_accounts')) return { accounts: [account] }
    if (method.endsWith('list_threads')) return { items: [], next_cursor: null }
    if (method.endsWith('get_history')) return history
    if (method.endsWith('list_intents')) return []
    throw new Error('Unexpected test RPC')
  }

  async function mount() {
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(Workspace) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return el
  }

  async function type(el, text) {
    const input = el.querySelector('textarea')
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
  }

  async function submit(el) {
    el.querySelector('textarea')
      .closest('form')
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flush()
  }

  beforeEach(() => {
    vi.useFakeTimers()
    context.call.mockReset()
    context.listeners = {}
    context.call.mockImplementation(base)
  })

  afterEach(() => {
    cleanups.splice(0).forEach((cleanup) => cleanup())
    vi.useRealTimers()
  })

  describe('mounted workspace refresh preserves drafts and commands', () => {
    it('keeps the actual composer mounted after a transient realtime refresh failure', async () => {
      const el = await mount()
      await type(el, 'Retained draft')
      context.call.mockImplementation((method) => {
        if (method.endsWith('get_history'))
          throw new TypeError('Temporary network failure')
        return base(method)
      })
      context.listeners.crm_conversation_updated({ name: 'conv1' })
      await flush()
      expect(el.querySelector('textarea').value).toBe('Retained draft')
      expect(el.textContent).toContain('No se pudo cargar')
    })
    it('does not refresh while a queue request is uncertain and reuses its exact frozen command', async () => {
      const el = await mount()
      await type(el, 'Frozen reply')
      context.call.mockImplementation((method) => {
        if (method.endsWith('queue_message'))
          throw new TypeError('Response lost')
        return base(method)
      })
      await submit(el)
      const first = structuredClone(
        context.call.mock.calls.find(([m]) => m.endsWith('queue_message'))[1],
      )
      const count = context.call.mock.calls.filter(([m]) =>
        m.endsWith('get_history'),
      ).length
      context.listeners.crm_conversation_updated({ name: 'conv1' })
      await flush()
      expect(
        context.call.mock.calls.filter(([m]) => m.endsWith('get_history')),
      ).toHaveLength(count)
      expect(el.textContent).toContain('Comprobar solicitud')
      await submit(el)
      expect(
        context.call.mock.calls
          .filter(([m]) => m.endsWith('queue_message'))
          .map(([, args]) => args),
      ).toEqual([first, first])
    })
    it('rechecks pending state when the polling queue request finishes after a send starts', async () => {
      const el = await mount(),
        queue = deferred()
      const count = context.call.mock.calls.filter(([m]) =>
        m.endsWith('get_history'),
      ).length
      context.call.mockImplementation((method) => {
        if (method.endsWith('list_threads')) return queue.promise
        if (method.endsWith('queue_message'))
          throw new TypeError('Response lost')
        return base(method)
      })
      await vi.advanceTimersByTimeAsync(15000)
      expect(
        context.call.mock.calls.filter(([m]) => m.endsWith('list_threads')),
      ).toHaveLength(2)
      await type(el, 'Started while queue refreshed')
      await submit(el)
      queue.resolve({ items: [], next_cursor: null })
      await flush()
      expect(
        context.call.mock.calls.filter(([m]) => m.endsWith('get_history')),
      ).toHaveLength(count)
      expect(el.textContent).toContain('Comprobar solicitud')
      expect(el.querySelector('textarea').value).toBe(
        'Started while queue refreshed',
      )
    })
  })

  describe('conversation context link provenance', () => {
    const proof = {
      doctype: 'Sales Order',
      name: 'SO-visitor-shared',
      url: '/app/sales-order/SO-visitor-shared',
      source: 'storefront_order_proof',
      // A cached response must not turn a forwarded proof into a customer title.
      label: 'Private customer from an older response',
    }
    const normal = {
      doctype: 'CRM Deal',
      name: 'DEAL-linked',
      url: '/app/crm-deal/DEAL-linked',
      source: 'manual',
      label: 'Existing permitted commercial context',
    }
    function links(rows) {
      context.call.mockImplementation((method) =>
        method.endsWith('get_history')
          ? {
              ...history,
              conversation: { ...conversation, context_links: rows },
            }
          : base(method),
      )
    }
    it('labels a visitor-shared order as unverified while preserving ordinary link labels', async () => {
      links([proof, normal])
      const el = await mount()
      const nav = el.querySelector(
        'nav[aria-label="Registros de la conversación"]',
      )
      const order = nav.querySelector(`a[href="${proof.url}"]`)
      expect(order.textContent).toBe('Sales Order · SO-visitor-shared')
      expect(order.parentElement.textContent.replace(/\s+/g, ' ')).toContain(
        'Compartido por el visitante con el enlace del pedido; no verifica identidad',
      )
      expect(el.textContent).not.toContain(proof.label)
      const deal = nav.querySelector(`a[href="${normal.url}"]`)
      expect(deal.textContent).toBe(normal.label)
      expect(deal.parentElement.querySelector('p')).toBeNull()
    })
    it('removes the proof notice when current permitted history no longer returns that relationship', async () => {
      links([proof])
      const el = await mount()
      expect(el.textContent).toContain('Compartido por el visitante')
      links([normal])
      context.listeners.crm_conversation_updated({ name: conversation.name })
      await flush()
      expect(el.textContent).not.toContain('Compartido por el visitante')
      expect(el.querySelector(`a[href="${proof.url}"]`)).toBeNull()
      expect(el.querySelector(`a[href="${normal.url}"]`).textContent).toBe(
        normal.label,
      )
    })
  })
})

describe('conversationSocialComposer', () => {
  beforeAll(() => useStubs('conversationSocialComposer'))

  const actor = 'agent@example.invalid'

  const social = (provider, extra = {}) => ({
    name: provider === 'Instagram' ? 'conv-ig' : 'conv-fb',
    provider,
    account_id:
      provider === 'Instagram' ? '178400000000001' : '100000000000001',
    peer_id: provider === 'Instagram' ? '990000000000001' : '880000000000001',
    display_name: 'Cliente de prueba',
    generation: 4,
    control_state: 'Human',
    human_owner: actor,
    allowed_actions: ['transfer', 'release', 'pause', 'close'],
    provider_control: 'Ours',
    send_available: true,
    ...extra,
  })

  const intent = (extra = {}) => ({
    name: 'f'.repeat(64),
    conversation: 'conv-ig',
    conversation_generation: 4,
    provider: 'Instagram',
    actor_user: actor,
    origin: 'Human',
    creation: '2026-09-23 23:00:00',
    modified: '2026-09-23 23:00:00',
    state: 'Queued',
    text: 'Hola',
    can_cancel: true,
    can_retry: false,
    ...extra,
  })

  const cleanups = []

  beforeEach(() => {
    context2.call.mockReset()
    context2.listeners = {}
    context2.replace.mockReset()
  })

  afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

  async function flush() {
    for (let i = 0; i < 12; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  function mount(component, values = {}) {
    const props = reactive(values),
      el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    return { el, props }
  }

  async function type(el, value) {
    const body = el.querySelector('textarea')
    body.value = value
    body.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
  }

  async function submit(el) {
    el.querySelector('form').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    )
    await flush()
  }

  const sendButton = (el) => el.querySelector('button[type="submit"]')

  const queueCalls = () =>
    context2.call.mock.calls.filter(
      ([m]) => m === 'crm.api.outbox.queue_message',
    )

  describe('Messenger/Instagram native composer gating', () => {
    it('offers the Instagram composer only to the current Human owner with server send_available', async () => {
      const { el, props } = mount(Composer, {
        conversation: social('Instagram'),
        actor,
      })
      expect(el.querySelector('form')).not.toBeNull()
      expect(el.textContent).toContain('Instagram solo acepta texto')
      expect(el.textContent).toContain('24 horas')
      expect(el.textContent).toContain('0/1000')
      for (const change of [
        { human_owner: 'other@example.invalid' },
        { human_owner: null },
        { control_state: 'Bot', human_owner: null },
        { control_state: 'Paused' },
        { send_available: false },
        { send_available: 'true' },
        { generation: undefined },
      ]) {
        props.conversation = social('Instagram', change)
        await nextTick()
        expect(el.querySelector('form'), JSON.stringify(change)).toBeNull()
      }
      props.conversation = social('Instagram', {
        human_owner: 'other@example.invalid',
      })
      await nextTick()
      expect(el.textContent).toContain('necesitas el control humano vigente')
      props.conversation = social('Instagram', { send_available: false })
      await nextTick()
      expect(el.textContent).toContain('no está disponible ahora')
      expect(context2.call).not.toHaveBeenCalled()
    })

    it('explains an unconfirmed Meta thread owner instead of offering a reply', () => {
      const { el } = mount(Composer, {
        conversation: social('Messenger', {
          provider_control: 'Unknown',
          send_available: false,
        }),
        actor,
      })
      expect(el.querySelector('form')).toBeNull()
      expect(el.textContent).toContain(
        'Messenger aún no confirma que esta tienda controla la conversación',
      )
    })

    it('keeps unsupported providers without a composer', () => {
      const { el } = mount(Composer, {
        conversation: social('Instagram', { provider: 'TikTok' }),
        actor,
      })
      expect(el.querySelector('form')).toBeNull()
      expect(el.textContent).toContain('aún no está disponible')
    })
  })

  describe('exact provider text bounds (server code points)', () => {
    it('Instagram accepts exactly 1000 code points, including astral characters, and refuses 1001', async () => {
      context2.call.mockResolvedValue(intent())
      const { el } = mount(Composer, {
        conversation: social('Instagram'),
        actor,
      })
      await type(el, '👋'.repeat(1001))
      expect(el.textContent).toContain('1001/1000')
      expect(el.querySelector('[data-reply-problem]').textContent).toContain(
        'límite de 1000',
      )
      expect(sendButton(el).disabled).toBe(true)
      await submit(el)
      expect(context2.call).not.toHaveBeenCalled()
      const exact = '👋'.repeat(1000)
      await type(el, exact)
      expect(el.textContent).toContain('1000/1000')
      expect(el.querySelector('[data-reply-problem]')).toBeNull()
      await submit(el)
      expect(queueCalls()).toHaveLength(1)
      expect(queueCalls()[0][1]).toEqual({
        conversation: 'conv-ig',
        expected_generation: 4,
        request_id: expect.any(String),
        payload: { type: 'text', text: exact },
      })
    })

    it('Messenger accepts 2000 and refuses 2001; control characters are refused, tab and newline kept', async () => {
      context2.call.mockResolvedValue(intent({ provider: 'Messenger' }))
      const { el } = mount(Composer, {
        conversation: social('Messenger'),
        actor,
      })
      expect(el.textContent).toContain('0/2000')
      await type(el, 'x'.repeat(2001))
      expect(sendButton(el).disabled).toBe(true)
      await type(el, 'Hola\u000bmundo')
      expect(el.querySelector('[data-reply-problem]').textContent).toContain(
        'caracteres de control',
      )
      expect(sendButton(el).disabled).toBe(true)
      await submit(el)
      await type(el, 'x'.repeat(1999) + '\ud800')
      expect(el.querySelector('[data-reply-problem]').textContent).toContain(
        'no válidos',
      )
      await submit(el)
      expect(context2.call).not.toHaveBeenCalled()
      const text = 'Línea 1\n\tLínea 2\n' + 'x'.repeat(1983)
      expect(Array.from(text).length).toBe(2000)
      await type(el, text)
      expect(sendButton(el).disabled).toBe(false)
      await submit(el)
      expect(queueCalls()).toHaveLength(1)
      expect(queueCalls()[0][1].payload.text).toBe(text)
    })

    it('does not apply the social control-character rule to WhatsApp and keeps its 4096 bound', async () => {
      const { el } = mount(Composer, {
        conversation: social('Instagram', { provider: 'WhatsApp' }),
        actor,
      })
      expect(el.textContent).toContain('0/4096')
      expect(el.textContent).not.toContain('24 horas')
      await type(el, 'Hola\u000bmundo')
      expect(el.querySelector('[data-reply-problem]')).toBeNull()
    })
  })

  describe('pending request retry and human takeover', () => {
    it('reuses the exact frozen Instagram request after a lost response and after another operator takes over', async () => {
      context2.call
        .mockRejectedValueOnce(new TypeError('Lost response'))
        .mockRejectedValueOnce({ exc_type: 'ReplyRequestPending' })
        .mockResolvedValueOnce(intent({ state: 'Queued' }))
      const queued = vi.fn()
      const { el, props } = mount(Composer, {
        conversation: social('Instagram'),
        actor,
        onQueued: queued,
      })
      await type(el, 'Tu equipo está listo')
      await submit(el)
      const frozen = structuredClone(queueCalls()[0][1])
      expect(el.textContent).toContain('Comprobar solicitud')
      expect(el.querySelector('textarea').disabled).toBe(true)
      // Another operator takes the conversation while the request is uncertain.
      props.conversation = social('Instagram', {
        human_owner: 'other@example.invalid',
        generation: 5,
        send_available: false,
      })
      await nextTick()
      expect(el.querySelector('form')).not.toBeNull()
      await submit(el)
      await submit(el)
      expect(queueCalls().map(([, request]) => request)).toEqual([
        frozen,
        frozen,
        frozen,
      ])
      expect(frozen.expected_generation).toBe(4)
      expect(queued).toHaveBeenCalledOnce()
      // Confirmed: the stale owner's composer closes instead of drafting again.
      expect(el.querySelector('form')).toBeNull()
      expect(
        context2.call.mock.calls.every(
          ([method]) => method === 'crm.api.outbox.queue_message',
        ),
      ).toBe(true)
    })

    it('drops the frozen request on an authoritative refusal and asks for a refresh', async () => {
      context2.call.mockRejectedValueOnce({
        exc_type: 'TimestampMismatchError',
      })
      const refresh = vi.fn()
      const { el } = mount(Composer, {
        conversation: social('Messenger'),
        actor,
        onRefresh: refresh,
      })
      await type(el, 'Hola')
      await submit(el)
      expect(refresh).toHaveBeenCalledOnce()
      expect(el.textContent).toContain('Revisa el control vigente')
      expect(el.textContent).not.toContain('Comprobar solicitud')
      expect(el.querySelector('textarea').value).toBe('Hola')
    })
  })

  describe('social Envíos states', () => {
    it('labels accepted social replies by their provider without claiming delivery or read', async () => {
      context2.call.mockResolvedValue([
        intent({
          state: 'Accepted',
          can_cancel: false,
          provider_message_id: 'mid.1',
        }),
      ])
      const { el } = mount(Outbox, { conversation: social('Instagram'), actor })
      await flush()
      expect(el.textContent).toContain('Aceptado por Instagram')
      expect(el.textContent).not.toContain('WhatsApp')
      expect(el.textContent).not.toContain('Entregado')
      expect(el.textContent).not.toContain('Leído')
    })

    it('shows a blocked 24-hour window reason and retries the same intent once for its owner', async () => {
      context2.call.mockImplementation(async (method) => {
        if (method.endsWith('list_intents'))
          return [
            intent({
              provider: 'Messenger',
              conversation: 'conv-fb',
              state: 'Blocked',
              reason_code: 'customer_window_unverified',
              can_retry: true,
            }),
          ]
        if (method.endsWith('retry_intent'))
          return intent({ provider: 'Messenger', conversation: 'conv-fb' })
        throw new Error('Unexpected RPC ' + method)
      })
      const { el } = mount(Outbox, { conversation: social('Messenger'), actor })
      await flush()
      expect(el.textContent).toContain(
        'No hay una ventana de respuesta verificada',
      )
      ;[...el.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Reintentar envío')
        .click()
      await flush()
      const retries = context2.call.mock.calls.filter(([m]) =>
        m.endsWith('retry_intent'),
      )
      expect(retries).toEqual([
        ['crm.api.outbox.retry_intent', { name: 'f'.repeat(64) }],
      ])
      expect(el.textContent).toContain('En cola')
    })

    it('never offers retry or cancel for an Unknown social send', async () => {
      context2.call.mockResolvedValue([
        intent({
          state: 'Unknown',
          reason_code: 'provider_response_uncertain',
          can_retry: true,
          can_cancel: true,
        }),
      ])
      const { el } = mount(Outbox, { conversation: social('Instagram'), actor })
      await flush()
      expect(el.textContent).toContain('Resultado incierto')
      expect(el.textContent).not.toContain('Reintentar envío')
      expect(el.textContent).not.toContain('Cancelar envío')
    })
  })

  describe('customer workspace for Instagram', () => {
    const account = {
      provider: 'Instagram',
      account_id: '178400000000001',
      label: 'Tienda de prueba',
      active: true,
    }
    function rpc(method) {
      if (method.endsWith('list_accounts')) return { accounts: [account] }
      if (method.endsWith('list_threads'))
        return { items: [], next_cursor: null }
      if (method.endsWith('get_history'))
        return {
          conversation: context2.conversation,
          messages: [
            {
              id: 'mm-native-' + 'f'.repeat(64),
              direction: 'out',
              content: 'Respuesta aceptada',
              content_type: 'text',
              timestamp: '2026-09-23 23:00:00',
              status: 'sent',
            },
          ],
          next_cursor: null,
        }
      if (method.endsWith('list_intents')) return []
      if (method.endsWith('queue_message')) return intent()
      throw new Error('Unexpected test RPC ' + method)
    }
    const historyCalls = () =>
      context2.call.mock.calls.filter(([m]) => m.endsWith('get_history')).length

    it('mounts Envíos and the native composer, and reloads only on this exact peer’s social event', async () => {
      context2.conversation = social('Instagram')
      context2.call.mockImplementation(async (method) => rpc(method))
      const { el } = mount(Workspace)
      await flush()
      expect(el.querySelector('[aria-label="Envíos"]')).not.toBeNull()
      expect(
        context2.call.mock.calls.some(
          ([m, args]) =>
            m === 'crm.api.outbox.list_intents' &&
            args.conversation === 'conv-ig',
        ),
      ).toBe(true)
      expect(el.querySelector('textarea')).not.toBeNull()
      expect(el.textContent).toContain('Respuesta aceptada')
      const before = historyCalls()
      context2.listeners.messenger_message({ psid: '990000000000002' })
      await flush()
      expect(historyCalls()).toBe(before)
      context2.listeners.messenger_message({ psid: '990000000000001' })
      await flush()
      expect(historyCalls()).toBe(before + 1)
    })

    it('sends through the native outbox only and keeps a pending reply from being refreshed away', async () => {
      context2.conversation = social('Instagram')
      let resolve
      context2.call.mockImplementation(async (method) =>
        method.endsWith('queue_message')
          ? new Promise((done) => {
              resolve = done
            })
          : rpc(method),
      )
      const { el } = mount(Workspace)
      await flush()
      await type(el, 'Hola desde la tienda')
      el.querySelector('textarea')
        .closest('form')
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await flush()
      const before = historyCalls()
      context2.listeners.messenger_message({ psid: '990000000000001' })
      context2.listeners.crm_conversation_updated({ name: 'conv-ig' })
      await flush()
      expect(historyCalls()).toBe(before)
      resolve(intent())
      await flush()
      const methods = context2.call.mock.calls.map(([m]) => m)
      expect(
        methods.filter((m) => m === 'crm.api.outbox.queue_message'),
      ).toHaveLength(1)
      // Reading who sent each bubble (MessengerArea's sender labels) is not a send.
      const sends = methods.filter(
        (m) => m !== 'doco_marketing.api.inbox.get_messenger_origins',
      )
      expect(
        sends.some((m) => /messenger|whatsapp_message|send_text/i.test(m)),
      ).toBe(false)
    })
  })
})
