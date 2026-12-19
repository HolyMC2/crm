// «Agenda del bot» (S40): what the person left on the assistant's agenda
// (doco encargos_bot through shell_api.encargos). A timer is an encargo at a
// time, a reminder the same with a «recuérdame», a snooze is «posponer». Rows
// come grouped hoy (overdue too) / próximos / esperando; each one is put off
// with a quick pick, cancelled in two taps in place, or marked done. An
// encargo with steps shows its checklist and what it waits for, and a waiting
// or stopped one is worked now with «Seguir».
import { errorText as sentenceOf } from '@/utils/errorText'
import { reactive } from 'vue'
import { call } from 'frappe-ui'
import { dayDiff, formatDate, formatTime } from '@/utils/display'
import { useTapWrites } from '@/composables/useTapWrites'
import { shellPathFor } from './assistantText'
import { ASSISTANT_API } from './useAssistant'

export const agenda = reactive({
  items: [],
  loaded: false,
  /** false once the server says it has no agenda (an older doco). */
  available: true,
  /** encargo → the action whose answer the row waits for (a repeating encargo's «Hecho»: doco picks its next time) */
  busy: {},
  /** the encargo whose «Posponer» picks are open */
  picking: null,
  /** the encargo whose bin was tapped once */
  confirming: null,
  error: '',
  /** the encargo a refused tap put back: `error` shows under it */
  refused: '',
})

function errorText(error) {
  const message = sentenceOf(error)
  return message && !/^\s*</.test(message)
    ? String(message)
    : __('Muelle did not answer. Check your connection and try again.')
}

/** Taps close together share the one quiet read of the agenda after them. */
export const AGENDA_SETTLE_MS = 800
// An encargo's tap shows on its row at once; its write waits its turn behind
// the others, and one quiet read of the agenda follows a run of taps.
let writes = agendaWrites()
function agendaWrites() {
  return useTapWrites({
    settle: () => loadAgenda({ quiet: true }),
    settleMs: AGENDA_SETTLE_MS,
  })
}

/** `quiet`: the read after a run of taps; a tap since it started brings its own, and a refusal's reason stays on screen. */
export async function loadAgenda({ quiet = false } = {}) {
  if (!agenda.available) return
  const from = writes.readFrom()
  try {
    const out = await call(`${ASSISTANT_API}.encargos`)
    if (quiet && !writes.isFresh(from)) return
    agenda.items = (out?.items || []).filter(
      (row) => !writes.isHidden(row.encargo, from),
    )
    agenda.loaded = true
    if (!quiet) {
      agenda.error = ''
      agenda.refused = ''
    }
    if (writes.isFresh(from)) writes.release(from)
  } catch (error) {
    if (quiet) return
    // a server without the agenda: the tab goes away instead of erroring
    if (
      /not whitelisted|has no attribute|Failed to get method/i.test(
        String(error?.message || error?.exc_type || ''),
      )
    )
      agenda.available = false
    else {
      agenda.error = errorText(error)
      agenda.refused = ''
    }
  }
}

/** «2026-10-29 18:30» (the server's site time, the shop's clock) → a Date. */
export function parseWhen(text) {
  const m = String(text || '').match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/,
  )
  if (!m) return null
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
}

/** «YYYY-MM-DD HH:MM» as doco words an encargo's time (es_mx.when_es: «hoy 19 dic, 08:00», «mañana 20 dic, 09:00», «lun 21 dic, 09:00»): a row a tap moved reads the same before and after doco answers. */
export function whenWords(text, now = new Date()) {
  const date = parseWhen(text)
  if (!date) return ''
  // the day as doco writes it, without the year
  const day = formatDate(date, { now: date, relative: false })
  const diff = dayDiff(date, now)
  const head =
    diff === 0 || diff === 1
      ? `${formatDate(date, { now })} ${day}`
      : formatDate(date, { now: date, weekday: true, relative: false })
  return `${head}, ${formatTime(date)}`
}

/** A Date → «YYYY-MM-DD HH:MM», the form encargos_bot reads. */
export function stamp(date) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function endOfDay(now) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59)
}

/** States of an encargo that wait on something: they group apart and never count as due. */
const WAITING = ['Esperando', 'Pospuesto']

export function isWaiting(row) {
  return WAITING.includes(row?.estado)
}

/** hoy (overdue too) / próximos / esperando, each by time; empty groups are left out. */
export function groupEncargos(items, now = new Date()) {
  const groups = [
    { key: 'hoy', label: __('Today'), rows: [] },
    { key: 'proximos', label: __('Coming up'), rows: [] },
    { key: 'esperando', label: __('Waiting'), rows: [] },
  ]
  const [hoy, proximos, esperando] = groups
  const end = endOfDay(now)
  const sorted = [...(items || [])].sort((a, b) =>
    String(a.cuando || '').localeCompare(String(b.cuando || '')),
  )
  for (const row of sorted) {
    if (isWaiting(row)) esperando.rows.push(row)
    else {
      const when = parseWhen(row.cuando)
      if (!when || when <= end) hoy.rows.push(row)
      else proximos.rows.push(row)
    }
  }
  return groups.filter((g) => g.rows.length)
}

/** What the header's badge counts: open encargos due today or overdue. */
export function dueCount(items, now = new Date()) {
  const end = endOfDay(now)
  return (items || []).filter((row) => {
    if (isWaiting(row)) return false
    const when = parseWhen(row.cuando)
    return !when || when <= end
  }).length
}

/** A step's mark: literal classes, so the icon set is generated. */
const STEP_ICONS = {
  done: 'lucide-circle-check',
  doing: 'lucide-circle-dot',
  pending: 'lucide-circle',
  skip: 'lucide-minus',
}

/** The checklist as the row shows it: each step with its mark and whether it is the current one. */
export function stepRows(row) {
  const steps = Array.isArray(row?.pasos) ? row.pasos : []
  const doing = steps.findIndex((s) => s.estado === 'doing')
  const current =
    doing >= 0 ? doing : steps.findIndex((s) => s.estado === 'pending')
  return steps.map((s, i) => ({
    text: s.texto,
    state: STEP_ICONS[s.estado] ? s.estado : 'pending',
    icon: STEP_ICONS[s.estado] || STEP_ICONS.pending,
    current: i === current,
    result: s.resultado || '',
  }))
}

/** What a waiting encargo waits for, in the worker's words; '' when it waits on nothing (a stopped one says why through `ultimo_error`). */
export function waitingReason(row) {
  if (row?.estado === 'Pospuesto')
    return __('Put off: no answer in a week', null, 'Encargo')
  if (row?.estado !== 'Esperando') return ''
  const asked = row.pregunta ? `: «${row.pregunta}»` : ''
  switch (row.espera) {
    case 'Respuesta':
      return __('Waiting for your answer', null, 'Encargo') + asked
    case 'Tarjeta':
      return __('Waiting for you to decide a card', null, 'Encargo')
    case 'Registro':
      return __('Waiting for it to arrive', null, 'Encargo') + asked
    case 'Fecha':
      return __('Waiting for the date', null, 'Encargo')
    default:
      return ''
  }
}

/** «Posponer»'s quick picks: +1 h, mañana 9:00, el lunes 9:00. */
export function quickPicks(now = new Date()) {
  const hour = new Date(now.getTime() + 3600000)
  hour.setSeconds(0, 0)
  const tomorrow = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    9,
    0,
  )
  const ahead = (8 - now.getDay()) % 7 || 7
  const monday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + ahead,
    9,
    0,
  )
  return [
    { key: 'hora', label: __('In 1 hour'), at: stamp(hour) },
    { key: 'manana', label: __('Tomorrow 9:00'), at: stamp(tomorrow) },
    { key: 'lunes', label: __('Monday 9:00'), at: stamp(monday) },
  ]
}

/** The `<input type="datetime-local">` value → the server's form. */
export function fromPicker(value) {
  return String(value || '')
    .replace('T', ' ')
    .slice(0, 16)
}

/** Where the record an encargo is about opens: its shell screen, else the Desk form. */
export function recordTarget(row) {
  const ref = row?.registro
  if (!ref?.doctype || !ref?.name) return null
  const slug = String(ref.doctype).trim().toLowerCase().replace(/\s+/g, '-')
  const href = `/app/${slug}/${encodeURIComponent(ref.name)}`
  const to = shellPathFor(href)
  return to
    ? { to, label: ref.title || ref.name }
    : { href, label: ref.title || ref.name }
}

const CLOSED = ['Hecho', 'Cancelado']
// what a change of plan clears on the row (encargos_bot.NO_WAIT)
const NO_WAIT = { espera: '', pregunta: '', ultimo_error: '' }

/** The encargo a refused tap put back, when the agenda shows it: its reason goes under the row, else under the agenda. */
export function refusedEncargo() {
  const name = agenda.error && agenda.refused
  return name && agenda.items.some((r) => r.encargo === name) ? name : ''
}

function replaceRow(name, row) {
  agenda.items = agenda.items.map((r) => (r.encargo === name ? row : r))
}

/**
 * One encargo's tap. `show(row)`: the row as the tap leaves it, null when it
 * leaves the agenda, undefined when only doco knows (a repeating encargo's next
 * time: the row waits, its buttons off). doco's answer is the row as it is now;
 * a refusal puts the row back and says why.
 */
function act(row, accion, args = {}, show = () => undefined) {
  const name = row.encargo
  if (agenda.busy[name]) return null
  agenda.error = ''
  agenda.refused = ''
  agenda.picking = null
  agenda.confirming = null
  const at = agenda.items.findIndex((r) => r.encargo === name)
  const before = at >= 0 ? agenda.items[at] : null
  const shown = show(before || row)
  if (shown === undefined) agenda.busy = { ...agenda.busy, [name]: accion }
  else if (shown === null) {
    agenda.items = agenda.items.filter((r) => r.encargo !== name)
    writes.hide(name)
  } else replaceRow(name, shown)
  return writes.run(async () => {
    try {
      const out = await call(`${ASSISTANT_API}.encargo_accion`, {
        encargo: name,
        accion,
        ...args,
      })
      if (shown === null || CLOSED.includes(out?.estado)) {
        agenda.items = agenda.items.filter((r) => r.encargo !== name)
        writes.hide(name)
        writes.leaves(name)
      } else if (out?.encargo === name) replaceRow(name, out)
      return out
    } catch (error) {
      if (before) {
        const items = agenda.items.filter((r) => r.encargo !== name)
        items.splice(Math.min(at, items.length), 0, before)
        agenda.items = items
      }
      writes.show(name)
      agenda.error = errorText(error)
      agenda.refused = before ? name : ''
      return null
    } finally {
      if (agenda.busy[name]) {
        const next = { ...agenda.busy }
        delete next[name]
        agenda.busy = next
      }
    }
  })
}

/** To `hasta` («YYYY-MM-DD HH:MM», site time): the row moves to its new time at once, in doco's words for it. */
export function snooze(row, hasta) {
  return act(row, 'posponer', { hasta }, (now) => ({
    ...now,
    ...NO_WAIT,
    estado: 'Programado',
    cuando: hasta,
    cuando_es: whenWords(hasta),
  }))
}

/** The bin asks once in place («Cancelar» where the bin was), then cancels. */
export function cancelEncargo(row) {
  if (agenda.confirming !== row.encargo) {
    agenda.confirming = row.encargo
    return null
  }
  return act(row, 'cancelar', {}, () => null)
}

/** «Hecho»: out of the agenda at once; a repeating encargo waits for doco's next time. */
export function doneEncargo(row) {
  return act(row, 'cerrar', {}, (now) => (now.repetir ? undefined : null))
}

/** «Seguir»: the assistant works a waiting or stopped encargo now. */
export function continueEncargo(row) {
  const at = stamp(new Date())
  return act(row, 'seguir', {}, (now) => ({
    ...now,
    ...NO_WAIT,
    estado: 'Programado',
    cuando: at,
    cuando_es: whenWords(at),
  }))
}

export function togglePicks(row) {
  agenda.picking = agenda.picking === row.encargo ? null : row.encargo
  agenda.confirming = null
}

/** Tests only. */
export function _resetAgenda() {
  Object.assign(agenda, {
    items: [],
    loaded: false,
    available: true,
    busy: {},
    picking: null,
    confirming: null,
    error: '',
    refused: '',
  })
  writes.reset()
  writes = agendaWrites()
}
