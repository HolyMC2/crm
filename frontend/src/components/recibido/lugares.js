// Where a share can go: the places this business has and this person may use,
// which one is likely, and the calls that put it there. Every call is the one
// the place's own screen makes, with the person's session and CSRF token; the
// server decides again.
import { call } from 'frappe-ui'
import { prepareImage } from '@/components/ui/imageFiles'
import { classifyScan, fileToRecord } from '@/components/captura/scanApi'
import {
  MAX_PAGES,
  makePage,
  pageBudget,
  pagesToPdf,
  scanName,
} from '@/components/captura/scanPages'
import { archivosApi, readBase64, uploadName } from '@/composables/useArchivos'
import { asFile, isImage, isVideo } from '@/utils/recibido'

const still = (file) => !isVideo(file)
const PLACES = [
  // key, icon, the files it takes, whether it takes a text alone
  ['orden', 'lucide-wrench', isImage],
  [
    'pago',
    'lucide-badge-check',
    (file) => still(file) && file.type !== 'application/xml',
  ],
  ['gasto', 'lucide-receipt', still],
  ['contacto', 'lucide-user', still, true],
  ['chat', 'lucide-message-circle', () => true, true],
  ['publicacion', 'lucide-images', (f) => isImage(f) || isVideo(f), true],
  ['archivos', 'lucide-folder', still],
  ['asistente', 'lucide-sparkles', still, true],
]

/** Of `files`, the ones this place takes. */
export function filesFor(key, files) {
  const [, , fits] = PLACES.find(([place]) => place === key) || []
  return fits ? files.filter(fits) : []
}

/** The place's name on its chip. */
export function placeLabel(key) {
  return {
    orden: __('Repair order', null, 'Recibido'),
    pago: __('Customer payment', null, 'Recibido'),
    gasto: __('Expense or purchase', null, 'Recibido'),
    contacto: __('Contact', null, 'Recibido'),
    chat: __('Chat', null, 'Recibido'),
    publicacion: __('Post', null, 'Recibido'),
    archivos: __('Archivos', null, 'Recibido'),
    asistente: __('Muelle', null, 'Recibido'),
  }[key]
}

/** The places for this share, out of the ones `can` allows, in a fixed order. */
export function placesFor(share, can) {
  return PLACES.filter(
    ([key, , fits, words]) =>
      can[key] && (share.files.length ? share.files.some(fits) : words),
  ).map(([value, icon]) => ({ value, icon, label: placeLabel(value) }))
}

const KIND_PLACE = {
  transferencia: ['pago', 'gasto'],
  factura_proveedor: ['gasto'],
  ticket: ['gasto'],
  cotizacion_proveedor: ['gasto'],
  orden_compra_cliente: ['gasto'],
  identificacion: ['contacto'],
  comprobante_domicilio: ['contacto'],
}

/** Whether somebody should look at the paper before a place is proposed. */
export function worthReading({ files }) {
  return files.length === 1 && !isVideo(files[0])
}

/**
 * The likely place, or '' while it is not known. `guess` is the classifier's
 * answer ({kind}), null before it, {} when it could not tell.
 */
export function likelyPlace(share, places, guess) {
  const has = (key) => places.some((place) => place.value === key)
  const first = (...keys) => keys.find(has) || places[0]?.value || ''
  if (!share.files.length) return first('chat', 'asistente')
  if (share.files.some((file) => file.type === 'application/xml'))
    return first('gasto', 'archivos')
  if (share.files.some(isVideo)) return first('publicacion', 'chat')
  if (worthReading(share) && !guess) return ''
  if (guess?.kind) return first(...(KIND_PLACE[guess.kind] || []), 'archivos')
  // A picture that is no paper is a device; a paper nobody could read waits.
  return share.files.every(isImage)
    ? first('orden', 'publicacion', 'chat', 'archivos')
    : first('archivos')
}

/** One file for the reader: the paper as it came, or its photos as one PDF. */
export async function asDocument(files) {
  const images = files.filter(isImage).slice(0, MAX_PAGES)
  if (images.length !== files.length || images.length === 1) {
    const file = asFile(files[0])
    return isImage(file) ? prepareImage(file, { keepPng: false }) : file
  }
  const pages = []
  for (const image of images) {
    const bitmap = await createImageBitmap(image.blob)
    try {
      const page = await makePage(bitmap, {
        crop: false,
        maxBytes: pageBudget(images.length),
      })
      URL.revokeObjectURL(page.url)
      pages.push({
        bytes: new Uint8Array(await page.blob.arrayBuffer()),
        width: page.width,
        height: page.height,
      })
    } finally {
      bitmap.close?.()
    }
  }
  return new File([pagesToPdf(pages)], scanName(new Date(), 'pdf'), {
    type: 'application/pdf',
  })
}

/** «¿Qué es?», by the reader the document camera uses. */
export async function readPaper(files) {
  return classifyScan(await asDocument(files))
}

/** Frappe's own upload; with no `doctype` the file belongs to nobody yet. */
export async function upload(file, { doctype, name, isPrivate = true } = {}) {
  const form = new FormData()
  form.append('file', file, file.name)
  form.append('is_private', isPrivate ? '1' : '0')
  if (doctype) {
    form.append('doctype', doctype)
    form.append('docname', name)
  }
  let response
  try {
    response = await fetch('/api/method/upload_file', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'X-Frappe-CSRF-Token': window.csrf_token || '',
      },
      body: form,
    })
  } catch {
    const error = new Error('upload_file')
    error.messages = [
      __(
        'No signal: it stays here. Try again when it is back.',
        null,
        'Recibido',
      ),
    ]
    throw error
  }
  const answer = await response.json().catch(() => ({}))
  if (response.ok && answer.message?.file_url) return answer.message.file_url
  const error = new Error('upload_file')
  error.messages = [
    response.status === 413
      ? __('This file is too heavy for this site.', null, 'Recibido')
      : __('The file did not go up. Try again.', null, 'Recibido'),
  ]
  throw error
}

/** The file as it goes up: a photo made smaller, anything else as it came. */
export const light = (file) =>
  isImage(file) ? prepareImage(asFile(file), { keepPng: false }) : asFile(file)

// Taller's own photo steps (its PhotoUploader): the file on the order, private,
// then the photo. The share's id makes a repeat answer the photo it already is.
const sent = new Map()
export async function toOrder(share, file, order) {
  const key = `${share.id}:${file.name}:${file.size}:${order.name}`
  if (!sent.has(key))
    sent.set(
      key,
      await upload(await light(file), {
        doctype: 'Repair Order',
        name: order.name,
      }),
    )
  await call('taller.api.orders.attach_photo', {
    repair_order: order.name,
    file_url: sent.get(key),
    client_uuid: key.slice(0, 140),
    photo_type: 'General',
  })
  sent.delete(key)
}

export async function toContact(share, file, contact) {
  return fileToRecord({
    doctype: contact.doctype,
    name: contact.name,
    blob: await light(file),
    requestId: `${share.id}:${file.name}:${file.size}`,
  })
}

export function noteOnContact(share, text, contact) {
  return call('crm.api.documentos.comment', {
    doctype: contact.doctype,
    name: contact.name,
    text,
    request_id: share.id,
  })
}

export async function toArchivos(file, company) {
  const ready = await light(file)
  return archivosApi('upload', {
    company,
    filename: uploadName(ready),
    content: await readBase64(ready),
    visibility: 'Private',
  })
}

/** The file ready for the chat's composer, as its own clip uploads it. */
export async function toChat(file, chat) {
  const ready = await light(file)
  const { attachKind, attachProblem } = await import('@/utils/composerAttach')
  const problem = attachProblem(ready)
  if (problem) {
    const error = new Error('attach')
    error.messages = [problem]
    throw error
  }
  const url = await upload(ready, {
    doctype: chat.doctype,
    name: chat.name,
    // Meta fetches what a message carries by its address: the composer's files
    // are public files of the record, and so is this one.
    isPrivate: false,
  })
  return { attach: url, content_type: attachKind(ready) }
}
