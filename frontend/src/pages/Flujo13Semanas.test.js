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
  const BottomSheet = {
    props: ['open', 'title', 'subtitle', 'dismissible', 'layer'],
    emits: ['update:open'],
    setup:
      (props, { slots }) =>
      () =>
        props.open
          ? h('div', { 'data-testid': 'mock-drawer-sheet' }, [
              h('h2', props.title),
              slots.default?.(),
            ])
          : null,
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
  return { AppBar, BottomSheet, EmptyState, KpiGrid, KpiTile }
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

function buildCarteraPayload(overrides = {}) {
  return {
    company: 'Grupo Demo',
    company_currency: 'COP',
    tipo: 'cxc',
    party_type: 'Customer',
    nivel: 'todos',
    as_of_date: '2026-07-01',
    niveles: [
      { key: 'nivel_1', short_label: 'Aviso 7d', count: 1, total_vencido: 400 },
      {
        key: 'nivel_2',
        short_label: 'Recordatorio 15d',
        count: 0,
        total_vencido: 0,
      },
      {
        key: 'nivel_3',
        short_label: 'Formal 30d',
        count: 1,
        total_vencido: 800,
      },
      {
        key: 'nivel_4',
        short_label: 'Crítico 60d+',
        count: 0,
        total_vencido: 0,
      },
    ],
    resumen: {
      total_facturas: 2,
      total_terceros: 1,
      total_vencido: 1200,
      totales_por_moneda: { COP: 1200 },
    },
    terceros: [
      {
        party: 'CUST-A',
        party_name: 'Ferretería Norte',
        party_type: 'Customer',
        currency: 'COP',
        email: 'pagos@norte.example',
        mobile: '+57 300 123 4567',
        total_overdue: 1200,
        invoice_count: 2,
        max_days_overdue: 35,
        nivel: 'nivel_3',
        nivel_label: 'Aviso formal (30d)',
        nivel_short: 'Formal 30d',
        last_reminder: null,
        facturas: [
          {
            name: 'SINV-001',
            doctype: 'Sales Invoice',
            due_date: '2026-05-27',
            days_overdue: 35,
            outstanding_amount: 800,
            currency: 'COP',
          },
          {
            name: 'SINV-002',
            doctype: 'Sales Invoice',
            due_date: '2026-06-22',
            days_overdue: 9,
            outstanding_amount: 400,
            currency: 'COP',
          },
        ],
      },
    ],
    modos_pago: [{ name: 'Transferencia', type: 'Bank' }],
    permisos: { leer: true, crear_pago: true },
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

  function mockBothEndpoints({
    flujoOverrides = {},
    carteraOverrides = {},
  } = {}) {
    mocks.call.mockImplementation(async (endpoint, params) => {
      if (
        endpoint === 'doco.workspaces.flujo_13_semanas.obtener_flujo_13_semanas'
      ) {
        return buildPayload({
          min_cash_buffer: params?.min_cash_buffer ?? 0,
          ...flujoOverrides,
        })
      }
      if (
        endpoint === 'doco.workspaces.cobranza_dunning.resumen_cartera_dunning'
      ) {
        return buildCarteraPayload({
          tipo: params?.tipo || 'cxc',
          nivel: params?.nivel || 'todos',
          ...carteraOverrides,
        })
      }
      if (
        endpoint ===
        'doco.workspaces.cobranza_dunning.preparar_recordatorio_cobro'
      ) {
        return {
          invoice_name: params?.invoice_name || 'SINV-001',
          canal: params?.canal || 'whatsapp',
          nivel_label: 'Aviso formal (30d)',
          mensaje: 'Recordatorio de prueba',
          deep_link: 'https://wa.me/573001234567?text=Hola',
        }
      }
      return {}
    })
  }

  it('loads the 13-week forecast and renders 4 KPIs, bar chart, and weekly table with overdue lines', async () => {
    mockBothEndpoints()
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
    mockBothEndpoints()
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

    host.querySelector('[data-testid="flujo-buffer-apply"]').click()
    await flush()

    expect(mocks.call).toHaveBeenLastCalledWith(
      'doco.workspaces.flujo_13_semanas.obtener_flujo_13_semanas',
      { weeks: 13, min_cash_buffer: 5000 },
    )
  })

  it('renders overdue collections with Todos first, supports CxC/CxP toggle, level filter, and opens drawer', async () => {
    mockBothEndpoints()
    await mountPage()

    const chips = [
      ...host.querySelectorAll('[data-testid="cobranza-nivel-chips"] button'),
    ]
    expect(chips.length).toBe(5)
    expect(chips[0].getAttribute('data-chip')).toBe('todos')
    expect(chips[0].textContent).toContain('Todos')

    host.querySelector('[data-testid="cobranza-tipo-cxp"]').click()
    await flush()
    expect(mocks.call).toHaveBeenCalledWith(
      'doco.workspaces.cobranza_dunning.resumen_cartera_dunning',
      { tipo: 'cxp', nivel: 'todos' },
    )

    host.querySelector('[data-testid="cobranza-tipo-cxc"]').click()
    await flush()

    chips[3].click()
    await flush()
    expect(mocks.call).toHaveBeenCalledWith(
      'doco.workspaces.cobranza_dunning.resumen_cartera_dunning',
      { tipo: 'cxc', nivel: 'nivel_3' },
    )

    host.querySelector('[data-testid="cobranza-open-factura-SINV-001"]').click()
    await flush()

    expect(
      host.querySelector('[data-testid="mock-drawer-sheet"]'),
    ).not.toBeNull()
    expect(
      host.querySelector('[data-testid="cobranza-drawer"]').textContent,
    ).toContain('Aviso formal (30d)')
  })

  it('shows a clean fallback message via errorText when the backend call fails', async () => {
    mocks.call.mockRejectedValue(new TypeError('Failed to fetch'))
    await mountPage()

    const empty = host.querySelector('[data-empty-state="error"]')
    expect(empty).not.toBeNull()
    expect(empty.textContent).toContain(
      'No pudimos cargar el pronóstico de flujo a 13 semanas.',
    )
  })
})
