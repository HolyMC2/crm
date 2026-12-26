import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  _resetAssistant,
  assistant,
  loadHistory,
  onCanvasWritten,
  onMessage,
  onReset,
  onTyping,
  retireConversation,
} from '@/components/assistant/useAssistant'
import {
  _resetAgenda,
  AGENDA_SETTLE_MS,
  agenda,
  dueCount,
  fromPicker,
  groupEncargos,
  loadAgenda,
  quickPicks,
  recordTarget,
  stepRows,
  waitingReason,
  whenWords,
} from '@/components/assistant/assistantAgenda'
import {
  _resetCanvas,
  canvas,
  canvasByAnswer,
  onCanvasEvent,
  previewUrl,
  restoreVersion,
} from '@/components/assistant/assistantCanvas'
import {
  _resetModels,
  loadModels,
  models,
} from '@/components/assistant/assistantModels'
import {
  _resetSessions,
  ACTIONS_API,
  applyProposal,
  archiveConversation,
  continueConversation,
  CURRENT,
  groupConversations,
  newConversation,
  openConversation,
  rejectProposal,
  runCommand,
  searchConversations,
  sessions,
  SETTLE_DAYS,
  SETTLE_MS,
  settledLine,
  showView,
  undoSettle,
} from '@/components/assistant/assistantSessions'
import AssistantModelPicker from '@/components/assistant/AssistantModelPicker.vue'
import AssistantSheet from '@/components/assistant/AssistantSheet.vue'
import AssistantAgenda from '@/components/assistant/AssistantAgenda.vue'
import AssistantComposer from '@/components/assistant/AssistantComposer.vue'
import {
  _resetComplete,
  complete,
  DEBOUNCE_MS,
  moveActive,
  pickItem,
  resolveCommand,
  tokenAt,
  updateComplete,
} from '@/components/assistant/assistantAutocomplete'
import {
  _resetBtw,
  askBtw,
  btw,
  closeBtw,
  onBtwEvent,
  openBtw,
  tapBtw,
} from '@/components/assistant/assistantBtw'
import AssistantCanvas from '@/components/assistant/AssistantCanvas.vue'
import AssistantCanvasFile from '@/components/assistant/AssistantCanvasFile.vue'
import AssistantHeader from '@/components/assistant/AssistantHeader.vue'
import AssistantOpenWork from '@/components/assistant/AssistantOpenWork.vue'
import AssistantConversations from '@/components/assistant/AssistantConversations.vue'
import AssistantSidebar from '@/components/assistant/AssistantSidebar.vue'

const mocks = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['Badge', 'call', 'getConfig', 'setConfig', 'toast'])),
  call: mocks.call,
}))

// The assistant's desktop workspace and the composer's model picker, which
// the dock and the phone sheet share. Thread management: a row's «⋯»
// resolves, snoozes, marks unread, regenerates the title and copies.
describe('assistantWorkspace', () => {
  const API = 'doco.docoutils.assistant.shell_api'

  const haiku = {
    model: 'claude-haiku-5-5',
    label: 'Claude Haiku 5.5',
    efforts: ['low', 'medium', 'high'],
  }

  const sonnet = {
    model: 'claude-sonnet-5-5',
    label: 'Claude Sonnet 5.5',
    efforts: ['medium', 'high'],
  }

  function options(current = haiku, effort = 'medium', extra = {}) {
    return {
      can_choose: true,
      reason: null,
      message: null,
      chosen: current !== haiku,
      current: { model: current.model, effort, label: current.label },
      default: { model: haiku.model, effort: 'medium' },
      models: [haiku, sonnet],
      efforts: ['off', 'low', 'medium', 'high', 'xhigh', 'max'],
      ...extra,
    }
  }

  let answers

  function answer(method, args) {
    if (method in answers) return answers[method](args)
    if (method === `${API}.status`)
      return Promise.resolve({
        enabled: true,
        role: 'owner',
        chat_id: 'desk:o@t.mx',
      })
    if (method === `${API}.history`) return Promise.resolve([])
    if (method === `${API}.open_work`)
      return Promise.resolve({ captures: [], proposals: [], count: 0 })
    if (method === `${API}.encargos`) return Promise.resolve({ items: [] })
    if (method === `${API}.models`) return Promise.resolve(options())
    if (method === `${API}.conversations`)
      return Promise.resolve({
        available: true,
        current: { title: 'Ventas de hoy', messages: 2 },
        conversations: [
          {
            id: 'C1',
            title: 'Factura XMovil',
            ended_at: '2026-11-04 10:00:00',
            messages: 6,
          },
        ],
        archived: 0,
      })
    return Promise.resolve({ ok: true })
  }

  function calls(method) {
    return mocks.call.mock.calls.filter(([m]) => m === `${API}.${method}`)
  }

  beforeEach(() => {
    _resetAssistant()
    _resetSessions()
    _resetAgenda()
    _resetCanvas()
    _resetModels()
    localStorage.clear()
    answers = {}
    mocks.call.mockReset()
    mocks.call.mockImplementation(answer)
  })

  async function flush() {
    for (let i = 0; i < 6; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  async function mount(component, props = {}) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:p(.*)*', component: { render: () => null } }],
    })
    router.push('/hoy')
    await router.isReady()
    const app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(el)
    await flush()
    return { el, app }
  }

  function desktop() {
    const matchMedia = window.matchMedia
    window.matchMedia = (media) => ({
      media,
      matches: media === '(min-width: 1280px)',
      addEventListener() {},
      removeEventListener() {},
    })
    return () => (window.matchMedia = matchMedia)
  }

  const q = (sel) => document.querySelector(sel)

  describe('the model picker', () => {
    it('names the brain of this conversation and switches it', async () => {
      answers[`${API}.model_set`] = ({ model, effort }) =>
        Promise.resolve(
          options(model === sonnet.model ? sonnet : haiku, effort),
        )
      const { el, app } = await mount(AssistantModelPicker)
      const chip = el.querySelector('[data-testid="assistant-model"]')
      expect(chip.textContent).toContain('Haiku 5.5 · Medium')

      chip.click()
      await flush()
      const rows = [...el.querySelectorAll('[data-model]')]
      expect(rows.map((r) => r.textContent.trim())).toEqual([
        expect.stringContaining('Claude Haiku 5.5'),
        expect.stringContaining('Claude Sonnet 5.5'),
      ])
      el.querySelector('[data-model="claude-sonnet-5-5"]').click()
      await flush()
      // the effort carries over when the new model has it
      expect(calls('model_set').at(-1)[1]).toEqual({
        model: 'claude-sonnet-5-5',
        effort: 'medium',
      })
      expect(chip.textContent).toContain('Sonnet 5.5 · Medium')
      expect(
        el.querySelector('[data-testid="assistant-model-reset"]').textContent,
      ).toContain('Haiku 5.5 · Medium')
      app.unmount()
    })

    it('falls back to the model’s first effort when it lacks the current one', async () => {
      await loadModels()
      models.current.effort = 'low'
      answers[`${API}.model_set`] = (args) =>
        Promise.resolve(options(sonnet, args.effort))
      const { el, app } = await mount(AssistantModelPicker)
      el.querySelector('[data-testid="assistant-model"]').click()
      await flush()
      el.querySelector('[data-model="claude-sonnet-5-5"]').click()
      await flush()
      expect(calls('model_set').at(-1)[1].effort).toBe('medium')
      app.unmount()
    })

    it('shows staff who may not choose the model and the reason, no list', async () => {
      answers[`${API}.models`] = () =>
        Promise.resolve(
          options(haiku, 'medium', {
            can_choose: false,
            models: [],
            message: 'El dueño no habilitó elegir modelo para el equipo.',
          }),
        )
      const { el, app } = await mount(AssistantModelPicker)
      el.querySelector('[data-testid="assistant-model"]').click()
      await flush()
      expect(
        el.querySelector('[data-testid="assistant-model-refusal"]').textContent,
      ).toContain('El dueño no habilitó')
      expect(el.querySelector('[data-model]')).toBeNull()
      app.unmount()
    })

    it('hides itself on a server without the endpoint', async () => {
      answers[`${API}.models`] = () => Promise.reject(new Error('not found'))
      const { el, app } = await mount(AssistantModelPicker)
      expect(el.querySelector('[data-testid="assistant-model"]')).toBeNull()
      app.unmount()
    })

    it('Esc folds the menu without closing the assistant', async () => {
      const { el, app } = await mount(AssistantModelPicker)
      el.querySelector('[data-testid="assistant-model"]').click()
      await flush()
      const event = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      })
      el.querySelector('[data-model]').dispatchEvent(event)
      await flush()
      expect(event.defaultPrevented).toBe(true)
      expect(
        el.querySelector('[data-testid="assistant-model-menu"]'),
      ).toBeNull()
      app.unmount()
    })
  })

  describe('the desktop workspace', () => {
    async function openWorkspace() {
      const restore = desktop()
      const mounted = await mount(AssistantSheet)
      assistant.open = true
      assistant.full = true
      // the workspace is its own chunk; its list arrives after it mounts
      await vi.waitFor(() =>
        expect(q('[data-conversation="C1"]')).not.toBeNull(),
      )
      await flush()
      return { ...mounted, restore }
    }

    it('puts conversations left, the chat in the middle; the panels wait to be asked for', async () => {
      const { app, restore } = await openWorkspace()
      expect(q('[data-testid="assistant-workspace"]')).not.toBeNull()
      expect(q('[data-testid="assistant-dock"]')).toBeNull()
      expect(q('[data-testid="assistant-sidebar"]')).not.toBeNull()
      expect(q('[data-testid="assistant-input"]')).not.toBeNull()
      expect(q('[data-testid="assistant-model"]')).not.toBeNull()
      expect(q('[data-conversation="C1"]').textContent).toContain(
        'Factura XMovil',
      )
      // a chat app's full screen: no column of panels until one is asked for
      expect(q('[data-testid="assistant-side-panels"]')).toBeNull()
      // «Abierto» heads the left column and opens its panel, unfolded
      expect(q('[data-testid="assistant-sidebar-open"]')).not.toBeNull()
      q('[data-testid="assistant-sidebar-open"]').click()
      await flush()
      expect(
        [...document.querySelectorAll('[data-panel]')].map(
          (p) => p.dataset.panel,
        ),
      ).toEqual(['screen', 'open', 'agenda', 'canvas', 'conversation'])
      expect(
        q('[data-panel="open"] button').getAttribute('aria-expanded'),
      ).toBe('true')
      expect(sessions.view).toBe('chat')
      app.unmount()
      restore()
    })

    it('steps down to the dock when a screen opens from outside it (⌘K, the rail)', async () => {
      const { app, restore } = await openWorkspace()
      await app.config.globalProperties.$router.push('/contactos')
      await flush()
      expect(assistant.full).toBe(false)
      expect(assistant.open).toBe(true)
      await vi.waitFor(() =>
        expect(q('[data-testid="assistant-dock"]')).not.toBeNull(),
      )
      expect(q('[data-testid="assistant-workspace"]')).toBeNull()
      // a filter on the same screen leaves the full screen alone
      assistant.full = true
      await app.config.globalProperties.$router.push('/contactos?q=ana')
      await flush()
      expect(assistant.full).toBe(true)
      app.unmount()
      restore()
    })

    it('opens an earlier conversation in the middle and comes back to the chat', async () => {
      answers[`${API}.conversation`] = () =>
        Promise.resolve({
          conversation: { id: 'C1', title: 'Factura XMovil' },
          messages: [
            { role: 'user', text: '¿Cuánto le debo a XMovil?', mid: 'm1' },
          ],
        })
      const { app, restore } = await openWorkspace()
      q('[data-conversation="C1"] button').click()
      await flush()
      expect(calls('conversation').at(-1)[1]).toEqual({ conversation_id: 'C1' })
      expect(q('[data-testid="assistant-transcript"]').textContent).toContain(
        '¿Cuánto le debo a XMovil?',
      )
      expect(q('[data-testid="assistant-back"]').textContent).toContain(
        'Factura XMovil',
      )
      q('[data-testid="assistant-back"]').click()
      await flush()
      expect(sessions.view).toBe('chat')
      expect(q('[data-testid="assistant-input"]')).not.toBeNull()
      app.unmount()
      restore()
    })

    it('a new conversation settles, reloads the list and goes back to the default model', async () => {
      answers[`${API}.liquidar`] = () =>
        Promise.resolve({ ok: true, closed: 'C2', archived: [], cutoff: 'x' })
      const { app, restore } = await openWorkspace()
      const before = calls('conversations').length
      const modelsBefore = calls('models').length
      q('[data-testid="assistant-sidebar-new"]').click()
      await flush()
      await flush()
      expect(calls('liquidar')).toHaveLength(1)
      expect(calls('conversations').length).toBeGreaterThan(before)
      expect(calls('models').length).toBeGreaterThan(modelsBefore)
      app.unmount()
      restore()
    })

    it('folds each side and remembers it; minimize goes back to the dock', async () => {
      const { app, restore } = await openWorkspace()
      q('[data-testid="assistant-toggle-sidebar"]').click()
      q('[data-testid="assistant-toggle-panels"]').click()
      await flush()
      expect(q('[data-testid="assistant-sidebar"]')).toBeNull()
      expect(q('[data-testid="assistant-side-panels"]')).not.toBeNull()
      expect(
        JSON.parse(localStorage.getItem('muelle-assistant-layout')),
      ).toEqual({
        sidebar: false,
        panels: true,
      })
      // with the column folded, the header keeps a new conversation at hand
      expect(q('[data-testid="assistant-new"]')).not.toBeNull()
      q('[data-testid="assistant-toggle-panels"]').click()
      await flush()
      expect(q('[data-testid="assistant-side-panels"]')).toBeNull()
      // «/abierto» shows the panels instead of leaving the chat
      showView('open')
      await flush()
      expect(sessions.view).toBe('chat')
      expect(q('[data-testid="assistant-side-panels"]')).not.toBeNull()
      q('[data-testid="assistant-toggle-sidebar"]').click()
      await flush()
      expect(q('[data-testid="assistant-sidebar"]')).not.toBeNull()

      q('[data-testid="assistant-minimize"]').click()
      await flush()
      expect(assistant.full).toBe(false)
      expect(q('[data-testid="assistant-workspace"]')).toBeNull()
      expect(q('[data-testid="assistant-dock"]')).not.toBeNull()
      app.unmount()
      restore()
    })

    it('an answer refreshes «Abierto» and the agenda beside it', async () => {
      const { app, restore } = await openWorkspace()
      const before = calls('open_work').length
      assistant.thinking = true
      await flush()
      assistant.thinking = false
      await flush()
      expect(calls('open_work').length).toBe(before + 1)
      app.unmount()
      restore()
    })

    it('Esc puts the workspace away', async () => {
      const { app, restore } = await openWorkspace()
      q('[data-testid="assistant-input"]').dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      )
      await flush()
      expect(assistant.open).toBe(false)
      app.unmount()
      restore()
    })

    it('the Lienzo keeps the composer; a question asked there answers in the chat', async () => {
      const { app, restore } = await openWorkspace()
      showView('canvas')
      // the Lienzo view is its own chunk
      await vi.waitFor(() =>
        expect(q('[data-testid="assistant-canvas-view"]')).not.toBeNull(),
      )
      const input = q('[data-testid="assistant-input"]')
      expect(input).not.toBeNull()
      assistant.draft = '¿Qué dice la tabla de ventas?'
      await flush()
      q('[data-testid="assistant-send"]').click()
      await flush()
      expect(calls('say').at(-1)[1].text).toBe('¿Qué dice la tabla de ventas?')
      expect(sessions.view).toBe('chat')
      app.unmount()
      restore()
    })
  })

  describe('managing conversations (T3 thread menu)', () => {
    let rows
    beforeEach(() => {
      rows = [
        {
          id: 'C1',
          title: 'Factura XMovil',
          ended_at: '2026-11-04 10:00:00',
          messages: 6,
        },
      ]
      answers[`${API}.conversations`] = () =>
        Promise.resolve({
          available: true,
          current: { title: 'Ventas de hoy', messages: 2 },
          conversations: rows.filter((r) => !r.snoozed_until),
          snoozed: rows.filter((r) => r.snoozed_until),
          archived: 0,
        })
    })

    async function openWorkspace() {
      const restore = desktop()
      const mounted = await mount(AssistantSheet)
      assistant.open = true
      assistant.full = true
      await vi.waitFor(() =>
        expect(q('[data-conversation="C1"]')).not.toBeNull(),
      )
      await flush()
      return { ...mounted, restore }
    }
    const more = (id) =>
      q(`[data-conversation="${id}"] [data-testid="assistant-sidebar-more"]`)
    const action = (key) =>
      q(`[data-conversation-actions] [data-action="${key}"]`)

    it('groups pinned, to review, by day and resolved last', () => {
      const now = new Date(2026, 10, 5, 12)
      const groups = groupConversations(
        [
          { id: 'a', ended_at: '2026-11-05 09:00:00', settled: true },
          { id: 'b', ended_at: '2026-10-01 09:00:00', unread: true },
          { id: 'c', ended_at: '2026-11-05 08:00:00' },
          {
            id: 'd',
            ended_at: '2026-10-01 09:00:00',
            pinned: true,
            unread: true,
          },
        ],
        now,
      )
      expect(groups.map((g) => [g.key, g.rows.map((r) => r.id)])).toEqual([
        ['pinned', ['d']],
        ['unread', ['b']],
        ['today', ['c']],
        ['settled', ['a']],
      ])
    })

    it('«⋯» unfolds the actions in place; resolving shows on the row at the tap and the list is read once after', async () => {
      let answerSettle
      answers[`${API}.conversation_settle`] = ({ settled }) => {
        rows[0].settled = !!settled
        return new Promise((resolve) => (answerSettle = () => resolve(rows[0])))
      }
      const { app, restore } = await openWorkspace()
      more('C1').click()
      await flush()
      expect(
        [
          ...document.querySelectorAll(
            '[data-conversation-actions] [data-action]',
          ),
        ].map((b) => b.dataset.action),
      ).toEqual([
        'pin',
        'settle',
        'snooze',
        'rename',
        'retitle',
        'unread',
        'copy',
        'continue',
        'archive',
      ])
      // the keyboard is in the menu
      expect(document.activeElement).toBe(action('pin'))
      const before = calls('conversations').length
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      action('settle').click()
      await flush()
      expect(calls('conversation_settle')[0][1]).toEqual({
        conversation_id: 'C1',
        settled: 1,
      })
      // the row is resolved before the server answers
      expect(q('[data-conversation-actions]')).toBeNull()
      expect(q('[data-conversation="C1"] [data-mark="settled"]')).not.toBeNull()
      expect(q('[data-testid="assistant-sidebar"]').textContent).toContain(
        'Resolved',
      )
      answerSettle()
      await flush()
      expect(calls('conversations').length).toBe(before)
      // one quiet read after the run of taps, none per tap
      await vi.advanceTimersByTimeAsync(SETTLE_MS)
      await flush()
      expect(calls('conversations').length).toBe(before + 1)
      expect(q('[data-conversation="C1"] [data-mark="settled"]')).not.toBeNull()
      vi.useRealTimers()
      app.unmount()
      restore()
    })

    it('a refused pin puts the row back where it was and says why', async () => {
      let refuse
      answers[`${API}.conversation_pin`] = () =>
        new Promise((resolve, reject) => (refuse = reject))
      const { app, restore } = await openWorkspace()
      more('C1').click()
      await flush()
      action('pin').click()
      await flush()
      // pinned at the tap
      expect(q('[data-testid="assistant-sidebar"]').textContent).toContain(
        'Pinned',
      )
      refuse(
        Object.assign(
          new Error(
            'Ya tienes 10 conversaciones fijadas. Quita una de «Fijadas» para fijar esta.',
          ),
          { status: 417 },
        ),
      )
      await flush()
      expect(q('[data-testid="assistant-sidebar"]').textContent).not.toContain(
        'Pinned',
      )
      expect(q('[data-conversation="C1"]')).not.toBeNull()
      expect(sessions.error).toContain('Ya tienes 10 conversaciones fijadas')
      // under the row it is about, not at the list's foot
      expect(
        q('[data-conversation="C1"] [role="alert"]').textContent,
      ).toContain('Ya tienes 10 conversaciones fijadas')
      expect(
        q('[data-testid="assistant-sidebar"]').querySelectorAll(
          '[role="alert"]',
        ),
      ).toHaveLength(1)
      // a bot turn ending reads the column quietly: the reason stays under its row
      const reads = calls('conversations').length
      assistant.thinking = true
      await flush()
      assistant.thinking = false
      await flush()
      expect(calls('conversations').length).toBe(reads + 1)
      expect(
        q('[data-conversation="C1"] [role="alert"]').textContent,
      ).toContain('Ya tienes 10 conversaciones fijadas')
      app.unmount()
      restore()
    })

    it('snooze picks a preset; the row waits under «Snoozed» and comes back', async () => {
      answers[`${API}.conversation_snooze`] = ({ preset }) => {
        rows[0].snoozed_until = preset ? '2026-11-09 09:00:00' : null
        return Promise.resolve(rows[0])
      }
      const { app, restore } = await openWorkspace()
      more('C1').click()
      await flush()
      action('snooze').click()
      await flush()
      const presets = [...document.querySelectorAll('[data-snooze]')]
      expect(presets.map((b) => b.dataset.snooze)).toEqual([
        '1h',
        '3h',
        'tomorrow',
        'monday',
      ])
      expect(document.activeElement).toBe(presets[0])
      presets[3].click()
      await flush()
      expect(calls('conversation_snooze')[0][1]).toEqual({
        conversation_id: 'C1',
        preset: 'monday',
      })
      const waiting = q('[data-testid="assistant-sidebar-snoozed"]')
      expect(waiting.textContent).toContain('Factura XMovil')
      waiting.querySelector('[aria-label^="Back to the list now"]').click()
      await flush()
      expect(calls('conversation_snooze')[1][1]).toEqual({
        conversation_id: 'C1',
      })
      expect(q('[data-testid="assistant-sidebar-snoozed"]')).toBeNull()
      app.unmount()
      restore()
    })

    it('an unread row shows its dot until it is opened', async () => {
      rows[0].unread = true
      answers[`${API}.conversation`] = () => {
        rows[0].unread = false
        return Promise.resolve({ conversation: rows[0], messages: [] })
      }
      const { app, restore } = await openWorkspace()
      expect(q('[data-conversation="C1"] [data-mark="unread"]')).not.toBeNull()
      expect(q('[data-testid="assistant-sidebar"]').textContent).toContain(
        'To review',
      )
      q(
        '[data-conversation="C1"] button[aria-current], [data-conversation="C1"] button',
      ).click()
      await flush()
      expect(q('[data-conversation="C1"] [data-mark="unread"]')).toBeNull()
      more('C1').click()
      await flush()
      expect(action('unread').textContent).toContain('Mark as unread')
      app.unmount()
      restore()
    })

    it('regenerates the title and copies the conversation', async () => {
      answers[`${API}.conversation_retitle`] = () => {
        rows[0].title = 'Factura de XMovil por pagar'
        return Promise.resolve(rows[0])
      }
      answers[`${API}.conversation_export`] = () =>
        Promise.resolve({
          text: 'Conversación con el Asistente Muelle: «Factura XMovil»',
        })
      const writeText = vi.fn(() => Promise.resolve())
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText },
        configurable: true,
      })
      const { app, restore } = await openWorkspace()
      more('C1').click()
      await flush()
      action('retitle').click()
      await flush()
      expect(q('[data-conversation="C1"]').textContent).toContain(
        'Factura de XMovil por pagar',
      )
      more('C1').click()
      await flush()
      action('copy').click()
      await flush()
      expect(writeText).toHaveBeenCalledWith(
        'Conversación con el Asistente Muelle: «Factura XMovil»',
      )
      expect(
        q('[data-testid="assistant-sidebar"] [role="status"]').textContent,
      ).toContain('Conversation copied.')
      app.unmount()
      restore()
    })

    it('rename from the menu opens the name field; Esc in the menu keeps the workspace', async () => {
      const { app, restore } = await openWorkspace()
      more('C1').click()
      await flush()
      document.activeElement.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      )
      await flush()
      expect(q('[data-conversation-actions]')).toBeNull()
      expect(assistant.open).toBe(true)
      expect(document.activeElement).toBe(more('C1'))
      more('C1').click()
      await flush()
      action('rename').click()
      await flush()
      expect(q('[data-conversation="C1"] form input').value).toBe(
        'Factura XMovil',
      )
      app.unmount()
      restore()
    })
  })
})

describe('assistantAgenda', () => {
  const API = 'doco.docoutils.assistant.shell_api'

  const NOW = new Date(2026, 9, 29, 18, 30)

  const pilas = {
    encargo: 'ENC-0001',
    titulo: '¿Ya llegaron las pilas?',
    estado: 'Programado',
    cuando: '2026-10-30 09:00',
    cuando_es: 'mañana 9:00',
    registro: { doctype: 'CRM Deal', name: 'CRM-DEAL-0042' },
  }

  const cobros = {
    encargo: 'ENC-0002',
    titulo: 'Revisar los cobros',
    estado: 'Programado',
    cuando: '2026-10-29 17:00',
    cuando_es: 'hoy 17:00',
  }

  const posts = {
    encargo: 'ENC-0003',
    titulo: 'Posts de la semana',
    estado: 'Esperando',
    cuando: '2026-10-29 10:00',
    repetir: 'Semanal',
  }

  const corte = {
    encargo: 'ENC-0004',
    titulo: 'Corte de caja',
    estado: 'En curso',
    cuando: '2026-10-29 21:00',
  }

  // an encargo with steps, waiting on the person's answer
  const reabasto = {
    encargo: 'ENC-0005',
    titulo: 'Reabasto del proveedor',
    estado: 'Esperando',
    espera: 'Respuesta',
    pregunta: '¿Te confirmo el saldo de 34 mil?',
    cuando: '2026-10-29 08:00',
    pasos: [
      { texto: 'Confirmar el saldo', estado: 'doing', resultado: null },
      { texto: 'Armar la compra', estado: 'pending', resultado: null },
    ],
    progreso: '0/2',
  }

  let items

  function answer(method) {
    if (method === `${API}.encargos`) return Promise.resolve({ items })
    return Promise.resolve({ encargo: 'ENC-0001' })
  }

  function calls(method) {
    return mocks.call.mock.calls.filter(([m]) => m === method)
  }

  async function flush() {
    for (let i = 0; i < 4; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  beforeEach(() => {
    _resetAgenda()
    items = [pilas, cobros, posts, corte]
    mocks.call.mockReset()
    mocks.call.mockImplementation(answer)
  })

  describe('the grouping', () => {
    it('puts overdue and today in hoy, later in próximos, waiting apart, each by time', () => {
      const groups = groupEncargos(items, NOW)
      expect(groups.map((g) => [g.key, g.rows.map((r) => r.encargo)])).toEqual([
        ['hoy', ['ENC-0002', 'ENC-0004']],
        ['proximos', ['ENC-0001']],
        ['esperando', ['ENC-0003']],
      ])
      expect(dueCount(items, NOW)).toBe(2)
      expect(groupEncargos([], NOW)).toEqual([])
    })

    it('offers +1 h, mañana 9:00 and the next Monday 9:00', () => {
      expect(quickPicks(NOW).map((p) => p.at)).toEqual([
        '2026-10-29 19:30',
        '2026-10-30 09:00',
        '2026-11-02 09:00',
      ])
      // on a Monday, «lunes» is the next one
      expect(quickPicks(new Date(2026, 10, 2, 8, 0))[2].at).toBe(
        '2026-11-09 09:00',
      )
      expect(fromPicker('2026-11-03T16:45')).toBe('2026-11-03 16:45')
    })

    it("words a time as doco's agenda does (es_mx.when_es), so a moved row reads the same before and after its answer", () => {
      expect(whenWords('2026-10-29 19:30', NOW)).toBe('hoy 29 oct, 19:30')
      expect(whenWords('2026-10-30 09:00', NOW)).toBe('mañana 30 oct, 09:00')
      expect(whenWords('2026-11-02 09:00', NOW)).toBe('lun 2 nov, 09:00')
      expect(whenWords('', NOW)).toBe('')
    })

    it('keeps waiting and put-off encargos apart, says what each waits for, and marks the current step', () => {
      const parked = { ...reabasto, encargo: 'ENC-0006', estado: 'Pospuesto' }
      const groups = groupEncargos([cobros, reabasto, parked], NOW)
      expect(groups.map((g) => [g.key, g.rows.map((r) => r.encargo)])).toEqual([
        ['hoy', ['ENC-0002']],
        ['esperando', ['ENC-0005', 'ENC-0006']],
      ])
      expect(dueCount([cobros, reabasto, parked], NOW)).toBe(1)
      expect(waitingReason(reabasto)).toBe(
        'Waiting for your answer: «¿Te confirmo el saldo de 34 mil?»',
      )
      expect(waitingReason({ estado: 'Esperando', espera: 'Tarjeta' })).toBe(
        'Waiting for you to decide a card',
      )
      expect(waitingReason(parked)).toBe('Put off: no answer in a week')
      // a stopped one (no wait, an error) and a scheduled one wait on nothing
      expect(waitingReason({ estado: 'Esperando', ultimo_error: 'x' })).toBe('')
      expect(waitingReason(cobros)).toBe('')
      expect(
        stepRows(reabasto).map((s) => [s.text, s.icon, s.current]),
      ).toEqual([
        ['Confirmar el saldo', 'lucide-circle-dot', true],
        ['Armar la compra', 'lucide-circle', false],
      ])
      expect(stepRows(cobros)).toEqual([])
    })

    it('opens the record an encargo is about in the shell when it has a screen', () => {
      expect(recordTarget(pilas)).toEqual({
        to: '/deal/CRM-DEAL-0042',
        label: 'CRM-DEAL-0042',
      })
      expect(
        recordTarget({ registro: { doctype: 'Repair Order', name: 'RO-7' } }),
      ).toEqual({ href: '/app/repair-order/RO-7', label: 'RO-7' })
      expect(recordTarget(cobros)).toBe(null)
    })
  })

  describe('the panel', () => {
    async function mount() {
      const el = document.createElement('div')
      document.body.appendChild(el)
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/:p(.*)*', component: { render: () => null } }],
      })
      router.push('/')
      await router.isReady()
      const app = createApp({ render: () => h(AssistantAgenda) })
      app.config.globalProperties.__ = globalThis.__
      app.use(router)
      app.mount(el)
      await loadAgenda()
      await flush()
      return el
    }

    it('snoozes with a quick pick, marks done, and cancels on the second tap, each at the tap', async () => {
      const el = await mount()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const held = []
      mocks.call.mockImplementation((method, args) =>
        method === `${API}.encargo_accion`
          ? new Promise((resolve) =>
              held.push(() =>
                resolve({
                  ...items.find((r) => r.encargo === args.encargo),
                  cuando_es: 'el viernes a las 9:00',
                }),
              ),
            )
          : answer(method),
      )
      const row = () => el.querySelector('[data-encargo="ENC-0001"]')
      expect(row().textContent).toContain('¿Ya llegaron las pilas?')
      expect(row().textContent).toContain('mañana 9:00')
      row().querySelector('[data-testid="encargo-snooze"]').click()
      await flush()
      row().querySelector('[data-pick="manana"]').click()
      await flush()
      const [[, snoozed]] = calls(`${API}.encargo_accion`)
      expect(snoozed).toMatchObject({ encargo: 'ENC-0001', accion: 'posponer' })
      expect(snoozed.hasta).toMatch(/^\d{4}-\d{2}-\d{2} 09:00$/)
      // the picks close and the row shows its new time before the answer
      expect(el.querySelector('[data-testid="encargo-picks"]')).toBeNull()
      expect(agenda.items.find((r) => r.encargo === 'ENC-0001').cuando).toBe(
        snoozed.hasta,
      )
      // in doco's words for it, not another wording the answer replaces
      expect(row().textContent).toContain(whenWords(snoozed.hasta))
      expect(whenWords(snoozed.hasta)).toMatch(/^mañana \d+ \w+, 09:00$/)

      el.querySelector(
        '[data-encargo="ENC-0002"] [data-testid="encargo-done"]',
      ).click()
      await flush()
      // done leaves the agenda at the tap
      expect(el.querySelector('[data-encargo="ENC-0002"]')).toBeNull()

      el.querySelector(
        '[data-encargo="ENC-0004"] [data-testid="encargo-cancel"]',
      ).click()
      await flush()
      el.querySelector(
        '[data-encargo="ENC-0004"] [data-testid="encargo-cancel-confirm"]',
      ).click()
      await flush()
      expect(el.querySelector('[data-encargo="ENC-0004"]')).toBeNull()
      // the writes go one after another; doco's words for the new time follow
      held.shift()()
      await flush()
      expect(row().textContent).toContain('el viernes a las 9:00')
      expect(calls(`${API}.encargo_accion`)[1][1]).toEqual({
        encargo: 'ENC-0002',
        accion: 'cerrar',
      })
      held.shift()()
      await flush()
      expect(calls(`${API}.encargo_accion`)[2][1]).toEqual({
        encargo: 'ENC-0004',
        accion: 'cancelar',
      })
      held.shift()()
      await flush()
      // the agenda was read on open and is read once after the run
      expect(calls(`${API}.encargos`)).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(AGENDA_SETTLE_MS)
      expect(calls(`${API}.encargos`)).toHaveLength(2)
      vi.useRealTimers()
    })

    it("a repeating encargo waits for doco's next time; a refusal puts a row back with the reason", async () => {
      const el = await mount()
      let refuse
      mocks.call.mockImplementation((method, args) => {
        if (method !== `${API}.encargo_accion`) return answer(method)
        if (args.encargo === 'ENC-0003')
          return Promise.resolve({ ...posts, cuando: '2026-11-05 10:00' })
        return new Promise((resolve, reject) => (refuse = reject))
      })
      const repeating = '[data-encargo="ENC-0003"] [data-testid="encargo-done"]'
      el.querySelector(repeating).click()
      await flush()
      expect(calls(`${API}.encargo_accion`)[0][1]).toEqual({
        encargo: 'ENC-0003',
        accion: 'cerrar',
      })
      // doco answers with its next time: the row stays, moved
      expect(agenda.items.find((r) => r.encargo === 'ENC-0003').cuando).toBe(
        '2026-11-05 10:00',
      )
      expect(agenda.busy).toEqual({})

      el.querySelector(
        '[data-encargo="ENC-0002"] [data-testid="encargo-done"]',
      ).click()
      await flush()
      expect(el.querySelector('[data-encargo="ENC-0002"]')).toBeNull()
      refuse(
        Object.assign(
          new Error('El encargo «Revisar los cobros» está cancelado.'),
          {
            status: 417,
          },
        ),
      )
      await flush()
      expect(el.querySelector('[data-encargo="ENC-0002"]')).not.toBeNull()
      expect(agenda.error).toContain('está cancelado')
      // the reason is said under the row it is about, once
      expect(
        el.querySelector('[data-encargo="ENC-0002"] [role="alert"]')
          .textContent,
      ).toContain('está cancelado')
      expect(el.querySelectorAll('[role="alert"]')).toHaveLength(1)
      // the next tap clears it
      el.querySelector(
        '[data-encargo="ENC-0001"] [data-testid="encargo-snooze"]',
      ).click()
      await flush()
      el.querySelector('[data-encargo="ENC-0001"] [data-pick="hora"]').click()
      await flush()
      expect(el.querySelector('[role="alert"]')).toBeNull()
    })

    it('shows the checklist and why it waits, and «Seguir» works it now', async () => {
      items = [reabasto, cobros]
      const el = await mount()
      const row = el.querySelector('[data-encargo="ENC-0005"]')
      expect(
        [...row.querySelectorAll('[data-step]')].map((li) => [
          li.dataset.step,
          li.textContent.trim(),
        ]),
      ).toEqual([
        ['doing', 'Confirmar el saldo'],
        ['pending', 'Armar la compra'],
      ])
      expect(
        row.querySelector('[data-testid="encargo-waiting"]').textContent,
      ).toContain('¿Te confirmo el saldo de 34 mil?')
      // a scheduled row has nothing to continue
      expect(
        el.querySelector(
          '[data-encargo="ENC-0002"] [data-testid="encargo-continue"]',
        ),
      ).toBeNull()
      mocks.call.mockImplementation((method) =>
        method === `${API}.encargo_accion`
          ? new Promise(() => {})
          : answer(method),
      )
      row.querySelector('[data-testid="encargo-continue"]').click()
      await flush()
      expect(calls(`${API}.encargo_accion`)[0][1]).toEqual({
        encargo: 'ENC-0005',
        accion: 'seguir',
      })
      // it waits on nothing now: out of «En espera», no question, no list read
      const now = el.querySelector('[data-encargo="ENC-0005"]')
      expect(now.querySelector('[data-testid="encargo-waiting"]')).toBeNull()
      expect(now.closest('[data-group]').dataset.group).toBe('hoy')
      expect(calls(`${API}.encargos`)).toHaveLength(1)
    })

    it('says what to ask for when the agenda is empty', async () => {
      items = []
      const el = await mount()
      expect(
        el.querySelector('[data-testid="assistant-agenda-empty"]'),
      ).not.toBeNull()
    })

    it('goes away on a server without the agenda', async () => {
      mocks.call.mockRejectedValue(
        new Error('Failed to get method for command'),
      )
      await loadAgenda()
      expect(agenda.available).toBe(false)
      expect(agenda.error).toBe('')
    })
  })
})

describe('assistantAutocomplete', () => {
  const API = 'doco.docoutils.assistant.shell_api'

  // doco assistant/comandos.py, as autocompletar returns it
  const COMMANDS = [
    {
      cmd: '/nueva',
      label: 'Nueva conversación',
      hint: 'Empieza de cero',
      kind: 'client',
      action: 'new',
    },
    {
      cmd: '/encargos',
      label: 'Mi agenda con el asistente',
      hint: 'Qué te encargué',
      kind: 'say',
      say: '¿Qué encargos tienes en tu agenda para mí?',
    },
    {
      cmd: '/recuerdame',
      label: 'Recuérdame…',
      hint: '/recuerdame mañana a las 9 revisar los cobros',
      kind: 'say',
      template: 'Recuérdame {texto}',
    },
    {
      cmd: '/abierto',
      label: 'Trabajo abierto',
      hint: 'Capturas y propuestas',
      kind: 'client',
      action: 'open',
    },
  ]

  const PEOPLE = [
    { name: 'andres@tienda.mx', label: 'Andrés López', self: false },
    { name: 'tere@tienda.mx', label: 'Tere Ruiz', self: false },
  ]

  function answer(method, args) {
    if (method === `${API}.autocompletar`) {
      const q = String(args.q || '').toLowerCase()
      const items =
        args.kind === 'persona'
          ? PEOPLE.filter((p) => p.label.toLowerCase().startsWith(q))
          : COMMANDS.filter((c) => c.cmd.slice(1).startsWith(q))
      return Promise.resolve({ kind: args.kind, items })
    }
    if (method === `${API}.history`) return Promise.resolve([])
    if (method === `${API}.open_work`)
      return Promise.resolve({ captures: [], proposals: [], count: 0 })
    return Promise.resolve({ ok: true })
  }

  function calls(method) {
    return mocks.call.mock.calls.filter(([m]) => m === method)
  }

  beforeEach(() => {
    _resetAssistant()
    _resetSessions()
    _resetComplete()
    mocks.call.mockReset()
    mocks.call.mockImplementation(answer)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function settle() {
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS + 1)
    await Promise.resolve()
    await nextTick()
  }

  describe('the token under the caret', () => {
    it('reads «/» only as the first word, «@» after a space or at the start', () => {
      expect(tokenAt('/rec')).toEqual({
        kind: 'comando',
        query: 'rec',
        start: 0,
        end: 4,
      })
      expect(tokenAt('dile a @an')).toEqual({
        kind: 'persona',
        query: 'an',
        start: 7,
        end: 10,
      })
      expect(tokenAt('@')).toMatchObject({ kind: 'persona', query: '' })
      // a slash in the middle of a sentence, an email and a finished word are not tokens
      expect(tokenAt('ventas 1/2')).toBe(null)
      expect(tokenAt('manda a tere@tienda.mx')).toBe(null)
      expect(tokenAt('/recuerdame mañana')).toBe(null)
    })
  })

  describe('the list', () => {
    it('opens from the server after a short pause, and a late answer never wins', async () => {
      vi.useFakeTimers()
      updateComplete('/re', 3)
      updateComplete('/rec', 4)
      await settle()
      expect(calls(`${API}.autocompletar`)).toHaveLength(1)
      expect(calls(`${API}.autocompletar`)[0][1]).toEqual({
        q: 'rec',
        kind: 'comando',
      })
      expect(complete.open).toBe(true)
      expect(complete.items.map((i) => i.cmd)).toEqual(['/recuerdame'])
      // the caret leaves the token: the list closes
      updateComplete('/recuerdame mañana', 18)
      expect(complete.open).toBe(false)
    })

    it('moves with the arrows and wraps around', async () => {
      vi.useFakeTimers()
      updateComplete('/', 1)
      await settle()
      expect(complete.active).toBe(0)
      moveActive(-1)
      expect(complete.active).toBe(COMMANDS.length - 1)
      moveActive(1)
      expect(complete.active).toBe(0)
    })

    it('inserts «@Nombre» for a coworker and keeps the rest of the sentence', async () => {
      vi.useFakeTimers()
      updateComplete('avísale a @te que ya llegó', 13)
      await settle()
      expect(complete.items.map((i) => i.label)).toEqual(['Tere Ruiz'])
      const out = pickItem('avísale a @te que ya llegó')
      expect(out.text).toBe('avísale a @Tere Ruiz que ya llegó')
      expect(out.caret).toBe('avísale a @Tere Ruiz '.length)
      expect(complete.open).toBe(false)
    })

    it('keeps a template command to finish, sends a say one, runs a client one', async () => {
      vi.useFakeTimers()
      updateComplete('/rec', 4)
      await settle()
      expect(pickItem('/rec')).toEqual({ text: '/recuerdame ', caret: 12 })
      updateComplete('/enc', 4)
      await settle()
      expect(pickItem('/enc')).toEqual({
        send: '¿Qué encargos tienes en tu agenda para mí?',
        text: '',
      })
      updateComplete('/nu', 3)
      await settle()
      expect(pickItem('/nu')).toEqual({ action: 'new', text: '' })
    })
  })

  describe('a typed command', () => {
    it('goes out expanded, as comandos.expand', async () => {
      expect(
        await resolveCommand('/recuerdame  mañana a las 9   revisar cobros'),
      ).toEqual({ text: 'Recuérdame mañana a las 9 revisar cobros' })
      expect(await resolveCommand('/abierto')).toEqual({ action: 'open' })
      // not a command: sent as typed
      expect(await resolveCommand('/nada que ver')).toBe(null)
      expect(await resolveCommand('hola')).toBe(null)
    })

    it('on a server without autocompletar is asked once, then goes out as typed', async () => {
      mocks.call.mockReset()
      mocks.call.mockRejectedValue(
        new Error('Function shell_api.autocompletar is not whitelisted.'),
      )
      expect(await resolveCommand('/nueva')).toBe(null)
      expect(await resolveCommand('/abierto')).toBe(null)
      expect(mocks.call).toHaveBeenCalledTimes(1)
    })
  })

  describe('in the composer', () => {
    let el, app
    afterEach(() => {
      app?.unmount()
      el?.remove()
    })

    function mount() {
      el = document.createElement('div')
      document.body.appendChild(el)
      app = createApp({ render: () => h(AssistantComposer) })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
    }

    function type(input, value) {
      input.value = value
      input.setSelectionRange(value.length, value.length)
      input.dispatchEvent(new Event('input'))
    }

    function key(input, name) {
      const event = new KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
        cancelable: true,
      })
      input.dispatchEvent(event)
      return event
    }

    it('picks with the arrows and Enter, and Esc closes the list, not the sheet', async () => {
      vi.useFakeTimers()
      assistant.status = { enabled: true }
      mount()
      const input = el.querySelector('[data-testid="assistant-input"]')
      type(input, '/')
      await settle()
      const list = el.querySelector('[data-testid="assistant-complete"]')
      expect(list).not.toBeNull()
      expect(input.getAttribute('aria-expanded')).toBe('true')
      key(input, 'ArrowDown')
      key(input, 'ArrowDown')
      await nextTick()
      expect(input.getAttribute('aria-activedescendant')).toBe(
        'assistant-complete-2',
      )
      key(input, 'Enter')
      await nextTick()
      // «/recuerdame» waits for its text; nothing was sent
      expect(assistant.draft).toBe('/recuerdame ')
      expect(calls(`${API}.say`)).toHaveLength(0)

      type(input, '/recuerdame @')
      await settle()
      expect(
        [...el.querySelectorAll('[role="option"]')].map((o) =>
          o.textContent.trim(),
        ),
      ).toEqual(['Andrés López', 'Tere Ruiz'])
      const esc = key(input, 'Escape')
      await nextTick()
      expect(esc.defaultPrevented).toBe(true)
      expect(el.querySelector('[data-testid="assistant-complete"]')).toBeNull()
    })

    it('runs a client command on a tap (phone) and sends a typed one expanded', async () => {
      vi.useFakeTimers()
      assistant.status = { enabled: true }
      mount()
      const input = el.querySelector('[data-testid="assistant-input"]')
      type(input, '/ab')
      await settle()
      el.querySelector('[data-complete="/abierto"]').dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
      )
      await vi.runAllTimersAsync()
      expect(sessions.view).toBe('open')
      expect(assistant.draft).toBe('')

      vi.useRealTimers()
      assistant.draft = '/recuerdame mañana llamar a Andrés'
      await nextTick()
      el.querySelector('form').dispatchEvent(
        new Event('submit', { cancelable: true }),
      )
      for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0))
      expect(calls(`${API}.say`)[0][1].text).toBe(
        'Recuérdame mañana llamar a Andrés',
      )
    })
  })
})

describe('assistantBtw', () => {
  const API = 'doco.docoutils.assistant.shell_api'

  const BTW = {
    cmd: '/btw',
    label: 'Pregunta al margen',
    hint: '/btw ¿cuánto vendimos ayer? — sin cortar lo que va',
    kind: 'client',
    action: 'btw',
  }

  beforeEach(() => {
    _resetBtw()
    _resetAssistant()
    mocks.call.mockReset()
    mocks.call.mockImplementation(async (method) => {
      if (method === `${API}.autocompletar`) return { items: [BTW] }
      if (method === `${API}.btw_historial`) return []
      return { btw: 'b1', runner: 'btw' }
    })
  })

  afterEach(() => _resetBtw())

  describe('«/btw» from the composer', () => {
    it('is a client command that carries the question to the side sheet', async () => {
      const command = await resolveCommand('/btw ¿cuánto vendimos ayer?')
      expect(command).toEqual({ action: 'btw', rest: '¿cuánto vendimos ayer?' })
      await runCommand(command.action, command.rest)
      expect(btw.open).toBe(true)
      expect(mocks.call).toHaveBeenCalledWith(`${API}.btw`, {
        text: '¿cuánto vendimos ayer?',
      })
      // the question is on the side, never in the conversation
      expect(btw.rows.map((r) => r.role)).toEqual(['user'])
      expect(assistant.messages).toEqual([])
      expect(mocks.call).not.toHaveBeenCalledWith(
        `${API}.say`,
        expect.anything(),
      )
    })

    it('opens empty with the field ready when nothing follows it', async () => {
      const focus = btw.focus
      openBtw('')
      expect(btw.open).toBe(true)
      expect(btw.focus).toBe(focus + 1)
      expect(mocks.call).not.toHaveBeenCalledWith(
        `${API}.btw`,
        expect.anything(),
      )
    })
  })

  describe('the side thread', () => {
    it('takes side answers and their edits, and leaves the conversation alone', () => {
      assistant.messages = [
        { id: 'm0', role: 'bot', text: 'Leyendo la factura…' },
      ]
      const before = JSON.stringify(assistant.messages)
      onBtwEvent(
        { mid: 'x1', text: 'Buscando…', btw: 'b1', chat_id: 'desk:a' },
        'desk:a',
      )
      onBtwEvent(
        {
          mid: 'x1',
          text: 'Ayer vendiste $1,280.',
          edit: true,
          btw: 'b1',
          chat_id: 'desk:a',
        },
        'desk:a',
      )
      expect(btw.rows).toHaveLength(1)
      expect(btw.rows[0].text).toBe('Ayer vendiste $1,280.')
      expect(btw.open).toBe(true)
      expect(JSON.stringify(assistant.messages)).toBe(before)
    })

    it('ignores another chat and shows the typing line', () => {
      onBtwEvent({ mid: 'x2', text: 'otra', chat_id: 'desk:b' }, 'desk:a')
      expect(btw.rows).toEqual([])
      onBtwEvent({ typing: true, chat_id: 'desk:a' }, 'desk:a')
      expect(btw.thinking).toBe(true)
    })

    it('a card on the side is decided through the same callback', async () => {
      await tapBtw('agr:AGR-1:p1:a')
      expect(mocks.call).toHaveBeenCalledWith(`${API}.callback`, {
        data: 'agr:AGR-1:p1:a',
      })
      expect(btw.taps['agr:AGR-1:p1:a']).toBe('done')
    })

    it('closes in one tap and empties only the side thread', async () => {
      assistant.messages = [{ id: 'm0', role: 'bot', text: 'principal' }]
      await askBtw('¿y ese IMEI ya lo tenemos?')
      await closeBtw()
      expect(btw.open).toBe(false)
      expect(btw.rows).toEqual([])
      expect(mocks.call).toHaveBeenCalledWith(`${API}.btw_cerrar`)
      expect(assistant.messages).toEqual([
        { id: 'm0', role: 'bot', text: 'principal' },
      ])
    })

    it('a conversation event never reaches the side thread', () => {
      assistant.status = { chat_id: 'desk:a' }
      onMessage({ mid: 'm9', text: 'respuesta principal', chat_id: 'desk:a' })
      expect(btw.rows).toEqual([])
    })
  })
})

describe('assistantCanvas', () => {
  beforeEach(() => {
    _resetAssistant()
    _resetCanvas()
    mocks.call.mockReset()
    mocks.call.mockResolvedValue({ ok: true, files: [] })
    assistant.status = { enabled: true, chat_id: 'desk:a@x.com' }
  })

  const chat = 'desk:a@x.com'

  describe('a chart the turn writes', () => {
    it('goes under the answer that ends the turn, even when it edits the progress line', () => {
      onMessage({ chat_id: chat, mid: 'b1', text: 'Armando la gráfica…' })
      // doco canvas.publish: the file's kind rides as `kind`
      onCanvasEvent({ kind: 'html', file: 'ventas.html', version: 2 })
      onCanvasEvent({ kind: 'xlsx', file: 'ventas.xlsx', version: 1 })
      onMessage({
        chat_id: chat,
        mid: 'b1',
        edit: true,
        text: 'Aquí está la gráfica de ventas.',
      })
      expect(assistant.messages).toHaveLength(1)
      expect(assistant.messages[0].canvas).toEqual([
        { file: 'ventas.html', version: 2, kind: 'html' },
      ])
      expect(canvas.pending).toEqual([])
    })

    it('arriving after the answer (it is published on commit) goes under that answer', () => {
      onMessage({
        chat_id: chat,
        mid: 'b1',
        text: 'Lista: quedó en tu Lienzo.',
      })
      onCanvasWritten({ kind: 'html', file: 'grafica.html', version: 1 })
      expect(assistant.messages[0].canvas).toEqual([
        { file: 'grafica.html', version: 1, kind: 'html' },
      ])
      expect(canvas.pending).toEqual([])
    })

    it('while the turn still runs waits for its answer; on an empty log it only reaches the Lienzo', () => {
      onMessage({ chat_id: chat, mid: 'b1', text: 'Armando la gráfica…' })
      onCanvasWritten({ kind: 'html', file: 'grafica.html', version: 1 })
      expect(assistant.messages[0].canvas).toBeUndefined()
      expect(canvas.pending).toHaveLength(1)
      retireConversation()
      onCanvasWritten({ kind: 'png', file: 'foto.png', version: 1 })
      expect(canvas.pending).toEqual([])
    })

    it('a reset drops what the old turn was still writing', () => {
      onCanvasEvent({ kind: 'html', file: 'viejo.html', version: 1 })
      retireConversation()
      onMessage({ chat_id: chat, mid: 'b2', text: 'Hola.' })
      expect(assistant.messages[0].canvas).toBeUndefined()
    })

    it('after a reload goes under the answer of its turn, in this conversation only', () => {
      const messages = [
        { id: 'u1', role: 'user', at: '2026-10-29 10:00:00' },
        { id: 'b1', role: 'bot', at: '2026-10-29 10:00:20' },
        { id: 'u2', role: 'user', at: '2026-10-29 10:05:00' },
        { id: 'b2', role: 'bot', at: '2026-10-29 10:05:30' },
      ]
      const files = [
        { file: 'ventas.html', kind: 'html', modified: '2026-10-29 10:05:10' },
        { file: 'viejo.html', kind: 'html', modified: '2026-10-28 09:00:00' },
        { file: 'tabla.csv', kind: 'csv', modified: '2026-10-29 10:05:11' },
      ]
      expect(canvasByAnswer(messages, files)).toEqual({ b2: [files[0]] })
    })

    it('after a reload finds its answer even when the answer row keeps its progress line time', () => {
      // history collapses an edit trail at its first position: the answer reads
      // 21:16:37 (the progress line), the file was written at 21:16:46
      const messages = [
        { id: 'u1', role: 'user', at: '2026-10-29 21:16:35.495857' },
        { id: 'b1', role: 'bot', at: '2026-10-29 21:16:37.804698' },
      ]
      const files = [
        {
          file: 'prueba-lienzo.html',
          kind: 'html',
          modified: '2026-10-29 21:16:46.672134',
        },
      ]
      expect(canvasByAnswer(messages, files)).toEqual({ b1: files })
    })
  })

  describe('the inline viewer', () => {
    it('loads model HTML only in an iframe with an empty sandbox, from canvas.preview', () => {
      const el = document.createElement('div')
      const file = { file: 'ventas semana.html', version: 3, kind: 'html' }
      const app = createApp({ render: () => h(AssistantCanvasFile, { file }) })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      const frame = el.querySelector('iframe')
      expect(frame.getAttribute('sandbox')).toBe('')
      expect(frame.getAttribute('src')).toBe(previewUrl(file))
      expect(previewUrl(file)).toBe(
        '/api/method/doco.docoutils.assistant.canvas.preview?file=ventas+semana.html&version=3',
      )
      expect(el.querySelector('script')).toBeNull()
      expect(el.textContent).toContain('Open in Lienzo')
      app.unmount()
    })
  })

  describe('the Lienzo view (Marco 2026-11-05: «/lienzo is just broken»)', () => {
    const FACADE = 'doco.docoutils.assistant.canvas.facade'
    const facade = (command) =>
      mocks.call.mock.calls.filter(
        ([m, args]) => m === FACADE && args.command === command,
      )

    async function flush() {
      for (let i = 0; i < 6; i++) {
        await Promise.resolve()
        await nextTick()
      }
    }

    function mount(component, props = {}) {
      const el = document.createElement('div')
      document.body.appendChild(el)
      const app = createApp({ render: () => h(component, props) })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      return { el, app }
    }

    it('draws a table from its first rows instead of a frame that downloads it', async () => {
      mocks.call.mockResolvedValue({
        ok: true,
        grid: {
          columns: ['Producto', 'Piezas', 'Saldo'],
          rows: [
            ['Batería LTH', 12, '1,200.50'],
            ['Filtro', 3, ''],
          ],
          total_rows: 450,
          truncated: true,
        },
      })
      const file = { file: 'ventas.csv', version: 2, kind: 'csv' }
      const { el, app } = mount(AssistantCanvasFile, { file, full: true })
      await flush()
      expect(el.querySelector('iframe')).toBeNull()
      expect(JSON.parse(facade('grid')[0][1].payload)).toEqual({
        file: 'ventas.csv',
        version: 2,
        limit: 200,
      })
      const table = el.querySelector('[data-testid="canvas-table"]')
      expect(
        [...table.querySelectorAll('th')].map((th) => th.textContent.trim()),
      ).toEqual(['Producto', 'Piezas', 'Saldo'])
      expect(table.querySelectorAll('tbody tr')).toHaveLength(2)
      // a csv brings «1,200.50» as text: its column still lines up as figures
      const figure = (th) => th.classList.contains('text-right')
      expect([...table.querySelectorAll('th')].map(figure)).toEqual([
        false,
        true,
        true,
      ])
      expect(table.textContent).toContain('Showing 2 of 450 rows')
      expect(el.textContent).toContain('Table · version 2')
      app.unmount()
    })

    it('reads notes as text with their headings, not raw «#» and «**»', async () => {
      mocks.call.mockResolvedValue({
        ok: true,
        text: '# Pedido de baterías\n\n**Proveedor:** LTH',
      })
      const file = { file: 'pedido.md', version: 1, kind: 'md' }
      const { el, app } = mount(AssistantCanvasFile, { file, full: true })
      await flush()
      expect(facade('get')).toHaveLength(1)
      const notes = el.querySelector('[data-testid="canvas-notes"]')
      expect(notes.textContent).toContain('Pedido de baterías')
      expect(notes.textContent).not.toContain('#')
      expect(notes.textContent).not.toContain('**')
      app.unmount()
    })

    it('indents data and says so when a file cannot be read', async () => {
      mocks.call.mockResolvedValueOnce({
        ok: true,
        text: '{"total":3,"ok":true}',
      })
      const json = mount(AssistantCanvasFile, {
        file: { file: 'datos.json', version: 1, kind: 'json' },
        full: true,
      })
      await flush()
      expect(
        json.el.querySelector('[data-testid="canvas-text"]').textContent,
      ).toBe('{\n  "total": 3,\n  "ok": true\n}')
      json.app.unmount()

      mocks.call.mockResolvedValueOnce({
        ok: false,
        message: 'No encontré «x».',
      })
      const broken = mount(AssistantCanvasFile, {
        file: { file: 'x.txt', version: 1, kind: 'txt' },
        full: true,
      })
      await flush()
      expect(broken.el.querySelector('[role="alert"]').textContent).toContain(
        'No encontré «x».',
      )
      broken.app.unmount()
    })

    it('a file read inline under an answer stays a preview: no read, no delete', async () => {
      const { el, app } = mount(AssistantCanvasFile, {
        file: { file: 'ventas.csv', version: 1, kind: 'csv' },
      })
      await flush()
      expect(mocks.call).not.toHaveBeenCalled()
      expect(el.querySelector('[data-testid="canvas-delete"]')).toBeNull()
      expect(el.querySelector('[data-testid="canvas-open"]')).not.toBeNull()
      app.unmount()
    })

    it('deletes in two taps in place and leaves the list without it', async () => {
      canvas.files = [
        { file: 'pedido.md', version: 1, kind: 'md' },
        { file: 'viejo.html', version: 1, kind: 'html' },
      ]
      canvas.selected = 'pedido.md'
      const { el, app } = mount(AssistantCanvasFile, {
        file: canvas.files[0],
        full: true,
      })
      await flush()
      el.querySelector('[data-testid="canvas-delete"]').click()
      await flush()
      expect(facade('delete')).toHaveLength(0)
      const confirm = el.querySelector('[data-testid="canvas-delete-confirm"]')
      expect(document.activeElement).toBe(confirm)
      confirm.click()
      await flush()
      expect(JSON.parse(facade('delete')[0][1].payload)).toEqual({
        file: 'pedido.md',
      })
      expect(canvas.files.map((f) => f.file)).toEqual(['viejo.html'])
      expect(canvas.selected).toBeNull()
      app.unmount()
    })

    it('a file picked while another loads keeps the screen', async () => {
      let first
      mocks.call
        .mockImplementationOnce(() => new Promise((ok) => (first = ok)))
        .mockResolvedValueOnce({ ok: true, text: 'segundo' })
      const file = reactive({ file: 'uno.txt', version: 1, kind: 'txt' })
      const { el, app } = mount(
        { render: () => h(AssistantCanvasFile, { file, full: true }) },
        {},
      )
      await flush()
      Object.assign(file, { file: 'dos.txt' })
      await flush()
      first({ ok: true, text: 'primero' })
      await flush()
      expect(el.querySelector('[data-testid="canvas-text"]').textContent).toBe(
        'segundo',
      )
      app.unmount()
    })

    it('lists every file with what it is and opens the one picked above the list', async () => {
      mocks.call.mockImplementation((method, args) =>
        Promise.resolve(
          args?.command === 'list'
            ? {
                ok: true,
                files: [
                  {
                    file: 'grafica.html',
                    version: 1,
                    kind: 'html',
                    note: 'Ventas',
                  },
                  { file: 'pedido.md', version: 1, kind: 'md' },
                ],
              }
            : { ok: true, text: '# Pedido' },
        ),
      )
      const { el, app } = mount(AssistantCanvas)
      await flush()
      expect(facade('list')).toHaveLength(1)
      const rows = [...el.querySelectorAll('[data-canvas]')]
      const lines = (row) =>
        [...row.querySelectorAll('span.block')].map((s) => s.textContent.trim())
      expect(rows.map(lines)).toEqual([
        ['grafica.html', expect.stringMatching(/^Page · Ventas/)],
        ['pedido.md', expect.stringMatching(/^Notes/)],
      ])
      rows[1].click()
      await flush()
      expect(rows[1].getAttribute('aria-pressed')).toBe('true')
      expect(
        el.querySelector(
          '[data-canvas-file="pedido.md"] [data-testid="canvas-notes"]',
        ),
      ).not.toBeNull()
      app.unmount()
    })

    describe('a file’s versions (2026-11-08)', () => {
      const PRECIOS = { file: 'precios.csv', version: 3, kind: 'csv' }
      const VERSIONS = [
        { ...PRECIOS, origin: 'person', note: '', modified: '' },
        {
          ...PRECIOS,
          version: 2,
          origin: 'assistant',
          note: 'Precios de octubre',
        },
        { ...PRECIOS, version: 1, origin: 'materialized', note: '' },
      ]
      // canvas.facade answers {ok, compare: <canvas.compare>}
      const COMPARE = {
        file: 'precios.csv',
        kind: 'csv',
        old: { ...PRECIOS, version: 1 },
        new: { ...PRECIOS, version: 2 },
        same: false,
        table: {
          key: 'Código',
          columns_added: [],
          columns_removed: [],
          added: [{ fila: 'A-004', texto: 'Cargador 20W' }],
          removed: [],
          changed: [
            { fila: 'A-002', columna: 'Precio', antes: '95.5', despues: '99' },
          ],
          counts: {
            filas_nuevas: 1,
            filas_quitadas: 0,
            celdas_cambiadas: 3,
            filas_cambiadas: 3,
          },
          same: false,
        },
      }
      const payloadOf = (command, n = 0) =>
        JSON.parse(facade(command)[n][1].payload)

      function answer(overrides = {}) {
        mocks.call.mockImplementation((method, args) => {
          const reply = {
            versions: { ok: true, versions: VERSIONS },
            grid: {
              ok: true,
              grid: { columns: ['Código'], rows: [['A-001']] },
            },
            compare: { ok: true, compare: COMPARE },
            ...overrides,
          }[args?.command]
          return Promise.resolve(
            typeof reply === 'function' ? reply(args) : reply || { ok: true },
          )
        })
      }

      async function openVersions() {
        canvas.files = [{ ...PRECIOS }]
        canvas.loaded = true
        canvas.selected = 'precios.csv'
        const mounted = mount(AssistantCanvas)
        await flush()
        mounted.el.querySelector('[data-testid="canvas-history"]').click()
        await vi.dynamicImportSettled()
        await flush()
        return mounted
      }
      const rows = (el) => [...el.querySelectorAll('[data-version]')]
      const caption = (el) =>
        el.querySelector('[data-canvas-file] figcaption').textContent

      it('are listed under the file, newest first, with who wrote each', async () => {
        answer()
        const { el, app } = await openVersions()
        expect(payloadOf('versions')).toEqual({ file: 'precios.csv' })
        const text = rows(el).map((row) => row.textContent.replace(/\s+/g, ' '))
        expect(text[0]).toContain('Version 3')
        expect(text[0]).toContain('current')
        expect(text[0]).toContain('Edited by you')
        expect(text[1]).toContain('Made by Muelle · Precios de octubre')
        expect(text[2]).toContain('Made by Muelle from your data')
        expect(text[1]).not.toContain('current')
        // the current version can say what it changed but not restore itself
        expect(
          el.querySelector('[data-testid="canvas-compare"]'),
        ).not.toBeNull()
        expect(el.querySelector('[data-testid="canvas-restore"]')).toBeNull()
        app.unmount()
      })

      it('a file with a single version has no history to open', async () => {
        answer()
        canvas.files = [{ ...PRECIOS, version: 1 }]
        canvas.loaded = true
        canvas.selected = 'precios.csv'
        const { el, app } = mount(AssistantCanvas)
        await flush()
        expect(el.querySelector('[data-testid="canvas-history"]')).toBeNull()
        app.unmount()
      })

      it('an earlier one opens in the viewer and says what it changed', async () => {
        answer()
        const { el, app } = await openVersions()
        rows(el)[1].click()
        await flush()
        expect(payloadOf('grid', 1)).toEqual({
          file: 'precios.csv',
          version: 2,
          limit: 200,
        })
        expect(caption(el)).toContain('version 2, an earlier one')
        expect(el.querySelector('a[download]').getAttribute('href')).toContain(
          'version=2',
        )
        el.querySelector('[data-testid="canvas-compare"]').click()
        await flush()
        expect(payloadOf('compare')).toEqual({ file: 'precios.csv', new: 2 })
        const changes = el.querySelector('[data-testid="canvas-changes"]')
        const said = changes.textContent.replace(/\s+/g, ' ')
        expect(said).toContain('Against version 1')
        expect(said).toContain('A-002, Precio: 95.5 → to 99')
        expect(said).toContain('A-004 Cargador 20W')
        // three cells changed, one listed
        expect(
          changes.querySelector('[data-changes="changed"]').textContent,
        ).toContain('And 2 more.')
        expect(said).toContain('Rows are matched by Código.')
        // the oldest version has nothing before it to compare with
        rows(el)[2].click()
        await flush()
        expect(el.querySelector('[data-testid="canvas-compare"]')).toBeNull()
        expect(
          el.querySelector('[data-testid="canvas-restore"]'),
        ).not.toBeNull()
        app.unmount()
      })

      it('restores an earlier one in one tap, and the replaced one stays', async () => {
        answer({
          restore: {
            ok: true,
            file: {
              ...PRECIOS,
              version: 4,
              origin: 'restored',
              note: 'Restaurado de la versión 2',
            },
          },
        })
        const { el, app } = await openVersions()
        rows(el)[1].click()
        await flush()
        el.querySelector('[data-testid="canvas-restore"]').click()
        await flush()
        expect(payloadOf('restore')).toEqual({
          file: 'precios.csv',
          version: 2,
        })
        expect(canvas.files[0].version).toBe(4)
        expect(el.querySelector('[role="status"]').textContent).toContain(
          'Restored as version 4. Version 3 stays in the history.',
        )
        // the viewer is back on the current version, and the list reads again
        expect(caption(el)).toContain('version 4')
        expect(caption(el)).not.toContain('earlier')
        expect(facade('versions')).toHaveLength(2)
        app.unmount()
      })

      it('a chart restored here stays out of the chat’s answers', async () => {
        // the event is published on commit: before the answer or after it
        const chart = { file: 'ventas.html', kind: 'html' }
        canvas.files = [{ ...chart, version: 2 }]
        mocks.call.mockImplementation((method, args) => {
          if (args?.command !== 'restore') return Promise.resolve({ ok: true })
          onCanvasEvent({ ...chart, version: 3 })
          return Promise.resolve({ ok: true, file: { ...chart, version: 3 } })
        })
        onMessage({ chat_id: chat, mid: 'b1', text: 'Listo.' })
        const out = await restoreVersion(canvas.files[0], 1)
        expect(out.file.version).toBe(3)
        onCanvasWritten({ ...chart, version: 3 })
        expect(canvas.pending).toEqual([])
        expect(assistant.messages[0].canvas).toBeUndefined()
        // a turn writing the same file later still goes under its answer
        onCanvasWritten({ ...chart, version: 4 })
        expect(assistant.messages[0].canvas).toEqual([{ ...chart, version: 4 }])
      })

      it('says so when the version restored is already the current content', async () => {
        answer({ restore: { ok: true, file: { ...PRECIOS } } })
        const { el, app } = await openVersions()
        rows(el)[1].click()
        await flush()
        el.querySelector('[data-testid="canvas-restore"]').click()
        await flush()
        expect(canvas.files[0].version).toBe(3)
        expect(el.querySelector('[role="status"]').textContent).toContain(
          'The current version already has this content.',
        )
        app.unmount()
      })

      it('a text shows its lines with their sign, and a refusal is said', async () => {
        answer({
          compare: {
            ok: true,
            compare: {
              ...COMPARE,
              kind: 'md',
              table: undefined,
              text: {
                diff: [
                  '@@ -1,2 +1,2 @@',
                  ' # Resumen',
                  '-ventas 100',
                  '+ventas 120',
                ],
                added: 1,
                removed: 1,
                same: false,
                truncated: false,
              },
            },
          },
        })
        const { el, app } = await openVersions()
        el.querySelector('[data-testid="canvas-compare"]').click()
        await flush()
        const lines = [...el.querySelectorAll('[data-sign]')].map((line) => [
          line.dataset.sign,
          line.textContent,
        ])
        expect(lines).toEqual([
          ['@', '⋯'],
          [' ', ' # Resumen'],
          ['-', '-ventas 100'],
          ['+', '+ventas 120'],
        ])
        expect(el.textContent).toContain('Lines added: 1. Lines taken out: 1.')
        app.unmount()

        answer({ compare: { ok: false, message: 'Esa versión ya no está.' } })
        const again = await openVersions()
        again.el.querySelector('[data-testid="canvas-compare"]').click()
        await flush()
        expect(
          again.el.querySelector(
            '[data-testid="canvas-versions"] [role="alert"]',
          ).textContent,
        ).toContain('Esa versión ya no está.')
        again.app.unmount()
      })
    })
  })
})

describe('assistantSessions', () => {
  const API = 'doco.docoutils.assistant.shell_api'

  const capture = {
    name: 'CAP-2026-00046',
    status: 'Mapeado',
    source: 'chat',
    supported: true,
    doctype: 'Purchase Invoice',
    doc_label: 'Factura de compra',
    supplier: 'AMOVIL',
    invoice_no: '10007310',
    total: 1200,
    currency: 'MXN',
    received_at: '2026-10-27 09:00:00',
  }

  const proposal = {
    name: 'ACC-0007',
    summary: 'Crear Seguimiento para AARON mañana 10:00',
    tool: 'crear_pendiente',
    created: '2026-10-27 09:30:00',
  }

  let work

  let answers

  function answer(method, args) {
    if (method in answers) return Promise.resolve(answers[method](args))
    if (method === `${API}.history`) return Promise.resolve([])
    if (method === `${API}.open_work`) return Promise.resolve(work)
    if (method === `${API}.encargos`) return Promise.resolve({ items: [] })
    return Promise.resolve({ ok: true })
  }

  beforeEach(() => {
    _resetAssistant()
    _resetSessions()
    _resetAgenda()
    work = { captures: [], proposals: [], count: 0 }
    answers = {}
    mocks.call.mockReset()
    mocks.call.mockImplementation(answer)
  })

  function calls(method) {
    return mocks.call.mock.calls.filter(([m]) => m === method)
  }

  async function mount(component, props = {}) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/:p(.*)*', component: { render: () => null } },
        {
          path: '/gastos/captura/:name',
          name: 'GastoCaptura',
          component: { render: () => null },
        },
        {
          path: '/compras/captura/:name',
          name: 'CompraCaptura',
          component: { render: () => null },
        },
      ],
    })
    router.push('/compras')
    await router.isReady()
    const app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(el)
    await flush()
    return { el, app, router }
  }

  async function flush() {
    for (let i = 0; i < 4; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  describe('a new conversation («Liquidar»)', () => {
    it('empties the chat before the server answers, then says what stays open', async () => {
      assistant.messages = [{ id: 'm1', role: 'user', text: 'hola' }]
      assistant.cards = { c1: 'confirmed' }
      sessions.view = 'list'
      work = { captures: [capture], proposals: [], count: 1 }
      let finish
      answers[`${API}.liquidar`] = () =>
        new Promise((resolve) => (finish = resolve))
      const done = newConversation()
      await flush()
      // no model turn, no wait: the log is clean while the call runs
      expect(assistant.messages).toEqual([])
      expect(assistant.cards).toEqual({})
      expect(sessions.view).toBe('chat')
      finish({
        ok: true,
        closed: 'CONV-9',
        archived: ['CONV-1', 'CONV-2'],
        cutoff: '2026-10-29 18:00:00.000001',
        open: { captures: 1, proposals: 2, encargos: 3, encargos_hoy: 1 },
      })
      await done
      const [[, args]] = calls(`${API}.liquidar`)
      expect(args).toEqual({ dias: SETTLE_DAYS })
      expect(calls(`${API}.new_conversation`)).toHaveLength(0)
      expect(calls(`${API}.history`)).toHaveLength(1)
      expect(calls(`${API}.encargos`)).toHaveLength(1)
      // the open work survives the new conversation
      expect(sessions.work.captures).toEqual([capture])
      expect(settledLine(sessions.settled)).toBe(
        'Settled. Archived 2 finished conversations. Still open: 2 changes waiting for your yes, 1 capture to finish, 3 tasks on the agenda (1 today).',
      )
    })

    it('says so when nothing stays open', () => {
      expect(
        settledLine({
          archived: [],
          open: { captures: 0, proposals: 0, encargos: 0, encargos_hoy: 0 },
        }),
      ).toBe('Settled. Nothing stays open.')
    })

    it('falls back to the plain reset on a server without «Liquidar»', async () => {
      answers[`${API}.liquidar`] = () => {
        throw new Error('Failed to get method')
      }
      assistant.messages = [{ id: 'm1', role: 'user', text: 'hola' }]
      await newConversation()
      expect(calls(`${API}.new_conversation`)).toHaveLength(1)
      expect(assistant.messages).toEqual([])
    })

    it('puts the chat back when the server refuses, and says why', async () => {
      const refuse = () => {
        throw new Error('Sin permiso')
      }
      answers[`${API}.liquidar`] = refuse
      answers[`${API}.new_conversation`] = refuse
      assistant.messages = [{ id: 'm1', role: 'user', text: 'hola' }]
      await newConversation()
      expect(assistant.messages).toHaveLength(1)
      expect(sessions.error).toBe('Sin permiso')
      expect(assistant.error).toBe('Sin permiso')
    })

    it('never shows the old turn: its reply, its typing and a late history', async () => {
      assistant.status = { enabled: true, chat_id: 'desk:a@x.com' }
      assistant.messages = [
        { id: 'shell-old', role: 'user', text: '¿ventas?', pending: false },
      ]
      assistant.thinking = true
      let late
      answers[`${API}.history`] = () =>
        new Promise((resolve) => (late = resolve))
      const reading = loadHistory()
      answers[`${API}.history`] = () => []
      answers[`${API}.liquidar`] = () => ({
        ok: true,
        cutoff: 'C2',
        open: null,
      })
      await newConversation()
      // the history read from before the reset lands late and is dropped
      late([{ kind: 'texto', message: '¿ventas?', mid: 'u1', creation: 'x' }])
      await reading
      expect(assistant.messages).toEqual([])
      // the old turn still types and answers: neither reaches the new chat
      onTyping({ chat_id: 'desk:a@x.com' })
      expect(assistant.thinking).toBe(false)
      onMessage({
        chat_id: 'desk:a@x.com',
        client_id: 'shell-old',
        mid: 'b1',
        text: 'Vendiste $1,200.',
      })
      expect(assistant.messages).toEqual([])
      // our own reset's echo leaves the chat alone
      assistant.messages = [{ id: 'n1', role: 'user', text: 'nuevo' }]
      onReset({ chat_id: 'desk:a@x.com', cutoff: 'C2' })
      expect(assistant.messages).toHaveLength(1)
      // another tab's reset empties it
      onReset({ chat_id: 'desk:a@x.com', cutoff: 'C3' })
      expect(assistant.messages).toEqual([])
    })

    it('«Deshacer» brings the archived ones back and continues the closed one', async () => {
      sessions.settled = { closed: 'CONV-9', archived: ['CONV-1'], open: null }
      await undoSettle()
      expect(calls(`${API}.conversation_archive`)[0][1]).toEqual({
        conversation_id: 'CONV-1',
        archived: 0,
      })
      expect(calls(`${API}.conversation_continue`)[0][1]).toEqual({
        conversation_id: 'CONV-9',
      })
      expect(sessions.settled).toBe(null)
    })
  })

  describe('earlier conversations', () => {
    it('groups them as the Desk bubble does: pinned, today, this week, before', () => {
      const now = new Date(2026, 9, 27, 12, 0)
      const groups = groupConversations(
        [
          { id: 'a', ended_at: '2026-10-27 08:00:00', pinned: false },
          { id: 'b', ended_at: '2026-10-25 08:00:00', pinned: false },
          { id: 'c', ended_at: '2026-09-01 08:00:00', pinned: true },
          { id: 'd', ended_at: '2026-09-01 08:00:00', pinned: false },
        ],
        now,
      )
      expect(groups.map((g) => [g.key, g.rows.map((r) => r.id)])).toEqual([
        ['pinned', ['c']],
        ['today', ['a']],
        ['week', ['b']],
        ['before', ['d']],
      ])
    })

    it('a refused row comes back with its reason under it; a refusal without a row says it under the list', async () => {
      answers[`${API}.conversations`] = () => ({
        conversations: [
          { id: 'CONV-1', title: 'Compras AMOVIL', ended_at: '2026-10-27' },
          { id: 'CONV-2', title: 'Corte de caja', ended_at: '2026-10-26' },
        ],
      })
      await showView('list')
      const { el, app } = await mount(AssistantConversations)
      let refuse
      answers[`${API}.conversation_archive`] = () =>
        new Promise((resolve, reject) => (refuse = reject))
      const archived = archiveConversation('CONV-2', true)
      await flush()
      expect(el.querySelector('[data-conversation="CONV-2"]')).toBeNull()
      refuse(
        Object.assign(new Error('Esa conversación ya no existe.'), {
          status: 417,
        }),
      )
      await archived
      await flush()
      expect(
        el.querySelector('[data-conversation="CONV-2"] [role="alert"]')
          .textContent,
      ).toContain('ya no existe')
      expect(el.querySelectorAll('[role="alert"]')).toHaveLength(1)
      // a row the list no longer shows: the reason stays under the list
      sessions.list = sessions.list.filter((r) => r.id !== 'CONV-2')
      await flush()
      const alerts = el.querySelectorAll('[role="alert"]')
      expect(alerts).toHaveLength(1)
      expect(alerts[0].closest('[data-conversation]')).toBeNull()
      app.unmount()
    })

    it('opens one read-only, and the live one is the chat', async () => {
      answers[`${API}.conversation`] = () => ({
        conversation: { id: 'CONV-1', title: 'Compras AMOVIL' },
        messages: [{ kind: 'user', message: '¿Cuánto debo a AMOVIL?' }],
      })
      await openConversation('CONV-1')
      expect(calls(`${API}.conversation`)[0][1]).toEqual({
        conversation_id: 'CONV-1',
      })
      expect(sessions.view).toBe('transcript')
      expect(sessions.transcript.conversation.title).toBe('Compras AMOVIL')
      expect(sessions.transcript.messages).toHaveLength(1)

      await openConversation(CURRENT)
      expect(sessions.view).toBe('chat')
      expect(calls(`${API}.conversation`)).toHaveLength(1)
    })

    it('continues one in a new conversation and goes back to the chat', async () => {
      sessions.view = 'transcript'
      assistant.messages = [{ id: 'm1', role: 'user', text: 'viejo' }]
      await continueConversation('CONV-1')
      expect(calls(`${API}.conversation_continue`)[0][1]).toEqual({
        conversation_id: 'CONV-1',
      })
      expect(sessions.view).toBe('chat')
      expect(assistant.messages).toEqual([])
      expect(calls(`${API}.history`)).toHaveLength(1)
    })

    it('searches from two letters, and a late answer never replaces a newer one', async () => {
      await searchConversations('a')
      expect(calls(`${API}.conversation_search`)).toHaveLength(0)
      expect(sessions.results).toBeNull()

      let release
      answers[`${API}.conversation_search`] = ({ query }) =>
        query === 'amo'
          ? new Promise((resolve) => (release = resolve))
          : { query, results: [] }
      const slow = searchConversations('amo')
      await searchConversations('amovil')
      release({ query: 'amo', results: [{ stale: true }] })
      await slow
      expect(sessions.results).toEqual({ query: 'amovil', results: [] })
    })

    it('renames, pins and archives from the list at the tap, then reads it once', async () => {
      const conversation = {
        id: 'CONV-1',
        title: 'Compras AMOVIL',
        ended_at: '2026-10-20 10:00:00',
        messages: 4,
        pinned: false,
        archived: false,
      }
      answers[`${API}.conversations`] = () => ({
        available: true,
        current: { title: 'Hoy', messages: 2 },
        conversations: conversation.archived ? [] : [{ ...conversation }],
        archived: 3 + (conversation.archived ? 1 : 0),
      })
      const held = []
      const answering = (change) => (args) =>
        new Promise((resolve) =>
          held.push(() =>
            resolve({ ...Object.assign(conversation, change(args)) }),
          ),
        )
      answers[`${API}.conversation_pin`] = answering((a) => ({
        pinned: !!a.pinned,
      }))
      answers[`${API}.conversation_rename`] = answering((a) => ({
        title: a.title,
      }))
      answers[`${API}.conversation_archive`] = answering((a) => ({
        archived: !!a.archived,
      }))
      const { el } = await mount(AssistantConversations)
      await showView('list')
      await flush()
      const row = () => el.querySelector('[data-conversation="CONV-1"]')
      expect(row().textContent).toContain('Compras AMOVIL')
      expect(
        el.querySelector('[data-testid="assistant-archived"]').textContent,
      ).toContain('Archived (3)')
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

      row().querySelector('[aria-label="Pin"]').click()
      await flush()
      expect(calls(`${API}.conversation_pin`)[0][1]).toEqual({
        conversation_id: 'CONV-1',
        pinned: 1,
      })
      // under «Fijadas» before the server answers
      expect(el.querySelector('section h3').textContent).toContain('Pinned')
      // rename lives in the row's «⋯», which unfolds in place
      row().querySelector('[data-testid="assistant-conversation-more"]').click()
      await flush()
      el.querySelector(
        '[data-conversation-actions] [data-action="rename"]',
      ).click()
      await flush()
      const input = el.querySelector('[aria-label="Conversation name"]')
      input.value = 'AMOVIL octubre'
      input.dispatchEvent(new Event('input'))
      input.closest('form').dispatchEvent(new Event('submit'))
      await flush()
      expect(row().textContent).toContain('AMOVIL octubre')
      row().querySelector('[aria-label="Archive"]').click()
      await flush()
      // out of the list and counted with the archived ones at the tap
      expect(row()).toBeNull()
      expect(
        el.querySelector('[data-testid="assistant-archived"]').textContent,
      ).toContain('Archived (4)')
      // the writes go out one after another, in the order tapped
      expect(calls(`${API}.conversation_rename`)).toHaveLength(0)
      held.shift()()
      await flush()
      expect(calls(`${API}.conversation_rename`)[0][1]).toEqual({
        conversation_id: 'CONV-1',
        title: 'AMOVIL octubre',
      })
      held.shift()()
      await flush()
      expect(calls(`${API}.conversation_archive`)[0][1]).toEqual({
        conversation_id: 'CONV-1',
        archived: 1,
      })
      held.shift()()
      await flush()
      // the list was read once on open and once after the run, not after each tap
      expect(calls(`${API}.conversations`)).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(SETTLE_MS)
      await flush()
      expect(calls(`${API}.conversations`)).toHaveLength(2)
      expect(row()).toBeNull()
      vi.useRealTimers()
    })
  })

  describe('conversations that archive themselves', () => {
    const listing = (archived) => () => ({
      available: true,
      current: { title: 'Hoy', messages: 2 },
      conversations: [
        {
          id: 'CONV-7',
          title: 'Compras FixCell',
          ended_at: '2026-10-20 10:00:00',
          messages: 4,
          pinned: false,
          archived,
        },
      ],
      archived: 1,
      archive_days: 7,
    })

    it('says in «Archivadas» why a conversation is there and how to bring it back', async () => {
      answers[`${API}.conversations`] = listing(true)
      const { el } = await mount(AssistantConversations)
      await showView('list')
      await flush()
      expect(
        el.querySelector('[data-testid="assistant-archive-rule"]'),
      ).toBeNull()
      el.querySelector('[data-testid="assistant-archived"]').click()
      await flush()
      expect(sessions.archiveDays).toBe(7)
      expect(
        el.querySelector('[data-testid="assistant-archive-rule"]').textContent,
      ).toContain('no activity for 7 days')
    })

    it('gives every sidebar row its title and, under it, when and how long', async () => {
      answers[`${API}.conversations`] = listing(false)
      const { el } = await mount(AssistantSidebar)
      await flush()
      const row = el.querySelector('[data-conversation="CONV-7"]')
      expect(row.textContent).toContain('Compras FixCell')
      expect(
        row.querySelector('[data-testid="assistant-sidebar-stamp"]')
          .textContent,
      ).toContain('4 messages')
    })
  })

  describe('«Abierto»', () => {
    it('lists chat captures with a way back into their review', async () => {
      work = { captures: [capture], proposals: [proposal], count: 2 }
      await showView('open')
      const { el } = await mount(AssistantOpenWork)
      const link = el.querySelector(`[data-captura="${capture.name}"]`)
      expect(link.getAttribute('href')).toBe(
        `/gastos/captura/${capture.name}?return_to=/crm/compras`,
      )
      expect(link.textContent).toContain('from the chat')
      expect(
        el.querySelector(`[data-accion="${proposal.name}"]`).textContent,
      ).toContain('Crear Seguimiento para AARON')
    })

    it('applies a proposal on the second tap and keeps its receipt on top', async () => {
      work = { captures: [], proposals: [proposal], count: 1 }
      await showView('open')
      answers[`${ACTIONS_API}.aplicar`] = () => {
        work = { captures: [], proposals: [], count: 0 }
        return { recibo: '✅ Seguimiento creado' }
      }
      await applyProposal(proposal.name)
      expect(calls(`${ACTIONS_API}.aplicar`)).toHaveLength(0)
      expect(sessions.proposals[proposal.name]).toBe('confirm')
      await applyProposal(proposal.name)
      expect(calls(`${ACTIONS_API}.aplicar`)[0][1]).toEqual({
        accion: proposal.name,
      })
      expect(sessions.receipts[proposal.name]).toEqual({
        summary: proposal.summary,
        text: '✅ Seguimiento creado',
      })
      expect(sessions.work.count).toBe(0)
      expect(sessions.proposals).toEqual({})
    })

    it('declines a proposal at once, and a refusal brings it back with the reason', async () => {
      work = { captures: [], proposals: [proposal], count: 1 }
      await showView('open')
      let answerReject
      answers[`${ACTIONS_API}.rechazar`] = () =>
        new Promise((resolve, reject) => (answerReject = { resolve, reject }))
      const declined = rejectProposal(proposal.name)
      // out of the tray with its receipt before the server answers
      expect(sessions.work.proposals).toEqual([])
      expect(sessions.work.count).toBe(0)
      expect(sessions.receipts[proposal.name].text).toBe('Not applied.')
      await flush()
      expect(calls(`${ACTIONS_API}.rechazar`)[0][1]).toEqual({
        accion: proposal.name,
      })
      answerReject.resolve({ recibo: '⊘ crear_pendiente: no se aplicó nada.' })
      await declined
      // the receipt never shows the tool's stored name
      expect(sessions.receipts[proposal.name].text).toBe('Not applied.')
      expect(calls(`${API}.open_work`)).toHaveLength(1)

      _resetSessions()
      work = { captures: [], proposals: [proposal], count: 1 }
      await showView('open')
      const { el, app } = await mount(AssistantOpenWork)
      el.querySelector(
        `[data-accion="${proposal.name}"] [data-testid="accion-reject"]`,
      ).click()
      expect(sessions.work.proposals).toEqual([])
      await flush()
      expect(el.querySelector(`[data-accion="${proposal.name}"]`)).toBeNull()
      answerReject.reject(
        Object.assign(new Error('Esta acción ya no está en Propuesta.'), {
          status: 417,
        }),
      )
      await flush()
      expect(sessions.work.proposals.map((p) => p.name)).toEqual([
        proposal.name,
      ])
      expect(sessions.receipts[proposal.name]).toBeUndefined()
      expect(sessions.error).toContain('ya no está en Propuesta')
      // the reason is said under the proposal that came back, once
      expect(
        el.querySelector(`[data-accion="${proposal.name}"] [role="alert"]`)
          .textContent,
      ).toContain('ya no está en Propuesta')
      expect(el.querySelectorAll('[role="alert"]')).toHaveLength(1)
      app.unmount()
    })

    it('an applied proposal shows «Aplicando…» until the receipt, and the tray is read once after', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      work = { captures: [], proposals: [proposal], count: 1 }
      await showView('open')
      let receipt
      answers[`${ACTIONS_API}.aplicar`] = () =>
        new Promise((resolve) => (receipt = resolve))
      await applyProposal(proposal.name)
      const applying = applyProposal(proposal.name)
      await flush()
      // a change of the shop's records never claims it is done before doco
      expect(sessions.proposals[proposal.name]).toBe('applying')
      expect(sessions.work.proposals).toHaveLength(1)
      receipt({ recibo: '✅ Seguimiento creado' })
      await applying
      expect(sessions.work.proposals).toEqual([])
      expect(sessions.receipts[proposal.name].text).toBe(
        '✅ Seguimiento creado',
      )
      expect(calls(`${API}.open_work`)).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(SETTLE_MS)
      expect(calls(`${API}.open_work`)).toHaveLength(2)
      vi.useRealTimers()
    })
  })

  describe('the header', () => {
    it('says on the conversations button that work waits, and «Abierto» leads the list', async () => {
      work = { captures: [capture], proposals: [proposal], count: 2 }
      assistant.open = true
      answers[`${API}.conversations`] = () => ({
        available: true,
        conversations: [],
        archived: 0,
      })
      const { el } = await mount(AssistantHeader)
      // the header keeps one row: no «Abierto» of its own, a dot instead
      expect(el.querySelector('[data-testid="assistant-open-work"]')).toBeNull()
      const list = el.querySelector('[data-testid="assistant-conversations"]')
      expect(list.getAttribute('aria-label')).toBe(
        'Conversations, Open work (2)',
      )
      expect(
        el.querySelector('[data-testid="assistant-waiting"]'),
      ).not.toBeNull()
      list.click()
      await flush()
      expect(sessions.view).toBe('list')
      expect(calls(`${API}.conversations`)).toHaveLength(1)
      const { el: listEl } = await mount(AssistantConversations)
      const open = listEl.querySelector('[data-testid="assistant-open-work"]')
      expect(open.getAttribute('aria-label')).toBe('Open work (2)')
      expect(open.textContent).toContain('2')
      open.click()
      await flush()
      expect(sessions.view).toBe('open')
      // back from «Abierto» returns to the list, and from the list to the chat
      el.querySelector('[data-testid="assistant-back"]').click()
      await flush()
      expect(sessions.view).toBe('list')
      el.querySelector('[data-testid="assistant-back"]').click()
      await flush()
      expect(sessions.view).toBe('chat')
      // a door that opens the sheet with a question brings the chat back
      sessions.view = 'open'
      assistant.focus += 1
      await flush()
      expect(sessions.view).toBe('chat')
    })
  })
})
