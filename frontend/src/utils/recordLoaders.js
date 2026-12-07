import { postRead, registerRecordLoader } from './recordPrefetch'

// The record pages' reads, for a tap to start ahead of the page
// (utils/recordPrefetch.js). This module is in the entry chunk: each loader
// asks the same method with the same arguments as its page, and imports
// nothing a page would not load anyway.

// composables/usePendientes.js SOURCE_SLUGS, reversed (a test keeps them equal).
export const PENDIENTE_SOURCES = Object.freeze({
  todo: 'ToDo',
  'crm-task': 'CRM Task',
})

// A copy paints what the worker saw; what they may do waits for the server.
const actionsOff = (actions) =>
  Array.isArray(actions)
    ? actions.map((a) => ({ ...a, enabled: false, allowed: false }))
    : actions && typeof actions === 'object'
      ? Object.fromEntries(
          Object.entries(actions).map(([k, a]) => [
            k,
            a && typeof a === 'object' ? { ...a, allowed: false } : a,
          ]),
        )
      : actions

registerRecordLoader('Pendiente', {
  id: (p) =>
    PENDIENTE_SOURCES[p.source] && p.name ? `${p.source}/${p.name}` : null,
  load: (p) =>
    postRead('doco.pendientes.api.item', {
      doctype: PENDIENTE_SOURCES[p.source],
      name: p.name,
    }),
  doctype: (p) => [PENDIENTE_SOURCES[p.source], p.name],
  keep: (answer) =>
    Boolean(answer?.name && !answer.redirect && !answer.approval),
  copy: (answer) => ({ ...answer, can_change: false, can_comment: false }),
})

registerRecordLoader('Producto', {
  id: (p) => p.item || null,
  load: (p) => postRead('doco.workspaces.products.record', { item: p.item }),
  doctype: (p) => ['Item', p.item],
  copy: (answer) => ({ ...answer, actions: actionsOff(answer?.actions) }),
})

// Contacto's yes/no capabilities (write, notes…) gate its buttons.
const capabilitiesOff = (caps) =>
  Object.fromEntries(
    Object.entries(caps || {}).map(([k, v]) => [k, v === true ? false : v]),
  )

registerRecordLoader('Contacto', {
  id: (p) => (p.source && p.name ? `${p.source}/${p.name}` : null),
  copy: (answer) => ({
    ...answer,
    capabilities: capabilitiesOff(answer?.capabilities),
  }),
  load: (p) =>
    postRead('doco.contactos.api.get_record', {
      source: p.source,
      name: p.name,
    }),
})

// Documentos and Inventario records: the list's slug names the doctype.
let documentos = null
for (const [route, base] of [
  ['Documento', '/documentos'],
  ['InventarioDocumento', '/inventario'],
])
  registerRecordLoader(route, {
    id: (p) => (p.slug && p.name ? `${p.slug}/${p.name}` : null),
    async load(p) {
      // The router's own specifier: the same chunk, loaded with the list.
      documentos ??= await import('@/documentos/registry')
      const doctype = documentos.profileBySlug(p.slug, base)?.doctype
      if (!doctype) throw new Error('documentos: ' + p.slug)
      return postRead('crm.api.documentos.record', { doctype, name: p.name })
    },
    doctype: (p) => [documentos?.profileBySlug(p.slug, base)?.doctype, p.name],
    copy: (answer) => ({ ...answer, actions: actionsOff(answer?.actions) }),
  })
