/* eslint-disable vue/one-component-per-file -- Small stubs (the Workflow bar, the record holder, plain pages) around the real pages. */
// A captured payment or póliza opens on its Documentos record, never Desk: the
// review's «Open draft» pushes the record with the shell's return protocol
// (return_to/return_label) and the capture it came from (`captura`). There
// the arrow says «Volver a Gastos» and goes there, on a phone and in the
// desktop split alike; a Workflow step taken on a captured draft keeps the
// record open. Without return_to the arrow is the list's, as before. A step
// shows on the chip at the tap and the server's answer patches the record.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createPinia } from 'pinia'

const api = vi.hoisted(() => ({ docApi: vi.fn(), capturaApi: vi.fn() }))
// What the stub bar's step answers (the server's `registro`, or none).
const step = vi.hoisted(() => ({ answer: undefined }))
vi.mock('@/documentos/api', async (importOriginal) => ({
  ...(await importOriginal()),
  docApi: (...args) => api.docApi(...args),
}))
vi.mock('@/composables/useCaptura', async (importOriginal) => ({
  ...(await importOriginal()),
  capturaApi: (...args) => api.capturaApi(...args),
}))
vi.mock('@/documentos/profiles', () => ({
  loadProfile: async ({ doctype }) => ({
    doctype,
    sections: [],
    panels: [],
    header: (record) => ({
      title: record.doc.party || record.name,
      kind: 'Pago',
      number: record.name,
    }),
  }),
}))
// A Workflow's steps: buttons that report what the real bar does (the state at
// the tap, the server's answer, a refusal).
vi.mock('@/components/automatizaciones/TransicionesBar.vue', () => ({
  __esModule: true,
  default: defineComponent({
    emits: ['paso', 'done', 'refused'],
    setup(_props, { emit }) {
      const button = (testid, onClick) =>
        h('button', { 'data-testid': testid, onClick }, testid)
      return () =>
        h('div', [
          button('workflow-tap', () =>
            emit('paso', { value: 'Approved', label: 'Aprobada' }),
          ),
          button('workflow-step', () => emit('done', step.answer)),
          button('workflow-refused', () => emit('refused', { moved: false })),
        ])
    },
  }),
}))

import CapturaRevision from '@/pages/CapturaRevision.vue'
import DocumentoRecord from '@/pages/DocumentoRecord.vue'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'Badge',
    'Button',
    'FormControl',
    'call',
    'createResource',
    'getConfig',
    'setConfig',
    'toast',
  ]),
)

const PAGO = 'ACC-PAY-2026-00001'
const RECORD = {
  doctype: 'Payment Entry',
  name: PAGO,
  doc: { name: PAGO, payment_type: 'Pay', party: 'Acme', docstatus: 0 },
  header: {},
  actions: {},
}

let app, root
afterEach(() => {
  app?.unmount()
  root?.remove()
  api.docApi.mockReset()
  api.capturaApi.mockReset()
  step.answer = undefined
  vi.restoreAllMocks()
})

const flush = async () => {
  for (let i = 0; i < 8; i++) {
    await new Promise((done) => setTimeout(done, 0))
    await nextTick()
  }
}

async function mount(path, { pane = false, record = RECORD } = {}) {
  api.docApi.mockImplementation(async (method, args) =>
    method === 'record'
      ? { ...record, doctype: args.doctype, name: args.name }
      : {},
  )
  const page = { template: '<p>page</p>' }
  const Record = defineComponent({
    setup: () => () => h(DocumentoRecord, { pane }),
  })
  const router = createRouter({
    history: createMemoryHistory('/crm'),
    routes: [
      {
        path: '/gastos/captura/:name',
        component: CapturaRevision,
        props: true,
      },
      { path: '/documentos/tipo/:doctype/:name', component: Record },
      { path: '/documentos/:slug/:name', component: Record },
      { path: '/documentos/:slug', component: page },
      { path: '/gastos', name: 'Gastos', component: page },
      { path: '/pendientes', component: page },
    ],
  })
  router.push(path)
  await router.isReady()
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp({ template: '<RouterView />' })
  app.use(createPinia())
  app.use(router)
  app.config.globalProperties.__ = (text, values) =>
    String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  app.mount(root)
  await flush()
  return router
}

async function waitFor(selector) {
  return vi.waitFor(() => {
    const el = root.querySelector(selector)
    if (!el) throw new Error(`${selector} never showed`)
    return el
  })
}

const FROM_CAPTURE = `/documentos/pagos/${PAGO}?return_to=%2Fcrm%2Fgastos%3Fsegment%3Dcapturas&return_label=Gastos&captura=CAP-2026-00056`

describe('a captured draft opened on its Documentos record', () => {
  for (const pane of [false, true])
    it(`says «Volver a Gastos» and the arrow goes there${pane ? ' (desktop split)' : ''}`, async () => {
      const router = await mount(FROM_CAPTURE, { pane })
      const back = await waitFor('[data-appbar-back]')
      expect(back.getAttribute('aria-label')).toBe('Volver a Gastos')
      back.click()
      await flush()
      expect(router.currentRoute.value.path).toBe('/gastos')
      expect(router.currentRoute.value.query).toEqual({ segment: 'capturas' })
    })

  it('a label-less return names the page it goes to', async () => {
    await mount(
      `/documentos/pagos/${PAGO}?return_to=%2Fcrm%2Fcompras%3Fsegment%3Dx`,
    )
    const back = await waitFor('[data-appbar-back]')
    expect(back.getAttribute('aria-label')).toBe('Volver a Compras')
  })

  it('a Workflow step keeps the captured draft open and reloads it', async () => {
    const router = await mount(FROM_CAPTURE, {
      record: { ...RECORD, workflow: true },
    })
    const step = await waitFor('[data-testid="workflow-step"]')
    const loads = api.docApi.mock.calls.filter(([m]) => m === 'record').length
    step.click()
    await flush()
    expect(router.currentRoute.value.path).toBe(`/documentos/pagos/${PAGO}`)
    expect(
      api.docApi.mock.calls.filter(([m]) => m === 'record').length,
    ).toBeGreaterThan(loads)
  })

  it('without the capture, a Workflow step returns to the page that sent it, saying which', async () => {
    const router = await mount(
      `/documentos/pagos/${PAGO}?return_to=%2Fcrm%2Fpendientes%3Fsegment%3Dapprove&return_label=Pendientes`,
      { record: { ...RECORD, workflow: true } },
    )
    const step = await waitFor('[data-testid="workflow-step"]')
    step.click()
    // The step's call and the navigation after it take a variable number of ticks under load.
    for (
      let i = 0;
      i < 20 && router.currentRoute.value.path !== '/pendientes';
      i++
    )
      await flush()
    expect(router.currentRoute.value.path).toBe('/pendientes')
    expect(router.currentRoute.value.query).toEqual({
      segment: 'approve',
      done: `Payment Entry:${PAGO}`,
    })
  })
})

describe('a Workflow step on the record', () => {
  const PENDING = {
    ...RECORD,
    workflow: true,
    workflow_state: { value: 'Pending', label: 'Pendiente' },
    actions: { edit: { allowed: true } },
  }
  const chip = () =>
    root.querySelector('[data-testid="documentos-workflow-state"]').textContent
  const reads = () =>
    api.docApi.mock.calls.filter(([m]) => m === 'record').length

  it('shows the next state at the tap and patches the record from the answer, reading nothing', async () => {
    await mount(`/documentos/pagos/${PAGO}`, { record: PENDING })
    const tap = await waitFor('[data-testid="workflow-tap"]')
    const loads = reads()
    tap.click()
    await nextTick()
    expect(chip()).toContain('Aprobada')
    expect(root.querySelector('[data-testid="documentos-edit"]').disabled).toBe(
      true,
    )
    // saving shows as the bar's quiet spinner; the island takes no tap meanwhile
    expect(root.querySelector('[role="status"]')).not.toBeNull()
    expect(root.querySelector('[data-record-island]').inert).toBe(true)
    step.answer = {
      accion: 'Approve',
      estado: 'Aprobada',
      registro: {
        workflow_state: { value: 'Approved', label: 'Aprobada' },
        actions: { edit: { allowed: false } },
      },
    }
    root.querySelector('[data-testid="workflow-step"]').click()
    await flush()
    expect(chip()).toContain('Aprobada')
    expect(root.querySelector('[data-testid="documentos-edit"]')).toBeNull()
    expect(root.querySelector('[role="status"]')).toBeNull()
    expect(root.querySelector('[data-record-island]').inert).toBe(false)
    expect(reads()).toBe(loads)
  })

  it('a refused step puts the chip back and frees the record’s steps', async () => {
    await mount(`/documentos/pagos/${PAGO}`, { record: PENDING })
    const tap = await waitFor('[data-testid="workflow-tap"]')
    tap.click()
    await nextTick()
    root.querySelector('[data-testid="workflow-refused"]').click()
    await nextTick()
    expect(chip()).toContain('Pendiente')
    expect(root.querySelector('[data-testid="documentos-edit"]').disabled).toBe(
      false,
    )
  })
})

describe('a record opened without a return', () => {
  it('goes up to its list, and the split shows no arrow', async () => {
    await mount(`/documentos/pagos/${PAGO}`)
    const back = await waitFor('[data-appbar-back]')
    expect(back.getAttribute('aria-label')).toBe('Volver a pagos')
    app.unmount()
    root.remove()

    await mount(`/documentos/pagos/${PAGO}`, { pane: true })
    await waitFor('[data-appbar-title]')
    expect(root.querySelector('[data-appbar-back]')).toBeNull()
  })

  it('ignores a return target outside the shell', async () => {
    await mount(
      `/documentos/pagos/${PAGO}?return_to=https%3A%2F%2Fevil.invalid%2Fx&return_label=Gastos`,
    )
    const back = await waitFor('[data-appbar-back]')
    expect(back.getAttribute('aria-label')).toBe('Volver a pagos')
  })
})

describe('the capture review opens its draft in the shell', () => {
  const REVIEW =
    '/gastos/captura/CAP-2026-00056?return_to=%2Fcrm%2Fgastos%3Fsegment%3Dcapturas&return_label=Gastos'
  it.each([
    [
      '/crm/documentos/pagos/ACC-PAY-2026-00001',
      'Payment Entry',
      PAGO,
      `/documentos/pagos/${PAGO}`,
    ],
    [
      '/crm/documentos/tipo/Journal%20Entry/ACC-JV-2026-00007',
      'Journal Entry',
      'ACC-JV-2026-00007',
      '/documentos/tipo/Journal%20Entry/ACC-JV-2026-00007',
    ],
    // an older engine still naming the Desk form
    [
      '/app/journal-entry/ACC-JV-2026-00007',
      'Journal Entry',
      'ACC-JV-2026-00007',
      '/documentos/tipo/Journal%20Entry/ACC-JV-2026-00007',
    ],
  ])(
    '«Open draft» for %s lands on the record, with its way back to Gastos',
    async (route, doctype, name, path) => {
      api.capturaApi.mockResolvedValue({
        name: 'CAP-2026-00056',
        doc_label: 'Pago',
        lines: [],
        created: { doctype, name, label: 'Pago', route },
      })
      const assign = vi.spyOn(window.location, 'assign')
      const router = await mount(REVIEW)
      const open = await waitForText('button', 'Open draft')
      open.click()
      await flush()
      expect(router.currentRoute.value.path).toBe(path)
      expect(router.currentRoute.value.query).toEqual({
        return_to: '/crm/gastos?segment=capturas',
        return_label: 'Gastos',
        captura: 'CAP-2026-00056',
      })
      expect(assign).not.toHaveBeenCalled()
      const back = await waitFor('[data-appbar-back]')
      expect(back.getAttribute('aria-label')).toBe('Volver a Gastos')
      back.click()
      await flush()
      expect(router.currentRoute.value.fullPath).toBe(
        '/gastos?segment=capturas',
      )
    },
  )
})

async function waitForText(selector, text) {
  return vi.waitFor(() => {
    const el = [...root.querySelectorAll(selector)].find((node) =>
      node.textContent.includes(text),
    )
    if (!el) throw new Error(`«${text}» never showed`)
    return el
  })
}
