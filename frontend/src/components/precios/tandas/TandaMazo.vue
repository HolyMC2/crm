<template>
  <!-- The batch on top and the next one ready under it. A finger moves the head
       of the card 1:1 (its list scrolls); a release decides in its frame and
       the next card answers while the last one still flies. Every move is
       painted on the element, so nothing renders per frame (kit swipe.js). -->
  <div
    ref="caja"
    class="relative isolate min-h-0 flex-1"
    data-tandas-mazo
    @pointerdown="bajar"
    @pointermove="(event) => gesto.handlers.pointermove(event)"
    @pointerup="(event) => gesto.handlers.pointerup(event)"
    @pointercancel="(event) => gesto.handlers.pointercancel(event)"
  >
    <TandaCard
      v-for="{ tanda, depth } in pila"
      :key="tanda.llave"
      :ref="(el) => guardar(tanda.llave, el)"
      :tanda="tanda"
      :final="final"
      :moneda="moneda"
      :iva="iva"
      :ancha="ancha"
      :detras="depth !== 0"
      :inert="depth !== 0 || undefined"
      :aria-hidden="depth !== 0 ? 'true' : undefined"
      :style="{ zIndex: depth < 0 ? 30 : 10 - depth }"
      @precio="(precio) => $emit('precio', precio)"
      @escribir="(linea) => $emit('escribir', linea)"
      @sacar="(linea) => $emit('sacar', linea)"
    />
  </div>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import TandaCard from '@/components/precios/tandas/TandaCard.vue'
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
  tandas: { type: Array, default: () => [] },
  final: { type: Object, required: true },
  moneda: { type: String, default: '' },
  iva: { type: Number, default: 0 },
  ancha: { type: Boolean, default: false },
  /** A panel is open over the card: a touch closes it instead. */
  ocupado: { type: Boolean, default: false },
  /** Whether a swipe to the right may accept now (its brakes were answered). */
  acepta: { type: Function, default: () => true },
  /** The word each way says while the card is dragged. */
  dice: { type: Object, default: () => ({}) },
})
const emit = defineEmits([
  'aceptar',
  'saltar',
  'precio',
  'escribir',
  'sacar',
  'tocar',
])

const caja = ref(null)
const piezas = new Map()
const saliendo = ref([]) // cards on their way out, touched by nobody
const arriba = computed(() => props.tandas[0] || null)
// The frame that settles a batch only shows the next one, already drawn; the
// one after it is drawn a moment later, when nothing moves.
const detras = ref(true)
let quieto = 0
function luego() {
  detras.value = false
  clearTimeout(quieto)
  quieto = setTimeout(() => (detras.value = true), 90)
}
const pila = computed(() => {
  const vivas = props.tandas.slice(0, detras.value ? 2 : 1)
  return [
    ...saliendo.value
      .filter((una) => !vivas.includes(una))
      .map((tanda) => ({ tanda, depth: -1 })),
    ...vivas.map((tanda, depth) => ({ tanda, depth })),
  ]
})
function guardar(llave, el) {
  if (!el) return piezas.delete(llave)
  const nueva = !piezas.has(llave)
  piezas.set(llave, el)
  if (nueva && props.tandas[1]?.llave === llave) subir(llave, 0)
}
const nodo = (llave) => piezas.get(llave)?.root || null

function poner(el, x) {
  el.style.transform = x
    ? `translate3d(${x}px, 0, 0) rotate(${(x / (el.offsetWidth || 360)) * 6}deg)`
    : 'none'
}
// how low the one behind sits: never so much that its foot shows under a short card
let hueco = NEXT_OFFSET
function subir(llave, lift) {
  const el = nodo(llave)
  if (el)
    el.style.transform =
      lift >= 1
        ? 'none'
        : `translate3d(0, ${(1 - lift) * hueco}px, 0) scale(${NEXT_SCALE + (1 - NEXT_SCALE) * lift})`
}
function pintar(llave, dir, avance) {
  const pieza = piezas.get(llave)
  if (!pieza?.tinte) return
  const { tinte, sello } = pieza
  tinte.dataset.dir = sello.dataset.dir = dir
  if (dir) sello.textContent = props.dice[dir] || ''
  tinte.style.opacity = dir ? String(avance * 0.5) : '0'
  sello.style.opacity = dir ? String(Math.max(0, avance * 1.6 - 0.6)) : '0'
}

const gesto = useSwipeDeck({
  live: true,
  lock: () => 'x', // up and down are the page's and the list's
  allowed: () =>
    !arriba.value || props.ocupado
      ? {}
      : { right: props.acepta() ? 'fly' : 'open', left: 'fly' },
  paint: (state) => {
    const llave = arriba.value?.llave
    const el = llave && nodo(llave)
    if (!el || vuelos.has(llave)) return
    poner(el, state.x)
    pintar(llave, state.hint, state.progress)
    if (props.tandas[1] && !subiendo) subir(props.tandas[1].llave, state.lift)
  },
  onCommit: (dir, desde) => {
    if (!desde) return emit('aceptar', false) // it asks something first: the card went home
    sacar(dir, desde)
    emit(dir === 'right' ? 'aceptar' : 'saltar', true)
  },
})
function bajar(event) {
  emit('tocar')
  if (props.ocupado || props.ancha) return
  const el = arriba.value && nodo(arriba.value.llave)
  const cabeza = event.target?.closest?.('[data-tanda-cabeza]')
  if (!el || !cabeza || !el.contains(cabeza)) return
  gesto.handlers.pointerdown({
    button: event.button,
    target: event.target,
    currentTarget: el,
    pointerId: event.pointerId,
    clientX: event.clientX,
    clientY: event.clientY,
  })
}

const vuelos = new Map()
let subiendo = null
const ancho = () => caja.value?.clientWidth || 360

/** The card on top leaves now, from a finger, a key or a button; the next one is already there. */
function sacar(dir, desde = null) {
  const tanda = arriba.value
  const el = tanda && nodo(tanda.llave)
  if (!el) return
  const sigue = props.tandas[1]
  luego()
  saliendo.value = [...saliendo.value.filter((una) => una !== tanda), tanda]
  const ido = () => {
    vuelos.delete(tanda.llave)
    saliendo.value = saliendo.value.filter((una) => una !== tanda)
  }
  if (reducedMotion()) {
    el.style.transition = `opacity ${FADE_MS}ms linear`
    el.style.opacity = '0'
    const reloj = setTimeout(ido, FADE_MS)
    vuelos.set(tanda.llave, () => clearTimeout(reloj))
    if (sigue) subir(sigue.llave, 1)
    return
  }
  const signo = dir === 'right' ? 1 : -1
  pintar(tanda.llave, dir, desde ? 1 : 0.8)
  vuelos.set(
    tanda.llave,
    flight({
      from: { x: desde?.x || 0, y: 0 },
      to: { x: signo * ancho() * 1.6, y: 0 },
      velocity: { x: desde?.velocity?.x || 0, y: 0 },
      spring: SPRINGS.release,
      draw: ({ x }) => poner(el, x),
      gone: (x) => Math.abs(x) > ancho() * 1.2,
      done: ido,
    }),
  )
  if (!sigue) return
  subiendo?.()
  subiendo = flight({
    from: { x: (desde?.lift || 0) * 100, y: 0 },
    to: { x: 100, y: 0 },
    spring: SPRINGS.next,
    draw: ({ x }) => {
      if (!gesto.state.dragging && !vuelos.has(sigue.llave))
        subir(sigue.llave, Math.min(1, x / 100))
    },
    done: () => {
      subiendo = null
      asentar()
    },
  })
}
/** «Deshacer»: the card comes back from the side it left by. */
async function traer(tanda, dir) {
  await nextTick()
  const el = nodo(tanda.llave)
  if (!el || arriba.value !== tanda) return
  vuelos.get(tanda.llave)?.()
  vuelos.delete(tanda.llave)
  saliendo.value = saliendo.value.filter((una) => una !== tanda)
  pintar(tanda.llave, '', 0)
  el.style.transition = el.style.opacity = ''
  subiendo?.()
  subiendo = null
  if (reducedMotion()) return asentar()
  const en = /translate3d\((-?[\d.]+)px/.exec(el.style.transform)
  const desde =
    en && Number(en[1])
      ? Number(en[1])
      : (dir === 'right' ? 1 : -1) * ancho() * 1.1
  poner(el, desde)
  vuelos.set(
    tanda.llave,
    flight({
      from: { x: desde, y: 0 },
      to: { x: 0, y: 0 },
      spring: SPRINGS.home,
      draw: ({ x }) => poner(el, x),
      done: () => {
        vuelos.delete(tanda.llave)
        asentar()
      },
    }),
  )
  asentar()
}
function asentar() {
  const alto = caja.value?.clientHeight || 520
  hueco = Math.min(NEXT_OFFSET, (alto * (1 - NEXT_SCALE)) / 2)
  props.tandas.slice(0, 2).forEach((tanda, depth) => {
    if (vuelos.has(tanda.llave)) return
    if (depth) return subir(tanda.llave, 0)
    const el = nodo(tanda.llave)
    if (el && !gesto.state.dragging && !subiendo) poner(el, 0)
  })
}
watch(
  () =>
    props.tandas
      .slice(0, 2)
      .map((tanda) => tanda.llave)
      .join('|'),
  (ahora, antes) => {
    if (ahora.split('|')[0] !== antes?.split('|')[0]) gesto.reset()
    asentar()
  },
  { flush: 'post' },
)
onMounted(asentar)
onBeforeUnmount(() => {
  clearTimeout(quieto)
  subiendo?.()
  for (const parar of vuelos.values()) parar()
})
defineExpose({ sacar, traer })
</script>
