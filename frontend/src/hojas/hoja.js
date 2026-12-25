// Hojas (doco docs/HOJAS.md): live spreadsheets the person and Muelle edit
// together. doco owns the sheet (doco.hojas.api) and runs the bot's changes
// through Univer's engine; the page runs the same Univer (./univer.js). This
// file keeps what the page decides pure so tests share it.
import { problemOf as baseProblemOf } from '@/utils/errorText'
import { postMethod } from '@/utils/frappeApi'
import { formatDate, formatDateTime } from '@/utils/display'
import { formatCurrency, formatNumber } from '@/utils/tenantFormat'

function tr(message, replace, context = null) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

const SERVICE = 'doco.hojas.api'
export const HOME = '/hojas'
/** How long the page waits after the last edit before it saves. */
export const SAVE_DELAY_MS = 1200

/** Where scripts/build-univer.mjs leaves the editor bundle (crm/public/univer). */
export const EDITOR_BASE = '/assets/crm/univer'
let editor = null

let manifest = null

function editorManifest() {
  manifest ||= fetch(`${EDITOR_BASE}/manifest.json`, { cache: 'no-cache' })
    .then((response) => {
      if (!response.ok) throw new Error('manifest')
      return response.json()
    })
    .catch((error) => {
      manifest = null
      throw error
    })
  return manifest
}

function addLink(rel, file, as) {
  const href = `${EDITOR_BASE}/${file}`
  if (document.head.querySelector(`link[rel="${rel}"][href="${href}"]`)) return
  const link = document.createElement('link')
  link.rel = rel
  link.href = href
  if (as) link.as = as
  document.head.append(link)
}

/** Warm the editor while the person is still on the list: the browser fetches its files at idle priority, so opening a sheet starts from cache. */
export function prefetchEditor() {
  editorManifest()
    .then(({ js, css, preload = [] }) => {
      for (const file of [js, ...preload]) addLink('modulepreload', file)
      if (css) addLink('prefetch', css, 'style')
    })
    .catch(() => {})
}

/** The editor module (src/hojas/univer.js, bundled apart from Vite's build): its stylesheet once, then its `mountSheet`. */
export function loadEditor() {
  editor ||= editorManifest()
    .then(({ js, css }) => {
      if (css) addLink('stylesheet', css)
      return import(/* @vite-ignore */ `${EDITOR_BASE}/${js}`)
    })
    .catch((error) => {
      editor = null
      throw error
    })
  return editor
}

/** POST to the Hojas API; a refusal keeps the server's message and type. */
export function hojasApi(method, args = {}, options = {}) {
  return postMethod(`${SERVICE}.${method}`, args, options)
}

/** Read-only GET to the Hojas API (e.g. `fuente_datos`). */
export async function hojasGet(method, args = {}) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(args || {})) {
    if (value === undefined || value === null || value === '') continue
    params.set(key, typeof value === 'string' ? value : JSON.stringify(value))
  }
  const qs = params.toString()
  const url = `/api/method/${SERVICE}.${method}${qs ? `?${qs}` : ''}`
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-Frappe-Site-Name': window.location.hostname,
    },
  })
  let data
  try {
    data = await response.json()
  } catch {
    data = {}
  }
  if (response.ok) return data.message
  const err = new Error(method)
  err.status = response.status
  err.messages = data?.messages || []
  throw err
}

/** Plain, actionable es-MX recovery for a failed sheet call. */
export function problemOf(error) {
  return baseProblemOf(error, {
    conflictTitle: tr('Someone else changed this sheet'),
  })
}

/** The .xlsx download of a sheet (a GET the browser follows). */
export function excelUrl(name) {
  return `/api/method/${SERVICE}.exportar?name=${encodeURIComponent(name)}`
}

/** What the open page does with a `doco_hoja` event (docs/HOJAS.md §8): 'ignore' (another sheet, this page's own save, or already replayed), 'wait' (this page's save is on its way: its answer brings the change), 'apply' (the next revision, with its mutations: replay it in place) or 'reload' (a gap, or a change too big to travel: open the sheet again). */
export function liveStep(event, { sheet, cliente, seen, inFlight }) {
  if (!sheet || event?.name !== sheet.name) return 'ignore'
  const revision = event.revision || 0
  if (event.cliente && event.cliente === cliente) return 'ignore'
  if (seen?.has(revision) || revision <= (sheet.revision || 0)) return 'ignore'
  if (inFlight) return 'wait'
  if (event.mutations?.length && revision === (sheet.revision || 0) + 1)
    return 'apply'
  return 'reload'
}

/** How long a person's place on the sheet shows after their last move. */
export const PRESENCE_MS = 60000

/** The others on the sheet, newest first: «Ana · Ventas!B4». `seen` maps a page id to {user_name, celda, at}. */
export function presenceRows(seen, now = Date.now()) {
  return Object.entries(seen || {})
    .filter(([, p]) => p?.celda && now - (p.at || 0) < PRESENCE_MS)
    .sort(([, a], [, b]) => (b.at || 0) - (a.at || 0))
    .map(([cliente, p]) => ({
      cliente,
      name: p.user_name || 'Alguien',
      celda: p.celda,
    }))
}

/** The note a change by Muelle leaves above the sheet. */
export function botNote(event) {
  if (event?.by !== 'bot') return ''
  const what = event.resumen
    ? `Muelle cambió ${event.resumen}`
    : 'Muelle cambió la hoja'
  return event.porque ? `${what}: ${event.porque}` : what
}

/** Who made a change, as «Cambios» says it. */
export function changeAuthor(change) {
  if (change?.by === 'bot') return 'Muelle'
  return change?.user_name || change?.user || 'Alguien'
}

/** The «Cambios» rows: who, what and why, newest first, as the sheet lists them. */
export function changeRows(sheet) {
  return (sheet?.cambios || []).map((c) => ({
    revision: c.revision,
    author: changeAuthor(c),
    what: c.resumen || 'Cambio',
    why: c.porque || '',
    at: c.at || '',
  }))
}

/** What «Pídeselo a Muelle» writes for the person to finish. */
export function askPrompt(sheet) {
  return sheet ? `En la hoja «${sheet.title}», ` : 'Hazme una hoja de '
}

/** The assistant's screen context for an open sheet. */
export function sheetContext(sheet) {
  return sheet
    ? { doctype: 'Hoja', name: sheet.name, title: sheet.title }
    : null
}

/** A snapshot ready for Univer: an empty or missing one becomes a blank book. */
export function bookOf(sheet) {
  const snapshot = sheet?.snapshot
  if (snapshot && snapshot.sheets && Object.keys(snapshot.sheets).length)
    return snapshot
  return {
    id: 'hoja',
    name: sheet?.title || 'Hoja',
    sheetOrder: ['s1'],
    sheets: { s1: { id: 's1', name: 'Hoja 1', cellData: {} } },
  }
}

/** Normalized live-list binding of a Hoja, or null when the sheet is static. */
export function hojaLiveSource(sheet) {
  const src = sheet?.fuente
  if (!src || typeof src !== 'object' || !src.source) return null
  return {
    source: String(src.source),
    title: String(src.title || src.source),
    updated_at: src.updated_at || sheet?.modified || '',
    row_count: Number(src.row_count ?? 0),
    filters: src.filters || {},
  }
}

function cellText(cell) {
  if (!cell || typeof cell !== 'object') return ''
  if (cell.v !== undefined && cell.v !== null) return cell.v
  const stream = cell.p?.body?.dataStream
  if (typeof stream === 'string') return stream.replace(/\r?\n$/, '')
  return ''
}

/**
 * Extract a clean tabular model (`{ tabName, columns, rows }`) for the mobile
 * touch grid & cell inspector from either live API data or a Univer snapshot.
 */
export function extractActiveSheetGrid(sheet, liveData = null) {
  if (liveData?.columns?.length) {
    return {
      tabName: liveData.title || sheet?.title || 'Hoja',
      columns: liveData.columns.map((c) => ({
        key: c.key,
        label: c.label || c.key,
        kind: c.kind || 'text',
      })),
      rows: (liveData.rows || []).map((row, idx) => ({
        index: idx + 1,
        cells: liveData.columns.map((c) => ({
          key: c.key,
          label: c.label || c.key,
          kind: c.kind || 'text',
          value: row[c.key],
          formula: '',
        })),
      })),
    }
  }
  const snap = sheet?.snapshot
  if (!snap?.sheets)
    return { tabName: sheet?.title || 'Hoja', columns: [], rows: [] }
  const order =
    Array.isArray(snap.sheetOrder) && snap.sheetOrder.length
      ? snap.sheetOrder
      : Object.keys(snap.sheets)
  const firstSheet = snap.sheets[order[0]]
  if (!firstSheet?.cellData) {
    return {
      tabName: firstSheet?.name || sheet?.title || 'Hoja',
      columns: [],
      rows: [],
    }
  }
  const rowKeys = Object.keys(firstSheet.cellData)
    .map((k) => Number(k))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b)
  if (!rowKeys.length) {
    return {
      tabName: firstSheet.name || sheet?.title || 'Hoja',
      columns: [],
      rows: [],
    }
  }
  let maxCol = -1
  for (const r of rowKeys) {
    const rowObj = firstSheet.cellData[String(r)] || {}
    for (const ck of Object.keys(rowObj)) {
      const c = Number(ck)
      if (Number.isFinite(c) && c > maxCol) maxCol = c
    }
  }
  if (maxCol < 0) {
    return {
      tabName: firstSheet.name || sheet?.title || 'Hoja',
      columns: [],
      rows: [],
    }
  }
  const headerRow = firstSheet.cellData[String(rowKeys[0])] || {}
  const columns = []
  for (let c = 0; c <= maxCol; c++) {
    const val = cellText(headerRow[String(c)])
    columns.push({
      key: `c${c}`,
      label: val !== '' ? String(val) : `Col ${c + 1}`,
      kind: 'text',
    })
  }
  const rows = []
  for (const r of rowKeys.slice(1)) {
    const rowObj = firstSheet.cellData[String(r)] || {}
    const cells = columns.map((col, c) => {
      const cell = rowObj[String(c)] || {}
      return {
        key: col.key,
        label: col.label,
        kind: col.kind,
        value: cellText(cell),
        formula: typeof cell.f === 'string' ? cell.f : '',
      }
    })
    if (cells.some((c) => c.value !== '' || c.formula)) {
      rows.push({ index: r + 1, cells })
    }
  }
  return { tabName: firstSheet.name || sheet?.title || 'Hoja', columns, rows }
}

/** Format a cell value using tenant-neutral currency/date/number helpers. */
export function formatSheetCell(value, kind = 'text', currency = '') {
  if (value === null || value === undefined || value === '') return '—'
  if (kind === 'check')
    return value
      ? tr('Yes', null, 'ListasAHojas')
      : tr('No', null, 'ListasAHojas')
  if (kind === 'money' && typeof value === 'number')
    return formatCurrency(value, currency || undefined)
  if (kind === 'percent' && typeof value === 'number')
    return `${formatNumber(value, { maximumFractionDigits: 1 })}%`
  if (kind === 'number' && typeof value === 'number') return formatNumber(value)
  if (kind === 'date' && typeof value === 'string')
    return formatDate(value) || value
  if (typeof value === 'number') return formatNumber(value)
  return String(value)
}

/** Format the live-refresh timestamp via tenant locale. */
export function formatLiveTimestamp(at) {
  return at ? formatDateTime(at) : ''
}
