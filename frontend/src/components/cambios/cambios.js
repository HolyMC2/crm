// Ajustes › Cambios del sistema: the owner's face of doco's change pipeline
// (doco.docoutils.cambios.api). Every change to the configuration (by the
// assistant or by the owner's screens) with its diff, its test, «Deshacer»
// and «Probar otra vez»; the avisos to customers waiting for review; the
// webhook destinations. The wording is pure so the unit test reads it.
import { call } from 'frappe-ui'
import { errorText as sentenceOf } from '@/utils/errorText'

const SERVICE = 'doco.docoutils.cambios.api'

export function cambiosApi(method, args = {}) {
  const params = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null || value === '') continue
    params[key] = typeof value === 'object' ? JSON.stringify(value) : value
  }
  return call(`${SERVICE}.${method}`, params)
}

export function errorText(
  error,
  fallback = 'Revisa tu conexión e inténtalo de nuevo.',
) {
  const message = sentenceOf(error)
  if (!message || /Traceback|Error \d{3}|^[A-Z][a-zA-Z]+Error/.test(message))
    return fallback
  return message
}

export const ESTADOS = Object.freeze({
  Borrador: { label: 'Borrador', tone: 'gray' },
  Probado: { label: 'Probado', tone: 'blue' },
  Aplicado: { label: 'Aplicado', tone: 'green' },
  Revertido: { label: 'Deshecho', tone: 'gray' },
  Fallido: { label: 'Falló', tone: 'red' },
})

export function estadoDe(value) {
  return ESTADOS[value] || { label: value || '', tone: 'gray' }
}

const CANALES = {
  chat: 'el asistente',
  pantalla: 'en su pantalla',
  mcp: 'MCP',
  sistema: 'el sistema',
}

/** «Ana, con el asistente» / «Ana, en su pantalla» / «El sistema». */
export function quienYPorDonde(row) {
  if (!row) return ''
  if (row.canal === 'sistema') return 'El sistema'
  const who = row.quien || 'Alguien'
  const how = CANALES[row.canal] || row.canal || ''
  return row.canal === 'chat' ? `${who}, con ${how}` : `${who}, ${how}`
}

/** A diff's lines with their kind, for colouring (+ added, - removed, the rest plain). */
export function lineasDiff(text) {
  return String(text || '')
    .split('\n')
    .filter((line) => line.length)
    .map((line) => {
      const nested = line.startsWith('    ')
      const body = nested ? line.slice(4) : line
      let kind = 'head'
      if (nested)
        kind = body.startsWith('+')
          ? 'add'
          : body.startsWith('-')
            ? 'del'
            : 'plain'
      return { text: body, kind }
    })
}

/** The list's views, «Todos» first (the kit's rule). */
export const VISTAS = Object.freeze([
  { value: '', label: 'Todos' },
  { value: 'Aplicado', label: 'Aplicados' },
  { value: 'Revertido', label: 'Deshechos' },
  { value: 'Fallido', label: 'Fallidos' },
])

/** The fields of a settings change that loosen and need the owner's signature. */
export function aflojaAjustes(antes, despues) {
  const fields = []
  if (
    despues.cambios_asistente === 'Proponer y confirmar' &&
    antes.modo !== 'Proponer y confirmar'
  )
    fields.push('cambios_asistente')
  if (Number(despues.cambios_por_dia) > Number(antes.por_dia))
    fields.push('cambios_por_dia')
  if (Number(despues.cambios_por_hora) > Number(antes.por_hora))
    fields.push('cambios_por_hora')
  if (Number(despues.avisos_a_clientes) && !antes.avisos_a_clientes)
    fields.push('avisos_a_clientes')
  if (Number(despues.codigo_pasos) && !antes.codigo) fields.push('codigo_pasos')
  if (Number(despues.codigo_por_dia) > Number(antes.codigo_por_dia))
    fields.push('codigo_por_dia')
  return fields
}
