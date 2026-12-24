import { onBeforeUnmount, onMounted, ref } from 'vue'

/** Whether the on-screen keyboard is up. */
export const keyboardOpen = ref(false)
/** The keyboard leaves so little (a tablet or a phone lying down: about 110 px) that only the field and what it finds fit: the shell drops its top bar, and what a page marks `yields` leaves too. */
export const keyboardCramps = ref(false)
const CRAMPED_PX = 260

let tallest = 0
let wide = null
let bound = false

export function measureKeyboard() {
  const vv = window.visualViewport
  if (!vv) return (keyboardCramps.value = keyboardOpen.value = false)
  const landscape = window.innerWidth > window.innerHeight + 120
  if (landscape !== wide) {
    wide = landscape
    tallest = 0
  }
  tallest = Math.max(tallest, vv.height, window.innerHeight)
  keyboardOpen.value = vv.height < tallest * 0.75
  keyboardCramps.value = keyboardOpen.value && vv.height < CRAMPED_PX
  return keyboardOpen.value
}

const WRITES =
  'input, textarea, [contenteditable]:not([contenteditable="false"])'

/** The field being written, brought back when the keyboard is over it: the browser does this itself, except on a page that turned since it opened. */
export function keepFieldInSight() {
  const field = document.activeElement
  if (!keyboardOpen.value || !field?.matches?.(WRITES)) return
  const { offsetTop, height } = window.visualViewport
  const { top, bottom } = field.getBoundingClientRect()
  const inSight = top >= offsetTop && bottom <= offsetTop + height
  // a page being written, taller than what is left: the browser follows its cursor
  if (!inSight && bottom - top < height)
    field.scrollIntoView({ block: 'center' })
}

// The browser's own scroll goes first; it ends within this time.
const SETTLES_MS = 350
let settling = 0
function onResize() {
  clearTimeout(settling)
  if (measureKeyboard()) settling = setTimeout(keepFieldInSight, SETTLES_MS)
}

export function watchKeyboard() {
  if (bound || typeof window === 'undefined' || !window.visualViewport) return
  bound = true
  // The first measure waits for the first frame: the viewport read right
  // after the mount forced a layout of the fresh tree (a quarter second on a
  // phone), and the keyboard is down while the shell mounts anyway.
  if (typeof requestAnimationFrame === 'function')
    requestAnimationFrame(measureKeyboard)
  else measureKeyboard()
  window.visualViewport.addEventListener('resize', onResize)
}

/**
 * The box of a layer that fills the phone's screen, as a style: the part of the
 * page the keyboard leaves in sight. Android shrinks the page itself
 * (index.html, resizes-content); an iPhone keeps it tall and slides it, so a
 * layer pinned to the page would end under the keyboard. Null without a visual
 * viewport, and while the person has zoomed in.
 */
export function useVisibleArea() {
  const area = ref(null)
  const viewport = typeof window === 'undefined' ? null : window.visualViewport
  function read() {
    area.value =
      viewport.scale > 1.01
        ? null
        : { top: `${viewport.offsetTop}px`, height: `${viewport.height}px` }
  }
  if (!viewport) return area
  onMounted(() => {
    read()
    viewport.addEventListener('resize', read)
    viewport.addEventListener('scroll', read)
  })
  onBeforeUnmount(() => {
    viewport.removeEventListener('resize', read)
    viewport.removeEventListener('scroll', read)
  })
  return area
}
