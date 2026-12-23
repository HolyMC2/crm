// One payment over several open invoices or bills. The rows this gives are the
// rows on screen and the rows sent: the server books exactly those or refuses,
// so there is no second calculation. Everything is counted in whole cents.
// An amount may be the text of a money field («1,200.50»).
const cents = (value) => {
  const n = Number(
    typeof value === 'string' ? value.replace(/[^\d.-]/g, '') : value,
  )
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}

/** The amount written in a money field, as whole cents make it. */
export const amountIn = (text) => cents(text) / 100

/** What `amount` settles of `rows` ({name, outstanding}, oldest due first): {name: amount}, each up to what it owes. */
export function oldestFirst(rows, amount) {
  let rest = cents(amount)
  const out = {}
  for (const row of rows || []) {
    const take = Math.min(rest, cents(row.outstanding))
    if (take <= 0) continue
    out[row.name] = take / 100
    rest -= take
  }
  return out
}

/** The payment as it stands: what each chosen row takes (`amounts`), what each still owes after it (`after`), the total, what is left over or short against `amount`, and the first row given more than it owes (`over`). `typed` ({name: text}) are the amounts written by hand; null splits oldest first. */
export function splitOf(rows, { chosen, amount, typed = null }) {
  const mine = (rows || []).filter((row) => chosen.includes(row.name))
  const amounts = typed
    ? Object.fromEntries(
        mine
          .map((row) => [row.name, Math.max(cents(typed[row.name]), 0) / 100])
          .filter(([, value]) => value > 0),
      )
    : oldestFirst(mine, amount)
  const after = {}
  let total = 0
  let owed = 0
  let over = null
  for (const row of mine) {
    const take = cents(amounts[row.name])
    const owes = cents(row.outstanding)
    total += take
    owed += owes
    after[row.name] = Math.max(owes - take, 0) / 100
    if (take > owes) over ||= row
  }
  const gap = cents(amount) - total
  return {
    amounts,
    after,
    over,
    total: total / 100,
    owed: owed / 100,
    left: Math.max(gap, 0) / 100,
    short: Math.max(-gap, 0) / 100,
  }
}

/** The sum of what these rows owe. */
export function owedBy(rows) {
  return (
    (rows || []).reduce((sum, row) => sum + cents(row.outstanding), 0) / 100
  )
}
