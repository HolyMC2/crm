// Vendored from muelle/workspace/packages/ui@0.8.0 (8e23cfa71472). DO NOT EDIT: change the package, then run its scripts/vendor.mjs against this directory.
// Moves what changed place without laying the page out again: the page takes its
// final shape at once, and each element that moved is drawn from where it was
// (`translate`, `clip-path` and `opacity` only) while one of swipe.js's springs
// takes it home. The sheet (BottomSheet) and the panels that open in place
// (ExpandTransition) move through here.
//
// A glide is one length in px and the elements that follow it. Two glides may
// move the same element (a sheet still rising whose content arrives): what each
// asks for is added up. It can be read, stopped or sent elsewhere at any moment,
// and goes on from where it is at the speed it had.
import { reducedMotion, settled, springAt, SPRINGS } from './swipe'

const FRAME = 1 / 60 // s between the points a motion is drawn through
const LONGEST = 1.5 // s
/** ms drawn at rest before the page is laid out again under it (`go`'s `rest`). */
export const REST = 40

const clock = () =>
  Number(globalThis.document?.timeline?.currentTime ?? performance.now())

/** Nothing glides: the person asked for less motion, or the browser cannot. */
export const still = () =>
  typeof Element === 'undefined' ||
  !Element.prototype.animate ||
  reducedMotion()

// One record per element, whoever moves it: { asks: Map(glide → {pose, hold}), anim, was }.
const drawn = new WeakMap()
const STYLES = ['translate', 'clipPath', 'opacity', 'marginBottom']

function poseIn(record, seconds) {
  const sum = { y: 0, top: 0, bottom: 0, opacity: 1, round: '' }
  for (const [glide, { pose }] of record.asks) {
    const p = pose(glide.valueIn(seconds))
    sum.y += p.y || 0
    sum.top += p.top || 0
    sum.bottom += p.bottom || 0
    sum.opacity *= p.opacity ?? 1
    sum.round ||= p.round || ''
  }
  return sum
}

const px = (value) => `${Math.round(value * 100) / 100}px`
const off = (value) => Math.abs(value) > 0.01

// Only what moves in some frame is written, so nothing else becomes a layer or
// gets clipped. Without rounded corners the cut leaves the other edges alone:
// a shadow or a focus ring past them stays whole. With them the cut holds until
// the glide ends, also at rest: something past the box is waiting behind it.
function styles(poses) {
  const uses = {
    y: poses.some((p) => off(p.y)),
    top: poses.some((p) => off(p.top)),
    cut: poses.some((p) => p.round || off(p.top) || off(p.bottom)),
    fade: poses.some((p) => p.opacity < 0.999),
  }
  return poses.map((p) => {
    const side = p.round ? '0px' : '-100vw'
    const top = uses.top || p.round ? px(p.top) : '-100vh'
    return {
      ...(uses.y ? { translate: `0px ${px(p.y)}` } : {}),
      ...(uses.cut
        ? {
            clipPath: `inset(${top} ${side} ${px(p.bottom)} ${side}${p.round ? ` round ${p.round}` : ''})`,
          }
        : {}),
      ...(uses.fade
        ? { opacity: Math.max(0, Math.min(1, p.opacity)).toFixed(3) }
        : {}),
    }
  })
}

function draw(el) {
  const record = drawn.get(el)
  if (!record) return
  record.anim?.cancel()
  record.anim = null
  // Its style says where it ends; the motion runs over it.
  const [rest] = styles([poseIn(record, Infinity)])
  for (const name of ['translate', 'clipPath', 'opacity'])
    el.style[name] = rest[name] ?? record.was[name]
  let hold = 0
  let left = 0
  for (const [glide, ask] of record.asks) {
    hold += ask.hold
    left = Math.max(left, glide.left())
  }
  el.style.marginBottom = hold
    ? px(record.margin - hold)
    : record.was.marginBottom
  if (!left || still()) return
  const points = Math.max(2, Math.ceil(left / FRAME) + 1)
  record.anim = el.animate(
    styles(
      Array.from({ length: points }, (_, i) =>
        poseIn(record, (left * i) / (points - 1)),
      ),
    ),
    { duration: left * 1000, easing: 'linear' },
  )
  for (const glide of record.asks.keys()) glide.follow(record.anim)
}

function release(el, glide) {
  const record = drawn.get(el)
  if (!record?.asks.delete(glide)) return
  if (record.asks.size) return draw(el)
  record.anim?.cancel()
  for (const name of STYLES) el.style[name] = record.was[name]
  drawn.delete(el)
}

/** One length in px, the spring that moves it and the elements that follow. */
export function createGlide() {
  const els = new Set()
  let path = { from: 0, to: 0, velocity: 0 }
  let span = 0 // s the motion takes; 0: at rest
  let began = null // on the document's timeline; null until its first frame
  let timer = 0
  let wait = 0 // ms at rest before it is over
  let onDone = null

  const elapsed = () => (began === null ? 0 : (clock() - began) / 1000)
  const at = (t) =>
    t >= span ? { value: path.to, velocity: 0 } : springAt(t, path)

  function finish() {
    clearTimeout(timer)
    span = 0
    path = { from: path.to, to: path.to, velocity: 0 }
    for (const el of els) draw(el)
    const done = onDone
    onDone = null
    done?.()
  }

  const glide = {
    /** Where it is now. */
    get value() {
      return at(elapsed()).value
    },
    /** How fast it goes, in px per second. */
    get velocity() {
      return at(elapsed()).velocity
    },
    get to() {
      return path.to
    },
    get moving() {
      return span > 0
    },
    left: () => (span ? Math.max(0, span - elapsed()) : 0),
    valueIn: (seconds) => at(elapsed() + seconds).value,
    /** Its time starts with the first frame that shows it. */
    follow(anim) {
      if (began !== null || !span) return
      const mine = path
      anim.ready?.then(
        () => {
          if (path !== mine || began !== null) return
          began = Number(anim.startTime ?? clock())
          clearTimeout(timer)
          timer = setTimeout(finish, span * 1000 + wait)
        },
        () => {},
      )
    },
    /**
     * `el` follows: `pose(value)` answers `{ y, top, bottom, opacity, round }`:
     * px down, px cut from the top and the bottom edge, and the corners of the
     * cut. `hold`: px the element's box keeps past its place while it moves, for
     * a list that gives up room to what opens over it.
     */
    bind(el, pose, hold = 0) {
      let record = drawn.get(el)
      if (!record) {
        record = {
          asks: new Map(),
          anim: null,
          was: Object.fromEntries(STYLES.map((s) => [s, el.style[s] || ''])),
          margin: null, // its own, read before the first hold
        }
        drawn.set(el, record)
      }
      if (hold && record.margin === null)
        record.margin = parseFloat(getComputedStyle(el).marginBottom) || 0
      record.asks.set(glide, { pose, hold })
      els.add(el)
    },
    /** Stop there: under a finger, or at rest. */
    set(value) {
      clearTimeout(timer)
      onDone = null
      span = 0
      path = { from: value, to: value, velocity: 0 }
      for (const el of els) draw(el)
    },
    /**
     * Go to `to` from where it is, at the speed it has. `through`: it is over
     * when it gets there, not when it comes to rest (what leaves the screen).
     * `rest`: ms it stays there before it is over.
     */
    go({
      to,
      from = glide.value,
      velocity = glide.velocity,
      spring = SPRINGS.room,
      through = false,
      rest = 0,
      done = null,
    }) {
      clearTimeout(timer)
      onDone = done
      wait = rest
      path = { from, to, velocity, ...spring }
      began = null
      span = LONGEST
      const over = (t) => {
        const now = springAt(t, path)
        return through && from !== to
          ? Math.sign(to - from) !== Math.sign(to - now.value)
          : settled(now, to)
      }
      let t = 0
      while (t < LONGEST && !over(t)) t += FRAME
      span = still() || !els.size ? 0 : t
      if (!span) return finish()
      // A page out of sight draws no frame to start with.
      timer = setTimeout(finish, span * 1000 + wait + 250)
      for (const el of els) draw(el)
    },
    /** The place it is measured from moved: same motion, `by` px further. */
    shift(by) {
      path = { ...path, from: path.from + by, to: path.to + by }
    },
    /** Everyone goes back to their own place and style. */
    end() {
      clearTimeout(timer)
      onDone = null
      span = 0
      path = { from: 0, to: 0, velocity: 0 }
      for (const el of els) release(el, glide)
      els.clear()
    },
  }
  return glide
}

const box = (el) => {
  const { top, bottom, height } = el.getBoundingClientRect()
  return { top, bottom, height }
}

// Its own fill, edge or shadow: what would show past its old size.
function paints(el) {
  const css = getComputedStyle(el)
  return (
    !/^(?:transparent|rgba\(.*, 0\))$/.test(css.backgroundColor) ||
    css.backgroundImage !== 'none' ||
    css.boxShadow !== 'none' ||
    parseFloat(css.borderBottomWidth) > 0 ||
    parseFloat(css.borderTopWidth) > 0
  )
}

// A moved box holds the `fixed` elements inside it, so those are left out and
// their neighbours move one by one.
function* solid(el) {
  if (el.matches('.fixed, script, style, template')) return
  const { width, height } = el.getBoundingClientRect()
  if (el.querySelector('.fixed') || (!width && !height))
    for (const child of el.children) yield* solid(child)
  else yield el
}

/**
 * What opening `el` moves, read with `el` in the page and with its place taken
 * away, in one go: the elements under it (or over it, in a box that hangs from
 * its foot), the boxes around it that grow, and the lists that give up room.
 * Answers `{ size, bind(glide), sheet }`: `size` is the glide's length with the
 * panel shut (0 is open), `sheet` how much shorter its sheet gets without it.
 */
export function measureOpening(el, { rise = false } = {}) {
  const screen = window.innerHeight
  const surface = el.closest('[data-ui-sheet]')
  const open = box(el)
  const around = []
  const levels = []
  for (
    let node = el;
    node && node !== document.body && node !== surface;
    node = node.parentElement
  ) {
    const beside = []
    for (const way of ['nextElementSibling', 'previousElementSibling'])
      for (let next = node[way]; next; next = next[way]) {
        if (next.matches('[data-ui-sheet-actions], [data-ui-sheet-footer]'))
          continue // the sheet keeps its foot in place itself
        const r = next.getBoundingClientRect()
        if (r.height && way === 'nextElementSibling' && r.top - open.height > screen) break
        if (r.height && way === 'previousElementSibling' && r.bottom + open.height < 0) break
        for (const part of solid(next)) beside.push({ el: part, open: box(part) })
      }
    levels.push(beside)
    around.push({ el: node, open: box(node), scroll: node.scrollTop })
  }
  const frame = surface && box(surface)

  // Its place taken away: the box stays (its scroll and its focus with it) but
  // out of the flow, and marked hidden for the rules that count children.
  const { display } = getComputedStyle(el)
  const [style, hidden] = [el.getAttribute('style'), el.hasAttribute('hidden')]
  el.setAttribute('hidden', '')
  el.style.setProperty('display', display, 'important')
  Object.assign(el.style, {
    position: getComputedStyle(el).position === 'fixed' ? 'fixed' : 'absolute',
    width: `${el.offsetWidth}px`,
    height: `${open.height}px`,
  })
  const shutFrame = surface && box(surface)
  const lift = surface ? shutFrame.top - frame.top : 0
  const moved = []
  const grown = []
  for (const [i, beside] of levels.entries()) {
    for (const part of beside) {
      const shut = box(part.el)
      shut.top -= lift
      shut.bottom -= lift
      const down = part.open.top - shut.top
      const less = shut.height - part.open.height
      const seen = [part.open, shut].some((r) => r.bottom > 0 && r.top < screen)
      if (seen && (Math.abs(down) > 0.5 || Math.abs(less) > 0.5))
        moved.push({ el: part.el, down, less })
    }
    const holder = around[i + 1]
    if (!holder) break
    const shut = box(holder.el)
    const top = shut.top - lift - holder.open.top
    const bottom = holder.open.bottom - (shut.bottom - lift)
    if (i === 0) holder.above = top
    if (Math.abs(top) < 0.5 && Math.abs(bottom) < 0.5) break // nothing past it moves
    grown.push({ el: holder.el, top, bottom })
  }
  if (style === null) el.removeAttribute('style')
  else el.setAttribute('style', style)
  if (!hidden) el.removeAttribute('hidden')
  for (const { el: node, scroll } of around)
    if (node.scrollTop !== scroll) node.scrollTop = scroll

  // Past the foot of the screen nothing is seen to move: a long list opens at
  // the pace of the part that shows.
  const reach = rise ? open.height : Math.min(open.height, screen - open.top)
  const size = open.bottom > 0 && reach > 0 ? reach : 0
  const part = (all, value) =>
    all - Math.sign(all) * Math.min(Math.abs(all), size) * (1 - value / size)
  const above = around[1]?.above || 0
  return {
    size,
    sheet: surface ? frame.height - shutFrame.height : 0,
    bind(glide) {
      glide.bind(el, (v) => ({
        y: rise ? v : part(above, v),
        bottom: part(open.height, v),
        // Over the page it is solid from the start: nothing shows through it.
        opacity: rise ? 1 : 1 - v / size,
      }))
      for (const { el: node, top, bottom } of grown)
        if (paints(node))
          glide.bind(node, (v) => ({
            top: part(Math.max(0, top), v),
            bottom: part(Math.max(0, bottom), v),
          }))
      for (const { el: node, down, less } of moved) {
        // A list that gives up its foot keeps it until the panel is in place.
        const gives = less > 0.5 && down > -0.5 ? less : 0
        const grows = less < -0.5 && paints(node) ? -less : 0
        glide.bind(
          node,
          (v) => ({
            y: -part(down, v),
            bottom: gives ? gives - part(gives, v) : part(grows, v),
          }),
          gives,
        )
      }
    },
  }
}
