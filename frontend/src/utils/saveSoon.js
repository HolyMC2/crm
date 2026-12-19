// Saves that wait for the taps to stop. A page leaving, or opening another
// record, sends what still waits instead of dropping it: a «+» tapped half a
// second before «back» is saved, on the record it was tapped on.

/** `later(key, save)` (re)starts one save per key, `drop(key)` forgets one a direct write replaced, `now()` sends every waiting save at once. */
export function saveSoon(ms) {
  const waiting = new Map()
  return {
    later(key, save) {
      clearTimeout(waiting.get(key)?.timer)
      const timer = setTimeout(() => {
        waiting.delete(key)
        save()
      }, ms)
      waiting.set(key, { timer, save })
    },
    drop(key) {
      clearTimeout(waiting.get(key)?.timer)
      waiting.delete(key)
    },
    now() {
      const saves = [...waiting.values()]
      waiting.clear()
      for (const { timer, save } of saves) {
        clearTimeout(timer)
        save()
      }
    },
    has: (key) => waiting.has(key),
  }
}
