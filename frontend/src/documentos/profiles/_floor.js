// The generic floor's profile (Shell SPEC §6 DD1): any readable doctype without a
// curated profile, read from its own meta (`crm.api.documentos.floor`). The row
// carries the fields Desk lists, the list is sliced by its status, choices and
// links («facets», counted on the summary pane and in «Filtros»), and a document
// that is never confirmed never reads «Borrador». Curated profiles never use it.
import {
  formatDate,
  formatDateTime,
  formatMoney,
  looksLikeId,
  statusEntry,
  statusLabel,
  statusTone,
} from '@/utils/display'
import { docStatus, titleOf } from './_generic'
import { tenantCurrency, tenantLocale } from '@/utils/tenantFormat'

// A row says at most this many cells after its state; the record says the rest.
const MAX_CELLS = 3
const MAX_STATUS_CHIPS = 6

const CONFIRM_CHIPS = Object.freeze([
  { value: '', label: 'Todos', filters: null },
  {
    value: 'borradores',
    label: 'Borradores',
    filters: [['docstatus', '=', 0]],
  },
  {
    value: 'confirmados',
    label: 'Confirmados',
    filters: [['docstatus', '=', 1]],
  },
  {
    value: 'cancelados',
    label: 'Cancelados',
    filters: [['docstatus', '=', 2]],
  },
])

function slug(value) {
  return String(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

/** A stored status in the worker's words: the shell's map first, then the server's translation. */
export function statusWord(value, label = '', kind = '') {
  return statusEntry(value, kind)
    ? statusLabel(value, kind)
    : label || String(value || '')
}

/** A number as the worker reads it («1,250», «12.5»). */
function numberText(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return ''
  return n.toLocaleString(tenantLocale(), { maximumFractionDigits: 2 })
}

/** «hoy 09:02» for a moment, «hoy» for a day. */
export function dateText(field, value, { now = new Date() } = {}) {
  if (!value) return ''
  return field?.fieldtype === 'Datetime'
    ? formatDateTime(value, { now })
    : formatDate(value, { now })
}

/** One cell of a floor row: the value as the worker reads it, or '' when it says nothing. */
export function cellText(col, row, { now = new Date() } = {}) {
  const value = row?.fields?.[col.fieldname]
  if (value === null || value === undefined || value === '') return ''
  switch (col.fieldtype) {
    case 'Link':
    case 'Dynamic Link': {
      const title = row.titles?.[col.fieldname]
      if (title) return title
      return looksLikeId(value) ? '' : String(value)
    }
    case 'Select':
      return statusWord(value, col.choices?.[value])
    case 'Check':
      return Number(value) ? col.label : ''
    case 'Date':
      return formatDate(value, { now })
    case 'Datetime':
      return formatDateTime(value, { now })
    case 'Time':
      return String(value).slice(0, 5)
    case 'Currency':
      return formatMoney(
        value,
        row.currency || row.fields?.currency || tenantCurrency(),
      )
    case 'Int':
    case 'Float':
      return numberText(value)
    case 'Percent':
      return `${numberText(value)} %`
    default: {
      const text = String(value).replace(/\s+/g, ' ').trim()
      if (!text || looksLikeId(text)) return ''
      return text.length > 60 ? `${text.slice(0, 59)}…` : text
    }
  }
}

/** The chips: by status when the doctype has one, by confirmation when it is confirmed, else none. */
export function floorChips(meta, kind = '') {
  if (meta?.status?.length) {
    return [
      { value: '', label: 'Todos', filters: null },
      ...meta.status.slice(0, MAX_STATUS_CHIPS).map((option) => ({
        value: slug(option.value),
        label: statusWord(option.value, option.label, kind),
        filters: [['status', '=', option.value]],
      })),
    ]
  }
  if (meta?.submittable) return [...CONFIRM_CHIPS]
  return []
}

/** The «Filtros» fields: one per facet (its options come from the counts) and the date as periods. */
export function floorFilterFields(meta, facets) {
  const out = facets.map((facet) => ({
    fieldname: facet.fieldname,
    label: facet.label,
    fieldtype: facet.fieldtype,
    facet: true,
    options: [],
  }))
  if (meta?.date?.fieldname)
    out.push({
      fieldname: meta.date.fieldname,
      label: meta.date.label || 'Fecha',
      kind: 'period',
      field: meta.date.fieldname,
    })
  return out
}

/** The profile keys a floor doctype gets from its meta; merged over the generic one. `statusKind`: whose words its status takes (display STATUS_IN); `people`: its records are persons, so a row leads with their initials. */
export function floorProfile(meta, { statusKind = '', people = false } = {}) {
  const submittable = !!meta?.submittable
  const columns = meta?.columns || []
  const chips = floorChips(meta, statusKind)
  // The status chips already count by status: no second slice of the same field.
  const facets = (meta?.facets || []).filter(
    (facet) => !(chips.length && facet.fieldname === 'status'),
  )
  const title = meta?.title?.[0] || ''
  return {
    submittable,
    columns,
    facets,
    chips,
    defaultChip: '',
    filterFields: floorFilterFields(meta, facets),
    sorts: [
      { value: '', label: 'Más recientes' },
      { value: 'modified desc', label: 'Modificados recientemente' },
      ...(title ? [{ value: `${title} asc`, label: 'Por nombre, A–Z' }] : []),
    ],

    /** The row: the name, its state and the cells Desk lists; the moment or amount at the end. */
    row(row, { doctype, now = new Date() } = {}) {
      const status = docStatus(row, { submittable })
      const name = titleOf(row, doctype)
      // A list field that says the title again (a serial's product) says nothing.
      const cells = [
        ...new Set(columns.map((col) => cellText(col, row, { now }))),
      ]
        .filter((cell) => cell && cell !== name)
        .slice(0, MAX_CELLS)
      const when = dateText(meta?.date, row.date, { now })
      const amount =
        row.amount != null
          ? formatMoney(row.amount, row.currency || tenantCurrency())
          : ''
      // The ID only when the row has nothing else to say under the name.
      const number =
        !people && !cells.length && looksLikeId(row.name) && name !== row.name
          ? row.name
          : ''
      const line = [
        status ? statusLabel(status, statusKind) : '',
        amount ? when : '',
        ...cells,
        number,
      ].filter(Boolean)
      return {
        title: name,
        subtitle: line.join(' · '),
        subtitleLines: cells.length > 1 ? 2 : 1,
        meta: amount || when,
        metaTone: '',
        status,
        ...(statusKind && { statusLabel: statusLabel(status, statusKind) }),
        tone: statusTone(status, statusKind),
        ...(people ? { avatar: name } : { icon: 'lucide-file-text' }),
      }
    },
  }
}

/** A facet value's word: a Select's stored value in the shell's words, else the server's label. */
function facetLabel(facet, v) {
  return facet.fieldtype === 'Select' ? statusWord(v.value, v.label) : v.label
}

/** The «Filtros» options of a facet from its counts; the picked value stays even when it fell out of the top. */
export function facetOptions(field, counts, picked = '') {
  const found = counts?.[field.fieldname]
  const options = (found?.values || []).map((v) => ({
    value: v.value,
    label: facetLabel(field, v),
    count: v.count,
  }))
  if (picked && !options.some((o) => o.value === picked))
    options.push({ value: picked, label: picked })
  return options
}

/** The summary pane's groups: each facet's top values with their share of the largest (the bar), the picked one marked. */
export function facetGroups(facets, counts, selected = {}) {
  return facets
    .map((facet) => {
      const found = counts?.[facet.fieldname]
      const values = found?.values || []
      const max = Math.max(1, ...values.map((v) => Number(v.count) || 0))
      return {
        fieldname: facet.fieldname,
        label: facet.label,
        selected: selected[facet.fieldname] || '',
        more: !!found?.more,
        values: values.map((v) => ({
          value: v.value,
          label: facetLabel(facet, v),
          count: Number(v.count) || 0,
          share: (Number(v.count) || 0) / max,
        })),
      }
    })
    .filter((group) => group.values.length)
}
