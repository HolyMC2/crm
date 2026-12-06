// «Importar» for any other kind of record: the server (crm.api.importar_datos)
// runs doco's generic import, the one the assistant's preparar_importacion_datos
// uses. These are its endpoints and the pure helpers the screen shows them with.
import { call } from 'frappe-ui'

const CTX = 'ImportarDatos'
const t = (text, replace) =>
  globalThis.window?.__
    ? globalThis.window.__(text, replace, CTX)
    : replace
      ? text.replace(/{(\d+)}/g, (match, index) => replace[index] ?? match)
      : text

export const SKIP = '-'

export function datosApi(method, args = {}) {
  return call(`crm.api.importar_datos.${method}`, args)
}

/** The answers the server reads, {field: column letter or '-'}, from the screen's
 *  choices {column letter: field or ''}. A field taken by two columns keeps the last. */
export function answersOf(choices, review) {
  const out = {}
  const mapped = new Map(
    (review?.columnas || []).map((col) => [col.columna, col.campo]),
  )
  for (const [letter, field] of Object.entries(choices || {})) {
    const before = mapped.get(letter)
    if (field) out[field] = letter
    else if (before) out[before] = SKIP
  }
  return out
}

/** The screen's choices {column letter: field} for a review: every titled column,
 *  its field or ''. */
export function choicesFor(review) {
  const out = {}
  for (const title of review?.titulos || []) out[title.columna] = ''
  for (const col of review?.columnas || []) out[col.columna] = col.campo
  return out
}

/** The field options of a column: «Do not import», then the fields (required first). */
export function fieldOptions(review) {
  return [
    { label: t('Do not import'), value: '' },
    ...(review?.campos || []).map((campo) => ({
      label: campo.obligatorio ? `${campo.etiqueta} *` : campo.etiqueta,
      value: campo.campo,
    })),
  ]
}

/** Why the import button is off, or ''. */
export function blockerOf(review) {
  if (!review) return ''
  if (review.bloqueos?.length) return review.bloqueos[0]
  if (!review.vista || !(review.importables > 0))
    return t('No row of this file can be imported.')
  return ''
}

/** The dry run in one line: «The first 20 rows were tried: 19 fine, 1 would fail». */
export function dryRunLine(ensayo) {
  if (!ensayo) return ''
  if (ensayo.sin_prueba) return t('The rows could not be tried first.')
  const fails = ensayo.fallas?.length || 0
  if (!fails)
    return t(
      'The first {0} rows were tried as you and nothing was saved: all fine.',
      [ensayo.probadas],
    )
  return t(
    'The first {0} rows were tried as you and nothing was saved: {1} fine, {2} would fail.',
    [ensayo.probadas, ensayo.bien, fails],
  )
}

/** The progress of a running import. */
export function progressOf(estado) {
  const total = Number(estado?.total) || 0
  const done =
    (Number(estado?.hechas) || 0) +
    (Number(estado?.sin_cambios) || 0) +
    (Number(estado?.fallidas) || 0)
  return {
    pct: total ? Math.min(100, Math.round((done / total) * 100)) : 0,
    text: total
      ? t('{0} of {1} rows', [
          Math.min(done, total).toLocaleString(),
          total.toLocaleString(),
        ])
      : t('Starting…'),
  }
}

/** Route query for the screen: the doctype a list opened it with. */
export function initialDoctype(query) {
  const value = typeof query?.doctype === 'string' ? query.doctype.trim() : ''
  return value.length <= 140 ? value : ''
}
