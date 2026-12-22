// A ledger row says what happened and which document did it: stock in or out of
// a place, a charge or credit to an account, money in or out of a bank or a
// drawer. Read from the record itself; nothing here asks the server.
import { formatMoney, kindLabel } from '@/utils/display'
import { tenantLocale } from '@/utils/tenantFormat'

const count = (value) =>
  Math.abs(Number(value) || 0).toLocaleString(tenantLocale(), {
    maximumFractionDigits: 2,
  })
const place = (name) => String(name || '').replace(/ - [^-]+$/, '')

/** The name the record's Datos give a linked field («Samsung A17» for its code). */
function named(record, fieldname) {
  const row = (record.fields || []).find((f) => f.fieldname === fieldname)
  return row?.title || record.doc?.[fieldname] || ''
}

function voucher(record) {
  const { voucher_type: doctype, voucher_no: name } = record.doc
  if (!doctype || !name) return null
  const who = named(record, 'voucher_no')
  return {
    icon: 'lucide-file-text',
    title: kindLabel(doctype) || doctype,
    detail: [who !== name && who, name].filter(Boolean).join(', '),
    link: { doctype, name },
  }
}

/** «Salió 1 de Centro», «Entraron 3 a Bodega». */
function moved(qty, store) {
  const one = Math.abs(qty) === 1
  const verb =
    qty < 0 ? (one ? 'Salió' : 'Salieron') : one ? 'Entró' : 'Entraron'
  return `${verb} ${count(qty)} ${qty < 0 ? 'de' : 'a'} ${store}`
}
function product(record) {
  const code = record.doc.item_code
  const title = record.doc.item_name || named(record, 'item_code')
  return {
    icon: 'lucide-package',
    title,
    detail: title === code ? '' : code,
    link: { doctype: 'Item', name: code },
  }
}
const door = (title, icon, to, module) => ({
  title,
  icon,
  to,
  module,
  detail: '',
})

const VIEWS = {
  'Serial and Batch Bundle'(record) {
    const doc = record.doc
    const qty = Math.abs(Number(doc.total_qty) || 0)
    const out = doc.type_of_transaction === 'Outward'
    return {
      headline: qty ? moved(out ? -qty : qty, place(doc.warehouse)) : '',
      note: '',
      rows: [product(record), voucher(record)],
    }
  },
  'Item Group': (record) => ({
    headline: '',
    note: '',
    rows: [
      door(
        'Ver sus productos',
        'lucide-package',
        `/productos?grupo=${encodeURIComponent(record.name)}`,
        'productos',
      ),
    ],
  }),
  Account: (record) => ({
    headline: '',
    note: '',
    rows: [
      door(
        'Ver su saldo y movimientos',
        'lucide-landmark',
        `/bancos/catalogo/${encodeURIComponent(record.name)}`,
        'bancos',
      ),
    ],
  }),
  'Stock Ledger Entry'(record) {
    const doc = record.doc
    const qty = Number(doc.actual_qty) || 0
    const store = place(doc.warehouse)
    return {
      headline: qty ? moved(qty, store) : `Cambió su valor en ${store}`,
      note: `${qty < 0 ? 'Quedaron' : 'Hay'} ${count(doc.qty_after_transaction)}`,
      rows: [product(record), voucher(record)],
    }
  },
  'GL Entry'(record, currency) {
    const doc = record.doc
    const debit = Number(doc.debit) || 0
    return {
      headline: debit
        ? `Cargo de ${formatMoney(debit, currency)} a ${place(doc.account)}`
        : `Abono de ${formatMoney(doc.credit, currency)} a ${place(doc.account)}`,
      note: doc.against ? `Contra ${place(doc.against)}` : '',
      rows: [
        doc.party && {
          icon: 'lucide-user',
          title: named(record, 'party'),
          detail: kindLabel(doc.party_type),
          link: { doctype: doc.party_type, name: doc.party },
        },
        voucher(record),
      ],
    }
  },
  'Bank Transaction'(record, currency) {
    const doc = record.doc
    const came = Number(doc.deposit) || 0
    const left = Number(doc.withdrawal) || 0
    const account = named(record, 'bank_account')
    const open = Number(doc.unallocated_amount) || 0
    return {
      headline: came
        ? `Entraron ${formatMoney(came, currency)}`
        : `Salieron ${formatMoney(left, currency)}`,
      note: doc.description || doc.bank_party_name || '',
      warning:
        open && doc.docstatus === 1
          ? `Falta explicar ${formatMoney(open, currency)}`
          : '',
      rows: [
        doc.bank_account && {
          icon: 'lucide-landmark',
          title: account,
          detail: 'Ver la cuenta',
          to: `/bancos/cuenta/${encodeURIComponent(doc.bank_account)}`,
          module: 'bancos',
        },
      ],
    }
  },
  'POS Cash Movement'(record, currency) {
    const doc = record.doc
    return {
      headline: `${named(record, 'movement_type')} de ${formatMoney(doc.amount, currency)}`,
      note: doc.remarks || '',
      rows: [
        doc.pos_opening_shift && {
          icon: 'lucide-clock',
          title: 'Turno de caja',
          detail: doc.pos_opening_shift,
          link: { doctype: 'POS Opening Shift', name: doc.pos_opening_shift },
        },
      ],
    }
  },
}

/** { headline, note, warning, rows } of a ledger row; null for any other type. */
export function movementView(record, currency) {
  const view = VIEWS[record?.doctype]
  if (!view || !record.doc) return null
  const said = view(record, currency)
  return { warning: '', ...said, rows: said.rows.filter(Boolean) }
}
