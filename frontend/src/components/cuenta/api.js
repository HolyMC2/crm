// Mi cuenta's only way to the plan: doco's Mi plan relays (doco.docoutils.miplan),
// gated to the owner or the «Mi Plan» role and relayed to Boat as this site. The
// browser never talks to the platform and no endpoint here is new. «Exportar mis
// datos» is doco's own (doco.docoutils.data_export, the same roles): it reaches
// no platform seam and moves no money.
import { call, frappeRequest } from 'frappe-ui'

const RELAY = 'doco.docoutils.miplan.'
const EXPORT = 'doco.docoutils.data_export.'
// «Enciende tu tienda» is doco's own (doco.docoutils.storefront_readiness, Mi
// plan's roles): this site's checklist, and turning the shop on, which asks
// Boat to publish it. It moves no money.
const STORE = 'doco.docoutils.storefront_readiness.'
// «Cupones en la tienda en línea» is doco's too (doco.docoutils.storefront_online_coupons):
// whether the shop's online checkout takes coupons. Read: System Manager or
// Sales Manager; changing it: whoever may write the shop (System Manager).
const COUPONS = 'doco.docoutils.storefront_online_coupons.'
const PROFILE_SETTINGS = 'doco.docoutils.storefront_profile_settings.'

/** The store's checklist and whether it is on (POST: a live address is saved as its domain). */
export const storeReadiness = () => call(STORE + 'readiness')

/** Turns the store on when every step passes (POST, the shop's administrator only). */
export const turnOnStore = () => call(STORE + 'turn_on')

/** {profile, on, can_change}: whether the online store takes coupons (GET). */
export const onlineCoupons = () =>
  frappeRequest({ url: COUPONS + 'state', method: 'GET' })

/** Turns the online store's coupons on or off (POST); answers the same shape. */
export const saveOnlineCoupons = (on) =>
  call(COUPONS + 'save', { on: on ? 1 : 0 })

/** Home shelf source, checkout reassurance note, and available item groups (GET). */
export const storefrontProfileSettings = () =>
  frappeRequest({ url: PROFILE_SETTINGS + 'state', method: 'GET' })

/** Saves the home shelf source and checkout reassurance note (POST). */
export const saveStorefrontProfileSettings = (payload) =>
  call(PROFILE_SETTINGS + 'save', payload)

/** The latest export and whether a new one may start (GET only). */
export const exportStatus = () =>
  frappeRequest({ url: EXPORT + 'export_status', method: 'GET' })

/** Starts an export of every section (POST); one already running is answered. */
export const requestExport = () => call(EXPORT + 'request_export')

/** The zip of one ready export (GET, a file). */
export function exportDownloadPath(name) {
  const query = new URLSearchParams({ export: String(name) })
  return `/api/method/${EXPORT}download?${query}`
}

export const read = (fn, params = {}) => call(RELAY + fn, params)
export const mutate = (fn, params = {}) => call(RELAY + fn, params)

/** One self-service seam (apps, seats, plan change, Datos fiscales, card setup, cancel) through miplan.call, which relays only the seams in its own table and answers what Boat answers. */
export function seam(method, payload = {}, { password } = {}) {
  const params = { method, payload }
  if (password) params.password = password
  return call(RELAY + 'call', params)
}

/** The stamped CFDI of an invoice or a top-up (miplan.download_*_cfdi, GET). */
export function downloadPath(type, name, kind) {
  const field = type === 'invoice' ? 'invoice' : 'txn'
  const fn =
    type === 'invoice' ? 'download_invoice_cfdi' : 'download_topup_cfdi'
  const query = new URLSearchParams({ [field]: String(name), kind })
  return `/api/method/${RELAY}${fn}?${query}`
}

/** The payment receipt (a PDF, not a CFDI) of a paid invoice or a top-up (GET). */
export function receiptPath(type, name) {
  const field = type === 'invoice' ? 'invoice' : 'txn'
  const query = new URLSearchParams({ [field]: String(name) })
  return `/api/method/${RELAY}download_receipt?${query}`
}
