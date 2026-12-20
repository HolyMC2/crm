// A file dropped or pasted into a reply: which kind of WhatsApp media it goes as,
// and why it can't go when it can't. The limits are WhatsApp Cloud's own
// (developers.facebook.com/docs/whatsapp/cloud-api/reference/media): a file past
// them uploads to the shop and then fails at Meta, after the person has moved on.
const MB = 1024 * 1024
export const ATTACH_LIMITS = {
  image: 5 * MB,
  video: 16 * MB,
  audio: 16 * MB,
  document: 100 * MB,
}
const IMAGE_TYPES = ['image/jpeg', 'image/png']
const VIDEO_TYPES = ['video/mp4', 'video/3gpp']

/** «image», «video», «audio» or «document», by the file's type. */
export function attachKind(file) {
  const type = String(file?.type || '').toLowerCase()
  if (IMAGE_TYPES.includes(type)) return 'image'
  if (VIDEO_TYPES.includes(type)) return 'video'
  if (type.startsWith('audio/')) return 'audio'
  // A WebP, GIF or HEIC photo, a MOV: WhatsApp takes them only as a file.
  return 'document'
}

/** Why this file can't go in a reply as `kind` (by its type when not said), or '' when it can. */
export function attachProblem(file, kind = attachKind(file)) {
  if (!file || !(file.size > 0)) return __('El archivo está vacío.')
  if (file.size > ATTACH_LIMITS[kind])
    return __('WhatsApp acepta {0} de hasta {1} MB; este pesa {2} MB.', [
      attachKindLabel(kind, true),
      ATTACH_LIMITS[kind] / MB,
      (file.size / MB).toFixed(1),
    ])
  return ''
}

/** The words for the chip over the composer («Foto adjunta», …). */
export function attachKindLabel(kind, plural = false) {
  if (plural)
    return {
      image: __('fotos'),
      video: __('videos'),
      audio: __('audios'),
      document: __('archivos'),
    }[kind]
  return {
    image: __('Foto adjunta'),
    video: __('Video adjunto'),
    audio: __('Audio adjunto'),
    document: __('Archivo adjunto'),
  }[kind]
}

/** The first file of a drop or a paste, and whether more came with it. */
export function firstFile(transfer) {
  const files = [...(transfer?.files || [])]
  return { file: files[0] || null, more: files.length > 1 }
}
