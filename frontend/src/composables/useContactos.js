import {
  computed,
  getCurrentInstance,
  onBeforeUnmount,
  reactive,
  ref,
  toValue,
  watch,
} from 'vue'
import { toast } from 'frappe-ui'
import { loadContactPage, pageRead } from '@/utils/recordPage'
import { useTapWrites } from '@/composables/useTapWrites'
import { DIALOG } from '@/composables/dialogKeys'
import { errorText } from '@/utils/errorText'
import {
  callError,
  contactScope,
  createReadCache,
  contactStorage,
  enterContactScope,
  loadContactState,
  recovery,
  saveContactState,
  scopedKey,
  stableRequest,
  sourceRef,
} from '@/utils/contactos'

// Same request as frappe-ui's call, but a refusal keeps the server's GuardDTO
// (`guard`) so editors recover by its stable code, never by message text.
async function postMethod(path, args) {
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Frappe-Site-Name': window.location.hostname,
  }
  if (window.csrf_token && window.csrf_token !== '{{ csrf_token }}')
    headers['X-Frappe-CSRF-Token'] = window.csrf_token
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
  throw callError(path, response.status, data)
}
export async function contactosApi(method, args = {}) {
  const message = await postMethod(`doco.contactos.api.${method}`, args)
  // Any write can change list rows or the record; reads re-ask the server.
  if (!READS.has(method)) contactosReads.clear()
  return message
}
/** «Contactos en los teléfonos»: the phones' address book (doco.contactos.telefonos). */
export function telefonosApi(method, args = {}) {
  return postMethod(`doco.contactos.telefonos.api.${method}`, args)
}
/** «Personalizar» (the shop's extra fields): a change also refreshes Contactos' reads. */
export async function personalizarApi(method, args = {}) {
  const message = await postMethod(`doco.personalizar.api.${method}`, args)
  if (method !== 'list_fields') contactosReads.clear()
  return message
}
const READS = new Set([
  'bootstrap',
  'search',
  'get_record',
  'get_editor_meta',
  'candidates',
  'list_followups',
  'get_followup',
  'list_segments',
  'lookup',
  'duplicates',
  'duplicate_preview',
])
// Responses live in memory only, per site and user (never browser storage).
export const contactosReads = createReadCache({ max: 40 })
let readsScope = null
/** Cache key for a read, scoped to the current site and user. */
export function contactosReadKey(method, args = {}) {
  const scope = contactScope()
  if (scope !== readsScope) {
    contactosReads.clear()
    readsScope = scope
  }
  return `${scope}|${method}|${JSON.stringify(args)}`
}
const BOOT_FRESH_MS = 60_000
const RECORD_FRESH_MS = 15_000
/** A record DTO: one shared request with a hover prefetch, and a copy under 15 s old is used as is (writes clear the cache; versions still guard saves). */
export function readRecord(ref, { fresh = false } = {}) {
  const args = { source: ref.source, name: ref.name }
  const key = contactosReadKey('get_record', args)
  const hit = contactosReads.get(key)
  if (!fresh && hit && Date.now() - hit.at < RECORD_FRESH_MS)
    return Promise.resolve(hit.value)
  // The record page's one read carries the first one (utils/recordPage).
  return contactosReads.load(
    key,
    () =>
      (fresh
        ? Promise.resolve(null)
        : pageRead('doco.contactos.api.get_record', args)
      ).then((hit) => (hit ? hit.data : contactosApi('get_record', args))),
    { fresh },
  )
}
// A press on a row starts the contact's one page read (utils/recordPage); the
// record lands in this cache from it.
export function prefetchRecord(ref) {
  const target = sourceRef(ref)
  if (!target.name) return
  loadContactPage(target)
  readRecord(target).catch(() => {})
}
// What a person typed and has not saved holds silent updates back; a receipt
// alone (an older build stored request ids as drafts with nothing typed) does not.
const unsaved = (entry) =>
  !!entry?.dirty &&
  !!entry.draft &&
  typeof entry.draft === 'object' &&
  Object.keys(entry.draft).length > 0
/** A write's request id, the same on a retry of the same payload (the server answers it from its receipt); a receipt, never a draft. */
export function useRequestIds(key) {
  const scope = contactScope()
  const storage = contactStorage()
  enterContactScope(storage, scope)
  function id(payload) {
    const stored = `request:${toValue(key)}`
    const receipt = stableRequest(
      loadContactState(storage, scope, stored)?.receipt,
      payload,
    )
    saveContactState(storage, scope, stored, { receipt })
    return receipt.id
  }
  return { id }
}
export function useContactosDraft(key, defaults = {}) {
  const scope = contactScope()
  const storage = contactStorage()
  enterContactScope(storage, scope)
  const draftKey = computed(() => toValue(key))
  const saved = loadContactState(storage, scope, `draft:${draftKey.value}`)
  const draft = ref(saved?.draft || JSON.parse(JSON.stringify(defaults)))
  let baseline = JSON.stringify(defaults)
  let receipt = saved?.receipt || null
  function markDrafts() {
    if (typeof window === 'undefined') return
    let any = false
    try {
      any = Object.keys(storage || {}).some(
        (k) =>
          k.startsWith(`contactos:${scope}:draft:`) &&
          unsaved(JSON.parse(storage.getItem(k))),
      )
    } catch {
      /* private storage */
    }
    window.__MUELLE_HAS_DRAFT__ = any
  }
  watch(
    draft,
    () => {
      if (JSON.stringify(draft.value) === baseline) {
        try {
          storage?.removeItem(scopedKey(scope, `draft:${draftKey.value}`))
        } catch {
          /* optional storage */
        }
      } else
        saveContactState(storage, scope, `draft:${draftKey.value}`, {
          draft: draft.value,
          receipt,
          dirty: true,
        })
      markDrafts()
    },
    { deep: true },
  )
  function acceptInitial(value) {
    draft.value = JSON.parse(JSON.stringify(value))
    baseline = JSON.stringify(draft.value)
  }
  watch(
    draftKey,
    (value) => {
      const stored = loadContactState(storage, scope, `draft:${value}`)
      draft.value = stored?.draft || JSON.parse(JSON.stringify(defaults))
      receipt = stored?.receipt || null
      baseline = JSON.stringify(defaults)
      markDrafts()
    },
    { flush: 'sync' },
  )
  function id(payload) {
    receipt = stableRequest(receipt, payload)
    saveContactState(storage, scope, `draft:${draftKey.value}`, {
      draft: draft.value,
      receipt,
      dirty: JSON.stringify(draft.value) !== baseline,
    })
    markDrafts()
    return receipt.id
  }
  function clear() {
    receipt = null
    try {
      storage?.removeItem(scopedKey(scope, `draft:${draftKey.value}`))
    } catch {
      /* optional storage */
    }
    markDrafts()
  }
  markDrafts()
  return { draft, id, clear, acceptInitial, restored: !!saved }
}
export function useContactosBootstrap() {
  const cached = contactosReads.get(contactosReadKey('bootstrap'))
  const boot = ref(cached?.value ?? null),
    error = ref(null),
    loading = ref(false)
  // Always asks the server (after saving a segment, configuration or retry).
  async function reload({ fresh = true } = {}) {
    loading.value = true
    error.value = null
    try {
      boot.value = await contactosReads.load(
        contactosReadKey('bootstrap'),
        () =>
          (fresh
            ? Promise.resolve(null)
            : pageRead('doco.contactos.api.bootstrap', {})
          ).then((hit) => (hit ? hit.data : contactosApi('bootstrap'))),
        { fresh },
      )
    } catch (e) {
      error.value = e
    } finally {
      loading.value = false
    }
  }
  // Opening a page: a cached boot renders at once and revalidates in the
  // background once it is a minute old; only the first visit waits for it.
  async function ensure() {
    const hit = contactosReads.get(contactosReadKey('bootstrap'))
    if (!hit) return reload({ fresh: false })
    boot.value = hit.value
    if (Date.now() - hit.at > BOOT_FRESH_MS) reload({ fresh: false })
  }
  return {
    boot,
    error,
    loading,
    reload,
    ensure,
    capabilities: computed(() => boot.value?.capabilities || {}),
  }
}
// Taps close together share the one read after them.
const FOLLOWUP_SETTLE_MS = 800
const byDate = (a, b) =>
  String(a.date || a.due_date || '9999').localeCompare(
    String(b.date || b.due_date || '9999'),
  )
const newestFirst = (a, b) =>
  String(b.modified || '').localeCompare(String(a.modified || ''))
const taskWords = (task) => {
  const text = String(task?.description || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > 60 ? `${text.slice(0, 59)}…` : text
}
/** Done and cancelled pendientes, newest first: a record's (`source`, `name`) or all of mine. */
export async function readDoneFollowups(source = {}) {
  const pages = await Promise.all(
    ['Closed', 'Cancelled'].map(async (status) => {
      const args = { ...source, status }
      // A record's page read carries its first ones (utils/recordPage).
      const hit = source.name
        ? await pageRead('doco.contactos.api.list_followups', args)
        : null
      return hit
        ? hit.data
        : contactosReads.load(contactosReadKey('list_followups', args), () =>
            contactosApi('list_followups', args),
          )
    }),
  )
  return {
    rows: pages
      .flatMap((page) => (page.available === false ? [] : page.rows || []))
      .sort(newestFirst),
    more: pages.some((page) => page.has_more),
  }
}
/** Why Doco refused a tap, in the worker's words. */
function refusalReason(error) {
  const { kind, title } = recovery(error)
  return errorText(error) || (kind === 'network' ? 'Sin conexión.' : title)
}
/** A refused tap: what stayed as it was, why, and `retry` only where trying again can help (no answer, or the server failed). */
function tapRefusal(task, status, error, again) {
  const { kind } = recovery(error)
  const code = Number(error?.status || error?.httpStatus || 0)
  const what = taskWords(task)
  return {
    title:
      status === 'Closed'
        ? `«${what}» sigue pendiente`
        : `«${what}» no se reabrió`,
    reason: refusalReason(error),
    retry: kind === 'network' || code >= 500 ? again : null,
  }
}
function toastRefused({ title, reason, retry }) {
  toast.error(title, {
    description: reason,
    action: retry ? { label: 'Reintentar', onClick: retry } : undefined,
  })
}
// One overlay per site and user, shared by every page that shows my pendientes:
// «Hecho y siguiente» on the list opens the next record while the write is on
// its way, and that record (or the list again) already shows it done.
let overlay = null
function followupOverlay() {
  const scope = contactScope()
  if (overlay?.scope === scope) return overlay
  const pages = new Set()
  overlay = {
    scope,
    pages,
    // one queue; the read after a run is each open page's own
    writes: useTapWrites({
      settle: () => pages.forEach((page) => page.settle?.()),
      settleMs: FOLLOWUP_SETTLE_MS,
    }),
    // name → the task as the tap left it, until a page reads both lists after it
    moved: reactive(new Map()),
    // name → the write generation from which a read carries it
    settledAt: new Map(),
    // name → the version its last write left, for its next write
    versions: new Map(),
    // name → its latest tap: an earlier write's answer no longer paints
    turns: new Map(),
    // a refusal in this run: the task's later writes would meet it again
    refusedNow: new Set(),
    // name → a «Pendiente hecho» held back until announce(name)
    held: new Map(),
  }
  return overlay
}
/**
 * The worker's own pendientes on Contactos (the record and «Mis pendientes»):
 * «Hecho» and «Reabrir» move the row on the tap, the write queues behind the
 * others with the version the write before it left, one quiet `settle()` read
 * follows a run of taps on every open page, and a refusal puts the row back and
 * hands `refused({ title, reason, retry })` to the page it was tapped on (a
 * toast once that page has gone). A list read paints through
 * `painted(list, from)` with the `readFrom()` it started at; `shown(open, done)`
 * is what the screen shows.
 */
export function useFollowupTaps({ key, settle = null, refused = null }) {
  const store = followupOverlay()
  const { writes, moved, settledAt, versions, turns, refusedNow, held } = store
  const { id } = useRequestIds(key)
  // the generation each list's last server read here started at
  const from = reactive({ open: 0, done: 0 })
  // what this page has read: another page's taps show here on these only
  const seen = new Set()
  // another record here, or the page gone: a refusal becomes a toast
  let epoch = 0
  let alive = !!getCurrentInstance()
  if (alive) {
    const page = { settle }
    store.pages.add(page)
    onBeforeUnmount(() => {
      alive = false
      store.pages.delete(page)
    })
  }
  /** Another record on this page: nothing read here yet. */
  function reset() {
    epoch++
    from.open = 0
    from.done = 0
    seen.clear()
  }

  function send(task, status, said, { quiet = false, request = null } = {}) {
    const name = task.name
    const at = epoch
    const turn = (turns.get(name) || 0) + 1
    turns.set(name, turn)
    seen.add(name)
    moved.set(name, { ...task, status })
    writes.hide(name)
    let shown
    const raise = () => {
      shown = said?.()
    }
    if (quiet) held.set(name, raise)
    else raise()
    const back = () => {
      moved.delete(name)
      writes.show(name)
      held.delete(name)
      if (shown !== undefined) toast.dismiss(shown)
    }
    return writes.run(async () => {
      try {
        if (refusedNow.has(name)) {
          back()
          return null
        }
        if (!request) {
          // the newer of what the last write here left and what the row was read with
          const mine = String(versions.get(name) || '')
          const payload = {
            name,
            modified: mine > String(task.modified || '') ? mine : task.modified,
            status,
          }
          request = { payload, request_id: id(payload) }
        }
        const answer = await contactosApi('update_followup', request)
        const row = (answer?.rows || []).find((r) => r.name === name)
        if (row?.modified) versions.set(name, row.modified)
        if (turns.get(name) === turn) {
          moved.set(name, row || { ...task, status })
          writes.leaves(name)
          settledAt.set(name, writes.readFrom() + 1)
        }
        return row || null
      } catch (error) {
        back()
        refusedNow.add(name)
        const again = () => {
          refusedNow.delete(name)
          return send(task, status, said, { request })
        }
        const refusal = tapRefusal(task, status, error, again)
        if (alive && at === epoch && refused) refused(refusal)
        else toastRefused(refusal)
        return null
      } finally {
        if (turns.get(name) === turn) turns.delete(name)
        if (writes.queued <= 1) refusedNow.clear()
      }
    })
  }

  /** «Hecho»: into «Completados» at once, with «Deshacer»; `quiet` holds that until announce(). */
  function complete(task, { quiet = false } = {}) {
    if (task?.status !== 'Open' || moved.get(task.name)?.status === 'Closed')
      return null
    return send(
      task,
      'Closed',
      () =>
        toast.success('Pendiente hecho', {
          duration: 8000,
          action: {
            label: 'Deshacer',
            onClick: () =>
              reopen({ ...task, ...moved.get(task.name), status: 'Closed' }),
          },
        }),
      { quiet },
    )
  }

  /** «Reabrir» a done or cancelled one, or «Deshacer» a «Hecho»: back to the open list. */
  function reopen(task) {
    if (!task || moved.get(task.name)?.status === 'Open') return null
    return send(task, 'Open', () => toast.success('Pendiente reabierto'))
  }

  /** A held «Pendiente hecho» (a sheet opened over the tap) says so now, unless the write was refused. */
  function announce(name) {
    const raise = held.get(name)
    held.delete(name)
    raise?.()
  }

  /** A list read that started at `at` is on screen: what both lists here show needs no overlay. */
  function painted(list, at) {
    from[list] = at
    const both = Math.min(from.open, from.done)
    for (const [name, gen] of settledAt)
      if (gen <= both) {
        settledAt.delete(name)
        moved.delete(name)
      }
  }

  const fromRead = (rows, list, open) =>
    rows.filter(
      (t) =>
        !writes.isHidden(t.name, from[list]) &&
        ((moved.get(t.name)?.status || t.status) === 'Open') === open,
    )
  const movedTo = (open, rows) =>
    [...moved.values()].filter(
      (t) =>
        seen.has(t.name) &&
        (t.status === 'Open') === open &&
        !rows.some((r) => r.name === t.name),
    )

  /** What the screen shows: the reads' rows with the taps on their way applied, open ones by date, done ones newest first. */
  function shown(openRows = [], doneRows = []) {
    for (const row of openRows) seen.add(row.name)
    for (const row of doneRows) seen.add(row.name)
    const open = fromRead(openRows, 'open', true)
    const done = fromRead(doneRows, 'done', false)
    return {
      open: [...movedTo(true, open), ...open].sort(byDate),
      done: [...movedTo(false, done), ...done],
    }
  }

  return {
    complete,
    reopen,
    announce,
    shown,
    painted,
    reset,
    readFrom: () => writes.readFrom(),
  }
}

/** A refused tag save the page cannot open its dialog for: said in a toast, with «Abrir» when `open` can. */
function toastTagsRefused(error, open = null) {
  toast.error('Las etiquetas no se guardaron', {
    description: refusalReason(error),
    action: open ? { label: 'Abrir', onClick: open } : undefined,
  })
}
/**
 * «Guardar etiquetas» on a record: the chips show `asked` (the tags on their
 * way) at the tap, and the write queues behind this record's others with the
 * newer of the version its dialog started from and the one the last answer
 * left, so a second save never meets the first as someone else's change. Each
 * answer goes to `answered(answer)` (the page patches its record; no read
 * follows); an answer for a record the page no longer shows goes to
 * `away(where)`, so the page's kept copy of that record is read afresh. A
 * refusal stops the writes queued after it and hands the page
 * `refused({ error, tags, base })` with the last tags asked for; with a dialog
 * up it is a toast with «Abrir», and once the page shows another record or has
 * gone, a toast alone.
 */
export function useTagTaps({ target, answered, refused, away }) {
  const writes = useTapWrites()
  const asked = ref(null)
  let turn = 0
  // the version the last answer here left
  let left = ''
  // the first refusal of this run of taps, and the last tags asked for
  let stopped = null
  let latest = []
  // another record on the page, or the page gone: answers and refusals stay away
  let epoch = 0
  let alive = !!getCurrentInstance()
  if (alive)
    onBeforeUnmount(() => {
      alive = false
    })
  const here = (at) => at === epoch && alive

  function save({ tags, base = {} }) {
    const mine = ++turn
    const at = epoch
    const where = sourceRef(toValue(target))
    // Keyed at the tap: a write queued here may run after another record opened.
    const { id } = useRequestIds(`tags:${where.source}:${where.name}`)
    asked.value = tags
    latest = tags
    return writes.run(
      async () => {
        try {
          if (stopped && at === epoch) return null
          const from = String(base.modified || '')
          const payload = {
            ...where,
            modified: left > from ? left : from,
            tags,
          }
          const answer = await contactosApi('save_tags', {
            payload,
            request_id: id(payload),
          })
          if (!here(at)) {
            away?.(where)
            return answer
          }
          if (answer?.modified) left = String(answer.modified)
          answered(answer)
          if (mine === turn) asked.value = null
          return answer
        } catch (error) {
          if (here(at)) stopped ??= { error, base }
          else toastTagsRefused(error)
          return null
        } finally {
          if (stopped && at === epoch && writes.queued <= 1) {
            const refusal = { ...stopped, tags: latest }
            stopped = null
            asked.value = null
            if (!alive) toastTagsRefused(refusal.error)
            else if (globalThis.document?.querySelector(DIALOG))
              toastTagsRefused(
                refusal.error,
                () => here(at) && refused(refusal),
              )
            else refused(refusal)
          }
        }
      },
      { settle: false },
    )
  }

  /** Another record on the page: nothing asked for here, no version left; a refusal still waiting is said in a toast. */
  function reset() {
    epoch++
    asked.value = null
    left = ''
    if (stopped) toastTagsRefused(stopped.error)
    stopped = null
  }

  return { asked, save, reset }
}
