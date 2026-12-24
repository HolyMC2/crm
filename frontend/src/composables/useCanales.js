import { call } from 'frappe-ui'
import { relativeTime } from '@/utils/display'
import { formatNumber } from '@/utils/tenantFormat'

// Ventas › Canales: the networks the shop connects itself. TikTok reads the
// account's public posts and numbers into the planner and, when the shop turns it
// on, takes a post into its drafts; Muelle holds the TikTok app, so the shop types
// no key. Reads and writes go through
// doco_marketing.api.tiktok, which decides who may change what.

const SERVICE = 'doco_marketing.api.tiktok'
export const CTX = 'Canales'

export function tiktokApi(method, args = {}) {
  return call(`${SERVICE}.${method}`, args)
}

function tr(message, replace, context = CTX) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

/** Leaves the app for TikTok's consent page. */
export function leaveFor(url) {
  window.location.assign(url)
}

const CHIPS = {
  connected: () => ({ label: tr('Connected'), tone: 'success' }),
  reconnect: () => ({ label: tr('Reconnect'), tone: 'warning' }),
  disconnected: () => ({ label: tr('Disconnected'), tone: 'neutral' }),
  new: () => ({ label: tr('Not connected'), tone: 'neutral' }),
}

/** The account's state as a chip: its word and its tone. */
export function stateChip(row) {
  return (CHIPS[row?.state] || CHIPS.new)()
}

/** «@tienda» when TikTok gave the username, else the name the shop gave it. */
export function accountTitle(row) {
  if (row?.username) return `@${row.username}`
  return row?.display_name || row?.label || ''
}

/** Whether the row offers «Conectar» (never connected, disconnected or expired). */
export function needsConnect(row) {
  return row?.state !== 'connected'
}

/** A connected account whose owner has not let Muelle leave drafts in it. */
export function needsDrafts(overview, row) {
  return Boolean(
    overview?.drafts?.enabled && row?.state === 'connected' && !row.can_draft,
  )
}

export function connectLabel(row) {
  return row?.state === 'reconnect' ? tr('Reconnect') : tr('Connect')
}

/** The second line: what the sync brought and when, or why it stopped. */
export function syncLine(row, now = new Date()) {
  if (!row) return ''
  if (row.state !== 'connected') return row.note || ''
  if (!row.last_sync_at) return tr('The first posts arrive in a few minutes.')
  return tr('{0} posts, {1} followers, {2}', [
    formatNumber(row.synced_posts || 0),
    formatNumber(row.followers || 0),
    relativeTime(row.last_sync_at, { now }),
  ])
}

/** The branch under the account's name, when the two differ. */
export function shopLine(row) {
  return row?.shop && row.shop !== accountTitle(row) ? row.shop : ''
}

// What TikTok's answer to a connect means, by the code the server sends back.
const RESULTS = {
  connected: () => tr('TikTok connected. Its posts arrive in a few minutes.'),
  denied: () =>
    tr('TikTok did not get permission. Try again and accept every permission.'),
  expired: () => tr('The connection attempt expired. Tap «Connect» again.'),
  taken: () =>
    tr('That TikTok account is already connected to another branch.'),
  failed: () => tr('TikTok did not answer. Try again in a few minutes.'),
  app_missing: () => tr('TikTok is not available on your site yet.'),
}

/** { ok, text } for a `?tiktok=` result, or null when the page was opened plainly. */
export function connectResult(code) {
  if (!code) return null
  return { ok: code === 'connected', text: (RESULTS[code] || RESULTS.failed)() }
}

/**
 * What a link that asks to connect (`?conectar=tiktok`, sent by the owner's
 * assistant) starts by itself: the named branch or account, else the only
 * thing left to connect. Null when the person has to choose.
 */
export function linkTarget(overview, wanted = '') {
  if (!overview?.available || !overview.can_manage) return null
  const accounts = (overview.accounts || []).filter(needsConnect)
  const shops = overview.shops || []
  if (wanted) {
    const account = accounts.find(
      (row) => row.name === wanted || row.shop === wanted,
    )
    if (account) return { account: account.name }
    const shop = shops.find((row) => row.name === wanted)
    return shop ? { shop: shop.name } : null
  }
  if (!(overview.accounts || []).length && shops.length <= 1)
    return shops.length ? { shop: shops[0].name } : {}
  if (accounts.length + shops.length === 1)
    return accounts.length
      ? { account: accounts[0].name }
      : { shop: shops[0].name }
  return null
}

export function supportRequest() {
  return tr(
    'We want to connect our TikTok account in Ventas, Canales. Please turn TikTok on for our site.',
  )
}
