// What each answer of a purchase says and offers. The server names the way out
// (`next`); here it takes its words. While nobody knows whether the label was
// paid, nothing offers a purchase.
import { formatMoney } from '@/utils/display'

const way = (key, label) => ({ key, label })

/** The way out the server names, or null when there is nothing this person can press. */
export function wayOut(next, { row = null, canManage = false } = {}) {
  const may = (action) => row?.actions?.includes(action)
  switch (next) {
    case 'quote_again':
      return way('quotes', __('See prices again', null, 'Envios'))
    case 'try_again':
      return way('retry', __('Try again', null, 'Envios'))
    case 'wait':
      return way('look', __('Check now', null, 'Envios'))
    case 'resolve':
      return way('doubt', __('See what happened', null, 'Envios'))
    case 'another_parcel':
      if (may('another_parcel'))
        return way('another', __('Send another parcel', null, 'Envios'))
      return row ? way('parcel', __('See that parcel', null, 'Envios')) : null
    case 'complete_data':
      return way('data', __('Complete the data', null, 'Envios'))
    case 'choose_branch':
      return way('quotes', __('Choose the branch', null, 'Envios'))
    case 'accounts':
    case 'top_up':
      return canManage
        ? way('settings', __('Open the shipping settings', null, 'Envios'))
        : null
    case 'make_return':
      return may('return')
        ? way('return', __('Send it back', null, 'Envios'))
        : null
    case 'print':
      return way('print', __('Print label', null, 'Envios'))
    default:
      return null
  }
}

/** Whom to ask where the way out is somebody else's. */
export function whomToAsk(next, { canManage = false } = {}) {
  if (['accounts', 'top_up'].includes(next) && !canManage)
    return __('Ask whoever manages the shop to do it.', null, 'Envios')
  if (next === 'ask_manager')
    return __('Ask a manager to buy it.', null, 'Envios')
  return ''
}

const priceOf = ({ amount, currency } = {}) =>
  amount && currency ? formatMoney(amount, currency) : ''

/**
 * `{ icon, tone, spin, title, text, ask, action, others }` of a purchase.
 * `kind` is the server's `result`, or what happened to the call itself:
 * buying, reading (the answer was lost), unsent, offline, error.
 */
export function resultView(
  kind,
  { answer = null, seen = null, said = '', canManage = false } = {},
) {
  const row = answer?.row || null
  const text = answer?.message || ''
  const out = wayOut(answer?.next, { row, canManage })
  const ask = whomToAsk(answer?.next, { canManage })
  const see = way('quotes', __('See prices again', null, 'Envios'))
  const again = way('retry', __('Try again', null, 'Envios'))
  switch (answer?.reason === 'busy' ? 'busy' : kind) {
    case 'buying':
      return {
        spin: true,
        tone: 'info',
        title: __('Buying the label…', null, 'Envios'),
        others: [],
      }
    case 'reading':
      return {
        spin: true,
        tone: 'warning',
        title: __(
          'The answer got lost. Checking whether it was bought…',
          null,
          'Envios',
        ),
        others: [],
      }
    case 'offline':
      return {
        icon: 'lucide-triangle-alert',
        tone: 'warning',
        title: __(
          'No connection: we do not know yet whether it was bought',
          null,
          'Envios',
        ),
        action: way('reread', __('Check now', null, 'Envios')),
        others: [],
      }
    case 'unsent':
      return {
        icon: 'lucide-info',
        tone: 'neutral',
        title: __('This parcel has no purchase', null, 'Envios'),
        text: __('The request did not reach the shop.', null, 'Envios'),
        // The same press: if it did arrive late, the server answers what it did.
        action: again,
        others: [see],
      }
    case 'error':
      return {
        icon: 'lucide-circle-x',
        tone: 'danger',
        title: __('The label was not bought', null, 'Envios'),
        text: said,
        action: again,
        others: [see],
      }
    case 'bought':
      return {
        icon: 'lucide-circle-check',
        tone: 'success',
        title: __('The label is ready', null, 'Envios'),
        text: differs(answer, seen),
        action: null,
        others: [],
      }
    case 'partial':
      return {
        icon: 'lucide-triangle-alert',
        tone: 'warning',
        title: __('A parcel was left without its label', null, 'Envios'),
        text,
        action: way('quotes', __('Prices for the one missing', null, 'Envios')),
        others: [],
      }
    case 'pending':
      return {
        spin: true,
        tone: 'info',
        title: text || __('The carrier is making the label', null, 'Envios'),
        others: [],
      }
    case 'void_requested':
      return {
        spin: true,
        tone: 'warning',
        title: text || __('The label is being cancelled', null, 'Envios'),
        others: [],
      }
    case 'unknown':
      return {
        icon: 'lucide-triangle-alert',
        tone: 'warning',
        title: __('We do not know if it was bought', null, 'Envios'),
        text: __(
          'Do not send it another way until this is settled.',
          null,
          'Envios',
        ),
        others: [],
      }
    case 'price_changed':
      return {
        icon: 'lucide-info',
        tone: 'warning',
        title: __('The price changed', null, 'Envios'),
        text: '',
        prices: { before: priceOf(seen || {}), now: priceOf(answer) },
        action: way('accept', __('Buy for {0}', [priceOf(answer)], 'Envios')),
        others: [see],
      }
    case 'busy':
      return {
        icon: 'lucide-hourglass',
        tone: 'warning',
        title:
          text || __('Someone is working on this same sale', null, 'Envios'),
        action: again,
        others: [],
      }
    case 'voided':
    case 'none':
      return {
        icon: 'lucide-info',
        tone: 'neutral',
        title: __('This parcel has no label', null, 'Envios'),
        action: see,
        others: [],
      }
    case 'failed':
    case 'refused':
    default:
      return {
        icon: 'lucide-circle-x',
        tone: 'danger',
        title: __('The label was not bought', null, 'Envios'),
        text,
        ask,
        action: out,
        others: out?.key === 'quotes' || !row ? [] : [see],
      }
  }
}

/** «Costó $140.00, no $132.50» when the carrier charged another price. */
function differs(answer, seen) {
  if (!answer?.price_differs) return ''
  const [paid, accepted] = [priceOf(answer), priceOf(seen || {})]
  return paid && accepted && paid !== accepted
    ? __('It cost {0}, not {1}', [paid, accepted], 'Envios')
    : __('The carrier charged a different price', null, 'Envios')
}
