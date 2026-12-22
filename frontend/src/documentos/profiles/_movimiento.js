// A ledger row (stock, accounting, bank, drawer): the sentence of what it did
// and the documents behind it (MovimientoPanel); «Datos» keeps the rest.
import { statusLabel, statusTone } from '@/utils/display'
import { genericProfile } from './_generic'

const SAID = [
  'amount',
  'description',
  'remarks',
  'against',
  'account',
  'account_currency',
  'transaction_currency',
  'transaction_exchange_rate',
  'reporting_currency_exchange_rate',
  'debit',
  'credit',
  'debit_in_account_currency',
  'credit_in_account_currency',
  'debit_in_transaction_currency',
  'credit_in_transaction_currency',
  'deposit',
  'withdrawal',
  'unallocated_amount',
  'item_code',
  'actual_qty',
  'qty_after_transaction',
  'warehouse',
  'voucher_type',
  'voucher_subtype',
  'voucher_no',
  'voucher_detail_no',
  'pos_opening_shift',
  'movement_type',
  'client_request_id',
  'fiscal_year',
  'debit_in_reporting_currency',
  'credit_in_reporting_currency',
  'is_opening',
  'is_advance',
]

/** A ledger doctype's profile: `title(record)` names it, `statusKind` words its state. */
export function movementProfile({ title, statusKind = '' }) {
  return {
    ...(statusKind && { statusKind }),
    creatable: false,
    hideData: SAID,
    header(record) {
      const view = genericProfile.header(record)
      return {
        ...view,
        title: title?.(record) || view.title,
        ...(statusKind && {
          statusLabel: statusLabel(view.status, statusKind),
          tone: statusTone(view.status, statusKind),
        }),
      }
    },
    panels: [
      {
        key: 'movimiento',
        at: 'hero',
        load: () =>
          import('@/components/documentos/movimiento/MovimientoPanel.vue'),
      },
    ],
  }
}

/** The name «Datos» gives a linked field. */
export function fieldTitle(record, fieldname) {
  const row = (record.fields || []).find((f) => f.fieldname === fieldname)
  return row?.title || row?.value || ''
}
