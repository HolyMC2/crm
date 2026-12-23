// The marks this device has taken and the server has not answered yet. A mark
// is kept the moment it is tapped, with its hour and its own id, so a dead
// connection loses none and sending it again never writes it twice. It
// outlives the page and a reload; what the server refuses stays in sight with
// its reason until someone reads it.
import { reactive } from 'vue'
import { comprasApi, outcomeUnknown, requestId } from '@/composables/useCompras'
import { errorText } from '@/utils/errorText'

const KEY = 'muelle:asistencia:por-mandar'
const PUNCH = 'doco.workspaces.asistencia.registrar_checada'
/** A connection that neither answers nor fails is a dead one for whoever waits in line. */
export const ANSWER_MS = 8000
const RETRY_MS = 15000

// { id, employee, name, type, log, device, at, state: 'va' | 'espera' | 'no' | 'ya', reason }
const marks = reactive([])
const listeners = new Set()
let sending = false
let timer = null

function keep() {
  try {
    const open = marks.filter((mark) => mark.state !== 'ya')
    if (open.length) localStorage.setItem(KEY, JSON.stringify(open))
    else localStorage.removeItem(KEY)
  } catch {
    // Private mode: kept only while the page lives.
  }
}
function restore() {
  if (marks.length) return
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '[]')
    if (Array.isArray(saved))
      for (const mark of saved)
        marks.push({ ...mark, state: mark.state === 'no' ? 'no' : 'espera' })
  } catch {
    // Nothing readable was kept.
  }
}

function answered(mark, ms) {
  let clock
  return Promise.race([
    comprasApi(PUNCH, {
      employee: mark.employee,
      log_type: mark.log,
      device_id: mark.device,
      timestamp: mark.at,
      request_id: mark.id,
    }),
    new Promise((_, reject) => {
      clock = setTimeout(() => {
        const error = new Error('no answer')
        error.offline = true
        reject(error)
      }, ms)
    }),
  ]).finally(() => clearTimeout(clock))
}

/** One at a time and in the order they were tapped: an exit never passes its entry. */
async function send() {
  if (sending) return
  sending = true
  clearTimeout(timer)
  try {
    for (;;) {
      const mark = marks.find((m) => m.state === 'va' || m.state === 'espera')
      if (!mark) break
      mark.state = 'va'
      try {
        const answer = await answered(mark, ANSWER_MS)
        mark.state = 'ya'
        mark.type = answer?.log_type || mark.type
        mark.repeated = Boolean(answer?.debounced)
        mark.told = answer?.time || mark.at
        keep()
        for (const hear of listeners) hear(mark)
      } catch (error) {
        if (outcomeUnknown(error)) {
          for (const m of marks) if (m.state === 'va') m.state = 'espera'
          keep()
          timer = setTimeout(send, RETRY_MS)
          return
        }
        mark.state = 'no'
        mark.reason = errorText(
          error,
          __('The server did not take it.', null, 'Asistencia'),
        )
        keep()
        for (const hear of listeners) hear(mark)
      }
    }
  } finally {
    sending = false
  }
}
if (typeof window !== 'undefined') window.addEventListener('online', send)

/** The queue, shared by every screen of this tab: `add` takes a mark and sends it. */
export function usePorMandar() {
  restore()
  if (marks.some((mark) => mark.state === 'espera')) send()
  return {
    marks,
    add({ employee, name, type, log = 'AUTO', device, at }) {
      const mark = reactive({
        id: requestId(),
        employee,
        name,
        type,
        log,
        device,
        at,
        state: 'va',
        reason: '',
      })
      marks.push(mark)
      keep()
      send()
      return mark
    },
    send,
    /** Read: a refused mark, or the ones a fresh board already brings. */
    drop(gone) {
      for (let i = marks.length - 1; i >= 0; i -= 1)
        if (gone(marks[i])) marks.splice(i, 1)
      keep()
    },
    hear(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
