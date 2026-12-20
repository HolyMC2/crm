import { reactive } from 'vue'
import { toast } from 'frappe-ui'
import {
  comprasApi,
  outcomeUnknown,
  problemOf,
  requestId,
} from '@/composables/useCompras'
import { sendUntilAnswered } from '@/composables/useTapWrites'

// Compras › En línea: what the business bought through Mercado Pago and Mercado
// Libre (mercadopago_connector brings each purchase in). The screen registers
// them with the same cards the assistant proposes (doco.workspaces.compras_en_linea),
// so a tap and a chat request follow one rule set and share «Deshacer».

const SERVICE = 'doco.workspaces.compras_en_linea'

export function enLineaApi(method, args = {}) {
  return comprasApi(`${SERVICE}.${method}`, args)
}

function tr(message, replace, context = null) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

// `value` is the server's state; `label` the scope (context EnLinea).
export const STATES = Object.freeze([
  { value: 'todas', label: 'All' },
  { value: 'por_revisar', label: 'To register', key: 'por revisar' },
  // its bill is made (a draft): it is confirmed when the goods arrive
  { value: 'por_recibir', label: 'To receive', key: 'por recibir' },
  { value: 'registradas', label: 'Registered', key: 'registrada' },
  { value: 'apartadas', label: 'Set aside', key: 'apartada' },
])

export function normalizeState(value) {
  return STATES.some((s) => s.value === value) ? value : 'por_revisar'
}

export function stateTitle(value) {
  return (
    {
      todas: tr('Online purchases', null, 'EnLinea'),
      por_revisar: tr('Online purchases to register', null, 'EnLinea'),
      por_recibir: tr('Online purchases to receive', null, 'EnLinea'),
      registradas: tr('Registered online purchases', null, 'EnLinea'),
      apartadas: tr('Online purchases set aside', null, 'EnLinea'),
    }[value] || tr('Online purchases', null, 'EnLinea')
  )
}

// A row's state as the server words it («por revisar», «por recibir»,
// «registrada», «apartada»).
export function stateChip(estado) {
  return (
    {
      'por revisar': {
        label: tr('To register', null, 'EnLinea'),
        tone: 'warning',
      },
      'por recibir': {
        label: tr('To receive', null, 'EnLinea'),
        tone: 'info',
      },
      registrada: { label: tr('Registered', null, 'EnLinea'), tone: 'success' },
      apartada: { label: tr('Set aside', null, 'EnLinea'), tone: 'neutral' },
    }[estado] || { label: estado || '', tone: 'neutral' }
  )
}

// What the purchase is: its lines' titles, else what Mercado Pago called it.
export function purchaseTitle(row) {
  const lines = row?.articulos || []
  if (lines.length) return lines.map((l) => l.titulo).join('; ')
  return row?.concepto || row?.tipo || ''
}

export function purchaseSubtitle(row) {
  return [row?.vendedor, row?.fecha ? String(row.fecha).slice(0, 10) : '']
    .filter(Boolean)
    .join(', ')
}

// The card a tap would apply, then the same card applied with one request id
// (a retry after a lost answer reuses it).
export async function previewCard(tool, args) {
  return enLineaApi('preview', { tool, args })
}
export async function applyCard(tool, args, rid = requestId()) {
  return enLineaApi('apply', { tool, args, request_id: rid })
}
export async function undoAction(action) {
  return enLineaApi('undo', { action })
}

// A card applied with its request id goes again as it was while its answer is
// lost: the server answers a repeated id with the receipt it made.
const LOST_WAITS = [1500, 3000, 6000]
export function applyUntilAnswered(tool, args, rid) {
  return sendUntilAnswered(() => applyCard(tool, args, rid), {
    lost: outcomeUnknown,
    waits: LOST_WAITS,
  })
}

// «Traer compras»: the sheet closes at the tap and the list says what it is
// bringing while the card asks Mercado Libre behind; it outlives the page, so
// coming back still shows it. A refusal is said once: on the list while it is
// open, else as a toast. state: '' | 'trayendo' | 'listo' | 'rechazado'.
export const pull = reactive({
  state: '',
  dias: 7,
  rid: '',
  receipt: '',
  problem: '',
  runs: 0,
  // the list is on screen: it says how the pull went itself
  shown: false,
})
const PULL = 'traer_compras_mercado_libre'

/** Bring the last `dias` days with this request id; one pull at a time. */
export function startPull(dias, rid = requestId()) {
  if (pull.state === 'trayendo') return null
  const run = ++pull.runs
  Object.assign(pull, {
    state: 'trayendo',
    dias,
    rid,
    receipt: '',
    problem: '',
  })
  return applyUntilAnswered(PULL, { dias }, rid).then(
    (result) => {
      if (run !== pull.runs) return result
      pull.state = 'listo'
      pull.receipt = result?.receipt || ''
      toast.success(pull.receipt || tr('Purchases brought in', null, 'EnLinea'))
      return result
    },
    (error) => {
      if (run !== pull.runs) return null
      pull.problem = problemOf(error).detail
      pull.state = pull.shown ? 'rechazado' : ''
      if (!pull.shown) toast.error(pull.problem)
      return null
    },
  )
}

/** «Volver a intentar» after a refusal: a new request, the same days. */
export function retryPull() {
  return startPull(pull.dias)
}

/** A pull that ended (brought, or refused and said) leaves the list. */
export function clearPull() {
  if (pull.state !== 'trayendo') pull.state = ''
}

// A card line the server refused carries its reason.
export function lineError(line) {
  return line?.error || ''
}
export function acceptableCount(lines) {
  return (lines || []).filter((l) => !l.error).length
}

// The shop purchase card's arguments from the form (registrar_compra_en_linea).
// Each line names its own repairs: the card puts a purchase-wide repair only
// on a one-line purchase, so a cart's parts would lose theirs.
export function shopArgs(purchase, form) {
  return {
    compra_mp: purchase.compra_mp,
    tienda: purchase.tienda,
    almacen: form.almacen || undefined,
    lineas: form.lineas.map((l) => {
      const line = l.articulo
        ? {
            articulo: l.articulo,
            descripcion: l.descripcion,
            cantidad: l.cantidad,
            precio: l.precio,
          }
        : {
            descripcion: l.descripcion,
            nombre: l.nombre,
            grupo: l.grupo || undefined,
            cantidad: l.cantidad,
            precio: l.precio,
          }
      const repairs = (l.reparaciones || []).map((r) => r.value)
      return repairs.length ? { ...line, reparaciones: repairs } : line
    }),
    tratos: form.tratos.map((t) => t.value),
    sin_seguimiento: true,
  }
}

// A repair the reading names, as a chip: {value: RO-…, label: device · customer}.
export function repairOption(r) {
  return { value: r.orden, label: r.equipo || r.orden, hint: r.estado || '' }
}

// The form a reading starts from: each line takes its catalog match, else the
// name and group a new item gets, and the open repair of its device when the
// reading found exactly one (the others it may be for stay as suggestions).
export function formFrom(reading) {
  return {
    almacen: '',
    almacenLabel: '',
    lineas: (reading?.articulos || []).map((a) => ({
      descripcion: a.nombre,
      cantidad: a.cantidad || 1,
      precio: a.precio || 0,
      articulo: a.catalogo?.articulo || '',
      articuloLabel: a.catalogo?.nombre || '',
      nombre: a.nuevo?.nombre || a.nombre,
      grupo: a.nuevo?.grupo || '',
      reparaciones: a.reparacion ? [repairOption(a.reparacion)] : [],
      posibles: (a.reparaciones_posibles || []).map(repairOption),
    })),
    tratos: [],
  }
}

// The suggested repairs a line does not hold yet.
export function suggestionsFor(line) {
  const picked = new Set((line?.reparaciones || []).map((r) => r.value))
  return (line?.posibles || []).filter((r) => !picked.has(r.value))
}
