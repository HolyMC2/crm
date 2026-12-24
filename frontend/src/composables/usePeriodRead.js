// A page that reads one period at a time (Bonos, Pre-nómina, Carga): the name
// changes at the tap, its figures come in after, and a period already read is
// back at once while it is read again. An answer is kept under its own period,
// so no figure ever shows under another period's name.
import { computed, reactive, ref, shallowRef } from 'vue'

const iso = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10)

/** The period of `kind` whose first day is `start`, with its neighbours' first days, cut as the server does (doco `periodo.bounds`). For a week `start` is a first day the server gave, or a step from one: only the server knows on which day a shop's week begins. */
export function periodFrom(kind, start) {
  const [y, month, d] = String(start).split('-').map(Number)
  const m = month - 1
  const cut = (first, end, previous, next) => ({
    kind,
    start: iso(...first),
    end: iso(...end),
    previous: iso(...previous),
    next: iso(...next),
  })
  if (kind === 'month')
    return cut([y, m, 1], [y, m + 1, 0], [y, m - 1, 1], [y, m + 1, 1])
  if (kind === 'fortnight')
    return d <= 15
      ? cut([y, m, 1], [y, m, 15], [y, m - 1, 16], [y, m, 16])
      : cut([y, m, 16], [y, m + 1, 0], [y, m, 1], [y, m + 1, 1])
  const days = { day: 1, week: 7 }[kind]
  if (!days) return null
  return cut(
    [y, m, d],
    [y, m, d + days - 1],
    [y, m, d - days],
    [y, m, d + days],
  )
}

/**
 * `wanted`: the period in the address, `{ period, start, end }` (no `start`: today's).
 * `read(wanted)`: the server's answer; `periodOf(answer)`: its `{ kind, start, end, previous, next }`.
 */
export function usePeriodRead({
  wanted,
  read,
  periodOf = (answer) => answer.period,
}) {
  const kept = reactive(new Map())
  const firstDays = new Set() // «week|2026-12-20»: first days the server gave
  const failure = ref(null)
  const loading = ref(false)
  /** The last answer of any period: for what does not change with it (the kinds offered, the columns), never for a figure. */
  const last = shallowRef(null)
  let reads = 0

  const keyOf = ({ period, start, end }) =>
    [period, start || '', end || ''].join('|')
  const answer = computed(() => kept.get(keyOf(wanted.value)) || null)

  /** What the page names: the answer's period, or the one a step from an answer leads to. */
  const period = computed(() => {
    if (answer.value) return periodOf(answer.value)
    const { period: kind, start, end } = wanted.value
    if (end) return { kind, start, end, previous: null, next: null }
    if (!start || (kind === 'week' && !firstDays.has(start))) return null
    return periodFrom(kind, start)
  })
  /** The first day of the period before or after the one named, for the address. */
  function step(way) {
    const to = period.value?.[way]
    if (to && period.value.kind === 'week') firstDays.add(to)
    return to || null
  }

  function keep(asked, next) {
    const own = periodOf(next)
    kept.set(keyOf(asked), next)
    if (!own) return
    // Asked for as «today», it is also the period of its first day.
    if (own.kind !== 'range')
      kept.set(
        keyOf({ period: own.kind, start: own.start }),
        kept.get(keyOf(asked)),
      )
    if (own.kind === 'week')
      for (const day of [own.start, own.previous, own.next]) firstDays.add(day)
  }

  async function load() {
    const ticket = ++reads
    const asked = { ...wanted.value }
    failure.value = null
    loading.value = true
    try {
      const next = await read(asked)
      keep(asked, next)
      last.value = next
    } catch (error) {
      if (ticket === reads) failure.value = error
    } finally {
      if (ticket === reads) loading.value = false
    }
  }
  /** After a write that changes other periods too: only the one on screen stays. */
  function forgetOthers() {
    const here = answer.value
    for (const [key, value] of [...kept]) if (value !== here) kept.delete(key)
  }

  return {
    answer,
    last,
    period,
    failure,
    loading,
    load,
    step,
    forgetOthers,
    reads: () => reads,
  }
}
