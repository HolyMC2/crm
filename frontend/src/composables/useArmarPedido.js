import { reactive } from 'vue'
import { toast } from 'frappe-ui'
import {
  comprasApi,
  money,
  outcomeUnknown,
  problemOf,
} from '@/composables/useCompras'
import { sendUntilAnswered } from '@/composables/useTapWrites'

// Compras › Hoy «Armar pedido»: Surtido opens at the tap, marked «armando»,
// while build_order makes the supplier's draft behind. build_order fills the
// supplier's open draft when there is one, so asking again after a lost answer
// makes no second order. A refusal waits for the supplier's row on Hoy.

const BUILD = 'doco.workspaces.compras_hoy.build_order'
const LOST_WAITS = [1500, 3000, 6000]

function tr(message, replace, context = null) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

// supplier → { supplier, state: 'building' | 'built' | 'refused', pedido, problem, shown }
// (`shown`: Surtido is open on it)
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
  })
  const entry = builds.get(supplier)
  entry.promise = sendUntilAnswered(() => comprasApi(BUILD, { supplier }), {
    lost: outcomeUnknown,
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
        toast.success(
          tr('Draft order ready: {0}', [money(entry.total)], 'ComprasHoy'),
        )
      }
      return out
    },
    (error) => {
      Object.assign(entry, { state: 'refused', problem: problemOf(error) })
      if (!entry.shown && !hoyOpen) toast.error(entry.problem.detail)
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

/** The refusal Hoy shows on the supplier's row, until its next tap. */
export function refusalFor(supplier) {
  const found = builds.get(supplier)
  return found?.state === 'refused' ? found.problem : null
}
