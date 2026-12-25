// «Al día» at the tap (/crm/decidir): one deck over five sources. A card
// leaves in the frame of the tap and its write follows, one by one per source;
// a refusal brings it back on top with why; a lost answer is sent again as the
// same request and never read as a refusal; «Deshacer» brings the last one
// back from where it went. Reads run side by side over what the device last
// had, and never move the card the person is looking at.
import {
  computed,
  getCurrentInstance,
  onBeforeUnmount,
  reactive,
  ref,
  shallowReactive,
  shallowRef,
} from 'vue'
import { useTapWrites } from '@/composables/useTapWrites'
import {
  READS,
  readAvisos,
  readDetail,
  readToday,
  titleOf,
  unreadAvisos,
  writeFor,
} from '@/composables/alDiaFuentes'
import {
  TIPOS,
  cardOfAviso,
  cardOfDecision,
  cardOfEvento,
  cardOfHecho,
  cardOfPendiente,
  chipsOf,
  civil,
  deckFromCopy,
  deckOf,
  di as t,
  isAbout,
  minutesTo,
  stampOf,
  tallyOf,
  withoutRepeats,
} from '@/utils/alDia'
import { mesaApi, refusalOf, requestId, undoOf } from '@/utils/decidir'
import { cardDiff, cardView, stateOf } from '@/vendor/muelle-shell/contracts'
import { errorText, httpStatus } from '@/utils/errorText'
import { listKey, readCachedList, writeCachedList } from '@/utils/listCache'

/** How long «Deshacer» takes the place of the chips. */
export const UNDO_MS = 4500
/** A send waits the door's grace window: its «Deshacer» stays that long. */
export const GRACE_MS = 8000
/** A refusal or a doubt stays long enough to be read. */
export const SAID_MS = 9000
const RESEND_MS = [500, 1500]
const BUSY = [429, 502, 503, 504]
const COPY = listKey('al-dia', 'cartas')
// the copy a device keeps: the first cards of each source
const KEPT = 25
const DETAILS = 3

// No answer, or one that says nothing ran yet (the line dropped, a proxy page,
// a busy server, a twin of the same request still saving).
const twin = (error) => /sigue guard|still on its way/i.test(errorText(error))
export function resendable(error) {
  return !error?.exc_type || BUSY.includes(httpStatus(error)) || twin(error)
}
// it may have been done: a lost answer or a server fault is never a refusal
export const inDoubt = (error) => resendable(error) || httpStatus(error) >= 500

async function resend(send) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await send()
    } catch (error) {
      if (!resendable(error) || attempt >= RESEND_MS.length) throw error
      await new Promise((resolve) => setTimeout(resolve, RESEND_MS[attempt]))
    }
  }
}

/** Which sources this person has, by the shell's boot; before it, all but the owner's. */
export function deckSources(boot) {
  if (!boot?.modules)
    return { decidir: true, pendiente: true, aviso: true, agenda: true }
  const on = (key) => Boolean(boot.modules[key]?.enabled)
  return {
    decidir: on('pendientes'),
    pendiente: on('pendientes'),
    aviso: on('avisos'),
    agenda: on('agenda'),
    // only the owner reads what the rules did alone (doco autonomia)
    hizo: Boolean(boot.user?.is_admin),
  }
}

/** The deck as this device last had it (or none younger than `maxAge`). */
export const deckCopy = (maxAge) => readCachedList(COPY, undefined, maxAge)
/** The deck's copy read again without the page: Hoy's tile, and a first card that is already there when the deck opens. A source that fails leaves the copy as it was. */
export async function refreshDeckCopy(boot) {
  const on = deckSources(boot)
  const read = (tipo) => READS[tipo]({}).then((got) => got.rows)
  const [apartadas, ...lists] = await Promise.all([
    read('apartadas').catch(() => []),
    ...TIPOS.map((tipo) => (on[tipo] ? read(tipo) : [])),
  ])
  const whole = {
    ...Object.fromEntries(TIPOS.map((tipo, i) => [tipo, lists[i]])),
    apartadas,
  }
  const copy = {
    ...whole,
    ...Object.fromEntries(
      TIPOS.map((tipo, i) => [tipo, lists[i].slice(0, KEPT)]),
    ),
    total: deckFromCopy(whole).total,
  }
  writeCachedList(COPY, copy)
  return copy
}

/**
 * state()     what the deck shows: { tipo, area, kind, record, sort } (utils/alDia stateFrom)
 * sources()   which sources this person has: { decidir, pendiente, aviso, agenda, hizo }
 * first()     the card a notice opened (`?tarjeta=`), or ''
 * onBack(id, way, why)  a card is back on top: from where it went, and why when it was refused
 */
export function useAlDia({
  state = () => ({}),
  sources = () => Object.fromEntries(TIPOS.map((tipo) => [tipo, true])),
  first = () => '',
  onBack = () => {},
} = {}) {
  const rows = shallowReactive(
    Object.fromEntries(TIPOS.map((tipo) => [tipo, []])),
  )
  const kinds = shallowRef([])
  const sugeridas = shallowRef({})
  // card → until when it is off the deck, from the server's list
  const off = reactive(new Map())
  // cards this visit settled: they stay off whatever a read still brings
  const gone = reactive(new Set())
  // cards on top, whatever their order: an undone or refused one, a notice's own
  const front = ref([])
  // cards the person skipped: behind the rest of this visit
  const skipped = reactive(new Set())
  // card → { state: 'cambio' | 'editada', diff } and why it came back
  const states = reactive({})
  const notes = reactive({})
  const details = reactive({})
  const choice = reactive({})
  // source → 'reading' | 'ready' | 'failed'
  const status = reactive({})
  const problems = reactive({})
  const today = ref({ hechas: 0, regla: 0, recibos: [] })
  const now = ref(civil())
  // shallow: an entry's words change by hand (`touch`)
  const entries = shallowRef([])
  const beat = ref(0)
  const touch = () => (beat.value += 1)

  const make = {
    decidir: (row) => cardOfDecision(row, { now: now.value }),
    // a record's own deck shows its work of any day
    pendiente: (row) =>
      cardOfPendiente(row, { now: now.value, any: Boolean(state().record) }),
    aviso: (row) => cardOfAviso(row, { now: now.value }),
    agenda: (row) => cardOfEvento(row, { now: now.value, all: rows.agenda }),
    hizo: (row) => cardOfHecho(row, { now: now.value }),
  }
  const all = computed(() =>
    withoutRepeats(TIPOS.flatMap((tipo) => rows[tipo].map(make[tipo]))),
  )
  const isOff = (card) => {
    const until = off.get(card.id)
    return Boolean(until) && minutesTo(until, now.value) > 0
  }
  /** Every card that still waits, whatever the chip. */
  const waiting = computed(() =>
    all.value.filter((card) => !gone.has(card.id) && !isOff(card)),
  )
  const cards = computed(() => {
    const deck = deckOf(waiting.value, state())
    const top = front.value
      .map((id) => deck.find((card) => card.id === id))
      .filter(Boolean)
    const rest = deck.filter((card) => !front.value.includes(card.id))
    return [
      ...top,
      ...rest.filter((card) => !skipped.has(card.id)),
      ...rest.filter((card) => skipped.has(card.id)),
    ]
  })
  const chips = computed(() => chipsOf(waiting.value, state()))
  const reading = computed(() =>
    TIPOS.some((tipo) => status[tipo] === 'reading'),
  )
  // While sources still answer, what Muelle did alone waits for them: it goes last.
  const top = computed(() => {
    const card = cards.value[0] || null
    if (card && reading.value && card.tipo === 'hizo' && !state().tipo)
      return null
    return card
  })
  const ready = computed(() => Boolean(top.value) || !reading.value)
  const settled = computed(() => {
    void beat.value
    return entries.value.filter(
      (entry) =>
        !entry.stays &&
        entry.state !== 'undone' &&
        entry.state !== 'refused' &&
        isAbout(entry.card, state().record),
    )
  })
  /** 0..1: how much of this visit's deck is settled. */
  const progress = computed(() => {
    const done = settled.value.length
    return done ? done / (done + cards.value.length) : 0
  })
  const tally = computed(() => tallyOf(settled.value))
  const failed = computed(() =>
    TIPOS.filter((tipo) => status[tipo] === 'failed'),
  )

  function bringUp(id) {
    front.value = [id, ...front.value.filter((other) => other !== id)]
  }
  /** The card on top stays under the eye while new ones arrive behind it. */
  function hold() {
    if (!top.value) return
    bringUp(top.value.id)
    // what a notice opened goes first, even if its source answers last
    if (awaited && awaited !== top.value.id) bringUp(awaited)
  }
  /** «Saltar»: the card on top goes behind the rest of this visit. */
  function skip() {
    const [card, next] = cards.value
    if (!next) return
    // the last one skipped goes behind the ones skipped before it
    skipped.delete(card.id)
    skipped.add(card.id)
    front.value = front.value.filter((id) => id !== card.id)
  }

  let seq = 0
  let opened = false
  let awaited = ''
  function take(tipo, got) {
    rows[tipo] = got.rows || []
    if (tipo === 'decidir') {
      kinds.value = got.kinds || []
      sugeridas.value = got.sugeridas || {}
    }
  }
  function paintCopy() {
    if (state().record) return
    const copy = readCachedList(COPY)
    if (!copy) return
    for (const tipo of TIPOS)
      if (sources()[tipo] && Array.isArray(copy[tipo]))
        take(tipo, { rows: copy[tipo] })
    for (const row of copy.apartadas || []) off.set(row.card, row.hasta)
  }
  function saveCopy() {
    // the copy is of the whole deck: a record's own would hide the rest
    if (failed.value.length || state().record) return
    writeCachedList(COPY, {
      ...Object.fromEntries(
        TIPOS.map((tipo) => {
          const live = waiting.value.filter((card) => card.tipo === tipo)
          return [
            tipo,
            deckOf(live)
              .slice(0, KEPT)
              .map((card) => card.row),
          ]
        }),
      ),
      total: waiting.value.length,
      apartadas: [...off].map(([card, hasta]) => ({ card, hasta })),
    })
  }
  async function read(tipo, mine) {
    status[tipo] = 'reading'
    try {
      const got = await READS[tipo](state())
      if (mine !== seq) return
      hold()
      take(tipo, got)
      status[tipo] = 'ready'
      delete problems[tipo]
    } catch (error) {
      if (mine !== seq) return
      // a source this person may not read has no cards; anything else can be tried again
      const denied = [401, 403].includes(httpStatus(error))
      if (denied) rows[tipo] = []
      status[tipo] = denied ? 'ready' : 'failed'
      if (!denied) problems[tipo] = errorText(error)
    }
  }
  async function readOff(mine) {
    try {
      const got = await READS.apartadas()
      if (mine !== seq) return
      const kept = new Map(got.rows.map((row) => [row.card, row.hasta]))
      for (const id of [...off.keys()]) if (!kept.has(id)) off.delete(id)
      for (const [id, until] of kept) off.set(id, until)
    } catch {
      // the deck still works: a card put off elsewhere shows again
    }
  }
  /** Every source side by side; each paints as it answers. */
  async function load({ only = TIPOS } = {}) {
    const mine = ++seq
    now.value = civil()
    const wanted = TIPOS.filter((tipo) => sources()[tipo])
    for (const tipo of TIPOS) if (!wanted.includes(tipo)) status[tipo] = 'ready'
    // a notice opens on its own card, once
    const own = opened ? '' : first()
    opened = true
    if (own) bringUp((awaited = own))
    // what was put off is known before a card of it could show
    const put = readOff(mine)
    await Promise.all([
      put,
      ...wanted
        .filter((tipo) => only.includes(tipo) || status[tipo] !== 'ready')
        .map((tipo) => read(tipo, mine)),
    ])
    if (mine !== seq) return
    awaited = ''
    saveCopy()
    refreshToday()
  }
  async function refreshToday() {
    if (!sources().decidir) return
    try {
      today.value = (await readToday()) || today.value
    } catch {
      // «Hecho hoy» stays as it was
    }
  }
  /** Reads the details of the next cards, so each is whole when it comes up. */
  function warm(list = cards.value.slice(0, DETAILS)) {
    for (const card of list) {
      if (!card || details[card.id]) continue
      details[card.id] = {}
      readDetail(card).then(
        (got) => (details[card.id] = got),
        () => {},
      )
    }
  }

  // one queue per source: a slow one never holds another's
  const queues = Object.fromEntries(TIPOS.map((tipo) => [tipo, useTapWrites()]))
  // card → its «Deshacer» still on its way: the next write of it waits
  const undoing = new Map()
  // a decision read again and found not done keeps its request: tapped again
  // the same way, a first send still on its way is answered once
  const unanswered = {}
  let ids = 0
  const timers = new Set()
  function after(ms, run) {
    const timer = setTimeout(() => {
      timers.delete(timer)
      run()
    }, ms)
    timers.add(timer)
    return () => {
      clearTimeout(timer)
      timers.delete(timer)
    }
  }

  /** The line in the chips' place: the last tap that still has something to say, as it reads now. */
  const line = computed(() => {
    void beat.value
    const at = Date.now()
    const entry = entries.value.findLast(
      (one) =>
        one.until > at &&
        one.state !== 'undone' &&
        (one.state !== 'refused' || one.says),
    )
    return entry
      ? {
          text: entry.text,
          retry: entry.retry || null,
          undo: entry.undo ? () => undo(entry) : null,
        }
      : null
  })
  function show(entry, ms) {
    entry.until = Date.now() + ms
    touch()
    after(ms + 20, touch)
  }

  /** One action on a card: it leaves now, its write follows. → the entry */
  function act(card, way, payload = {}) {
    if (!card) return null
    let write = writeFor(card, way, payload)
    if (write.args) write = sameRequest(card, write)
    const entry = {
      id: ++ids,
      card,
      way,
      write,
      stays: Boolean(write.stays),
      state: write.hold ? 'held' : 'sending',
      text: write.text,
      until: 0,
      undo: write.stays ? null : write.hold || write.undo || write.answered,
      answer: null,
      reopen: payload.reopen || null,
      time: payload.time || null,
    }
    entries.value = [...entries.value, entry]
    // what waits its «Deshacer» goes once the person has moved on
    release(entry)
    if (!entry.stays) {
      gone.add(card.id)
      front.value = front.value.filter((id) => id !== card.id)
      delete notes[card.id]
      delete states[card.id]
    } else {
      notes[card.id] = [...(notes[card.id] || []), payload.text]
    }
    show(entry, UNDO_MS)
    if (!write.send) {
      entry.state = 'done'
      return entry
    }
    if (write.hold) entry.cancel = after(UNDO_MS, () => go(entry))
    else go(entry)
    return entry
  }
  function sameRequest(card, write) {
    const before = unanswered[card.id]
    const asked = (args) => JSON.stringify({ ...args, request_id: '' })
    if (!before || asked(before) !== asked(write.args)) return write
    return {
      ...write,
      args: before,
      send: () => mesaApi('decidir', before),
    }
  }

  /** Whatever still waits its «Deshacer» goes now, but the last one. */
  function release(but = null) {
    for (const entry of entries.value)
      if (entry !== but && entry.state === 'held') {
        entry.cancel?.()
        go(entry)
      }
  }

  function go(entry) {
    entry.state = 'sending'
    // on its way to someone else: nothing takes it back any more
    if (entry.write.hold) entry.undo = null
    touch()
    entry.sent = queues[entry.card.tipo].run(async () => {
      await undoing.get(entry.card.id)
      try {
        const answer = await resend(entry.write.send)
        delete unanswered[entry.card.id]
        answered(entry, answer)
      } catch (error) {
        // taken back already: the card is on the deck, nothing was done
        if (entry.taken && !inDoubt(error)) entry.state = 'refused'
        else if (!inDoubt(error)) refused(entry, error)
        else if (!(await readAgain(entry, error))) doubt(entry)
      }
    })
    return entry.sent
  }

  function answered(entry, answer) {
    entry.answer = answer
    const got = entry.write.answered?.(answer)
    // «Deshacer» came before the answer: it takes this back now
    if (entry.taken) {
      if (got && 'undo' in got) entry.write.undo = got.undo
      return
    }
    entry.state = 'done'
    if (entry.way === 'later') putAway(entry, answer)
    if (got) {
      entry.text = got.text || entry.text
      if ('undo' in got) entry.write.undo = got.undo
      entry.undo = entry.write.undo || null
      entry.failed = Boolean(got.failed)
      if (got.failed) show(entry, SAID_MS)
      else if (got.waits)
        show(entry, Math.max(GRACE_MS, entry.until - Date.now()))
    } else entry.undo = entry.write.undo || null
    if (entry.write.hold) entry.undo = null
    if (
      entry.card.tipo === 'decidir' &&
      ['yes', 'no'].includes(entry.way) &&
      !entry.failed
    )
      today.value = { ...today.value, hechas: today.value.hechas + 1 }
    cover(entry)
    touch()
  }

  // Off the deck until its time: then it is back, this visit or another.
  function putAway(entry, answer) {
    const { id } = entry.card
    off.set(id, answer?.hasta || stampOf(entry.time))
    gone.delete(id)
  }

  // The avisos about this same thing are read with it.
  function cover(entry) {
    const { covers } = entry.card
    if (!covers?.length || entry.stays) return
    queues.aviso.run(async () => {
      try {
        entry.covered = await readAvisos(covers)
      } catch {
        // the bell keeps them; the card is settled
      }
    })
  }

  /** The card is back on top, from where it went; `why` when it was refused. */
  function comeBack(entry, why = '') {
    const { card } = entry
    gone.delete(card.id)
    // a read in between may have dropped it already
    const list = rows[card.tipo]
    if (!list.some((row) => make[card.tipo](row)?.id === card.id))
      rows[card.tipo] = [card.row, ...list]
    bringUp(card.id)
    onBack(card.id, entry.way, why)
  }

  function refused(entry, error) {
    const { card } = entry
    const why = refusalOf(error)
    entry.undo = null
    if (card.tipo === 'decidir' && why.state === 'decidida') {
      // settled elsewhere: nothing to bring back
      entry.state = 'refused'
      entry.says = true
      entry.text = why.message
      show(entry, SAID_MS)
      return
    }
    entry.state = 'refused'
    entry.says = false
    if (entry.stays) {
      notes[card.id] = (notes[card.id] || []).slice(0, -1)
      entry.says = true
      entry.text = why.message
      show(entry, SAID_MS)
      return
    }
    if (why.state === 'cambio' && why.row) {
      changed(entry, why.row)
      return
    }
    states[card.id] = { state: 'nueva', why: why.message }
    comeBack(entry, why.message)
    entry.reopen?.(why.message)
    touch()
  }
  // the decision as it is now, back on top with what changed
  function changed(entry, row) {
    const before = entry.card
    const fresh = cardOfDecision(row, { now: now.value })
    replaceRow(before.id, row)
    states[fresh.id] = {
      state: 'cambio',
      diff: cardDiff(before.view, cardView(row, t), t),
    }
    gone.delete(before.id)
    comeBack({ ...entry, card: fresh })
    touch()
  }
  function replaceRow(id, row) {
    const list = rows.decidir
    const at = list.findIndex((other) => other.id === id)
    rows.decidir =
      at >= 0
        ? [...list.slice(0, at), row, ...list.slice(at + 1)]
        : [row, ...list]
  }

  /** A decision whose answer never came, read again: its receipt today says it was done; its card still waiting as shown says it was not. */
  async function readAgain(entry, error) {
    const { card, write } = entry
    if (card.tipo !== 'decidir' || !write.args || twin(error)) return false
    const [hoy, una] = await Promise.all([
      readToday().catch(() => null),
      mesaApi('una', { card: card.id }).then(
        (got) => ({ row: got?.row || null }),
        (failure) => ({ error: failure }),
      ),
    ])
    if (!hoy) return false
    const receipt = (hoy.recibos || []).find((r) => r.card === card.id)
    if (receipt) answered(entry, receipt)
    // «Hecho hoy» as the door counts it
    today.value = hoy
    if (receipt) return true
    if (una.error) {
      const why = refusalOf(una.error)
      if (why.state === 'bloqueada') return false
      refused(entry, una.error)
      return true
    }
    if (!una.row) return false
    if ((una.row.card?.snapshot_hash || '') !== (write.args.huella || '')) {
      entry.state = 'refused'
      changed(entry, una.row)
      return true
    }
    unanswered[card.id] = write.args
    const why = t('It was not done: {0}', [titleOf(card)])
    entry.state = 'refused'
    states[card.id] = { state: 'nueva', why }
    comeBack(entry, why)
    entry.reopen?.(why)
    touch()
    return true
  }

  // «No sabemos si se hizo» keeps the line; «Reintentar» sends the same request
  function doubt(entry) {
    entry.state = 'doubt'
    entry.undo = null
    entry.text = t('We do not know if it was done: {0}', [titleOf(entry.card)])
    entry.retry = () => {
      entry.retry = null
      entry.text = entry.write.text
      show(entry, UNDO_MS)
      return go(entry)
    }
    show(entry, 24 * 3600 * 1000)
  }

  /** The last tap that can still be taken back. */
  const undoable = computed(() => {
    void beat.value
    return (
      entries.value.findLast(
        (entry) =>
          entry.undo && ['held', 'sending', 'done'].includes(entry.state),
      ) || null
    )
  })

  /** Something said of the whole deck (a batch's task), with its own «Deshacer». */
  function say(text, takeBack = null) {
    const entry = {
      id: ++ids,
      card: { id: '', refs: [] },
      stays: true,
      state: 'done',
      text,
      until: 0,
      undo: takeBack,
      run: takeBack,
    }
    entries.value = [...entries.value, entry]
    show(entry, SAID_MS)
    return entry
  }
  async function undoSaid(entry) {
    entry.undo = null
    try {
      await entry.run()
      entry.state = 'undone'
      touch()
      await load()
    } catch (error) {
      entry.undo = entry.run
      entry.text = errorText(error)
      show(entry, SAID_MS)
    }
  }

  /** «Deshacer»: the card is back at once; its write is taken back behind it. */
  async function undo(entry = undoable.value) {
    if (!entry?.undo) return
    if (entry.run) return undoSaid(entry)
    const { card } = entry
    const wasHeld = entry.state === 'held'
    const spent = entry.undo
    entry.undo = null
    entry.taken = true
    entry.cancel?.()
    entry.state = 'undone'
    off.delete(card.id)
    comeBack(entry)
    touch()
    if (wasHeld) return
    const run = (async () => {
      await entry.sent
      // refused on its way: nothing to take back
      if (entry.state === 'refused') return
      const { undo: takeBack } = entry.write
      if (!takeBack || entry.state === 'doubt')
        return late(entry, new Error(''), null)
      try {
        // a decision's cancel is not sent twice: the second would say «ya se hizo»
        await (card.tipo === 'decidir'
          ? takeBack(entry.answer)
          : resend(() => takeBack(entry.answer)))
      } catch (error) {
        await late(entry, error, spent)
        return
      }
      if (entry.covered) unreadAvisos(entry.covered).catch(() => {})
      if (card.tipo === 'decidir') refreshToday()
    })()
    undoing.set(card.id, run)
    try {
      await run
    } finally {
      if (undoing.get(card.id) === run) undoing.delete(card.id)
    }
  }
  // «Deshacer» came too late: the card goes again and the line says how it ended
  async function late(entry, error, spent) {
    const { card } = entry
    const lost = inDoubt(error)
    gone.add(card.id)
    front.value = front.value.filter((id) => id !== card.id)
    entry.taken = false
    entry.state = 'done'
    entry.undo = lost ? spent : null
    entry.text = lost
      ? t('It could not be undone: {0}', [titleOf(card)])
      : errorText(error, t('It could not be undone. Try again.'))
    if (!lost && card.tipo === 'decidir') {
      const hoy = await readToday().catch(() => null)
      if (hoy) today.value = hoy
      const receipt = hoy?.recibos?.find(
        (r) => r.accion === entry.answer?.accion,
      )
      // «Ya salió» only when the receipt says it went
      if (receipt?.recibo)
        entry.text =
          entry.write.option?.effect === 'send' && stateOf(receipt) === 'hecha'
            ? t('It already went out: {0}', [receipt.recibo])
            : receipt.recibo
    }
    entry.failed = true
    show(entry, SAID_MS)
  }

  // «en 40 minutos», and a card whose time came, follow the clock
  const clock = setInterval(() => (now.value = civil()), 30000)
  // Leaving the page or the phone's app: nothing keeps waiting its «Deshacer».
  const hidden = () => {
    if (document.visibilityState === 'hidden') release()
    else now.value = civil()
  }
  if (typeof document !== 'undefined')
    document.addEventListener('visibilitychange', hidden)
  function stop() {
    release()
    saveCopy()
    clearInterval(clock)
    seq += 1
    for (const timer of timers) clearTimeout(timer)
    timers.clear()
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', hidden)
  }
  if (getCurrentInstance()) onBeforeUnmount(stop)

  /** «Editar» of an assistant's card: prepared again under a new id, it stays on top and waits for that id. */
  function edit(card, cambios, reopen = null) {
    states[card.id] = { state: 'editada', busy: true }
    const id = requestId()
    return queues.decidir.run(async () => {
      try {
        const got = await resend(() =>
          mesaApi('editar', { card: card.id, cambios, request_id: id }),
        )
        delete states[card.id]
        if (!got?.row) return load({ only: ['decidir'] })
        replaceRow(card.id, got.row)
        states[got.card] = { state: 'editada' }
        bringUp(got.card)
      } catch (error) {
        const why = refusalOf(error)
        states[card.id] = { state: 'nueva', why: why.message }
        reopen?.(why.message)
      }
    })
  }

  /** «Deshacer» of a receipt of today (the end of the deck): its card back on top, that one read alone. */
  async function undoReceipt(receipt) {
    const call = undoOf(receipt)
    if (!call) return
    await mesaApi(call.method, call.args)
    today.value = {
      ...today.value,
      recibos: today.value.recibos.filter((r) => r.accion !== receipt.accion),
    }
    const id = receipt.card
    if (id) {
      forget(id)
      if (!rows.decidir.some((row) => row.id === id)) {
        const found = await mesaApi('una', { card: id }).catch(() => null)
        if (found?.row) replaceRow(id, found.row)
        else await load({ only: ['decidir'] })
      }
      bringUp(id)
      onBack(id, 'yes', '')
    }
    refreshToday()
  }

  /** The door may have changed a card (an edit, a batch): off this visit's lists or back on them. */
  function forget(id) {
    gone.delete(id)
    delete states[id]
  }

  return {
    rows,
    kinds,
    sugeridas,
    waiting,
    cards,
    top,
    ready,
    reading,
    chips,
    status,
    problems,
    failed,
    states,
    notes,
    details,
    choice,
    today,
    entries,
    settled,
    progress,
    tally,
    line,
    undoable,
    gone,
    act,
    say,
    undo,
    skip,
    bringUp,
    replaceRow,
    forget,
    edit,
    undoReceipt,
    load,
    warm,
    paintCopy,
    refreshToday,
    stop,
  }
}
