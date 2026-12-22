// A serial number's life in words (crm.api.documentos_serie.vida).
import { formatDate } from '@/utils/display'

const KINDS = {
  compra: ['Comprada', 'lucide-package-open', 'a'],
  entrada: ['Entró al inventario', 'lucide-package-open', ''],
  venta: ['Vendida', 'lucide-shopping-bag', 'a'],
  regreso: ['La devolvió', 'lucide-undo-2', ''],
  devuelta: ['Devuelta al proveedor', 'lucide-undo-2', ''],
  traslado: ['Cambió de lugar', 'lucide-arrow-left-right', ''],
  salida: ['Salió del inventario', 'lucide-truck', ''],
  ajuste: ['Ajuste de inventario', 'lucide-scan-barcode', ''],
  garantia: ['Garantía', 'lucide-shield-check', ''],
  reparacion: ['Reparación', 'lucide-wrench', ''],
}
const PLACED = new Set(['compra', 'entrada', 'regreso', 'ajuste'])

/** One event as a timeline row: what happened, with whom or where, and when. */
export function eventView(event) {
  const [word, icon, joiner] = KINDS[event.kind] || [
    event.kind,
    'lucide-circle',
  ]
  const title =
    joiner && event.party ? `${word} ${joiner} ${event.party}` : word
  const where =
    event.kind === 'traslado' && event.origin
      ? `De ${event.origin} a ${event.warehouse}`
      : PLACED.has(event.kind) && event.warehouse
        ? `En ${event.warehouse}`
        : ''
  const detail = [!joiner && event.party, where, event.status]
  return {
    key: `${event.doctype}:${event.name}:${event.at}`,
    icon,
    title,
    detail: detail.filter(Boolean).join(', '),
    when: formatDate(event.at),
  }
}

// The calendar day as a count: a sale at night is not the next day's.
function day(value) {
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 864e5
}

/** Where the unit is now, from its last move; '' when no document says it. `doc`: the Serial No. */
export function whereNow(events, doc = {}) {
  const moves = (events || []).filter(
    (e) => !['garantia', 'reparacion'].includes(e.kind),
  )
  const last = moves[0]
  if (!last) return ''
  if (last.kind === 'venta')
    return last.party ? `La tiene ${last.party}` : 'Vendida'
  if (last.kind === 'devuelta') return 'Regresó al proveedor'
  if (last.kind === 'salida') return 'Salió del inventario'
  return last.warehouse
    ? `Está en ${last.warehouse}`
    : doc.status === 'Active'
      ? 'En existencia'
      : ''
}

/** Days from the purchase to its sale, or null. */
export function daysToSell(events) {
  const bought = (events || []).findLast((e) =>
    ['compra', 'entrada'].includes(e.kind),
  )
  const sold = (events || []).findLast((e) => e.kind === 'venta')
  if (!bought || !sold) return null
  const days = day(sold.at) - day(bought.at)
  return days >= 0 ? days : null
}
