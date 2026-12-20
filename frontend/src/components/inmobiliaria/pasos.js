// The plain steps of the Inmobiliaria fichas (FichaView): one write queue for
// every ficha, the records saving a step, and the answers the pages hear.
import { reactive } from 'vue'
import { newRequestId, useTapWrites } from '@/composables/useTapWrites'
import { boltGroupsOf } from '@/composables/useInmobiliaria'

// A step shows its next state at the tap and its write waits for the one
// before it to end.
export const writes = useTapWrites()
// record (doctype:name) → the step it is saving: { etiqueta, alto }
export const saving = reactive(new Map())
export const recordKey = (f) => `${f?.doctype}:${f?.name}`

// The last step whose answer did not settle it, as sent (record, step, values):
// sent again as it was, it keeps its request id, which `paso` answers once.
let again = null
/** The request id for a step as sent: the one it had when its answer was lost, else a new one. */
export function requestIdFor(sent) {
  const id = again?.sent === sent ? again.requestId : newRequestId()
  again = null
  return id
}
/** A step whose answer was lost: sent again as it was, it keeps `requestId`. */
export function keepForRetry(sent, requestId) {
  again = { sent, requestId }
}

// The pages hear each record the app answers a step with, whatever is on
// screen by then: the worker may have gone on to the next row.
const answered = new Set()
/** `fn({ tipo, name, ficha })` for every record a step's answer carries (`ficha` null: read it); returns the off switch. */
export function onStepAnswered(fn) {
  answered.add(fn)
  return () => answered.delete(fn)
}
/** Hand a step's answered record to every page listening. */
export function stepAnswered(paso) {
  for (const hear of answered) hear(paso)
}

/** The bolt of a record: while a step saves, one row says so, as the screen does, and only its links still go. */
export function boltGroupsFor(ficha) {
  const paso = saving.get(recordKey(ficha))
  if (!paso) return boltGroupsOf(ficha)
  const groups = boltGroupsOf({
    ...ficha,
    acciones: (ficha.acciones || []).filter((a) => a.url),
  })
  const row = {
    key: 'accion:guardando',
    label: paso.etiqueta,
    icon: 'lucide-loader-circle animate-spin',
    hint: '',
    allowed: false,
    reason: 'Guardando…',
  }
  const pasos = groups.find((g) => g.key === 'pasos')
  if (pasos) pasos.items.unshift(row)
  else groups.unshift({ key: 'pasos', title: 'Siguiente paso', items: [row] })
  return groups
}
