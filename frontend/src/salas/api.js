// Salas (crm.api.salas): rooms on records. Thin calls; every rule is the server's.
import { call } from 'frappe-ui'

const API = 'crm.api.salas'

export function salasApi(method, args = {}) {
  return call(`${API}.${method}`, args)
}

/**
 * Upload one file into a room (the server keeps it private to the room's
 * members). Resolves to { name, file_name, url, kind }.
 */
export async function uploadToRoom(room, file) {
  const form = new FormData()
  form.append('room', room)
  form.append('file', file, file.name || 'archivo')
  const response = await fetch(`/api/method/${API}.upload`, {
    method: 'POST',
    body: form,
    credentials: 'same-origin',
    headers: { 'X-Frappe-CSRF-Token': window.csrf_token || '' },
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || !data?.message?.name) {
    const error = new Error('upload failed')
    error.messages = serverMessages(data)
    throw error
  }
  return data.message
}

function serverMessages(data) {
  try {
    return JSON.parse(data?._server_messages || '[]').map(
      (raw) => JSON.parse(raw)?.message || '',
    )
  } catch {
    return []
  }
}

/** Whether a failed call was this kind of server exception (PermissionError…). */
export function failedWith(error, kind) {
  return new RegExp(kind).test(String(error?.exc_type || error?.message || ''))
}
