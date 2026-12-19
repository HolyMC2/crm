// The taps on a file a customer sent (doco comprobantes_pago): a payment proof's decision or
// undo, and «Sí»/«No» on what an app proposes with the file. Each answers on its card at the
// tap and its write waits its turn in this tab's one queue; the record the server answers
// replaces what the tap painted, and a refusal brings the card back with the reason (and a
// proof's choice as it was). Everything waits here by the record's name, because the sheet
// that held the card may close before the answer: a card opened again shows what is saving,
// what came back or why it was refused, and a refusal no card is showing is a toast too.
import { reactive, watch } from 'vue'
import { toast } from 'frappe-ui'
import { useTapWrites } from '@/composables/useTapWrites'
import { errorText } from '@/utils/errorText'
import { mediosApi, proofsApi } from './proofs'

export const mediaWrites = useTapWrites()

/** One kind of record's taps: what saves (name → what the card shows meanwhile), what was refused (name → {problema, eleccion}) and the server's last answer (name → {record, at}). */
function taps() {
  return {
    saving: reactive(new Map()),
    refused: reactive(new Map()),
    answers: reactive(new Map()),
    shown: new Map(),
  }
}
export const proofTaps = taps()
export const proposalTaps = taps()

/** A card on screen for `name` (its refusals need no toast); returns its goodbye. */
export function showing(kind, name) {
  kind.shown.set(name, (kind.shown.get(name) || 0) + 1)
  return () => {
    const left = (kind.shown.get(name) || 1) - 1
    if (left) kind.shown.set(name, left)
    else kind.shown.delete(name)
  }
}

/** The server said no with a reason (a refusal), as opposed to an answer that never came. */
function saidNo(error) {
  return (
    typeof error?.exc_type === 'string' &&
    error.exc_type !== 'TooManyRequestsError'
  )
}

function tap(kind, record, { send, read, pending, eleccion, fallback }) {
  const { name, estado: antes } = record
  kind.refused.delete(name)
  kind.saving.set(name, pending)
  const answered = (next) => {
    kind.answers.set(name, { record: next, at: mediaWrites.readFrom() + 1 })
    return next
  }
  return mediaWrites.run(
    async () => {
      try {
        return answered(await send())
      } catch (e) {
        // With no answer the record is read again first: the server may have kept the tap.
        const leido = saidNo(e) ? null : await read().catch(() => null)
        if (leido && leido.estado !== antes) return answered(leido)
        const problema = errorText(e, fallback)
        kind.refused.set(name, { problema, eleccion })
        if (!kind.shown.has(name)) toast.error(problema)
        return null
      } finally {
        kind.saving.delete(name)
      }
    },
    { settle: false },
  )
}

/** A proof's decision (`decidir`) or its rule's undo (`deshacer`): `pending` is the line its card shows until the answer, `eleccion` what the person had chosen. */
export function proofTap(proof, method, args, pending, eleccion = null) {
  return tap(proofTaps, proof, {
    send: () => proofsApi(method, { name: proof.name, ...args }),
    read: () => proofsApi('ver', { name: proof.name }),
    pending,
    eleccion,
    fallback:
      method === 'deshacer'
        ? 'No se pudo deshacer. Intenta otra vez.'
        : 'No se pudo. Intenta otra vez.',
  })
}

/** «Sí» (`aplicar`) or «No» (`descartar`) on a proposal. */
export function proposalTap(propuesta, method, pending) {
  return tap(proposalTaps, propuesta, {
    send: () => mediosApi(method, { name: propuesta.name }),
    read: () => mediosApi('ver', { name: propuesta.name }),
    pending,
    fallback: 'No se pudo guardar. Intenta otra vez.',
  })
}

/** The record a read that started at `from` should show: a tap's answer that read cannot have seen wins. */
export function fresher(kind, record, from) {
  const answer = record ? kind.answers.get(record.name) : null
  return answer && answer.at > from ? answer.record : record
}

/** Inside a card's setup: `fn(record)` once for each answer to the record `name()` names that comes while the card is on screen, never one it found when it opened or one it passed on already. */
export function onAnswer(kind, name, fn) {
  let at = name()
  let seen = kind.answers.get(at)
  watch(
    () => [name(), kind.answers.get(name())],
    ([now, answer]) => {
      if (now !== at) {
        at = now
        seen = answer
        return
      }
      if (!answer || answer === seen) return
      seen = answer
      fn(answer.record)
    },
  )
}
