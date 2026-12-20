// «Registrar llamada» (RegistrarLlamadaSheet.vue): the call is in the list at
// the tap, marked «Registrando…», and its write queues behind the others with
// a request id the server names the call after (crm.api.calls.log), so a retry
// never logs it twice. A refusal takes the row back and opens the sheet again
// as typed, with the reason; a lost answer is settled by reading that one call.
import { ref } from 'vue'
import { call } from 'frappe-ui'
import { useTapWrites } from '@/composables/useTapWrites'
import { errorText, saidNo } from '@/utils/errorText'

// The values crm.api.calls.log takes; the sheet words them.
export const DIRECTIONS = Object.freeze(['Outgoing', 'Incoming'])
export const OUTCOMES = Object.freeze(['Completed', 'No Answer', 'Busy'])

const ROW_FIELDS = [
  'name',
  'type',
  'status',
  'from',
  'to',
  'duration',
  'start_time',
  'reference_doctype',
  'reference_docname',
]

/** Seconds from what the worker typed: «3:20» is 200, «3» three minutes, blank 0; null when it is not a time. */
export function parseDuration(text) {
  const value = String(text ?? '').trim()
  if (!value) return 0
  const clock = value.match(/^(\d{1,3}):([0-5]\d)$/)
  if (clock) return Number(clock[1]) * 60 + Number(clock[2])
  if (/^\d{1,3}$/.test(value)) return Number(value) * 60
  return null
}

/** The digits a number needs before it can be logged. */
export function dialDigits(number) {
  return String(number ?? '').replace(/\D/g, '').length >= 7
}

/** The row the list shows at the tap, shaped like the server's. */
export function pendingRow(args, now = Date.now()) {
  const incoming = args.direction === 'Incoming'
  return {
    name: args.request_id,
    type: args.direction,
    status: args.outcome,
    from: incoming ? args.number : '',
    to: incoming ? '' : args.number,
    duration: args.duration || 0,
    start_time: new Date(now - (args.duration || 0) * 1000),
    reference_doctype: args.reference_doctype || '',
    reference_docname: args.reference_docname || '',
    pending: true,
  }
}

/** The page's side: the rows logged here and the queue that saves them. `reload` is the one quiet read after a run; `onSaved` hears each call kept. */
export function useRegistrarLlamada({ reload = null, onSaved = null } = {}) {
  const writes = useTapWrites({ settle: reload })
  // calls logged here that the list's last read did not bring yet
  const local = ref([])

  function put(row) {
    local.value = [row, ...local.value.filter((r) => r.name !== row.name)]
  }
  function drop(name) {
    local.value = local.value.filter((r) => r.name !== name)
  }

  // A lost answer: the call itself, read again, says whether it was logged.
  async function reread(name) {
    try {
      const rows = await call('frappe.client.get_list', {
        doctype: 'CRM Call Log',
        filters: { name },
        fields: ROW_FIELDS,
        limit_page_length: 1,
      })
      return rows?.[0] || null
    } catch {
      return null
    }
  }

  // The row is the receipt: no toast over the bar, where the next tap goes.
  function saved(row) {
    put({ ...row, pending: false })
    onSaved?.(row)
  }

  /** From the sheet's save: `args` go to crm.api.calls.log, `reopen(problem)` opens the sheet again as typed. */
  function registrar({ args, reopen }) {
    put(pendingRow(args))
    return writes.run(
      async () => {
        try {
          saved(await call('crm.api.calls.log', args))
        } catch (error) {
          const kept = saidNo(error) ? null : await reread(args.request_id)
          if (kept) return saved(kept)
          drop(args.request_id)
          reopen(
            errorText(
              error,
              __(
                'No se pudo registrar. Revisa la conexión y vuelve a intentar.',
              ),
            ),
          )
        }
      },
      { settleMs: 0 },
    )
  }

  /** The list's rows with the calls logged here on top until a read brings them; `keep` says which belong in the view. */
  function withLocal(rows, keep = () => true) {
    const read = new Set(rows.map((r) => r.name))
    return [...local.value.filter((r) => !read.has(r.name) && keep(r)), ...rows]
  }

  /** A list read that brings a saved call carries it from then on: a call deleted or changed elsewhere later is not shown from here. */
  function seen(rows) {
    const read = new Set(rows.map((r) => r.name))
    if (local.value.some((r) => !r.pending && read.has(r.name)))
      local.value = local.value.filter((r) => r.pending || !read.has(r.name))
  }

  return { registrar, withLocal, seen, local, writes }
}
