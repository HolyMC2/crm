// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pollWhileVisible } from '@/utils/visiblePolling'

// A tab the test can hide and show.
function fakeDoc() {
  const target = new EventTarget()
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    addEventListener: (...args) => target.addEventListener(...args),
    removeEventListener: (...args) => target.removeEventListener(...args),
    listeners: 0,
    set(state) {
      doc.hidden = state === 'hidden'
      doc.visibilityState = state
      target.dispatchEvent(new Event('visibilitychange'))
    },
  }
  const add = doc.addEventListener
  const remove = doc.removeEventListener
  doc.addEventListener = (...args) => {
    doc.listeners += 1
    add(...args)
  }
  doc.removeEventListener = (...args) => {
    doc.listeners -= 1
    remove(...args)
  }
  return doc
}

describe('pollWhileVisible', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('ticks while the tab is visible', () => {
    const doc = fakeDoc()
    const tick = vi.fn()
    pollWhileVisible(tick, 1000, { doc })
    vi.advanceTimersByTime(3000)
    expect(tick).toHaveBeenCalledTimes(3)
  })

  it('sends nothing while the tab is hidden', () => {
    const doc = fakeDoc()
    const tick = vi.fn()
    pollWhileVisible(tick, 1000, { doc })
    doc.set('hidden')
    vi.advanceTimersByTime(60_000)
    expect(tick).not.toHaveBeenCalled()
  })

  it('catches up at once when the tab returns after a whole period', () => {
    const doc = fakeDoc()
    const tick = vi.fn()
    pollWhileVisible(tick, 1000, { doc })
    doc.set('hidden')
    vi.advanceTimersByTime(30_000)
    doc.set('visible')
    expect(tick).toHaveBeenCalledTimes(1)
  })

  it('does not fire on a quick tab switch', () => {
    const doc = fakeDoc()
    const tick = vi.fn()
    pollWhileVisible(tick, 10_000, { doc })
    vi.advanceTimersByTime(2000)
    doc.set('hidden')
    vi.advanceTimersByTime(1000)
    doc.set('visible')
    expect(tick).not.toHaveBeenCalled()
  })

  it('stop ends the timer and removes the listener, and is safe twice', () => {
    const doc = fakeDoc()
    const tick = vi.fn()
    const stop = pollWhileVisible(tick, 1000, { doc })
    expect(doc.listeners).toBe(1)
    stop()
    stop()
    expect(doc.listeners).toBe(0)
    vi.advanceTimersByTime(5000)
    doc.set('hidden')
    doc.set('visible')
    expect(tick).not.toHaveBeenCalled()
  })

  it('reads the real document when none is given', () => {
    const tick = vi.fn()
    const stop = pollWhileVisible(tick, 500)
    vi.advanceTimersByTime(1000)
    stop()
    expect(tick).toHaveBeenCalledTimes(2)
  })
})
