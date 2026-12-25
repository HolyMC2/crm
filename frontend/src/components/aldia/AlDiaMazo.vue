<template>
  <!-- The stack: the card on top, the two under it (ready before they come
       up) and the ones on their way out. A finger moves the card itself, 1:1;
       a release decides in its frame, and the next card already answers while
       the last one still flies. Every move is painted straight on the
       elements (transform and opacity only), so no component renders per
       frame. «Deshacer» brings a card back from where it went. -->
  <div
    ref="box"
    class="relative isolate min-h-0 flex-1"
    data-al-dia-mazo
    @pointerdown="down"
    @pointermove="(event) => swipe.handlers.pointermove(event)"
    @pointerup="up"
    @pointercancel="up"
  >
    <AlDiaCard
      v-for="{ card, depth } in stack"
      :key="card.id"
      :ref="(el) => keep(card.id, el)"
      :card="card"
      :detail="details[card.id] || NONE"
      :state="states[card.id] || NONE"
      :notes="notes[card.id] || EMPTY"
      :option="choice[card.id] || ''"
      :money="money"
      :reach="reachOf(card, details[card.id])"
      :inert="depth !== 0 || undefined"
      :aria-hidden="depth !== 0 ? 'true' : undefined"
      :style="{ zIndex: depth < 0 ? 40 : 10 - depth }"
      :data-depth="depth"
      @option="(key) => $emit('option', card, key)"
      @guard="(action) => $emit('guard', action)"
      @photo="(images) => $emit('photo', images)"
    />
  </div>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AlDiaCard from '@/components/aldia/AlDiaCard.vue'
import {
  FADE_MS,
  NEXT_OFFSET,
  NEXT_SCALE,
  SPRINGS,
  flight,
  reducedMotion,
  useSwipeDeck,
} from '@/components/ui/swipe.js'

const props = defineProps({
  /** The deck, in order; the first three are drawn. */
  cards: { type: Array, default: () => [] },
  details: { type: Object, default: () => ({}) },
  states: { type: Object, default: () => ({}) },
  notes: { type: Object, default: () => ({}) },
  choice: { type: Object, default: () => ({}) },
  money: { type: Function, required: true },
  reachOf: { type: Function, default: () => [] },
  /** way → 'fly' (it leaves and decides), 'open' (it asks something first) or ''. */
  can: { type: Function, default: () => ({}) },
  /** way → the word the card says while it is dragged that way. */
  words: { type: Object, default: () => ({}) },
  /** A panel is open: a touch on the card closes it instead of moving it. */
  busy: { type: Boolean, default: false },
})
const emit = defineEmits([
  'decide',
  'ask',
  'option',
  'guard',
  'photo',
  'touch',
  'hold',
])

// the same empty ones each time: a card whose data did not change does not render again
const NONE = Object.freeze({})
const EMPTY = Object.freeze([])
const WAY = { right: 'yes', left: 'no', down: 'later', up: 'muelle' }
// where each way takes the card, in cards of width and height
const EXIT = {
  yes: [1.5, 0],
  no: [-1.5, 0],
  later: [0, 1.4],
  muelle: [0, -1.5],
  pass: [1.5, -1],
}

const box = ref(null)
const els = new Map()
function keep(id, el) {
  if (!el) return els.delete(id)
  const fresh = !els.has(id)
  els.set(id, el)
  // a card just drawn takes its place under the deck before it is painted
  const depth = props.cards.findIndex((card) => card.id === id)
  if (fresh && depth > 0) rise(id, depth, 0)
}
const rootOf = (id) => els.get(id)?.root || null

// The third card is drawn once the deck is still, so the frame that settles a
// card only has to show the next one, already there.
const third = ref(false)
let idle = 0
function drawThird() {
  clearTimeout(idle)
  idle = setTimeout(() => (third.value = true), 60)
}
// cards on their way out: still drawn over the deck, touched by nobody
const leaving = ref([])
const stack = computed(() => {
  const live = props.cards.slice(0, third.value ? 3 : 2)
  return [
    ...leaving.value
      .filter((card) => !live.some((other) => other.id === card.id))
      .map((card) => ({ card, depth: -1 })),
    ...live.map((card, depth) => ({ card, depth })),
  ]
})
const top = computed(() => props.cards[0] || null)

const size = () => ({
  width: box.value?.clientWidth || 360,
  height: box.value?.clientHeight || 520,
})
function place(el, x, y) {
  el.style.transform =
    x || y
      ? `translate3d(${x}px, ${y}px, 0) rotate(${(x / (el.offsetWidth || 360)) * 7}deg)`
      : 'none'
}
/** The tint and the word: nothing under a nudge, all of it where a release decides. */
function colour(id, way, progress) {
  const card = els.get(id)
  if (!card?.tint) return
  const { tint, stamp } = card
  const said = way ? props.words[way] || '' : ''
  if (tint.dataset.way !== way) {
    tint.dataset.way = stamp.dataset.way = way
    if (said) stamp.textContent = said
  }
  tint.style.opacity = way ? String(progress * 0.6) : '0'
  stamp.style.opacity = way ? String(Math.max(0, progress * 1.6 - 0.6)) : '0'
}
function rise(id, depth, lift) {
  const el = rootOf(id)
  if (!el) return
  const at = Math.max(0, depth - lift)
  el.style.transform = at
    ? `translate3d(0, ${at * NEXT_OFFSET}px, 0) scale(${1 - at * (1 - NEXT_SCALE)})`
    : 'none'
  el.style.opacity = depth > 1 ? String(Math.min(1, lift)) : ''
}
function paint(state) {
  const id = top.value?.id
  const el = id && rootOf(id)
  if (!el || flights.has(id)) return
  place(el, state.x, state.y)
  colour(id, WAY[state.hint] || '', state.progress)
  if (rising) return
  for (const depth of [1, 2])
    if (props.cards[depth]) rise(props.cards[depth].id, depth, state.lift)
}
// the cards at rest, after the deck changed
function settle() {
  if (rising) return
  props.cards.slice(0, 3).forEach((card, depth) => {
    if (depth && !flights.has(card.id)) rise(card.id, depth, 0)
    else if (!depth && !flights.has(card.id)) {
      const el = rootOf(card.id)
      if (el && !swipe.state.dragging) {
        el.style.opacity = ''
        place(el, 0, 0)
      }
    }
  })
}

const lying = ref(false)
const measure = () => {
  lying.value = window.innerHeight <= 560
}
const sideways = () =>
  Boolean(lying.value || (top.value && els.get(top.value.id)?.long))
const swipe = useSwipeDeck({
  paint,
  live: true,
  allowed: () => {
    if (!top.value || props.busy) return {}
    const can = props.can(top.value)
    return { right: can.yes, left: can.no, down: can.later, up: can.muelle }
  },
  lock: () => (sideways() ? 'x' : ''),
  onCommit: (dir, from) => {
    const way = WAY[dir]
    if (!from) return emit('ask', way)
    leave(way, from)
    emit('decide', way)
  },
})
function down(event) {
  emit('touch')
  if (props.busy) return
  const el = top.value && rootOf(top.value.id)
  if (!el || !el.contains(event.target)) return
  press(event)
  swipe.handlers.pointerdown({
    button: event.button,
    target: event.target,
    currentTarget: el,
    pointerId: event.pointerId,
    clientX: event.clientX,
    clientY: event.clientY,
  })
}
function up(event) {
  unpress()
  swipe.handlers[event.type === 'pointerup' ? 'pointerup' : 'pointercancel'](
    event,
  )
}
// a long press on the card chooses several (touch; a desk has it behind «⋯»)
let pressing = null
function press(event) {
  unpress()
  if (event.pointerType === 'mouse') return
  if (event.target?.closest?.('button, a, input')) return
  const id = top.value.id
  pressing = setTimeout(() => {
    pressing = null
    if (top.value?.id !== id || swipe.state.dragging) return
    navigator.vibrate?.(10)
    swipe.reset()
    emit('hold')
  }, 450)
}
function unpress() {
  clearTimeout(pressing)
  pressing = null
}

const flights = new Map()
let rising = null
function stopFlight(id) {
  flights.get(id)?.()
  flights.delete(id)
}
const target = (way) => {
  const { width, height } = size()
  const [x, y] = EXIT[way] || EXIT.yes
  return { x: x * width, y: y * height }
}
/** The card on top goes its way now; the one under it rises and answers at once. */
function leave(way, from = null) {
  const card = top.value
  const el = card && rootOf(card.id)
  if (!el) return
  const next = props.cards[1]
  const lift = from?.lift || 0
  third.value = false
  leaving.value = [...leaving.value.filter((c) => c.id !== card.id), card]
  const gone = () => {
    flights.delete(card.id)
    leaving.value = leaving.value.filter((c) => c.id !== card.id)
  }
  if (reducedMotion()) {
    // gentler, not nothing: it fades where it is
    el.style.transition = `opacity ${FADE_MS}ms linear`
    el.style.opacity = '0'
    const timer = setTimeout(gone, FADE_MS)
    flights.set(card.id, () => {
      clearTimeout(timer)
      el.style.transition = ''
    })
    return drawThird()
  }
  const { width, height } = size()
  const to = target(way)
  colour(card.id, way, from ? 1 : 0.8)
  flights.set(
    card.id,
    flight({
      from: { x: from?.x || 0, y: from?.y || 0 },
      to,
      velocity: from?.velocity,
      spring: SPRINGS.release,
      draw: ({ x, y }) => place(el, x, y),
      gone: (x, y) => Math.abs(x) > width * 1.15 || Math.abs(y) > height * 1.1,
      done: gone,
    }),
  )
  if (!next) return drawThird()
  rising?.stop()
  rising = {
    stop: flight({
      from: { x: lift * 100, y: 0 },
      to: { x: 100, y: 0 },
      spring: SPRINGS.next,
      draw: ({ x }) => {
        const by = Math.max(0, Math.min(1, x / 100))
        // under the finger already: the gesture draws it
        if (!swipe.state.dragging && !flights.has(next.id)) rise(next.id, 1, by)
        const third = props.cards[1]
        if (third && third.id !== next.id) rise(third.id, 2, by)
      },
      done: () => {
        rising = null
        settle()
        drawThird()
      },
    }),
  }
}
/** A card back on top, from where it went. */
async function bring(id, way) {
  await nextTick()
  const el = rootOf(id)
  if (!el || top.value?.id !== id) return
  const flying = flights.has(id)
  stopFlight(id)
  leaving.value = leaving.value.filter((card) => card.id !== id)
  colour(id, '', 0)
  el.style.transition = ''
  rising?.stop()
  rising = null
  drawThird()
  if (reducedMotion()) {
    place(el, 0, 0)
    el.style.opacity = '0'
    requestAnimationFrame(() => {
      el.style.transition = `opacity ${FADE_MS}ms linear`
      el.style.opacity = ''
    })
    return settle()
  }
  el.style.opacity = ''
  // still on its way out: it turns round where it is
  const now = flying ? positionOf(el) : target(way)
  place(el, now.x, now.y)
  flights.set(
    id,
    flight({
      from: now,
      to: { x: 0, y: 0 },
      spring: SPRINGS.home,
      draw: ({ x, y }) => place(el, x, y),
      done: () => {
        flights.delete(id)
        settle()
      },
    }),
  )
  settle()
}
function positionOf(el) {
  const found = /translate3d\((-?[\d.]+)px, (-?[\d.]+)px/.exec(
    el.style.transform,
  )
  return found ? { x: Number(found[1]), y: Number(found[2]) } : { x: 0, y: 0 }
}

watch(
  () =>
    props.cards
      .slice(0, 3)
      .map((card) => card.id)
      .join('|'),
  (now, before) => {
    if (now.split('|')[0] !== before?.split('|')[0]) {
      unpress()
      swipe.reset()
    }
    settle()
  },
  { flush: 'post' },
)
onMounted(() => {
  measure()
  settle()
  drawThird()
  window.addEventListener('resize', measure, { passive: true })
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', measure)
  unpress()
  clearTimeout(idle)
  rising?.stop()
  for (const stop of flights.values()) stop()
})
defineExpose({ leave, bring })
</script>
