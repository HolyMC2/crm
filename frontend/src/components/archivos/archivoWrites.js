import { inject, reactive } from 'vue'
import { useTapWrites } from '@/composables/useTapWrites'
import { archivosApi } from '@/composables/useArchivos'
import { errorKind } from '@/utils/contactos'

// Archivos' writes answer at the tap: a document's set_status, link and
// classify go into the page's one ordered queue, each with the version the
// write before it left, so «Guardar datos» then «Archivar» never conflicts with
// itself. A refused write stops the document's writes queued behind it, so an
// «Archivar» never files a document whose data was not saved. The page puts a
// refused row back and reopens its document with the reason (`refuse`); the
// document's page takes it when it loads (`takeRefusal`).

export const ARCHIVO_WRITES = Symbol('archivo writes')
export const CARD = 'doco.docoutils.documents.fiscal.card'

/** Only a lost answer is checked again: no connection, or a server fault. A 4xx is the server's reasoned «no». */
export function answerLost(error) {
  const status = Number(error?.status || 0)
  return (
    errorKind(error) === 'network' ||
    (!errorKind(error) && !(status >= 400 && status < 500))
  )
}

/** The refusal of a write queued behind a refused one: it reads as that one, which already says why. */
function following(error) {
  if (!error || typeof error !== 'object') return error
  return Object.create(error, { follows: { value: error } })
}
export const followsRefusal = (error) => Boolean(error?.follows)

// Reads asked ahead (the next document of the queue, at idle), kept a minute.
const KEPT_MS = 60000
const ahead = new Map()
const aheadKey = (method, name) => `${method}\n${name}`

/** A document's read: the one asked ahead while it is fresh (a new read if that one failed), else a new one. */
export function readOnce(method, name) {
  const key = aheadKey(method, name)
  const kept = ahead.get(key)
  ahead.delete(key)
  if (kept && Date.now() - kept.at < KEPT_MS)
    return kept.read.catch(() => archivosApi(method, { name }))
  return archivosApi(method, { name })
}

/** Asks a document's read ahead, in the background; a failed one is forgotten. */
export function readAhead(method, name) {
  if (!name) return
  const key = aheadKey(method, name)
  const kept = ahead.get(key)
  if (kept && Date.now() - kept.at < KEPT_MS) return kept.read
  const entry = { read: archivosApi(method, { name }), at: Date.now() }
  entry.read.catch(() => {
    if (ahead.get(key) === entry) ahead.delete(key)
  })
  ahead.set(key, entry)
  if (ahead.size > 12) ahead.delete(ahead.keys().next().value)
  return entry.read
}

/** A write changes the document: what was read ahead of it is old. */
export function forgetAhead(name) {
  for (const key of [...ahead.keys()])
    if (key.endsWith(`\n${name}`)) ahead.delete(key)
}

/** A new supplier changes every card of its RFC («Agregar proveedor»): the cards read ahead are old. */
export function forgetCards() {
  for (const key of [...ahead.keys()])
    if (key.startsWith(`${CARD}\n`)) ahead.delete(key)
}

/**
 * The page's queue of document writes.
 *   settle()              the one quiet read after a run of writes
 *   before()              what a write waits for first (the page's file writes)
 *   reopen(name, refusal) shows a document whose write was refused after the worker left it
 */
export function useArchivoWrites({
  settle = null,
  settleMs = 800,
  before = null,
  reopen = null,
} = {}) {
  const writes = useTapWrites({ settle, settleMs })
  // the version each write left, newest last
  const versions = new Map()
  // a refused write waiting for its document's page: name → { kind, error, … }
  const refusals = reactive(new Map())
  // the last write queued for each document, settled either way
  const tails = new Map()
  // writes queued per document while some are, and the refusal that stops
  // those queued before it was known: name → { through, error }
  const turns = new Map()
  const stops = new Map()
  // documents a write outside this queue changed (a move): version unknown
  const unknown = new Set()

  function latest(name, shown = '') {
    const mine = versions.get(name) || ''
    const seen = String(shown || '')
    return mine > seen ? mine : seen
  }
  function keep(name, modified) {
    if (!modified) return
    versions.delete(name)
    versions.set(name, String(modified))
    if (versions.size > 200) versions.delete(versions.keys().next().value)
  }

  /**
   * One write of a document. `build(expected)` makes its arguments when its turn
   * comes, with the version the write before it left. A lost answer reads the
   * document once: `landed(detail)` true means the write is saved after all.
   */
  function send(name, method, build, { shown = '', landed = null } = {}) {
    forgetAhead(name)
    const turn = (turns.get(name) || 0) + 1
    turns.set(name, turn)
    const write = writes.run(async () => {
      if (before) await before()
      const stop = stops.get(name)
      if (stop && turn <= stop.through) throw following(stop.error)
      if (unknown.delete(name)) {
        const now = await archivosApi('detail', { name }).catch(() => null)
        keep(name, now?.modified)
      }
      const args = { name, ...build(latest(name, shown)) }
      try {
        const answer = await archivosApi(method, args)
        keep(name, answer?.modified)
        writes.leaves(name)
        return answer
      } catch (error) {
        if (landed && answerLost(error)) {
          const detail = await archivosApi('detail', { name }).catch(() => null)
          if (detail && landed(detail)) {
            keep(name, detail.modified)
            writes.leaves(name)
            return {
              name,
              status: detail.status,
              modified: detail.modified,
              detail,
            }
          }
        }
        stops.set(name, { through: turns.get(name), error })
        throw error
      }
    })
    const tail = write.then(
      () => {},
      () => {},
    )
    tails.set(name, tail)
    tail.then(() => {
      if (tails.get(name) !== tail) return
      tails.delete(name)
      turns.delete(name)
      stops.delete(name)
    })
    return write
  }

  /** A write outside this queue (a move, the trash) changed the document: the next write here reads its version first. */
  function changed(name) {
    forgetAhead(name)
    unknown.add(name)
    if (unknown.size > 200) unknown.delete(unknown.values().next().value)
  }

  /** Settles once every write queued so far for the document has ended. */
  function idle(name) {
    return tails.get(name) || Promise.resolve()
  }

  /** A write refused after its document's page closed: kept for it, and the page shows it again, once. */
  function refuse(name, refusal) {
    if (followsRefusal(refusal.error)) {
      // The first refusal brings the document back; what was typed comes with it.
      const first = refusals.get(name)
      if (first && refusal.values && !first.values)
        refusals.set(name, { ...first, values: refusal.values })
      return
    }
    refusals.set(name, refusal)
    reopen?.(name, refusal)
  }
  function takeRefusal(name) {
    const refusal = refusals.get(name) || null
    refusals.delete(name)
    return refusal
  }

  return {
    writes,
    latest,
    keep,
    send,
    idle,
    changed,
    refusals,
    refuse,
    takeRefusal,
  }
}

/** The page's queue, or one of its own for a document shown alone. */
export function archivoWrites() {
  return inject(ARCHIVO_WRITES, null) || useArchivoWrites()
}
