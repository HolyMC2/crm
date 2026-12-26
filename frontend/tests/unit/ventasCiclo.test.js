// Ventas › Ciclo de venta: each sale in the queue it waits in, and the way to
// the document of its next step.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import VentasCiclo from '@/pages/VentasCiclo.vue'
import {
  kept,
  nextDocument,
  waiting,
} from '@/components/ventas/recurrentes/ciclo'
import { $, $$, chip, mountPage, tap, text } from './recurrentes'

const mocks = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['call', 'createResource', 'toast'])),
  call: (...args) => mocks.call(...args),
}))

const KEYS = ['cotizacion', 'orden_venta', 'entrega', 'factura', 'cobro']
const TYPES = [
  'Quotation',
  'Sales Order',
  'Delivery Note',
  'Sales Invoice',
  'Payment Entry',
]
const C = 'completado'
const P = 'pendiente'
const sale = (n, states, over = {}) => ({
  reference_doctype: 'Sales Order',
  reference_name: `SO-${n}`,
  customer_name: `Cliente ${n}`,
  date: '2026-06-01',
  order_amount: 100 * n,
  currency: 'USD',
  is_complete: states.slice(1).every((s) => s === C),
  gaps: [],
  stages: states.map((status, i) => ({
    key: KEYS[i],
    label: KEYS[i],
    doctype: TYPES[i],
    status,
    reference: status === P ? '' : `${KEYS[i]}-${n}`,
    amount: 100 * n,
    date: '2026-06-01',
  })),
  ...over,
})
const CHAINS = [
  sale(1, ['parcial', P, P, P, P]),
  sale(2, [C, C, 'parcial', P, P]),
  sale(3, [C, C, C, P, P]),
  sale(4, [C, C, C, C, P]),
  sale(5, [C, C, C, C, C]),
]

let page
beforeEach(() => {
  kept.data = null
  mocks.call.mockReset()
  mocks.call.mockResolvedValue({
    chains: CHAINS,
    currency: 'USD',
    summary: { total_ordered_amount: 1500, total_collected_amount: 500 },
  })
})
afterEach(() => page?.end())

describe('Ciclo de venta', () => {
  it('knows what each sale waits for and which document that starts from', () => {
    expect(CHAINS.map(waiting)).toEqual([
      'confirmar',
      'entregar',
      'facturar',
      'cobrar',
      'completas',
    ])
    expect(CHAINS.map((chain) => nextDocument(chain)?.name)).toEqual([
      'cotizacion-1',
      'orden_venta-2',
      'orden_venta-3',
      'factura-4',
      undefined,
    ])
  })

  it('narrows to a queue and to the unfinished ones', async () => {
    page = await mountPage(VentasCiclo, 'VentasCiclo', '/ventas/ciclo')
    const shown = () => $$('[data-chain]').map((row) => row.dataset.chain)
    expect(shown()).toHaveLength(5)
    await chip('To invoice')
    expect(shown()).toEqual(['SO-3'])
    await tap('[data-cifra="pendientes"]')
    expect(shown()).toEqual(['SO-1', 'SO-2', 'SO-3', 'SO-4'])
  })

  it('gives every document of a step its own way in', async () => {
    const two = sale(6, [C, C, 'parcial', P, P])
    two.stages[2].references = ['DN-1', 'DN-2']
    mocks.call.mockResolvedValue({
      chains: [two],
      currency: 'USD',
      summary: {},
    })
    page = await mountPage(VentasCiclo, 'VentasCiclo', '/ventas/ciclo')
    await tap('[data-chain="SO-6"]')
    expect(
      $$('[data-stage="entrega"]').map((row) =>
        row.getAttribute('href')?.split('/').pop(),
      ),
    ).toEqual(['DN-1', 'DN-2'])
    await tap('[data-siguiente]')
    expect(page.router.currentRoute.value.path).toContain('orden_venta-6')
  })

  it('never shows a stored key as the customer', async () => {
    mocks.call.mockResolvedValue({
      chains: [
        sale(7, ['parcial', P, P, P, P], {
          customer_name: 'CRM-DEAL-2026-03213',
        }),
      ],
      currency: 'USD',
      summary: {},
    })
    page = await mountPage(VentasCiclo, 'VentasCiclo', '/ventas/ciclo')
    expect(text('[data-chain]')).toContain('Customer without a name')
    expect($('[data-mas]')).toBeNull()
  })
})
