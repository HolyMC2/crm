// Proyectos › Rentabilidad: the page's words and views, without a browser.
// The server is doco.workspaces.proyectos_rentabilidad.
import { formatMoney } from '@/utils/display'
import { formatNumber } from '@/utils/tenantFormat'

/** The last answer of this session, painted at once on the way back. */
export const kept = { data: null }

export function hours(value) {
  return `${formatNumber(Number(value || 0), { maximumFractionDigits: 2 })} h`
}
export function percent(value) {
  return `${formatNumber(Number(value || 0), { maximumFractionDigits: 1 })} %`
}

/** Hours, invoices or costs on it: a project with none has nothing to judge. */
export function moved(project) {
  return Boolean(
    project.logged_hours ||
      project.billed_revenue ||
      project.actual_cost ||
      project.unbilled_hours,
  )
}

export const VISTAS = {
  '': () => true,
  facturar: (project) => project.unbilled_hours > 0,
  excedidos: (project) => project.health === 'excedido',
  riesgo: (project) => project.health === 'en_riesgo',
  activos: (project) => project.is_active,
  quietos: (project) => !moved(project),
}

export function chips(projects, on = '') {
  const labels = {
    '': __('All projects', null, 'Ventas recurrentes'),
    facturar: __('To invoice', null, 'Ventas recurrentes'),
    excedidos: __('Over budget', null, 'Ventas recurrentes'),
    riesgo: __('At risk', null, 'Ventas recurrentes'),
    activos: __('Open projects', null, 'Ventas recurrentes'),
    quietos: __('No movement', null, 'Ventas recurrentes'),
  }
  return Object.entries(VISTAS)
    .map(([value, holds]) => ({
      value,
      label: labels[value],
      count: projects.filter(holds).length,
    }))
    .filter((chip) => !chip.value || chip.count || chip.value === on)
}

/** Hours to invoice first, then what loses money, and last what has not moved. */
export function ordered(projects = []) {
  const rank = (p) =>
    p.unbilled_hours > 0
      ? 0
      : p.health === 'excedido'
        ? 1
        : p.health === 'en_riesgo'
          ? 2
          : moved(p)
            ? 3
            : 4
  return [...projects].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (b.unbilled_amount || 0) - (a.unbilled_amount || 0) ||
      String(a.project_name).localeCompare(String(b.project_name)),
  )
}

/** What the row says about the project: { text, tone }. */
export function stateLine(project, currency) {
  if (project.unbilled_hours > 0)
    return {
      tone: 'warning',
      text: project.unbilled_amount
        ? __(
            '{0} to invoice, {1}',
            [
              hours(project.unbilled_hours),
              formatMoney(project.unbilled_amount, currency),
            ],
            'Ventas recurrentes',
          )
        : __(
            '{0} to invoice',
            [hours(project.unbilled_hours)],
            'Ventas recurrentes',
          ),
    }
  if (project.health === 'excedido')
    return {
      tone: 'danger',
      text:
        project.budget_utilization_pct > 100
          ? __(
              '{0} of its budget spent',
              [percent(project.budget_utilization_pct)],
              'Ventas recurrentes',
            )
          : __('It costs more than it brings', null, 'Ventas recurrentes'),
    }
  if (project.health === 'en_riesgo')
    return {
      tone: 'warning',
      text:
        project.budget_utilization_pct >= 80
          ? __(
              '{0} of its budget spent',
              [percent(project.budget_utilization_pct)],
              'Ventas recurrentes',
            )
          : __('Little margin', null, 'Ventas recurrentes'),
    }
  if (!moved(project))
    return {
      tone: '',
      text: __('No hours or invoices yet', null, 'Ventas recurrentes'),
    }
  return {
    tone: '',
    text: project.is_active
      ? __('On track', null, 'Ventas recurrentes')
      : project.status_label,
  }
}

export const INK = {
  danger: 'text-ink-red-7',
  warning: 'text-ink-amber-8',
  success: 'text-ink-green-8',
}
export function marginTone(project) {
  if (!project.billed_revenue) return 'neutral'
  if (project.gross_margin_pct < 0) return 'danger'
  return project.gross_margin_pct < 15 ? 'warning' : 'success'
}
