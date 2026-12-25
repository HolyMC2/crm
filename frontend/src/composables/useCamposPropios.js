import { call } from 'frappe-ui'
import { prepareImage } from '@/components/ui/imageFiles'
import { uploadAttachment } from '@/documentos/tools'

const API = 'doco.erp_experience.campos_propios.'

export const RECORD_TYPE_ORDER = [
  'Customer',
  'Item',
  'Repair Order',
  'Sales Invoice',
  'Sales Order',
  'ToDo',
  'Patient Appointment',
]

export const FIELDTYPE_ICONS = {
  Data: 'lucide-type',
  Int: 'lucide-hash',
  Float: 'lucide-hash',
  Date: 'lucide-calendar',
  Select: 'lucide-list',
  Check: 'lucide-toggle-right',
  'Attach Image': 'lucide-camera',
}

const recordCache = new Map()

export function cacheKey(doctype, name) {
  return `${doctype}::${name}`
}

export function clearCustomFieldsCache(doctype = null) {
  if (!doctype) {
    recordCache.clear()
    return
  }
  const prefix = `${doctype}::`
  for (const key of recordCache.keys()) {
    if (key.startsWith(prefix)) recordCache.delete(key)
  }
}

export async function listCustomFields(
  doctype = null,
  { includeArchived = true } = {},
) {
  const args = { include_archived: includeArchived ? 1 : 0 }
  if (doctype) args.doctype = doctype
  return call(`${API}list_custom_fields`, args)
}

export async function saveCustomField(spec) {
  const result = await call(`${API}save_custom_field`, {
    spec: JSON.stringify(spec),
  })
  clearCustomFieldsCache(spec?.doctype || spec?.dt || null)
  return result
}

export async function reorderCustomFields(doctype, fieldnames) {
  const result = await call(`${API}reorder_custom_fields`, {
    doctype,
    fieldnames: JSON.stringify(fieldnames),
  })
  clearCustomFieldsCache(doctype)
  return result
}

export async function archiveCustomField(
  name,
  archived = true,
  doctype = null,
) {
  const result = await call(`${API}archive_custom_field`, {
    name,
    archived: archived ? 1 : 0,
  })
  clearCustomFieldsCache(doctype)
  return result
}

export async function fetchRecordCustomFields(
  doctype,
  name,
  { force = false } = {},
) {
  const key = cacheKey(doctype, name)
  if (!force && recordCache.has(key)) return recordCache.get(key)
  const data = await call(`${API}record_custom_fields`, { doctype, name })
  if (data && Array.isArray(data.fields)) recordCache.set(key, data)
  return data
}

export async function saveRecordCustomFields(doctype, name, values) {
  const result = await call(`${API}save_record_custom_fields`, {
    doctype,
    name,
    values: JSON.stringify(values),
  })
  const key = cacheKey(doctype, name)
  if (recordCache.has(key) && result?.values) {
    const prev = recordCache.get(key)
    recordCache.set(key, {
      ...prev,
      values: { ...prev.values, ...result.values },
    })
  }
  return result
}

export async function prepareAndUploadCustomPhoto({
  doctype,
  name,
  file,
  prepare = prepareImage,
  upload = uploadAttachment,
}) {
  const prepared = await prepare(file, { maxSide: 2000, keepPng: false })
  const uploaded = await upload({
    doctype,
    name,
    file: prepared || file,
    isPrivate: true,
  })
  const url = uploaded?.file_url || uploaded?.url || ''
  if (!url) throw new Error('upload_missing_url')
  return { url, file: prepared || file, uploaded }
}
