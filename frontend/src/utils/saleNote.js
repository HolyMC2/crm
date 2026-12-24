// A sale the POS linked to its deal or lead is kept as a note, written in the
// words of whoever charged it and with its date as stored (posawesome
// crm_bridge: «Sale {0}» over «Purchase {0} — {1}, {2}»). The person reading it
// gets their own words and a date; every other note is shown as it was written.
import { formatDate } from '@/utils/display'

const WRITTEN =
  /^(?:<p>)?(?:Purchase|Compra de) (.+) — (\S+), (\d{4}-\d{2}-\d{2})(?:<\/p>)?$/

/** `{ title, content }` of a note, ready to read. */
export function readableNote({ title, content }) {
  const sale = String(content || '')
    .trim()
    .match(WRITTEN)
  if (!sale) return { title, content }
  const [, amount, folio, day] = sale
  return {
    title: title === `Sale ${folio}` ? __('Sale {0}', [folio]) : title,
    content: __('Purchase of {0} on {1}', [
      amount,
      formatDate(day, { relative: false }),
    ]),
  }
}
