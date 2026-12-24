// What the Bandeja last answered on this device, so its next opening draws at
// once while it is read again. It is a shell list (utils/listCache): kept per
// site, user and permissions, for a day at most, swept on logout. The
// conversations are kept per view (tab, channel, etiqueta, filters), so a list
// never shows under another one's filters; a search is not kept.
import {
  dropCachedList,
  listKey,
  readCachedList,
  writeCachedList,
} from '@/utils/listCache'

const ROWS = 30
const WORDS = 60
const ABOVE = listKey('bandeja-arriba', null)
// The copies of before listCache, per user only.
const OLD_PREFIX = 'doco-inbox-queue-'

// The copy is a preview of the list, not an archive of the conversations.
const preview = (row) => ({
  ...row,
  last_message: (row.last_message || '').slice(0, WORDS),
})
// A clock stays out of the copy: «Vence en 12 min» is false an hour later.
const withoutClock = (row) => ({
  ...row,
  waiting_secs: null,
  due_in_secs: null,
  sla_overdue: false,
})

/** The conversations' key for `view`; null for a search. */
export function viewKey({ search, ...view }) {
  return search ? null : listKey('bandeja', view)
}
export function keptRows(key) {
  const rows = readCachedList(key)?.rows
  return Array.isArray(rows) ? rows : null
}
export function keepRows(key, rows) {
  if (key)
    writeCachedList(key, {
      rows: rows.slice(0, ROWS).map((row) => withoutClock(preview(row))),
    })
}
export function dropRows(key) {
  dropCachedList(key)
}

/** What sits over the conversations: `{ orphans, comments, counts… }`. */
export function keptAbove() {
  return readCachedList(ABOVE) || {}
}
export function keepAbove({ orphans, comments, ...counts }) {
  writeCachedList(ABOVE, {
    ...counts,
    orphans: orphans?.map(preview),
    comments,
  })
}
export function dropAbove() {
  dropCachedList(ABOVE)
}

export function sweepOldCopies() {
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(OLD_PREFIX)) localStorage.removeItem(key)
  } catch {
    // Storage unavailable: nothing was kept.
  }
}
