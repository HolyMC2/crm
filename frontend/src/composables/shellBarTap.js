// A tap on the phone bar is answered in the next frame: the tab lights and the
// shell shows the place's title over a skeleton (MuelleShell) while the route's
// chunk downloads and the page renders. The navigation starts once that frame
// has painted, so even a page that renders for a while on a slow phone never
// holds the tap's answer back. Whatever the navigation ends in (the page, a
// redirect, a refusal, a failed chunk), the bar shows the route again.
import { ref } from 'vue'
import { hostedModules, moduleKeyFor } from '@/composables/muelleShell'

/** The bar place a tap is opening ({ key, label, to }), null when none is. */
export const barPending = ref(null)

let taps = 0

/** Runs `work` once the browser has painted the current frame (at once in a hidden tab, which paints nothing). */
export function afterPaint(work) {
  const raf = globalThis.requestAnimationFrame
  if (typeof raf !== 'function' || globalThis.document?.hidden)
    return void setTimeout(work, 0)
  raf(() => setTimeout(work, 0))
}

/** A plain tap on a bar place: lights it now and runs `navigate` (the RouterLink's) after the paint; the bar follows the route again when it settles. */
export function openBarPlace(place, navigate) {
  const tap = ++taps
  barPending.value = { key: place.key, label: place.label, to: place.to }
  const settle = () => {
    // A later tap owns the bar now.
    if (tap === taps) barPending.value = null
  }
  afterPaint(() => {
    let navigation
    try {
      navigation = Promise.resolve(navigate())
    } catch {
      navigation = Promise.resolve()
    }
    navigation.then(settle, settle)
  })
}

/** On the capture phase of a surface that holds links to places (the Más sheet): a plain tap on one opens it as a bar tap does. A link to another app, or to the page on screen, stays the browser's or the RouterLink's. */
export function openLinkPlace(event, router) {
  const link = event.target.closest?.('a[href]')
  if (!link || link.target || ownClick(event)) return
  const { base } = router.options.history
  const href = link.getAttribute('href')
  if (!href.startsWith(`${base}/`)) return
  const place = router.resolve(href.slice(base.length))
  if (!place.matched.length || place.path === router.currentRoute.value.path)
    return
  // Prevented here, so the RouterLink under the finger leaves it alone.
  event.preventDefault()
  const key = moduleKeyFor(place)
  const label = hostedModules.find((module) => module.key === key)?.label
  openBarPlace({ key, label, to: place.fullPath }, () =>
    router.push(place.fullPath),
  )
}

/** A click the browser should handle itself: a new tab or window, a download, another button. */
export function ownClick(event) {
  return Boolean(
    event.defaultPrevented ||
      event.button > 0 ||
      event.metaKey ||
      event.altKey ||
      event.ctrlKey ||
      event.shiftKey,
  )
}

/** Tests only. */
export function _resetBarTap() {
  taps = 0
  barPending.value = null
}
