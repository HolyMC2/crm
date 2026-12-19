// Hoy's writes at the tap: «Para ahora» (a pendiente's «Hecho», «Reprogramar»
// and their «Deshacer») and «Continuar»'s «Asignar». A tap answers on screen
// at once and its write queues; the page (pages/Hoy.vue) keeps the reads and
// wires these in.
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { toast } from 'frappe-ui'
import {
  dueRows,
  loadHoySource,
  runSourceAction,
  sourceOf,
} from '@/composables/useHoy'
import { usePendienteActions } from '@/composables/usePendienteActions'
import { groupOf, pendientesApi, rowKey } from '@/composables/usePendientes'
import { useTapWrites } from '@/composables/useTapWrites'
import { errorText } from '@/utils/errorText'

// English source strings; the es-MX catalog (crm/locale/es.po) translates them.
const t = (text, replace) =>
  globalThis.window?.__
    ? globalThis.window.__(text, replace)
    : replace
      ? text.replace(/{(\d+)}/g, (match, index) => replace[index] ?? match)
      : text

const nextFrame = (run) =>
  globalThis.requestAnimationFrame ? requestAnimationFrame(run) : run()

const KEPT = 200
function remember(map, key, value) {
  map.delete(key)
  map.set(key, value)
  if (map.size > KEPT) map.delete(map.keys().next().value)
}

/** Records this page is writing (from the tap until its write ends) or wrote a moment ago, by name: the live echo of its own write reads nothing; a teammate's change to any other record, or to one of these once the moment has passed, still reads the day. */
export function useOwnEcho({ windowMs = 4000 } = {}) {
  const ended = new Map()
  const writing = new Map()
  const touch = (name) => remember(ended, String(name), Date.now())
  function begin(name) {
    if (!name) return
    const key = String(name)
    writing.set(key, (writing.get(key) || 0) + 1)
    touch(key)
  }
  function end(name) {
    if (!name) return
    const key = String(name)
    const left = (writing.get(key) || 1) - 1
    if (left) writing.set(key, left)
    else writing.delete(key)
    touch(key)
  }
  function isOwn(batch) {
    if (batch?.reason !== 'change' || batch.full || !batch.names?.length)
      return false
    const now = Date.now()
    return batch.names.every((name) => {
      const key = String(name)
      return writing.has(key) || now - (ended.get(key) ?? -Infinity) < windowMs
    })
  }
  return { begin, end, isOwn }
}

const DUE = ['overdue', 'today']

/**
 * «Para ahora» as a tap leaves it (usePendienteActions). No read of the day
 * follows a run unless a write was put back, a read overtook one, or a deal's
 * or lead's step moved (their «Tratos sin seguimiento» is part of the day); a
 * group with more waiting than it shows refills from Pendientes' own list.
 *   section  the day's pendientes (a ref)
 *   today    the shop's civil day (a ref)
 *   keep()   the day as it is now becomes the copy a return visit paints
 *   read()   the day's quiet read after a run, «Continuar» left as it is
 *   echo     useOwnEcho()
 */
export function useParaAhora({ section, today, keep, read, echo }) {
  // Rows a tap took off (done, another day), so «Deshacer» puts them back,
  // and where each row last left its group.
  const away = new Map()
  const leftAt = new Map()
  // How many rows each group showed when read, and the most it shows when it
  // had more waiting.
  const shown = {}
  const cap = {}
  let owed = false
  // A ticked row still sliding away when the run ended: its group refills
  // once it has gone.
  let refillWaits = false
  // The records this run of taps is writing: their live echo reads nothing.
  const inRun = new Set()

  const list = (group) => section.value?.[group]?.rows || null
  function find(key) {
    for (const group of DUE) {
      const rows = list(group)
      const index = rows ? rows.findIndex((row) => rowKey(row) === key) : -1
      if (index >= 0) return { group, index, row: rows[index] }
    }
    return null
  }
  function bump(group, by) {
    const count = section.value?.[group]?.count
    if (count) count.value = Math.max(0, (Number(count.value) || 0) + by)
  }
  // A group read with more waiting keeps its length: a row put back pushes
  // its last one (never the row itself) back to Pendientes.
  function trim(group, placed) {
    const rows = list(group)
    if (!rows || rows.length <= (cap[group] ?? Infinity)) return
    const last = rows.length - 1
    rows.splice(rows[last] === placed ? last - 1 : last, 1)
    section.value[group].has_more = true
  }

  const actions = usePendienteActions({
    locate: (key) => find(key)?.row || away.get(key) || null,
    replace: place,
    settle,
    today: () => today.value,
    // The read after a run goes as soon as its writes have answered, so a
    // group refills while the tap is still fresh.
    settleMs: 0,
  })

  /** A tap's answer: the row takes `patch` where it belongs now; the function returned puts back what it changed. */
  function place(key, patch) {
    const at = find(key)
    const before = at?.row || away.get(key)
    if (!before) return () => {}
    const after = { ...before, ...patch }
    if (!inRun.has(after.name)) {
      inRun.add(after.name)
      echo.begin(after.name)
    }
    // A tap's write starts right after its answer shows; a row sliding away
    // after its write ended has none.
    queueMicrotask(release)
    if (after.doctype === 'CRM Task' && after.reference_name) owed = true
    const group = after.group || groupOf(after, today.value)
    const home =
      after.status === 'Open' && !after.cancelled && DUE.includes(group)
        ? group
        : null
    const left = Boolean(at) && home !== at.group
    if (at && !left) list(home)[at.index] = after
    else {
      if (at) {
        list(at.group).splice(at.index, 1)
        bump(at.group, -1)
        remember(leftAt, key, { group: at.group, index: at.index })
      }
      const rows = home && list(home)
      if (rows) {
        const was = leftAt.get(key)
        const index =
          was?.group === home ? Math.min(was.index, rows.length) : rows.length
        rows.splice(index, 0, after)
        bump(home, 1)
        away.delete(key)
        trim(home, after)
      } else remember(away, key, after)
    }
    keep()
    if (left && refillWaits && !actions.completing.size) {
      refillWaits = false
      refill()
    }
    const kept = Object.fromEntries(
      Object.keys(patch).map((field) => [field, before[field]]),
    )
    return () => {
      owed = true
      place(key, kept)
    }
  }

  function release() {
    if (actions.writes.queued) return
    for (const name of inRun) echo.end(name)
    inRun.clear()
  }

  // The read after a run. A toast's «Actualizar» passes its click: the day at once.
  function settle(...asked) {
    release()
    if (asked.length || owed) {
      owed = false
      refillWaits = false
      return read()
    }
    if (actions.completing.size) refillWaits = true
    else refill()
  }

  async function refill() {
    for (const group of DUE) {
      const now = section.value?.[group]
      const want = shown[group] || 0
      if (!now?.has_more || (now.rows?.length || 0) >= want) continue
      const from = actions.writes.readFrom()
      let answer
      try {
        answer = await pendientesApi('queue', {
          segment: group,
          page_length: want,
        })
      } catch {
        continue // the next read of the day fills it
      }
      if (!actions.writes.isFresh(from) || section.value?.[group] !== now)
        continue
      now.rows.splice(0, now.rows.length, ...(answer?.rows || []))
      now.has_more = Boolean(answer?.has_more)
      keep()
    }
  }

  /** A read of the day put `day` (its pendientes) on screen: each group's length from now on. */
  function readAs(day) {
    for (const group of DUE) {
      const rows = day?.[group]?.rows?.length || 0
      shown[group] = rows
      cap[group] = day?.[group]?.has_more ? rows : Infinity
    }
  }

  /** A read of the day that began before a write ended kept this section: the read after the run brings the rest. */
  function owe() {
    owed = true
    if (!actions.writes.queued) setTimeout(() => settle(), 0)
  }

  // A ticked row stays in place, checked, until it slides away.
  const rows = computed(() =>
    dueRows(section.value).map((row) =>
      actions.completing.has(rowKey(row)) ? { ...row, status: 'Closed' } : row,
    ),
  )

  return {
    actions,
    rows,
    readAs,
    owe,
  }
}

/**
 * «Continuar»'s «Asignar» (a provider's action with choices). A pick takes the
 * row off at once with «Deshacer», which holds the write while its toast
 * shows; the write goes when the toast closes, the page hides or Hoy closes.
 * A refusal brings the row back with its reason. After a run only the
 * providers it touched are read again; a pick for the worker reads the whole
 * section (their own work in it moves too).
 *   section         «Continuar» as read (a ref)
 *   paint(s, from)  puts `s` on screen as read at write generation `from` (null: one source read alone)
 *   readSection()   the whole section, read again
 *   me()            the worker's user
 *   echo            useOwnEcho()
 */
export function useAsignar({
  section,
  paint,
  readSection,
  me,
  echo,
  holdMs = 8000,
}) {
  const writes = useTapWrites({ settle })
  // The write generation the «Continuar» on screen was read at, and each
  // source read alone since.
  const from = ref(0)
  const sourceFrom = reactive(new Map())
  const held = new Map()
  const toRead = new Set()
  let wholeOwed = false

  // A row a pick took off stays off until a read that began after its write ended.
  const shown = computed(() => {
    const now = section.value
    if (!now?.available || !writes.hidden.size) return now
    const sources = (now.sources || []).map((source) => {
      const at = sourceFrom.get(source.key) ?? from.value
      const all = source.rows || []
      const rows = all.filter(
        (row) => !writes.isHidden(source.key + row.name, at),
      )
      if (rows.length === all.length) return source
      const count = Math.max(
        0,
        (source.count || 0) - (all.length - rows.length),
      )
      return { ...source, rows, count }
    })
    return { ...now, sources }
  })

  /** «Continuar» was read when `at` writes had ended: what it lacks needs no hiding any more. */
  function readAt(at) {
    from.value = at
    sourceFrom.clear()
    writes.release(at)
  }

  function pick(card, row, value, label) {
    const key = card.key + row.key
    if (held.has(key) || writes.pending.has(key)) return
    const one = { key, card, row, value }
    echo.begin(row.name)
    writes.hide(key)
    held.set(key, one)
    one.timer = setTimeout(() => send(one), holdMs)
    // The row leaves in this frame alone; its toast comes in the next one.
    nextFrame(() => {
      if (held.get(key) !== one) return
      one.toast = toast.success(t('Assigned to {0}', [label]), {
        duration: holdMs,
        action: { label: t('Undo'), onClick: () => undo(one) },
        onDismiss: () => send(one),
      })
    })
  }
  function undo(one) {
    if (held.get(one.key) !== one) return
    clearTimeout(one.timer)
    held.delete(one.key)
    writes.show(one.key)
    echo.end(one.row.name)
  }
  // `keepalive`: the page is going away, and the write must outlive it.
  function send(one, keepalive = false) {
    if (held.get(one.key) !== one) return
    clearTimeout(one.timer)
    held.delete(one.key)
    if (one.toast != null) toast.dismiss?.(one.toast)
    const { key, card, row, value } = one
    writes.pending.add(key)
    toRead.add(card.source.key)
    if (value && value === me()) wholeOwed = true
    return writes.run(async () => {
      try {
        const result = await runSourceAction(card.source, row, value, {
          keepalive,
        })
        if (result?.ok === false) refuse(key, result.message)
        else writes.leaves(key)
      } catch (error) {
        const reason = errorText(error)
        if (reason) return refuse(key, reason)
        // No answer: the provider's own read says whether it was kept.
        const now = await loadHoySource(card.source.key).catch(() => undefined)
        const source = sourceOf(now, card.source.key)
        if (
          source === undefined ||
          source?.rows?.some((each) => each.name === row.name)
        )
          refuse(key)
        else writes.leaves(key)
      } finally {
        writes.pending.delete(key)
        echo.end(row.name)
      }
    })
  }
  function refuse(key, reason = '') {
    writes.show(key)
    toast.error(reason || t('That did not go through. Try again.'))
  }
  function sendHeld(keepalive) {
    for (const one of [...held.values()]) send(one, keepalive)
  }
  const onVisibility = () =>
    document.visibilityState === 'hidden' && sendHeld(true)
  const onPageHide = () => sendHeld(true)
  onMounted(() => {
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
  })
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pagehide', onPageHide)
    sendHeld(false)
  })

  async function settle() {
    if (wholeOwed) {
      wholeOwed = false
      toRead.clear()
      return readSection()
    }
    const keys = [...toRead]
    toRead.clear()
    for (const key of keys) await readSource(key)
  }
  async function readSource(key) {
    const at = writes.readFrom()
    let answer
    try {
      answer = await loadHoySource(key)
    } catch {
      return // the screen stays; the day's next read brings it
    }
    // A pick sent meanwhile: the read after its run reads this provider again.
    if (!writes.isFresh(at)) return toRead.add(key)
    if (answer && 'source' in answer) paintSource(key, answer.source, at)
    else if (answer?.continuar) paint(answer.continuar, at)
  }
  function paintSource(key, source, at) {
    const now = section.value
    if (!now?.available) return
    const sources = now.sources || []
    const next = sources.some((each) => each.key === key)
      ? sources.flatMap((each) =>
          each.key !== key ? [each] : source ? [source] : [],
        )
      : [...sources, ...(source ? [source] : [])]
    sourceFrom.set(key, at)
    paint({ ...now, sources: next }, null)
  }

  return { writes, shown, readAt, pick }
}
