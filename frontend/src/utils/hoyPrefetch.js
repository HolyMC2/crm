import { call } from 'frappe-ui'

// Hoy is the landing page: its read can arrive embedded in the page boot
// (window.muelle_hoy_boot when warm on the server), started in <head> before
// JS parsed (window.__muelle_hoy_promise__), or prefetched in router beforeEnter.
// «Continuar» is its own read: the HTML carries it inside the day only when its
// copy is warm too, else <head> starts it beside the day's
// (window.__muelle_hoy_continuar__).
let pending = null
// The day the HTML carried, as is, until the page takes it.
let carried = null

function takeInlineHoy() {
  if (typeof window === 'undefined') return null
  if (window.muelle_hoy_boot && typeof window.muelle_hoy_boot === 'object') {
    carried = window.muelle_hoy_boot
    delete window.muelle_hoy_boot
    return Promise.resolve(carried)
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
  carried = null
  return taken
}

/** The day the page's HTML carried, at once (no promise) and once; null when it carried none, and a prefetched read stays for takeHoy. */
export function takeCarriedHoy() {
  if (!pending) {
    pending = takeInlineHoy()
    pending?.catch(() => {})
  }
  const answer = carried
  if (answer) {
    carried = null
    pending = null
  }
  return answer
}

/** «Continuar» started in <head> beside the day, once (its answer, or null when it failed); null when none is waiting. */
export function takeHoyContinuar() {
  if (typeof window === 'undefined' || !window.__muelle_hoy_continuar__)
    return null
  const early = Promise.resolve(window.__muelle_hoy_continuar__)
  delete window.__muelle_hoy_continuar__
  return early
}
