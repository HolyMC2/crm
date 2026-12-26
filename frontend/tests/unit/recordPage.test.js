// @vitest-environment node
// One read per record page (utils/recordPage): a part takes its read from the
// page once, asks its own endpoint when the page has none, and the contact's
// record half never waits for the slower rest.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const mocks = vi.hoisted(() => ({ call: vi.fn(), createDialog: vi.fn() }))
vi.mock('frappe-ui', () => ({ call: mocks.call }))
vi.mock('@/utils/dialogs', () => ({ createDialog: mocks.createDialog }))

import {
  DEAL_HEADER_FIELDS,
  DEAL_OVERVIEW_FIELDS,
  LEAD_HEADER_FIELDS,
  dealPageState,
  loadContactPage,
  loadDealPage,
  pageRead,
  recordLoaders,
  resetRecordPages,
  stableText,
} from '@/utils/recordPage'
import { loadDealRepairs, dealRepairs } from '@/composables/dealRepairs'
import '@/utils/recordLoaders'
import { prefetchRecord, recordLoader } from '@/utils/recordPrefetch'
import {
  guardStatusChange,
  isGuardedStatus,
  setStatusSilent,
} from '@/utils/statusGuard'

const deferred = () => {
  let resolve
  const promise = new Promise((r) => (resolve = r))
  return { promise, resolve }
}
const read = (method, args, data, ok = true) => ({
  method,
  args,
  ok,
  ...(ok ? { data } : { denied: true }),
})

let clock = 1000
beforeEach(() => {
  clock = 1000
  resetRecordPages(() => clock)
  mocks.call.mockReset()
  mocks.createDialog.mockReset()
})
afterEach(() => resetRecordPages())

describe('recordPage', () => {
  it('asks with the fields crm/api/record_page.py reads', () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const py = readFileSync(
      resolve(here, '../../../crm/api/record_page.py'),
      'utf8',
    )
    const list = (name) =>
      [
        ...py
          .match(new RegExp(`${name} = \\[([^\\]]*)\\]`))[1]
          .matchAll(/"([^"]+)"/g),
      ].map((m) => m[1])
    expect(list('DEAL_FIELDS')).toEqual(DEAL_HEADER_FIELDS)
    expect(list('OVERVIEW_FIELDS')).toEqual(DEAL_OVERVIEW_FIELDS)
    expect(list('LEAD_FIELDS')).toEqual(LEAD_HEADER_FIELDS)
  })

  it('matches arguments whatever their key order', () => {
    expect(stableText({ b: 1, a: [{ d: 2, c: 3 }] })).toBe(
      stableText({ a: [{ c: 3, d: 2 }], b: 1 }),
    )
  })

  it('answers a part once from the page, then the part asks again', async () => {
    mocks.call.mockResolvedValueOnce({
      state: 'ok',
      reads: [
        read('crm.pipeline.api.get_deal_amounts', { names: ['D1'] }, { x: 1 }),
      ],
    })
    loadDealPage('D1')
    expect(mocks.call).toHaveBeenCalledWith('crm.api.record_page.deal', {
      name: 'D1',
    })
    const args = { names: ['D1'] }
    expect(await pageRead('crm.pipeline.api.get_deal_amounts', args)).toEqual({
      data: { x: 1 },
    })
    expect(await pageRead('crm.pipeline.api.get_deal_amounts', args)).toBe(null)
  })

  it('leaves refused, missing and stale reads to the part', async () => {
    mocks.call.mockResolvedValueOnce({
      state: 'ok',
      reads: [read('doco.pendientes.api.on_record', { a: 1 }, null, false)],
    })
    loadDealPage('D2')
    expect(await pageRead('doco.pendientes.api.on_record', { a: 1 })).toBe(null)
    expect(await pageRead('doco.pendientes.api.on_record', { a: 2 })).toBe(null)
    expect(await pageRead('not.on.the.page', {})).toBe(null)
    mocks.call.mockResolvedValueOnce({
      state: 'ok',
      reads: [read('doco.proyectos.api.de_registro', { a: 1 }, 'old')],
    })
    loadDealPage('D3')
    clock += 60000
    expect(await pageRead('doco.proyectos.api.de_registro', { a: 1 })).toBe(
      null,
    )
  })

  it('a failed page read sends every part to its own endpoint', async () => {
    mocks.call.mockRejectedValueOnce(new Error('offline'))
    loadDealPage('D4')
    expect(await pageRead('crm.pipeline.api.get_pipelines', {})).toBe(null)
    expect(await dealPageState('D4')).toBe(null)
  })

  it("gives Deal 360's verdict and joins a running read", async () => {
    mocks.call.mockResolvedValueOnce({ state: 'denied', reads: [] })
    loadDealPage('D5')
    recordLoaders['Deal 360']({ dealId: 'D5' })
    expect(mocks.call).toHaveBeenCalledTimes(1)
    expect(await dealPageState('D5')).toBe('denied')
    expect(await dealPageState('other')).toBe(null)
  })

  it("the contact's record half answers before the rest", async () => {
    const head = deferred()
    const rest = deferred()
    mocks.call.mockImplementation((method, params) =>
      params.parts === 'record' ? head.promise : rest.promise,
    )
    recordLoaders.Contacto({ source: 'contact', name: 'C1' })
    expect(mocks.call.mock.calls.map((c) => c[1].parts)).toEqual([
      'record',
      'rest',
    ])
    const args = { source: 'contact', name: 'C1' }
    const record = pageRead('doco.contactos.api.get_record', args)
    head.resolve({
      state: 'ok',
      reads: [read('doco.contactos.api.get_record', args, { name: 'C1' })],
    })
    expect(await record).toEqual({ data: { name: 'C1' } })
    const timeline = pageRead('crm.api.documentos.timeline', {
      doctype: 'Contact',
      name: 'C1',
    })
    rest.resolve({
      state: 'ok',
      reads: [
        read(
          'crm.api.documentos.timeline',
          { doctype: 'Contact', name: 'C1' },
          [],
        ),
      ],
    })
    expect(await timeline).toEqual({ data: [] })
    // Both halves were taken from: a new visit asks both again.
    expect(loadContactPage({ name: 'C1' })).toBeInstanceOf(Promise)
    expect(mocks.call).toHaveBeenCalledTimes(4)
  })

  it("Deal 360's repair orders come from the page, a refresh asks", async () => {
    const args = {
      doctype: 'Repair Order',
      filters: { crm_deal: 'D6' },
      fields: ['name', 'device_model', 'status', 'quote_amount', 'balance_due'],
      order_by: 'creation desc',
      limit_page_length: 20,
    }
    mocks.call.mockResolvedValueOnce({
      state: 'ok',
      reads: [read('frappe.client.get_list', args, [{ name: 'RO-1' }])],
    })
    loadDealPage('D6')
    await loadDealRepairs('D6')
    expect(dealRepairs('D6').data).toEqual([{ name: 'RO-1' }])
    expect(mocks.call).toHaveBeenCalledTimes(1)
    mocks.call.mockResolvedValueOnce([{ name: 'RO-2' }])
    await loadDealRepairs('D6', { force: true })
    expect(mocks.call).toHaveBeenLastCalledWith('frappe.client.get_list', args)
    expect(dealRepairs('D6').data).toEqual([{ name: 'RO-2' }])
  })

  it('a press on a deal row starts its page read, and keeps no copy', () => {
    mocks.call.mockResolvedValue({ state: 'ok', reads: [] })
    expect(prefetchRecord('Deal 360', { dealId: 'D7' })).toBe(null)
    prefetchRecord('Deal 360', { dealId: 'D7' })
    expect(mocks.call.mock.calls).toEqual([
      ['crm.api.record_page.deal', { name: 'D7' }],
    ])
  })

  it("a contact's record rides its page read, with no second get_record", async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const args = { source: 'contact', name: 'C9' }
    mocks.call.mockImplementation(async (method, params) =>
      params.parts === 'record'
        ? {
            state: 'ok',
            reads: [
              read('doco.contactos.api.get_record', args, { name: 'C9' }),
            ],
          }
        : { state: 'ok', reads: [] },
    )
    expect(await recordLoader('Contacto').load(args)).toEqual({ name: 'C9' })
    expect(mocks.call).toHaveBeenCalledTimes(2)
    expect(fetch).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('a revisit after the parts took their answers asks a fresh page read', async () => {
    const args = { names: ['D8'] }
    mocks.call.mockResolvedValue({
      state: 'ok',
      reads: [read('crm.pipeline.api.get_deal_amounts', args, { n: 1 })],
    })
    loadDealPage('D8')
    loadDealPage('D8')
    expect(mocks.call).toHaveBeenCalledTimes(1)
    await pageRead('crm.pipeline.api.get_deal_amounts', args)
    mocks.call.mockResolvedValue({
      state: 'ok',
      reads: [read('crm.pipeline.api.get_deal_amounts', args, { n: 2 })],
    })
    loadDealPage('D8')
    expect(mocks.call).toHaveBeenCalledTimes(2)
    expect(await pageRead('crm.pipeline.api.get_deal_amounts', args)).toEqual({
      data: { n: 2 },
    })
  })
})

describe('statusGuard', () => {
  it('matches renamed completion and delivery stages regardless of accents or emoji', () => {
    expect(isGuardedStatus('Completado')).toBe(true)
    expect(isGuardedStatus('Entregado')).toBe(true)
    expect(isGuardedStatus('Entregado ✅')).toBe(true)
    expect(isGuardedStatus('Entregado al cliente')).toBe(true)
    expect(isGuardedStatus('Delivered')).toBe(true)
    expect(isGuardedStatus('Completed')).toBe(true)
    expect(isGuardedStatus('En proceso')).toBe(false)
    expect(isGuardedStatus('Nuevo')).toBe(false)
  })

  it('setStatusSilent calls the canonical silent endpoint with silent=1', async () => {
    mocks.call.mockResolvedValue({ ok: true })
    await setStatusSilent('CRM Deal', 'DEAL-001', 'Entregado')
    expect(mocks.call).toHaveBeenCalledWith(
      'doco_marketing.api.inbox.set_status',
      {
        reference_doctype: 'CRM Deal',
        reference_name: 'DEAL-001',
        status: 'Entregado',
        silent: 1,
      },
    )
  })

  it('mentions «Cambiar SIN avisar» only when onSilent is provided', async () => {
    const onConfirm = vi.fn()
    const onSilent = vi.fn()

    mocks.createDialog.mockImplementationOnce((opts) => {
      expect(opts.message).not.toContain('Cambiar SIN avisar')
      expect(opts.actions).toHaveLength(1)
      opts.onClose()
    })
    expect(await guardStatusChange('Entregado ✅', onConfirm)).toBe(false)

    mocks.createDialog.mockImplementationOnce((opts) => {
      expect(opts.message).toContain('Cambiar SIN avisar')
      expect(opts.actions).toHaveLength(2)
      opts.actions[1].onClick(() => {})
    })
    expect(
      await guardStatusChange('Entregado ✅', onConfirm, { onSilent }),
    ).toBe('silent')
    expect(onSilent).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })
})
