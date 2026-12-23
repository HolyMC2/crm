import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  _resetActivity,
  durationText,
  liveTurn,
  onActivity,
  onUsage,
  shuffledPhrases,
  stepsOf,
  thinkingPhrases,
  work,
} from '@/components/assistant/assistantActivity'
import {
  _resetAssistant,
  answerCard,
  assistant,
  attachFiles,
  HEAL_MS,
  loadHistory,
  onActivityEvent,
  onMessage,
  removeAttachment,
  restoreConversation,
  retireConversation,
  retry,
  send,
  takeAttachments,
} from '@/components/assistant/useAssistant'
import AssistantLog from '@/components/assistant/AssistantLog.vue'
import AssistantComposer from '@/components/assistant/AssistantComposer.vue'
import {
  ASSISTANT_FILE_ACCEPT,
  ASSISTANT_MAX_FILES,
  canSendDraft,
  draggingFiles,
  fileSizeText,
  isImageFile,
  pastedFiles,
} from '@/components/assistant/assistantFiles'
import {
  cardOf,
  choiceFor,
  codeLine,
  createFields,
  draftFrom,
  leadOf,
  lineFigures,
  matchFacts,
  progressText,
  resultOf,
} from '@/components/assistant/decisionCards'
import {
  isProgress,
  mergeHistory,
  normalizeRow,
} from '@/components/assistant/assistantText'
import DecisionCard from '@/components/assistant/DecisionCard.vue'

const mocks = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('frappe-ui', () => ({ call: mocks.call }))

describe('assistantActivity', () => {
  const API = 'doco.docoutils.assistant.shell_api'

  const CHAT = 'desk:ana@tienda.mx'

  // doco assistant/activity.py's payload, as the built-in engine sends it
  function event(seq, phase, status = 'running', extra = {}) {
    return {
      chat_id: CHAT,
      turn_id: 'T1',
      run_id: 'T1',
      client_id: 'shell-1',
      seq,
      phase,
      status,
      tool: null,
      detail: null,
      elapsed_ms: 0,
      ...extra,
    }
  }

  // a question answered with one read: route, model round, tool, closing round
  const BUILT_IN = [
    event(1, 'preparing', 'running', { elapsed_ms: 0 }),
    event(2, 'model', 'running', { elapsed_ms: 200 }),
    event(3, 'model', 'completed', {
      elapsed_ms: 1400,
      stage_elapsed_ms: 1200,
    }),
    event(4, 'tool', 'running', {
      elapsed_ms: 1410,
      tool: 'query_records',
      detail: 'Busco en el sistema',
    }),
    event(5, 'tool', 'completed', {
      elapsed_ms: 2210,
      stage_elapsed_ms: 800,
      tool: 'query_records',
      detail: 'Busco en el sistema',
    }),
    event(6, 'model', 'running', { elapsed_ms: 2220 }),
    event(7, 'model', 'completed', {
      elapsed_ms: 4020,
      stage_elapsed_ms: 1800,
    }),
    event(8, 'completed', 'completed', { elapsed_ms: 4100 }),
  ]

  beforeEach(() => {
    _resetAssistant()
    _resetActivity()
    mocks.call.mockReset()
    mocks.call.mockImplementation((method) => {
      if (method === `${API}.status`)
        return Promise.resolve({ enabled: true, chat_id: CHAT })
      if (method === `${API}.history`) return Promise.resolve([])
      if (method === `${API}.activity`)
        return Promise.resolve({ chat_id: CHAT, events: BUILT_IN })
      return Promise.resolve({ ok: true })
    })
    assistant.status = { enabled: true, chat_id: CHAT }
    sessionStorage.clear()
  })

  function mount(component, props) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:p(.*)*', component: { render: () => null } }],
    })
    const app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(el)
    return { el, app }
  }

  describe('the steps of a turn', () => {
    it('reads the built-in engine as question, thinking, the tool, the answer', () => {
      BUILT_IN.forEach(onActivity)
      const out = stepsOf(work.turns.T1)
      expect(out.ended).toBe(true)
      expect(out.failed).toBe(false)
      expect(out.total).toBe(4100)
      expect(
        out.steps.map((s) => [s.kind, s.tool, s.answer, s.end - s.start]),
      ).toEqual([
        ['prepare', '', false, 200],
        ['model', '', false, 1200],
        ['tool', 'query_records', false, 800],
        ['model', '', true, 1800],
      ])
      expect(out.steps[2].detail).toBe('Busco en el sistema')
    })

    it("fills the harness engine's silences with the model's own rounds", () => {
      // the harness reports only its tool calls: the gaps are the model thinking
      ;[
        event(1, 'preparing', 'running', { elapsed_ms: 0 }),
        event(2, 'tool', 'running', { elapsed_ms: 2000, tool: 'buscar' }),
        event(3, 'tool', 'completed', { elapsed_ms: 2500, tool: 'buscar' }),
        event(4, 'tool', 'running', { elapsed_ms: 4000, tool: 'get_doc' }),
        event(5, 'tool', 'failed', { elapsed_ms: 4300, tool: 'get_doc' }),
      ].forEach(onActivity)
      let out = stepsOf(work.turns.T1)
      expect(out.ended).toBe(false)
      expect(out.steps.map((s) => [s.kind, s.tool, s.end])).toEqual([
        ['prepare', '', 2000],
        ['tool', 'buscar', 2500],
        ['model', '', 4000],
        ['tool', 'get_doc', 4300],
        // still running: the model reads what the tool said
        ['model', '', null],
      ])
      expect(out.steps[3].failed).toBe(true)
      onActivity(event(6, 'completed', 'completed', { elapsed_ms: 7000 }))
      out = stepsOf(work.turns.T1)
      expect(out.steps.at(-1)).toMatchObject({
        kind: 'model',
        start: 4300,
        end: 7000,
        answer: true,
      })
    })

    it('keeps each step once, in order, and drops what does not read as one', () => {
      onActivity(BUILT_IN[3])
      onActivity(BUILT_IN[0])
      onActivity(BUILT_IN[3])
      onActivity({ ...BUILT_IN[1], phase: 'reasoning' })
      onActivity({ ...BUILT_IN[1], seq: 0 })
      onActivity({ ...BUILT_IN[1], turn_id: '', run_id: '' })
      onActivity(event(9, 'tool', 'running', { tool: 'rm -rf /' }))
      expect(work.turns.T1.events.map((e) => e.seq)).toEqual([1, 4, 9])
      expect(work.turns.T1.events.at(-1).tool).toBe('')
      expect(work.turns.T1.clientId).toBe('shell-1')
    })

    it('follows the newest turn only while it runs', () => {
      BUILT_IN.forEach(onActivity)
      expect(liveTurn()).toBe(null)
      onActivity({ ...BUILT_IN[0], turn_id: 'T2', run_id: 'T2' })
      expect(liveTurn().id).toBe('T2')
    })

    it("keeps a turn's receipt by its turn", () => {
      onUsage({ mid: 'm1', turn_id: 'T1', usage: { turn_id: 'T1', calls: 2 } })
      onUsage({ mid: 'm2', turn_id: 'T2' })
      expect(work.usage).toEqual({ T1: { turn_id: 'T1', calls: 2 } })
    })
  })

  describe('the words and the clock', () => {
    it("speaks the person's language, in a new order each turn", () => {
      expect(thinkingPhrases('es-MX')).toContain('Muelleando')
      expect(thinkingPhrases('es')).toContain('Atando cabos')
      expect(thinkingPhrases('en')).toContain('Docking')
      expect(thinkingPhrases('')).toContain('Docking')
      const order = shuffledPhrases('es', () => 0)
      expect([...order].sort()).toEqual([...thinkingPhrases('es')].sort())
      expect(order).not.toEqual(thinkingPhrases('es'))
    })

    it('says a step’s time the way a stopwatch would', () => {
      expect(durationText(800, 'en')).toBe('0.8 s')
      expect(durationText(3400, 'en')).toBe('3.4 s')
      expect(durationText(3400, 'es-MX')).toBe('3.4 s')
      expect(durationText(12400, 'en')).toBe('12 s')
      expect(durationText(65000, 'en')).toBe('1 min 5 s')
      expect(durationText(120000, 'en')).toBe('2 min')
    })
  })

  describe('the conversation shows the work', () => {
    it('starts at 0 s when its tick is older than its start', async () => {
      let at = Date.now()
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => (at += 5))
      assistant.loaded = true
      assistant.thinking = true
      const { el, app } = mount(AssistantLog, {})
      await nextTick()
      const line = el.querySelector('[data-testid="assistant-thinking"]')
      const said = line.textContent
      clock.mockRestore()
      app.unmount()
      expect(said).toContain('…0 s')
    })

    it('thinks in made-up words, then unfolds the real steps on a tap', async () => {
      assistant.loaded = true
      assistant.thinking = true
      const { el, app } = mount(AssistantLog, {})
      await nextTick()
      const line = el.querySelector('[data-testid="assistant-thinking"]')
      const phrase = line.querySelector('[data-testid="assistant-phrase"]')
      expect(thinkingPhrases('en').map((p) => `${p}…`)).toContain(
        phrase.textContent,
      )
      expect(line.textContent).toContain('0 s')
      const toggle = line.querySelector('[data-testid="assistant-work-toggle"]')
      expect(toggle.getAttribute('aria-expanded')).toBe('false')
      expect(toggle.getAttribute('aria-label')).toBe(
        'See how Muelle is working',
      )
      BUILT_IN.slice(0, 5).forEach(onActivityEvent)
      toggle.click()
      await nextTick()
      expect(toggle.getAttribute('aria-expanded')).toBe('true')
      const steps = [
        ...el.querySelectorAll('[data-testid="assistant-steps"] li'),
      ]
      expect(steps.map((li) => li.dataset.state)).toEqual([
        'done',
        'done',
        'done',
        'running',
      ])
      expect(steps[2].textContent).toContain('Busco en el sistema')
      expect(steps[2].querySelector('code').textContent).toBe('query_records')
      expect(steps[3].textContent).toContain('Thinking about the next step')

      // the answer lands: the line goes, the turn's summary heads the answer,
      // folded so the answer reads first; a tap shows how it got there
      BUILT_IN.slice(5).forEach(onActivityEvent)
      onMessage({
        chat_id: CHAT,
        mid: 'm1',
        turn_id: 'T1',
        text: 'Ana debe $775.',
        buttons: [],
      })
      await nextTick()
      expect(el.querySelector('[data-testid="assistant-thinking"]')).toBe(null)
      const summary = el.querySelector('[data-testid="assistant-work"]')
      expect(summary.textContent).toContain('Worked for 4.1 s in 4 steps')
      expect(summary.querySelector('[data-testid="assistant-steps"]')).toBe(
        null,
      )
      expect(el.textContent).toContain('Ana debe $775.')
      summary.querySelector('button').click()
      await nextTick()
      expect(summary.textContent).toContain('Writing the answer')
      app.unmount()
    })

    it('reads an answer from history with its receipt, and only once per turn', async () => {
      assistant.loaded = true
      assistant.messages = [
        { id: 'q', role: 'user', text: '¿Qué debe Ana?' },
        {
          id: 'm1',
          mid: 'm1',
          role: 'bot',
          text: 'Ana debe $775.',
          turnId: 'T9',
          usage: {
            turn_id: 'T9',
            calls: 3,
            total_tokens: 12400,
            complete: true,
            latency_ms: 6400,
          },
        },
        { id: 'm2', mid: 'm2', role: 'bot', text: 'Algo más.', turnId: 'T9' },
      ]
      const { el, app } = mount(AssistantLog, {})
      await nextTick()
      const summaries = el.querySelectorAll('[data-testid="assistant-work"]')
      expect(summaries).toHaveLength(1)
      expect(summaries[0].textContent).toContain('Worked for 6.4 s')
      summaries[0].querySelector('button').click()
      await nextTick()
      expect(
        el.querySelector('[data-testid="assistant-usage"]').textContent,
      ).toContain('3 model calls, 12,400 tokens')
      app.unmount()
    })

    it('unfolds a reloaded answer from the steps kept in its receipt', async () => {
      assistant.loaded = true
      assistant.messages = [
        { id: 'q', role: 'user', text: '¿Qué debe Ana?' },
        {
          id: 'm1',
          mid: 'm1',
          role: 'bot',
          text: 'Ana debe $775.',
          turnId: 'T9',
          // the 6-hour activity cache has none of T9: only the receipt does
          usage: {
            turn_id: 'T9',
            calls: 2,
            total_tokens: 800,
            complete: true,
            latency_ms: 4200,
            steps: [
              { seq: 1, phase: 'preparing', status: 'running', elapsed_ms: 0 },
              {
                seq: 2,
                phase: 'tool',
                status: 'running',
                tool: 'query_business',
                detail: 'Revisando las ventas',
                elapsed_ms: 900,
              },
              {
                seq: 3,
                phase: 'tool',
                status: 'completed',
                tool: 'query_business',
                elapsed_ms: 1800,
                stage_elapsed_ms: 1200,
              },
              {
                seq: 4,
                phase: 'completed',
                status: 'completed',
                elapsed_ms: 4200,
              },
            ],
          },
        },
      ]
      const { el, app } = mount(AssistantLog, {})
      await nextTick()
      const summary = el.querySelector('[data-testid="assistant-work"]')
      expect(summary.textContent).toContain('Worked for 4.2 s')
      expect(work.turns.T9).toBeUndefined()
      summary.querySelector('button').click()
      await nextTick()
      const steps = el.querySelector('[data-testid="assistant-steps"]')
      expect(steps.textContent).toContain('Revisando las ventas')
      expect(steps.textContent).toContain('query_business')
      app.unmount()
    })

    it('brings back a step the socket lost, once, and waits for one that is only late', async () => {
      vi.useFakeTimers()
      try {
        const asked = () =>
          mocks.call.mock.calls.filter(([m]) => m === `${API}.activity`).length
        // late: seq 2 first, seq 1 right after; nothing is fetched
        onActivityEvent(BUILT_IN[1])
        onActivityEvent(BUILT_IN[0])
        await vi.advanceTimersByTimeAsync(HEAL_MS + 10)
        expect(asked()).toBe(0)
        // lost: the turn's first step never comes; the snapshot fills it in
        onActivityEvent({ ...BUILT_IN[1], turn_id: 'T5' })
        onActivityEvent({ ...BUILT_IN[2], turn_id: 'T5' })
        mocks.call.mockImplementationOnce(() =>
          Promise.resolve({
            chat_id: CHAT,
            events: BUILT_IN.slice(0, 3).map((e) => ({ ...e, turn_id: 'T5' })),
          }),
        )
        await vi.advanceTimersByTimeAsync(HEAL_MS + 10)
        expect(asked()).toBe(1)
        expect(work.turns.T5.events.map((e) => e.seq)).toEqual([1, 2, 3])
        expect(stepsOf(work.turns.T5).steps[0].kind).toBe('prepare')
      } finally {
        vi.useRealTimers()
      }
    })

    it('backfills the latest steps on open and forgets them with the conversation', async () => {
      await loadHistory()
      await vi.waitFor(() => expect(work.turns.T1?.events).toHaveLength(8))
      expect(mocks.call).toHaveBeenCalledWith(`${API}.activity`)
      assistant.messages = [{ id: 'shell-1', role: 'user', text: '¿Qué debe?' }]
      const before = retireConversation()
      expect(work.turns).toEqual({})
      // a late step of the question that ended never lands in the new conversation
      onActivityEvent({ ...BUILT_IN[0], turn_id: 'T3' })
      expect(work.turns.T3).toBeUndefined()
      restoreConversation(before)
      expect(Object.keys(work.turns)).toEqual(['T1'])
      // another person's steps never land here
      onActivityEvent({
        ...BUILT_IN[0],
        chat_id: 'desk:otro@tienda.mx',
        turn_id: 'X',
      })
      expect(work.turns.X).toBeUndefined()
    })
  })
})

describe('assistantComposer', () => {
  let restoreTranslate
  beforeAll(() => {
    restoreTranslate = globalThis.__
    globalThis.__ = (text) => text
  })
  afterAll(() => {
    globalThis.__ = restoreTranslate
  })

  const SAY = 'doco.docoutils.assistant.shell_api.say'

  function mount() {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp({ render: () => h(AssistantComposer) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    return { el, app }
  }

  function flush() {
    return new Promise((resolve) => setTimeout(resolve, 0))
  }

  // A paste or a drag as the browser fires it on the assistant: an event that
  // bubbles and carries its files (and its text) like a ClipboardEvent's
  // clipboardData or a DragEvent's dataTransfer.
  function fire(target, type, { files = [], text = '' } = {}) {
    const event = new Event(type, { bubbles: true, cancelable: true })
    const data = {
      files,
      types: [
        ...(text ? ['text/plain'] : []),
        ...(files.length ? ['Files'] : []),
      ],
      getData: (kind) => (kind === 'text/plain' ? text : ''),
      dropEffect: 'none',
    }
    Object.defineProperty(
      event,
      type === 'paste' ? 'clipboardData' : 'dataTransfer',
      {
        value: data,
      },
    )
    target.dispatchEvent(event)
    return event
  }

  function shot(name = 'image.png') {
    return new File(['png'], name, { type: 'image/png' })
  }

  // the composer inside an assistant layer (the dock, the sheet, the workspace)
  function mountInLayer() {
    const layer = document.createElement('section')
    layer.dataset.shellLayer = 'assistant'
    const log = document.createElement('button')
    layer.appendChild(log)
    const el = document.createElement('div')
    layer.appendChild(el)
    document.body.appendChild(layer)
    const app = createApp({ render: () => h(AssistantComposer) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    return { el: layer, app, log }
  }

  describe('the composer', () => {
    let mounted

    beforeEach(() => {
      _resetAssistant()
      mocks.call.mockReset()
      mocks.call.mockResolvedValue({ ok: true })
    })

    afterEach(() => {
      mounted?.app.unmount()
      mounted?.el.remove()
      mounted = null
      vi.unstubAllGlobals()
    })

    it('takes the photo, PDF and XML types the Desk takes, for the owner', () => {
      assistant.status = { enabled: true, can_attach: true }
      mounted = mount()
      const picker = mounted.el.querySelector('[data-testid="assistant-file"]')
      expect(picker.getAttribute('accept')).toContain('image/*')
      expect(picker.getAttribute('accept')).toContain('.xml')
      expect(picker.getAttribute('accept')).toContain('.xlsx')
      // the phone's gallery lets the owner pick several photos at once
      expect(picker.multiple).toBe(true)

      const pick = vi.spyOn(picker, 'click').mockImplementation(() => {})
      mounted.el.querySelector('[data-testid="assistant-attach"]').click()

      expect(pick).toHaveBeenCalledTimes(1)
      expect(assistant.error).toBe('')
    })

    it('tells someone who may not attach why the clip does nothing, and what to do', () => {
      assistant.status = { enabled: true, can_attach: false }
      mounted = mount()
      const picker = mounted.el.querySelector('[data-testid="assistant-file"]')
      const pick = vi.spyOn(picker, 'click').mockImplementation(() => {})

      mounted.el.querySelector('[data-testid="assistant-attach"]').click()

      expect(pick).not.toHaveBeenCalled()
      expect(assistant.error).toMatch(/Only the owner can send files/)
      expect(assistant.error).toMatch(/Type what the file says/)
    })

    it('keeps send off until there is a note or a file', async () => {
      assistant.status = { enabled: true, can_attach: true }
      mounted = mount()
      const send = mounted.el.querySelector('[data-testid="assistant-send"]')
      expect(send.disabled).toBe(true)

      attachFiles([new File(['x'], 'print.jpg', { type: 'image/jpeg' })])
      await nextTick()

      expect(send.disabled).toBe(false)
      expect(
        mounted.el.querySelector('[data-testid="assistant-attachment"]'),
      ).not.toBeNull()
    })

    it('shows each picked file and takes one off with its ×', async () => {
      assistant.status = { enabled: true, can_attach: true }
      mounted = mount()
      attachFiles([
        new File(['x'], 'pedido.jpg', { type: 'image/jpeg' }),
        new File(['y'], 'envio.jpg', { type: 'image/jpeg' }),
        new File(['z'], 'pago.pdf', { type: 'application/pdf' }),
      ])
      await nextTick()

      const chips = () =>
        Array.from(
          mounted.el.querySelectorAll('[data-testid="assistant-attachment"]'),
        ).map((chip) => chip.getAttribute('title'))
      expect(chips()).toEqual(['pedido.jpg', 'envio.jpg', 'pago.pdf'])

      mounted.el
        .querySelectorAll('[data-testid="assistant-attachment-remove"]')[1]
        .click()
      await nextTick()
      expect(chips()).toEqual(['pedido.jpg', 'pago.pdf'])
    })

    it('with five files waiting, «+» says a message is full instead of opening the picker', async () => {
      assistant.status = { enabled: true, can_attach: true }
      mounted = mount()
      attachFiles(
        Array.from({ length: 5 }, (_, i) => new File(['x'], `f${i}.jpg`)),
      )
      await nextTick()
      const picker = mounted.el.querySelector('[data-testid="assistant-file"]')
      const pick = vi.spyOn(picker, 'click').mockImplementation(() => {})

      mounted.el.querySelector('[data-testid="assistant-attach"]').click()

      expect(pick).not.toHaveBeenCalled()
      expect(assistant.error).toMatch(/A message takes up to/)
    })

    it('a pasted screenshot waits in the composer with the note, not sent yet', async () => {
      URL.createObjectURL = vi.fn(() => 'blob:shot')
      assistant.status = { enabled: true, can_attach: true }
      mounted = mount()
      assistant.draft = 'Este es el error'
      const input = mounted.el.querySelector('[data-testid="assistant-input"]')

      const event = fire(input, 'paste', { files: [shot()] })
      await nextTick()

      expect(event.defaultPrevented).toBe(true)
      expect(assistant.attachments.map((f) => f.name)).toEqual(['image.png'])
      expect(assistant.draft).toBe('Este es el error')
      expect(mocks.call).not.toHaveBeenCalled()
      expect(
        mounted.el.querySelector('[data-testid="assistant-attachment"]'),
      ).not.toBeNull()
    })

    it('several pastes add up, as several picks do', async () => {
      URL.createObjectURL = vi.fn(() => 'blob:shot')
      assistant.status = { enabled: true, can_attach: true }
      mounted = mount()
      const input = mounted.el.querySelector('[data-testid="assistant-input"]')
      fire(input, 'paste', { files: [shot('a.png')] })
      fire(input, 'paste', { files: [shot('b.png')] })
      expect(assistant.attachments.map((f) => f.name)).toEqual([
        'a.png',
        'b.png',
      ])
    })

    it('text pastes as text, and cells copied with their picture stay text', () => {
      assistant.status = { enabled: true, can_attach: true }
      mounted = mount()
      const input = mounted.el.querySelector('[data-testid="assistant-input"]')

      expect(fire(input, 'paste', { text: 'hola' }).defaultPrevented).toBe(
        false,
      )
      expect(
        fire(input, 'paste', { files: [shot()], text: 'Pantalla\t450' })
          .defaultPrevented,
      ).toBe(false)
      expect(assistant.attachments).toEqual([])
    })

    it("a paste on the conversation above also attaches, a card's own field keeps its paste", () => {
      URL.createObjectURL = vi.fn(() => 'blob:shot')
      assistant.status = { enabled: true, can_attach: true }
      mounted = mountInLayer()
      fire(mounted.log, 'paste', { files: [shot()] })
      expect(assistant.attachments).toHaveLength(1)

      const field = document.createElement('input')
      mounted.el.appendChild(field)
      expect(fire(field, 'paste', { files: [shot()] }).defaultPrevented).toBe(
        false,
      )
      expect(assistant.attachments).toHaveLength(1)
    })

    it('a screenshot pasted by someone without the clip gets the reason, not an upload', () => {
      assistant.status = { enabled: true, can_attach: false }
      mounted = mount()
      const input = mounted.el.querySelector('[data-testid="assistant-input"]')

      expect(fire(input, 'paste', { files: [shot()] }).defaultPrevented).toBe(
        true,
      )
      expect(assistant.attachments).toEqual([])
      expect(assistant.error).toMatch(/Only the owner can send files/)
    })

    it('files dropped anywhere on the assistant wait in the composer', async () => {
      URL.createObjectURL = vi.fn(() => 'blob:x')
      assistant.status = { enabled: true, can_attach: true }
      mounted = mountInLayer()
      const files = [
        shot('pedido.png'),
        new File(['%PDF'], 'factura.pdf', { type: 'application/pdf' }),
      ]

      fire(mounted.log, 'dragenter', { files })
      await nextTick()
      expect(
        mounted.el.querySelector('[data-testid="assistant-drop"]'),
      ).not.toBeNull()
      expect(fire(mounted.log, 'dragover', { files }).defaultPrevented).toBe(
        true,
      )

      const drop = fire(mounted.log, 'drop', { files })
      await nextTick()

      expect(drop.defaultPrevented).toBe(true)
      expect(assistant.attachments.map((f) => f.name)).toEqual([
        'pedido.png',
        'factura.pdf',
      ])
      expect(
        mounted.el.querySelector('[data-testid="assistant-drop"]'),
      ).toBeNull()
    })

    it('a drag that leaves takes its promise with it', async () => {
      assistant.status = { enabled: true, can_attach: true }
      mounted = mountInLayer()
      const files = [shot()]
      fire(mounted.log, 'dragenter', { files })
      fire(mounted.el, 'dragenter', { files })
      fire(mounted.log, 'dragleave', { files })
      await nextTick()
      expect(
        mounted.el.querySelector('[data-testid="assistant-drop"]'),
      ).not.toBeNull()
      fire(mounted.el, 'dragleave', { files })
      await nextTick()
      expect(
        mounted.el.querySelector('[data-testid="assistant-drop"]'),
      ).toBeNull()
    })

    it('a drop from someone without the clip makes no promise and says why', async () => {
      assistant.status = { enabled: true, can_attach: false }
      mounted = mountInLayer()
      const files = [shot()]
      fire(mounted.log, 'dragenter', { files })
      await nextTick()
      expect(
        mounted.el.querySelector('[data-testid="assistant-drop"]'),
      ).toBeNull()

      expect(fire(mounted.log, 'drop', { files }).defaultPrevented).toBe(true)
      expect(assistant.attachments).toEqual([])
      expect(assistant.error).toMatch(/Only the owner can send files/)
    })

    it('sends the picked files with the note in one message and clears the composer', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_, init) => {
          const name = init.body.get('file').name
          return {
            ok: true,
            json: async () => ({
              message: {
                name: `F-${name}`,
                file_url: `/private/files/${name}`,
              },
            }),
          }
        }),
      )
      assistant.status = { enabled: true, can_attach: true }
      mounted = mount()
      attachFiles([
        new File(['<cfdi/>'], 'factura.xml', { type: 'text/xml' }),
        new File(['x'], 'ticket.jpg', { type: 'image/jpeg' }),
      ])
      assistant.draft = 'Regístrala como gasto'
      await nextTick()

      mounted.el.querySelector('[data-testid="assistant-send"]').click()
      await flush()
      await flush()

      expect(fetch).toHaveBeenCalledTimes(2)
      const says = mocks.call.mock.calls.filter(([method]) => method === SAY)
      expect(says).toHaveLength(1)
      expect(says[0][1].text).toBe('Regístrala como gasto')
      expect(JSON.parse(says[0][1].attachments).map((f) => f.file_id)).toEqual([
        'F-factura.xml',
        'F-ticket.jpg',
      ])
      expect(assistant.draft).toBe('')
      expect(assistant.attachments).toEqual([])
    })
  })
})

describe('assistantFiles', () => {
  let restoreTranslate
  beforeAll(() => {
    restoreTranslate = globalThis.__
    globalThis.__ = (text) => text
  })
  afterAll(() => {
    globalThis.__ = restoreTranslate
  })

  const SAY = 'doco.docoutils.assistant.shell_api.say'

  const UPLOAD = '/api/method/upload_file'

  function picture(name = 'print.jpg') {
    return new File(['pixels'], name, { type: 'image/jpeg' })
  }

  function picked(name = 'print.jpg') {
    return { blob: picture(name), name, size: 6, type: 'image/jpeg' }
  }

  // upload_file answers with the File: its name and its private url
  function uploaded(name = 'print.jpg') {
    return {
      ok: true,
      json: async () => ({
        message: { name: `F-${name}`, file_url: `/private/files/${name}` },
      }),
    }
  }

  function uploadFor(init) {
    return uploaded(init.body.get('file').name)
  }

  function sayCalls() {
    return mocks.call.mock.calls
      .filter(([method]) => method === SAY)
      .map(([, args]) => args)
  }

  function sentFiles(args) {
    return JSON.parse(args.attachments)
  }

  describe('assistant file rules', () => {
    it('offers every file the assistant reads, by type and by extension', () => {
      const types = ASSISTANT_FILE_ACCEPT.split(',')
      for (const type of [
        'image/*',
        'application/pdf',
        '.pdf',
        'text/xml',
        '.xml',
        // a supplier's packing list or price list in Excel
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        '.xlsx',
        '.xls',
        '.ods',
        '.csv',
        '.docx',
        'text/plain',
        '.ips',
      ])
        expect(types).toContain(type)
    })

    it('tells photos from documents', () => {
      expect(isImageFile({ type: 'image/png' })).toBe(true)
      expect(isImageFile({ type: 'application/pdf' })).toBe(false)
      expect(isImageFile(null)).toBe(false)
    })

    it('shows sizes the way a phone does', () => {
      expect(fileSizeText(340 * 1024)).toBe('340 KB')
      expect(fileSizeText(2.4 * 1024 * 1024)).toBe('2.4 MB')
    })

    it('sends a note, files, or both, and never an empty message', () => {
      expect(canSendDraft('   ', [])).toBe(false)
      expect(canSendDraft('¿Qué formato es?', [])).toBe(true)
      expect(canSendDraft('', [{ name: 'print.jpg' }])).toBe(true)
    })

    it('takes up to five files in one message, as the Desk composer does', () => {
      expect(ASSISTANT_MAX_FILES).toBe(5)
    })
  })

  // what a paste event carries: its files and its text by type
  function clipboard({ files = [], text = {}, items } = {}) {
    return {
      files,
      items,
      types: [...Object.keys(text), ...(files.length ? ['Files'] : [])],
      getData: (type) => text[type] || '',
    }
  }

  describe('what a paste brings', () => {
    const shot = () => new File(['png'], 'image.png', { type: 'image/png' })

    it('a screenshot is a file', () => {
      const file = shot()
      expect(pastedFiles(clipboard({ files: [file] }))).toEqual([file])
    })

    it('«Copy image» from a page is a file, with its markup or its address beside it', () => {
      const file = shot()
      expect(
        pastedFiles(
          clipboard({
            files: [file],
            text: { 'text/html': '<img src="https://x.test/a.png">' },
          }),
        ),
      ).toEqual([file])
      expect(
        pastedFiles(
          clipboard({
            files: [file],
            text: { 'text/plain': 'https://x.test/a.png' },
          }),
        ),
      ).toEqual([file])
    })

    it('files copied in the file manager are files, even with their paths as text', () => {
      const pdf = new File(['%PDF'], 'factura.pdf', { type: 'application/pdf' })
      const photo = new File(['jpg'], 'ticket.jpg', { type: 'image/jpeg' })
      expect(
        pastedFiles(
          clipboard({
            files: [pdf, photo],
            text: {
              'text/plain': '/home/ana/factura.pdf\n/home/ana/ticket.jpg',
            },
          }),
        ),
      ).toEqual([pdf, photo])
      expect(
        pastedFiles(
          clipboard({
            files: [photo],
            text: { 'text/plain': 'file:///home/ana/ticket.jpg' },
          }),
        ),
      ).toEqual([photo])
    })

    it('cells copied from a spreadsheet paste as text, not as their picture', () => {
      expect(
        pastedFiles(
          clipboard({
            files: [shot()],
            text: { 'text/plain': 'Pantalla\t450\nBatería\t300' },
          }),
        ),
      ).toEqual([])
    })

    it('plain text is text', () => {
      expect(
        pastedFiles(clipboard({ text: { 'text/plain': 'hola' } })),
      ).toEqual([])
      expect(pastedFiles(null)).toEqual([])
    })

    it('reads the items when a browser lists the picture only there', () => {
      const file = shot()
      const items = [
        { kind: 'string', getAsFile: () => null },
        { kind: 'file', getAsFile: () => file },
      ]
      expect(pastedFiles(clipboard({ items }))).toEqual([file])
    })

    it('tells a drag of files from a drag of text', () => {
      expect(draggingFiles({ types: ['Files'] })).toBe(true)
      expect(draggingFiles({ types: ['text/plain'] })).toBe(false)
      expect(draggingFiles(null)).toBe(false)
    })
  })

  describe('file messages', () => {
    beforeEach(() => {
      _resetAssistant()
      mocks.call.mockReset()
      mocks.call.mockResolvedValue({ ok: true })
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => uploaded()),
      )
    })

    afterEach(() => {
      vi.unstubAllGlobals()
    })

    it('uploads the picture as private, then says it as the File it became', async () => {
      await send('', { files: [picked()] })
      const [url, init] = fetch.mock.calls[0]
      expect(url).toBe(UPLOAD)
      expect(init.body.get('is_private')).toBe('1')
      const [args] = sayCalls()
      expect(args).toMatchObject({ text: '' })
      expect(args.file_url).toBeUndefined()
      expect(sentFiles(args)).toEqual([
        expect.objectContaining({ file_id: 'F-print.jpg', purpose: 'auto' }),
      ])
      expect(assistant.messages.at(-1)).toMatchObject({
        pending: false,
        files: [{ fileId: 'F-print.jpg', url: '/private/files/print.jpg' }],
      })
    })

    it('sends the order, shipping and payment photos in one message', async () => {
      fetch.mockImplementation(async (_, init) => uploadFor(init))
      await send('Pedido de PI', {
        files: [picked('pedido.jpg'), picked('envio.jpg'), picked('pago.jpg')],
      })

      expect(fetch).toHaveBeenCalledTimes(3)
      const calls = sayCalls()
      expect(calls).toHaveLength(1)
      expect(calls[0].text).toBe('Pedido de PI')
      const files = sentFiles(calls[0])
      expect(files.map((f) => f.file_id)).toEqual([
        'F-pedido.jpg',
        'F-envio.jpg',
        'F-pago.jpg',
      ])
      // each file is its own attachment in the send, read by the server on «auto»
      expect(new Set(files.map((f) => f.attachment_id)).size).toBe(3)
      expect(files.every((f) => f.purpose === 'auto')).toBe(true)
    })

    it('a retry after a refused say sends the same uploads, not second copies', async () => {
      fetch.mockImplementation(async (_, init) => uploadFor(init))
      mocks.call.mockRejectedValueOnce({
        messages: ['Ese archivo no es tuyo.'],
      })
      await send('¿Qué formato es?', {
        files: [picked('a.jpg'), picked('b.jpg')],
      })
      expect(assistant.messages.at(-1)).toMatchObject({ failed: true })

      await retry(assistant.messages.at(-1))

      expect(fetch).toHaveBeenCalledTimes(2)
      const last = sayCalls().at(-1)
      expect(last.text).toBe('¿Qué formato es?')
      expect(sentFiles(last).map((f) => f.file_id)).toEqual([
        'F-a.jpg',
        'F-b.jpg',
      ])
    })

    it('when one of several uploads fails, the retry uploads only that one', async () => {
      fetch.mockImplementation(async (_, init) =>
        init.body.get('file').name === 'b.jpg'
          ? { ok: false, json: async () => ({}) }
          : uploadFor(init),
      )
      await send('Pedido', { files: [picked('a.jpg'), picked('b.jpg')] })
      expect(mocks.call).not.toHaveBeenCalled()
      expect(assistant.messages.at(-1)).toMatchObject({ failed: true })

      fetch.mockClear()
      fetch.mockImplementation(async (_, init) => uploadFor(init))
      await retry(assistant.messages.at(-1))

      expect(fetch).toHaveBeenCalledTimes(1)
      expect(fetch.mock.calls[0][1].body.get('file').name).toBe('b.jpg')
      expect(sentFiles(sayCalls()[0]).map((f) => f.file_id)).toEqual([
        'F-a.jpg',
        'F-b.jpg',
      ])
    })

    it('a failed upload keeps the note and the file for a retry, and says what to do', async () => {
      fetch.mockResolvedValueOnce({ ok: false, json: async () => ({}) })
      await send('Factura', { files: [picked()] })

      expect(mocks.call).not.toHaveBeenCalled()
      const failed = assistant.messages.at(-1)
      expect(failed).toMatchObject({ text: 'Factura', failed: true })
      expect(failed.files[0].blob).toBeInstanceOf(File)
      expect(assistant.error).toMatch(/Your message is still here/)
    })

    it('a note without a file goes as a plain message', async () => {
      await send('Hola')
      expect(fetch).not.toHaveBeenCalled()
      expect(sayCalls()[0].attachments).toBeUndefined()
    })

    it('the composer keeps the picked files until the message takes them', () => {
      URL.createObjectURL = vi.fn((blob) => `blob:${blob.name}`)
      URL.revokeObjectURL = vi.fn()
      attachFiles([picture('pedido.jpg'), picture('envio.jpg')])
      attachFiles([picture('pago.jpg')])
      expect(assistant.attachments.map((f) => f.name)).toEqual([
        'pedido.jpg',
        'envio.jpg',
        'pago.jpg',
      ])
      expect(assistant.attachments[0].previewUrl).toBe('blob:pedido.jpg')
      expect(takeAttachments()).toHaveLength(3)
      expect(assistant.attachments).toEqual([])
      // the bubble keeps the previews, so taking the files revokes nothing
      expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    })

    it('takes one file off and lets its preview go', () => {
      URL.createObjectURL = vi.fn((blob) => `blob:${blob.name}`)
      URL.revokeObjectURL = vi.fn()
      attachFiles([picture('a.jpg'), picture('b.jpg')])
      removeAttachment(assistant.attachments[0])
      expect(assistant.attachments.map((f) => f.name)).toEqual(['b.jpg'])
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:a.jpg')
    })

    it('past five files the rest stay out and the sheet says why', () => {
      URL.createObjectURL = vi.fn(() => 'blob:x')
      attachFiles(
        Array.from({ length: 7 }, (_, i) => picture(`foto${i + 1}.jpg`)),
      )
      expect(assistant.attachments).toHaveLength(5)
      expect(assistant.attachments.at(-1).name).toBe('foto5.jpg')
      expect(assistant.error).toMatch(/A message takes up to/)
    })
  })
})

// The decision card of «Pregúntale a Muelle» (asistente S41c): which card a
// message carries, what it shows, what each answer sends, and how a reload
// keeps doco's rebuilt card.
describe('decisionCards', () => {
  const API = 'doco.docoutils.assistant.shell_api'

  const IMEI = '350000000000017'

  function itemCard(over = {}) {
    return {
      v: 1,
      type: 'cap_item',
      sid: 'abcdef123456',
      di: 1,
      status: 'pending',
      progress: { n: 2, total: 3, done: 1 },
      subject: 'CELULAR PRUEBA Z9',
      prompt: '¿Cuál es «CELULAR PRUEBA Z9»?',
      capture: 'CAP-2026-00001',
      line: {
        text: 'CELULAR PRUEBA Z9 256GB 8 RAM VERDE',
        qty: 1,
        rate: 1967,
        amount: 1967,
        currency: 'MXN',
        part_number: null,
        serials: [IMEI],
        serials_more: 0,
      },
      proposal: {
        item_name: 'Celular Prueba Z9 256GB Verde',
        item_group: 'Celulares',
        stock_uom: 'Nos',
        has_serial: true,
        has_batch: false,
        item_code: 'IPN005430',
        plan: null,
        image: null,
      },
      research: null,
      matches: [
        {
          i: 0,
          code: 'IPN001',
          name: 'Celular Prueba Z9 128GB Verde',
          image: '/files/z9.png',
          uom: 'Nos',
          stock: 3,
          last_price: 1890,
          data: 'dec:abcdef123456:d1:o:0',
        },
      ],
      actions: {
        new: 'dec:abcdef123456:d1:n',
        skip: 'dec:abcdef123456:d1:k',
        search: true,
        sheet: { data: 'dec:abcdef123456:s:S', n: 2 },
      },
      ...over,
    }
  }

  function resolvedCard() {
    return {
      ...itemCard(),
      status: 'resolved',
      result: {
        action: 'create',
        summary: 'creé «Celular Prueba Z9 256GB Verde»',
        doctype: 'Item',
        name: 'IPN005430',
      },
      matches: undefined,
      actions: undefined,
      proposal: undefined,
    }
  }

  // every mounted card unmounts after its test: a pending preview timer must
  // never call into the next test
  const mounted = []

  afterEach(() => {
    while (mounted.length) mounted.pop().unmount()
  })

  /** The choices of the last decision_apply call. */
  function lastApplied() {
    const call = mocks.call.mock.calls.findLast(
      ([method]) => method === `${API}.decision_apply`,
    )
    return JSON.parse(call[1].choices)
  }

  function mount(component, props) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        {
          path: '/productos/:item',
          name: 'Producto',
          component: { render: () => null },
        },
        { path: '/:p(.*)*', component: { render: () => null } },
      ],
    })
    const app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(el)
    mounted.push(app)
    return { el, app }
  }

  const tick = async () => {
    for (let i = 0; i < 6; i++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  beforeEach(() => {
    _resetAssistant()
    mocks.call.mockReset()
    mocks.call.mockResolvedValue({ ok: true, applied: 1, errors: [], rows: [] })
    document.body.innerHTML = ''
  })

  describe('which card a message carries', () => {
    it('draws the kinds it knows and leaves anything else as text', () => {
      expect(cardOf({ card: itemCard() })?.type).toBe('cap_item')
      expect(cardOf({ card: { ...itemCard(), type: 'cat_line' } })).toBeNull()
      expect(cardOf({ card: { ...itemCard(), sid: undefined } })).toBeNull()
      expect(cardOf({ card: null })).toBeNull()
      expect(cardOf({})).toBeNull()
    })

    it('says where the question sits, what the paper says and what a match is', () => {
      expect(progressText(itemCard())).toBe('Question 2 of 3 · 1 answered')
      expect(progressText(itemCard({ progress: { n: 1, total: 1 } }))).toBe('')
      expect(lineFigures(itemCard())).toBe('1 × $1,967.00')
      const two = itemCard()
      two.line = { ...two.line, qty: 2, amount: 3934 }
      expect(lineFigures(two)).toBe('2 × $1,967.00 = $3,934.00')
      expect(matchFacts(itemCard().matches[0])).toBe(
        '3 in stock · last paid $1,890.00',
      )
      expect(matchFacts({ stock: 0 })).toBe('None in stock')
      expect(matchFacts({})).toBe('')
    })

    it('names the code a new article takes, or the plan that names it', () => {
      expect(codeLine({ item_code: 'IPN005430' })).toBe(
        'IPN005430 (next free code)',
      )
      expect(
        codeLine({ plan: 'variante NUEVA de «Z9»', item_code: null }),
      ).toBe('variante NUEVA de «Z9»')
      expect(codeLine({})).toBe('Given by the item naming series')
    })

    it('keeps what heads the first card, and nothing for the others', () => {
      expect(
        leadOf({
          text: '🧾 Factura de Compra de «Proveedora» · $49,222.67\n3 preguntas antes de armar el borrador.\n\n❓ **2/3** · ¿Cuál es «Z9»?',
        }),
      ).toBe(
        '🧾 Factura de Compra de «Proveedora» · $49,222.67\n3 preguntas antes de armar el borrador.',
      )
      expect(leadOf({ text: '❓ ¿Cuál es «Z9»?\n   📄 1 × $1,967.00' })).toBe(
        '',
      )
    })

    it('reads an answered card as what was done, with the article to open', () => {
      const done = resultOf(resolvedCard())
      expect(done.text).toBe('Creé «Celular Prueba Z9 256GB Verde»')
      expect(done.to).toEqual({
        name: 'Producto',
        params: { item: 'IPN005430' },
      })
      const skipped = resultOf({
        ...resolvedCard(),
        status: 'skipped',
        result: { action: 'skip', summary: 'omití «Z9»' },
      })
      expect(skipped.skipped).toBe(true)
      expect(skipped.to).toBeNull()
    })
  })

  describe('what an answer sends', () => {
    it('links by option, by a searched code, creates with the edits, skips', () => {
      const card = itemCard()
      expect(choiceFor(card, 'link', card.matches[0])).toEqual({
        di: 1,
        op: 'o',
        i: 0,
      })
      expect(choiceFor(card, 'code', 'IPN777')).toEqual({
        di: 1,
        op: 'w',
        text: 'IPN777',
      })
      expect(choiceFor(card, 'skip')).toEqual({ di: 1, op: 'k' })
      const draft = {
        ...draftFrom(card),
        item_name: '  Celular   Z9  Verde ',
        image: '',
      }
      expect(choiceFor(card, 'create', draft)).toEqual({
        di: 1,
        op: 'n',
        fields: {
          item_name: 'Celular Z9 Verde',
          item_group: 'Celulares',
          stock_uom: 'Nos',
          has_serial: true,
        },
      })
      expect(
        createFields({ ...draft, image: '/private/files/z9.jpg' }).image,
      ).toBe('/private/files/z9.jpg')
    })

    it('applies inline, closes the card at once, and shows a refusal on it', async () => {
      const card = itemCard()
      assistant.messages = [{ id: 'm1', mid: 'm1', role: 'bot', card }]
      mocks.call.mockResolvedValueOnce({
        ok: true,
        applied: 1,
        errors: [],
        rows: [
          {
            n: 2,
            summary: 'vinculé «CELULAR PRUEBA Z9»',
            action: 'link',
            doctype: 'Item',
            name: 'IPN001',
          },
        ],
      })
      expect(await answerCard(card, { di: 1, op: 'o', i: 0 })).toBe(true)
      expect(mocks.call).toHaveBeenCalledWith(`${API}.decision_apply`, {
        session_id: 'abcdef123456',
        choices: JSON.stringify([{ di: 1, op: 'o', i: 0 }]),
      })
      expect(assistant.messages[0].card.status).toBe('resolved')
      expect(assistant.messages[0].card.result.summary).toBe(
        'vinculé «CELULAR PRUEBA Z9»',
      )
      // the closed card already opens the article it linked
      expect(resultOf(assistant.messages[0].card).to).toEqual({
        name: 'Producto',
        params: { item: 'IPN001' },
      })

      const open = itemCard({ di: 2 })
      mocks.call.mockResolvedValueOnce({
        ok: true,
        applied: 0,
        errors: [
          { n: 3, summary: '«X» agrupa otros grupos; elige uno de adentro.' },
        ],
      })
      expect(await answerCard(open, { di: 2, op: 'n', fields: {} })).toBe(false)
      expect(assistant.decisions['abcdef123456:2']).toEqual({
        state: 'failed',
        error: '«X» agrupa otros grupos; elige uno de adentro.',
      })
      mocks.call.mockResolvedValueOnce({ ok: false, reason: 'expired' })
      await answerCard(open, { di: 2, op: 'k' })
      expect(assistant.decisions['abcdef123456:2'].error).toMatch(/closed/)
    })
  })

  describe('a reload', () => {
    it('keeps the card doco rebuilt, and none once it expired', () => {
      const row = normalizeRow({
        kind: 'bot',
        mid: 'm1',
        message: '¿Cuál?',
        card: itemCard(),
      })
      expect(row.card.type).toBe('cap_item')
      expect(
        normalizeRow({ kind: 'texto', message: 'hola', card: itemCard() }).card,
      ).toBeNull()
      expect(isProgress({ text: 'Buscando…', card: itemCard() })).toBe(false)
      const live = [{ ...row, card: itemCard() }]
      const answered = normalizeRow({
        kind: 'bot',
        mid: 'm1',
        message: '🆕 creé',
        card: resolvedCard(),
      })
      expect(mergeHistory([answered], live)[0].card.status).toBe('resolved')
      const expired = normalizeRow({
        kind: 'bot',
        mid: 'm1',
        message: '¿Cuál?',
        card: null,
      })
      expect(mergeHistory([expired], live)[0].card).toBeNull()
    })

    it('a live edit turns the card into its result', () => {
      assistant.status = { enabled: true, chat_id: 'desk:ana@tienda.mx' }
      onMessage({
        mid: 'm1',
        chat_id: 'desk:ana@tienda.mx',
        text: '¿Cuál?',
        buttons: [],
        card: itemCard(),
      })
      onMessage({
        mid: 'm1',
        chat_id: 'desk:ana@tienda.mx',
        text: '🆕 creé «Z9» — IPN005430\n(2/3)',
        buttons: [],
        card: resolvedCard(),
        edit: true,
      })
      expect(assistant.messages).toHaveLength(1)
      expect(assistant.messages[0].card.status).toBe('resolved')
    })
  })

  // A decision card opens short (the line, its figures, the best match and the
  // way out); a tap on its line opens the whole question in place.
  async function openCard(el) {
    el.querySelector('[data-testid="decision-body"]')?.click()
    await tick()
  }

  describe('the card on screen', () => {
    it('opens short and a tap on its line opens it, a second tap closes it', async () => {
      const { el } = mount(DecisionCard, { card: itemCard() })
      await tick()
      expect(el.querySelector('[data-testid="decision-serials"]')).toBeNull()
      expect(el.querySelector('[data-testid="decision-new"]')).toBeNull()
      expect(el.querySelectorAll('[data-testid="decision-match"]').length).toBe(
        1,
      )
      const body = el.querySelector('[data-testid="decision-body"]')
      expect(body.getAttribute('aria-expanded')).toBe('false')
      body.click()
      await tick()
      expect(body.getAttribute('aria-expanded')).toBe('true')
      expect(
        el.querySelector('[data-testid="decision-serials"]'),
      ).not.toBeNull()
      expect(el.querySelector('[data-testid="decision-new"]')).not.toBeNull()
      body.click()
      await tick()
      expect(el.querySelector('[data-testid="decision-new"]')).toBeNull()
    })

    it('shows the line as printed, its IMEIs, the matches and the new article', async () => {
      const { el } = mount(DecisionCard, { card: itemCard() })
      await tick()
      await openCard(el)
      expect(
        el.querySelector('[data-testid="decision-line"]').textContent,
      ).toContain('CELULAR PRUEBA Z9 256GB 8 RAM VERDE')
      expect(el.textContent).toContain('Question 2 of 3 · 1 answered')
      expect(el.textContent).toContain('1 × $1,967.00')
      expect(
        el.querySelector('[data-testid="decision-serials"]').textContent,
      ).toContain(IMEI)
      const match = el.querySelector('[data-testid="decision-match"]')
      expect(match.textContent).toContain('Celular Prueba Z9 128GB Verde')
      expect(match.textContent).toContain('3 in stock · last paid $1,890.00')
      expect(match.querySelector('img').getAttribute('src')).toBe(
        '/files/z9.png',
      )
      const copy = itemCard()
      copy.matches[0].thumb = '/files/doco-media/v1/ab/abcd-card.webp'
      const small = mount(DecisionCard, { card: copy }).el
      await tick()
      expect(
        small
          .querySelector('[data-testid="decision-match"] img')
          .getAttribute('src'),
      ).toBe('/files/doco-media/v1/ab/abcd-card.webp')
      expect(el.querySelector('[data-testid="decision-name"]').value).toBe(
        'Celular Prueba Z9 256GB Verde',
      )
      expect(
        el.querySelector('[data-testid="decision-code"]').textContent,
      ).toContain('IPN005430 (next free code)')
      expect(
        el
          .querySelector('[data-testid="decision-serial"]')
          .getAttribute('aria-pressed'),
      ).toBe('true')
      expect(
        el.querySelector('[data-testid="decision-sheet"]').textContent,
      ).toContain('Decide all at once (2)')
    })

    it('«Vincular» links the match and «Crear artículo» sends the edited article', async () => {
      const { el } = mount(DecisionCard, { card: itemCard() })
      await tick()
      await openCard(el)
      el.querySelector('[data-testid="decision-link"]').click()
      await tick()
      expect(mocks.call).toHaveBeenLastCalledWith(`${API}.decision_apply`, {
        session_id: 'abcdef123456',
        choices: JSON.stringify([{ di: 1, op: 'o', i: 0 }]),
      })
      const name = el.querySelector('[data-testid="decision-name"]')
      name.value = 'Celular Z9 Verde Editado'
      name.dispatchEvent(new Event('input'))
      el.querySelector('[data-testid="decision-serial"]').click()
      await tick()
      el.querySelector('[data-testid="decision-create"]').click()
      await tick()
      const sent = mocks.call.mock.calls.find(
        ([method, args]) =>
          method === `${API}.decision_apply` &&
          args.choices.includes('"op":"n"'),
      )
      expect(JSON.parse(sent[1].choices)).toEqual([
        {
          di: 1,
          op: 'n',
          fields: {
            item_name: 'Celular Z9 Verde Editado',
            has_serial: false,
            item_group: 'Celulares',
            stock_uom: 'Nos',
          },
        },
      ])
      // the edited name asks doco what «Crear» would do with it (after a pause)
      await new Promise((resolve) => setTimeout(resolve, 450))
      expect(
        mocks.call.mock.calls.some(
          ([method]) => method === `${API}.decision_preview`,
        ),
      ).toBe(true)
    })

    it('shows a refusal on the card and waits for a name before «Crear»', async () => {
      const card = itemCard()
      assistant.decisions = {
        'abcdef123456:1': {
          state: 'failed',
          error: 'No encontré la unidad «X».',
        },
      }
      const { el } = mount(DecisionCard, { card })
      await tick()
      await openCard(el)
      expect(
        el.querySelector('[data-testid="decision-error"]').textContent,
      ).toContain('No encontré la unidad')
      const name = el.querySelector('[data-testid="decision-name"]')
      name.value = '   '
      name.dispatchEvent(new Event('input'))
      await tick()
      expect(el.querySelector('[data-testid="decision-create"]').disabled).toBe(
        true,
      )
      expect(el.textContent).toContain(
        'Write the name of the new article to create it.',
      )
    })

    it('a shop whose inventory keeps serials off sees why the toggle is off', async () => {
      const card = itemCard()
      card.proposal = {
        ...card.proposal,
        has_serial: false,
        serials_allowed: false,
      }
      const { el } = mount(DecisionCard, { card })
      await tick()
      await openCard(el)
      expect(el.querySelector('[data-testid="decision-serial"]').disabled).toBe(
        true,
      )
      expect(
        el.querySelector('[data-testid="decision-serial-off"]').textContent,
      ).toContain('Activar serie / lote')
    })

    it('an answered card is one line with the article to open', async () => {
      const { el } = mount(DecisionCard, { card: resolvedCard() })
      await tick()
      await openCard(el)
      expect(
        el.querySelector('[data-testid="decision-result"]').textContent,
      ).toContain('Creé «Celular Prueba Z9 256GB Verde»')
      expect(
        el.querySelector('[data-testid="decision-open"]').getAttribute('href'),
      ).toBe('/productos/IPN005430')
      expect(el.querySelector('[data-testid="decision-link"]')).toBeNull()
    })

    it('a warehouse question offers its choices and takes a typed name', async () => {
      const card = {
        ...itemCard(),
        type: 'cap_warehouse',
        prompt: '¿A qué almacén entra esta compra?',
        line: undefined,
        matches: undefined,
        proposal: undefined,
        options: [{ i: 0, code: 'Tienda - T', label: 'Tienda' }],
        actions: { write: true },
      }
      const { el } = mount(DecisionCard, { card })
      await tick()
      await openCard(el)
      expect(el.textContent).toContain('¿A qué almacén entra esta compra?')
      el.querySelector('[data-testid="decision-option"]').click()
      await tick()
      expect(lastApplied()).toEqual([{ di: 1, op: 'o', i: 0 }])
      const typed = el.querySelector('[data-testid="decision-write"]')
      typed.value = 'Bodega'
      typed.dispatchEvent(new Event('input'))
      await tick()
      typed.closest('form').dispatchEvent(new Event('submit'))
      await tick()
      expect(lastApplied()).toEqual([{ di: 1, op: 'w', text: 'Bodega' }])
    })

    it('the log draws the card in place of the pills, under what heads it', async () => {
      assistant.loaded = true
      assistant.messages = [
        {
          id: 'm1',
          mid: 'm1',
          role: 'bot',
          text: '🧾 Factura de Compra de «Proveedora»\n3 preguntas antes de armar el borrador.\n\n❓ **2/3** · ¿Cuál es «Z9»?',
          buttons: [
            [
              {
                text: '➕ Crear nuevo',
                callback_data: 'dec:abcdef123456:d1:n',
              },
            ],
          ],
          card: itemCard(),
        },
      ]
      const { el } = mount(AssistantLog, {})
      await tick()
      expect(el.querySelector('[data-testid="decision-card"]')).not.toBeNull()
      expect(el.textContent).toContain('Factura de Compra de «Proveedora»')
      expect(el.textContent).not.toContain('Crear nuevo')
      expect(el.textContent).not.toContain('¿Cuál es «Z9»?')
    })

    it('«Vincular» closes the card at the tap with the article asked for; doco says what it did', async () => {
      assistant.loaded = true
      assistant.messages = [
        { id: 'm1', mid: 'm1', role: 'bot', card: itemCard() },
      ]
      let reply
      mocks.call.mockImplementation((method) =>
        method === `${API}.decision_apply`
          ? new Promise((resolve) => (reply = resolve))
          : Promise.resolve({}),
      )
      const { el } = mount(AssistantLog, {})
      await tick()
      el.querySelector('[data-testid="decision-link"]').click()
      await nextTick()
      // answered at the tap: the article asked for, grey until doco answers
      const line = () => el.querySelector('[data-testid="decision-result"]')
      expect(line().textContent).toContain('Celular Prueba Z9 128GB Verde')
      const icon = () => line().closest('div').querySelector('[aria-hidden]')
      expect(icon().className).toContain('text-ink-gray-5')
      // the paper's line under it, until doco's answer quotes it
      expect(
        el.querySelector('[data-testid="decision-result-body"]').textContent,
      ).toContain('CELULAR PRUEBA Z9 256GB 8 RAM VERDE')
      expect(el.querySelector('[data-testid="decision-open"]')).toBeNull()
      await vi.waitFor(() => expect(reply).toBeTypeOf('function'))
      reply({
        ok: true,
        applied: 1,
        errors: [],
        rows: [
          {
            n: 2,
            summary:
              'vinculé «CELULAR PRUEBA Z9 256GB 8 RAM VERDE» a «Celular Prueba Z9 128GB Verde»',
            action: 'link',
            doctype: 'Item',
            name: 'IPN001',
          },
        ],
      })
      await tick()
      expect(icon().className).toContain('text-ink-green-7')
      expect(
        el.querySelector('[data-testid="decision-open"]').getAttribute('href'),
      ).toBe('/productos/IPN001')
      // doco's whole line, the article it touched included; the paper's line
      // it quotes is not said again under it
      expect(line().textContent.trim()).toBe(
        'Vinculé «CELULAR PRUEBA Z9 256GB 8 RAM VERDE» a «Celular Prueba Z9 128GB Verde»',
      )
      expect(line().className).not.toContain('line-clamp')
      const body = el.querySelector('[data-testid="decision-result-body"]')
      expect(
        body.textContent.split('CELULAR PRUEBA Z9 256GB 8 RAM VERDE').length,
      ).toBe(2)
    })

    it('a searched article without a name reads as the line asked about, never its code', async () => {
      assistant.loaded = true
      const card = itemCard({ matches: [{ code: 'IPN007', name: '' }] })
      assistant.messages = [{ id: 'm1', mid: 'm1', role: 'bot', card }]
      mocks.call.mockImplementation((method) =>
        method === `${API}.decision_apply`
          ? new Promise(() => {})
          : Promise.resolve({}),
      )
      const { el } = mount(AssistantLog, {})
      await tick()
      el.querySelector('[data-testid="decision-link"]').click()
      await nextTick()
      const line = el.querySelector('[data-testid="decision-result"]')
      expect(line.textContent).toContain('CELULAR PRUEBA Z9')
      expect(line.textContent).not.toContain('IPN007')
    })

    it('a refused answer opens the card again with the reason', async () => {
      assistant.loaded = true
      assistant.messages = [
        { id: 'm1', mid: 'm1', role: 'bot', card: itemCard() },
      ]
      let reply
      mocks.call.mockImplementation((method) =>
        method === `${API}.decision_apply`
          ? new Promise((resolve) => (reply = resolve))
          : Promise.resolve({}),
      )
      const { el } = mount(AssistantLog, {})
      await tick()
      el.querySelector('[data-testid="decision-link"]').click()
      await nextTick()
      expect(el.querySelector('[data-testid="decision-link"]')).toBeNull()
      await vi.waitFor(() => expect(reply).toBeTypeOf('function'))
      reply({
        ok: true,
        applied: 0,
        rows: [],
        errors: [{ n: 2, summary: 'Ese artículo está deshabilitado.' }],
      })
      await tick()
      expect(el.querySelector('[data-testid="decision-link"]').disabled).toBe(
        false,
      )
      expect(
        el.querySelector('[data-testid="decision-error"]').textContent,
      ).toContain('Ese artículo está deshabilitado.')
      expect(assistant.messages[0].card.status).toBe('pending')
    })

    it('a lost answer goes once more and doco answers it with what the first one did; a reasoned «no» does not', async () => {
      const card = itemCard()
      const other = itemCard({ di: 2 })
      assistant.messages = [
        { id: 'm1', mid: 'm1', role: 'bot', card },
        { id: 'm2', mid: 'm2', role: 'bot', card: other },
      ]
      mocks.call
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce({
          ok: true,
          applied: 0,
          errors: [],
          rows: [
            {
              n: 2,
              summary: 'creé «Celular Prueba Z9 256GB Verde» — IPN005430',
              action: 'create',
              doctype: 'Item',
              name: 'IPN005430',
              replay: 1,
            },
          ],
        })
      const choice = { di: 1, op: 'n', fields: {} }
      expect(
        await answerCard(card, choice, {
          action: 'create',
          summary: 'Celular Prueba Z9 256GB Verde',
        }),
      ).toBe(true)
      const applied = () =>
        mocks.call.mock.calls.filter(
          ([method]) => method === `${API}.decision_apply`,
        )
      // the same answer twice: doco's replay, never a second article
      expect(applied()).toHaveLength(2)
      expect(applied()[1][1]).toEqual(applied()[0][1])
      expect(assistant.messages[0].card.result.name).toBe('IPN005430')

      mocks.call.mockRejectedValueOnce(
        Object.assign(new Error('No puedes crear artículos.'), { status: 403 }),
      )
      expect(await answerCard(other, { di: 2, op: 'n', fields: {} })).toBe(
        false,
      )
      expect(applied()).toHaveLength(3)
      expect(assistant.messages[1].card.status).toBe('pending')
      expect(assistant.decisions['abcdef123456:2'].error).toContain(
        'No puedes crear artículos.',
      )
    })
  })
})
