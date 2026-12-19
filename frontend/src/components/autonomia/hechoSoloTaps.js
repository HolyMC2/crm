// «Hecho solo» at the tap, on Hoy's block and on Autonomía's list: the row
// says what was asked at once («Deshaciendo…», «No se hará», «Anotado») and its
// buttons go. A rule's decision can be money, so «Deshecho» comes only with the
// server's answer, which carries the row as it is now (doco autonomia `fila`).
// «No lo hagas» goes out at once, ahead of anything queued: the decision's hour
// or grace may pass while it waits. A refusal brings the row back with the
// server's sentence, and one read gives the row the taps it has left (a window
// that closed takes its «Deshacer»); an undo that left a line keeps the row with why.
import { reactive } from 'vue'
import { call } from 'frappe-ui'
import { API } from '@/components/autonomia/autonomia'
import { useTapWrites } from '@/composables/useTapWrites'
import { errorText } from '@/utils/errorText'

const ASKED = {
  deshacer: 'Deshaciendo…',
  no_lo_hagas: 'No se hará',
  estuvo_mal: 'Anotado',
}
// an answer the server gave stays over a read that started before it, for this long
const KEPT_MS = 30000

// No answer at all (offline, a gateway timeout): the decision is locked on the
// server, so the same tap may go again; a 4xx is the server's reasoned «no».
const lost = (error) => {
  const status = Number(error?.status || 0)
  return !status || status === 429 || status >= 500
}

/**
 * rows      the list on screen (a ref of hecho_solo rows)
 * changed   (rows) after an answer changed the list
 * reread    reads the rows again: after a refusal, and to decide a tap whose answer never came
 * settle    one quiet read after a run of queued taps (useTapWrites)
 * receipt   (method, answer) for what the row cannot say (Estuvo mal's rule)
 */
export function useHechoSoloTaps({
  rows,
  changed = () => {},
  reread = null,
  settle = null,
  receipt = () => {},
}) {
  const writes = useTapWrites({ settle })
  // row → what was asked, until its answer
  const asked = reactive(new Map())
  // row → { text, tone } said under it: a refusal, or what an undo left
  const notes = reactive(new Map())
  // row → the row as an answer left it, and when
  const answered = new Map()

  function place(name, fila) {
    const list = rows.value || []
    const at = list.findIndex((row) => row.name === name)
    if (at < 0) return
    rows.value = fila
      ? list.map((row, i) => (i === at ? fila : row))
      : list.filter((_, i) => i !== at)
    if (fila) answered.set(name, { fila, at: Date.now() })
    changed(rows.value)
  }

  /** A read's rows, with what an answer said kept over a read that started before it. */
  function merge(list) {
    const now = Date.now()
    return (list || []).map((row) => {
      const kept = answered.get(row.name)
      if (!kept) return row
      if (row.estado === kept.fila.estado || now - kept.at > KEPT_MS) {
        answered.delete(row.name)
        return row
      }
      return kept.fila
    })
  }

  async function readAgain() {
    if (!reread) return
    await Promise.resolve(reread()).catch(() => {})
    changed(rows.value)
  }

  function refused(name, text) {
    asked.delete(name)
    notes.set(name, { text, tone: 'error' })
    readAgain()
  }

  async function settleLost(name, method) {
    await readAgain()
    asked.delete(name)
    const now = (rows.value || []).find((row) => row.name === name)
    // the read still offers the tap (a row's flags are named after them): it never got there
    if (now?.[method])
      notes.set(name, { text: 'No llegó la respuesta.', tone: 'error' })
  }

  async function send(method, name, again = 1) {
    try {
      const got = await call(`${API}${method}`, { accion: name })
      asked.delete(name)
      if (got && 'fila' in got) place(name, got.fila)
      if (got?.aviso)
        notes.set(name, {
          text: got.aviso,
          tone: got.failed?.length ? 'error' : 'info',
        })
      receipt(method, got)
    } catch (error) {
      if (!lost(error)) return refused(name, errorText(error, 'No se pudo.'))
      if (again > 0) return send(method, name, again - 1)
      return settleLost(name, method)
    }
  }

  function tap(method, row) {
    const name = row.name
    if (asked.has(name)) return null
    notes.delete(name)
    asked.set(name, ASKED[method])
    if (method === 'no_lo_hagas') return send(method, name)
    return writes.run(() => send(method, name), { settle: Boolean(settle) })
  }

  return { asked, notes, tap, merge }
}
