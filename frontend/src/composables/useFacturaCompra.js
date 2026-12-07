import { comprasApi } from './useCompras'

// A supplier bill's steps on its own page (GastoFactura): the CFDI, asking the
// supplier for it, the repair, the return, the scheduled payment and the
// other ways to pay. doco.workspaces.factura_compra and the bill side of
// doco.docoutils.documents.fiscal own every read and write; these helpers keep
// the page's words and plans pure so the specs read them.

function tr(message, replace, context = null) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

const SERVICE = 'doco.workspaces.factura_compra'
const FISCAL = 'doco.docoutils.documents.fiscal'

/** POST to the bill's steps service. */
export function facturaApi(method, args = {}) {
  return comprasApi(`${SERVICE}.${method}`, args)
}

/** POST to the bill side of the CFDI service. */
export function fiscalApi(method, args = {}) {
  return comprasApi(`${FISCAL}.${method}`, args)
}

/** What kind of account pays: a bank, cash, or a balance or credit kept
 *  with a supplier (any other asset or liability the company pays from). */
export function accountKind(account) {
  if (account?.type === 'Bank') return tr('Bank')
  if (account?.type === 'Cash') return tr('Cash', null, 'Gastos')
  if (account?.root_type === 'Liability') return tr('Credit')
  return tr('Balance')
}

/**
 * The bill's doors beyond pay and register, in the bolt's order: the CFDI,
 * asking the supplier for it, a repair, a return, the scheduled payment, and
 * the lines of a draft. `pasos` is payables.invoice().pasos; `fiscal` the
 * document's CFDI state (null where no fiscal adapter applies).
 */
export function billDoors(pasos, fiscal) {
  if (!pasos) return []
  const out = []
  const open = ['missing', 'grace'].includes(fiscal?.state)
  if (fiscal)
    out.push({
      key: 'fiscal',
      label: open ? tr('Attach the CFDI') : tr('CFDI'),
      icon: 'lucide-file-code',
    })
  if (open && pasos.can_request_cfdi)
    out.push({
      key: 'request',
      label: pasos.cfdi_requested
        ? tr('Ask the supplier again')
        : tr('Ask the supplier for the CFDI'),
      icon: 'lucide-send',
    })
  if (pasos.repair)
    out.push({
      key: 'repair',
      label: tr('Link to a repair'),
      icon: 'lucide-wrench',
    })
  if (pasos.returns)
    out.push({
      key: 'return',
      label: tr('Return to the supplier'),
      icon: 'lucide-undo-2',
    })
  if (pasos.can_schedule)
    out.push({
      key: 'schedule',
      label: pasos.schedule
        ? tr('Change the payment date')
        : tr('Schedule payment'),
      icon: 'lucide-calendar-clock',
    })
  if (pasos.can_fix_lines)
    out.push({
      key: 'lines',
      label: tr('Fix the lines'),
      icon: 'lucide-list-checks',
    })
  return out
}

/** The door the server's next step names (Compras › Facturas' lit step), when
 *  the page opens a sheet for it; pay and register keep their own buttons. */
export function nextDoor(pasos) {
  const verb = pasos?.next?.verb
  if (verb === 'fiscal') return 'fiscal'
  if (verb === 'reparacion') return 'repair'
  return null
}

/** «Programado para el 12 dic · lo paga Ana». */
export function scheduleLine(schedule, formatDay) {
  if (!schedule?.date) return ''
  const day = formatDay ? formatDay(schedule.date) : schedule.date
  return schedule.payer_name
    ? tr('Payment scheduled for {0} · {1} pays it', [day, schedule.payer_name])
    : tr('Payment scheduled for {0}', [day])
}

/** The return's lines from the sheet's picks: a quantity, or the serials. */
export function returnLines(lines, picks) {
  const out = []
  for (const line of lines || []) {
    const pick = picks?.[line.row] || {}
    const serials = line.serial ? [...(pick.serials || [])] : []
    const qty = line.serial ? serials.length : Number(pick.qty || 0)
    if (qty > 0) out.push({ row: line.row, qty, serials })
  }
  return out
}

/** Why the return cannot be sent yet (a line over what is left, or none). */
export function returnProblem(lines, picks) {
  const chosen = returnLines(lines, picks)
  if (!chosen.length) return tr('Choose what goes back.')
  for (const want of chosen) {
    const line = lines.find((l) => l.row === want.row)
    if (want.qty > Math.min(line.left, line.on_hand))
      return tr('{0}: {1} can go back at most.', [
        line.item_name,
        Math.min(line.left, line.on_hand),
      ])
  }
  return ''
}

/** A chosen file's bytes as base64, for the XML upload. */
export function fileBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => {
      const text = String(reader.result || '')
      resolve(text.slice(text.indexOf(',') + 1))
    }
    reader.readAsDataURL(file)
  })
}

/** Where a CFDI candidate or evidence comes from, in the worker's words. */
export function cfdiSource(source) {
  return (
    {
      sat: tr('Received at the SAT'),
      archivo: tr('In Archivos'),
      file: tr('Attached XML'),
    }[source] || ''
  )
}
