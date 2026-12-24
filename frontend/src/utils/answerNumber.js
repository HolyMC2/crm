// Which of a record's WhatsApp numbers to answer (crm.api.whatsapp.get_deal_whatsapp_contacts).

/**
 * The place in `numbers` of the one with the newest message from the customer: that is
 * where the live 24 h session is. The record's main number is often not the one they
 * write from, and free-form sends to it bounce (Meta 131047). 0 when nobody has written.
 */
export function answerNumber(numbers) {
  let best = 0
  let newest = 0
  ;(numbers || []).forEach(({ last_incoming: at }, place) => {
    const ts = at ? new Date(at).getTime() : 0
    if (ts <= newest) return
    newest = ts
    best = place
  })
  return best
}
