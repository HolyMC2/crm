// Salas text helpers (pure, unit-tested): «@» mentions in the composer, the
// parts of a message to highlight, and how a thread groups by day and sender.

/**
 * The «@» word the caret is in: { start, query } where `start` is the index of
 * the «@», or null. An «@» counts at the start or after a space or a newline
 * (an email address is not a mention).
 */
export function mentionQuery(text, caret) {
  const value = String(text || '')
  const end = Math.max(0, Math.min(caret ?? value.length, value.length))
  const before = value.slice(0, end)
  const at = before.lastIndexOf('@')
  if (at < 0) return null
  if (at > 0 && !/\s/.test(before[at - 1])) return null
  const query = before.slice(at + 1)
  if (/[\n@]/.test(query) || query.length > 40) return null
  // A name has at most three words while it is typed.
  if (query.split(' ').length > 3) return null
  return { start: at, query }
}

/** Replace the «@…» being typed with «@Name » and say where the caret goes. */
export function insertMention(text, start, caret, name) {
  const value = String(text || '')
  const token = `@${name} `
  const out = value.slice(0, start) + token + value.slice(caret)
  return { text: out, caret: start + token.length }
}

/** The picked people whose «@Name» is still in the text. */
export function keptMentions(text, picked = []) {
  const value = String(text || '')
  return picked.filter((p) => p?.user && p.name && value.includes(`@${p.name}`))
}

/** Members whose name starts any of its words with the query (accents ignored). */
export function matchMembers(members = [], query = '', limit = 6) {
  const q = fold(query).trim()
  return members
    .filter((m) => !m.me && m.name)
    .filter(
      (m) =>
        !q ||
        fold(m.name)
          .split(/\s+/)
          .some((word) => word.startsWith(q)) ||
        fold(m.name).startsWith(q),
    )
    .slice(0, limit)
}

export function fold(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

/**
 * The message's text as parts: plain runs and the «@Name» of each mentioned
 * person, `me` when it names the reader. Never HTML.
 */
export function bodyParts(body, mentions = []) {
  const text = String(body || '')
  const names = mentions
    .filter((m) => m?.name)
    .map((m) => ({ token: `@${m.name}`, me: Boolean(m.me) }))
    .sort((a, b) => b.token.length - a.token.length)
  if (!names.length || !text) return text ? [{ text, mention: false }] : []
  const parts = []
  let i = 0
  let run = ''
  while (i < text.length) {
    const hit = names.find((n) => text.startsWith(n.token, i))
    if (hit) {
      if (run) parts.push({ text: run, mention: false })
      parts.push({ text: hit.token, mention: true, me: hit.me })
      run = ''
      i += hit.token.length
    } else {
      run += text[i]
      i += 1
    }
  }
  if (run) parts.push({ text: run, mention: false })
  return parts
}

/** «2026-12-05» of a server datetime («2026-12-05 17:40:01.123»). */
export function dayOf(at) {
  return String(at || '').slice(0, 10)
}

const GAP_MS = 5 * 60 * 1000

function stamp(at) {
  const time = Date.parse(String(at || '').replace(' ', 'T'))
  return Number.isNaN(time) ? 0 : time
}

/**
 * The thread as rows: a day line where the day changes, and each message with
 * `first` (a new sender block: show the name) and `last` (end of the block:
 * show the time). A system line breaks a block.
 */
export function threadRows(messages = []) {
  const rows = []
  let day = ''
  let prev = null
  for (const message of messages) {
    const d = dayOf(message.at)
    if (d && d !== day) {
      rows.push({ type: 'day', key: `day-${d}`, day: d })
      day = d
      prev = null
    }
    const system = message.kind === 'System'
    const joined =
      !system &&
      prev &&
      prev.kind !== 'System' &&
      prev.sender === message.sender &&
      stamp(message.at) - stamp(prev.at) < GAP_MS
    if (joined) rows[rows.length - 1].last = false
    rows.push({
      type: system ? 'system' : 'message',
      key: message.name,
      message,
      first: !joined,
      last: true,
    })
    prev = message
  }
  return rows
}

/** Index of the first message after `lastRead` from someone else, or -1. */
export function firstUnread(messages = [], lastRead = null) {
  if (!lastRead) return -1
  return messages.findIndex(
    (m) => !m.mine && m.kind !== 'System' && String(m.at) > String(lastRead),
  )
}

// ── people from outside the business (crm.salas.outside) ────────────────────

/** «Proveedor · WhatsApp ••4567», and «sin revisión» when what goes to them is not reviewed. */
export function outsideLine(person = {}) {
  const way = person.channel === 'Email' ? 'correo' : 'WhatsApp'
  const parts = [person.kind_label, `${way} ${person.hint || ''}`.trim()]
  if (person.reviewed === false) parts.push('sin revisión')
  return parts.filter(Boolean).join(' · ')
}

const STATE_WORDS = {
  review: 'en Por aprobar',
  waiting: 'espera su respuesta',
  sent: 'enviado',
  failed: 'no salió',
  discarded: 'descartado',
}

/**
 * What became of a message sent outside, one line per state: «Para el cliente
 * y Refacciones López · en Por aprobar». `outside` is the message's
 * { people: [{ name, state, reason }], customer: { state, reason } | null }.
 */
export function outsideStates(outside) {
  if (!outside) return []
  const groups = new Map()
  const add = (who, entry) => {
    const state = entry?.state || 'review'
    if (!groups.has(state)) groups.set(state, { names: [], reason: '' })
    const group = groups.get(state)
    group.names.push(who)
    if (state === 'failed' && entry.reason && !group.reason)
      group.reason = entry.reason
  }
  if (outside.customer) add('el cliente', outside.customer)
  for (const person of outside.people || []) add(person.name, person)
  return [...groups.entries()].map(([state, group]) => ({
    state,
    text:
      `Para ${listWords(group.names)} · ${STATE_WORDS[state] || state}` +
      (group.reason ? `: ${group.reason}` : ''),
  }))
}

function listWords(names) {
  if (names.length < 2) return names[0] || ''
  return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`
}
