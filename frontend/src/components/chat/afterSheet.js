/**
 * Runs `then` once a sheet is off the page. It says it closed as it starts to
 * leave, and hands the focus back when it is gone: whatever took the field or
 * opened before that would lose it. A second at most, for a page that paints nothing.
 * @param {Element | null} el something inside the sheet
 * @param {() => void} then
 */
export function afterSheet(el, then) {
  const until = performance.now() + 1000
  const look = () => {
    if (performance.now() < until && el?.isConnected)
      return setTimeout(look, 30)
    setTimeout(then, 30)
  }
  look()
}
