import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import ActivosMonedas from '@/pages/ActivosMonedas.vue'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  push: vi.fn(),
  route: null,
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => state.call(...args),
}))

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    AppBar: {
      props: ['title', 'context', 'loading'],
      setup: (props) => () =>
        h('header', { 'data-loading': props.loading || undefined }, [
          h('h1', props.title),
        ]),
    },
    BottomSheet: {
      props: ['open', 'title', 'subtitle'],
      emits: ['update:open'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('div', { role: 'dialog', 'data-sheet': props.title }, [
                h('h2', props.title),
                slots.default?.(),
                h('footer', { 'data-sheet-actions': '' }, slots.actions?.()),
              ])
            : null,
    },
    Button: {
      props: ['label', 'variant', 'loading', 'disabled'],
      emits: ['click'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h(
            'button',
            {
              ...attrs,
              type: 'button',
              disabled: Boolean(props.disabled || props.loading),
              onClick: () => emit('click'),
            },
            props.label,
          ),
    },
    EmptyState: {
      props: ['state', 'title', 'message', 'action'],
      emits: ['action'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h('div', { ...attrs, 'data-empty-state': props.state }, [
            h('p', props.title),
            props.message ? h('p', props.message) : null,
            props.action
              ? h(
                  'button',
                  {
                    type: 'button',
                    'data-empty-action': '',
                    onClick: () => emit('action'),
                  },
                  props.action,
                )
              : null,
          ]),
    },
    KpiGrid: {
      setup:
        (_props, { slots, attrs }) =>
        () =>
          h('div', attrs, slots.default?.()),
    },
    KpiTile: {
      props: ['label', 'value', 'hint', 'tone'],
      setup:
        (props, { attrs }) =>
        () =>
          h('div', { ...attrs, 'data-tone': props.tone || 'neutral' }, [
            h('span', props.label),
            h('strong', props.value),
            props.hint ? h('small', props.hint) : null,
          ]),
    },
    Segmented: {
      props: ['modelValue', 'options', 'label'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h(
            'div',
            { ...attrs, role: 'radiogroup', 'aria-label': props.label },
            props.options.map((opt) =>
              h(
                'button',
                {
                  type: 'button',
                  role: 'radio',
                  'aria-checked': String(opt.value === props.modelValue),
                  'data-segment': opt.value,
                  onClick: () => emit('update:modelValue', opt.value),
                },
                opt.label,
              ),
            ),
          ),
    },
    StatusChip: {
      props: ['label', 'tone'],
      setup: (props) => () =>
        h('span', { 'data-status-tone': props.tone }, props.label),
    },
  }
})

vi.mock('vue-router', () => ({
  useRoute: () => state.route,
  useRouter: () => ({
    push: (target) => {
      state.push(target)
      if (target?.name) state.route.name = target.name
    },
  }),
}))

const API = 'doco.workspaces.activos_monedas'

function activosPayload(extra = {}) {
  return {
    company: 'Muelle SA',
    currency: 'MXN',
    companies: ['Muelle SA'],
    as_of_date: '2026-06-15',
    kpis: {
      gross_value: 62000,
      accumulated_depreciation: 15000,
      net_book_value: 47000,
      monthly_depreciation_due: 1500,
      active_count: 2,
      total_count: 2,
    },
    assets: [
      {
        name: 'ACC-ASS-1',
        asset_name: 'Laptop mostrador',
        asset_category: 'Cómputo',
        item_code: 'ITEM-LAPTOP',
        location: 'Matriz',
        status: 'Partially Depreciated',
        purchase_date: '2025-06-01',
        available_for_use_date: '2025-06-01',
        gross_purchase_amount: 50000,
        accumulated_depreciation: 15000,
        value_after_depreciation: 35000,
        depreciation_due: 1500,
      },
      {
        name: 'ACC-ASS-2',
        asset_name: 'Impresora térmica',
        asset_category: 'Cómputo',
        item_code: 'ITEM-PRINTER',
        location: 'Matriz',
        status: 'Submitted',
        purchase_date: '2026-06-01',
        available_for_use_date: '2026-06-01',
        gross_purchase_amount: 12000,
        accumulated_depreciation: 0,
        value_after_depreciation: 12000,
        depreciation_due: 0,
      },
    ],
    categories: ['Cómputo', 'Vehículos'],
    items: [
      {
        item_code: 'ITEM-LAPTOP',
        item_name: 'Laptop',
        asset_category: 'Cómputo',
      },
    ],
    locations: ['Matriz'],
    capabilities: { create: true, depreciate: true },
    ...extra,
  }
}

function monedasPayload(extra = {}) {
  return {
    company: 'Muelle SA',
    company_currency: 'MXN',
    companies: ['Muelle SA'],
    as_of_date: '2026-06-15',
    currencies: [
      { code: 'USD', name: 'US Dollar', symbol: '$' },
      { code: 'EUR', name: 'Euro', symbol: '€' },
    ],
    rates: [
      {
        name: 'CE-001',
        date: '2026-06-15',
        from_currency: 'USD',
        to_currency: 'MXN',
        exchange_rate: 19.5,
      },
    ],
    exposures: [
      {
        account: 'Banco USD - M',
        account_name: 'Banco USD',
        account_type: 'Bank',
        party_type: null,
        party: null,
        currency: 'USD',
        foreign_balance: 1000,
        booked_rate: 18,
        booked_base_balance: 18000,
        current_rate: 19.5,
        revalued_base_balance: 19500,
        unrealized_gain_loss: 1500,
        has_rate: true,
      },
    ],
    kpis: {
      active_currencies: 1,
      exposure_count: 1,
      total_unrealized_gain: 1500,
      total_unrealized_loss: 0,
      net_unrealized_fx: 1500,
    },
    capabilities: { edit_rate: true, revalue: true },
    ...extra,
  }
}

async function flush() {
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

let mountEl = null
let app = null

function mountPage(routeName = 'BancosActivos') {
  state.route = reactive({ name: routeName, params: {}, query: {} })
  mountEl = document.createElement('div')
  document.body.appendChild(mountEl)
  app = createApp({ render: () => h(ActivosMonedas) })
  app.mount(mountEl)
  return mountEl
}

beforeEach(() => {
  state.call.mockReset()
  state.push.mockReset()
  window.sysdefaults = { currency: 'MXN' }
  window.country_code = 'MX'
})

afterEach(() => {
  app?.unmount()
  app = null
  mountEl?.remove()
  mountEl = null
})

describe('ActivosMonedas', () => {
  it('shows loading state then renders fixed assets KPIs, rows, and category filter', async () => {
    let resolveFirst
    state.call.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve
        }),
    )
    const root = mountPage('BancosActivos')
    await nextTick()
    expect(
      root.querySelector('[data-testid="activos-monedas-loading"]'),
    ).not.toBeNull()

    resolveFirst(activosPayload())
    await flush()

    expect(root.querySelector('h1').textContent).toBe('Activos fijos')
    expect(root.querySelector('[data-kpi="gross"]').textContent).toContain(
      'Valor bruto',
    )
    expect(
      root.querySelector('[data-kpi="accumulated"]').textContent,
    ).toContain('Depreciación acumulada')
    expect(root.querySelector('[data-kpi="net"]').textContent).toContain(
      'Valor en libros',
    )
    expect(root.querySelector('[data-kpi="due"]').textContent).toContain(
      'Pendiente este mes',
    )
    expect(
      root.querySelectorAll('[data-testid="activos-lista"] li').length,
    ).toBe(2)

    state.call.mockResolvedValueOnce(
      activosPayload({ assets: [activosPayload().assets[0]] }),
    )
    const catBtn = [
      ...root.querySelectorAll('[data-testid="activos-categorias"] button'),
    ].find((b) => b.textContent.trim() === 'Vehículos')
    catBtn.click()
    await flush()
    expect(state.call).toHaveBeenLastCalledWith(`${API}.listar_activos`, {
      company: 'Muelle SA',
      category: 'Vehículos',
    })
  })

  it('shows error state with retry and empty state when no assets exist', async () => {
    state.call.mockRejectedValueOnce(new Error('Sin permiso para ver activos'))
    const root = mountPage('BancosActivos')
    await flush()

    expect(
      root.querySelector('[data-testid="activos-monedas-error"]').textContent,
    ).toContain('Sin permiso para ver activos')

    state.call.mockResolvedValueOnce(
      activosPayload({
        assets: [],
        kpis: {
          gross_value: 0,
          accumulated_depreciation: 0,
          net_book_value: 0,
          monthly_depreciation_due: 0,
          active_count: 0,
          total_count: 0,
        },
      }),
    )
    root
      .querySelector(
        '[data-testid="activos-monedas-error"] [data-empty-action]',
      )
      .click()
    await flush()

    expect(root.querySelector('[data-testid="activos-empty"]')).not.toBeNull()
    expect(
      root.querySelector('[data-testid="activos-empty"]').textContent,
    ).toContain('Sin activos fijos registrados')
  })

  it('validates and creates a new fixed asset from the sheet', async () => {
    state.call.mockResolvedValueOnce(activosPayload())
    const root = mountPage('BancosActivos')
    await flush()

    root.querySelector('[data-testid="btn-nuevo-activo"]').click()
    await nextTick()
    expect(root.querySelector('[data-sheet="Nuevo activo"]')).not.toBeNull()

    root.querySelector('[data-testid="btn-confirm-asset"]').click()
    await nextTick()
    expect(
      root.querySelector('[data-testid="asset-form-error"]').textContent,
    ).toContain('Escribe el nombre del activo')

    const setInput = (selector, value) => {
      const el = root.querySelector(selector)
      el.value = value
      el.dispatchEvent(new Event('input'))
      el.dispatchEvent(new Event('change'))
    }
    setInput('[data-testid="input-asset-name"]', 'Camioneta reparto')
    setInput('[data-testid="input-asset-amount"]', '250000')
    await nextTick()

    state.call
      .mockResolvedValueOnce({
        name: 'ACC-ASS-3',
        asset_name: 'Camioneta reparto',
      })
      .mockResolvedValueOnce(activosPayload())

    root.querySelector('[data-testid="btn-confirm-asset"]').click()
    await flush()

    const createCall = state.call.mock.calls.find(
      ([method]) => method === `${API}.crear_activo`,
    )
    expect(createCall).toBeTruthy()
    expect(createCall[1]).toMatchObject({
      company: 'Muelle SA',
      asset_name: 'Camioneta reparto',
      asset_category: 'Cómputo',
      item_code: 'ITEM-LAPTOP',
      gross_purchase_amount: 250000,
    })
    expect(createCall[1].request_id).toBeTruthy()
    expect(
      root.querySelector('[data-testid="activos-monedas-notice"]').textContent,
    ).toContain('Camioneta reparto')
  })

  it('previews pending depreciation and posts it on confirm', async () => {
    state.call
      .mockResolvedValueOnce(activosPayload())
      .mockResolvedValueOnce({
        company: 'Muelle SA',
        currency: 'MXN',
        as_of_date: '2026-06-15',
        count: 1,
        total_amount: 1500,
        rows: [
          {
            asset: 'ACC-ASS-1',
            asset_name: 'Laptop mostrador',
            schedule_row: 'DS-1',
            schedule_date: '2026-06-15',
            depreciation_amount: 1500,
          },
        ],
      })
      .mockResolvedValueOnce({
        posted_count: 1,
        total_amount: 1500,
        currency: 'MXN',
      })
      .mockResolvedValueOnce(activosPayload())

    const root = mountPage('BancosActivos')
    await flush()

    root.querySelector('[data-testid="btn-correr-depreciacion"]').click()
    await flush()

    expect(
      root.querySelector('[data-testid="dep-preview"]').textContent,
    ).toContain('Laptop mostrador')

    root.querySelector('[data-testid="btn-confirm-dep"]').click()
    await flush()

    const runCall = state.call.mock.calls.find(
      ([method]) => method === `${API}.ejecutar_depreciacion`,
    )
    expect(runCall).toBeTruthy()
    expect(runCall[1]).toMatchObject({
      company: 'Muelle SA',
      as_of_date: '2026-06-15',
    })
    expect(runCall[1].request_id).toBeTruthy()
    expect(
      root.querySelector('[data-testid="activos-monedas-notice"]').textContent,
    ).toContain('Se registraron 1 depreciaciones')
  })

  it('switches to monedas tab, updates an FX rate, and runs FX revaluation', async () => {
    state.call
      .mockResolvedValueOnce(activosPayload())
      .mockResolvedValueOnce(monedasPayload())

    const root = mountPage('BancosActivos')
    await flush()

    root.querySelector('[data-segment="monedas"]').click()
    await flush()

    expect(state.push).toHaveBeenCalledWith({ name: 'BancosMonedas' })
    expect(root.querySelector('h1').textContent).toBe(
      'Monedas y tipo de cambio',
    )
    expect(root.querySelector('[data-rate="USD"]').textContent).toContain(
      '1 USD',
    )
    expect(
      root.querySelector('[data-exposure="Banco USD - M"]').textContent,
    ).toContain('Banco USD')

    root.querySelector('[data-edit-rate="USD"]').click()
    await nextTick()
    expect(
      root.querySelector('[data-sheet="Actualizar tipo de cambio"]'),
    ).not.toBeNull()

    const rateInput = root.querySelector('[data-testid="input-rate-value"]')
    rateInput.value = '20.25'
    rateInput.dispatchEvent(new Event('input'))
    await nextTick()

    state.call
      .mockResolvedValueOnce({
        from_currency: 'USD',
        to_currency: 'MXN',
        exchange_rate: 20.25,
      })
      .mockResolvedValueOnce(monedasPayload())

    root.querySelector('[data-testid="btn-confirm-rate"]').click()
    await flush()

    const rateCall = state.call.mock.calls.find(
      ([method]) => method === `${API}.guardar_tipo_cambio`,
    )
    expect(rateCall).toBeTruthy()
    expect(rateCall[1]).toMatchObject({
      from_currency: 'USD',
      to_currency: 'MXN',
      exchange_rate: 20.25,
    })

    root.querySelector('[data-testid="btn-revaluar-saldos"]').click()
    await nextTick()
    expect(
      root.querySelector('[data-testid="reval-preview"]').textContent,
    ).toContain('Banco USD')

    state.call
      .mockResolvedValueOnce({
        voucher_name: 'ERR-2026-0001',
        net_fx_impact: 1500,
        currency: 'MXN',
      })
      .mockResolvedValueOnce(monedasPayload({ exposures: [] }))

    root.querySelector('[data-testid="btn-confirm-reval"]').click()
    await flush()

    const revalCall = state.call.mock.calls.find(
      ([method]) => method === `${API}.revaluar_monedas`,
    )
    expect(revalCall).toBeTruthy()
    expect(revalCall[1]).toMatchObject({
      company: 'Muelle SA',
      posting_date: '2026-06-15',
    })
    expect(revalCall[1].request_id).toBeTruthy()
    expect(
      root.querySelector('[data-testid="activos-monedas-notice"]').textContent,
    ).toContain('ERR-2026-0001')
    expect(
      root.querySelector('[data-testid="monedas-exposures-empty"]'),
    ).not.toBeNull()
  })

  it('disables revaluation confirm when no exposures have FX differences', async () => {
    state.call.mockResolvedValueOnce(
      monedasPayload({
        rates: [],
        exposures: [],
        kpis: {
          active_currencies: 0,
          exposure_count: 0,
          total_unrealized_gain: 0,
          total_unrealized_loss: 0,
          net_unrealized_fx: 0,
        },
      }),
    )
    const root = mountPage('BancosMonedas')
    await flush()

    expect(
      root.querySelector('[data-testid="monedas-rates-empty"]'),
    ).not.toBeNull()
    expect(
      root.querySelector('[data-testid="monedas-exposures-empty"]'),
    ).not.toBeNull()

    root.querySelector('[data-testid="btn-revaluar-saldos"]').click()
    await nextTick()

    expect(root.querySelector('[data-testid="reval-empty"]')).not.toBeNull()
    expect(
      root.querySelector('[data-testid="btn-confirm-reval"]').disabled,
    ).toBe(true)
  })

  it('disables depreciation confirm when nothing is due and validates FX rate input', async () => {
    state.call
      .mockResolvedValueOnce(activosPayload())
      .mockResolvedValueOnce({
        company: 'Muelle SA',
        currency: 'MXN',
        as_of_date: '2026-06-15',
        count: 0,
        total_amount: 0,
        rows: [],
      })
      .mockResolvedValueOnce(monedasPayload())

    const root = mountPage('BancosActivos')
    await flush()

    root.querySelector('[data-testid="btn-correr-depreciacion"]').click()
    await flush()

    expect(root.querySelector('[data-testid="dep-empty"]')).not.toBeNull()
    expect(root.querySelector('[data-testid="btn-confirm-dep"]').disabled).toBe(
      true,
    )

    root.querySelector('[data-segment="monedas"]').click()
    await flush()

    root.querySelector('[data-testid="btn-actualizar-tc"]').click()
    await nextTick()

    const rateInput = root.querySelector('[data-testid="input-rate-value"]')
    rateInput.value = '0'
    rateInput.dispatchEvent(new Event('input'))
    await nextTick()

    root.querySelector('[data-testid="btn-confirm-rate"]').click()
    await nextTick()

    expect(
      root.querySelector('[data-testid="rate-error"]').textContent,
    ).toContain('mayor a cero')
  })

  it('switches company when multiple companies exist', async () => {
    state.call
      .mockResolvedValueOnce(
        activosPayload({ companies: ['Muelle SA', 'Muelle Norte'] }),
      )
      .mockResolvedValueOnce(
        activosPayload({
          company: 'Muelle Norte',
          companies: ['Muelle SA', 'Muelle Norte'],
        }),
      )

    const root = mountPage('BancosActivos')
    await flush()

    root
      .querySelector(
        '[data-testid="activos-monedas-company"] [data-segment="Muelle Norte"]',
      )
      .click()
    await flush()

    expect(state.call).toHaveBeenLastCalledWith(`${API}.listar_activos`, {
      company: 'Muelle Norte',
    })
  })
})
