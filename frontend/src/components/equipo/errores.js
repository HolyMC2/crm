// Equipo › persona «Errores»: how the person page words the person's
// mistakes (doco.erp_experience.equipo_errores.view). Pure, so it is tested
// without a screen.

function tr(message, replace, context = null) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

// «2 this month · 5 in 90 days», or that there are none.
export function countLine(errores) {
  if (!errores) return ''
  const month = Number(errores.mes) || 0
  const window = Number(errores.en_dias) || 0
  if (!window) return tr('No mistakes in {0} days', [errores.dias], 'Errores')
  return tr(
    '{0} this month · {1} in {2} days',
    [month, window, errores.dias],
    'Errores',
  )
}

// «Recepción 3 · Cobro 1»: what kind they are, most first.
export function kindsLine(errores) {
  return (errores?.por_tipo || []).map((k) => `${k.tipo} ${k.n}`).join(' · ')
}

// A mistake's second line: when, what kind, the document, who noticed.
export function rowLine(row) {
  const parts = [String(row?.fecha || '').slice(0, 10), row?.tipo]
  if (row?.documento?.name) parts.push(row.documento.name)
  if (row?.detectado_por)
    parts.push(tr('noticed by {0}', [row.detectado_por], 'Errores'))
  return parts.filter(Boolean).join(' · ')
}

// The note a sheet sends: what happened is required, the rest optional.
export function noteArgs(user, form) {
  const out = {
    user,
    que_paso: String(form?.que_paso || '').trim(),
    tipo: form?.tipo || 'Otro',
  }
  const doc = String(form?.documento || '').trim()
  if (doc) out.documento = doc
  const cost = Number(form?.costo)
  if (cost > 0) out.costo = cost
  return out
}
