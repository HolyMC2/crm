// Vendored from muelle/workspace/packages/ui@0.9.0 (8df5e9654f22). DO NOT EDIT: change the package, then run its scripts/vendor.mjs against this directory.
import { computed, onBeforeUnmount, reactive } from 'vue'

// A card that follows the finger and decides on release: the decision deck
// (crm «Por decidir», Revisar), the chat's newest card and the sheet's drag.
//
// The physics are crm/docs/design and the muelle-ui skill's feel.md:
//   - Pointer Events with setPointerCapture; a 10 px slop, then 1:1 tracking
//     that keeps the grab offset (the card never jumps to the finger);
//   - the release velocity comes from the last 100 ms of samples, not the
//     whole drag (a slow drag that ends in a flick is a flick);
//   - springs from the live transform and that velocity: a release flies out
//     at 0.8/0.3, a card that goes back home at 1.0/0.4, the next card rises
//     at 1.0/0.3 from scale 0.96 and 10 px. A card in flight can be caught;
//   - a direction with nothing to do gives like rubber and comes back;
//   - vibrate(10) in the frame a release commits;
//   - under reduced motion nothing flies: a 120 ms crossfade.
//
// What each direction means is the app's (`@muelle/shell-contracts`
// decision.ts `swipeMap`); this file only moves the card.

export const SLOP = 10 // px before a drag starts
export const SIDE_SHARE = 0.3 // of the card's width, sideways
export const UP_SHARE = 0.25 // of the card's height, upwards
export const DOWN_SHARE = 0.25 // of the card's height, downwards
export const FLICK = 0.6 // px per ms: faster than this is a flick
export const FLICK_MIN = 30 // px a flick must travel (a tap jitters a few)
export const VELOCITY_MS = 100 // the release velocity's window
export const FADE_MS = 120 // reduced motion: the crossfade
export const SPRINGS = Object.freeze({
  release: { damping: 0.8, response: 0.3 },
  home: { damping: 1, response: 0.4 },
  next: { damping: 1, response: 0.3 },
  // a panel that opens in place, a sheet that grows with its content
  room: { damping: 1, response: 0.2 },
})
/** What a sheet tells the panels inside it (provide/inject): `give(px)`, the
 * height it is about to lose, so it goes down with them (BottomSheet). */
export const SHEET_ROOM = Symbol('ui-sheet-room')
export const NEXT_SCALE = 0.96
export const NEXT_OFFSET = 10 // px

/** The release velocity in px per ms from `{x, y, t}` samples: the last 100 ms only. */
export function releaseVelocity(samples, windowMs = VELOCITY_MS) {
  if (!Array.isArray(samples) || samples.length < 2) return { vx: 0, vy: 0 }
  const last = samples[samples.length - 1]
  const first = samples.find((s) => last.t - s.t <= windowMs) ?? samples[0]
  const dt = last.t - first.t
  if (dt <= 0) return { vx: 0, vy: 0 }
  return { vx: (last.x - first.x) / dt, vy: (last.y - first.y) / dt }
}

/**
 * Which way a release decides: 'right', 'left', 'up', 'down' or '' (back home).
 * Past the share of the card, or a flick the same way. `allowed` says which
 * directions do something; `lock` 'x' (a card in a thread) only goes sideways.
 */
export function releaseDirection({
  dx = 0,
  dy = 0,
  vx = 0,
  vy = 0,
  width = 1,
  height = 1,
  allowed = {},
  lock = '',
}) {
  const sideways = lock === 'x' || Math.abs(dx) >= Math.abs(dy)
  let dir = ''
  if (sideways) {
    const flick = Math.abs(vx) > FLICK && Math.abs(dx) > FLICK_MIN && Math.sign(vx) === Math.sign(dx)
    if (Math.abs(dx) > width * SIDE_SHARE || flick) dir = dx > 0 ? 'right' : 'left'
  } else if (dy < 0) {
    if (-dy > height * UP_SHARE || (vy < -FLICK && -dy > FLICK_MIN)) dir = 'up'
  } else if (dy > height * DOWN_SHARE || (vy > FLICK && dy > FLICK_MIN)) dir = 'down'
  return dir && allowed[dir] ? dir : ''
}

/** How far into its decision a drag is, 0..1, for the tint and the label. */
export function dragProgress({ dx = 0, dy = 0, width = 1, height = 1, lock = '' }) {
  if (lock === 'x' || Math.abs(dx) >= Math.abs(dy)) return Math.min(Math.abs(dx) / (width * SIDE_SHARE), 1)
  const share = dy < 0 ? UP_SHARE : DOWN_SHARE
  return Math.min(Math.abs(dy) / (height * share), 1)
}

/** The direction a drag points at now (for the hint), whether or not it would commit. */
export function dragDirection({ dx = 0, dy = 0, lock = '' }) {
  if (!dx && !dy) return ''
  if (lock === 'x' || Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'right' : dx < 0 ? 'left' : ''
  return dy < 0 ? 'up' : 'down'
}

/** Past an edge, give less the further it goes (feel.md «Momentum and edges»). */
export function rubberband(overshoot, dimension, c = 0.55) {
  const d = Math.max(Number(dimension) || 1, 1)
  return (overshoot * d * c) / (d + c * Math.abs(overshoot))
}

/**
 * A damped spring at `t` seconds: `{value, velocity}` (velocity in units per
 * second). Damping ratio 1 never overshoots; response is how fast it arrives.
 * Starting from the value on screen with the gesture's velocity is what makes
 * dragging and animating meet without a seam.
 */
export function springAt(t, { from = 0, to = 0, velocity = 0, damping = 1, response = 0.4 }) {
  const w0 = (2 * Math.PI) / Math.max(response, 0.01)
  const a = from - to
  if (damping >= 1) {
    const b = velocity + w0 * a
    const e = Math.exp(-w0 * t)
    return { value: to + (a + b * t) * e, velocity: (b - w0 * (a + b * t)) * e }
  }
  const wd = w0 * Math.sqrt(1 - damping * damping)
  const b = (velocity + damping * w0 * a) / wd
  const e = Math.exp(-damping * w0 * t)
  const cos = Math.cos(wd * t)
  const sin = Math.sin(wd * t)
  return {
    value: to + e * (a * cos + b * sin),
    velocity: e * ((b * wd - damping * w0 * a) * cos - (a * wd + damping * w0 * b) * sin),
  }
}

/** A spring is at rest: within half a pixel and nearly still. */
export function settled({ value, velocity }, to) {
  return Math.abs(value - to) < 0.5 && Math.abs(velocity) < 20
}

/** The person asked their device for less motion. */
export function reducedMotion() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

const frame = (fn) =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(() => fn(Date.now()), 16)
const cancelFrame = (id) =>
  typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id)
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/**
 * One card on its way by itself: off the deck after a decision, or back on it
 * after «Deshacer». `draw({ x, y })` puts each frame on its element; `gone(x, y)`
 * ends it early once it is out of sight. → stop()
 */
export function flight({
  from = { x: 0, y: 0 },
  to = { x: 0, y: 0 },
  velocity = { x: 0, y: 0 },
  spring = SPRINGS.release,
  draw = () => {},
  gone = null,
  done = () => {},
}) {
  const start = now()
  let raf = 0
  let over = false
  const end = () => {
    over = true
    done()
  }
  const step = () => {
    if (over) return
    const t = (now() - start) / 1000
    const x = springAt(t, { from: from.x, to: to.x, velocity: velocity.x, ...spring })
    const y = springAt(t, { from: from.y, to: to.y, velocity: velocity.y, ...spring })
    if ((settled(x, to.x) && settled(y, to.y)) || t > 2) {
      draw(to)
      return end()
    }
    draw({ x: x.value, y: y.value })
    if (gone?.(x.value, y.value)) return end()
    raf = frame(step)
  }
  raf = frame(step)
  return () => {
    over = true
    cancelFrame(raf)
  }
}

/**
 * The gesture of one card on top of a deck (or the newest card of a thread).
 *
 *   const swipe = useSwipeDeck({
 *     allowed: () => ({ right: 'fly', left: 'fly', up: 'open', down: 'open' }),
 *     lock: () => '',            // 'x' in a thread: up and down scroll it
 *     onCommit: (dir) => …,      // a 'fly' direction once the card is gone, an 'open' one at once
 *   })
 *   <article v-on="swipe.handlers" :style="swipe.style.value">…</article>
 *
 * `allowed()[dir]`: 'fly' (the card leaves that way, then commits), 'open'
 * (it commits and goes back home: an editor or a sheet opens) or falsy (it
 * gives like rubber and comes back). `fly(dir)` does the same from a key or a
 * button. `state.lift` (0..1) is how far the next card has risen.
 *
 * A card that fills the screen asks for two more things:
 *   `paint(state)`  draws each move itself, straight on its elements: the state
 *                   is then a plain object and no component renders per frame
 *                   (`style` and `nextStyle` stay at rest);
 *   `live: true`    a 'fly' direction commits in the frame of the release:
 *                   `onCommit(dir, { x, y, lift, velocity, width, height })`, and
 *                   the page sends the card off with `flight()` while the next
 *                   one already answers.
 */
export function useSwipeDeck({
  allowed = () => ({}),
  lock = () => '',
  onCommit = () => {},
  paint = null,
  live = false,
} = {}) {
  const start = {
    x: 0,
    y: 0,
    opacity: 1,
    dragging: false,
    flying: '',
    hint: '',
    progress: 0,
    lift: 0,
  }
  const state = paint ? start : reactive(start)
  const draw = paint ? () => paint(state) : () => {}
  let pointer = null
  let samples = []
  let raf = 0
  let anim = null
  let width = 0
  let height = 0

  function stop() {
    if (raf) cancelFrame(raf)
    raf = 0
    anim = null
  }

  // Spring x and y (and the next card's lift) from where they are now.
  function animate({ to, velocity = { x: 0, y: 0 }, spring, lift = null, done }) {
    stop()
    const start = now()
    const from = { x: state.x, y: state.y, lift: state.lift }
    const run = { done }
    anim = run
    const step = () => {
      if (anim !== run) return
      const t = (now() - start) / 1000
      const x = springAt(t, { from: from.x, to: to.x, velocity: velocity.x, ...spring })
      const y = springAt(t, { from: from.y, to: to.y, velocity: velocity.y, ...spring })
      state.x = x.value
      state.y = y.value
      let lifted = true
      if (lift !== null) {
        const l = springAt(t, { from: from.lift, to: lift, ...SPRINGS.next })
        state.lift = Math.max(0, Math.min(1, l.value))
        lifted = settled(l, lift)
      }
      const gone = run.leave && (Math.abs(state.x) > width + 40 || Math.abs(state.y) > height + 40)
      if (gone || (settled(x, to.x) && settled(y, to.y) && lifted) || t > 2) {
        if (!gone) {
          state.x = to.x
          state.y = to.y
        }
        if (lift !== null) state.lift = lift
        anim = null
        raf = 0
        draw()
        run.done?.()
        return
      }
      draw()
      raf = frame(step)
    }
    raf = frame(step)
    return run
  }

  function home(velocity) {
    state.flying = ''
    state.hint = ''
    state.progress = 0
    if (reducedMotion()) {
      stop()
      Object.assign(state, { x: 0, y: 0, lift: 0 })
      draw()
      return
    }
    animate({ to: { x: 0, y: 0 }, velocity, spring: SPRINGS.home, lift: 0 })
  }

  function haptic() {
    if (typeof navigator !== 'undefined') navigator.vibrate?.(10)
  }

  function commit(dir, velocity = { x: 0, y: 0 }) {
    const how = allowed()[dir]
    if (!how) return home(velocity)
    haptic()
    if (how !== 'fly') {
      home(velocity)
      onCommit(dir)
      return
    }
    if (live) {
      const from = { x: state.x, y: state.y, lift: state.lift, velocity, width, height }
      rest()
      onCommit(dir, from)
      return
    }
    state.flying = dir
    state.hint = dir
    state.progress = 1
    if (reducedMotion()) {
      // gentler, not nothing: the card fades where it is
      stop()
      state.opacity = 0
      raf = frame(() => {
        raf = 0
        setTimeout(() => finish(dir), FADE_MS)
      })
      return
    }
    const far = { right: { x: width * 1.6, y: state.y }, left: { x: -width * 1.6, y: state.y } }
    const to = far[dir] || { x: state.x, y: dir === 'up' ? -height * 1.6 : height * 1.6 }
    const run = animate({ to, velocity, spring: SPRINGS.release, lift: 1, done: () => finish(dir) })
    run.leave = true
  }

  function finish(dir) {
    if (state.flying !== dir) return
    onCommit(dir)
    reset()
  }

  /** The card on top changed (or must come back): no motion left over. */
  function reset() {
    rest()
    draw()
  }

  function rest() {
    stop()
    Object.assign(state, { x: 0, y: 0, opacity: 1, dragging: false, flying: '', hint: '', progress: 0, lift: 0 })
    pointer = null
    samples = []
  }

  function measure(el) {
    const box = el?.getBoundingClientRect?.()
    const screen = typeof window !== 'undefined' ? window : { innerWidth: 400, innerHeight: 700 }
    // a card never measured (a key before any touch) flies the screen's width
    width = box?.width > 1 ? box.width : screen.innerWidth || 400
    height = box?.height > 1 ? box.height : screen.innerHeight || 700
  }

  function onPointerdown(event) {
    if (event.button !== undefined && event.button !== 0) return
    // a press on a control inside the card is that control's, not a drag
    if (event.target?.closest?.('button, a, input, select, textarea, [data-no-swipe]')) return
    measure(event.currentTarget)
    // a card in flight is caught where it is: the grab keeps its offset
    const caught = Boolean(anim) || state.flying
    stop()
    state.flying = ''
    state.opacity = 1
    pointer = {
      id: event.pointerId,
      el: event.currentTarget,
      x: event.clientX - state.x,
      y: event.clientY - state.y,
      started: caught,
      sx: event.clientX,
      sy: event.clientY,
    }
    samples = [{ x: state.x, y: state.y, t: now() }]
    if (caught) {
      state.dragging = true
      event.currentTarget?.setPointerCapture?.(event.pointerId)
    }
  }

  function onPointermove(event) {
    if (!pointer || event.pointerId !== pointer.id) return
    const mx = event.clientX - pointer.sx
    const my = event.clientY - pointer.sy
    if (!pointer.started) {
      if (Math.hypot(mx, my) < SLOP) return
      // in a thread a vertical move is the thread's scroll, never the card's
      if (lock() === 'x' && Math.abs(my) > Math.abs(mx)) {
        pointer = null
        return
      }
      pointer.started = true
      state.dragging = true
      pointer.el?.setPointerCapture?.(event.pointerId)
    }
    let dx = event.clientX - pointer.x
    let dy = lock() === 'x' ? 0 : event.clientY - pointer.y
    const can = allowed()
    const dir = dragDirection({ dx, dy, lock: lock() })
    // a way with nothing to do gives like rubber
    if (dir && !can[dir]) {
      if (dir === 'left' || dir === 'right') dx = rubberband(dx, width)
      else dy = rubberband(dy, height)
    }
    state.x = dx
    state.y = dy
    state.hint = dir && can[dir] ? dir : ''
    state.progress = state.hint ? dragProgress({ dx, dy, width, height, lock: lock() }) : 0
    if (state.hint === 'left' || state.hint === 'right' || (live && state.hint)) state.lift = state.progress
    draw()
    samples.push({ x: dx, y: dy, t: now() })
    if (samples.length > 24) samples.splice(0, samples.length - 24)
  }

  function onPointerup(event) {
    if (!pointer || event.pointerId !== pointer.id) return
    const started = pointer.started
    pointer = null
    state.dragging = false
    if (!started) return
    const { vx, vy } = releaseVelocity(samples)
    const dir = releaseDirection({
      dx: state.x,
      dy: state.y,
      vx,
      vy,
      width,
      height,
      allowed: allowed(),
      lock: lock(),
    })
    const velocity = { x: vx * 1000, y: vy * 1000 }
    if (dir) commit(dir, velocity)
    else home(velocity)
  }

  function onPointercancel() {
    if (!pointer) return
    pointer = null
    state.dragging = false
    home()
  }

  /** A key or a button decides the same way a swipe does. */
  function fly(dir, el) {
    if (state.flying) return
    if (el || !width) measure(el)
    commit(dir)
  }

  onBeforeUnmount(stop)

  const style = computed(() => {
    const turn = state.x / 24
    return {
      transform:
        state.x || state.y ? `translate3d(${state.x}px, ${state.y}px, 0) rotate(${turn}deg)` : undefined,
      opacity: state.opacity === 1 ? undefined : state.opacity,
      transition: state.opacity === 1 ? undefined : `opacity ${FADE_MS}ms linear`,
      willChange: state.dragging || state.flying ? 'transform' : undefined,
    }
  })

  // the card under the top one: it rises as the top one leaves
  const nextStyle = computed(() => {
    const scale = NEXT_SCALE + (1 - NEXT_SCALE) * state.lift
    const y = NEXT_OFFSET * (1 - state.lift)
    return { transform: `translate3d(0, ${y}px, 0) scale(${scale})` }
  })

  return {
    state,
    style,
    nextStyle,
    fly,
    reset,
    handlers: { pointerdown: onPointerdown, pointermove: onPointermove, pointerup: onPointerup, pointercancel: onPointercancel },
  }
}
