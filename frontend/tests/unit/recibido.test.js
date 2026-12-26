// «Compartir › Muelle»: public/recibido-sw.js takes the POST Android makes and
// keeps it on the phone; utils/recibido.js gives it to the person it belongs to;
// pages/Recibido.vue puts it where they say.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from 'acorn'
import { createApp, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { videos } from '@/composables/socialVideo'
import { memoryIdb } from './helpers/memoryIdb'

const mocks = vi.hoisted(() => ({
  user: 'ana@tienda.test',
  boot: { modules: {}, sales_access: true },
  captura: { targets: {}, records: {}, companies: ['Tienda'] },
  apps: ['crm', 'doco', 'taller', 'doco_marketing'],
  transfers: vi.fn(),
  call: vi.fn(),
  classify: vi.fn(),
  discard: vi.fn(),
  file: vi.fn(),
  assistant: { enabled: false },
  openAssistant: vi.fn(async () => true),
  attachFiles: vi.fn(),
  archivos: vi.fn(),
  camera: vi.fn(),
  redes: vi.fn(),
  place: vi.fn(),
  addVideo: vi.fn(),
  resumeVideo: vi.fn(),
  refreshVideos: vi.fn(),
  dropVideo: vi.fn(),
}))
vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Button',
    'Dialog',
    'ErrorMessage',
    'call',
    'createResource',
    'getConfig',
    'setConfig',
    'toast',
  ])),
  call: mocks.call,
}))
vi.mock('@/composables/liveList', () => ({ sessionUser: () => mocks.user }))
vi.mock('@/composables/muelleShell', () => ({
  shellBoot: {
    get value() {
      return mocks.boot
    },
  },
}))
vi.mock('@/composables/siblingApps', () => ({
  installedSiblings: () =>
    mocks.apps.includes('taller') ? [{ key: 'taller' }] : [],
}))
vi.mock('@/composables/useCaptura', async (original) => ({
  ...(await original()),
  capturaBoot: {
    get value() {
      return mocks.captura
    },
  },
  loadCapturaBoot: async () => mocks.captura,
}))
vi.mock('@/utils/crmCapabilities', async () => {
  const { ref } = await import('vue')
  return { addonAvailable: ref(true), loadCapabilities: vi.fn(async () => {}) }
})
vi.mock('@/components/dinero/transferencias', () => ({
  transferenciasApi: mocks.transfers,
}))
vi.mock('@/components/captura/scanApi', () => ({
  classifyScan: mocks.classify,
  discardScan: mocks.discard,
  fileToRecord: mocks.file,
  searchRecords: vi.fn(async (doctype) => [
    { value: `${doctype}-1`, label: `${doctype} Uno`, description: '' },
  ]),
}))
vi.mock('@/components/captura/cameraDoor', () => ({ openCamera: mocks.camera }))
vi.mock('@/components/assistant/assistantDoor', () => ({
  loadAssistantStatus: async () => mocks.assistant,
}))
vi.mock('@/components/assistant/useAssistant', () => ({
  openAssistant: mocks.openAssistant,
  attachFiles: mocks.attachFiles,
}))
vi.mock('@/composables/useArchivos', async (original) => ({
  ...(await original()),
  archivosApi: mocks.archivos,
  readBase64: async () => 'QUJD',
}))
vi.mock('@/composables/socialVideo', async (original) => ({
  ...(await original()),
  addVideo: mocks.addVideo,
  resumeVideo: mocks.resumeVideo,
  refreshVideos: mocks.refreshVideos,
  dropVideo: mocks.dropVideo,
}))
vi.mock('@/components/ui/imageFiles', async (original) => ({
  ...(await original()),
  prepareImage: async (file) => file,
}))
vi.mock('@/components/dinero/RevisarTransferenciaSheet.vue', () => ({
  __esModule: true,
  default: {
    props: ['open', 'file', 'company'],
    emits: ['revisada', 'update:open'],
    render() {
      return h('div', { 'data-hoja-pago': this.file?.name })
    },
  },
}))

const SOURCE = readFileSync(
  resolve(__dirname, '../../public/recibido-sw.js'),
  'utf8',
)
const CONFIG = readFileSync(resolve(__dirname, '../../vite.config.js'), 'utf8')
const ORIGIN = 'https://tienda.test'
const ACTION = `${ORIGIN}/assets/crm/frontend/recibir`
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]
const text = (words) => [...new TextEncoder().encode(words)]
const photo = (name = 'IMG-1.jpg', bytes = JPEG) =>
  new File([new Uint8Array(bytes)], name, { type: 'image/jpeg' })
const MP4 = [0, 0, 0, 24, ...text('ftypmp42'), 0, 0, 0, 0]
const clip = (name = 'taller.mp4', bytes = MP4) =>
  new File([new Uint8Array(bytes)], name, { type: 'video/mp4' })
const pdf = (name = 'recibo.pdf') =>
  new File([new Uint8Array(text('%PDF-1.7 x'))], name, {
    type: 'application/pdf',
  })

/** The body Chrome builds for a share: a part per text, then one per file. */
function multipart(words, files, mark = '----WebKitFormBoundaryX7y') {
  const said = (value) => value.replace(/"/g, '%22')
  const pieces = Object.entries(words).flatMap(([name, value]) => [
    `--${mark}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
  ])
  for (const file of files)
    pieces.push(
      `--${mark}\r\nContent-Disposition: form-data; name="files"; filename="${said(file.name)}"\r\nContent-Type: ${file.type}\r\n\r\n`,
      file,
      '\r\n',
    )
  return {
    body: new Blob([...pieces, `--${mark}--\r\n`]),
    type: `multipart/form-data; boundary=${mark}`,
  }
}

/** The worker of one browser profile. */
function worker({ idb = memoryIdb(), cookie = '', online = true } = {}) {
  let handler
  const fetch = vi.fn(async () => {
    if (!online) throw new TypeError('Failed to fetch')
    return new Response('')
  })
  const scope = {
    addEventListener: (type, fn) => type === 'fetch' && (handler = fn),
    location: { origin: ORIGIN },
    navigator: { onLine: online },
    crypto: globalThis.crypto,
    cookieStore: { get: async () => ({ value: encodeURIComponent(cookie) }) },
  }
  const Redirecting = class extends Response {
    static redirect(url, status) {
      return { status, url, redirected: true }
    }
  }
  new Function('self', 'indexedDB', 'fetch', 'Response', SOURCE)(
    scope,
    idb,
    fetch,
    Redirecting,
  )
  /** What Android posts: a navigation of the app itself, with a form. */
  async function share(
    { files = [], ...words } = {},
    {
      origin = ORIGIN,
      destination = 'document',
      url = ACTION,
      method = 'POST',
      mode = 'navigate',
    } = {},
  ) {
    const { body, type } = multipart(words, files)
    let answer
    handler({
      request: {
        url,
        method,
        mode,
        destination,
        headers: new Headers({
          'content-type': type,
          ...(origin === null ? {} : { origin }),
        }),
        blob: async () => body,
      },
      respondWith: (value) => (answer = value),
    })
    return answer
  }
  return {
    idb,
    share,
    kept: () =>
      idb.rows('muelle-recibido', 'compartidos').filter((row) => !row.part),
    bytes: () =>
      idb.rows('muelle-recibido', 'compartidos').filter((row) => row.part),
  }
}
const keyOf = (answer) => new URL(answer.url, ORIGIN).searchParams.get('c')

describe('the worker that takes what another app shares', () => {
  it('answers the address the manifest names, inside its own scope', () => {
    expect(CONFIG).toContain("action: '/assets/crm/frontend/recibir'")
    expect(SOURCE).toContain("'/assets/crm/frontend/recibir'")
    expect(CONFIG).toMatch(/importScripts: \[[^\]]*'recibido-sw\.js'/)
  })

  it('keeps a photo with its caption on the phone and opens the page on it', async () => {
    const sw = worker({ cookie: 'ana@tienda.test' })
    const answer = await sw.share({
      files: [photo()],
      title: 'Pantalla rota',
      text: 'Pantalla rota',
    })
    expect(answer.status).toBe(303)
    const [share] = sw.kept()
    expect(answer.url).toBe(`/crm/recibido?c=${share.id}`)
    expect(share).toMatchObject({
      owner: '',
      person: 'ana@tienda.test',
      text: 'Pantalla rota',
      refused: [],
    })
    expect(share.files.map(({ name, type }) => [name, type])).toEqual([
      ['IMG-1.jpg', 'image/jpeg'],
    ])
  })

  it('goes by the bytes of a file, never by its name or the type it claims', async () => {
    const sw = worker()
    await sw.share({
      files: [
        photo('pagina.jpg', text('<!doctype html><script>1</script>')),
        photo('dibujo.jpg', text('<?xml version="1.0"?><svg onload="x"/>')),
        photo('programa.pdf', [0x4d, 0x5a, 0x90, 0]),
        photo('../../etc/factura.exe', text('%PDF-1.4 x')),
        photo('cfdi.txt', text('<?xml version="1.0"?><cfdi:Comprobante/>')),
      ],
    })
    const [share] = sw.kept()
    expect(share.files.map(({ name, type }) => [name, type])).toEqual([
      ['factura.pdf', 'application/pdf'],
      ['cfdi.xml', 'application/xml'],
    ])
    expect(share.refused).toEqual([
      { name: 'pagina.jpg', why: 'kind' },
      { name: 'dibujo.jpg', why: 'kind' },
      { name: 'programa.pdf', why: 'kind' },
    ])
  })

  it('takes ten files and says which did not come in, and refuses a heavy one', async () => {
    const heavy = new File(
      ['%PDF-1.7 ', new Uint8Array(10 * 1024 * 1024)],
      'enorme.pdf',
    )
    const sw = worker()
    await sw.share({
      files: [
        heavy,
        ...Array.from({ length: 11 }, (_, i) => photo(`${i}.jpg`)),
      ],
    })
    const [share] = sw.kept()
    expect(share.files).toHaveLength(10)
    expect(share.refused).toEqual([
      { name: 'enorme.pdf', why: 'big' },
      { name: '10.jpg', why: 'many' },
    ])
  })

  it('takes a clip by its bytes, and no sound or photo that says it is one', async () => {
    const box = (brand) => [0, 0, 0, 24, ...text(`ftyp${brand}`), 0, 0, 0, 0]
    const sw = worker()
    await sw.share({
      files: [
        clip(),
        clip('VID.MOV', box('qt  ')),
        clip('viejo.mp4', box('3gp5')),
        clip('pantalla.mp4', [0x1a, 0x45, 0xdf, 0xa3, 1]),
        clip('nota.mp4', box('M4A ')),
        clip('foto.mp4', box('avif')),
      ],
    })
    const [share] = sw.kept()
    expect(share.files.map(({ name, type }) => [name, type])).toEqual([
      ['taller.mp4', 'video/mp4'],
      ['VID.mov', 'video/quicktime'],
      ['viejo.3gp', 'video/3gpp'],
      ['pantalla.webm', 'video/webm'],
    ])
    expect(share.refused.map(({ name }) => name)).toEqual([
      'nota.mp4',
      'foto.mp4',
    ])
    expect(CONFIG).toContain("'video/*'")
  })

  it('reads every byte of each file wherever the mark between them falls', async () => {
    const PIECE = 4 * 1024 * 1024
    for (const short of [90, 170, 180, 190, 200, 210, 230]) {
      const bytes = new Uint8Array(PIECE - short).fill(45)
      bytes.set(JPEG)
      const sw = worker()
      await sw.share({
        text: 'uno\r\ndos',
        files: [new File([bytes], 'a "b".jpg'), photo('c.jpg')],
      })
      const [share] = sw.kept()
      expect(share.text).toBe('uno\ndos')
      expect(share.files.map(({ name, size }) => [name, size])).toEqual([
        ['a  b.jpg', PIECE - short],
        ['c.jpg', JPEG.length],
      ])
      const last = sw.bytes().find(({ id }) => id === share.files[1].row)
      expect([...new Uint8Array(await last.blob.arrayBuffer())]).toEqual(JPEG)
    }
  })

  it('keeps the bytes apart from the share, and drops them with it', async () => {
    const sw = worker()
    await sw.share({ files: [clip()] })
    const [share] = sw.kept()
    expect(share.files[0].blob).toBeUndefined()
    expect(sw.bytes().map(({ id }) => id)).toEqual([share.files[0].row])
    share.at -= 2 * 60 * 60 * 1000
    share.person = ''
    await sw.share({ text: 'otra' })
    expect(sw.kept().map((one) => one.text)).toEqual(['otra'])
    expect(sw.bytes()).toEqual([])
  })

  it('is written for the oldest browser that loads it, an iPhone included', () => {
    expect(() => parse(SOURCE, { ecmaVersion: 2020 })).not.toThrow()
  })

  it('keeps nothing of a POST another site made, or one inside a frame', async () => {
    const sw = worker()
    for (const from of [
      { origin: 'https://malo.test' },
      { origin: 'https://otra.tienda.test' },
      { destination: 'iframe' },
    ]) {
      const answer = await sw.share({ files: [photo()] }, from)
      expect(answer.url).toBe('/crm/recibido')
    }
    expect(sw.kept()).toEqual([])
  })

  it('takes the share of a Chrome that gives it no origin', async () => {
    const sw = worker()
    await sw.share({ text: 'hola' }, { origin: 'null' })
    await sw.share({ text: 'hola' }, { origin: null })
    expect(sw.kept()).toHaveLength(2)
  })

  it('leaves every other request alone', async () => {
    const sw = worker()
    expect(
      await sw.share({}, { url: `${ORIGIN}/assets/crm/frontend/version.json` }),
    ).toBeUndefined()
    expect(await sw.share({}, { mode: 'cors' })).toBeUndefined()
    expect((await sw.share({}, { method: 'GET' })).url).toBe('/crm/recibido')
  })

  it('with no signal keeps it and says so, with the way in for later', async () => {
    const sw = worker({ online: false })
    const answer = await sw.share({ files: [photo()] })
    const [share] = sw.kept()
    const page = await answer.text()
    expect(answer.status).toBe(200)
    expect(page).toContain('Guardado en este teléfono')
    expect(page).toContain(`/crm/recibido?c=${share.id}`)
    expect(page).toContain("addEventListener('online'")
    expect(page).toContain("fetch('/assets/crm/frontend/version.json'")
  })

  it('says it when the phone has no room, instead of losing it quietly', async () => {
    const sw = worker({ idb: memoryIdb({ full: true }) })
    const answer = await sw.share({ files: [photo()] })
    expect(answer.url).toBe('/crm/recibido?falla=espacio')
  })
})

describe('whose it is', () => {
  let sw
  let store
  beforeEach(async () => {
    vi.resetModules()
    sw = worker({ cookie: 'ana@tienda.test' })
    vi.stubGlobal('indexedDB', sw.idb)
    store = await import('@/utils/recibido')
  })
  afterEach(() => vi.unstubAllGlobals())

  it('is the person who opens it with its key, and stays theirs', async () => {
    // A Chrome that gives no origin: only its key says the share is hers.
    const key = keyOf(await sw.share({ text: 'hola' }, { origin: 'null' }))
    expect(await store.mine('ana@tienda.test')).toEqual([])
    const { share } = await store.claim(key, 'ana@tienda.test')
    expect(share.owner).toBe('ana@tienda.test')
    expect(await store.mine('ana@tienda.test')).toHaveLength(1)
    expect(await store.mine('beto@tienda.test')).toEqual([])
    expect(await store.claim(key, 'beto@tienda.test')).toEqual({ lost: 'gone' })
  })

  it('is offered again without its key, for a day, to the person who shared it', async () => {
    const later = Date.now() + 23 * 3600 * 1000
    await sw.share({ files: [clip()] })
    const [share] = await store.mine('ana@tienda.test', later)
    expect(share.files[0].blob.size).toBe(MP4.length)
    expect(await store.mine('beto@tienda.test')).toEqual([])
    await store.sweep(later)
    expect(sw.kept()).toHaveLength(1)
    await store.sweep(later + 2 * 3600 * 1000)
    expect([...sw.kept(), ...sw.bytes()]).toEqual([])
  })

  it('shared signed out, is offered to nobody who has not its key', async () => {
    const out = worker({ idb: sw.idb, cookie: 'Guest' })
    await out.share({ text: 'uno' })
    expect(await store.mine('ana@tienda.test')).toEqual([])
    expect(await store.mine('')).toEqual([])
  })

  it('keeps a clip a week while it goes up, and the rest of what came with it', async () => {
    const key = keyOf(await sw.share({ files: [clip(), photo(), pdf()] }))
    const { share } = await store.claim(key, 'ana@tienda.test')
    const [video, picture, paper] = share.files
    const post = { name: 'SP-1', title: 'Taller' }
    const record = await store.posted(share, [picture, video], {
      post,
      clip: 'SV-1',
    })
    const [left] = await store.mine('ana@tienda.test')
    expect(left.files.map(({ name }) => name)).toEqual([paper.name])
    const week = Date.now() + 6 * 24 * 3600 * 1000
    await store.sweep(week)
    expect(sw.kept().map(({ id }) => id)).toEqual([record.id])
    const [going] = await store.posts('ana@tienda.test', week)
    expect(going).toMatchObject({ post, clip: 'SV-1', text: '' })
    expect(going.files[0].blob.size).toBe(MP4.length)
    // The worker's own cleaning lets it be too.
    await sw.share({ text: 'otra' })
    expect(sw.bytes()).toHaveLength(1)
    await store.clipDone(record.id)
    expect(sw.bytes()).toEqual([])
  })

  it('is never shown in the session of another person of the phone', async () => {
    const key = keyOf(await sw.share({ files: [photo()] }))
    expect(await store.claim(key, 'beto@tienda.test')).toEqual({
      lost: 'other',
    })
    expect(sw.kept()).toEqual([])
  })

  it('shared signed out, belongs to who signs in with it, for an hour', async () => {
    const out = worker({ idb: sw.idb, cookie: 'Guest' })
    const key = keyOf(await out.share({ text: 'uno' }))
    expect((await store.claim(key, 'beto@tienda.test')).share.text).toBe('uno')
    const late = keyOf(await out.share({ text: 'dos' }))
    expect(
      await store.claim(late, 'beto@tienda.test', Date.now() + 61 * 60 * 1000),
    ).toEqual({ lost: 'gone' })
  })

  it('is forgotten in a day when nobody placed it', async () => {
    const key = keyOf(await sw.share({ text: 'hola' }))
    await store.claim(key, 'ana@tienda.test')
    await store.sweep(Date.now() + 23 * 3600 * 1000)
    expect(sw.kept()).toHaveLength(1)
    await store.sweep(Date.now() + 25 * 3600 * 1000)
    expect(sw.kept()).toEqual([])
  })
})

describe('the page «Recibido»', () => {
  let sw
  let app
  let router
  const at = (selector) => document.querySelector(selector)
  const all = (selector) => [...document.querySelectorAll(selector)]
  const chips = () =>
    all('[data-recibido-lugares] button').map((b) => b.textContent.trim())
  const chosen = () =>
    all('[data-recibido-lugares] button')
      .find(
        (b) =>
          b.getAttribute('aria-pressed') === 'true' ||
          b.getAttribute('aria-checked') === 'true',
      )
      ?.textContent.trim()
  const until = (look) => vi.waitFor(() => expect(look()).toBeTruthy())
  const tap = async (element) => {
    element.click()
    await nextTick()
  }

  async function open(shared, { cookie = 'ana@tienda.test' } = {}) {
    sw = worker({ cookie })
    vi.stubGlobal('indexedDB', sw.idb)
    const key = keyOf(await sw.share(shared))
    const { default: Recibido } = await import('@/pages/Recibido.vue')
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/recibido', name: 'Recibido', component: Recibido },
        { path: '/social', name: 'Social', component: { render: () => null } },
      ],
    })
    await router.push(`/recibido?c=${key}`)
    await mount(Recibido)
  }

  async function mount(Recibido) {
    const host = document.createElement('div')
    document.body.append(host)
    app = createApp(Recibido)
    app.config.globalProperties.__ = window.__
    app.use(router)
    app.mount(host)
    await until(
      () => at('[data-recibido-lugares]') || at('[data-recibido-vacio]'),
    )
  }

  beforeEach(() => {
    window.__ = (message, values) =>
      String(message).replace(/{(\d+)}/g, (_, n) => values?.[n] ?? '')
    URL.createObjectURL = () => 'blob:x'
    URL.revokeObjectURL = () => {}
    Object.assign(mocks, {
      user: 'ana@tienda.test',
      boot: { modules: { archivos: { enabled: true } }, sales_access: true },
      apps: ['taller'],
      assistant: { enabled: true, can_attach: true },
      captura: {
        targets: { 'Purchase Invoice': true },
        records: { Contact: true },
        companies: ['Tienda'],
        default_company: 'Tienda',
      },
    })
    mocks.transfers.mockResolvedValue({ activo: true, cuentas: [{}] })
    mocks.classify.mockResolvedValue({ kind: null })
    mocks.call.mockImplementation(async (method) => {
      if (method === 'taller.api.orders.search_orders')
        return {
          rows: [
            { name: 'RO-2', client_label: 'Karla', device_model: 'iPhone 13' },
            { name: 'RO-1', client_label: 'Luis', device_model: 'Moto G' },
          ],
        }
      if (method === 'frappe.client.has_permission')
        return { has_permission: true }
      if (method === 'doco_marketing.api.social_share.places')
        return mocks.redes()
      if (method === 'doco_marketing.api.social_share.place')
        return mocks.place()
      return []
    })
    mocks.redes.mockRejectedValue(new Error('403'))
    mocks.place.mockResolvedValue({ name: 'SP-9', title: 'Nueva' })
    const kept = new Map()
    vi.stubGlobal('localStorage', {
      getItem: (key) => kept.get(key) ?? null,
      setItem: (key, value) => kept.set(key, value),
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ message: { file_url: '/private/files/x.jpg' } }),
      ),
    )
  })
  afterEach(() => {
    app?.unmount()
    document.body.replaceChildren()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('puts photos of a device on the order in two taps, private and once', async () => {
    await open({ files: [photo('a.jpg'), photo('b.jpg')] })
    await until(() => chosen() === 'Repair order')
    await until(() => all('[data-recibido-registro]').length === 2)
    expect(at('[data-recibido-guardar]')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()

    window.csrf_token = 'tok'
    await tap(at('[data-recibido-registro="RO-2"]'))
    await tap(at('[data-recibido-guardar]'))
    await until(() => at('[data-recibido-listo]'))
    expect(fetch.mock.calls[0][1].headers['X-Frappe-CSRF-Token']).toBe('tok')

    const uploads = fetch.mock.calls.map(([, { body }]) => body)
    expect(uploads.map((body) => body.get('docname'))).toEqual(['RO-2', 'RO-2'])
    expect(uploads.map((body) => body.get('is_private'))).toEqual(['1', '1'])
    const attached = mocks.call.mock.calls.filter(
      ([method]) => method === 'taller.api.orders.attach_photo',
    )
    expect(new Set(attached.map(([, args]) => args.client_uuid)).size).toBe(2)
    expect(sw.kept()).toEqual([])
    expect(at('[data-recibido-listo]').textContent).toContain('Karla')
  })

  it('sends a contact the same photo under the same id when it tries again', async () => {
    await open({ files: [photo('a.jpg'), photo('b.jpg')] })
    await until(() => chips().length)
    await tap(
      all('[data-recibido-lugares] button').find(
        (b) => b.textContent.trim() === 'Contact',
      ),
    )
    await until(() => at('[data-recibido-registro="Contact-1"]'))
    await tap(at('[data-recibido-registro="Contact-1"]'))
    // It got there and its answer did not come back.
    mocks.file.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({})
    await tap(at('[data-recibido-guardar]'))
    await until(() => at('[data-recibido-problema]'))
    await tap(at('[data-recibido-guardar]'))
    await until(() => at('[data-recibido-listo]'))
    const ids = mocks.file.mock.calls.map(([args]) => args.requestId)
    expect(ids).toHaveLength(3)
    expect(ids[1]).toBe(ids[0])
    expect(ids[2]).not.toBe(ids[0])
  })

  it('proposes a place when the reader does not answer in time', async () => {
    mocks.classify.mockReturnValue(new Promise(() => {}))
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      await open({ files: [photo()] })
      await until(() => at('[data-recibido-lectura]'))
      expect(chosen()).toBeUndefined()
      await vi.advanceTimersByTimeAsync(10000)
      expect(chosen()).toBe('Repair order')
    } finally {
      vi.useRealTimers()
    }
  })

  it('never saves on a record a new search took off the screen', async () => {
    await open({ files: [photo('a.jpg'), photo('b.jpg')] })
    await until(() => all('[data-recibido-registro]').length === 2)
    await tap(at('[data-recibido-registro="RO-1"]'))
    const search = at('input[type=search]')
    search.value = 'Karla'
    search.dispatchEvent(new Event('input'))
    await nextTick()
    expect(at('[data-recibido-guardar]')).toBeNull()
  })

  it('leaves the names it finds in sight while a phone searches', async () => {
    const wide = window.innerWidth
    const resize = (width) => {
      window.innerWidth = width
      window.dispatchEvent(new Event('resize'))
    }
    resize(360)
    try {
      await open({ files: [photo('a.jpg'), photo('b.jpg')] })
      await until(() => all('[data-recibido-registro]').length === 2)
      const hidden = () =>
        at('[data-recibido-foto]').closest('section').style.display === 'none'
      expect(hidden()).toBe(false)
      at('input[type=search]').dispatchEvent(new Event('focus'))
      await nextTick()
      expect(hidden()).toBe(true)
      await tap(at('[data-recibido-registro="RO-1"]'))
      expect(hidden()).toBe(false)
      expect(at('[data-recibido-guardar]')).toBeTruthy()
    } finally {
      resize(wide)
    }
  })

  it('lets go of a picked order with a second tap', async () => {
    await open({ files: [photo('a.jpg'), photo('b.jpg')] })
    await until(() => all('[data-recibido-registro]').length === 2)
    await tap(at('[data-recibido-registro="RO-1"]'))
    expect(at('[data-recibido-guardar]')).toBeTruthy()
    await tap(at('[data-recibido-registro="RO-1"]'))
    expect(at('[data-recibido-guardar]')).toBeNull()
  })

  it('keeps what did not get there, and a second try sends only that', async () => {
    await open({ files: [photo('a.jpg'), photo('b.jpg')] })
    await until(() => all('[data-recibido-registro]').length === 2)
    await tap(at('[data-recibido-registro="RO-1"]'))
    fetch
      .mockResolvedValueOnce(
        Response.json({ message: { file_url: '/private/files/a.jpg' } }),
      )
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await tap(at('[data-recibido-guardar]'))
    await until(() => at('[data-recibido-problema]'))
    expect(sw.kept()[0].files.map(({ name }) => name)).toEqual(['b.jpg'])
  })

  it('leads with the payment when it reads a transfer, and hands the receipt over', async () => {
    mocks.classify.mockResolvedValue({
      kind: 'transferencia',
      label: 'Comprobante de transferencia',
      total: 1200,
      currency: 'MXN',
      file: 'F-1',
      staged: true,
    })
    await open({ files: [photo('spei.jpg')] })
    await until(() => chosen() === 'Customer payment')
    expect(at('[data-recibido-lectura]').textContent).toContain('1,200')
    await tap(at('[data-recibido-guardar]'))
    await until(() => at('[data-hoja-pago="spei.jpg"]'))
    expect(sw.kept()).toHaveLength(1)
  })

  it('opens «¿Qué es?» on the paper it already read, and keeps it if closed', async () => {
    const scan = { kind: 'ticket', label: 'Ticket', file: 'F-1', staged: true }
    mocks.classify.mockResolvedValue(scan)
    mocks.camera.mockResolvedValue(null)
    await open({ files: [pdf()] })
    await until(() => chosen() === 'Expense or purchase')
    await tap(at('[data-recibido-guardar]'))
    await until(() => mocks.camera.mock.calls.length)
    expect(mocks.camera.mock.calls[0][0].scan).toEqual(scan)
    expect(mocks.classify).toHaveBeenCalledTimes(1)
    expect(sw.kept()).toHaveLength(1)
    app.unmount()
    app = null
    expect(mocks.discard).toHaveBeenCalledWith('F-1')
  })

  it('offers only what the business has and the person may do', async () => {
    mocks.apps = []
    mocks.boot = { modules: {}, sales_access: false }
    mocks.captura = { targets: {}, records: {}, companies: [] }
    mocks.transfers.mockRejectedValue(new Error('403'))
    await open({ files: [photo()] })
    await until(() => chips().length)
    expect(chips()).toEqual(['Muelle'])
    expect(mocks.classify).not.toHaveBeenCalled()
  })

  it('does not offer an order the person may only read', async () => {
    const answer = mocks.call.getMockImplementation()
    mocks.call.mockImplementation(async (method, args) =>
      method === 'frappe.client.has_permission'
        ? { has_permission: false }
        : answer(method, args),
    )
    await open({ files: [photo('a.jpg'), photo('b.jpg')] })
    await until(() => chips().length)
    expect(chips()).not.toContain('Repair order')
  })

  it('never moves the place the person picked when the reading comes back', async () => {
    let read
    mocks.classify.mockReturnValue(new Promise((resolve) => (read = resolve)))
    await open({ files: [photo()] })
    await until(() => chips().length)
    await tap(
      all('[data-recibido-lugares] button').find(
        (b) => b.textContent.trim() === 'Archivos',
      ),
    )
    read({ kind: 'transferencia', label: 'Comprobante de transferencia' })
    await until(() =>
      at('[data-recibido-lectura]')?.textContent.includes('Comp'),
    )
    expect(chosen()).toBe('Archivos')
    await tap(at('[data-recibido-guardar]'))
    await until(() => at('[data-recibido-listo]'))
    expect(mocks.archivos.mock.calls[0]).toEqual([
      'upload',
      expect.objectContaining({ company: 'Tienda', visibility: 'Private' }),
    ])
  })

  it('hands the assistant the file and the question, and sends nothing', async () => {
    mocks.apps = []
    mocks.boot = { modules: {}, sales_access: false }
    mocks.captura = { targets: {}, records: {}, companies: [] }
    mocks.transfers.mockRejectedValue(new Error('403'))
    await open({ files: [photo()] })
    await until(() => at('[data-recibido-guardar]'))
    await tap(at('[data-recibido-guardar]'))
    await until(() => mocks.attachFiles.mock.calls.length)
    expect(mocks.openAssistant).toHaveBeenCalledWith({
      text: 'Where should this go?',
    })
    expect(mocks.attachFiles.mock.calls[0][0][0].name).toBe('IMG-1.jpg')
  })

  it('drops the key from the address and shows nothing of another person', async () => {
    mocks.user = 'beto@tienda.test'
    await open({ files: [photo()] })
    expect(at('[data-recibido-vacio]')).toBeTruthy()
    expect(at('[data-recibido-perdido]').textContent).toContain(
      'Another person shared that',
    )
    await until(() => !router.currentRoute.value.query.c)
  })

  describe('«Publicación»', () => {
    const CENTRO = { name: 'S-1', shop_name: 'Centro', channels: ['FB Feed'] }
    const PLAYA = { name: 'S-2', shop_name: 'Playa', channels: ['IG Feed'] }
    const DRAFT = {
      name: 'SP-1',
      title: 'Oferta',
      shop: 'S-1',
      status: 'Draft',
      channels: ['FB Feed'],
      pictures: 1,
      video: false,
      thumb: '/files/o.jpg',
    }
    const redes = (shops = [CENTRO], drafts = [DRAFT]) =>
      mocks.redes.mockResolvedValue({ shops, drafts })
    const placed = () =>
      mocks.call.mock.calls
        .filter(([method]) => method.endsWith('social_share.place'))
        .map(([, args]) => ({ ...args, media: JSON.parse(args.media) }))
    const toRedes = async () => {
      await until(() => chips().includes('Post'))
      await tap(
        all('[data-recibido-lugares] button').find(
          (b) => b.textContent.trim() === 'Post',
        ),
      )
      await until(() => at('[data-recibido-registro="nueva"]'))
    }
    const send = async () => {
      await until(() => at('[data-recibido-guardar]'))
      await tap(at('[data-recibido-guardar]'))
    }

    beforeEach(() => {
      let n = 0
      fetch.mockImplementation(async () =>
        Response.json({ message: { file_url: `/files/${++n}.jpg` } }),
      )
      mocks.addVideo.mockImplementation(async () => {
        videos['SV-1'] = { name: 'SV-1', state: 'Uploading' }
        return { name: 'SV-1', networks: {} }
      })
      mocks.dropVideo.mockImplementation((name) => delete videos[name])
    })
    afterEach(() => {
      for (const name of Object.keys(videos)) delete videos[name]
    })

    it('is offered only to whoever works in Redes', async () => {
      await open({ files: [photo('a.jpg'), photo('b.jpg')] })
      await until(() => chips().length)
      expect(chips()).not.toContain('Post')
      app.unmount()
      document.body.replaceChildren()
      redes([], [])
      await open({ files: [photo('a.jpg'), photo('b.jpg')] })
      await until(() => chips().length)
      expect(chips()).not.toContain('Post')
    })

    it('opens a new post with the photos in their order, the text and the branch', async () => {
      redes()
      await open({
        files: [photo('a.jpg'), photo('b.jpg'), photo('c.jpg')],
        text: 'Llegaron',
      })
      await toRedes()
      // Taken out and put back, the first one is still the first.
      const [first] = all('[data-recibido-foto]')
      await tap(first)
      await tap(first)
      expect(at('[data-recibido-sucursal]')).toBeNull()
      await send()
      await until(() => router.currentRoute.value.name === 'Social')
      expect(router.currentRoute.value.query).toEqual({ post: 'SP-9' })
      const names = fetch.mock.calls.map(
        ([, { body }]) => body.get('file').name,
      )
      expect(names).toEqual(['a.jpg', 'b.jpg', 'c.jpg'])
      const [{ body }] = fetch.mock.calls[0].slice(1)
      expect([body.get('is_private'), body.get('doctype')]).toEqual(['0', null])
      expect(placed()).toEqual([
        expect.objectContaining({
          media: [1, 2, 3].map((n) => ({ media_file: `/files/${n}.jpg` })),
          text: 'Llegaron',
          channels: '["FB Feed"]',
          shop: 'S-1',
          post: undefined,
        }),
      ])
      expect(sw.kept()).toHaveLength(1)
      expect(sw.kept()[0]).toMatchObject({
        post: { name: 'SP-9' },
        text: '',
        files: [],
      })
    })

    it('takes a text alone', async () => {
      redes()
      await open({ text: 'Abrimos el domingo' })
      await toRedes()
      await send()
      await until(() => placed().length)
      expect(placed()[0]).toMatchObject({
        media: [],
        text: 'Abrimos el domingo',
      })
    })

    it('asks for the branch when there are several, and remembers it', async () => {
      redes([CENTRO, PLAYA])
      await open({ files: [photo('a.jpg'), photo('b.jpg')] })
      await toRedes()
      expect(at('[data-recibido-guardar]')).toBeNull()
      await tap(at('[data-testid="recibido-sucursal-S-2"]'))
      await send()
      await until(() => placed().length)
      expect(placed()[0]).toMatchObject({
        shop: 'S-2',
        channels: '["IG Feed"]',
      })
      await until(() => localStorage.getItem('recibido:sucursal') === 'S-2')
    })

    it('adds to the draft the person picks, and leaves its networks alone', async () => {
      redes()
      await open({ files: [photo('a.jpg'), photo('b.jpg')] })
      await toRedes()
      await tap(at('[data-recibido-registro="SP-1"]'))
      await send()
      await until(() => placed().length)
      expect(placed()[0]).toMatchObject({ post: 'SP-1', shop: 'S-1' })
      expect(placed()[0].channels).toBeUndefined()
    })

    it('gives a draft with no networks the usual ones of its branch', async () => {
      redes([CENTRO, PLAYA], [{ ...DRAFT, shop: 'S-2', channels: [] }])
      await open({ files: [photo('a.jpg'), photo('b.jpg')] })
      await toRedes()
      await tap(at('[data-recibido-registro="SP-1"]'))
      await send()
      await until(() => placed().length)
      expect(placed()[0]).toMatchObject({
        shop: 'S-2',
        channels: '["IG Feed"]',
      })
    })

    it('says a draft is full before anything goes up', async () => {
      redes([CENTRO], [{ ...DRAFT, pictures: 9 }])
      await open({ files: [photo('a.jpg'), photo('b.jpg')] })
      await toRedes()
      await tap(at('[data-recibido-registro="SP-1"]'))
      await send()
      await until(() => at('[data-recibido-problema]'))
      expect(at('[data-recibido-problema]').textContent).toContain(
        'leave 1 chosen',
      )
      expect(fetch).not.toHaveBeenCalled()
    })

    it('a second try sends the same request and no photo again', async () => {
      redes()
      await open({ files: [photo('a.jpg'), photo('b.jpg')] })
      await toRedes()
      mocks.place.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      await send()
      await until(() => at('[data-recibido-problema]')?.textContent.trim())
      await send()
      await until(() => router.currentRoute.value.name === 'Social')
      expect(fetch).toHaveBeenCalledTimes(2)
      const [one, two] = placed()
      expect(two).toEqual(one)
      expect(one.request_id).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
    })

    it('takes a clip first, reads nothing of it, and keeps it until it is up', async () => {
      redes()
      await open({ files: [clip()], text: 'Así se cambia' })
      await until(() => chosen() === 'Post')
      expect(chips()).toEqual(['Chat', 'Post'])
      expect(mocks.classify).not.toHaveBeenCalled()
      await send()
      await until(() => router.currentRoute.value.name === 'Social')
      const [file, asked] = mocks.addVideo.mock.calls[0]
      expect([file.name, file.type]).toEqual(['taller.mp4', 'video/mp4'])
      expect(asked).toEqual({ shop: 'S-1', channels: ['FB Reel'] })
      expect(placed()[0]).toMatchObject({
        media: [{ video: 'SV-1' }],
        channels: '["FB Reel"]',
      })
      await until(() => sw.kept()[0].clip === 'SV-1')
      expect(sw.bytes()).toHaveLength(1)
      // What a post has is not taken from it when this page closes.
      expect(mocks.dropVideo).not.toHaveBeenCalled()
      videos['SV-1'].state = 'Queued'
      await until(() => !sw.bytes().length)
    })

    it('says which network refuses the clip and why, and the clip stays', async () => {
      redes()
      mocks.addVideo.mockResolvedValueOnce({
        name: null,
        networks: {
          'FB Reel': 'Dura 2:10 y admite hasta 1:30.',
          'IG Reel': '',
          'IG Story': 'Dura 2:10 y admite hasta 1:00.',
        },
      })
      await open({ files: [clip()] })
      await until(() => chosen() === 'Post')
      await send()
      await until(() => at('[data-recibido-problema]'))
      const said = at('[data-recibido-problema]').textContent
      expect(said).toContain('Reel de Facebook: Dura 2:10 y admite hasta 1:30.')
      expect(said).not.toContain('Instagram')
      expect(placed()).toEqual([])
      expect(sw.bytes()).toHaveLength(1)
      // One tap takes it to a network that does admit it.
      expect(
        all('[data-recibido-en-otra]').map((b) => b.textContent.trim()),
      ).toEqual(['Publicarlo en Reel de Instagram'])
      await tap(at('[data-recibido-en-otra]'))
      await until(() => placed().length)
      expect(mocks.addVideo.mock.calls[1][1].channels).toEqual(['IG Reel'])
      expect(placed()[0].channels).toBe('["IG Reel"]')
    })

    it('a clip no post took does not go on going up', async () => {
      redes()
      mocks.place.mockRejectedValue(new Error('no'))
      await open({ files: [clip()] })
      await until(() => chosen() === 'Post')
      await send()
      await until(() => at('[data-recibido-problema]'))
      app.unmount()
      app = null
      await until(() => mocks.dropVideo.mock.calls.length)
      expect(mocks.dropVideo).toHaveBeenCalledWith('SV-1')
    })

    it('says who to ask when the account opens nothing for a clip', async () => {
      mocks.boot = { modules: {}, sales_access: false }
      sw = null
      const opening = open({ files: [clip()] })
      await until(() => at('[data-recibido-sin-lugar]'))
      expect(at('[data-recibido-lugares]')).toBeNull()
      app.unmount()
      app = null
      document.body.innerHTML = '<i data-recibido-vacio></i>'
      await opening
    })

    it('comes back to a reload with what the person had chosen', async () => {
      redes([CENTRO, PLAYA])
      await open({ files: [photo('a.jpg'), photo('b.jpg'), photo('c.jpg')] })
      await toRedes()
      await tap(all('[data-recibido-foto]')[1])
      await tap(at('[data-recibido-registro="SP-1"]'))
      await until(() => sw.kept()[0].desk?.target === 'SP-1')
      app.unmount()
      document.body.replaceChildren()
      const { default: Recibido } = await import('@/pages/Recibido.vue')
      await mount(Recibido)
      await until(() => chosen() === 'Post')
      await until(() => at('[data-recibido-guardar]'))
      expect(
        at('[data-recibido-registro="SP-1"]').getAttribute('aria-current'),
      ).toBe('true')
      expect(
        all('[data-recibido-foto]').map((b) => b.getAttribute('aria-pressed')),
      ).toEqual(['true', 'false', 'true'])
      await send()
      await until(() => placed().length)
      expect(placed()[0]).toMatchObject({ post: 'SP-1' })
      expect(fetch).toHaveBeenCalledTimes(2)
    })

    it('says nothing about the iPhone on an iPhone', async () => {
      const agent = vi
        .spyOn(navigator, 'userAgent', 'get')
        .mockReturnValue(
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
        )
      mocks.user = 'beto@tienda.test'
      await open({ files: [photo()] })
      expect(document.body.textContent).not.toMatch(/iPhone|Android/)
      agent.mockRestore()
    })
  })

  it('deletes it from the phone on the second tap', async () => {
    await open({ text: 'hola' })
    await tap(at('[data-recibido-descartar]'))
    expect(sw.kept()).toHaveLength(1)
    await tap(at('[data-recibido-descartar]'))
    await until(() => at('[data-recibido-vacio]'))
    expect(sw.kept()).toEqual([])
  })
})

describe('what waits on the phone, on every other page', () => {
  let sw
  let app
  let router
  let store
  const at = (selector) => document.querySelector(selector)
  const words = () => at('[data-recibido-aviso]')?.textContent.trim()
  const post = { name: 'SP-1', title: 'Oferta' }

  async function shell() {
    const { default: Strip } = await import(
      '@/components/recibido/RecibidoStrip.vue'
    )
    const page = { render: () => null }
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/hoy', name: 'Hoy', component: page },
        { path: '/recibido', name: 'Recibido', component: page },
        { path: '/social', name: 'Social', component: page },
      ],
    })
    await router.push('/hoy')
    const host = document.createElement('div')
    document.body.append(host)
    app = createApp(Strip)
    app.config.globalProperties.__ = window.__
    app.use(router)
    app.mount(host)
  }
  async function placedClip() {
    await sw.share({ files: [clip()] })
    const [share] = await store.mine(mocks.user)
    return store.posted(share, share.files, { post, clip: 'SV-1' })
  }

  beforeEach(async () => {
    window.__ = (message, values) =>
      String(message).replace(/{(\d+)}/g, (_, n) => values?.[n] ?? '')
    mocks.user = 'ana@tienda.test'
    sw = worker({ cookie: 'ana@tienda.test' })
    vi.stubGlobal('indexedDB', sw.idb)
    store = await import('@/utils/recibido')
    mocks.call.mockResolvedValue({
      status: 'Draft',
      media: [{ video: 'SV-1' }],
    })
    mocks.refreshVideos.mockImplementation(async () => {
      videos['SV-1'] = { name: 'SV-1', state: 'Uploading', size: 100 }
    })
    mocks.resumeVideo.mockImplementation((name) => {
      Object.assign(videos[name], { signal: 'sending', received: 40 })
    })
  })
  afterEach(() => {
    app?.unmount()
    app = null
    document.body.replaceChildren()
    for (const name of Object.keys(videos)) delete videos[name]
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('offers again what came with no signal, until it has a place', async () => {
    await sw.share({ files: [photo()] })
    await shell()
    await vi.waitFor(() => expect(words()).toMatch(/waiting for a place/))
    at('[data-recibido-aviso] button').click()
    await vi.waitFor(() =>
      expect(router.currentRoute.value.name).toBe('Recibido'),
    )
    await vi.waitFor(() => expect(words()).toBeUndefined())
  })

  it('offers nothing of another person, and lets go when told «Ahora no»', async () => {
    const beto = worker({ idb: sw.idb, cookie: 'beto@tienda.test' })
    await beto.share({ text: 'de Beto' })
    await sw.share({ text: 'uno' })
    await sw.share({ text: 'dos' })
    await shell()
    await vi.waitFor(() => expect(words()).toMatch(/^2 things/))
    at('[data-recibido-aviso-cerrar]').click()
    await vi.waitFor(() => expect(words()).toBeUndefined())
    expect(sw.kept()).toHaveLength(3)
  })

  it('goes on with a clip that closing Muelle cut, from the copy kept here', async () => {
    await placedClip()
    await shell()
    await vi.waitFor(() => expect(words()).toBe('Uploading the video, 40 %'))
    const [name, file] = mocks.resumeVideo.mock.calls[0]
    expect([name, file.name, file.size]).toEqual([
      'SV-1',
      'taller.mp4',
      MP4.length,
    ])
    videos['SV-1'].signal = 'waiting'
    await vi.waitFor(() => expect(words()).toMatch(/waits for the signal/))
    videos['SV-1'].signal = 'stopped'
    await vi.waitFor(() => expect(words()).toMatch(/stopped/))
    videos['SV-1'].state = 'Queued'
    await vi.waitFor(() => expect(sw.bytes()).toEqual([]))
    await vi.waitFor(() => expect(words()).toBeUndefined())
  })

  it('goes on with it also when the composer already read its state', async () => {
    await placedClip()
    videos['SV-1'] = { name: 'SV-1', state: 'Uploading', size: 100 }
    await shell()
    await vi.waitFor(() => expect(mocks.resumeVideo).toHaveBeenCalled())
  })

  it('asks nothing to whoever leaves while a clip kept here goes up', async () => {
    const leaving = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    const ask = (event) => event.preventDefault()
    window.addEventListener('beforeunload', ask)
    await placedClip()
    await shell()
    await vi.waitFor(() => expect(words()).toMatch(/^Uploading/))
    expect(leaving()).toBe(false)
    // One picked in the composer has no copy here: the question stands.
    videos['SV-2'] = { name: 'SV-2', state: 'Uploading', signal: 'sending' }
    expect(leaving()).toBe(true)
    window.removeEventListener('beforeunload', ask)
  })

  it('lets go of a clip whose post no longer has it', async () => {
    await placedClip()
    mocks.call.mockResolvedValue({ status: 'Draft', media: [] })
    await shell()
    await vi.waitFor(() => expect(sw.bytes()).toEqual([]))
    expect(mocks.resumeVideo).not.toHaveBeenCalled()
  })

  it('keeps the clip when the server does not answer', async () => {
    const { resumeClip } = await import('@/components/recibido/clip')
    const record = await placedClip()
    mocks.call.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(resumeClip(record)).rejects.toThrow()
    expect(sw.bytes()).toHaveLength(1)
  })
})

describe('what is written on a publication that came from a share', () => {
  let sw
  let store
  let form
  let shown
  let app
  let saved
  const POST = {
    name: 'SP-1',
    title: 'Oferta',
    channels: ['FB Feed'],
    captions: { 'FB Feed': 'Hola' },
    media: [{ media_file: '', video: 'SV-1', media_type: 'Video' }],
    scheduled_time: '',
  }
  const open = (values = {}) => {
    form.value = { ...structuredClone(POST), ...values }
    shown.value = true
  }
  const kept = () => sw.kept()[0]?.kept

  /** Another visit: the page is gone at once, and its composer starts over. */
  async function visit() {
    app?.unmount()
    const { keepWriting } = await import('@/composables/postWriting')
    form = ref({ name: '', media: [] })
    shown = ref(false)
    app = createApp({ setup: () => (keepWriting(form, shown), () => null) })
    app.mount(document.createElement('div'))
  }

  beforeEach(async () => {
    window.__ = (message) => message
    mocks.user = 'ana@tienda.test'
    saved = '2026-12-24 10:00:00'
    mocks.call.mockImplementation(async () => ({ modified: saved }))
    sw = worker({ cookie: 'ana@tienda.test' })
    vi.stubGlobal('indexedDB', {
      ...sw.idb,
      databases: async () => [{ name: 'muelle-recibido' }],
    })
    store = await import('@/utils/recibido')
    await sw.share({ files: [photo()] })
    const [share] = await store.mine(mocks.user)
    await store.posted(share, share.files, {
      post: { name: 'SP-1', title: 'Oferta' },
    })
    await visit()
  })
  afterEach(() => {
    app?.unmount()
    app = null
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })
  const write = async (words) => {
    open()
    await nextTick()
    // Once the phone has found the share, every word is kept.
    await vi.waitFor(async () => {
      form.value.captions['FB Feed'] = `${words}.`
      form.value.captions['FB Feed'] = words
      await nextTick()
      expect(kept()?.written.captions['FB Feed']).toBe(words)
    })
  }

  it('comes back after a reload, also with the clip ready meanwhile', async () => {
    await write('Hola, llegaron')
    await visit()
    const media = [{ ...POST.media[0], media_file: '/files/v.mp4' }]
    open({ media })
    await vi.waitFor(() =>
      expect(form.value.captions['FB Feed']).toBe('Hola, llegaron'),
    )
    expect(form.value.media).toEqual(media)
  })

  it('comes back after the composer closed without saving', async () => {
    await write('Hola, llegaron')
    shown.value = false
    await nextTick()
    open()
    await vi.waitFor(() =>
      expect(form.value.captions['FB Feed']).toBe('Hola, llegaron'),
    )
  })

  it('goes away for good when the person discards it', async () => {
    const { toast } = await import('frappe-ui')
    const said = vi.spyOn(toast, 'info').mockImplementation(() => {})
    await write('Hola, llegaron')
    await visit()
    open()
    await vi.waitFor(() => expect(said).toHaveBeenCalled())
    said.mock.calls[0][1].action.onClick()
    await vi.waitFor(() => expect(form.value.captions['FB Feed']).toBe('Hola'))
    await vi.waitFor(() => expect(kept()).toBeNull())
    said.mockRestore()
  })

  it('is gone once it is saved', async () => {
    await write('Hola, llegaron')
    saved = '2026-12-24 10:05:00'
    shown.value = false
    await vi.waitFor(() => expect(sw.kept()).toEqual([]))
  })

  it('never goes over what somebody else saved', async () => {
    await write('Hola, llegaron')
    await visit()
    open({ captions: { 'FB Feed': 'Lo de Beto' } })
    await vi.waitFor(() => expect(kept()).toBeNull())
    expect(form.value.captions['FB Feed']).toBe('Lo de Beto')
  })

  it('leaves alone a publication that did not come from a share', async () => {
    open({ name: 'SP-2' })
    await nextTick()
    form.value.captions['FB Feed'] = 'Otra'
    shown.value = false
    await nextTick()
    expect(mocks.call).not.toHaveBeenCalled()
    expect(sw.kept()).toHaveLength(1)
  })
})

describe('a share taken to a chat', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    window.__ = (message) => message
  })
  afterEach(() => vi.useRealTimers())

  async function setup() {
    const { ref } = await import('vue')
    const inbox = {
      activeDeal: ref('CRM-DEAL-9'),
      composerDraft: ref(null),
      setComposerDraft: vi.fn((draft) => (inbox.composerDraft.value = draft)),
    }
    vi.doMock('@/composables/inbox', () => inbox)
    const { openChatWith } = await import('@/components/recibido/alChat')
    const router = {
      currentRoute: { value: { name: 'Inbox', query: { deal: 'CRM-DEAL-1' } } },
      push: vi.fn(async () => {}),
    }
    return { inbox, openChatWith, router }
  }
  const chat = { doctype: 'CRM Deal', name: 'CRM-DEAL-1' }

  it('waits for that chat, and is placed only when its composer took it', async () => {
    const { inbox, openChatWith, router } = await setup()
    const taken = openChatWith(router, chat, { attach: '/files/x.jpg' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(inbox.setComposerDraft).not.toHaveBeenCalled()
    inbox.activeDeal.value = 'CRM-DEAL-1'
    await vi.advanceTimersByTimeAsync(600)
    expect(inbox.setComposerDraft).toHaveBeenCalledWith({
      attach: '/files/x.jpg',
    })
    inbox.composerDraft.value = null // WhatsAppBox applied it
    await vi.advanceTimersByTimeAsync(400)
    expect(await taken).toBe(true)
  })

  it('stays in «Recibido» when the person goes elsewhere first', async () => {
    const { inbox, openChatWith, router } = await setup()
    const taken = openChatWith(router, chat, { text: 'hola' })
    await vi.advanceTimersByTimeAsync(400)
    router.currentRoute.value = { name: 'Hoy', query: {} }
    await vi.advanceTimersByTimeAsync(400)
    expect(await taken).toBe(false)
    expect(inbox.composerDraft.value).toBeNull()
  })
})
