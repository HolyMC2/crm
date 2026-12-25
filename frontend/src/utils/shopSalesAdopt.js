/** Pure helpers for the shop sales pipeline adoption & batched backfill card. */

export const SHOP_SALES_STAGES = [
  'Nuevo',
  'Contactado',
  'Cotizado',
  'Negociación',
  'Ganado',
  'Perdido',
]

export function emptyReceipt() {
  return {
    moved: 0,
    batches: 0,
    skipped_blocked: 0,
    remaining: 0,
    done: false,
    at: '',
    to_stage: {},
    blocked: [],
  }
}

/** Merge one server batch response into the running receipt totals. */
export function mergeBatchReceipt(current, batch) {
  const prev = current || emptyReceipt()
  const toStage = { ...(prev.to_stage || {}) }
  for (const [stage, count] of Object.entries(batch?.to_stage || {})) {
    const n = Number(count) || 0
    if (n > 0) toStage[stage] = (toStage[stage] || 0) + n
  }
  const moved = (prev.moved || 0) + (Number(batch?.moved) || 0)
  const remaining = Math.max(0, Number(batch?.remaining) || 0)
  return {
    moved,
    batches: (prev.batches || 0) + 1,
    skipped_blocked: Number(batch?.skipped_blocked) || 0,
    remaining,
    done: Boolean(batch?.done) || remaining === 0,
    at: batch?.at || prev.at || '',
    to_stage: toStage,
    blocked: Array.isArray(batch?.blocked) ? batch.blocked : prev.blocked || [],
  }
}

/** Sample deal labels for one mapping row (deal_name, falling back to name). */
export function sampleLabels(mapping, max = 3) {
  const rows = Array.isArray(mapping?.samples) ? mapping.samples : []
  return rows
    .slice(0, max)
    .map((item) => item?.deal_name || item?.name || '')
    .filter(Boolean)
}

/** True when a refusal came from a stage conflict that can be fixed in Deal Status. */
export function isStageConflictMessage(text) {
  const value = String(text || '').toLowerCase()
  return (
    value.includes('outcome') ||
    value.includes('resultado') ||
    value.includes('rename it') ||
    value.includes('cámbiale el nombre')
  )
}
