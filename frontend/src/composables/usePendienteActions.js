import { getCurrentInstance, onBeforeUnmount, reactive } from 'vue'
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

/** A refused write's toast: why, and the step that recovers (re-read on a conflict, else try again). */
export function pendienteToast(error, { retry = null, refresh = null } = {}) {
  const reason = pendienteError(error)
  const action =
    reason.kind === 'conflict'
      ? refresh && { label: t('Refresh'), onClick: refresh }
      : retry && { label: t('Retry'), onClick: retry }
  toast.error(`${reason.title}. ${reason.detail}`, {
    action: action || undefined,
  })
  return reason
}

// The check fills and the tick draws before a list slides the row into «Completados».
const SLIDE_MS = 320
// Taps close together share the one read after them.
const SETTLE_MS = 800
const reducedMotion = () =>
  globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches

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
 */
export function usePendienteActions({
  locate,
  replace,
  settle = null,
  today = () => '',
  settleMs = SETTLE_MS,
  slideMs = SLIDE_MS,
}) {
  const writes = useTapWrites({ settle, settleMs })
  // Ticked a moment ago: checked in place until it slides away.
  const completing = reactive(new Set())
  // A conflict in this run: the row's later writes would meet it again.
  const refused = new Set()
  // The version each write left, for a row no longer on screen (Undo after it left a list).
  const versions = new Map()
  const latest = (key, row) => {
    const shown = locate(key)?.modified || row.modified || ''
    const mine = versions.get(key) || ''
    return String(mine) > String(shown) ? mine : shown
  }
  // Leaving the page: no read waits for it; writes already queued still go.
  if (getCurrentInstance()) onBeforeUnmount(() => writes.reset())

  function send(row, method, args, { patch = null, restore = null, retry }) {
    const key = rowKey(row)
    const putBack = restore || (patch ? replace(key, patch) : null)
    // One id for the tap and its retry: a write the server kept answers again.
    const id = newRequestId()
    return writes.run(async () => {
      try {
        if (refused.has(key)) {
          putBack?.()
          return null
        }
        const answer = await pendientesApi(method, {
          doctype: row.doctype,
          name: String(row.name),
          modified: latest(key, row),
          request_id: id,
          fila: 0,
          ...args,
        })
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
        const reason = pendienteToast(error, { retry, refresh: settle })
        if (reason.kind === 'conflict') refused.add(key)
        return null
      } finally {
        if (writes.queued <= 1) refused.clear()
      }
    })
  }

  const opened = (row) => {
    const open = { ...row, status: 'Open', cancelled: false }
    return { status: 'Open', cancelled: false, group: groupOf(open, today()) }
  }

  // A ticked row on its way to «Completados»: Undo stops it where it is.
  const slides = new Map()

  /** «Hecho» in one tap, with Undo; a row already on its way stays as it is. */
  function complete(row, { toastDone = true } = {}) {
    const key = rowKey(row)
    if (completing.has(key) || row.status !== 'Open' || row.pending) return
    const closed = { status: 'Closed', group: 'done' }
    let putBack = null,
      timer = null
    const slide = () => {
      slides.delete(key)
      completing.delete(key)
      putBack = replace(key, closed)
    }
    const stop = () => {
      clearTimeout(timer)
      slides.delete(key)
      completing.delete(key)
    }
    if (slideMs && !reducedMotion()) {
      completing.add(key)
      slides.set(key, stop)
      timer = setTimeout(slide, slideMs)
    } else slide()
    const restore = () => {
      stop()
      putBack?.()
    }
    if (toastDone)
      toast.success(t('Pendiente completed'), {
        duration: 8000,
        action: {
          label: t('Undo'),
          onClick: () => reopen({ ...(locate(key) || row), ...closed }),
        },
      })
    return send(row, 'complete', {}, { restore, retry: () => complete(row) })
  }

  /** Undo, or the check of a done row: back to its section. */
  function reopen(row, { toastDone = true } = {}) {
    if (row.status === 'Open' && !row.cancelled) return
    slides.get(rowKey(row))?.()
    if (toastDone) toast.success(t('Pendiente reopened'))
    return send(
      row,
      'reopen',
      {},
      { patch: opened(row), retry: () => reopen(row, { toastDone }) },
    )
  }

  /** To another day at once, with Undo back to the day it had. */
  function reschedule(row, date) {
    const key = rowKey(row)
    const before = row.date || ''
    if (!date || date === before) return
    toast.success(t('Moved to {0}', [formatDay(date)]), {
      duration: 8000,
      action: {
        label: t('Undo'),
        onClick: () => redate(locate(key) || row, before),
      },
    })
    return redate(row, date)
  }
  function redate(row, date) {
    const patch = { date: date || null }
    patch.group = groupOf({ ...row, ...patch }, today())
    const retry = () => redate(row, date)
    return date
      ? send(row, 'reschedule', { date }, { patch, retry })
      : send(row, 'update', { values: { date: '' } }, { patch, retry })
  }

  /** The star is «priority: high» (Google Tasks). */
  function star(row) {
    const priority = row.priority === 'High' ? 'Medium' : 'High'
    return send(
      row,
      'update',
      { values: { priority } },
      { patch: { priority }, retry: () => star(row) },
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
      { patch, retry: () => step(row, item, field, also) },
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
    if (toastDone)
      toast.success(
        state === 'cancelled'
          ? t('Pendiente cancelled')
          : t('Moved to {0}', [stateLabel(state)]),
      )
    return send(
      row,
      'update',
      { values: { state } },
      { patch, retry: () => move(row, state, { toastDone }) },
    )
  }

  /** Any other edit of the row, answered at once (the page's subtask line, say). */
  function edit(row, values, patch) {
    return send(
      row,
      'update',
      { values },
      { patch, retry: () => edit(row, values, patch) },
    )
  }

  return {
    writes,
    completing,
    complete,
    reopen,
    reschedule,
    star,
    step,
    move,
    edit,
  }
}
