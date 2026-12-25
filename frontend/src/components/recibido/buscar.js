// The records a share can be put on, the last ones first, each as
// {name, doctype, title, detail}. Every list is the one the record's own app
// reads, so nobody sees here what they could not see there.
import { call } from 'frappe-ui'
import { searchRecords } from '@/components/captura/scanApi'
import { findDrafts } from './publicacion'

const LIMIT = 12
const line = (...parts) => parts.filter(Boolean).join(', ')

export async function findOrders(text = '') {
  const answer = await call('taller.api.orders.search_orders', {
    query: text,
    sort_key: 'edad',
    sort_dir: 'desc',
    limit: LIMIT,
  })
  return (answer?.rows || []).map((row) => ({
    doctype: 'Repair Order',
    name: row.name,
    title: row.client_label || row.name,
    detail: line(row.device_model, row.status),
  }))
}

export async function findChats(text = '') {
  const rows = await call('doco_marketing.api.inbox.get_conversation_queue', {
    channel: 'whatsapp',
    search: text || undefined,
    limit: LIMIT,
  })
  return (rows || []).map((row) => ({
    doctype: row.ref_doctype || 'CRM Deal',
    name: row.deal || row.name,
    title: row.contact_name || row.mobile_no,
    detail: row.last_message || row.mobile_no || '',
  }))
}

export async function findContacts(text = '') {
  const [people, customers] = await Promise.all([
    searchRecords('Contact', text),
    searchRecords('Customer', text),
  ])
  const as = (doctype) => (row) => ({
    doctype,
    name: row.value,
    title: row.label,
    detail: row.description,
  })
  return [...people.map(as('Contact')), ...customers.map(as('Customer'))].slice(
    0,
    LIMIT * 2,
  )
}

export const FINDERS = {
  orden: findOrders,
  chat: findChats,
  contacto: findContacts,
  publicacion: findDrafts,
}
