import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, effectScope, h, nextTick, reactive, ref } from 'vue'
import { useConversations } from '@/composables/useConversations'
import ConversationControls from '@/components/Inbox/ConversationControls.vue'
import ConversationQueue from '@/components/Inbox/ConversationQueue.vue'
import MessengerArea from '@/components/Activities/MessengerArea.vue'
import { controlView, needsReason } from '@/utils/conversationControl'
import { createMemoryHistory, createRouter } from 'vue-router'
import { call, toast } from 'frappe-ui'
import ConversationControlStrip from '@/components/doco/inbox/ConversationControlStrip.vue'
import Composer from '@/components/Inbox/ConversationComposer.vue'
import Outbox from '@/components/Inbox/ConversationOutbox.vue'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      conversationWorkspace: () => ({ call: vi.fn() }),
      conversationControlStrip: () => ({
        call: vi.fn(),
        toast: { error: vi.fn() },
      }),
      conversationOutbox: () => ({ call: (...args) => api.call(...args) }),
    },
    importOriginal,
  ),
)

const h2 = vi.hoisted(() => ({ handlers: {} }))

vi.mock('@/stores/global', () => ({
  globalStore: () => ({
    $socket: {
      on: (name, fn) => {
        h2.handlers[name] = fn
      },
      off: (name) => {
        delete h2.handlers[name]
      },
    },
  }),
}))

const api = vi.hoisted(() => ({ call: vi.fn() }))

// «Escribiendo…» and «Visto» have their own test (contact.test.js › customerSignals); the
// sends here count only the composer's own calls.
vi.mock('@/composables/customerSignals', () => ({
  sendCustomerSignal: () => false,
}))

describe('conversationWorkspace', () => {
  beforeAll(() => useStubs('conversationWorkspace'))

  const cleanups = []

  afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

  const account = {
    provider: 'WhatsApp',
    account_id: '123',
    label: 'Fictional account',
    active: true,
  }

  const doc = (extra = {}) => ({
    name: 'conv1',
    ...account,
    peer_id: '5215550100000',
    generation: 1,
    control_state: 'Human',
    allowed_actions: ['take'],
    ...extra,
  })

  const history = (extra = {}, messages = []) => ({
    conversation: doc(extra),
    messages,
    next_cursor: null,
  })

  function deferred() {
    let resolve, reject
    const promise = new Promise((a, b) => {
      resolve = a
      reject = b
    })
    return { promise, resolve, reject }
  }

  function workspace(rpc) {
    const actor = ref('one@example.invalid'),
      scope = effectScope()
    const result = scope.run(() =>
      useConversations({
        actor: () => actor.value,
        rpc,
        commandId: () => 'stable-command',
      }),
    )
    cleanups.push(() => scope.stop())
    result.state.accounts = [account]
    return { ...result, actor }
  }

  function mount(component, props) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    return el
  }

  describe('customer workspace response boundaries', () => {
    it('discards an old account response after exact-account selection changes', async () => {
      const old = deferred()
      const w = workspace((method, args) =>
        args.account_id === '123'
          ? old.promise
          : Promise.resolve({
              items: [{ peer_id: '222', preview: 'new' }],
              next_cursor: null,
            }),
      )
      const first = w.selectAccount(account)
      await w.selectAccount({ ...account, account_id: '456' })
      old.resolve({ items: [{ peer_id: '111', preview: 'old private data' }] })
      await first
      expect(w.state.threads.map((r) => r.preview)).toEqual(['new'])
    })
    it('discards a late old thread and a superseded refresh', async () => {
      const old = deferred(),
        refresh = deferred()
      let calls = 0
      const w = workspace((method, args) =>
        args.conversation === 'old'
          ? old.promise
          : ++calls === 2
            ? refresh.promise
            : Promise.resolve(history({ name: 'new', generation: calls })),
      )
      const first = w.selectThread({ name: 'old' })
      await w.selectThread({ name: 'new' })
      old.resolve(history({ name: 'old' }, [{ id: 'secret' }]))
      await first
      const stale = w.loadHistory()
      await w.loadHistory()
      refresh.resolve(history({ name: 'new', generation: 2 }))
      await stale
      expect(w.state.conversation.name).toBe('new')
      expect(w.state.conversation.generation).toBe(3)
      expect(w.state.messages).toEqual([])
    })
    it('clears sensitive state on actor change and ignores the old response', async () => {
      const pending = deferred(),
        w = workspace(() => pending.promise)
      w.state.messages = [{ id: 'private' }]
      const request = w.selectThread({ name: 'conv1' })
      w.actor.value = 'two@example.invalid'
      pending.resolve(history({}, [{ id: 'old actor' }]))
      await request
      expect(w.state.messages).toEqual([])
      expect(w.state.accounts).toEqual([])
      expect(w.state.conversation).toBeNull()
    })
    it('only materializes legacy history through the explicit selected account and peer', async () => {
      const rpc = vi.fn(async (method) =>
        method.endsWith('open_thread') ? doc() : history(),
      )
      const w = workspace(rpc)
      await w.selectThread({ ...account, peer_id: '5215550100000', name: null })
      expect(rpc.mock.calls[0]).toEqual([
        'crm.api.conversation_threads.open_thread',
        { provider: 'WhatsApp', account_id: '123', peer_id: '5215550100000' },
      ])
      expect(
        rpc.mock.calls.some(([name]) => /send|merge|lead/i.test(name)),
      ).toBe(false)
    })
    it('retries an uncertain command with identical identity and fetches current state after replay', async () => {
      let fail = true
      const rpc = vi.fn(async (method) => {
        if (method.endsWith('apply_control')) {
          if (fail) throw new TypeError('Lost response')
          return doc({ generation: 2, replayed: true })
        }
        if (method.endsWith('get_history'))
          return history({
            generation: 4,
            human_owner: 'other@example.invalid',
          })
        return { items: [], next_cursor: null }
      })
      const w = workspace(rpc)
      w.state.conversation = doc()
      w.state.account = account
      await w.applyControl('take', { reason: 'Explicit reason' })
      const frozen = { ...w.state.pending }
      expect(await w.selectAccount({ ...account, account_id: '456' })).toBe(
        false,
      )
      expect(await w.selectThread({ name: 'other' })).toBe(false)
      fail = false
      await w.applyControl('close', {
        reason: 'must not replace pending command',
      })
      const commands = rpc.mock.calls.filter(([name]) =>
        name.endsWith('apply_control'),
      )
      expect(commands[0][1]).toEqual(frozen)
      expect(commands[1][1]).toEqual(frozen)
      expect(w.state.pending).toBeNull()
      expect(w.state.conversation.generation).toBe(4)
    })
    it('a generation conflict refreshes state and never automatically resubmits the action', async () => {
      const rpc = vi.fn(async (method) => {
        if (method.endsWith('apply_control'))
          throw { exc_type: 'TimestampMismatchError' }
        return history({ generation: 5 })
      })
      const w = workspace(rpc)
      w.state.conversation = doc()
      await w.applyControl('take')
      expect(w.state.pending).toBeNull()
      expect(w.state.conversation.generation).toBe(5)
      expect(w.state.error).toContain('Otra persona')
      expect(
        rpc.mock.calls.filter(([name]) => name.endsWith('apply_control')),
      ).toHaveLength(1)
    })
    it('a revoked permission clears history, ownership and pending command', async () => {
      const w = workspace(async () => {
        throw { exc_type: 'PermissionError' }
      })
      w.state.conversation = doc()
      w.state.messages = [{ id: 'sensitive' }]
      await w.applyControl('take')
      expect(w.state.pending).toBeNull()
      expect(w.state.conversation).toBeNull()
      expect(w.state.messages).toEqual([])
    })
    it('retains the mounted thread and history after a transient refresh failure, then recovers', async () => {
      const rpc = vi
        .fn()
        .mockRejectedValueOnce(new TypeError('Network lost'))
        .mockResolvedValueOnce(history({ generation: 2 }, [{ id: 'fresh' }]))
      const w = workspace(rpc)
      w.state.conversation = doc()
      w.state.messages = [{ id: 'retained' }]
      expect(await w.loadHistory()).toBe(false)
      expect(w.state.conversation.name).toBe('conv1')
      expect(w.state.messages).toEqual([{ id: 'retained' }])
      expect(w.state.historyLoading).toBe(false)
      expect(w.state.error).toContain('No se pudo')
      expect(await w.loadHistory()).toBe(true)
      expect(w.state.conversation.generation).toBe(2)
      expect(w.state.messages).toEqual([{ id: 'fresh' }])
      expect(w.state.error).toBe('')
    })
    it('clears private state when a history refresh confirms revoked permission', async () => {
      const w = workspace(async () => {
        throw { exc_type: 'PermissionError' }
      })
      w.state.conversation = doc()
      w.state.messages = [{ id: 'sensitive' }]
      await w.loadHistory()
      expect(w.state.conversation).toBeNull()
      expect(w.state.messages).toEqual([])
      expect(w.state.historyLoading).toBe(false)
    })
  })

  describe('read-only customer presentation', () => {
    it('renders malicious message text inertly with no reply/reaction/send actions', () => {
      const attack = '<img src=x onerror="alert(1)"><script>alert(2)</script>'
      const el = mount(MessengerArea, {
        messages: [
          {
            id: 'one',
            direction: 'in',
            content: attack,
            timestamp: '2026-01-01',
          },
        ],
      })
      expect(el.textContent).toContain(attack)
      expect(el.querySelector('img, script, button, form, textarea')).toBeNull()
      expect(
        el.querySelector('[class*="overflow-wrap:anywhere"]'),
      ).not.toBeNull()
    })
    it('renders exact account/peer choice and never creates from an arbitrary text entry', () => {
      const onSelect = vi.fn()
      const el = mount(ConversationQueue, {
        onSelect,
        accounts: [account],
        account,
        threads: [
          {
            peer_id: '5215550100000',
            materialized: false,
            preview: '<script>no</script>',
          },
        ],
      })
      expect(el.textContent).toContain('123')
      expect(el.textContent).toContain('+52 555 010 0000')
      expect(el.textContent).toContain('<script>no</script>')
      expect(el.querySelector('input, textarea, script')).toBeNull()
      // the row opens that very number of that account
      el.querySelector('[data-key-row]').click()
      expect(onSelect).toHaveBeenCalledWith(
        expect.objectContaining({ peer_id: '5215550100000' }),
      )
    })
    it('offers only server-authorized control actions and preserves pending retry affordance', async () => {
      const retried = vi.fn()
      const el = mount(ConversationControls, {
        conversation: doc({ allowed_actions: ['request'] }),
        pending: { command_id: 'same' },
        onRetry: retried,
      })
      expect(el.querySelector('form')).toBeNull()
      expect(el.textContent).toContain('misma solicitud')
      el.querySelector('button').click()
      await nextTick()
      expect(retried).toHaveBeenCalledOnce()
    })
    it('explains control only while a change is pending or no action is allowed', () => {
      const hint = 'El control determina quién puede responder'
      const ready = mount(ConversationControls, { conversation: doc() })
      expect(ready.textContent).not.toContain(hint)
      expect(ready.textContent).toContain('Atención humana · Sin responsable')
      const pending = mount(ConversationControls, {
        conversation: doc(),
        pending: { command_id: 'same' },
      })
      expect(pending.textContent).toContain(hint)
      const none = mount(ConversationControls, {
        conversation: doc({ allowed_actions: [] }),
      })
      expect(none.textContent).toContain(hint)
    })
  })

  describe('provider ownership verification', () => {
    it('retries the exact probe command and reloads current ownership', async () => {
      let attempts = 0
      const rpc = vi.fn((method) => {
        if (method === 'crm.api.provider_control.verify') {
          if (++attempts === 1)
            return Promise.reject(new Error('response lost'))
          return Promise.resolve({ message: 'Control confirmado por Meta' })
        }
        if (method.endsWith('get_history'))
          return Promise.resolve(
            history({
              provider: 'Messenger',
              provider_control: 'Ours',
              generation: 2,
            }),
          )
        return Promise.resolve({ items: [], next_cursor: null })
      })
      const w = workspace(rpc)
      w.state.account = account
      w.state.conversation = doc({
        provider: 'Messenger',
        provider_control: 'Unknown',
      })
      expect(await w.applyControl('verify_provider')).toBe(false)
      expect(w.state.pending.command_id).toBe('stable-command')
      expect(await w.applyControl()).toBe(true)
      const probes = rpc.mock.calls.filter(
        ([method]) => method === 'crm.api.provider_control.verify',
      )
      expect(probes).toHaveLength(2)
      expect(probes[0][1]).toEqual({
        name: 'conv1',
        expected_generation: 1,
        command_id: 'stable-command',
      })
      expect(probes[1][1]).toEqual(probes[0][1])
      expect(w.state.pending).toBe(null)
      expect(w.state.conversation.provider_control).toBe('Ours')
      expect(w.state.providerNotice).toBe('Control confirmado por Meta')
    })
    it('offers provider checking to the current owner and manager only', () => {
      const owned = mount(ConversationControls, {
        conversation: doc({
          provider: 'Messenger',
          actor: 'one',
          human_owner: 'one',
        }),
      })
      expect(owned.textContent).toContain('Comprobar control en Meta')
      const outsider = mount(ConversationControls, {
        conversation: doc({
          provider: 'Messenger',
          actor: 'two',
          human_owner: 'one',
        }),
      })
      expect(outsider.textContent).not.toContain('Comprobar control en Meta')
      const manager = mount(ConversationControls, {
        conversation: doc({
          provider: 'Instagram',
          actor: 'two',
          human_owner: 'one',
          manager_reason_required: true,
        }),
      })
      expect(manager.textContent).toContain('Comprobar control en Meta')
    })
  })
})

describe('conversationControl', () => {
  beforeAll(() => useStubs('conversationControl'))

  const t = (s, args = []) => s.replace(/\{(\d)\}/g, (_, i) => args[i])

  const base = {
    name: 'conv',
    actor: 'ana@x.invalid',
    control_state: 'Human',
    human_owner: null,
    provider_control: 'Not Applicable',
    allowed_actions: [],
    generation: 3,
  }

  describe('conversation control strip', () => {
    it('stays hidden without a native conversation', () => {
      expect(controlView(null, t)).toBeNull()
      expect(controlView({ name: null, denied: true }, t)).toBeNull()
    })

    it('tells an unowned conversation that replying takes it, with no extra click', () => {
      const view = controlView(
        { ...base, allowed_actions: ['take', 'pause'] },
        t,
      )
      expect(view.text).toBe(
        'Sin responsable · al responder tomarás el control',
      )
      expect(view.actions).toEqual([])
    })

    it('says when the assistant stopped, so a person answers', () => {
      const bot = { ...base, control_state: 'Bot', allowed_actions: ['take'] }
      expect(
        controlView({ ...bot, automation_state: 'Waiting input' }, t).text,
      ).toBe('El asistente atiende esta conversación')
      const stopped = controlView({ ...bot, automation_state: 'Blocked' }, t)
      expect(stopped.tone).toBe('amber')
      expect(stopped.text).toBe(
        'El asistente se detuvo: alguien del equipo debe contestar',
      )
      expect(stopped.actions.map((a) => a.action)).toEqual(['take'])
    })

    it('offers the owner release and names who asked for control', () => {
      const view = controlView(
        {
          ...base,
          human_owner: 'ana@x.invalid',
          allowed_actions: ['take', 'transfer', 'release'],
          control_requests: [{ actor_user: 'luis@x.invalid' }],
        },
        t,
      )
      expect(view.tone).toBe('green')
      expect(view.text).toBe('Atiendes tú · luis@x.invalid pidió el control')
      expect(view.actions.map((a) => a.action)).toEqual(['release'])
    })

    it('lets a colleague request control and a manager take it with a reason', () => {
      const owned = {
        ...base,
        human_owner: 'luis@x.invalid',
        owner_name: 'Luis',
      }
      expect(
        controlView({ ...owned, allowed_actions: ['request'] }, t),
      ).toMatchObject({
        text: 'Luis atiende esta conversación',
        actions: [{ action: 'request', label: 'Solicitar control' }],
      })
      const manager = {
        ...owned,
        allowed_actions: ['take', 'transfer', 'release'],
        manager_reason_required: true,
      }
      expect(controlView(manager, t).actions.map((a) => a.action)).toEqual([
        'take',
      ])
      expect(needsReason(manager, 'take')).toBe(true)
      expect(
        needsReason({ ...owned, manager_reason_required: false }, 'take'),
      ).toBe(false)
      expect(
        needsReason(
          { ...base, control_state: 'Bot', manager_reason_required: true },
          'take',
        ),
      ).toBe(false)
    })

    it('hands a bot run or a pause to a person, reopens a closed one, and defers to the business app', () => {
      expect(
        controlView(
          { ...base, control_state: 'Bot', allowed_actions: ['take', 'pause'] },
          t,
        ),
      ).toMatchObject({
        tone: 'blue',
        actions: [{ action: 'take' }],
      })
      expect(
        controlView(
          { ...base, control_state: 'Paused', allowed_actions: ['take'] },
          t,
        ).actions[0].action,
      ).toBe('take')
      expect(
        controlView(
          { ...base, control_state: 'Closed', allowed_actions: ['reopen'] },
          t,
        ).actions[0].action,
      ).toBe('reopen')
      expect(
        controlView(
          { ...base, control_state: 'Closed', allowed_actions: [] },
          t,
        ).actions,
      ).toEqual([])
      expect(
        controlView(
          { ...base, provider_control: 'Other', allowed_actions: ['take'] },
          t,
        ),
      ).toMatchObject({
        tone: 'amber',
        actions: [],
      })
    })
  })
})

describe('conversationControlStrip', () => {
  beforeAll(() => useStubs('conversationControlStrip'))

  const cleanups = []
  let stripProps = null

  afterEach(() => {
    cleanups.splice(0).forEach((fn) => fn())
    vi.resetAllMocks()
  })

  async function mount(props = {}) {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/inbox', name: 'Inbox', component: { template: '<div />' } },
      ],
    })
    const el = document.createElement('div')
    document.body.appendChild(el)
    // reactive: a test may switch the strip to another conversation
    stripProps = reactive({
      referenceDoctype: 'CRM Deal',
      referenceName: 'DEAL-1',
      phone: '5215550100999',
      whatsappAccount: 'Branch',
      ...props,
    })
    const app = createApp({
      render: () => h(ConversationControlStrip, stripProps),
    })
    app.config.globalProperties.__ = (s, args = []) =>
      s.replace(/\{(\d)\}/g, (_, i) => args[i])
    globalThis.__ = app.config.globalProperties.__
    app.use(router).mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await vi.waitFor(() => expect(call).toHaveBeenCalled())
    await nextTick()
    return el
  }

  const bot = {
    name: 'conv-1',
    control_state: 'Bot',
    human_owner: null,
    generation: 4,
    provider_control: 'Not Applicable',
    allowed_actions: ['take', 'pause'],
    manager_reason_required: true,
    actor: 'ana@x.invalid',
  }

  describe('conversation control strip', () => {
    it('reads the thread control for the active number and account, and stays hidden without a conversation', async () => {
      call.mockResolvedValue(null)
      const el = await mount()
      expect(call).toHaveBeenCalledWith(
        'crm.api.outbox_bridge.thread_control',
        {
          reference_doctype: 'CRM Deal',
          reference_name: 'DEAL-1',
          phone: '5215550100999',
          whatsapp_account: 'Branch',
        },
      )
      expect(el.querySelector('[role="status"]')).toBeNull()
    })

    it('takes over from the assistant with the current generation and a fresh command id, no reason asked', async () => {
      call.mockImplementation(async (method) =>
        method.endsWith('thread_control') ? bot : { generation: 5 },
      )
      const el = await mount()
      await vi.waitFor(() =>
        expect(el.textContent).toContain(
          'El asistente atiende esta conversación',
        ),
      )
      const take = [...el.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Tomar control'),
      )
      take.click()
      await vi.waitFor(() =>
        expect(call).toHaveBeenCalledWith(
          'crm.api.conversations.apply_control',
          expect.objectContaining({
            name: 'conv-1',
            action: 'take',
            expected_generation: 4,
            reason: undefined,
          }),
        ),
      )
      const args = call.mock.calls.find(([m]) => m.endsWith('apply_control'))[1]
      expect(args.command_id).toMatch(/^[0-9a-f-]{36}$/)
    })

    it("asks a manager why before taking another person's conversation, and explains a conflict", async () => {
      const owned = {
        ...bot,
        control_state: 'Human',
        human_owner: 'luis@x.invalid',
        owner_name: 'Luis',
        allowed_actions: ['take', 'transfer', 'release'],
      }
      call.mockImplementation(async (method) => {
        if (method.endsWith('thread_control')) return owned
        throw {
          messages: ['La conversación cambió. Recárgala antes de reintentar.'],
        }
      })
      const el = await mount()
      await vi.waitFor(() =>
        expect(el.textContent).toContain('Luis atiende esta conversación'),
      )
      ;[...el.querySelectorAll('button')]
        .find((b) => b.textContent.includes('Tomar control'))
        .click()
      await nextTick()
      const input = el.querySelector('input[placeholder="Motivo"]')
      expect(input).not.toBeNull()
      input.value = 'Cliente de mi zona'
      input.dispatchEvent(new Event('input'))
      await nextTick()
      ;[...el.querySelectorAll('button')]
        .find((b) => b.textContent.includes('Confirmar'))
        .click()
      await vi.waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          'La conversación cambió. Recárgala antes de reintentar.',
        ),
      )
      expect(call).toHaveBeenCalledWith(
        'crm.api.conversations.apply_control',
        expect.objectContaining({
          action: 'take',
          reason: 'Cliente de mi zona',
        }),
      )
      // the reason typed for it is still there to confirm again
      await vi.waitFor(() =>
        expect(el.querySelector('input[placeholder="Motivo"]')?.value).toBe(
          'Cliente de mi zona',
        ),
      )
    })

    const reads = () =>
      call.mock.calls.filter(([m]) => m.endsWith('thread_control')).length

    it('shows the new owner at the tap, writes with the generation on screen, and reads once after', async () => {
      let current = bot
      let answer = null
      call.mockImplementation((method) =>
        method.endsWith('thread_control')
          ? Promise.resolve(current)
          : new Promise((resolve) => (answer = resolve)),
      )
      const el = await mount()
      await vi.waitFor(() =>
        expect(el.textContent).toContain(
          'El asistente atiende esta conversación',
        ),
      )
      const before = reads()
      ;[...el.querySelectorAll('button')]
        .find((b) => b.textContent.includes('Tomar control'))
        .click()
      await nextTick()
      expect(el.textContent).toContain('Atiendes tú esta conversación')
      expect(call).toHaveBeenCalledWith(
        'crm.api.conversations.apply_control',
        expect.objectContaining({ action: 'take', expected_generation: 4 }),
      )
      current = {
        ...bot,
        control_state: 'Human',
        human_owner: 'ana@x.invalid',
        generation: 5,
        allowed_actions: ['take', 'transfer', 'release', 'pause', 'close'],
        manager_reason_required: false,
      }
      answer({
        name: 'conv-1',
        control_state: 'Human',
        human_owner: 'ana@x.invalid',
        generation: 5,
      })
      await vi.waitFor(() => expect(reads()).toBe(before + 1))
      // the echo of the generation already on screen reads nothing
      h2.handlers.crm_conversation_updated({ name: 'conv-1', generation: 5 })
      await nextTick()
      expect(reads()).toBe(before + 1)
      expect(el.textContent).toContain('Atiendes tú esta conversación')
    })

    it('a refused change puts the strip back as it was, with the server’s sentence', async () => {
      let refuse = null
      call.mockImplementation((method) =>
        method.endsWith('thread_control')
          ? Promise.resolve(bot)
          : new Promise((_, reject) => (refuse = reject)),
      )
      const el = await mount()
      await vi.waitFor(() =>
        expect(el.textContent).toContain(
          'El asistente atiende esta conversación',
        ),
      )
      ;[...el.querySelectorAll('button')]
        .find((b) => b.textContent.includes('Tomar control'))
        .click()
      await nextTick()
      expect(el.textContent).toContain('Atiendes tú esta conversación')
      refuse({
        exc_type: 'TimestampMismatchError',
        messages: ['La conversación cambió. Recárgala antes de reintentar.'],
      })
      await vi.waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          'La conversación cambió. Recárgala antes de reintentar.',
        ),
      )
      expect(el.textContent).toContain('El asistente atiende esta conversación')
    })

    it('a switch to another conversation while a change saves shows that conversation at once', async () => {
      const other = {
        ...bot,
        name: 'conv-2',
        control_state: 'Human',
        human_owner: 'luis@x.invalid',
        owner_name: 'Luis',
        generation: 9,
      }
      let refuse = null
      call.mockImplementation((method, args) => {
        if (method.endsWith('thread_control'))
          return Promise.resolve(args.reference_name === 'DEAL-2' ? other : bot)
        return new Promise((_, reject) => (refuse = reject))
      })
      const el = await mount()
      await vi.waitFor(() =>
        expect(el.textContent).toContain(
          'El asistente atiende esta conversación',
        ),
      )
      ;[...el.querySelectorAll('button')]
        .find((b) => b.textContent.includes('Tomar control'))
        .click()
      await nextTick()
      expect(el.textContent).toContain('Atiendes tú esta conversación')
      stripProps.referenceName = 'DEAL-2'
      stripProps.phone = '5215550100888'
      await vi.waitFor(() =>
        expect(el.textContent).toContain('Luis atiende esta conversación'),
      )
      // the first conversation's refusal leaves the one on screen alone
      refuse({
        exc_type: 'TimestampMismatchError',
        messages: ['La conversación cambió. Recárgala antes de reintentar.'],
      })
      await vi.waitFor(() => expect(toast.error).toHaveBeenCalled())
      expect(el.textContent).toContain('Luis atiende esta conversación')
      expect(el.querySelector('input[placeholder="Motivo"]')).toBeNull()
    })
  })
})

describe('conversationOutbox', () => {
  beforeAll(() => useStubs('conversationOutbox'))

  const actor = 'operator@example.invalid'

  const conversation = (extra = {}) => ({
    name: 'conv1',
    provider: 'WhatsApp',
    peer_id: '5215550100000',
    generation: 2,
    control_state: 'Human',
    human_owner: actor,
    allowed_actions: ['release'],
    send_available: true,
    ...extra,
  })

  const intent = (extra = {}) => ({
    name: 'intent1',
    conversation: 'conv1',
    conversation_generation: 2,
    actor_user: actor,
    creation: '2026-01-01',
    state: 'Queued',
    text: 'Reply',
    can_cancel: true,
    can_retry: false,
    ...extra,
  })

  const cleanups = []

  beforeEach(() => {
    api.call.mockReset()
  })

  afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

  async function flush() {
    await Promise.resolve()
    await nextTick()
    await Promise.resolve()
    await nextTick()
  }

  function mount(component, values) {
    const props = reactive(values),
      el = document.createElement('div')
    document.body.append(el)
    const app = createApp({ render: () => h(component, props) })
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    return { el, props }
  }

  async function reply(el, value) {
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

  describe('manual reply durable request', () => {
    it('keeps the frozen request for the explicit database-contention outcome', async () => {
      api.call
        .mockRejectedValueOnce({ exc_type: 'ReplyRequestPending', status: 409 })
        .mockResolvedValueOnce(intent())
      const { el } = mount(Composer, {
        conversation: conversation({ provider: 'Webchat' }),
        actor,
      })
      await reply(el, 'Same question')
      await submit(el)
      expect(el.textContent).toContain('Comprobar solicitud')
      const original = structuredClone(api.call.mock.calls[0][1])
      await submit(el)
      expect(api.call.mock.calls[1][1]).toEqual(original)
      expect(el.querySelector('textarea').value).toBe('')
    })
    it('queues Webchat through the native outbox with the visitor label and 2000 character bound', async () => {
      api.call.mockResolvedValue(intent({ provider: 'Webchat' }))
      const { el } = mount(Composer, {
        conversation: conversation({
          provider: 'Webchat',
          peer_id: 'a'.repeat(64),
          display_name: 'Visitante AAAAAAAA',
        }),
        actor,
      })
      expect(el.textContent).toContain('Visitante AAAAAAAA')
      expect(el.textContent).toContain('0/2000')
      await reply(el, 'x'.repeat(2001))
      expect(el.querySelector('button[type="submit"]').disabled).toBe(true)
      await submit(el)
      expect(api.call).not.toHaveBeenCalled()
      await reply(el, 'Respuesta de la tienda')
      await submit(el)
      expect(api.call).toHaveBeenCalledWith(
        'crm.api.outbox.queue_message',
        expect.objectContaining({
          payload: { type: 'text', text: 'Respuesta de la tienda' },
        }),
      )
    })

    it('freezes text, generation and UUID across a lost response and does not treat malformed response as success', async () => {
      api.call
        .mockRejectedValueOnce(new TypeError('Lost response'))
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(intent())
      const queued = vi.fn(),
        { el } = mount(Composer, {
          conversation: conversation(),
          actor,
          onQueued: queued,
        })
      await reply(el, 'Hello <script>inert</script>')
      await submit(el)
      const first = structuredClone(api.call.mock.calls[0][1])
      expect(el.querySelector('textarea').disabled).toBe(true)
      await submit(el)
      expect(queued).not.toHaveBeenCalled()
      await submit(el)
      expect(api.call.mock.calls.map(([, request]) => request)).toEqual([
        first,
        first,
        first,
      ])
      expect(queued).toHaveBeenCalledOnce()
      expect(el.querySelector('textarea').value).toBe('')
    })
    it('blocks new replies immediately when ownership or generation eligibility changes', async () => {
      const { el, props } = mount(Composer, {
        conversation: conversation(),
        actor,
      })
      await reply(el, 'Draft')
      props.conversation = conversation({
        human_owner: 'other',
        send_available: false,
        generation: 3,
      })
      await nextTick()
      expect(el.querySelector('form')).toBeNull()
      expect(api.call).not.toHaveBeenCalled()
    })
    it('can reconcile the original frozen queue request after another operator took over', async () => {
      api.call
        .mockRejectedValueOnce(new TypeError('Lost response'))
        .mockResolvedValueOnce(intent({ state: 'Unknown', can_cancel: false }))
      const { el, props } = mount(Composer, {
        conversation: conversation(),
        actor,
      })
      await reply(el, 'Frozen reply')
      await submit(el)
      const original = structuredClone(api.call.mock.calls[0][1])
      props.conversation = conversation({
        human_owner: 'other',
        send_available: false,
        generation: 3,
      })
      await nextTick()
      await submit(el)
      expect(api.call.mock.calls[1][1]).toEqual(original)
      expect(
        api.call.mock.calls.every(
          ([method]) => method === 'crm.api.outbox.queue_message',
        ),
      ).toBe(true)
      expect(el.querySelector('textarea')).toBeNull()
    })
    it('never offers a composer for another channel or a core-only unavailable capability', () => {
      const { el } = mount(Composer, {
        conversation: conversation({
          provider: 'Instagram',
          send_available: false,
        }),
        actor,
      })
      expect(el.querySelector('form')).toBeNull()
      expect(api.call).not.toHaveBeenCalled()
    })
    it('clears the old actor draft and suppresses late queue results after user switch', async () => {
      let resolve
      api.call.mockImplementation(
        () =>
          new Promise((done) => {
            resolve = done
          }),
      )
      const queued = vi.fn(),
        { el, props } = mount(Composer, {
          conversation: conversation(),
          actor,
          onQueued: queued,
        })
      await reply(el, 'Private operator draft')
      await submit(el)
      props.actor = 'other'
      await nextTick()
      resolve(intent())
      await flush()
      expect(queued).not.toHaveBeenCalled()
      expect(el.textContent).not.toContain('Private operator draft')
    })
  })

  describe('durable outbound state', () => {
    it('labels a committed Webchat reply as available without claiming visitor delivery or read', async () => {
      api.call.mockResolvedValue([
        intent({ state: 'Accepted', can_cancel: false }),
      ])
      const { el } = mount(Outbox, {
        conversation: conversation({ provider: 'Webchat' }),
        actor,
      })
      await flush()
      expect(el.textContent).toContain('Disponible en la conversación')
      expect(el.textContent).not.toContain('Aceptado por WhatsApp')
      expect(el.textContent).not.toContain('Entregado')
      expect(el.textContent).not.toContain('Leído')
    })

    it('never restores Unknown action buttons from a stale later response', async () => {
      api.call
        .mockResolvedValueOnce([
          intent({ state: 'Unknown', can_cancel: false }),
        ])
        .mockResolvedValueOnce([
          intent({ state: 'Failed', can_retry: true, can_cancel: true }),
        ])
      const { el } = mount(Outbox, { conversation: conversation(), actor })
      await flush()
      ;[...el.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Actualizar envíos')
        .click()
      await flush()
      expect(el.textContent).toContain('Resultado incierto')
      expect(el.textContent).not.toContain('Reintentar envío')
      expect(el.textContent).not.toContain('Cancelar envío')
    })
    it('renders authoritative states and HTML as text; Unknown never offers retry/cancel even with bad flags', async () => {
      api.call.mockResolvedValue([
        intent({
          state: 'Unknown',
          text: '<img src=x onerror="alert(1)">',
          can_retry: true,
          can_cancel: true,
          reason_code: 'provider_response_uncertain',
        }),
      ])
      const { el } = mount(Outbox, { conversation: conversation(), actor })
      await flush()
      expect(el.textContent).toContain('Resultado incierto')
      expect(el.textContent).toContain('<img src=x')
      expect(el.querySelector('img')).toBeNull()
      expect(el.textContent).not.toContain('Reintentar envío')
      expect(el.textContent).not.toContain('Cancelar envío')
      expect(api.call).toHaveBeenCalledOnce()
    })
    it('reconciles a lost retry response by reading the same row without repeating the retry action', async () => {
      api.call.mockImplementation(async (method) => {
        if (method.endsWith('list_intents'))
          return [intent({ state: 'Failed', can_retry: true })]
        if (method.endsWith('retry_intent'))
          throw new TypeError('Lost response')
        return intent({ state: 'Unknown', can_cancel: false })
      })
      const { el } = mount(Outbox, { conversation: conversation(), actor })
      await flush()
      ;[...el.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Reintentar envío')
        .click()
      await flush()
      ;[...el.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Comprobar estado del cambio')
        .click()
      await flush()
      expect(
        api.call.mock.calls.filter(([m]) => m.endsWith('retry_intent')),
      ).toHaveLength(1)
      expect(
        api.call.mock.calls.filter(([m]) => m.endsWith('get_intent'))[0][1],
      ).toEqual({ name: 'intent1' })
      expect(el.textContent).toContain('Resultado incierto')
      expect(el.textContent).not.toContain('Reintentar envío')
    })
    it('removes action buttons when ownership is invalidated and reflects refreshed delivery state', async () => {
      api.call
        .mockResolvedValueOnce([intent({ state: 'Failed', can_retry: true })])
        .mockResolvedValueOnce([intent({ state: 'Read', can_cancel: false })])
      const { el, props } = mount(Outbox, {
        conversation: conversation(),
        actor,
      })
      await flush()
      expect(el.textContent).toContain('Reintentar envío')
      props.conversation = conversation({
        human_owner: 'other',
        generation: 3,
        send_available: false,
      })
      await nextTick()
      expect(el.textContent).not.toContain('Reintentar envío')
      expect(el.textContent).not.toContain('Cancelar envío')
      ;[...el.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Actualizar envíos')
        .click()
      await flush()
      expect(el.textContent).toContain('Leído')
    })
  })
})
