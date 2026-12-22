// The generic profile: how any document reads when no curated profile says more
// (Shell SPEC §6 DD1). Curated profiles spread it and override what they know.
import {
  formatDate,
  formatDue,
  formatMoney,
  kindLabel,
  looksLikeId,
  statusLabel,
  statusTone,
} from '@/utils/display'
import { tenantCurrency } from '@/utils/tenantFormat'

/** The status a worker reads: a draft and a cancelled document say so even without a `status` field. */
export function docStatus(row, { submittable = true } = {}) {
  if (row?.docstatus === 2) return 'Cancelled'
  if (row?.status) return row.status
  if (row?.docstatus === 0 && submittable) return 'Draft'
  return ''
}

/** A title that is never an ID: the party or name, else the record's own name when it reads as words. */
export function titleOf(row, doctype) {
  const title = String(row?.title || '').trim()
  if (title && !looksLikeId(title)) return title
  const name = String(row?.name || '').trim()
  if (name && !looksLikeId(name)) return name
  return kindLabel(doctype) || 'Documento'
}

// A document with no status field of its own, in the masculine (un movimiento, un ajuste).
const CONFIRM_WORDS = {
  Draft: 'Borrador',
  Submitted: 'Confirmado',
  Cancelled: 'Cancelado',
}

/** Borrador · Confirmado · Cancelado by docstatus: `{ status, statusLabel, tone }`. */
export function confirmState(doc) {
  const d = Number(doc?.docstatus) || 0
  const status = d === 2 ? 'Cancelled' : d === 1 ? 'Submitted' : 'Draft'
  return {
    status,
    statusLabel: CONFIRM_WORDS[status],
    tone: statusTone(status),
  }
}

/** «Centro - D» → «Centro»: a warehouse without ERPNext's « - <company abbr>» suffix. */
export function storeName(warehouse) {
  const text = String(warehouse || '').trim()
  return text.replace(/\s+-\s+[^\s-]{1,12}$/u, '') || text
}

/** «Loyal Item» / «Loyal Item y 2 más» from a row's items summary (`fields: ['_items']`); '' without one. */
export function itemsTitle(items) {
  const first = String(items?.first?.[0]?.name || '').trim()
  if (!first) return ''
  const more = (Number(items.count) || 0) - 1
  return more > 0 ? `${first} y ${more} más` : first
}

/** «Vence mañana» / «Venció hace 3 días» for a due date (formatDue's words). */
export function dueLine(due) {
  return due ? formatDue(due).label : ''
}

/** A draft's step: «Confirmar» when the doctype is submittable. */
/** The stepper under the amount: `labels` in order, `at` the current one; `finished` marks the last one done too. */
export function stagesAt(labels, at, finished = false) {
  return labels.map((label, i) => ({
    label,
    done: i < at || (finished && i === at),
    current: i === at && !finished,
  }))
}

export function draftStep(record) {
  if (record?.header?.docstatus === 0 && record.submittable)
    return { label: 'Confirmar', icon: 'lucide-check', submit: true }
  return null
}

/** Whether the title is the record's own name, the company's abbreviation aside. */
export function saysName(title, name) {
  return (
    !!title &&
    String(name || '').replace(/ - [^-]+$/, '') ===
      title.replace(/ - [^-]+$/, '')
  )
}

export const genericProfile = {
  // Extra list columns this profile reads (`row.fields`).
  fields: [],
  // Filter chips: `{ value, label, filters }`; '' is «Todos».
  chips: [
    { value: '', label: 'Todos', filters: null },
    {
      value: 'borradores',
      label: 'Borradores',
      filters: [['docstatus', '=', 0]],
    },
  ],
  defaultChip: '',
  // «Filtros» sheet fields: `{ fieldname, label, options: [{ value, label }] }`.
  filterFields: [],
  sorts: [
    { value: '', label: 'Más recientes' },
    { value: 'modified desc', label: 'Modificados recientemente' },
  ],
  // Record sections in order; profiles may drop or reorder them.
  sections: [
    'items',
    'totals',
    'tablas',
    'datos',
    'conexiones',
    'actividad',
    'archivos',
  ],

  /** One list row: title (never the ID), one useful line, trailing amount or date, status. */
  row(row, { doctype, submittable = true } = {}) {
    const status = docStatus(row, { submittable })
    const date = row.date ? formatDate(row.date) : ''
    const number =
      looksLikeId(row.name) && titleOf(row, doctype) !== row.name
        ? row.name
        : ''
    return {
      title: titleOf(row, doctype),
      subtitle: [status ? statusLabel(status) : '', date, number]
        .filter(Boolean)
        .join(' · '),
      meta:
        row.amount != null
          ? formatMoney(row.amount, row.currency || tenantCurrency())
          : '',
      metaTone: '',
      status,
      tone: statusTone(status),
      icon: 'lucide-file-text',
    }
  },

  /** The record header: title, the kind and number as small meta, the hero amount. */
  header(record) {
    const h = record.header || {}
    const status = docStatus(
      { ...h, docstatus: h.docstatus },
      { submittable: record.submittable !== false },
    )
    const title = titleOf({ title: h.title, name: record.name }, record.doctype)
    return {
      title,
      kind: kindLabel(record.doctype) || record.label,
      // A random name («t68pjubv9e») is no number a person reads or says.
      // Nor is a name the title already says («Tablets», «Centro - GD»).
      number: h.random_name || saysName(title, record.name) ? '' : record.name,
      status,
      tone: statusTone(status),
      amount:
        h.amount != null
          ? formatMoney(h.amount, h.currency || tenantCurrency())
          : '',
      date: h.date ? formatDate(h.date, { relative: false }) : '',
      due: h.due && h.outstanding ? dueLine(h.due) : '',
    }
  },

  /** The one filled «siguiente paso» for this state (DD4); null when none. */
  nextStep(record) {
    return draftStep(record)
  },

  // Fields the edit sheet and /nuevo ask for, in order (null: the server picks
  // the required and list fields this worker may write).
  editFields: null,
}
