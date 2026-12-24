import { formatPhone } from '@/composables/crmFormat'
import { lastMessageText } from '@/utils/inboxMessage'
import { orphanId } from '@/utils/whatsappPeer'

const tr = (text) =>
  typeof globalThis.__ === 'function' ? globalThis.__(text) : text

// Rows with no Lead/Deal status — «Sin asignar» orphans, «Archivados»,
// «Limpiados», Facebook comments — can't match a status, and an orphan is open
// by nature. So the default «Abiertos» view and «Todos los estados» keep them.
// Tere saw the badge count but an empty group because the default view counted
// as a filter and hid all of them. A hand-picked status, «Cerrados» on either
// side, an etiqueta or a date range asks for something these rows can't show,
// so it hides them.
export function filtersHideUnstatused(filters = {}) {
  const f = filters
  return !!(
    f.tag ||
    f.dealStatus?.length ||
    f.leadStatus?.length ||
    f.repairStatus?.length ||
    f.dealState === 'closed' ||
    f.leadState === 'closed' ||
    f.dateFrom ||
    f.dateTo
  )
}

// Orphans have a last-message time, so a date range keeps the ones last heard
// from inside it instead of hiding them all.
export function orphansForFilters(rows, filters = {}) {
  if (!rows?.length) return []
  const { dateFrom, dateTo, ...rest } = filters
  if (filtersHideUnstatused(rest)) return []
  if (!dateFrom && !dateTo) return rows
  return rows.filter((r) => {
    const day = String(r.last_message_ts || '').slice(0, 10)
    if (!day) return false
    if (dateFrom && day < dateFrom) return false
    return !(dateTo && day > dateTo)
  })
}

// A «Limpiados» row is a deal or lead, or a «Sin asignar» chat (`unassigned`: no
// Lead or Deal) whose wait the assistant cleared after a bare «ok». Each opens as
// itself: the record, or the chat by its number or Messenger ID.
export function clearedTarget(row) {
  if (!row?.unassigned)
    return { kind: 'record', name: row?.name, doctype: row?.ref_doctype }
  const messenger = row.last_channel === 'messenger'
  return {
    kind: 'orphan',
    id: orphanId(row),
    channel: messenger ? 'messenger' : 'whatsapp',
  }
}

export function clearedKey(row) {
  const t = clearedTarget(row)
  return t.kind === 'orphan' ? `${t.channel}:${t.id}` : `${t.doctype}:${t.name}`
}

/** An unknown number's row title: the contact's name, else the number (a Messenger ID's tail), once. */
export function orphanTitle(row) {
  if (row?.contact_name) return row.contact_name
  if (row?.last_channel === 'messenger')
    return `${tr('Messenger')} ${String(row.psid || '').slice(-6)}`
  return formatPhone(row?.phone || row?.user_id)
}

/** The line under it: the last message (ours marked ↪) and how many came in, only when there is a message. */
export function orphanSubtitle(row) {
  if (!row?.last_message) return ''
  const text =
    (row.last_direction === 'out' ? '↪ ' : '') +
    lastMessageText(row.last_message)
  return row.count > 1 ? `${text} (${row.count})` : text
}

/** Who cleared a «Limpiados» row as «Karla M.» from their user record (a lower-case second word is no surname: «Asistente»); '' while only the login is known. */
export function clearedByName(user, record) {
  const login = String(user || '')
  const full = String(record?.full_name || '').trim()
  if (!full || full === login || full === login.split('@')[0]) return ''
  const [first, second = ''] = full.split(/\s+/)
  const surname = second[0] && second[0] !== second[0].toLowerCase()
  return surname ? `${first} ${second[0]}.` : first
}
