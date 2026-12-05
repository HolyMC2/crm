// «Claves SAT» (Productos › Claves SAT): the SAT product or service key of
// each product group. A product without its own key is invoiced with its
// group's, or with the nearest group above that has one, so the shop sets it
// once per group. The server is the fiscal app's
// (erpnext_mexico_compliance.fiscal.claves_sat): `resumen` lists the groups
// with their key, what they inherit and a suggested key; `buscar` searches the
// SAT catalog; `aplicar` sets the keys picked, all or none, with the key each
// group had when the screen read it. Pure helpers; no state.

export const API = 'erpnext_mexico_compliance.fiscal.claves_sat.'
/** The confidences whose suggestion «Aceptar las sugeridas» takes at once. */
export const SURE = Object.freeze(['alta', 'media'])

/** Lower case without accents, for matching what the worker types. */
export function fold(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

/** Every word typed appears in the group's name, its parent or its key. */
export function matches(row, query) {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = fold(
    [
      row?.grupo,
      row?.padre,
      row?.clave,
      row?.descripcion,
      row?.sugerida?.clave,
      row?.sugerida?.descripcion,
    ]
      .filter(Boolean)
      .join(' '),
  )
  return words.every((word) => hay.includes(word))
}

/** A group still needs a key: products without one and no key of its own. */
export function needsKey(row) {
  return Boolean(row && row.faltan > 0 && !row.clave)
}

/**
 * The rows on screen: «faltan» keeps the groups that still need a key (and
 * those with a pick waiting, so a pick never vanishes from under the thumb);
 * '' is every group. Then the search.
 */
export function visibleRows(grupos, view, query, picks = {}) {
  return (Array.isArray(grupos) ? grupos : []).filter(
    (row) =>
      (view !== 'faltan' || needsKey(row) || row.grupo in picks) &&
      matches(row, query),
  )
}

/**
 * What a row shows as its key: the one picked here (`elegida`, `quitar` when
 * the pick clears it), its own (`propia`), a clear suggestion (`sugerida`,
 * confidence alta or media), the inherited one (`heredada`) or none (`sin`).
 */
export function rowKey(row, picks = {}) {
  if (row && row.grupo in picks) {
    const pick = picks[row.grupo]
    return pick?.clave
      ? { kind: 'elegida', clave: pick.clave, descripcion: pick.descripcion }
      : { kind: 'quitar', clave: null, descripcion: null }
  }
  if (row?.clave)
    return { kind: 'propia', clave: row.clave, descripcion: row.descripcion }
  // A suggestion the server is unsure of stays in the sheet, never on the row.
  if (row?.sugerida?.clave && SURE.includes(row.sugerida.confianza))
    return {
      kind: 'sugerida',
      clave: row.sugerida.clave,
      descripcion: row.sugerida.descripcion,
      confianza: row.sugerida.confianza,
    }
  if (row?.heredada?.clave)
    return {
      kind: 'heredada',
      clave: row.heredada.clave,
      descripcion: row.heredada.descripcion,
      de: row.heredada.de,
    }
  return { kind: 'sin', clave: null, descripcion: null }
}

/** The groups whose clear suggestion «Aceptar las sugeridas» would pick. */
export function acceptable(rows, picks = {}) {
  return (Array.isArray(rows) ? rows : []).filter(
    (row) =>
      needsKey(row) &&
      !(row.grupo in picks) &&
      row.sugerida?.clave &&
      SURE.includes(row.sugerida.confianza),
  )
}

/** `picks` with each row's suggestion added. */
export function withSuggestions(picks, rows) {
  const out = { ...picks }
  for (const row of rows || []) {
    out[row.grupo] = {
      clave: row.sugerida.clave,
      descripcion: row.sugerida.descripcion,
    }
  }
  return out
}

/** `picks` without one group's pick. */
export function withoutPick(picks, grupo) {
  const out = { ...picks }
  delete out[grupo]
  return out
}

/**
 * What `aplicar` takes: one change per pick that differs from the group's own
 * key, with that key as `antes` so a change made since is refused.
 */
export function changes(picks, grupos) {
  const byName = new Map((grupos || []).map((row) => [row.grupo, row]))
  const out = []
  for (const [grupo, pick] of Object.entries(picks || {})) {
    const row = byName.get(grupo)
    if (!row) continue
    const clave = pick?.clave || ''
    if (clave === (row.clave || '')) continue
    out.push({ grupo, clave, antes: row.clave || null })
  }
  return out
}

/** Products with a key (own or by group) out of all those for sale. */
export function coverage(cobertura) {
  const total = Number(cobertura?.total) || 0
  const done =
    (Number(cobertura?.propia) || 0) + (Number(cobertura?.por_grupo) || 0)
  return { done, total, share: total ? Math.min(1, done / total) : 0 }
}

/** «Segura», «Probable» or «Revísala» for a suggestion's confidence. */
export function confidenceLabel(confianza, t = (text) => text) {
  if (confianza === 'alta') return t('Sure')
  if (confianza === 'media') return t('Likely')
  return t('Check it')
}

export function confidenceTone(confianza) {
  return confianza === 'alta'
    ? 'success'
    : confianza === 'media'
      ? 'info'
      : 'warning'
}
