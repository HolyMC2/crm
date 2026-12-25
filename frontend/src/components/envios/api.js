// The shipping service (envia_connector.api): one place that names its calls.
import { call } from 'frappe-ui'

export const APP = 'envia_connector'
export const SHIPMENT = 'Envia Shipment'

export const enviosApi = (method, args = {}) =>
  call(`envia_connector.api.envios.${method}`, args)
export const cuentasApi = (method, args = {}) =>
  call(`envia_connector.api.cuentas.${method}`, args)

const KEPT_MS = 5 * 60 * 1000
const NOTHING = Object.freeze({ enabled: false, origins: [], carriers: [] })
let known = null
let readAt = 0
let reading = null

/** `{ enabled, origins, carriers }`: whether shipping is on and what a person may pick. A refusal is a shop that ships nothing for them. */
export function shippingChoices({ fresh = false, now = Date.now() } = {}) {
  if (!fresh && known && now - readAt < KEPT_MS) return Promise.resolve(known)
  reading ||= enviosApi('choices')
    .then((answer) => ({ ...NOTHING, ...answer }))
    .catch((error) => {
      if (error?.exc_type === 'PermissionError') return NOTHING
      throw error
    })
    .then((answer) => {
      known = answer
      readAt = Date.now()
      return answer
    })
    .finally(() => {
      reading = null
    })
  return reading
}

/** A settings change makes the next read ask again. */
export function forgetShippingChoices() {
  known = null
  readAt = 0
  reading = null
}
