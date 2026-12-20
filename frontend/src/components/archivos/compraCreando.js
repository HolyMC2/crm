import { reactive } from 'vue'
import { toast } from 'frappe-ui'
import { archivosApi, problem, safeReturn } from '@/composables/useArchivos'
import { answerLost, CARD } from './archivoWrites'

// «Crear compra desde este CFDI» at the tap: the page in between («Creando la
// compra…») paints from the CFDI card, the create runs once per CFDI (a second
// tap joins it; a resent one finds the purchase its first try made), and the
// purchase page takes its place in the history. A refusal, or a step the
// purchase still needs, goes back to the document; with the worker elsewhere a
// toast says it.

const FISCAL = 'doco.docoutils.documents.fiscal'
const tr = (text, replace) =>
  globalThis.window?.__ ? globalThis.window.__(text, replace) : text

// CFDI UUID → its purchase being created, or what the document must show
export const compras = reactive(new Map())

export function compraFor(uuid) {
  return (uuid && compras.get(uuid)) || null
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
  before = null,
  supplier = false,
  fallback = () => '',
  router,
}) {
  const running = compras.get(uuid)
  if (running?.state === 'creating') return running
  const entry = reactive({
    uuid,
    document,
    draft,
    state: 'creating',
    result: null,
    problem: null,
  })
  compras.set(uuid, entry)
  // The page in between opens at the tap; the answer waits for it to show.
  const shown = router
    .push({ query: { ...router.currentRoute.value.query, compra: uuid } })
    .catch(() => {})
  const here = () => {
    const route = router.currentRoute.value
    return route.name === 'Archivos' && route.query.compra === uuid
  }
  const toDocument = () => {
    const query = { ...router.currentRoute.value.query }
    delete query.compra
    router.replace({ query })
  }
  const opened = (url) => {
    compras.delete(uuid)
    entry.state = 'done'
    if (here()) return router.replace(url)
    toast.success(tr('Purchase created'), {
      duration: 8000,
      action: { label: tr('Open'), onClick: () => router.push(url) },
    })
  }
  const stopped = () => {
    if (here()) return toDocument()
    const message =
      entry.state === 'step'
        ? tr('The purchase needs one more step')
        : entry.problem?.message
    toast.error(message, {
      duration: 8000,
      action: {
        label: tr('Open'),
        onClick: () => router.push({ name: 'Archivos', query: { document } }),
      },
    })
  }
  async function create() {
    await before
    if (supplier)
      await archivosApi(`${FISCAL}.create_supplier`, {
        name: document,
        fila: 0,
      })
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
      entry.state = 'step'
      entry.result = result
    } else {
      entry.state = 'refused'
      entry.problem = {
        code: 'error',
        message: tr('We could not create the purchase. Try again in a moment.'),
        actions: [{ label: tr('Try again'), kind: 'retry' }],
      }
    }
    stopped()
  }
  async function refused(error) {
    // A lost answer: the card says whether the purchase was made.
    if (answerLost(error)) {
      const card = await archivosApi(CARD, { name: document }).catch(() => null)
      const existing = card?.purchase?.existing
      if (existing) return opened(fallback(existing))
    }
    entry.state = 'refused'
    entry.problem = problem(error)
    stopped()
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
