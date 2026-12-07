// «Lo que Muelle hace solo» (doco assistant/autonomia): what the screen
// shows of each area's dial and rules, the edit form's values, and which
// of a decision's taps are open. Pure: the page and the tests share it.
import { formatMoney } from '@/utils/display'

export const API = 'doco.docoutils.assistant.autonomia.api.'

export const STOPS = [
  { value: 0, label: 'Ensayo' },
  { value: 1, label: 'Pregúntame' },
  { value: 2, label: 'A la hora' },
  { value: 3, label: 'Hazlo y avísame' },
  { value: 4, label: 'Hazlo solo' },
]
export const NO_CAP = -1
export const UNDO_HOURS = [1, 24, 72]

const STATE_TONE = {
  Aplicada: 'success',
  Parcial: 'warning',
  Fallida: 'danger',
  Deshecha: 'neutral',
  Cancelada: 'neutral',
  'En espera': 'info',
  Aplicando: 'info',
  Programada: 'info',
  Ensayo: 'neutral',
}
const STATE_LABEL = {
  Aplicada: 'Hecho',
  Parcial: 'Hecho en parte',
  Fallida: 'No se pudo',
  Deshecha: 'Deshecho',
  Cancelada: 'No se hizo',
  'En espera': 'En unos segundos',
  Aplicando: 'Haciéndose',
  Programada: 'A su hora',
  Ensayo: 'Lo habría hecho',
}

export function stateChip(estado) {
  return {
    label: STATE_LABEL[estado] || estado || '',
    tone: STATE_TONE[estado] || 'neutral',
  }
}

export function stopLabel(value) {
  return STOPS.find((s) => s.value === Number(value))?.label || 'Pregúntame'
}

export function capLabel(value, currency) {
  const n = Number(value)
  if (n === NO_CAP) return 'Sin tope'
  if (!n) return 'Nada solo'
  return `Hasta ${formatMoney(n, currency, { decimals: 0 })}`
}

// The cap chips of a field: nothing alone, the shop's own amounts in the area
// (the server's steps), no cap; the value held now joins them when it is none
// of those.
export function capOptions(steps, current, currency) {
  const values = [0, ...(steps || []), NO_CAP]
  const n = Number(current)
  if (current !== undefined && current !== null && !values.includes(n))
    values.splice(values.length - 1, 0, n)
  return values.map((value) => ({ value, label: capLabel(value, currency) }))
}

// One line under an area's name: its stop and caps, Pausa, the second key.
export function areaLine(area, paused) {
  const dial = area.dial
  const bits = []
  if (!dial || dial.estado === 'Retirada') bits.push('Pregúntame')
  else if (paused || dial.pausada) bits.push('En pausa')
  else bits.push(dial.describe?.split(': ').slice(1).join(': ') || 'Pregúntame')
  if (dial?.firma_doble_desde > 0 && dial?.segundo_firmante_nombre)
    bits.push(`segunda firma de ${dial.segundo_firmante_nombre}`)
  const n = (area.reglas || []).length
  if (n) bits.push(n === 1 ? '1 regla' : `${n} reglas`)
  return bits.join(', ')
}

// The editor's values for a rule (an area's dial, a standing rule, or a new one).
export function formOf(rule, defaults = {}) {
  const r = rule || {}
  return {
    name: r.name || null,
    tipo: r.tipo || defaults.tipo || 'Área',
    area: r.area || defaults.area || '',
    herramienta: r.herramienta || defaults.herramienta || '',
    titulo: r.titulo || defaults.titulo || '',
    nivel: Number(r.nivel ?? defaults.nivel ?? 1),
    tope_accion: Number(r.tope_accion ?? defaults.tope_accion ?? 0),
    tope_dia: Number(r.tope_dia ?? defaults.tope_dia ?? NO_CAP),
    tope_mes: Number(r.tope_mes ?? defaults.tope_mes ?? NO_CAP),
    deshacer_horas: Number(r.deshacer_horas ?? defaults.deshacer_horas ?? 24),
    hora_veto: r.hora_veto || defaults.hora_veto || '18:00',
    firma_doble_desde: Number(
      r.firma_doble_desde ?? defaults.firma_doble_desde ?? 0,
    ),
    segundo_firmante: r.segundo_firmante || defaults.segundo_firmante || '',
    enviar_sin_revisar: Number(
      r.enviar_sin_revisar ?? defaults.enviar_sin_revisar ?? 0,
    ),
    enviar_a_proveedores: Number(
      r.enviar_a_proveedores ?? defaults.enviar_a_proveedores ?? 0,
    ),
    alcance: r.alcance || defaults.alcance || {},
  }
}

// What the server takes: the form, the second key off when its switch is off.
export function payloadOf(form, secondKey) {
  const out = {
    tipo: form.tipo,
    area: form.area,
    nivel: form.nivel,
    tope_accion: form.tope_accion,
    tope_dia: form.tope_dia,
    tope_mes: form.tope_mes,
    deshacer_horas: form.deshacer_horas,
    hora_veto: form.nivel === 2 ? form.hora_veto : null,
    firma_doble_desde: secondKey ? form.firma_doble_desde : 0,
    segundo_firmante: secondKey ? form.segundo_firmante || null : null,
    enviar_a_proveedores: form.enviar_a_proveedores,
  }
  if (form.name) out.name = form.name
  if (form.tipo === 'Permiso') {
    out.herramienta = form.herramienta
    out.titulo = form.titulo
    out.enviar_sin_revisar = form.enviar_sin_revisar
    if (Object.keys(form.alcance || {}).length) out.alcance_json = form.alcance
  }
  return out
}

// Why the form cannot be saved yet, or ''.
export function formProblem(form, secondKey) {
  if (form.nivel === 2 && !form.hora_veto) return 'Elige a qué hora.'
  if (secondKey && !(form.firma_doble_desde > 0))
    return 'Escribe desde cuánto pide la segunda firma.'
  if (secondKey && !form.segundo_firmante)
    return 'Elige quién da la segunda firma.'
  return ''
}

// The taps open on a row of «Hecho solo».
export function rowActions(row) {
  return {
    deshacer: Boolean(row.deshacer),
    noLoHagas: Boolean(row.no_lo_hagas),
    estuvoMal: Boolean(row.estuvo_mal),
  }
}

// How the owner signs: their password when they have one, else a code by what
// their identity has (mail, verified WhatsApp; both offered when both exist).
export function signWays(firma) {
  const ways = []
  if (firma?.contrasena) ways.push('contraseña')
  for (const canal of firma?.canales || []) ways.push(canal)
  return ways
}

export const CODE_CHANNEL_LABEL = { correo: 'Correo', whatsapp: 'WhatsApp' }

// A link from the round, the bot or a receipt: what the page opens with.
export function entryOf(query) {
  if (query?.firmar) return { kind: 'firmar', token: String(query.firmar) }
  if (query?.desde) return { kind: 'desde', accion: String(query.desde) }
  if (query?.regla)
    return {
      kind: 'regla',
      name: String(query.regla),
      nivel: query.nivel !== undefined ? Number(query.nivel) : null,
    }
  if (query?.area) return { kind: 'area', area: String(query.area) }
  if (query?.ver === 'hecho') return { kind: 'hecho' }
  return null
}
