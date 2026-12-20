import { callError } from '@/utils/contactos'

/** A Frappe method called as the page goes away (hidden or closed): the request outlives the page, and its answer reads like `call`'s (the message, or a thrown CallError). */
export async function postKeepalive(method, args) {
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json; charset=utf-8',
  }
  const token = globalThis.window?.csrf_token
  if (token && token !== '{{ csrf_token }}')
    headers['X-Frappe-CSRF-Token'] = token
  const response = await fetch(`/api/method/${method}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(args),
    keepalive: true,
    credentials: 'same-origin',
  })
  const data = await response.json().catch(() => ({}))
  if (response.ok) return data.message
  throw callError(method, response.status, data)
}
