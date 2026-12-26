/* eslint-disable vue/one-component-per-file -- Small stubs (the form, plain pages) around the real pages. */
// Documentos writes answer at the tap: «Confirmar» and «Cancelar» move the
// step chip at once and the answer carries the record (no read after it); a
// refusal puts the record back and opens the sheet with the server's
// sentence; a cash guard that asks for a signature still waits in its sheet.
// «Guardar borrador» opens the record at the tap under a stand-in while the
// draft saves with a request id that a resend keeps. Comments, assignees and
// tags show at the tap, marked until the server answers.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createPinia } from 'pinia'
import { toast } from 'frappe-ui'
import { resetRecordMemory } from '@/utils/recordCache'
import '@/utils/recordLoaders'
import { resetRecordPrefetch } from '@/utils/recordPrefetch'

const api = vi.hoisted(() => ({ docApi: vi.fn() }))
const cash = vi.hoisted(() => ({ status: vi.fn(), sign: vi.fn() }))
vi.mock('@/documentos/api', async (importOriginal) => ({
  ...(await importOriginal()),
  docApi: (...args) => api.docApi(...args),
}))
vi.mock('@/documentos/cajaAbierta', async (importOriginal) => ({
  ...(await importOriginal()),
  cashStatus: (...args) => cash.status(...args),
  signPosting: (...args) => cash.sign(...args),
}))
vi.mock('@/components/correo/correo', async (importOriginal) => ({
  ...(await importOriginal()),
  hilo: async () => ({ correos: [], puede_enviar: false }),
}))
// The form's fields are EditForm's own; here one button raises the first
// line's quantity, as its stepper does.
vi.mock('@/components/documentos/EditForm.vue', () => ({
  __esModule: true,
  default: defineComponent({
    props: {
      changes: { type: Object, default: null },
      rows: { type: Array, default: null },
    },
    emits: ['update:rows', 'update:changes'],
    setup:
      (props, { emit }) =>
      () =>
        h('div', { 'data-testid': 'edit-form' }, [
          h('button', {
            type: 'button',
            'data-testid': 'edit-form-more',
            onClick: () =>
              emit(
                'update:rows',
                props.rows.map((row, i) =>
                  i ? row : { ...row, qty: Number(row.qty) + 1 },
                ),
              ),
          }),
        ]),
  }),
}))

import DocumentoRecord from '@/pages/DocumentoRecord.vue'
import DocumentoNuevo from '@/pages/DocumentoNuevo.vue'
import RecordActivity from '@/components/documentos/RecordActivity.vue'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'call',
    'createResource',
    'getConfig',
    'setConfig',
    'toast',
  ]),
)

const ENTRY = 'MAT-STE-2026-00060'
const STORE = 'Centro - D'
const ACTIVITY = {
  events: [{ kind: 'create', at: '2026-12-01 10:00:00', who: 'Ana' }],
  assigned: [],
  attachments: [],
  tags: [],
  shared: [],
  can: { tag: true, share: true },
}
const recordOf = (docstatus = 0, name = ENTRY) => ({
  doctype: 'Stock Entry',
  name,
  label: 'Stock Entry',
  submittable: true,
  items: {
    rows: [{ name: 'r1', _idx: 1, item_code: 'FUNDA', qty: 2, amount: 40 }],
  },
  taxes: [],
  totals: {},
  workflow: false,
  header: { docstatus, amount: 40, currency: 'MXN', date: '2026-12-01' },
  fields: [],
  actions:
    docstatus === 0
      ? {
          submit: { allowed: true },
          edit: { allowed: true },
          delete: { allowed: true },
        }
      : { cancel: { allowed: docstatus === 1 } },
  activity: ACTIVITY,
  connections: [],
  modified: '2026-12-01 10:00:00',
  doc: {
    name,
    docstatus,
    purpose: 'Material Receipt',
    stock_entry_type: 'Material Receipt',
    to_warehouse: STORE,
  },
})
const refused = (message) =>
  Object.assign(new Error(message), {
    exc_type: 'ValidationError',
    status: 417,
    messages: [message],
  })
const lostAnswer = () => new TypeError('Failed to fetch')
const serverFault = (message) =>
  Object.assign(new Error(message), {
    exc_type: 'ValidationError',
    status: 500,
    messages: [message],
  })

let app, root
afterEach(() => {
  app?.unmount()
  root?.remove()
  document.body.innerHTML = ''
  api.docApi.mockReset()
  cash.status.mockReset()
  cash.sign.mockReset()
  vi.useRealTimers()
  vi.restoreAllMocks()
  resetRecordMemory()
  resetRecordPrefetch()
})

const flush = async () => {
  for (let i = 0; i < 8; i++) {
    await new Promise((done) => setTimeout(done, 0))
    await nextTick()
  }
}
const deferred = () => {
  let resolve, reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}
const calls = (method) => api.docApi.mock.calls.filter(([m]) => m === method)

async function mount(path, docApi) {
  // docApi answers a promise, as frappe-ui's call does
  api.docApi.mockImplementation(async (...args) => docApi(...args))
  const page = { template: '<p>page</p>' }
  const router = createRouter({
    history: createMemoryHistory('/crm'),
    routes: [
      { path: '/inventario/:slug', name: 'InventarioLista', component: page },
      {
        path: '/inventario/:slug/nuevo',
        name: 'InventarioNuevo',
        component: DocumentoNuevo,
      },
      {
        path: '/inventario/:slug/:name',
        name: 'InventarioDocumento',
        component: defineComponent({ setup: () => () => h(DocumentoRecord) }),
      },
      { path: '/documentos/:slug/:name', component: page },
      { path: '/productos/:item', name: 'Producto', component: page },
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

async function waitFor(selector, where = document) {
  return vi.waitFor(() => {
    const el = where.querySelector(selector)
    if (!el) throw new Error(`${selector} never showed`)
    return el
  })
}
const chipText = () =>
  [...root.querySelectorAll('[data-ui-status]')].map((x) => x.textContent)
const currentStage = () =>
  root
    .querySelector('[data-testid="documentos-stages"] [aria-current="step"]')
    ?.textContent.trim()
const sheetOpen = () =>
  document.querySelector(
    '[data-ui-sheet][data-state="open"] [data-testid="documentos-confirm"]',
  )

async function tapConfirm() {
  ;(await waitFor('[data-testid="documentos-next-step"]')).click()
  await flush()
  ;(await waitFor('[data-testid="documentos-confirm"]')).click()
  await nextTick()
}

describe('«Confirmar» on a document', () => {
  it('moves the step chip at the tap and settles from the answer, reading nothing after it', async () => {
    const act = deferred()
    await mount(`/inventario/entradas/${ENTRY}`, (method) =>
      method === 'record' ? recordOf(0) : method === 'act' ? act.promise : null,
    )
    const reads = calls('record').length
    await tapConfirm()
    expect(sheetOpen()).toBeNull()
    expect(chipText()).toContain('Confirmando…')
    expect(currentStage()).toBe('Confirmado')
    expect(
      root.querySelector('[data-testid="documentos-next-step"]'),
    ).toBeNull()
    const [, args] = calls('act')[0]
    expect(args).toMatchObject({ name: ENTRY, action: 'submit' })
    expect(args.request_id).toBeTruthy()
    act.resolve({ name: ENTRY, docstatus: 1, registro: recordOf(1) })
    await flush()
    expect(chipText()).toContain('Confirmado')
    expect(chipText()).not.toContain('Confirmando…')
    expect(calls('record').length).toBe(reads)
  })

  it('a refusal puts the step back and opens the sheet with the reason', async () => {
    const act = deferred()
    await mount(`/inventario/entradas/${ENTRY}`, (method) =>
      method === 'record' ? recordOf(0) : method === 'act' ? act.promise : null,
    )
    await tapConfirm()
    expect(sheetOpen()).toBeNull()
    expect(chipText()).toContain('Confirmando…')
    act.reject(refused('Faltan 2 piezas de Funda.'))
    await flush()
    expect(chipText()).toContain('Borrador')
    expect(currentStage()).toBe('Borrador')
    expect(sheetOpen()).not.toBeNull()
    expect(document.body.textContent).toContain('Faltan 2 piezas de Funda.')
  })

  it('a lost answer goes again with the same request id, and a record already confirmed is not a refusal', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let confirmed = false
    await mount(`/inventario/entradas/${ENTRY}`, async (method) => {
      if (method === 'record') return recordOf(confirmed ? 1 : 0)
      if (method === 'act') {
        // the first one went through; its answer never came back
        confirmed = true
        throw lostAnswer()
      }
      return null
    })
    await tapConfirm()
    await vi.advanceTimersByTimeAsync(6000)
    await flush()
    const ids = calls('act').map(([, args]) => args.request_id)
    expect(ids.length).toBe(3)
    expect(new Set(ids).size).toBe(1)
    expect(sheetOpen()).toBeNull()
    expect(chipText()).toContain('Confirmado')
  })

  it('a second tap on the leaving sheet sends nothing more', async () => {
    const act = deferred()
    await mount(`/inventario/entradas/${ENTRY}`, (method) =>
      method === 'record' ? recordOf(0) : method === 'act' ? act.promise : null,
    )
    ;(await waitFor('[data-testid="documentos-next-step"]')).click()
    await flush()
    const button = await waitFor('[data-testid="documentos-confirm"]')
    button.click()
    button.click()
    await flush()
    act.resolve({ name: ENTRY, docstatus: 1, registro: recordOf(1) })
    await flush()
    // the writes queue one behind the other: none waits behind the first
    expect(calls('act')).toHaveLength(1)
    expect(sheetOpen()).toBeNull()
    expect(chipText()).toContain('Confirmado')
  })

  it('a server error is a refusal at once: nothing goes again', async () => {
    await mount(`/inventario/entradas/${ENTRY}`, async (method) => {
      if (method === 'record') return recordOf(0)
      if (method === 'act') throw serverFault('No hay existencia de Funda.')
      return null
    })
    await tapConfirm()
    await flush()
    expect(calls('act')).toHaveLength(1)
    expect(chipText()).toContain('Borrador')
    expect(sheetOpen()).not.toBeNull()
    expect(document.body.textContent).toContain('No hay existencia de Funda.')
  })

  it('a record confirmed at the tap opens again confirmed while its read runs', async () => {
    await mount(`/inventario/entradas/${ENTRY}`, (method) =>
      method === 'record'
        ? recordOf(0)
        : method === 'act'
          ? { name: ENTRY, docstatus: 1, registro: recordOf(1) }
          : null,
    )
    await tapConfirm()
    await flush()
    expect(chipText()).toContain('Confirmado')
    app.unmount()
    root.remove()
    const read = deferred()
    await mount(`/inventario/entradas/${ENTRY}`, (method) =>
      method === 'record' ? read.promise : null,
    )
    expect(chipText()).toContain('Confirmado')
    expect(chipText()).not.toContain('Borrador')
    read.resolve(recordOf(1))
    await flush()
  })

  it('a cash guard that asks for a signature keeps its sheet until it is signed', async () => {
    cash.status.mockResolvedValue({
      event: 'submit',
      blocked: true,
      can_authorize: true,
      legs: [{ state: 'blocked', kind: 'Register', account: 'Caja' }],
    })
    const signed = deferred()
    cash.sign.mockReturnValue(signed.promise)
    await mount(`/inventario/entradas/${ENTRY}`, (method) =>
      method === 'record'
        ? { ...recordOf(0), doctype: 'Payment Entry' }
        : method === 'act'
          ? { name: ENTRY, docstatus: 1 }
          : null,
    )
    ;(await waitFor('[data-testid="documentos-next-step"]')).click()
    await flush()
    const inputs = [
      ...document.querySelectorAll(
        '[data-ui-sheet][data-state="open"] input, [data-ui-sheet][data-state="open"] textarea',
      ),
    ]
    for (const input of inputs) {
      input.value = 'Turno cerrado'
      input.dispatchEvent(new Event('input'))
      await nextTick()
    }
    await nextTick()
    ;(await waitFor('[data-testid="documentos-confirm"]')).click()
    await flush()
    expect(cash.sign).toHaveBeenCalled()
    expect(sheetOpen()).not.toBeNull()
    expect(calls('act')).toHaveLength(0)
    signed.resolve({})
    await flush()
    expect(calls('act')).toHaveLength(1)
  })
})

describe('«Cancelar» on a confirmed document', () => {
  it('says «Cancelando…» at the tap and the answer leaves it cancelled', async () => {
    const act = deferred()
    await mount(`/inventario/entradas/${ENTRY}`, (method) =>
      method === 'record' ? recordOf(1) : method === 'act' ? act.promise : null,
    )
    ;(await waitFor('[data-testid="documentos-tools-open"]')).click()
    await flush()
    ;(await waitFor('[data-tool="cancel"]')).click()
    await flush()
    ;(await waitFor('[data-testid="documentos-confirm"]')).click()
    await nextTick()
    expect(chipText()).toContain('Cancelando…')
    act.resolve({ name: ENTRY, docstatus: 2, registro: recordOf(2) })
    await flush()
    expect(chipText()).toContain('Cancelado')
  })
})

describe('«Editar › Guardar» on a draft', () => {
  it('a raised quantity shows at the tap; its amount and the total wait for the answer', async () => {
    const save = deferred()
    await mount(
      `/inventario/entradas/${ENTRY}`,
      (method) =>
        ({
          record: recordOf(0),
          form: { fields: [], items: { fieldname: 'items' } },
          save: save.promise,
        })[method] ?? null,
    )
    ;(await waitFor('[data-testid="documentos-edit"]')).click()
    await flush()
    ;(await waitFor('[data-testid="edit-form-more"]')).click()
    await nextTick()
    document.querySelector('[data-testid="documentos-edit-save"]').click()
    await flush()
    const hero = root.querySelector('[data-testid="documentos-hero"]')
    expect(chipText()).toContain('Guardando…')
    expect(
      root.querySelector('[data-testid="documentos-item-cantidad"]')
        .textContent,
    ).toContain('3')
    expect(root.querySelector('[data-testid="documentos-item-monto"]')).toBe(
      null,
    )
    expect(hero.textContent).not.toContain('40')
    expect(hero.querySelector('.skel')).not.toBeNull()
    expect(calls('save')[0][1].values).toEqual({
      items: [{ _idx: 1, qty: 3 }],
    })
    const saved = recordOf(0)
    saved.items.rows[0] = { ...saved.items.rows[0], qty: 3, amount: 60 }
    saved.header.amount = 60
    save.resolve({ doctype: 'Stock Entry', name: ENTRY, registro: saved })
    await flush()
    expect(
      root.querySelector('[data-testid="documentos-item-monto"]').textContent,
    ).toContain('60')
    expect(hero.querySelector('.skel')).toBeNull()
  })
})

describe('«Guardar borrador» of a new document', () => {
  const FORM = {
    fields: [
      {
        fieldname: 'stock_entry_type',
        fieldtype: 'Link',
        label: 'Tipo',
        options: 'Stock Entry Type',
      },
    ],
    items: { fieldname: 'items' },
  }
  const DRAFT = {
    doctype: 'Stock Entry',
    doc: { purpose: 'Material Issue', to_warehouse: STORE },
    items: {
      fieldname: 'items',
      rows: [{ _idx: 1, item_code: 'FUNDA', qty: 2 }],
    },
    title: '',
    submittable: true,
  }
  const NUEVO = '/inventario/entradas/nuevo?stock_entry_type=Material%20Receipt'

  it('opens the record at the tap as typed and takes the saved one from the answer, with no read', async () => {
    const save = deferred()
    const router = await mount(
      NUEVO,
      (method) =>
        ({
          form: FORM,
          draft: DRAFT,
          save: save.promise,
          record: recordOf(0, 'MAT-STE-1'),
        })[method] ?? null,
    )
    ;(await waitFor('[data-testid="documentos-create"]')).click()
    await flush()
    expect(router.currentRoute.value.path).toMatch(
      /^\/inventario\/entradas\/guardando-/,
    )
    expect(chipText()).toContain('Guardando…')
    // the type picks the purpose, as ERPNext fetches it
    expect(root.textContent).toContain('Entrada')
    const [, args] = calls('save')[0]
    expect(args.request_id).toBeTruthy()
    save.resolve({
      doctype: 'Stock Entry',
      name: 'MAT-STE-1',
      docstatus: 0,
      registro: recordOf(0, 'MAT-STE-1'),
    })
    await flush()
    expect(router.currentRoute.value.path).toBe(
      '/inventario/entradas/MAT-STE-1',
    )
    expect(chipText()).toContain('Borrador')
    expect(calls('record')).toHaveLength(0)
  })

  it('a line whose quantity was raised shows no amount until the answer says it', async () => {
    const save = deferred()
    const draft = {
      ...DRAFT,
      items: {
        fieldname: 'items',
        rows: [{ _idx: 1, item_code: 'FUNDA', qty: 2, amount: 40 }],
      },
    }
    await mount(
      NUEVO,
      (method) => ({ form: FORM, draft, save: save.promise })[method] ?? null,
    )
    ;(await waitFor('[data-testid="edit-form-more"]')).click()
    await nextTick()
    root.querySelector('[data-testid="documentos-create"]').click()
    await flush()
    expect(chipText()).toContain('Guardando…')
    expect(
      root.querySelector('[data-testid="documentos-item-cantidad"]')
        .textContent,
    ).toContain('3')
    expect(root.querySelector('[data-testid="documentos-item-monto"]')).toBe(
      null,
    )
    const saved = recordOf(0, 'MAT-STE-1')
    saved.items.rows[0] = { ...saved.items.rows[0], qty: 3, amount: 60 }
    save.resolve({
      doctype: 'Stock Entry',
      name: 'MAT-STE-1',
      docstatus: 0,
      registro: saved,
    })
    await flush()
    expect(
      root.querySelector('[data-testid="documentos-item-monto"]').textContent,
    ).toContain('60')
  })

  it('a refusal comes back to the form as typed with the reason', async () => {
    const save = deferred()
    const router = await mount(NUEVO, (method) =>
      method === 'save'
        ? save.promise
        : { form: FORM, draft: DRAFT }[method] ?? null,
    )
    ;(await waitFor('[data-testid="documentos-create"]')).click()
    await flush()
    expect(router.currentRoute.value.path).toMatch(/guardando-/)
    save.reject(refused('Falta el almacén.'))
    await flush()
    await flush()
    expect(router.currentRoute.value.path).toBe('/inventario/entradas/nuevo')
    expect(router.currentRoute.value.query).toEqual({
      stock_entry_type: 'Material Receipt',
    })
    expect(root.textContent).toContain('Falta el almacén.')
    expect(calls('draft')).toHaveLength(1)
  })

  it('a save whose answer never came is sent again with the same request id', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await mount(NUEVO, async (method) => {
      if (method === 'save') throw lostAnswer()
      return { form: FORM, draft: DRAFT }[method] ?? null
    })
    ;(await waitFor('[data-testid="documentos-create"]')).click()
    await vi.advanceTimersByTimeAsync(6000)
    await flush()
    // back on the form with the reason; the next tap keeps the id
    ;(await waitFor('[data-testid="documentos-create"]')).click()
    await vi.advanceTimersByTimeAsync(6000)
    await flush()
    const ids = calls('save').map(([, args]) => args.request_id)
    expect(ids.length).toBe(6)
    expect(new Set(ids).size).toBe(1)
  })
})

async function mountActivity(docApi, props = {}, router = null) {
  api.docApi.mockImplementation(docApi)
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp({
    setup: () => () =>
      h(RecordActivity, {
        doctype: 'Stock Entry',
        name: ENTRY,
        activity: ACTIVITY,
        ...props,
      }),
  })
  app.use(createPinia())
  if (router) app.use(router)
  app.config.globalProperties.__ = (text) => text
  app.mount(root)
  await flush()
}

describe('Actividad at the tap', () => {
  const typeComment = async (text) => {
    const box = await waitFor('[data-testid="record-activity-text"]')
    box.value = text
    box.dispatchEvent(new Event('input'))
    await nextTick()
    root.querySelector('[data-testid="record-activity-send"]').click()
    await nextTick()
  }

  it('a comment shows at the tap marked «Enviando…» and settles from the answer', async () => {
    const sent = deferred()
    await mountActivity((method) =>
      method === 'comment' ? sent.promise : null,
    )
    await typeComment('Revisa la factura')
    const bubble = root.querySelector('[data-testid="documentos-comment"]')
    expect(bubble.textContent).toContain('Revisa la factura')
    expect(root.textContent).toContain('Enviando…')
    expect(
      root.querySelector('[data-testid="record-activity-text"]').value,
    ).toBe('')
    expect(calls('comment')[0][1].request_id).toBeTruthy()
    sent.resolve({
      ...ACTIVITY,
      events: [
        {
          kind: 'comment',
          at: '2026-12-01 11:00:00',
          who: 'Ana',
          text: 'Revisa la factura',
          id: 'c1',
        },
        ...ACTIVITY.events,
      ],
    })
    await flush()
    expect(
      root.querySelectorAll('[data-testid="documentos-comment"]'),
    ).toHaveLength(1)
    expect(root.textContent).not.toContain('Enviando…')
  })

  it('a refused comment leaves and its words come back to the box with the reason', async () => {
    const sent = deferred()
    await mountActivity((method) =>
      method === 'comment' ? sent.promise : null,
    )
    await typeComment('Este no queda')
    expect(
      root.querySelector('[data-testid="documentos-comment"]'),
    ).not.toBeNull()
    sent.reject(refused('No puedes comentar aquí.'))
    await flush()
    expect(root.querySelector('[data-testid="documentos-comment"]')).toBeNull()
    expect(
      root.querySelector('[data-testid="record-activity-text"]').value,
    ).toBe('Este no queda')
    expect(root.textContent).toContain('No puedes comentar aquí.')
  })

  it('an assignee shows on the chip at the tap; a refusal takes it off with the reason', async () => {
    const assigned = deferred()
    let refuse = false
    await mountActivity(async (method) => {
      if (method === 'people') return [{ user: 'ana@x.mx', name: 'Ana López' }]
      if (method === 'assign') {
        if (refuse) throw refused('Ana no puede ver este documento.')
        return assigned.promise
      }
      return null
    })
    root.querySelector('[data-testid="record-activity-assign"]').click()
    await flush()
    const person = await waitFor('[data-testid="documentos-people"] li button')
    person.click()
    await nextTick()
    const chip = root.querySelector('[data-testid="record-activity-assign"]')
    expect(chip.textContent).toContain('Ana López')
    expect(chip.querySelector('.animate-spin')).not.toBeNull()
    assigned.resolve({
      ...ACTIVITY,
      assigned: [{ user: 'ana@x.mx', name: 'Ana López' }],
    })
    await flush()
    expect(chip.textContent).toContain('Ana López')
    expect(chip.querySelector('.animate-spin')).toBeNull()

    // taking her off is refused: she comes back, with the reason
    refuse = true
    ;(await waitFor('[data-testid="documentos-people"] li button')).click()
    await nextTick()
    expect(chip.textContent).not.toContain('Ana López')
    await flush()
    expect(chip.textContent).toContain('Ana López')
    expect(document.body.textContent).toContain(
      'Ana no puede ver este documento.',
    )
  })

  it('a comment refused after the worker left names the record and opens it again', async () => {
    const sent = deferred()
    const said = vi.spyOn(toast, 'error')
    const nowhere = { render: () => null }
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/inventario/entradas/:name', component: nowhere },
        { path: '/hoy', component: nowhere },
      ],
    })
    router.push(`/inventario/entradas/${ENTRY}`)
    await router.isReady()
    await mountActivity(
      (method) => (method === 'comment' ? sent.promise : null),
      { title: 'Entrada a Centro' },
      router,
    )
    await typeComment('Revisa la factura')
    app.unmount()
    app = null
    await router.push('/hoy')
    sent.reject(refused('No puedes comentar aquí.'))
    await flush()
    expect(said).toHaveBeenCalledWith(
      'Entrada a Centro: No puedes comentar aquí.',
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Abrir' }),
      }),
    )
    said.mock.calls.at(-1)[1].action.onClick()
    await flush()
    expect(router.currentRoute.value.path).toBe(`/inventario/entradas/${ENTRY}`)
  })

  it('a tag shows at the tap and leaves again when refused', async () => {
    await mountActivity(async (method) => {
      if (method === 'tag_suggestions') return []
      if (method === 'tag') throw refused('Necesitas poder editar.')
      return null
    })
    root.querySelector('[data-testid="record-activity-tag"]').click()
    await flush()
    const input = await waitFor('[data-testid="tag-sheet-input"]')
    input.value = 'Urgente'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    document.querySelector('[data-testid="tag-sheet-add"]').click()
    await nextTick()
    expect(
      root.querySelector('[data-testid="record-activity-chips"]').textContent,
    ).toContain('Urgente')
    await flush()
    expect(
      root.querySelector('[data-testid="record-activity-chips"]').textContent,
    ).not.toContain('Urgente')
    expect(document.body.textContent).toContain('Necesitas poder editar.')
  })
})
