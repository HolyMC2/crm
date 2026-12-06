// «CFDI sin compra» in Huecos fiscales: each waiting CFDI carries Muelle's
// proposals (an existing record, the bank charge that paid it, a purchase or an
// expense draft) as cards, and a supplier's ZIP that waits for its password
// opens in place. Server: erpnext_mexico_compliance fiscal/cfdi_cola.py and
// fiscal/captacion_correo.py; the queue is doco documents/fiscal_gaps.py.

/** How a new cap compares with the saved one: raising it asks for the password and a reason. */
export function capChange(saved, next) {
  const before = Number(saved) || 0
  const after = Number(next) || 0
  if (after > before) return 'sube'
  if (after < before) return 'baja'
  return 'igual'
}

/** The cards of a row, in the server's order; a card without a step (a bank's own CFDI) is info. */
export function proposalCards(row) {
  return (row?.proposals || []).map((p, index) => ({
    key: `${row.key}:${index}`,
    title: p.titulo,
    reason: p.razon,
    action: p.accion || null,
    tipo: p.tipo,
  }))
}

/** A row whose step is a password field (a supplier ZIP), not a button. */
export function passwordAction(row) {
  return (row?.actions || []).find((a) => a.kind === 'password') || null
}

/** The buttons of a row once its proposals and password field are drawn apart. */
export function plainActions(row) {
  return (row?.actions || []).filter((a) => a.kind !== 'password')
}
