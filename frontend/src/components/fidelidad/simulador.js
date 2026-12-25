// Pure formatters and payload builders for promotion backtesting and monthly
// points-program budgeting (doco.fidelidad.api: probar_promocion,
// simular_programa, como_va_el_programa, guardar_tope).
import { formatMoney } from '@/utils/display'
import { tenantCurrency } from '@/utils/tenantFormat'

export const SIM_CTX = 'FidelidadSimulador'

const money = (value, currency) =>
  formatMoney(Number(value) || 0, currency, {
    decimals: Number.isInteger(Number(value)) ? 0 : 2,
  })

/** Whether a PromoSheet draft has enough information to backtest against past tickets. */
export function canSimulatePromo(draft) {
  if (!draft || draft.kind === 'points') return false
  if (draft.target !== 'ticket' && !draft.pick?.name) return false
  const value = Number(draft.value) || 0
  if (value <= 0) return false
  if (draft.kind === 'percent' && value > 100) return false
  return true
}

/** Payload for doco.fidelidad.api.probar_promocion from PromoSheet's draft. */
export function promoTestPayload(draft) {
  const ticket = draft.target === 'ticket'
  return {
    apply_on: ticket
      ? 'Transaction'
      : draft.target === 'item'
        ? 'Item Code'
        : 'Item Group',
    target: ticket ? '' : draft.pick?.name || '',
    discount_type:
      draft.kind === 'amount' ? 'Discount Amount' : 'Discount Percentage',
    value: Number(draft.value) || 0,
    min_amount: ticket ? Number(draft.minimum) || 0 : 0,
    title: (draft.title || '').trim(),
  }
}

/** Human summary of probar_promocion's result over past tickets. */
export function promoImpactSummary(result, currency = tenantCurrency()) {
  if (!result) return null
  const tickets = Number(result.tickets) || 0
  const days = Number(result.dias) || 90
  const sold = money(result.vendido || 0, currency)
  const cost = money(result.cuesta || 0, currency)
  const below = Number(result.abajo) || 0
  const unknownCost = Number(result.sin_costo) || 0
  const collisions = Array.isArray(result.choques) ? result.choques : []
  return {
    tickets,
    days,
    sold,
    cost,
    lowSample: !result.alcanza,
    belowCost: below,
    unknownCost,
    collisions: collisions.map((c) => ({
      name: c.nombre || '',
      below: Number(c.abajo) || 0,
    })),
    headline:
      tickets === 1
        ? __(
            'In the last {0} days, 1 ticket would have used it ({1} in sales, {2} off).',
            [days, sold, cost],
            SIM_CTX,
          )
        : __(
            'In the last {0} days, {1} tickets would have used it ({2} in sales, {3} off).',
            [days, tickets, sold, cost],
            SIM_CTX,
          ),
    lowSampleNote: __(
      'Too few past tickets match to estimate the real cost.',
      null,
      SIM_CTX,
    ),
    belowCostNote:
      below === 1
        ? __('1 sold line would fall below its cost.', null, SIM_CTX)
        : __('{0} sold lines would fall below their cost.', [below], SIM_CTX),
  }
}

/** Monthly budget status summary from como_va_el_programa. */
export function capSummary(status, currency = tenantCurrency()) {
  if (!status) return null
  const cap = Math.max(0, Number(status.tope) || 0)
  const spent = Math.max(0, Number(status.gastado) || 0)
  const percent = cap > 0 ? Math.min(100, Math.round((spent / cap) * 100)) : 0
  return {
    active: cap > 0,
    paused: Boolean(status.detenido),
    cap,
    spent,
    percent,
    capLabel: money(cap, currency),
    spentLabel: money(spent, currency),
  }
}

/** Simulation summary from simular_programa. */
export function programSimulationSummary(
  result,
  cap,
  currency = tenantCurrency(),
) {
  if (!result) return null
  const monthlyCost = Number(result.cuesta) || 0
  const monthlySales = Number(result.venta) || 0
  const salesShare = ((Number(result.parte) || 0) * 100).toFixed(1)
  const phoneShare = Math.round((Number(result.dan_numero) || 0) * 100)
  const day = result.dia_del_tope ? Number(result.dia_del_tope) : null
  return {
    costLabel: money(monthlyCost, currency),
    salesLabel: money(monthlySales, currency),
    points: Math.round(Number(result.puntos) || 0),
    salesShare: `${salesShare} %`,
    phoneShare,
    capDay: day,
    capLabel: cap > 0 ? money(cap, currency) : '',
    overCap: Boolean(day && cap > 0),
  }
}
