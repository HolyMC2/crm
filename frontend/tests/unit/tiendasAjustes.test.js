import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import ShopSettingsSheet from '@/components/tiendas/ShopSettingsSheet.vue'
import ShopPicker from '@/components/tiendas/ShopPicker.vue'
import ResultadosCard from '@/components/resultados/ResultadosCard.vue'
import {
  resetShopContextForTests,
  shopSwitchRevision,
} from '@/composables/useShopContext'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  boot: null,
  loadShell: vi.fn(async () => ({})),
}))

vi.mock('frappe-ui', async () => {
  const { h: render } = await import('vue')
  return {
    call: (...args) => state.call(...args),
    toast: {
      success: (...args) => state.toastSuccess(...args),
      error: (...args) => state.toastError(...args),
    },
    Button: {
      props: ['label', 'variant', 'loading', 'disabled', 'type'],
      emits: ['click'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          render(
            'button',
            {
              ...attrs,
              type: props.type || 'button',
              disabled: props.disabled,
              onClick: () => emit('click'),
            },
            props.label,
          ),
    },
    Dropdown: {
      props: ['options', 'align'],
      setup:
        (props, { slots, attrs }) =>
        () =>
          render('div', { ...attrs, 'data-dropdown': '' }, [
            slots.default?.({ open: false }),
            render(
              'ul',
              { 'data-dropdown-menu': '' },
              (props.options || []).map((opt) =>
                render(
                  'li',
                  null,
                  render(
                    'button',
                    {
                      type: 'button',
                      'data-dropdown-option': opt.label,
                      'data-selected': opt.icon === 'check' ? 'true' : 'false',
                      onClick: () => opt.onClick?.(),
                    },
                    opt.label,
                  ),
                ),
              ),
            ),
          ]),
    },
  }
})

vi.mock('@/composables/muelleShell', async () => {
  const { ref: vueRef } = await import('vue')
  state.boot = vueRef(null)
  return {
    get shellBoot() {
      return state.boot
    },
    loadShell: (...args) => state.loadShell(...args),
  }
})

vi.mock('@/components/ui', async () => {
  const { h: render } = await import('vue')
  return {
    BottomSheet: {
      props: ['open', 'title', 'dismissible'],
      emits: ['update:open'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? render('section', { 'data-sheet': props.title }, [
                render('h2', props.title),
                slots.default?.(),
                render('footer', slots.actions?.()),
              ])
            : null,
    },
    Field: {
      inheritAttrs: false,
      props: [
        'modelValue',
        'label',
        'type',
        'options',
        'disabled',
        'error',
        'currency',
      ],
      emits: ['update:modelValue'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          render('div', { 'data-field': props.label }, [
            props.type === 'select'
              ? render(
                  'select',
                  {
                    ...attrs,
                    value: props.modelValue ?? '',
                    disabled: props.disabled,
                    onChange: (e) => emit('update:modelValue', e.target.value),
                  },
                  (props.options || []).map((o) =>
                    render('option', { value: o.value }, o.label ?? o.value),
                  ),
                )
              : render('input', {
                  ...attrs,
                  value: props.modelValue ?? '',
                  disabled: props.disabled,
                  onInput: (e) => emit('update:modelValue', e.target.value),
                }),
            props.error
              ? render(
                  'p',
                  { role: 'alert', 'data-field-error': '' },
                  props.error,
                )
              : null,
          ]),
    },
    ListGroup: {
      setup:
        (_, { slots, attrs }) =>
        () =>
          render('div', { ...attrs, 'data-list-group': '' }, slots.default?.()),
    },
    Switch: {
      props: ['modelValue', 'label', 'description', 'disabled'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          render('div', { ...attrs }, [
            render(
              'button',
              {
                type: 'button',
                role: 'switch',
                'aria-checked': String(Boolean(props.modelValue)),
                disabled: props.disabled,
                onClick: () =>
                  !props.disabled &&
                  emit('update:modelValue', !props.modelValue),
              },
              props.label,
            ),
            props.description ? render('span', props.description) : null,
          ]),
    },
  }
})

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
}))

const SHOPS_PAYLOAD = {
  mode: 'mercado',
  active_shop: 'CENTRO',
  multi_shop: true,
  price_lists: ['Standard Selling', 'Lista Centro', 'Lista Norte'],
  pos_profiles: [
    {
      name: 'Caja Centro',
      company: 'Demo SA',
      warehouse: 'Centro - DS',
      assigned_shop: 'CENTRO',
    },
    {
      name: 'Caja Extra',
      company: 'Demo SA',
      warehouse: 'Centro - DS',
      assigned_shop: '',
    },
    {
      name: 'Caja Norte',
      company: 'Demo SA',
      warehouse: 'Norte - DS',
      assigned_shop: 'NORTE',
    },
  ],
  shops: [
    {
      name: 'CENTRO',
      label: 'Tienda Centro',
      company: 'Demo SA',
      currency: 'MXN',
      default_price_list: 'Lista Centro',
      monthly_sales_target: 150000,
      pos_profiles: ['Caja Centro'],
      switches: {
        enable_etiquetas: true,
        enable_financiamiento: true,
        enable_liquidaciones: true,
        show_cost_to_managers_only: true,
      },
      can_edit: true,
      can_edit_admin: true,
    },
    {
      name: 'NORTE',
      label: 'Tienda Norte',
      company: 'Demo SA',
      currency: 'MXN',
      default_price_list: 'Lista Norte',
      monthly_sales_target: 90000,
      pos_profiles: ['Caja Norte'],
      switches: {
        enable_etiquetas: true,
        enable_financiamiento: false,
        enable_liquidaciones: false,
        show_cost_to_managers_only: true,
      },
      can_edit: true,
      can_edit_admin: false,
    },
  ],
}

let app
let host

async function flush() {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}

function mountComp(component, props = {}, listeners = {}) {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({
    render: () => h(component, { ...props, ...listeners }),
  })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
}

beforeEach(() => {
  state.call.mockReset()
  state.toastSuccess.mockReset()
  state.toastError.mockReset()
  state.loadShell.mockReset()
  state.loadShell.mockResolvedValue({})
  state.boot.value = null
  resetShopContextForTests()
})

afterEach(() => {
  app?.unmount()
  host?.remove()
  document.body.innerHTML = ''
})

describe('ShopSettingsSheet', () => {
  it('loads shop settings, disables profiles belonging to another shop, and saves updates', async () => {
    state.call.mockResolvedValueOnce(structuredClone(SHOPS_PAYLOAD))
    const saved = vi.fn()
    const updatedOpen = vi.fn()
    mountComp(
      ShopSettingsSheet,
      { open: true, shopId: 'CENTRO' },
      { onSaved: saved, 'onUpdate:open': updatedOpen },
    )
    await flush()

    expect(state.call).toHaveBeenCalledWith(
      'doco.erp_experience.tiendas_ajustes.list_shops',
    )
    const goal = host.querySelector('[data-testid="shop-settings-goal"]')
    expect(goal.value).toBe('150000')
    // Caja Norte belongs to Tienda Norte: switch must be disabled.
    const norteProfileBtn = host.querySelector(
      '[data-testid="shop-profile-Caja Norte"] [role="switch"]',
    )
    expect(norteProfileBtn.disabled).toBe(true)

    // Update goal, price list, link Caja Extra, and turn off Labels.
    goal.value = '220000'
    goal.dispatchEvent(new Event('input'))
    const pl = host.querySelector('[data-testid="shop-settings-price-list"]')
    pl.value = 'Standard Selling'
    pl.dispatchEvent(new Event('change'))
    host
      .querySelector('[data-testid="shop-profile-Caja Extra"] [role="switch"]')
      .click()
    host
      .querySelector(
        '[data-testid="shop-switch-enable_etiquetas"] [role="switch"]',
      )
      .click()
    await flush()

    const updatedPayload = structuredClone(SHOPS_PAYLOAD)
    updatedPayload.shops[0].monthly_sales_target = 220000
    state.call.mockResolvedValueOnce({
      ...updatedPayload,
      shop: updatedPayload.shops[0],
    })
    host.querySelector('[data-testid="shop-settings-save"]').click()
    await flush()

    expect(state.call).toHaveBeenLastCalledWith(
      'doco.erp_experience.tiendas_ajustes.save_shop_settings',
      {
        shop: 'CENTRO',
        values: {
          monthly_sales_target: 220000,
          default_price_list: 'Standard Selling',
          pos_profiles: ['Caja Centro', 'Caja Extra'],
          switches: {
            enable_etiquetas: false,
            enable_financiamiento: true,
            enable_liquidaciones: true,
            show_cost_to_managers_only: true,
          },
        },
      },
    )
    expect(saved).toHaveBeenCalledOnce()
    expect(updatedOpen).toHaveBeenCalledWith(false)
    expect(state.toastSuccess).toHaveBeenCalled()
  })

  it('lets a non-admin shop manager save the monthly goal while locking admin-only fields', async () => {
    state.call.mockResolvedValueOnce(structuredClone(SHOPS_PAYLOAD))
    mountComp(ShopSettingsSheet, {
      open: true,
      shopId: 'NORTE',
      focusGoal: true,
    })
    await flush()

    expect(
      host.querySelector('[data-testid="shop-settings-price-list"]').disabled,
    ).toBe(true)
    expect(
      host.querySelector(
        '[data-testid="shop-switch-show_cost_to_managers_only"] [role="switch"]',
      ).disabled,
    ).toBe(true)

    const goal = host.querySelector('[data-testid="shop-settings-goal"]')
    goal.value = '120000'
    goal.dispatchEvent(new Event('input'))
    await flush()

    state.call.mockResolvedValueOnce({
      ...structuredClone(SHOPS_PAYLOAD),
      shop: SHOPS_PAYLOAD.shops[1],
    })
    host.querySelector('[data-testid="shop-settings-save"]').click()
    await flush()

    const [, args] = state.call.mock.calls.at(-1)
    expect(args.shop).toBe('NORTE')
    expect(args.values.monthly_sales_target).toBe(120000)
    expect(args.values).not.toHaveProperty('default_price_list')
    expect(args.values).not.toHaveProperty('pos_profiles')
    expect(args.values.switches).not.toHaveProperty(
      'show_cost_to_managers_only',
    )
  })

  it('rejects negative goals client-side and surfaces server permission errors', async () => {
    state.call.mockResolvedValueOnce(structuredClone(SHOPS_PAYLOAD))
    mountComp(ShopSettingsSheet, { open: true, shopId: 'CENTRO' })
    await flush()

    const goal = host.querySelector('[data-testid="shop-settings-goal"]')
    goal.value = '-500'
    goal.dispatchEvent(new Event('input'))
    await flush()

    host.querySelector('[data-testid="shop-settings-save"]').click()
    await flush()
    expect(state.call).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[data-field-error]')).not.toBeNull()

    goal.value = '180000'
    goal.dispatchEvent(new Event('input'))
    state.call.mockRejectedValueOnce(new Error('PermissionError'))
    host.querySelector('[data-testid="shop-settings-save"]').click()
    await flush()

    expect(
      host.querySelector('[data-testid="shop-settings-error"]'),
    ).not.toBeNull()
  })

  it('hides save button and shows read-only notice when user cannot edit', async () => {
    const readOnly = structuredClone(SHOPS_PAYLOAD)
    readOnly.shops[0].can_edit = false
    readOnly.shops[0].can_edit_admin = false
    state.call.mockResolvedValueOnce(readOnly)
    mountComp(ShopSettingsSheet, { open: true, shopId: 'CENTRO' })
    await flush()

    expect(
      host.querySelector('[data-testid="shop-settings-readonly"]'),
    ).not.toBeNull()
    expect(host.querySelector('[data-testid="shop-settings-save"]')).toBeNull()
  })
})

describe('Resultados meta card goal edit (no Desk redirect)', () => {
  it('replaces /app/mercado-shop drill with an inline edit-goal button in ready and empty states', async () => {
    const onEditGoal = vi.fn()
    mountComp(
      ResultadosCard,
      {
        cardKey: 'meta',
        currency: 'MXN',
        card: {
          key: 'meta',
          label: 'Meta mensual',
          format: 'percent',
          value: 48,
          drill: { label: 'Set the monthly goal', href: '/app/mercado-shop' },
        },
      },
      { onEditGoal },
    )
    await flush()

    expect(host.querySelector('a[href="/app/mercado-shop"]')).toBeNull()
    const btn = host.querySelector('[data-testid="drill-goal"]')
    expect(btn).not.toBeNull()
    btn.click()
    expect(onEditGoal).toHaveBeenCalledOnce()

    // Empty state (no goal configured yet) also triggers inline sheet instead of Desk.
    app.unmount()
    host.remove()
    const onEmptyGoal = vi.fn()
    mountComp(
      ResultadosCard,
      {
        cardKey: 'meta',
        currency: 'MXN',
        card: {
          key: 'meta',
          label: 'Meta mensual',
          format: 'percent',
          value: null,
          note: 'No shop has a monthly sales goal yet.',
          drill: { label: 'Set the monthly goal', href: '/app/mercado-shop' },
        },
      },
      { onEditGoal: onEmptyGoal },
    )
    await flush()

    expect(host.querySelector('a[href="/app/mercado-shop"]')).toBeNull()
    const emptyBtn = host.querySelector('[data-testid="drill-goal"]')
    expect(emptyBtn).not.toBeNull()
    emptyBtn.click()
    expect(onEmptyGoal).toHaveBeenCalledOnce()
  })
})

describe('Multi-shop picker visibility and switching', () => {
  it('stays completely hidden when the worker has access to only 1 shop', async () => {
    state.boot.value = {
      company: 'Demo SA',
      shop_context: {
        active_shop: 'CENTRO',
        active_label: 'Tienda Centro',
        multi_shop: false,
        shops: [{ name: 'CENTRO', label: 'Tienda Centro', company: 'Demo SA' }],
      },
    }
    mountComp(ShopPicker)
    await flush()

    expect(host.querySelector('[data-testid="shop-picker"]')).toBeNull()
    expect(host.querySelector('[data-testid="shop-picker-trigger"]')).toBeNull()
  })

  it('shows for multi-shop workers (>1 shop), switches active shop in 1 tap, and keeps old shop on error', async () => {
    state.boot.value = {
      company: 'Demo SA',
      shop_context: {
        active_shop: 'CENTRO',
        active_label: 'Tienda Centro',
        multi_shop: true,
        shops: [
          { name: 'CENTRO', label: 'Tienda Centro', company: 'Demo SA' },
          { name: 'NORTE', label: 'Tienda Norte', company: 'Demo SA' },
        ],
      },
    }
    const switched = vi.fn()
    mountComp(ShopPicker, {}, { onSwitched: switched })
    await flush()

    expect(
      host
        .querySelector('[data-testid="shop-picker-label"]')
        .textContent.trim(),
    ).toBe('Tienda Centro')

    const beforeRev = shopSwitchRevision.value
    state.call.mockResolvedValueOnce({
      active_shop: 'NORTE',
      active_label: 'Tienda Norte',
      multi_shop: true,
      shops: state.boot.value.shop_context.shops,
    })
    host.querySelector('[data-dropdown-option="Tienda Norte"]').click()
    await flush()

    expect(state.call).toHaveBeenCalledWith(
      'doco.erp_experience.tiendas_ajustes.set_session_shop',
      { shop: 'NORTE' },
    )
    expect(
      host
        .querySelector('[data-testid="shop-picker-label"]')
        .textContent.trim(),
    ).toBe('Tienda Norte')
    expect(shopSwitchRevision.value).toBe(beforeRev + 1)
    expect(switched).toHaveBeenCalledWith(
      expect.objectContaining({ shop: 'NORTE', raw: 'NORTE' }),
    )

    // Permission/network failure shows toast and retains Tienda Norte.
    state.call.mockRejectedValueOnce(new Error('PermissionError'))
    host.querySelector('[data-dropdown-option="Tienda Centro"]').click()
    await flush()

    expect(state.toastError).toHaveBeenCalled()
    expect(
      host
        .querySelector('[data-testid="shop-picker-label"]')
        .textContent.trim(),
    ).toBe('Tienda Norte')
  })
})
