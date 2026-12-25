// How the links a deal's customer was sent go (a quote's page to sign, a charge): one
// read for every link on screen, asked again when the deal's money or signature moves.
import { reactive } from 'vue'
import { call } from 'frappe-ui'

const LINK = /\/(?:f|pagar)\/([0-9a-f]{64})(?![0-9a-z])/i
const MAX = 40
/** Provided by a thread: the CRM Deal its messages are with, or ''. */
export const CHAT_DEAL = Symbol('chat-deal')

const known = reactive(new Map()) // link → what the server says of it
const onScreen = new Map() // deal → Map(link → how many bubbles show it)
const waiting = new Set() // deals to read in this tick

/** The customer link a message carries, or ''. */
export function linkIn(text) {
  return LINK.exec(String(text || ''))?.[1]?.toLowerCase() || ''
}

export const progressOf = (link) => known.get(link) || null

async function read(deal) {
  waiting.delete(deal)
  const links = [...(onScreen.get(deal)?.keys() || [])].slice(-MAX)
  if (!links.length) return
  try {
    const out = await call('doco.docoutils.cobro.api.seguimiento', {
      deal,
      links: JSON.stringify(links),
    })
    for (const link of links) {
      const row = out?.enlaces?.[link]
      if (row) known.set(link, row)
    }
  } catch {
    // a site without it, or who may not read the deal's papers: the message stays as it is
  }
}

export function refreshLinks(deal) {
  if (!onScreen.has(deal) || waiting.has(deal)) return
  waiting.add(deal)
  setTimeout(() => read(deal), 60)
}

/** Follow a link while its bubble is on screen; returns the way to stop. */
export function followLink(deal, link) {
  const links = onScreen.get(deal) || new Map()
  onScreen.set(deal, links)
  links.set(link, (links.get(link) || 0) + 1)
  if (!known.has(link)) refreshLinks(deal)
  return () => {
    const left = links.get(link) - 1
    if (left > 0) links.set(link, left)
    else links.delete(link)
    if (!links.size) onScreen.delete(deal)
  }
}

/**
 * What a link's facts say in the thread: `{ steps: [{ key, label }], said, tone }`.
 * The steps are what the customer did; `said` is the last thing worth a sentence.
 */
export function progressWords(row) {
  if (!row?.hechos) return null
  const STEPS = {
    abrio: () => __('Abrió'),
    firmo: () => __('Firmó'),
    pago: () => (row.pagado ? __('Pagó {0}', [row.pagado]) : __('Pagó')),
    abono: () =>
      row.pagado
        ? __('Abonó {0}, faltan {1}', [row.pagado, row.falta])
        : __('Abonó una parte'),
  }
  const SAID = {
    sin_abrir: [__('Sin abrir'), ''],
    comprobante: [__('Mandó su comprobante, está en revisión'), 'wait'],
    rechazado: [__('Su comprobante no coincidió'), 'bad'],
    repetido: [__('Mandó un comprobante que ya tenían'), 'bad'],
    no_acepto: [__('No aceptó la cotización'), 'bad'],
    vencio: [__('El enlace venció'), 'bad'],
    cancelado: [__('Enlace cancelado'), ''],
    cambio: [__('La cotización cambió: mándale la nueva'), 'bad'],
    respondio: [__('Ya respondió en la tienda'), ''],
  }
  const steps = row.hechos
    .filter((k) => STEPS[k])
    .map((key) => ({ key, label: STEPS[key]() }))
  const last = row.hechos.findLast((k) => SAID[k])
  return {
    steps,
    said: last ? SAID[last][0] : '',
    tone: last ? SAID[last][1] : '',
  }
}
