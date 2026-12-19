// «¿De quién es este depósito?» (doco depositos): the words and choices of
// the deposit card, the sales charged by transfer that nothing proves, and
// the owner's capped rules. The server decides and checks everything again.
import { call } from 'frappe-ui'
import { formatMoney } from '@/utils/display'

const SERVICE = 'doco.docoutils.depositos.api'

export function depositosApi(method, args = {}) {
  const params = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null || value === '') continue
    params[key] = typeof value === 'object' ? JSON.stringify(value) : value
  }
  return call(`${SERVICE}.${method}`, params)
}

export const ESTADOS = Object.freeze({
  'Por revisar': { label: '¿De quién es?', tone: 'warning' },
  Aplicado: { label: 'Aplicado', tone: 'success' },
  'Aplicado por regla': { label: 'Aplicado solo', tone: 'info' },
  'No es de un cliente': { label: 'No es de un cliente', tone: 'neutral' },
  'Explicado en Bancos': { label: 'Ya se explicó', tone: 'neutral' },
  Deshecho: { label: 'Deshecho', tone: 'neutral' },
})

export function estadoDe(estado) {
  return ESTADOS[estado] || { label: estado || '—', tone: 'neutral' }
}

export const COMO = Object.freeze({
  pago: 'Paga la factura',
  anticipo: 'Anticipo',
  solo_prueba: 'Prueba de la venta',
  comprobante: 'Comprobante que mandó',
  transferencia: 'Transferencia revisada en caja',
  saldo_a_favor: 'Queda a favor del cliente',
})

export const RAZONES = Object.freeze({
  monto_exacto: 'mismo monto',
  ordenante: 'mismo nombre',
  conversacion: 'de su conversación',
})

export const REGLAS = Object.freeze([
  {
    tipo: 'comprobante_y_movimiento',
    label: 'Comprobante y movimiento del banco',
  },
  { tipo: 'aviso_y_venta', label: 'Aviso del banco y venta por transferencia' },
  { tipo: 'deposito_y_anticipo', label: 'Depósito y anticipo de una orden' },
  // what arrives without a person (doco revisiones), when the site has its app
  { tipo: 'cfdi_y_orden', label: 'CFDI de proveedor y su orden de compra' },
  {
    tipo: 'compra_mp_conocida',
    label: 'Compra de Mercado Pago de un vendedor conocido',
  },
])

export function reglaLabel(tipo) {
  return REGLAS.find((r) => r.tipo === tipo)?.label || tipo || ''
}

/** One option of the card: what it is, why it is listed, and its amount. */
export function opcion(c) {
  const razones = (c.razones || []).map((r) => RAZONES[r]).filter(Boolean)
  const quien = c.cliente_nombre ? `${c.cliente_nombre}` : ''
  return {
    ...c,
    key: `${c.doctype}|${c.name}|${c.como}`,
    titulo: c.label || c.name,
    texto: [COMO[c.como], quien, ...razones].filter(Boolean).join(', '),
    debeTexto: c.debe ? formatMoney(c.debe, c.moneda || undefined) : '',
  }
}

/** The option to start on: the only one with the exact amount, else none. */
export function preseleccion(deposito) {
  const exactas = (deposito?.candidatos || []).filter((c) =>
    (c.razones || []).includes('monto_exacto'),
  )
  return exactas.length === 1 ? opcion(exactas[0]).key : ''
}

/** What a decided deposit says in one line. */
export function decididoTexto(d) {
  if (!d) return ''
  const a = d.destino?.name || d.comprobante || ''
  if (d.estado === 'Aplicado por regla')
    return `Lo apliqué solo a ${a} con la regla «${d.regla_nombre || reglaLabel(d.regla)}».`
  if (d.estado === 'Aplicado')
    return [d.revisado_por, a ? `lo aplicó a ${a}` : 'lo aplicó']
      .filter(Boolean)
      .join(' ')
  if (d.estado === 'Deshecho')
    return `${d.deshecho_por || 'Alguien'} lo deshizo: el comprobante espera otra vez.`
  return d.motivo || ''
}

/** What a choice says on the card while the books save it: what it pays, never «Aplicado» before they answer. */
export function eleccionTexto({ como, titulo = '', cliente = '' }) {
  switch (como) {
    case 'no_es':
      return 'No es de un cliente'
    case 'saldo_a_favor':
      return `Queda a favor de ${cliente}`
    case 'anticipo':
      return `Es el anticipo de ${titulo}`
    case 'solo_prueba':
      return `Prueba la venta ${titulo}`
    case 'comprobante':
      return `Es del comprobante ${titulo}`
    case 'transferencia':
      return `Es la transferencia ${titulo}`
    default:
      return `Es el pago de ${titulo}`
  }
}

/** One line under what a review rule applied: the rule, the amount, when. */
export function aplicadaTexto(a) {
  return [
    a.deshaciendo
      ? 'Deshaciendo'
      : a.estado === 'Deshecho'
        ? `Deshecho${a.deshecho_por ? ` por ${a.deshecho_por}` : ''}`
        : reglaLabel(a.tipo),
    formatMoney(a.monto, a.moneda || undefined),
    a.aplicado_en ? String(a.aplicado_en).slice(0, 16) : '',
  ]
    .filter(Boolean)
    .join(', ')
}

/** Who reviews each source, only where the owner changed it: {fuente: [roles]}. */
export function revisoresCambiados(fuentes, elegidos) {
  const out = {}
  for (const f of fuentes || []) {
    const now = [...(elegidos?.[f.fuente] || [])].sort()
    const before = [...(f.roles || [])].sort()
    if (JSON.stringify(now) !== JSON.stringify(before)) out[f.fuente] = now
  }
  return out
}
