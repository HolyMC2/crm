// «Al día» (/crm/decidir): everything that waits for the person as one deck.
// One adapter per source turns its row into a card: the same view the kit's
// DecideCard draws (shell-contracts `cardView`), its words for ✓ and ✕, and
// which of the other four actions it takes (an action a card cannot take is
// not shown). Pure: what order they go in, what never shows twice, the chips,
// the times of «Después». The reads and writes are composables/alDiaFuentes.js.
import { cardView, initialsOf } from '@/vendor/muelle-shell/contracts'
import {
  AREA,
  KIND,
  PERSONAL,
  SORTS,
  VIEWS,
  passable,
  remembered,
} from '@/utils/decidir'

/** A word of «Al día», in the person's language: its own first, then the shell's. */
export const di = (text, replace) =>
  globalThis.window?.__
    ? globalThis.window.__(text, replace, 'Al día')
    : replace
      ? text.replace(/{(\d+)}/g, (match, index) => replace[index] ?? match)
      : text
const t = di

export const TIPOS = Object.freeze([
  'decidir',
  'pendiente',
  'aviso',
  'agenda',
  'hizo',
])
/** The six ways out of a card, in the dock's order. */
export const WAYS = Object.freeze([
  'no',
  'later',
  'note',
  'pass',
  'muelle',
  'yes',
])

export function tipoLabel(tipo) {
  return (
    {
      '': t('Everything'),
      decidir: t('To decide'),
      pendiente: t('Pendientes'),
      aviso: t('Avisos'),
      agenda: t('Agenda'),
      hizo: t('Muelle did'),
    }[tipo] || ''
  )
}

// The server's dates are the site's civil time («2026-12-24 16:30:00»).
/** The site's time zone, as the boot gives it; '' means the device's own. */
export function siteZone() {
  return globalThis.window?.timezone?.system || ''
}
/** An instant as the site's civil {date, time}. */
export function civil(at = new Date(), zone = siteZone()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      ...(zone ? { timeZone: zone } : {}),
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(new Date(at))
      .map((part) => [part.type, part.value]),
  )
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${String(Number(parts.hour) % 24).padStart(2, '0')}:${parts.minute}`,
  }
}
export function addDays(day, days) {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, date + days))
    .toISOString()
    .slice(0, 10)
}
const minutesOf = (time) => {
  const [hour, minute] = String(time).split(':').map(Number)
  return hour * 60 + minute
}
const clockOf = (minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
/** «16:30» → «4:30 p.m.», as the person's language writes an hour. */
export function hourText(time, lang = pageLang()) {
  if (!/^\d{2}:\d{2}/.test(time || '')) return ''
  return new Intl.DateTimeFormat(lang, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(`2000-01-01T${time.slice(0, 5)}:00Z`))
}
function pageLang() {
  return globalThis.document?.documentElement?.lang || undefined
}
function relative(minutes, lang = pageLang()) {
  const format = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
  const size = Math.abs(minutes)
  if (size < 60) return format.format(minutes, 'minute')
  if (size < 60 * 24) return format.format(Math.round(minutes / 60), 'hour')
  return format.format(Math.round(minutes / 1440), 'day')
}
const civilMinutes = (date, time) =>
  Date.parse(`${date}T${(time || '00:00').slice(0, 5)}:00Z`) / 60000
/** Minutes from now to a civil stamp «2026-12-24 16:30:00»; null when it is none. */
export function minutesTo(stamp, now = civil()) {
  const found = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(stamp || '')
  if (!found) return null
  return civilMinutes(found[1], found[2]) - civilMinutes(now.date, now.time)
}
/** «hace 6 minutos», «ayer», «en 40 minutos». */
export function agoText(stamp, now = civil()) {
  const minutes = minutesTo(stamp, now)
  return minutes === null ? '' : relative(Math.round(minutes))
}

const NO_VIEW = Object.freeze({
  options: [],
  primary: null,
  negative: null,
  chips: [],
  lines: [],
  visibleLines: [],
  moreLines: 0,
  editable: [],
  amount: null,
  currency: '',
  rule: '',
  guard: null,
  why: '',
  detail: '',
  hero: { kind: 'none', images: [], initials: '', bars: [] },
  act: true,
})
const view = (values) => ({ ...NO_VIEW, ...values })
const ref = (doctype, name) =>
  doctype && name ? { doctype, name: String(name) } : null
const same = (a, b) =>
  Boolean(a && b) && a.doctype === b.doctype && a.name === b.name
const clean = (list) => list.filter(Boolean)

/** A person as the card shows them: grey initials, a name, one line. */
export function personOf(name, detail = '', phone = '') {
  const said = String(name || '').trim()
  return said ? { name: said, initials: initialsOf(said), detail, phone } : null
}

// where in the deck: what expires or a customer waits for, money, the rest,
// and what Muelle did alone at the end
const FIRST = 0
const MONEY = 1
const REST = 2
const DONE = 3

/** A decision of doco's door (pendientes/mesa.lista). */
export function cardOfDecision(row, { now = civil() } = {}) {
  const shown = cardView(row, t)
  const open = shown.act && !shown.guard
  const record = PERSONAL.includes(shown.source)
    ? null
    : ref(row.doctype, row.name)
  const waits = -(minutesTo(row.requested_at, now) ?? 0)
  const customer = shown.area === 'clientes'
  return {
    id: shown.id,
    tipo: 'decidir',
    icon: customer
      ? 'lucide-message-circle'
      : shown.amount !== null
        ? 'lucide-banknote'
        : PERSONAL.includes(shown.source)
          ? 'lucide-sparkles'
          : 'lucide-circle-check',
    source: shown.sourceLabel,
    when: agoText(row.requested_at, now),
    late: false,
    view: shown,
    row,
    person: personOf(
      row.party || (shown.requestedBy ? shown.requestedBy : ''),
      row.party && shown.requestedBy
        ? t('Asked by {0}', [shown.requestedBy])
        : '',
    ),
    record,
    refs: clean([
      ref(row.doctype, row.name),
      ref('ToDo', row.ask),
      ref(row.party_type, row.party),
    ]),
    // a card another screen settles opens it; a blocked one says its next step itself
    yes: open
      ? shown.primary && { label: shown.primary.label }
      : shown.url && !shown.guard
        ? { label: t('Open it'), opens: true }
        : null,
    no: open && shown.negative ? { label: shown.negative.label } : null,
    ways: {
      later: true,
      note: open,
      pass: passable(shown),
      muelle: true,
    },
    asks: row.ask ? 'decida' : 'haga',
    rank: [
      customer ? FIRST : shown.amount !== null ? MONEY : REST,
      customer ? 1 : 0,
      customer ? -waits : -Math.abs(shown.amount ?? 0),
    ],
    money: Math.abs(shown.amount ?? 0),
    old: waits,
  }
}

const OPEN_ENCARGO = ['Programado', 'En curso', 'Pospuesto']
/** A pendiente of mine (pendientes/api.queue): overdue, due today or with no date; null for one that is not for now, or that Muelle has. */
export function cardOfPendiente(row, { now = civil(), any = false } = {}) {
  if (!row || row.status !== 'Open' || row.pending) return null
  if (row.muelle && OPEN_ENCARGO.includes(row.muelle.estado)) return null
  const day = String(row.date || '').slice(0, 10)
  if (day && day > now.date && !any) return null
  const stamp = day ? `${day} ${row.time || '23:59'}` : ''
  const late = Boolean(day) && minutesTo(stamp, now) < 0
  const asked = row.muelle?.estado === 'Esperando'
  const minutes = day ? minutesTo(stamp, now) : null
  const steps = row.steps || []
  const label =
    row.reference_label && row.reference_label !== row.reference_name
      ? row.reference_label
      : ''
  return {
    id: `pendiente:${row.doctype}:${row.name}`,
    tipo: 'pendiente',
    icon: asked ? 'lucide-sparkles' : 'lucide-square-check',
    source: asked
      ? t('Muelle asks you')
      : row.from_name
        ? t('{0} asked you', [row.from_name])
        : t('Pendiente'),
    when: !day
      ? t('No date')
      : late
        ? day === now.date
          ? t('It was at {0}', [hourText(row.time)])
          : t('Overdue {0}', [
              relative(
                Math.round(civilMinutes(day, '') - civilMinutes(now.date, '')),
              ),
            ])
        : row.time && day === now.date
          ? t('Today, {0}', [hourText(row.time)])
          : day > now.date
            ? relative(
                Math.round(civilMinutes(day, '') - civilMinutes(now.date, '')),
              )
            : t('Today'),
    late,
    view: view({
      title: row.description || t('Pendiente'),
      chips: row.priority === 'High' ? [t('High priority')] : [],
    }),
    steps: steps.map((step) => ({ text: step.text, done: step.checked })),
    row,
    person: personOf(label),
    record: ref(row.reference_type, row.reference_name),
    refs: clean([
      ref(row.doctype, row.name),
      ref(row.reference_type, row.reference_name),
    ]),
    own: ref(row.doctype, row.name),
    yes: { label: t('Done') },
    no: { label: t('Not needed') },
    ways: { later: true, note: true, pass: true, muelle: true },
    asks: 'haga',
    // another day's (a record's own deck) after today's, the nearest first
    rank:
      day > now.date
        ? [REST, 5, minutes]
        : [
            day ? FIRST : REST,
            asked
              ? 1
              : minutes !== null && minutes > -120 && row.time
                ? 2
                : late
                  ? 3
                  : 4,
            day ? -minutes : 0,
          ],
    money: 0,
    old: minutes === null ? 0 : -minutes,
  }
}

const FROM_A_CHAT = '#whatsapp'
/** An aviso group (crm avisos.stream). A new message of the same chat is a new card. */
export function cardOfAviso(group, { now = civil() } = {}) {
  if (!group?.key || !group.unread) return null
  const chat = group.category === 'messages'
  const alert = group.category === 'alerts'
  const who = group.from_name || (chat ? group.target?.label || '' : '')
  const record = ref(group.doctype, group.docname)
  const thread =
    chat && ['CRM Lead', 'CRM Deal'].includes(group.doctype) ? record : null
  return {
    id: `aviso:${group.key}@${group.latest}`,
    tipo: 'aviso',
    icon: chat
      ? 'lucide-message-circle'
      : alert
        ? 'lucide-triangle-alert'
        : 'lucide-bell',
    source: chat
      ? group.hash === FROM_A_CHAT || group.type === 'WhatsApp'
        ? 'WhatsApp'
        : t('Messages')
      : alert
        ? t('Alert')
        : t('Aviso'),
    when: agoText(group.latest, now),
    late: false,
    view: view({
      title: thread ? '' : group.title,
      why: thread ? '' : group.body || '',
      chips: group.count > 1 ? [t('{0} identical avisos', [group.count])] : [],
    }),
    thread,
    row: group,
    person: personOf(who),
    record,
    refs: clean([record]),
    yes: { label: t('Seen') },
    no: { label: t('Ignore') },
    ways: {
      later: true,
      note: Boolean(record),
      pass: Boolean(record),
      muelle: true,
    },
    asks: 'haga',
    rank: [
      chat ? FIRST : REST,
      chat ? 1 : alert ? 0 : group.category === 'system' ? 3 : 1,
      chat
        ? minutesTo(group.latest, now) ?? 0
        : -(minutesTo(group.latest, now) ?? 0),
    ],
    money: 0,
    old: -(minutesTo(group.latest, now) ?? 0),
  }
}

const eventStart = (event, zone) => civil(event.start, event.timeZone || zone)
/** An event of today (doco agenda): not a pendiente, not over with, not all-day news. `all` draws the day around it. */
export function cardOfEvento(
  event,
  { now = civil(), all = [], zone = siteZone() } = {},
) {
  if (!event || event.kind === 'task' || event.status !== 'Scheduled')
    return null
  const from = eventStart(event, zone)
  if (from.date !== now.date) return null
  const until = eventStart({ ...event, start: event.end }, zone)
  const minutes =
    civilMinutes(from.date, from.time) - civilMinutes(now.date, now.time)
  const over =
    !event.allDay &&
    civilMinutes(until.date, until.time) <= civilMinutes(now.date, now.time)
  const begun = !event.allDay && minutes <= 0
  const cita = event.kind === 'cita'
  const may = (id) => (event.actions || []).some((action) => action.id === id)
  const day = all
    .filter(
      (e) =>
        !e.allDay &&
        e.status !== 'Cancelled' &&
        eventStart(e, zone).date === now.date,
    )
    .sort((a, b) => String(a.start).localeCompare(String(b.start)))
  const at = day.findIndex(
    (e) => e.id === event.id && e.source === event.source,
  )
  const first = Math.max(0, Math.min(at - 1, day.length - 3))
  return {
    id: `agenda:${event.source}:${event.id}`,
    tipo: 'agenda',
    icon: 'lucide-calendar',
    source: cita ? t('Appointment') : t('Today’s agenda'),
    when: event.allDay
      ? t('All day')
      : over
        ? t('It was at {0}', [hourText(from.time)])
        : begun
          ? t('Now')
          : relative(Math.round(minutes)),
    late: over,
    view: view({
      title: event.title,
      why: [
        event.location,
        event.organizerName && !event.canEdit ? event.organizerName : '',
        event.recurrenceLabel,
      ]
        .filter(Boolean)
        .join(', '),
    }),
    day:
      at < 0
        ? []
        : day.slice(first, first + 3).map((e) => ({
            time: hourText(eventStart(e, zone).time),
            title: e.title,
            current: e.id === event.id && e.source === event.source,
          })),
    row: event,
    person: null,
    record: ref(event.referenceDoctype, event.referenceName),
    refs: clean([
      ref(event.source, String(event.id).split('@')[0]),
      ref(event.referenceDoctype, event.referenceName),
    ]),
    // An event is «done» only once it began; before that the person says they go.
    yes:
      cita && begun
        ? { label: t('They came'), does: 'arrived' }
        : begun && may('complete') && !event.seriesId
          ? { label: t('Done'), does: 'complete' }
          : begun
            ? { label: t('Seen'), does: 'seen' }
            : { label: t('I go'), does: 'seen' },
    // the whole series, or an appointment (its customer is told), is cancelled on its own screen
    no: cita
      ? begun
        ? { label: t('Did not come'), does: 'no_show' }
        : null
      : may('cancel') && !event.seriesId
        ? { label: begun ? t('Did not happen') : t('I cannot'), does: 'cancel' }
        : null,
    ways: {
      later: !over,
      note: Boolean(event.referenceDoctype && event.referenceName),
      pass: false,
      muelle: true,
    },
    asks: 'haga',
    rank: [
      !event.allDay && minutes <= 120 ? FIRST : REST,
      !event.allDay && !over && minutes <= 60 ? 0 : 3,
      over ? -minutes : minutes,
    ],
    money: 0,
    old: -minutes,
  }
}

const SETTLED_ALONE = ['Aplicada', 'Parcial', 'En espera', 'Programada']
/** What a rule did alone (doco autonomia.hecho_solo), or will do at its hour. */
export function cardOfHecho(row, { now = civil() } = {}) {
  if (!row?.name || !SETTLED_ALONE.includes(row.estado)) return null
  const waits = Boolean(row.no_lo_hagas)
  return {
    id: `hizo:${row.name}`,
    tipo: 'hizo',
    icon: 'lucide-sparkles',
    source: waits ? t('Muelle is about to do it') : t('Muelle did it alone'),
    when: agoText(row.creation, now),
    late: false,
    view: view({
      title: row.resumen || t('Muelle did it alone'),
      amount: row.monto ? Number(row.monto) : null,
      currency: row.moneda || '',
      rule: row.regla ? t('By your rule') : '',
    }),
    changes: [],
    row,
    person: null,
    record: ref(row.ref_doctype, row.ref_name),
    refs: clean([
      ref('Asistente Accion', row.name),
      ref(row.ref_doctype, row.ref_name),
    ]),
    yes: { label: t('It is fine') },
    no: waits
      ? { label: t('Do not do it'), does: 'no_lo_hagas' }
      : row.deshacer
        ? { label: t('Undo'), does: 'deshacer' }
        : null,
    ways: {
      later: false,
      note: Boolean(row.ref_doctype && row.ref_name),
      pass: false,
      muelle: true,
    },
    asks: 'haga',
    rank: [waits ? FIRST : DONE, 5, -(minutesTo(row.creation, now) ?? 0)],
    money: Math.abs(Number(row.monto) || 0),
    old: -(minutesTo(row.creation, now) ?? 0),
  }
}

const DIRECT_TYPES = ['Assignment', 'Task', 'Reminder']
/**
 * One thing, one card: an aviso about a pendiente, a decision, an event or
 * something Muelle did that is already a card leaves the deck and rides on that
 * card (`covers`), so settling the card reads the aviso too.
 */
export function withoutRepeats(cards) {
  const seen = new Set()
  const unique = cards.filter((card) => {
    if (!card || seen.has(card.id)) return false
    seen.add(card.id)
    return true
  })
  const others = unique.filter((card) => card.tipo !== 'aviso')
  const covers = new Map()
  const left = unique.filter((card) => {
    if (card.tipo !== 'aviso' || !card.record) return true
    const about = others.find((other) => {
      // the thing itself: the pendiente, the record a decision is about, the event
      const main = other.own || other.refs[0]
      if (same(main, card.record)) return true
      if (other.refs.some((r) => r.doctype === 'ToDo' && same(r, card.record)))
        return true
      // «Ana te asignó «Garantía»»: the notice names the record, the pendiente hangs from it
      return (
        other.tipo === 'pendiente' &&
        DIRECT_TYPES.includes(card.row.type) &&
        same(other.record, card.record)
      )
    })
    if (!about) return true
    covers.set(about.id, [...(covers.get(about.id) || []), card.row])
    return false
  })
  return left.map((card) =>
    covers.has(card.id) ? { ...card, covers: covers.get(card.id) } : card,
  )
}

/** What expires or a customer waits for, then money, then the rest; what Muelle did alone last. «dinero» and «viejo» are the person's other two orders. */
export function orderCards(cards, sort = 'vence') {
  const out = [...cards]
  const byRank = (a, b) => {
    for (let i = 0; i < 3; i++)
      if (a.rank[i] !== b.rank[i]) return a.rank[i] - b.rank[i]
    return 0
  }
  if (sort === 'dinero')
    return out.sort((a, b) => b.money - a.money || byRank(a, b))
  if (sort === 'viejo') return out.sort((a, b) => b.old - a.old || byRank(a, b))
  return out.sort(byRank)
}

/** Whether a card is about this record: «Al día» of one customer, order or conversation. */
export function isAbout(card, record) {
  return !record || card.refs.some((r) => same(r, record))
}

/** The deck for the chip, the area or kind of a decision, and the record on screen. */
export function deckOf(cards, state = {}) {
  return orderCards(
    cards.filter(
      (card) =>
        (!state.tipo || card.tipo === state.tipo) &&
        (!state.area ||
          (card.tipo === 'decidir' && card.view.area === state.area)) &&
        (!state.kind ||
          (card.tipo === 'decidir' && card.row.kind === state.kind)) &&
        isAbout(card, state.record),
    ),
    state.sort,
  )
}

/** The chips: «Todo» first, then each kind that holds something (or is the one on). */
export function chipsOf(cards, state = {}) {
  const about = cards.filter((card) => isAbout(card, state.record))
  return ['', ...TIPOS]
    .map((tipo) => ({
      value: tipo,
      label: tipoLabel(tipo),
      count: tipo
        ? about.filter((card) => card.tipo === tipo).length
        : about.length,
    }))
    .filter((chip) => !chip.value || chip.count || chip.value === state.tipo)
}

/** The device's copy of the deck (composables/useAlDia), read again: { total, first }. Hoy's tile. */
export function deckFromCopy(copy, now = civil()) {
  const off = new Map(
    (copy?.apartadas || []).map((row) => [row.card, row.hasta]),
  )
  const make = {
    decidir: (row) => cardOfDecision(row, { now }),
    pendiente: (row) => cardOfPendiente(row, { now }),
    aviso: (row) => cardOfAviso(row, { now }),
    agenda: (row) => cardOfEvento(row, { now, all: copy.agenda }),
    hizo: (row) => cardOfHecho(row, { now }),
  }
  const all = withoutRepeats(
    TIPOS.flatMap((tipo) => (copy?.[tipo] || []).map(make[tipo])),
  )
  const cards = all.filter((card) => !(minutesTo(off.get(card.id), now) > 0))
  // more than the copy keeps of a source: the count it was saved with, less what left since
  const held = TIPOS.reduce((n, tipo) => n + (copy?.[tipo]?.length || 0), 0)
  return {
    total: Math.max(cards.length, (copy?.total || 0) - (held - cards.length)),
    first: orderCards(cards)[0] || null,
  }
}

const text = (value) => (typeof value === 'string' ? value.trim() : '')
/** «Customer:CUST-1» → {doctype, name}. */
export function parseRecord(value) {
  const said = text(value)
  const at = said.indexOf(':')
  const found = at > 0 ? ref(said.slice(0, at), said.slice(at + 1)) : null
  return found && said.length <= 300 ? found : null
}
export function recordQuery(record) {
  return record ? `${record.doctype}:${record.name}` : ''
}

/** URL is state: the chip (`ver`), the old deck's area and kind, the list, the order and the record. */
export function stateFrom(query = {}, kept = remembered()) {
  const area = AREA.test(text(query.area)) ? text(query.area) : ''
  const kind = KIND.test(text(query.kind)) ? text(query.kind) : ''
  return {
    // an area or a kind is a filter of the decisions
    tipo: TIPOS.includes(text(query.ver))
      ? text(query.ver)
      : area || kind
        ? 'decidir'
        : '',
    area,
    kind,
    view: VIEWS.includes(text(query.vista)) ? text(query.vista) : 'mazo',
    sort: SORTS.includes(text(query.orden))
      ? text(query.orden)
      : SORTS.includes(kept.sort)
        ? kept.sort
        : 'vence',
    record: parseRecord(query.registro),
  }
}
export function toQuery(state) {
  const query = {}
  if (state.tipo && !(state.tipo === 'decidir' && (state.area || state.kind)))
    query.ver = state.tipo
  if (state.area) query.area = state.area
  if (state.kind) query.kind = state.kind
  if (state.view && state.view !== 'mazo') query.vista = state.view
  if (state.sort && state.sort !== 'vence') query.orden = state.sort
  if (state.record) query.registro = recordQuery(state.record)
  return query
}
/** The door to «Al día» of one record. */
export function alDiaRoute(record = null) {
  return {
    path: '/decidir',
    query: record ? { registro: recordQuery(record) } : {},
  }
}

const DAYS = ['domingo', 'lunes']
/** Three to five times, one tap each, in the shop's clock: {key, label, detail, date, time}. An event is only put off until before it starts. */
export function laterTimes(card, now = civil()) {
  const minutes = minutesOf(now.time)
  const times = []
  const push = (key, label, date, time, detail = '') =>
    times.push({ key, label, date, time, detail })
  if (card?.tipo === 'agenda' && !card.row.allDay) {
    const from = eventStart(card.row, siteZone())
    const start = minutesOf(from.time)
    for (const [key, before, label] of [
      ['60', 60, t('1 hour before')],
      ['30', 30, t('Half an hour before')],
      ['10', 10, t('10 minutes before')],
      ['0', 0, t('When it starts')],
    ]) {
      const at = start - before
      if (at > minutes && at >= 0)
        push(
          `antes:${key}`,
          label,
          now.date,
          clockOf(at),
          hourText(clockOf(at)),
        )
    }
    return times.slice(-4)
  }
  const hour = minutes + 60
  if (hour < 24 * 60)
    push(
      'hora',
      t('In an hour'),
      now.date,
      clockOf(hour),
      hourText(clockOf(hour)),
    )
  if (minutes < 16 * 60)
    push('tarde', t('This afternoon'), now.date, '17:00', hourText('17:00'))
  else if (minutes < 19 * 60)
    push('noche', t('Tonight'), now.date, '20:00', hourText('20:00'))
  push(
    'manana',
    t('Tomorrow'),
    addDays(now.date, 1),
    '09:00',
    hourText('09:00'),
  )
  const weekday = new Date(`${now.date}T00:00:00Z`).getUTCDay()
  const toMonday = (DAYS.indexOf('lunes') + 7 - weekday) % 7 || 7
  if (toMonday > 1)
    push(
      'lunes',
      t('On Monday'),
      addDays(now.date, toMonday),
      '09:00',
      hourText('09:00'),
    )
  if (toMonday !== 7)
    push('semana', t('In a week'), addDays(now.date, 7), '09:00')
  return times
}
export const stampOf = (time) => `${time.date} ${time.time}:00`
/** What a swipe down puts off to: tomorrow, or the nearest time an event still has. */
export function defaultLater(card, now = civil()) {
  const times = laterTimes(card, now)
  return times.find((time) => time.key === 'manana') || times.at(-1) || null
}

/** What Muelle could do with this card, one tap each; the first is what a swipe up asks. */
export function muelleIdeas(card) {
  const ideas = {
    decidir: [
      t('Look into it and tell me'),
      t('Find another option'),
      t('Ask the team'),
    ],
    pendiente: [
      t('Do it'),
      t('Look into it and tell me'),
      t('Remind the team'),
    ],
    aviso: card?.thread
      ? [
          t('Prepare the answer'),
          t('Sum up the chat for me'),
          t('Make it a pendiente'),
        ]
      : [
          t('Look into it and tell me'),
          t('Solve it'),
          t('Make it a pendiente'),
        ],
    agenda: [
      t('Prepare what I need'),
      t('Find another time'),
      t('Remind the team'),
    ],
    hizo: [
      t('Explain why'),
      t('Check it again'),
      t('Do not do it like this again'),
    ],
  }
  return ideas[card?.tipo] || []
}

/** How the deck ended: [{way, count, label}] of what this visit settled, in the order it reads. */
export function tallyOf(entries) {
  const count = (way) => entries.filter((entry) => entry.way === way).length
  return [
    ['yes', t('settled')],
    ['no', t('dismissed')],
    ['later', t('for later')],
    ['pass', t('your team has')],
    ['muelle', t('Muelle is doing')],
  ]
    .map(([way, label]) => ({ way, label, count: count(way) }))
    .filter((row) => row.count)
}
