// «Hoy llegó» on Hoy (doco assistant/ronda/api.hoy_llego): what came in
// since yesterday, the same block the morning brief carries, and what waits
// for a tap, with the same cards. Pure: the component asks and renders.
import { sourceLink } from '@/composables/useHoy'

export const HOY_LLEGO_METHOD = 'doco.docoutils.assistant.ronda.api.hoy_llego'

const ICONS = {
  correo: 'lucide-mail',
  avisos: 'lucide-landmark',
  estados: 'lucide-file-text',
  cfdi: 'lucide-receipt',
  archivos: 'lucide-folder-open',
  cambios: 'lucide-settings',
}

/** The card's view of the answer: {lines, cards, hacer, manana, volver, vuelve}, or null when the person has nothing of theirs here (another app, no mail, no area). */
export function hoyLlegoView(answer) {
  if (!answer || !answer.available) return null
  const lines = (answer.lineas || []).map((line) => ({
    key: line.clave,
    icon: ICONS[line.clave] || 'lucide-inbox',
    text: line.texto,
    ...sourceLink(line.url),
  }))
  const cards = (answer.tarjetas || []).map((row) => ({
    name: row.name,
    title: row.title,
    detail: row.detail || '',
    urgent: row.nivel === 'urgente',
    action: row.action_label || '',
    acts: Boolean(row.card),
    // «Ya lo vi»: the tap only marks it seen
    seen: row.visto === true,
    open: row.open_label || '',
    ...sourceLink(row.url || ''),
  }))
  if (!lines.length && !cards.length) return null
  return {
    lines,
    cards,
    hacer: answer.hacer || '',
    manana: answer.manana || '',
    // «Mañana»'s way back, and the hour the card comes back
    volver: answer.volver || '',
    vuelve: answer.vuelve || '',
  }
}
