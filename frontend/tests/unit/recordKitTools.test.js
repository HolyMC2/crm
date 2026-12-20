// «⋯» on a record page: it opens the tools once the record bundle is in, loads
// it again when the first try failed, and says why instead of doing nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

const { errors, successes, calls, answers } = vi.hoisted(() => ({
  errors: [],
  successes: [],
  calls: [],
  answers: [],
}))
vi.mock('frappe-ui', () => ({
  call: async (method, args) => {
    calls.push({ method, args })
    const next = answers.shift()
    if (next instanceof Error) throw next
    return next
  },
  toast: {
    error: (m) => errors.push(m),
    success: (m) => successes.push(m),
  },
}))
vi.mock('@/documentos/profiles', () => ({ loadProfile: async () => ({}) }))

import { useRecordKit } from '@/components/documentos/compras/recordKit'

let app, root
beforeEach(() => {
  errors.length = 0
  successes.length = 0
  calls.length = 0
  answers.length = 0
  globalThis.requestIdleCallback = (fn) => fn()
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  delete globalThis.requestIdleCallback
  delete globalThis.cancelIdleCallback
})

async function mountKit(options = {}, doctype = 'Item', name = 'IPN005415') {
  let kit
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:p(.*)*', component: { render: () => null } }],
  })
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp({
    setup() {
      kit = useRecordKit(doctype, { name: () => name, ...options })
      return () => h('div')
    },
  })
  app.use(router)
  app.mount(root)
  await router.isReady()
  for (let i = 0; i < 6; i++) {
    await new Promise((r) => setTimeout(r, 0))
    await nextTick()
  }
  return kit
}

const bundle = { doctype: 'Item', name: 'IPN005415', actions: {}, doc: {} }

describe('«⋯» on a record page', () => {
  it('a page left before its first read starts reads nothing', async () => {
    const idle = new Map()
    globalThis.requestIdleCallback = (fn) => {
      idle.set(idle.size + 1, fn)
      return idle.size
    }
    globalThis.cancelIdleCallback = (id) => idle.delete(id)
    await mountKit()
    app.unmount()
    app = null
    idle.forEach((fn) => fn())
    await nextTick()
    expect(calls).toEqual([])
  })

  it('without idle callbacks (Safari), a page left within its 200 ms reads nothing', async () => {
    delete globalThis.requestIdleCallback
    await mountKit()
    app.unmount()
    app = null
    await new Promise((r) => setTimeout(r, 250))
    expect(calls).toEqual([])
  })

  it('loads the record again when the first try failed, then opens', async () => {
    answers.push(new Error('Tipo de documento X no encontrado'), bundle)
    const kit = await mountKit()
    expect(kit.record.value).toBeNull()
    await kit.openTools()
    expect(kit.open.value).toBe('tools')
    expect(errors).toEqual([])
  })

  it('lists the tools of the page itself and hands their tap back to it', async () => {
    answers.push(bundle)
    const ran = []
    const kit = await mountKit({
      pageTools: () => [
        {
          key: 'merma',
          label: 'Registrar merma',
          icon: 'lucide-package-x',
          allowed: true,
        },
      ],
      onPageTool: (key) => ran.push(key),
    })
    const keys = kit.tools.value.map((tool) => tool.key)
    expect(keys).toContain('merma')
    // With the engine's own, before the ones that copy or delete.
    expect(keys.indexOf('merma')).toBeLessThan(keys.indexOf('duplicate'))
    await kit.onTool('merma')
    expect(ran).toEqual(['merma'])
  })

  it('says why when the record still does not load', async () => {
    answers.push(
      new Error('Sin permiso para ver este producto'),
      new Error('Sin permiso para ver este producto'),
    )
    const kit = await mountKit()
    await kit.openTools()
    expect(kit.open.value).not.toBe('tools')
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('No se pudieron abrir las herramientas.')
  })

  it('signs and cancels a Sales Invoice whose cash sits in an open drawer', async () => {
    const invoice = {
      doctype: 'Sales Invoice',
      name: 'ACC-SINV-0001',
      header: { title: 'Cliente' },
      actions: {},
      doc: {},
    }
    const blockedStatus = {
      event: 'cancel',
      blocked: true,
      can_authorize: true,
      can_request: false,
      legs: [{ account: 'Caja Tienda', kind: 'Drawer', state: 'blocked' }],
    }
    const reloaded = vi.fn()
    answers.push(
      invoice, // initial load
      blockedStatus, // posting_status on cancel
      { ok: true }, // authorize_posting
      { ok: true }, // docApi act cancel
      invoice, // reload after cancel
    )
    const kit = await mountKit(
      { changed: reloaded },
      'Sales Invoice',
      'ACC-SINV-0001',
    )
    await kit.onTool('cancel')

    expect(kit.open.value).toBe('confirm')
    expect(kit.cashPlan.value?.mode).toBe('firmar')
    expect(kit.confirmCopyFor.value?.confirm).toBe('Firmar y cancelar')

    // Missing reason/password refuses locally before calling the server.
    await kit.doConfirm()
    expect(kit.confirmError.value).toContain('motivo')
    expect(calls.map((c) => c.method)).toEqual([
      'crm.api.documentos.record',
      'posawesome.posawesome.api.cash_resources.posting_status',
    ])

    kit.cashValues.value.reason = 'Error en cobro de caja'
    kit.cashValues.value.password = 'secret'
    await kit.doConfirm()

    expect(kit.open.value).toBe('')
    expect(kit.cashValues.value.password).toBe('')
    expect(reloaded).toHaveBeenCalledTimes(1)
    expect(calls.map((c) => c.method)).toEqual([
      'crm.api.documentos.record',
      'posawesome.posawesome.api.cash_resources.posting_status',
      'posawesome.posawesome.api.cash_resources.authorize_posting',
      'crm.api.documentos.act',
      'crm.api.documentos.record',
    ])
  })

  it('requests a supervisor signature when the worker cannot sign an open drawer', async () => {
    const invoice = {
      doctype: 'Sales Invoice',
      name: 'ACC-SINV-0002',
      header: { title: 'Cliente' },
      actions: {},
      doc: {},
    }
    answers.push(
      invoice,
      {
        event: 'cancel',
        blocked: true,
        can_authorize: false,
        can_request: true,
        legs: [{ account: 'Caja Tienda', kind: 'Drawer', state: 'blocked' }],
      },
      { notified: 2 },
    )
    const kit = await mountKit({}, 'Sales Invoice', 'ACC-SINV-0002')
    await kit.onTool('cancel')

    expect(kit.cashPlan.value?.mode).toBe('pedir')
    kit.cashValues.value.reason = 'Ticket duplicado en turno'
    await kit.doConfirm()

    expect(kit.open.value).toBe('')
    expect(calls.map((c) => c.method)).toEqual([
      'crm.api.documentos.record',
      'posawesome.posawesome.api.cash_resources.posting_status',
      'posawesome.posawesome.api.cash_resources.request_cancellation',
    ])
    expect(successes[0]).toContain('2 supervisores')
  })

  it('replaces a raw open-drawer refusal with the signature step if a turn opens under the sheet', async () => {
    const invoice = {
      doctype: 'Sales Invoice',
      name: 'ACC-SINV-0003',
      header: { title: 'Cliente' },
      actions: {},
      doc: {},
    }
    answers.push(
      invoice,
      { event: 'cancel', blocked: false, legs: [] },
      new Error('This cash account belongs to an open drawer'),
      {
        event: 'cancel',
        blocked: true,
        can_authorize: true,
        legs: [{ account: 'Caja Tienda', kind: 'Drawer', state: 'blocked' }],
      },
    )
    const kit = await mountKit({}, 'Sales Invoice', 'ACC-SINV-0003')
    await kit.onTool('cancel')
    expect(kit.cashPlan.value).toBeNull()

    await kit.doConfirm()

    expect(kit.cashPlan.value?.mode).toBe('firmar')
    expect(kit.confirmError.value).toBe('')
  })
})
