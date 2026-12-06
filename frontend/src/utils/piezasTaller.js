// «Piezas en el taller» (crm /inventario/taller and the product page's WIP row):
// every unit in a workshop WIP warehouse with the order that holds it, and the
// units no order holds. Taller answers (taller.api.wip); these pure helpers
// shape what the screens draw, so the pages and the tests share them.
import { matchTokens } from '@/vendor/muelle-shell/contracts'
import { formatMoney } from '@/utils/display'

export const API = 'taller.api.wip'

// The views over the list, «Todas» first (its own way back).
export const VIEWS = Object.freeze([
  { value: '', label: 'Todas' },
  { value: 'sin-orden', label: 'Sin orden' },
  { value: 'viejas', label: 'Viejas' },
  { value: 'por-confirmar', label: 'Por confirmar' },
])
export const GROUPINGS = Object.freeze([
  { value: 'orden', label: 'Por orden' },
  { value: 'persona', label: 'Por persona' },
])

export function qtyText(value) {
  const n = Number(value) || 0
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(3)))
}

/** «desde hoy», «desde ayer», «desde 3 d»; '' without a day count. */
export function sinceText(days) {
  if (days === null || days === undefined || days === '') return ''
  const n = Number(days)
  if (!Number.isFinite(n)) return ''
  if (n <= 0) return 'desde hoy'
  if (n === 1) return 'desde ayer'
  return `desde ${n} d`
}

/** «Para RO-00745 · Oppo A79 · Carlos Praga · desde 3 d» (Marco's words). */
export function holdLine(hold) {
  if (!hold) return ''
  if (!hold.readable || !hold.name)
    return ['Para una orden que no ves', sinceText(hold.days)]
      .filter(Boolean)
      .join(' · ')
  return [`Para ${hold.name}`, hold.title, hold.who, sinceText(hold.days)]
    .filter(Boolean)
    .join(' · ')
}

/** Who answers for the order: the technician of a repair, the deal's owner. */
export function holdPerson(hold) {
  return (hold && hold.readable && hold.responsible_name) || ''
}

/** «Entró con MAT-STE-00012 de Karla · 2026-12-01»: how an orphan arrived. */
export function entryLine(entered) {
  if (!entered || !entered.name) return ''
  return [`Entró con ${entered.name}`, entered.by ? `de ${entered.by}` : '']
    .filter(Boolean)
    .join(' ')
}

/** What the views count: orphans, old holds, rows waiting for the technician. */
export function viewCounts(slots) {
  const out = { 'sin-orden': 0, viejas: 0, 'por-confirmar': 0 }
  for (const slot of slots || []) {
    if (Number(slot.orphan) > 0) out['sin-orden'] += 1
    for (const hold of slot.holds || []) {
      if (hold.old) out.viejas += 1
      if (hold.pending_confirm) out['por-confirmar'] += 1
    }
  }
  return out
}

function slotMatches(slot, words) {
  if (!words) return true
  const holds = (slot.holds || []).flatMap((hold) => [
    hold.name,
    hold.title,
    hold.who,
    hold.responsible_name,
  ])
  return matchTokens(
    words,
    slot.item,
    slot.item_name,
    slot.warehouse_label,
    ...holds,
  )
}

/** The slots one view shows, the search applied: each keeps only the holds the
 *  view is about (old, unconfirmed), and «sin orden» keeps the orphans alone. */
export function viewSlots(slots, view = '', search = '') {
  const words = String(search || '').trim()
  const out = []
  for (const slot of slots || []) {
    if (!slotMatches(slot, words)) continue
    if (view === 'sin-orden') {
      if (Number(slot.orphan) > 0) out.push({ ...slot, holds: [] })
      continue
    }
    if (view === 'viejas' || view === 'por-confirmar') {
      const key = view === 'viejas' ? 'old' : 'pending_confirm'
      const holds = (slot.holds || []).filter((hold) => hold[key])
      if (holds.length) out.push({ ...slot, holds, orphan: 0 })
      continue
    }
    out.push(slot)
  }
  return out
}

function holdKey(hold) {
  return hold.readable && hold.name ? `${hold.doctype}:${hold.name}` : 'oculta'
}

function money(value, currency) {
  return value === null || value === undefined
    ? ''
    : formatMoney(value, currency || undefined)
}

/** Groups for the list: the orphans first (one group), then one group per order
 *  (`orden`) or per person who answers for it (`persona`), the oldest first.
 *  Each group: { key, kind: 'orphans'|'order'|'person', title, subtitle,
 *  hold?, lines: [{ slot, hold|null, qty }], units, value, old, days }. */
export function groupSlots(slots, grouping = 'orden') {
  const orphans = {
    key: 'sin-orden',
    kind: 'orphans',
    title: 'Sin orden',
    subtitle: '',
    lines: [],
    units: 0,
    value: null,
    old: false,
    days: 0,
  }
  const groups = new Map()
  for (const slot of slots || []) {
    if (Number(slot.orphan) > 0) {
      orphans.lines.push({ slot, hold: null, qty: Number(slot.orphan) })
      orphans.units += Number(slot.orphan)
      if (slot.orphan_value !== null && slot.orphan_value !== undefined)
        orphans.value = (orphans.value || 0) + Number(slot.orphan_value)
      orphans.days = Math.max(orphans.days, Number(slot.orphan_days) || 0)
    }
    for (const hold of slot.holds || []) {
      const person = holdPerson(hold)
      const key =
        grouping === 'persona' ? `persona:${person || '-'}` : holdKey(hold)
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          kind: grouping === 'persona' ? 'person' : 'order',
          title:
            grouping === 'persona'
              ? person || 'Sin responsable'
              : hold.readable && hold.name
                ? hold.name
                : 'Órdenes que no ves',
          subtitle:
            grouping === 'persona'
              ? ''
              : [hold.title, hold.who, person].filter(Boolean).join(' · '),
          hold: grouping === 'persona' ? null : hold,
          lines: [],
          units: 0,
          value: null,
          old: false,
          days: 0,
          currency: slot.currency,
        })
      }
      const group = groups.get(key)
      const qty = Number(hold.qty) || 0
      group.lines.push({ slot, hold, qty })
      group.units += qty
      if (slot.rate !== null && slot.rate !== undefined)
        group.value = (group.value || 0) + Number(slot.rate) * qty
      group.old = group.old || Boolean(hold.old)
      group.days = Math.max(group.days, Number(hold.days) || 0)
    }
  }
  const rest = [...groups.values()].sort(
    (a, b) =>
      Number(b.old) - Number(a.old) ||
      b.days - a.days ||
      a.title.localeCompare(b.title),
  )
  for (const group of rest) group.money = money(group.value, group.currency)
  orphans.money = money(
    orphans.value,
    orphans.lines[0] && orphans.lines[0].slot.currency,
  )
  return orphans.lines.length ? [orphans, ...rest] : rest
}

/** The numbers over the list: units, orphans, the value where the person sees cost. */
export function totalsLine(totals, currency) {
  if (!totals) return ''
  const bits = [
    `${qtyText(totals.units)} piezas`,
    `${qtyText(totals.orphans)} sin orden`,
  ]
  if (totals.value !== null && totals.value !== undefined)
    bits.push(money(totals.value, currency))
  return bits.join(' · ')
}

/** The quantity typed in a fix sheet, a number from 0 (exclusive) to `max`; null otherwise. */
export function fixQty(text, max) {
  const n = Number(String(text ?? '').replace(',', '.'))
  if (!Number.isFinite(n) || n <= 0) return null
  if (max !== undefined && n > Number(max)) return null
  return n
}

/** Why the fix sheet cannot send yet, in the worker's words; '' when it can. */
export function fixProblem({ mode, qty, max, order, target }) {
  if (qty === null || qty === undefined)
    return `Escribe cuántas piezas, de 1 a ${qtyText(max)}.`
  if (mode === 'ligar' && !order) return 'Elige la orden.'
  if (mode === 'cajon' && !target) return 'Elige la tienda.'
  return ''
}

/** The product page's WIP row in one sentence each: the holders, then the orphans. */
export function wipRowLines(wip) {
  if (!wip) return []
  const lines = (wip.holds || []).map((hold) => ({
    kind: 'hold',
    hold,
    text: holdLine(hold),
    qty: Number(hold.qty) || 0,
  }))
  if (Number(wip.orphan) > 0)
    lines.push({
      kind: 'orphan',
      text: `${qtyText(wip.orphan)} sin orden`,
      qty: Number(wip.orphan),
      since: sinceText(wip.orphan_days),
      entered: entryLine(wip.entered),
    })
  if (Number(wip.over) > 0)
    lines.push({
      kind: 'over',
      text: `Las órdenes marcan ${qtyText(wip.over)} más de las que hay`,
      qty: Number(wip.over),
    })
  return lines
}

/** Merma from a WIP warehouse takes only the units no order holds: the product
 *  page's merma sheet reads each WIP row with its orphans as what it has. */
export function mermaRows(rows) {
  return (rows || []).map((row) =>
    row.wip ? { ...row, actual_qty: Number(row.wip.orphan) || 0 } : row,
  )
}
