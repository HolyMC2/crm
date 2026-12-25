// A Muelle site in memory for the browser tests: the built app under its real
// addresses, the sign-in's redirect, and the few calls the tests need. What it
// was asked and what it holds are in `site`. It answers nothing it was not
// taught (`message: null`) and never leaves this computer.
import { createReadStream, existsSync, readFileSync } from 'node:fs'
import http from 'node:http'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const APP = resolve(HERE, '../../../crm')
const TYPES = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}
const PIECE = 256 * 1024

/** The Spanish the server would send, from the app's catalog. */
function dictionary() {
  const po = readFileSync(join(APP, 'locale/es.po'), 'utf8')
  const text = (block, key) => {
    const found = new RegExp(
      `^${key} ((?:"(?:[^"\\\\]|\\\\.)*"\\n?)+)`,
      'm',
    ).exec(block)
    return found
      ? found[1]
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
          .join('')
      : ''
  }
  const words = {}
  for (const block of po.split(/\n\n+/)) {
    const said = text(`${block}\n`, 'msgstr')
    const id = text(`${block}\n`, 'msgid')
    const context = text(`${block}\n`, 'msgctxt')
    if (id && said) words[context ? `${id}:${context}` : id] = said
  }
  return `window.translated_messages=${JSON.stringify(words)}`
}

const on = (key) => ({ key, enabled: true, state: 'available', count: 0 })
function bootOf(user, site) {
  const modules = [
    'hoy',
    'pendientes',
    'agenda',
    'contactos',
    'ventas',
    'archivos',
  ]
  return {
    csrf_token: 'prueba',
    site_name: site.host,
    lang: 'es',
    country_code: 'MX',
    installed_apps: ['frappe', 'crm', 'doco', 'doco_marketing'],
    setup_complete: 1,
    sysdefaults: { currency: 'MXN', country: 'Mexico' },
    timezone: { system: 'America/Mazatlan', user: 'America/Mazatlan' },
    default_route: '/crm',
    shell_scope: `${user}-1`,
    muelle_module: 'recibido',
    muelle_shell_boot: {
      user: {
        name: user,
        full_name: 'Ana Ruiz',
        nav_role: 'ventas',
        manages_sales: false,
      },
      scope: `${user}-1`,
      locale: 'es',
      time_zone: 'America/Mazatlan',
      currency: 'MXN',
      palette: site.palette,
      layout: { dock: [], more: [], rail: [] },
      modules: Object.fromEntries(modules.map((key) => [key, on(key)])),
      sales_access: true,
      capabilities: { directory: true },
    },
  }
}

function page(user, site, module) {
  const boot = { ...bootOf(user, site), muelle_module: module }
  const said = JSON.stringify(boot).replace(/</g, '\\u003c')
  return readFileSync(join(APP, 'public/frontend/index.html'), 'utf8')
    .replace(
      /{%\s*for key in boot\s*%}[\s\S]*?{%\s*endfor\s*%}/,
      `Object.assign(window, ${said})`,
    )
    .replace(/{%\s*if[\s\S]*?{%\s*endif\s*%}/g, '')
    .replace(/{%\s*for[\s\S]*?{%\s*endfor\s*%}/g, '')
    .replace(/{{[^}]*}}/g, '')
}

const field = (body, name) =>
  new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`).exec(body)?.[1]
function fileOf(body) {
  const from = body.indexOf('\r\n\r\n', body.indexOf('filename="')) + 4
  return body.slice(from, body.indexOf('\r\n------', from))
}

/** A new site: `await site.start()`, then `site.url`. `stop()` is a lost signal. */
export function newSite({
  host = 'tienda.localhost',
  port,
  shops,
  drafts = [],
} = {}) {
  const words = dictionary()
  const site = {
    host,
    port,
    url: `http://${host}:${port}`,
    palette: 'gris',
    signedIn: '',
    shops: shops || [
      { name: 'S-1', shop_name: 'Centro', channels: ['FB Feed', 'IG Feed'] },
    ],
    drafts,
    posts: {},
    videos: {},
    files: {},
    asked: [],
    calls: (method) => site.asked.filter((one) => one.method.endsWith(method)),
  }

  const newPost = (name, values) =>
    (site.posts[name] = {
      name,
      status: 'Draft',
      source: 'Manual',
      cta_type: 'WhatsApp',
      channels: [],
      media: [],
      items: [],
      review: [],
      modified: String(Date.now()),
      ...values,
    })
  for (const draft of drafts)
    newPost(draft.name, {
      title: draft.title,
      shop: draft.shop,
      channels: draft.channels.map((channel) => ({
        channel,
        caption: draft.text,
        status: 'Pending',
      })),
      media: draft.thumb
        ? [{ media_file: draft.thumb, media_type: 'Image' }]
        : [],
    })

  const receipts = {}
  const mediaOf = (rows) =>
    rows.map((row) => ({
      media_file: row.media_file || '',
      media_type: row.video ? 'Video' : 'Image',
      video: row.video || '',
      alt_text: row.alt_text || '',
      channels: [],
    }))
  const API = {
    'social_share.places': () => ({ shops: site.shops, drafts: site.drafts }),
    'social_share.place': (args) => {
      const kept = receipts[args.request_id]
      if (kept) return kept
      const text = args.text || ''
      const name = args.post || `SP-${Object.keys(site.posts).length + 1}`
      const post =
        site.posts[name] ||
        newPost(name, {
          shop: args.shop,
          title: text.split('\n')[0] || 'Fotos compartidas',
        })
      post.media.push(...mediaOf(JSON.parse(args.media)))
      if (args.channels)
        post.channels = JSON.parse(args.channels).map((channel) => ({
          channel,
          caption: text,
          status: 'Pending',
        }))
      return (receipts[args.request_id] = { name, title: post.title })
    },
    'social.get_shops': () => ({ is_manager: false, shops: site.shops }),
    'social.get_channels': () => [
      'FB Feed',
      'FB Reel',
      'IG Feed',
      'IG Reel',
      'IG Story',
    ],
    'social.get_calendar': () => ({
      scheduled: [],
      drafts: Object.values(site.posts),
      mine: [],
    }),
    'social.get_seasons': () => [],
    'social.get_post': ({ name }) => site.posts[name],
    'social.save_post': ({ payload }) => {
      const { name, media, ...values } = JSON.parse(payload)
      Object.assign(site.posts[name], values, {
        media: mediaOf(media),
        modified: String(Date.now()),
      })
      return { name, status: values.status }
    },
    'frappe.client.get_value': ({ filters }) => ({
      modified: site.posts[filters]?.modified,
    }),
    'social_media.start_video': (args) => {
      const seconds = Number(args.seconds) || 0
      const networks = {
        'FB Reel': seconds > 90 ? 'Dura 1:35 y admite hasta 1:30.' : '',
        'IG Reel': '',
        'IG Story': seconds > 60 ? 'Dura 1:35 y admite hasta 1:00.' : '',
      }
      const aimed = JSON.parse(args.channels)
      if (aimed.every((channel) => networks[channel]))
        return { name: null, networks }
      const name = `SV-${Object.keys(site.videos).length + 1}`
      site.videos[name] = {
        name,
        networks,
        seconds,
        state: 'Uploading',
        size: Number(args.size),
        width: Number(args.width),
        height: Number(args.height),
        received: 0,
        bytes: [],
        url: '',
        error: '',
      }
      return { ...shown(site.videos[name]), chunk: PIECE }
    },
    'social_media.video_state': ({ names }) =>
      Object.fromEntries(
        JSON.parse(names)
          .filter((name) => site.videos[name])
          .map((name) => [name, { ...shown(site.videos[name]), chunk: PIECE }]),
      ),
    'social_media.drop_video': ({ name }) => {
      const used = Object.values(site.posts).some((post) =>
        post.media.some((m) => m.video === name),
      )
      if (!used) delete site.videos[name]
      return { dropped: !used }
    },
    'integrations.api.is_call_integration_enabled': () => ({
      integrations: {},
    }),
    'session.get_users': () => [[], []],
    'shell_capture.boot': () => ({
      targets: {},
      records: { Contact: true },
      companies: ['Tienda'],
    }),
    'shell_capture.classify': () => ({ kind: null }),
  }
  const shown = ({ bytes, ...video }) => video

  function put(name, offset, bytes) {
    const video = site.videos[name]
    if (offset === video.received) {
      video.bytes.push(bytes)
      video.received += bytes.length
      if (video.received === video.size) video.state = 'Queued'
    }
    return shown(video)
  }

  async function answer(request, response) {
    const url = new URL(request.url, site.url)
    const path = decodeURIComponent(url.pathname)
    const send = (status, body, headers = {}) => {
      response.writeHead(status, headers)
      response.end(body)
    }
    const json = (message, status = 200) =>
      send(status, JSON.stringify({ message }), {
        'content-type': TYPES['.json'],
      })
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    const signedIn = site.signedIn && /sid=1/.test(request.headers.cookie || '')

    if (path.startsWith('/assets/crm/')) {
      const file = join(
        APP,
        'public',
        normalize(path.slice('/assets/crm/'.length)),
      )
      if (request.method === 'POST')
        return send(405, 'el servidor no recibe lo compartido')
      if (!existsSync(file) || !extname(file)) return send(404, '')
      response.writeHead(200, {
        'content-type': TYPES[extname(file)] || 'application/octet-stream',
        // As in production: the worker may answer nothing outside its folder.
        'cache-control': 'no-cache',
      })
      return createReadStream(file).pipe(response)
    }
    if (path === '/compartir')
      return send(
        200,
        `<!doctype html><meta charset="utf-8"><form method="post" enctype="multipart/form-data" action="${url.searchParams.get('a') || ''}/assets/crm/frontend/recibir"><input name="title"><input name="text"><input name="url"><input type="file" name="files" multiple></form>`,
        {
          'content-type': TYPES['.html'],
          'referrer-policy': url.searchParams.get('r') || 'same-origin',
        },
      )
    if (path === '/login') {
      if (request.method === 'GET')
        return send(
          200,
          `<!doctype html><title>Entrar</title><form method="post"><button>Entrar</button></form>`,
          {
            'content-type': TYPES['.html'],
          },
        )
      site.signedIn = site.signedIn || 'ana@tienda.test'
      return send(303, '', {
        location: url.searchParams.get('redirect-to') || '/crm',
        'set-cookie': [
          'sid=1; Path=/',
          `user_id=${encodeURIComponent(site.signedIn)}; Path=/`,
        ],
      })
    }
    if (path.startsWith('/crm')) {
      const own = ['same-origin', 'none'].includes(
        request.headers['sec-fetch-site'],
      )
      if (path === '/crm/recibido' && url.searchParams.has('c') && !own)
        return send(302, '', { location: '/crm/recibido' })
      if (!signedIn)
        return send(302, '', {
          location: `/login?redirect-to=${encodeURIComponent(request.url)}`,
        })
      return send(
        200,
        page(
          site.signedIn,
          site,
          path.split('/')[2] === 'recibido' ? 'recibido' : 'hoy',
        ),
        {
          'content-type': TYPES['.html'],
        },
      )
    }
    if (path.startsWith('/files/')) {
      const file = site.files[path]
      return file
        ? send(200, file, { 'content-type': 'image/jpeg' })
        : send(404, '')
    }
    if (path.endsWith('crm.www.crm.translations'))
      return send(200, words, { 'content-type': TYPES['.js'] })
    if (path.endsWith('/ping')) return json('pong')
    if (!path.startsWith('/api/method/')) return send(404, '')
    if (!signedIn) return json(null, 403)

    const method = path.slice('/api/method/'.length)
    if (method === 'upload_file') {
      const raw = body.toString('latin1')
      const name = `/files/${Object.keys(site.files).length + 1}.jpg`
      site.files[name] = Buffer.from(fileOf(raw), 'latin1')
      const filename = /filename="([^"]*)"/.exec(raw)?.[1]
      site.asked.push({
        method,
        args: { filename, is_private: field(raw, 'is_private') },
      })
      return json({ file_url: name })
    }
    if (method.endsWith('put_chunk')) {
      if (site.pace) await new Promise((done) => setTimeout(done, site.pace))
      const raw = body.toString('latin1')
      const offset = Number(field(raw, 'offset'))
      site.asked.push({ method, args: { offset } })
      return json(
        put(field(raw, 'name'), offset, Buffer.from(fileOf(raw), 'latin1')),
      )
    }
    let args = Object.fromEntries(url.searchParams)
    try {
      args = { ...args, ...JSON.parse(body.toString() || '{}') }
    } catch {
      args = {
        ...args,
        ...Object.fromEntries(new URLSearchParams(body.toString())),
      }
    }
    site.asked.push({ method, args })
    const known = Object.keys(API).find((key) => method.endsWith(key))
    return json(known ? API[known](args) ?? null : null)
  }

  let server = null
  site.start = () =>
    new Promise((done) => {
      server = http.createServer((request, response) =>
        answer(request, response).catch((error) => {
          console.error(error)
          response.destroy()
        }),
      )
      server.listen(port, '127.0.0.1', done)
    })
  site.stop = () =>
    new Promise((done) => {
      server.close(done)
      server.closeAllConnections()
    })
  return site
}
