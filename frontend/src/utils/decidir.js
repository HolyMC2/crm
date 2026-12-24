// «Por decidir» (/crm/decidir): the deck and the list of every choice that
// waits for the person, over doco's door (doco.pendientes.mesa). Pure
// helpers shared by the page, the sheets and their tests: what a swipe, a
// key or a button calls, the deck's filters in the URL, the view and sort
// each device remembers, the «Después» presets.
import {
  cardView,
  needsSheet,
  refusalState,
  sortCards,
  swipeMap,
} from '@/vendor/muelle-shell/contracts'
import { callError } from '@/utils/contactos'
import { errorText } from '@/utils/errorText'

const t = (text, replace) =>
  globalThis.window?.__
    ? globalThis.window.__(text, replace)
    : replace
      ? text.replace(/{(\d+)}/g, (match, index) => replace[index] ?? match)
      : text

export const MESA = 'doco.pendientes.mesa'
export const VIEWS = Object.freeze(['mazo', 'lista'])
export const SORTS = Object.freeze(['vence', 'dinero', 'viejo'])
// the conversation's own cards (doco mesa.PERSONAL): decided by their person, never passed
export const PERSONAL = Object.freeze([
  'asistente',
  'hallazgo',
  'accion',
  'decisiones',
])
const AREA = /^[a-z_]{1,30}$/
const KIND = /^[a-z][a-z0-9_.-]{0,39}$/

export function areaLabel(key) {
  return (
    {
      dinero: t('Money'),
      entradas: t('Inbound'),
      ventas: t('Sales'),
      clientes: t('Customers'),
      inventario: t('Inventory and purchases'),
      operacion: t('Operations'),
      taller: t('Workshop'),
      personal: t('People'),
      conexiones: t('Connections'),
    }[key] || key
  )
}

export function sortLabel(sort) {
  return (
    {
      vence: t('Due first'),
      dinero: t('Money at stake'),
      viejo: t('Oldest'),
    }[sort] || ''
  )
}

/** URL is state: the filters (area, kind) and the view; unknown values fall back. */
export function stateFrom(query = {}, remembered = {}) {
  const text = (v) => (typeof v === 'string' ? v.trim() : '')
  const view = VIEWS.includes(text(query.vista))
    ? text(query.vista)
    : VIEWS.includes(remembered.view)
      ? remembered.view
      : 'mazo'
  const sort = SORTS.includes(text(query.orden))
    ? text(query.orden)
    : SORTS.includes(remembered.sort)
      ? remembered.sort
      : 'vence'
  return {
    view,
    sort,
    area: AREA.test(text(query.area)) ? text(query.area) : '',
    kind: KIND.test(text(query.kind)) ? text(query.kind) : '',
  }
}

export function toQuery(state) {
  const query = {}
  if (state.area) query.area = state.area
  if (state.kind) query.kind = state.kind
  if (state.view && state.view !== 'mazo') query.vista = state.view
  if (state.sort && state.sort !== 'vence') query.orden = state.sort
  return query
}

// The person's last view and sort, per device (not a tenant setting).
const MEMORY = 'muelle.decidir'
export function remembered(storage = globalThis.localStorage) {
  try {
    const value = JSON.parse(storage?.getItem(MEMORY) || '{}')
    return value && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}
export function remember(state, storage = globalThis.localStorage) {
  try {
    storage?.setItem(
      MEMORY,
      JSON.stringify({ view: state.view, sort: state.sort }),
    )
  } catch {
    // private mode: the default view next time
  }
}

/** The chip rows: «Todas», then the areas, then the kinds, each with its count. */
export function chipRows(rows = [], kinds = []) {
  const areas = new Map()
  const byKind = new Map()
  for (const row of rows) {
    const area = row.card?.area
    if (area) areas.set(area, (areas.get(area) || 0) + 1)
    byKind.set(row.kind, (byKind.get(row.kind) || 0) + 1)
  }
  const labelOf = new Map((kinds || []).map((k) => [k.key, k.label || k.key]))
  return [
    { value: '', label: t('All'), count: rows.length },
    ...[...areas].map(([key, count]) => ({
      value: `area:${key}`,
      label: areaLabel(key),
      count,
    })),
    ...[...byKind]
      .filter(([, count]) => count)
      .map(([key, count]) => ({
        value: `kind:${key}`,
        label: labelOf.get(key) || key,
        count,
      })),
  ]
}

export function chipValue(state) {
  if (state.area) return `area:${state.area}`
  if (state.kind) return `kind:${state.kind}`
  return ''
}

export function fromChip(value) {
  const [what, key] = String(value || '').split(':')
  return { area: what === 'area' ? key : '', kind: what === 'kind' ? key : '' }
}

/** The deck's cards from the door's rows, filtered and in the person's order. */
export function deckCards(rows = [], state = {}) {
  const views = rows
    .filter((row) => row?.card)
    .filter((row) => !state.area || row.card.area === state.area)
    .filter((row) => !state.kind || row.kind === state.kind)
    .map((row) => ({ ...cardView(row, t), row }))
  return sortCards(views, state.sort || 'vence')
}

/** What a direction asks of the card: 'fly' (it leaves, then decides), 'open' (a sheet) or nothing. */
export function allowedOf(view, { busy = false } = {}) {
  if (!view || busy) return {}
  const map = swipeMap(view)
  return {
    right: map.right ? (needsSheet(map.right) ? 'open' : 'fly') : '',
    left: map.left ? (needsSheet(map.left) ? 'open' : 'fly') : '',
    up: map.up ? 'open' : '',
    down: map.down ? 'open' : '',
  }
}

/** What a swipe, a key or a button calls on the door: { call: 'decidir', option }       decide now { sheet: 'reason', option }       write why first (needs: reason) { open: url }                     the option is decided on its screen (date, person, password) { sheet: 'edit' | 'later' | 'pass' | 'note' } { call: 'undo' }, { next: true }, null */
export function intentOf(action, view, option = null) {
  if (!view) return null
  const map = swipeMap(view)
  const decide = (o) => {
    if (!o) return null
    if (o.needs === 'reason') return { sheet: 'reason', option: o.key }
    if (o.needs) return view.url ? { open: view.url } : null
    return { call: 'decidir', option: o.key }
  }
  switch (action) {
    case 'right':
    case 'yes':
      return map.right ? decide(option || map.right) : null
    case 'left':
    case 'no':
      return map.left ? decide(map.left) : null
    case 'up':
    case 'edit':
      return map.up ? { sheet: 'edit' } : null
    case 'down':
    case 'later':
      return map.down ? { sheet: 'later' } : null
    case 'pass':
      return passable(view) ? { sheet: 'pass' } : null
    case 'note':
      return map.right ? { sheet: 'note' } : null
    case 'undo':
      return { call: 'undo' }
    case 'next':
      return { next: true }
    default:
      return null
  }
}

/** «Pasar a»: only cards of a record someone else can be asked about. */
export function passable(view) {
  return Boolean(
    view && view.act && !view.guard && !PERSONAL.includes(view.source),
  )
}

// → ← ↑ ↓ Space X Z P D N ⌘↵: what each key does on the card on top
const KEYS = {
  ArrowRight: 'yes',
  ArrowLeft: 'no',
  ArrowUp: 'edit',
  ArrowDown: 'later',
  ' ': 'next',
  x: 'no',
  z: 'undo',
  p: 'pass',
  d: 'later',
  n: 'note',
}
export function keyAction(event) {
  if (!event || event.altKey) return null
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') return 'yes'
  if (event.metaKey || event.ctrlKey) return null
  const key = event.key?.length === 1 ? event.key.toLowerCase() : event.key
  return KEYS[key] || null
}

/** «Después»: in an hour, tomorrow at the person's round hour, Monday 9:00, or a date. */
export function laterPresets(now = new Date()) {
  const hour = new Date(now.getTime() + 60 * 60 * 1000)
  const monday = new Date(now)
  monday.setDate(now.getDate() + ((8 - now.getDay()) % 7 || 7))
  monday.setHours(9, 0, 0, 0)
  return [
    { key: 'hora', label: t('In an hour'), hasta: stamp(hour) },
    { key: 'manana', label: t('Tomorrow'), hasta: 'manana' },
    { key: 'lunes', label: t('Monday'), hasta: stamp(monday) },
  ]
}

/** A local date-time as doco reads it (the site's own clock): «2026-12-07 18:00:00». */
export function stamp(date) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}:00`
}

let seq = 0
export function requestId() {
  seq += 1
  const random =
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
  return `mesa-${seq}-${random}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)
}

/** The decision a tap sends: the card as shown, so a changed card is refused. */
export function decidirArgs(view, option, { nota = '', cambios = null } = {}) {
  return {
    card: view.id,
    opcion: option,
    nota,
    huella: view.snapshot || '',
    request_id: requestId(),
    ...(cambios && Object.keys(cambios).length ? { cambios } : {}),
  }
}

/** A refusal of the door, read: changed (with the card as it is now), settled elsewhere, or why. */
export function refusalOf(error) {
  const message = errorText(error, t('It was not applied. Try again.'))
  const state = refusalState(message)
  return {
    state: state || 'bloqueada',
    message,
    row: error?.tarjeta || null,
  }
}

/** Same request as frappe-ui's call, keeping the refused card (`tarjeta`) a «Cambió» needs. */
export async function mesaApi(method, args = {}) {
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Frappe-Site-Name': window.location.hostname,
  }
  if (window.csrf_token && window.csrf_token !== '{{ csrf_token }}')
    headers['X-Frappe-CSRF-Token'] = window.csrf_token
  const path = `${MESA}.${method}`
  const response = await fetch(`/api/method/${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(args),
  })
  let data
  try {
    data = await response.json()
  } catch {
    data = {}
  }
  if (response.ok) return data.message
  const error = callError(path, response.status, data)
  if (data.tarjeta) error.tarjeta = data.tarjeta
  throw error
}

/** Every card the door has for the person, page by page (it gives at most 100 a call): the first page's answer with the rows of all of them, each card once. */
export async function allCards(page, { size = 100, pages = 20 } = {}) {
  const first = (await page(0, size)) || { rows: [], kinds: [] }
  const rows = [...(first.rows || [])]
  const seen = new Set(rows.map((r) => r.id))
  let more = Boolean(first.has_more)
  for (let n = 1; more && n < pages; n++) {
    const next = (await page(n * size, size)) || {}
    for (const row of next.rows || []) {
      if (seen.has(row.id)) continue
      seen.add(row.id)
      rows.push(row)
    }
    more = Boolean(next.has_more) && (next.rows || []).length > 0
  }
  return { ...first, rows, has_more: more }
}

/** «Se hace en unos segundos · Deshacer» or the receipt's «Deshacer»: the call that undoes it. */
export function undoOf(result) {
  if (!result?.accion) return null
  if (result.estado === 'En espera')
    return { method: 'cancelar', args: { accion: result.accion } }
  return result.deshacer
    ? { method: 'deshacer', args: { accion: result.accion } }
    : null
}

// about what a field shows on one line of a 360 px phone
const ONE_LINE = 36
/** A text that needs room to be read while it is written: a whole message (doco_marketing's `texto`), or words past one line. */
export function isLongText(field) {
  const value = String(field.value ?? '')
  return (
    field.type === 'text' &&
    (field.key === 'texto' || value.includes('\n') || value.length > ONE_LINE)
  )
}

const placesOf = (text, words) => [
  ...text.matchAll(
    new RegExp(
      `(?<![\\p{L}\\p{N}])${words
        .split(/\s+/)
        .map((word) => word.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'))
        .join('\\s+')}(?![\\p{L}\\p{N}])`,
      'gu',
    ),
  ),
]
/**
 * The message a card sends with the words being written in their place, in parts
 * (`key`: the field a part comes from). Null when the card sends no message, when
 * a field holds all of it, and when a changed word has no one place in it: what
 * the customer gets is never guessed.
 */
export function messageWith(view, values) {
  if (view?.primary?.effect !== 'send') return null
  const text = (view.lines || []).map((line) => line.label).join('\n')
  if (!text) return null
  const slots = []
  for (const field of view.editable || []) {
    const before = String(field.value ?? '').trim()
    const now = String(values[field.key] ?? '').trim()
    const found = before ? placesOf(text, before) : []
    if (found.length === 1) {
      const [{ 0: words, index }] = found
      slots.push({
        key: field.key,
        text: now,
        from: index,
        to: index + words.length,
      })
    } else if (now !== before) return null
  }
  slots.sort((a, b) => a.from - b.from)
  const parts = []
  let at = 0
  for (const { key, text: words, from, to } of slots) {
    if (from < at || to - from === text.length) return null
    if (from > at) parts.push({ text: text.slice(at, from) })
    parts.push({ key, text: words })
    at = to
  }
  if (at < text.length) parts.push({ text: text.slice(at) })
  return parts
}
