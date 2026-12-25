// What the six sales profiles share (Shell D2): the row's items line, «Filtros»
// (cliente, vendedor, tienda, fechas), the record panels («Creado desde» and
// «¿De dónde vino?») and the curated print formats.
import { formatDate, formatQty, formatMoney } from '@/utils/display'
import { titleOf } from './_generic'
import { tenantCurrency } from '@/utils/tenantFormat'

/** «Concha, 2 pzas y 3 más» from `row.items` (rows asked with `_items`). */
export function itemsLine(row) {
  const items = row?.items
  if (!items?.count) return ''
  const [first] = items.first || []
  if (!first?.name) return ''
  const qty = Number(first.qty)
  const head =
    Number.isFinite(qty) && qty !== 1
      ? `${first.name}, ${formatQty(qty, first.uom)}`
      : first.name
  const more = items.count - 1
  return more > 0 ? `${head} y ${more} más` : head
}

/** One supporting line: what it carries, then when (or the due words). */
export function supportLine(row, when) {
  return [itemsLine(row), when].filter(Boolean).join(' · ')
}

/** The common row: the customer, items · date, the amount, the status chip. */
export function ventaRow(row, doctype, { when, tone = '', statusWords } = {}) {
  const title = titleOf(row, doctype)
  return {
    title,
    subtitle: supportLine(row, when ?? formatDate(row.date)),
    subtitleTone: tone,
    meta: formatMoney(row.amount, row.currency || tenantCurrency()),
    avatar: title,
    ...(statusWords ? { statusLabel: statusWords } : {}),
  }
}

// «Filtros» every sales list offers.
export const CLIENTE = {
  fieldname: 'customer',
  label: 'Cliente',
  kind: 'link',
  doctype: 'Customer',
}
export const VENDEDOR = {
  fieldname: 'vendedor',
  label: 'Vendedor',
  kind: 'link',
  doctype: 'Sales Person',
  filters: (value) => [['Sales Team', 'sales_person', '=', value]],
}
export const TIENDA = {
  fieldname: 'pos_profile',
  label: 'Tienda',
  kind: 'link',
  doctype: 'POS Profile',
}
export function fechas(field) {
  return { fieldname: 'fecha', label: 'Fechas', kind: 'period', field }
}

// The record panels (DD6, DD7): lazy, on sales records only.
const cadena = () => import('@/components/documentos/ventas/Cadena.vue')
const envio = () => import('@/components/documentos/ventas/Envio.vue')
const atribucion = () => import('@/components/documentos/ventas/Atribucion.vue')
const SHIPPABLE = new Set([
  'Sales Order',
  'Delivery Note',
  'Sales Invoice',
  'POS Invoice',
])
const shipsFrom = (record) => SHIPPABLE.has(record?.doctype)
export const PANELS = Object.freeze([
  { key: 'cadena', at: 'hero', load: cadena },
  { key: 'envio', at: 'hero', load: envio, when: shipsFrom },
  { key: 'atribucion', at: 'aside', load: atribucion },
])
export const PANELS_NO_CHAIN = Object.freeze([
  { key: 'envio', at: 'hero', load: envio, when: shipsFrom },
  { key: 'atribucion', at: 'aside', load: atribucion },
])

// Print formats: the worker sees the ones meant for the customer, Muelle's own
// first (doco docoutils/printing/hojas), then the shop's usual; internal vouchers,
// tax layouts of other countries and English names stay out. Formats missing on a
// site fall back to the server's list (curateFormats keeps it when none match).
export const PRINT = Object.freeze({
  // Each one checked as a PDF on doco-mirror. Out: «Ticket 80mm factura de venta» and
  // «print 80mm» (Print Designer formats without settings: the PDF fails). The CFDI one
  // prints only a «no timbrado» notice until the invoice is stamped.
  'Sales Invoice': {
    only: [
      'Nota de venta moderna',
      'Sales Invoice Standard',
      'Factura CFDI 4.0',
    ],
    // doco-mirror has no «Sales Invoice Standard»: without a stand-in only the CFDI
    // layout was left, which an unstamped invoice prints as «no timbrado».
    standIn: { 'Sales Invoice Standard': 'Standard' },
    labels: {
      'Nota de venta moderna': 'Nota de venta',
      'Factura CFDI 4.0': 'Factura (CFDI 4.0)',
      'Sales Invoice Standard': 'Factura sencilla',
    },
    hints: {
      'Factura CFDI 4.0': 'Con los datos del SAT, ya timbrada',
    },
    first: 'Nota de venta moderna',
  },
  'POS Invoice': {
    only: ['Ticket 80mm', 'Ticket POS CFDI 4.0', 'POS Invoice Standard'],
    labels: {
      'Ticket 80mm': 'Ticket de 80 mm',
      'Ticket POS CFDI 4.0': 'Ticket con datos del SAT',
      'POS Invoice Standard': 'Ticket sencillo',
    },
    first: 'Ticket 80mm',
  },
  Quotation: {
    // «Cotizacion de reparaciones» refuses to print a sales quotation (417 on the lab).
    only: [
      'Cotización moderna',
      'Cotización con fotos',
      'Cotización para celular',
      'Cotización',
      'Quotation Standard',
    ],
    labels: {
      'Cotización moderna': 'Moderna',
      'Cotización con fotos': 'Con fotos',
      'Cotización para celular': 'Para celular',
      'Quotation Standard': 'Sencilla',
    },
    first: 'Cotización moderna',
  },
  'Sales Order': {
    only: [
      'Pedido moderno',
      'Pedido con fotos',
      'Pedido para celular',
      'Sales Order Standard',
      'Standard',
    ],
    labels: {
      'Pedido moderno': 'Moderno',
      'Pedido con fotos': 'Con fotos',
      'Pedido para celular': 'Para celular',
      'Sales Order Standard': 'Pedido',
      Standard: 'Sencillo',
    },
    first: 'Pedido moderno',
  },
  'Delivery Note': {
    only: ['Remisión moderna', 'Delivery Note Standard', 'Standard'],
    labels: {
      'Remisión moderna': 'Moderna',
      'Delivery Note Standard': 'Remisión',
      Standard: 'Sencilla',
    },
    first: 'Remisión moderna',
  },
  'Payment Entry': {
    only: ['Recibo de pago moderno', 'Standard', 'Complemento de Pago 2.0'],
    labels: {
      'Recibo de pago moderno': 'Recibo de pago',
      Standard: 'Sencillo',
      'Complemento de Pago 2.0': 'Complemento de pago (CFDI)',
    },
    hints: { 'Complemento de Pago 2.0': 'Con los datos del SAT, ya timbrado' },
    first: 'Recibo de pago moderno',
  },
})
