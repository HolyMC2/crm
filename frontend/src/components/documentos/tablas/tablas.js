// A record's child tables as rows a person reads (crm.api.documentos_tablas):
// the first name leads and opens its record, the money or the day closes the
// row, the rest goes under it with its label only where the value needs one.
import { statusWord } from '@/documentos/profiles/_floor'
import {
  formatDate,
  formatDateTime,
  formatMoney,
  looksLikeId,
} from '@/utils/display'
import { tenantLocale } from '@/utils/tenantFormat'

const NAMES = [
  'Link',
  'Dynamic Link',
  'Data',
  'Small Text',
  'Text',
  'Text Editor',
  'Select',
]
const NUMBERS = ['Int', 'Float', 'Percent']

function number(value) {
  return Number(value).toLocaleString(tenantLocale(), {
    maximumFractionDigits: 2,
  })
}

/** One cell in the worker's words, '' when it says nothing. */
export function cellWords(col, cell, currency) {
  const value = cell?.value
  if (value === null || value === undefined || value === '') return ''
  switch (col.fieldtype) {
    case 'Link':
    case 'Dynamic Link':
      return cell.title || String(value)
    case 'Select':
      return statusWord(value, col.choices?.[value])
    case 'Check':
      return Number(value) ? col.label : ''
    case 'Date':
      return formatDate(value)
    case 'Datetime':
      return formatDateTime(value)
    case 'Currency':
      return formatMoney(value, currency)
    case 'Percent':
      return `${number(value)} %`
    case 'Int':
    case 'Float':
      return number(value)
    default:
      return String(value)
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
  }
}

/** A table with one column of names is a set of words: chips, not rows. */
export function isWordList(table) {
  return (
    table.columns.length === 1 && NAMES.includes(table.columns[0].fieldtype)
  )
}

/** { key, title, link, detail, meta } per row; `link` is { doctype, name } of the record the title names. */
export function tableRows(table, { currency = '' } = {}) {
  const lead =
    table.columns.find((c) => NAMES.includes(c.fieldtype)) || table.columns[0]
  const closing = ['Currency', 'Date', 'Datetime']
    .map((type) =>
      table.columns.findLast((c) => c !== lead && c.fieldtype === type),
    )
    .find(Boolean)
  return table.rows.map((row, i) => {
    const cell = row.cells[lead.fieldname]
    const title = cellWords(lead, cell, currency)
    const detail = table.columns
      .filter((c) => c !== lead && c !== closing)
      .map((c) => {
        const words = cellWords(c, row.cells[c.fieldname], currency)
        if (!words || words === title) return ''
        return NUMBERS.includes(c.fieldtype) ? `${c.label} ${words}` : words
      })
    return {
      key: row.name || i,
      // An internal ID the server could not name stays out of the title.
      title:
        title && !(looksLikeId(title) && !cell?.doctype) ? title : lead.label,
      link: cell?.doctype ? { doctype: cell.doctype, name: cell.value } : null,
      detail: detail.filter(Boolean).join(', '),
      meta: closing
        ? cellWords(closing, row.cells[closing.fieldname], currency)
        : '',
    }
  })
}
