// Precios por tandas (Productos › Precios): what the page works out in the
// same frame as the tap. The server decides what a batch is and what each
// product should cost (doco.precios); here a batch's price moves, ends as the
// shop ends its prices, says what it leaves and asks when it must. The endings
// and the brakes are the server's own rules (doco precios/finales.py and
// armar.py): KEEP IN SYNC, tests/unit/tandas.test.js holds the same cases.
import { formatCurrency, formatNumber } from '@/utils/tenantFormat'

const CENTS = { '.90': 0.9, '.99': 0.99 }
const GRANDE = 500 // from here up a shop may count in bigger steps
export const SALTO = 'salto'
export const ABAJO = 'abajo'
export const DUDA = 'duda'

const near = (value, every, rest = 0) =>
  Math.floor((value - rest) / every + 0.5) * every + rest
const round = (value, decimals = 2) =>
  Math.round((value + Number.EPSILON) * 10 ** decimals) / 10 ** decimals

/** `value` taken to the nearest price that ends as the shop ends them; never zero. */
export function terminar(value, fin) {
  const v = Number(value) || 0
  if (v <= 0) return null
  const { clave, unidad: u = 1, decimales = 2 } = fin || {}
  if (clave === 'libre') return round(v, decimales)
  if (CENTS[clave])
    return round(Math.max(CENTS[clave], near(v, 1, CENTS[clave])))
  if (clave === '9') {
    if (v < 10 * u) return Math.max(u, near(v, u))
    return v >= 1000 * u ? near(v, 50 * u, 49 * u) : near(v, 10 * u, 9 * u)
  }
  if (fin?.grande && v >= GRANDE * u)
    return Math.max(GRANDE * u, near(v, fin.grande * u))
  let every = { 0: 10, 5: 5 }[clave] || 1
  if (v < 2 * every * u) every = every === 10 && v >= 10 * u ? 5 : 1
  return Math.max(u, near(v, every * u))
}

/** How much − and + move a price of this size. */
export function paso(value, fin) {
  const v = Number(value) || 0
  const u = fin?.unidad || 1
  if (fin?.grande && v >= GRANDE * u) return fin.grande * u
  if (v < 20 * u) return u
  if (v < 50 * u) return 5 * u
  if (v < 200 * u) return 10 * u
  if (v < 1000 * u) return fin?.clave === '9' ? 20 * u : 10 * u
  return 50 * u
}

/** The price one step up or down: always another price, never under the unit. */
export function mover(value, dir, fin) {
  const v = Number(value) || 0
  const u = fin?.unidad || 1
  const step = paso(dir > 0 ? v : Math.max(v - 0.01, 0), fin)
  let next = terminar(Math.max(v + dir * step, u), fin)
  if ((next - v) * dir <= 0) next = v + dir * step
  return next < u ? v : round(next, fin?.decimales ?? 2)
}

/** What a price leaves over its cost: `{ gana, pct }` without the tax inside it, or null with no cost. */
export function deja(precio, costo, iva = 0) {
  if (!(costo > 0) || !(precio > 0)) return null
  const neto = precio / (1 + iva)
  return { gana: neto - costo, pct: ((neto - costo) / neto) * 100 }
}

/** What asks for its own yes on one line at `precio`: it loses money, or jumps over the shop's limit. */
export function frenoDe(linea, precio, { iva = 0, salto = 30 } = {}) {
  if (!precio) return ''
  if (linea.costo && precio / (1 + iva) < linea.costo) return ABAJO
  if (linea.hoy && (Math.abs(precio - linea.hoy) / linea.hoy) * 100 >= salto)
    return SALTO
  return ''
}

/** The estimate of a month: the difference times what sold in the last 30 days (against what it sold at when it had no price). */
export function masAlMes(linea) {
  const antes = linea.hoy ?? linea.antes
  const vendidos = Math.max(0, Number(linea.vendidos) || 0)
  return vendidos && antes && linea.precio
    ? (linea.precio - antes) * vendidos
    : 0
}

/** The lines a batch would save. */
export const vivas = (tanda) =>
  (tanda?.lineas || []).filter((linea) => !linea.fuera)
/** Of those, the ones its big price speaks for (all of them when it has only odd ones). */
export function propias(tanda) {
  const todas = vivas(tanda)
  const parejas = todas.filter((linea) => !linea.raro)
  return parejas.length ? parejas : todas
}

/** The middle of what some line really has: never a price nobody carries. */
export function delMedio(valores) {
  const orden = valores.filter((v) => v > 0).sort((a, b) => a - b)
  return orden.length ? orden[(orden.length - 1) >> 1] : null
}

/** The big numbers of a card: price, today's, cost, what it leaves; `desde` and `hasta` when each product has its own. */
export function cara(tanda, iva = 0) {
  const suyas = propias(tanda)
  const de = (campo) => suyas.map((linea) => linea[campo])
  const precio = delMedio(de('precio'))
  const costo = delMedio(de('costo'))
  const precios = de('precio').filter(Boolean)
  return {
    precio,
    hoy: delMedio(de('hoy')),
    costo,
    desde: precios.length ? Math.min(...precios) : null,
    hasta: precios.length ? Math.max(...precios) : null,
    ...(deja(precio, costo, iva) || { gana: null, pct: null }),
  }
}

/**
 * The batch at another big price: a line that had the big price takes the new
 * one, the others move in the same proportion and end as the shop ends them.
 * What does not fit (a line on top with its own price) never moves.
 */
export function poner(tanda, precio, fin) {
  const antes = delMedio(propias(tanda).map((linea) => linea.precio))
  const suyas = new Set(propias(tanda))
  for (const linea of tanda.lineas) {
    if (!suyas.has(linea)) continue
    linea.precio =
      !antes || !linea.precio || linea.precio === antes
        ? precio
        : terminar((linea.precio * precio) / antes, fin)
  }
  tanda.tocada = true
}

/** Whether nothing changes: every line stays at today's price. */
export const sigueIgual = (tanda) => {
  const suyas = vivas(tanda)
  return (
    suyas.length > 0 &&
    suyas.every((linea) => linea.hoy && linea.precio === linea.hoy)
  )
}

/** What stops a batch until somebody says yes: `{ clave, lineas }`, or null. `dichos`: the ones already said. */
export function freno(tanda, reglas, dichos = new Set()) {
  const suyas = vivas(tanda)
  for (const clave of [ABAJO, SALTO]) {
    if (dichos.has(clave)) continue
    const lineas = suyas.filter(
      (linea) =>
        linea.precio !== linea.hoy &&
        frenoDe(linea, linea.precio, reglas) === clave,
    )
    if (lineas.length) return { clave, lineas }
  }
  if (tanda.fuerza === 'debil' && !tanda.tocada && !dichos.has(DUDA)) {
    const lineas = suyas.filter((linea) => linea.precio !== linea.hoy)
    if (lineas.length) return { clave: DUDA, lineas }
  }
  return null
}

/** What each name says past the words they all start with: «Case Glitter 360 Oppo A12» in a batch of them reads «Oppo A12». */
export function sinRepetir(nombres) {
  if (nombres.length < 2) return nombres
  const partes = nombres.map((nombre) => nombre.split(' '))
  let iguales = 0
  while (
    partes.every(
      (p) => p.length > iguales + 1 && p[iguales] === partes[0][iguales],
    )
  )
    iguales++
  // a name never opens on a joining word («de», «para»)
  return partes.map((p) => {
    const resto = p.slice(iguales)
    while (resto.length > 1 && /^(de|del|para|con|la|el|-|\/)$/i.test(resto[0]))
      resto.shift()
    return resto.join(' ')
  })
}

/** A price as people write it: no cents when it has none. */
export function pesos(value, moneda) {
  if (value === null || value === undefined) return ''
  const n = Math.round(Number(value) * 100) / 100
  return formatCurrency(n, moneda || undefined, {
    decimals: Number.isInteger(n) ? 0 : 2,
  })
}

/** A cost or a gain on a card: no cents from a hundred up, where they only take room. */
export const redondo = (value, moneda) =>
  pesos(Math.abs(value) >= 100 ? Math.round(value) : value, moneda)

export const cuantos = (n, uno = 'producto') =>
  `${formatNumber(n)} ${uno}${n === 1 ? '' : 's'}`

/** The one button's words: what it does and to how many. */
export function verbo(tanda) {
  const n = vivas(tanda).length
  if (sigueIgual(tanda)) return n > 1 ? `Siguen igual los ${n}` : 'Sigue igual'
  return n > 1 ? `Aceptar los ${n}` : 'Aceptar'
}

/** Why the batch waits, in one line over the card. */
export function pregunta(pide, salto) {
  const n = pide.lineas.length
  const uno = n === 1
  return {
    [ABAJO]: uno
      ? 'Queda abajo de lo que cuesta'
      : `${n} quedan abajo de lo que cuestan`,
    [SALTO]: uno
      ? `Cambia más de ${salto}\u00a0%`
      : `${n} cambian más de ${salto}\u00a0%`,
    [DUDA]: uno
      ? 'No estoy seguro de este precio'
      : `No estoy seguro de estos ${n}`,
  }[pide.clave]
}
/** The one button's words while it waits for that yes. */
export const respuesta = (tanda) => {
  const n = vivas(tanda).length
  return n > 1 ? `Sí, los ${n}` : 'Sí, así'
}

/** «1:05», what a run took. */
export function reloj(ms) {
  const s = Math.max(0, Math.round(ms / 1000))
  const horas = Math.floor(s / 3600)
  const minutos = Math.floor((s % 3600) / 60)
  const dos = (n) => String(n).padStart(2, '0')
  return horas
    ? `${horas}:${dos(minutos)}:${dos(s % 60)}`
    : `${minutos}:${dos(s % 60)}`
}

/** The chips of the queue: «Todo» first, then the kinds that have something. */
const NOMBRES = [
  ['abajo', 'Pierdes dinero'],
  ['costo', 'Subió el costo'],
  ['sin', 'Sin precio'],
  ['viejo', 'Viejos'],
  ['documento', 'Sin cambio'],
]
export function filtrosDe(tandas) {
  const total = {}
  for (const tanda of tandas)
    total[tanda.tipo] = (total[tanda.tipo] || 0) + tanda.n
  const todo = Object.values(total).reduce((suma, n) => suma + n, 0)
  return [
    { value: '', label: 'Todo', count: todo },
    ...NOMBRES.filter(([clave]) => total[clave]).map(([clave, label]) => ({
      value: clave,
      label,
      count: total[clave],
    })),
  ]
}
