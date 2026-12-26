import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import '@/uiHost'
import Archivos from '@/pages/Archivos.vue'
import { loadArchivosBoot } from '@/composables/useArchivos'
import { forgetAhead } from '@/components/archivos/archivoWrites'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'Badge',
    'Button',
    'Dialog',
    'Dropdown',
    'FormControl',
    'LoadingIndicator',
    'call',
    'createResource',
    'getConfig',
    'setConfig',
    'toast',
  ]),
)

// Archivos at the tap: «Archivar sin vincular», «Vincular» and «Guardar datos»
// answer on screen at once and queue per document with the version the write
// before left; «Crear compra» opens in the SPA; Explorar's moves offer «Deshacer».

const V1 = '2026-12-19 10:00:00.000001'
const V2 = '2026-12-19 10:00:05.000001'
const V3 = '2026-12-19 10:00:09.000001'
const UUID = 'A1B2C3D4-E5F6-4711-8899-AABBCCDDEEFF'
const NOT_REVIEWER =
  'Laura recibió este documento. Solo esa persona o quien tenga asignada su revisión puede clasificarlo o vincularlo.'

const row = (name, extra = {}) => ({
  name,
  title: `Ticket ${name}`,
  company: 'Doco MX',
  visibility: 'Company',
  document_kind: 'Receipt',
  status: 'Review',
  filename: `${name}.txt`,
  media_type: 'text/plain',
  modified: V1,
  can_edit: true,
  ...extra,
})
const detailOf = (name, extra = {}) => ({
  ...row(name),
  extracted_text: 'Total 120.00',
  file_url: `/private/files/${name}.txt`,
  owner_label: 'Ana',
  received_by_me: true,
  can_assign: false,
  review_assignee: '',
  links: [],
  tasks: [],
  extraction: {},
  ...extra,
})

const cfdiCard = {
  document: 'DOC-1',
  modified: V1,
  available: true,
  source: 'xml',
  direction: 'received',
  card: {
    uuid: UUID,
    tipo: 'I',
    stamped: true,
    total: 1160,
    moneda: 'MXN',
    emisor: { rfc: 'AAA010101AAA', nombre: 'Refacciones del Norte' },
    receptor: { rfc: 'DOC010101XX1', nombre: 'Doco MX' },
    conceptos: [
      {
        descripcion: 'Pantalla iPhone 12',
        cantidad: 2,
        valor_unitario: 500,
        importe: 1000,
      },
    ],
  },
  party: { doctype: 'Supplier', name: 'REFNORTE', title: 'Refacciones' },
  records: [],
  sat: {},
  purchase: { allowed: true, reason: '', existing: null },
  can_edit: true,
}
function deferred() {
  let resolve, reject
  const promise = new Promise((ok, no) => {
    resolve = ok
    reject = no
  })
  return { promise, resolve, reject }
}
const refusal = (message, code = 'not_reviewer', status = 403) => ({
  __error: true,
  status,
  body: {
    exc_type: status === 417 ? 'TimestampMismatchError' : 'PermissionError',
    guard: { code, message, actions: [] },
  },
})

let app, root, router
// `routes` maps a method's last part to an answer, a function of the args
// (it may return a promise), or a list answered one call at a time.
async function mountAt(path, routes) {
  const calls = []
  const fallback = {
    boot: {
      enabled: true,
      company: 'Doco MX',
      companies: ['Doco MX'],
      kinds: ['Receipt', 'Invoice'],
      link_types: ['Supplier'],
      user: 'ana@example.invalid',
    },
    queue: {
      documents: [row('DOC-1'), row('DOC-2'), row('DOC-3')],
      page: 1,
      has_more: false,
      counts: { por_clasificar: 3, ayuda: 0, archivo: 0 },
    },
    detail: (args) => detailOf(args.name),
    suggest: [],
    folders: { folders: [] },
    summary: { total: 0, kinds: {}, trash: 0 },
  }
  const answers = { ...fallback, ...routes }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      const method = String(url).split('/api/method/')[1] || ''
      const args = init?.body ? JSON.parse(init.body) : {}
      calls.push([method, args])
      const key = method.split('.').pop()
      let answer = answers[key]
      if (Array.isArray(answer))
        answer = answer.length > 1 ? answer.shift() : answer[0]
      if (typeof answer === 'function') answer = await answer(args)
      if (answer?.__error)
        return {
          ok: false,
          status: answer.status,
          json: async () => answer.body,
        }
      return {
        ok: true,
        status: 200,
        json: async () => ({ message: answer ?? {} }),
      }
    }),
  )
  await loadArchivosBoot({ refresh: true })
  const blank = { render: () => null }
  router = createRouter({
    history: createMemoryHistory('/crm'),
    routes: [
      { path: '/archivos', name: 'Archivos', component: Archivos },
      { path: '/gastos/factura/:name', name: 'GastoFactura', component: blank },
    ],
  })
  router.push(path)
  await router.isReady()
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp({ render: () => h(Archivos) })
  app.use(router)
  app.config.globalProperties.__ = globalThis.__
  app.mount(root)
  await flush()
  return calls
}
async function flush() {
  for (let i = 0; i < 8; i++) {
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0)
    else await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
const visible = (el) => !el.closest('[style*="display: none"]')
function button(label, within = root) {
  return [...within.querySelectorAll('button')].find(
    (b) => b.textContent.trim() === label && visible(b),
  )
}
async function click(el) {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await flush()
}
const here = () => router.currentRoute.value
const listed = () =>
  [...root.querySelectorAll('ul[aria-label] li button[data-key-row]')].map(
    (b) => b.textContent,
  )
const named = (calls, method) =>
  calls.filter(([m]) => m.split('.').pop() === method)

afterEach(() => {
  // What a page read ahead stays with its own test.
  for (const name of ['DOC-1', 'DOC-2', 'DOC-3', 'DOC-9']) forgetAhead(name)
  // and so does a draft a form kept
  sessionStorage.clear()
  app?.unmount()
  root?.remove()
  document.body.innerHTML = ''
  app = root = router = null
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('archivosAlToque', () => {
  describe('«Archivar sin vincular»', () => {
    it('the row leaves and the next document opens before set_status answers; one quiet queue read follows', async () => {
      const saved = deferred()
      const calls = await mountAt('/archivos?document=DOC-1', {
        set_status: () => saved.promise,
      })
      expect(named(calls, 'queue')).toHaveLength(1)
      await click(button('File without linking'))
      // The write is still on its way.
      expect(here().query.document).toBe('DOC-2')
      expect(listed().some((t) => t.includes('Ticket DOC-1'))).toBe(false)
      expect(named(calls, 'set_status')[0][1]).toEqual({
        name: 'DOC-1',
        status: 'Archived',
        expected_modified: V1,
        fila: 0,
      })
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        saved.resolve({ name: 'DOC-1', status: 'Archived', modified: V2 })
        await flush()
        // Opening the next document read no queue; the run's one quiet read follows it.
        expect(named(calls, 'queue')).toHaveLength(1)
        await vi.advanceTimersByTimeAsync(900)
        await flush()
        expect(named(calls, 'queue')).toHaveLength(2)
      } finally {
        vi.useRealTimers()
      }
    })

    it('opening a row reads the document, never the queue again', async () => {
      const calls = await mountAt('/archivos', {})
      const second = [...root.querySelectorAll('button[data-key-row]')].find(
        (b) => b.textContent.includes('Ticket DOC-2'),
      )
      await click(second)
      expect(here().query.document).toBe('DOC-2')
      expect(named(calls, 'queue')).toHaveLength(1)
      expect(root.querySelector('h2').textContent).toContain('Ticket DOC-2')
    })

    it('«Guardar datos» then «Archivar»: the archive carries the version the save left', async () => {
      const classified = deferred()
      const calls = await mountAt('/archivos?document=DOC-1', {
        classify: () => classified.promise,
        set_status: (args) => ({
          name: 'DOC-1',
          status: args.status,
          modified: V3,
        }),
      })
      const title = [...root.querySelectorAll('input')].find(
        (input) => input.value === 'Ticket DOC-1',
      )
      title.value = 'Luz de diciembre'
      title.dispatchEvent(new Event('input'))
      await flush()
      await click(button('Save details'))
      // The form reads saved at the tap.
      expect(button('Save details').disabled).toBe(true)
      await click(button('File without linking'))
      // Queued behind the save: nothing sent yet.
      expect(named(calls, 'set_status')).toHaveLength(0)
      expect(named(calls, 'classify')[0][1].expected_modified).toBe(V1)
      classified.resolve(
        detailOf('DOC-1', { title: 'Luz de diciembre', modified: V2 }),
      )
      await flush()
      expect(named(calls, 'set_status')[0][1]).toMatchObject({
        status: 'Archived',
        expected_modified: V2,
      })
    })

    it('a refusal puts the row back and reopens the document with the server’s sentence', async () => {
      const refused = deferred()
      await mountAt('/archivos?document=DOC-1', {
        set_status: () => refused.promise,
      })
      await click(button('File without linking'))
      expect(here().query.document).toBe('DOC-2')
      refused.resolve(refusal(NOT_REVIEWER))
      await flush()
      await flush()
      expect(here().query.document).toBe('DOC-1')
      expect(listed()[0]).toContain('Ticket DOC-1')
      expect(root.textContent).toContain(NOT_REVIEWER)
    })

    it('a refusal that comes after Archivos closed still says why, with «Abrir»', async () => {
      const error = vi.spyOn(toast, 'error')
      const refused = deferred()
      await mountAt('/archivos?document=DOC-1', {
        set_status: () => refused.promise,
      })
      await click(button('File without linking'))
      // The worker leaves the module before the answer.
      app.unmount()
      app = null
      refused.resolve(refusal(NOT_REVIEWER))
      await flush()
      // The toast names the document it is about.
      const [said, options] = error.mock.lastCall
      expect(said).toBe('Ticket DOC-1')
      expect(options.description).toBe(NOT_REVIEWER)
      expect(options.action.label).toBe('Open')
      await router.push('/gastos/factura/ACC-PINV-0001')
      options.action.onClick()
      await flush()
      expect(here().name).toBe('Archivos')
      expect(here().query).toEqual({ company: 'Doco MX', document: 'DOC-1' })
    })

    it('a refusal that comes while the worker is in an Explorar view says why in a toast, and «Abrir» brings the document back', async () => {
      const error = vi.spyOn(toast, 'error')
      const refused = deferred()
      await mountAt('/archivos?company=Doco%20MX&document=DOC-1', {
        set_status: () => refused.promise,
        files: { items: [], page: 1, has_more: false, total: 0 },
      })
      await click(button('File without linking'))
      // Recientes has no document pane: a quiet return there would say nothing.
      await router.push({ query: { company: 'Doco MX', view: 'recientes' } })
      await flush()
      refused.resolve(refusal(NOT_REVIEWER))
      await flush()
      await flush()
      expect(here().query).toEqual({ company: 'Doco MX', view: 'recientes' })
      const [said, options] = error.mock.lastCall
      expect(said).toBe('Ticket DOC-1')
      expect(options.description).toBe(NOT_REVIEWER)
      options.action.onClick()
      await flush()
      await flush()
      expect(here().query).toEqual({ company: 'Doco MX', document: 'DOC-1' })
      expect(root.textContent).toContain(NOT_REVIEWER)
    })

    it('a refused «Guardar datos» stops the «Archivar» queued behind it: one return, with the typed data', async () => {
      const refused = deferred()
      const calls = await mountAt('/archivos?document=DOC-1', {
        classify: () => refused.promise,
      })
      const title = [...root.querySelectorAll('input')].find(
        (input) => input.value === 'Ticket DOC-1',
      )
      title.value = 'Luz de diciembre'
      title.dispatchEvent(new Event('input'))
      await flush()
      await click(button('Save details'))
      await click(button('File without linking'))
      expect(here().query.document).toBe('DOC-2')
      refused.resolve(refusal(NOT_REVIEWER))
      await flush()
      await flush()
      // The archive was never sent; the document is back once, with what was typed.
      expect(named(calls, 'set_status')).toHaveLength(0)
      expect(here().query.document).toBe('DOC-1')
      expect(listed()[0]).toContain('Ticket DOC-1')
      expect(
        [...root.querySelectorAll('input')].some(
          (input) => input.value === 'Luz de diciembre',
        ),
      ).toBe(true)
      expect(root.textContent.split(NOT_REVIEWER)).toHaveLength(2)
    })

    it('a lost answer reads the document once: saved after all, the row stays off', async () => {
      let lost = false
      const calls = await mountAt('/archivos?document=DOC-1', {
        set_status: () => {
          lost = true
          throw new TypeError('Failed to fetch')
        },
        detail: (args) =>
          detailOf(args.name, {
            status: lost && args.name === 'DOC-1' ? 'Archived' : 'Review',
            modified: lost && args.name === 'DOC-1' ? V2 : V1,
          }),
      })
      await click(button('File without linking'))
      await flush()
      expect(here().query.document).toBe('DOC-2')
      expect(listed().some((t) => t.includes('Ticket DOC-1'))).toBe(false)
      await vi.waitFor(() =>
        expect(
          named(calls, 'detail').filter(([, a]) => a.name === 'DOC-1'),
        ).toHaveLength(2),
      )
      expect(root.textContent).not.toContain('No connection')
    })

    it('«Deshacer» brings the row and its document back and queues «Volver a revisar» behind the archive', async () => {
      const success = vi.spyOn(toast, 'success')
      const calls = await mountAt('/archivos?document=DOC-1', {
        set_status: (args) => ({
          name: 'DOC-1',
          status: args.status,
          modified: args.status === 'Archived' ? V2 : V3,
        }),
      })
      await click(button('File without linking'))
      const [said, options] = success.mock.lastCall
      expect(said).toBe('Filed without linking')
      expect(options.action.label).toBe('Undo')
      options.action.onClick()
      await flush()
      expect(here().query.document).toBe('DOC-1')
      expect(listed()[0]).toContain('Ticket DOC-1')
      expect(named(calls, 'set_status').map(([, a]) => a)).toEqual([
        { name: 'DOC-1', status: 'Archived', expected_modified: V1, fila: 0 },
        { name: 'DOC-1', status: 'Review', expected_modified: V2, fila: 0 },
      ])
    })
  })

  describe('«Vincular»', () => {
    it('the confirm closes at the tap and the next document opens while the link saves', async () => {
      const linked = deferred()
      const calls = await mountAt('/archivos?document=DOC-1', {
        suggest: [
          [
            {
              doctype: 'Supplier',
              name: 'SUP-1',
              title: 'Refacciones del Norte',
              reason: 'Mismo RFC',
            },
          ],
        ],
        link: () => linked.promise,
      })
      await click(button('Link document'))
      const confirm = [...document.body.querySelectorAll('button')].filter(
        (b) => b.textContent.trim() === 'Link document',
      )
      await click(confirm[confirm.length - 1])
      expect(here().query.document).toBe('DOC-2')
      expect(named(calls, 'link')[0][1]).toEqual({
        name: 'DOC-1',
        reference_doctype: 'Supplier',
        reference_name: 'SUP-1',
        expected_modified: V1,
        fila: 0,
      })
      linked.resolve({ name: 'DOC-1', status: 'Linked', modified: V2 })
      await flush()
      expect(listed().some((t) => t.includes('Ticket DOC-1'))).toBe(false)
    })
  })

  describe('«Crear compra desde este CFDI»', () => {
    it('opens «Creando la compra…» in the SPA at the tap and the purchase in its place', async () => {
      const created = deferred()
      const card = cfdiCard
      const calls = await mountAt('/archivos?document=DOC-1', {
        detail: (args) =>
          detailOf(args.name, { media_type: 'application/xml' }),
        card,
        create_purchase: () => created.promise,
      })
      await click(button('Create purchase from this CFDI'))
      expect(here().query).toMatchObject({ document: 'DOC-1', compra: UUID })
      const creating = root.querySelector('[data-compra-creando]')
      expect(creating.textContent).toContain('Creating the purchase…')
      expect(creating.textContent).toContain('Refacciones del Norte')
      expect(creating.textContent).toContain('Pantalla iPhone 12')
      expect(named(calls, 'create_purchase')[0][1]).toEqual({
        name: 'DOC-1',
        expected_modified: V1,
        fila: 0,
      })
      created.resolve({
        status: 'created',
        purchase_invoice: 'ACC-PINV-0009',
        open_url:
          '/crm/gastos/factura/ACC-PINV-0009?return_to=%2Fcrm%2Farchivos%3Fdocument%3DDOC-1&return_label=Archivos',
      })
      await flush()
      expect(here().path).toBe('/gastos/factura/ACC-PINV-0009')
    })

    it('another row opened while the purchase is created: the refusal comes as a toast, the other document stays', async () => {
      const error = vi.spyOn(toast, 'error')
      const created = deferred()
      const refused = 'Este CFDI no está dirigido al RFC de la empresa.'
      await mountAt('/archivos?document=DOC-1', {
        detail: (args) =>
          detailOf(args.name, {
            media_type:
              args.name === 'DOC-1' ? 'application/xml' : 'text/plain',
          }),
        card: cfdiCard,
        create_purchase: () => created.promise,
      })
      await click(button('Create purchase from this CFDI'))
      expect(here().query.compra).toBe(UUID)
      const second = [...root.querySelectorAll('button[data-key-row]')].find(
        (b) => b.textContent.includes('Ticket DOC-2'),
      )
      await click(second)
      // The page in between belongs to DOC-1: DOC-2 shows.
      expect(here().query).toEqual({ document: 'DOC-2' })
      expect(root.querySelector('[data-compra-creando]')).toBeNull()
      created.resolve(refusal(refused, 'not_addressed'))
      await flush()
      expect(here().query).toEqual({ document: 'DOC-2' })
      const [said, options] = error.mock.lastCall
      expect(said).toBe(refused)
      options.action.onClick()
      await flush()
      expect(here().query.document).toBe('DOC-1')
      expect(root.textContent).toContain(refused)
    })

    it('from Explorar’s file pane it opens «Creando la compra…» in the document’s Bandeja page at the tap; a refusal says why once, on the card', async () => {
      const error = vi.spyOn(toast, 'error')
      const created = deferred()
      const refused = 'Este CFDI no está dirigido al RFC de la empresa.'
      const xml = {
        id: 'doc:DOC-9',
        source: 'document',
        name: 'DOC-9',
        title: 'factura.xml',
        file_name: 'factura.xml',
        media_type: 'application/xml',
        preview: 'xml',
        file_url: '/private/files/factura.xml',
        modified: V1,
        kind: 'factura',
        status: 'Review',
        visibility: 'Company',
        can_edit: true,
        links: [],
      }
      const browse =
        '/archivos?company=Doco%20MX&view=recientes&file=doc%3ADOC-9'
      const calls = await mountAt(browse, {
        files: { items: [xml], page: 1, has_more: false, total: 1 },
        file: xml,
        detail: (args) =>
          detailOf(args.name, { media_type: 'application/xml' }),
        card: { ...cfdiCard, document: 'DOC-9' },
        create_purchase: () => created.promise,
      })
      await click(button('Create purchase from this CFDI'))
      // No browse key and no stray `compra` on a browse address.
      expect(here().query).toEqual({
        company: 'Doco MX',
        document: 'DOC-9',
        compra: UUID,
      })
      const creating = root.querySelector('[data-compra-creando]')
      expect(creating.textContent).toContain('Creating the purchase…')
      expect(named(calls, 'create_purchase')[0][1]).toEqual({
        name: 'DOC-9',
        expected_modified: V1,
        fila: 0,
      })
      created.resolve(refusal(refused, 'not_addressed'))
      await flush()
      await flush()
      expect(here().query).toEqual({ company: 'Doco MX', document: 'DOC-9' })
      expect(root.textContent.split(refused)).toHaveLength(2)
      expect(error.mock.calls.some(([said]) => said === refused)).toBe(false)
      // Atrás goes back to Explorar.
      router.back()
      await flush()
      expect(here().query).toEqual({
        company: 'Doco MX',
        view: 'recientes',
        file: 'doc:DOC-9',
      })
    })
  })

  describe('Explorar', () => {
    const scan = {
      id: 'doc:DOC-9',
      source: 'document',
      name: 'DOC-9',
      title: 'escaneo.jpg',
      file_name: 'escaneo.jpg',
      media_type: 'image/jpeg',
      preview: 'image',
      file_url: '/private/files/escaneo.jpg',
      modified: V1,
      kind: 'foto',
      status: 'Linked',
      visibility: 'Company',
      folder: 'F-1',
      folder_title: 'Facturas',
      can_edit: true,
      links: [],
    }
    const tree = {
      folders: [
        {
          name: 'F-1',
          title: 'Facturas',
          visibility: 'Company',
          count: 1,
          can_manage: true,
        },
        { name: 'F-2', title: 'Contratos', visibility: 'Company', count: 0 },
      ],
    }
    async function folderMenu(folderTitle, item) {
      const row = [...root.querySelectorAll('nav div.group')].find((el) =>
        el.textContent.includes(folderTitle),
      )
      const trigger = row.querySelector('button[aria-label="Folder actions"]')
      trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      trigger.click()
      for (let i = 0; i < 20; i++) {
        await flush()
        const found = [
          ...document.body.querySelectorAll('[role="menuitem"]'),
        ].find((el) => el.textContent.trim() === item)
        if (found) return click(found)
      }
      throw new Error(`no «${item}» in the folder menu`)
    }

    it('«Mover» moves the file at the tap and offers «Deshacer»; no summary read follows', async () => {
      const success = vi.spyOn(toast, 'success')
      const moved = deferred()
      const calls = await mountAt('/archivos?view=recientes&file=doc%3ADOC-9', {
        files: { items: [scan], page: 1, has_more: false, total: 1 },
        file: scan,
        folders: tree,
        summary: { total: 1, kinds: { foto: 1 }, trash: 0 },
        move_documents: [() => moved.promise, { moved: ['DOC-9'] }],
      })
      const summaries = named(calls, 'summary').length
      await click(button('Move'))
      const dialog = document.body.querySelector('[role="dialog"]')
      await click(button('Contratos', dialog))
      await click(button('Move here', dialog))
      const [said, options] = success.mock.lastCall
      expect(said).toBe('Moved')
      expect(options.action.label).toBe('Undo')
      expect(named(calls, 'move_documents')[0][1]).toEqual({
        names: ['DOC-9'],
        folder: 'F-2',
      })
      moved.resolve({ moved: ['DOC-9'] })
      await flush()
      options.action.onClick()
      await flush()
      expect(named(calls, 'move_documents')[1][1]).toEqual({
        names: ['DOC-9'],
        folder: 'F-1',
      })
      expect(named(calls, 'summary')).toHaveLength(summaries)
    })

    it('a refused folder trash takes back its «Listo» and says why', async () => {
      const success = vi.spyOn(toast, 'success')
      const dismiss = vi.spyOn(toast, 'dismiss')
      const error = vi.spyOn(toast, 'error')
      const trashed = deferred()
      const busy = 'La carpeta tiene archivos de otra persona.'
      await mountAt('/archivos?view=carpeta', {
        files: { items: [], page: 1, has_more: false, total: 0 },
        folders: tree,
        trash_folder: () => trashed.promise,
      })
      await folderMenu('Facturas', 'Send to trash')
      // «Listo» at the tap, before the server answers.
      const done = success.mock.results.findLast(
        (_, i) => success.mock.calls[i][0] === 'Done',
      )
      expect(done).toBeTruthy()
      trashed.resolve(refusal(busy, 'not_owner'))
      await flush()
      expect(dismiss).toHaveBeenCalledWith(done.value)
      expect(error.mock.lastCall[0]).toBe(busy)
      expect(
        success.mock.calls.filter(([said]) => said === 'Done'),
      ).toHaveLength(1)
    })

    it('a folder made at the tap opens by its real name, even when tapped before the server answers', async () => {
      const made = deferred()
      const calls = await mountAt('/archivos?view=carpeta', {
        files: { items: [], page: 1, has_more: false, total: 0 },
        folders: tree,
        create_folder: () => made.promise,
      })
      const create = [...root.querySelectorAll('nav button')].find(
        (b) => b.textContent.trim() === 'New folder',
      )
      await click(create)
      const dialog = document.body.querySelector('[role="dialog"]')
      const input = dialog.querySelector('input')
      input.value = 'Recibos'
      input.dispatchEvent(new Event('input'))
      await flush()
      await click(button('Create folder', dialog))
      const shown = [...root.querySelectorAll('nav div.group button')].find(
        (b) => b.textContent.includes('Recibos'),
      )
      await click(shown)
      // Not opened under a name the server never gave.
      expect(String(here().query.key || '')).not.toMatch(/^nueva:/)
      made.resolve({
        name: 'F-9',
        title: 'Recibos',
        parent_folder: null,
        visibility: 'Company',
        can_manage: true,
      })
      await flush()
      expect(here().query).toMatchObject({ view: 'carpeta', key: 'F-9' })
      expect(named(calls, 'create_folder')).toHaveLength(1)
    })

    it('a rename someone else beat: its «Cambiado de nombre» goes, the pane shows their version and the next try carries it', async () => {
      const success = vi.spyOn(toast, 'success')
      const dismiss = vi.spyOn(toast, 'dismiss')
      const theirs = { ...scan, title: 'Recibo de Laura', modified: V2 }
      const calls = await mountAt('/archivos?view=recientes&file=doc%3ADOC-9', {
        files: { items: [scan], page: 1, has_more: false, total: 1 },
        file: scan,
        folders: tree,
        classify: [
          {
            __error: true,
            status: 417,
            body: {
              exc_type: 'TimestampMismatchError',
              guard: {
                code: 'conflict',
                message:
                  'Alguien cambió este documento mientras lo revisabas. Tus cambios siguen en pantalla.',
                actions: [{ label: 'Comparar cambios', kind: 'retry' }],
                retry_context: { name: 'DOC-9', current: theirs },
              },
            },
          },
          { ...theirs, title: 'Recibo luz', modified: V3 },
        ],
      })
      async function rename(to) {
        await click(button('Rename'))
        const input = [...root.querySelectorAll('input')].find(
          (el) => el.value === 'escaneo.jpg' || el.value === theirs.title,
        )
        input.value = to
        input.dispatchEvent(new Event('input'))
        await flush()
        await click(button('Save'))
      }
      await rename('Recibo luz')
      const renamed = success.mock.results.at(-1).value
      expect(success.mock.lastCall[0]).toBe('Renamed')
      await flush()
      expect(dismiss).toHaveBeenCalledWith(renamed)
      expect(root.textContent).toContain(theirs.title)
      expect(root.textContent).toContain(
        'This document changed while you were looking at it. Check it and try again.',
      )
      await rename('Recibo luz')
      await flush()
      expect(
        named(calls, 'classify').map(([, a]) => a.expected_modified),
      ).toEqual([V1, V2])
    })

    it('a rename tapped while its move saves waits for it and carries the version the move left', async () => {
      const moved = deferred()
      const calls = await mountAt('/archivos?view=recientes&file=doc%3ADOC-9', {
        files: { items: [scan], page: 1, has_more: false, total: 1 },
        file: scan,
        folders: tree,
        detail: (args) => detailOf(args.name, { modified: V2 }),
        move_documents: () => moved.promise,
        classify: (args) => ({ ...scan, ...args.values, modified: V3 }),
      })
      await click(button('Move'))
      const dialog = document.body.querySelector('[role="dialog"]')
      await click(button('Contratos', dialog))
      await click(button('Move here', dialog))
      await click(button('Rename'))
      const input = [...root.querySelectorAll('input')].find(
        (el) => el.value === 'escaneo.jpg',
      )
      input.value = 'Recibo luz'
      input.dispatchEvent(new Event('input'))
      await flush()
      await click(button('Save'))
      expect(named(calls, 'classify')).toHaveLength(0)
      moved.resolve({ moved: ['DOC-9'], folder: 'F-2' })
      await flush()
      expect(named(calls, 'classify')[0][1]).toMatchObject({
        name: 'DOC-9',
        values: { title: 'Recibo luz' },
        expected_modified: V2,
      })
    })

    it('«Mandar a la papelera» takes the file off at the tap, with «Deshacer» instead of a question', async () => {
      const success = vi.spyOn(toast, 'success')
      const trashed = deferred()
      const calls = await mountAt('/archivos?view=recientes&file=doc%3ADOC-9', {
        files: { items: [scan], page: 1, has_more: false, total: 1 },
        file: scan,
        folders: tree,
        summary: { total: 1, kinds: { foto: 1 }, trash: 0 },
        trash_documents: () => trashed.promise,
        restore_documents: { restored: ['DOC-9'] },
      })
      await click(button('Send to trash'))
      expect(here().query.file).toBeUndefined()
      expect(root.textContent).not.toContain('escaneo.jpg')
      const [said, options] = success.mock.lastCall
      expect(said).toBe('Sent to the trash')
      trashed.resolve({ trashed: ['DOC-9'] })
      await flush()
      options.action.onClick()
      await flush()
      expect(named(calls, 'restore_documents')[0][1]).toEqual({
        names: ['DOC-9'],
      })
      expect(root.textContent).toContain('escaneo.jpg')
    })

    it('«Deshacer» tapped while the trash saves, then the trash refused: the file is back once and no restore is sent', async () => {
      const success = vi.spyOn(toast, 'success')
      const error = vi.spyOn(toast, 'error')
      const trashed = deferred()
      const kept = 'Este archivo está vinculado a una compra.'
      const calls = await mountAt('/archivos?view=recientes&file=doc%3ADOC-9', {
        files: { items: [scan], page: 1, has_more: false, total: 1 },
        file: scan,
        folders: tree,
        summary: { total: 1, kinds: { foto: 1 }, trash: 0 },
        trash_documents: () => trashed.promise,
        restore_documents: { restored: ['DOC-9'] },
      })
      const recent = () =>
        [...root.querySelectorAll('nav button')]
          .find((b) => b.textContent.includes('Recent'))
          .textContent.replace(/\D/g, '')
      expect(recent()).toBe('1')
      await click(button('Send to trash'))
      expect(recent()).toBe('0')
      success.mock.lastCall[1].action.onClick()
      await flush()
      trashed.resolve(refusal(kept, 'linked'))
      await flush()
      await flush()
      expect(error.mock.lastCall[0]).toBe(kept)
      expect(named(calls, 'restore_documents')).toHaveLength(0)
      expect(recent()).toBe('1')
      expect(
        [...root.querySelectorAll('[data-key-row]')].filter((el) =>
          el.textContent.includes('escaneo.jpg'),
        ),
      ).toHaveLength(1)
    })
  })
})
