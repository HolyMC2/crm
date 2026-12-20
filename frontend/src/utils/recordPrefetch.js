import { constrainedLine } from './prefetch'
import {
  forgetKeys,
  invalidateRecords,
  memoryRecord,
  recordKey,
  saveRecord,
  storedRecord,
} from './recordCache'

// Record pages open at once. A route registers the read its page makes; then a finger
// on a row (about 100 ms before the click), a mouse resting on it, or a row on screen
// in a list starts that read, and the page takes it when it mounts instead of asking
// again. The page paints its last copy (utils/recordCache.js) while the read runs, and
// the answer replaces it.
//
//   registerRecordLoader('Producto', { id: (params) => params.item,             //
//   null: never cached load: (params) => postRead(path, args),  // the page's own read,
//   same answer doctype: (params) => ['Item', params.item], // live updates drop its
//   copy copy: (answer) => answer,                // the painted copy, actions off
//   keep: (answer) => true,                  // false: not a record to keep persist:
//   true,                           // false: this tab's memory only warm: (params) =>
//   {},                    // also started on a press (a page read) })
//
// A page read that feeds the page's parts plugs in as `warm` alone: a press starts it,
// nothing is kept here.
const loaders = new Map()
// Reads in flight or just answered, per record key.
const reads = new Map()
// A read this young is the page's fresh answer: no second request. It answers
// one page load: the page's next load (after its own write, a refusal, a
// refresh) reads again, so a copy from before a write is never handed back.
export const READ_FRESH_MS = 10_000
const MAX_READS = 40
// Rows on screen warmed after a list settles, on a good line only.
export const VISIBLE_ROWS = 3
const VISIBLE_DELAY_MS = 1500
const HOVER_DELAY_MS = 80

export function registerRecordLoader(route, loader) {
  loaders.set(route, loader)
}

export function recordLoader(route) {
  return loaders.get(route) || null
}

function keyOf(route, params) {
  const loader = loaders.get(route)
  if (!loader) return null
  try {
    return recordKey(route, loader.id(params || {}))
  } catch {
    return null
  }
}

function current(entry) {
  return (
    entry &&
    (!entry.settled || (!entry.taken && Date.now() - entry.at < READ_FRESH_MS))
  )
}

function track(key, route, params, promise) {
  const loader = loaders.get(route)
  const entry = { at: Date.now(), promise, settled: false }
  reads.set(key, entry)
  for (const old of reads.keys())
    if (reads.size > MAX_READS && old !== key) reads.delete(old)
  promise.then(
    (answer) => {
      entry.settled = true
      entry.at = Date.now()
      if (reads.get(key) !== entry) return
      if (loader.keep && !loader.keep(answer)) return forgetKeys([key])
      const [doctype, name] = loader.doctype?.(params) || []
      saveRecord(key, answer, {
        doctype,
        name,
        persist: loader.persist !== false,
      })
    },
    (error) => {
      if (reads.get(key) === entry) reads.delete(key)
      // Refused or gone: no visit paints it again. Offline keeps the copy.
      if (!error?.offline && !(error instanceof TypeError)) forgetKeys([key])
    },
  )
  return promise
}

/** Starts the record's read unless one is running or just answered. */
export function prefetchRecord(route, params) {
  try {
    loaders.get(route)?.warm?.(params)
  } catch {
    // A warm-up is a head start, never an error.
  }
  const key = keyOf(route, params)
  if (!key) return null
  const known = reads.get(key)
  if (current(known)) return known.promise
  let promise
  try {
    promise = Promise.resolve(loaders.get(route).load(params))
  } catch (error) {
    promise = Promise.reject(error)
  }
  // Taken or not, a failed prefetch never surfaces on its own.
  promise.catch(() => {})
  return track(key, route, params, promise)
}

/** The page's read of its record: the prefetch when one runs or just answered (its own `read()` when that failed), else `read()`. */
export function loadRecord(route, params, { read, paint } = {}) {
  const key = keyOf(route, params)
  if (!key) return read()
  const known = reads.get(key)
  let settled = Boolean(known?.settled && current(known))
  const promise = current(known)
    ? known.promise.catch(() => take(key, track(key, route, params, read())))
    : track(key, route, params, read())
  take(key, promise)
  if (paint && !settled) {
    promise.then(
      () => (settled = true),
      () => (settled = true),
    )
    const copy = loaders.get(route).copy || ((answer) => answer)
    const hit = memoryRecord(key)
    if (hit) paint(copy(hit.answer))
    else
      storedRecord(key).then((saved) => {
        if (saved && !settled) paint(copy(saved.answer))
      })
  }
  return promise
}

// The page took this read: its next load asks the server again.
function take(key, promise) {
  const entry = reads.get(key)
  if (entry) entry.taken = true
  return promise
}

/** The page wrote its record and painted the answer: no load hands back a read from before the write, and a revisit paints `answer` (what the page shows now) while it reads. */
export function recordWritten(route, params, answer = null) {
  const key = keyOf(route, params)
  if (!key) return
  reads.delete(key)
  if (answer == null) return
  const loader = loaders.get(route)
  const [doctype, name] = loader.doctype?.(params) || []
  saveRecord(key, answer, {
    doctype,
    name,
    persist: loader.persist !== false,
  })
}

/** The record a link opens, when its route has a loader. */
function recordOf(router, href) {
  if (!href || !href.startsWith('/crm/')) return null
  let to
  try {
    to = router.resolve(href.slice(4))
  } catch {
    return null
  }
  return to?.matched?.length ? to : null
}

function lazy(component) {
  return (
    typeof component === 'function' &&
    !('props' in component) &&
    !('__vccOpts' in component) &&
    !('displayName' in component)
  )
}

/** The page's code and its record's read, for the link under a finger. */
function warm(router, href) {
  const to = recordOf(router, href)
  if (!to || to.fullPath === router.currentRoute.value.fullPath) return
  for (const record of to.matched) {
    const component = record.components?.default
    if (lazy(component)) Promise.resolve(component()).catch(() => {})
  }
  if (loaders.has(to.name)) prefetchRecord(to.name, to.params)
}

const LINK = 'a[href], [data-record-href]'
const hrefOf = (el) =>
  el?.getAttribute('data-record-href') || el?.getAttribute('href') || ''

/** Pointer down on a row starts its read; a mouse resting on a row, or the first rows on screen once a list settles, start theirs on a good line. */
export function installRecordPrefetch(router, doc = globalThis.document) {
  if (!doc) return
  doc.addEventListener(
    'pointerdown',
    (event) => warm(router, hrefOf(event.target?.closest?.(LINK))),
    { capture: true, passive: true },
  )
  let hover = null
  doc.addEventListener(
    'pointerover',
    (event) => {
      if (event.pointerType !== 'mouse') return
      const el = event.target?.closest?.(LINK)
      clearTimeout(hover)
      if (!el || constrainedLine()) return
      hover = setTimeout(() => warm(router, hrefOf(el)), HOVER_DELAY_MS)
    },
    { capture: true, passive: true },
  )
  let visible = null
  router.afterEach?.((to) => {
    clearTimeout(visible)
    if (loaders.has(to.name)) return
    visible = setTimeout(() => warmVisible(router, doc), VISIBLE_DELAY_MS)
  })
}

function warmVisible(router, doc) {
  if (constrainedLine() || doc.visibilityState === 'hidden') return
  const height = globalThis.innerHeight || 0
  let left = VISIBLE_ROWS
  for (const el of [...doc.querySelectorAll(`main ${LINK}`)].slice(0, 60)) {
    if (!left) return
    const box = el.getBoundingClientRect()
    if (!box.height || box.bottom < 0 || box.top > height) continue
    const to = recordOf(router, hrefOf(el))
    if (!to || !loaders.has(to.name)) continue
    const key = keyOf(to.name, to.params)
    if (!key || current(reads.get(key)) || memoryRecord(key)) continue
    left--
    prefetchRecord(to.name, to.params)
  }
}

/** The socket's change announcements drop the copies they name: Frappe's `list_update` / `doc_update` for the rooms this tab is in, and Mercado's and Taller's per-reader `muelle_change`. */
export function watchRecordChanges(socket) {
  const drop = (data) => {
    if (!data?.doctype) return
    invalidateRecords(String(data.doctype), data.name ? String(data.name) : '')
    for (const [key, entry] of reads) if (entry.settled) reads.delete(key)
  }
  for (const event of ['list_update', 'doc_update', 'muelle_change'])
    socket?.on?.(event, drop)
}

/** A read for a loader: POST to a whitelisted method, the answer's `message`. */
export async function postRead(path, args = {}) {
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Frappe-Site-Name': globalThis.location?.hostname,
  }
  const token = globalThis.csrf_token
  if (token && token !== '{{ csrf_token }}')
    headers['X-Frappe-CSRF-Token'] = token
  const response = await fetch(`/api/method/${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(args),
  })
  if (!response.ok)
    throw Object.assign(new Error(path), { status: response.status })
  return (await response.json()).message
}

/** Tests: forget the reads. */
export function resetRecordPrefetch() {
  reads.clear()
}
