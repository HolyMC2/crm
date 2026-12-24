// Hoy (/crm/hoy): the shell's landing page. One batched read (crm.api.hoy.page);
// every action runs through the owning module's own endpoint. Pure helpers are
// exported for unit tests; the page owns presentation.
import { call } from 'frappe-ui'
import { formatMoney } from '@/utils/display'
import { can, moduleEnabled } from '@/vendor/muelle-shell/contracts'
import { contactScope, contactStorage } from '@/utils/contactos'
import { postKeepalive } from '@/utils/postKeepalive'
import { sourceSlugs } from '@/utils/shellRoutes'
import { takeHoy } from '@/utils/hoyPrefetch'
import { hojaOf } from '@/components/primeros/primerosPasos'
import { tenantCurrency, tenantLocale } from '@/utils/tenantFormat'
import { createPliegue } from '@/utils/pliegue'

// English source strings; the es-MX catalog (crm/locale/es.po) translates them.
const t = (text, replace) =>
  globalThis.window?.__
    ? globalThis.window.__(text, replace)
    : replace
      ? text.replace(/{(\d+)}/g, (match, index) => replace[index] ?? match)
      : text

export const HOY_HOME = '/crm/hoy'
const DAY = /^\d{4}-\d{2}-\d{2}$/
// Calendars Hoy shows; the Agenda keeps its own default when only events apply.
const AGENDA_DEFAULT = 'Event'
// Appointments and events that no longer need anyone today.
const AGENDA_GONE = ['Cancelled', 'No Show']
export const ACCESOS_LIMIT = 6
// Native records whose changes reload Hoy (rooms are only joined where readable).
export const LIVE_DOCTYPES = Object.freeze([
  'ToDo',
  'CRM Task',
  'Event',
  'Patient Appointment',
  'POS Opening Shift',
  'Repair Order',
  // «Del turno anterior»: a handover given on another device shows at once.
  'CRM Shift Note',
])
// Of those, the records whose change does not drop the server's copy of Hoy
// (crm.api.hoy.invalidate_on_doc_event): a change to one reads Hoy fresh. Any
// other change, and every resync, may take that copy.
export const FRESH_READ_DOCTYPES = Object.freeze([
  'Patient Appointment',
  'POS Opening Shift',
  'Repair Order',
])

// The tickets behind «Ventas de hoy» and «Credit sales»: a change re-reads Hoy
// for whoever sees those cards (pages/Hoy.vue, at most once per RESYNC_FRESH_MS).
export const SALES_DOCTYPES = Object.freeze(['Sales Invoice', 'POS Invoice'])

/** The page's one read: the prefetch started with the boot, else a fresh call. */
export function loadHoy({ fresh = false } = {}) {
  if (!fresh) {
    const prefetched = takeHoy()
    if (prefetched) return prefetched
    return call('crm.api.hoy.page')
  }
  return call('crm.api.hoy.page', { fresh: 1 })
}

/** Today's sales cards alone, so Hoy paints them without waiting for the rest of the day. */
export function loadHoySales() {
  return call('crm.api.hoy.sales_today')
}

/** «Continuar» alone ({continuar}): its sources take longer than the rest of the day, so it is read beside it. `started`: the read <head> began on a first load (null when it failed). */
export function loadHoyContinuar({ fresh = false, started = null } = {}) {
  const read = () =>
    fresh
      ? call('crm.api.hoy.continuar', { fresh: 1 })
      : call('crm.api.hoy.continuar')
  return started ? started.then((answer) => answer || read()) : read()
}

/** One «Continuar» source alone, read after its own action: {provider, source}, the source null when it has nothing for this person now. A server older than that read answers the whole section fresh ({continuar}). */
export function loadHoySource(key) {
  return call('crm.api.hoy.continuar', { provider: key, fresh: 1 })
}

/** The source `key` in an answer of loadHoySource: the source, null when it has none, undefined when the answer does not say. */
export function sourceOf(answer, key) {
  if (answer && 'source' in answer) return answer.source || null
  const sources = answer?.continuar?.sources
  if (!Array.isArray(sources)) return undefined
  return sources.find((source) => source.key === key) || null
}

/** «Avisos que piden acción» alone ({avisos}): an avisos change re-reads this section, not the whole day. */
export function loadHoyAvisos() {
  return call('crm.api.hoy.avisos_section')
}

// The two sheets of Accesos open filled: Hoy reads what they show once the day
// is on screen, and an open sheet shares a read still on its way.
// «Entregar turno» lists work that moves with the worker's own taps: an open
// sheet reads again behind a copy older than this.
export const HANDOVER_FRESH_MS = 30 * 1000
// Hoy reads it at idle only when its copy is older than this: most visits to
// Hoy never hand over, and an open sheet reads behind it anyway.
export const HANDOVER_IDLE_MS = 10 * 60 * 1000
let summaryRead = null
let handoverRead = null
let handoverKept = null

/** «Resumen de ayer» (crm.morning): one read at a time; `keep(answer)` saves it as the device's copy. */
export function loadHoySummary(keep = () => {}) {
  summaryRead ||= call('crm.api.morning.summary')
    .then((answer) => {
      keep(answer)
      return answer
    })
    .finally(() => (summaryRead = null))
  return summaryRead
}

/** «Entregar turno» (crm.handover.prepare) for this scope: one read at a time, kept for the sheet's next open. */
export function loadHoyHandover(scope) {
  handoverRead ||= call('crm.api.handover.prepare')
    .then((answer) => {
      handoverKept = { scope, answer, at: Date.now() }
      return answer
    })
    .finally(() => (handoverRead = null))
  return handoverRead
}

/** The handover sheet's last answer for this scope ({ answer, at }), or null. */
export function keptHandover(scope) {
  return handoverKept?.scope === scope ? handoverKept : null
}

// A resync this soon after a read started finds nothing that read did not.
// The socket's first connect lands several seconds after the page read on a
// slow phone; a change inside that window reaches the page with its next live
// event, a full re-read for it is not worth the page's cost.
export const RESYNC_FRESH_MS = 20_000

/** One read per render. The live hub resyncs every view when the socket first connects, which lands while the page's first read is still in flight: that read already answers it. */
export function createReadGate({ now = () => Date.now() } = {}) {
  let inFlight = 0
  let startedAt = -Infinity
  let pending = false
  return {
    start() {
      inFlight += 1
      startedAt = now()
    },
    /** True when a reload is owed for a change that arrived mid-read. */
    end() {
      inFlight = Math.max(0, inFlight - 1)
      const owed = pending && !inFlight
      if (owed) pending = false
      return owed
    },
    /** Whether a live batch should read now. */
    admit(batch) {
      const change = !batch || batch.reason === 'change'
      if (inFlight) {
        if (change) pending = true
        return false
      }
      return change || now() - startedAt >= RESYNC_FRESH_MS
    },
  }
}

/** «Sin seguimiento» rows: each opens its deal and comes back to Hoy. */
export function followUpRows(section) {
  if (!section?.available) return []
  return (section.rows || []).map((row) => ({
    ...row,
    to: withReturn(`/deals/${encodeURIComponent(row.name)}`),
  }))
}

/** Managers: each owner's overdue next steps open the list on «Vencidos» for them. */
export function teamOverdueRows(section) {
  if (!section?.available) return []
  return (section.rows || []).map((row) => {
    const query = new URLSearchParams({ follow_up: 'overdue' })
    if (row.owner) query.set('owner', row.owner)
    return { ...row, to: withReturn(`/deals?${query}`) }
  })
}

/** The deals list on «Sin seguimiento», narrowed to my deals, with the return to Hoy. */
export function followUpQueueLink(section) {
  if (!section?.available) return null
  const query = new URLSearchParams({ follow_up: 'missing' })
  if (section.owner) query.set('owner', section.owner)
  return withReturn(`/deals?${query}`)
}

// «$1,350.00», as the rest of the shell writes money, whatever the phone's locale.
const money = (value, currency) =>
  formatMoney(value, currency || tenantCurrency())

function factText(fact, currency) {
  if (fact?.value === null || fact?.value === undefined) return ''
  const value =
    fact.format === 'money'
      ? money(fact.value, currency)
      : Number(fact.value).toLocaleString(tenantLocale(), {
          maximumFractionDigits: 0,
        })
  return `${fact.label} ${value}`
}

/** A Resultados drill (`/crm/…` path and query) as a router location back to Hoy. */
function drillLink(drill) {
  const path = String(drill?.path || '')
  if (!path.startsWith('/crm/')) return null
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(drill.query || {}))
    if (value !== null && value !== undefined && value !== '')
      query.set(key, String(value))
  const search = query.toString()
  return withReturn(`${path.slice(4)}${search ? `?${search}` : ''}`)
}

/** «Ventas de hoy» (managers): Resultados' own Ventas card for today. */
export function salesToday(section) {
  // `held`: painted from an older copy, the figures wait for the read.
  if (!section?.available || section.held) return null
  const currency = section.currency
  const value = Number(section.value) || 0
  const tickets = (section.facts || []).find((fact) => fact.format === 'count')
  const empty = !value && !Number(tickets?.value)
  const prev = Number(section.prev) || 0
  return {
    empty,
    total: money(value, currency),
    facts: empty
      ? []
      : (section.facts || [])
          .map((fact) => factText(fact, currency))
          .filter(Boolean),
    yesterday: prev ? t('Yesterday {0}', [money(prev, currency)]) : '',
    attention: section.attention?.label
      ? {
          label: section.attention.label,
          to: drillLink(section.attention.drill),
        }
      : null,
    to: drillLink(section.drill),
  }
}

/** A shell path (`/crm/…`) as a router location back to Hoy; anything else is dropped. */
function shellHref(href) {
  const path = String(href || '')
  return path.startsWith('/crm/') ? withReturn(path.slice(4)) : null
}

/** «Credit sales» (managers): Resultados' Credito card for today. */
export function creditToday(section) {
  if (!section?.available || section.held) return null
  const currency = section.currency
  const rows = (section.items || []).map((item) => ({
    name: item.name,
    title: item.customer || item.label || item.name,
    detail: [
      item.provider,
      item.price ? t('Price {0}', [money(item.price, currency)]) : '',
      t('Down payment {0}', [money(item.charged, currency)]),
    ]
      .filter(Boolean)
      .join(' · '),
    pays:
      item.pays === null || item.pays === undefined
        ? ''
        : money(item.pays, currency),
    missing: Boolean(item.missing_price),
    to: shellHref(item.href),
  }))
  return {
    empty: !rows.length,
    label: section.label || t('Credit sales'),
    total: section.format === 'money' ? money(section.value, currency) : '',
    totalLabel: section.value_label || '',
    // The header already counts the sales; the facts say the money.
    facts: (section.facts || [])
      .filter((fact) => fact.format !== 'count')
      .map((fact) => factText(fact, currency))
      .filter(Boolean),
    rows,
    attention: section.attention?.label
      ? {
          label: section.attention.label,
          to: drillLink(section.attention.drill),
        }
      : null,
    to: drillLink(section.drill),
  }
}

/** «7–13 dic», «30 nov»: a period's days in the person's language; '' when either date is missing. */
export function periodLabel(from, to, locale) {
  if (!DAY.test(from || '') || !DAY.test(to || '')) return ''
  const days = new Intl.DateTimeFormat(locale || undefined, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
  const start = new Date(`${from}T12:00:00Z`)
  const end = new Date(`${to}T12:00:00Z`)
  return from === to ? days.format(end) : days.formatRange(start, end)
}

/** A link to another app of this site (`/contador/…`); anything that leaves the site is dropped. */
function siteHref(href) {
  const path = String(href || '')
  return /^\/(?!\/)/.test(path) ? path : null
}

/** «Factura global» (who sees the tax invoices): the public sales of the shop's period that still have none, and the global invoices that wait for a person. The period that is over comes first; without one, the period in progress. */
export function globalInvoiceToday(section, locale) {
  if (!section?.available || section.held) return null
  const due = section.due?.count ? section.due : null
  const waiting = due || (section.current?.count ? section.current : null)
  const review = Number(section.review?.count) || 0
  if (!waiting && !review) return null
  const attention = review
    ? {
        label:
          review === 1
            ? t('1 global invoice needs your review')
            : t('{0} global invoices need your review', [review]),
        href: siteHref(section.review.href),
      }
    : null
  if (!waiting)
    return {
      due: false,
      total: '',
      detail: '',
      note: '',
      href: null,
      action: '',
      attention,
    }
  const period = waiting
  const sales =
    period.count === 1
      ? t('1 public sale without an invoice')
      : t('{0} public sales without an invoice', [period.count])
  const earlier = due ? Math.max(0, (Number(section.due_periods) || 0) - 1) : 0
  const notes = []
  if (due?.closed) notes.push(t('Its month is already closed.'))
  if (earlier === 1) notes.push(t('1 earlier period is also waiting.'))
  if (earlier > 1)
    notes.push(t('{0} earlier periods are also waiting.', [earlier]))
  if (!due && section.automatic)
    notes.push(t('It is issued by itself when the period ends.'))
  return {
    due: Boolean(due),
    total: money(period.total, section.currency),
    detail: [sales, periodLabel(period.from, period.to, locale)]
      .filter(Boolean)
      .join(' · '),
    note: notes.join(' '),
    href: siteHref(section.href),
    action: due ? t('Issue the global invoice') : t('See the global invoice'),
    attention,
  }
}

export function saveLanding(key) {
  return call('crm.api.hoy.save_landing', { key })
}

/** The return protocol back to Hoy (shell spec §8.3), on any local URL. */
export function withReturn(href) {
  const url = new URL(href, 'https://muelle.invalid')
  url.searchParams.set('return_to', HOY_HOME)
  url.searchParams.set('return_label', 'Hoy')
  return url.pathname + url.search + url.hash
}

/** A router location inside /crm with the return to Hoy. */
export function shellLink(path) {
  return withReturn(path)
}

const SHELL_BASE = '/crm'

/** One of Hoy's own sheets a source links to (`/crm/hoy?paso=negocio`), or ''. */
export function hojaLink(url) {
  if (typeof url !== 'string' || !url.startsWith(`${HOY_HOME}?`)) return ''
  return hojaOf(new URLSearchParams(url.slice(HOY_HOME.length + 1)).get('paso'))
}

/** A source's link with the return to Hoy: one of Hoy's own sheets (`hoja`, opened in place), a router location when it is a page of this app (`/crm/…`, no reload), else a page URL in its own app. */
export function sourceLink(url) {
  if (!url) return { href: '' }
  const hoja = hojaLink(url)
  if (hoja) return { hoja }
  if (url === SHELL_BASE || url.startsWith(`${SHELL_BASE}/`))
    return { to: withReturn(url.slice(SHELL_BASE.length) || '/') }
  return { href: withReturn(url) }
}

// The owning app's icon for its Hoy source; any other source shows the inbox.
const SOURCE_ICONS = {
  'doco.compras': 'lucide-shopping-cart',
  'doco.gastos': 'lucide-receipt',
  'doco.presupuesto': 'lucide-wallet',
  'abordo.primeros_pasos': 'lucide-circle',
  'doco.archivos': 'lucide-folder',
  'taller.unassigned_repairs': 'lucide-wrench',
  // «Mis metas» (doco.metas.hoy): the person's own goals and score.
  'doco.metas': 'lucide-target',
  // The entrada or salida due now (doco.docoutils.hr.asistencia_navigation).
  'doco.asistencia': 'lucide-clock',
  // A safe's bank trip is due (posawesome cash_custody.bank_trip_api).
  'posawesome.bank_trip': 'lucide-landmark',
  // What the assistant's round noticed for this person (doco assistant/ronda).
  'asistente.ronda': 'lucide-sparkles',
}

// «Primeros pasos» reads as the checklist it is, as in its whole list: an open
// step is an empty circle (a tick would say it is done) and a step that waits
// on another, which has no link, is a lock.
const CHECKLIST_SOURCE = 'abordo.primeros_pasos'
function rowIcon(source, row) {
  if (source.key !== CHECKLIST_SOURCE) return ''
  return row.url ? 'lucide-circle' : 'lucide-lock'
}

/** Day-0 onboarding hero summary from `abordo.primeros_pasos`; null once hidden or done. */
export function onboardingHero(continuar) {
  if (!continuar?.available) return null
  const source = (continuar.sources || []).find(
    (s) => s.key === CHECKLIST_SOURCE && Number(s.count) > 0,
  )
  if (!source) return null
  const openCount = Number(source.count) || 0
  const rows = source.rows || []
  const match = String(source.detail || '').match(/(\d+)\s+(?:de|of)\s+(\d+)/i)
  const done = Number.isFinite(source.done)
    ? Number(source.done)
    : match
      ? Number(match[1])
      : 0
  const rawTotal = Number.isFinite(source.total)
    ? Number(source.total)
    : match
      ? Number(match[2])
      : Math.max(openCount, rows.length)
  const total = Math.max(rawTotal, done)
  const nextRow = rows.find((row) => row.url) || rows[0] || null
  const nextStep = nextRow
    ? {
        key: nextRow.name || '',
        title: nextRow.title || nextRow.name || '',
        detail: nextRow.detail || '',
        blocked: !nextRow.url,
        ...sourceLink(nextRow.url),
      }
    : null
  return {
    openCount,
    done,
    total,
    percent:
      total > 0
        ? Math.min(100, Math.max(0, Math.round((done / total) * 100)))
        : 0,
    nextStep,
    allHoja: hojaLink(source.url) || 'todos',
  }
}

/**
 * The steps Hoy already shows, as «Primeros pasos» reads its whole list, for the
 * sheet to open with; `partial`: the done and the hidden ones are still to come.
 */
export function onboardingSteps(continuar) {
  const hero = onboardingHero(continuar)
  if (!hero) return null
  const { rows = [] } = continuar.sources.find(
    (s) => s.key === CHECKLIST_SOURCE && Number(s.count) > 0,
  )
  return {
    partial: true,
    hechos: hero.done,
    total: hero.total,
    siguiente: rows[0]?.name || '',
    pasos: rows.map((row) => ({
      key: row.name,
      titulo: row.title || row.name,
      detalle: row.detail || '',
      hecho: false,
      oculto: false,
      bloqueado: !row.url,
      accion: row.url ? { url: row.url } : null,
      otras: [],
    })),
  }
}

// Mi cuenta's trial card (doco plan_state.hoy_source), for whoever may activate.
export const TRIAL_SOURCE = 'doco.cuenta'
/** The trial's days and its «Activar», above the day; null outside a trial. */
export function trialCard(continuar) {
  const source = (continuar?.sources || []).find(
    (s) => s.key === TRIAL_SOURCE && s.count > 0,
  )
  if (!source) return null
  return {
    title: source.label,
    detail: source.detail || '',
    ...sourceLink(source.url || '/crm/cuenta?activar=1'),
  }
}

export function greeting(now = new Date(), timeZone) {
  let hour = now.getHours()
  try {
    hour = Number(
      new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        hourCycle: 'h23',
        timeZone,
      }).format(now),
    )
  } catch {
    /* unknown zone: the device clock */
  }
  if (hour < 12) return t('Good morning')
  if (hour < 19) return t('Good afternoon')
  return t('Good evening')
}

export function dayTitle(today, locale) {
  if (!DAY.test(today || '')) return ''
  const [year, month, day] = today.split('-').map(Number)
  return new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)))
}

export function timeText(instant, timeZone, locale) {
  if (!instant) return ''
  try {
    return new Intl.DateTimeFormat(locale, {
      hour: 'numeric',
      minute: '2-digit',
      timeZone,
    }).format(new Date(instant))
  } catch {
    return ''
  }
}

/** Today's agenda for Hoy: all-day items, what is on now («Ahora»), the next one («Siguiente») and the rest of the day; finished items only count. */
export function agendaPlan(events = [], now = Date.now()) {
  const live = events.filter((event) => !AGENDA_GONE.includes(event.status))
  const allDay = [],
    current = [],
    later = []
  let earlier = 0
  for (const event of live) {
    if (event.allDay) {
      allDay.push({ ...event, state: 'allday' })
      continue
    }
    const start = Date.parse(event.start)
    const end = Date.parse(event.end)
    if (end <= now) earlier += 1
    else if (start <= now) current.push({ ...event, state: 'now' })
    else later.push({ ...event, state: 'later' })
  }
  later.sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
  if (later.length) later[0] = { ...later[0], state: 'next' }
  return {
    rows: [...current, ...later, ...allDay],
    earlier,
    total: live.length,
  }
}

/** Opens the event in Agenda's day view, with the calendars Hoy read. */
// A calendar whose events are another module's records opens that record instead of
// the Agenda: a post goes to Redes (its composer, with the way back to Hoy).
const EVENT_RECORDS = Object.freeze({
  Redes: (event) => `/social?post=${encodeURIComponent(String(event.id))}`,
})

export function eventLink(event, today, sources = []) {
  if (event && EVENT_RECORDS[event.source])
    return withReturn(EVENT_RECORDS[event.source](event))
  const query = new URLSearchParams({ view: 'day' })
  if (DAY.test(today || '')) query.set('date', today)
  if (event) query.set('event', `${event.source}:${event.id}`)
  const cal = sources.length ? sources.join(',') : AGENDA_DEFAULT
  if (cal !== AGENDA_DEFAULT) query.set('cal', cal)
  return withReturn(`/agenda?${query}`)
}

export function countLabel(count) {
  if (!count) return ''
  return count.capped ? `${count.value}+` : String(count.value)
}

/** Pendientes rows for «Para ahora»: overdue first, then due today. */
export function dueRows(section) {
  if (!section?.available) return []
  return [...(section.overdue?.rows || []), ...(section.today?.rows || [])]
}

export function dueMore(section) {
  return Boolean(section?.overdue?.has_more || section?.today?.has_more)
}

/** Unsaved editor input this tab keeps (Contactos, Compras), newest first. */
export function scanDrafts(
  storage = contactStorage(),
  { scope = contactScope(), user = '' } = {},
) {
  const rows = []
  let keys
  try {
    keys = Object.keys(storage || {})
  } catch {
    return rows
  }
  const slugs = new Set(Object.values(sourceSlugs))
  const contactPrefix = `contactos:${scope}:draft:`
  const comprasPrefix = `muelle:compras:draft:${user}:`
  for (const key of keys) {
    let value
    try {
      value = JSON.parse(storage.getItem(key) || 'null')
    } catch {
      continue
    }
    if (!value) continue
    if (key.startsWith(contactPrefix) && value.dirty) {
      const [kind, source, ...rest] = key.slice(contactPrefix.length).split(':')
      const slug = slugs.has(source) ? source : sourceSlugs[source]
      const name = rest[0]
      if (kind === 'identity' && name === 'new')
        rows.push({
          key,
          title: t('New contact'),
          to: '/contactos?create=1',
          at: value.savedAt,
        })
      else if (slug && name && name !== 'new')
        rows.push({
          key,
          title:
            kind === 'note' ? t('Note on a contact') : t('Contact changes'),
          to: `/contactos/${slug}/${encodeURIComponent(name)}`,
          at: value.savedAt,
        })
    } else if (user && key.startsWith(comprasPrefix) && value.form) {
      const name = key.slice(comprasPrefix.length)
      rows.push({
        key,
        title:
          name === 'new'
            ? t('New purchase order')
            : t('Purchase order {0}', [name]),
        to:
          name === 'new'
            ? '/compras/nueva'
            : `/compras/orden/${encodeURIComponent(name)}`,
        at: value.at,
      })
    }
  }
  return rows.sort((a, b) => (b.at || 0) - (a.at || 0))
}

/** A source's own line under its folded header, only when it says more than its figure: «4 con respuesta sugerida», never a bare «29» or «29 por atender». */
export function saysMore(detail, count) {
  const text = typeof detail === 'string' ? detail.trim() : ''
  if (!text || text === String(count)) return ''
  return text === t('{0} to handle', [count]) ? '' : text
}

/** Which «Continuar» groups show their rows: with two or more groups each starts folded to its header, a group alone opens, and what the person chose on this device wins. */
export function continuarOpen(cards = [], remembered = {}) {
  const groups = cards.filter((card) => card.rows?.length)
  const alone = groups.length < 2
  const open = new Set()
  for (const card of groups) {
    const chosen = remembered[card.key]
    if (typeof chosen === 'boolean' ? chosen : alone) open.add(card.key)
  }
  return open
}

/** «Continuar» on this device: the groups each person opened, per company. */
export const HOY_PLIEGUE_STORAGE = 'muelle.hoy.continuar.v1'
export const hoyPliegue = createPliegue({ key: HOY_PLIEGUE_STORAGE, max: 100 })

/** Cards for «Continuar»: work in progress that other apps own, each opening there with the return to Hoy. */
export function continuarCards(
  continuar,
  { drafts = [], timeZone, locale } = {},
) {
  const cards = []
  for (const item of continuar?.items || []) {
    if (item.key === 'pos')
      cards.push({
        key: 'pos',
        icon: 'lucide-receipt',
        title: t('Register open'),
        detail: [
          item.opened_at
            ? t('Open since {0}', [timeText(item.opened_at, timeZone, locale)])
            : '',
          item.pos_profile,
        ]
          .filter(Boolean)
          .join(' · '),
        href: withReturn(item.url),
        action: t('Go to the register'),
        rows: [],
      })
    else if (item.key === 'taller')
      cards.push({
        key: 'taller',
        icon: 'lucide-wrench',
        title: t('My repair orders'),
        detail: t('{0} in progress', [
          item.capped ? `${item.count}+` : item.count,
        ]),
        count: item.capped ? `${item.count}+` : String(item.count ?? ''),
        note: '',
        href: withReturn(item.url),
        action: t('Open Taller'),
        rows: (item.rows || []).map((row) => ({
          key: row.name,
          title: row.title,
          detail: [
            row.name,
            row.status,
            row.promised_at
              ? t('Promised {0}', [timeText(row.promised_at, timeZone, locale)])
              : '',
          ]
            .filter(Boolean)
            .join(' · '),
          href: withReturn(row.url),
        })),
      })
    else if (item.key === 'clinica')
      cards.push({
        key: 'clinica',
        icon: 'lucide-stethoscope',
        title: t('Clinic reception'),
        detail: t('{0} waiting · {1} appointments still today', [
          item.waiting,
          item.active,
        ]),
        href: withReturn(item.url),
        action: t('Open reception'),
        rows: [],
      })
  }
  // A source with nothing to do draws nothing (as on Desk Hoy); the trial
  // card has its own place above the day (trialCard).
  for (const source of (continuar?.sources || []).filter(
    (s) => s.count > 0 && s.key !== TRIAL_SOURCE,
  ))
    cards.push({
      key: source.key,
      icon: SOURCE_ICONS[source.key] || 'lucide-inbox',
      title: source.label,
      detail: source.detail || t('{0} to handle', [source.count]),
      count: source.capped ? `${source.count}+` : String(source.count),
      note: saysMore(source.detail, source.count),
      ...sourceLink(source.url),
      action: source.url ? t('See all') : '',
      rows: (source.rows || []).map((row) => ({
        key: row.name,
        name: row.name,
        title: row.title || row.name,
        detail: row.detail,
        icon: rowIcon(source, row),
        ...sourceLink(row.url),
        modified: row.modified,
        group: row.group,
        // a row may name its own action («Pedir lo que falta», «Ya lo vi»)
        actionLabel: row.action_label || '',
      })),
      source,
    })
  if (drafts.length)
    cards.push({
      key: 'drafts',
      icon: 'lucide-file-pen-line',
      title: t('Unsaved drafts'),
      detail: t('{0} kept in this tab', [drafts.length]),
      count: String(drafts.length),
      note: t('{0} kept in this tab', [drafts.length]),
      href: '',
      action: '',
      rows: drafts.map((draft) => ({
        key: draft.key,
        title: draft.title,
        detail: t('Pick up where you left off'),
        to: draft.to,
      })),
    })
  return cards
}

/** The provider's own action on one row (e.g. Taller's «Asignar»), same method as Desk Hoy. `keepalive`: sent as the page goes away, so the write outlives it. */
export function runSourceAction(source, row, value = '', { keepalive } = {}) {
  const args = { name: row.name, value, modified: row.modified }
  const method = source.action.method
  return keepalive ? postKeepalive(method, args) : call(method, args)
}

/** The provider's second action beside it (the round's «Mañana»), when it has one. */
export function runSourceLater(source, row) {
  return call(source.action.later.method, {
    name: row.name,
    modified: row.modified,
  })
}

/** Up to six quick actions, from the modules this worker can create in. */
export function accesos(boot) {
  const items = []
  const add = (module, capability, label, icon, to) => {
    if (moduleEnabled(boot, module) && can(boot, module, capability))
      items.push({ key: `${module}.${capability}`, label, icon, to })
  }
  add(
    'pendientes',
    'create',
    t('New pendiente'),
    'lucide-square-check-big',
    withReturn('/pendientes?create=1'),
  )
  add(
    'agenda',
    'create',
    t('Schedule an event'),
    'lucide-calendar-plus',
    withReturn('/agenda?view=day&create=1'),
  )
  add(
    'contactos',
    'create',
    t('New contact'),
    'lucide-user-plus',
    '/contactos?create=1',
  )
  add(
    'compras',
    'create',
    t('New purchase'),
    'lucide-shopping-cart',
    withReturn('/compras/nueva'),
  )
  // An employee's own expense: the receipt photo, sent for approval (Gastos «De empleados»).
  add(
    'gastos',
    'claim',
    t('File an expense'),
    'lucide-receipt',
    '/gastos?segment=empleados&chip=mios&nuevo=1',
  )
  add(
    'garantias',
    'create',
    t('New warranty case'),
    'lucide-shield-check',
    '/garantias?create=1',
  )
  // The owner's numbers live in Resultados; Hoy itself shows no money.
  add(
    'resultados',
    'read',
    t('Business results'),
    'lucide-chart-column',
    '/resultados',
  )
  add(
    'cobranza',
    'read',
    t('Collect what is due'),
    'lucide-hand-coins',
    '/cobranza?segment=vencidas',
  )
  add(
    'encuestas',
    'follow_up',
    t('Unhappy customers'),
    'lucide-smile',
    '/encuestas?view=atender',
  )
  add(
    'gastos',
    'read',
    t('Bills to pay'),
    'lucide-receipt',
    '/gastos?segment=por-pagar',
  )
  add('archivos', 'read', t('Sort documents'), 'lucide-folder', '/archivos')
  // Manual de la tienda keeps the last slot: editors always, readers once
  // something is published for them (one permitted count in the provider).
  const manual =
    moduleEnabled(boot, 'manual') &&
    (can(boot, 'manual', 'write') || can(boot, 'manual', 'published'))
  if (!manual) return items.slice(0, ACCESOS_LIMIT)
  return [
    ...items.slice(0, ACCESOS_LIMIT - 1),
    {
      key: 'manual.read',
      label: 'Manual de la tienda',
      icon: 'lucide-book-open',
      to: '/manual',
    },
  ]
}

/** Where Muelle opens: automatic (puesto policy), Hoy, or another module the worker has. */
export function landingOptions(modules = []) {
  return [
    { value: '', label: t('Automatic (by your puesto)') },
    { value: 'hoy', label: 'Hoy' },
    ...modules
      .filter((module) => !['hoy', 'avisos'].includes(module.key))
      .map((module) => ({ value: module.key, label: module.label })),
  ]
}

/** The tab's one live-sync hub (composables/liveHub), under its first name. */
export { liveHub as hoyLive } from '@/composables/liveHub'
