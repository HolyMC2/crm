import { computed, ref } from 'vue'
import { call } from 'frappe-ui'
import { errorKind, formatMoment } from '@/utils/contactos'
import { looksLikeKey } from '@/utils/display'
import { prefetchDocument } from '@/utils/speculate'
import { shellBoot } from '@/composables/muelleShell'
import { isOwnEcho, useTapWrites } from '@/composables/useTapWrites'

// English source strings; the es-MX catalog (crm/locale/es.po) translates them.
const t = (text, replace) =>
  globalThis.window?.__
    ? globalThis.window.__(text, replace)
    : replace
      ? text.replace(/{(\d+)}/g, (match, index) => replace[index] ?? match)
      : text

export const CATEGORIES = Object.freeze([
  'direct',
  'messages',
  'alerts',
  'system',
])
export const VIEWS = Object.freeze(['inbox', 'history', 'muted'])
export const MODES = Object.freeze(['badge', 'quiet', 'off'])

export function categoryMeta(category) {
  return (
    {
      direct: { label: t('For you'), icon: 'at-sign' },
      messages: { label: t('Messages'), icon: 'message-circle' },
      alerts: { label: t('Alerts'), icon: 'alert-triangle' },
      system: { label: t('System'), icon: 'activity' },
    }[category] || { label: t('Avisos'), icon: 'bell' }
  )
}

export function modeLabel(mode) {
  return {
    badge: t('Notify me'),
    quiet: t('List only'),
    off: t('Hide'),
  }[mode]
}

/** The lists: the inbox, one per category, then history and muted. Each unread count sits beside its label (`count`), never in it. */
export function listEntries(counts = {}) {
  const inbox = CATEGORIES.reduce((sum, cat) => sum + (counts[cat] || 0), 0)
  return [
    {
      value: 'inbox',
      label: t('To review'),
      icon: 'inbox',
      count: inbox || undefined,
    },
    ...CATEGORIES.map((cat) => ({
      value: cat,
      label: categoryMeta(cat).label,
      icon: categoryMeta(cat).icon,
      count: counts[cat] || undefined,
    })),
    { value: 'history', label: t('History'), icon: 'clock' },
    { value: 'muted', label: t('Muted'), icon: 'bell-off' },
  ]
}

/** The inbox's kinds as filter chips: «All» ('') first, then every category, each with its unread count. */
export function categoryChips(counts = {}) {
  const all = CATEGORIES.reduce((sum, cat) => sum + (counts[cat] || 0), 0)
  return [
    { value: '', label: t('All'), count: all || undefined },
    ...CATEGORIES.map((cat) => ({
      value: cat,
      label: categoryMeta(cat).label,
      count: counts[cat] || undefined,
    })),
  ]
}

/** URL query → list state; unknown values fall back to the inbox. */
export function avisosState(query = {}) {
  const pick = (value) => (Array.isArray(value) ? value[0] : value)
  const view = VIEWS.includes(pick(query.view)) ? pick(query.view) : 'inbox'
  const category =
    view === 'inbox' && CATEGORIES.includes(pick(query.category))
      ? pick(query.category)
      : 'all'
  const q = typeof pick(query.q) === 'string' ? pick(query.q).slice(0, 120) : ''
  return { view, category, q }
}

export function avisosQuery(state) {
  const query = {}
  if (state.view && state.view !== 'inbox') query.view = state.view
  if (state.view === 'inbox' && state.category && state.category !== 'all')
    query.category = state.category
  if (state.q) query.q = state.q
  return query
}

/** The sidebar entry a state selects, and the state an entry selects. */
export function activeEntry(state) {
  return state.view === 'inbox' && state.category !== 'all'
    ? state.category
    : state.view
}
export function entryState(value, q = '') {
  if (CATEGORIES.includes(value)) return { view: 'inbox', category: value, q }
  return { view: VIEWS.includes(value) ? value : 'inbox', category: 'all', q }
}

export function badgeLabel(badge) {
  const count = Number(badge?.count || 0)
  if (!count) return ''
  return count > 99 || (badge?.capped && count >= 99) ? '99+' : String(count)
}

/** One line under the title: «3 avisos iguales · Juan Pérez · el más reciente hace 5 minutos». The record goes by its name only: never its key («DEP-2026-00001», «cececacd8a6f…», «l6g2au3ao9»). */
export function metaLine(group, { lang, timezone, now } = {}) {
  const parts = []
  if (group.count > 1) parts.push(t('{0} identical avisos', [group.count]))
  const record = group.target?.label
  if (record && !looksLikeKey(record) && !group.title?.includes(record))
    parts.push(record)
  if (group.from_name && group.category === 'direct')
    parts.push(group.from_name)
  const moment = formatMoment(group.latest, { lang, timezone, now })
  parts.push(group.count > 1 ? t('newest {0}', [moment]) : moment)
  return parts.filter(Boolean).join(' · ')
}

/** «Resolver en …» under a row, or nothing when the aviso has nowhere to go. */
export function actionLabel(group) {
  const target = group?.target || {}
  const document = documentRoute && group?.doctype && group?.docname
  if (!target.route && !target.href && !target.desk && !document) return ''
  return target.action || t('Open')
}

function withReturn(url, returnTo, returnLabel = '') {
  if (returnTo && returnTo.startsWith('/crm/')) {
    url.searchParams.set('return_to', returnTo)
    url.searchParams.set('return_label', returnLabel || t('Avisos'))
  }
  return url
}

/** Desk answers /app/… with an uncached 301 to /desk/…: link /desk directly so opening a record skips one server round trip. */
export function deskPath(href) {
  return typeof href === 'string'
    ? href.replace(/^\/app(?=[/?#]|$)/, '/desk')
    : href
}

/** Where «Open» goes: an SPA route this build knows, else the sibling app that settles it (Taller, Contador…), both with return_to back to the caller; else the Desk view, else nothing (the reason is shown). */
export function openTarget(group, router, returnTo = '', returnLabel = '') {
  const target = group?.target || {}
  if (target.route && router) {
    const url = new URL(target.route, 'https://muelle.invalid')
    const resolved = router.resolve(url.pathname + url.search)
    const known =
      resolved.matched.length &&
      !resolved.matched.some((record) => record.path === '/:invalidpath')
    if (known) {
      withReturn(url, returnTo, returnLabel)
      return { kind: 'route', to: url.pathname + url.search + url.hash }
    }
  }
  if (typeof target.href === 'string' && /^\/(?!\/)[^\\]*$/.test(target.href)) {
    const url = withReturn(
      new URL(deskPath(target.href), 'https://muelle.invalid'),
      returnTo,
      returnLabel,
    )
    return { kind: 'app', href: url.pathname + url.search + url.hash }
  }
  // A business document opens as a shell record (Documentos), not in Desk.
  const own =
    documentRoute && group?.doctype && group?.docname
      ? documentRoute(group.doctype, group.docname, { boot: shellBoot.value })
      : null
  if (own?.path) {
    const url = withReturn(
      new URL(own.path, 'https://muelle.invalid'),
      returnTo,
      returnLabel,
    )
    return { kind: 'route', to: url.pathname + url.search }
  }
  if (target.desk) return { kind: 'desk', href: deskPath(target.desk) }
  return { kind: 'none', reason: target.reason || '' }
}

export function errorText(error) {
  const kind = errorKind(error)
  if (kind === 'conflict')
    return t('Your avisos changed in another window. Refresh and try again.')
  if (kind === 'permission')
    return t(
      'Avisos is available to staff accounts only. Ask your manager to check your user.',
    )
  return (
    error?.messages?.[0] ||
    t('We could not load your avisos. Check your connection and try again.')
  )
}

export const avisosBadge = ref({ count: 0, capped: false })
export const avisosPanelOpen = ref(false)
/** Bumped on every server-side change so open lists reload. */
export const avisosVersion = ref(0)

// Taps close together (a few rows marked read in a row) share the read after them.
const SETTLE_MS = 800

// Every mark read and undo of this tab: the row and the badge change at the tap,
// the writes reach the server one by one, and after a run of taps each open list
// reads the stream once (that read carries the badge).
export const avisoWrites = useTapWrites({
  settle: settled,
  settleMs: SETTLE_MS,
})

// Lists on screen that read the stream (the Avisos page, the open panel).
let streamReaders = 0
/** A list that reads the stream is on screen: its reads paint the badge. → stop() */
export function readingStream() {
  streamReaders++
  let done = false
  return () => {
    if (done) return
    done = true
    streamReaders--
  }
}

function settled() {
  avisosVersion.value += 1
  if (!streamReaders) refreshBadge()
}

/** The badge a stream answer carries, unless a tap's write ended after that read began. */
export function paintBadge(result, view, from) {
  if (!result || !avisoWrites.isFresh(from)) return
  avisosBadge.value = {
    count: Number(result.badge || 0),
    // history's «capped» is about read rows, not the badge
    capped:
      view === 'history' ? avisosBadge.value.capped : Boolean(result.capped),
  }
}

let badgeRequest = null
let badgeFrom = -1
export function refreshBadge() {
  const from = avisoWrites.readFrom()
  if (badgeRequest && badgeFrom === from) return badgeRequest
  badgeFrom = from
  const request = call('crm.api.avisos.get_badge')
    .then((badge) => {
      // a count read before a tap's write ended would undo what the tap showed
      if (avisoWrites.isFresh(from))
        avisosBadge.value = badge || { count: 0, capped: false }
      return avisosBadge.value
    })
    .catch(() => avisosBadge.value)
    .finally(() => {
      if (badgeRequest === request) badgeRequest = null
    })
  badgeRequest = request
  return request
}

function changed() {
  avisosVersion.value += 1
  refreshBadge()
}

let liveSocket
let liveTimer
/** Realtime + focus refresh, registered once per page whoever mounts first. */
export function startAvisosLive(socket) {
  if (socket && socket !== liveSocket) {
    liveSocket = socket
    for (const event of ['notification', 'crm_notification'])
      socket.on(event, changed)
    // This tab's own mark read or undo: the read after its run covers it.
    socket.on('avisos_changed', (payload) => {
      if (!isOwnEcho(payload)) changed()
    })
  }
  if (liveTimer || typeof document === 'undefined') return
  const visible = () => document.visibilityState !== 'hidden'
  document.addEventListener('visibilitychange', () => {
    if (visible()) changed()
  })
  liveTimer = setInterval(() => {
    if (visible()) refreshBadge()
  }, 120000)
  refreshBadge()
}

// Documentos' resolver loads with the first list of avisos, never with the bell
// (entry budget, Shell SPEC §6 DD12); «Open» uses it once it is there.
let documentRoute = null
export function loadDocumentRoutes() {
  return import('@/documentos/registry').then((m) => {
    documentRoute = m.documentRoute
  })
}

export function loadStream(state, start = 0) {
  loadDocumentRoutes().catch(() => {})
  return call('crm.api.avisos.get_stream', {
    view: state.view,
    category: state.category,
    q: state.q || '',
    start,
    limit: 50,
  })
}

/** `names` (a stream group's rows) lets the server update them by name instead of regrouping every unread row. */
export function markRead({
  keys = null,
  names = null,
  category = null,
  view,
  requestId = null,
} = {}) {
  return call('crm.api.avisos.mark_read', {
    keys: keys ? JSON.stringify(keys) : null,
    names: names ? JSON.stringify(names) : null,
    category,
    view: view || 'inbox',
    request_id: requestId,
  })
}

/** Mark read on the way out of the page: a keepalive request outlives the full page load that follows, so the click does not wait for the server first. */
export function markReadOnLeave(keys, names = null) {
  if (typeof fetch !== 'function') return false
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/x-www-form-urlencoded',
  }
  const token = globalThis.window?.csrf_token
  if (token) headers['X-Frappe-CSRF-Token'] = token
  const body = new URLSearchParams({
    keys: JSON.stringify(keys),
    view: 'inbox',
  })
  if (names) body.set('names', JSON.stringify(names))
  fetch('/api/method/crm.api.avisos.mark_read', {
    method: 'POST',
    headers,
    body: body.toString(),
    keepalive: true,
    credentials: 'same-origin',
  }).catch(() => {})
  return true
}

export function undoRead(result, requestId = null) {
  return call('crm.api.avisos.mark_unread', {
    native: JSON.stringify(result?.native || []),
    crm: JSON.stringify(result?.crm || []),
    request_id: requestId,
  })
}

const inBadge = (group) =>
  Boolean(group?.unread) && group.visibility === 'badge'
function moveBadge(group, step) {
  const badge = avisosBadge.value
  // a capped count is a floor, not a number to step
  if (!inBadge(group) || badge.capped) return
  avisosBadge.value = {
    ...badge,
    count: Math.max(0, Number(badge.count || 0) + step),
  }
}
function takeOff(group) {
  avisoWrites.hide(group.key)
  moveBadge(group, -1)
}
function putBack(group) {
  avisoWrites.show(group.key)
  moveBadge(group, 1)
}

/** One group read at the tap: off every list and the badge now, its write queued; a refusal puts it back. → the tap ({ group, done, result, error }) */
function markGroupRead(group) {
  const tap = { group, result: null, error: null, undone: false }
  avisoWrites.pending.add(group.key)
  takeOff(group)
  tap.done = avisoWrites.run(async () => {
    try {
      tap.result = await markRead({
        keys: [group.key],
        names: group.names || null,
        requestId: avisoWrites.requestId(),
      })
      avisoWrites.leaves(group.key)
      return tap.result
    } catch (error) {
      tap.error = error
      if (!tap.undone) putBack(group)
      return null
    } finally {
      avisoWrites.pending.delete(group.key)
    }
  })
  return tap
}

/** Undo a tap: the group is back (unread) at once; its write runs after the mark's. A refusal reads it again. */
function unmarkGroup(tap) {
  tap.undone = true
  putBack(tap.group)
  return avisoWrites.run(async () => {
    // the mark ran first (same queue): nothing went through, nothing to restore
    if (!tap.result) return true
    try {
      await undoRead(tap.result, avisoWrites.requestId())
      return true
    } catch (error) {
      tap.undone = false
      takeOff(tap.group)
      avisoWrites.leaves(tap.group.key)
      throw error
    }
  })
}

/** An undone group back in a list a newer read had already taken it out of, newest first like the stream. → the list itself when the group is there */
export function withGroup(list, group) {
  if (!Array.isArray(list) || list.some((g) => g.key === group.key)) return list
  const at = list.findIndex((g) => String(g.latest) < String(group.latest))
  const out = [...list]
  out.splice(at < 0 ? out.length : at, 0, group)
  return out
}

/** A stream answer's counts and total with an undone group counted again. */
export function countedBack(result, group) {
  if (!result) return result
  const counts = { ...(result.counts || {}) }
  if (group.unread && group.visibility !== 'off')
    counts[group.category] = (counts[group.category] || 0) + 1
  return { ...result, counts, total: (result.total || 0) + 1 }
}

/** A stream answer's counts and total without the groups a tap took off. */
export function countedWithout(result, taken) {
  if (!result || !taken.length) return result
  const counts = { ...(result.counts || {}) }
  for (const group of taken)
    if (group.unread && group.visibility !== 'off' && counts[group.category])
      counts[group.category] -= 1
  return {
    ...result,
    counts,
    total: Math.max(0, (result.total || 0) - taken.length),
  }
}

export async function setMuted(kind, muted) {
  const prefs = await call('crm.api.avisos.set_muted', {
    kind,
    muted: muted ? 1 : 0,
  })
  changed()
  return prefs
}

export async function savePreferences(categories) {
  const prefs = await call('crm.api.avisos.save_preferences', {
    categories: JSON.stringify(categories),
  })
  changed()
  return prefs
}

/** Open / mark read / undo / mute with one status line. `restore(group)` puts an undone group back in the caller's list when a read after the tap already dropped it; `listKey()` names that list, so a group goes back only to the list it was taken from. */
export function useAvisosActions(
  router,
  {
    returnTo = () => '',
    returnLabel = '',
    onNavigate,
    restore = null,
    listKey = () => '',
  } = {},
) {
  const status = ref(null)
  const busy = ref(false)

  async function run(work) {
    busy.value = true
    try {
      return await work()
    } catch (error) {
      status.value = { text: errorText(error), error: true }
      return null
    } finally {
      busy.value = false
    }
  }

  async function open(group) {
    const where = openTarget(group, router, returnTo(), returnLabel)
    if (where.kind === 'none') return where
    if (where.kind === 'route') {
      if (group.unread && !avisoWrites.pending.has(group.key))
        markGroupRead(group)
      onNavigate?.()
      await router.push(where.to)
    } else {
      // Desk and sibling apps are a full page load: the keepalive mark survives
      // it, so the page starts loading now instead of after the server answers.
      if (group.unread && !markReadOnLeave([group.key], group.names))
        await markRead({ keys: [group.key], names: group.names }).catch(
          () => null,
        )
      onNavigate?.()
      globalThis.window?.location.assign(where.href)
    }
    return where
  }

  /** Pointer resting on a row: fetch the page it opens (full page loads only). */
  function warm(group) {
    const where = openTarget(group, router, returnTo(), returnLabel)
    if (where.kind === 'app' || where.kind === 'desk')
      prefetchDocument(where.href)
  }

  /** Read at the tap: the row leaves and «Undo» shows now; a refusal brings the row back with the reason. → the server's answer, or null */
  async function read(group) {
    if (!group?.key || avisoWrites.pending.has(group.key)) return null
    const tap = markGroupRead(group)
    tap.list = listKey()
    status.value = { text: t('Aviso marked as read.'), undo: tap }
    const result = await tap.done
    if (tap.error && !tap.undone)
      status.value = { text: errorText(tap.error), error: true }
    return result
  }

  async function readAll(category, view) {
    // the list shows what it marked only with the read after it: no wait for more taps
    const result = await run(() =>
      avisoWrites.run(
        () =>
          markRead({
            category: category || 'all',
            view,
            requestId: avisoWrites.requestId(),
          }),
        { settleMs: 0 },
      ),
    )
    if (result) {
      const count = (result.native?.length || 0) + (result.crm?.length || 0)
      status.value = count
        ? { text: t('Avisos marked as read.'), undo: { result } }
        : { text: t('Nothing left to mark as read.') }
    }
    return result
  }

  async function undo() {
    const tap = status.value?.undo
    if (!tap || tap.undone) return
    if (!tap.group) {
      // «Mark all as read»: the rows come back with the read after it
      tap.undone = true
      const done = await run(() =>
        avisoWrites.run(() => undoRead(tap.result, avisoWrites.requestId()), {
          settleMs: 0,
        }),
      )
      if (done !== null) status.value = { text: t('Restored as unread.') }
      else tap.undone = false
      return
    }
    status.value = { text: t('Restored as unread.') }
    if (restore && tap.list === listKey()) restore(tap.group)
    try {
      await unmarkGroup(tap)
    } catch (error) {
      status.value = { text: errorText(error), error: true, undo: tap }
    }
  }

  async function mute(group, muted) {
    const prefs = await run(() => setMuted(group.kind, muted))
    if (prefs)
      status.value = {
        text: muted
          ? t('Muted. Find it under Muted to turn it back on.')
          : t('Unmuted. New avisos of this kind will show again.'),
      }
    return prefs
  }

  return { status, busy, open, warm, read, readAll, undo, mute }
}

/** One list of the stream on screen (the Avisos page, the bell's panel). `state()` names it ({ view, category, q }). A row a tap took off stays off until a read that began after its write; the counts leave it out; a read that began before a tap's write ended never paints over the same list. `cache` (utils/listCache) paints a list's last answer while its read runs. → { data, groups, shown, listed, loading, loadError, denied, load, paintCached, actions } */
export function useAvisosList(
  state,
  { router, cache = null, ...options } = {},
) {
  const data = ref(null)
  const groups = ref([])
  const loading = ref(false)
  const loadError = ref('')
  // The server refused the stream (not staff): the reason, shown as the guard.
  const denied = ref('')
  // The write generation the rows on screen were read at, and which list they are.
  const shownFrom = ref(-1)
  const shownList = ref('')
  const listOf = (s) => JSON.stringify([s.view, s.category, s.q || ''])
  const hidden = (g) => avisoWrites.isHidden(g.key, shownFrom.value)
  const shown = computed(() => groups.value.filter((g) => !hidden(g)))
  const listed = computed(() =>
    countedWithout(data.value, groups.value.filter(hidden)),
  )

  const actions = useAvisosActions(router, {
    ...options,
    listKey: () => listOf(state()),
    restore(group) {
      const back = withGroup(groups.value, group)
      if (back === groups.value) return
      groups.value = back
      data.value = countedBack(data.value, group)
    },
  })

  function show(result, from) {
    data.value = result
    groups.value = result?.groups || []
    shownFrom.value = from
    shownList.value = listOf(state())
  }

  function paintCached() {
    cache?.paint((result) => show(result, -1))
  }

  let sequence = 0
  async function load(start = 0) {
    const mine = ++sequence
    const listAt = start ? null : cache?.key()
    const from = avisoWrites.readFrom()
    const current = state()
    const list = listOf(current)
    loading.value = true
    loadError.value = ''
    try {
      const result = await loadStream(current, start)
      if (mine !== sequence) return
      // A tap's write ended (or started) after this read began: over the same
      // list it would paint an undone row away; the read after the run paints.
      if (!start && list === shownList.value && !avisoWrites.isFresh(from))
        return
      denied.value = ''
      if (start) {
        data.value = result
        groups.value = [...groups.value, ...(result?.groups || [])]
      } else {
        show(result, from)
        cache?.save(listAt, result)
      }
      paintBadge(result, current.view, from)
    } catch (error) {
      if (mine !== sequence) return
      if (errorKind(error) === 'permission') denied.value = errorText(error)
      else loadError.value = errorText(error)
    } finally {
      if (mine === sequence) loading.value = false
    }
  }

  return {
    data,
    groups,
    shown,
    listed,
    loading,
    loadError,
    denied,
    load,
    paintCached,
    actions,
  }
}
