import {
  getCurrentInstance,
  inject,
  nextTick,
  onBeforeUnmount,
  provide,
  reactive,
} from 'vue'
import { toast } from 'frappe-ui'
import { formatDay } from '@/utils/contactos'
import { newRequestId, useTapWrites } from '@/composables/useTapWrites'
import {
  groupOf,
  pendienteError,
  pendientesApi,
  rowKey,
  stateLabel,
} from '@/composables/usePendientes'

// English source strings; the es-MX catalog (crm/locale/es.po) translates them.
const t = (text, replace, context) =>
  globalThis.window?.__
    ? globalThis.window.__(text, replace, context)
    : replace
      ? text.replace(/{(\d+)}/g, (match, index) => replace[index] ?? match)
      : text

// Only a lost answer can go through a second time: no connection, a call that
// never came back, or a server fault. A 4xx is the server's reasoned «no»
// («Reabre el pendiente…», «ya no existe»): the same request meets it again.
export function answerLost(error, kind) {
  const status = Number(error?.status || error?.httpStatus || 0)
  return (
    kind === 'network' || (kind === 'error' && !(status >= 400 && status < 500))
  )
}

/** A refused write's toast: why (`reason` when already read from the error), and the step that recovers (re-read on a conflict, try again after a lost answer). */
export function pendienteToast(
  error,
  { retry = null, refresh = null, reason: known = null } = {},
) {
  const reason = known || pendienteError(error)
  const action =
    reason.kind === 'conflict'
      ? refresh && { label: t('Refresh'), onClick: refresh }
      : answerLost(error, reason.kind) &&
        retry && { label: t('Retry'), onClick: retry }
  toast.error(`${reason.title}. ${reason.detail}`, {
    action: action || undefined,
  })
  return reason
}

/**
 * A sheet that closes at the tap (CreateDialog, CompleteDialog) and comes back
 * when its save is refused: on what was typed, with the reason. With the sheet
 * gone, open on something else, or not opened again by its page, a toast says it.
 *   isOpen()  the sheet is open now      reopen()  asks the page to open it
 * `opening()` in the sheet's open watcher: true when a refusal brought it back.
 * `refused({ forget, restore, holds, retry })` for one save: `forget()` drops
 * its request id (kept after a lost answer, so the same words go as the same
 * request); `restore(reason)` puts the words and the reason back; `holds()`
 * the sheet is still on the saved row (on another one now: only the toast);
 * `retry()` sends the same words again from the toast after a lost answer.
 */
export function sheetRefusal({ isOpen, reopen }) {
  let reopening = false
  let gone = false
  if (getCurrentInstance()) onBeforeUnmount(() => (gone = true))
  function opening() {
    const back = reopening
    reopening = false
    return back
  }
  function refused({ forget, restore, holds = () => true, retry = null }) {
    return (reason, error) => {
      if (!(error && answerLost(error, reason.kind))) forget()
      const say = () => pendienteToast(error, { reason, retry })
      if (gone || isOpen() || !holds()) return say()
      restore(reason)
      reopening = true
      reopen()
      nextTick(() => {
        if (isOpen() || !reopening) return
        reopening = false
        say()
      })
    }
  }
  return { opening, refused }
}

// The check fills and the tick draws before a list slides the row into «Completados».
const SLIDE_MS = 320
// Taps close together share the one read after them.
const SETTLE_MS = 800
const reducedMotion = () =>
  globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches

/** The page's actions, for the sheets it opens (CreateDialog, CompleteDialog). */
export const PENDIENTE_ACTIONS = Symbol('pendiente actions')

/** A sheet's actions: its page's, or, opened anywhere else, a queue of its own. */
export function sheetActions() {
  return (
    inject(PENDIENTE_ACTIONS, null) ||
    usePendienteActions({ locate: () => null, replace: () => () => {} })
  )
}

/**
 * One pendiente's actions for every screen that lists them (Pendientes, Proyecto,
 * the pendiente page): a tap answers on screen at once, its write queues behind
 * the others with the version the write before it left, a refusal puts the
 * screen back and says why, and one read follows a run of taps.
 *   locate(key)        the row on screen now (its latest `modified`), or null
 *   replace(key, patch) shows the patch where the row belongs now → a function that puts it back
 *   settle()           the screen's one quiet read after a run
 *   today()            the shop's civil day, for the section a moved row takes
 *   slideMs            how long a completed row stays in place, ticked (0: none)
 *   place(row)         shows a new pendiente still saving where it belongs → a function
 *                      that takes the server's row in its place (null: takes it off)
 *   around(row, run)   wraps each write of a row from its tap to its end, Undo's
 *                      included (the page's own-echo window); returns run()'s promise
 * Sheets opened inside the page find these actions (PENDIENTE_ACTIONS).
 */
export function usePendienteActions({
  locate,
  replace,
  settle = null,
  today = () => '',
  settleMs = SETTLE_MS,
  slideMs = SLIDE_MS,
  place = null,
  around = (row, run) => run(),
}) {
  const writes = useTapWrites({ settle, settleMs })
  // Ticked a moment ago: checked in place until it slides away.
  const completing = reactive(new Set())
  // A conflict in this run (with its reason): the row's later writes would meet it again.
  const refused = new Map()
  // The version each write left, for a row no longer on screen (Undo after it left a list).
  const versions = new Map()
  const latest = (key, row) => {
    const shown = locate(key)?.modified || row.modified || ''
    const mine = versions.get(key) || ''
    return String(mine) > String(shown) ? mine : shown
  }
  // Leaving the page: no read waits for it; writes already queued still go.
  if (getCurrentInstance()) onBeforeUnmount(() => writes.reset())

  /**
   * One tap's write. `show()` puts the tap's answer on screen and returns what
   * puts it back. The request is built once, when its turn comes (the version
   * the write before it left), and «Reintentar» sends that same request again:
   * same id, same version, so a write the server kept is answered from its receipt.
   * A sheet's save brings its own `ticket` (stableRequest): its id, and the
   * request its first try built, ride every try of the same words; its
   * `refused(reason, error)` takes the refusal instead of the toast, or
   * returns false to leave it to the toast (a lost answer's «Reintentar»).
   */
  function send(row, method, args, show, options = {}) {
    const { pinned = null, ticket = null } = options
    const sheetRefused = options.refused || null
    const key = rowKey(row)
    const putBack = show()
    let request = pinned || ticket?.request || null
    const task = async () => {
      try {
        if (refused.has(key)) {
          putBack?.()
          sheetRefused?.(refused.get(key), null)
          return null
        }
        request ||= {
          doctype: row.doctype,
          name: String(row.name),
          modified: latest(key, row),
          request_id: ticket?.id || newRequestId(),
          fila: 0,
          ...args,
        }
        if (ticket) ticket.request = request
        const answer = await pendientesApi(method, request)
        const modified = answer?.row?.modified
        if (modified) {
          versions.delete(key)
          versions.set(key, modified)
          if (versions.size > 200) versions.delete(versions.keys().next().value)
          replace(key, { modified })
        }
        return answer
      } catch (error) {
        putBack?.()
        const sent = request
        const reason = pendienteError(error)
        if (!sheetRefused || sheetRefused(reason, error) === false)
          pendienteToast(error, {
            reason,
            retry:
              sent &&
              (() =>
                send(row, method, args, show, {
                  pinned: sent,
                  refused: sheetRefused,
                })),
            refresh: settle,
          })
        if (reason.kind === 'conflict') refused.set(key, reason)
        return null
      } finally {
        if (writes.queued <= 1) refused.clear()
      }
    }
    return around(row, () => writes.run(task))
  }
  const patched = (row, patch) => () => replace(rowKey(row), patch)

  const opened = (row) => {
    const open = { ...row, status: 'Open', cancelled: false }
    return { status: 'Open', cancelled: false, group: groupOf(open, today()) }
  }

  // A ticked row on its way to «Completados»: Undo stops it where it is.
  const slides = new Map()
  // A write put back takes its «Hecho» or «Movido a…» toast with it: that
  // toast's «Deshacer» would undo nothing.
  const unsay = (id) => id != null && toast.dismiss?.(id)

  /** «Hecho» in one tap, with Undo; a row already on its way stays as it is (`refused(reason, error)` takes a refusal instead of the toast; `said`: the toast's words, the button's own verb). */
  function complete(row, { toastDone = true, refused = null, said = '' } = {}) {
    const key = rowKey(row)
    if (completing.has(key) || row.status !== 'Open' || row.pending) return
    const closed = { status: 'Closed', group: 'done' }
    // The tap's answer (and a retry's): ticked in place, then into «Completados».
    const show = () => {
      let putBack = null,
        timer = null
      const stop = () => {
        clearTimeout(timer)
        slides.delete(key)
        completing.delete(key)
      }
      const slide = () => {
        stop()
        putBack = replace(key, closed)
      }
      if (slideMs && !reducedMotion()) {
        completing.add(key)
        slides.set(key, stop)
        timer = setTimeout(slide, slideMs)
      } else slide()
      const shown = toastDone
        ? toast.success(said || t('Pendiente completed'), {
            duration: 8000,
            action: {
              label: t('Undo'),
              onClick: () => reopen({ ...(locate(key) || row), ...closed }),
            },
          })
        : null
      return () => {
        stop()
        unsay(shown)
        putBack?.()
      }
    }
    return send(row, 'complete', {}, show, { refused })
  }

  /** Undo, or the check of a done row: back to its section. */
  function reopen(row, { toastDone = true, refused = null } = {}) {
    if (row.status === 'Open' && !row.cancelled) return
    const show = () => {
      slides.get(rowKey(row))?.()
      if (toastDone) toast.success(t('Pendiente reopened'))
      return replace(rowKey(row), opened(row))
    }
    return send(row, 'reopen', {}, show, { refused })
  }

  /** To another day at once, with Undo back to the day it had. */
  function reschedule(row, date) {
    const key = rowKey(row)
    const before = row.date || ''
    if (!date || date === before) return
    return redate(row, date, () =>
      toast.success(t('Moved to {0}', [formatDay(date)]), {
        duration: 8000,
        action: {
          label: t('Undo'),
          onClick: () => redate(locate(key) || row, before),
        },
      }),
    )
  }
  function redate(row, date, said = null) {
    const patch = { date: date || null }
    patch.group = groupOf({ ...row, ...patch }, today())
    const show = () => {
      const shown = said?.()
      const back = replace(rowKey(row), patch)
      return () => {
        unsay(shown)
        back?.()
      }
    }
    return date
      ? send(row, 'reschedule', { date }, show)
      : send(row, 'update', { values: { date: '' } }, show)
  }

  /** The star is «priority: high» (Google Tasks). */
  function star(row) {
    const priority = row.priority === 'High' ? 'Medium' : 'High'
    return send(
      row,
      'update',
      { values: { priority } },
      patched(row, { priority }),
    )
  }

  /** One subtask ticked; the rest of the note stays as it was (`also`: more of the row that shows it). */
  function step(row, item, field = 'steps', also = null) {
    const checked = !item.checked
    const patch = {
      ...also,
      [field]: (row[field] || []).map((line) =>
        line.index === item.index ? { ...line, checked } : line,
      ),
    }
    return send(
      row,
      'check',
      { index: item.index, checked, text: item.text },
      patched(row, patch),
    )
  }

  /** A state from the board or the page's menu («En curso», «Bloqueada»…). */
  function move(row, state, { toastDone = true } = {}) {
    if (!state || state === row.state) return
    const closed = state === 'done' || state === 'cancelled'
    const patch = {
      state,
      status: closed ? 'Closed' : 'Open',
      cancelled: state === 'cancelled',
    }
    patch.group = groupOf({ ...row, ...patch }, today())
    const show = () => {
      // The column or the menu already names the move: the toast says the state.
      if (toastDone)
        toast.success(
          state === 'cancelled' ? t('Pendiente cancelled') : stateLabel(state),
        )
      return replace(rowKey(row), patch)
    }
    return send(row, 'update', { values: { state } }, show)
  }

  /** Any other edit of the row, answered at once (the page's subtask line, the editor's «Guardar cambios»). */
  function edit(row, values, patch, options) {
    return send(row, 'update', { values }, patched(row, patch), options)
  }

  /** «Hecho» from its sheet, with what happened and the next pendiente: the row done and the next one in its place at once. */
  function finish(row, args, next = null, options = {}) {
    const key = rowKey(row)
    let swap = null
    const show = () => {
      slides.get(key)?.()
      const back = replace(key, { status: 'Closed', group: 'done' })
      swap = next ? place?.(next) || null : null
      return () => {
        back?.()
        swap?.(null)
        swap = null
      }
    }
    return send(row, 'complete', args, show, options).then((answer) => {
      // The new one's name, still greyed: the read after the run brings the
      // rest of it, its version included.
      if (answer && swap)
        swap(answer.created ? { ...next, ...answer.created } : null)
      return answer
    })
  }

  /** A new pendiente from the editor: where it belongs at once, still saving; the server's row in its place after. */
  function create(args, temp = null, options = {}) {
    const sheetRefused = options.refused || null
    const swap = temp ? place?.(temp) || null : null
    return writes.run(async () => {
      try {
        const answer = await pendientesApi('create', {
          ...args,
          request_id: options.ticket?.id || newRequestId(),
        })
        swap?.(answer.row)
        return answer
      } catch (error) {
        swap?.(null)
        if (sheetRefused) sheetRefused(pendienteError(error), error)
        else pendienteToast(error)
        return null
      }
    })
  }

  const api = {
    writes,
    completing,
    complete,
    reopen,
    reschedule,
    star,
    step,
    move,
    edit,
    finish,
    create,
  }
  if (getCurrentInstance()) provide(PENDIENTE_ACTIONS, api)
  return api
}
