// Vendored from muelle/workspace/packages/ui@0.7.1 (87ab7837c0c0). DO NOT EDIT: change the package, then run its scripts/vendor.mjs against this directory.
import { ref } from 'vue'

// True while the phone shell's command bar is mounted: ui/Fab then teleports
// into its #shell-primary-action slot instead of floating over the page.
export const primaryDock = ref(false)
// How many docked actions keep their word there right now (ui/Fab
// dock="extended", a record's next step): the shell shrinks its search to an
// icon so the word fits.
export const primaryDockExtended = ref(0)
// The width in px the bar can give a docked action that keeps its word, with
// the bar's search at its icon. The shell that owns the bar measures it
// (watchDockRoom); where nothing measures, every word fits.
export const primaryDockRoom = ref(Infinity)

const SLOT = 'shell-primary-action'
const TOOLS = 'shell-page-tools'

// What a docked list's search pill keeps past its icon, in rem: a few letters.
const PILL_LETTERS = 5

// The least a control of the bar takes. The bar's own search shrinks to the
// square it is as an icon. A docked list's tools add up their controls; their
// search pill never shrinks, so it counts as its icon and a few letters. A
// hidden control takes nothing.
function least(el, rem, inTools = false) {
  if (!el.getClientRects().length) return 0
  const style = getComputedStyle(el)
  const grows = parseFloat(style.flexGrow) > 0
  const holds =
    inTools &&
    grows &&
    el.children.length &&
    !el.classList.contains('dock-pill')
  if (el.id === TOOLS || holds) {
    const gap = parseFloat(style.columnGap) || 0
    const shown = [...el.children]
      .map((child) => least(child, rem, true))
      .filter(Boolean)
    return (
      shown.reduce((sum, width) => sum + width, 0) +
      gap * Math.max(shown.length - 1, 0)
    )
  }
  if (!grows) return el.offsetWidth
  return inTools ? el.offsetHeight + PILL_LETTERS * rem : el.offsetHeight
}

/** The room the bar leaves its docked action: its width less its padding, its
 *  gaps and every other control it shows at their least. */
export function dockRoom(bar) {
  const style = getComputedStyle(bar)
  const gap = parseFloat(style.columnGap) || 0
  const rem =
    parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  let room =
    bar.clientWidth -
    (parseFloat(style.paddingLeft) || 0) -
    (parseFloat(style.paddingRight) || 0)
  for (const child of bar.children) {
    if (child.id === SLOT) continue
    const width = least(child, rem)
    if (width) room -= width + gap
  }
  return Math.floor(room)
}

/** Keep primaryDockRoom current for this bar: on a resize at once (its
 *  callback runs after layout), on a change of what it shows once a frame
 *  however many arrive. Returns the stop. */
export function watchDockRoom(bar) {
  if (!bar || typeof ResizeObserver === 'undefined') return () => {}
  let frame = 0
  const measure = () => {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    primaryDockRoom.value = dockRoom(bar)
  }
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(measure)
  }
  const resized = new ResizeObserver(measure)
  resized.observe(bar)
  const changed = new MutationObserver(schedule)
  changed.observe(bar, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'hidden'],
  })
  measure()
  return () => {
    if (frame) cancelAnimationFrame(frame)
    resized.disconnect()
    changed.disconnect()
    primaryDockRoom.value = Infinity
  }
}
