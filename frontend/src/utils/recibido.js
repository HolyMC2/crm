// What «Compartir › Muelle» brought in, on this device: public/recibido-sw.js
// writes each share to IndexedDB, and this module is how a page reads it.
// A share is {id, at, owner, own, person, text, files: [{name, type, size, row,
// blob}], refused: [{name, why}]}. It belongs to whoever opened it with its key,
// and to nobody else who signs in on the same phone. The page adds:
// - `desk`: what the person had chosen on «Recibido», for when they come back;
// - `post` {name, title}: it became a publication of Redes. It stays while its
//   `clip` (the name of the upload) goes up, and keeps in `kept` what was
//   written on that publication and not saved.
// The bytes of a file are a row apart, named by `row` (the worker says why).
import { ref } from 'vue'

export const DB = 'muelle-recibido'
export const STORE = 'compartidos'
export const UNCLAIMED_MS = 60 * 60 * 1000
export const KEEP_MS = 24 * 60 * 60 * 1000
export const CLIP_MS = 7 * 24 * 60 * 60 * 1000

/** Goes up with every change, for whoever shows what waits. */
export const changes = ref(0)

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () =>
      request.result.createObjectStore(STORE, { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

const light = (share) => ({
  ...share,
  files: share.files.map(({ blob, ...file }) =>
    file.row ? file : { ...file, blob },
  ),
})

/**
 * One transaction over every share. `work(shares)` answers {put, drop, answer}:
 * the shares that change, the ids that go, and what the caller gets. The bytes
 * no share names any more go with them.
 */
async function within(mode, work) {
  const db = await open()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const store = tx.objectStore(STORE)
      let answer
      tx.oncomplete = () => resolve(answer)
      tx.onerror = tx.onabort = () => reject(tx.error)
      const all = store.getAll()
      all.onsuccess = () => {
        const bytes = new Map()
        for (const row of all.result) if (row.part) bytes.set(row.id, row.blob)
        const shares = all.result
          .filter((row) => !row.part)
          .map((share) => ({
            ...share,
            files: share.files
              .map((file) =>
                file.row ? { ...file, blob: bytes.get(file.row) } : file,
              )
              .filter((file) => file.blob),
          }))
        const { put = [], drop = [], answer: said } = work(shares)
        answer = said
        if (mode === 'readonly') return
        for (const share of put) store.put(light(share))
        for (const id of drop) store.delete(id)
        const left = new Map(shares.map((share) => [share.id, share]))
        for (const share of put) left.set(share.id, share)
        for (const id of drop) left.delete(id)
        const named = new Set(
          [...left.values()].flatMap(({ files }) => files.map((f) => f.row)),
        )
        for (const id of bytes.keys()) if (!named.has(id)) store.delete(id)
      }
    })
  } finally {
    db.close()
    if (mode === 'readwrite') changes.value += 1
  }
}

const all = () => within('readonly', (shares) => ({ answer: shares }))
export const forget = (id) => within('readwrite', () => ({ drop: [id] }))

// Made by this person, and no other site could have planted it: it needs no key.
const madeBy = (share, user) =>
  !share.owner && share.own && share.person === user

function expired(share, now) {
  const somebodys = share.owner || (share.own && share.person)
  const life = share.clip ? CLIP_MS : somebodys ? KEEP_MS : UNCLAIMED_MS
  return now - share.at > life
}

/** Deletes what nobody placed in a day, and what nobody claimed in an hour. */
export const sweep = (now = Date.now()) =>
  within('readwrite', (shares) => ({
    drop: shares.filter((share) => expired(share, now)).map(({ id }) => id),
  }))

/**
 * The share its key opens, now this person's: {share}, or {lost} with why it
 * is not here: 'gone' (placed, too old, never kept) or 'other' (another person
 * of this phone shared it; it is deleted, not shown).
 */
export function claim(id, user, now = Date.now()) {
  return within('readwrite', (shares) => {
    const share = user && shares.find((one) => one.id === id)
    if (!share || expired(share, now)) return { answer: { lost: 'gone' } }
    if (share.owner)
      return { answer: share.owner === user ? { share } : { lost: 'gone' } }
    if (share.person && share.person !== user)
      return { drop: [id], answer: { lost: 'other' } }
    share.owner = user
    return { put: [share], answer: { share } }
  })
}

async function ofPerson(user, now) {
  if (!user) return []
  return (await all())
    .filter((share) => share.owner === user || madeBy(share, user))
    .filter((share) => !expired(share, now))
    .sort((a, b) => b.at - a.at)
}

/** This person's shares that wait for a place, the newest first. */
export const mine = async (user, now = Date.now()) =>
  (await ofPerson(user, now)).filter((share) => !share.post)

/** The publications this person's shares became, while something of them is on this phone. */
export const posts = async (user, now = Date.now()) =>
  (await ofPerson(user, now)).filter((share) => share.post)

/** Writes `values` on a share that is still here. */
export const note = (id, values) =>
  within('readwrite', (shares) => {
    const share = shares.find((one) => one.id === id)
    return share ? { put: [{ ...share, ...values }] } : {}
  })

/** What is left of a share once `files` and its text went to a place, or null. */
function without(share, { files = [], text = false } = {}) {
  const left = {
    ...share,
    desk: undefined,
    files: share.files.filter((file) => !files.includes(file)),
    text: text ? '' : share.text,
  }
  // The words that came with a photo are its caption: they go with the last one.
  const empty = !left.files.length && (!left.text || share.files.length > 0)
  return empty ? null : left
}

/** Takes what was placed out of a share, and the share with its last piece. */
export async function placed(share, gone) {
  const left = without(share, gone)
  await within('readwrite', () =>
    left ? { put: [left] } : { drop: [share.id] },
  )
  return left
}

/** What was placed is the publication `post` now: its clip stays here until it is up. */
export async function posted(share, files, { post, clip = '' }) {
  const left = without(share, { files, text: true })
  const record = {
    ...share,
    id: crypto.randomUUID(),
    at: Date.now(),
    text: '',
    refused: [],
    desk: undefined,
    files: clip ? files.filter(isVideo) : [],
    clip,
    post,
  }
  await within('readwrite', () =>
    left ? { put: [left, record] } : { put: [record], drop: [share.id] },
  )
  return record
}

/** The clip got there, or no longer goes: its bytes leave the phone. */
export const clipDone = (id) => note(id, { clip: '', files: [] })

export const isImage = (file) => file.type.startsWith('image/')
export const isVideo = (file) => file.type.startsWith('video/')

/** The File a placement uploads: the bytes the worker kept, under their type. */
export function asFile({ blob, name, type }) {
  return new File([blob], name, { type })
}
