// «Compartir › Muelle»: public/recibido-sw.js takes the POST Android makes and
// keeps it on the phone; utils/recibido.js gives it to the person it belongs to;
// pages/Recibido.vue puts it where they say.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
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
}))
vi.mock('frappe-ui', async (original) => ({
  ...(await original()),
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
const pdf = (name = 'recibo.pdf') =>
  new File([new Uint8Array(text('%PDF-1.7 x'))], name, {
    type: 'application/pdf',
  })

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
    const form = new FormData()
    for (const [key, value] of Object.entries(words)) form.append(key, value)
    for (const file of files) form.append('files', file)
    let answer
    handler({
      request: {
        url,
        method,
        mode,
        destination,
        headers: new Headers(origin === null ? {} : { origin }),
        formData: async () => form,
      },
      respondWith: (value) => (answer = value),
    })
    return answer
  }
  return {
    idb,
    share,
    kept: () => idb.rows('muelle-recibido', 'compartidos'),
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
    const heavy = pdf('enorme.pdf')
    Object.defineProperty(heavy, 'size', { value: 11 * 1024 * 1024 })
    const form = [
      heavy,
      ...Array.from({ length: 11 }, (_, i) => photo(`${i}.jpg`)),
    ]
    const sw = worker()
    // FormData copies a File, so the heavy one is handed over as it is.
    const getAll = vi
      .spyOn(FormData.prototype, 'getAll')
      .mockImplementation(() => form)
    await sw.share()
    getAll.mockRestore()
    const [share] = sw.kept()
    expect(share.files).toHaveLength(10)
    expect(share.refused).toEqual([
      { name: 'enorme.pdf', why: 'big' },
      { name: '10.jpg', why: 'many' },
    ])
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
    const key = keyOf(await sw.share({ text: 'hola' }))
    expect(await store.mine('ana@tienda.test')).toEqual([])
    const { share } = await store.claim(key, 'ana@tienda.test')
    expect(share.owner).toBe('ana@tienda.test')
    expect(await store.mine('ana@tienda.test')).toHaveLength(1)
    expect(await store.mine('beto@tienda.test')).toEqual([])
    expect(await store.claim(key, 'beto@tienda.test')).toEqual({ lost: 'gone' })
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
      routes: [{ path: '/recibido', name: 'Recibido', component: Recibido }],
    })
    await router.push(`/recibido?c=${key}`)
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
      return []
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

  it('deletes it from the phone on the second tap', async () => {
    await open({ text: 'hola' })
    await tap(at('[data-recibido-descartar]'))
    expect(sw.kept()).toHaveLength(1)
    await tap(at('[data-recibido-descartar]'))
    await until(() => at('[data-recibido-vacio]'))
    expect(sw.kept()).toEqual([])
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
