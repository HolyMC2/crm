// Declarative automation rules («Cuando -> Si -> Haz») API and pure view helpers.
// Backend lives in doco/docoutils/assistant/automation/disparadores_api.py.
import { call } from 'frappe-ui'
import { errorText } from '@/components/documentos/avisame'
import {
  formatCurrency,
  formatLocaleDate,
  formatLocaleDateTime,
  tenantCurrency,
} from '@/utils/tenantFormat'

const API = 'doco.docoutils.assistant.automation.disparadores_api'

export const MODE_APPROVAL_CARD = 'Proponer tarjeta'
export const MODE_AUTO = 'Ejecutar automático'
export const DEFAULT_DAILY_CAP = 10
export const MIN_DAILY_CAP = 1
export const MAX_DAILY_CAP = 200

export const listRules = () => call(`${API}.list_rules`)
export const ruleRecipes = () => call(`${API}.recipes`)
export const ruleCatalogOptions = () => call(`${API}.catalog_options`)
export const dryRunRule = (spec, days = 7) =>
  call(`${API}.dry_run_rule`, {
    spec: typeof spec === 'string' ? spec : JSON.stringify(spec),
    days,
  })
export const saveRule = (spec) =>
  call(`${API}.save_rule`, {
    spec: typeof spec === 'string' ? spec : JSON.stringify(spec),
  })
export const toggleRule = (name, active) =>
  call(`${API}.toggle_rule`, { name, active: active ? 1 : 0 })
export const ruleHistory = (name, limit = 30) =>
  call(`${API}.rule_history`, { name, limit })

export { errorText }

export function clampDailyCap(value) {
  const n = Number(value)
  if (
    !Number.isFinite(n) ||
    value === '' ||
    value === null ||
    value === undefined
  )
    return DEFAULT_DAILY_CAP
  const rounded = Math.round(n)
  if (rounded < MIN_DAILY_CAP) return MIN_DAILY_CAP
  if (rounded > MAX_DAILY_CAP) return MAX_DAILY_CAP
  return rounded
}

export function actionMetaFor(tool, catalog) {
  const list = catalog?.actions || []
  return list.find((item) => item.tool === tool) || null
}

export function eventMetaFor(eventKey, catalog) {
  const list = catalog?.events || []
  return list.find((item) => item.key === eventKey) || null
}

export function hasMoneyOrOutboundAction(actions, catalog) {
  if (!Array.isArray(actions) || !actions.length) return false
  return actions.some((action) => {
    const meta = actionMetaFor(action?.tool, catalog)
    if (meta) return Boolean(meta.money_or_outbound)
    return [
      'enviar_webhook',
      'enviar_whatsapp',
      'solicitar_compra',
      'registrar_cobro',
      'editar_campos',
    ].includes(action?.tool)
  })
}

export function effectiveExecutionMode(draft, catalog) {
  const moneyOrOutbound = hasMoneyOrOutboundAction(draft?.acciones, catalog)
  const cap = clampDailyCap(draft?.tope_diario)
  if (moneyOrOutbound) {
    if (
      draft?.modo_ejecucion === MODE_AUTO &&
      Boolean(draft?.confirm_auto) &&
      cap >= MIN_DAILY_CAP &&
      cap <= MAX_DAILY_CAP
    ) {
      return MODE_AUTO
    }
    return MODE_APPROVAL_CARD
  }
  return draft?.modo_ejecucion === MODE_APPROVAL_CARD
    ? MODE_APPROVAL_CARD
    : MODE_AUTO
}

export function buildRuleDraft(source = null, catalog = null) {
  const firstEvent = catalog?.events?.[0]?.key || 'sale.completed'
  const firstAction = catalog?.actions?.[0]?.tool || 'avisar_equipo'
  const base = source || {}
  const condiciones = Array.isArray(base.condiciones)
    ? base.condiciones.map((c) => ({
        field: c?.field || '',
        op: c?.op || '>',
        value: c?.value ?? '',
      }))
    : []
  const acciones =
    Array.isArray(base.acciones) && base.acciones.length
      ? base.acciones.map((a) => ({
          tool: a?.tool || firstAction,
          params: { ...(a?.params || {}) },
        }))
      : [{ tool: firstAction, params: { mensaje: '' } }]
  const moneyOrOutbound = hasMoneyOrOutboundAction(acciones, catalog)
  const mode =
    base.modo_ejecucion === MODE_AUTO ||
    base.modo_ejecucion === MODE_APPROVAL_CARD
      ? base.modo_ejecucion
      : moneyOrOutbound
        ? MODE_APPROVAL_CARD
        : MODE_AUTO
  return {
    name: base.name || null,
    recipe: base.recipe || base.key || 'regla_personalizada',
    label: base.label || base.title || '',
    evento_clave: base.evento_clave || firstEvent,
    condiciones,
    acciones,
    modo_ejecucion: mode,
    confirm_auto: Boolean(moneyOrOutbound && mode === MODE_AUTO),
    tope_diario: clampDailyCap(base.tope_diario),
    enabled: base.enabled !== undefined ? Boolean(base.enabled) : true,
  }
}

export function serializeRuleSpec(draft, catalog = null) {
  const cleanConditions = (draft?.condiciones || [])
    .filter((c) => c && c.field && c.op)
    .map((c) => ({
      field: String(c.field).trim(),
      op: String(c.op).trim(),
      value: c.op === 'empty' || c.op === 'not_empty' ? null : c.value ?? '',
    }))
  const cleanActions = (draft?.acciones || [])
    .filter((a) => a && a.tool)
    .map((a) => ({
      tool: String(a.tool).trim(),
      params: { ...(a.params || {}) },
    }))
  const mode = effectiveExecutionMode(draft, catalog)
  return {
    name: draft?.name || undefined,
    recipe: draft?.recipe || 'regla_personalizada',
    label: String(draft?.label || '').trim(),
    evento_clave: String(draft?.evento_clave || '').trim(),
    condiciones: cleanConditions,
    acciones: cleanActions,
    modo_ejecucion: mode,
    confirm_auto: Boolean(draft?.confirm_auto && mode === MODE_AUTO),
    tope_diario: clampDailyCap(draft?.tope_diario),
    enabled: draft?.enabled !== false ? 1 : 0,
  }
}

export function dryRunSummaryText(matchCount, translate = (s) => s) {
  const count = Number(matchCount || 0)
  if (count <= 0) return translate('Would not have fired this week')
  if (count === 1) return translate('Would have fired 1 time this week')
  return translate('Would have fired {0} times this week', [count])
}

export function formatSampleAmount(amount, currency = '') {
  if (amount === null || amount === undefined || amount === '') return ''
  const code = currency || tenantCurrency()
  return formatCurrency(amount, code)
}

export function formatSampleDate(value) {
  if (!value) return ''
  return formatLocaleDate(value)
}

export function formatHistoryDateTime(value) {
  if (!value) return ''
  return formatLocaleDateTime(value)
}

export function historyStatusMeta(status, translate = (s) => s) {
  const key = String(status || '').toLowerCase()
  if (key === 'aplicada')
    return {
      label: translate('Applied', null, 'Disparadores'),
      tone: 'success',
    }
  if (key === 'tarjeta_propuesta')
    return { label: translate('Card proposed'), tone: 'warning' }
  if (key === 'tope_diario')
    return { label: translate('Daily cap reached'), tone: 'neutral' }
  if (key === 'permiso_denegado')
    return { label: translate('Permission denied'), tone: 'danger' }
  if (key === 'error') return { label: translate('Error'), tone: 'danger' }
  return {
    label: translate('Recorded', null, 'Disparadores'),
    tone: 'neutral',
  }
}

export function ruleConditionSummary(rule, catalog, translate = (s) => s) {
  const list = rule?.condiciones || []
  if (!list.length) return translate('Always when it happens')
  const ev = eventMetaFor(rule?.evento_clave, catalog)
  const fields = ev?.fields || []
  const ops = catalog?.operators || []
  return list
    .map((c) => {
      const fLabel = fields.find((f) => f.key === c.field)?.label || c.field
      const oLabel = ops.find((o) => o.value === c.op)?.label || c.op
      if (c.op === 'empty' || c.op === 'not_empty') return `${fLabel} ${oLabel}`
      return `${fLabel} ${oLabel} ${c.value}`
    })
    .join(' · ')
}

export function ruleActionSummary(rule, catalog) {
  const list = rule?.acciones || []
  return list
    .map((a) => actionMetaFor(a.tool, catalog)?.label || a.tool)
    .join(' · ')
}
