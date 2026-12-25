// «Al día»: where each source is read and what each action calls on it. A card
// (utils/alDia.js) goes in, a write comes out: what the line says at the tap,
// whether it waits the time of «Deshacer» before it goes (`hold`: it reaches
// someone else, or nothing takes it back), how it is sent, and how it is
// undone. Every write is its source's own endpoint, with its permissions, its
// limits and its request id: sent again it is the same request.
import { call } from 'frappe-ui'
import {
  allCards,
  decidirArgs,
  getApi,
  mesaApi,
  postApi,
  requestId,
  undoOf,
} from '@/utils/decidir'
import { stateOf } from '@/vendor/muelle-shell/contracts'
import { civil, di as t, siteZone, stampOf } from '@/utils/alDia'
import { API as AUTONOMIA } from '@/components/autonomia/autonomia'
import {
  avisoWrites,
  loadDocumentRoutes,
  refreshBadge,
} from '@/composables/useAvisos'
import {
  API as AGENDA,
  loadAgendaBoot,
  querySources,
  rangeFor,
} from '@/composables/useAgenda'
import { CITAS_API } from '@/composables/useCitas'

const PENDIENTES = 'doco.pendientes.api'
const AL_DIA = 'doco.pendientes.al_dia'
const AVISOS = 'crm.api.avisos'
const DOCUMENTOS = 'crm.api.documentos'
const HILOS = 'crm.api.conversation_threads'

/** One read per source; each answers alone, so a slow or failed one never holds the others. */
export const READS = {
  async decidir() {
    const got = await allCards((start, size) =>
      mesaApi('lista', { start, page_length: size }),
    )
    return {
      rows: (got.rows || []).filter((row) => row.card),
      kinds: got.kinds || [],
      sugeridas: got.sugeridas || {},
    }
  },
  async pendiente({ record = null } = {}) {
    if (record) {
      const got = await postApi(`${PENDIENTES}.on_record`, {
        reference_type: record.doctype,
        reference_name: record.name,
      })
      return { rows: got?.rows || [] }
    }
    const got = await postApi(`${PENDIENTES}.queue`, {
      segment: 'mine',
      page_length: 50,
    })
    const sections = got?.sections || {}
    return {
      rows: ['overdue', 'today', 'undated'].flatMap(
        (group) => sections[group]?.rows || [],
      ),
    }
  },
  async aviso() {
    loadDocumentRoutes().catch(() => {})
    const got = await postApi(`${AVISOS}.get_stream`, {
      view: 'inbox',
      limit: 100,
    })
    return { rows: got?.groups || [] }
  },
  async agenda() {
    const { caps } = await loadAgendaBoot()
    const mine = (caps?.sources || []).some(
      (source) => source.key === 'Event' && source.enabled,
    )
    if (!caps?.enabled || !mine) return { rows: [] }
    const zone = siteZone()
    const { events, problems } = await querySources(
      ['Event'],
      rangeFor({ view: 'day', date: civil(new Date(), zone).date }, zone),
    )
    if (problems.length) throw new Error(problems[0].constraint?.message || '')
    return { rows: events }
  },
  async hizo() {
    const got = await postApi(`${AUTONOMIA}hecho_solo`, { dias: 1 })
    return { rows: got?.rows || [] }
  },
  async apartadas() {
    const got = await postApi(`${AL_DIA}.apartadas`)
    return { rows: got?.rows || [] }
  },
}

/** What the person decided today, with each receipt's «Deshacer» (mesa.hoy). */
export const readToday = () => mesaApi('hoy')
export const readBefore = (card) => mesaApi('antes', { card })
/** The team, whom this person passes things to most first (pendientes/api.people). */
export async function readPeople(search = '') {
  const got = await postApi(`${PENDIENTES}.people`, { search })
  return (got?.rows || []).filter((person) => !person.me)
}

// ── what a card near the top reads, so it can be decided without opening it ──
const quiet = (promise) => promise.catch(() => null)
async function lastMessages(record) {
  const list = await call(`${HILOS}.list_for_reference`, {
    doctype: record.doctype,
    name: record.name,
  })
  const items = (list?.items || []).sort((a, b) =>
    String(b.last_message_at || '').localeCompare(
      String(a.last_message_at || ''),
    ),
  )
  const chat = items[0]
  if (!chat) return null
  if (!chat.name)
    return {
      name: chat.display_name,
      messages: chat.preview ? [{ text: chat.preview, mine: false }] : [],
    }
  const got = await call(`${HILOS}.get_history`, {
    conversation: chat.name,
    limit: 3,
  })
  return {
    name: chat.display_name,
    provider: chat.provider,
    conversation: chat.name,
    messages: (got?.messages || []).map((message) => ({
      text: message.media_label || message.transcript || message.content || '',
      mine: message.direction === 'out',
      image:
        message.content_type === 'image' && message.attach
          ? message.attach
          : '',
    })),
  }
}
export const sheetOf = (record) =>
  postApi(`${AL_DIA}.ficha`, { doctype: record.doctype, name: record.name })
const inWords = (value) =>
  value && typeof value === 'object'
    ? Object.values(value)
        .filter((part) => typeof part !== 'object')
        .map(String)
        .join(', ')
    : String(value ?? '')

/** → { person, phone, messages, notes, changes, image } of what the card's source keeps elsewhere; a read that fails leaves the card as it is. */
export async function readDetail(card) {
  const [sheet, chat, item, done] = await Promise.all([
    card.record ? quiet(sheetOf(card.record)) : null,
    card.thread ? quiet(lastMessages(card.thread)) : null,
    card.tipo === 'pendiente'
      ? quiet(
          postApi(`${PENDIENTES}.item`, {
            doctype: card.row.doctype,
            name: String(card.row.name),
          }),
        )
      : null,
    card.tipo === 'hizo'
      ? quiet(
          getApi('doco.docoutils.assistant.herramientas.api.accion', {
            accion: card.row.name,
          }),
        )
      : null,
  ])
  const said = (item?.timeline || [])
    .filter((entry) => entry.kind === 'comment')
    .slice(-2)
    .map((entry) => entry.text)
  return {
    person: chat?.name || sheet?.persona || '',
    about: sheet?.titulo && sheet.titulo !== sheet.persona ? sheet.titulo : '',
    phone: sheet?.telefono || '',
    image: sheet?.imagen || '',
    messages: chat?.messages || [],
    why: item?.notes || '',
    notes: said,
    question: item?.muelle?.pregunta || '',
    changes: (done?.lineas || [])
      .map((line) => ({
        label: line.label || '',
        before: inWords(line.before),
        after: inWords(line.after),
      }))
      .filter((line) => line.before || line.after || line.label),
    more: Math.max(0, (done?.lineas || []).length - 4),
  }
}

// a pendiente's version after each write of this visit: the next one (an undo) goes with it
const versions = new Map()
const versionOf = (row) =>
  versions.get(`${row.doctype}:${row.name}`) || row.modified || ''
async function pendiente(method, row, args, id) {
  const answer = await postApi(`${PENDIENTES}.${method}`, {
    doctype: row.doctype,
    name: String(row.name),
    ...(['comment', 'encargar'].includes(method)
      ? {}
      : { modified: versionOf(row), fila: 0 }),
    request_id: id,
    ...args,
  })
  if (answer?.row?.modified)
    versions.set(`${row.doctype}:${row.name}`, answer.row.modified)
  return answer
}

const putOff = (card, hasta) =>
  postApi(`${AL_DIA}.apartar`, {
    card: card.id,
    hasta,
    titulo: titleOf(card),
  })
const bringBack = (card) => postApi(`${AL_DIA}.volver`, { card: card.id })

/** The card in one line, for what is said about it. */
export function titleOf(card) {
  return (
    card.view.title ||
    // a chat's own notice names the record by its key: the person says it better
    (card.thread
      ? card.person
        ? t('Message from {0}', [card.person.name])
        : t('A customer wrote')
      : '') ||
    card.person?.name ||
    card.source
  ).slice(0, 200)
}

/** Avisos read: → what brings them back. */
export async function readAvisos(groups, id = avisoWrites.requestId()) {
  const names = { native: [], crm: [] }
  let named = true
  for (const group of groups) {
    if (!group.names) named = false
    names.native.push(...(group.names?.native || []))
    names.crm.push(...(group.names?.crm || []))
  }
  const got = await postApi(`${AVISOS}.mark_read`, {
    keys: JSON.stringify(groups.map((group) => group.key)),
    names: named ? JSON.stringify(names) : null,
    view: 'inbox',
    request_id: id,
  })
  refreshBadge()
  return got
}
export async function unreadAvisos(got) {
  await postApi(`${AVISOS}.mark_unread`, {
    native: JSON.stringify(got?.native || []),
    crm: JSON.stringify(got?.crm || []),
    request_id: avisoWrites.requestId(),
  })
  refreshBadge()
}

/** An agenda answer that is a refusal (`constraints`) speaks like any other. */
function agreed(answer) {
  const why = answer?.constraints?.[0]
  if (!why) return answer
  const error = new Error(why.message)
  error.messages = [why.message]
  error.exc_type = 'ValidationError'
  error.status = 417
  throw error
}
const eventStatus = async (event, action) =>
  agreed(
    await postApi(`${AGENDA}.set_status`, {
      source: event.source,
      name: event.id,
      action,
      version: String(event.version),
    }),
  )
async function cita(event, method) {
  const now = agreed(
    await postApi(`${CITAS_API}.get`, { name: event.referenceName }),
  )
  return agreed(
    await postApi(`${CITAS_API}.${method}`, {
      name: now.name,
      version: String(now.version),
    }),
  )
}

// what the line says when Muelle takes a card, and how it gets it
function toMuelle(card, { texto, first = false }) {
  const id = requestId()
  const said = requestId()
  return {
    text: t('Muelle has it: {0}', [titleOf(card)]),
    hold: true,
    send: async () => {
      if (card.tipo === 'pendiente') {
        // its words travel as a comment: the encargo reads the last ones
        if (!first) await pendiente('comment', card.row, { text: texto }, said)
        return pendiente('encargar', card.row, {}, id)
      }
      const got = await postApi(`${AL_DIA}.encargar`, {
        card: card.id,
        texto,
        titulo: titleOf(card),
        doctype: card.record?.doctype || '',
        name: card.record?.name || '',
        request_id: id,
      })
      if (card.tipo === 'aviso') await readAvisos([card.row])
      return got
    },
  }
}

function later(card, { time, modo = 'recordar' }) {
  const hasta = time.key === 'manana' ? 'manana' : stampOf(time)
  const said = {
    text: t('Back {0}: {1}', [whenBack(time), titleOf(card)]),
  }
  if (card.tipo === 'decidir') {
    // a card another screen settles is only put off here
    if (!card.view.act || card.view.guard)
      return {
        ...said,
        send: () => putOff(card, hasta),
        undo: () => bringBack(card),
      }
    const id = requestId()
    return {
      ...said,
      send: () =>
        mesaApi('posponer', {
          card: card.id,
          hasta,
          modo,
          opcion: card.view.primary?.key || '',
          request_id: id,
        }),
      undo: (got) =>
        got?.accion
          ? mesaApi('cancelar', { accion: got.accion })
          : bringBack(card),
    }
  }
  if (card.tipo === 'pendiente') {
    const { row } = card
    const id = requestId()
    const back = requestId()
    const today = civil().date === time.date
    // the hour counts when it was asked for: today, or one the person wrote
    const clock = today || time.key === 'otra' ? { time: time.time } : {}
    return {
      ...said,
      send: async () => {
        await pendiente(
          'update',
          row,
          { values: { date: time.date, ...clock } },
          id,
        )
        // still due today: it waits its hour off the deck
        if (today) await putOff(card, stampOf(time))
        return null
      },
      undo: async () => {
        if (today) await bringBack(card)
        await pendiente(
          'update',
          row,
          {
            values: {
              date: row.date || '',
              ...(clock.time ? { time: row.time || '' } : {}),
            },
          },
          back,
        )
      },
    }
  }
  return {
    ...said,
    send: () => putOff(card, hasta),
    undo: () => bringBack(card),
  }
}
export function whenBack(time) {
  return [time.label.toLowerCase(), time.detail].filter(Boolean).join(', ')
}

function pass(card, { usuario, nombre, modo, fecha = '', nota = '' }) {
  const id = requestId()
  const said = {
    text: t('You passed it to {0}: {1}', [nombre, titleOf(card)]),
    // nobody hears about something the person takes back in the next seconds
    hold: true,
  }
  if (card.tipo === 'decidir')
    return {
      ...said,
      send: () =>
        mesaApi('pasar_a', {
          card: card.id,
          request_id: id,
          usuario,
          modo: modo || card.asks,
          fecha,
          nota,
        }),
    }
  if (card.tipo === 'pendiente')
    return {
      ...said,
      send: async () => {
        if (nota)
          await pendiente('comment', card.row, { text: nota }, `${id}-n`)
        return pendiente(
          'update',
          card.row,
          {
            values: { assigned_to: usuario, ...(fecha ? { date: fecha } : {}) },
          },
          id,
        )
      },
    }
  return {
    ...said,
    send: async () => {
      const got = await postApi(`${PENDIENTES}.create`, {
        description: titleOf(card),
        assigned_to: usuario,
        date: fecha || civil().date,
        notes: nota,
        reference_type: card.record?.doctype || null,
        reference_name: card.record?.name || null,
        request_id: id,
      })
      if (card.tipo === 'aviso') await readAvisos([card.row])
      return got
    },
  }
}

function note(card, { text }) {
  const id = requestId()
  const said = { text: t('Note saved'), stays: true }
  if (card.tipo === 'pendiente')
    return { ...said, send: () => pendiente('comment', card.row, { text }, id) }
  if (card.record)
    return {
      ...said,
      send: () =>
        postApi(`${DOCUMENTOS}.comment`, {
          doctype: card.record.doctype,
          name: card.record.name,
          text,
          request_id: id,
        }),
    }
  // the conversation's own cards: the note goes with the decision
  return { ...said, text: t('It goes with your decision'), send: null }
}

function decide(card, way, { option = null, nota = '', cambios = null } = {}) {
  const chosen =
    option || (way === 'no' ? card.view.negative : card.view.primary)
  const args = decidirArgs(card.view, chosen.key, { nota, cambios })
  const title = card.view.title
  return {
    option: chosen,
    args,
    text:
      chosen.effect === 'send'
        ? t('Sending: {0}', [title])
        : chosen.negative
          ? t('You said no: {0}', [title])
          : t('Approving: {0}', [title]),
    send: () => mesaApi('decidir', args),
    answered(got) {
      const state = stateOf(got, chosen)
      const signs = state === 'espera' && !got?.ejecutar_en
      const undo = undoOf(got)
      return {
        // «No se hizo» of the door itself: the receipt says why
        failed: state === 'bloqueada',
        text:
          state === 'bloqueada'
            ? t('It was not done: {0}', [got?.recibo || title])
            : signs || state === 'firma'
              ? t('Waiting for the second signature: {0}', [title])
              : state === 'espera'
                ? t('It goes out in a moment: {0}', [got?.recibo || title])
                : got?.recibo || title,
        waits: state === 'espera' && !signs,
        undo: undo ? () => mesaApi(undo.method, undo.args) : null,
      }
    },
  }
}

function settle(card, way) {
  const { row } = card
  const id = requestId()
  const back = requestId()
  const title = titleOf(card)
  if (card.tipo === 'pendiente')
    return {
      text:
        way === 'yes'
          ? t('Done: {0}', [title])
          : t('Not needed any more: {0}', [title]),
      send: () =>
        way === 'yes'
          ? pendiente('complete', row, {}, id)
          : pendiente('update', row, { values: { state: 'cancelled' } }, id),
      undo: () => pendiente('reopen', row, {}, back),
    }
  if (card.tipo === 'aviso')
    return {
      text:
        way === 'yes' ? t('Seen: {0}', [title]) : t('Ignored: {0}', [title]),
      send: () => readAvisos([row], id),
      undo: (got) => unreadAvisos(got),
    }
  const does = card[way]?.does || 'seen'
  if (does === 'seen' || (card.tipo === 'hizo' && way === 'yes'))
    return {
      text:
        card.tipo === 'hizo'
          ? t('It is fine: {0}', [title])
          : `${card.yes.label}: ${title}`,
      send: () => putOff(card, 'visto'),
      undo: () => bringBack(card),
    }
  if (card.tipo === 'agenda') {
    const text = `${card[way].label}: ${title}`
    // nothing takes an appointment's visit back: it waits the time of «Deshacer»
    if (does === 'arrived' || does === 'no_show')
      return { text, hold: true, send: () => cita(row, does) }
    return {
      text,
      send: () => eventStatus(row, does),
      undo: (got) => eventStatus({ ...row, version: got.version }, 'reopen'),
    }
  }
  // «No lo hagas» goes at once: its hour may pass while it waits
  const wait = does === 'no_lo_hagas'
  return {
    text: wait
      ? t('It will not be done: {0}', [title])
      : t('Undone: {0}', [title]),
    hold: !wait,
    send: () => postApi(`${AUTONOMIA}${does}`, { accion: row.name }),
    answered: (got) =>
      got?.aviso
        ? { text: got.aviso, failed: Boolean(got.failed?.length) }
        : null,
  }
}

/** The write of one action on one card. `payload`: what its panel or sheet chose. */
export function writeFor(card, way, payload = {}) {
  if (way === 'later') return later(card, payload)
  if (way === 'pass') return pass(card, payload)
  if (way === 'muelle') return toMuelle(card, payload)
  if (way === 'note') return note(card, payload)
  return card.tipo === 'decidir'
    ? decide(card, way, payload)
    : settle(card, way)
}
