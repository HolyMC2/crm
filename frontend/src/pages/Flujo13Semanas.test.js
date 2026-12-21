import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import Flujo13Semanas from '@/pages/Flujo13Semanas.vue'

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  replace: vi.fn(),
  route: {
    name: 'Flujo13Semanas',
    path: '/bancos/flujo-13-semanas',
    query: {},
  },
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => mocks.call(...args),
}))

vi.mock('vue-router', () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({ replace: (...args) => mocks.replace(...args) }),
}))

vi.mock('@/components/ui', () => {
  const AppBar = {
    props: [
      'title',
      'context',
      'back',
      'backLabel',
      'scopes',
      'scope',
      'loading',
    ],
    emits: ['update:scope'],
    setup:
      (props, { slots }) =>
      () =>
        h('header', { 'data-appbar': true }, [
          h('h1', props.title),
          slots.actions?.(),
        ]),
  }
  const EmptyState = {
    props: ['title', 'message', 'action', 'state'],
    emits: ['action'],
    setup:
      (props, { emit, attrs }) =>
      () =>
        h('div', { ...attrs, 'data-empty-state': props.state || 'empty' }, [
          h('p', props.title),
          props.message ? h('p', props.message) : null,
          props.action
            ? h(
                'button',
                { type: 'button', onClick: () => emit('action') },
                props.action,
              )
            : null,
        ]),
  }
  const KpiGrid = {
    setup:
      (_, { slots, attrs }) =>
      () =>
        h('div', attrs, slots.default?.()),
  }
  const KpiTile = {
    props: ['label', 'value', 'hint', 'tone'],
    setup:
      (props, { attrs }) =>
      () =>
        h('div', { ...attrs, 'data-kpi-tone': props.tone || 'neutral' }, [
          h('span', props.label),
          h('strong', props.value),
          props.hint ? h('small', props.hint) : null,
        ]),
  }
  return { AppBar, EmptyState, KpiGrid, KpiTile }
})

function buildPayload(overrides = {}) {
  const semanas = Array.from({ length: 13 }, (_, idx) => {
    const weekIndex = idx + 1
    const closing =
      weekIndex === 1
        ? 4500
        : weekIndex === 2
          ? -500
          : weekIndex === 3
            ? 1500
            : 6000 + weekIndex * 200
    const opening = weekIndex === 1 ? 5000 : 4500
    return {
      week_index: weekIndex,
      week_label: `Sem ${weekIndex}`,
      week_start: `2026-06-${String(Math.min(28, 1 + idx * 2)).padStart(2, '0')}`,
      week_end: `2026-06-${String(Math.min(28, 2 + idx * 2)).padStart(2, '0')}`,
      opening_balance: opening,
      inflows_ar: weekIndex === 1 ? 2500 : 1000,
      inflows_recurring: 0,
      inflows_total: weekIndex === 1 ? 2500 : 1000,
      vencido_cobrar: weekIndex === 1 ? 1200 : 0,
      outflows_ap: weekIndex === 2 ? 5000 : 500,
      outflows_recurring: 0,
      outflows_total: weekIndex === 2 ? 5000 : 500,
      vencido_pagar: weekIndex === 1 ? 800 : 0,
      net_flow: weekIndex === 2 ? -4000 : 500,
      closing_balance: closing,
      below_buffer: closing < 0,
      negative: closing < 0,
    }
  })
  return {
    company: 'Grupo Demo',
    currency: 'COP',
    companies: ['Grupo Demo'],
    start_date: '2026-06-01',
    end_date: '2026-08-30',
    weeks_count: 13,
    min_cash_buffer: 0,
    saldo_inicial: 5000,
    entradas_13s: 14500,
    salidas_13s: 11000,
    flujo_neto_13s: 3500,
    saldo_final_13s: 8600,
    vencido_cobrar: 1200,
    vencido_pagar: 800,
    saldo_minimo: -500,
    semana_minima: 2,
    semanas_en_alerta: 1,
    semanas_negativas: 1,
    runway_semanas: 1.9,
    cuentas_efectivo: [
      {
        account: 'Bancos - GD',
        label: 'Bancos',
        account_type: 'Bank',
        balance: 5000,
      },
    ],
    semanas,
    ...overrides,
  }
}

async function flush() {
  for (let i = 0; i < 4; i += 1) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

describe('Flujo13Semanas.vue', () => {
  let app
  let host

  beforeEach(() => {
    mocks.call.mockReset()
    mocks.replace.mockReset()
    mocks.route.query = {}
    window.sysdefaults = { currency: 'COP' }
    window.country_code = 'CO'
    host = document.createElement('div')
    document.body.appendChild(host)
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  async function mountPage() {
    app = createApp({ render: () => h(Flujo13Semanas) })
    app.mount(host)
    await flush()
  }

  it('loads the 13-week forecast and renders 4 KPIs, bar chart, and weekly table with overdue lines', async () => {
    mocks.call.mockResolvedValueOnce(buildPayload())
    await mountPage()

    expect(mocks.call).toHaveBeenCalledWith(
      'doco.workspaces.flujo_13_semanas.obtener_flujo_13_semanas',
      { weeks: 13, min_cash_buffer: 0 },
    )
    expect(
      host.querySelector('[data-testid="kpi-saldo-hoy"]').textContent,
    ).toContain('Saldo hoy')
    expect(
      host.querySelector('[data-testid="kpi-entradas"]').textContent,
    ).toContain('Entradas 13 sem')
    expect(
      host.querySelector('[data-testid="kpi-salidas"]').textContent,
    ).toContain('Salidas 13 sem')
    expect(
      host.querySelector('[data-testid="kpi-minimo"]').textContent,
    ).toContain('Mínimo proyectado')

    const bars = host.querySelectorAll('[data-testid="flujo-bar"]')
    expect(bars).toHaveLength(13)
    expect(bars[1].getAttribute('data-status')).toBe('negative')

    const rows = host.querySelectorAll('[data-testid="flujo-row"]')
    expect(rows).toHaveLength(13)
    expect(
      host.querySelector('[data-testid="flujo-vencido-cobrar"]'),
    ).not.toBeNull()
    expect(
      host.querySelector('[data-testid="flujo-vencido-pagar"]'),
    ).not.toBeNull()
    expect(
      host.querySelector('[data-testid="flujo-alert-banner"]').textContent,
    ).toContain('saldo negativo')
  })

  it('recalculates below-buffer alerts live and refreshes backend when buffer is applied', async () => {
    mocks.call.mockResolvedValueOnce(buildPayload())
    await mountPage()

    const input = host.querySelector('[data-testid="flujo-buffer-input"]')
    input.value = '5000'
    input.dispatchEvent(new Event('input'))
    await nextTick()

    const bars = [...host.querySelectorAll('[data-testid="flujo-bar"]')]
    expect(bars[0].getAttribute('data-status')).toBe('below-buffer')
    expect(bars[1].getAttribute('data-status')).toBe('negative')
    expect(bars[2].getAttribute('data-status')).toBe('below-buffer')
    expect(bars[3].getAttribute('data-status')).toBe('ok')
    expect(
      host.querySelector('[data-testid="flujo-buffer-line"]'),
    ).not.toBeNull()

    mocks.call.mockResolvedValueOnce(buildPayload({ min_cash_buffer: 5000 }))
    host.querySelector('[data-testid="flujo-buffer-apply"]').click()
    await flush()

    expect(mocks.call).toHaveBeenLastCalledWith(
      'doco.workspaces.flujo_13_semanas.obtener_flujo_13_semanas',
      { weeks: 13, min_cash_buffer: 5000 },
    )
  })

  it('shows a clean fallback message via errorText when the backend call fails', async () => {
    mocks.call.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await mountPage()

    const empty = host.querySelector('[data-empty-state="error"]')
    expect(empty).not.toBeNull()
    expect(empty.textContent).toContain(
      'No pudimos cargar el pronóstico de flujo a 13 semanas.',
    )
  })
})
