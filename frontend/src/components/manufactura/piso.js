import { formatQty } from '@/utils/display'

// The shop floor's rules, pure: what to make next, what a run of pieces leaves,
// and how a recipe opens. A cost the server keeps from this person is missing.

export const CTX = 'Produccion'
export const API = 'doco.workspaces.manufactura_piso'

const round = (value) => Math.round(value * 10000) / 10000

/** An order without all its material can still be worked, but not first. */
export const missing = (order) => (order.shortfalls || []).length
export const open = (order) => Number(order.remaining_qty) > 0
export const late = (order, today) =>
  open(order) &&
  !!order.expected_delivery_date &&
  String(order.expected_delivery_date).slice(0, 10) < today

/** What to make next: what is started and has its material, then what can start, then what waits for material; the late ones first in each. */
export function byTurn(orders, today) {
  const turn = (order) =>
    (missing(order) ? 2 : order.status === 'In Process' ? 0 : 1) * 2 +
    (late(order, today) ? 0 : 1)
  return orders
    .map((order, at) => ({ order, at, turn: turn(order) }))
    .sort((a, b) => a.turn - b.turn || a.at - b.at)
    .map(({ order }) => order)
}

/** The order after `made` good pieces: what the row shows before the server answers. */
export function after(order, made) {
  const produced = round(Number(order.produced_qty) + made)
  const planned = Number(order.qty) || 0
  return {
    ...order,
    status: produced >= planned ? 'Completed' : 'In Process',
    produced_qty: produced,
    remaining_qty: Math.max(0, round(planned - produced)),
    progress_pct: planned
      ? Math.min(100, Math.round((produced / planned) * 1000) / 10)
      : 0,
  }
}

/** Why a run of pieces cannot be saved yet: '' when it can. */
export function trouble(order, made, scrap) {
  const good = Number(made)
  if (!(good > 0)) return 'none'
  if (good > Number(order.remaining_qty)) return 'over'
  if (Number(scrap) < 0) return 'scrap'
  return ''
}

/** «45 de 120 pzas». */
export const doneOf = (order) =>
  `${formatQty(order.produced_qty)} / ${formatQty(order.qty, order.stock_uom)}`

/** A recipe's rows in reading order, only the ones whose parents are open. */
export function openRows(nodes, closed) {
  const children = new Map()
  for (const node of nodes || []) {
    const parent = node.parent_id || ''
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(node)
  }
  const rows = []
  const walk = (parent) => {
    for (const node of children.get(parent) || []) {
      const holds = children.has(node.id)
      rows.push({ ...node, holds })
      if (holds && !closed.has(node.id)) walk(node.id)
    }
  }
  walk('')
  return rows
}

/** «3 h 5 min»; '' when no time was recorded. */
export function duration(minutes) {
  const total = Math.round(Number(minutes) || 0)
  if (total <= 0) return ''
  const hours = Math.floor(total / 60)
  return [hours && `${hours} h`, total % 60 && `${total % 60} min`]
    .filter(Boolean)
    .join(' ')
}
