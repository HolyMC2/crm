// Precios › Descuentos and «¿A cuánto lo dejo?»: what Ventas › Precios did,
// inside the one page that handles prices.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ReglasPrecio from '@/components/precios/ReglasPrecio.vue'
import SimuladorSheet from '@/components/precios/SimuladorSheet.vue'
import { target, terms, worth } from '@/components/precios/reglas'
import router from '@/router'
import { h } from 'vue'
import {
  $,
  $$,
  chip,
  flush,
  mountPage,
  tap,
  text,
  type,
  until,
} from './recurrentes'

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  toast: { success: vi.fn(() => 't1'), error: vi.fn(), dismiss: vi.fn() },
}))
vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['call', 'createResource', 'getConfig', 'setConfig', 'toast'])),
  call: (...args) => mocks.call(...args),
  toast: mocks.toast,
}))

const RULES = [
  {
    name: 'R-1',
    title: 'Mayoreo',
    apply_on: 'Item Code',
    targets: ['A', 'B', 'C'],
    target_names: ['Funda', 'Mica', 'Cable'],
    rate_or_discount: 'Discount Percentage',
    discount_percentage: 12.5,
    min_qty: 10,
    status_key: 'active',
  },
  {
    name: 'R-2',
    title: 'Remate',
    apply_on: 'Item Group',
    item_or_group: 'Fundas',
    targets: ['Fundas'],
    rate_or_discount: 'Rate',
    rate: 50,
    status_key: 'draft',
  },
]
let page
let answers
const calls = (method) =>
  mocks.call.mock.calls
    .filter(([name]) => name.endsWith(method))
    .map(([, args]) => args)

beforeEach(() => {
  vi.clearAllMocks()
  answers = {
    listar_listas_y_reglas_precio: () => ({
      company: 'Taller Norte',
      companies: [],
      currency: 'USD',
      pricing_rules: RULES,
      permissions: { can_create_rule: true },
    }),
    guardar_regla_precio_borrador: () => ({ name: 'R-3' }),
    simular_precio_cliente: ({ qty }) => ({
      item_code: 'A',
      price_list: 'Menudeo',
      currency: 'USD',
      base_unit_price: 100,
      final_unit_price: 80,
      total: 80 * qty,
      discount_pct: 20,
      valuation_rate: 0,
      applied_rule: { title: 'Mayoreo' },
    }),
    search_link: () => [{ value: 'Fundas', label: 'Fundas', description: '' }],
  }
  mocks.call.mockImplementation(async (method, args) =>
    answers[method.split('.').pop()]?.(args),
  )
})
afterEach(() => page?.end())

describe('one home for prices', () => {
  it('takes the old address to the discounts, with what it carried', () => {
    const to = router.resolve('/ventas/precios?lista=Mayoreo')
    const record = to.matched.at(-1)
    expect(record.redirect(to)).toEqual({
      name: 'PreciosTabla',
      query: { vista: 'reglas', lista: 'Mayoreo' },
    })
    expect(router.resolve({ name: 'Precios' }).path).toBe('/productos/precios')
  })
})

describe('Descuentos', () => {
  it('says what each rule changes: a percent, a fixed price or a free product', () => {
    expect(RULES.map((rule) => worth(rule, 'USD'))).toEqual([
      '−12.5 %',
      'USD 50.00',
    ])
    expect(worth({ gives_product: true, discount_percentage: 0 }, 'USD')).toBe(
      'Free product',
    )
    expect(target(RULES[0])).toBe('Funda and 2 more')
    expect(terms(RULES[0])).toBe('from 10 pieces')
  })

  it('opens a rule in its record and narrows by state', async () => {
    page = await mountPage(ReglasPrecio, 'Precios', '/productos/precios')
    expect($('[data-rule="R-1"]').getAttribute('href')).toContain('R-1')
    await chip('Off')
    expect($$('[data-rule]').map((row) => row.dataset.rule)).toEqual(['R-2'])
  })

  it('names a new discount by itself and saves it off; a refusal opens it again', async () => {
    answers.guardar_regla_precio_borrador = () =>
      Promise.reject({ messages: ['Ya existe una regla igual.'] })
    page = await mountPage(ReglasPrecio, 'Precios', '/productos/precios')
    await tap('[data-regla-nueva]')
    await until(() => $('[data-regla-descuento]'))
    expect($('[data-regla-guardar]').disabled).toBe(true)
    await type('[data-regla-descuento]', '15')
    await chip('Group')
    await type('[data-regla] input[type="search"]', 'Fun')
    await until(() => $$('[data-regla] [data-ui-list-row]').length)
    $('[data-regla] [data-ui-list-row]').click()
    await flush()
    await type('[data-regla-desde]', '5')
    await tap('[data-regla-guardar]')
    await flush()
    expect(calls('guardar_regla_precio_borrador')[0]).toMatchObject({
      titulo: '15 % off Fundas, from 5 pieces',
      apply_on: 'Item Group',
      item_or_group: 'Fundas',
      discount_pct: 15,
      min_qty: 5,
      max_qty: 0,
      company: 'Taller Norte',
    })
    expect(text('[role="dialog"]')).toContain('Ya existe una regla igual.')
  })
})

describe('«¿A cuánto lo dejo?»', () => {
  const row = {
    item_code: 'A',
    item_name: 'Funda',
    stock_uom: 'Pieza',
    uoms: { Pieza: 1 },
    prices: { Menudeo: { price_list: 'Menudeo', uom: 'Pieza' } },
    cost: { new: 90 },
  }
  const sheet = (props) => ({
    render: () =>
      h(SimuladorSheet, {
        open: true,
        lists: ['Menudeo', 'Mayoreo'],
        ...props,
      }),
  })

  it('answers as you type, and warns against what the last purchase cost', async () => {
    page = await mountPage(sheet({ row }), 'Precios', '/productos/precios')
    await until(() => text('[data-simulador-precio]') === 'USD 80.00')
    expect(text('[data-simulador-margen]')).toBe('Below cost, you lose 12.5 %')
    await type('[data-simulador-cantidad]', '10')
    await until(() => text('[data-simulador-respuesta]').includes('USD 800.00'))
    expect(calls('simular_precio_cliente').at(-1)).toMatchObject({
      item_code: 'A',
      qty: 10,
    })
  })

  it('tells no margin when no cost is known', async () => {
    page = await mountPage(
      sheet({ row: { ...row, cost: null } }),
      'Precios',
      '/productos/precios',
    )
    await until(() => $('[data-simulador-precio]'))
    expect($('[data-simulador-margen]')).toBeNull()
  })
})
