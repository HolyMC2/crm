import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ageLabel,
  archivosBoot,
  archivosHref,
  bankHandoffUrl,
  folderPictures,
  kindIcon,
  loadArchivosBoot,
  nextAfter,
  normalizeView,
  parseTarget,
  previewKind,
  problem,
  progressStep,
  recordHref,
  safeReturn,
  uploadName,
  uploadProblem,
  viewCountLabel,
  viewHint,
  VIEWS,
  withDone,
} from '../../src/composables/useArchivos.js'
import {
  hostedModules,
  isNeutralModule,
} from '../../src/composables/muelleShell.js'
import ArchivosRegistroPanel from '../../src/components/archivos/ArchivosRegistroPanel.vue'
import ArchivoUpload from '../../src/components/archivos/ArchivoUpload.vue'
import ArchivoDetail from '../../src/components/archivos/ArchivoDetail.vue'
import ArchivosOverview from '../../src/components/archivos/ArchivosOverview.vue'
import {
  ageLabel as ageLabel2,
  browseKindLabel,
  browseKindName,
  displayTitle,
  formatDay,
  issuerName,
  kindLabel,
  loadArchivosBoot as loadArchivosBoot2,
  parseDay,
} from '@/composables/useArchivos'
import { createMemoryHistory, createRouter } from 'vue-router'
import '@/uiHost'
import Archivos from '@/pages/Archivos.vue'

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

describe('archivos', () => {
  describe('boot that cannot reach the server', () => {
    afterEach(() => vi.unstubAllGlobals())
    it('keeps the network reason instead of reading as a missing permission', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw new TypeError('Failed to fetch')
        }),
      )
      await loadArchivosBoot({ refresh: true })
      expect(archivosBoot.value.enabled).toBe(false)
      expect(archivosBoot.value.failed).toBe(true)
      expect(archivosBoot.value.problem.code).toBe('network')
      expect(archivosBoot.value.problem.actions[0].kind).toBe('retry')
    })
    it('a server that answers 502 while restarting is not a permission either', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ ok: false, status: 502, json: async () => ({}) })),
      )
      await loadArchivosBoot({ refresh: true })
      expect(archivosBoot.value.problem.code).not.toBe('permission')
    })
  })

  describe('record-origin target', () => {
    it('splits doctype from names that contain slashes', () => {
      expect(parseTarget('Purchase Invoice/PINV/2026/7')).toEqual({
        doctype: 'Purchase Invoice',
        name: 'PINV/2026/7',
      })
    })
    it('rejects malformed or hostile targets', () => {
      for (const value of [
        '',
        'Supplier',
        '/X',
        'Supplier/',
        'A\\B/x',
        'Sup\nplier/x',
        null,
      ])
        expect(parseTarget(value)).toBeNull()
    })
  })

  describe('return-to protocol', () => {
    it('accepts local app paths including Desk forms', () => {
      for (const value of [
        '/crm/contactos/supplier/ACME',
        '/desk/purchase-invoice/PINV-1?x=1',
        '/taller/orders/RO-1',
        '/contador/bancos?tab=fuentes',
      ])
        expect(safeReturn(value)).toBe(value)
    })
    it('rejects traversal, foreign origins and control characters', () => {
      for (const value of [
        'https://evil.invalid/crm/',
        '//evil.invalid/crm/',
        '/%2F%2Fevil.invalid',
        '/crm/../desk',
        '/crm/%2e%2e/x',
        '/crm/\\evil',
        '/crm/%0aevil',
        '/login',
        '/crm/' + 'x'.repeat(2100),
        undefined,
      ])
        expect(safeReturn(value)).toBe('')
    })
    it('reports the completed record to the caller', () => {
      expect(
        withDone('/desk/purchase-invoice/PINV-1', 'Purchase Invoice', 'PINV-1'),
      ).toBe('/desk/purchase-invoice/PINV-1?done=Purchase%20Invoice%3APINV-1')
      expect(withDone('/crm/x?a=1#top', 'Supplier', 'A')).toBe(
        '/crm/x?a=1&done=Supplier%3AA#top',
      )
      expect(withDone('https://evil.invalid', 'Supplier', 'A')).toBe('')
    })
    it('builds Archivos links that keep target and return', () => {
      const href = archivosHref({
        document: 'DOC-1',
        target: { doctype: 'Supplier', name: 'A/B' },
        returnTo: '/crm/contactos/supplier/A%2FB',
        returnLabel: 'A/B',
      })
      const url = new URL(href, 'https://muelle.invalid')
      expect(url.pathname).toBe('/crm/archivos')
      expect(url.searchParams.get('target')).toBe('Supplier/A/B')
      expect(url.searchParams.get('return_to')).toBe(
        '/crm/contactos/supplier/A%2FB',
      )
      expect(archivosHref({ returnTo: '//evil' })).toBe('/crm/archivos')
    })
  })

  describe('queue continuation', () => {
    const rows = [{ name: 'A' }, { name: 'B' }, { name: 'C' }]
    it('opens the next item, or the previous one at the end', () => {
      expect(nextAfter(rows, 'A')).toBe('B')
      expect(nextAfter(rows, 'C')).toBe('B')
      expect(nextAfter([{ name: 'A' }], 'A')).toBe('')
      expect(nextAfter(rows, 'missing')).toBe('A')
    })
    it('falls back to the intake view and keeps the old «archivo» links working', () => {
      // «Archivo» was a queue before Archivos became a file manager; its links
      // now land on «Recientes», which holds the same files.
      expect(normalizeView('archivo')).toBe('recientes')
      expect(normalizeView('carpeta')).toBe('carpeta')
      expect(normalizeView('papelera')).toBe('papelera')
      expect(normalizeView('bogus')).toBe('por_clasificar')
    })
  })

  describe('upload rules', () => {
    it('names camera photos and refuses oversize or unknown files', () => {
      const when = new Date('2026-10-05T09:30:00Z')
      expect(uploadName({ name: 'image.jpg', type: 'image/jpeg' }, when)).toBe(
        'foto-202610050930.jpg',
      )
      expect(uploadName({ name: 'factura.pdf' }, when)).toBe('factura.pdf')
      expect(uploadProblem({ name: 'a.pdf', size: 11 * 1024 * 1024 })).toMatch(
        /10 MB/,
      )
      expect(
        uploadProblem({
          name: 'a.exe',
          size: 10,
          type: 'application/x-msdownload',
        }),
      ).not.toBe('')
      expect(
        uploadProblem({ name: 'scan', size: 10, type: 'image/jpeg' }),
      ).toBe('')
    })
    it('previews by media type', () => {
      expect(previewKind('image/png')).toBe('image')
      expect(previewKind('application/pdf')).toBe('pdf')
      expect(previewKind('text/csv')).toBe('text')
      expect(previewKind('application/zip')).toBe('none')
    })
  })

  describe('owning destinations', () => {
    it('opens parties in Contactos, the rest in Desk, statements in Bancos', () => {
      expect(recordHref('Supplier', 'A/B')).toBe(
        '/crm/contactos/supplier/A%2FB',
      )
      expect(recordHref('Purchase Invoice', 'PINV-1')).toBe(
        '/desk/purchase-invoice/PINV-1',
      )
      const url = new URL(
        bankHandoffUrl(
          { company: 'Doco MX', name: 'DOC-1' },
          '/crm/archivos?document=DOC-1',
        ),
        'https://muelle.invalid',
      )
      expect(url.pathname).toBe('/contador/bancos')
      expect(url.searchParams.get('doc')).toBe('DOC-1')
      expect(url.searchParams.get('volver')).toBe(
        '/crm/archivos?document=DOC-1',
      )
    })
    it('Archivos is a hosted shell module that boots without the sales runtime', () => {
      expect(isNeutralModule('archivos')).toBe(true)
      expect(isNeutralModule('contactos')).toBe(true)
      expect(isNeutralModule('ventas')).toBe(false)
      expect(isNeutralModule(undefined)).toBe(false)
      expect(hostedModules.find((m) => m.key === 'archivos')?.to).toBe(
        '/archivos',
      )
    })
  })

  describe('guards', () => {
    it('keeps the server guard and its actions', () => {
      const error = new Error('x')
      error.guard = {
        code: 'not_reviewer',
        message: 'Ana lo recibió',
        actions: [{ label: 'Pedir', kind: 'call' }],
      }
      expect(problem(error)).toMatchObject({
        code: 'not_reviewer',
        actions: [{ kind: 'call' }],
      })
    })
    it('never leaves a refusal without an action', () => {
      expect(
        problem({ status: 403, exc_type: 'PermissionError', messages: ['No'] })
          .actions.length,
      ).toBeGreaterThan(0)
      expect(problem({ status: 500 }).actions[0].kind).toBe('retry')
      expect(problem({ status: 401 }).actions[0].kind).toBe('login')
    })
  })

  describe('«Archivos de este registro» panel', () => {
    let app, root
    async function mount(props) {
      root = document.createElement('div')
      document.body.append(root)
      app = createApp({ render: () => h(ArchivosRegistroPanel, props) })
      app.config.globalProperties.__ = globalThis.__
      app.mount(root)
      for (let i = 0; i < 8; i++) {
        await Promise.resolve()
        await nextTick()
      }
    }
    afterEach(() => {
      app?.unmount()
      root?.remove()
      vi.unstubAllGlobals()
    })
    function respond(message, ok = true, status = 200) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
          ok,
          status,
          json: async () => (ok ? { message } : message),
        })),
      )
    }
    it('shows evidence and native files once, with an intake link back here', async () => {
      respond({
        supported: true,
        evidence: [
          {
            name: 'DOC-1',
            title: 'Factura luz',
            document_kind: 'Invoice',
            status: 'Linked',
            modified: '2026-10-01',
          },
        ],
        files: [
          {
            name: 'F1',
            file_name: 'contrato.pdf',
            file_url: '/private/files/contrato.pdf',
            file_size: 2048,
            owner_label: 'Ana',
          },
        ],
      })
      await mount({
        doctype: 'Supplier',
        name: 'ACME',
        returnTo: '/crm/contactos/supplier/ACME',
        returnLabel: 'ACME',
      })
      expect(root.textContent).toContain('Factura luz')
      expect(root.textContent).toContain('contrato.pdf')
      const links = [...root.querySelectorAll('a')].map((a) =>
        a.getAttribute('href'),
      )
      expect(
        links.some((href) =>
          href.startsWith('/crm/archivos?target=Supplier%2FACME&return_to='),
        ),
      ).toBe(true)
      expect(links).toContain('/private/files/contrato.pdf')
      const body = JSON.parse(fetch.mock.calls[0][1].body)
      expect(body).toEqual({
        reference_doctype: 'Supplier',
        reference_name: 'ACME',
      })
    })
    it('never shows a raw server exception and keeps a retry', async () => {
      respond(
        {
          exc_type: 'DoesNotExistError',
          _server_messages: JSON.stringify([
            JSON.stringify({ message: 'DocType WooCommerce Server not found' }),
          ]),
        },
        false,
        404,
      )
      await mount({ doctype: 'Contact', name: 'Ana' })
      expect(root.textContent).not.toContain('WooCommerce')
      expect(root.textContent).toContain(
        "We could not load this record's files",
      )
      const retry = [...root.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Try again'),
      )
      expect(retry).toBeTruthy()
      respond({ supported: false, evidence: [], files: [] })
      retry.click()
      for (let i = 0; i < 8; i++) {
        await Promise.resolve()
        await nextTick()
      }
      expect(root.textContent).toContain('No files yet.')
    })
    it('keeps a server guard message, such as a missing record', async () => {
      respond(
        {
          exc_type: 'DoesNotExistError',
          guard: {
            code: 'record_missing',
            message: 'No encontramos este registro.',
            actions: [{ label: 'Reintentar', kind: 'retry' }],
          },
        },
        false,
        404,
      )
      await mount({ doctype: 'Contact', name: 'Ana' })
      expect(root.textContent).toContain('No encontramos este registro.')
    })
    it('lists the attachments even when linked receipts did not load', async () => {
      respond({
        supported: true,
        evidence: [],
        evidence_unavailable: true,
        files: [
          {
            name: 'F1',
            file_name: 'ine.jpg',
            file_url: '/private/files/ine.jpg',
            file_size: 10,
            owner_label: 'Ana',
          },
        ],
      })
      await mount({ doctype: 'Customer', name: 'Ana' })
      expect(root.textContent).toContain('ine.jpg')
      expect(root.textContent).toContain('Linked receipts did not load')
      expect(root.querySelectorAll('button').length).toBeGreaterThan(0)
    })
    it('explains a refusal and offers to retry instead of an empty panel', async () => {
      respond(
        {
          exc_type: 'PermissionError',
          _server_messages: JSON.stringify([
            JSON.stringify({ message: 'Sin acceso' }),
          ]),
        },
        false,
        403,
      )
      await mount({ doctype: 'Supplier', name: 'ACME' })
      expect(root.textContent).toContain('Sin acceso')
      expect(root.querySelectorAll('button').length).toBeGreaterThan(0)
    })
  })

  describe('receiving a file', () => {
    let app, root
    afterEach(() => {
      app?.unmount()
      root?.remove()
      vi.unstubAllGlobals()
    })
    async function settle() {
      for (let i = 0; i < 12; i++) {
        await Promise.resolve()
        await nextTick()
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
    function choose(input, file) {
      Object.defineProperty(input, 'files', {
        value: [file],
        configurable: true,
      })
      input.dispatchEvent(new Event('change'))
    }
    it('a photo taken while the first one is sending stays selected and the panel stays open', async () => {
      let answer
      vi.stubGlobal(
        'fetch',
        vi.fn(
          () =>
            new Promise((resolve) => {
              answer = () =>
                resolve({
                  ok: true,
                  status: 200,
                  json: async () => ({
                    message: { name: 'DOC-A', company: 'Doco MX' },
                  }),
                })
            }),
        ),
      )
      const received = vi.fn()
      root = document.createElement('div')
      document.body.append(root)
      app = createApp({
        render: () =>
          h(ArchivoUpload, { company: 'Doco MX', onReceived: received }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(root)
      await settle()
      const [camera] = root.querySelectorAll('input[type="file"]')
      choose(camera, new File(['a'], 'camera-A.jpg', { type: 'image/jpeg' }))
      await settle()
      root
        .querySelector('button.min-h-11, button')
        .dispatchEvent(new Event('click'))
      await settle()
      expect(fetch).toHaveBeenCalledTimes(1)
      // Capture B while A is still on its way.
      choose(camera, new File(['bb'], 'camera-B.jpg', { type: 'image/jpeg' }))
      await settle()
      answer()
      await settle()
      expect(JSON.parse(fetch.mock.calls[0][1].body).filename).toBe(
        'camera-A.jpg',
      )
      expect(received).toHaveBeenCalledTimes(1)
      expect(received.mock.calls[0][1]).toEqual({ pending: true })
      expect(root.textContent).toContain('camera-B.jpg')
    })
  })

  describe('archive delivery that may have happened', () => {
    let app, root
    afterEach(() => {
      app?.unmount()
      root?.remove()
      vi.unstubAllGlobals()
      localStorage.clear()
    })
    async function settle() {
      for (let i = 0; i < 12; i++) {
        await Promise.resolve()
        await nextTick()
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
    let detail = (tasks) => {
      return {
        name: 'DOC-9',
        title: 'Factura luz',
        company: 'Doco MX',
        status: 'Review',
        visibility: 'Company',
        modified: '2026-10-05 10:00:00',
        can_edit: true,
        links: [],
        sources: [],
        tasks,
      }
    }
    async function mount(tasks) {
      const calls = []
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url, init) => {
          const method = url.split('/api/method/')[1]
          calls.push([method, JSON.parse(init.body)])
          const message = method.endsWith('.detail')
            ? detail(tasks)
            : method.endsWith('.suggest')
              ? []
              : { name: 'T-1', state: 'Complete' }
          return { ok: true, status: 200, json: async () => ({ message }) }
        }),
      )
      root = document.createElement('div')
      document.body.append(root)
      app = createApp({
        render: () =>
          h(ArchivoDetail, {
            name: 'DOC-9',
            boot: { kinds: [], link_types: [], user: 'ana@example.invalid' },
          }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(root)
      await settle()
      return calls
    }
    const buttons = () =>
      [...root.querySelectorAll('button')].map((b) => b.textContent.trim())
    it('uncertain and submitting deliveries offer verification with the archive id, never a resend', async () => {
      const calls = await mount([
        { name: 'T-1', state: 'Uncertain', error_message: '' },
        { name: 'T-2', state: 'Submitting', error_message: '' },
      ])
      expect(buttons().filter((b) => b === 'Verify delivery')).toHaveLength(2)
      expect(buttons()).not.toContain('Try again')
      ;[...root.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Verify delivery')
        .dispatchEvent(new Event('click'))
      await settle()
      const input = root.querySelector('input[inputmode="numeric"]')
      input.value = '42'
      input.dispatchEvent(new Event('input'))
      await settle()
      ;[...root.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Verify')
        .dispatchEvent(new Event('click'))
      await settle()
      const resolve = calls.find(([m]) => m.endsWith('.resolve_task'))
      expect(resolve).toEqual([
        'doco.docoutils.documents.api.resolve_task',
        { name: 'T-1', remote_id: '42' },
      ])
      expect(calls.some(([m]) => m.endsWith('.retry_task'))).toBe(false)
    })
    it('the expense draft continues on the Desk page; OCR stays in Archivos', async () => {
      const original = detail
      detail = (tasks) => ({
        ...original(tasks),
        can_archive: true,
        can_prepare_purchase: true,
      })
      try {
        await mount([])
      } finally {
        detail = original
      }
      const links = [...root.querySelectorAll('a')].map((a) => [
        a.textContent.trim(),
        a.getAttribute('href'),
      ])
      const classic = '/desk/documentos?clasico=1&document=DOC-9'
      expect(links).not.toContainEqual(['Send to the archive for OCR', classic])
      expect(links).toContainEqual(['Prepare purchase draft', classic])
    })
    it('without those actions the Desk continuation is not offered', async () => {
      await mount([])
      expect(root.innerHTML).not.toContain('clasico=1')
    })
    it('a failed delivery still offers Try again', async () => {
      await mount([{ name: 'T-3', state: 'Failed', error_message: 'Timeout' }])
      expect(buttons()).toContain('Try again')
      expect(buttons()).not.toContain('Verify delivery')
    })
  })

  describe('saving details', () => {
    let app, root
    afterEach(() => {
      app?.unmount()
      root?.remove()
      vi.unstubAllGlobals()
      sessionStorage.clear()
    })
    async function settle() {
      for (let i = 0; i < 12; i++) {
        await Promise.resolve()
        await nextTick()
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
    it('what is typed while saving stays on screen and unsaved', async () => {
      const base = {
        name: 'DOC-5',
        title: 'Original',
        company: 'Doco MX',
        status: 'Review',
        visibility: 'Company',
        tags: '',
        modified: 'v1',
        can_edit: true,
        links: [],
        sources: [],
        tasks: [],
      }
      let answer
      vi.stubGlobal(
        'fetch',
        vi.fn((url, init) => {
          const method = url.split('/api/method/')[1]
          if (method.endsWith('.classify'))
            return new Promise((resolve) => {
              answer = () =>
                resolve({
                  ok: true,
                  status: 200,
                  json: async () => ({
                    message: {
                      ...base,
                      ...JSON.parse(init.body).values,
                      modified: 'v2',
                    },
                  }),
                })
            })
          const message = method.endsWith('.detail') ? base : []
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({ message }),
          })
        }),
      )
      root = document.createElement('div')
      document.body.append(root)
      app = createApp({
        render: () =>
          h(ArchivoDetail, {
            name: 'DOC-5',
            boot: { kinds: [], link_types: [], user: 'ana@example.invalid' },
          }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(root)
      await settle()
      const title = [...root.querySelectorAll('input')].find(
        (i) => i.value === 'Original',
      )
      title.value = 'First edit'
      title.dispatchEvent(new Event('input'))
      await settle()
      ;[...root.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Save details')
        .dispatchEvent(new Event('click'))
      await settle()
      title.value = 'Newer edit'
      title.dispatchEvent(new Event('input'))
      await settle()
      answer()
      await settle()
      expect(title.value).toBe('Newer edit')
      const save = [...root.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === 'Save details',
      )
      expect(save.disabled).toBe(false)
    })
  })

  describe('the page explains itself', () => {
    let app, root
    afterEach(() => {
      app?.unmount()
      root?.remove()
    })
    async function mountOverview(props, listeners = {}) {
      root = document.createElement('div')
      document.body.append(root)
      app = createApp({
        render: () => h(ArchivosOverview, { ...props, ...listeners }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(root)
      await nextTick()
    }

    it('every list shows its count and says what is in it', () => {
      const counts = { por_clasificar: 3, ayuda: 0, archivo: 12 }
      expect(viewCountLabel('por_clasificar', counts)).toBe('To classify (3)')
      expect(viewCountLabel('ayuda', counts)).toBe('Need attention (0)')
      expect(viewCountLabel('papelera', {})).toBe('Trash')
      for (const view of VIEWS) expect(viewHint(view.value)).toBeTruthy()
    })

    it('tells how long a file has waited', () => {
      const now = new Date(2026, 9, 15, 12)
      expect(ageLabel('2026-10-15 08:00:00', 'en', now)).toBe('today')
      expect(ageLabel('2026-10-14 23:00:00', 'en', now)).toBe('yesterday')
      expect(ageLabel('2026-10-12 10:00:00', 'en', now)).toBe('3 days ago')
      expect(ageLabel('2026-09-01 10:00:00', 'en', now)).toMatch(/2026/)
      expect(ageLabel('', 'en', now)).toBe('')
    })

    it('places each status on the receive → link → filed path', () => {
      expect(progressStep('Processing')).toBe(1)
      expect(progressStep('Error')).toBe(1)
      expect(progressStep('Review')).toBe(2)
      expect(progressStep('Linked')).toBe(3)
      expect(progressStep('Archived')).toBe(3)
      expect(kindIcon('Invoice')).toBe('file-text')
      expect(kindIcon('Whatever')).toBe('file')
    })

    it('the overview shows the steps with live counts and leads into the lists', async () => {
      const onView = vi.fn()
      await mountOverview(
        {
          company: 'Doco MX',
          counts: { por_clasificar: 4, ayuda: 2, archivo: 9 },
        },
        { onView },
      )
      const text = root.textContent
      expect(text).toContain('Doco MX')
      expect(text).toContain('4 to classify')
      expect(text).toContain('9 filed')
      expect(text).toContain('2 files need attention')
      const review = [...root.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Review them'),
      )
      review.click()
      expect(onView).toHaveBeenCalledWith('ayuda')
      const toClassify = [...root.querySelectorAll('button')].find((b) =>
        b.textContent.includes('4 to classify'),
      )
      toClassify.click()
      expect(onView).toHaveBeenLastCalledWith('por_clasificar')
      // Explorar holds every file; the Bandeja only what needs a decision.
      expect(text).toContain('Explore')
      expect(text).toContain('Only what needs a decision')
      const explore = [...root.querySelectorAll('button')].find((b) =>
        b.textContent.includes('9 filed'),
      )
      explore.click()
      expect(onView).toHaveBeenLastCalledWith('recientes')
      expect(text).toContain('Ask the assistant')
      const manual = [...root.querySelectorAll('a')].find((a) =>
        a.textContent.includes('shop manual'),
      )
      expect(manual.getAttribute('href')).toBe(
        '/crm/manual?lugar=archivos&return_to=%2Fcrm%2Farchivos&return_label=Archivos',
      )
    })

    it('the overview hides the attention card when nothing needs it and hands over a chosen file', async () => {
      const onFile = vi.fn()
      await mountOverview(
        { company: 'Doco MX', counts: { por_clasificar: 0, ayuda: 0 } },
        { onFile },
      )
      expect(root.textContent).not.toContain('need attention')
      expect(root.textContent).toContain('Nothing waiting')
      const input = root.querySelector('input[type="file"]')
      const file = new File(['x'], 'factura.pdf', { type: 'application/pdf' })
      Object.defineProperty(input, 'files', {
        value: [file],
        configurable: true,
      })
      input.dispatchEvent(new Event('change'))
      expect(onFile).toHaveBeenCalledWith(file)
    })

    it('a file dropped on the page arrives selected in the intake panel', async () => {
      root = document.createElement('div')
      document.body.append(root)
      const file = new File(['x'], 'recibo.pdf', { type: 'application/pdf' })
      app = createApp({
        render: () =>
          h(ArchivoUpload, { company: 'Doco MX', initialFile: file }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(root)
      await nextTick()
      expect(root.textContent).toContain('recibo.pdf')
      expect(root.querySelector('button').disabled).toBe(false)
    })

    it('has an es catalog entry for every string the page, overview, intake and record show', () => {
      const here = dirname(fileURLToPath(import.meta.url))
      const po = readFileSync(
        resolve(here, '../../../crm/locale/es.po'),
        'utf8',
      )
      const catalog = new Map()
      for (const m of po.matchAll(
        /^msgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)*)"/gm,
      ))
        catalog.set(m[1], m[2])
      const strings = []
      for (const file of [
        '../../src/pages/Archivos.vue',
        '../../src/components/archivos/ArchivosOverview.vue',
        '../../src/components/archivos/ArchivoUpload.vue',
        '../../src/components/archivos/ArchivoDetail.vue',
        '../../src/components/archivos/ArchivosNav.vue',
        '../../src/components/archivos/ArchivosBrowser.vue',
        '../../src/components/archivos/ArchivoPreview.vue',
        '../../src/components/archivos/MoveDialog.vue',
        '../../src/components/archivos/FolderDialog.vue',
      ]) {
        const source = readFileSync(resolve(here, file), 'utf8')
        strings.push(
          ...[...source.matchAll(/__\(\s*(['"])((?:(?!\1).)+)\1/gs)].map(
            (m) => m[2],
          ),
        )
      }
      for (const view of VIEWS) strings.push(view.label, view.hint)
      expect(strings.length).toBeGreaterThan(50)
      for (const text of strings) expect(catalog.get(text), text).toBeTruthy()
    })
  })

  describe('a picture opened full screen', () => {
    const rows = [
      {
        id: 'file:F-1',
        preview: 'image',
        file_url: '/files/ine.jpg',
        title: 'ine.jpg',
      },
      {
        id: 'doc:D-1',
        preview: 'pdf',
        file_url: '/files/luz.pdf',
        title: 'luz.pdf',
      },
      {
        id: 'file:F-2',
        preview: 'image',
        file_url: '/files/fachada.png',
        title: 'fachada.png',
      },
      {
        id: 'file:F-3',
        preview: 'image',
        file_url: '',
        title: 'sin archivo.png',
      },
    ]

    it('walks the pictures of the list, in its order, from the one opened', () => {
      const found = folderPictures(rows, rows[2])
      expect(found.items.map((item) => item.id)).toEqual([
        'file:F-1',
        'file:F-2',
      ])
      expect(found.index).toBe(1)
      expect(found.items[1]).toMatchObject({
        key: 'file:F-2',
        url: '/files/fachada.png',
        kind: 'image',
        name: 'fachada.png',
      })
    })

    it('shows a picture that is not in the list alone, and nothing without a file', () => {
      const lone = {
        id: 'file:F-9',
        preview: 'image',
        file_url: '/files/otra.jpg',
        title: 'otra.jpg',
      }
      const found = folderPictures(rows, lone)
      expect(found.items.map((item) => item.id)).toEqual(['file:F-9'])
      expect(found.index).toBe(0)
      expect(folderPictures(rows, { id: 'file:F-9' })).toBeNull()
      expect(folderPictures(null, lone).items).toHaveLength(1)
    })
  })
})

describe('archivosDisplayTitle', () => {
  const UUID = '9F60C154-AE77-4A3D-8F41-5C9EB07D4A11'

  describe('a file title a worker can read', () => {
    it('keeps a real title as stored', () => {
      const item = { title: 'Factura 4417 de mayo', document_kind: 'Invoice' }
      expect(displayTitle(item)).toBe('Factura 4417 de mayo')
    })

    it('replaces a UUID on a managed document with the kind, issuer and date', () => {
      const item = {
        title: UUID,
        document_kind: 'Invoice',
        counterparty: 'REFACCIONES FICTICIAS DEL NORTE SA DE C.V.',
        document_date: '2026-03-03',
      }
      expect(displayTitle(item)).toBe(
        `${kindLabel('Invoice')} de Refacciones Ficticias del Norte SA de C.V. · ${formatDay('2026-03-03', 'es-MX')}`,
      )
    })

    it('replaces a UUID on a browse item with its kind, issuer and date', () => {
      const item = {
        title: UUID,
        kind: 'factura',
        counterparty: 'REFACCIONES FICTICIAS DEL NORTE SA DE C.V.',
        date: '2026-03-03',
      }
      expect(displayTitle(item)).toBe(
        `${browseKindName('factura')} de Refacciones Ficticias del Norte SA de C.V. · ${formatDay('2026-03-03', 'es-MX')}`,
      )
    })

    it('replaces a CFDI named «{UUID}.xml» with the kind, issuer and date', () => {
      const item = {
        title: `${UUID}.xml`,
        document_kind: 'Invoice',
        counterparty: 'REFACCIONES FICTICIAS DEL NORTE SA DE C.V.',
        document_date: '2026-03-03',
      }
      expect(displayTitle(item)).toBe(
        `${kindLabel('Invoice')} de Refacciones Ficticias del Norte SA de C.V. · ${formatDay('2026-03-03', 'es-MX')}`,
      )
    })

    it('keeps a file name that only contains an ID-like part', () => {
      const named = {
        title: 'ticket-baterias17fdd795c6b4.jpeg',
        kind: 'ticket',
        date: '2026-09-30',
      }
      expect(displayTitle(named)).toBe('ticket-baterias17fdd795c6b4.jpeg')
      expect(
        displayTitle({ title: 'factura-fixoem-sep.pdf', kind: 'factura' }),
      ).toBe('factura-fixoem-sep.pdf')
    })

    it('keeps a native attachment’s file name, which is its useful title', () => {
      const item = {
        title: 'ticket-baterias.jpeg',
        kind: 'ticket',
        counterparty: 'Tienda Norte',
        date: '2026-09-30',
      }
      expect(displayTitle(item)).toBe('ticket-baterias.jpeg')
    })

    it('falls back to the kind alone, or to the attached record when there is no type', () => {
      expect(displayTitle({ title: UUID, document_kind: 'Contract' })).toBe(
        kindLabel('Contract'),
      )
      expect(
        displayTitle({ title: UUID, attached_to: { title: 'Pedido 12' } }),
      ).toBe('Pedido 12')
    })
  })

  describe('an issuer as written', () => {
    it('is title cased only when the whole name is upper case', () => {
      expect(issuerName('REFACCIONES DEL NORTE')).toBe('Refacciones del Norte')
      expect(issuerName('Tienda Norte')).toBe('Tienda Norte')
    })

    it('keeps legal forms and RFC-like codes as written', () => {
      expect(issuerName('S.A. DE C.V.')).toBe('S.A. de C.V.')
      expect(issuerName('ABC DISTRIBUIDORA S. DE R.L.')).toBe(
        'Abc Distribuidora S. de R.L.',
      )
      expect(issuerName('XAXX010101000')).toBe('XAXX010101000')
    })
  })

  describe('one file of a kind and its calendar day', () => {
    it('a title names one file in the singular; the filter keeps its plural', () => {
      expect(browseKindName('factura')).not.toBe(browseKindLabel('factura'))
      expect(browseKindName('foto')).toBeTruthy()
      expect(browseKindName('desconocido')).toBe(browseKindName('otro'))
    })
    it('a date without a time stays on its own day in any time zone', () => {
      const day = parseDay('2026-10-14')
      expect([day.getFullYear(), day.getMonth(), day.getDate()]).toEqual([
        2026, 9, 14,
      ])
      expect(formatDay('2026-10-14', 'es-MX')).toContain('14')
      expect(formatDay('2026-10-14', 'es-MX')).not.toContain('13')
    })
    it('a file received today reads «today», whatever the time zone', () => {
      const now = new Date(2026, 9, 14, 23, 30)
      expect(ageLabel2('2026-10-14', 'es-MX', now)).toBe(
        ageLabel2('2026-10-14 09:00:00', 'es-MX', now),
      )
    })
  })
})

// The Archivos page asks the server once per list, tree and summary when it opens:
// the boot's company, the record origin and start() all name the same company.
describe('archivosPage', () => {
  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  // A folder's listing: two pictures around a PDF.
  const file = (id, name, preview) => ({
    id,
    source: 'attachment',
    name: id.split(':')[1],
    title: name,
    file_name: name,
    media_type: preview === 'image' ? 'image/jpeg' : 'application/pdf',
    preview,
    file_size: 900,
    file_url: `/private/files/${name}`,
    creation: '2026-10-02 09:00:00',
    modified: '2026-10-02 09:00:00',
    kind: preview === 'image' ? 'foto' : 'factura',
    owner_label: 'Ana',
    can_edit: false,
  })

  const PICTURES = [
    file('file:F-1', 'fachada.jpg', 'image'),
    file('file:F-2', 'luz.pdf', 'pdf'),
    file('file:F-3', 'mostrador.jpg', 'image'),
  ]

  let app

  let root

  let router

  async function mountAt(path, { documents = [] } = {}) {
    const calls = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = String(url).split('/api/method/')[1] || ''
        const body = init?.body ? JSON.parse(init.body) : {}
        calls.push([method, body])
        let message = {}
        if (method.endsWith('.boot'))
          message = {
            enabled: true,
            company: 'Doco MX',
            companies: ['Doco MX', 'Otra SA'],
            kinds: [],
            link_types: [],
            user: 'ana@example.invalid',
          }
        else if (method.endsWith('.queue'))
          message = {
            documents,
            page: 1,
            has_more: false,
            counts: { por_clasificar: documents.length },
          }
        else if (method.endsWith('.folders')) message = { folders: [] }
        else if (method.endsWith('.summary')) message = { total: 0 }
        else if (method.endsWith('browse.files'))
          message = { items: PICTURES, page: 1, has_more: false, total: 3 }
        else if (method.endsWith('browse.file'))
          message = PICTURES.find((row) => row.id === body.id) || {}
        return { ok: true, status: 200, json: async () => ({ message }) }
      }),
    )
    // The boot is cached per page load: this mount starts cold.
    await loadArchivosBoot2({ refresh: true })
    router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [{ path: '/archivos', component: Archivos }],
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

  const perMethod = (calls) =>
    calls.reduce((acc, [method]) => {
      const short = method.split('.').slice(-2).join('.')
      acc[short] = (acc[short] || 0) + 1
      return acc
    }, {})

  afterEach(() => {
    app?.unmount()
    root?.remove()
    vi.unstubAllGlobals()
  })

  describe('opening Archivos', () => {
    it('reads the inbox, the tree and the summary once when the boot names the company', async () => {
      const calls = await mountAt('/archivos')
      const counts = perMethod(calls)
      expect(counts['bandeja.queue']).toBe(1)
      expect(counts['browse.folders']).toBe(1)
      expect(counts['browse.summary']).toBe(1)
      const asked = calls.filter(([m]) => m.endsWith('.summary'))[0][1]
      expect(asked.company).toBe('Doco MX')
    })
    it('reads them once too when the URL already names the company', async () => {
      const calls = await mountAt('/archivos?company=Otra%20SA')
      const counts = perMethod(calls)
      expect(counts['bandeja.queue']).toBe(1)
      expect(counts['browse.folders']).toBe(1)
      expect(counts['browse.summary']).toBe(1)
      expect(calls.filter(([m]) => m.endsWith('.summary'))[0][1].company).toBe(
        'Otra SA',
      )
    })
    it('formats both dates on a queue row in the shop locale even when window.lang differs', async () => {
      const prevCountry = window.country_code
      const prevLang = window.lang
      const prevHtml = document.documentElement.lang
      try {
        window.country_code = 'MX'
        window.lang = 'en'
        document.documentElement.lang = 'en-US'
        await mountAt('/archivos?view=por_clasificar', {
          documents: [
            {
              name: 'DOC-LOCALE-1',
              title: 'a1b2c3d4-e5f6-4789-abcd-0123456789ab',
              document_kind: 'Invoice',
              counterparty: 'Proveedor Demo',
              document_date: '2026-03-03',
              modified: '2026-03-05 10:00:00',
              status: 'Needs Review',
            },
          ],
        })
        const text = root.textContent
        const expectedDocDay = formatDay('2026-03-03', 'es-MX')
        const expectedModDay = formatDay('2026-03-05 10:00:00', 'es-MX')
        expect(text).toContain(expectedDocDay)
        expect(text).toContain(expectedModDay)
        expect(text).not.toContain('Mar 3, 2026')
        expect(text).not.toContain('Mar 5, 2026')
      } finally {
        window.country_code = prevCountry
        window.lang = prevLang
        document.documentElement.lang = prevHtml
      }
    })
  })

  describe('a picture in Archivos', () => {
    it("opens full screen, walks the folder's pictures, and closes on the one the worker ended on", async () => {
      await mountAt('/archivos?view=recientes&file=file%3AF-1')
      await vi.waitFor(
        () =>
          expect(
            document.querySelector('[data-testid="archivo-ver-foto"]'),
          ).not.toBeNull(),
        { timeout: 10000 },
      )
      document.querySelector('[data-testid="archivo-ver-foto"]').click()
      await vi.waitFor(
        () => expect(document.querySelector('[data-ui-viewer]')).not.toBeNull(),
        { timeout: 10000 },
      )
      await flush()
      // The PDF between them is not a picture: the set is two.
      expect(document.querySelector('[data-ui-viewer-count]').textContent).toBe(
        '1 of 2',
      )
      expect(
        document.querySelector('[data-ui-viewer] header').textContent,
      ).toContain('fachada.jpg')
      document.querySelector('[data-ui-viewer-thumb="1"]').click()
      await flush()
      expect(
        document.querySelector('[data-ui-viewer] header').textContent,
      ).toContain('mostrador.jpg')
      // The pane behind has not moved yet.
      expect(router.currentRoute.value.query.file).toBe('file:F-1')
      document.querySelector('[data-ui-viewer-close]').click()
      await flush()
      expect(router.currentRoute.value.query.file).toBe('file:F-3')
    })
  })
})
