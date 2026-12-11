import { call } from 'frappe-ui'

// Hoy is the landing page: its read can arrive embedded in the page boot
// (window.muelle_hoy_boot when warm on the server), started in <head> before
// JS parsed (window.__muelle_hoy_promise__), or prefetched in router beforeEnter.
let pending = null

function takeInlineHoy() {
  if (typeof window === 'undefined') return null
  if (window.muelle_hoy_boot && typeof window.muelle_hoy_boot === 'object') {
    const data = window.muelle_hoy_boot
    delete window.muelle_hoy_boot
    return Promise.resolve(data)
  }
  if (window.__muelle_hoy_promise__) {
    const early = window.__muelle_hoy_promise__
    delete window.__muelle_hoy_promise__
    return Promise.resolve(early).then((data) =>
      data ? data : call('crm.api.hoy.page'),
    )
  }
  return null
}

export function prefetchHoy() {
  if (!pending) {
    pending = takeInlineHoy() || call('crm.api.hoy.page')
    // Taken or not, a failed prefetch never surfaces on its own.
    pending.catch(() => {})
  }
}

/** The prefetched read, once; null when none is waiting. */
export function takeHoy() {
  const taken = pending || takeInlineHoy()
  pending = null
  return taken
}
