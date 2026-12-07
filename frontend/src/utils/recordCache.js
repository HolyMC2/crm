import { currentScope } from '@/composables/muelleShell'

// The last answer of each record page (a deal, a contact, a document, a
// pendiente, a product) per site, user and roles scope, so a revisit paints at
// once while the fresh read runs (utils/recordPrefetch.js). Same rules as the
// lists' copies (utils/listCache.js): 24 h, 40 records, 200k characters each,
// swept on logout (stores/session.js) and when another user or role set opens
// this browser. A copy only steers what the worker sees first: every action
// rechecks on the server, and pages keep their actions off while a copy shows.
//
// Two tiers: this tab's memory (painted in the same frame as the tap) and
// IndexedDB (survives a reload; 40 × 200k would not fit localStorage's ~5 MB,
// which the lists and the boot already share).
export const RECORD_CACHE_MAX_AGE_MS = 24 * 3600 * 1000
export const RECORD_CACHE_MAX_ENTRIES = 40
export const RECORD_CACHE_MAX_CHARS = 200_000
// Bump when the stored shape changes, so an old copy is never painted.
const VERSION = 'v1|'
export const RECORD_DB = 'muelle-records'
const META = 'meta'
const BODY = 'body'

const memory = new Map() // key → { at, json, doctype, name, scope }
let swept = ''
let saves = 0

/** The cache key of a record: scope first, so another user's key never matches. */
export function recordKey(route, id, scope = currentScope()) {
  return id ? VERSION + scope + '|' + route + '|' + id : null
}

// True when the key belongs to the scope open now.
const ours = (key, scope = currentScope()) =>
  key.startsWith(VERSION + scope + '|')

let opening = null
function db() {
  if (opening) return opening
  opening = new Promise((resolve) => {
    let request
    try {
      request = globalThis.indexedDB?.open(RECORD_DB, 1)
    } catch {
      request = null
    }
    if (!request) return resolve(null)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(META, { keyPath: 'key' })
      request.result.createObjectStore(BODY, { keyPath: 'key' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
  return opening
}

function done(request) {
  return new Promise((resolve) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
  })
}

async function store(mode, work) {
  const base = await db()
  if (!base) return null
  try {
    const tx = base.transaction([META, BODY], mode)
    const finished = new Promise((resolve) => {
      tx.oncomplete = tx.onerror = tx.onabort = resolve
    })
    const result = await work(tx.objectStore(META), tx.objectStore(BODY))
    await finished
    return result
  } catch {
    // Private mode, quota or a closed connection: the next visit waits.
    return null
  }
}

function fresh(at, now = Date.now()) {
  return typeof at === 'number' && now - at < RECORD_CACHE_MAX_AGE_MS
}

/**
 * The record's copy in this tab's memory, or null. Synchronous: a page paints
 * it in the frame it mounts.
 */
export function memoryRecord(key) {
  const hit = key && memory.get(key)
  if (!hit || !fresh(hit.at) || hit.scope !== currentScope()) return null
  try {
    return { at: hit.at, answer: JSON.parse(hit.json) }
  } catch {
    return null
  }
}

/** The record's stored copy (memory first, then IndexedDB), or null. */
export async function storedRecord(key) {
  const hit = memoryRecord(key)
  if (hit || !key) return hit
  if (!ours(key)) return null
  const saved = await store('readonly', (meta, body) =>
    Promise.all([done(meta.get(key)), done(body.get(key))]),
  )
  const [row, value] = saved || []
  if (!row || !value || !fresh(row.at) || row.scope !== currentScope())
    return null
  try {
    return { at: row.at, answer: JSON.parse(value.json) }
  } catch {
    return null
  }
}

/**
 * Keeps the record's fresh answer. `persist: false` keeps it in this tab only.
 * Past the caps the oldest copies go; copies of another scope (another user
 * or role set on this browser) go on the first save of a new scope.
 */
export function saveRecord(
  key,
  answer,
  { doctype, name, persist = true } = {},
) {
  const scope = currentScope()
  if (!key || answer == null || !ours(key, scope)) return
  let json
  try {
    json = JSON.stringify(answer)
  } catch {
    return
  }
  if (json.length > RECORD_CACHE_MAX_CHARS) return forgetKeys([key])
  const at = Date.now()
  memory.delete(key)
  memory.set(key, { at, json, doctype, name, scope })
  for (const [stored, hit] of memory)
    if (memory.size > RECORD_CACHE_MAX_ENTRIES || hit.scope !== scope)
      memory.delete(stored)
  if (!persist) return forgetStored([key])
  return store('readwrite', async (meta, body) => {
    meta.put({ key, at, scope, doctype, name })
    body.put({ key, json })
    // The first save of a scope sweeps the others; then every tenth save.
    if (swept === scope && ++saves % 10) return
    swept = scope
    await prune(meta, body, scope)
  })
}

async function prune(meta, body, scope) {
  const rows = (await done(meta.getAll())) || []
  const keep = rows
    .filter((row) => row.scope === scope && fresh(row.at))
    .sort((a, b) => b.at - a.at)
    .slice(0, RECORD_CACHE_MAX_ENTRIES)
    .map((row) => row.key)
  for (const row of rows)
    if (!keep.includes(row.key)) {
      meta.delete(row.key)
      body.delete(row.key)
    }
}

function forgetStored(keys) {
  return store('readwrite', (meta, body) => {
    for (const key of keys) {
      meta.delete(key)
      body.delete(key)
    }
  })
}

/** Forgets these copies (the server refused the record, or it is too big). */
export function forgetKeys(keys) {
  for (const key of keys) memory.delete(key)
  return forgetStored(keys)
}

/**
 * A record changed (a live update): its copies go, so no visit paints what is
 * known to be old. Without `name`, every copy of the doctype goes.
 */
export async function invalidateRecords(doctype, name) {
  if (!doctype) return
  const hit = (row) => row.doctype === doctype && (!name || row.name === name)
  for (const [key, row] of memory) if (hit(row)) memory.delete(key)
  await store('readwrite', async (meta, body) => {
    for (const row of (await done(meta.getAll())) || [])
      if (hit(row)) {
        meta.delete(row.key)
        body.delete(row.key)
      }
  })
}

/** Logout: every copy goes, whoever saved it. */
export function clearRecordCache() {
  memory.clear()
  swept = ''
  saves = 0
  const closing = opening
  opening = null
  // Logout waits for it, never for long: a stuck database cannot hold it.
  const late = new Promise((resolve) => setTimeout(resolve, 1000))
  return Promise.race([late, drop(closing)])
}

function drop(closing) {
  return Promise.resolve(closing)
    .then((base) => base?.close())
    .catch(() => {})
    .then(
      () =>
        new Promise((resolve) => {
          try {
            const request = globalThis.indexedDB?.deleteDatabase(RECORD_DB)
            if (!request) return resolve()
            request.onsuccess =
              request.onerror =
              request.onblocked =
                () => resolve()
          } catch {
            resolve()
          }
        }),
    )
}

/** Tests: drop the tab's memory and the open connection. */
export function resetRecordMemory() {
  memory.clear()
  swept = ''
  opening = null
}
