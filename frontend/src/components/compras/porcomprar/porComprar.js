import { comprasApi, money, qty } from '@/composables/useCompras'
import { matchTokens } from '@/vendor/muelle-shell/contracts/search'

// Compras › Por comprar: Muelle proposes what to buy (doco
// workspaces/por_comprar.py). The server reads; this file groups its lines by
// supplier, sorts them, adds up each block and asks again when two purchases
// were saved at the same moment. Pure helpers, shared with the tests.

const SERVICE = 'doco.workspaces.por_comprar'

function tr(message, replace, context = 'PorComprar') {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

export function pcApi(method, args = {}) {
  return comprasApi(`${SERVICE}.${method}`, args)
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** The answers that asking again solves: the same request still saving (429), or a purchase that changed while this one was prepared (417 TimestampMismatchError, «Vuelve a intentarlo.»). */
export function asksAgain(error) {
  const status = Number(error?.status)
  if (status === 429) return true
  return status === 417 && error?.exc_type === 'TimestampMismatchError'
}

/** put() with the same request id, asked again quietly up to `tries` times about `wait` ms apart before the refusal reaches the screen. */
export async function putLines(
  args,
  { api = pcApi, tries = 3, wait = 300 } = {},
) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await api('put', args)
    } catch (error) {
      if (attempt >= tries || !asksAgain(error)) throw error
      await pause(wait)
    }
  }
}

export const SORTS = Object.freeze(['alcanza', 'vendido', 'quedan'])

export const NO_SUPPLIER = 'sin-proveedor'

/** Whether `search` narrows the queue (as `blocksOf` reads it). */
export function searchOn(search) {
  return Boolean(folded(search).trim())
}

/** The key a block is shown and remembered under (`data-pc-bloque`). */
export function blockKey(supplier) {
  return supplier || NO_SUPPLIER
}

/** The keys of the blocks that show their lines. */
export function openBlocks(
  blocks,
  { remembered = {}, search = '', toggles = {} } = {},
) {
  const searching = searchOn(search)
  const alone = blocks.length < 2
  const open = new Set()
  for (const block of blocks) {
    const key = blockKey(block.supplier)
    const chosen = searching ? toggles[key] : remembered[key]
    if (typeof chosen === 'boolean' ? chosen : searching || alone) open.add(key)
  }
  return open
}

/** The quantity a line shows, in its purchase unit: what the worker typed, else what its purchase holds, else the proposal. */
export function lineQty(line, typed = {}) {
  if (typed[line.item] !== undefined) return typed[line.item]
  if (line.in_draft) return Number(line.in_draft.qty) || 0
  return Number(line.qty) || 0
}

/** The pill: «Agotado», «mín N» when the minimums ask, else the day it runs out («Se acaba 10 dic», red when the order cannot wait past today: the round's «pide hoy»), else «N días» from a server without the day. */
export function pillOf(line) {
  if (line.state === 'agotado')
    return { kind: 'agotado', label: tr('Out of stock') }
  if (line.state === 'min')
    return { kind: 'min', label: tr('min {0}', [qty(line.minimum)]) }
  if (line.cover_days === null || line.cover_days === undefined) return null
  if (line.runs_out)
    return {
      kind: line.order_now ? 'pide' : 'dias',
      label: tr('Runs out {0}', [shortDay(line.runs_out)]),
      // the table's column already says «Se acaba»
      short: shortDay(line.runs_out),
    }
  return {
    kind: 'dias',
    label:
      Number(line.cover_days) === 1
        ? tr('1 day')
        : tr('{0} days', [qty(line.cover_days)]),
  }
}

function folded(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
}

/** The offer a line buys from: the supplier picked in the sheet (its home-currency row), else the server's pick. */
export function offerOf(line, picked) {
  const supplier = picked || line.supplier
  if (!supplier) return null
  if (!picked || picked === line.supplier)
    return {
      supplier,
      price: line.price ?? null,
      price_date: line.price_date || null,
      price_source: line.price_source || '',
      price_currency: line.price_currency || '',
      price_stale: Boolean(line.price_stale),
      price_foreign: Boolean(line.price_foreign),
    }
  const row = (line.offers || []).find(
    (o) => o.supplier === supplier && !o.price_extra,
  )
  return row ? { ...row, price: row.price ?? null } : { supplier, price: null }
}

/** One purchase unit's price (the server's is per stock unit). */
export function unitPrice(line, offer) {
  if (!offer || offer.price === null || offer.price === undefined) return null
  return Number(offer.price) * (Number(line.pack) || 1)
}

const URGENT = {
  alcanza: (a, b) => a.rank - b.rank,
  vendido: (a, b) =>
    Number(b.line.sold) - Number(a.line.sold) || a.rank - b.rank,
  quedan: (a, b) =>
    Number(a.line.on_hand) - Number(b.line.on_hand) || a.rank - b.rank,
}

/** The queue with the taps still on their way: a line a tap put in its supplier's draft (`{ qty, supplier }`) or took out (`{ out: true }`), until a read shows it. */
export function placedQueue(queue, placed = {}) {
  if (!queue?.lines || !Object.keys(placed).length) return queue
  return {
    ...queue,
    lines: queue.lines.map((line) => {
      const tap = placed[line.item]
      if (!tap) return line
      return {
        ...line,
        in_draft: tap.out ? null : { ...(line.in_draft || {}), qty: tap.qty },
        placed_supplier: tap.out ? '' : tap.supplier || '',
        // what the server's draft holds, for the block's total
        served_qty: line.served_qty ?? (Number(line.in_draft?.qty) || 0),
      }
    }),
  }
}

/** The quantity of a line the server's draft holds now. */
function servedQty(line) {
  return line.served_qty ?? (Number(line.in_draft?.qty) || 0)
}

/** A struck line brought back, as it was: in its supplier's draft again when it was there. */
function broughtBack({ line, was }) {
  if (!was?.inDraft || !was.supplier) return { ...line }
  return { ...line, in_draft: { qty: was.qty }, placed_supplier: was.supplier }
}

/** The queue as blocks, one per supplier, from the server's lines (most urgent first) and what was picked, typed, placed and hidden on screen. `orders` names the drafts a tap's write made that no read lists yet. */
export function blocksOf(
  queue,
  {
    picks = {},
    typed = {},
    struck = [],
    orders = {},
    sort = 'alcanza',
    search = '',
  } = {},
) {
  if (!queue?.on) return []
  const labels = new Map((queue.suppliers || []).map((s) => [s.supplier, s]))
  const drafts = new Map((queue.drafts || []).map((d) => [d.supplier, d]))
  const noMoney = Boolean(queue.quantities_only)
  const served = new Map(
    (queue.lines || []).map((line) => [line.item, servedQty(line)]),
  )
  // A product hidden on this screen keeps its place until the next visit, struck
  // through; one brought back shows as it was until a read lists it again.
  const gone = new Map(struck.map((s) => [s.line.item, s]))
  const lines = (queue.lines || []).filter(
    (line) => !gone.has(line.item) || gone.get(line.item).shown,
  )
  for (const s of struck) {
    if (!s.shown)
      lines.splice(Math.min(s.rank, lines.length), 0, {
        ...s.line,
        struck: s,
      })
    else if (!lines.some((l) => l.item === s.line.item))
      lines.splice(Math.min(s.rank, lines.length), 0, broughtBack(s))
  }
  const entries = lines.map((line, rank) => {
    const picked = line.in_draft
      ? line.placed_supplier || null
      : picks[line.item] || null
    const offer = offerOf(line, picked)
    const supplier = offer?.supplier || ''
    return { line, rank, offer, supplier }
  })
  const shown = String(search || '').trim()
    ? entries.filter((e) =>
        matchTokens(
          search,
          e.line.item,
          e.line.item_name,
          e.supplier,
          labels.get(e.supplier)?.label,
        ),
      )
    : entries
  const bySupplier = new Map()
  for (const entry of [...shown].sort(URGENT[sort] || URGENT.alcanza)) {
    if (!bySupplier.has(entry.supplier)) bySupplier.set(entry.supplier, [])
    bySupplier.get(entry.supplier).push(entry)
  }
  const blocks = []
  for (const [supplier, group] of bySupplier) {
    const info = labels.get(supplier)
    const added = group.filter((e) => e.line.in_draft && !e.line.struck)
    // a draft a tap is still making: «Revisar» waits for its name
    const draft = added.length
      ? drafts.get(supplier) || {
          supplier,
          order:
            orders[supplier] ||
            added.find((e) => e.line.in_draft.order)?.line.in_draft.order ||
            null,
        }
      : null
    const open = group.filter(
      (e) => !e.line.in_draft && !e.line.struck && lineQty(e.line, typed) > 0,
    )
    let amount = null
    if (!noMoney) {
      // the draft's own total, moved by what the taps changed since it was read;
      // else what buying every line would cost
      const base =
        draft?.net_total !== undefined && draft?.net_total !== null
          ? Number(draft.net_total)
          : null
      amount = base ?? 0
      for (const e of group) {
        if (e.offer?.price_foreign) continue
        const price = unitPrice(e.line, e.offer)
        if (price === null) continue
        let qtyNow = 0
        if (!e.line.struck && (!added.length || e.line.in_draft))
          qtyNow = lineQty(e.line, typed)
        const counted = base === null ? 0 : served.get(e.line.item) ?? 0
        amount += price * (qtyNow - counted)
      }
    }
    blocks.push({
      key: supplier || '__none',
      supplier,
      label: supplier ? info?.label || supplier : '',
      lead: info ? Number(info.lead_days) : Number(queue.lead) || 0,
      leadSource: info?.lead_source || 'ajustes',
      entries: group,
      draft,
      added: added.length,
      total: group.filter((e) => !e.line.struck).length,
      open,
      amount,
      currency: draft?.currency || queue.currency,
      credit: noMoney ? null : info?.credit || null,
      lista: info?.lista || null,
    })
  }
  return blocks.sort((a, b) => {
    if (!a.supplier !== !b.supplier) return a.supplier ? -1 : 1
    return 0
  })
}

/** The block's credit chip (doco books/credito_proveedor): «Crédito $Y», amber when the block costs more than what is left or the credit does not agree with the supplier; «Crédito por cuadrar» when the books have no figure to trust. */
export function creditChip(block) {
  const credit = block?.credit
  if (!credit) return null
  const available = credit.available_amount
  if (available === null || available === undefined)
    return { text: tr('Credit to reconcile'), warn: true }
  const over = block.amount !== null && Number(block.amount) > Number(available)
  return {
    text: tr('Credit {0}', [
      money(available, credit.currency || block.currency),
    ]),
    warn: over || Number(available) < 0 || !credit.reconciled,
  }
}

/** The block's price-list chip: «Lista 10 nov», amber when old. → { text, warn, name } or null. */
export function listChip(block, today = new Date()) {
  const lista = block?.lista
  if (!lista?.name || !lista.date) return null
  return {
    text: tr('List {0}', [shortDay(lista.date, today)]),
    warn: Boolean(lista.stale),
    name: lista.name,
  }
}

/** Every current list of the supplier, newest first, each its own way in: [{ name, title, date, stale, text }]. A supplier's lists of different product types (cases and micas) are all here, so one block opens each. */
export function listChips(block, today = new Date()) {
  const all = block?.lista?.all
  if (!Array.isArray(all) || !all.length) {
    const one = listChip(block, today)
    return one
      ? [
          {
            name: one.name,
            title: '',
            date: '',
            stale: one.warn,
            text: one.text,
          },
        ]
      : []
  }
  return all
    .filter((row) => row?.name && row.date)
    .map((row) => ({
      name: row.name,
      title: row.title || '',
      date: row.date,
      stale: Boolean(row.stale),
      text: tr('List {0}', [shortDay(row.date, today)]),
    }))
}

/** The header chip that stands for a supplier's many lists: «7 listas», one tap into the sheet that opens each. */
export function listChipsText(count) {
  return Number(count) === 1
    ? tr('1 list')
    : tr('{0} lists', [Number(count) || 0])
}

/** What the title adds to the documents: proposed products not yet added. */
export function proposedCount(queue) {
  if (!queue?.on) return 0
  return (queue.lines || []).filter((l) => l.proposed && !l.in_draft).length
}

/** The drafts the queue shows as blocks: the list below leaves them out. */
export function draftsShown(queue) {
  const orders = new Set()
  for (const line of queue?.lines || [])
    if (line.in_draft?.order) orders.add(line.in_draft.order)
  return orders
}

/** «3 nov», with the year when it is not this year. */
export function shortDay(value, today = new Date()) {
  const day = String(value || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return ''
  const [year, month, date] = day.split('-').map(Number)
  const lang =
    (typeof window !== 'undefined' && window.frappe?.boot?.lang) || undefined
  return new Intl.DateTimeFormat(lang, {
    day: 'numeric',
    month: 'short',
    ...(year !== today.getFullYear() ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, date)))
}

export function sourceLabel(source) {
  return (
    {
      lista: tr('List'),
      compra: tr('Purchase'),
      precio: tr('Price list'),
    }[source] || ''
  )
}

export function priceText(value, currency) {
  return value === null || value === undefined ? '' : money(value, currency)
}

export function daysText(days) {
  return Number(days) === 1 ? tr('1 day') : tr('{0} days', [qty(days)])
}
