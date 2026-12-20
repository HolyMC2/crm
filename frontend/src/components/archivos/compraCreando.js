import { reactive } from 'vue'
import { toast } from 'frappe-ui'
import {
  archivosApi,
  isBrowseView,
  normalizeView,
  problem,
  safeReturn,
} from '@/composables/useArchivos'
import { answerLost, CARD, forgetCards } from './archivoWrites'

// «Crear compra desde este CFDI» at the tap: the page in between («Creando la
// compra…») paints from the CFDI card, the create runs once per CFDI (a second
// tap joins it; a resent one finds the purchase its first try made), and the
// purchase page takes its place in the history. A tap from anywhere else
// (Explorar's file pane) opens the document in the Bandeja for it. A refusal, or
// a step the purchase still needs, goes back to the document; with the worker
// elsewhere (another document, another page) a toast says it.

const FISCAL = 'doco.docoutils.documents.fiscal'
const tr = (text, replace, context) =>
  globalThis.window?.__ ? globalThis.window.__(text, replace, context) : text

// CFDI UUID → its purchase being created, or what the document must show
export const compras = reactive(new Map())

export function compraFor(uuid) {
  return (uuid && compras.get(uuid)) || null
}

/** True when `route` shows `document` in the Bandeja, where «Creando la compra…» takes the card's place. */
function inBandeja(route, document) {
  return (
    route.name === 'Archivos' &&
    route.query.document === document &&
    !isBrowseView(normalizeView(route.query.view))
  )
}

/** The purchase page, in the SPA, for a server's `/crm/…` address. */
function inApp(url) {
  const safe = safeReturn(url || '')
  return safe && safe.startsWith('/crm/') ? safe.slice(4) : ''
}

/**
 * Starts the purchase of one CFDI (or returns the one running).
 *   document     the Archivos document of the CFDI
 *   draft        what the card holds: { issuer, rfc, total, currency, lines }
 *   expected()   the document's version when the create's turn comes
 *   keep(v)      a version read after a lost answer, for the next try
 *   before       a write of the document to wait for first
 *   supplier     add the CFDI's issuer as a supplier first
 *   fallback(n)  the purchase page when the answer names no address
 *   router       the SPA's router
 */
export function startPurchase({
  uuid,
  document,
  draft,
  expected,
  keep = () => {},
  before = null,
  supplier = false,
  fallback = () => '',
  router,
}) {
  const company = String(router.currentRoute.value.query.company || '')
  // The document in the Bandeja (with the company of the tap, when one was chosen).
  const bandeja = (extra = {}) => ({
    name: 'Archivos',
    query: { ...(company ? { company } : {}), document, ...extra },
  })
  const show = () => {
    const route = router.currentRoute.value
    return router
      .push(
        inBandeja(route, document)
          ? { query: { ...route.query, compra: uuid } }
          : bandeja({ compra: uuid }),
      )
      .catch(() => {})
  }
  const running = compras.get(uuid)
  if (running?.state === 'creating') {
    // A second tap joins the first: its page in between shows again.
    show()
    return running
  }
  const entry = reactive({
    uuid,
    document,
    draft,
    state: 'creating',
    result: null,
    problem: null,
    // a run that added the supplier changed the card
    supplier,
    // the card as read after a lost answer
    card: null,
  })
  compras.set(uuid, entry)
  // The page in between opens at the tap; the answer waits for it to show.
  const shown = show()
  const at = (compra) => {
    const route = router.currentRoute.value
    return inBandeja(route, document) && (route.query.compra || '') === compra
  }
  const here = () => at(uuid)
  const toDocument = () => {
    const query = { ...router.currentRoute.value.query }
    delete query.compra
    return router.replace({ query }).catch(() => {})
  }
  const opened = (url) => {
    compras.delete(uuid)
    entry.state = 'done'
    if (here()) return router.replace(url)
    toast.success(tr('Purchase created'), {
      duration: 8000,
      action: {
        label: tr('Open', null, 'Open a record'),
        onClick: () => router.push(url),
      },
    })
  }
  // The document's card shows the step or the reason, in view: it takes them
  // once the page in between has left and the card shows again.
  const stopped = async (state) => {
    if (here()) await toDocument()
    else if (!at('')) {
      const message =
        state === 'step'
          ? tr('The purchase needs one more step')
          : entry.problem?.message
      toast.error(message, {
        duration: 8000,
        action: {
          label: tr('Open', null, 'Open a record'),
          onClick: () => router.push(bandeja()),
        },
      })
    }
    entry.state = state
  }
  async function create() {
    await before
    if (supplier) {
      await archivosApi(`${FISCAL}.create_supplier`, {
        name: document,
        fila: 0,
      })
      // the issuer's other CFDIs, read ahead, still ask for the supplier
      forgetCards()
    }
    return archivosApi(`${FISCAL}.create_purchase`, {
      name: document,
      expected_modified: expected(),
      fila: 0,
    })
  }
  entry.done = Promise.allSettled([create(), shown]).then(([outcome]) =>
    outcome.status === 'fulfilled'
      ? answered(outcome.value)
      : refused(outcome.reason),
  )
  function answered(result) {
    const status = result?.status
    if (['created', 'duplicate', 'capture'].includes(status)) {
      const url =
        inApp(result.open_url) || fallback(result.purchase_invoice || '')
      if (url) return opened(url)
    }
    if (status === 'needs_supplier' || status === 'needs_items') {
      entry.result = result
      return stopped('step')
    }
    entry.problem = {
      code: 'error',
      message: tr('We could not create the purchase. Try again in a moment.'),
      actions: [{ label: tr('Try again'), kind: 'retry' }],
    }
    return stopped('refused')
  }
  async function refused(error) {
    // A lost answer: the card says whether the purchase was made.
    if (answerLost(error)) {
      const card = await archivosApi(CARD, { name: document }).catch(() => null)
      const existing = card?.purchase?.existing
      if (existing) return opened(fallback(existing))
      // «Reintentar» carries the version this read saw: a capture the first try
      // made is then found by the capture itself, not refused as a conflict.
      if (card) {
        keep(card.modified)
        entry.card = card
      }
    }
    entry.problem = problem(error)
    return stopped('refused')
  }
  return entry
}

/** The document shows what its purchase left (a step, a refusal) once, and forgets it. */
export function takePurchaseOutcome(uuid) {
  const entry = compraFor(uuid)
  if (!entry || entry.state === 'creating' || entry.state === 'done')
    return null
  compras.delete(uuid)
  return entry
}
