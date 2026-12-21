import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import SuscripcionesVentas from '@/pages/SuscripcionesVentas.vue'

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => mocks.call(...args),
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
}))

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    AppBar: {
      props: ['title', 'context', 'back', 'scopes', 'scope', 'loading'],
      emits: ['update:scope'],
      setup:
        (props, { slots, emit }) =>
        () =>
          h('header', { 'data-testid': 'appbar' }, [
            h('h1', props.title),
            props.scopes?.length
              ? h(
                  'select',
                  {
                    'data-testid': 'appbar-company',
                    value: props.scope,
                    onChange: (e) => emit('update:scope', e.target.value),
                  },
                  props.scopes.map((s) =>
                    h('option', { value: s.value }, s.label),
                  ),
                )
              : null,
            slots.actions?.(),
          ]),
    },
    BottomSheet: {
      props: ['open', 'title', 'subtitle'],
      emits: ['update:open'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('section', { role: 'dialog', 'aria-label': props.title }, [
                h('h2', props.title),
                slots.default?.(),
                h('div', { 'data-sheet-actions': '' }, slots.actions?.()),
              ])
            : null,
    },
    Button: {
      props: ['label', 'disabled', 'loading', 'variant', 'size', 'iconLeft'],
      emits: ['click'],
      setup:
        (props, { attrs, emit }) =>
        () =>
          h(
            'button',
            {
              ...attrs,
              type: 'button',
              disabled: props.disabled || props.loading,
              onClick: (e) => emit('click', e),
            },
            props.label,
          ),
    },
    EmptyState: {
      props: ['title', 'message', 'state', 'action'],
      emits: ['action'],
      setup:
        (props, { emit }) =>
        () =>
          h('div', { 'data-testid': `empty-${props.state || 'empty'}` }, [
            h('p', props.title),
            props.message ? h('p', props.message) : null,
            props.action
              ? h(
                  'button',
                  {
                    type: 'button',
                    'data-testid': 'empty-action',
                    onClick: () => emit('action'),
                  },
                  props.action,
                )
              : null,
          ]),
    },
    FilterChips: {
      props: ['modelValue', 'chips', 'label'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h(
            'div',
            { 'data-testid': 'status-chips' },
            (props.chips || []).map((chip) =>
              h(
                'button',
                {
                  type: 'button',
                  'data-status-chip': chip.value,
                  'aria-pressed': String(chip.value === props.modelValue),
                  onClick: () => emit('update:modelValue', chip.value),
                },
                `${chip.label} (${chip.count})`,
              ),
            ),
          ),
    },
    KpiGrid: {
      setup:
        (_props, { slots }) =>
        () =>
          h('div', { 'data-testid': 'kpi-grid' }, slots.default?.()),
    },
    KpiTile: {
      props: ['label', 'value', 'hint', 'tone'],
      setup: (props) => () =>
        h('div', { 'data-kpi': props.label, 'data-tone': props.tone }, [
          h('span', props.label),
          h('strong', props.value),
          props.hint ? h('small', props.hint) : null,
        ]),
    },
    Segmented: {
      props: ['modelValue', 'options', 'label'],
      emits: ['update:modelValue'],
      setup:
        (props, { attrs, emit }) =>
        () =>
          h(
            'div',
            { ...attrs, role: 'radiogroup' },
            (props.options || []).map((opt) =>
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
        h('span', { 'data-status-badge': props.tone }, props.label),
    },
  }
})

function sampleSummary(overrides = {}) {
  return {
    available: true,
    company: 'Grupo Doco',
    currency: 'USD',
    metrics: {
      mrr: 1800,
      arr: 21600,
      active_count: 2,
      trial_count: 1,
      paused_count: 1,
      at_risk_count: 0,
      cancelled_count: 0,
      total_count: 3,
      renewal_30d_count: 1,
      renewal_30d_revenue: 1200,
      monthly_churn_rate: 0,
    },
    subscriptions: [
      {
        name: 'SUB-001',
        customer: 'CUST-A',
        customer_name: 'Comercial Alfa',
        company: 'Grupo Doco',
        status: 'Active',
        status_key: 'active',
        status_label: 'Activa',
        plan: 'Plan Basico',
        plan_label: 'Plan Básico',
        billing_cycle: 'monthly',
        billing_cycle_label: 'Mensual',
        amount: 300,
        mrr_amount: 300,
        currency: 'USD',
        next_renewal_date: '2026-07-01',
        days_to_renewal: 15,
        cycle_days: 30,
        remaining_days: 15,
        renewing_soon: true,
        can_pause: true,
        can_resume: false,
        can_cancel: true,
        can_upgrade: true,
      },
      {
        name: 'SUB-002',
        customer: 'CUST-B',
        customer_name: 'Industrias Beta',
        company: 'Grupo Doco',
        status: 'Paused',
        status_key: 'paused',
        status_label: 'En pausa',
        plan: 'Plan Pro',
        plan_label: 'Plan Pro',
        billing_cycle: 'annual',
        billing_cycle_label: 'Anual',
        amount: 10800,
        mrr_amount: 900,
        currency: 'USD',
        next_renewal_date: '2027-01-15',
        days_to_renewal: 210,
        cycle_days: 365,
        remaining_days: 210,
        renewing_soon: false,
        can_pause: false,
        can_resume: true,
        can_cancel: true,
        can_upgrade: true,
      },
    ],
    upcoming_renewals: [],
    plans: [
      {
        name: 'Plan Basico',
        plan_name: 'Plan Básico',
        cost: 300,
        billing_cycle: 'monthly',
        billing_cycle_label: 'Mensual',
        currency: 'USD',
      },
      {
        name: 'Plan Pro',
        plan_name: 'Plan Pro',
        cost: 900,
        billing_cycle: 'monthly',
        billing_cycle_label: 'Mensual',
        currency: 'USD',
      },
    ],
    customers: [
      { name: 'CUST-A', customer_name: 'Comercial Alfa' },
      { name: 'CUST-B', customer_name: 'Industrias Beta' },
    ],
    companies: [{ value: 'Grupo Doco', label: 'Grupo Doco', currency: 'USD' }],
    permissions: { can_create: true, can_write: true },
    ...overrides,
  }
}

async function flush() {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('SuscripcionesVentas.vue', () => {
  let host
  let app

  beforeEach(() => {
    mocks.call.mockReset()
    host = document.createElement('div')
    document.body.appendChild(host)
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  function mountPage() {
    app = createApp({ render: () => h(SuscripcionesVentas) })
    app.mount(host)
  }

  it('renders KPI strip, status pills and subscription cards on load', async () => {
    mocks.call.mockResolvedValueOnce(sampleSummary())
    mountPage()
    await flush()

    expect(mocks.call).toHaveBeenCalledWith(
      'doco.workspaces.suscripciones_ventas.resumen_suscripciones_ventas',
      {},
    )
    expect(
      host.querySelector('[data-kpi="Ingreso mensual recurrente"]')
        ?.textContent,
    ).toContain('1,800')
    expect(
      host.querySelector('[data-kpi="Ingreso anual proyectado"]')?.textContent,
    ).toContain('21,600')
    expect(host.querySelector('[data-kpi="Activas"]')?.textContent).toContain(
      '2',
    )
    expect(
      host.querySelector('[data-kpi="Por renovar 30 días"]')?.textContent,
    ).toContain('1,200')

    const cards = host.querySelectorAll('[data-subscription]')
    expect(cards.length).toBe(2)
    expect(cards[0].textContent).toContain('Comercial Alfa')
    expect(cards[0].textContent).toContain('Mensual')
    expect(cards[1].textContent).toContain('Industrias Beta')
    expect(cards[1].textContent).toContain('Anual')
  })

  it('filters by status pill and searches by customer name', async () => {
    mocks.call.mockResolvedValueOnce(sampleSummary()).mockResolvedValueOnce(
      sampleSummary({
        subscriptions: [sampleSummary().subscriptions[1]],
      }),
    )
    mountPage()
    await flush()

    const pausedChip = host.querySelector('[data-status-chip="paused"]')
    pausedChip.click()
    await flush()

    expect(mocks.call).toHaveBeenLastCalledWith(
      'doco.workspaces.suscripciones_ventas.resumen_suscripciones_ventas',
      { company: 'Grupo Doco', status: 'paused' },
    )
    expect(host.querySelectorAll('[data-subscription]').length).toBe(1)

    const search = host.querySelector('[data-testid="suscripciones-search"]')
    search.value = 'NoExiste'
    search.dispatchEvent(new Event('input'))
    await flush()
    expect(
      host.querySelector('[data-testid="empty-empty"]')?.textContent,
    ).toContain('Sin suscripciones en esta vista')
  })

  it('executes 1-tap pause and resume actions and reloads', async () => {
    mocks.call
      .mockResolvedValueOnce(sampleSummary())
      .mockResolvedValueOnce({ message: 'Suscripción pausada.' })
      .mockResolvedValueOnce(sampleSummary())
      .mockResolvedValueOnce({ message: 'Suscripción reanudada.' })
      .mockResolvedValueOnce(sampleSummary())

    mountPage()
    await flush()

    host.querySelector('[data-pause="SUB-001"]').click()
    await flush()

    expect(mocks.call).toHaveBeenCalledWith(
      'doco.workspaces.suscripciones_ventas.cambiar_estado_suscripcion',
      expect.objectContaining({
        name: 'SUB-001',
        action: 'pause',
        request_id: expect.any(String),
      }),
    )
    expect(
      host.querySelector('[data-testid="suscripciones-notice"]')?.textContent,
    ).toContain('Suscripción pausada.')

    host.querySelector('[data-resume="SUB-002"]').click()
    await flush()

    expect(mocks.call).toHaveBeenCalledWith(
      'doco.workspaces.suscripciones_ventas.cambiar_estado_suscripcion',
      expect.objectContaining({
        name: 'SUB-002',
        action: 'resume',
        request_id: expect.any(String),
      }),
    )
  })

  it('previews proration and confirms plan upgrade in bottom sheet', async () => {
    mocks.call
      .mockResolvedValueOnce(sampleSummary())
      .mockResolvedValueOnce({
        proration: {
          unused_credit: 150,
          prorated_new_charge: 450,
          net_charge: 300,
          amount_due_now: 300,
          credit_balance: 0,
        },
      })
      .mockResolvedValueOnce({ message: 'Plan actualizado correctamente.' })
      .mockResolvedValueOnce(sampleSummary())

    mountPage()
    await flush()

    host.querySelector('[data-upgrade="SUB-001"]').click()
    await flush()

    expect(mocks.call).toHaveBeenCalledWith(
      'doco.workspaces.suscripciones_ventas.cambiar_estado_suscripcion',
      {
        name: 'SUB-001',
        action: 'preview_upgrade',
        new_plan: 'Plan Pro',
      },
    )
    const preview = host.querySelector('[data-testid="proration-preview"]')
    expect(preview?.textContent).toContain('Cobro adicional hoy')
    expect(
      host.querySelector('[data-testid="proration-net"]')?.textContent,
    ).toContain('300')

    host.querySelector('[data-testid="upgrade-confirm"]').click()
    await flush()

    expect(mocks.call).toHaveBeenCalledWith(
      'doco.workspaces.suscripciones_ventas.cambiar_estado_suscripcion',
      expect.objectContaining({
        name: 'SUB-001',
        action: 'upgrade',
        new_plan: 'Plan Pro',
        request_id: expect.any(String),
      }),
    )
  })

  it('creates a new subscription from the bottom sheet', async () => {
    mocks.call
      .mockResolvedValueOnce(sampleSummary())
      .mockResolvedValueOnce({ message: 'Suscripción creada correctamente.' })
      .mockResolvedValueOnce(sampleSummary())

    mountPage()
    await flush()

    host.querySelector('[data-testid="suscripciones-new"]').click()
    await flush()

    const submit = host.querySelector('[data-testid="create-submit"]')
    submit.click()
    await flush()

    expect(mocks.call).toHaveBeenCalledWith(
      'doco.workspaces.suscripciones_ventas.crear_suscripcion_cliente',
      expect.objectContaining({
        company: 'Grupo Doco',
        customer: 'CUST-A',
        plan: 'Plan Basico',
        billing_cycle: 'monthly',
        amount: 300,
        request_id: expect.any(String),
      }),
    )
    expect(
      host.querySelector('[data-testid="suscripciones-notice"]')?.textContent,
    ).toContain('Suscripción creada correctamente.')
  })

  it('shows error state and retries when loading fails', async () => {
    mocks.call
      .mockRejectedValueOnce({
        messages: ['Sin permiso para ver suscripciones'],
      })
      .mockResolvedValueOnce(sampleSummary())

    mountPage()
    await flush()

    expect(
      host.querySelector('[data-testid="empty-error"]')?.textContent,
    ).toContain('Sin permiso para ver suscripciones')

    host.querySelector('[data-testid="empty-action"]').click()
    await flush()

    expect(host.querySelectorAll('[data-subscription]').length).toBe(2)
  })

  it('shows credit balance on downgrade proration and confirms cancellation', async () => {
    mocks.call
      .mockResolvedValueOnce(sampleSummary())
      .mockResolvedValueOnce({
        proration: {
          unused_credit: 600,
          prorated_new_charge: 200,
          net_charge: -400,
          amount_due_now: 0,
          credit_balance: 400,
        },
      })
      .mockResolvedValueOnce({ message: 'Suscripción cancelada.' })
      .mockResolvedValueOnce(sampleSummary())

    mountPage()
    await flush()

    host.querySelector('[data-upgrade="SUB-002"]').click()
    await flush()

    const preview = host.querySelector('[data-testid="proration-preview"]')
    expect(preview?.textContent).toContain('Saldo a favor del cliente')
    expect(
      host.querySelector('[data-testid="proration-net"]')?.textContent,
    ).toContain('400')

    host.querySelector('[data-cancel="SUB-001"]').click()
    await flush()
    host.querySelector('[data-testid="cancel-confirm"]').click()
    await flush()

    expect(mocks.call).toHaveBeenCalledWith(
      'doco.workspaces.suscripciones_ventas.cambiar_estado_suscripcion',
      expect.objectContaining({
        name: 'SUB-001',
        action: 'cancel',
        request_id: expect.any(String),
      }),
    )
    expect(
      host.querySelector('[data-testid="suscripciones-notice"]')?.textContent,
    ).toContain('Suscripción cancelada.')
  })

  it('validates required customer before creating and handles unavailable module', async () => {
    mocks.call.mockResolvedValueOnce(
      sampleSummary({ customers: [], plans: [] }),
    )
    mountPage()
    await flush()

    host.querySelector('[data-testid="suscripciones-new"]').click()
    await flush()
    host.querySelector('[data-testid="create-submit"]').click()
    await flush()

    expect(
      host.querySelector('[data-testid="create-error"]')?.textContent,
    ).toContain('Selecciona un cliente')

    app.unmount()
    mocks.call.mockResolvedValueOnce(sampleSummary({ available: false }))
    mountPage()
    await flush()
    expect(
      host.querySelector('[data-testid="empty-empty"]')?.textContent,
    ).toContain('Suscripciones no disponibles')
  })

  it('registers /ventas/suscripciones in router.js with Ventas metadata', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const routerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/router.js'),
      'utf8',
    )
    expect(routerSrc).toContain("path: '/ventas/suscripciones'")
    expect(routerSrc).toContain("name: 'VentasSuscripciones'")
    expect(routerSrc).toContain("title: 'Suscripciones y contratos'")
    expect(routerSrc).toContain('ownPhoneHeader: true')
  })
})
