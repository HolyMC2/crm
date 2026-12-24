import { dayIn, whenLabel } from '@/salas/when'
import { formatClock } from '@/utils'

// WhatsApp's rows carry the shop's own clock, Messenger's bubbles an instant.
function dayOf(at) {
  const text = String(at || '')
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/.test(text)) return text.slice(0, 10)
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? '' : dayIn(date)
}

const whatsapp = {
  at: (m) => m.creation,
  side: (m) => m._kind || m.type || '',
}
/** Messenger's and the native conversations' rows (`direction`, `timestamp`). */
export const byDirection = {
  at: (m) => m.timestamp,
  side: (m) => m.direction || '',
}

// A thread by days, each message told whether it opens a run: the same side
// speaking in a row sits close, and only its first bubble has the tail.
export function chatDays(messages, read = whatsapp) {
  const days = []
  let day = null
  let side = ''
  for (const m of messages) {
    const at = dayOf(read.at(m))
    if (!day || (at && at !== day.day)) {
      // one with no date yet stays in the day before it
      day = { day: at, items: [] }
      days.push(day)
      side = ''
    }
    const from = read.side(m)
    day.items.push({ m, first: from !== side })
    side = from
  }
  return days
}

/** When a chat last spoke, as WhatsApp's list says it: the hour today, «ayer», the weekday, the date. */
export function chatWhen(at) {
  const day = dayOf(at)
  if (!day) return ''
  return day >= dayIn() ? formatClock(at) : whenLabel(`${day} 12:00`)
}
