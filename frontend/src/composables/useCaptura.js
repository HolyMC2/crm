import { callError } from '@/utils/contactos'
import {
  defaultReturnLabel,
  safeReturn,
  sanitizeReturnLabel,
} from '@/vendor/muelle-shell/contracts'
import { createModuleBoot } from '@/utils/moduleBoot'
import {
  MAX_SIDE,
  QUALITY,
  canvasBlob,
  canvasOf,
  decodeImage,
  fitWithin,
} from '@/components/ui/imageFiles'

// «Capturar documento» (ARC-S2.6): a worker drops a quote, invoice, ticket or
// transfer receipt; the books capture pipeline reads it and the shell review
// turns it into a DRAFT record. Pure helpers live here so the button, the
// review page and the tests share them.

function tr(message, replace, context) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

const SERVICE = 'doco.docoutils.books.shell_capture'

export const TARGETS = Object.freeze([
  'Purchase Order',
  'Purchase Invoice',
  'Payment Entry',
  'Journal Entry',
])
// Poll the review while the pipeline reads (it takes ~10-60 s); give up
// honestly after four minutes and offer to look again.
export const POLL_MS = 2500
export const POLL_LIMIT_MS = 4 * 60 * 1000

/** POST to the capture service; a refusal carries the server's Spanish message. */
export async function capturaApi(method, args = {}) {
  const path = method.includes('.') ? method : `${SERVICE}.${method}`
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Frappe-Site-Name': window.location.hostname,
  }
  if (window.csrf_token && window.csrf_token !== '{{ csrf_token }}')
    headers['X-Frappe-CSRF-Token'] = window.csrf_token
  let response
  try {
    response = await fetch(`/api/method/${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(args),
    })
  } catch {
    const error = new Error(path)
    error.offline = true
    error.messages = [
      tr(
        'No connection. Your changes stay on screen; reconnect and try again.',
      ),
    ]
    throw error
  }
  let data
  try {
    data = await response.json()
  } catch {
    data = {}
  }
  if (response.ok) return data.message
  throw callError(path, response.status, data)
}

/** The first readable message of a failed call (server text, no HTML). */
export function capturaMessage(error) {
  const raw =
    error?.messages?.find?.((m) => typeof m === 'string' && m.trim()) || ''
  const text = String(raw)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text || tr('We could not finish. Try again in a moment.')
}

const capturaBootCache = createModuleBoot('captura', () => capturaApi('boot'), {
  empty: { targets: {} },
  failed: () => ({ targets: {}, companies: [], failed: true }),
})
export const capturaBoot = capturaBootCache.boot
/**
 * Companies, default company, the targets this user may create (D9), labels
 * and upload limits, kept like the shell boot (utils/moduleBoot.js).
 */
export const loadCapturaBoot = capturaBootCache.load

/** The caller's targets (preference order) that this user may create. */
export function allowedTargets(boot, targets = []) {
  return (targets || []).filter(
    (target) => TARGETS.includes(target) && boot?.targets?.[target] === true,
  )
}

const TARGET_LABELS = {
  'Purchase Order': 'Purchase order',
  'Purchase Invoice': 'Purchase invoice',
  'Payment Entry': 'Payment',
  'Journal Entry': 'Journal entry',
}
/** The server's Spanish label when it sent one, else the shell's own. */
export function targetLabel(target, boot) {
  return (
    boot?.labels?.[target] ||
    (TARGET_LABELS[target] ? tr(TARGET_LABELS[target]) : target)
  )
}

/** Why this file cannot be captured, or '' (limits and types from boot). */
export function captureProblem(file, boot) {
  if (!file) return tr('Choose a file or take a photo.')
  const limit = Number(boot?.max_mb) || 10
  if (file.size > limit * 1024 * 1024)
    return tr('This file is larger than {0} MB. Send a lighter photo or PDF.', [
      limit,
    ])
  // No .heic: the books capture cannot read HEIC, and without it in an accept
  // list iOS hands over a JPEG.
  const accept = String(boot?.accept || '.pdf,.png,.jpg,.jpeg,.webp,.xml')
    .split(',')
    .map((ext) => ext.trim().toLowerCase())
    .filter(Boolean)
  const name = String(file.name || '').toLowerCase()
  return accept.some((ext) => name.endsWith(ext))
    ? ''
    : tr('Send a PDF, a photo (JPG, PNG or WEBP) or an XML invoice.')
}

/** An iPhone HEIC/HEIF photo, by its type or its name. */
export function isHeic(file) {
  return (
    /^image\/hei[cf]/i.test(String(file?.type || '')) ||
    /\.(heic|heif)$/i.test(String(file?.name || ''))
  )
}

/**
 * A HEIC photo that still arrives goes up as the JPEG the capture reads: the
 * kit's canvas steps (imageFiles: upright, at most MAX_SIDE on its long side).
 * Not prepareImage itself, which keeps the original when the JPEG is not
 * lighter: a small HEIC would travel as HEIC. A browser that cannot decode it
 * keeps the file, and the server says how to send it.
 */
export async function heicAsJpeg(
  file,
  { decode = decodeImage, canvas = canvasOf, blobOf = canvasBlob } = {},
) {
  if (!isHeic(file)) return file
  let picture
  try {
    picture = await decode(file)
  } catch {
    return file
  }
  try {
    const size = fitWithin(picture.width, picture.height, MAX_SIDE)
    const target = canvas(size.width, size.height)
    const ctx = target.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, size.width, size.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(picture.source, 0, 0, size.width, size.height)
    const blob = await blobOf(target, 'image/jpeg', QUALITY)
    if (!blob || (blob.type && blob.type !== 'image/jpeg')) return file
    const stem = String(file.name || '').replace(/\.[a-z0-9]{1,5}$/i, '')
    return new File([blob], `${stem || 'foto'}.jpg`, {
      type: 'image/jpeg',
      lastModified: file.lastModified || Date.now(),
    })
  } catch {
    return file
  } finally {
    picture.close?.()
  }
}

/**
 * Router location of the review page. `returnTo` is a full local path
 * (`/crm/compras?…`); an unsafe one is dropped rather than forwarded.
 */
export function capturaRoute(
  name,
  { doctype, returnTo, returnLabel, duplicate = false } = {},
) {
  const query = {}
  if (duplicate) query.duplicate = '1'
  const back = safeReturn(returnTo)
  if (back) {
    query.return_to = back
    const label = sanitizeReturnLabel(returnLabel)
    if (label) query.return_label = label
  }
  // a purchase order is reviewed in Compras; bills, payments and pólizas in Gastos
  const routeName =
    doctype === 'Purchase Order' ? 'CompraCaptura' : 'GastoCaptura'
  return { name: routeName, params: { name: String(name) }, query }
}

/** The page's way back (`return_to`/`return_label`), or null when absent/unsafe. */
export function capturaReturn(query = {}) {
  const to = safeReturn(
    typeof query.return_to === 'string' ? query.return_to : null,
  )
  if (!to) return null
  return {
    to,
    label: sanitizeReturnLabel(query.return_label) || defaultReturnLabel(to),
  }
}

/**
 * Where the created draft opens: always in this SPA, as a router location
 * without the `/crm` base. The engine names the shell page (`/crm/…`: Compras,
 * Gastos, a cobro or pago, Documentos' record of a póliza); a Desk route
 * (`/app/…`, `/desk/…`) from an engine older than those opens Documentos'
 * record of the draft's doctype instead. The location carries the original
 * return_to/label so the worker can go back, and the capture it came from
 * (`captura`): the record then stays put after its own decisions instead of
 * returning to a page that does not list it. Anything else: null.
 */
export function draftTarget(created, { returnTo, returnLabel, capture } = {}) {
  const route = draftPath(created)
  if (!route) return null
  const [path, search = ''] = route.split('?')
  const query = Object.fromEntries(new URLSearchParams(search))
  const back = safeReturn(returnTo)
  if (back) {
    query.return_to = back
    const label = sanitizeReturnLabel(returnLabel)
    if (label) query.return_label = label
  }
  if (typeof capture === 'string' && /^[\w.-]{1,140}$/.test(capture))
    query.captura = capture
  return { kind: 'router', to: { path, query } }
}

const DESK_ROUTES = ['/app/', '/desk/']

/** The draft's path in this SPA (no `/crm` base), or null. */
function draftPath(created) {
  const route = typeof created?.route === 'string' ? created.route : ''
  if (route.startsWith('/crm/'))
    return safeReturn(route) ? route.slice(4) : null
  if (!DESK_ROUTES.some((prefix) => route.startsWith(prefix))) return null
  const { doctype, name } = created
  if (typeof doctype !== 'string' || typeof name !== 'string') return null
  if (!doctype.trim() || !name.trim()) return null
  const path = `/documentos/tipo/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`
  return safeReturn(`/crm${path}`) ? path : null
}

const LINE_STATES = {
  mapped: ['Item assigned', 'green'],
  ask: ['Choose the item', 'amber'],
  new: ['No item yet', 'amber'],
  dropped: ['Left out', 'gray'],
}
export function lineStateLabel(state) {
  return tr((LINE_STATES[state] || LINE_STATES.new)[0])
}
export function lineStateTheme(state) {
  return (LINE_STATES[state] || LINE_STATES.new)[1]
}

/** Header badge: reading, needs attention, discarded, created or to review. */
export function captureStatus(review) {
  if (!review) return { label: '', theme: 'gray' }
  if (review.created) return { label: tr('Draft created'), theme: 'green' }
  if (review.processing) return { label: tr('Reading'), theme: 'blue' }
  if (review.error) return { label: tr('Needs attention'), theme: 'red' }
  if (review.status === 'Descartado')
    return { label: tr('Discarded'), theme: 'gray' }
  return { label: tr('To review', null, 'Captura'), theme: 'amber' }
}

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100
}
/**
 * The totals check in plain words: lines + shipping + tax - discount against
 * what the document says. `matches` comes from the server (it tolerates $1 and totals
 * written without tax); null means there was no document total to compare.
 */
export function totalsSummary(totals) {
  const t = totals || {}
  const lines = round2(t.lines)
  const shipping = round2(t.shipping)
  const charges = round2(t.charges)
  const tax = round2(t.tax)
  const discount = round2(t.discount)
  const document = round2(t.document)
  const rows = [
    { key: 'lines', label: tr('Lines', null, 'Captura'), amount: lines },
  ]
  if (shipping)
    rows.push({ key: 'shipping', label: tr('Shipping'), amount: shipping })
  // handling, card fee: the draft books each as its own row
  if (charges)
    rows.push({
      key: 'charges',
      label: tr('Other charges', null, 'Captura'),
      amount: charges,
    })
  if (tax) rows.push({ key: 'tax', label: tr('Tax'), amount: tax })
  // the supplier's own discount: the draft books it on the grand total
  if (discount)
    rows.push({ key: 'discount', label: tr('Discount'), amount: -discount })
  const sum = round2(lines + shipping + charges + tax - discount)
  let verdict
  if (t.matches === true) verdict = { label: tr('Matches'), theme: 'green' }
  else if (t.matches === false)
    verdict = { label: tr('Does not match'), theme: 'red' }
  else verdict = { label: tr('Nothing to compare'), theme: 'gray' }
  return {
    rows,
    sum,
    document,
    difference: document ? round2(document - sum) : null,
    matches: t.matches === true ? true : t.matches === false ? false : null,
    verdict,
    currency: t.currency || 'MXN',
    draft: t.draft === null || t.draft === undefined ? null : round2(t.draft),
    // a dollar document may become a peso draft: the draft says its own
    draftCurrency: t.draft_currency || t.currency || 'MXN',
  }
}

/**
 * A decided payment as one plain fact beside the totals (not a check): pending
 * because the worker said so (in the note or with «No») or the paper does, or
 * paid. '' otherwise.
 */
export function settlementText(settlement, format = (n) => String(n)) {
  const s = settlement || {}
  if (s.state === 'pending') {
    if (s.answered) return tr('Pending, as you answered', null, 'Captura')
    return s.source === 'document'
      ? tr('Pending, as the document says', null, 'Captura')
      : tr('Pending, as your note says', null, 'Captura')
  }
  if (s.state !== 'paid') return ''
  const paid = s.account
    ? tr('Paid from {0}', [s.account], 'Captura')
    : tr('Paid', null, 'Captura')
  return s.amount ? `${paid} · ${format(s.amount)}` : paid
}

/**
 * What Surtir shows of a product, beside an assigned line: what the shop paid
 * last (and how far this price is from it) and what it sells for, with the
 * margin at this price. Both are in the company's currency
 * (`line.prices_currency`); a document in another one (`line.compare` false)
 * shows them without a change or a margin. Null when the line has neither.
 */
export function linePriceFacts(
  line,
  { format = (n) => String(n), day = (d) => String(d).slice(0, 10) } = {},
) {
  const paid = line?.paid
  const selling = Number(line?.selling) || 0
  const compare = line?.compare !== false
  const rate = compare ? Number(line?.rate) || 0 : 0
  const own = (n) => format(n, line?.prices_currency || '')
  if (!paid && !selling) return null
  let last = null
  if (paid?.rate > 0) {
    const change = rate ? Math.round(((rate - paid.rate) / paid.rate) * 100) : 0
    last = {
      text: tr('Last paid {0}', [own(paid.rate)], 'Captura'),
      when: [paid.date ? day(paid.date) : '', paid.supplier]
        .filter(Boolean)
        .join(' · '),
      change: change ? `${change > 0 ? '+' : '−'}${Math.abs(change)}%` : '',
      unusual: Boolean(paid.unusual),
    }
  }
  let sells = null
  if (selling > 0) {
    const margin =
      rate > 0 ? Math.round(((selling - rate) / selling) * 100) : null
    sells = {
      text: tr('Sells at {0}', [own(selling)], 'Captura'),
      margin: margin === null ? '' : tr('{0}% margin', [margin], 'Captura'),
      thin: margin !== null && margin < 15,
    }
  }
  return { last, sells }
}

/**
 * This worker's captures with no draft yet (newest first), for the pages
 * whose records they draft: leaving a review must not strand its capture.
 */
export async function loadPendingCaptures(targets) {
  const rows = await capturaApi('pending', { targets })
  return Array.isArray(rows) ? rows : []
}

/** Close a capture from its list row (the server refuses one still being read). */
export function discardCapture(name) {
  return capturaApi('discard', { name })
}

/** A pending capture's badge: still reading, could not read, or to finish. */
export function pendingCaptureStatus(row) {
  if (row?.processing) return { label: tr('Reading'), theme: 'blue' }
  if (row?.failed) return { label: tr('Needs attention'), theme: 'red' }
  return { label: tr('To finish', null, 'Captura'), theme: 'amber' }
}

/** Lines still waiting for an item (the blockers count them too). */
export function pendingLines(lines) {
  return (lines || []).filter((l) => l.state === 'ask' || l.state === 'new')
}
