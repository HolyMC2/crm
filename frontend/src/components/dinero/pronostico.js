import { call } from 'frappe-ui'

// Tu dinero › Pronóstico. Server: doco.workspaces.pronostico
// (doco/docoutils/pronostico/caja.py, puro.py, ajustes.py).
const SERVICE = 'doco.workspaces.pronostico'

export function pronosticoApi(method, args = {}) {
  const params = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null || value === '') continue
    params[key] = typeof value === 'object' ? JSON.stringify(value) : value
  }
  return call(`${SERVICE}.${method}`, params)
}

export const DIAS = Object.freeze([
  { value: 7, label: '7 días' },
  { value: 30, label: '30 días' },
])

const WEEKDAYS = [
  'domingo',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
]
const MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
]

function parse(iso) {
  const [y, m, d] = String(iso || '')
    .slice(0, 10)
    .split('-')
    .map(Number)
  return y ? new Date(y, m - 1, d) : null
}

/** «el jueves 12 dic» (the weekday whole: «te faltan $X el jueves»). */
export function diaTexto(iso) {
  const d = parse(iso)
  if (!d) return ''
  return `el ${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** «12 dic». */
export function diaCorto(iso) {
  const d = parse(iso)
  return d ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : ''
}

/** The words of the floor the forecast warns under. */
export function pisoTexto(piso, fmt) {
  if (!piso || !(piso.monto > 0)) return 'Avisa si baja de cero'
  return piso.de === 'colchon'
    ? `Tu piso: ${fmt(piso.monto)}, lo de tu colchón`
    : `Tu piso: ${fmt(piso.monto)}`
}

/** What a source brings or takes: «+$1,000.00», «−$400.00 · $200.00 por confirmar». */
export function fuenteMonto(src, fmt) {
  const parts = []
  if (src.base)
    parts.push(`${src.base > 0 ? '+' : '−'}${fmt(Math.abs(src.base))}`)
  if (src.banda)
    parts.push(
      `${fmt(Math.abs(src.banda))} ${src.banda > 0 ? 'por confirmar' : 'posible'}`,
    )
  return parts.join(' · ')
}

/**
 * The daily bars: each day's balance as a share of the tallest one, the zero line and the floor
 * where they fall, and which day is the lowest. → { bars: [{fecha, saldo, top, height, bajo,
 * debajo}], cero, piso }  (percentages of the chart's height, from the top).
 */
export function barras(filas, piso = 0) {
  const rows = filas || []
  if (!rows.length) return { bars: [], cero: 100, piso: null }
  const values = rows.map((r) => r.saldo)
  const top = Math.max(0, ...values)
  // a floor far above the balances would flatten the bars: past half again the top it sits on the edge
  const max = piso > 0 ? Math.max(top, Math.min(piso, top * 1.5 || piso)) : top
  const min = Math.min(0, ...values)
  const span = max - min || 1
  const at = (v) => ((max - Math.min(v, max)) / span) * 100
  const cero = at(0)
  const low = rows.reduce((a, r) => (r.saldo < a.saldo ? r : a), rows[0])
  return {
    bars: rows.map((r) => ({
      fecha: r.fecha,
      saldo: r.saldo,
      top: r.saldo >= 0 ? at(r.saldo) : cero,
      height: Math.max(Math.abs(at(r.saldo) - cero), 1),
      bajo: r.fecha === low.fecha,
      debajo: piso > 0 ? r.saldo < piso : r.saldo < 0,
    })),
    cero,
    piso: piso > 0 ? at(piso) : null,
  }
}

/** How far the month's sales get at this pace against the goal, 0–100. */
export function ritmoPct(ventas) {
  if (!ventas?.meta) return null
  return Math.max(
    0,
    Math.min(100, Math.round((ventas.pronostico / ventas.meta) * 100)),
  )
}

/** A repeating expense's state in words. */
export function gastoTexto(g, fmt) {
  const when = g.dia ? ` el día ${g.dia}` : ''
  if (g.estado === 'descartado') return 'No cuenta'
  if (g.estado === 'sugerido')
    return `¿Se repite cada mes? ${fmt(g.monto)}${when}, ${g.meses || 3} meses seguidos`
  return `${fmt(g.monto)}${when} cada mes`
}
