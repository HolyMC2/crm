// Precios › Descuentos: what a pricing rule says, without a browser.
// The server is doco.workspaces.ventas_precios_ciclo.
import { formatDate, formatMoney } from '@/utils/display'
import { formatNumber } from '@/utils/tenantFormat'

const plain = (value) =>
  formatNumber(Number(value || 0), { maximumFractionDigits: 2 })
export const percent = (value) =>
  `${formatNumber(Number(value || 0), { maximumFractionDigits: 1 })} %`

/** What it changes: «−20 %», a fixed price, or an amount off. */
export function worth(rule, currency) {
  if (rule.gives_product) return __('Free product', null, 'Ventas recurrentes')
  if (rule.rate_or_discount === 'Rate') return formatMoney(rule.rate, currency)
  if (rule.rate_or_discount === 'Discount Amount')
    return `−${formatMoney(rule.discount_amount, currency)}`
  return Number(rule.discount_percentage)
    ? `−${percent(rule.discount_percentage)}`
    : ''
}

/** What it applies to, in words. */
export function target(rule) {
  // Names where the server knows them; a draft in hand has only what was picked.
  const names =
    rule.target_names || rule.targets || [rule.item_or_group].filter(Boolean)
  return rule.apply_on === 'Transaction'
    ? __('The whole sale', null, 'Ventas recurrentes')
    : names.length > 1
      ? __(
          '{0} and {1} more',
          [names[0], names.length - 1],
          'Ventas recurrentes',
        )
      : names[0] || __('Nothing chosen yet', null, 'Ventas recurrentes')
}

/** From how many, for whom and until when, the parts it has. */
export function terms(rule) {
  const min = Number(rule.min_qty || 0)
  const max = Number(rule.max_qty || 0)
  const parts = []
  if (max > 0)
    parts.push(
      __('{0} to {1} pieces', [plain(min), plain(max)], 'Ventas recurrentes'),
    )
  else if (min > 1)
    parts.push(__('from {0} pieces', [plain(min)], 'Ventas recurrentes'))
  if (rule.customer || rule.customer_group)
    parts.push(rule.customer || rule.customer_group)
  if (rule.valid_from && rule.valid_upto)
    parts.push(
      rule.valid_from === rule.valid_upto
        ? formatDate(rule.valid_from)
        : __(
            '{0} to {1}',
            [formatDate(rule.valid_from), formatDate(rule.valid_upto)],
            'Ventas recurrentes',
          ),
    )
  else if (rule.valid_upto)
    parts.push(
      __('until {0}', [formatDate(rule.valid_upto)], 'Ventas recurrentes'),
    )
  else if (rule.valid_from)
    parts.push(
      __('from {0}', [formatDate(rule.valid_from)], 'Ventas recurrentes'),
    )
  return parts.join(', ')
}

export function stateWord(key) {
  return (
    {
      active: __('It is on', null, 'Ventas recurrentes'),
      draft: __('It is off', null, 'Ventas recurrentes'),
      expired: __('It ended', null, 'Ventas recurrentes'),
    }[key] || ''
  )
}

function chipWord(key) {
  return (
    {
      active: __('In force', null, 'Ventas recurrentes'),
      draft: __('Off', null, 'Ventas recurrentes'),
      expired: __('Ended', null, 'Ventas recurrentes'),
    }[key] || ''
  )
}

export function chips(rules, on = '') {
  return ['', 'active', 'draft', 'expired']
    .map((value) => ({
      value,
      label: value
        ? chipWord(value)
        : __('All discounts', null, 'Ventas recurrentes'),
      count: rules.filter((rule) => !value || rule.status_key === value).length,
    }))
    .filter((chip) => !chip.value || chip.count || chip.value === on)
}
