// A spoken message in the conversation (useAssistant.sendVoice): the note shows at once,
// its words take its place, a failure gives the note back, and the answer may be read aloud.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h } from 'vue'

const begun = vi.hoisted(() => [])

const read = vi.hoisted(() => vi.fn())
vi.mock('frappe-ui', () => ({
  call: vi.fn(async (method) =>
    method.endsWith('.status')
      ? method.includes('voice_api')
        ? { enabled: true, max_seconds: 60 }
        : { enabled: true, chat_id: 'desk:ana', voice: { enabled: true } }
      : [],
  ),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('@/components/assistant/readAloud', async (original) => ({
  ...(await original()),
  readAloud: read,
}))

vi.mock('@/components/assistant/voiceNote', async (original) => ({
  ...(await original()),
  startNote: (options) => begun.push(options),
}))

// the device's room for the notes that wait for signal
const files = vi.hoisted(() => new Map())
vi.mock('@/utils/keptFiles', () => ({
  keepFile: async (id, file) => (files.set(id, file), true),
  keptFile: async (id) => files.get(id) || null,
  dropFile: async (id) => files.delete(id),
  dropFilesBut: async () => {},
  keptUrl: () => '',
}))
vi.mock('@/utils/signal', async () => {
  const { ref } = await import('vue')
  const noSignal = ref(false)
  return { noSignal, serverAnswers: async () => !noSignal.value }
})

const { default: AssistantMic } = await import(
  '@/components/assistant/AssistantMic.vue'
)
const store = await import('@/components/assistant/useAssistant')
const { setAnswersAloud } = await import('@/components/assistant/readAloud')
const { assistant, onMessage, send, sendVoice, waitingForMuelle } = store
const { flushOutbox, forgetOutbox } = await import('@/composables/outbox')
const { noSignal } = await import('@/utils/signal')

let answer, posted
beforeEach(() => {
  globalThis.__ = (text) => text
  forgetOutbox()
  noSignal.value = false
  store._resetAssistant()
  read.mockClear()
  setAnswersAloud(false)
  posted = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, { body }) => {
      posted.push([url.split('.').at(-1), body])
      return {
        ok: true,
        status: 200,
        json: async () => ({ message: await answer }),
      }
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

describe('the composer’s microphone', () => {
  let app, root
  const start = async (status, draft = '') => {
    vi.stubGlobal('MediaRecorder', class {})
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn() },
    })
    assistant.status = status
    assistant.draft = draft
    const heard = []
    root = document.createElement('div')
    app = createApp({
      render: () => h(AssistantMic, { onText: (text) => heard.push(text) }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    await vi.waitFor(() =>
      expect(root.querySelector('[data-testid=assistant-mic]')).toBeTruthy(),
    )
    root.querySelector('button').click()
    const { deliver } = begun.at(-1)
    return { wrong: await deliver(note(), { ms: 900 }), heard }
  }
  afterEach(() => app.unmount())

  it('sends what was said when nothing is written', async () => {
    answer = { ok: true, text: 'cuánto vendí hoy' }
    const { heard } = await start({ enabled: true, voice: { enabled: true } })
    expect([posted.at(-1)[0], heard]).toEqual(['say', []])
  })

  it('joins the words to what is already written', async () => {
    answer = { ok: true, text: 'con marco' }
    const { heard } = await start(
      { enabled: true, voice: { enabled: true } },
      'Pantalla A05',
    )
    expect([posted.at(-1)[0], heard]).toEqual(['transcribe', ['con marco']])
  })

  it('on a server from before, the words wait in the box', async () => {
    answer = { ok: true, text: 'hola' }
    const { heard } = await start({ enabled: true })
    expect([posted.at(-1)[0], heard]).toEqual(['transcribe', ['hola']])
  })
})

const note = () => new Blob(['voz'], { type: 'audio/mp4' })
const mine = () => assistant.messages.filter((m) => m.role === 'user')
const reply = (text) =>
  onMessage({ chat_id: 'desk:ana', mid: `m${text}`, text, kind: 'bot' })

describe('a spoken message', () => {
  it('opens the chat on the note and its words take its place', async () => {
    const append = vi.spyOn(FormData.prototype, 'append')
    let heard
    answer = new Promise((resolve) => (heard = resolve))
    const sending = sendVoice(note(), { ms: 7300 })
    await vi.waitFor(() => expect(mine()).toHaveLength(1))
    expect(assistant.open).toBe(true)
    expect(mine()[0]).toMatchObject({
      pending: true,
      text: '',
      voice: { ms: 7300 },
    })
    heard({ ok: true, text: 'cuánto vendí hoy' })
    expect(await sending).toBe('')
    expect(mine()[0]).toMatchObject({
      pending: false,
      text: 'cuánto vendí hoy',
    })
    const [method, form] = posted[0]
    expect(method).toBe('say')
    expect(append.mock.calls[0][2]).toBe('nota.m4a') // Safari's recording by its own name
    expect(form.get('client_id')).toBe(mine()[0].id)
    expect(assistant.thinking).toBe(true)
  })

  it('a note that was not heard leaves no message and says why', async () => {
    answer = { ok: false, message: 'No escuché nada claro.' }
    expect(await sendVoice(note(), { ms: 900 })).toBe('No escuché nada claro.')
    expect(mine()).toHaveLength(0)
    expect(waitingForMuelle.value).toEqual([])
  })

  it('with no signal the note waits in the conversation and goes by itself, once', async () => {
    fetch.mockImplementationOnce(async () => {
      throw new TypeError('Failed to fetch')
    })
    // nothing went wrong for the person: the note is kept
    expect(await sendVoice(note(), { ms: 7300 })).toBe('')
    expect(mine()).toHaveLength(0)
    expect(assistant.thinking).toBe(false)
    expect(waitingForMuelle.value).toMatchObject([
      { waits: true, voice: { ms: 7300 } },
    ])
    const [{ id }] = waitingForMuelle.value
    answer = { ok: true, text: 'cuánto vendí hoy' }
    await flushOutbox()
    expect(
      posted.map(([method, form]) => [method, form.get('client_id')]),
    ).toEqual([['say', id]])
    expect(waitingForMuelle.value).toEqual([])
    expect(mine()).toMatchObject([
      { id, text: 'cuánto vendí hoy', voice: { ms: 7300 } },
    ])
    expect(assistant.thinking).toBe(true)
  })

  it('a question typed with no signal waits too', async () => {
    noSignal.value = true
    await send('¿cuánto vendí?')
    expect(assistant.error).toBe('')
    expect(waitingForMuelle.value).toMatchObject([
      { waits: true, text: '¿cuánto vendí?' },
    ])
  })

  it('its answer is read aloud only where the person asked for it', async () => {
    answer = { ok: true, text: 'cuánto vendí hoy' }
    await sendVoice(note(), { ms: 900 })
    reply('Hoy llevas $10.')
    expect(read).not.toHaveBeenCalled()
    setAnswersAloud(true)
    await sendVoice(note(), { ms: 900 })
    reply('Hoy llevas $20.')
    expect(read).toHaveBeenCalledTimes(1)
    expect(read.mock.calls[0][1]).toBe('Hoy llevas $20.')
    // a typed question is answered in writing
    await send('y ayer')
    reply('Ayer $5.')
    expect(read).toHaveBeenCalledTimes(1)
  })
})
