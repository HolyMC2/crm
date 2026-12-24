// What «Compartir › Muelle» brought in, on this device: public/recibido-sw.js
// writes each share to IndexedDB, and this module is how a page reads it.
// A share is {id, at, owner, person, text, files: [{name, type, size, blob}],
// refused: [{name, why}]}. It belongs to whoever opened it with its key, and to
// nobody else who signs in on the same phone.
export const DB = 'muelle-recibido'
export const STORE = 'compartidos'
export const UNCLAIMED_MS = 60 * 60 * 1000
export const KEEP_MS = 24 * 60 * 60 * 1000

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () =>
      request.result.createObjectStore(STORE, { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** Runs `work(store)` in one transaction and answers its request's result. */
async function within(mode, work) {
  const db = await open()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const request = work(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(request?.result)
      tx.onerror = tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

const all = () => within('readonly', (store) => store.getAll())
const put = (share) => within('readwrite', (store) => store.put(share))
export const forget = (id) => within('readwrite', (store) => store.delete(id))

function expired(share, now) {
  const age = now - share.at
  return age > KEEP_MS || (!share.owner && age > UNCLAIMED_MS)
}

/** Deletes what nobody placed in a day, and what nobody claimed in an hour. */
export async function sweep(now = Date.now()) {
  for (const share of await all())
    if (expired(share, now)) await forget(share.id)
}

/**
 * The share its key opens, now this person's: {share}, or {lost} with why it
 * is not here: 'gone' (placed, too old, never kept) or 'other' (another person
 * of this phone shared it; it is deleted, not shown).
 */
export async function claim(id, user, now = Date.now()) {
  const share = user && (await all()).find((one) => one.id === id)
  if (!share || expired(share, now)) return { lost: 'gone' }
  if (share.owner) return share.owner === user ? { share } : { lost: 'gone' }
  if (share.person && share.person !== user) {
    await forget(id)
    return { lost: 'other' }
  }
  share.owner = user
  await put(share)
  return { share }
}

/** This person's shares that wait for a place, the newest first. */
export async function mine(user, now = Date.now()) {
  if (!user) return []
  return (await all())
    .filter((share) => share.owner === user && !expired(share, now))
    .sort((a, b) => b.at - a.at)
}

/** Takes what was placed out of a share, and the share with its last piece. */
export async function placed(share, { files = [], text = false } = {}) {
  const left = {
    ...share,
    files: share.files.filter((file) => !files.includes(file)),
    text: text ? '' : share.text,
  }
  // The words that came with a photo are its caption: they go with the last one.
  const empty = !left.files.length && (!left.text || share.files.length > 0)
  if (empty) await forget(share.id)
  else await put(left)
  return empty ? null : left
}

/** The File a placement uploads: the bytes the worker kept, under their type. */
export function asFile({ blob, name, type }) {
  return new File([blob], name, { type })
}
