// The sheet's file rules, kept pure so the composer and its tests read the same
// answers. The accept list is the Desk's receipt picker (assistant_bubble.js,
// PICK_ACCEPT): photos, PDFs and the XML of a CFDI invoice.
export const ASSISTANT_FILE_ACCEPT =
  'image/*,application/pdf,.pdf,text/xml,application/xml,.xml'
// One message takes up to five files, as the Desk composer's does
// (doco workspace_turns.submit refuses a sixth).
export const ASSISTANT_MAX_FILES = 5

export function isImageFile(file) {
  return String(file?.type || '').startsWith('image/')
}

/** «340 KB», «2.4 MB»: the size a person can match against the file on their phone. */
export function fileSizeText(bytes) {
  const size = Number(bytes) || 0
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

/** A message goes with a note, files, or both; an empty note with no file does not go. */
export function canSendDraft(draft, files = []) {
  return Boolean(String(draft || '').trim() || files?.length)
}

/** One kind of a paste's text («text/plain»), or '' when it has none. */
export function clipboardText(data, type) {
  try {
    return String(data?.getData?.(type) || '')
  } catch {
    return ''
  }
}

// A file manager's copy and a browser's «Copy image» may bring the files'
// paths or the picture's address as text: that text only names the files.
const ADDRESS = /^(file:\/\/|https?:\/\/\S+$|\/|~\/|[A-Za-z]:\\)/

function onlyAddresses(text) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
  return lines.length > 0 && lines.every((line) => ADDRESS.test(line))
}

/** The files a paste brings, or none when it is text to type. A screenshot,
 *  a «Copy image» from a page or a chat, a file copied in the file manager:
 *  files. A selection copied from a spreadsheet or a document also brings a
 *  picture of itself beside its text; the text is what was meant, so it pastes
 *  as text. (The Desk bubble reads a paste the same way: assistant_bubble.js
 *  pastedFiles.) */
export function pastedFiles(data) {
  if (!data) return []
  let files = Array.from(data.files || [])
  if (!files.length)
    files = Array.from(data.items || [])
      .filter((item) => item?.kind === 'file')
      .map((item) => item.getAsFile?.())
      .filter(Boolean)
  if (!files.length) return []
  const text = clipboardText(data, 'text/plain').trim()
  if (text && files.every(isImageFile) && !onlyAddresses(text)) return []
  return files
}

/** Whether a drag carries files (while it moves, the browser shows only the
 *  kinds it carries, not the files themselves). */
export function draggingFiles(dataTransfer) {
  if (!dataTransfer) return false
  if (Array.from(dataTransfer.types || []).includes('Files')) return true
  return Boolean(dataTransfer.files?.length)
}
