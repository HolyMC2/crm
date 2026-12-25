import { callError } from '@/utils/contactos'

function tr(message, replace, context = null) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

/** A stable id per user action: retries of the SAME action reuse it. */
export function requestId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID)
    return crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

/** POST to a Frappe method; a refusal keeps the server's message and type. */
export async function postMethod(method, args = {}, { keepalive } = {}) {
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Frappe-Site-Name': window.location.hostname,
  }
  if (window.csrf_token && window.csrf_token !== '{{ csrf_token }}')
    headers['X-Frappe-CSRF-Token'] = window.csrf_token
  let response
  try {
    response = await fetch(`/api/method/${method}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(args),
      // a write sent as the page goes away outlives it
      ...(keepalive && { keepalive: true }),
    })
  } catch {
    const error = new Error(method)
    error.offline = true
    error.messages = [
      tr(
        'No connection. Your changes stay on screen; reconnect and check the result.',
      ),
    ]
    throw error
  }
  let data
  try {
    data = await response.json()
  } catch {
    data = {}
  }
  if (response.ok) return data.message
  throw callError(method, response.status, data)
}
