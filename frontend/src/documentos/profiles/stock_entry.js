// Entradas y traspasos (Stock Entry, /inventario/entradas): each entry reads by what
// moved («Loyal Item y 2 más»; a traspaso by its stores, «Centro → Bodega»), then the
// kind, the store and the date; never by its ID. The server titles the palette and the
// record by purpose and stores (documentos.py `_stock_title`).
import { formatDate, formatMoney } from '@/utils/display'
import {
  confirmState,
  draftStep,
  genericProfile,
  itemsTitle,
  stagesAt,
  storeName,
  titleOf,
} from './_generic'
import { tenantCurrency } from '@/utils/tenantFormat'

// ERPNext's purpose → [the worker's word, which store it names, icon].
// `in` names where it arrived, `out` where it left, `move` both («A → B»).
// Icons as in the kardex (components/inventario/kardex.js).
const MOVES = {
  'Material Receipt': ['Entrada', 'in', 'lucide-arrow-down-to-line'],
  'Receive from Customer': ['Entrada', 'in', 'lucide-arrow-down-to-line'],
  'Material Issue': ['Salida', 'out', 'lucide-arrow-up-from-line'],
  'Return Raw Material to Customer': [
    'Salida',
    'out',
    'lucide-arrow-up-from-line',
  ],
  'Subcontracting Delivery': ['Salida', 'out', 'lucide-arrow-up-from-line'],
  'Material Consumption for Manufacture': [
    'Consumo',
    'out',
    'lucide-arrow-up-from-line',
  ],
  'Material Transfer': ['Traspaso', 'move', 'lucide-arrow-left-right'],
  'Material Transfer for Manufacture': [
    'Traspaso',
    'move',
    'lucide-arrow-left-right',
  ],
  'Send to Subcontractor': ['Traspaso', 'move', 'lucide-arrow-left-right'],
  Manufacture: ['Fabricación', 'move', 'lucide-factory'],
  Repack: ['Reempaque', 'move', 'lucide-factory'],
  Disassemble: ['Desarmado', 'move', 'lucide-factory'],
}

// «Registrar merma» on a product (doco product_merma) writes a salida of the
// type «Merma»: it reads by that word wherever a salida names its kind.
const MERMA = 'Merma'
const wordOf = (doc = {}) =>
  doc.stock_entry_type === MERMA && doc.purpose === 'Material Issue'
    ? MERMA
    : MOVES[doc.purpose]?.[0] || ''

const purposes = (kind) =>
  Object.keys(MOVES).filter((p) => MOVES[p][0] === kind)
const IN = purposes('Entrada')
const OUT = [...purposes('Salida'), ...purposes('Consumo')]
const TRANSFERS = purposes('Traspaso')

/** «Centro → Bodega», «Centro» or '' for an entry's header stores. */
export function movedWhere(doc = {}) {
  const move = MOVES[doc.purpose]
  const from = storeName(doc.from_warehouse)
  const to = storeName(doc.to_warehouse)
  if (move?.[1] === 'in') return to
  if (move?.[1] === 'out') return from
  if (from && to && from !== to) return `${from} → ${to}`
  return to || from
}

/** «Traspaso · Centro → Bodega», «Entrada · Centro», «Salida»; '' when the purpose is unknown. */
export function moveTitle(doc = {}) {
  const word = wordOf(doc)
  if (!word) return ''
  const where = movedWhere(doc)
  return where ? `${word} · ${where}` : word
}

/** The header stores, else the first item row's: lab and imported entries keep them on the rows. */
function withRowStores(doc, items) {
  if (doc.from_warehouse || doc.to_warehouse || !items) return doc
  return {
    ...doc,
    from_warehouse: items.source || '',
    to_warehouse: items.target || '',
  }
}

/** «Borrador» / «Cancelado» on the row's line; a confirmed one is the usual case and says nothing. */
const unusualState = (state) =>
  state.status === 'Submitted' ? '' : state.statusLabel

const amountOf = (value, currency) =>
  Number(value) > 0 ? formatMoney(value, currency || tenantCurrency()) : ''

export default {
  fields: [
    'stock_entry_type',
    'purpose',
    'from_warehouse',
    'to_warehouse',
    '_items',
  ],
  chips: [
    { value: '', label: 'Todas', filters: null },
    {
      value: 'borradores',
      label: 'Borradores',
      filters: [['docstatus', '=', 0]],
    },
    {
      value: 'entradas',
      label: 'Entradas',
      filters: [
        ['docstatus', '=', 1],
        ['purpose', 'in', IN],
      ],
    },
    {
      value: 'salidas',
      label: 'Salidas',
      filters: [
        ['docstatus', '=', 1],
        ['purpose', 'in', OUT],
      ],
    },
    {
      value: 'traspasos',
      label: 'Traspasos',
      filters: [
        ['docstatus', '=', 1],
        ['purpose', 'in', TRANSFERS],
      ],
    },
  ],
  defaultChip: '',
  sorts: [
    { value: '', label: 'Más recientes' },
    { value: 'total_amount desc', label: 'Valor mayor', cost: true },
  ],
  // The value is the hero amount; there is no totals block worth a section.
  sections: ['items', 'datos', 'conexiones', 'actividad', 'archivos'],

  row(row) {
    const fields = withRowStores(row.fields || {}, row.items)
    const state = confirmState(row)
    const move = MOVES[fields.purpose]
    const icon = move?.[2] || 'lucide-arrow-left-right'
    const meta = amountOf(row.amount, row.currency)
    const things = itemsTitle(row.items)
    const where = movedWhere(fields)
    // A traspaso reads by its two stores; anything else by what moved.
    const transfer = move?.[1] === 'move' && where.includes(' → ')
    const title = transfer ? where : things
    if (!title)
      return {
        title: moveTitle(fields) || titleOf(row, 'Stock Entry'),
        subtitle: [state.statusLabel, formatDate(row.date)]
          .filter(Boolean)
          .join(' · '),
        meta,
        ...state,
        icon,
      }
    return {
      title,
      // Kind, state and date before the store: a long store name truncates
      // the end of the line, never the date.
      subtitle: [
        wordOf(fields),
        unusualState(state),
        formatDate(row.date),
        transfer ? things : where,
      ]
        .filter(Boolean)
        .join(' · '),
      meta,
      ...state,
      icon,
    }
  },

  // «Acciones» (documentos/acciones.js): the three everyday moves, each a
  // new entry with its standard Stock Entry Type already picked.
  createOptions: () => [
    {
      key: 'entrada',
      label: 'Entrada',
      icon: 'lucide-arrow-down-to-line',
      query: { stock_entry_type: 'Material Receipt' },
    },
    {
      key: 'salida',
      label: 'Salida',
      icon: 'lucide-arrow-up-from-line',
      query: { stock_entry_type: 'Material Issue' },
    },
    {
      key: 'traspaso',
      label: 'Traspaso',
      icon: 'lucide-arrow-left-right',
      query: { stock_entry_type: 'Material Transfer' },
    },
  ],
  listActions: () => [
    {
      key: 'movimientos',
      label: 'Movimientos',
      icon: 'lucide-history',
      to: { path: '/inventario/movimientos' },
      app: 'inventario',
    },
  ],

  // The type picks the purpose; the default stores fill the rows on save.
  editFields: ['stock_entry_type', 'from_warehouse', 'to_warehouse', 'remarks'],

  /** The stores as the title, the purpose as the kind: «Traspaso · MAT-STE-…». */
  header(record) {
    const view = genericProfile.header(record)
    const h = record.header || {}
    const doc = record.doc || {}
    const move = MOVES[doc.purpose]
    const where = movedWhere(doc)
    return {
      ...view,
      ...confirmState(h),
      title: where || wordOf(doc) || view.title,
      kind: where && move ? wordOf(doc) : view.kind,
      amount: amountOf(h.amount, h.currency),
    }
  },

  /** A new entry while it saves: ERPNext fetches the purpose from the type, and a standard type is named after its purpose. */
  seed(doc) {
    return MOVES[doc.stock_entry_type]
      ? { ...doc, purpose: doc.stock_entry_type }
      : doc
  },

  /** Borrador · Confirmado (none once cancelled). */
  stages(record) {
    const h = record.header || {}
    const labels = ['Borrador', 'Confirmado']
    if (h.docstatus === 0) return stagesAt(labels, 0)
    if (h.docstatus === 1) return stagesAt(labels, 1, true)
    return null
  },

  nextStep: draftStep,
}
