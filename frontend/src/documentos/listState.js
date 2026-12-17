// List state lives in the URL (chip, search, sort, «Filtros», a connection scope),
// so the way back from a record keeps it; the scroll position lives in session
// memory under the list's full path (purged on logout with the other muelle: keys).

const SCROLL_PREFIX = 'muelle:documentos:scroll:'

function text(value) {
  return typeof value === 'string' ? value : ''
}

/** Query → state. `chip` is null when the URL names none (the profile's default applies). */
export function readListQuery(query = {}) {
  const filters = {}
  for (const [key, value] of Object.entries(query)) {
    if (key.startsWith('f_') && typeof value === 'string' && value)
      filters[key.slice(2)] = value
  }
  let scope = null
  if (typeof query.de === 'string' && query.de) {
    try {
      const parsed = JSON.parse(query.de)
      if (Array.isArray(parsed)) scope = parsed
    } catch {
      scope = null
    }
  }
  return {
    chip: typeof query.estado === 'string' ? query.estado : null,
    search: text(query.q),
    sort: text(query.orden),
    filters,
    scope,
    scopeLabel: text(query.de_label),
  }
}

/** State → query; the profile's default chip stays out of the URL. */
export function writeListQuery(state, { defaultChip = '' } = {}) {
  const query = {}
  if (
    state.chip !== null &&
    state.chip !== undefined &&
    state.chip !== defaultChip
  )
    query.estado = state.chip
  if (state.search?.trim()) query.q = state.search.trim()
  if (state.sort) query.orden = state.sort
  for (const [key, value] of Object.entries(state.filters || {}))
    if (value) query[`f_${key}`] = value
  if (state.scope?.length) {
    query.de = JSON.stringify(state.scope)
    if (state.scopeLabel) query.de_label = state.scopeLabel
  }
  return query
}

// «Fechas» in the «Filtros» sheet: presets a worker says, never a date input.
export const PERIODS = Object.freeze([
  { value: 'hoy', label: 'Hoy' },
  { value: '7-dias', label: 'Últimos 7 días' },
  { value: 'mes', label: 'Este mes' },
  { value: 'mes-pasado', label: 'El mes pasado' },
  { value: 'anio', label: 'Este año' },
])

function isoDay(date) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** A period preset as [from, to] calendar days (local), or null when unknown. */
export function periodRange(value, now = new Date()) {
  const y = now.getFullYear()
  const m = now.getMonth()
  const today = new Date(y, m, now.getDate())
  switch (value) {
    case 'hoy':
      return [isoDay(today), isoDay(today)]
    case '7-dias':
      return [isoDay(new Date(y, m, now.getDate() - 6)), isoDay(today)]
    case 'mes':
      return [isoDay(new Date(y, m, 1)), isoDay(new Date(y, m + 1, 0))]
    case 'mes-pasado':
      return [isoDay(new Date(y, m - 1, 1)), isoDay(new Date(y, m, 0))]
    case 'anio':
      return [isoDay(new Date(y, 0, 1)), isoDay(new Date(y, 11, 31))]
    default:
      return null
  }
}

/** The options a «Filtros» field offers: its own, or the period presets. */
export function filterOptions(field) {
  if (field?.kind === 'period') return field.options || PERIODS
  return field?.options || []
}

/** One «Filtros» value as server filters. */
export function fieldFilters(field, key, value, now = new Date()) {
  if (!value) return []
  if (typeof field?.filters === 'function') return field.filters(value) || []
  if (field?.kind === 'period') {
    const range = periodRange(value, now)
    return range ? [[field.field || key, 'between', range]] : []
  }
  return [[key, '=', value]]
}

/** The status chip narrowing this list: searching drops an implicit default chip so exact IDs and closed records still turn up. */
export function effectiveChip(profile, state) {
  const implicit = state?.chip === null || state?.chip === undefined
  if (implicit && state?.search?.trim()) return ''
  return state?.chip ?? profile?.defaultChip ?? ''
}

/** The server filters: base list filters, the chip's, «Filtros» and the connection scope. */
export function listFilters(profile, state, now = new Date()) {
  const out = [...(profile.filters || [])]
  const chipValue = effectiveChip(profile, state)
  const chip = (profile.chips || []).find((c) => c.value === chipValue)
  if (chip?.filters) out.push(...chip.filters)
  const fields = profile.filterFields || []
  for (const [key, value] of Object.entries(state.filters || {}))
    out.push(
      ...fieldFilters(
        fields.find((f) => f.fieldname === key),
        key,
        value,
        now,
      ),
    )
  if (state.scope?.length) out.push(...state.scope)
  return out
}

/** Chip counts: each chip's filters plus everything but the chip. */
export function chipCountFilters(profile, state) {
  const rest = listFilters(profile, { ...state, chip: '__none__' })
  const out = {}
  for (const chip of profile.chips || [])
    out[chip.value || 'todos'] = [...rest, ...(chip.filters || [])]
  return out
}

export function rememberScroll(path, top, count) {
  try {
    sessionStorage.setItem(SCROLL_PREFIX + path, JSON.stringify({ top, count }))
  } catch {
    /* private mode: no memory */
  }
}

export function recallScroll(path) {
  try {
    const saved = JSON.parse(
      sessionStorage.getItem(SCROLL_PREFIX + path) || 'null',
    )
    return saved && Number.isFinite(saved.top) ? saved : null
  } catch {
    return null
  }
}
