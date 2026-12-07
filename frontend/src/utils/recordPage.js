// One read per record page (crm.api.record_page). Deal 360 and the contact record
// ask every read their parts make in one round trip when the tap starts, instead
// of one wave per lazy part (Deal 360 fired 21 calls in four waves, the contact 11
// in six). A part takes its own read's answer from the page once (`pageRead`); a
// read the page refused, failed or did not carry, or a later refresh, asks the
// part's own endpoint as before. Each answer is the endpoint the part calls, run
// by the server as the same user, so nothing reads wider than before.
//
// `recordLoaders` is the per-route entry for a record loader registry: the route
// name and its params start the page read before the page's chunk has loaded.
import { call } from 'frappe-ui'

// The Deal fields Deal 360's header and Resumen read (kept equal to
// crm/api/record_page.py: crm/tests/test_record_page.py checks it).
export const DEAL_HEADER_FIELDS = [
  'deal_name',
  'status',
  'lead',
  'mobile_no',
  'first_name',
  'lead_name',
  'deal_owner',
  'pipeline',
]
export const DEAL_OVERVIEW_FIELDS = [
  'deal_name',
  'status',
  'deal_owner',
  'currency',
  'expected_deal_value',
  'expected_closure_date',
  'next_activity_task',
  'next_activity_title',
  'next_activity_at',
  'next_activity_type',
]
export const LEAD_HEADER_FIELDS = [
  'lead_score',
  'score_grade',
  'lead_name',
  'mobile_no',
]

// A page answer serves the parts that mount right after the tap, not a later
// refresh: past this age a part asks its own endpoint.
export const PAGE_FRESH_MS = 15000

const CONTACT_RECORD_READS = new Set([
  'doco.contactos.api.get_record',
  'doco.contactos.api.bootstrap',
  'doco_marketing.api.contact360.get_contact360_sections',
  'doco.contactos.api.list_followups',
  'doco.pendientes.api.on_record',
  'doco.docoutils.assistant.memorias_api.listar',
])
const CONTACT_REST_READS = {
  has: (method) => !CONTACT_RECORD_READS.has(method),
}

const DEAL_READS = new Set([
  'frappe.client.get_value',
  'frappe.client.get_list',
  'crm.pipeline.api.get_pipelines',
  'crm.pipeline.api.get_deal_amounts',
  'doco_marketing.api.sales_docs.get_deal_sales_summary',
  'doco_marketing.api.cadence.enrollment_status',
  'doco_marketing.api.inbox.get_contact_card',
  'doco_marketing.api.auto_reply.pending_for_ref',
  'crm.api.conversation_threads.list_for_reference',
  'doco.pendientes.api.on_record',
  'doco.proyectos.api.de_registro',
])

let groups = [] // [{ record, at, methods, reads: Promise<Map>, state: Promise<string> }]
let now = () => Date.now()

/** Same value, same text: object keys sorted, so `{a, b}` and `{b, a}` match. */
export function stableText(value) {
  if (Array.isArray(value)) return `[${value.map(stableText).join(',')}]`
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableText(value[k])}`)
      .join(',')}}`
  return JSON.stringify(value ?? null)
}

const readKey = (method, args) => `${method} ${stableText(args || {})}`

function live() {
  groups = groups.filter((g) => now() - g.at < PAGE_FRESH_MS)
  return groups
}

function startGroup(record, method, params, methods) {
  let answer
  try {
    answer = Promise.resolve(call(method, params))
  } catch (error) {
    answer = Promise.reject(error)
  }
  const reads = answer.then(
    (page) =>
      new Map(
        (page?.reads || []).map((entry) => [
          readKey(entry.method, entry.args),
          entry,
        ]),
      ),
    () => new Map(),
  )
  const state = answer.then(
    (page) => page?.state || 'error',
    () => 'error',
  )
  live().push({ record, at: now(), methods, reads, state })
  return answer
}

// A page read nothing has taken from yet: a press's read the page joins. Once
// a part took its answer, a new visit (back, then the same row) asks afresh.
const running = (record) => live().filter((g) => g.record === record && !g.used)

/** Start (or join) Deal 360's page read for `name`. Resolves to the page, or null. */
export function loadDealPage(name) {
  name = String(name || '')
  if (!name) return Promise.resolve(null)
  const record = `CRM Deal:${name}`
  if (running(record).length) return running(record)[0].state.then(() => null)
  return startGroup(
    record,
    'crm.api.record_page.deal',
    { name },
    DEAL_READS,
  ).catch(() => null)
}

/**
 * Start (or join) the contact record's page read: the record's group and the rest
 * (files, overview, Actividad, mail) as two reads at once, so the record paints
 * without waiting for the slower half.
 */
export function loadContactPage({ source, name } = {}) {
  source = String(source || 'contact')
  name = String(name || '')
  if (!name) return Promise.resolve(null)
  const record = `contact:${source}:${name}`
  if (running(record).length) return Promise.resolve(null)
  const head = startGroup(
    record,
    'crm.api.record_page.contact',
    { source, name, parts: 'record' },
    CONTACT_RECORD_READS,
  )
  const rest = startGroup(
    record,
    'crm.api.record_page.contact',
    { source, name, parts: 'rest' },
    CONTACT_REST_READS,
  )
  return Promise.all([head, rest]).catch(() => null)
}

/**
 * A fresh page read's answer to `method(args)`, once: `{ data }`, or null when no
 * page read carries that read or it was refused or failed (then ask the endpoint).
 */
export async function pageRead(method, args) {
  const key = readKey(method, args)
  // Newest first: a revisit's read wins over what an earlier visit left.
  for (const group of [...live()].reverse()) {
    if (!group.methods.has(method)) continue
    let reads
    try {
      reads = await group.reads
    } catch {
      continue
    }
    const entry = reads.get(key)
    if (!entry) continue
    reads.delete(key) // once: a later read of it is a refresh
    group.used = true
    return entry.ok ? { data: entry.data } : null
  }
  return null
}

/** Deal 360's verdict from its page read: ok | missing | denied, or null (check yourself). */
export async function dealPageState(name) {
  const group = live()
    .filter((g) => g.record === `CRM Deal:${name}`)
    .at(-1)
  if (!group) return null
  const state = await group.state
  return ['ok', 'missing', 'denied'].includes(state) ? state : null
}

/** Per-route record loaders: the route's name → (params) => the page read. */
export const recordLoaders = {
  'Deal 360': (params) => loadDealPage(params?.dealId),
  Contacto: (params) => loadContactPage(params),
}

/** Tests: forget every page and set the clock. */
export function resetRecordPages(clock) {
  groups = []
  now = clock || (() => Date.now())
}
