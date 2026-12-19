// Vendored from muelle/workspace/packages/shell-contracts@0.23.0 (89af18adf5b2). DO NOT EDIT:
// change the package, then run its scripts/vendor.mjs against this directory.
// A decision card's view model, the same in every shell (0.21.0): the crm deck and
// chat, Taller's assistant and POS (which draws it with Vuetify) read a card from
// one of two sources and render what this returns.
//
//  - a deck row of doco's door (pendientes/mesa `lista`, contract v2 in
//    pendientes/tarjeta.py): `{ id, kind, kind_label, title, detail, requested_at,
//    requested_by_name, url, guard, act, card: { kind, area, hero, amount,
//    currency, chips, why, lines, options, editable, confidence, snapshot_hash } }`
//    → `cardView(row)`;
//  - a chat message's Telegram-style callback rows (`agr:<run>:<pid>:a|r`,
//    `act:<card>`, a round finding's `rda:…` taps) → `fromButtons(message)` gives
//    the chat cards, and `chatView(card)` their view.
//
// What a swipe means lives here too (`swipeMap`): right does the recommended
// option, left says No, up edits, down puts it off; a direction with nothing to do
// is guarded (the card gives and comes back). The gesture's physics (pointer
// samples, springs) live with the gesture in @muelle/ui (swipe.js).
//
// Pure: no DOM, no Vue. Words are English source strings through `t`, the
// app's translator (crm and POS `window.__`, Taller its own), so es.po owns
// the copy.

export type DecisionEffect = 'read' | 'draft' | 'write' | 'send' | 'submit'
export type DecisionNeed = 'reason' | 'date' | 'person' | 'password'
export type DecisionState =
  | 'nueva' // waiting for a decision
  | 'editada' // changed in place, a new card
  | 'aplicando' // the tap is on its way
  | 'espera' // a send or a confirmation waits its grace window (Deshacer)
  | 'hecha' // done: its receipt
  | 'no' // declined
  | 'pospuesta' // «Después»
  | 'pasada' // handed to someone
  | 'firma' // first of two signatures
  | 'cambio' // the card changed since it was shown
  | 'bloqueada' // a guard stops it: why and the next step
  | 'decidida' // someone decided it elsewhere
export type Translate = (text: string, replace?: (string | number)[]) => string

export interface DecisionOption {
  key: string
  label: string
  recommended: boolean
  effect: DecisionEffect
  money: boolean
  needs: DecisionNeed | null
  undo: boolean
  /** A «No»: rechazar, no, saltar, omitir, visto (doco mesa.NEGATIVE). */
  negative: boolean
  /** Chat cards: the callback the option taps. */
  data?: string
}

export interface DecisionLine {
  image: string
  label: string
  qty: number | null
  rate: number | null
  editable: boolean
}

export interface DecisionField {
  key: string
  label: string
  type: 'text' | 'number' | 'money' | 'date' | 'select' | 'check'
  value: unknown
  options: string[]
}

export type HeroKind = 'photo' | 'collage' | 'initials' | 'bars' | 'none'
export interface DecisionHero {
  kind: HeroKind
  images: string[]
  initials: string
  bars: number[]
}

export interface DecisionView {
  id: string
  source: string
  sourceLabel: string
  area: string
  requestedAt: string | null
  requestedBy: string
  title: string
  why: string
  detail: string
  hero: DecisionHero
  amount: number | null
  currency: string
  verb: string
  chips: string[]
  rule: string
  options: DecisionOption[]
  primary: DecisionOption | null
  negative: DecisionOption | null
  lines: DecisionLine[]
  visibleLines: DecisionLine[]
  moreLines: number
  editable: DecisionField[]
  confidence: number | null
  snapshot: string
  /** Decided here (the door's `act`); false: it opens its screen. */
  act: boolean
  url: string
  /** The guard that stops it (GuardDTO), or null. */
  guard: unknown
  /** Chat only: «Mañana», «No me avises», «Descartar» of a round finding. */
  later: string | null
  mute: string | null
  discard: string | null
  discardLabel: string
  finding: boolean
}

export type SwipeDirection = 'right' | 'left' | 'up' | 'down'
export interface SwipeMap {
  right: DecisionOption | null
  left: DecisionOption | null
  up: boolean
  down: boolean
}

export const VISIBLE_LINES = 3
export const MAX_CHIPS = 3
export const NEGATIVE_KEYS = Object.freeze(['rechazar', 'no', 'saltar', 'omitir', 'visto'])
/** Card kinds whose lines are a WhatsApp message as it will be sent (doco_marketing's supervised sends). */
export const WHATSAPP_KINDS = Object.freeze(['mensaje'])
const EFFECTS: readonly DecisionEffect[] = ['read', 'draft', 'write', 'send', 'submit']
const NEEDS: readonly DecisionNeed[] = ['reason', 'date', 'person', 'password']
const FIELD_TYPES = ['text', 'number', 'money', 'date', 'select', 'check'] as const
// what waits the grace window after a tap: nothing undoes it
export const IRREVERSIBLE: readonly DecisionEffect[] = ['send', 'submit']

const plain: Translate = (text, replace) =>
  replace ? text.replace(/{(\d+)}/g, (match, n) => String(replace[Number(n)] ?? match)) : text

const str = (value: unknown, max = 400): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim().slice(0, max) : ''
const num = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

// WhatsApp's marks around words: *bold*, _italic_, ~strike~. A mark opens after a space, an
// opening sign or the start, touches a word, and closes before a space, a sign or the end, so
// «5*3*2» and «nota_de_venta» stay as they are.
const WHATSAPP_MARK = /(^|[\s([{¡¿"'«“])([*_~])(?=\S)([^\n]*?\S)\2(?=$|[\s.,:;!?)\]}"'»”…])/gu

/** A WhatsApp text as the words the customer reads: its *bold*, _italic_ and ~strike~ marks dropped, line breaks kept. */
export function whatsappPlain(text: unknown): string {
  let out = typeof text === 'string' ? text : text === null || text === undefined ? '' : String(text)
  // a mark inside another («*_hola_*») comes off on the next pass
  for (let pass = 0; pass < 3; pass += 1) {
    const next = out.replace(WHATSAPP_MARK, '$1$3')
    if (next === out) break
    out = next
  }
  return out
}

/** Two letters of a name, for a hero without a picture. */
export function initialsOf(name: unknown): string {
  const words = str(name, 140).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w))
  const first = words[0] ?? ''
  const second = words[1] ?? ''
  return (first.charAt(0) + (second ? second.charAt(0) : first.charAt(1))).toUpperCase()
}

function option(raw: unknown, data?: string): DecisionOption | null {
  const o = record(raw)
  const key = str(o.key, 20)
  const label = str(o.label, 60)
  if (!key || !label) return null
  const effect = EFFECTS.includes(o.effect as DecisionEffect) ? (o.effect as DecisionEffect) : 'write'
  const needs = NEEDS.includes(o.needs as DecisionNeed) ? (o.needs as DecisionNeed) : null
  return {
    key,
    label,
    recommended: Boolean(o.recommended),
    effect,
    money: Boolean(o.money),
    needs,
    undo: o.undo === undefined ? !IRREVERSIBLE.includes(effect) : Boolean(o.undo),
    negative: NEGATIVE_KEYS.includes(key),
    ...(data ? { data } : {}),
  }
}

/** The options a card offers: the recommended one first, «No» last. */
export function sortOptions(options: DecisionOption[]): DecisionOption[] {
  const rank = (o: DecisionOption) => (o.recommended ? 0 : o.negative ? 2 : 1)
  return [...options].sort((a, b) => rank(a) - rank(b))
}

function hero(raw: unknown, title: string): DecisionHero {
  const h = record(raw)
  const images = list(h.images).map((i) => str(i, 2048)).filter((i) => i.startsWith('/') || i.startsWith('https://'))
  const bars = list(h.bars).map(num).filter((n): n is number => n !== null && n >= 0).slice(0, 12)
  const initials = str(h.initials, 3) || initialsOf(title)
  if (images.length >= 2) return { kind: 'collage', images: images.slice(0, 4), initials, bars }
  if (images.length === 1) return { kind: 'photo', images, initials, bars }
  if (bars.length >= 2) return { kind: 'bars', images: [], initials, bars }
  return { kind: initials ? 'initials' : 'none', images: [], initials, bars: [] }
}

function line(raw: unknown): DecisionLine | null {
  const l = record(raw)
  const label = str(l.label, 240)
  if (!label) return null
  const image = str(l.image, 2048)
  return {
    image: image.startsWith('/') || image.startsWith('https://') ? image : '',
    label,
    qty: num(l.qty),
    rate: num(l.rate),
    editable: Boolean(l.editable),
  }
}

function field(raw: unknown, t: Translate): DecisionField | null {
  const f = record(raw)
  const key = str(f.key, 60)
  if (!key) return null
  const type = (FIELD_TYPES as readonly string[]).includes(String(f.type)) ? (f.type as DecisionField['type']) : 'text'
  const label = str(f.label, 80)
  return {
    key,
    // a stored key never shows: «item_code» reads «Item code» until its source names it
    label: label && label !== key ? label : t(humanize(key)),
    type,
    value: f.value ?? null,
    options: list(f.options).map((o) => str(o, 140)).filter(Boolean),
  }
}

/** «item_code» → «Item code». */
export function humanize(key: string): string {
  const words = String(key || '').replace(/[_-]+/g, ' ').trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : ''
}

function swipeOptions(options: DecisionOption[]) {
  const primary = options.find((o) => o.recommended) ?? options.find((o) => !o.negative) ?? null
  const negative = options.find((o) => o.negative && o !== primary) ?? null
  return { primary, negative }
}

/** A deck row of doco's door → what the card draws. */
export function cardView(row: unknown, t: Translate = plain): DecisionView {
  const r = record(row)
  const card = record(r.card)
  const title = str(r.title, 240)
  const options = sortOptions(list(card.options).map((o) => option(o)).filter((o): o is DecisionOption => o !== null))
  const { primary, negative } = swipeOptions(options)
  // a WhatsApp draft reads as the customer will see it, not with its marks
  const whatsapp = WHATSAPP_KINDS.includes(str(card.kind, 40))
  const words = (text: string) => (whatsapp ? whatsappPlain(text) : text)
  const lines = list(card.lines)
    .map(line)
    .filter((l): l is DecisionLine => l !== null)
    .map((l) => ({ ...l, label: words(l.label) }))
  const chips = list(card.chips).map((c) => str(c, 60)).filter(Boolean)
  const amount = num(card.amount)
  return {
    id: str(r.id, 600),
    source: str(r.kind, 40),
    sourceLabel: str(r.kind_label, 60) || str(r.kind, 40),
    area: str(card.area, 40),
    requestedAt: str(r.requested_at, 30) || null,
    requestedBy: str(r.requested_by_name, 140),
    title,
    why: str(card.why, 400),
    detail: words(str(r.detail, 400)),
    hero: hero(card.hero, str(r.party, 140) || title),
    amount,
    currency: str(card.currency, 6),
    verb: primary?.label ?? '',
    chips: chips.slice(0, MAX_CHIPS),
    rule: str(card.rule, 80),
    options,
    primary,
    negative,
    lines,
    visibleLines: lines.slice(0, VISIBLE_LINES),
    moreLines: Math.max(lines.length - VISIBLE_LINES, 0),
    editable: list(card.editable).map((f) => field(f, t)).filter((f): f is DecisionField => f !== null),
    confidence: num(card.confidence),
    snapshot: str(card.snapshot_hash, 80),
    act: Boolean(r.act),
    url: str(r.url, 2048),
    guard: r.guard ?? null,
    later: null,
    mute: null,
    discard: null,
    discardLabel: '',
    finding: str(r.kind, 40) === 'hallazgo',
  }
}

/** What each direction does on this card; a missing one is guarded (rubberband). */
export function swipeMap(view: DecisionView, { chat = false } = {}): SwipeMap {
  const blocked = Boolean(view.guard) || (!chat && !view.act)
  return {
    right: blocked ? null : view.primary,
    left: blocked ? null : view.negative,
    // in a thread a card only moves sideways: up and down scroll the thread
    up: !chat && !blocked && (view.editable.length > 0 || view.source === 'asistente'),
    down: !chat && !blocked,
  }
}

/** An option a swipe cannot decide alone: it asks for the reason, the date… first. */
export function needsSheet(o: DecisionOption | null): boolean {
  return Boolean(o?.needs)
}

/** «Aprobar $1,250.00»: the filled button's words. `money` formats the amount. */
export function verbLine(view: DecisionView, money: (amount: number, currency: string) => string): string {
  if (!view.primary) return ''
  if (view.amount === null || view.primary.negative) return view.primary.label
  return `${view.primary.label} ${money(view.amount, view.currency)}`
}

export interface DecisionChange {
  label: string
  before: string
  after: string
}

/** What changed between the card as shown and as it is now («Cambió»). */
export function cardDiff(before: DecisionView, after: DecisionView, t: Translate = plain): DecisionChange[] {
  const out: DecisionChange[] = []
  const say = (label: string, a: unknown, b: unknown) => {
    const x = a === null || a === undefined ? '' : String(a)
    const y = b === null || b === undefined ? '' : String(b)
    if (x !== y) out.push({ label, before: x, after: y })
  }
  say(t('Amount'), before.amount, after.amount)
  say(t('Title'), before.title, after.title)
  const lineText = (l: DecisionLine) =>
    [l.label, l.qty !== null ? `× ${l.qty}` : '', l.rate !== null ? `@ ${l.rate}` : ''].filter(Boolean).join(' ')
  const max = Math.max(before.lines.length, after.lines.length)
  for (let i = 0; i < max; i += 1) {
    const a = before.lines[i]
    const b = after.lines[i]
    say(t('Line {0}', [i + 1]), a ? lineText(a) : '', b ? lineText(b) : '')
  }
  say(t('Details'), before.chips.join(', '), after.chips.join(', '))
  const labels = (v: DecisionView) => v.options.map((o) => o.label).join(', ')
  say(t('Options'), labels(before), labels(after))
  return out
}

export interface DecisionReceipt {
  accion?: string
  estado?: string
  recibo?: string
  deshacer?: boolean
  ejecutar_en?: string | null
  firma?: { de?: string } | null
}

/** The state a decision's answer leaves the card in (mesa.decidir and friends). */
export function stateOf(result: DecisionReceipt | null | undefined, chosen?: DecisionOption | null): DecisionState {
  const estado = result?.estado || ''
  if (estado === 'En espera') return result?.firma ? 'firma' : 'espera'
  if (estado === 'Programada') return 'pospuesta'
  if (estado === 'Cancelada') return 'nueva'
  if (estado === 'Fallida') return 'bloqueada'
  if (estado === 'Rechazada' || chosen?.negative) return 'no'
  return 'hecha'
}

/** The door's refusal names why a card cannot be decided: changed, or settled elsewhere. */
export function refusalState(message: unknown): DecisionState | null {
  const text = str(message, 400)
  if (/cambi[oó]/i.test(text) && /tarjeta/i.test(text)) return 'cambio'
  if (/ya no espera|lo decidieron|ya se decidi/i.test(text)) return 'decidida'
  return null
}

// ── chat cards from callback rows ────────────────────────────────────────────
export interface ChatButton {
  text: string
  callback_data?: string
  url?: string
}
export interface ChatCard {
  id: string
  summary: string
  detail?: string | null
  confirm: string
  confirmLabel?: string | null
  change: string | null
  later?: string | null
  mute?: string | null
  discard?: string | null
  discardLabel?: string | null
  finding?: boolean
}
export interface ChatChoice {
  label: string
  data: string
}

// «Ver avance» on a supplier list's message: the shell draws the list's bar instead
const CATALOG_PROGRESS = /^imgq:catalog:progress:(.+)$/

// Leading pictographs only: the words carry the meaning (the emoji were a Telegram habit).
const LEADING_EMOJI = /^(?:\p{Extended_Pictographic}|[\u2600-\u27BF]|\uFE0F|\u200D|\s)+/u

/** A label without its leading emoji (the shells draw their own icons). */
export function stripEmoji(text: unknown): string {
  return String(text || '').replace(LEADING_EMOJI, '')
}

/** The «n.» line of a message and its indented lines (a card's detail). */
function numberedLine(lines: string[], n: string | undefined) {
  let at = n ? lines.findIndex((l) => l.trim().startsWith(`${n}.`)) : -1
  // a message with one card numbers nothing: its card is the text after the head
  if (at < 0 && !n) at = lines.findIndex((l, i) => /^\S/.test(l) && (lines[i + 1] ?? '').startsWith('   '))
  const more: string[] = []
  for (let i = at + 1; at >= 0 && i < lines.length; i += 1) {
    const next = lines[i] ?? ''
    if (!/^\s+\S/.test(next)) break
    more.push(next.trim())
  }
  return { line: at >= 0 ? (lines[at] ?? null) : null, more }
}

const numberOf = (text: string) => (text.match(/(\d+)\s*$/) || [])[1]

/**
 * A reply's buttons split into action cards (they change data and need a tap),
 * plain choices and the supplier list whose progress it shows. doco's action
 * buttons: `act:<card>` (one proposal, the text is its label), the run approvals
 * `agr:<run>:<pid>:a|r` (one row per proposal, its line in the reply text) and a
 * round finding: its prepared action (or the buttons it brings, or «Ya lo vi»),
 * then «Mañana» (`rda:m:`) and «No me avises» (`rda:n:`), on one card numbered
 * like its «n.» line.
 */
export function fromButtons(message: { text?: unknown; buttons?: unknown } | null | undefined): {
  cards: ChatCard[]
  choices: ChatChoice[]
  progress: string
} {
  const rows = list(message?.buttons)
  const lines = String(message?.text ?? '').split('\n')
  const cards: ChatCard[] = []
  const choices: ChatChoice[] = []
  let progress = ''
  for (const row of rows) {
    const buttons = (Array.isArray(row) ? row : [row]).filter(
      (b): b is ChatButton & { callback_data: string } =>
        Boolean(b) && typeof (b as ChatButton).callback_data === 'string',
    )
    const approve = buttons.find((b) => /^agr:.+:a$/.test(b.callback_data))
    const reject = buttons.find((b) => /^agr:.+:r$/.test(b.callback_data))
    const later = buttons.find((b) => /^rda:m:/.test(b.callback_data))
    if (later) {
      const mute = buttons.find((b) => /^rda:n:/.test(b.callback_data))
      // «Tomarla» / «Aprobar y enviar» are the round's own taps on the inbox; «Descartar» rides beside them
      const discard = buttons.find((b) => /^rda:d:/.test(b.callback_data))
      const primary =
        buttons.find((b) => !b.callback_data.startsWith('rda:') || /^rda:[ta]:/.test(b.callback_data)) ||
        buttons.find((b) => /^rda:v:/.test(b.callback_data))
      if (primary) {
        const { line: found, more } = numberedLine(lines, numberOf(primary.text))
        cards.push({
          id: primary.callback_data,
          summary: stripEmoji(found ? found.trim().replace(/^\d+\.\s*/, '') : (lines[0] ?? '')),
          detail: more.length ? stripEmoji(more.join('\n')) : null,
          confirm: primary.callback_data,
          confirmLabel: stripEmoji(primary.text.replace(/\s*\d+\s*$/, '')),
          change: null,
          later: later.callback_data,
          mute: mute?.callback_data || null,
          discard: discard?.callback_data || null,
          discardLabel: discard ? stripEmoji(discard.text.replace(/\s*\d+\s*$/, '')) : null,
          finding: true,
        })
        continue
      }
    }
    if (approve) {
      const n = numberOf(approve.text)
      const at = n ? lines.findIndex((l) => l.trim().startsWith(`${n}.`)) : -1
      const found = at >= 0 ? (lines[at] ?? null) : null
      // its indented lines are the change itself: «Llamar…» sobre … · para …
      const more: string[] = []
      for (let i = at + 1; at >= 0 && i < lines.length; i += 1) {
        const next = lines[i] ?? ''
        if (!/^\s+\S/.test(next)) break
        more.push(next.trim())
      }
      cards.push({
        id: approve.callback_data,
        summary: stripEmoji(found ? found.trim().replace(/^\d+\.\s*/, '') : approve.text),
        detail: more.length ? stripEmoji(more.join('\n')) : null,
        confirm: approve.callback_data,
        change: reject?.callback_data || null,
      })
      continue
    }
    for (const button of buttons) {
      const catalog = CATALOG_PROGRESS.exec(button.callback_data)
      if (catalog) progress = catalog[1] ?? ''
      else if (button.callback_data.startsWith('act:'))
        cards.push({
          id: button.callback_data,
          summary: stripEmoji(button.text),
          detail: null,
          confirm: button.callback_data,
          change: null,
        })
      else choices.push({ label: stripEmoji(button.text), data: button.callback_data })
    }
  }
  return { cards, choices, progress }
}

// one part of a card id as doco writes it (tarjeta._part: quote with « -_.@+()#/» safe)
const ID_SAFE = /[A-Za-z0-9_.~ \-@+()#/]/
function idPart(value: string): string {
  let out = ''
  for (const ch of value) {
    if (ID_SAFE.test(ch)) out += ch
    else for (const byte of new TextEncoder().encode(ch)) out += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`
  }
  return out
}

/** The door's card id of a run approval (`agr:<run>:<pid>:a`), so the chat can edit it in place. */
export function deckIdOf(callback: unknown): string | null {
  const m = /^agr:(.+):([^:]+):[ar]$/.exec(String(callback ?? ''))
  if (!m || !m[1] || !m[2]) return null
  return `asistente:${idPart('Asistente Agent Run')}:${idPart(m[1])}:${idPart(m[2])}`
}

/** A chat card → the compact card's view: its tap, its «No» and a finding's own taps. */
export function chatView(card: ChatCard, t: Translate = plain): DecisionView {
  const id = String(card.id ?? card.confirm ?? '')
  const confirm: DecisionOption = {
    key: 'confirm',
    label: stripEmoji(card.confirmLabel) || t('Confirm'),
    recommended: true,
    effect: 'write',
    money: false,
    needs: null,
    undo: true,
    negative: false,
    data: card.confirm,
  }
  const no: DecisionOption | null = card.change
    ? {
        key: 'no',
        label: t('No'),
        recommended: false,
        effect: 'read',
        money: false,
        needs: null,
        undo: false,
        negative: true,
        data: card.change,
      }
    : null
  const options = no ? [confirm, no] : [confirm]
  return {
    id,
    source: card.finding ? 'hallazgo' : id.startsWith('agr:') ? 'asistente' : 'accion',
    sourceLabel: card.finding ? t('Muelle noticed') : t('Muelle proposes'),
    area: '',
    requestedAt: null,
    requestedBy: '',
    title: card.summary,
    why: '',
    detail: card.detail || '',
    hero: { kind: 'none', images: [], initials: '', bars: [] },
    amount: null,
    currency: '',
    verb: confirm.label,
    chips: [],
    rule: '',
    options,
    primary: confirm,
    negative: no,
    lines: [],
    visibleLines: [],
    moreLines: 0,
    editable: [],
    confidence: null,
    snapshot: '',
    act: true,
    url: '',
    guard: null,
    later: card.later || null,
    mute: card.mute || null,
    discard: card.discard || null,
    discardLabel: stripEmoji(card.discardLabel) || '',
    finding: Boolean(card.finding),
  }
}

// ── the deck's order and filters ─────────────────────────────────────────────
export type DeckSort = 'dinero' | 'vence' | 'viejo'
export const DECK_SORTS: readonly DeckSort[] = ['dinero', 'vence', 'viejo']

/** Cards in the person's order: dinero en juego, vence primero (oldest first) or más viejo. */
export function sortCards<T extends { amount: number | null; requestedAt: string | null }>(cards: T[], sort: DeckSort): T[] {
  const when = (c: T) => (c.requestedAt ? Date.parse(c.requestedAt.replace(' ', 'T')) || 0 : 0)
  const out = [...cards]
  if (sort === 'dinero') out.sort((a, b) => Math.abs(b.amount ?? 0) - Math.abs(a.amount ?? 0) || when(a) - when(b))
  else if (sort === 'viejo') out.sort((a, b) => when(a) - when(b))
  // «vence primero»: the door's own order (urgent first, then the oldest), kept as it came
  return out
}

/** «3 de 18»: the card on screen and how many the deck holds. */
export function positionText(index: number, total: number, t: Translate = plain): string {
  if (!total) return ''
  return t('{0} of {1}', [Math.min(index + 1, total), total])
}
