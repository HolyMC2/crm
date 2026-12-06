// What the business told the assistant about a record (doco assistant/memoria_registro):
// the shapes the record page and Ajustes › Asistente › Memorias share. Pure.
import { formatDate, formatMoney } from '@/utils/display'

export const API = 'doco.docoutils.assistant.memorias_api'

// the records a memory may be about, in the order Ajustes filters them
export const RECORD_DOCTYPES = ['Supplier', 'Customer', 'Item', 'Contact']

// a Contacto page's own record names its kind by source; a linked one by its doctype
const SOURCE_DOCTYPES = {
  supplier: 'Supplier',
  customer: 'Customer',
  contact: 'Contact',
}

/** The record a Contacto page keeps memories for ({doctype, name}), or null. */
export function memoryRecord(parent) {
  const doctype = parent?.doctype || SOURCE_DOCTYPES[parent?.source] || ''
  return ['Supplier', 'Customer', 'Contact'].includes(doctype) && parent?.name
    ? { doctype, name: parent.name }
    : null
}

export function recordChips() {
  return [
    { value: 'Supplier', label: __('Suppliers') },
    { value: 'Customer', label: __('Customers') },
    { value: 'Item', label: __('Products') },
    { value: 'Contact', label: __('Contacts') },
    { value: 'none', label: __('No record') },
  ]
}

const KIND = {
  Supplier: () => __('Supplier'),
  Customer: () => __('Customer'),
  Item: () => __('Product'),
  Contact: () => __('Contact'),
}

/** «Proveedor Distribuidora Norte», or '' for a memory about no record. */
export function recordLabel(row) {
  if (!row?.reference_name) return ''
  const kind = KIND[row.reference_doctype]?.() || ''
  return `${kind} ${row.reference_title || row.reference_name}`.trim()
}

/** Who said it and when, and the date it was last confirmed. */
export function metaLine(row, { now } = {}) {
  const who =
    row?.source === 'Aprendida'
      ? __('Learned from a correction')
      : row?.dictated_by_name || ''
  const when = row?.created ? formatDate(row.created, { now }) : ''
  const said = [who, when].filter(Boolean).join(', ')
  const confirmed = row?.confirmed_on
    ? __('confirmed {0}', [formatDate(row.confirmed_on, { now })])
    : ''
  return [said, confirmed].filter(Boolean).join('; ')
}

/** The memory's figure in the shop's currency, or ''. */
export function amountText(row, currency) {
  return row?.amount ? formatMoney(row.amount, currency) : ''
}

/** The sheet's draft from a row (null: a new memory). */
export function draftFrom(row) {
  return {
    texto: row?.content || '',
    cifra: row?.amount ?? '',
    confirmada: row?.confirmed_on || '',
    activa: row ? Boolean(row.active) : true,
    alcance: row?.scope || 'tienda',
  }
}

export function canSave(draft) {
  return String(draft?.texto || '').trim().length >= 3
}

/** What a save of the sheet sends: only what changed on an edit. */
export function editPayload(row, draft) {
  const out = { memoria: row.name }
  const text = String(draft.texto || '').trim()
  if (text !== (row.content || '')) out.texto = text
  const before = row.amount ?? ''
  if (String(draft.cifra ?? '') !== String(before))
    out.cifra = draft.cifra === '' ? 0 : draft.cifra
  if ((draft.confirmada || '') !== (row.confirmed_on || ''))
    out.confirmada = draft.confirmada
  if (Boolean(draft.activa) !== Boolean(row.active))
    out.activa = draft.activa ? 1 : 0
  return out
}

export function addPayload(record, draft) {
  return {
    doctype: record?.doctype || null,
    name: record?.name || null,
    texto: String(draft.texto || '').trim(),
    cifra: draft.cifra === '' ? null : draft.cifra,
    alcance: draft.alcance,
  }
}

/** listar's arguments for a chip of Ajustes: '' all, «none» the memories about no record. */
export function filterArgs(chip, texto) {
  const out = { todas: 1 }
  if (chip === 'none') out.doctype = ''
  else if (chip) out.doctype = chip
  if (String(texto || '').trim()) out.texto = String(texto).trim()
  return out
}
