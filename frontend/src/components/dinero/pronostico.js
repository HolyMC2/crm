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

/** The 13 weeks: read by week, and never kept as the horizon the page opens on. */
export const TRECE_SEMANAS = 90
export const DIAS = Object.freeze([
  { value: 7, label: '7 días' },
  { value: 30, label: '30 días' },
  { value: TRECE_SEMANAS, label: '13 semanas' },
])
/** «En 30 días», «En 13 semanas». */
export function plazoTexto(dias) {
  return DIAS.find((d) => d.value === dias)?.label || `${dias} días`
}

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

const round2 = (n) => Math.round(n * 100) / 100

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

/** «22–28 dic», «29 dic – 4 ene». */
export function semanaTexto(semana) {
  const a = parse(semana?.desde)
  const b = parse(semana?.hasta)
  if (!a || !b) return ''
  if (a.getMonth() === b.getMonth())
    return `${a.getDate()}–${diaCorto(semana.hasta)}`
  return `${diaCorto(semana.desde)} – ${diaCorto(semana.hasta)}`
}

/** The weeks of the forecast as table rows: what each starts with (what the one before left), what comes in and goes out, the difference and what it leaves; `corta`: its lowest day goes under the floor. */
export function filasSemana(semanas, apertura, piso = 0) {
  let antes = Number(apertura) || 0
  return (semanas || []).map((s) => {
    const row = {
      ...s,
      inicia: antes,
      neto: round2(s.saldo - antes),
      corta: (s.minimo ?? s.saldo) < (piso > 0 ? piso : 0) - 0.005,
    }
    antes = s.saldo
    return row
  })
}

/** How long the money lasts, said once: the day it runs out (when the page did not already name that day as the lowest), or the weeks it lasts past the ones on screen. */
export function alcanceTexto(alcanza, { dias, bajo } = {}) {
  if (alcanza?.hasta)
    return alcanza.hasta === bajo
      ? ''
      : __('It runs out {0}', [diaTexto(alcanza.hasta)], 'Pronóstico')
  if (alcanza?.semanas > dias / 7)
    return __(
      'At this pace it lasts {0} weeks',
      [alcanza.semanas],
      'Pronóstico',
    )
  return ''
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

/** The daily bars: each day's balance as a share of the tallest one, the zero line and the floor where they fall, and which day is the lowest. */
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
      semana: semanaTexto(r),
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

// What changes with the horizon; the rest of the page is the same for both.
const CUT = [
  'dias',
  'filas',
  'semanas',
  'final',
  'bajo',
  'falta',
  'falta_pronto',
  'alcanza',
  'fuentes',
]

/** The page from an `estado` answer: what does not depend on the horizon, and each horizon it holds as `cortes` ({7: …, 30: …}; the 13 weeks come alone). */
export function paginaDe(answer) {
  const { horizontes, ...page } = answer
  const cortes = {
    [answer.dias]: Object.fromEntries(CUT.map((k) => [k, answer[k]])),
  }
  for (const [dias, cut] of Object.entries(horizontes || {})) cortes[dias] = cut
  return { ...page, cortes }
}

/** The repeating expenses in the server's order: the suggested ones first, then by amount. */
export function ordenGastos(gastos) {
  const later = (g) => (g.estado === 'sugerido' ? 0 : 1)
  return [...(gastos || [])].sort(
    (a, b) =>
      later(a) - later(b) || (Number(b.monto) || 0) - (Number(a.monto) || 0),
  )
}

/** The month's sales against a new goal, as the server counts it (puro.ritmo). */
export function conMeta(ventas, meta) {
  if (!meta) return { ...ventas, meta: null, falta: null, llega: undefined }
  const pronostico = Number(ventas?.pronostico) || 0
  return {
    ...ventas,
    meta,
    falta: Math.round(Math.max(meta - pronostico, 0) * 100) / 100,
    llega: pronostico >= meta - 0.005,
  }
}

function plusDays(iso, n) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

/** Every day `dia` of a month in [desde, hasta] (ISO days; the 31st is the month's last day), as the forecast places a monthly expense (puro.mensuales). */
export function fechasDelMes(dia, desde, hasta) {
  const out = []
  let [y, m] = desde.split('-').map(Number)
  while (`${y}-${String(m).padStart(2, '0')}-01` <= hasta) {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const day = Math.min(Math.max(Number(dia) || 1, 1), last)
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    if (iso >= desde && iso <= hasta) out.push(iso)
    ;[y, m] = m === 12 ? [y + 1, 1] : [y, m + 1]
  }
  return out
}

// The label an expense's lines carry in the forecast: confirmed it counts,
// suggested it only widens the band, dismissed it has none.
function etiquetaGasto(g) {
  if (!(Number(g.monto) > 0)) return null
  if (g.estado === 'confirmado') return g.concepto
  if (g.estado === 'sugerido') return `${g.concepto} (sin confirmar)`
  return null
}

/** One window's sources after a repeating expense went from `antes` to `despues` ({concepto, estado, monto, dia}): its lines leave «Gastos que se repiten» and its new ones come in, so the total answers at the tap. A source cut short by the line cap is left for the forecast's read. */
export function gastoEnFuentes(fuentes, antes, despues, { hoy, dias, todas }) {
  const list = fuentes || []
  const src = list.find((s) => s.fuente === 'recurrentes')
  if (src && src.n > src.lineas.length) return list
  const old = etiquetaGasto(antes)
  const gone = old ? (src?.lineas || []).filter((l) => l.etiqueta === old) : []
  const label = etiquetaGasto(despues)
  const en = despues.estado === 'confirmado' ? 'base' : 'banda'
  const sameDay = gone.length && Number(antes.dia) === Number(despues.dia)
  const dates = !label
    ? []
    : sameDay
      ? gone.map((l) => l.fecha)
      : hoy
        ? fechasDelMes(despues.dia, plusDays(hoy, 1), plusDays(hoy, dias))
        : []
  const added = dates.map((fecha) => ({
    fecha,
    fuente: 'recurrentes',
    etiqueta: label,
    monto: -round2(Number(despues.monto)),
    en,
  }))
  if (!gone.length && !added.length) return list
  const sum = (lines, side) =>
    lines.filter((l) => l.en === side).reduce((a, l) => a + l.monto, 0)
  const lineas = [
    ...(src?.lineas || []).filter((l) => !gone.includes(l)),
    ...added,
  ].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0))
  const others = list.filter((s) => s !== src)
  if (!lineas.length) return others
  const next = {
    fuente: 'recurrentes',
    nombre: (todas || []).find((f) => f.fuente === 'recurrentes')?.nombre,
    ...src,
    base: round2((src?.base || 0) + sum(added, 'base') - sum(gone, 'base')),
    banda: round2((src?.banda || 0) + sum(added, 'banda') - sum(gone, 'banda')),
    n: lineas.length,
    lineas,
  }
  // in the order the server lists the sources
  const order = (todas || []).map((f) => f.fuente)
  const at = (s) => {
    const i = order.indexOf(s.fuente)
    return i < 0 ? order.length : i
  }
  return [...others, next].sort((a, b) => at(a) - at(b))
}
