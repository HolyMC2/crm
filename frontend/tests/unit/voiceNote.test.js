// @vitest-environment node
// Hold the Muelle button to talk (components/assistant/voiceNote.js): what a finger
// does, what is sent, and what a shop with a bad line sees.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CANCEL_PX,
  HOLD_MS,
  LOCK_PX,
  _resetVoice,
  clock,
  discardNote,
  endNote,
  holdToTalk,
  noteName,
  retryNote,
  voice,
} from '@/components/assistant/voiceNote'
import { nearestVoice } from '@/components/assistant/readAloud'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['call']),
)

let tracks, recorders, ask
class Recorder {
  static isTypeSupported = (type) => type === 'audio/webm;codecs=opus'
  constructor(stream, options) {
    Object.assign(this, { stream, options, state: 'inactive' })
    this.mimeType = options.mimeType
    recorders.push(this)
  }
  start() {
    this.state = 'recording'
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable({ data: new Blob(['voz']) })
    this.onstop()
  }
}

const at = (x, y, more = {}) => ({
  button: 0,
  pointerId: 1,
  clientX: x,
  clientY: y,
  currentTarget: { setPointerCapture: vi.fn() },
  preventDefault: vi.fn(),
  ...more,
})
const settle = () => vi.advanceTimersByTimeAsync(0)

let sent, tapped, button, wrong, can
beforeEach(() => {
  vi.useFakeTimers({
    toFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'performance',
    ],
  })
  globalThis.__ = (text) => text
  tracks = [{ stop: vi.fn() }]
  recorders = []
  ask = vi.fn(async () => ({ getTracks: () => tracks }))
  vi.stubGlobal('MediaRecorder', Recorder)
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: (...args) => ask(...args) },
  })
  sent = []
  wrong = ''
  tapped = 0
  can = true
  button = holdToTalk({
    tap: () => tapped++,
    can: () => can,
    note: () => ({
      maxSeconds: 60,
      deliver: async (blob, about) => {
        sent.push({ type: blob.type, ms: about.ms })
        return wrong
      },
    }),
  })
})
afterEach(() => {
  _resetVoice()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function hold(ms = 2000) {
  button.pointerdown(at(300, 700))
  await vi.advanceTimersByTimeAsync(HOLD_MS)
  await vi.advanceTimersByTimeAsync(ms)
}

describe('hold to talk', () => {
  it('records while held and sends on letting go', async () => {
    await hold(7300)
    expect(voice.state).toBe('recording')
    expect(clock(voice.ms)).toBe('0:07')
    button.pointerup(at(300, 700))
    await settle()
    expect(sent).toEqual([
      { type: 'audio/webm;codecs=opus', ms: expect.any(Number) },
    ])
    expect(voice.state).toBe('')
    expect(tracks[0].stop).toHaveBeenCalled() // the microphone is let go
    button.click()
    expect(tapped).toBe(0) // the click that ends a hold opens nothing
  })

  it('a tap opens the chat and never asks for the microphone', async () => {
    button.pointerdown(at(300, 700))
    await vi.advanceTimersByTimeAsync(120)
    button.pointerup(at(300, 700))
    button.click()
    await vi.advanceTimersByTimeAsync(1000)
    expect(tapped).toBe(1)
    expect(ask).not.toHaveBeenCalled()
  })

  it('a shop without voice has a plain button', async () => {
    can = false
    await hold()
    button.pointerup(at(300, 700))
    button.click()
    expect([ask.mock.calls.length, tapped, voice.state]).toEqual([0, 1, ''])
  })

  it('sliding left and letting go sends nothing; coming back sends', async () => {
    await hold()
    button.pointermove(at(300 - CANCEL_PX - 5, 700))
    expect(voice.cancelling).toBe(true)
    button.pointermove(at(290, 700))
    expect(voice.cancelling).toBe(false)
    button.pointermove(at(300 - CANCEL_PX - 5, 700))
    button.pointerup(at(200, 700))
    await settle()
    expect([sent.length, voice.state]).toEqual([0, ''])
  })

  it('sliding up keeps talking with the hands free until it is sent', async () => {
    await hold()
    button.pointermove(at(300, 700 - LOCK_PX - 5))
    button.pointerup(at(300, 600))
    await vi.advanceTimersByTimeAsync(5000)
    expect(voice.state).toBe('locked')
    endNote()
    await settle()
    expect(sent).toHaveLength(1)
  })

  it('a note thrown away with the hands free is not sent', async () => {
    await hold()
    button.pointermove(at(300, 700 - LOCK_PX - 5))
    button.pointerup(at(300, 600))
    discardNote()
    await settle()
    expect([sent.length, voice.state]).toEqual([0, ''])
  })

  it('stops by itself at the longest note the shop hears', async () => {
    await hold(61_000)
    await settle()
    expect(sent).toHaveLength(1)
  })

  it('a slip explains itself and goes away', async () => {
    button.pointerdown(at(300, 700))
    await vi.advanceTimersByTimeAsync(HOLD_MS + 100)
    button.pointerup(at(300, 700))
    await settle()
    expect(voice.error).toBe('Hold the button while you talk.')
    await vi.advanceTimersByTimeAsync(4000)
    expect([voice.state, sent.length]).toEqual(['', 0])
  })

  it('letting go while the browser still asks for the microphone records nothing', async () => {
    let allow
    ask = vi.fn(() => new Promise((resolve) => (allow = resolve)))
    button.pointerdown(at(300, 700))
    await vi.advanceTimersByTimeAsync(HOLD_MS)
    button.pointerup(at(300, 700))
    allow({ getTracks: () => tracks })
    await settle()
    expect(recorders).toHaveLength(0)
    expect(tracks[0].stop).toHaveBeenCalled()
    expect(voice.state).toBe('')
  })

  it('a refused microphone says what to do', async () => {
    ask = vi.fn(async () => {
      throw Object.assign(new Error(), { name: 'NotAllowedError' })
    })
    await hold()
    expect(voice.error).toBe('Allow the microphone to talk to Muelle.')
  })

  it('a note that could not be sent keeps its audio and is sent again', async () => {
    wrong = 'No line'
    await hold()
    button.pointerup(at(300, 700))
    await settle()
    expect([voice.state, voice.error, voice.retryable]).toEqual([
      'failed',
      'No line',
      true,
    ])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(voice.state).toBe('failed') // it waits for the person
    wrong = ''
    await retryNote()
    expect([sent.length, voice.state]).toEqual([2, ''])
  })

  it('names the file after what the phone recorded', () => {
    expect(noteName('audio/mp4')).toBe('nota.m4a') // Safari
    expect(noteName('audio/ogg;codecs=opus')).toBe('nota.ogg')
    expect(noteName('audio/webm;codecs=opus')).toBe('nota.webm')
  })
})

describe('the voice that reads an answer', () => {
  const voices = (...langs) => langs.map((lang) => ({ lang }))
  it('is Mexican, else one that sounds alike, never from Spain first', () => {
    expect(nearestVoice(voices('en-US', 'es-ES', 'es_MX'), 'es-MX').lang).toBe(
      'es_MX',
    )
    expect(nearestVoice(voices('es-ES', 'es-US'), 'es-MX').lang).toBe('es-US')
    expect(nearestVoice(voices('en-US', 'es-ES'), 'es-MX').lang).toBe('es-ES')
    expect(nearestVoice(voices('es-US', 'es-ES'), 'es-ES').lang).toBe('es-ES')
    expect(nearestVoice(voices('en-US'), 'es-MX')).toBeNull()
  })
})
