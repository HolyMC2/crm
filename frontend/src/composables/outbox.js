// What a person sent and the server has not answered: WhatsApp replies (words, photos,
// voice notes, files) and what they told Muelle. Each is kept on this device from the
// tap, under this person's own keys and with an id of its own, until the server
// answers. The id goes with it, so one that arrived and lost its answer is not sent
// again (create_whatsapp_message's request_id, the assistant's client_id).
//
// One localStorage entry per message, so two tabs never write over each other. While
// a tab is sending one it signs it (`_tab`) and holds a lock; an entry whose tab is
// gone waits like the rest. One tab sends the queue at a time (Web Locks).
//
// They leave by themselves, in the order they were sent, when the server answers again
// (utils/signal.js), on start, on socket:reconnected and on a timer that waits longer
// each time and stops when nothing waits. One the server refused, or answered badly
// MAX_ATTEMPTS times, is held: it waits for a person, with why. Only a person takes a
// message off the queue.
import { computed, reactive, ref, watch } from 'vue'
import { call, toast } from 'frappe-ui'
import { sheetClosed } from '@/composables/leavePage'
import { answerNumber } from '@/utils/answerNumber'
import { errorText, lost, saidNo } from '@/utils/errorText'
import { dropFile, dropFilesBut, keepFile, keptFile } from '@/utils/keptFiles'
import { refusalKind, sessionLost } from '@/utils/sessionGuard'
import { ahead, noSignal, serverAnswers } from '@/utils/signal'
import { uploadReply } from '@/utils/uploadReply'

function _user() {
  try {
    const m = document.cookie.match(/(?:^|;\s*)user_id=([^;]*)/)
    return m ? decodeURIComponent(m[1]) : ''
  } catch (e) {
    return ''
  }
}
const _newId = (at = Date.now()) =>
  `${at.toString(36)}-${Math.random().toString(36).slice(2, 12)}`

const USER = _user()
const KEYS = 'doco-wa-outbox-v2:'
const PREFIX = `${KEYS}${USER}:`
// The whole queue in one entry, as earlier versions kept it.
const OLD_KEY = `doco-wa-outbox-v1:${USER}`
const LOCK = `muelle-outbox:${USER}`
const TAB = _newId()
const TAB_LOCK = 'muelle-outbox-tab:'
const MAX_ATTEMPTS = 5
// A send with no answer this long waits in the queue; its answer may still come.
const SEND_MS = 20000
// Between tries while the server answers something else than this message. Five of
// them end before the server forgets a send that died on it (CLAIM_SEC): nobody
// knows whether that one arrived, so a person decides.
const WAITS = [5000, 20000, 60000, 120000]
// Without Web Locks: a message a tab signed this long ago was left behind.
const LEFT_MS = 120000

/** Every message of this person on this device, in the order they were sent. */
export const outbox = ref([])
/** The ones that wait: no tab is sending them for the first time. */
export const outboxWaiting = computed(() => outbox.value.filter((m) => !m._tab))
/** How many wait for a person: refused, or never answered. */
export const outboxHeld = computed(
  () => outbox.value.filter((m) => m._held).length,
)
export const outboxFlushing = ref(false)
/** The id of the message on its way now: it can no longer be discarded. */
export const outboxSending = ref('')

/** The queue's one sheet (shell/OutboxDialog.vue). `leaving`: opened by «Sign out». */
export const outboxSheet = reactive({
  open: false,
  wanted: false,
  leaving: false,
})
/**
 * The sheet's code, asked for while there is a connection: by the composer that may
 * queue, and at start when something already waits. Without signal it cannot load.
 */
export function loadOutboxSheet() {
  return import('@/components/shell/OutboxDialog.vue')
}
export function openOutbox({ leaving = false } = {}) {
  Object.assign(outboxSheet, { open: true, wanted: true, leaving })
}

/** «Sign out»: with messages still here, the sheet asks first (signing out takes them off this device). */
export function signOut(logout) {
  if (outbox.value.length) openOutbox({ leaving: true })
  else return sheetClosed().then(logout)
}

const _listeners = new Set()
/** `told(message, answer)` for each waiting message this tab sends; returns the way to stop. */
export function onOutboxSent(told) {
  _listeners.add(told)
  return () => _listeners.delete(told)
}

function _read() {
  try {
    outbox.value = Object.keys(localStorage)
      .filter((key) => key.startsWith(PREFIX))
      .map((key) => JSON.parse(localStorage.getItem(key)))
      .filter(Boolean)
      .sort((a, b) => a._ts - b._ts)
  } catch (e) {
    /* storage unavailable: what is on screen stays */
  }
}

function _store(item) {
  try {
    localStorage.setItem(PREFIX + item._id, JSON.stringify(item))
    return true
  } catch (e) {
    return false
  }
}

/** Write `change` on the message as it is stored now; null when it is gone (discarded, or sent, in another tab). */
function _change(id, change) {
  _read()
  const item = outbox.value.find((m) => m._id === id)
  if (!item) return null
  const next = { ...item, ...change }
  _store(next)
  _read()
  return next
}

function _adoptOld() {
  try {
    const old = JSON.parse(localStorage.getItem(OLD_KEY) || '[]')
    // The same id in every tab that adopts it.
    const kept = old.every((item) => _store({ ...item, _id: `v1-${item._ts}` }))
    if (kept) localStorage.removeItem(OLD_KEY)
  } catch (e) {
    /* unreadable: left as it is */
  }
}

const _mine = new Set()
let _letGo = null
/** The browser frees the lock when this tab goes, however it goes: that is how the others know. */
function _sign(id) {
  _mine.add(id)
  if (_letGo || !navigator.locks) return
  const gone = new Promise((resolve) => (_letGo = resolve))
  navigator.locks.request(TAB_LOCK + TAB, () => gone).catch(() => {})
}
function _unsign(id) {
  if (!_mine.delete(id) || _mine.size) return
  _letGo?.()
  _letGo = null
}

/** The messages a closed tab was sending wait like the rest. */
async function _adoptLeft() {
  const others = outbox.value.filter((m) => m._tab && m._tab !== TAB)
  if (!others.length) return
  let open = null
  if (navigator.locks?.query) {
    const { held } = await navigator.locks.query()
    open = new Set(held.map((lock) => lock.name))
  }
  for (const { _id, _ts, _tab } of others) {
    const alive = open ? open.has(TAB_LOCK + _tab) : Date.now() - _ts < LEFT_MS
    if (!alive) _change(_id, { _tab: undefined })
  }
}

/**
 * Keep a message at the tap, on its way from this tab; its id, or '' when this device
 * could not store it. `sendKept(id)` sends it. `at`: when it was sent, for one that
 * took a moment to be ready (a recording); else now, after everything before it.
 */
export function keepReply(args, at = 0) {
  _read()
  const last = outbox.value.at(-1)?._ts || 0
  const _ts = at || Math.max(Date.now(), last + 1)
  const _id = _newId(_ts)
  const kept = _store({ ...args, _id, _ts, _attempts: 0, _tab: TAB })
  _read()
  if (!kept) return ''
  _sign(_id)
  return _id
}

/** Keep the file that goes with a message; false when this device cannot. */
export const keepReplyFile = (id, file) => keepFile(id, file)

/** The file of a kept message is on the server already: only the message is left to send. */
export function replyUploaded(id, attach) {
  _change(id, { attach })
}

/** Keep a reply for later; false when this device could not store it. */
export function enqueueOutbox(args) {
  const id = keepReply(args)
  if (id) waitKept(id)
  return !!id
}

const _threadOf = (m) =>
  [m._for, m.reference_doctype, m.reference_name || m.to].join('\u0000')
/** One sent earlier in the same conversation waits: it goes first. */
const _behind = (item) =>
  outboxWaiting.value.some(
    (m) => !m._held && m._ts < item._ts && _threadOf(m) === _threadOf(item),
  )

/** The message joins the queue: it goes by itself when it can. */
export function waitKept(id) {
  _unsign(id)
  _change(id, { _tab: undefined })
  _again()
  return { waits: true }
}

/**
 * Send a message kept at the tap. `{ ok, serverId }`, `{ waits }` when no answer came
 * (the queue has it now), `{ drop }` when it is no longer here; a refusal is thrown
 * and the message leaves the device, as its bubble keeps it.
 */
export async function sendKept(id, { file = null, uploaded = null } = {}) {
  _read()
  const item = outbox.value.find((m) => m._id === id)
  if (!item) return { drop: true }
  if (_behind(item)) {
    const waits = waitKept(id)
    flushOutbox()
    return waits
  }
  if (noSignal.value) {
    serverAnswers() // a tap is worth asking for now
    return waitKept(id)
  }
  try {
    const serverId = await _send(item, { file, uploaded })
    _drop(id)
    // one sent after it may have waited for this one
    if (outboxWaiting.value.length) _again(0)
    return { ok: true, serverId }
  } catch (error) {
    if (lost(error)) serverAnswers()
    else if (!(await _signedOut(error))) {
      _drop(id)
      throw error
    }
    return waitKept(id)
  }
}

const VOICE_SAY = '/api/method/doco.docoutils.assistant.voice_api.say'
const SAY = 'doco.docoutils.assistant.shell_api.say'

/** Written before its conversation had loaded: the number to answer is the server's to say, as the open thread picks it. Kept on the message, so a repeat is the same message. */
async function _addressed(item) {
  if (item.to || !item.reference_name) return item
  const numbers = await _inTime(
    call('crm.api.whatsapp.get_deal_whatsapp_contacts', {
      doctype: item.reference_doctype,
      name: item.reference_name,
    }),
  )
  const number = numbers?.[answerNumber(numbers)]
  if (!number?.phone) throw _refusal(__('This customer has no phone number.'))
  const to = number.phone
  const whatsapp_account = number.whatsapp_account || ''
  return _change(item._id, { to, whatsapp_account }) || item
}

async function _send(kept, { file = null, uploaded = null } = {}) {
  if (kept._for === 'muelle') return _tellMuelle(kept, file)
  const item = await _addressed(kept)
  let attach = item.attach || ''
  if (item._file && !attach) {
    const photo = file || (await keptFile(item._id))
    if (!photo) throw _gone()
    attach = await uploadReply(photo, item._file.name, {
      doctype: item.reference_doctype,
      name: item.reference_name,
    })
    replyUploaded(item._id, attach)
    uploaded?.(attach)
  }
  return _inTime(
    call('crm.api.whatsapp.create_whatsapp_message', {
      reference_doctype: item.reference_doctype,
      reference_name: item.reference_name,
      message: item.message,
      to: item.to,
      attach,
      reply_to: item.reply_to || '',
      content_type: item.content_type || 'text',
      canned: item.canned || '',
      whatsapp_account: item.whatsapp_account || '',
      request_id: item._id,
    }),
    item,
  )
}

/** A note or a question for the assistant; its answer is the server's `{ text, … }`. */
async function _tellMuelle(item, file) {
  if (!item._file)
    return _inTime(
      call(SAY, {
        text: item.message,
        context: item.context,
        client_id: item._id,
      }),
      item,
    )
  const kept = file || (await keptFile(item._id))
  if (!kept) throw _gone()
  const form = new FormData()
  form.append('audio', kept, item._file.name)
  form.append('context', item.context)
  form.append('client_id', item._id)
  // heard and written down before the answer: three times a message's time
  const response = await _inTime(
    fetch(VOICE_SAY, {
      method: 'POST',
      body: form,
      credentials: 'same-origin',
      headers: { 'X-Frappe-CSRF-Token': window.csrf_token || '' },
    }),
    null,
    3 * SEND_MS,
  )
  const answer = await response.json().catch(() => null)
  if (response.ok && answer?.message?.ok) return answer.message
  throw Object.assign(new Error(), {
    status: response.ok && answer ? 417 : response.status,
    exc_type:
      answer?.exc_type || (response.ok && answer ? 'NotHeard' : undefined),
    messages: [answer?.message?.message].filter(Boolean),
  })
}

const _gone = () =>
  _refusal(__('The file is no longer on this device. Send it again.'))
/** A «no» of this device's own, in the server's shape. */
const _refusal = (said) =>
  Object.assign(new Error(said), {
    status: 417,
    exc_type: 'NotSendable',
    messages: [said],
  })

/** The answer, or «none came» after `ms`. One that comes later still takes the message off the queue. */
function _inTime(asked, item = null, ms = SEND_MS) {
  return new Promise((resolve, reject) => {
    const late = setTimeout(() => {
      reject(new TypeError('Failed to fetch'))
      if (item)
        asked.then(
          (answer) => _sent(item._id, answer),
          () => {},
        )
    }, ms)
    asked.then(resolve, reject).finally(() => clearTimeout(late))
  })
}

/** Nobody is signed in: the message was not refused, it waits for its person. */
async function _signedOut(error) {
  return (await sessionLost(error)) || refusalKind(error) === 'session'
}

export function discardOutbox(id) {
  if (id !== outboxSending.value) _drop(id)
}

/** This person's messages leave this device (they signed out). */
export function forgetOutbox() {
  _read()
  for (const { _id } of outbox.value) _drop(_id)
  localStorage.removeItem(OLD_KEY)
}

function _drop(id) {
  const item = outbox.value.find((m) => m._id === id)
  localStorage.removeItem(PREFIX + id)
  _unsign(id)
  _read()
  if (item?._file) dropFile(id)
}

/** The server has it: off the queue, and whoever shows it is told. */
function _sent(id, answer) {
  _read()
  const item = outbox.value.find((m) => m._id === id)
  if (!item) return false
  // told first: the thread keeps showing it with no gap
  for (const told of _listeners) told(item, answer)
  _drop(id)
  return true
}

/** «Reintentar» on one that was held: this one goes, the other held ones stay. */
export function retryOutbox(id) {
  _change(id, { _held: false, _attempts: 0, _reason: '' })
  return flushOutbox()
}

let _timer = 0
let _step = 0
/** Try again by itself, later each time; nothing left to send, nothing runs. */
function _again(ms = WAITS[Math.min(_step++, WAITS.length - 1)]) {
  clearTimeout(_timer)
  // with no signal its return starts the queue (the watch below)
  if (noSignal.value) return
  // One on its way from this tab comes back here by itself.
  if (outbox.value.some((m) => !m._held && m._tab !== TAB))
    _timer = setTimeout(flushOutbox, ms)
  else _step = 0
}
/** Something changed for the better: the next tries start close together again. */
function _soon(ms) {
  _step = 0
  _again(ms)
}

/** Send what waits; `asked`: a person tapped «Send now», so the held ones go too. */
export async function flushOutbox({ asked = false } = {}) {
  if (outboxFlushing.value) return
  if (noSignal.value && !(await serverAnswers())) return
  if (outboxFlushing.value) return
  _read()
  await _adoptLeft()
  if (!outbox.value.some((m) => !m._tab && (asked || !m._held))) return _again()
  outboxFlushing.value = true
  let resting = false
  try {
    const send = async () => (resting = await _sendAll(asked))
    // By itself, a tab leaves the queue to the one sending; a tap waits its turn.
    if (navigator.locks)
      await navigator.locks.request(
        LOCK,
        { ifAvailable: !asked },
        (lock) => lock && send(),
      )
    else await send()
  } finally {
    outboxFlushing.value = false
    // An ended session has nothing to wait for here: signing in opens the page again.
    if (!resting) _again()
  }
}

/** True when nobody is signed in any more. */
async function _sendAll(asked) {
  const tried = new Set()
  const heldBefore = outboxHeld.value
  let sent = 0
  let signedOut = false
  // Another person may have signed in on this browser meanwhile: theirs is another queue.
  while (!noSignal.value && _user() === USER) {
    _read()
    const item = outbox.value.find(
      (m) =>
        !m._tab &&
        !tried.has(m._id) &&
        (asked || !m._held) &&
        // a photo of this conversation still going up from this tab goes first
        !outbox.value.some(
          (o) => o._tab && o._ts < m._ts && _threadOf(o) === _threadOf(m),
        ),
    )
    if (!item) break
    tried.add(item._id)
    outboxSending.value = item._id
    try {
      const answer = await _send(item)
      if (_sent(item._id, answer)) sent++
      _step = 0
    } catch (error) {
      const next = await _notSent(item, error)
      if (next === 'go on') continue
      signedOut = next === 'signed out'
      break
    } finally {
      outboxSending.value = ''
    }
  }
  if (sent)
    toast.success(
      sent === 1
        ? __('The waiting message was sent')
        : __('{0} waiting messages were sent', [sent]),
    )
  // The open sheet says it on the message itself.
  if (outboxHeld.value > heldBefore && !outboxSheet.open)
    toast.error(__('A waiting message could not be sent. It is still here.'))
  return signedOut
}

/** Why the server said no; a sentence that names the record by its key says it without it. */
function _why(item, error) {
  const said = errorText(
    error,
    item._file ? __('No se pudo subir el archivo') : '',
  )
  return item.reference_name && said.includes(item.reference_name)
    ? __('This conversation is gone, or you can no longer write in it.')
    : said
}

/** Keep `item` with what happened, and whether the ones behind it may still go. */
async function _notSent(item, error) {
  if (await _signedOut(error)) return 'signed out'
  if (lost(error)) {
    // The server was never reached: nothing is counted against the message.
    await serverAnswers()
    return 'stop'
  }
  // 429: still on its way, or its conversation is sending another one.
  const refused =
    (saidNo(error) || error.status >= 400) &&
    error.status < 500 &&
    error.status !== 429
  const _attempts = (item._attempts || 0) + 1
  // Discarded in another tab meanwhile: it stays discarded.
  _change(item._id, {
    _attempts,
    _held: !!item._held || refused || _attempts >= MAX_ATTEMPTS,
    _reason: refused ? _why(item, error) : '',
  })
  return refused ? 'go on' : 'stop'
}

_adoptOld()
_read()
window.addEventListener('storage', (event) => {
  if (!event.key || event.key.startsWith(PREFIX)) _read()
})
watch(
  noSignal,
  (none) => {
    if (none) clearTimeout(_timer)
    else _soon(0)
  },
  { flush: 'sync' },
)
// Skipped under vitest: tests drive flushOutbox (stray boot timers from reset
// module instances otherwise fire across test boundaries).
if (!globalThis.process?.env?.VITEST) {
  window.addEventListener('socket:reconnected', () => _soon(800))
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') _soon(800)
  })
  if (!noSignal.value) _again(4000) // boot flush after app settles
  if (outbox.value.length) ahead(loadOutboxSheet)
  // whoever's they are: another person's message keeps its file
  const everybodys = () =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith(KEYS))
      .map((key) => key.slice(key.lastIndexOf(':') + 1))
  if (globalThis.indexedDB)
    setTimeout(() => dropFilesBut(new Set(everybodys())), 10000)
}
