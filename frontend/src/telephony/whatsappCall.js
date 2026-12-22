// The one WhatsApp call this browser is in, on any page of Muelle. The server
// (crm.api.whatsapp_calls) says who rings; the audio is callAudio.js.
import { reactive } from 'vue'
import { call, toast } from 'frappe-ui'
import { errorText } from '@/utils/errorText'
import { registerCallSwapBlocker } from '@/utils/callSwapBlocker'
import { openAudio } from './callAudio'
import { recordCall } from './callRecorder'
import { startRinging, stopRinging } from './ringtone'

const API = 'crm.api.whatsapp_calls.'
export const EVENT = 'crm_whatsapp_call'
const GOODBYE_MS = 4000
// Going back and forth between tabs asks the server again only this often.
const CATCH_UP_MS = 15000
// While it dials, the caller also asks how the call goes: a dropped socket
// must not leave a customer talking to nobody.
const PROGRESS_MS = 2000

// phase: '' | ringing (it rings here) | calling (the shop calls) | talking |
// refused (the call could not go out; `problem` says why) | ended
const idle = () => ({
  phase: '',
  callId: '',
  number: '',
  name: '',
  to: null,
  since: 0,
  seconds: 0,
  muted: false,
  busy: false,
  problem: '',
  canAsk: false,
  offer: '',
})
const FINAL = ['Completed', 'Failed', 'No Answer', 'Canceled']
export const live = reactive({ ...idle(), waiting: [] })

let audio = null
let recorder = null
let records = false
let caughtUp = 0
let joined = false
let asking = 0
let goodbye = 0
// What the server says about a call before the request that placed it answers.
const early = new Map()

registerCallSwapBlocker('whatsapp-call', () => ({
  call: ['ringing', 'calling', 'talking'].includes(live.phase),
}))

/** Read what rings now: a tab opened from the notice, or back from a lost connection, missed the event. */
export async function catchUp({ soon = false } = {}) {
  if (soon && (live.phase || Date.now() - caughtUp < CATCH_UP_MS)) return
  caughtUp = Date.now()
  // Only what rang before asking can be over: a call that comes in meanwhile
  // is newer than this answer.
  const before = [live.callId, ...live.waiting.map(({ call_id }) => call_id)]
  const now = await call(API + 'ringing').catch(() => null)
  if (!now) return
  records = Boolean(now.record)
  const over = (id) =>
    before.includes(id) && !now.calls.some(({ call_id }) => call_id === id)
  live.waiting = live.waiting.filter(({ call_id }) => !over(call_id))
  if (live.phase === 'ringing' && !live.busy && over(live.callId)) next()
  now.calls.forEach(ring)
}

export function onEvent({ kind, call_id: id, ...event }) {
  if (kind === 'ringing') return ring({ call_id: id, ...event })
  if (kind === 'permission') return answeredQuestion(event)
  if (kind === 'taken' || kind === 'ended') {
    live.waiting = live.waiting.filter((other) => other.call_id !== id)
  }
  if (id !== live.callId) {
    if (live.phase === 'calling' && !live.callId)
      early.set(id, [...(early.get(id) || []), { kind, call_id: id, ...event }])
    return
  }
  if (kind === 'audio') join(event.sdp)
  else if (kind === 'status' && event.status === 'In Progress') talk()
  else if (kind === 'status' && event.status === 'Busy') finish(__('Declined'))
  else if (kind === 'taken' || live.phase === 'ringing') next()
  else if (kind === 'ended') finish()
}

/** Connect the customer's side of a call the shop placed; the same news can come by three ways. */
async function join(sdp) {
  if (joined || !sdp || !audio) return
  joined = true
  await audio.accept(sdp).catch(hangUp)
}

async function progress() {
  const id = live.callId
  if (live.phase !== 'calling' || !id) return
  const now = await call(API + 'progress', { call_id: id }).catch(() => null)
  if (live.phase !== 'calling' || live.callId !== id) return
  if (now) {
    await join(now.sdp)
    if (FINAL.includes(now.status)) return finish()
    onEvent({ kind: 'status', call_id: id, status: now.status })
  }
  asking = setTimeout(progress, PROGRESS_MS)
}

function ring(incoming) {
  if (
    incoming.call_id === live.callId ||
    live.waiting.some((other) => other.call_id === incoming.call_id)
  )
    return
  live.waiting = [...live.waiting, incoming]
  if (!live.phase || live.phase === 'ended') next()
}

/** Show the next call that still rings, or put the card away. */
function next() {
  clearTimeout(goodbye)
  stopRinging()
  const [first, ...rest] = live.waiting
  Object.assign(live, idle(), { waiting: rest })
  if (!first) return
  Object.assign(live, {
    phase: 'ringing',
    callId: first.call_id,
    number: first.number,
    name: first.name || '',
    offer: first.sdp,
  })
  startRinging()
  recognise()
}

/** The customer's name and record, as far as this person may read them. */
async function recognise() {
  const id = live.callId
  const number = live.number
  const found = await call('crm.integrations.api.get_contact_by_phone_number', {
    phone_number: number,
  }).catch(() => null)
  if (!found?.name || live.number !== number || live.callId !== id) return
  live.name = found.full_name || live.name
  if (found.deal) live.to = `/deals/${encodeURIComponent(found.deal)}`
  else if (found.lead) live.to = `/prospectos/${encodeURIComponent(found.lead)}`
  else live.to = `/contactos/contact/${encodeURIComponent(found.name)}`
}

async function microphone() {
  try {
    return await openAudio({ onLost: hangUp })
  } catch {
    live.problem = __(
      'Muelle cannot use the microphone. Allow it for this page and try again.',
    )
    return null
  }
}

export async function answer() {
  if (live.busy) return
  const id = live.callId
  Object.assign(live, { busy: true, problem: '' })
  stopRinging()
  const opened = await microphone()
  if (live.callId !== id) return opened?.close()
  if (!opened) return (live.busy = false)
  audio = opened
  try {
    await call(API + 'answer', {
      call_id: id,
      sdp: await audio.answer(live.offer),
    })
    if (live.callId === id) talk()
  } catch (error) {
    if (live.callId !== id) return
    toast.error(errorText(error, __('The call was not answered')))
    closeAudio()
    next()
  }
}

export function decline() {
  const id = live.callId
  next()
  call(API + 'decline', { call_id: id }).catch(() => {})
}

/** Call a customer. */
export async function dial(number, name = '') {
  if (live.phase && !['ended', 'refused'].includes(live.phase)) return
  clearTimeout(goodbye)
  Object.assign(live, idle(), { phase: 'calling', number, name, busy: true })
  recognise()
  const opened = await microphone()
  if (live.phase !== 'calling') return opened?.close()
  if (!opened) return Object.assign(live, { phase: 'refused', busy: false })
  audio = opened
  try {
    const placed = await call(API + 'place', {
      number,
      sdp: await audio.offer(),
    })
    if (placed.reason) return refuse(placed)
    // Hung up while the call was on its way out: end it now that it has a name.
    if (live.phase !== 'calling')
      return call(API + 'hang_up', { call_id: placed.call_id }).catch(() => {})
    Object.assign(live, { callId: placed.call_id, busy: false })
    const heard = early.get(placed.call_id) || []
    early.clear()
    await join(placed.sdp)
    heard.forEach(onEvent)
    asking = setTimeout(progress, PROGRESS_MS)
  } catch (error) {
    if (live.phase === 'calling')
      refuse({ message: errorText(error, __('The call did not go out')) })
  }
}

function refuse({ message, can_ask: canAsk = false }) {
  if (live.phase !== 'calling') return
  closeAudio()
  Object.assign(live, {
    phase: 'refused',
    problem: message,
    canAsk,
    busy: false,
  })
}

/** Ask the customer, in their chat, whether the shop may call them. */
export async function ask() {
  live.busy = true
  try {
    await call(API + 'ask', {
      number: live.number,
      request_id: crypto.randomUUID(),
    })
    toast.success(__('You asked for permission in the chat'))
    putAway()
  } catch (error) {
    Object.assign(live, {
      problem: errorText(error),
      canAsk: false,
      busy: false,
    })
  }
}

function answeredQuestion({ number, allowed }) {
  const who = `+${number}`
  if (allowed) toast.success(__('{0} accepts your calls', [who]))
  else toast.info(__('{0} does not accept calls', [who]))
}

function talk() {
  if (live.phase === 'talking') return
  Object.assign(live, { phase: 'talking', since: Date.now(), busy: false })
  audio.speak(true)
  if (records) recorder = recordCall(audio.streams())
}

export function mute() {
  live.muted = !live.muted
  audio?.speak(!live.muted)
}

export function hangUp() {
  const id = live.callId
  finish()
  if (id) call(API + 'hang_up', { call_id: id }).catch(() => {})
}

function finish(words = '') {
  if (!live.phase || live.phase === 'ended') return
  const id = live.callId
  const seconds = live.since ? Math.round((Date.now() - live.since) / 1000) : 0
  keepRecording(id)
  closeAudio()
  Object.assign(live, { phase: 'ended', seconds, problem: words, busy: false })
  goodbye = setTimeout(next, GOODBYE_MS)
}

/** Close the card of a call that ended or never went out. */
export function putAway() {
  next()
}

function closeAudio() {
  clearTimeout(asking)
  audio?.close()
  audio = null
  joined = false
}

async function keepRecording(id) {
  const running = recorder
  recorder = null
  const file = await running?.stop()
  if (!file) return
  const body = new FormData()
  body.append('call_id', id)
  body.append('file', file, 'call')
  const saved = await fetch(`/api/method/${API}save_recording`, {
    method: 'POST',
    headers: { 'X-Frappe-CSRF-Token': window.csrf_token },
    body,
  }).catch(() => null)
  if (!saved?.ok) toast.error(__('The recording of the call was not saved'))
}
