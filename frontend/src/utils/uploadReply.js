// A file for a WhatsApp reply, filed on its record: its URL, or an error with the
// server's words, its status and whether it said no.

/** `progress(0…1)` follows the bytes going up; `abort` receives the way to stop. */
export function uploadReply(
  file,
  name,
  { doctype, name: docname },
  { progress = null, abort = null } = {},
) {
  const form = new FormData()
  form.append('file', file, file.name || name)
  form.append('is_private', '0')
  form.append('doctype', doctype)
  form.append('docname', docname || '')
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/method/upload_file')
    xhr.withCredentials = true
    xhr.setRequestHeader('Accept', 'application/json')
    xhr.setRequestHeader('X-Frappe-CSRF-Token', window.csrf_token || '')
    // bytes that stop moving, not a slow line, are a lost connection
    let still = 0
    const moving = () => {
      clearTimeout(still)
      still = setTimeout(() => {
        reject(new TypeError('Failed to fetch'))
        xhr.abort()
      }, STILL_MS)
    }
    if (xhr.upload)
      xhr.upload.onprogress = (e) => {
        moving()
        if (e.lengthComputable) progress?.(e.loaded / e.total)
      }
    xhr.onloadend = () => clearTimeout(still)
    xhr.onload = () => {
      clearTimeout(still)
      let answer = null
      try {
        answer = JSON.parse(xhr.responseText)
      } catch {
        // a page instead of an answer (a proxy's error): the status says enough
      }
      const url = answer?.message?.file_url
      if (xhr.status === 200 && url) return resolve(url)
      // no words of its own: what the server said, else the caller's
      reject(
        Object.assign(new Error(), {
          status: xhr.status,
          exc_type: answer?.exc_type,
          messages: serverMessages(answer),
        }),
      )
    }
    // no answer at all: errorText gives the caller's words
    xhr.onerror = () => {
      clearTimeout(still)
      reject(new TypeError('Failed to fetch'))
    }
    xhr.onabort = () => {
      clearTimeout(still)
      reject(Object.assign(new Error('aborted'), { aborted: true }))
    }
    abort?.(() => xhr.abort())
    xhr.send(form)
    moving()
  })
}

const STILL_MS = 45000

function serverMessages(answer) {
  try {
    return JSON.parse(answer?._server_messages || '[]').map(
      (m) => JSON.parse(m).message,
    )
  } catch {
    return []
  }
}
