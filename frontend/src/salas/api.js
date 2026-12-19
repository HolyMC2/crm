// Salas (crm.api.salas): rooms on records. Thin calls; every rule is the server's.
import { call } from 'frappe-ui'

const API = 'crm.api.salas'

export function salasApi(method, args = {}) {
  return call(`${API}.${method}`, args)
}

/** Upload one file into a room (the server keeps it private to the room's members). */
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
    error.status = response.status
    throw error
  }
  return data.message
}

/** The room page's name while a record's room is being opened or started (`tipo` and `registro` in the query). */
export const NEW_ROOM = 'nueva'

// A record's room being opened: the door's call waits here, answered or not,
// until the room page it went to takes it.
const opening = new Map()

/** Open (or start) a record's room for this person → { room }. `take`: the room page takes the call its door made, else (a reload, «Reintentar») makes its own. */
export function openForRecord(doctype, name, { take = false } = {}) {
  const key = `${doctype}\n${name}`
  const asked = opening.get(key)
  opening.delete(key)
  if (take && asked) return asked
  const attempt = (retry) =>
    salasApi('open_for_record', { doctype, name }).catch((error) => {
      // Two people started the room in the same instant: once more finds it.
      if (retry && failedWith(error, 'RoomRace')) return attempt(false)
      throw error
    })
  const call = attempt(true)
  if (!take) opening.set(key, call)
  return call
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
