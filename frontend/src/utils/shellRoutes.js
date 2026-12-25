import { moduleEnabled } from '@/vendor/muelle-shell/contracts'
// The shell's own pages outside every module: Mi cuenta (the plan) and Mi perfil
// (the person). They boot neutral, light no rail item and guard themselves.
// Mi cuenta, Mi perfil, the owner's «Ajustes del negocio» and «Recibido» (what
// another app shared): outside every module.
export const ACCOUNT_PAGES = Object.freeze([
  'cuenta',
  'perfil',
  'negocio',
  'recibido',
])
// The meta.app of a page that belongs to no module (the 404, the refusal):
// it boots neutral, past the Ventas gate, and lights nothing on the rail.
export const NO_MODULE = 'ninguno'
/** Whether this person may open Mi cuenta (the shell boot's `account.cuenta`). */
export function cuentaAllowed(boot) {
  return boot?.account?.cuenta === true
}
// Shared shell navigation: native sources stay explicit and URLs stay local.
export const sourceSlugs = Object.freeze({
  Contact: 'contact',
  Customer: 'customer',
  Supplier: 'supplier',
  'CRM Organization': 'organization',
  Lead: 'lead',
  'CRM Lead': 'crm-lead',
  Address: 'address',
})
export function sourceRoute(doctype, name, query = {}) {
  const source = sourceSlugs[doctype]
  if (!source || !name) return { name: 'Contactos', query }
  return { name: 'Contacto', params: { source, name }, query }
}
export function sourceHref(doctype, name) {
  const source = sourceSlugs[doctype]
  return source && name
    ? `/crm/contactos/${source}/${encodeURIComponent(name)}`
    : '/crm/contactos'
}
/** A local /crm URL to resume, or `fallback` for anything else. */
export function safeIntendedRoute(value, fallback = '/crm') {
  if (typeof value !== 'string' || /[\\\r\n]/.test(value)) return fallback
  try {
    const url = new URL(value, 'https://muelle.invalid')
    if (
      url.origin !== 'https://muelle.invalid' ||
      !/^\/crm(?:\/|$)/.test(url.pathname)
    )
      return fallback
    return url.pathname + url.search + url.hash
  } catch {
    return fallback
  }
}
export function legacyIdentityRoute(to, source) {
  const name = to.params.contactId || to.params.organizationId
  const query = { ...to.query }
  // Unknown legacy view/filter state stays visible until the worker reviews it.
  if (
    query.view ||
    query.filters ||
    (to.params.viewType && to.params.viewType !== 'list')
  ) {
    query.legacy_view = query.view || to.params.viewType || 'filters'
    query.legacy_source = source
  }
  if (source === 'organization') query.segment = 'companies'
  if (name)
    return { name: 'Contacto', params: { source, name }, query, hash: to.hash }
  return { name: 'Contactos', query, hash: to.hash }
}

// The not-permitted screen answers for the module the worker was refused, so
// its copy, retry check and return target never ask for unrelated access.
const RECOVERY_MODULES = {
  hoy: 'hoy',
  pendientes: 'pendientes',
  tasks: 'pendientes',
  proyectos: 'proyectos',
  agenda: 'agenda',
  calendar: 'agenda',
  archivos: 'archivos',
  avisos: 'avisos',
  notifications: 'avisos',
  cobranza: 'cobranza',
  compras: 'compras',
  gastos: 'gastos',
  resultados: 'resultados',
  garantias: 'garantias',
  productos: 'productos',
  encuestas: 'encuestas',
  equipo: 'equipo',
  manual: 'manual',
  cuenta: 'cuenta',
  // Mi perfil opens for every staff account, the same people Hoy opens for.
  perfil: 'hoy',
  // «Ajustes del negocio» too: each of its pages says whom to ask.
  negocio: 'hoy',
  // A refused Inmobiliaria screen recovers into Inmobiliaria, never Ventas.
  inmobiliaria: 'inmobiliaria',
  // A refused GSM server screen recovers into Servidor GSM.
  gsm: 'gsm',
  contactos: 'contactos',
  contacts: 'contactos',
  organizations: 'contactos',
}
export function recoveryModule(intended) {
  const head = String(intended || '')
    .split(/[?#]/)[0]
    .split('/')[1]
  return RECOVERY_MODULES[head] || 'ventas'
}
export function recoveryReady(module, boot) {
  return module === 'cuenta' ? cuentaAllowed(boot) : moduleEnabled(boot, module)
}
/** Whether the shell refuses the module a route belongs to, and the provider's reason. */
export function moduleRefusal(route, key, { boot, error }) {
  // ownGate: the page's own server says who may open it (a supplier task can be
  // given to somebody who has no Compras).
  if (route?.meta?.recovery || route?.meta?.ownGate || !key || key === 'ventas')
    return null
  // The account pages guard themselves from the boot; a boot that never came
  // (a refusal or a failed first load) is still the shell's to explain.
  if (ACCOUNT_PAGES.includes(key)) return error && !boot ? refusal(error) : null
  if (error) return refusal(error)
  if (!boot || moduleEnabled(boot, key)) return null
  const entry = boot.modules?.[key] || {}
  if (entry.state !== 'unavailable') return refusal(entry.reason || '')
  // The builder raised on the server: the reason is about the module, not the
  // worker's permissions, unless the server says it was a permission.
  return {
    reason: entry.reason_text || entry.reason || '',
    code: entry.reason_code || 'error',
    retry: !!entry.retry,
    resolve: entry.resolve || null,
    detail: entry.detail || '',
  }
}

function refusal(reason) {
  return { reason, code: null, retry: true, resolve: null, detail: '' }
}
