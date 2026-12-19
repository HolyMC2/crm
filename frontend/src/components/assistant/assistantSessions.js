// The sheet's sessions (bot-sessions-20261027): «Nueva conversación», the
// earlier conversations (doco's conversations module, the Desk bubble's
// sidebar, through shell_api) and «Abierto», the work the chat left open:
// captures to finish and proposals waiting for a yes. That work lives on the
// server, not in the conversation, so a new conversation never strands it.
// «Nueva conversación» is «Liquidar» (S40): one tap closes the conversation
// into the list, archives the finished ones older than SETTLE_DAYS and says
// in one line what stays open; «Deshacer» brings both back. Thread
// management: a row's «⋯» resolves, snoozes, marks unread, regenerates the
// title and copies a conversation.
import { errorText as sentenceOf } from '@/utils/errorText'
import { reactive } from 'vue'
import { call } from 'frappe-ui'
import { parseServerDate, dayDiff } from '@/utils/display'
import { useTapWrites } from '@/composables/useTapWrites'
import { normalizeRow } from './assistantText'
import { loadAgenda } from './assistantAgenda'
import { openBtw } from './assistantBtw'
import { loadCanvas } from './assistantCanvas'
import { loadModels } from './assistantModels'
import {
  ASSISTANT_API,
  assistant,
  loadHistory,
  ownReset,
  restoreConversation,
  retireConversation,
} from './useAssistant'

export const ACTIONS_API = 'doco.docoutils.assistant.herramientas.api'
/** The server's «current» id: a search hit in the live conversation. */
export const CURRENT = 'current'
export const SEARCH_MIN = 2
/** Finished conversations older than this many days leave the list on «Liquidar». */
export const SETTLE_DAYS = 7
/** Taps close together share the one quiet read of their list after them. */
export const SETTLE_MS = 800
/** «Posponer»: the server turns each preset into a time (site time). */
export const SNOOZE_PRESETS = [
  { preset: '1h', label: () => __('In 1 hour') },
  { preset: '3h', label: () => __('In 3 hours') },
  { preset: 'tomorrow', label: () => __('Tomorrow at 9:00') },
  { preset: 'monday', label: () => __('Monday at 9:00') },
]

export const sessions = reactive({
  /** 'chat' | 'list' | 'transcript' | 'open' */
  view: 'chat',
  list: [],
  current: null,
  archivedCount: 0,
  /** Days without activity before a conversation archives itself; 0 = never. */
  archiveDays: 0,
  /** Snoozed conversations: out of the list until they wake, soonest first. */
  snoozed: [],
  showArchived: false,
  available: true,
  query: '',
  /** null until a search ran; then the server's results. */
  results: null,
  /** { conversation, messages } of the one opened read-only. */
  transcript: null,
  work: { captures: [], proposals: [], count: 0 },
  /** proposal name → 'confirm' | 'applying' | 'rejecting' */
  proposals: {},
  /** proposal name → { summary, text }: the receipt once applied or declined. */
  receipts: {},
  busy: false,
  error: '',
  /** The row a refused tap put back (a conversation id or a proposal name): `error` shows under it. */
  refused: '',
  /** What the last row action did, in one line («Copied.»). */
  notice: '',
  /** The last «Liquidar»: { closed, archived, open } until the next reset or its undo. */
  settled: null,
})

function errorText(error) {
  const message = sentenceOf(error)
  return message && !/^\s*</.test(message)
    ? String(message)
    : __('Muelle did not answer. Check your connection and try again.')
}

async function guarded(work) {
  sessions.error = ''
  sessions.refused = ''
  sessions.notice = ''
  try {
    return await work()
  } catch (error) {
    sessions.error = errorText(error)
    return null
  }
}

export function showView(view) {
  sessions.view = view
  sessions.error = ''
  sessions.refused = ''
  if (view === 'list') return loadConversations()
  if (view === 'open') return loadOpenWork()
  if (view === 'agenda') return loadAgenda()
  if (view === 'canvas') return loadCanvas()
}

/** A `client` command of the «/» list (doco comandos.py): `new`, `open`, `list`, `canvas`. */
export function runCommand(action, rest = '') {
  if (action === 'new') return newConversation()
  // «/btw ¿…?»: the side sheet, the conversation keeps going (assistantBtw.js)
  if (action === 'btw') return openBtw(rest)
  if (['open', 'list', 'canvas', 'agenda'].includes(action))
    return showView(action)
}

/** One reset of the live conversation: the log empties before the server answers (useAssistant.retireConversation keeps the old turns out), and comes back as it was when the server refuses. */
async function reset(work) {
  if (sessions.busy) return null
  sessions.busy = true
  const before = retireConversation()
  sessions.view = 'chat'
  sessions.transcript = null
  assistant.focus += 1
  ownReset.pending = true
  const out = await work()
  ownReset.pending = false
  sessions.busy = false
  if (!out) {
    restoreConversation(before)
    assistant.error = sessions.error
    return null
  }
  ownReset.cutoff = out.cutoff || out.conversation_cutoff || ownReset.cutoff
  // the server dropped this conversation's model pick with it
  await Promise.all([loadHistory(), loadOpenWork(), loadAgenda(), loadModels()])
  return out
}

/** «Nueva conversación» = «Liquidar» (shell_api.liquidar): no model turn, so it never waits behind an answer. */
export async function newConversation() {
  const out = await reset(async () => {
    const settled = await guarded(() =>
      call(`${ASSISTANT_API}.liquidar`, { dias: SETTLE_DAYS }),
    )
    if (settled) return settled
    return guarded(() => call(`${ASSISTANT_API}.new_conversation`))
  })
  if (out)
    sessions.settled = {
      closed: out.closed || null,
      archived: out.archived || [],
      open: out.open || null,
    }
}

/** «Deshacer»: the archived conversations come back and the closed one continues. */
export async function undoSettle() {
  const settled = sessions.settled
  if (!settled || sessions.busy) return
  for (const id of settled.archived) {
    const out = await guarded(() =>
      call(`${ASSISTANT_API}.conversation_archive`, {
        conversation_id: id,
        archived: 0,
      }),
    )
    if (out === null) return
  }
  sessions.settled = { ...settled, archived: [] }
  if (settled.closed && !(await continueConversation(settled.closed))) return
  sessions.settled = null
}

/** The one line «Liquidar» leaves on the clean chat: what was put away, what stays open. */
export function settledLine(settled) {
  if (!settled) return ''
  const n = settled.archived?.length || 0
  const parts = [__('Settled.')]
  if (n === 1) parts.push(__('Archived 1 finished conversation.'))
  else if (n > 1) parts.push(__('Archived {0} finished conversations.', [n]))
  const open = settled.open
  if (!open) return parts.join(' ')
  const counts = [
    [
      open.proposals,
      __('1 change waiting for your yes'),
      __('{0} changes waiting for your yes'),
    ],
    [open.captures, __('1 capture to finish'), __('{0} captures to finish')],
    [open.encargos, __('1 task on the agenda'), __('{0} tasks on the agenda')],
  ]
    .filter(([count]) => count > 0)
    .map(([count, one, many]) =>
      count === 1 ? one : many.replace('{0}', String(count)),
    )
  if (open.encargos_hoy)
    counts[counts.length - 1] += ` ${__('({0} today)', [open.encargos_hoy])}`
  parts.push(
    counts.length
      ? __('Still open: {0}.', [counts.join(', ')])
      : __('Nothing stays open.'),
  )
  return parts.join(' ')
}

// A conversation row's tap shows in the list at once; its write waits its turn
// behind the others, and one quiet read of the list follows a run of taps.
let rowWrites = conversationWrites()
function conversationWrites() {
  return useTapWrites({
    settle: () => loadConversations({ quiet: true }),
    settleMs: SETTLE_MS,
  })
}

/** The list as the server says, less the rows a tap took out (`from`: rowWrites.readFrom() when the read started). */
function paintConversations(out, from) {
  sessions.available = out.available !== false
  sessions.current = out.current || null
  sessions.list = (out.conversations || []).filter(
    (row) => !rowWrites.isHidden(row.id, from),
  )
  sessions.archivedCount = out.archived || 0
  sessions.archiveDays = out.archive_days || 0
  sessions.snoozed = out.snoozed || []
  if (rowWrites.isFresh(from)) rowWrites.release(from)
}

/** `quiet`: the read after a run of taps; a tap since it started brings its own, and a refusal's reason stays on screen. */
export async function loadConversations({ quiet = false } = {}) {
  const from = rowWrites.readFrom()
  const read = () =>
    call(`${ASSISTANT_API}.conversations`, {
      archived: sessions.showArchived ? 1 : 0,
    })
  if (!quiet) {
    const out = await guarded(read)
    if (out) paintConversations(out, from)
    return
  }
  try {
    const out = await read()
    if (rowWrites.isFresh(from)) paintConversations(out, from)
  } catch {
    // the next open of the list reads it again
  }
}

export function toggleArchived() {
  sessions.showArchived = !sessions.showArchived
  return loadConversations()
}

/** An earlier conversation, read-only; the live one is the chat itself. */
export async function openConversation(id) {
  if (!id || id === CURRENT) {
    sessions.view = 'chat'
    return
  }
  const out = await guarded(() =>
    call(`${ASSISTANT_API}.conversation`, { conversation_id: id }),
  )
  if (!out) return
  // opening it reads it (the server marked it read too)
  for (const row of [...sessions.list, ...sessions.snoozed])
    if (row.id === id) row.unread = false
  sessions.transcript = {
    conversation: out.conversation,
    messages: (out.messages || []).map(normalizeRow),
  }
  sessions.view = 'transcript'
}

/** «Seguir esta conversación»: a new conversation seeded with its questions. */
export async function continueConversation(id) {
  sessions.settled = null
  return reset(() =>
    guarded(() =>
      call(`${ASSISTANT_API}.conversation_continue`, { conversation_id: id }),
    ),
  )
}

/** Where a row is on screen: its list ('list' or 'snoozed'), its place and the row. */
function locate(id) {
  for (const list of ['list', 'snoozed']) {
    const at = sessions[list].findIndex((row) => row.id === id)
    if (at >= 0) return { list, at, row: sessions[list][at] }
  }
  return null
}

/** The conversation a refused tap put back, when the list shows it: its reason goes under the row, else under the list. */
export function refusedConversation() {
  const id = sessions.error && sessions.refused
  if (!id || sessions.results) return ''
  const snoozed =
    !sessions.showArchived && sessions.snoozed.some((row) => row.id === id)
  return snoozed || sessions.list.some((row) => row.id === id) ? id : ''
}

/** `row` into `list` at `at`, or where the server would put it (snoozed: soonest first; the rest: newest first). */
function placeRow(list, row, at = -1) {
  const rows = sessions[list].filter((r) => r.id !== row.id)
  let index = at
  if (index < 0 || index > rows.length) {
    index = rows.findIndex((r) =>
      list === 'snoozed'
        ? String(r.snoozed_until || '') > String(row.snoozed_until || '')
        : String(r.ended_at || '') < String(row.ended_at || ''),
    )
    if (index < 0) index = rows.length
  }
  rows.splice(index, 0, row)
  sessions[list] = rows
}

const pick = (row, keys) =>
  Object.fromEntries(
    keys.filter((k) => k in (row || {})).map((k) => [k, row[k]]),
  )

/**
 * One row's write, shown at the tap. `show(row)`: the row as the tap leaves it,
 * or null when it leaves its list; `into`: the list it moves to; `joins`: the
 * list the server's row joins once it answers (a snooze's wake-up time is the
 * server's); `keep`: the answer's fields the row takes; `count`: how the
 * archived count moves. A refusal puts the row back where it was and says why.
 */
function rowWrite(
  method,
  args,
  { show, into = '', joins = '', keep = [], count = 0 },
) {
  const id = args.conversation_id
  sessions.error = ''
  sessions.refused = ''
  sessions.notice = ''
  const from = locate(id)
  const shown = from ? show(from.row) : null
  if (from) {
    sessions[from.list] = sessions[from.list].filter((r) => r.id !== id)
    if (shown) placeRow(into || from.list, shown, into ? -1 : from.at)
    else rowWrites.hide(id)
  }
  sessions.archivedCount += count
  return rowWrites.run(async () => {
    try {
      const answer = await call(`${ASSISTANT_API}.${method}`, args)
      if (!shown) rowWrites.leaves(id)
      const now = locate(id)
      if (now && keep.length)
        sessions[now.list] = sessions[now.list].map((r) =>
          r.id === id ? { ...r, ...pick(answer, keep) } : r,
        )
      if (joins && answer?.id) placeRow(joins, { ...from?.row, ...answer })
      return answer
    } catch (error) {
      for (const list of ['list', 'snoozed'])
        sessions[list] = sessions[list].filter((r) => r.id !== id)
      if (from) placeRow(from.list, from.row, from.at)
      rowWrites.show(id)
      sessions.archivedCount -= count
      sessions.error = errorText(error)
      sessions.refused = from ? id : ''
      return null
    }
  })
}

export function renameConversation(id, title) {
  const name = String(title || '').trim()
  return rowWrite(
    'conversation_rename',
    { conversation_id: id, title: name },
    { show: (row) => ({ ...row, title: name || row.title }), keep: ['title'] },
  )
}

export function pinConversation(id, pinned) {
  return rowWrite(
    'conversation_pin',
    { conversation_id: id, pinned: pinned ? 1 : 0 },
    { show: (row) => ({ ...row, pinned: Boolean(pinned) }), keep: ['pinned'] },
  )
}

export function archiveConversation(id, archived) {
  return rowWrite(
    'conversation_archive',
    { conversation_id: id, archived: archived ? 1 : 0 },
    { show: () => null, count: archived ? 1 : -1 },
  )
}

/** Resolved: done with, at the foot of the list. */
export function settleConversation(id, settled) {
  return rowWrite(
    'conversation_settle',
    { conversation_id: id, settled: settled ? 1 : 0 },
    {
      show: (row) => ({
        ...row,
        settled: Boolean(settled),
        ...(settled && { unread: false, snoozed_until: null }),
      }),
      keep: ['settled', 'unread'],
    },
  )
}

/** Out of the list until a preset's time, then back unread; no preset brings it back now. */
export function snoozeConversation(id, preset = null) {
  if (preset)
    return rowWrite(
      'conversation_snooze',
      { conversation_id: id, preset },
      { show: () => null, joins: 'snoozed' },
    )
  return rowWrite(
    'conversation_snooze',
    { conversation_id: id },
    { show: (row) => ({ ...row, snoozed_until: null }), into: 'list' },
  )
}

export function markUnread(id, unread) {
  return rowWrite(
    'conversation_unread',
    { conversation_id: id, unread: unread ? 1 : 0 },
    { show: (row) => ({ ...row, unread: Boolean(unread) }), keep: ['unread'] },
  )
}

/** A new title from the person's own questions (doco's cheap model): the row takes it when it comes. */
export function retitleConversation(id) {
  return rowWrite(
    'conversation_retitle',
    { conversation_id: id },
    { show: (row) => row, keep: ['title'] },
  )
}

/** The conversation as text (doco's export) on the clipboard. */
export async function copyConversation(id) {
  const out = await guarded(() =>
    call(`${ASSISTANT_API}.conversation_export`, { conversation_id: id }),
  )
  if (!out) return false
  try {
    await navigator.clipboard.writeText(out.text || '')
  } catch {
    sessions.error = __(
      'This browser did not let Muelle copy. Open the conversation and select its text.',
    )
    return false
  }
  sessions.notice = __('Conversation copied.')
  return true
}

let searchTurn = 0
export async function searchConversations(query) {
  sessions.query = query
  const text = String(query || '').trim()
  const turn = ++searchTurn
  if (text.length < SEARCH_MIN) {
    sessions.results = null
    return
  }
  const out = await guarded(() =>
    call(`${ASSISTANT_API}.conversation_search`, { query: text }),
  )
  // an older search that answers late does not replace a newer one
  if (out && turn === searchTurn) sessions.results = out
}

/** The list as the Desk bubble groups it: pinned first, then the unread ones («To review»), then by the day the conversation ended (today, this week, before), and the resolved ones at the foot. */
export function groupConversations(rows, now = new Date()) {
  const groups = [
    { key: 'pinned', label: __('Pinned', null, 'Conversations'), rows: [] },
    { key: 'unread', label: __('To review', null, 'Conversations'), rows: [] },
    { key: 'today', label: __('Today'), rows: [] },
    { key: 'week', label: __('This week'), rows: [] },
    { key: 'before', label: __('Earlier'), rows: [] },
    { key: 'settled', label: __('Resolved', null, 'Conversations'), rows: [] },
  ]
  const [pinned, unread, today, week, before, settled] = groups
  for (const row of rows || []) {
    if (row.pinned) {
      pinned.rows.push(row)
      continue
    }
    if (row.settled) {
      settled.rows.push(row)
      continue
    }
    if (row.unread) {
      unread.rows.push(row)
      continue
    }
    const date = parseServerDate(row.ended_at)
    const diff = date ? dayDiff(date, now) : -Infinity
    if (diff === 0) today.rows.push(row)
    else if (diff > -7) week.rows.push(row)
    else before.rows.push(row)
  }
  return groups.filter((g) => g.rows.length)
}

// A proposal's «Rechazar» leaves the tray at the tap; «Aplicar» changes the
// shop's records, so it shows «Aplicando…» until doco's receipt. One quiet read
// of the tray follows a run of taps.
let workWrites = proposalWrites()
function proposalWrites() {
  return useTapWrites({
    settle: () => loadOpenWork({ quiet: true }),
    settleMs: SETTLE_MS,
  })
}

/** `quiet`: the read after a run of taps (see loadConversations). */
export async function loadOpenWork({ quiet = false } = {}) {
  const from = workWrites.readFrom()
  const read = () => call(`${ASSISTANT_API}.open_work`)
  let out
  if (quiet) {
    try {
      out = await read()
    } catch {
      return
    }
    if (!workWrites.isFresh(from)) return
  } else {
    out = await guarded(read)
    if (!out) return
  }
  const proposals = (out.proposals || []).filter(
    (row) => !workWrites.isHidden(row.name, from),
  )
  const captures = out.captures || []
  sessions.work = {
    captures,
    proposals,
    count: captures.length + proposals.length,
  }
  if (workWrites.isFresh(from)) workWrites.release(from)
}

/** «Aplicar» asks once more on the row itself: the tray shows no preview. */
export async function applyProposal(name) {
  if (sessions.proposals[name] !== 'confirm') {
    sessions.proposals = { ...sessions.proposals, [name]: 'confirm' }
    return
  }
  await settle(name, 'applying', 'aplicar')
}

export function rejectProposal(name) {
  return settle(name, 'rejecting', 'rechazar')
}

export function keepProposal(name) {
  const next = { ...sessions.proposals }
  delete next[name]
  sessions.proposals = next
}

/** The proposal a refused tap left in the tray: its reason goes under it. */
export function refusedProposal() {
  const name = sessions.error && sessions.refused
  return name && sessions.work.proposals.some((p) => p.name === name)
    ? name
    : ''
}

/** The row out of the tray, its receipt on top → what puts both back. */
function settleRow(name, row, text) {
  const at = sessions.work.proposals.findIndex((p) => p.name === name)
  const proposals = sessions.work.proposals.filter((p) => p.name !== name)
  sessions.work = {
    ...sessions.work,
    proposals,
    count: sessions.work.captures.length + proposals.length,
  }
  workWrites.hide(name)
  sessions.receipts = {
    ...sessions.receipts,
    [name]: { summary: row?.summary || name, text },
  }
  return () => {
    const back = sessions.work.proposals.filter((p) => p.name !== name)
    if (row) back.splice(at < 0 ? back.length : at, 0, row)
    sessions.work = {
      ...sessions.work,
      proposals: back,
      count: sessions.work.captures.length + back.length,
    }
    workWrites.show(name)
    const receipts = { ...sessions.receipts }
    delete receipts[name]
    sessions.receipts = receipts
  }
}

function settle(name, state, method) {
  sessions.error = ''
  sessions.refused = ''
  const row = sessions.work.proposals.find((p) => p.name === name)
  const declined = method === 'rechazar'
  // a decline changes nothing in the shop: it leaves the tray at the tap
  const putBack = declined ? settleRow(name, row, __('Not applied.')) : null
  if (!declined) sessions.proposals = { ...sessions.proposals, [name]: state }
  return workWrites.run(async () => {
    try {
      const out = await call(`${ACTIONS_API}.${method}`, { accion: name })
      if (!declined) settleRow(name, row, out?.recibo || __('Done.'))
      workWrites.leaves(name)
      return out
    } catch (error) {
      putBack?.()
      sessions.error = errorText(error)
      sessions.refused = row ? name : ''
      return null
    } finally {
      keepProposal(name)
    }
  })
}

/** Tests only. */
export function _resetSessions() {
  Object.assign(sessions, {
    view: 'chat',
    list: [],
    current: null,
    archivedCount: 0,
    archiveDays: 0,
    snoozed: [],
    showArchived: false,
    available: true,
    query: '',
    results: null,
    transcript: null,
    work: { captures: [], proposals: [], count: 0 },
    proposals: {},
    receipts: {},
    busy: false,
    error: '',
    refused: '',
    notice: '',
    settled: null,
  })
  searchTurn = 0
  rowWrites.reset()
  workWrites.reset()
  rowWrites = conversationWrites()
  workWrites = proposalWrites()
}
