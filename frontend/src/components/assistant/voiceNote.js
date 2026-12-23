// One voice note at a time, whichever Muelle button is held (the phone's command
// bar, the desktop rail, the composer's microphone). Hold to talk and let go to
// send; slide left to cancel, up to keep recording with the hands free. A quick
// tap stays a tap. VoiceNoteBar.vue draws `voice`; a note that could not be heard
// keeps its audio for «Reintentar» and is never stored anywhere else.
import { reactive } from 'vue'

export const HOLD_MS = 260
export const CANCEL_PX = 72
export const LOCK_PX = 56
// a slip of the finger, not a note
export const MIN_MS = 500
const TICK_MS = 100
const BITS = 32000
// how many bars the wave shows
export const WAVE = 28
const TYPES = [
  'audio/webm;codecs=opus',
  'audio/ogg;codecs=opus',
  'audio/mp4',
  'audio/webm',
]

export const voice = reactive({
  // '' | 'asking' (the browser asks for the microphone) | 'recording' | 'locked' | 'sending' | 'failed'
  state: '',
  ms: 0,
  wave: [],
  // the finger is where letting go cancels
  cancelling: false,
  error: '',
  retryable: false,
})

let take = null
let serial = 0

export function recordable() {
  return Boolean(
    globalThis.MediaRecorder &&
      globalThis.navigator?.mediaDevices?.getUserMedia,
  )
}

/** «nota.m4a» for Safari's recording, «nota.webm» elsewhere: the server reads the kind from the name. */
export function noteName(type = '') {
  if (type.includes('mp4')) return 'nota.m4a'
  if (type.includes('ogg')) return 'nota.ogg'
  return 'nota.webm'
}

export const clock = (ms) => {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function rest() {
  Object.assign(voice, {
    state: '',
    ms: 0,
    wave: [],
    cancelling: false,
    error: '',
    retryable: false,
  })
}

// a hint reads itself out; a note that waits for «Reintentar» stays
const HINT_MS = 3500
let hint = null
function fail(text, retryable = false) {
  Object.assign(voice, { state: 'failed', error: text, retryable })
  clearTimeout(hint)
  if (!retryable)
    hint = setTimeout(() => {
      if (voice.state === 'failed' && !voice.retryable) rest()
    }, HINT_MS)
}

/** Start a take. `deliver(blob, {ms})` sends it and resolves to `''`, or to what went wrong. */
export async function startNote({ deliver, maxSeconds = 180, locked = false }) {
  if (voice.state && voice.state !== 'failed') return false
  rest()
  const mine = { id: ++serial, deliver, chunks: [], stopped: false }
  take = mine
  voice.state = 'asking'
  let stream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })
  } catch (error) {
    if (take !== mine) return false
    fail(
      error?.name === 'NotFoundError'
        ? __('This device has no microphone.')
        : __('Allow the microphone to talk to Muelle.'),
    )
    return false
  }
  // the finger left while the browser was asking: the next hold records
  if (take !== mine || mine.stopped) {
    stream.getTracks().forEach((track) => track.stop())
    if (take === mine) {
      take = null
      rest()
    }
    return false
  }
  const type = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t))
  mine.stream = stream
  mine.recorder = new MediaRecorder(stream, {
    ...(type ? { mimeType: type } : {}),
    audioBitsPerSecond: BITS,
  })
  mine.recorder.ondataavailable = (event) =>
    event.data?.size && mine.chunks.push(event.data)
  mine.recorder.onstop = () => finished(mine)
  // a call or another app took the microphone: what was said is sent
  stream.getAudioTracks?.()[0]?.addEventListener?.('ended', () => endNote())
  mine.recorder.start(1000)
  mine.began = performance.now()
  mine.meter = meterOf(stream)
  voice.state = locked || mine.lock ? 'locked' : 'recording'
  navigator.vibrate?.(10)
  mine.timer = setInterval(() => {
    voice.ms = performance.now() - mine.began
    voice.wave = [...voice.wave, mine.meter()].slice(-WAVE)
    if (voice.ms >= maxSeconds * 1000) endNote()
  }, TICK_MS)
  return true
}

/** The loudness of the last moment, 0 to 1; still when the browser has no analyser. */
function meterOf(stream) {
  try {
    const context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 512
    context.createMediaStreamSource(stream).connect(analyser)
    const data = new Uint8Array(analyser.fftSize)
    const read = () => {
      analyser.getByteTimeDomainData(data)
      let peak = 0
      for (const value of data) peak = Math.max(peak, Math.abs(value - 128))
      return Math.min(1, peak / 64)
    }
    read.close = () => context.close?.()
    return read
  } catch {
    return () => 0
  }
}

function release(mine) {
  clearInterval(mine.timer)
  mine.meter?.close?.()
  mine.stream?.getTracks().forEach((track) => track.stop())
}

/** Let go: the note is sent, unless it was cancelled or was only a slip. */
export function endNote({ cancel = false } = {}) {
  const mine = take
  if (!mine || mine.stopped) return
  mine.stopped = true
  mine.cancelled = cancel || voice.cancelling
  if (!mine.recorder) {
    // still asking for the microphone: nothing was recorded
    if (voice.state === 'asking' && mine.cancelled) rest()
    return
  }
  mine.ms = performance.now() - mine.began
  if (mine.recorder.state !== 'inactive') mine.recorder.stop()
  release(mine)
}

function finished(mine) {
  if (take !== mine) return
  if (mine.cancelled) {
    take = null
    navigator.vibrate?.([10, 40, 10])
    return rest()
  }
  if (mine.ms < MIN_MS || !mine.chunks.length) {
    take = null
    return fail(__('Hold the button while you talk.'))
  }
  mine.blob = new Blob(mine.chunks, {
    type: mine.recorder.mimeType || 'audio/webm',
  })
  return deliver(mine)
}

async function deliver(mine) {
  Object.assign(voice, { state: 'sending', error: '', cancelling: false })
  let wrong
  try {
    wrong = await mine.deliver(mine.blob, { ms: mine.ms })
  } catch {
    wrong = __('Muelle could not hear the note. Try again.')
  }
  if (take !== mine) return
  if (wrong) return fail(wrong, true)
  take = null
  rest()
}

export function retryNote() {
  if (voice.state === 'failed' && take?.blob) return deliver(take)
}

export function discardNote() {
  if (voice.state === 'failed') {
    take = null
    rest()
  } else endNote({ cancel: true })
}

export function lockNote() {
  if (voice.state === 'recording') {
    voice.state = 'locked'
    voice.cancelling = false
    navigator.vibrate?.(10)
  } else if (take) take.lock = true
}

/**
 * Handlers for a button that opens something on a tap and records while held.
 * `tap()` runs for a tap; `can()` says whether holding records; `note()` gives startNote's options.
 */
export function holdToTalk({ tap, can, note }) {
  let timer = null
  let press = null

  function down(event) {
    if (event.button > 0 || press) return
    press = { x: event.clientX, y: event.clientY, held: false }
    if (!can()) return
    event.currentTarget?.setPointerCapture?.(event.pointerId)
    timer = setTimeout(() => {
      if (!press) return
      press.held = true
      startNote(note())
    }, HOLD_MS)
  }
  function move(event) {
    if (!press?.held || voice.state !== 'recording') return
    const dx = press.x - event.clientX
    const dy = press.y - event.clientY
    voice.cancelling = dx > CANCEL_PX && dx > dy
    if (dy > LOCK_PX && dy > dx) {
      lockNote()
      press.locked = true
    }
  }
  function up() {
    clearTimeout(timer)
    const last = press
    press = null
    if (last?.held && !last.locked) endNote()
    // the click that follows a hold is not a tap
    if (last?.held) swallow = performance.now()
  }
  function cancel() {
    clearTimeout(timer)
    const last = press
    press = null
    if (last?.held && !last.locked) endNote({ cancel: true })
  }
  let swallow = -Infinity
  function click(event) {
    if (performance.now() - swallow < 400) {
      swallow = -Infinity
      event?.preventDefault?.()
      return
    }
    tap(event)
  }
  function menu(event) {
    // Android's long press opens a menu over the recording
    if (can()) event.preventDefault()
  }
  return {
    pointerdown: down,
    pointermove: move,
    pointerup: up,
    pointercancel: cancel,
    contextmenu: menu,
    click,
  }
}

/** Tests only. */
export function _resetVoice() {
  if (take) release(take)
  take = null
  rest()
}
