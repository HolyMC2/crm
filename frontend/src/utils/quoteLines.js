// A quote's lines and total as the worker sees them: the server's last answer
// with the edits still saving laid over it. The server stays the judge of
// price: its next answer replaces whatever the device worked out here.

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100
const amountOf = (line) => Number(line.amount) || 0

/** The line's price before its discount: the stored list price, else worked back from rate and discount (null when a 100 % discount hides it). */
function listRate(line) {
  const stored = Number(line.price_list_rate)
  if (stored) return stored
  const discount = Number(line.discount_percentage) || 0
  if (discount >= 100) return null
  return (Number(line.rate) || 0) / (1 - discount / 100)
}

/** One line with `patch` ({ qty } or { discount_percentage }) applied the way the server applies it. */
export function patchLine(line, patch) {
  const next = { ...line }
  if (patch.qty != null) next.qty = Number(patch.qty)
  if (patch.discount_percentage != null) {
    const discount = Number(patch.discount_percentage)
    const list = listRate(line)
    next.discount_percentage = discount
    // the server: rate = list price × (1 − discount), to the cent
    if (list == null) return next
    next.rate = round2(list * (1 - discount / 100))
  }
  next.amount = round2(Number(next.qty) * (Number(next.rate) || 0))
  return next
}

/** The quote on screen: `server` with the `ops` still saving applied in tap order ({ kind: 'patch', row, patch }, { kind: 'remove', row }, { kind: 'add', id, items }); what they touch is marked `pending`. */
export function quoteOnScreen(server, ops = []) {
  if (!server || !ops.length) return server
  const touched = new Set()
  let lines = server.lines.map((line) => ({ ...line }))
  for (const op of ops) {
    if (op.kind === 'remove') {
      lines = lines.filter((line) => line.name !== op.row)
    } else if (op.kind === 'patch') {
      lines = lines.map((line) => {
        if (line.name !== op.row) return line
        touched.add(line.name)
        return patchLine(line, op.patch)
      })
    } else if (op.kind === 'add') {
      for (const item of op.items) {
        // the server adds to a line of the same article instead of a second one
        const at = lines.findIndex((line) => line.item_code === item.item_code)
        if (at >= 0) {
          touched.add(lines[at].name)
          lines[at] = patchLine(lines[at], {
            qty: Number(lines[at].qty) + Number(item.qty),
          })
          continue
        }
        const name = `+${op.id}:${item.item_code}`
        touched.add(name)
        const rate = Number(item.rate) || 0
        lines.push({
          name,
          item_code: item.item_code,
          item_name: item.item_name || item.item_code,
          qty: Number(item.qty),
          rate,
          amount: round2(Number(item.qty) * rate),
          discount_percentage: 0,
          uom: '',
        })
      }
    }
  }
  lines = lines.map((line) =>
    touched.has(line.name) ? { ...line, pending: true } : line,
  )
  return { ...server, lines, total: totalOf(server, lines), pending: true }
}

// Taxes and a document discount move with the lines: the server's own ratio
// between its total and its lines carries over to the lines on screen.
function totalOf(server, lines) {
  const before = server.lines.reduce((sum, line) => sum + amountOf(line), 0)
  const after = lines.reduce((sum, line) => sum + amountOf(line), 0)
  const ratio = before ? (Number(server.total) || 0) / before : 1
  return round2(after * ratio)
}

/** Whether a quote read after a lost answer shows the op as kept. */
export function keptIn(quote, op) {
  const line = quote?.lines?.find((l) => l.name === op.row)
  if (op.kind === 'remove') return !line
  if (op.kind !== 'patch' || !line) return false
  return Object.entries(op.patch).every(
    ([field, value]) => Number(line[field]) === Number(value),
  )
}

/** Whether a quote read after a lost add holds its `items`: each article at least its quantity in `before` plus the one added. */
export function addedIn(before, now, items) {
  const qty = (quote, code) =>
    (quote?.lines || []).reduce(
      (sum, line) => (line.item_code === code ? sum + Number(line.qty) : sum),
      0,
    )
  return (
    !!now &&
    items.every(
      (item) =>
        qty(now, item.item_code) >=
        qty(before, item.item_code) + Number(item.qty),
    )
  )
}
