// A cash bag's photos as the worker adds them: a picked photo shows at once from its copy on the
// device, is cut to 2000 px there (the kit's prepareImage) and goes up in Efectivo's queue, behind
// the step it came with. The bag's page takes the server's answer into its list. A refusal keeps
// the tile with the reason and «Reintentar»; the step it came with stays done.
import { reactive } from 'vue'
import { toast } from 'frappe-ui'
import { prepareImage } from '@/components/ui/imageFiles'
import { answered, listPhotos, serverSentence, uploadPhoto } from './efectivo'
import { custodyWrites } from './alToque'

const BAG = 'POS Cash Bag'
const LOST = 'Revisa tu conexión.'
/** The longest a photo on its way holds the custody steps after it; then it goes on alone. */
export const PHOTO_HOLD_MS = 10000

function dataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

async function sha256(file) {
  const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/** A picked photo: `local` shows it now; `content()` is the light copy the server takes, cut once so every retry sends the same bytes (the server keeps a photo once per bytes). */
export function pickedPhoto(file, { prepare = prepareImage } = {}) {
  let light = null
  const cut = () =>
    (light ||= prepare(file, { keepPng: false }).catch((error) => {
      light = null
      throw error
    }))
  const photo = {
    local: URL.createObjectURL(file),
    content: async () => dataUrl(await cut()),
    // the server names a stored photo after the first 24 hex digits of its bytes' SHA-256
    digest: async () => (await sha256(await cut())).slice(0, 24),
  }
  // cut while the worker finishes the step
  cut().catch(() => {})
  return photo
}

// Per bag, the photos this tab sent while a page of the bag may show them.
const tiles = reactive(new Map())
// Bags whose page is on screen: their tiles say what happened, other bags' refusals come as a toast.
const onScreen = new Map()
let serial = 0

/** The photos this tab sent to bag `name`: { key, local, state ('sending' | 'saved' | 'failed'), error, row, digest }. */
export const bagTiles = (name) => tiles.get(name) || []

function forget(name, tile) {
  const left = bagTiles(name).filter((t) => t !== tile)
  if (left.length) tiles.set(name, left)
  else tiles.delete(name)
  URL.revokeObjectURL(tile.local)
}

/** A bag's page is on screen until the returned function runs; then its saved tiles go (the next read lists them). */
export function showingBag(name) {
  onScreen.set(name, (onScreen.get(name) || 0) + 1)
  return () => {
    const left = (onScreen.get(name) || 1) - 1
    if (left) return onScreen.set(name, left)
    onScreen.delete(name)
    for (const tile of bagTiles(name))
      if (tile.state === 'saved') forget(name, tile)
  }
}

/** The server kept a photo whose answer was lost: the bag's list holds its bytes' name. */
async function keptRow(name, photo) {
  const digest = await photo.digest()
  const listed = (await listPhotos(BAG, name))?.photos || []
  return listed.find((row) => (row.file_name || '').includes(digest)) || null
}

async function sending(name, tile) {
  try {
    return await uploadPhoto(BAG, name, await tile.photo.content())
  } catch (error) {
    if (answered(error)) throw error
    const kept = await keptRow(name, tile.photo).catch(() => null)
    if (kept) return kept
    throw error
  }
}

/** `sent`, or nothing once `ms` have gone by while it is still on its way. */
function within(sent, ms) {
  let timer
  const waited = new Promise((resolve) => (timer = setTimeout(resolve, ms)))
  return Promise.race([sent, waited]).finally(() => clearTimeout(timer))
}

function upload(name, tile) {
  tile.state = 'sending'
  tile.error = ''
  let sent
  return custodyWrites
    .run(
      () => {
        sent = sending(name, tile)
        return within(sent, PHOTO_HOLD_MS)
      },
      { settle: false },
    )
    .then(() => sent)
    .then(
      (row) => {
        tile.row = row
        tile.state = 'saved'
        // the same photo picked twice: the server kept it once, one tile shows it
        const twin = bagTiles(name).some(
          (t) => t !== tile && t.row?.name === row?.name,
        )
        if (twin || !onScreen.has(name)) forget(name, tile)
      },
      (error) => {
        tile.state = 'failed'
        tile.error = (answered(error) && serverSentence(error)) || LOST
        if (onScreen.has(name)) return
        toast.error(
          `No se subió la foto de ${tile.seal || 'la bolsa'}: ${tile.error}`,
          {
            action: {
              label: 'Reintentar',
              onClick: () => retryPhoto(name, tile),
            },
          },
        )
      },
    )
}

/** Sends `photo` (pickedPhoto) to bag `name` behind the writes already in Efectivo's queue; its tile shows on the bag's page at once. */
export function sendPhoto(name, photo, { seal = '' } = {}) {
  if (!name || !photo) return null
  serial += 1
  const list = [...bagTiles(name)]
  list.push({
    key: `foto-${serial}`,
    local: photo.local,
    photo,
    seal,
    state: 'sending',
    error: '',
    row: null,
    // its name on the server: a read that lists it before its answer comes shows it once
    digest: '',
  })
  tiles.set(name, list)
  const tile = bagTiles(name).at(-1)
  photo.digest().then(
    (digest) => (tile.digest = digest),
    () => {},
  )
  return upload(name, tile)
}

/** «Reintentar»: the same bytes again. */
export function retryPhoto(name, tile) {
  if (tile.state !== 'failed' || !bagTiles(name).includes(tile)) return null
  return upload(name, tile)
}

/** A refused photo the worker lets go. */
export function dropPhoto(name, tile) {
  if (tile.state === 'failed') forget(name, tile)
}
