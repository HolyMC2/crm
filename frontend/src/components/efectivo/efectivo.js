import { errorText as sentenceOf } from '@/utils/errorText'
import { call } from 'frappe-ui'
import { floorRoute } from '@/documentos/registry'
import {
  dayDiff,
  formatDate,
  formatMoney,
  formatTime,
  parseServerDate,
} from '@/utils/display'
import { tenantCurrency } from '@/utils/tenantFormat'

// Efectivo (Shell-S14): POS Awesome's cash custody in the shell. Reads come
// from posawesome's shell read (api/cash_custody/shell.py); every step is the
// custody command POS itself sends, with its own guards, scope and request ID.
const POSA = 'posawesome.posawesome.api'
const READ = `${POSA}.cash_custody.shell`

/** Every safe the worker sees, or only `safes` (the read after a run of steps: those safes, the authorizations, no cajas). */
export const homeRead = (safes) =>
  call(`${READ}.home`, {
    history_limit: 20,
    ...(safes ? { safes: JSON.stringify(safes) } : {}),
  })
export const bagRead = (name) => call(`${READ}.bag`, { name })

// One safe's settings sheet (posawesome safe_settings_api): the bags at closing
// and the bank trip, read and saved together.
const SAFE_SETTINGS = `${POSA}.cash_custody.safe_settings_api`
export const safeSettingsRead = (safe) =>
  call(`${SAFE_SETTINGS}.view`, { safe })
export const safeSettingsSave = (safe, { plan, trip, drop }) =>
  call(`${SAFE_SETTINGS}.save`, {
    safe,
    ...(plan
      ? {
          bag_plan: JSON.stringify({
            on: plan.on ? 1 : 0,
            float_mix: plan.floatMix,
            change_target: plan.changeTarget,
            bank_from: plan.bankFrom,
          }),
        }
      : {}),
    ...(trip
      ? {
          bank_trip: JSON.stringify({
            on: trip.on ? 1 : 0,
            amount: trip.amount || 0,
            days: trip.days || 0,
          }),
        }
      : {}),
    ...(drop
      ? {
          drop: JSON.stringify({
            on: drop.on ? 1 : 0,
            drawer_limit: drop.limit || 0,
          }),
        }
      : {}),
  })

/** A request ID the custody server accepts (16–80 letters, digits, - and _). */
export function newRequestId() {
  const bytes = new Uint8Array(12)
  globalThis.crypto?.getRandomValues?.(bytes)
  const tail = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
    '',
  )
  return `shell-${Date.now().toString(36)}-${tail}`
}

/** One instruction keeps its request ID until the server answers it: a retry after a lost answer replays the committed result instead of moving the cash twice. */
export function oneInstruction() {
  let id = ''
  return {
    get id() {
      if (!id) id = newRequestId()
      return id
    },
    async send(fn) {
      try {
        const result = await fn(this.id)
        id = ''
        return result
      } catch (error) {
        if (answered(error)) id = ''
        throw error
      }
    },
    reset() {
      id = ''
    },
  }
}

/** The server answered the instruction (a refusal included); otherwise the answer was lost on the way. */
export function answered(error) {
  const status = Number(error?.status) || 0
  return Boolean(
    error?.messages?.length ||
      error?.exc_type ||
      (status >= 400 && status < 500),
  )
}

/** The safe a custody command names: a store safe by name, a register's own safe by its profile. */
function target(safe) {
  return safe.store ? { safe: safe.safe } : { pos_profile: safe.pos_profile }
}

/** `service.command`: prepare, verify, unpack, dispatch, confirm_bank, return_bank, count_safe, review, transfer_safe, fund. */
export function custody(action, safe, payload, requestId) {
  return call(`${POSA}.cash_custody.service.command`, {
    action,
    payload: JSON.stringify({
      ...target(safe),
      ...payload,
      request_id: requestId,
    }),
  })
}

/** `batch.command`: one custody action on several bags of one safe. */
export function custodyBatch(action, safe, payload, requestId) {
  return call(`${POSA}.cash_custody.batch.command`, {
    action,
    payload: JSON.stringify({
      ...target(safe),
      ...payload,
      request_id: requestId,
    }),
  })
}

export const assignRequest = (request, requestId) =>
  call(`${POSA}.cash_transfer.requests.assign`, {
    request_id: requestId,
    request: request.name,
    expected_revision: request.revision,
    source_kind: 'Safe',
  })
export const declineRequest = (request, reason, requestId) =>
  call(`${POSA}.cash_transfer.requests.decline`, {
    request_id: requestId,
    request: request.name,
    expected_revision: request.revision,
    reason,
  })

/** A safe-sourced transfer: seal what leaves the safe, then hand it over. */
export const prepareTransfer = (transfer, count, requestId) =>
  call(`${POSA}.cash_transfer.transfers.prepare`, {
    request_id: requestId,
    transfer: transfer.name,
    expected_revision: transfer.revision,
    count: JSON.stringify(minorCount(count)),
  })
export const dispatchTransfer = (transfer, count, requestId) =>
  call(`${POSA}.cash_transfer.transfers.dispatch`, {
    request_id: requestId,
    transfer: transfer.name,
    expected_revision: transfer.revision,
    count: JSON.stringify(minorCount(count)),
  })
export const cancelTransfer = (transfer, reason, requestId) =>
  call(`${POSA}.cash_transfer.transfers.cancel`, {
    request_id: requestId,
    transfer: transfer.name,
    expected_revision: transfer.revision,
    reason,
  })

/** One-hour, one-use authorization; the password goes to the server and nowhere else. */
export const authorizePosting = (row, reason, password) =>
  call(`${POSA}.cash_resources.authorize_posting`, {
    document_type: row.document_type,
    document_name: row.document_name,
    event: row.event,
    reason,
    password,
  })

/** Accounts a custodian may bring outside money from («Ingresar efectivo»). */
export const fundSources = (safe) =>
  call(`${POSA}.cash_custody.service.fund_sources`, target(safe))

/** A bag's handover sheet (`slip`) or the tag that travels on it (`label`), printed from a window opened on the tap so the browser does not block it. */
export const printEvidence = (doctype, name, layout = 'slip') =>
  printWindow(() =>
    call(`${POSA}.cash_custody.printing.evidence`, { doctype, name, layout }),
  )

/** The tags of several bags on one sheet (`printing.bag_labels`, up to 50). */
export const printLabels = (names) =>
  printWindow(() =>
    call(`${POSA}.cash_custody.printing.bag_labels`, {
      names: JSON.stringify(names),
    }),
  )

async function printWindow(fetchHtml) {
  const popup = window.open('', '_blank')
  if (!popup)
    throw new Error(
      'Permite las ventanas emergentes de este sitio para imprimir.',
    )
  try {
    const html = await fetchHtml()
    popup.opener = null
    popup.document.open()
    popup.document.write(html)
    popup.document.close()
    popup.focus()
    popup.print()
  } catch (error) {
    popup.close()
    throw error
  }
}

export const listPhotos = (doctype, name) =>
  call(`${POSA}.cash_custody.photos.list_photos`, { doctype, name })
export const uploadPhoto = (doctype, name, content) =>
  call(`${POSA}.cash_custody.photos.upload_photo`, { doctype, name, content })

// Faces in hundredths, bills then coins: how a cashier counts. Cash custody
// counts in two decimals, so a currency is listed in hundredths even where its
// smallest coin is a whole unit. A currency without its own row counts on the
// 1-2-5 ladder most of them print.
const LADDER = [
  100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50,
]
const hundredths = (units) => units.map((unit) => Math.round(unit * 100))
const FACES = {
  USD: [10000, 5000, 2000, 1000, 500, 100, 25, 10, 5, 1],
  BRL: hundredths([200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.25, 0.1, 0.05]),
  CAD: hundredths([100, 50, 20, 10, 5, 2, 1, 0.25, 0.1, 0.05]),
  COP: hundredths([
    100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50,
  ]),
  CRC: hundredths([20000, 10000, 5000, 2000, 1000, 500, 100, 50, 25, 10, 5]),
  DOP: hundredths([2000, 1000, 500, 200, 100, 50, 25, 10, 5, 1]),
  EUR: hundredths([
    500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01,
  ]),
  GTQ: hundredths([200, 100, 50, 20, 10, 5, 1, 0.5, 0.25, 0.1, 0.05]),
  HNL: hundredths([500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1]),
  PEN: hundredths([200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1]),
  UYU: hundredths([2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1]),
}
export const facesFor = (currency) =>
  FACES[String(currency || '').toUpperCase()] || LADDER

/** rows: {face (centavos): quantity} → total in centavos (integers only). */
export function totalMinor(rows) {
  let total = 0
  for (const [face, quantity] of Object.entries(rows || {})) {
    const q = Number(quantity)
    if (Number.isInteger(q) && q > 0) total += Number(face) * q
  }
  return total
}

/** The custody count (`model.count`): faces in major units. */
export function custodyCount(rows) {
  return {
    source: 'denominations',
    denominations: Object.entries(rows || {})
      .filter(([, q]) => Number(q) > 0)
      .map(([face, quantity]) => ({
        value: Number(face) / 100,
        quantity: Number(quantity),
      })),
  }
}

/** The transfer count (`cash_transfer`): faces in minor units, as strings. */
export function minorCount(rows) {
  return {
    source: 'denominations',
    denominations: Object.entries(rows || {})
      .filter(([, q]) => Number(q) > 0)
      .map(([face, quantity]) => ({
        value_minor: String(face),
        quantity: Number(quantity),
      })),
  }
}

export const fromMinor = (minor) => (Number(minor) || 0) / 100

/** The amount in the safe's currency; without one, the number alone. */
export function money(amount, currency) {
  if (amount === null || amount === undefined || amount === '') return '—'
  const n = Number(amount) || 0
  const text = formatMoney(Math.abs(n), currency)
  return n < 0 ? `−${text}` : text
}

/** A bill or coin (minor units) in the safe's currency: «$500», «$0.50»; whole faces without decimals. */
export function faceLabel(face, currency) {
  const amount = (Number(face) || 0) / 100
  const whole = Number.isInteger(amount)
  const digits = {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }
  try {
    return new Intl.NumberFormat(
      globalThis.window?.lang || undefined,
      currency
        ? {
            style: 'currency',
            currency,
            currencyDisplay: 'narrowSymbol',
            ...digits,
          }
        : digits,
    ).format(amount)
  } catch {
    return new Intl.NumberFormat(undefined, digits).format(amount)
  }
}

export const BAG_STATES = {
  Unverified: { label: 'Sellada, falta verificar', tone: 'warning' },
  Available: { label: 'Sellada y verificada', tone: 'neutral' },
  Disputed: { label: 'Con diferencia', tone: 'danger' },
  'In Transit': { label: 'En camino al banco', tone: 'info' },
  Deposited: { label: 'Depositada', tone: 'neutral' },
  Issued: { label: 'Entregada a una caja', tone: 'neutral' },
  Unpacked: { label: 'Regresó a la caja fuerte', tone: 'neutral' },
  Transferred: { label: 'Salió completa', tone: 'neutral' },
}
export const bagState = (state) =>
  BAG_STATES[state] || { label: state || '', tone: 'neutral' }

export const PURPOSE = {
  Float: 'Fondo para una caja',
  Takings: 'Recaudación',
  Change: 'Cambio para la caja fuerte',
}
/** Where a bag's road ends, for the purposes that define one: the bag's stepper draws it as its last, still open step. */
export const PURPOSE_END = {
  Float: 'La recibe su caja',
  Takings: 'Depositada en el banco',
}

/** First name of a person, never an email. */
export function who(user, people = {}) {
  if (!user) return ''
  return people[user] || String(user).split('@')[0]
}

/** «Jenni» of «Jenni Corona»: a row names the cashier, the page the whole name. */
const firstName = (name) => String(name || '').split(/\s+/)[0]

/** «7 ventas», «1 venta», «sin ventas». */
export const salesWord = (n) =>
  n === 1 ? '1 venta' : n ? `${n} ventas` : 'sin ventas'

/** When a turn ran: «mar 3 nov, 09:28–15:01», «ayer, 15:05–19:49»; across midnight «jue 5 nov 22:00 – vie 6 nov 02:10»; still open «abierto desde hoy 09:26». */
export function shiftWhen(shift, { now = new Date() } = {}) {
  const begin = parseServerDate(shift?.opened)
  if (!begin) return ''
  const day = formatDate(begin, { now, weekday: true })
  const start = formatTime(begin)
  const end = parseServerDate(shift.closed)
  if (!end) return `abierto desde ${day} ${start}`
  if (dayDiff(end, begin))
    return `${day} ${start} – ${formatDate(end, { now, weekday: true })} ${formatTime(end)}`
  return `${day}, ${start}–${formatTime(end)}`
}

/** The turn a bag or a count came from, in a row: «Corte de Teresa · vie 6 nov, 15:05–19:49 · 7 ventas», or «Turno de Jenni · abierto desde hoy 09:26» while it runs. */
export function shiftLine(shift, people = {}, { now, sales = true } = {}) {
  if (!shift) return ''
  const name = firstName(who(shift.cashier, people))
  return [
    `${shift.closing ? 'Corte' : 'Turno'} de ${name}`,
    shiftWhen(shift, { now }),
    shift.closing && sales ? salesWord(shift.sales) : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The same turn where a bag or a difference is worked on: {title, line, note, to}. */
export function shiftSource(
  shift,
  people = {},
  {
    currency = tenantCurrency(),
    now,
    link = false,
    note = '',
    noteBy = '',
  } = {},
) {
  if (!shift) return null
  const sold = !shift.closing
    ? ''
    : shift.total === null || shift.total === undefined
      ? salesWord(shift.sales)
      : `${salesWord(shift.sales)} por ${money(shift.total, currency)}`
  return {
    title: `${shift.closing ? 'Corte' : 'Turno'} de ${who(shift.cashier, people)}`,
    line: [shiftWhen(shift, { now }), sold, shift.caja]
      .filter(Boolean)
      .join(' · '),
    note: note
      ? `${noteBy ? `Nota de ${firstName(who(noteBy, people))}` : 'Nota'}: «${note}»`
      : '',
    to: !link
      ? null
      : shift.closing
        ? floorRoute('POS Closing Shift', shift.closing)
        : shift.shift
          ? floorRoute('POS Opening Shift', shift.shift)
          : null,
  }
}

/** «La tiene Karla, rumbo al banco»: who answers for the cash right now. */
export function holderText(bag, people = {}) {
  const h = bag?.holder || {}
  const name = who(h.user, people)
  switch (h.kind) {
    case 'safe':
      return name ? `En la caja fuerte · responde ${name}` : 'En la caja fuerte'
    case 'carrier':
      return name ? `La lleva ${name} al banco` : 'Rumbo al banco'
    case 'bank':
      return bag.deposit_reference
        ? `En el banco · ficha ${bag.deposit_reference}`
        : 'En el banco'
    case 'drawer':
      return name ? `En la caja de ${name}` : 'En una caja'
    case 'loose':
      return 'Suelta en la caja fuerte'
    case 'offsite':
      return name
        ? `Fuera de la tienda · la envió ${name}`
        : 'Fuera de la tienda'
    default:
      return ''
  }
}

/** The next step of a bag for this worker: {action, label} or a guard {reason}. */
export function bagStep(bag, safe, me) {
  const can = safe?.can || {}
  switch (bag?.state) {
    case 'Unverified':
      if (!can.verify)
        return { reason: 'La verifica quien cuida la caja fuerte.' }
      // The owner (can.self_review) verifies their own bag; anyone else asks a second person.
      if (bag.prepared_by === me && !can.self_review)
        return {
          reason:
            'Tú la sellaste: otra persona la cuenta y la verifica. Pídeselo a quien cuida la caja fuerte contigo.',
        }
      return { action: 'verify', label: 'Contar y verificar' }
    case 'Available':
      if (can.dispatch) return { action: 'dispatch', label: 'Llevar al banco' }
      if (bag.purpose === 'Float')
        return {
          reason: 'El fondo espera a que su caja lo reciba en el POS.',
        }
      return { reason: 'La lleva al banco quien tiene ese encargo.' }
    case 'In Transit':
      if (can.confirm_bank)
        return { action: 'confirm_bank', label: 'Registrar el depósito' }
      return {
        reason:
          'El depósito lo registra quien revisa las cuentas, con la ficha del banco.',
      }
    case 'Disputed':
      if (!can.review)
        return {
          reason: 'La diferencia la resuelve quien revisa las cuentas.',
        }
      return { action: 'review', label: 'Resolver la diferencia' }
    default:
      return null
  }
}

/** What the worker may do with the selected bags of one safe, in the order the bar offers it: [{key, label, icon, bags, danger?}]. */
export function bulkActions(bags, safe, me) {
  const can = safe?.can || {}
  const where = (...states) => bags.filter((b) => states.includes(b.state))
  // As bagStep: the owner verifies their own bag; anyone else asks a second person.
  const countable = where('Unverified').filter(
    (b) => b.prepared_by !== me || can.self_review,
  )
  const available = where('Available')
  const transit = where('In Transit')
  return [
    can.verify_together &&
      countable.length > 1 && {
        key: 'verify_together',
        label: 'Contar juntas',
        icon: 'lucide-calculator',
        bags: countable,
      },
    can.verify && {
      key: 'verify_each',
      label: 'Contar una por una',
      icon: 'lucide-list-checks',
      bags: countable,
    },
    can.deposit && {
      key: 'deposit',
      label: 'Depositar con la ficha',
      icon: 'lucide-receipt',
      bags: available,
    },
    can.dispatch && {
      key: 'dispatch',
      label: 'Llevar al banco',
      icon: 'lucide-building-2',
      bags: available,
    },
    can.confirm_bank && {
      key: 'confirm_bank',
      label: 'Registrar el depósito',
      icon: 'lucide-receipt',
      bags: transit,
    },
    can.confirm_bank && {
      key: 'return_bank',
      label: 'Regresaron sin depositar',
      icon: 'lucide-undo-2',
      bags: transit,
    },
    can.transfer_safe && {
      key: 'transfer_safe',
      label: 'Sacar de la tienda',
      icon: 'lucide-truck',
      bags: where('Available', 'Unverified'),
    },
    can.unpack && {
      key: 'unpack',
      label: 'Abrir las bolsas',
      icon: 'lucide-package-open',
      bags: available,
      danger: true,
    },
    {
      key: 'labels',
      label: 'Imprimir etiquetas',
      icon: 'lucide-printer',
      bags,
    },
  ].filter((row) => row && row.bags.length)
}

/** «3 bolsas» */
export const bagsWord = (n) => (n === 1 ? '1 bolsa' : `${n} bolsas`)

/** The sum of some bags, in centavos so ten bags never drift. */
export const bagsTotal = (bags) =>
  bags.reduce((n, b) => n + Math.round((Number(b.amount) || 0) * 100), 0) / 100

/** Where the safe's money sits, in the order it moves: loose, sealed and waiting for a second count, ready, with a difference, on its way to the bank. `view` is the bag chip (home.js BAG_CHIPS) a part opens. */
export const CASH_PARTS = [
  { key: 'loose', label: 'Suelto', dot: 'bg-surface-gray-6' },
  {
    key: 'Unverified',
    label: 'Por verificar',
    dot: 'bg-surface-amber-7',
    view: 'unverified',
  },
  {
    key: 'Available',
    label: 'Listas',
    dot: 'bg-surface-green-7',
    view: 'ready',
  },
  {
    key: 'Disputed',
    label: 'Con diferencia',
    dot: 'bg-surface-red-7',
    view: 'diff',
  },
  {
    key: 'In Transit',
    label: 'En camino',
    dot: 'bg-surface-blue-7',
    view: 'transit',
  },
]

/** The dot on a bag's icon: its state's colour, grey once it left the safe's hands. */
export const stateDot = (state) =>
  (CASH_PARTS.find((p) => p.key === state) || CASH_PARTS[0]).dot

/** The cash map of the safes a worker sees: their balance and its parts, or null when no balance is theirs to see or the safes keep different currencies. */
export function cashMap(safes) {
  const shown = safes.filter(
    (s) => s.balance !== null && s.balance !== undefined,
  )
  if (!shown.length) return null
  const currency = shown[0].currency
  if (shown.some((s) => s.currency !== currency)) return null
  const ledger = (key) =>
    shown.reduce((n, s) => n + Math.round((Number(s[key]) || 0) * 100), 0) / 100
  const bags = shown.flatMap((s) => s.bags || [])
  const parts = CASH_PARTS.map((part) => {
    if (part.key === 'loose')
      return { ...part, amount: ledger('loose_balance'), count: null }
    const mine = bags.filter((b) => b.state === part.key)
    const amount =
      part.key === 'In Transit' ? ledger('in_transit') : bagsTotal(mine)
    return { ...part, amount, count: mine.length }
  }).filter((part) => part.key === 'loose' || part.count || part.amount)
  return {
    label: shown.length === 1 ? `En ${shown[0].title}` : 'En tus cajas fuertes',
    currency,
    balance: ledger('balance'),
    parts,
  }
}

/** The bar's segments: each part's share of the cash and where it starts. */
export function cashSegments(parts) {
  const total = parts.reduce((n, p) => n + Math.max(0, p.amount), 0)
  let start = 0
  return parts.map((part) => {
    const share = total ? Math.max(0, part.amount) / total : 0
    const segment = { key: part.key, dot: part.dot, start, share }
    start += share
    return segment
  })
}

/** The server's own sentence for a failed call, never a traceback; '' when it gave none (a bare 413 or 5xx). */
export function serverSentence(error) {
  const message = sentenceOf(error)
  if (!message || /Traceback|Error \d{3}|^[A-Z][a-zA-Z]+Error/.test(message))
    return ''
  return message
}

/** The worker's sentence for a failed custody call. */
export function errorText(error) {
  return (
    serverSentence(error) ||
    'Revisa tu conexión e inténtalo de nuevo. Si ya contaste el efectivo, no lo vuelvas a mover: reintenta y el sistema no lo registra dos veces.'
  )
}

export const WAITING_LABELS = {
  verify: 'Contar y verificar',
  dispatch: 'Llevar al banco',
  confirm_bank: 'Registrar el depósito',
  review: 'Resolver la diferencia',
  assign: 'Cambio que pide una caja',
  prepare: 'Preparar traslado',
  dispatch_transfer: 'Entregar traslado',
}
