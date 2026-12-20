import { reactive } from 'vue'

// Request ids this tab sent with a write: the realtime echo of its own write is
// skipped (the read after the run brings it), a teammate's or another tab's is not.
const sent = new Set()
const SENT_KEPT = 100

export function newRequestId() {
  const id =
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  sent.add(id)
  if (sent.size > SENT_KEPT) sent.delete(sent.values().next().value)
  return id
}

/** True for the realtime echo of a write this tab sent (once per id). */
export function isOwnEcho(payload) {
  const id = payload?.request_id
  if (!id || !sent.has(id)) return false
  sent.delete(id)
  return true
}

/** A write sent again as it was while its answer is lost (`lost(error)`), after each of `waits` in turn; the answer, or the last error. */
export async function sendUntilAnswered(send, { lost, waits }) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await send()
    } catch (error) {
      if (!lost(error) || attempt >= waits.length) throw error
      await new Promise((resolve) => setTimeout(resolve, waits[attempt]))
    }
  }
}

const HIDDEN_KEPT = 500

/** A tap answers on screen at once; its write queues behind the others, and one quiet read follows the run. */
export function useTapWrites({ settle = null, settleMs = 0 } = {}) {
  // keys a write is saving now: a second tap on them waits for the first
  const pending = reactive(new Set())
  // key → the write generation from which a read already lacks it
  // (Infinity while its write has not ended)
  const hidden = reactive(new Map())
  let tail = Promise.resolve()
  let queued = 0
  let ended = 0
  let timer = null
  // the shortest wait a write of this run asked for before its read
  let wait = null
  // a write of this run (or a read still waiting from the run before) wants the read after it
  let wanted = false

  // Serial: a write starts when the one before it has ended, whatever its outcome.
  function enqueue(task) {
    const run = tail.then(task, task)
    tail = run.catch(() => {})
    return run
  }

  /** Queue a write; `settleMs` here shortens the wait for the read after its run (a write whose result only that read shows), `settle: false` asks for no read (its answer carries the page). */
  function run(task, { settleMs: soon = settleMs, settle: read = true } = {}) {
    queued++
    if (timer) wanted = true
    clearTimeout(timer)
    timer = null
    if (read) {
      wait = wait === null ? soon : Math.min(wait, soon)
      wanted = true
    }
    return enqueue(async () => {
      try {
        return await task()
      } finally {
        ended++
        if (!--queued) schedule()
      }
    })
  }

  // Taps close together share one read: it waits `settleMs` with no new tap.
  function schedule() {
    const delay = wait ?? settleMs
    const go = wanted
    wait = null
    wanted = false
    if (!settle || !go) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      if (!queued) settle()
    }, delay)
  }

  /** The generation a read starting now carries; pass it back to isFresh/isHidden. */
  function readFrom() {
    return ended
  }

  /** A read that started at `from` saw every write: none ended or started since. */
  function isFresh(from) {
    return from === ended && !queued
  }

  function hide(key) {
    hidden.delete(key)
    hidden.set(key, Infinity)
    if (hidden.size > HIDDEN_KEPT) hidden.delete(hidden.keys().next().value)
  }

  /** Inside a write that took `key` off: reads that start after this write ends lack it. */
  function leaves(key) {
    if (hidden.has(key)) hidden.set(key, ended + 1)
  }

  function show(key) {
    hidden.delete(key)
  }

  /** A list painted from a read that started at `from` keeps `key` off the screen. */
  function isHidden(key, from) {
    const at = hidden.get(key)
    return at !== undefined && at > from
  }

  /** One list read again: what it already lacks needs no hiding any more. */
  function release(from) {
    for (const [key, at] of hidden) if (at <= from) hidden.delete(key)
  }

  /** Another scope (a company change, the page leaving): nothing hidden or saving, no read waiting; queued writes still run. */
  function reset() {
    clearTimeout(timer)
    timer = null
    wait = null
    wanted = false
    pending.clear()
    hidden.clear()
  }

  return {
    pending,
    hidden,
    enqueue,
    run,
    readFrom,
    isFresh,
    hide,
    leaves,
    show,
    isHidden,
    release,
    reset,
    requestId: newRequestId,
    isOwnEcho,
    get queued() {
      return queued
    },
  }
}
