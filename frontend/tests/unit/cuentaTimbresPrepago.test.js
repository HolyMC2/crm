import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({
  read: vi.fn(),
  mutate: vi.fn(),
  seam: vi.fn(),
  toast: vi.fn(),
  navigate: vi.fn(),
}))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: vi.fn(async () => ({})),
    toast: { success: (...args) => state.toast(...args), error: vi.fn() },
    Button: {
      props: ['label', 'variant', 'loading', 'disabled', 'theme'],
      emits: ['click'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h(
            'button',
            {
              ...attrs,
              type: 'button',
              disabled: props.disabled || props.loading,
              'data-variant': props.variant || 'subtle',
              onClick: () => emit('click'),
            },
            props.label,
          ),
    },
  }
})

vi.mock('@/components/ui', async (importOriginal) => {
  const { h } = await import('vue')
  return {
    ...(await importOriginal()),
    BottomSheet: {
      props: ['open', 'title'],
      emits: ['update:open'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('section', { role: 'dialog', 'aria-label': props.title }, [
                h('h2', props.title),
                slots.header?.(),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
  }
})

vi.mock('@/components/cuenta/api', () => ({
  read: (...args) => state.read(...args),
  mutate: (...args) => state.mutate(...args),
  seam: (...args) => state.seam(...args),
}))

vi.mock('@/composables/leavePage', () => ({
  leaveTo: (...args) => state.navigate(...args),
}))

import {
  hasStampPacks,
  packCatalog,
  packQuoteFor,
  stampPackLots,
  stampPackQuoteView,
  stampPacksRow,
  validatePackQty,
} from '@/components/cuenta/timbres'
import { createPagos } from '@/components/cuenta/pagos'
import CuentaTienda from '@/components/cuenta/CuentaTienda.vue'
import TimbresSheet from '@/components/cuenta/TimbresSheet.vue'

const NOW = new Date('2026-11-16T12:00:00Z')

const CATALOG = {
  min_qty: 10,
  max_qty: 50000,
  validity_days: 365,
  presets: [50, 150, 400, 1000, 2500],
  tiers: [
    { min_qty: 10, unit_price_mxn: 3.0 },
    { min_qty: 150, unit_price_mxn: 2.5 },
    { min_qty: 400, unit_price_mxn: 2.0 },
  ],
}

const PACKS_LIST = [
  {
    name: 'SP-001',
    stamps_purchased: 150,
    stamps_remaining: 112,
    purchased_at: '2026-08-01',
    expires_at: '2027-08-01',
  },
  {
    name: 'SP-002',
    stamps_purchased: 50,
    stamps_remaining: 50,
    purchased_at: '2026-10-15',
    expires_at: '2027-10-15',
  },
]

function packQuote(qty = 150, overrides = {}) {
  const unit = qty >= 400 ? 2.0 : qty >= 150 ? 2.5 : 3.0
  const total = qty * unit
  const savings = qty >= 150 ? qty * (3.0 - unit) : 0
  return {
    ok: true,
    available_stamps: 162,
    packs: PACKS_LIST,
    saldo_mxn: 500,
    validity_days: 365,
    catalog: CATALOG,
    qty,
    unit_price_mxn: unit,
    total_mxn: total,
    savings_mxn: savings,
    expires_at: '2027-11-16',
    can_pay_with_wallet: total <= 500,
    message: '',
    ...overrides,
  }
}

const MONTHLY_HELD = {
  ok: true,
  state: 'active',
  package_qty: 150,
  monthly_mxn: 375,
  included: 150,
  used: 42,
  changed: false,
  ladder: [
    { qty: 50, monthly_mxn: 150, per_stamp_mxn: 3.0, available: true },
    { qty: 150, monthly_mxn: 375, per_stamp_mxn: 2.5, available: true },
    { qty: 400, monthly_mxn: 800, per_stamp_mxn: 2.0, available: true },
  ],
  extra_stamp: { message: '' },
  rules: [],
}

describe('prepaid stamp packs helpers (timbres.js)', () => {
  beforeEach(() => {
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  it('normalizes catalog, active lots and row summary', () => {
    const q = packQuote(150)
    expect(hasStampPacks(q)).toBe(true)
    expect(hasStampPacks({ ok: false })).toBe(false)
    const cat = packCatalog(q)
    expect(cat.minQty).toBe(10)
    expect(cat.maxQty).toBe(50000)
    expect(cat.presets).toEqual([50, 150, 400, 1000, 2500])

    const lots = stampPackLots(PACKS_LIST, NOW)
    expect(lots).toHaveLength(2)
    expect(lots[0].remainingLabel).toBe('112 of 150 stamps left')
    expect(lots[0].expiresLabel).toContain('Expires on')
    expect(lots[0].expiresLabel).toContain('2027')

    const row = stampPacksRow({ available_stamps: 162, packs: PACKS_LIST }, NOW)
    expect(row.available).toBe(162)
    expect(row.balance).toBe('162 stamps available')
    expect(stampPacksRow({ available_stamps: 0, packs: [] }, NOW).balance).toBe(
      '',
    )
  })

  it('validates custom quantities strictly against min_qty..max_qty', () => {
    const cat = packCatalog(packQuote())
    expect(validatePackQty('320', cat)).toEqual({ ok: true, qty: 320 })
    expect(validatePackQty(10, cat)).toEqual({ ok: true, qty: 10 })
    expect(validatePackQty(50000, cat)).toEqual({ ok: true, qty: 50000 })
    expect(validatePackQty('9', cat).ok).toBe(false)
    expect(validatePackQty('50001', cat).ok).toBe(false)
    expect(validatePackQty('12.5', cat).ok).toBe(false)
    expect(validatePackQty('', cat).ok).toBe(false)
    expect(validatePackQty('-50', cat).ok).toBe(false)
  })

  it('formats prepaid pack quote with unit price, IVA included, savings and 1-year validity', () => {
    const q = packQuote(400)
    expect(packQuoteFor(q, 400)).toBe(true)
    expect(packQuoteFor(q, 150)).toBe(false)
    const view = stampPackQuoteView(q, NOW)
    expect(view.total).toBe('$800.00')
    expect(view.totalNote).toBe('IVA included')
    expect(view.unitPrice).toBe('$2.00 per stamp')
    expect(view.savings).toBe('You save $400.00')
    expect(view.validity).toContain('Valid for 1 year (until')
    expect(view.canPayWithWallet).toBe(false)
    expect(view.saldo).toBe('$500.00')
  })
})

describe('TimbresSheet & CuentaTienda prepaid 1-year CFDI stamps UI', () => {
  let app, root

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function find(selector) {
    for (let i = 0; i < 200; i++) {
      const found = document.querySelector(selector)
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    return null
  }

  function makeBoot(capabilities, overrides = {}) {
    return {
      site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
      meters: { billing: { is_trial: false, monthly_price_mxn: 499 } },
      invoices: [],
      store: {
        current_plan: 'pro',
        requested_plan: null,
        plans: [{ name: 'pro', plan_name: 'Pro', monthly_price_mxn: 499 }],
        addons: [
          {
            service_key: 'cfdi_timbres',
            service_name: 'CFDI',
            unit_price_mxn: 150,
            pricing_mode: 'flat',
            meter_unit: 'stamp',
            active: true,
            status: 'disponible',
            packages: [{ qty: 50, price: 150 }],
          },
        ],
      },
      payment_state: { status: 'ready', authoritative: true, invoices: {} },
      capabilities,
      ...overrides,
    }
  }

  function readyDoor(data) {
    const pagos = createPagos({
      read: (...args) => state.read(...args),
      mutate: (...args) => state.mutate(...args),
      navigate: (...args) => state.navigate(...args),
      openSupport: () => true,
      timers: { set: () => 0, clear: () => {} },
    })
    pagos.boot.value = data
    pagos.loading.value = false
    pagos.resolvePaymentState(data.payment_state)
    return pagos
  }

  function mountComponent(component, props) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
  }

  beforeEach(() => {
    state.read.mockReset()
    state.mutate.mockReset()
    state.seam.mockReset()
    state.toast.mockReset()
    state.navigate.mockReset()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
  })

  it('shows prepaid stamp balance on the CFDI row in CuentaTienda and opens prepaid mode', async () => {
    state.seam.mockImplementation(async (method, payload) => {
      if (method === 'stamp_pack_quote') return packQuote(payload?.qty || 150)
      return null
    })
    const boot = makeBoot(['stamp_packs'], {
      stamp_packs: { available_stamps: 162, packs: PACKS_LIST },
    })
    mountComponent(CuentaTienda, { door: readyDoor(boot), debounceMs: 0 })
    const balance = await find('[data-testid="timbres-prepago-saldo"]')
    expect(balance.textContent).toContain('162 stamps available')

    root.querySelector('[data-testid="timbres-comprar"]').click()
    await find('[data-testid="timbres-saldo-disponible"]')
    await flush()
    expect(
      document.querySelector('[data-testid="timbres-saldo-disponible"]')
        .textContent,
    ).toContain('162 stamps available')
    expect(
      document.querySelectorAll('[data-testid="timbres-lotes"] li'),
    ).toHaveLength(2)
    expect(
      document.querySelector('[data-testid="timbres-lotes"]').textContent,
    ).toContain('Expires on')
    expect(document.querySelector('[data-testid="timbres-modo"]')).toBeNull()
  })

  it('offers no prepaid packs while CFDI is being turned on, only the monthly packages', async () => {
    state.seam.mockImplementation(async (method) =>
      method === 'stamp_package_quote' ? MONTHLY_HELD : packQuote(),
    )
    for (const turningOn of [false, true]) {
      const boot = makeBoot(['stamp_packs', 'stamp_packages'])
      mountComponent(TimbresSheet, {
        door: readyDoor(boot),
        open: true,
        debounceMs: 0,
        turningOn,
        initialMode: 'packs',
      })
      await flush()
      expect(
        Boolean(document.querySelector('[data-testid="timbres-modo"]')),
      ).toBe(!turningOn)
      const asked = state.seam.mock.calls.map(([method]) => method)
      expect(asked).toContain(
        turningOn ? 'stamp_package_quote' : 'stamp_pack_quote',
      )
      if (turningOn) expect(asked).not.toContain('stamp_pack_quote')
      app.unmount()
      root.remove()
      state.seam.mockClear()
    }
  })

  it('supports presets, free custom quantity live quote, wallet purchase and idempotent retry', async () => {
    state.seam.mockImplementation(async (method, payload) => {
      if (method === 'stamp_pack_quote') return packQuote(payload?.qty || 50)
      return null
    })
    state.mutate
      .mockRejectedValueOnce(new Error('network blip'))
      .mockResolvedValueOnce({
        ok: true,
        paid: true,
        available_stamps: 362,
        pack: { name: 'SP-003' },
      })
    const done = vi.fn()
    const door = readyDoor(makeBoot(['stamp_packs']))
    mountComponent(TimbresSheet, {
      door,
      open: true,
      debounceMs: 0,
      onDone: done,
    })
    await find('[data-testid="timbres-cantidad"]')
    await flush()

    // Enter custom quantity 200 (not in presets)
    const input = document.querySelector('[data-testid="timbres-cantidad"]')
    input.value = '200'
    input.dispatchEvent(new Event('input'))
    await flush()
    expect(state.seam).toHaveBeenCalledWith('stamp_pack_quote', { qty: 200 })
    expect(
      document.querySelector('[data-testid="timbres-pack-total"]').textContent,
    ).toBe('$500.00')
    expect(
      document.querySelector('[data-testid="timbres-pack-unitario"]')
        .textContent,
    ).toBe('$2.50 per stamp')
    expect(
      document.querySelector('[data-testid="timbres-pack-ahorro"]').textContent,
    ).toContain('You save $100.00')
    expect(
      document.querySelector('[data-testid="timbres-pack-vigencia"]')
        .textContent,
    ).toContain('Valid for 1 year (until')

    // Invalid quantity blocks confirmation
    input.value = '5'
    input.dispatchEvent(new Event('input'))
    await flush()
    expect(
      document.querySelector('[data-testid="timbres-cantidad-error"]'),
    ).not.toBeNull()
    expect(
      document.querySelector('[data-testid="timbres-confirmar"]').disabled,
    ).toBe(true)

    // Pick preset 150 ($375 <= $500 saldo -> wallet eligible)
    document
      .querySelector('[data-testid="timbres-presets"] [data-preset="150"]')
      .click()
    await flush()
    const confirm = document.querySelector('[data-testid="timbres-confirmar"]')
    expect(confirm.disabled).toBe(false)
    expect(confirm.textContent).toBe('Pay $375.00 with balance')

    // First click fails (network blip), second click retries with same idempotency key
    confirm.click()
    await flush()
    expect(done).not.toHaveBeenCalled()
    confirm.click()
    await flush()
    expect(state.mutate).toHaveBeenCalledTimes(2)
    const [m1, p1] = state.mutate.mock.calls[0]
    const [m2, p2] = state.mutate.mock.calls[1]
    expect(m1).toBe('stamp_pack_buy')
    expect(m2).toBe('stamp_pack_buy')
    expect(p1).toMatchObject({ qty: 150, payment_method: 'wallet' })
    expect(p1.idempotency_key.length).toBeGreaterThan(8)
    expect(p1.idempotency_key).toBe(p2.idempotency_key)
    expect(done).toHaveBeenCalledWith(
      expect.objectContaining({ paid: true }),
      'You bought 150 stamps',
    )
  })

  it('redirects to Stripe checkout when paying with card', async () => {
    state.seam.mockImplementation(async (method, payload) => {
      if (method === 'stamp_pack_quote') return packQuote(payload?.qty || 1000)
      return null
    })
    state.mutate.mockResolvedValue({
      ok: true,
      checkout_url: 'https://checkout.stripe.com/c/pay/cs_test_123',
    })
    const door = readyDoor(makeBoot(['stamp_packs']))
    mountComponent(TimbresSheet, {
      door,
      open: true,
      debounceMs: 0,
      navigate: (...args) => state.navigate(...args),
    })
    await find('[data-testid="timbres-pack-total"]')
    await flush()
    // 1000 * $2 = $2000 > $500 saldo -> card only
    expect(document.querySelector('[data-payment="wallet"]')).toBeNull()
    const confirm = document.querySelector('[data-testid="timbres-confirmar"]')
    expect(confirm.textContent).toBe('Pay $2,000.00 with card')
    confirm.click()
    await flush()
    expect(state.mutate).toHaveBeenCalledWith(
      'stamp_pack_buy',
      expect.objectContaining({ qty: 1000, payment_method: 'stripe' }),
    )
    expect(state.navigate).toHaveBeenCalledWith(
      'https://checkout.stripe.com/c/pay/cs_test_123',
    )
  })

  it('shows segmented toggle when both stamp_packs and stamp_packages are enabled', async () => {
    state.seam.mockImplementation(async (method, payload) => {
      if (method === 'stamp_pack_quote') return packQuote(payload?.qty || 150)
      if (method === 'stamp_package_quote') return MONTHLY_HELD
      return null
    })
    // No monthly package held -> defaults to Prepaid (1 year)
    const noMonthlyDoor = readyDoor(
      makeBoot(['stamp_packs', 'stamp_packages'], {
        stamp_packages: { state: 'off', package_qty: null },
      }),
    )
    mountComponent(TimbresSheet, {
      door: noMonthlyDoor,
      open: true,
      debounceMs: 0,
    })
    await find('[data-testid="timbres-modo"]')
    await flush()
    expect(
      document.querySelector('[data-testid="timbres-cantidad"]'),
    ).not.toBeNull()
    // Switch to Monthly plan
    const buttons = [
      ...document.querySelectorAll(
        '[data-testid="timbres-modo"] [role="radio"]',
      ),
    ]
    expect(buttons.map((b) => b.textContent.trim())).toEqual([
      'Prepaid (1 year)',
      'Monthly plan',
    ])
    buttons[1].click()
    await find('[data-testid="timbres-paquetes"]')
    expect(
      document.querySelector('[data-testid="timbres-paquetes"]'),
    ).not.toBeNull()
  })
})
