import { reactive } from 'vue'
import { toast } from 'frappe-ui'
import { comprasApi, money, problemOf } from '@/composables/useCompras'
import { sendUntilAnswered } from '@/composables/useTapWrites'

// Compras › Hoy «Armar pedido»: Surtido opens at the tap, marked «armando»,
// while build_order makes the supplier's draft behind. It is asked again only
// when the server never took it (429, 502, 503): a request that may still be
// running (no connection, 504) could make a second draft before the first one
// is saved, so its reason goes to the supplier's row and the owner's next tap
// fills the draft it made. A refusal waits for the supplier's row on Hoy.

const BUILD = 'doco.workspaces.compras_hoy.build_order'
const LOST_WAITS = [1500, 3000, 6000]
const notTaken = (error) => [429, 502, 503].includes(Number(error?.status))

function tr(message, replace, context = null) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

// supplier → { supplier, state: 'building' | 'built' | 'refused', pedido, problem, shown, seen }
// (`shown`: Surtido is open on it; `seen`: Hoy has brought its refusal to view)
export const builds = reactive(new Map())
// Hoy is open: its supplier rows show a refusal themselves.
let hoyOpen = false
export function hoyShowing(on) {
  hoyOpen = on
}

/** Start the supplier's draft; a build already on its way is the one. */
export function startBuild(supplier) {
  const found = builds.get(supplier)
  if (found?.state === 'building') return found
  builds.set(supplier, {
    supplier,
    state: 'building',
    pedido: '',
    total: 0,
    notes: [],
    problem: null,
    shown: false,
    seen: false,
  })
  const entry = builds.get(supplier)
  entry.promise = sendUntilAnswered(() => comprasApi(BUILD, { supplier }), {
    lost: notTaken,
    waits: LOST_WAITS,
  }).then(
    (out) => {
      Object.assign(entry, {
        state: 'built',
        pedido: out?.pedido || '',
        total: out?.total || 0,
        notes: out?.notes || [],
      })
      // Surtido left before the draft was made: the toast is where it shows.
      if (!entry.shown) {
        builds.delete(supplier)
        for (const note of entry.notes) toast.info(note)
        toast.success(
          tr('Draft order ready: {0}', [money(entry.total)], 'ComprasHoy'),
        )
      }
      return out
    },
    (error) => {
      Object.assign(entry, { state: 'refused', problem: problemOf(error) })
      if (!entry.shown && !hoyOpen)
        toast.error(tr('{0}: {1}', [supplier, entry.problem.detail]))
      throw error
    },
  )
  // Surtido or Hoy say why it failed; nobody waiting is not an unhandled refusal.
  entry.promise.catch(() => {})
  return entry
}

/** Surtido took the draft it was waiting for: the next «Armar pedido» builds again. */
export function builtFor(supplier) {
  if (builds.get(supplier)?.state === 'built') builds.delete(supplier)
}

/** The refusal Hoy shows on the supplier's row, until its next tap or Hoy closes after showing it. */
export function refusalFor(supplier) {
  const found = builds.get(supplier)
  return found?.state === 'refused' ? found.problem : null
}

/** Hoy closes: the refusals it brought to view are said. */
export function forgetSeenRefusals() {
  for (const [supplier, entry] of builds)
    if (entry.state === 'refused' && entry.seen) builds.delete(supplier)
}
