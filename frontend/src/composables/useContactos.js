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
import { errorText } from '@/utils/errorText'
import {
  callError,
  contactScope,
  createReadCache,
  contactStorage,
  enterContactScope,
  errorKind,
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
const taskWords = (task) => {
  const text = String(task?.description || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > 60 ? `${text.slice(0, 59)}…` : text
}
/** A tap's write refused where its row is no longer on screen: what stayed as it was, why, and «Reintentar» when trying again can help. */
function toastRefused(task, status, error, retry) {
  const what = taskWords(task)
  const kind = errorKind(error)
  toast.error(
    status === 'Closed'
      ? `«${what}» sigue pendiente`
      : `«${what}» no se reabrió`,
    {
      description: errorText(error) || recovery(error).title,
      action:
        kind === 'conflict' || kind === 'permission'
          ? undefined
          : { label: 'Reintentar', onClick: retry },
    },
  )
}
/**
 * The worker's own pendientes on Contactos (the record and «Mis pendientes»):
 * «Hecho» and «Reabrir» move the row on the tap, the write queues behind the
 * others with the version the write before it left, one quiet `settle()` read
 * follows a run of taps, and a refusal puts the row back and hands the reason
 * to `refused(task, error, retry)` (a toast once the page has left). A list
 * read paints through `painted(list, from)` with the `readFrom()` it started
 * at; `open(rows)` and `done(rows)` are what the screen shows.
 */
export function useFollowupTaps({
  key,
  settle = null,
  refused = null,
  settleMs = FOLLOWUP_SETTLE_MS,
}) {
  const writes = useTapWrites({ settle, settleMs })
  const { id } = useRequestIds(key)
  // name → the task as the tap left it, until both lists read it back
  const moved = reactive(new Map())
  // name → the write generation from which a read carries it
  const settledAt = new Map()
  // the version each write left, for the next write of the same task
  const versions = new Map()
  // a refusal in this run: the task's later writes would meet it again
  const refusedNow = new Set()
  // the generation each list's last server read started at
  const from = reactive({ open: 0, done: 0 })
  // another record, or the page left: a late answer touches nothing on screen
  let epoch = 0
  function reset() {
    epoch++
    writes.reset()
    moved.clear()
    settledAt.clear()
  }
  if (getCurrentInstance()) onBeforeUnmount(reset)

  function send(task, status, said, pinned = null) {
    const name = task.name
    const at = epoch
    moved.set(name, { ...task, status })
    writes.hide(name)
    const toastId = said?.()
    let request = pinned
    const back = () => {
      if (at !== epoch) return
      moved.delete(name)
      writes.show(name)
    }
    return writes.run(async () => {
      try {
        if (refusedNow.has(name)) {
          back()
          if (toastId !== undefined) toast.dismiss(toastId)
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
        if (at === epoch) {
          moved.set(name, row || { ...task, status })
          writes.leaves(name)
          settledAt.set(name, writes.readFrom() + 1)
        }
        return row || null
      } catch (error) {
        back()
        refusedNow.add(name)
        if (toastId !== undefined) toast.dismiss(toastId)
        const sent = request
        const retry = () => {
          refusedNow.delete(name)
          return send(task, status, said, sent)
        }
        if (at === epoch && refused) refused(task, error, retry)
        else toastRefused(task, status, error, retry)
        return null
      } finally {
        if (writes.queued <= 1) refusedNow.clear()
      }
    })
  }

  /** «Hecho»: into «Completados» at once, with «Deshacer». */
  function complete(task) {
    if (task?.status !== 'Open' || moved.get(task.name)?.status === 'Closed')
      return null
    return send(task, 'Closed', () =>
      toast.success('Pendiente hecho', {
        duration: 8000,
        action: {
          label: 'Deshacer',
          onClick: () =>
            reopen({ ...task, ...moved.get(task.name), status: 'Closed' }),
        },
      }),
    )
  }

  /** «Reabrir» a done or cancelled one, or «Deshacer» a «Hecho»: back to the open list. */
  function reopen(task) {
    if (!task || moved.get(task.name)?.status === 'Open') return null
    return send(task, 'Open', () => toast.success('Pendiente reabierto'))
  }

  /** A list read that started at `at` is on screen: what both lists show needs no overlay. */
  function painted(list, at) {
    from[list] = at
    const both = Math.min(from.open, from.done)
    writes.release(both)
    for (const [name, gen] of settledAt)
      if (gen <= both) {
        settledAt.delete(name)
        moved.delete(name)
      }
  }

  const shownFrom = (rows, list, open) =>
    rows.filter(
      (t) =>
        !writes.isHidden(t.name, from[list]) &&
        ((moved.get(t.name)?.status || t.status) === 'Open') === open,
    )
  const movedTo = (open, shown) =>
    [...moved.values()].filter(
      (t) =>
        (t.status === 'Open') === open && !shown.some((s) => s.name === t.name),
    )

  /** The open rows on screen: a read's rows with this run's taps applied, by date. */
  function open(rows = []) {
    const shown = shownFrom(rows, 'open', true)
    return [...movedTo(true, shown), ...shown].sort(byDate)
  }

  /** The done and cancelled rows on screen, the ones done in this run first. */
  function done(rows = []) {
    const shown = shownFrom(rows, 'done', false)
    return [...movedTo(false, shown), ...shown]
  }

  return {
    writes,
    complete,
    reopen,
    open,
    done,
    painted,
    reset,
    readFrom: () => writes.readFrom(),
  }
}
