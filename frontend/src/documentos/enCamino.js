import { reactive } from 'vue'

// A document whose first save is still on its way. The screen that asked
// (Documentos › nuevo, Producto «Ajustar») opens its record at the tap under a
// stand-in name: the record shows what was typed, marked «Guardando…», until
// crm.api.documentos.save answers. Then the saved name takes the stand-in's
// place in the history, and the record the answer carries is painted without
// a read. A refusal goes back to the screen that asked, which takes its form
// back as typed with takeRefusal().
const PREFIX = 'guardando-'
// The record pages that know stand-ins (DocumentoRecord's routes).
const RECORD_PAGES = new Set([
  'Documento',
  'DocumentoTipo',
  'InventarioDocumento',
])
// A save's record waits this long for the page it opens.
const ANSWER_KEPT_MS = 15_000

const onTheWay = reactive(new Map())
const answered = new Map()
const refusals = new Map()

export function isStandIn(name) {
  return String(name || '').startsWith(PREFIX)
}

/** The record a stand-in shows while its save runs, else null. */
export function documentOnTheWay(name) {
  return onTheWay.get(String(name || '')) || null
}

const answerKey = (doctype, name) => `${doctype}\n${name}`

/** The record a save answered with, for the page that opens it next (once), else null. */
export function takeAnswered(doctype, name) {
  const key = answerKey(doctype, name)
  const found = answered.get(key)
  answered.delete(key)
  return found && Date.now() - found.at < ANSWER_KEPT_MS ? found.record : null
}

/** A refused (or unanswered) save the screen `form` gets back as typed. */
export function keepRefusal(form, refusal) {
  refusals.set(form, refusal)
}

/** The refusal kept for `form`, once. */
export function takeRefusal(form) {
  const found = refusals.get(form) || null
  refusals.delete(form)
  return found
}

/** True when `routeFor(stand-in)` is a record page that paints a stand-in (a page another app owns waits for the save instead). */
export function opensOnTheWay(router, routeFor) {
  const to = routeFor(`${PREFIX}x`)
  if (!to) return false
  try {
    return RECORD_PAGES.has(router.resolve(to).name)
  } catch {
    return false
  }
}

/**
 * What a stand-in shows: the kind, the document as typed and its lines, a
 * draft, no actions yet. `title` names it where the profile reads the header's
 * title (a party, else the kind); `events` are Actividad lines the save also
 * writes (an ajuste's Motivo).
 */
export function seedRecord({
  doctype,
  label = '',
  title = '',
  doc = {},
  rows = [],
  submittable = false,
  who = '',
  events = [],
}) {
  return {
    doctype,
    label,
    submittable: !!submittable,
    header: {
      title: title || label,
      docstatus: 0,
      status: 'Draft',
      random_name: true,
      date: seedDate(doc),
    },
    items: { rows: rows.map((row, i) => ({ name: `seed-${i}`, ...row })) },
    taxes: [],
    totals: {},
    fields: [],
    // Shown, never pressed, while the save runs; the answer brings the real ones.
    actions: {
      edit: { allowed: true },
      ...(submittable && { submit: { allowed: true } }),
    },
    workflow: false,
    connections: [],
    activity: {
      events: [
        ...events,
        {
          kind: 'create',
          at: new Date().toISOString(),
          who,
          pending: 'Guardando…',
        },
      ],
      assigned: [],
      attachments: [],
      tags: [],
      shared: [],
      can: {},
    },
    doc: { ...doc, doctype, docstatus: 0 },
  }
}

/** Today on this device (YYYY-MM-DD): the date ERPNext gives a new stock or accounting document. */
export function seedToday() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10)
}

// ERPNext dates a new stock or accounting document today unless its date is set by hand.
function seedDate(doc) {
  if (doc.posting_date && !Number(doc.set_posting_time)) return seedToday()
  return doc.posting_date || doc.transaction_date || ''
}

function standIn() {
  const id =
    globalThis.crypto?.randomUUID?.().slice(0, 8) ||
    Math.random().toString(36).slice(2, 10)
  return `${PREFIX}${id}`
}

/**
 * Opens the record at the tap while `save()` makes it (`save` resolves with
 * crm.api.documentos.save's answer). `seed` is what the record shows
 * meanwhile; `routeFor(name, saved)` is its route; `push` keeps the asking
 * page in the history (else it is replaced). `refused(error, stayed)`
 * runs when the save fails; `stayed` says the worker still looks at the
 * stand-in, so the caller may take them back. Resolves with the answer, or
 * null after a refusal.
 */
export function openDocumentOnTheWay(
  router,
  { seed, routeFor, save, refused, push = false },
) {
  const key = standIn()
  onTheWay.set(key, { ...seed, name: key })
  const here = () => router.currentRoute.value.params?.name === key
  const done = () => onTheWay.delete(key)
  const arrived = router[push ? 'push' : 'replace'](routeFor(key)).catch(
    () => {},
  )
  return Promise.resolve()
    .then(save)
    .then(
      async (saved) => {
        await arrived
        if (saved?.registro)
          answered.set(answerKey(saved.doctype, saved.name), {
            record: saved.registro,
            at: Date.now(),
          })
        if (here())
          await router.replace(routeFor(saved.name, saved)).catch(() => {})
        done()
        return saved
      },
      async (error) => {
        await arrived
        const stayed = here()
        try {
          await refused?.(error, stayed)
        } finally {
          done()
        }
        return null
      },
    )
}
