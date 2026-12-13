// «Importar de Intercom o Freshdesk»: the calls and the words of the page and
// of a contact's «Historial importado». The server (doco_marketing) decides
// who may import and what a file is; this turns its answers into lines.
import { call } from 'frappe-ui'

export const CTX = 'Historial'
const API = 'doco_marketing.api.history_import.'
const CONTACT = 'doco_marketing.api.contact360.'
export const ACCEPT = '.csv,.json,.jsonl,.txt,text/csv,application/json'
export const POLL_MS = 2000

const t = (text, replace) =>
  typeof globalThis.window?.__ === 'function'
    ? globalThis.window.__(text, replace, CTX)
    : String(text).replace(/\{(\d+)\}/g, (_, i) => replace?.[i] ?? '')

const n = (value) => Number(value || 0).toLocaleString()

export const historialApi = {
  options: () => call(API + 'options'),
  review: (source, file) => call(API + 'review', { source, file }),
  start: (source, file) => call(API + 'start', { source, file }),
  status: (name) => call(API + 'status', { name }),
  contactHistory: (contact) =>
    call(CONTACT + 'get_contact_history', { contact }),
  thread: (contact, conversation) =>
    call(CONTACT + 'get_contact_history_thread', { contact, conversation }),
}

/** One count as words, singular when it is one. */
function counted(count, one, many) {
  return Number(count) === 1 ? t(one) : t(many, [n(count)])
}

/** What a reviewed file holds, before it is imported. */
export function reviewLines(review) {
  if (!review) return []
  return [
    review.contacts && counted(review.contacts, '1 contact', '{0} contacts'),
    review.conversations &&
      counted(review.conversations, '1 conversation', '{0} conversations'),
    review.messages && counted(review.messages, '1 message', '{0} messages'),
  ].filter(Boolean)
}

/** What an import did, a line per thing it brought or found. */
export function summaryLines(row) {
  if (!row) return []
  const lines = [
    row.contacts_new &&
      counted(row.contacts_new, '1 new contact', '{0} new contacts'),
    row.contacts_matched &&
      counted(
        row.contacts_matched,
        '1 contact was already in Muelle',
        '{0} contacts were already in Muelle',
      ),
    row.conversations_new &&
      counted(
        row.conversations_new,
        '1 new conversation',
        '{0} new conversations',
      ),
    row.conversations_known &&
      counted(
        row.conversations_known,
        '1 conversation was already imported',
        '{0} conversations were already imported',
      ),
    row.messages_new &&
      counted(row.messages_new, '1 new message', '{0} new messages'),
  ].filter(Boolean)
  return lines
}

/** True when a finished import found nothing it did not already have. */
export function nothingNew(row) {
  return (
    row?.status === 'Done' &&
    !row.contacts_new &&
    !row.conversations_new &&
    !row.messages_new
  )
}

const STATUS = {
  Queued: ['Waiting', 'neutral'],
  Running: ['Importing', 'info'],
  Done: ['Finished', 'success'],
  Failed: ['Stopped', 'danger'],
}

export function importStatus(row) {
  const [label, tone] = STATUS[row?.status] || STATUS.Queued
  return { label: t(label), tone }
}

const CONVERSATION = {
  open: ['Open', 'info'],
  pending: ['Pending', 'warning'],
  closed: ['Closed', 'neutral'],
}

/** A conversation's state in the other service, or null when the export did not say. */
export function conversationStatus(status) {
  const hit = CONVERSATION[status]
  return hit ? { label: t(hit[0]), tone: hit[1] } : null
}

export function messagesLabel(count) {
  return counted(count, '1 message', '{0} messages')
}

/** Why a picked file is not sent at all, or ''. */
export function fileProblem(file, limitMb) {
  if (!file) return ''
  if (!/\.(csv|json|jsonl|txt)$/i.test(file.name || ''))
    return t('Choose the file you exported from Intercom or Freshdesk.')
  if (limitMb && file.size > limitMb * 1024 * 1024)
    return t('The file is larger than {0} MB.', [limitMb])
  return ''
}
