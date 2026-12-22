// A póliza as the path of the money (Documentos › Póliza): what each abono
// leaves and each cargo receives, read from the record's own lines.

/** «Acreedores - GD» → «Acreedores»: the company's abbreviation says nothing to who reads it. */
export function accountName(account) {
  return String(account || '').replace(/ - [^-]+$/, '')
}

function side(accounts, field) {
  const rows = (accounts || [])
    .map((line) => ({
      key: line.name || line.idx,
      amount: Number(line[field]) || 0,
      account: accountName(line.account),
      party: line.party || '',
      partyType: line.party_type || '',
      reference: line.reference_name
        ? { doctype: line.reference_type, name: line.reference_name }
        : null,
      remark: line.user_remark || '',
    }))
    .filter((row) => row.amount)
    .sort((a, b) => b.amount - a.amount)
  const total = rows.reduce((sum, row) => sum + row.amount, 0)
  return {
    rows: rows.map((row) => ({
      ...row,
      share: total ? row.amount / total : 0,
    })),
    total,
  }
}

/** { from, to, balanced, concept }: `from` the abonos (what the money leaves), `to` the cargos (where it goes), the largest first with its share. */
export function moneyPath(doc) {
  const from = side(doc?.accounts, 'credit')
  const to = side(doc?.accounts, 'debit')
  return {
    from,
    to,
    balanced: Math.abs(from.total - to.total) < 0.005,
    concept: doc?.user_remark || '',
  }
}
