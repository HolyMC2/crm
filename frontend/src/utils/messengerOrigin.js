// Messenger: who sent each reply, whether the customer still waits, and Meta's reply window.
// Pure helpers for MessengerArea, the «Sin asignar» rows and tests. The server decides who sent
// a message (doco_marketing services/messenger_origin.py: sent_via = crm · bot · meta ·
// meta_auto); this only words it.

import { span } from '@/utils/atencion'
import { tenantLocale } from '@/utils/tenantFormat'

const WINDOW_MS = 24 * 3600 * 1000
const HUMAN_AGENT_MS = 7 * 24 * 3600 * 1000
// Under this much time left, the window notice turns amber.
const SOON_MS = 3 * 3600 * 1000

function tr(message, replace) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

/** A site datetime string («2026-11-18 15:36:49.242») as epoch ms, or NaN. */
export function tsMs(ts) {
  if (!ts) return NaN
  return new Date(String(ts).replace(' ', 'T')).getTime()
}

/** The small label under an outgoing bubble, or null (customer messages, our own optimistic bubble, rows from a server that does not say). */
export function originLabel(m) {
  if (!m || m.direction !== 'out' || m._optimistic) return null
  switch (m.sent_via) {
    case 'crm':
      return {
        text: m.sent_by || tr('CRM'),
        title: tr('Enviado desde el CRM'),
        auto: false,
      }
    case 'bot':
      return {
        text: tr('Bot'),
        title: tr('Lo envió el bot o una automatización del CRM'),
        auto: false,
      }
    case 'meta':
      return {
        text: tr('Desde Meta'),
        title: tr(
          'Alguien lo envió desde Business Suite o la app de Messenger, fuera del CRM. Meta no dice quién.',
        ),
        auto: false,
      }
    case 'meta_auto':
      return {
        text: tr('Automático de Meta'),
        title: tr(
          'Meta lo envió sola (respuesta instantánea o invitación a ofertas). No cuenta como respuesta: el cliente sigue esperando.',
        ),
        auto: true,
      }
    default:
      return null
  }
}

/** ✓ sent · ✓✓ delivered · ✓✓ read (blue) · ! failed. { text, title, read } or null. */
export function statusTick(m) {
  if (!m || m.direction !== 'out' || m._optimistic) return null
  const s = String(m.status || '').toLowerCase()
  if (s === 'read')
    return { text: '✓✓', title: tr('Visto por el cliente'), read: true }
  if (s === 'delivered')
    return { text: '✓✓', title: tr('Entregado'), read: false }
  if (s === 'failed')
    return { text: '!', title: tr('No se envió'), read: false }
  if (s === 'sent' || s === 'accepted')
    return { text: '✓', title: tr('Enviado'), read: false }
  return null
}

/** Meta's reply window from the customer's last message: free replies for 24 h, then on Messenger only with the Human Agent tag up to 7 days, on WhatsApp only an approved template, until the customer writes again. */
export function replyWindow(messages, now = Date.now(), channel = 'messenger') {
  let lastIn = NaN
  for (const m of messages || []) {
    if (m?.direction !== 'in') continue
    const t = tsMs(m.timestamp)
    if (!Number.isNaN(t) && (Number.isNaN(lastIn) || t > lastIn)) lastIn = t
  }
  if (Number.isNaN(lastIn))
    return { state: 'none', lastIn: null, closesAt: null, tagUntil: null }
  const closesAt = lastIn + WINDOW_MS
  if (channel === 'whatsapp')
    return {
      state: now < closesAt ? 'open' : 'template',
      lastIn,
      closesAt,
      tagUntil: null,
    }
  const tagUntil = lastIn + HUMAN_AGENT_MS
  const state =
    now < closesAt ? 'open' : now < tagUntil ? 'human_agent' : 'closed'
  return { state, lastIn, closesAt, tagUntil }
}

/** The same window from the server's reply_window dict (the «Sin asignar» rows). */
export function windowFromServer(w, now = Date.now(), channel = 'messenger') {
  const last = w?.last_incoming
  return replyWindow(
    last ? [{ direction: 'in', timestamp: last }] : [],
    now,
    channel,
  )
}

function clock(ms) {
  return new Date(ms).toLocaleString(tenantLocale(), {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })
}

/** One line under the chat: can we still answer, and until when. { tone, text } or null. */
export function windowNotice(win, now = Date.now()) {
  if (!win || win.state === 'none') return null
  if (win.state === 'open') {
    const left = win.closesAt - now
    return {
      tone: left < SOON_MS ? 'amber' : 'gray',
      text: tr('Puedes responder hasta el {0} (quedan {1}).', [
        clock(win.closesAt),
        span(left / 1000),
      ]),
    }
  }
  if (win.state === 'template')
    return {
      tone: 'amber',
      text: tr(
        'Pasaron más de 24 h desde su último mensaje: WhatsApp solo deja enviarle una plantilla aprobada hasta que vuelva a escribir.',
      ),
    }
  if (win.state === 'human_agent')
    return {
      tone: 'amber',
      text: tr(
        'Pasaron más de 24 h desde su último mensaje: Meta solo acepta respuestas con la etiqueta «Agente humano», hasta el {0}.',
        [clock(win.tagUntil)],
      ),
    }
  return {
    tone: 'red',
    text: tr(
      'Pasaron más de 7 días desde su último mensaje: Meta ya no deja responderle por Messenger hasta que vuelva a escribir.',
    ),
  }
}

/** The one chip of a «Sin asignar» row: the customer still waits inside the free 24 h window, «Quedan 3 h». Null otherwise: a state every row shares says nothing. */
export function orphanChip(row, now = Date.now()) {
  const channel = row?.last_channel
  if (
    !row ||
    !['messenger', 'whatsapp'].includes(channel) ||
    row.last_direction !== 'in'
  )
    return null
  const win = windowFromServer(row.reply_window, now, channel)
  if (win.state !== 'open') return null
  return { text: tr('Quedan {0}', [span((win.closesAt - now) / 1000)]) }
}

export const ORIGIN_CHIP_CLASS = {
  green: 'bg-surface-green-2 text-ink-green-8',
  red: 'bg-surface-red-2 text-ink-red-8',
  amber: 'bg-surface-amber-2 text-ink-amber-9',
  gray: 'bg-surface-gray-2 text-ink-gray-7',
}
