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
//
// src/utils/recibido.js reads what this writes: DB, STORE and the shape of a
// share are theirs together (tests/unit/recibido.test.js holds both to it).
;(() => {
  const RECIBIR = '/assets/crm/frontend/recibir'
  const PAGE = '/crm/recibido'
  const DB = 'muelle-recibido'
  const STORE = 'compartidos'
  const MB = 1024 * 1024
  const MAX_FILES = 10
  // A photo is made smaller before it goes up; a paper goes up as it is.
  const MAX_BYTES = { image: 25 * MB, paper: 10 * MB }
  const MAX_TOTAL = 80 * MB
  const MAX_TEXT = 10000
  const MAX_SHARES = 20
  const UNCLAIMED_MS = 60 * 60 * 1000
  const KEEP_MS = 24 * 60 * 60 * 1000
  const PROBE = '/assets/crm/frontend/version.json'
  const PROBE_MS = 2500

  const HEIF = ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heim', 'heis']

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
    if (text(4, 8) === 'ftyp' && HEIF.includes(text(8, 12)))
      return ['image/heic', 'heic']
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
    for (const file of entries) {
      const said = String(file.name || '').slice(0, 80)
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
      const limit = kind[0].startsWith('image/')
        ? MAX_BYTES.image
        : MAX_BYTES.paper
      if (file.size > limit || total + file.size > MAX_TOTAL) {
        no('big')
        continue
      }
      total += file.size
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
            .filter((old) => {
              const age = now - old.at
              const gone = age > KEEP_MS || (!old.owner && age > UNCLAIMED_MS)
              if (gone) store.delete(old.id)
              return !gone
            })
            // The oldest that nobody claimed leaves first.
            .sort((a, b) => !!a.owner - !!b.owner || a.at - b.at)
          for (const old of live.slice(0, live.length - MAX_SHARES + 1))
            store.delete(old.id)
          store.put(share)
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
      const form = await request.formData()
      const words = ['title', 'text', 'url']
        .map((key) => form.get(key))
        .filter((value) => typeof value === 'string' && value.trim())
        .map((value) => value.trim())
      const entries = form
        .getAll('files')
        .filter((entry) => typeof entry !== 'string')
      share = {
        id: self.crypto.randomUUID(),
        at: Date.now(),
        owner: '',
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
  // and opens it when the signal is back, also one that was only too slow. Its words are fixed: a worker has no
  // dictionary.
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
