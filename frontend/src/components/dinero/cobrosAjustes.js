import { call } from 'frappe-ui'

const SERVICE = 'doco.docoutils.cobro.api'

/** Call a cobros settings endpoint on doco. */
export function cobrosApi(method, args = {}) {
  const params = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null || value === '') continue
    params[key] = value
  }
  return call(`${SERVICE}.${method}`, params)
}

/** Status chip presentation for a payment rail. */
export function railStatus(rail) {
  if (!rail?.instalado) {
    return { key: 'not_installed', tone: 'neutral' }
  }
  if (!rail?.conectado) {
    return { key: 'disconnected', tone: 'warning' }
  }
  const active = (rail.metodos || []).some((m) => m.activo)
  return active
    ? { key: 'active', tone: 'success' }
    : { key: 'off', tone: 'neutral' }
}

/** Whether a method switch cannot be toggled right now (turning an active switch off stays allowed). */
export function methodDisabled(rail, method, busyKey = '') {
  if (!rail || !method) return true
  if (busyKey && busyKey === `${rail.clave}:${method.clave}`) return true
  if (method.activo) return false
  return !rail.conectado || !method.soportado
}

/** Count of remote methods currently switched on across all rails. */
export function activeMethodsCount(rails = []) {
  let total = 0
  for (const rail of rails || []) {
    for (const method of rail?.metodos || []) {
      if (method?.activo) total += 1
    }
  }
  return total
}

/** Build the next card list when adding a validated 16-digit card number. */
export function nextCardsWith(current = [], digits = '') {
  const clean = String(digits || '').replace(/\D/g, '')
  const list = Array.isArray(current) ? [...current] : []
  if (!clean || list.includes(clean)) return list
  return [...list, clean]
}

/** Build the next card list when removing the card at `index`. */
export function nextCardsWithout(current = [], index = -1) {
  if (!Array.isArray(current)) return []
  return current.filter((_, i) => i !== index)
}
