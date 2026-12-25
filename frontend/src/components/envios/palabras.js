// A parcel in the worker's words (envia_connector answers codes): its state,
// who it goes to, what it cost and what comes next.
import { formatMoney } from '@/utils/display'
import { dayText } from './momentos'

export const OPEN_PURCHASES = Object.freeze(['buying', 'pending', 'unknown'])
const BEFORE_LEAVING = ['pending', 'created']
export const waitsInShop = (row) => BEFORE_LEAVING.includes(row?.status)

/** `{ label, tone }`: a purchase in doubt comes before where the parcel is. */
export function stateOf(row) {
  const purchase = row.purchase
  if (row.status === 'cancelled' || purchase === 'voided')
    return { label: __('Cancelled', null, 'Envios'), tone: 'neutral' }
  if (purchase === 'unknown')
    return {
      label: __('Purchase to confirm', null, 'Envios'),
      tone: 'warning',
    }
  if (purchase === 'buying' || purchase === 'pending')
    return { label: __('Making the label', null, 'Envios'), tone: 'info' }
  if (purchase === 'void_requested')
    return { label: __('Cancelling', null, 'Envios'), tone: 'warning' }
  if (purchase === 'partial' && waitsInShop(row))
    return { label: __('A label is missing', null, 'Envios'), tone: 'warning' }
  if (row.status === 'pending')
    return purchase === 'failed'
      ? { label: __('Not bought', null, 'Envios'), tone: 'danger' }
      : { label: __('No label', null, 'Envios'), tone: 'neutral' }
  if (row.status === 'created') return createdState(row)
  return (
    {
      handed_over: {
        label: __('With the carrier', null, 'Envios'),
        tone: 'info',
      },
      in_transit: { label: __('On its way', null, 'Envios'), tone: 'info' },
      out_for_delivery: {
        label: __('Out for delivery', null, 'Envios'),
        tone: 'info',
      },
      ready_for_pickup: {
        label: __('Waiting at the branch', null, 'Envios'),
        tone: 'warning',
      },
      delivered: { label: __('Delivered', null, 'Envios'), tone: 'success' },
      exception: {
        label: __('With a problem', null, 'Envios'),
        tone: 'danger',
      },
      returning: { label: __('Coming back', null, 'Envios'), tone: 'warning' },
      returned: { label: __('Returned', null, 'Envios'), tone: 'neutral' },
      failed: { label: __('Closed', null, 'Envios'), tone: 'neutral' },
    }[row.status] || { label: __('No news', null, 'Envios'), tone: 'neutral' }
  )
}

function createdState(row) {
  const label = row.label || {}
  if (row.issued_by === 'manual' && !label.files)
    return { label: __('With its number', null, 'Envios'), tone: 'info' }
  if (label.printed_at)
    return { label: __('Ready to leave', null, 'Envios'), tone: 'success' }
  if (label.ready || row.issued_by === 'marketplace')
    return { label: __('To print', null, 'Envios'), tone: 'info' }
  return { label: __('Label on its way', null, 'Envios'), tone: 'info' }
}

/** The person at the other end; a return names who sends it back when the server says so. */
export const personOf = (row) =>
  (row.direction === 'out' ? row.to?.name : row.from?.name) || ''

/** What a person calls the parcel. */
export function titleOf(row) {
  const who = personOf(row)
  if (row.direction === 'return')
    return who
      ? __('Return from {0}', [who], 'Envios')
      : __('Return of {0}', [row.title], 'Envios')
  if (row.direction === 'in')
    return who
      ? __('Comes from {0}', [who], 'Envios')
      : __('Purchase {0}', [row.title], 'Envios')
  return who || row.title
}

/** «Mazatlán, SAL-ORD-2026-00012». */
export function whereOf(row) {
  const city = row.direction === 'out' ? row.to?.city : row.from?.city
  const orders = row.orders?.length || 0
  const paper =
    orders > 1 ? __('{0} orders', [orders], 'Envios') : row.name || row.title
  return [city, paper].filter(Boolean).join(', ')
}

/** «Estafeta 7000000006», the service while there is no number, or nothing. */
export const carrierOf = (row) =>
  [row.carrier?.name, row.tracking_number || row.service_name]
    .filter(Boolean)
    .join(' ')

/** `{ label, late }` of the day it has to leave, while it waits here. */
export function leavesOf(row, now) {
  if (!row.ship_by || !waitsInShop(row)) return null
  const day = dayText(row.ship_by, { now })
  return row.late
    ? { label: __('Had to leave {0}', [day], 'Envios'), late: true }
    : { label: __('Leaves {0}', [day], 'Envios'), late: false }
}

/** An amount as the shop may trust it: «» when nobody knows it, «Aprox. $132.50» when it is a guess. Never 0 for unknown. */
export function amountText({ amount, currency, amount_state: known } = {}) {
  if (amount === null || amount === undefined || amount === '' || !currency)
    return ''
  if (known === 'unknown') return ''
  const text = formatMoney(amount, currency)
  return known === 'estimated' ? __('About {0}', [text], 'Envios') : text
}

/** The path of a parcel, for the page's steps: `[{ key, label, done, current }]`; null when it takes no path (cancelled). */
export function stepsOf(row) {
  if (['cancelled', 'failed'].includes(row.status)) return null
  const back = ['returning', 'returned'].includes(row.status)
  const steps = [
    { key: 'label', label: __('Label', null, 'Envios') },
    { key: 'handed', label: __('Handed over', null, 'Envios') },
    { key: 'transit', label: __('On its way', null, 'Envios') },
    row.status === 'ready_for_pickup' || row.delivery === 'branch'
      ? { key: 'near', label: __('At the branch', null, 'Envios') }
      : { key: 'near', label: __('Out for delivery', null, 'Envios') },
    back
      ? { key: 'end', label: __('Back in the shop', null, 'Envios') }
      : { key: 'end', label: __('Delivered', null, 'Envios') },
  ]
  const at = {
    pending: 0,
    created: 1,
    handed_over: 2,
    in_transit: 2,
    exception: 2,
    returning: 2,
    out_for_delivery: 3,
    ready_for_pickup: 3,
    delivered: 5,
    returned: 5,
  }[row.status]
  return steps.map((step, i) => ({
    ...step,
    done: i < (at ?? 0),
    current: i === (at ?? 0),
  }))
}

/** The one thing to do with a parcel now, from what the server lets this person do. */
export function nextOf(row) {
  const may = (action) => row.actions?.includes(action)
  if (may('resolve')) return 'resolve'
  if (
    OPEN_PURCHASES.includes(row.purchase) ||
    row.purchase === 'void_requested'
  )
    return 'watch'
  if (row.purchase !== 'partial' && may('quote')) return 'quote'
  if (may('print') && waitsInShop(row)) return 'print'
  if (may('quote')) return 'quote'
  return ''
}

export const actionLabel = (action) =>
  ({
    resolve: __('Settle it', null, 'Envios'),
    watch: __('See how it goes', null, 'Envios'),
    quote: __('Get the label', null, 'Envios'),
    print: __('Print label', null, 'Envios'),
    pickup: __('Ask for a pickup', null, 'Envios'),
    manifest: __('List for the driver', null, 'Envios'),
    cancel: __('Cancel shipment', null, 'Envios'),
    return: __('Send it back', null, 'Envios'),
    another_parcel: __('Send another parcel', null, 'Envios'),
    register: __('I already have the number', null, 'Envios'),
  })[action] || ''

export const viewsOf = (counts = {}) =>
  [
    ['to_ship', __('To send', null, 'Envios')],
    ['late', __('Late', null, 'Envios')],
    ['to_print', __('To print', null, 'Envios')],
    ['in_transit', __('On its way', null, 'Envios')],
    ['problems', __('With a problem', null, 'Envios')],
  ].map(([value, label]) => ({ value, label, count: counts[value] ?? 0 }))

/** «2 a 4 días», «Mañana», «» when the carrier does not say. */
export function daysText({ days_min: from, days_max: to } = {}) {
  const most = to ?? from
  if (most === null || most === undefined) return ''
  if (from !== null && from !== undefined && from !== most)
    return __('{0} to {1} days', [from, most], 'Envios')
  return most === 1
    ? __('1 day', null, 'Envios')
    : __('{0} days', [most], 'Envios')
}
