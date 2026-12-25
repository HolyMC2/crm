// «Compartir › Muelle» on Android, imported into the generated service worker
// (vite.config.js: workbox.importScripts and the manifest's share_target).
//
// The share is a POST navigation to RECIBIR, an address inside the scope this
// worker already has (/assets/crm/frontend/), so no server door takes it: what
// came in is kept in this browser (IndexedDB) and the page /crm/recibido opens
// on it with its key. That is why it survives a sign-in and a lost signal, and
// why nothing of it reaches the server until the person places it, through the
// calls that need their session and its CSRF token.
//
// Another site can make a browser POST here too. Three things keep that from
// showing anything:
// - a foreign Origin, or a frame, is not kept (a share comes from the app's own
//   origin; Chrome before that change said «null»);
// - a site that hides its origin also says «null»: its answer is the same
//   redirect, and the server drops the key of a request the browser marks
//   cross-site (crm/recibido_routes.py), so the page never learns of it;
// - what no page claimed with its key within the hour is deleted.
// Only a share whose POST said this site's own origin (`own`), which no other
// site can say, is offered without its key: to the person it was made by, when
// Muelle opens again.
//
// src/utils/recibido.js reads what this writes: DB, STORE, how long a share
// lasts and its shape are theirs together (tests/unit/recibido.test.js holds
// both to it). The bytes of each file are a row of their own ({id, part, blob})
// that the share names (`row`): the browser writes a row's bytes again with
// every change to it, and a clip is hundreds of megabytes.
//
// No build step touches this file: it is written for the oldest browser that
// loads it.
;(() => {
  const RECIBIR = '/assets/crm/frontend/recibir'
  const PAGE = '/crm/recibido'
  const DB = 'muelle-recibido'
  const STORE = 'compartidos'
  const MB = 1024 * 1024
  const MAX_FILES = 10
  // A photo is made smaller before it goes up; a paper goes up as it is. A clip
  // goes up in pieces, and its limit is the one Redes has for an upload
  // (doco_marketing services/social/video_upload.py MAX_BYTES).
  const MAX_BYTES = {
    image: 25 * MB,
    video: 1000 * 1000 * 1000,
    paper: 10 * MB,
  }
  // Of photos and papers together.
  const MAX_TOTAL = 80 * MB
  const MAX_TEXT = 10000
  const MAX_SHARES = 20
  const UNCLAIMED_MS = 60 * 60 * 1000
  const KEEP_MS = 24 * 60 * 60 * 1000
  const CLIP_MS = 7 * 24 * 60 * 60 * 1000
  const PROBE = '/assets/crm/frontend/version.json'
  const PROBE_MS = 2500

  const HEIF = ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heim', 'heis']
  // The same container with no picture that moves: other photo formats, and sound.
  const NOT_VIDEO = ['avif', 'avis', 'crx ', 'M4A ', 'M4B ', 'M4P ']

  // What a file is by its first bytes: [type, extension], or null for anything
  // Muelle has no place for. Its name and the type it claims are not asked.
  function kindOf(bytes) {
    const text = (from, to) =>
      String.fromCharCode(...bytes.subarray(from, Math.min(to, bytes.length)))
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
      return ['image/jpeg', 'jpg']
    if (text(0, 8) === '\x89PNG\r\n\x1a\n') return ['image/png', 'png']
    if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP')
      return ['image/webp', 'webp']
    if (text(4, 8) === 'ftyp') {
      const brand = text(8, 12)
      if (HEIF.includes(brand)) return ['image/heic', 'heic']
      if (NOT_VIDEO.includes(brand)) return null
      if (brand === 'qt  ') return ['video/quicktime', 'mov']
      return /^3g/.test(brand) ? ['video/3gpp', '3gp'] : ['video/mp4', 'mp4']
    }
    if (text(0, 4) === '\x1a\x45\xdf\xa3') return ['video/webm', 'webm']
    if (text(0, 5) === '%PDF-') return ['application/pdf', 'pdf']
    const start = text(0, 256)
      .replace(/^\xef\xbb\xbf/, '')
      .trimStart()
    if (
      /^<\?xml[\s?]|^<cfdi:Comprobante[\s>]/i.test(start) &&
      !/<!doctype|<html|<svg/i.test(start)
    )
      return ['application/xml', 'xml']
    return null
  }

  // The name it came with, without a path or its extension, and the extension
  // its bytes say.
  function nameOf(name, extension) {
    const stem = String(name || '')
      .split(/[\\/]/)
      .pop()
      .replace(/\.[a-z0-9]{1,5}$/i, '')
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x1f<>:"|?*]/g, ' ')
      .trim()
      .slice(0, 80)
    return `${stem || 'archivo'}.${extension}`
  }

  async function inspect(entries) {
    const files = []
    const refused = []
    let total = 0
    for (const { name, value: file } of entries) {
      const said = name.slice(0, 80)
      const no = (why) => refused.push({ name: said, why })
      if (files.length >= MAX_FILES) {
        no('many')
        continue
      }
      if (!file.size) {
        no('empty')
        continue
      }
      const head = new Uint8Array(await file.slice(0, 256).arrayBuffer())
      const kind = kindOf(head)
      if (!kind) {
        no('kind')
        continue
      }
      const [family] = kind[0].split('/')
      const clip = family === 'video'
      if (
        file.size > (MAX_BYTES[family] || MAX_BYTES.paper) ||
        (!clip && total + file.size > MAX_TOTAL)
      ) {
        no('big')
        continue
      }
      if (!clip) total += file.size
      files.push({
        name: nameOf(said, kind[1]),
        type: kind[0],
        size: file.size,
        blob: file.slice(0, file.size, kind[0]),
      })
    }
    return { files, refused }
  }

  function open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB, 1)
      request.onupgradeneeded = () =>
        request.result.createObjectStore(STORE, { keyPath: 'id' })
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('blocked'))
    })
  }

  // How long a share lasts: a clip on its way to a post until it gets there, what
  // is somebody's a day, and the rest an hour.
  function lifeOf(share) {
    if (share.clip) return CLIP_MS
    const somebodys = share.owner || (share.own && share.person)
    return somebodys ? KEEP_MS : UNCLAIMED_MS
  }

  // Keeps the share and, in the same transaction, forgets what is past its time
  // and what no longer fits.
  async function keep(share) {
    const db = await open()
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite')
        tx.oncomplete = resolve
        tx.onerror = tx.onabort = () => reject(tx.error)
        const store = tx.objectStore(STORE)
        const all = store.getAll()
        all.onsuccess = () => {
          const now = Date.now()
          const live = all.result
            .filter((row) => !row.part && now - row.at <= lifeOf(row))
            // The oldest that nobody claimed leaves first, a clip on its way last.
            .sort((a, b) => lifeOf(a) - lifeOf(b) || a.at - b.at)
          const kept = live.slice(Math.max(0, live.length - MAX_SHARES + 1))
          const named = new Set(kept.map((row) => row.id))
          for (const { files } of kept)
            for (const file of files) named.add(file.row)
          for (const { id } of all.result) if (!named.has(id)) store.delete(id)
          const files = share.files.map(({ blob, ...file }, index) => {
            const row = `${share.id}/${index}`
            store.put({ id: row, part: true, blob })
            return { ...file, row }
          })
          store.put({ ...share, files })
        }
      })
    } finally {
      db.close()
    }
  }

  // Who this browser last knew as signed in. Frappe keeps the name in a cookie
  // that outlives the session, so a share made after it ended still belongs to
  // that person and to nobody who signs in next.
  async function person() {
    try {
      const cookie = await self.cookieStore.get('user_id')
      const user = decodeURIComponent((cookie && cookie.value) || '')
      return user === 'Guest' ? '' : user
    } catch {
      return ''
    }
  }

  function ours(request) {
    const origin = request.headers.get('origin')
    return (
      request.destination === 'document' &&
      (!origin || origin === 'null' || origin === self.location.origin)
    )
  }

  // The form, read out of its blob a piece at a time: request.formData() brings
  // every byte of a clip into memory, and the blob leaves them on the disk.
  // Answers [{name, text, file: {name, value}}], `file` null for a text.
  const PIECE = 4 * MB
  const latin = new TextDecoder('latin1')
  const utf8 = new TextDecoder()

  async function* places(body, mark) {
    for (let at = 0; at < body.size; ) {
      const piece = body.slice(at, at + PIECE)
      const found = latin.decode(await piece.arrayBuffer()).indexOf(mark)
      if (found >= 0) yield at + found
      // A mark cut in two by the end of the piece is whole in the next one.
      at =
        found >= 0
          ? at + found + mark.length
          : at + Math.max(1, piece.size - mark.length + 1)
    }
  }

  const decoded = (value) =>
    value.replace(/%(22|0D|0A)/gi, (_, code) =>
      String.fromCharCode(parseInt(code, 16)),
    )

  async function readForm(request) {
    const kind = request.headers.get('content-type') || ''
    const [, quoted, bare] =
      /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(kind) || []
    const mark = `--${quoted || bare || ''}`
    if (mark === '--') throw new TypeError('no boundary')
    const body = await request.blob()
    const parts = []
    let from = -1
    for await (const at of places(body, mark)) {
      if (from >= 0) {
        // Between two marks: a line break, the headers, an empty line, the value
        // and the line break that belongs to the next mark.
        const part = body.slice(from + 2, at - 2)
        const head = await part.slice(0, 8192).arrayBuffer()
        const end = latin.decode(head).indexOf('\r\n\r\n')
        const said = end < 0 ? '' : utf8.decode(head.slice(0, end))
        const name = /[;\s]name="([^"]*)"/i.exec(said)
        const file = /[;\s]filename="([^"]*)"/i.exec(said)
        if (name) {
          const value = part.slice(end + 4)
          parts.push({
            name: decoded(name[1]),
            file: file ? { name: decoded(file[1]), value } : null,
            text: file ? '' : utf8.decode(await value.arrayBuffer()),
          })
        }
      }
      from = at + mark.length
    }
    return parts
  }

  // Whether the page can open now. The browser's own word is only good for «no».
  async function reachable() {
    if (self.navigator.onLine === false) return false
    const stop = new AbortController()
    const timer = setTimeout(() => stop.abort(), PROBE_MS)
    try {
      await fetch(PROBE, {
        method: 'HEAD',
        cache: 'no-store',
        signal: stop.signal,
      })
      return true
    } catch {
      return false
    } finally {
      clearTimeout(timer)
    }
  }

  const go = (query) => Response.redirect(PAGE + query, 303)

  async function receive(request) {
    if (!ours(request)) return go('')
    const online = reachable()
    let share
    try {
      const form = await readForm(request)
      const words = ['title', 'text', 'url']
        .map((key) => form.find(({ name }) => name === key))
        .map((part) => (part ? part.text.replace(/\r\n/g, '\n').trim() : ''))
        .filter(Boolean)
      const entries = form
        .filter(({ name, file }) => name === 'files' && file)
        .map(({ file }) => file)
      share = {
        id: self.crypto.randomUUID(),
        at: Date.now(),
        owner: '',
        own: request.headers.get('origin') === self.location.origin,
        person: await person(),
        // The same words often come as title and as text.
        text: [...new Set(words)].join('\n').slice(0, MAX_TEXT),
        ...(await inspect(entries)),
      }
    } catch {
      return go('?falla=leer')
    }
    try {
      await keep(share)
    } catch {
      return go('?falla=espacio')
    }
    const key = `?c=${share.id}`
    return (await online) ? go(key) : waiting(PAGE + key)
  }

  // No signal: Muelle's page cannot load, so this one says where the share is
  // and opens it when the signal is back, also one that was only too slow. Its
  // words are fixed: a worker has no dictionary.
  function waiting(url) {
    const html = `<!doctype html><html lang="es"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><title>Muelle</title>
<style>body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-content:center;gap:12px;padding:24px;box-sizing:border-box;text-align:center;font:16px/1.45 system-ui,sans-serif;color:CanvasText;background:Canvas}
h1{font-size:22px;line-height:1.25;margin:0;text-wrap:balance}p{margin:0;opacity:.8}
button{font:inherit;font-weight:600;min-height:48px;padding:0 24px;margin-top:12px;border:0;border-radius:24px;color:Canvas;background:CanvasText;justify-self:center}</style>
<h1>Guardado en este teléfono</h1><p>No hay señal. Al volver, Muelle te pregunta a dónde va.</p>
<button type="button">Intentar ahora</button>
<script>var go=function(){location.replace(${JSON.stringify(url)})};document.querySelector('button').onclick=go;addEventListener('online',go);setInterval(function(){fetch('${PROBE}',{method:'HEAD',cache:'no-store'}).then(go,function(){})},4000)</script></html>`
    return new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Frame-Options': 'DENY',
      },
    })
  }

  self.addEventListener('fetch', (event) => {
    const { request } = event
    if (request.mode !== 'navigate') return
    if (new URL(request.url).pathname !== RECIBIR) return
    event.respondWith(
      request.method === 'POST' ? receive(request) : Promise.resolve(go('')),
    )
  })
})()
