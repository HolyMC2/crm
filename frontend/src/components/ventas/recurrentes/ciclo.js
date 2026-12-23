// Ventas › Ciclo de venta: from the quote to the money, without a browser.
// The server is doco.workspaces.ventas_precios_ciclo.
import { looksLikeId } from '@/utils/display'

/** The last answer of this session, painted at once on the way back. */
export const kept = { data: null }

const DONE = 'completado'

/** Where a sale stands: the queue it waits in and the document to open for its next step. */
export function waiting(chain) {
  const stage = Object.fromEntries(
    (chain.stages || []).map((s) => [s.key, s.status]),
  )
  if (chain.is_complete) return 'completas'
  if (stage.orden_venta !== DONE) return 'confirmar'
  if (stage.entrega !== DONE) return 'entregar'
  if (stage.factura !== DONE) return 'facturar'
  return 'cobrar'
}

const PLACE = {
  confirmar: ['orden_venta', 'cotizacion'],
  entregar: ['orden_venta'],
  facturar: ['orden_venta'],
  cobrar: ['factura'],
}
/** The document its next step starts from: { doctype, name } or null. */
export function nextDocument(chain) {
  for (const key of PLACE[waiting(chain)] || []) {
    const stage = (chain.stages || []).find((s) => s.key === key)
    if (stage?.reference)
      return { key, doctype: stage.doctype, name: stage.reference }
  }
  return null
}

export const VISTAS = {
  '': () => true,
  pendientes: (row) => row.waits !== 'completas',
  confirmar: (row) => row.waits === 'confirmar',
  entregar: (row) => row.waits === 'entregar',
  facturar: (row) => row.waits === 'facturar',
  cobrar: (row) => row.waits === 'cobrar',
  completas: (row) => row.waits === 'completas',
}

export function waitWord(key) {
  return {
    confirmar: __('To confirm', null, 'Ventas recurrentes'),
    entregar: __('To deliver', null, 'Ventas recurrentes'),
    facturar: __('To invoice', null, 'Ventas recurrentes'),
    cobrar: __('To collect', null, 'Ventas recurrentes'),
    completas: __('Collected in full', null, 'Ventas recurrentes'),
  }[key]
}

export function chips(rows, on = '') {
  return ['', 'confirmar', 'entregar', 'facturar', 'cobrar', 'completas']
    .map((value) => ({
      value,
      label: value
        ? value === 'completas'
          ? __('Complete', null, 'Ventas recurrentes')
          : waitWord(value)
        : __('All', null, 'Ventas recurrentes'),
      count: rows.filter(VISTAS[value]).length,
    }))
    .filter((chip) => !chip.value || chip.count || chip.value === on)
}

/** Rows with their queue and a name a person can read. */
export function ventas(chains = []) {
  return chains.map((chain) => {
    const name = chain.customer_name || chain.customer || ''
    return {
      ...chain,
      key: `${chain.reference_doctype} ${chain.reference_name}`,
      waits: waiting(chain),
      who:
        name && !looksLikeId(name)
          ? name
          : __('Customer without a name', null, 'Ventas recurrentes'),
    }
  })
}
