// «Mover lo parado» (Productos › Parado): what the page works out in the same
// frame as the tap. The server decides what is stuck, which plays there are and
// the floor (doco.parados); here a play's price moves, a product leaves it, and
// the figures and the button follow.
import { mover } from '@/utils/tandas'
import { formatCurrency, formatNumber } from '@/utils/tenantFormat'

/** The kinds that carry a selling price the person moves. */
const CON_PRECIO = new Set([
  'precio',
  'costo',
  'caja',
  'paquete',
  'lote',
  'perder',
])
/** The kinds that run for some days. */
export const DIAS = Object.freeze([7, 15, 30, 60])

export const conPrecio = (j) => CON_PRECIO.has(j?.clase)

export const pesos = (value, moneda) => {
  const n = Number(value) || 0
  const whole = Math.abs(n) >= 100 || Number.isInteger(n)
  return formatCurrency(n, moneda || undefined, { decimals: whole ? 0 : 2 })
}

export const cuantas = (n, uno = 'pieza', varios = 'piezas') =>
  `${formatNumber(Number(n) || 0)} ${Number(n) === 1 ? uno : varios}`

/** What the person changed in a play: nothing yet. */
export const sinCambios = () => ({
  precios: {},
  quitar: [],
  dias: 0,
  pierde: 0,
})

const precioDe = (linea, cambios) =>
  cambios.precios[linea.codigo] ?? linea.precio

/** The lines that stay, each at the price it has now. */
export function quedan(j, cambios) {
  const fuera = new Set(cambios.quitar)
  return (j?.lineas || [])
    .filter((linea) => !fuera.has(linea.codigo))
    .map((linea) => ({ ...linea, precio: precioDe(linea, cambios) }))
}

/**
 * The figures of a play as it is now: `{ piezas, productos, parado, todo,
 * precio, desde, hasta, costo, sobre, pierde, trae }`. `precio` is null when
 * its products leave at different prices; `costo` is what the dearest costs,
 * the one the floor mark stands on.
 */
export function cuentas(j, cambios) {
  const lineas = quedan(j, cambios)
  const suma = (fn) => lineas.reduce((total, linea) => total + fn(linea), 0)
  // the lines still on their way count with the play's own totals
  const faltan = j.mas ? 1 : 0
  const piezas = faltan
    ? j.piezas - perdidas(j, cambios, 'piezas')
    : suma((l) => l.piezas)
  const precios = [...new Set(lineas.map((l) => l.precio))].sort(
    (a, b) => a - b,
  )
  const costos = lineas.map((l) => l.costo || 0)
  const uno = precios.length === 1 ? precios[0] : null
  const todo =
    faltan && uno !== null ? uno * piezas : suma((l) => l.precio * l.piezas)
  const pierde = suma((l) =>
    conPrecio(j) && l.costo ? Math.max(0, l.costo - l.precio) * l.piezas : 0,
  )
  const espera = j.espera == null ? null : Math.min(j.espera, piezas)
  return {
    piezas,
    productos: faltan ? j.productos - cambios.quitar.length : lineas.length,
    parado: faltan
      ? j.parado - perdidas(j, cambios, 'parado')
      : suma((l) => (l.costo || 0) * l.piezas),
    todo,
    precio: uno,
    desde: precios[0] ?? 0,
    hasta: precios.at(-1) ?? 0,
    costo: Math.max(0, ...costos),
    sobre: uno === null ? null : uno - Math.max(0, ...costos),
    pierde: Math.round(pierde * 100) / 100,
    // the loss of a list still on its way is not known yet: nobody accepts it
    completa: !faltan,
    espera,
    trae: espera && piezas ? (todo / piezas) * espera : espera === 0 ? 0 : null,
  }
}

function perdidas(j, cambios, campo) {
  const fuera = new Set(cambios.quitar)
  return j.lineas
    .filter((l) => fuera.has(l.codigo))
    .reduce(
      (total, l) =>
        total + (campo === 'piezas' ? l.piezas : (l.costo || 0) * l.piezas),
      0,
    )
}

/** Every price of the play one step up or down, each ending as the shop ends them. */
export function mueve(j, cambios, dir, fin) {
  const precios = { ...cambios.precios }
  for (const linea of j.lineas)
    precios[linea.codigo] = mover(precioDe(linea, cambios), dir, fin)
  return { ...cambios, precios, pierde: 0 }
}

/** One price for every product. */
export function todosA(j, cambios, precio) {
  const precios = {}
  for (const linea of j.lineas) precios[linea.codigo] = precio
  return { ...cambios, precios, pierde: 0 }
}

export function alterna(cambios, codigo) {
  const quitar = cambios.quitar.includes(codigo)
    ? cambios.quitar.filter((c) => c !== codigo)
    : [...cambios.quitar, codigo]
  return { ...cambios, quitar, pierde: 0 }
}

/** What goes to the server: only what the person changed. */
export function paraEnviar(j, cambios) {
  const out = {}
  const precios = Object.fromEntries(
    Object.entries(cambios.precios).filter(
      ([codigo, precio]) =>
        precio !== j.lineas.find((l) => l.codigo === codigo)?.precio,
    ),
  )
  if (Object.keys(precios).length) out.precios = precios
  if (cambios.quitar.length) out.quitar = cambios.quitar
  if (cambios.dias && cambios.dias !== j.dias) out.dias = cambios.dias
  if (cambios.pierde) out.pierde = cambios.pierde
  return out
}

/** The big figure of a card and the line under it. */
export function grande(j, c, moneda) {
  const $ = (v) => pesos(v, moneda)
  if (j.clase === 'lote')
    return { cifra: $(c.todo), dice: `${cuantas(c.piezas)} juntas` }
  if (j.clase === 'paquete') {
    const suyo = c.precio ?? c.desde
    return {
      cifra: $((j.con?.precio || 0) + suyo),
      dice: `los dos, y así sale en ${$(suyo)}`,
    }
  }
  const cifra =
    c.precio !== null ? $(c.precio) : `${$(c.desde)} a ${$(c.hasta)}`
  const hoy = [...new Set(j.lineas.map((l) => l.hoy).filter(Boolean))].sort(
    (a, b) => a - b,
  )
  if (j.clase === 'precio') return { cifra, dice: 'hoy sin precio' }
  return {
    cifra,
    antes: hoy.length > 1 ? `${$(hoy[0])} a ${$(hoy.at(-1))}` : $(hoy[0] || 0),
    dice: 'hoy',
  }
}

/** The three figures under a play: what it frees, what it can bring, what to expect. */
export function cifras(j, c, moneda) {
  const $ = (v) => pesos(v, moneda)
  const parado = [$(c.parado), 'parado']
  if (j.clase === 'premio')
    return [
      [$(j.cuesta), 'te cuesta'],
      [formatNumber(j.tope), 'piezas, tope'],
      [$(j.minimo), 'compra mínima'],
    ]
  if (j.clase === 'reparar')
    return [
      parado,
      [formatNumber(c.piezas), c.piezas === 1 ? 'pieza' : 'piezas'],
      [formatNumber(c.productos), 'modelos'],
    ]
  if (j.clase === 'proveedor' || j.clase === 'tienda')
    return [
      parado,
      [formatNumber(c.piezas), 'piezas'],
      [formatNumber(c.productos), c.productos === 1 ? 'producto' : 'productos'],
    ]
  if (j.clase === 'lote')
    return [parado, [$(c.todo), 'regresa'], ['1', 'sola venta']]
  return [
    parado,
    [$(c.todo), 'si sale todo'],
    [
      c.trae ? $(c.trae) : 'Poco',
      j.clase === 'precio' ? 'al ritmo de hoy' : `en ${c.dias || j.dias} días`,
    ],
  ]
}

/** The strip of the stuck money: `[{ clave, parte }]` for each group, the small ones together. */
export function franja(dinero, enJuego = 0, cuantos = 5) {
  const total = Number(dinero?.parado) || 0
  if (!total) return []
  const grupos = dinero.grupos || []
  const primeros = grupos.slice(0, cuantos)
  const resto = grupos.slice(cuantos).reduce((s, g) => s + g.parado, 0)
  const juego = Math.min(enJuego, total)
  const queda = 1 - juego / total
  return [
    ...(juego ? [{ clave: 'juego', parte: juego / total }] : []),
    ...primeros.map((g) => ({
      clave: g.grupo,
      parte: (g.parado / total) * queda,
    })),
    ...(resto ? [{ clave: 'otros', parte: (resto / total) * queda }] : []),
  ]
}

/** The chips over the deck: what waits, what runs, the costs to look at, then each kind. */
export function filtros(tablero) {
  const jugadas = tablero?.jugadas || []
  const clases = new Map()
  for (const j of jugadas) {
    const e = clases.get(j.clase) || {
      value: j.clase,
      label: j.nombre,
      count: 0,
    }
    e.count += 1
    clases.set(j.clase, e)
  }
  const marcha = (tablero?.en_marcha || []).length
  const raros = (tablero?.raros || []).length
  return [
    { value: '', label: 'Todas', count: jugadas.length },
    ...(marcha || (tablero?.terminadas || []).length
      ? [{ value: 'marcha', label: 'En marcha', count: marcha }]
      : []),
    ...(raros
      ? [{ value: 'costos', label: 'Costos raros', count: raros }]
      : []),
    ...clases.values(),
  ]
}

/** How a running play goes, in one line. */
export function comoVa(j) {
  const faltan =
    j.faltan === null || j.faltan === undefined
      ? ''
      : j.faltan === 0
        ? 'termina hoy'
        : j.faltan === 1
          ? 'falta 1 día'
          : `faltan ${j.faltan} días`
  return [
    `${formatNumber(j.vendidas || 0)} de ${cuantas(j.tope || j.piezas)}`,
    faltan,
  ]
    .filter(Boolean)
    .join(', ')
}

export const avance = (j) =>
  Math.min(1, (Number(j.vendidas) || 0) / (j.tope || j.piezas || 1))
