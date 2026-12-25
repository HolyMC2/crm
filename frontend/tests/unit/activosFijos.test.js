import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  all,
  appears,
  at,
  button,
  click,
  mountPage,
  refusal,
  sent,
  serve,
  text,
  write,
} from './helpers/planeacion.js'
import ActivosFijos from '@/pages/ActivosFijos.vue'

const { call, toast } = vi.hoisted(() => ({
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('frappe-ui', () => ({ call: (...args) => call(...args), toast }))

const READ = 'listar_activos'

function asset(name, category, cost, worth, over = {}) {
  return {
    name,
    asset_name: name,
    asset_category: category,
    location: 'Centro',
    status: 'Partially Depreciated',
    purchase_date: '2025-10-11',
    gross_purchase_amount: cost,
    accumulated_depreciation: cost - worth,
    value_after_depreciation: worth,
    depreciation_due: 0,
    ...over,
  }
}
function shop(assets, over = {}) {
  return {
    company: 'Grupo Demo',
    currency: 'MXN',
    companies: ['Grupo Demo'],
    as_of_date: '2026-12-22',
    kpis: { monthly_depreciation_due: 0 },
    assets,
    categories: ['Cómputo', 'Vehículos', 'Muebles'],
    items: [
      { item_code: 'I1', item_name: 'Laptop', asset_category: 'Cómputo' },
      { item_code: 'I2', item_name: 'Mesa', asset_category: '' },
    ],
    locations: ['Centro'],
    capabilities: { create: true, depreciate: true },
    ...over,
  }
}
const some = [
  asset('Laptop', 'Cómputo', 1000, 400),
  asset('Camioneta', 'Vehículos', 9000, 6000),
  asset('Silla', 'Muebles', 500, 100, { status: 'Sold' }),
]

describe('Activos fijos', () => {
  let page
  const open = async (answers) => {
    serve(call, answers)
    page = await mountPage(ActivosFijos, {
      name: 'BancosActivos',
      path: '/bancos/activos',
    })
  }
  const rows = () =>
    [...document.querySelectorAll('[data-asset]')].map((r) => r.dataset.asset)
  const openAsset = async (name) => {
    await click(document.querySelector(`[data-asset="${name}"] button`))
    await appears('activo-hoja')
  }
  beforeEach(() => {
    call.mockReset()
    toast.success.mockReset()
  })
  afterEach(() => page?.unmount())

  it('says what the assets are worth, without the ones that left', async () => {
    await open({ [READ]: shop(some) })
    expect(text(at('activos-respuesta'))).toBe('Your 2 assets are worth $6,400')
    expect(text(at('activos-detalle'))).toContain('$10,000')
    expect(rows()).toEqual(['Laptop', 'Camioneta'])
    await click('activos-idos')
    expect(rows()).toContain('Silla')
  })

  it('shows no amount, and never $0, to who does not see costs', async () => {
    const amounts = [
      'gross_purchase_amount',
      'accumulated_depreciation',
      'value_after_depreciation',
      'depreciation_due',
    ]
    const bare = some.map((row) =>
      Object.fromEntries(
        Object.entries(row).filter(([key]) => !amounts.includes(key)),
      ),
    )
    await open({
      [READ]: shop(bare, {
        cost_visible: false,
        kpis: { active_count: 2 },
        capabilities: { create: false, depreciate: false },
      }),
    })
    expect(text(at('activos-respuesta'))).toBe('You have 2 assets')
    expect(text(at('activos-sin-costo'))).toContain('is not shown')
    await click('activos-idos')
    expect(rows()).toEqual(['Laptop', 'Camioneta', 'Silla'])
    await openAsset('Laptop')
    expect(at('activo-vista')).toBeNull()
    expect(document.body.textContent).not.toContain('$')
  })

  it('filters by the categories the shop has, without asking the server', async () => {
    await open({ [READ]: shop(some.slice(0, 2)) })
    expect(
      [...document.querySelectorAll('[data-chip]')].map((c) => c.dataset.chip),
    ).toEqual(['', 'Cómputo', 'Vehículos'])
    await click(document.querySelector('[data-chip="Vehículos"]'))
    expect(rows()).toEqual(['Camioneta'])
    expect(text(at('activos-respuesta'))).toBe('Your asset is worth $6,000')
    expect(sent(call, READ)).toHaveLength(1)
  })

  it('asks for a category when the shop has more than one answer brings', async () => {
    const many = Array.from({ length: 200 }, (_, i) =>
      asset(`A${i}`, i ? 'Cómputo' : 'Vehículos', 10, 5),
    )
    await open({ [READ]: shop(many) })
    await click(document.querySelector('[data-chip="Muebles"]'))
    expect(sent(call, READ).at(-1)).toEqual({ category: 'Muebles' })
    await click(document.querySelector('[data-chip=""]'))
    expect(sent(call, READ).at(-1)).toEqual({})
  })

  it('books what is due, or leaves the month as a draft', async () => {
    const answers = {
      [READ]: shop(some, { kpis: { monthly_depreciation_due: 6720 } }),
      depreciacion_pendiente: {
        currency: 'MXN',
        count: 1,
        total_amount: 6720,
        rows: [
          { asset: 'Laptop', asset_name: 'Laptop', depreciation_amount: 6720 },
        ],
      },
      ejecutar_depreciacion: { posted_count: 1, total_amount: 6720 },
      generar_borrador_depreciacion_mes: {
        journal_entry: 'JE-9',
        total_amount: 6720,
      },
    }
    await open(answers)
    expect(text(at('activos-pendiente'))).toContain('$6,720')
    await click('btn-correr-depreciacion')
    await appears('dep-preview')
    await click('btn-confirm-dep')
    expect(sent(call, 'ejecutar_depreciacion')).toEqual([
      {
        company: 'Grupo Demo',
        as_of_date: '2026-12-22',
        request_id: expect.any(String),
      },
    ])
    expect(toast.success).toHaveBeenLastCalledWith(
      'Booked $6,720.00 of depreciation',
    )
    expect(sent(call, READ)).toHaveLength(2)

    await click('btn-correr-depreciacion')
    await appears('dep-preview')
    await click('btn-batch-dep-draft')
    expect(sent(call, 'generar_borrador_depreciacion_mes')).toEqual([
      { company: 'Grupo Demo', posting_date: '2026-12-22' },
    ])
    expect(toast.success.mock.calls.at(-1)[0]).toContain('JE-9')
  })

  it('says how many drafts it left when several months were unbooked', async () => {
    await open({
      [READ]: shop(some, { kpis: { monthly_depreciation_due: 13440 } }),
      depreciacion_pendiente: {
        count: 2,
        total_amount: 13440,
        rows: [
          { asset: 'Laptop', asset_name: 'Laptop', depreciation_amount: 13440 },
        ],
      },
      generar_borrador_depreciacion_mes: {
        journal_entry: 'JE-9',
        journal_entries: ['JE-9', 'JE-10'],
        total_amount: 13440,
      },
    })
    await click('btn-correr-depreciacion')
    await appears('dep-preview')
    await click('btn-batch-dep-draft')
    expect(toast.success.mock.calls.at(-1)[0]).toContain('2 drafts')
  })

  it('has nothing to book when nothing is due', async () => {
    await open({
      [READ]: shop(some),
      depreciacion_pendiente: { count: 0, as_of_date: '2026-12-22', rows: [] },
    })
    expect(at('activos-pendiente')).toBeNull()
    await click('activos-mas')
    await click('mas-depreciar')
    await appears('dep-empty')
    expect(at('btn-confirm-dep').disabled).toBe(true)
  })

  it('records an asset from its item, its cost and how long it lasts', async () => {
    await open({ [READ]: shop(some), crear_activo: { asset_name: 'Laptop' } })
    await click('btn-nuevo-activo')
    await appears('input-asset-name')
    await click('btn-confirm-asset')
    expect(text(at('asset-form-error'))).toBe('Write what the asset is.')
    expect(at('input-asset-category')).not.toBeNull()
    await write('input-asset-item', 'I1')
    // the item names it and brings its category; one place is not asked
    expect(at('input-asset-name').value).toBe('Laptop')
    expect(at('input-asset-category')).toBeNull()
    expect(at('input-asset-location')).toBeNull()
    await write('input-asset-amount', '18,000')
    await click('asset-life-60')
    expect(text(at('asset-monthly'))).toBe('It will cost $300 a month')
    await click('btn-confirm-asset')
    expect(sent(call, 'crear_activo')).toEqual([
      {
        company: 'Grupo Demo',
        asset_name: 'Laptop',
        asset_category: 'Cómputo',
        item_code: 'I1',
        gross_purchase_amount: 18000,
        purchase_date: '2026-12-22',
        available_for_use_date: '2026-12-22',
        location: 'Centro',
        depreciation_method: 'Straight Line',
        total_number_of_depreciations: 60,
        frequency_of_depreciation: 1,
        request_id: expect.any(String),
      },
    ])
  })

  it('keeps every other depreciation term behind «Other»', async () => {
    await open({ [READ]: shop(some), crear_activo: {} })
    await click('btn-nuevo-activo')
    await appears('input-asset-name')
    expect(at('input-asset-periods')).toBeNull()
    await click('asset-life-0')
    await write('input-asset-item', 'I2')
    await write('input-asset-category', 'Muebles')
    await write('input-asset-amount', '900')
    await write('input-asset-periods', '8')
    await write('input-asset-frequency', '3')
    await click('asset-method-Written Down Value')
    await click('btn-confirm-asset')
    expect(sent(call, 'crear_activo')[0]).toMatchObject({
      asset_category: 'Muebles',
      depreciation_method: 'Written Down Value',
      total_number_of_depreciations: 8,
      frequency_of_depreciation: 3,
    })
  })

  it('shows an asset’s own calendar and its moves', async () => {
    await open({
      [READ]: shop(some),
      historial_traslados_activos: {
        transfers: [
          {
            movement: 'M1',
            asset: 'Laptop',
            asset_name: 'Laptop',
            purpose: 'Transfer',
            purpose_label: 'Traslado',
            source_location: 'Centro',
            target_location: 'Sur',
            transaction_date: '2026-12-02',
          },
        ],
      },
      previsualizar_depreciacion_activo: {
        rows: [
          {
            period: 1,
            schedule_date: '2026-12-31',
            depreciation_amount: 25,
            net_book_value: 375,
          },
        ],
      },
    })
    await openAsset('Laptop')
    await appears('transfers-list')
    expect(sent(call, 'historial_traslados_activos')).toEqual([
      { company: 'Grupo Demo', asset_name: 'Laptop', limit: 50 },
    ])
    expect(text(at('transfers-list'))).toContain('From Centro to Sur')
    await click(button('Calendar'))
    // the empty method is the asset's own, not a straight line by default
    expect(sent(call, 'previsualizar_depreciacion_activo')).toEqual([
      { asset_name: 'Laptop', method: '' },
    ])
    expect(text(at('schedule-table'))).toContain('$375.00')
  })

  it('drafts a sale only with the figures that were worked out', async () => {
    await open({
      [READ]: shop(some),
      historial_traslados_activos: { transfers: [] },
      calcular_baja_activo: ({ create_draft }) => ({
        gain_loss: -100,
        net_book_value: 400,
        lines: [],
        journal_entry: create_draft ? 'JE-3' : null,
      }),
    })
    await openAsset('Laptop')
    await click(button('Sell or write off'))
    expect(at('btn-create-disposal-draft')).toBeNull()
    await write('disposal-sale-amount', '300')
    await click('btn-calc-disposal')
    expect(text(at('disposal-result'))).toContain('You would lose')
    expect(at('btn-create-disposal-draft')).not.toBeNull()
    // another price: worked out again before it can be booked
    await write('disposal-sale-amount', '350')
    expect(at('btn-create-disposal-draft')).toBeNull()
    await click('btn-calc-disposal')
    await click('btn-create-disposal-draft')
    expect(sent(call, 'calcular_baja_activo').at(-1)).toEqual({
      asset_name: 'Laptop',
      sale_amount: 350,
      disposal_date: '2026-12-22',
      create_draft: 1,
    })
    expect(toast.success.mock.calls[0][0]).toContain('JE-3')
  })

  it('works out a depreciation with free figures', async () => {
    await open({
      [READ]: shop(some),
      previsualizar_depreciacion_activo: {
        total_depreciation: 900,
        final_book_value: 100,
        rows: [],
      },
    })
    await click('activos-mas')
    await click('btn-open-schedule')
    await appears('schedule-purchase-amount')
    await write('schedule-purchase-amount', '1000')
    await write('schedule-salvage-value', '100')
    await click('btn-calc-schedule')
    expect(sent(call, 'previsualizar_depreciacion_activo')[0]).toMatchObject({
      purchase_amount: 1000,
      salvage_value: 100,
      total_periods: 36,
      method: 'straight_line',
    })
    expect(text(at('schedule-result'))).toContain('$900.00')
  })

  it('shows a reader the assets and nothing to write', async () => {
    await open({
      [READ]: shop(some, {
        kpis: { monthly_depreciation_due: 10 },
        capabilities: { create: false, depreciate: false },
      }),
    })
    expect(at('btn-nuevo-activo')).toBeNull()
    expect(at('btn-correr-depreciacion')).toBeNull()
    await click('activos-mas')
    expect(at('mas-depreciar')).toBeNull()
    expect(at('btn-open-schedule')).not.toBeNull()
  })

  it('offers the first asset to a shop with none, and whom to ask to a role without access', async () => {
    await open({ [READ]: shop([]) })
    expect(text(at('activos-empty'))).toContain('No assets yet')
    expect(all('btn-nuevo-activo')).toHaveLength(0)
    page.unmount()
    await open({ [READ]: refusal('Pide al encargado permiso.') })
    expect(
      text(document.querySelector('[data-pane-state="denied"]')),
    ).toContain('Pide al encargado permiso.')
  })
})
