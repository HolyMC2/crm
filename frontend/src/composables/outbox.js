// WhatsApp replies typed without signal (TEXT only: media and templates need the
// connection) wait here, on this device and under this person's own keys, until
// they go out. One localStorage entry per message, so two tabs never write over
// each other; one tab sends at a time (Web Locks); and each message's id goes with
// it, so one whose answer was lost is not sent again (create_whatsapp_message).
//
// They leave by themselves on start, 'online' and socket:reconnected, in order.
// One the server refused, or that got no answer MAX_ATTEMPTS times, is held: it
// waits for a person, with why. Only a person takes a message off the queue.
import { computed, reactive, ref } from 'vue'
import { call, toast } from 'frappe-ui'
import { sheetClosed } from '@/composables/leavePage'
import { errorText, saidNo } from '@/utils/errorText'
import { refusalKind, sessionLost } from '@/utils/sessionGuard'

function _user() {
  try {
    const m = document.cookie.match(/(?:^|;\s*)user_id=([^;]*)/)
    return m ? decodeURIComponent(m[1]) : ''
  } catch (e) {
    return ''
  }
}
const USER = _user()
const PREFIX = `doco-wa-outbox-v2:${USER}:`
// The whole queue in one entry, as earlier versions kept it.
const OLD_KEY = `doco-wa-outbox-v1:${USER}`
const LOCK = `muelle-outbox:${USER}`
const MAX_ATTEMPTS = 5

export const outbox = ref([])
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

/** Keep a reply for later; false when this device could not store it. */
export function enqueueOutbox(args) {
  _read()
  const last = outbox.value.at(-1)?._ts || 0
  const _ts = Math.max(Date.now(), last + 1)
  const _id = `${_ts.toString(36)}-${Math.random().toString(36).slice(2, 12)}`
  const kept = _store({ ...args, _id, _ts, _attempts: 0 })
  _read()
  return kept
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
  localStorage.removeItem(PREFIX + id)
  _read()
}

/** Send what waits; `asked`: a person tapped «Send now», so the held ones go too. */
export async function flushOutbox({ asked = false } = {}) {
  if (outboxFlushing.value || !navigator.onLine) return
  _read()
  if (!outbox.value.some((m) => asked || !m._held)) return
  outboxFlushing.value = true
  try {
    const send = () => _sendAll(asked)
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
  }
}

async function _sendAll(asked) {
  const tried = new Set()
  const heldBefore = outboxHeld.value
  let sent = 0
  // Another person may have signed in on this browser meanwhile: theirs is another queue.
  while (navigator.onLine && _user() === USER) {
    _read()
    const item = outbox.value.find(
      (m) => !tried.has(m._id) && (asked || !m._held),
    )
    if (!item) break
    tried.add(item._id)
    outboxSending.value = item._id
    try {
      await call('crm.api.whatsapp.create_whatsapp_message', {
        reference_doctype: item.reference_doctype,
        reference_name: item.reference_name,
        message: item.message,
        to: item.to,
        attach: '',
        reply_to: item.reply_to || '',
        content_type: 'text',
        canned: item.canned || '',
        whatsapp_account: item.whatsapp_account || '',
        request_id: item._id,
      })
      _drop(item._id)
      sent++
    } catch (error) {
      if (!(await _notSent(item, error))) break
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
}

/** Why the server said no; a sentence that names the record by its key says it without it. */
function _why(item, error) {
  const said = errorText(error)
  return item.reference_name && said.includes(item.reference_name)
    ? __('This conversation is gone, or you can no longer write in it.')
    : said
}

/** Keep `item` with what happened; true when the ones behind it may still go. */
async function _notSent(item, error) {
  // Nobody is signed in: the message was not refused, it waits for its person.
  if ((await sessionLost(error)) || refusalKind(error) === 'session')
    return false
  // 429: still on its way, or its conversation is sending another one.
  const refused = saidNo(error) && error.status < 500 && error.status !== 429
  const _attempts = (item._attempts || 0) + 1
  const _held = !!item._held || refused || _attempts >= MAX_ATTEMPTS
  // Discarded in another tab meanwhile: it stays discarded.
  if (localStorage.getItem(PREFIX + item._id))
    _store({
      ...item,
      _attempts,
      _held,
      _reason: refused ? _why(item, error) : '',
    })
  _read()
  return refused
}

_adoptOld()
_read()
window.addEventListener('storage', (event) => {
  if (!event.key || event.key.startsWith(PREFIX)) _read()
})
// Skipped under vitest: tests drive flushOutbox (stray boot timers from reset
// module instances otherwise fire across test boundaries).
if (!globalThis.process?.env?.VITEST) {
  window.addEventListener('online', () => setTimeout(flushOutbox, 1200))
  window.addEventListener('socket:reconnected', () =>
    setTimeout(flushOutbox, 800),
  )
  if (navigator.onLine) setTimeout(flushOutbox, 4000) // boot flush after app settles
  if (outbox.value.length) loadOutboxSheet().catch(() => {})
}
