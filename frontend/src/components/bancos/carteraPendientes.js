// What each company of the portfolio is waiting for, in the order it is worked
// (taxes, movements, drafts, then the close), each with the page that settles it.
// Server: crm/api/cartera.py.

/**
 * A page of that company's own Muelle: its server answers with the links of
 * another site for a company that lives there, so every door starts from them.
 */
export function doorOf(empresa, path = '') {
  const [site, query = ''] = String(empresa.links?.bancos || '/bancos').split(
    '/bancos',
  )
  const [route, more] = path.split('?')
  const params = [query.replace(/^\?/, ''), more].filter(Boolean).join('&')
  return `${site}${route}${params ? `?${params}` : ''}`
}

/** Contador is its own app beside /crm. */
function contadorOf(empresa, path) {
  return doorOf(empresa, path).replace(
    /^(.*?)(\/crm)?\/contador/,
    '$1/contador',
  )
}

function draftsOf(empresa, doctype) {
  const only = JSON.stringify([
    ['docstatus', '=', 0],
    ['company', '=', empresa.company],
  ])
  const [site] = doorOf(empresa).split('?')
  const label = __('Drafts', null, 'Cartera')
  return `${site}/documentos/tipo/${encodeURIComponent(doctype)}?de=${encodeURIComponent(only)}&de_label=${encodeURIComponent(label)}`
}

/** [{ key, label, to }]; what no page settles carries no `to`. */
export function pendientesDe(empresa) {
  const n = (key) => Number(empresa[key]) || 0
  const out = []
  const add = (key, count, one, many, to) => {
    if (count > 0) out.push({ key, label: count === 1 ? one : many, to })
  }
  const overdue = n('overdue_fiscal_declarations')
  const due = n('pending_fiscal_declarations')
  const movements = n('unreconciled_bank_count')
  const sales = n('draft_sales_invoices')
  const bills = n('draft_purchase_invoices')
  const drafts = n('draft_invoices_count') - sales - bills
  const declare = contadorOf(empresa, '/contador/impuestos?tab=declaracion')
  add(
    'vencidas',
    overdue,
    __('1 overdue tax return', null, 'Cartera'),
    __('{0} overdue tax returns', [overdue], 'Cartera'),
    declare,
  )
  add(
    'declaraciones',
    due,
    __('1 tax return to file', null, 'Cartera'),
    __('{0} tax returns to file', [due], 'Cartera'),
    declare,
  )
  add(
    'movimientos',
    movements,
    __('1 movement to explain', null, 'Cartera'),
    __('{0} movements to explain', [movements], 'Cartera'),
    doorOf(empresa, '/bancos/por-explicar'),
  )
  add(
    'ventas',
    sales,
    __('1 draft sales invoice', null, 'Cartera'),
    __('{0} draft sales invoices', [sales], 'Cartera'),
    draftsOf(empresa, 'Sales Invoice'),
  )
  add(
    'compras',
    bills,
    __('1 draft supplier bill', null, 'Cartera'),
    __('{0} draft supplier bills', [bills], 'Cartera'),
    draftsOf(empresa, 'Purchase Invoice'),
  )
  add(
    'borradores',
    drafts,
    __('1 draft invoice', null, 'Cartera'),
    __('{0} draft invoices', [drafts], 'Cartera'),
    doorOf(empresa, '/bancos/cierre'),
  )
  const open = empresa.open_period_days
  if (empresa.period_needs_close || Number(open) >= 15)
    out.push({
      key: 'cierre',
      label:
        open === null || open === undefined
          ? __('Never closed', null, 'Cartera')
          : __('{0} days without closing', [open], 'Cartera'),
      to: doorOf(empresa, '/bancos/cierre'),
    })
  const plan = empresa.subscription_health
  if (['suspended', 'past_due', 'overdue', 'unpaid'].includes(plan))
    out.unshift({
      key: 'plan',
      label: __('Muelle plan unpaid', null, 'Cartera'),
    })
  else if (['trial', 'grace', 'expiring'].includes(plan))
    out.push({
      key: 'plan',
      label: __('Muelle plan about to end', null, 'Cartera'),
    })
  return out
}
