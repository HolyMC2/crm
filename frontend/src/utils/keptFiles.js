// Photos, voice notes and files that wait for signal beside their message
// (composables/outbox.js): kept in IndexedDB by the message's id, since they do not
// fit localStorage. The message goes, its file goes.
import { reactive } from 'vue'

const DATABASE = 'muelle-outbox'
const STORE = 'files'
/** A heavier file is sent as it was before: now, or not at all. */
export const KEEP_MAX = 25 * 1024 * 1024

let opening = null
function db() {
  return (opening ||= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = request.onblocked = () => reject(request.error)
  }).catch((error) => {
    opening = null
    throw error
  }))
}

async function run(mode, work) {
  const tx = (await db()).transaction(STORE, mode)
  const request = work(tx.objectStore(STORE))
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(request.result)
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
}

/** True once the file is on this device under `id`. */
export async function keepFile(id, file) {
  if (!file || file.size > KEEP_MAX) return false
  try {
    await run('readwrite', (store) => store.put(file, id))
    return true
  } catch {
    return false // private mode or no room
  }
}

/** The file kept under `id`, or null. */
export async function keptFile(id) {
  try {
    return (await run('readonly', (store) => store.get(id))) || null
  } catch {
    return null
  }
}

export function dropFile(id) {
  if (urls[id]) URL.revokeObjectURL(urls[id])
  delete urls[id]
  asked.delete(id)
  return run('readwrite', (store) => store.delete(id)).catch(() => {})
}

/** Files whose message is gone (a tab closed between the two) leave this device. */
export async function dropFilesBut(ids) {
  try {
    const kept = await run('readonly', (store) => store.getAllKeys())
    for (const id of kept) if (!ids.has(id)) dropFile(id)
  } catch {
    // nothing readable: nothing to free
  }
}

const urls = reactive({})
const asked = new Set()
/** The kept file as an address this page can show: '' until it is read. */
export function keptUrl(id) {
  if (!asked.has(id)) {
    asked.add(id)
    keptFile(id).then((file) => {
      if (file && asked.has(id)) urls[id] = URL.createObjectURL(file)
    })
  }
  return urls[id] || ''
}
