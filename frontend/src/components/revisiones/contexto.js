// A review card's party context (doco revisiones.contexto): one list of what is
// open with the customer or supplier, what waits from another app, the last
// payments and the conversations, each row opening its record. The server
// keeps only the rows the person may open.
import { call } from 'frappe-ui'
import { formatMoney } from '@/utils/display'

export const ORDEN = Object.freeze([
  'abiertos',
  'pendientes',
  'pagos',
  'conversaciones',
])

export function contextoApi(args) {
  const params = {}
  for (const [key, value] of Object.entries(args || {})) {
    if (value !== undefined && value !== null && value !== '')
      params[key] = value
  }
  return call('doco.docoutils.revisiones.api.contexto', params)
}

/** The card's rows in reading order, each with its amount already written. */
export function filas(contexto) {
  if (!contexto) return []
  return ORDEN.flatMap((seccion) =>
    (contexto[seccion] || []).map((row) => ({
      ...row,
      key: `${seccion}|${row.doctype}|${row.name}`,
      montoTexto:
        row.monto === null || row.monto === undefined
          ? ''
          : formatMoney(row.monto, row.moneda || undefined),
      fechaTexto: row.fecha ? String(row.fecha).slice(0, 10) : '',
    })),
  )
}

/** What the party owes or is owed, per currency, for the card's head. */
export function saldosTexto(contexto) {
  return (contexto?.saldos || [])
    .filter((s) => Number(s.total) > 0)
    .map((s) => formatMoney(s.total, s.moneda || undefined))
}

/** A row opens in the shell when it can, in the Desk otherwise. */
export function destino(row) {
  const url = row?.url || ''
  if (url.startsWith('/crm/')) return { to: url.slice(4) }
  if (url.startsWith('/app/')) return { href: url }
  return null
}
