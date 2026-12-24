// Whether Muelle's server answers. The browser is believed only when it says there
// is no network: `navigator.onLine` stays true behind a VPN in airplane mode and on a
// Wi-Fi with no internet. So a request that got no answer asks the server
// (serverAnswers), and while it is silent it is asked again, later each time.
import { ref } from 'vue'

const PING = '/api/method/ping'
const ASK_MS = 6000
const SLOW_MS = 5000
const WAITS = [2000, 4000, 8000, 15000]

export const noSignal = ref(globalThis.navigator?.onLine === false)

let asking = null
let timer = 0
let step = 0
const waiting = new Set()

/** Ask the server now: true when it answers. Sets `noSignal`. */
export function serverAnswers() {
  return (asking ||= ask().finally(() => (asking = null)))
}

async function ask() {
  const stop = new AbortController()
  // a Wi-Fi with no internet can hold a request for minutes
  const late = setTimeout(() => stop.abort(), ASK_MS)
  let answers = false
  try {
    const { status } = await fetch(PING, {
      cache: 'no-store',
      credentials: 'omit',
      signal: stop.signal,
    })
    answers = status < 500
  } catch {
    // no answer
  } finally {
    clearTimeout(late)
  }
  settle(answers)
  return answers
}

function settle(answers) {
  clearTimeout(timer)
  noSignal.value = !answers
  if (!answers) {
    timer = setTimeout(serverAnswers, WAITS[Math.min(step++, WAITS.length - 1)])
    return
  }
  step = 0
  const all = [...waiting]
  waiting.clear()
  for (const go of all) go()
}

/** Resolves once the server answers: now, unless there is no signal. */
export function signalBack() {
  if (!noSignal.value) return Promise.resolve()
  return new Promise((resolve) => waiting.add(resolve))
}

const unasked = new WeakSet()
/** Load a file no press asked for. That it did not come is nobody's news: whoever needs it loads it again. */
export function quietly(load) {
  return Promise.resolve()
    .then(load)
    .catch((error) => {
      if (error && typeof error === 'object') unasked.add(error)
      throw error
    })
}
/** Load a file before anybody needs it; its failure ends here. */
export const ahead = (load) => quietly(load).catch(() => {})
/** The failure of a file nobody asked for (quietly, ahead). */
export const nobodyAsked = (error) => unasked.has(error)

let held = 0
/** Something the person opened waits for its file and opens by itself (withSignal). */
export const opensLater = () => held > 0

/**
 * A lazy file's loader that outlives a lost signal: with none it waits and loads when
 * it returns, so what the person pressed opens by itself. A file the server does not
 * have still fails.
 */
export function withSignal(load) {
  return async () => {
    // a network that holds the file and says nothing: the server says what it is
    const slow = setTimeout(serverAnswers, SLOW_MS)
    try {
      return await load()
    } catch {
      held++
      try {
        if (!(await serverAnswers())) await signalBack()
      } finally {
        held--
      }
      return load()
    } finally {
      clearTimeout(slow)
    }
  }
}

if (typeof document !== 'undefined') {
  window.addEventListener('offline', () => settle(false))
  window.addEventListener('online', () => {
    step = 0
    serverAnswers()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !noSignal.value) return
    step = 0
    serverAnswers()
  })
  if (noSignal.value) settle(false)
}

/** Tests only. */
export function _resetSignal() {
  clearTimeout(timer)
  asking = null
  step = 0
  held = 0
  waiting.clear()
  noSignal.value = globalThis.navigator?.onLine === false
}
