// The shop's fixed assets in words: what they cost, what they are worth now,
// and which ones still work for it (doco.workspaces.activos_monedas).
import { formatNumber } from '@/utils/tenantFormat'
import { date, whole } from './lectura'

const num = (value) => Number(value) || 0
const GONE = new Set(['Sold', 'Scrapped', 'Cancelled'])

/** The states that change what someone does; an asset in use says nothing. */
export function assetState(status) {
  return (
    {
      Draft: { label: __('Draft', null, 'Planeación'), tone: 'warning' },
      Sold: { label: __('Sold', null, 'Planeación'), tone: 'neutral' },
      Scrapped: {
        label: __('Written off', null, 'Planeación'),
        tone: 'neutral',
      },
      'Fully Depreciated': {
        label: __('Fully depreciated', null, 'Planeación'),
        tone: 'neutral',
      },
    }[status] || null
  )
}

export function assetRows(assets) {
  return (assets || []).map((asset) => {
    const cost = num(asset.gross_purchase_amount)
    return {
      ...asset,
      cost,
      worth: num(asset.value_after_depreciation),
      worn: num(asset.accumulated_depreciation),
      due: num(asset.depreciation_due),
      used: cost ? (num(asset.accumulated_depreciation) / cost) * 100 : 0,
      gone: GONE.has(asset.status),
      state: assetState(asset.status),
    }
  })
}

/** What the assets on screen add up to; the ones sold or written off are not the shop's any more. */
export function assetTotals(rows) {
  const live = rows.filter((row) => !row.gone)
  const sum = (field) => live.reduce((all, row) => all + row[field], 0)
  const cost = sum('cost')
  const worn = sum('worn')
  return {
    count: live.length,
    cost,
    worn,
    worth: sum('worth'),
    due: sum('due'),
    used: cost ? (worn / cost) * 100 : 0,
  }
}

export function assetAnswer(totals, currency, seen = true) {
  if (!seen) {
    return totals.count === 1
      ? __('You have 1 asset', null, 'Planeación')
      : __('You have {0} assets', [formatNumber(totals.count)], 'Planeación')
  }
  const worth = whole(totals.worth, currency)
  return totals.count === 1
    ? __('Your asset is worth {0}', [worth], 'Planeación')
    : __(
        'Your {0} assets are worth {1}',
        [formatNumber(totals.count), worth],
        'Planeación',
      )
}

/** «Vehículos, Centro, desde 11 oct 2025»: only what tells one asset from another. */
export function assetLine(row, manyPlaces) {
  return [
    row.asset_category,
    manyPlaces ? row.location : '',
    row.purchase_date
      ? __('bought {0}', [date(row.purchase_date)], 'Planeación')
      : '',
  ]
    .filter(Boolean)
    .join(', ')
}

export const METHODS = () => [
  {
    value: 'Straight Line',
    label: __('The same each time', null, 'Planeación'),
  },
  {
    value: 'Written Down Value',
    label: __('Less each time', null, 'Planeación'),
  },
  {
    value: 'Double Declining Balance',
    label: __('Twice as fast at first', null, 'Planeación'),
  },
]

/** How long it lasts, in months; '' opens the fields. */
export const LIVES = () => [
  { value: 36, label: __('3 years', null, 'Planeación') },
  { value: 60, label: __('5 years', null, 'Planeación') },
  { value: 120, label: __('10 years', null, 'Planeación') },
  { value: 0, label: __('Other…', null, 'Planeación') },
]

/** Where an asset went, in a sentence. */
export function moveWords(row) {
  const parts = []
  if (row.source_location && row.target_location)
    parts.push(
      __(
        'From {0} to {1}',
        [row.source_location, row.target_location],
        'Planeación',
      ),
    )
  else if (row.target_location)
    parts.push(__('To {0}', [row.target_location], 'Planeación'))
  else if (row.source_location)
    parts.push(__('From {0}', [row.source_location], 'Planeación'))
  if (row.to_employee)
    parts.push(__('kept by {0}', [row.to_employee], 'Planeación'))
  else if (row.from_employee)
    parts.push(__('returned by {0}', [row.from_employee], 'Planeación'))
  return parts.join(', ')
}

/** «2,500.50» → 2500.5; 0 for nothing written. */
export function amountOf(text) {
  return Number(String(text ?? '').replace(/[^\d.]/g, '')) || 0
}
