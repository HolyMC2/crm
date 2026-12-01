// Why a reply the customer agent wrote waits for a person (doco_marketing
// customer_agent.decide, stored on the review row as «agent:<reason>»).
export function agentReason(trigger) {
  const reason = String(trigger || '').replace(/^agent:/, '')
  if (reason.startsWith('reservado:'))
    return __('Asistente: menciona {0}; revísala antes de mandarla', [
      reservedWhat(reason),
    ])
  if (reason.startsWith('ungrounded:'))
    return __('Asistente: revisa {0}, no salió de una herramienta', [
      reason.slice('ungrounded:'.length),
    ])
  if (reason === 'promise') return __('Asistente: promete algo al cliente')
  if (reason === 'drafted_something')
    return __('Asistente: registró una solicitud')
  if (reason === 'payment_link') return __('Asistente: lleva un enlace de pago')
  if (reason === 'hold') return __('Asistente: el cliente pide apartar')
  return __('Asistente para clientes')
}

// The technician's answer to the customer's «¿cómo va?» (doco_marketing customer_followups):
// it waits when the assistant works in «borrador» or the answer promises something.
export const CONSULTA_SOURCE = 'taller_consulta'

export function isConsulta(row) {
  return row?.source === CONSULTA_SOURCE
}

// What customer_guard found («reservado:«UnlockTool», IMEI»): the names and kinds of data.
export function reservedWhat(reason) {
  const at = String(reason || '').indexOf('reservado:')
  return at < 0 ? '' : String(reason).slice(at + 'reservado:'.length)
}

export function consultaReason(trigger) {
  const [kind] = String(trigger || '')
    .replace(/^consulta:/, '')
    .split(':')
  const found = reservedWhat(trigger)
  if (found)
    return __(
      'Respuesta del técnico: menciona {0}; revísala antes de mandarla',
      [found],
    )
  const what = {
    diagnostico: __('no funcionó, pasa a diagnóstico'),
    pieza: __('espera una pieza'),
    cotizacion: __('hay cotización nueva'),
    listo: __('ya está listo'),
  }[kind]
  return what
    ? __('Respuesta del técnico al cliente: {0}', [what])
    : __('Respuesta del técnico al cliente')
}

// A hold the customer asked for (doco_marketing customer_holds): «Apartar» places it,
// «No apartar» tells the customer.
export const HOLD_SOURCE = 'customer_hold:apartado'

export function isHold(row) {
  return row?.source === HOLD_SOURCE && row?.action?.kind === 'apartado'
}

/** The hold's two lines: what (with its price) and for whom. */
export function holdLines(action) {
  const what = `${action.qty || 1} × ${action.item || ''}${action.option ? ` (${action.option})` : ''}`
  const who = action.pickup_when
    ? __('Para {0}, pasa {1}', [action.customer_name, action.pickup_when])
    : __('Para {0}', [action.customer_name])
  return { what, price: action.price || '', who }
}

/** What approving a reply also does: the payment link the approver mints. */
export function linkLine(action) {
  if (action?.kind !== 'payment_link') return ''
  return __('Se agrega el enlace de pago por {0} ({1})', [
    action.amount,
    action.folio,
  ])
}

/** The toast after «Apartar»: the folio, and whether the customer heard it. */
export function holdDone(out) {
  if (out?.notified) return { ok: true, text: __('Apartado {0}', [out.order]) }
  return {
    ok: false,
    text: __(
      'Apartado {0}; no se pudo avisar al cliente, escríbele por el chat',
      [out?.order],
    ),
  }
}
