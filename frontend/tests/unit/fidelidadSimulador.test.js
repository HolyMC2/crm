import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { call, toast } from 'frappe-ui'
import {
  canSimulatePromo,
  capSummary,
  programSimulationSummary,
  promoImpactSummary,
  promoTestPayload,
} from '@/components/fidelidad/simulador'
import PromoSheet from '@/components/fidelidad/PromoSheet.vue'
import ProgramaTopeCard from '@/components/fidelidad/ProgramaTopeCard.vue'

vi.mock('frappe-ui', () => ({
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('@/documentos/api', () => ({
  errorText: (e, fallback = 'Error') => e?.message || fallback,
}))

vi.mock('@/components/fidelidad/BuscarRegistro.vue', () => ({
  default: {
    name: 'BuscarRegistro',
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<div data-testid="buscar-stub" />',
  },
}))

const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

let mounted = []
const mount = (component, props = {}) => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp(component, props)
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
  mounted.push({ app, host })
  return {
    host,
    q: (sel) => host.querySelector(sel) || document.body.querySelector(sel),
    qa: (sel) => [
      ...new Set([
        ...host.querySelectorAll(sel),
        ...document.body.querySelectorAll(sel),
      ]),
    ],
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  call.mockReset()
  toast.success.mockReset()
  toast.error.mockReset()
  globalThis.__ = (text, args) => {
    if (!Array.isArray(args)) return text
    return text.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? ''))
  }
})

afterEach(() => {
  vi.useRealTimers()
  for (const { app, host } of mounted) {
    app.unmount()
    host.remove()
  }
  mounted = []
})

describe('simulador pure helpers', () => {
  it('canSimulatePromo validates draft readiness and excludes bonus-points offers', () => {
    expect(
      canSimulatePromo({
        target: 'item_group',
        pick: { name: 'Cases' },
        kind: 'percent',
        value: 20,
      }),
    ).toBe(true)
    expect(
      canSimulatePromo({
        target: 'item_group',
        pick: null,
        kind: 'percent',
        value: 20,
      }),
    ).toBe(false)
    expect(
      canSimulatePromo({
        target: 'ticket',
        pick: null,
        kind: 'amount',
        value: 50,
        minimum: 500,
      }),
    ).toBe(true)
    expect(
      canSimulatePromo({
        target: 'ticket',
        pick: null,
        kind: 'points',
        value: 50,
      }),
    ).toBe(false)
    expect(
      canSimulatePromo({
        target: 'ticket',
        pick: null,
        kind: 'percent',
        value: 150,
      }),
    ).toBe(false)
  })

  it('promoTestPayload maps sheet targets and discount types to doco.fidelidad.api.probar_promocion', () => {
    expect(
      promoTestPayload({
        target: 'item_group',
        pick: { name: 'Accessories' },
        kind: 'percent',
        value: 15,
        minimum: 0,
        title: 'Weekend promo',
      }),
    ).toEqual({
      apply_on: 'Item Group',
      target: 'Accessories',
      discount_type: 'Discount Percentage',
      value: 15,
      min_amount: 0,
      title: 'Weekend promo',
    })
    expect(
      promoTestPayload({
        target: 'ticket',
        pick: null,
        kind: 'amount',
        value: 50,
        minimum: 500,
        title: '',
      }),
    ).toEqual({
      apply_on: 'Transaction',
      target: '',
      discount_type: 'Discount Amount',
      value: 50,
      min_amount: 500,
      title: '',
    })
  })

  it('promoImpactSummary formats low-sample, below-cost, and collision notices', () => {
    const out = promoImpactSummary(
      {
        tickets: 3,
        dias: 90,
        vendido: 1200,
        cuesta: 240,
        alcanza: false,
        abajo: 2,
        choques: [{ nombre: 'Summer 10%', abajo: 1 }],
      },
      'USD',
    )
    expect(out.lowSample).toBe(true)
    expect(out.belowCost).toBe(2)
    expect(out.collisions).toEqual([{ name: 'Summer 10%', below: 1 }])
    expect(out.headline).toContain('90')
    expect(out.headline).toContain('3')
    expect(out.belowCostNote).toContain('2')
  })

  it('capSummary and programSimulationSummary compute percentages and cap exhaustion day', () => {
    const cap = capSummary({ tope: 1000, gastado: 1050, detenido: true }, 'USD')
    expect(cap.active).toBe(true)
    expect(cap.paused).toBe(true)
    expect(cap.percent).toBe(100)

    const off = capSummary({ tope: 0, gastado: 200, detenido: false }, 'USD')
    expect(off.active).toBe(false)
    expect(off.percent).toBe(0)

    const sim = programSimulationSummary(
      {
        cuesta: 2000,
        venta: 100000,
        puntos: 40000,
        parte: 0.02,
        dan_numero: 0.28,
        dia_del_tope: 15,
      },
      1000,
      'USD',
    )
    expect(sim.overCap).toBe(true)
    expect(sim.capDay).toBe(15)
    expect(sim.phoneShare).toBe(28)
    expect(sim.salesShare).toBe('2.0 %')
  })
})

describe('PromoSheet live backtest preview', () => {
  it('calls probar_promocion on whole-ticket draft and renders cost, below-cost, and collision warnings', async () => {
    call.mockResolvedValue({
      tickets: 42,
      dias: 90,
      vendido: 25000,
      cuesta: 2500,
      alcanza: true,
      abajo: 3,
      choques: [{ nombre: 'Outlet 20%', abajo: 2 }],
    })
    const { q } = mount(PromoSheet, {
      open: true,
      currency: 'USD',
      company: 'Test Shop',
    })
    await flush()

    // Pick "The whole ticket" chip so draft is ready without picking an item group
    const ticketChip = [
      ...document.querySelectorAll(
        '[data-testid="fidelidad-promo-sheet"] button',
      ),
    ].find((b) => b.textContent.includes('The whole ticket'))
    expect(ticketChip).toBeTruthy()
    ticketChip.click()
    await flush()
    vi.advanceTimersByTime(350)
    await flush()

    expect(call).toHaveBeenCalledWith(
      'doco.fidelidad.api.probar_promocion',
      expect.objectContaining({ company: 'Test Shop' }),
    )
    expect(q('[data-testid="promo-impact"]')).toBeTruthy()
    expect(q('[data-testid="promo-impact-below"]').textContent).toContain('3')
    expect(q('[data-testid="promo-impact-collision"]').textContent).toContain(
      'Outlet 20%',
    )
  })
})

describe('ProgramaTopeCard', () => {
  const program = {
    collection_factor: 1,
    conversion_factor: 0.03,
  }

  it('shows paused banner when monthly cap is reached and lets managers save or remove cap', async () => {
    call.mockImplementation(async (method, params) => {
      if (method === 'doco.fidelidad.api.como_va_el_programa') {
        return { tope: 1000, gastado: 1050, detenido: true, can_edit: true }
      }
      if (method === 'doco.fidelidad.api.simular_programa') {
        return {
          cuesta: 1500,
          venta: 80000,
          puntos: 50000,
          parte: 0.0188,
          dan_numero: 0.3,
          dia_del_tope: 20,
        }
      }
      if (method === 'doco.fidelidad.api.guardar_tope') {
        return {
          tope: params.tope_al_mes,
          gastado: 1050,
          detenido: params.tope_al_mes > 0 && 1050 >= params.tope_al_mes,
          can_edit: true,
        }
      }
      return {}
    })

    const { q } = mount(ProgramaTopeCard, {
      company: 'Test Shop',
      currency: 'USD',
      program,
    })
    await flush()

    expect(q('[data-testid="fidelidad-tope-detenido"]')).toBeTruthy()
    q('[data-testid="fidelidad-tope-abrir"]').click()
    await flush()

    expect(call).toHaveBeenCalledWith(
      'doco.fidelidad.api.simular_programa',
      expect.objectContaining({ por_punto: 1, vale: 0.03, tope_al_mes: 1000 }),
    )
    expect(q('[data-testid="fidelidad-sim-dia"]').textContent).toContain('20')

    q('[data-testid="fidelidad-tope-quitar"]').click()
    await flush()

    expect(call).toHaveBeenCalledWith(
      'doco.fidelidad.api.guardar_tope',
      expect.objectContaining({ tope_al_mes: 0, company: 'Test Shop' }),
    )
    expect(toast.success).toHaveBeenCalled()
    expect(q('[data-testid="fidelidad-tope-sin"]')).toBeTruthy()
  })

  it('keeps the cap editor read-only when can_edit is false', async () => {
    call.mockImplementation(async (method) => {
      if (method === 'doco.fidelidad.api.como_va_el_programa') {
        return { tope: 0, gastado: 0, detenido: false, can_edit: false }
      }
      return {
        cuesta: 400,
        venta: 50000,
        puntos: 15000,
        parte: 0.008,
        dan_numero: 0.25,
        dia_del_tope: null,
      }
    })

    const { q } = mount(ProgramaTopeCard, {
      company: 'Test Shop',
      currency: 'USD',
      program,
    })
    await flush()

    q('[data-testid="fidelidad-tope-abrir"]').click()
    await flush()

    expect(q('[data-testid="fidelidad-tope-guardar"]')).toBeNull()
    expect(q('[data-testid="fidelidad-sim-tope"]').disabled).toBe(true)
  })
})
