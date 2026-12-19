import { formatDateTime } from '@/utils/display'
import { tenantCurrency } from '@/utils/tenantFormat'
import { matchTokens } from '@/vendor/muelle-shell/contracts'
import {
  WAITING_LABELS,
  bagState,
  bagsTotal,
  bagsWord,
  fromMinor,
  holderText,
  money,
  shiftLine,
  shiftSource,
  who,
} from './efectivo'

// Efectivo's home (pages/Efectivo.vue): the rows it builds from the home read,
// pure so the page only lays them out and acts on a tap.

/** The bags still in play, and the ones whose road ended (folded at the list's foot). */
export const OPEN_STATES = ['Unverified', 'Available', 'In Transit', 'Disputed']
export const DONE_STATES = ['Deposited', 'Issued', 'Unpacked', 'Transferred']

/** The bag filters, in the order the cash moves; «Todas» ('') is every open bag. */
export const BAG_CHIPS = [
  { value: 'unverified', label: 'Por verificar', state: 'Unverified' },
  { value: 'ready', label: 'Listas', state: 'Available' },
  { value: 'transit', label: 'En camino', state: 'In Transit' },
  { value: 'diff', label: 'Con diferencia', state: 'Disputed' },
]
/** The chip that shows the bags of one state. */
export const chipOfState = (state) =>
  BAG_CHIPS.find((chip) => chip.state === state)?.value || ''

/** The states a chip shows. */
export function chipStates(chip) {
  const found = BAG_CHIPS.find((c) => c.value === chip)
  return found ? [found.state] : OPEN_STATES
}

/** «Todas», then one chip per state that holds bags, with its count. */
export function bagChips(bags) {
  const chips = BAG_CHIPS.map((chip) => ({
    value: chip.value,
    label: chip.label,
    count: bags.filter((b) => b.state === chip.state).length,
  })).filter((chip) => chip.count)
  return [{ value: '', label: 'Todas' }, ...chips]
}

/** The chip a bag row wears: «Falta verificar» where states mix, the end of its road once it ended. */
export function bagChip(bag, mixed) {
  if (DONE_STATES.includes(bag.state))
    return { label: bagState(bag.state).label, tone: 'neutral' }
  if (mixed && bag.state === 'Unverified')
    return { label: 'Falta verificar', tone: 'warning' }
  return null
}

/** A typed search finds a bag by its seal, a person, the amount or its state. */
export function bagMatches(bag, query, people = {}) {
  if (!String(query || '').trim()) return true
  return matchTokens(
    query,
    bag.seal,
    who(bag.prepared_by, people),
    who(bag.holder?.user, people),
    String(bag.amount ?? ''),
    money(bag.amount, bag.currency),
    bagState(bag.state).label,
    shiftLine(bag.shift, people),
    who(bag.shift?.cashier, people),
  )
}

/** A Te toca row that is not a bag matches by what it reads. */
export const rowMatches = (row, query) =>
  matchTokens(query, row.title, row.subtitle, row.amount)

/** «3 bolsas selladas, 1 rumbo al banco»; short of change leads, it is the one thing to act on. */
export function safeLine(safe) {
  const bags = safe.bags || []
  const sealed = bags.filter((b) =>
    ['Unverified', 'Available', 'Disputed'].includes(b.state),
  ).length
  const transit = bags.filter((b) => b.state === 'In Transit').length
  const parts = [sealed === 1 ? '1 bolsa sellada' : `${sealed} bolsas selladas`]
  if (transit) parts.push(`${transit} rumbo al banco`)
  const plan = safe.bag_plan
  if (plan?.on) {
    const short =
      (plan.change_target || 0) - (plan.change ?? plan.change_target)
    if (short > 0)
      parts.unshift(`Faltan ${money(short, safe.currency)} de cambio`)
    else parts.push('el POS arma las bolsas')
  }
  return parts.join(', ')
}

/** The row's second line: what the bag is for, the turn its cash came from and who answers for it now («Corte de Teresa · vie 6 nov, 15:05–19:49 · 7 ventas · responde Teresa»; «En el banco · ficha 0048 · Corte de Jennifer…»). */
export function bagLine(bag, people = {}) {
  const fund = bag.purpose === 'Float'
  const h = bag.holder || {}
  const holder =
    h.kind === 'safe' && h.user
      ? `responde ${who(h.user, people)}`
      : holderText(bag, people)
  const turn = shiftLine(bag.shift, people, { sales: !fund })
  // In the safe the corte leads; once the bag left, where it went does.
  const line = [
    fund ? 'Fondo' : '',
    ...(h.kind === 'safe' ? [turn, holder] : [holder, turn]),
  ]
    .filter(Boolean)
    .join(' · ')
  return line.charAt(0).toUpperCase() + line.slice(1)
}

const TRANSFER_KIND = {
  Float: 'Fondo',
  Change: 'Cambio',
  Drop: 'Retiro',
  SafeHandoff: 'Entrega',
}
/** «Cambio para Caja 2» */
export function transferTitle(t) {
  const to =
    t.destination_kind === 'Safe'
      ? 'la caja fuerte'
      : t.destination_label || 'una caja'
  return `${TRANSFER_KIND[t.kind] || 'Traslado'} para ${to}`
}
/** Where a traslado stands, in the worker's words. */
export function transferLine(t, people = {}) {
  const holder = who(t.custodian, people)
  const words = {
    Draft: 'Aprobado, falta contarlo y sellarlo',
    Prepared: 'Sellado en la caja fuerte, falta entregarlo',
    InTransit: holder ? `Lo lleva ${holder}` : 'En camino',
    ReceivedPendingReview: 'Recibido con diferencia, por revisar',
    Disputed: 'Con diferencia',
  }
  return words[t.state] || t.state
}
/** A traslado's amount (what left once it was dispatched), empty when the worker may not see it. */
export function transferAmount(t, currency, { sent = true } = {}) {
  if (t.amounts_hidden) return ''
  const minor =
    sent && t.dispatched_minor && t.dispatched_minor !== '0'
      ? t.dispatched_minor
      : t.declared_minor
  return money(fromMinor(minor), currency)
}

/** «Arqueo de la caja fuerte», «Corte de caja: no cuadró». */
export function countTitle(c) {
  const what =
    {
      Safe: 'Arqueo de la caja fuerte',
      Bag: 'Conteo de bolsa',
      Drawer: 'Corte de caja',
      Fund: 'Ingreso a la caja fuerte',
    }[c.scope] || 'Conteo'
  return c.state === 'Exception' ? `${what}: no cuadró` : what
}
/** The turn a count closed: its own, or the one of the bag it counted. */
export function countShift(c, safe) {
  return (
    c.shift ||
    (c.bag && (safe.bags || []).find((b) => b.name === c.bag)?.shift) ||
    null
  )
}
/** A count's second line: the turn it closed, who counted when it was not that cashier, the difference and the counter's own note («Corte de Jennifer · mar 3 nov, 09:28–15:01 · 7 ventas · faltan $150.00 · «faltan las recargas»»). */
export function countLine(c, safe, people = {}, { difference = true } = {}) {
  const shift = countShift(c, safe)
  const counter = who(c.counted_by, people)
  const d = Number(c.difference) || 0
  return [
    shift
      ? shiftLine(shift, people)
      : `Contó ${counter} · ${formatDateTime(c.modified)}`,
    shift && c.counted_by && shift.cashier !== c.counted_by
      ? `contó ${counter}`
      : '',
    difference && c.state === 'Exception' && d
      ? `${d < 0 ? 'faltan' : 'sobran'} ${money(Math.abs(d), safe.currency)}`
      : '',
    c.note ? `«${c.note}»` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
/** The review sheet's «De qué corte»: the turn, its closing and the counter's note. */
export function countSource(c, safe, people = {}, { link = false } = {}) {
  const shift = countShift(c, safe)
  if (!shift)
    return c.note
      ? { title: `Nota de ${who(c.counted_by, people)}`, note: `«${c.note}»` }
      : null
  return shiftSource(shift, people, {
    currency: safe.currency,
    link,
    note: c.note,
    noteBy: c.counted_by,
  })
}

/** A Te toca bag's line after its seal: its turn, then who last touched it. */
export function waitingLine(action, bag, people = {}) {
  const name = (u) => who(u, people)
  const turn = shiftLine(bag.shift, people)
  let step = holderText(bag, people)
  // The turn already names who sealed it when that was its own cashier.
  if (action === 'verify')
    step =
      turn && bag.shift.cashier === bag.prepared_by
        ? ''
        : `la selló ${name(bag.prepared_by)}`
  if (action === 'dispatch')
    step = bag.verified_by
      ? `la verificó ${name(bag.verified_by)}`
      : 'verificada'
  return [turn, step].filter(Boolean).join(' · ')
}

/** The currency an authorization moves: the safe its legs name, else the shop's. */
export function authorizationCurrency(a, safes = []) {
  const legs = a.legs || []
  return (
    safes.find((s) => legs.some((leg) => leg.safe && leg.safe === s.safe))
      ?.currency || tenantCurrency()
  )
}

/** Te toca: one row per step, oldest first, with what it is and the money it moves. Each row names its `kind` and what a tap acts on. `currencySafes` are every safe the worker sees, for an authorization whose legs name a safe outside the scope. */
export function waitingRows(
  safes,
  { people = {}, authorizations = [], currencySafes = safes } = {},
) {
  const rows = []
  for (const safe of safes) {
    for (const w of safe.waiting || []) {
      if (w.kind === 'bag') {
        const bag = (safe.bags || []).find((b) => b.name === w.name)
        if (!bag) continue
        rows.push({
          key: `b:${w.name}:${w.action}`,
          kind: 'bag',
          action: w.action,
          title: WAITING_LABELS[w.action],
          subtitle: `${bag.seal} · ${waitingLine(w.action, bag, people)}`,
          icon: 'lucide-banknote',
          amount: money(bag.amount, safe.currency),
          to: { name: 'EfectivoBolsa', params: { name: bag.name } },
          bag: { ...bag, currency: safe.currency },
        })
      } else if (w.kind === 'count') {
        const c = (safe.counts || []).find((x) => x.name === w.name)
        if (!c) continue
        rows.push({
          key: `c:${w.name}`,
          kind: 'count',
          action: 'review',
          title: countTitle(c),
          subtitle: countLine(c, safe, people),
          urgent: true,
          icon: 'lucide-calculator',
          amount: money(c.amount, safe.currency),
          to: c.bag ? { name: 'EfectivoBolsa', params: { name: c.bag } } : null,
          count: c,
          safe,
        })
      } else if (w.kind === 'request') {
        const r = (safe.requests || []).find((x) => x.name === w.name)
        if (!r) continue
        rows.push({
          key: `r:${w.name}`,
          kind: 'request',
          action: 'assign',
          title: `Cambio para ${r.register_label || 'una caja'}`,
          subtitle: `Lo pide ${who(r.requested_by, people)}`,
          icon: 'lucide-coins',
          amount: money(fromMinor(r.amount_minor), safe.currency),
          request: r,
          safe,
        })
      } else if (w.kind === 'transfer') {
        const t = (safe.transfers || []).find((x) => x.name === w.name)
        if (!t) continue
        rows.push({
          key: `t:${w.name}`,
          kind: 'transfer',
          action: w.action,
          title: transferTitle(t),
          subtitle: transferLine(t, people),
          icon: 'lucide-arrow-left-right',
          amount: transferAmount(t, safe.currency, { sent: false }),
          transfer: t,
          safe,
        })
      }
    }
  }
  for (const a of authorizations) {
    const currency = authorizationCurrency(a, currencySafes)
    rows.push({
      key: `a:${a.name}`,
      kind: 'authorization',
      action: 'authorize',
      title:
        a.event === 'cancel'
          ? 'Autorizar una cancelación'
          : 'Autorizar un registro',
      subtitle: `${a.title || a.document_name} · lo pide ${who(a.requested_by, people)}`,
      urgent: true,
      icon: 'lucide-signature',
      amount: money(fromMinor(a.amount_minor), currency),
      authorization: a,
      currency,
    })
  }
  return rows
}

/** The bag state each bag step waits in, so its group opens on that state's chip. */
const STEP_STATE = {
  verify: 'Unverified',
  dispatch: 'Available',
  confirm_bank: 'In Transit',
  review: 'Disputed',
}

/** A step that covers more than one bag is one row («Contar y verificar», «16 bolsas», their total) where its first bag stood; a step with one bag keeps its own row and seal. */
export function groupWaiting(rows) {
  const byAction = new Map()
  for (const row of rows)
    if (row.kind === 'bag')
      byAction.set(row.action, [...(byAction.get(row.action) || []), row])
  const out = []
  const placed = new Set()
  for (const row of rows) {
    const group = row.kind === 'bag' ? byAction.get(row.action) : null
    if (!group || group.length < 2) {
      out.push(row)
      continue
    }
    if (placed.has(row.action)) continue
    placed.add(row.action)
    const bags = group.map((r) => r.bag)
    const currency = bags[0].currency
    const state = STEP_STATE[row.action] || ''
    out.push({
      key: `g:${row.action}`,
      kind: 'bags',
      action: row.action,
      title: WAITING_LABELS[row.action],
      subtitle: bagsWord(bags.length),
      icon: row.icon,
      amount: bags.every(
        (b) =>
          b.currency === currency &&
          b.amount !== null &&
          b.amount !== undefined,
      )
        ? money(bagsTotal(bags), currency)
        : '',
      state,
      chip: chipOfState(state),
    })
  }
  return out
}

/** The bank trip (posawesome bank_trip_api): the trip a safe proposes and each trip on its way, as cards; the bags of a trip are the safe's own rows. */
export function tripCards(safes, { people = {}, me = '' } = {}) {
  return safes.flatMap((safe) =>
    (safe.waiting || [])
      .filter((w) => w.kind === 'trip')
      .map((w) => {
        const common = {
          safe,
          bank: safe.bank_trip?.bank || '',
          people,
          me,
        }
        if (w.action === 'bank_trip') {
          const trip = safe.bank_trip || {}
          return {
            key: `viaje:${safe.safe}`,
            props: {
              ...common,
              stage: 'salir',
              bags: trip.bags || [],
              reason: {
                reason: trip.reason,
                days: trip.days,
                over: trip.over_amount,
              },
              showsMoney: trip.amount !== undefined && trip.amount !== null,
            },
          }
        }
        const bags = (w.bags || [])
          .map((name) => (safe.bags || []).find((b) => b.name === name))
          .filter(Boolean)
        return {
          key: `ficha:${w.name}`,
          props: {
            ...common,
            stage: 'ficha',
            bags,
            by: w.by || '',
            at: w.at || '',
            showsMoney:
              safe.balance !== null &&
              safe.balance !== undefined &&
              bags.every((b) => b.amount !== null && b.amount !== undefined),
          },
        }
      }),
  )
}
