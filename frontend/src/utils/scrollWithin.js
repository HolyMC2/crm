// Bring an element into view by scrolling only the list that holds it.
// `scrollIntoView` also scrolls every scrolling ancestor, the shell's page and
// the document included: opening a conversation in the Bandeja lifted the whole
// screen by a few hundred px and left a blank band under it.

/** The nearest ancestor that scrolls vertically and has something to scroll. */
export function scrollParent(el) {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const overflowY = getComputedStyle(p).overflowY
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      p.scrollHeight > p.clientHeight
    )
      return p
  }
  return null
}

/**
 * @param {Element} el
 * @param {{ block?: 'start' | 'center' | 'end' | 'nearest', behavior?: ScrollBehavior }} [options]
 *   `end` puts the element's bottom at the list's bottom (a chat's latest
 *   message); `start` its top at the list's top, less its `scroll-margin-top`
 *   as scrollIntoView does (a section under a sticky bar); `center` its middle
 *   at the list's middle (a row another page sent the worker to); `nearest`
 *   moves the list only as far as it takes to show the element, and not at all
 *   when it shows already (a refusal's line under the row it is about).
 * @returns {boolean} whether a list scrolled
 */
export function scrollWithin(
  el,
  { block = 'start', behavior = 'smooth' } = {},
) {
  const box = scrollParent(el)
  if (!box) return false
  const margin =
    block === 'start'
      ? parseFloat(getComputedStyle(el).scrollMarginTop) || 0
      : 0
  const top =
    box.scrollTop +
    el.getBoundingClientRect().top -
    box.getBoundingClientRect().top -
    margin
  const height = el.getBoundingClientRect().height
  if (block === 'nearest') {
    const below = top + height - (box.scrollTop + box.clientHeight)
    if (top >= box.scrollTop && below <= 0) return false
    const to =
      top < box.scrollTop || height > box.clientHeight
        ? top
        : top + height - box.clientHeight
    box.scrollTo({ top: Math.max(0, to), behavior })
    return true
  }
  const target =
    block === 'end'
      ? top + height - box.clientHeight
      : block === 'center'
        ? top - (box.clientHeight - height) / 2
        : top
  box.scrollTo({ top: Math.max(0, target), behavior })
  return true
}
