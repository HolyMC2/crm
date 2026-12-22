// Profile loader (Shell SPEC §6 DD1): a curated profile per doctype, loaded lazily
// and merged over the generic one; any other readable doctype gets the generic
// profile with its registry entry, or a bare one on the generic floor.
import { profileBySlug, profileFor } from '../registry'
import { genericProfile } from './_generic'

// doctype → lazy module. Add a line here with your profile file (README.md).
// Keys may carry a slug when one doctype has several lists: 'Payment Entry:cobros'.
const CURATED = {
  // Ventas (D2)
  'Sales Order': () => import('./sales_order.js'),
  'Delivery Note': () => import('./delivery_note.js'),
  'POS Invoice': () => import('./pos_invoice.js'),
  'Payment Entry:cobros': () => import('./payment_entry_receive.js'),

  'Sales Invoice': () => import('./sales_invoice.js'),
  Quotation: () => import('./quotation.js'),
  'Stock Entry': () => import('./stock_entry.js'),
  'Stock Reconciliation': () => import('./stock_reconciliation.js'),
  // Compras y pagos (D3)
  'Material Request': () => import('./material_request.js'),
  'Request for Quotation': () => import('./request_for_quotation.js'),
  'Supplier Quotation': () => import('./supplier_quotation.js'),
  'Purchase Order': () => import('./purchase_order.js'),
  'Purchase Receipt': () => import('./purchase_receipt.js'),
  'Purchase Invoice': () => import('./purchase_invoice.js'),
  'Payment Entry:pagos': () => import('./payment_entry_pay.js'),
  // Efectivo: a register turn, either half (its record only; RECORD_ONLY).
  'POS Opening Shift': () => import('./pos_shift.js'),
  'POS Closing Shift': () => import('./pos_shift.js'),
  // Equipo owns the person's page; its «Datos» edit with these fields.
  Employee: () => import('./employee.js'),
  'Journal Entry': () => import('./journal_entry.js'),
  'Serial No': () => import('./serial_no.js'),
  // What happened and which document did it.
  'Stock Ledger Entry': () => import('./stock_ledger_entry.js'),
  'GL Entry': () => import('./gl_entry.js'),
  'Serial and Batch Bundle': () => import('./serial_and_batch_bundle.js'),
  Account: () => import('./account.js'),
  'Item Group': () => import('./item_group.js'),
  'Bank Transaction': () => import('./bank_transaction.js'),
  'POS Cash Movement': () => import('./pos_cash_movement.js'),
  // A day in someone's week.
  Attendance: () => import('./_dia.js'),
  'Employee Checkin': () => import('./_dia.js'),
  'Shift Assignment': () => import('./_dia.js'),
  'Leave Application': () => import('./_dia.js'),
  Warehouse: () => import('./warehouse.js'),
  User: () => import('./user.js'),
}
// Curated records whose lists stay on the generic floor (its columns and facets).
const RECORD_ONLY = new Set([
  'POS Opening Shift',
  'POS Closing Shift',
  'Employee',
  'Journal Entry',
  'Serial No',
  'Stock Ledger Entry',
  'GL Entry',
  'Serial and Batch Bundle',
  'Account',
  'Item Group',
  'Bank Transaction',
  'POS Cash Movement',
  'Attendance',
  'Employee Checkin',
  'Shift Assignment',
  'Leave Application',
  'Warehouse',
  'User',
])

/** The merged profile for a registry entry (or a bare doctype on the floor). */
export async function loadProfile({ doctype, entry = null }) {
  const base = entry || profileFor(doctype) || { doctype, slug: null }
  const slugKey = `${base.doctype}:${base.slug}`
  const loader = (base.slug && CURATED[slugKey]) || CURATED[base.doctype]
  const own = loader ? (await loader()).default : {}
  return { ...genericProfile, ...base, ...own, doctype: base.doctype }
}

export function loadProfileBySlug(slug, base) {
  const entry = profileBySlug(slug, base)
  return entry ? loadProfile({ doctype: entry.doctype, entry }) : null
}

/** A curated list profile: false for the floor's doctypes and RECORD_ONLY ones. */
export function hasCuratedProfile(doctype) {
  if (RECORD_ONLY.has(doctype)) return false
  return Object.keys(CURATED).some((key) => key.split(':')[0] === doctype)
}
