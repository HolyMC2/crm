// A WhatsApp customer who hides their number is known by the id Meta gives them for this
// business (crm.whatsapp_peer). It names them in a request; it is never shown, dialled or
// compared by its digits.
const USER_ID = /^[A-Z]{2}\.(ENT\.)?[A-Za-z0-9]{1,128}$/

export function isUserId(value) {
  return USER_ID.test(String(value || ''))
}

/** What tells one customer from another: the last ten digits of their number, or their whole user id. */
export function peerKey(value) {
  return isUserId(value)
    ? value
    : String(value || '')
        .replace(/\D/g, '')
        .slice(-10)
}

/** Whether this customer wrote the message: by their user id, else by the end of their number. */
export function wroteIt(message, who) {
  if (isUserId(who)) return message?.wa_user_id === who
  return String(message?.from || '')
    .replace(/\D/g, '')
    .endsWith(peerKey(who))
}

/** An unassigned chat's own name for a request: its Messenger ID, its number, or its user id. */
export function orphanId(row) {
  if (row?.last_channel === 'messenger') return row.psid
  return row?.phone || row?.user_id
}
