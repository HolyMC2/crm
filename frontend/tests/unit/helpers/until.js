import { nextTick } from 'vue'
import { vi } from 'vitest'

/**
 * What `find` gives, once it gives something: a selector, or a function. It waits
 * by the clock (vi.waitFor's 10 s, tests/setup.js), never a number of tries: a
 * loaded host makes few turns in the time an idle one makes hundreds.
 */
export async function until(find) {
  const look =
    typeof find === 'string' ? () => document.querySelector(find) : find
  return vi.waitFor(
    async () => {
      await nextTick()
      const found = look()
      if (!found) throw new Error(`never held: ${find}`)
      return found
    },
    { interval: 5 },
  )
}

/** Lets the work already under way run, before a spec says that nothing came of it. */
export async function quiet(turns = 40) {
  for (let i = 0; i < turns; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
