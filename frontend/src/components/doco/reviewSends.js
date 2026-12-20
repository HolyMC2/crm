import { onBeforeUnmount, onMounted, reactive } from 'vue'
import { call } from 'frappe-ui'
import { useTapWrites } from '@/composables/useTapWrites'
import { errorText } from '@/utils/errorText'
import {
  afterUndo,
  answerLost,
  callKept,
  noAnswer,
  tapToast,
} from '@/utils/undoWindow'

// «Mensajes por revisar» and a conversation's strip at the tap. A decided card
// leaves every list at once and the counts drop by one. «Enviar» and «Reintentar»
// reach a customer and «No enviar» has no way back on the server, so each waits
// out the undo window first («Deshacer» puts the card back and nothing is sent).
// Then the writes go one after another; each answer carries the row and the
// queue's counts, so nothing is read again. A refusal (or an answer that never
// came) brings the card back in its place with the reason. A list that also shows
// the decision's new status («Todos») keeps the card in place while it is decided.

export const reviewWrites = useTapWrites()
// name → { kind, reason, final }: the card's decision the server refused or never
// answered (`final` when sending again gives the same answer)
export const reviewRefused = reactive(new Map())
// name → { vars, doctype, record }: the values the reviewer edited on a card. A card
// that leaves and comes back («Deshacer», a refusal) opens with them, so the next
// «Enviar» sends what was corrected; kept until its decision is answered.
const drafts = new Map()
// name → { row, from }: the row as its decision's answer left it (write generation `from`)
const answered = reactive(new Map())
// name → the status the card had when it left (what a count read before may still count)
const leftAs = reactive(new Map())
// name → the status its decision heads to, while it waits out its window or saves
const heading = reactive(new Map())
// the queue's counts as the server gave them, and the write generation they reflect
const counts = reactive({ raw: null, from: -1 })
// lists on screen: (name) → it holds that card
const lists = new Set()
// what follows an answered decision (the strip reads its thread again)
const listeners = new Set()

const WORDS = {
  approve: () => __('Enviando…'),
  retry: () => __('Enviando…'),
  reject: () => __('Mensaje no enviado'),
}

/** A list read that started at write generation `from` painted: what it already lacks needs no hiding. */
export function listRead(from) {
  reviewWrites.release(from)
  for (const [name, kept] of answered)
    if (kept.from <= from) answered.delete(name)
  for (const name of [...leftAs.keys()])
    if (!reviewWrites.hidden.has(name)) leftAs.delete(name)
}

/** The rows a list read at `from` shows now: without the cards that left, with a decided card only where its new status still belongs (`keeps`): in place while it is decided, then as answered. */
export function shownRows(rows, from, keeps = () => false) {
  const out = []
  for (const row of rows || []) {
    const now = answered.get(row.name)
    if (now && now.from > from) {
      if (keeps(now.row.status)) out.push({ ...row, ...now.row })
      continue
    }
    const to = heading.get(row.name)
    if (!reviewWrites.isHidden(row.name, from) || (to && keeps(to)))
      out.push(row)
  }
  return out
}

/** The queue's counts as the screen shows them: the server's, less the cards that left after it counted. */
export function countsNow() {
  const out = { pendiente: 0, fallido: 0, ...(counts.raw || {}) }
  for (const [name, status] of leftAs) {
    if (!reviewWrites.isHidden(name, counts.from)) continue
    const key = status === 'Fallido' ? 'fallido' : 'pendiente'
    out[key] = Math.max(0, out[key] - 1)
  }
  return out
}

function takeCounts(raw, from) {
  if (!raw || typeof raw !== 'object' || from < counts.from) return
  counts.raw = raw
  counts.from = from
}

/** Read the queue's counts again (the page's open and its chips). */
export function readCounts() {
  const from = reviewWrites.readFrom()
  return call('doco_marketing.api.review_queue.counts').then(
    (raw) => takeCounts(raw, from),
    // a failed read keeps the counts on screen
    () => {},
  )
}

/** A list of review cards counts itself while mounted, so a refusal whose card is on screen needs no toast. */
export function useReviewList(has) {
  onMounted(() => lists.add(has))
  onBeforeUnmount(() => lists.delete(has))
}

/** `fn({ name, kind, row })` after each answered decision; returns the way to stop. */
export function onReviewAnswer(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function onScreen(name) {
  return [...lists].some((has) => has(name))
}

/** The values the reviewer edited on this card and has not had answered yet, else null. */
export function reviewDraft(name) {
  return drafts.get(name) || null
}

/** Keep the card's edited values (the same objects the editor changes) until its decision is answered. */
export function keepDraft(name, draft) {
  drafts.set(name, draft)
}

/** Whether the card's decision is still on its way (waiting out its window or saving). */
export function deciding(name) {
  return reviewWrites.hidden.get(name) === Infinity
}

/** The status a card kept in place is heading to while its decision is on its way, else null. */
export function onItsWay(name) {
  return (deciding(name) && heading.get(name)) || null
}

/**
 * «Enviar» (`approve`, with the edited values), «Reintentar» (`retry`) or «No enviar»
 * (`reject`) at the tap: the card leaves, the toast says what was asked with «Deshacer»,
 * and after the window the write queues behind the others.
 */
export function decideReview(row, kind, { bodyParam = null } = {}) {
  const name = row.name
  if (deciding(name) || reviewWrites.pending.has(name)) return
  reviewRefused.delete(name)
  reviewWrites.hide(name)
  leftAs.set(name, row.status)
  const sends = kind !== 'reject'
  heading.set(name, sends ? 'Enviado' : 'Cancelado')
  const asked = WORDS[kind]()
  let cancel = () => false
  const said = tapToast(asked, {
    asked: sends,
    undo: () => {
      if (!cancel()) return false
      heading.delete(name)
      reviewWrites.show(name)
      return true
    },
  })
  cancel = afterUndo(({ keepalive } = {}) => {
    // the window is over: the toast keeps what was asked, without «Deshacer»
    if (sends) said.asked(asked)
    else said.done(asked)
    send(keepalive)
  })
  function send(keepalive = false) {
    const args = { name }
    if (bodyParam) args.body_param = bodyParam
    reviewWrites.pending.add(name)
    return reviewWrites.run(
      async () => {
        try {
          // a send has no receipt: after a server fault it may have left, so it
          // goes again only when no answer came (the server answers a repeat of a
          // sent row as it stands)
          const out = await callKept(
            `doco_marketing.api.review_queue.${kind}`,
            args,
            { keepalive, resendOnServerError: !sends },
          )
          settled(name, kind, out, said)
          return out
        } catch (error) {
          heading.delete(name)
          reviewWrites.show(name)
          const lost = sends ? noAnswer(error) : answerLost(error)
          const reason = lost
            ? __('No connection')
            : errorText(
                error,
                sends ? __('No se pudo enviar') : __('La acción falló'),
              )
          // `revealed`: the card brings its reason into view once, when it comes back
          reviewRefused.set(name, {
            kind,
            reason,
            final: !lost && error?.exc_type === 'NotSendable',
            revealed: false,
          })
          if (onScreen(name)) said.close()
          else said.problem(reason)
          return null
        } finally {
          reviewWrites.pending.delete(name)
        }
      },
      { settle: false },
    )
  }
}

// The decision's answer: the row as it is now and the queue's counts.
function settled(name, kind, out, said) {
  const from = reviewWrites.readFrom() + 1
  const { counts: raw, ...row } = out || {}
  reviewWrites.leaves(name)
  heading.delete(name)
  drafts.delete(name)
  takeCounts(raw, from)
  if (row.status) answered.set(name, { row, from })
  if (kind === 'reject') {
    if (row.status === 'Enviado') said.info(__('Ya se había enviado.'))
  } else if (row.status === 'Enviado') said.done(__('Mensaje enviado'))
  else if (row.status === 'Cancelado') said.info(__('Ya se había cancelado.'))
  // answered as it stands (a retry of a row no longer failed): the card shows it
  else said.close()
  for (const fn of listeners) fn({ name, kind, row })
}

// Template field options per reference doctype, read once per visit: «Editar
// variables» opens filled at the tap with the values the queue rows carry.
const fieldOptions = reactive(new Map())
const optionReads = new Map()

/** The field choices for a template variable of a `doctype` record (empty until read: warmFieldOptions). */
export function fieldChoices(doctype) {
  return fieldOptions.get(doctype) || []
}

/** Read the field choices of these reference doctypes once, behind what is on screen. */
export function warmFieldOptions(doctypes) {
  for (const doctype of new Set(doctypes)) {
    if (!doctype || optionReads.has(doctype)) continue
    const read = call('crm.api.whatsapp.get_template_field_options', {
      reference_doctype: doctype,
    }).then(
      (options) => fieldOptions.set(doctype, options || []),
      // no choices: the values still edit as free text; the next open asks again
      () => optionReads.delete(doctype),
    )
    optionReads.set(doctype, read)
  }
}
