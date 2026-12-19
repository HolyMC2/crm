// Efectivo's steps answer at the tap (steps.js is the catalog of steps): the one queue every
// custody instruction of these pages waits in, what a step shows from the tap until the read
// after its run (its mark), and how marks and overlapping reads fold into what is on screen.
// A step with `tap(values, ctx)` closes its sheet at once and paints its mark; `answered(result,
// values, ctx)` says what the server's answer shows until that read. «Autorizar» has no `tap`:
// its sheet waits for the server, which is never asked twice.
import { onScopeDispose, reactive, shallowRef } from 'vue'
import { toast } from 'frappe-ui'
import { answered, errorText } from './efectivo'
import { useTapWrites } from '@/composables/useTapWrites'

/** Steps taken close together share the read after them. */
export const SETTLE_MS = 800
/** A lost answer is sent again with the same request ID after these waits: the server replays what it kept. */
export const RESEND_MS = [1000, 3000]
/** A save of this worker's arriving this long after a step here is its own echo. */
const OWN_ECHO_MS = 3000

const settlers = new Set()
// Steps whose page closed before any answer came: the next Efectivo page that reads takes
// them, paints their mark and asks them once more with the same request ID.
const orphans = []
/** Every custody instruction of Efectivo's pages, one after another in the order the worker took them. */
export const custodyWrites = useTapWrites({
  settle: () => {
    for (const read of settlers) read()
  },
  settleMs: SETTLE_MS,
})
let lastWrite = 0
/** While a step is on its way (and a moment after), this worker's own saves are this tab's echo. */
export const ownEcho = () =>
  custodyWrites.queued > 0 || Date.now() - lastWrite < OWN_ECHO_MS

/** The server's sentence for the worker; `lost`: the server never answered, so the request ID stays for the resend. */
export function sentence(error) {
  return Object.assign(new Error(errorText(error), { cause: error }), {
    lost: !answered(error),
  })
}

async function resending(send, waits = RESEND_MS) {
  for (let tries = 0; ; tries++) {
    try {
      return await send()
    } catch (error) {
      if (!error?.lost || tries >= waits.length) throw error
      await new Promise((resolve) => setTimeout(resolve, waits[tries]))
    }
  }
}

// A row added at the tap keeps its key once the server names it: no row swap when the read lists it.
const rowKeys = new Map()
/** The key of a bag's row in a list. */
export const rowKey = (bag) => bag.key || rowKeys.get(bag.name) || bag.name

let taps = 0
const stepName = (s) =>
  s.props.title || (s.props.stage === 'salir' ? 'Al banco' : 'Ficha del banco')

function orphan(job) {
  orphans.push(job)
  // an Efectivo page on screen reads now and asks it after that read
  const [page] = settlers
  page?.()
}

/** A page's custody steps: the sheet on screen (`step`), what each step taken at the tap shows until the read after it (`marks`), and the page's read after a run (`settle(safes)`, the safes the run touched). */
export function useCustodySteps({
  settle = () => {},
  settleMs = SETTLE_MS,
  me = () => '',
} = {}) {
  const step = shallowRef(null)
  const marks = reactive(new Map())
  // Steps to open once the sheet on screen closes: a refused one first, then the next of a run.
  const queued = []
  // Steps whose answer was lost even after the resends: asked once more after the read that
  // follows them, with the same request ID, so one the server kept closes by its replay.
  const unanswered = []
  let gone = false
  const read = () => {
    unanswered.push(...adopt())
    return Promise.resolve(
      settle([...new Set([...marks.values()].flatMap((m) => m.scope || []))]),
    ).finally(askAgain)
  }
  settlers.add(read)
  onScopeDispose(() => {
    gone = true
    settlers.delete(read)
    askAgain()
  })
  function askAgain() {
    for (const job of unanswered.splice(0)) send(job, true)
  }
  /** What a closed page left unanswered, taken by this one: its mark shows here while it is asked. */
  function adopt() {
    return orphans.splice(0).map((job) => {
      marks.set(job.id, { ...job.mark, ended: undefined })
      return { ...job, adopted: true }
    })
  }

  function open(next) {
    step.value = next
  }
  function close() {
    if (!step.value) return
    step.value = null
    const next = queued.shift()
    if (next) setTimeout(() => (step.value ? queued.unshift(next) : open(next)))
  }
  /** Opens `next` now, or once the sheet on screen has closed (`first`: before the others waiting). */
  function later(next, first = false) {
    if (!step.value) open(next)
    else if (first) queued.unshift(next)
    else queued.push(next)
  }
  function ended(id, mark) {
    if (mark) marks.set(id, { ...mark, ended: custodyWrites.readFrom() })
    else if (marks.has(id)) marks.get(id).ended = custodyWrites.readFrom()
  }

  /** The worker confirmed a step. One that answers at the tap paints its pending state and lets the sheet close now; `refused(kept)` takes a refusal instead of reopening the sheet (a card on the page). */
  function take(s, values, { refused } = {}) {
    const ctx = { me: me() }
    if (!s.tap) return served(s, values, ctx)
    const mark = s.tap(values, ctx)
    const job = { id: ++taps, s, values, mark, ctx: { ...ctx, row: mark.row } }
    marks.set(job.id, mark)
    if (s.then) later(s.then)
    send({ ...job, refused })
    return Promise.resolve({ taken: true })
  }

  /** `last`: the time after the read; an answer lost then reopens the step. */
  function send(job, last = false) {
    const { id, s, values, ctx, refused } = job
    custodyWrites
      .run(
        () => (last ? s.submit(values) : resending(() => s.submit(values))),
        { settleMs: s.settleMs ?? settleMs },
      )
      .then(
        (answer) => {
          lastWrite = Date.now()
          if (answer?.toast) toast.success(answer.toast)
          const shown = s.answered?.(answer, values, ctx)
          for (const row of shown?.newBags || [])
            if (row.key && row.name) rowKeys.set(row.name, row.key)
          ended(id, shown)
        },
        (error) => {
          lastWrite = Date.now()
          const lost = error?.lost
          // Still no answer: the row stays pending until the read, then the step is asked again.
          if (lost && !last && !gone) {
            ended(id)
            unanswered.push(job)
            return
          }
          marks.delete(id)
          // The page closed first: whether the server kept it is unknown until it is asked again.
          if (lost && gone && !job.adopted) return orphan(job)
          const kept = { values, problem: errorText(error) }
          // No sheet of this step is on screen to take it again with its request ID.
          if (gone || job.adopted)
            toast.error(
              lost
                ? `Sin respuesta a «${stepName(s)}»: revisa en Efectivo si quedó antes de repetirlo.`
                : `No se guardó «${stepName(s)}»: ${kept.problem}`,
            )
          else if (refused) refused(kept)
          else later({ ...s, then: null, kept }, true)
        },
      )
  }

  async function served(s, values, ctx) {
    const answer = await custodyWrites.run(() => s.submit(values), { settleMs })
    lastWrite = Date.now()
    const mark = s.answered?.(answer, values, ctx)
    if (mark) ended(++taps, mark)
    return answer
  }

  /** A read that started at `from` is on screen: what it shows replaces the marks of the steps that had ended. */
  function painted(from) {
    for (const [id, mark] of marks)
      if (mark.ended !== undefined && mark.ended <= from) marks.delete(id)
    if (!gone) for (const job of adopt()) send(job, true)
  }

  return { step, marks, open, close, later, take, painted }
}

// A mark: `scope`, the safes the read takes; `hide`, what no longer waits on the worker
// (waitingKey); `bags`, `counts`, `transfers`, a row's pending label (`pending`) or the state
// the answer gave; `newBags`, `newCounts`, rows the step adds; `fund`, money coming in.

/** The key a mark hides a Te toca entry by (safe.waiting rows and authorizations). */
export function waitingKey(w) {
  if (w.kind === 'trip')
    return w.action === 'bank_trip' ? 'trip' : `slip:${w.name}`
  return `${w.kind}:${w.name}`
}

/** The home read's safes with the marks of the steps on their way. */
export function withMarks(safes, marks) {
  const list = [...marks]
  if (!list.length) return safes
  return safes.map((safe) => {
    const mine = list.filter((m) => m.scope?.includes(safe.safe))
    if (!mine.length) return safe
    const hide = new Set(mine.flatMap((m) => m.hide || []))
    const merged = (key) => Object.assign({}, ...mine.map((m) => m[key] || {}))
    const bags = merged('bags')
    const counts = merged('counts')
    const transfers = merged('transfers')
    const has = new Set((safe.bags || []).map((b) => b.name))
    const hasCount = new Set((safe.counts || []).map((c) => c.name))
    const marked = (rows, by) =>
      (rows || []).map((row) =>
        by[row.name] ? { ...row, ...by[row.name] } : row,
      )
    const hidden = (w) =>
      hide.has(waitingKey(w)) ||
      (w.kind === 'trip' && (w.bags || []).some((b) => hide.has(`bag:${b}`)))
    // what a step adds goes first, the latest on top, as the read lists them
    const latest = [...mine].reverse()
    return {
      ...safe,
      bags: [
        ...latest
          .flatMap((m) => m.newBags || [])
          .filter((b) => !has.has(b.name)),
        ...marked(safe.bags, bags),
      ],
      counts: [
        ...latest
          .flatMap((m) => m.newCounts || [])
          .filter((c) => !hasCount.has(c.name)),
        ...marked(safe.counts, counts),
      ],
      transfers: marked(safe.transfers, transfers),
      waiting: (safe.waiting || []).filter((w) => !hidden(w)),
      funding: mine.reduce((n, m) => n + (m.fund || 0), 0),
    }
  })
}

/** What the marks hide outside the safes (the authorizations a worker signed). */
export const hiddenKeys = (marks) =>
  new Set([...marks].flatMap((m) => m.hide || []))

/** One bag with what the steps on their way show of it. */
export function markedBag(bag, marks) {
  if (!bag) return bag
  const rows = [...marks].map((m) => m.bags?.[bag.name]).filter(Boolean)
  return rows.length ? Object.assign({}, bag, ...rows) : bag
}

/** The home on screen from reads that overlap (a teammate's change reads every safe, a run of steps the safes it touched): `fold(before, answer, n)` gives each safe, and the authorizations, from the newest read `n` that brought them. */
export function homeReads() {
  const at = new Map()
  let restAt = 0
  return function fold(before, answer, n) {
    const scoped =
      before && Array.isArray(answer?.scoped) ? new Set(answer.scoped) : null
    const fresh = new Map((answer?.safes || []).map((s) => [s.safe, s]))
    const shown = new Map((before?.safes || []).map((s) => [s.safe, s]))
    // a read that started after this one already brought the safe
    const take = (s) =>
      (at.get(s.safe) || 0) > n && shown.has(s.safe) ? shown.get(s.safe) : s
    const safes = scoped
      ? (before?.safes || [])
          .filter((s) => !scoped.has(s.safe) || fresh.has(s.safe))
          .map((s) => (scoped.has(s.safe) ? take(fresh.get(s.safe)) : s))
      : (answer?.safes || []).map(take)
    for (const safe of scoped || fresh.keys())
      at.set(safe, Math.max(at.get(safe) || 0, n))
    const rest = restAt <= n
    if (rest) restAt = n
    return {
      ...(scoped ? before : answer),
      safes,
      authorizations: rest
        ? answer?.authorizations || []
        : before?.authorizations || [],
      people: { ...before?.people, ...answer?.people },
      user: answer?.user || before?.user,
    }
  }
}
