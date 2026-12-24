import { onBeforeUnmount, watch } from 'vue'

const NEAR_PX = 120

/**
 * A chat's list opens on its newest message and stays there while the reader is
 * at the end: a message that arrives, a photo that loads or the keyboard moves
 * nothing under them. Whoever scrolled up to read is left where they are.
 * @param el the scroller (a template ref); its content is its first element
 * @param chat what conversation it shows: another one starts at its end
 */
export function useStickToEnd(el, chat) {
  let atEnd = true
  let top = 0
  const toEnd = () => {
    const box = el.value
    if (box && atEnd) box.scrollTop = box.scrollHeight
  }
  const onScroll = () => {
    const box = el.value
    if (!box) return
    // only a scroll up leaves the end: a photo that loaded meanwhile moved it away
    if (box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_PX)
      atEnd = true
    else if (box.scrollTop < top) atEnd = false
    top = box.scrollTop
  }
  const sizes =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(toEnd)
  watch(
    el,
    (box, before) => {
      before?.removeEventListener('scroll', onScroll)
      sizes?.disconnect()
      if (!box) return
      box.addEventListener('scroll', onScroll, { passive: true })
      sizes?.observe(box)
      if (box.firstElementChild) sizes?.observe(box.firstElementChild)
    },
    { immediate: true, flush: 'post' },
  )
  watch(
    chat,
    () => {
      atEnd = true
      toEnd()
    },
    { flush: 'post' },
  )
  onBeforeUnmount(() => {
    el.value?.removeEventListener('scroll', onScroll)
    sizes?.disconnect()
  })
}
