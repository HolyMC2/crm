import { reactive, watch } from 'vue'
import { call } from 'frappe-ui'
import {
  onOutboxSent,
  outboxSending,
  outboxWaiting,
} from '@/composables/outbox'
import { useTapWrites } from '@/composables/useTapWrites'
import { errorText, lost } from '@/utils/errorText'
import { keptUrl } from '@/utils/keptFiles'

export { lost }

// A conversation's outgoing WhatsApp messages from the tap until its thread shows
// them: a bubble at once, the sends one after another (one useTapWrites queue per
// conversation), and the server's answer or the next read of the thread putting
// each bubble right. A refused send keeps its bubble with the reason. One with no
// answer waits in the device's queue (composables/outbox), whose bubble takes its
// place (waitingSends); what that queue does not take (a catalog card, a document)
// waits for a read before it says the message did not go out.

export const SEND_URL = 'crm.api.whatsapp.create_whatsapp_message'
// The thread is read again only when a bubble is still unresolved this long after
// its run: the realtime echo of the send reads it first.
const SETTLE_MS = 5000
// A read that failed while an answer is lost is asked again, waiting longer each time.
const RETRY_MAX_MS = 60000
const NONE = Object.freeze([])
const NOTHING = new Set()

const lists = reactive(new Map()) // conversation → its bubbles, in tap order
const queues = new Map() // conversation → useTapWrites
const readers = new Map() // conversation → Set of «read the thread again»
const seenIds = new Map() // conversation → the message names of its last read
const rereads = new Map() // conversation → { wait, cancel } of a failed read asked again
const jobs = new WeakMap() // bubble → what only this module needs
let made = 0

export function conversationKey(doctype, name) {
  return doctype && name ? `${doctype}\u0000${name}` : ''
}

/** The bubbles a conversation is sending or could not send, oldest first. */
export function pendingSends(key) {
  return lists.get(key) || NONE
}

/** `read` reads the conversation's thread again; returns the way to stop. */
export function onThreadRead(key, read) {
  if (!readers.has(key)) readers.set(key, new Set())
  readers.get(key).add(read)
  return () => readers.get(key)?.delete(read)
}

/** The time the browser shows, as the thread's rows carry it (`YYYY-MM-DD HH:mm:ss`). */
export function localNow(at = Date.now()) {
  const d = new Date(at)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function queueFor(key) {
  if (!queues.has(key))
    queues.set(
      key,
      useTapWrites({ settle: () => settleRead(key), settleMs: SETTLE_MS }),
    )
  return queues.get(key)
}

function settleRead(key) {
  const open = pendingSends(key).some((b) => {
    const job = jobs.get(b)
    return !b._failed && (job.answeredAt || job.lostAt)
  })
  if (open) for (const read of readers.get(key) || []) read()
}

function setList(key, list) {
  if (list.length) lists.set(key, list)
  else lists.delete(key)
}

/** The conversation's messages that wait in this device's queue, as bubbles, oldest first. */
export function waitingSends(key) {
  return outboxWaiting.value
    .filter(
      (m) => conversationKey(m.reference_doctype, m.reference_name) === key,
    )
    .map((m) => ({
      ...bubbleOf(m),
      attach: m.attach || (m._file ? keptUrl(m._id) : ''),
      _outbox: true,
      _sending: outboxSending.value === m._id,
      _waiting: !m._held,
      _failed: !!m._held,
      _reason: m._reason || (m._held ? __('No answer came back.') : ''),
    }))
}

function bubbleOf({ _id, _ts, message, attach, content_type, to }) {
  return {
    name: _id || `tmp-${Date.now().toString(36)}-${++made}`,
    type: 'Outgoing',
    message: message || '',
    attach: attach || '',
    content_type: content_type || 'text',
    to: to || '',
    creation: localNow(_ts),
    status: '',
    _ts: _ts || Date.now(),
    _optimistic: true,
    _failed: false,
    _final: false,
    _reason: '',
    _hidden: false,
    _unsure: false,
  }
}

// One the queue just sent keeps its place in an open thread until a read shows its row.
onOutboxSent((item, serverId) => {
  const key = conversationKey(item.reference_doctype, item.reference_name)
  if (!serverId || !readers.get(key)?.size || seenIds.get(key)?.has(serverId))
    return
  const bubble = reactive(bubbleOf({ ...item, attach: item.attach || '' }))
  jobs.set(bubble, {
    key,
    known: NOTHING,
    match: { message: item.message || '', attach: null },
    again: null,
    local: '',
    serverId,
    echoedBy: null,
    answeredAt: Date.now(),
    lostAt: 0,
    lostReason: '',
  })
  setList(key, [...pendingSends(key), bubble])
  queueFor(key).run(async () => {})
})

// One that another tab sent leaves the list here with nobody to say so: an open thread
// is read again for its row.
watch(outboxWaiting, (now, before) => {
  const here = new Set(now.map((m) => m._id))
  const gone = new Set(
    before
      .filter((m) => !here.has(m._id))
      .map((m) => conversationKey(m.reference_doctype, m.reference_name)),
  )
  for (const key of gone) for (const read of readers.get(key) || []) read()
})

/**
 * Show `drafts` in the conversation's thread now and send them with `send`, after
 * the sends queued before them. A draft: { id, message, attach, content_type, to,
 * match, again }. `send(bubbles)` answers one outcome per bubble ({ ok, serverId },
 * { reason }, { drop } or { waits }: the device's queue has it); `again()` sends one bubble alone for «Reintentar».
 */
export function queueSends(key, drafts, send) {
  const known = seenIds.get(key) || new Set()
  const bubbles = drafts.map((draft) => {
    const bubble = reactive(bubbleOf({ ...draft, _id: draft.id }))
    jobs.set(bubble, {
      key,
      known,
      match: draft.match || {
        message: draft.message || draft.attach || '',
        attach: draft.attach || '',
      },
      again: draft.again || (() => send([bubble]).then((out) => out?.[0])),
      local: draft.local || '',
      serverId: null,
      echoedBy: null,
      answeredAt: 0,
      lostAt: 0,
      lostReason: '',
    })
    return bubble
  })
  setList(key, [...pendingSends(key), ...bubbles])
  runJob(key, bubbles, send)
  return bubbles
}

function runJob(key, bubbles, send) {
  return queueFor(key).run(async () => {
    let outcomes
    try {
      outcomes = await send(bubbles)
    } catch (error) {
      for (const bubble of bubbles) missed(bubble, error)
      return
    }
    bubbles.forEach((bubble, i) => answered(bubble, outcomes?.[i]))
  })
}

function missed(bubble, error) {
  const job = jobs.get(bubble)
  if (!job) return
  if (!lost(error)) return fail(bubble, errorText(error))
  job.lostAt = Date.now()
  job.lostReason = __('No connection')
}

function answered(bubble, outcome) {
  const job = jobs.get(bubble)
  if (!job) return
  if (outcome?.drop || outcome?.waits) return remove(bubble)
  if (!outcome?.ok) return fail(bubble, outcome?.reason || '', outcome?.final)
  job.serverId = outcome.serverId || null
  job.answeredAt = Date.now()
  // its row came with the echo before this answer: the bubble's work is done
  if (job.echoedBy && (!job.serverId || job.serverId === job.echoedBy))
    remove(bubble)
}

// `final`: sending it again would only fail again (no «Reintentar»).
function fail(bubble, reason, final = false) {
  const job = jobs.get(bubble)
  bubble._failed = true
  bubble._final = !!final
  bubble._reason = reason
  bubble._hidden = false
  bubble._unsure = false
  if (job) job.echoedBy = null
}

function remove(bubble) {
  const job = jobs.get(bubble)
  if (!job) return
  setList(
    job.key,
    pendingSends(job.key).filter((b) => b !== bubble),
  )
  if (job.local) URL.revokeObjectURL(job.local)
  jobs.delete(bubble)
}

function sameRow(row, match) {
  if ((row.message || '') !== (match.message || '')) return false
  return match.attach == null || (row.attach || '') === (match.attach || '')
}

/**
 * A read of the conversation's thread landed (`startedAt`: when it was asked).
 * A bubble whose row it shows leaves; one the server answered before the read
 * started leaves too (the row is the server's to show); one whose answer was lost
 * and that the read does not show did not go out.
 */
export function threadSeen(key, rows, startedAt = 0) {
  if (!key) return
  rereads.get(key)?.cancel()
  rereads.delete(key)
  seenIds.set(key, new Set((rows || []).map((r) => r.name)))
  const list = pendingSends(key)
  if (!list.length) return
  const outgoing = (rows || []).filter(
    (r) => String(r.type || '').toLowerCase() === 'outgoing',
  )
  const taken = new Set()
  const keep = []
  for (const bubble of list) {
    const job = jobs.get(bubble)
    // a refused send never went out; one whose answer was lost may show up late
    if (bubble._failed && !job.lostAt) {
      keep.push(bubble)
      continue
    }
    const row = job.serverId
      ? outgoing.find((r) => r.name === job.serverId)
      : outgoing.find(
          (r) =>
            !taken.has(r.name) &&
            !job.known.has(r.name) &&
            sameRow(r, job.match),
        )
    if (row) {
      taken.add(row.name)
      if (job.answeredAt || job.lostAt) {
        forget(bubble)
        continue
      }
      // on screen already, the answer still on its way
      job.echoedBy = row.name
      bubble._hidden = true
      keep.push(bubble)
      continue
    }
    if (job.answeredAt && startedAt >= job.answeredAt) {
      forget(bubble)
      continue
    }
    if (job.lostAt && startedAt >= job.lostAt) {
      if (!bubble._failed) fail(bubble, job.lostReason)
    } else if (bubble._hidden) {
      job.echoedBy = null
      bubble._hidden = false
    }
    keep.push(bubble)
  }
  if (keep.length !== list.length) setList(key, keep)
}

/**
 * A read of the thread failed. While a bubble's answer is lost and no read has said
 * whether it went out, the thread is read again: when the browser is back online,
 * or after a wait that doubles each time.
 */
export function threadReadFailed(key) {
  const unsure = pendingSends(key).filter(
    (b) => !b._failed && jobs.get(b)?.lostAt,
  )
  for (const bubble of unsure) bubble._unsure = true
  const waiting = unsure.length > 0
  const last = rereads.get(key)
  if (!waiting || last?.armed) return
  const wait = Math.min((last?.wait || SETTLE_MS / 2) * 2, RETRY_MAX_MS)
  const offline = navigator.onLine === false
  const entry = { wait, armed: true, cancel }
  const again = () => {
    cancel()
    settleRead(key)
  }
  const timer = offline ? 0 : setTimeout(again, wait)
  if (offline) window.addEventListener('online', again)
  function cancel() {
    clearTimeout(timer)
    window.removeEventListener('online', again)
    entry.armed = false
  }
  rereads.set(key, entry)
}

function forget(bubble) {
  const job = jobs.get(bubble)
  if (job?.local) URL.revokeObjectURL(job.local)
  jobs.delete(bubble)
}

/** «Reintentar»: the same message again, behind what the conversation is sending now. */
export function retrySend(bubble) {
  const job = jobs.get(bubble)
  if (!job || !bubble._failed || bubble._final) return
  bubble._failed = false
  bubble._reason = ''
  Object.assign(job, {
    known: seenIds.get(job.key) || new Set(),
    serverId: null,
    echoedBy: null,
    answeredAt: 0,
    lostAt: 0,
  })
  runJob(job.key, [bubble], async () => [await job.again(bubble)])
}

/** «Quitar» or «Editar»: the bubble leaves the thread (its message never went out). */
export function discardSend(bubble) {
  if (bubble._failed) remove(bubble)
}

/** What became known after the tap: `match`, what the server will store (an upload said it); `local`, a recording to play from the bubble. */
export function updateSend(bubble, { match, local } = {}) {
  const job = jobs.get(bubble)
  if (!job) {
    if (local) URL.revokeObjectURL(local)
    return
  }
  if (match) job.match = match
  if (local) {
    job.local = local
    bubble.attach = local
  }
}

/** One text or file message through the composer's endpoint: its outcome. */
export async function sendMessage(args) {
  const name = await call(SEND_URL, args)
  return { ok: true, serverId: name || null }
}
