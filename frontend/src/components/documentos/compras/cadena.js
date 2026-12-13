import { tenantLocale } from '@/utils/tenantFormat'

// The purchase chain in words (Shell SPEC §6 DD6/DD7), from
// crm.api.documentos_compras.cadena: one step per document in chain order,
// and the next step that has not happened yet.

const KIND = {
  'Material Request': 'Requisición',
  'Request for Quotation': 'Solicitud de cotización',
  'Supplier Quotation': 'Cotización de proveedor',
  'Purchase Order': 'Orden de compra',
  'Purchase Receipt': 'Recepción',
  'Purchase Invoice': 'Factura de proveedor',
  'Payment Entry': 'Pago',
}

// What is still to come after the last stage reached (cotización is optional).
const NEXT = {
  requisicion: {
    key: 'orden',
    label: 'Orden de compra',
    line: 'Todavía no se pide',
  },
  cotizacion: {
    key: 'orden',
    label: 'Orden de compra',
    line: 'Todavía no se pide',
  },
  orden: { key: 'recepcion', label: 'Recepción', line: 'Todavía no llega' },
  recepcion: {
    key: 'factura',
    label: 'Factura de proveedor',
    line: 'Todavía no se factura',
  },
  factura: { key: 'pago', label: 'Pago', line: 'Todavía no se paga' },
}

/** [{ stage, doctype, name, label, title, status, date, amount, currency, here, people }] */
export function chainSteps(data) {
  const out = []
  for (const stage of data?.stages || []) {
    for (const doc of stage.docs || []) {
      out.push({
        ...doc,
        stage: stage.key,
        label: KIND[doc.doctype] || stage.label,
      })
    }
    // Documents of this step the worker cannot read: counted, never named.
    if (stage.hidden > 0)
      out.push({
        stage: stage.key,
        label: stage.label,
        name: `hidden-${stage.key}`,
        hidden: stage.hidden,
        title:
          stage.hidden === 1
            ? '1 que no puedes ver'
            : `${stage.hidden} que no puedes ver`,
        here: false,
        people: [],
      })
  }
  return out
}

/** The next step, greyed, when the chain is moving: nothing after a payment, a draft or a cancelled document here, or when the last document is a draft. */
export function pendingStep(data) {
  const stages = (data?.stages || []).filter(
    (s) => (s.docs || []).length || s.hidden > 0,
  )
  if (!stages.length) return null
  const last = stages[stages.length - 1]
  // The last step is one the worker cannot read: say nothing about what follows.
  if (!(last.docs || []).length) return null
  if ((last.docs || []).some((d) => d.docstatus !== 1)) return null
  const here = stages.flatMap((s) => s.docs).find((d) => d.here)
  if (here && here.docstatus !== 1) return null
  if (['Closed', 'Stopped', 'Expired'].includes(here?.status)) return null
  const statuses = last.docs.map((d) => d.status)
  if (statuses.every((s) => ['Completed', 'Paid', 'Closed'].includes(s)))
    return null
  // An order with nothing to receive (services) goes straight to its bill.
  if (last.key === 'orden' && statuses.every((s) => s === 'To Bill'))
    return NEXT.recepcion
  return NEXT[last.key] || null
}

const n = (value) => Number(value || 0).toLocaleString(tenantLocale())

/** The lines of a bill's order / receipt / bill match that differ, in words: «Pantalla X: pedido 2, recibido 2, facturado 3 · se facturó 1 más de lo recibido». */
export function matchWords(match) {
  if (!match) return []
  const out = []
  for (const [i, line] of (match.lines || []).entries()) {
    if (!line.issues?.length) continue
    const counts = [
      line.ordered != null ? `pedido ${n(line.ordered)}` : '',
      `recibido ${n(line.received)}`,
      `facturado ${n(line.billed)}`,
    ].filter(Boolean)
    out.push({
      key: `${line.order || ''}:${line.po_detail || line.item}:${i}`,
      text: `${line.item_name}: ${counts.join(', ')} · ${line.issues.join('; ')}`,
    })
  }
  for (const [i, line] of (match.stray || []).entries())
    out.push({
      key: `sin-orden:${line.item}:${i}`,
      text: `${line.item_name}: facturado ${n(line.billed)} sin orden de compra`,
    })
  return out
}
