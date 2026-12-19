// Vendored from muelle/workspace/packages/ui@0.6.0 (2f14e58e8d64). DO NOT EDIT: change the package, then run its scripts/vendor.mjs against this directory.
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

// The least a control of the bar takes: one that grows (the search, a docked
// list's pill) shrinks to the square it is as an icon, the docked tools add
// up their own controls, and a hidden one takes nothing.
function least(el) {
  if (!el.getClientRects().length) return 0
  if (el.id === TOOLS) {
    const gap = parseFloat(getComputedStyle(el).columnGap) || 0
    const shown = [...el.children].map(least).filter(Boolean)
    return (
      shown.reduce((sum, width) => sum + width, 0) +
      gap * Math.max(shown.length - 1, 0)
    )
  }
  return parseFloat(getComputedStyle(el).flexGrow) > 0
    ? el.offsetHeight
    : el.offsetWidth
}

/** The room the bar leaves its docked action: its width less its padding, its
 *  gaps and every other control it shows at their least. */
export function dockRoom(bar) {
  const style = getComputedStyle(bar)
  const gap = parseFloat(style.columnGap) || 0
  let room =
    bar.clientWidth -
    (parseFloat(style.paddingLeft) || 0) -
    (parseFloat(style.paddingRight) || 0)
  for (const child of bar.children) {
    if (child.id === SLOT) continue
    const width = least(child)
    if (width) room -= width + gap
  }
  return Math.floor(room)
}

/** Keep primaryDockRoom current for this bar (its size and what it shows);
 *  returns the stop. */
export function watchDockRoom(bar) {
  if (!bar || typeof ResizeObserver === 'undefined') return () => {}
  const measure = () => {
    primaryDockRoom.value = dockRoom(bar)
  }
  const resized = new ResizeObserver(measure)
  resized.observe(bar)
  const changed = new MutationObserver(measure)
  changed.observe(bar, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'hidden'],
  })
  measure()
  return () => {
    resized.disconnect()
    changed.disconnect()
    primaryDockRoom.value = Infinity
  }
}
