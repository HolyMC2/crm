/* eslint-disable vue/one-component-per-file -- A record holder and a list stub around the real page. */
// A document opened again paints its saved copy at once (utils/recordCache.js)
// while the fresh read runs. Meanwhile the record and its actions are inert,
// the bar says the amounts may change, and the fresh answer replaces it all.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createPinia } from 'pinia'
import { recordKey, resetRecordMemory, saveRecord } from '@/utils/recordCache'
import '@/utils/recordLoaders'
import { resetRecordPrefetch } from '@/utils/recordPrefetch'

const api = vi.hoisted(() => ({ docApi: vi.fn() }))
vi.mock('@/documentos/api', async (importOriginal) => ({
  ...(await importOriginal()),
  docApi: (...args) => api.docApi(...args),
}))
vi.mock('@/documentos/profiles', () => ({
  loadProfile: async ({ doctype }) => ({
    doctype,
    sections: [],
    panels: [],
    header: (record) => ({
      title: record.doc.party,
      kind: 'Pago',
      number: record.name,
    }),
  }),
}))

import DocumentoRecord from '@/pages/DocumentoRecord.vue'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'call',
    'createResource',
    'getConfig',
    'setConfig',
    'toast',
  ]),
)

const PAGO = 'ACC-PAY-2026-00001'
const record = (party) => ({
  doctype: 'Payment Entry',
  name: PAGO,
  doc: { name: PAGO, payment_type: 'Pay', party, docstatus: 0 },
  header: {},
  actions: { edit: { allowed: true } },
})

let app, root
afterEach(() => {
  app?.unmount()
  root?.remove()
  api.docApi.mockReset()
  resetRecordMemory()
  resetRecordPrefetch()
})

const flush = async () => {
  for (let i = 0; i < 8; i++) {
    await new Promise((done) => setTimeout(done, 0))
    await nextTick()
  }
}

async function mount() {
  const Record = defineComponent({ setup: () => () => h(DocumentoRecord) })
  const router = createRouter({
    history: createMemoryHistory('/crm'),
    routes: [
      { path: '/documentos/:slug/:name', name: 'Documento', component: Record },
      { path: '/documentos/:slug', component: { template: '<p />' } },
    ],
  })
  router.push(`/documentos/pagos/${PAGO}`)
  await router.isReady()
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp({ template: '<RouterView />' })
  app.use(createPinia())
  app.use(router)
  app.config.globalProperties.__ = (text) => text
  app.mount(root)
  await flush()
}

describe('a document opened again', () => {
  it('paints the saved copy inert, then the fresh answer', async () => {
    window.site_name = 'muelle.test'
    document.cookie = 'user_id=ana%40example.test'
    saveRecord(recordKey('Documento', `pagos/${PAGO}`), record('Acme viejo'))
    let answer
    api.docApi.mockImplementation((method) =>
      method === 'record'
        ? new Promise((resolve) => (answer = resolve))
        : Promise.resolve({}),
    )
    await mount()
    const grid = root.querySelector('.documento-grid')
    expect(root.textContent).toContain('Acme viejo')
    expect(grid.hasAttribute('inert')).toBe(true)
    const pill = document.querySelector('[data-testid="record-copy"]')
    expect(pill.textContent).toContain('Amounts may change')
    answer(record('Acme'))
    await flush()
    expect(root.textContent).toContain('Acme')
    expect(root.textContent).not.toContain('Acme viejo')
    expect(root.querySelector('.documento-grid').hasAttribute('inert')).toBe(
      false,
    )
    expect(document.querySelector('[data-testid="record-copy"]')).toBeNull()
  })

  it('a refused read takes the copy off the screen', async () => {
    window.site_name = 'muelle.test'
    document.cookie = 'user_id=ana%40example.test'
    saveRecord(recordKey('Documento', `pagos/${PAGO}`), record('Acme viejo'))
    api.docApi.mockImplementation((method) =>
      method === 'record'
        ? Promise.reject(
            Object.assign(new Error('no'), { exc_type: 'PermissionError' }),
          )
        : Promise.resolve({}),
    )
    await mount()
    expect(root.textContent).not.toContain('Acme viejo')
    expect(root.textContent).toContain('No puedes ver este documento')
  })
})
