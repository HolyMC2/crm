// A poll that rests while the tab is hidden. A hidden tab has nobody to show
// the answer to, so each tick that fires then costs a request, a worker and a
// database read for nothing; with a few hundred open tabs that is most of the
// idle load. When the tab comes back the poll catches up at once, but only if
// a whole period went by (a quick tab switch does not fire a request).
//
// Use it for any interval that reads from the server. A clock that only
// repaints the screen needs no gate.
//
//   const stop = pollWhileVisible(() => emit('refresh'), 15000)
//   onBeforeUnmount(stop)

const isHidden = (doc) =>
  Boolean(doc) && (doc.hidden === true || doc.visibilityState === 'hidden')

/** Run `tick` every `everyMs` while the tab is visible; returns the function that stops it and removes its listener. */
export function pollWhileVisible(
  tick,
  everyMs,
  { doc = globalThis.document, now = Date.now } = {},
) {
  let last = now()
  const run = () => {
    last = now()
    tick()
  }
  const timer = setInterval(() => {
    if (!isHidden(doc)) run()
  }, everyMs)
  const onVisibility = () => {
    if (!isHidden(doc) && now() - last >= everyMs) run()
  }
  doc?.addEventListener?.('visibilitychange', onVisibility)
  let stopped = false
  return function stop() {
    if (stopped) return
    stopped = true
    clearInterval(timer)
    doc?.removeEventListener?.('visibilitychange', onVisibility)
  }
}
