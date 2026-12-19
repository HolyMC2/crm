import { call } from 'frappe-ui'
import { formatDate, formatTime } from '@/utils/display'

// Tickets de compra (crm docs/DINERO_EN_ORDEN.md §3f). Server: doco.workspaces.tickets
// (doco/docoutils/books/tickets.py, tickets_leer.py). The page's data comes with Por
// explicar's (`estado.tickets`); a write sends `pagina: 0` and the page reads it once after a run.
const SERVICE = 'doco.workspaces.tickets'

export function ticketsApi(method, args = {}) {
  const params = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null || value === '') continue
    params[key] = typeof value === 'object' ? JSON.stringify(value) : value
  }
  return call(`${SERVICE}.${method}`, params)
}

// how a ticket says it was paid (the stored words → the worker's)
const WAYS = Object.freeze({
  Cash: 'Efectivo',
  Card: 'Tarjeta',
  Mixed: 'Efectivo y tarjeta',
  Points: 'Puntos',
  Unknown: 'No dice cómo se pagó',
})

export const WAITING = 'To record'
export const WAITING_BANK = 'Waiting for the bank'
export const WITH_BANK = 'With the bank'
export const RECORDED = 'Recorded'
export const SET_ASIDE = 'Set aside'

/** Why a ticket is set aside, in the order they are offered. */
export const REASONS = Object.freeze([
  { key: 'No es del negocio', label: 'No es del negocio' },
  { key: 'Ya está en mis libros', label: 'Ya está en mis libros' },
  { key: 'Está repetido', label: 'Está repetido' },
])

/** An account's name from a {account: label} object or the page's Map. */
export function nameOf(names, account) {
  if (!account) return ''
  const label =
    typeof names?.get === 'function' ? names.get(account) : names?.[account]
  return label || account
}

export function wayText(way) {
  return WAYS[way] || WAYS.Unknown
}

/** «hoy 09:14», «ayer», «21 nov 18:40»: the purchase, without a midnight time. */
export function whenText(value, now = new Date()) {
  const day = formatDate(value, { now })
  if (!day) return ''
  const time = formatTime(value)
  return time && time !== '00:00' ? `${day} ${time}` : day
}

/** The second line of a ticket: what it bought and when. */
export function ticketDetail(t, now = new Date()) {
  return [t?.articulos_texto, whenText(t?.fecha, now)]
    .filter(Boolean)
    .join(' · ')
}

/** How a ticket said it was paid, when that says the cash did not cover it: a card charge explains it, a split or a points purchase has to be said. */
export function notCash(t) {
  return ['Card', 'Mixed', 'Points'].includes(t?.forma_pago)
}

/** Whether one tap books it: the assistant's proposal (when it is sure) or its store's account and cash are known, nothing says the cash did not pay it, and its total is the store's usual. */
export function oneTap(t) {
  const s = t?.sugerencia || {}
  return Boolean(
    s.cuenta && s.caja && s.segura !== false && !notCash(t) && !t.inusual,
  )
}

/** A proposal one tap may book even when the assistant is not sure: the row says so before the tap; only the sure ones go in «Aprobar los N». */
export function approvable(t) {
  const s = t?.sugerencia || {}
  return Boolean(proposed(t) && s.caja && !notCash(t) && !t.inusual)
}

/** The assistant answered this ticket (doco books/tickets_propone.as_suggestion). */
export function proposed(t) {
  const s = t?.sugerencia || {}
  return s.de === 'asistente' && Boolean(s.cuenta)
}

/** «Gastos varios, de Caja Fuerte Casa · Equipo de la tienda»: where a proposal books it. */
export function proposalLine(s, names = {}) {
  if (!s?.cuenta) return ''
  const where = `${nameOf(names, s.cuenta)}${s.caja ? `, de ${nameOf(names, s.caja)}` : ''}`
  const tags = (s.etiquetas || []).join(', ')
  return tags ? `${where} · ${tags}` : where
}

/** «Va a Café y comida, de Caja fuerte», or what is missing. */
export function suggestionText(t, names = {}) {
  const s = t?.sugerencia || {}
  if (t?.forma_pago === 'Card')
    return 'Dice que fue con tarjeta: espera su cargo del banco.'
  if (t?.forma_pago === 'Mixed')
    return 'Se pagó con efectivo y tarjeta: di cómo registrarlo.'
  if (proposed(t)) {
    const what = s.nota || 'Gasto'
    const line = `${what} · ${proposalLine(s, names)}`
    if (t.inusual)
      return `${line}. Es más de lo de siempre en esta tienda: revísalo.`
    return s.segura === false
      ? `¿${what}? ${proposalLine(s, names)}: revísalo.`
      : line
  }
  if (!s.cuenta && t?.pensando) return 'El asistente lo está leyendo…'
  if (!s.cuenta) return '¿En qué fue? Dilo una vez y la tienda lo recuerda.'
  const line = `Va a ${nameOf(names, s.cuenta)}${s.caja ? `, de ${nameOf(names, s.caja)}` : ''}`
  if (t.inusual)
    return `${line}. Es más de lo de siempre en esta tienda: revísalo.`
  return s.veces > 1 ? `${line}, como los últimos ${s.veces}.` : `${line}.`
}

/**
 * The row's two lines: what the ticket was (the assistant's note, or its store),
 * then where it books and when, short enough to read at 305 px. The items and
 * the whole answer stay in the sheet.
 * → { line, detail, waiting } where `waiting` says the row has no answer yet.
 */
export function rowLines(t, names = {}, now = new Date()) {
  const s = t?.sugerencia || {}
  const when = formatDate(t?.fecha, { now })
  const day = when ? ` · ${when}` : ''
  // a card, split or points ticket is a question however sure the proposal is:
  // a card charge explains it, and a split or points one has to be said
  if (t?.forma_pago === 'Card')
    return {
      line: t.tienda,
      detail: `Espera su cargo del banco${day}`,
      waiting: true,
    }
  if (t?.forma_pago === 'Mixed')
    return {
      line: t.tienda,
      detail: `Efectivo y tarjeta: di cómo${day}`,
      waiting: true,
    }
  if (t?.forma_pago === 'Points')
    return {
      line: t.tienda,
      detail: `Pagado con puntos: no sale de tu caja${day}`,
      waiting: true,
    }
  if (proposed(t)) {
    return {
      line: s.nota || 'Gasto',
      detail: [nameOf(names, s.cuenta), when].filter(Boolean).join(' · '),
      waiting: false,
    }
  }
  if (s.cuenta)
    return {
      line: t.tienda,
      detail: [nameOf(names, s.cuenta), when].filter(Boolean).join(' · '),
      waiting: false,
    }
  return {
    line: t?.tienda || '',
    detail:
      (t?.pensando ? 'El asistente lo está leyendo…' : '¿En qué fue?') + day,
    waiting: true,
  }
}

/** «Al registrar: Salen $42.00 de Caja fuerte a Café y comida.» */
export function effectText(total, cuenta, caja, names = {}, fmt = String) {
  if (!cuenta || !caja) return ''
  return `Salen ${fmt(total)} de ${nameOf(names, caja)} a ${nameOf(names, cuenta)}.`
}

/** «Del 1 dic · se puede hasta el 27 feb», or what the store answered once asked. */
export function facturaLine(t, pedida = '') {
  if (pedida) return 'Factura pedida: llega a tu correo en unas horas.'
  const day = formatDate(t?.fecha)
  const until = formatDate(t?.hasta)
  // «Del 28 nov», but «De ayer», «De hoy»: a word, not a date
  const from = /^\d/.test(day || '') ? 'Del' : 'De'
  return [day && `${from} ${day}`, until && `se puede hasta el ${until}`]
    .filter(Boolean)
    .join(' · ')
}

/** The tickets one tap books together (each with its store's answer). */
export function quickOnes(list) {
  return (list || []).filter(oneTap)
}

/** What a tap did to a ticket, as the done row says it. */
export function doneTitle(kind, t, names = {}, fmt = String) {
  const head = `${t?.tienda || 'Ticket'} ${fmt(t?.total)}`
  switch (kind) {
    case 'registrado':
      return t?.nota ? `${t.nota} · ${fmt(t?.total)}` : `Registrado: ${head}`
    case 'tarjeta':
      return `${head}: con tarjeta, espera su cargo del banco`
    case 'apartado':
      return `Apartado: ${head}`
    case 'solo':
      return `Se registró solo: ${head} en ${nameOf(names, t?.cuenta) || 'tus gastos'}`
    default:
      return head
  }
}

/** One compact detail line under a booked ticket (store when the title used the note, expense account, cash). */
export function doneDetail(t, names = {}) {
  return [
    t?.nota ? t?.tienda : '',
    nameOf(names, t?.cuenta),
    t?.caja ? `de ${nameOf(names, t.caja)}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** What the page says once a store's cash tickets book themselves. */
export function aloneDone(tienda) {
  return `Listo: los tickets de ${tienda} en efectivo se registran solos. Lo cambias en Ajustes de tickets.`
}

/** The offer after the third ticket of a store booked the same way. */
export function aloneOffer(offer, names = {}) {
  if (!offer) return ''
  return `Ya van ${offer.veces} de ${offer.tienda} a ${nameOf(
    names,
    offer.cuenta,
  )}. ¿Registrar solos los que lleguen en efectivo? Los que digan otra cosa o sean más de lo de siempre te siguen preguntando.`
}

/** «Lo de siempre» chips for «Gasté en efectivo»: what each one fills in. */
export function frequentChips(list, names = {}, fmt = String) {
  return (list || []).map((f) => ({
    key: `${f.tienda}|${f.total}|${f.cuenta}`,
    label: `${f.tienda} ${fmt(f.total)}`,
    hint: nameOf(names, f.cuenta),
    fill: {
      amount: String(f.total),
      account: f.cuenta,
      cash: f.caja,
      note: f.nota || f.tienda,
      tags: [...(f.etiquetas || [])],
    },
  }))
}

/** What the waiting tickets need: one tap each, an answer once, or both. */
export function tapLine(count, quick, proposals = 0) {
  if (!count) return ''
  if (proposals >= count && quick >= count)
    return count === 1
      ? 'Te lo dejé listo: apruébalo o cámbialo.'
      : 'Te los dejé listos: apruébalos en un toque o cambia el que no sea.'
  if (proposals >= count)
    return count === 1
      ? 'Te propuse cómo registrarlo: revísalo y apruébalo.'
      : 'Te propuse cómo registrar cada uno: revísalos y apruébalos.'
  if (proposals)
    return `${proposals === 1 ? '1 trae' : `${proposals} traen`} mi propuesta; los demás, di en qué fueron.`
  if (quick >= count)
    return count === 1
      ? 'Un toque lo registra como gasto en efectivo.'
      : 'Un toque registra cada uno como gasto en efectivo.'
  if (!quick)
    return count === 1
      ? 'Di en qué fue y su tienda lo recuerda.'
      : 'Di en qué fue cada uno y su tienda lo recuerda.'
  return `${quick === 1 ? '1 va' : `${quick} van`} con su cuenta en un toque; los demás, di en qué fueron.`
}

/** The count line of a list: «1 ticket», «3 tickets». */
export function ticketsCount(n) {
  return n === 1 ? '1 ticket' : `${n} tickets`
}
