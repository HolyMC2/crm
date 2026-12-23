"""What this shop works with, read from its own records: a page about lots or about making things shows only where there are some."""

import frappe

USES_KEY = "crm:shop_uses:v1"
USES_TTL = 600
# A trait is on with the first record that proves it, so nobody switches it on.
RECORDS = {
	"lots": (("Item", {"has_batch_no": 1, "disabled": 0}),),
	"serials": (("Item", {"has_serial_no": 1, "disabled": 0}),),
	"quality": (("Quality Inspection", {"docstatus": ["<", 2]}),),
	"quotes": (
		("Request for Quotation", {"docstatus": ["<", 2]}),
		("Supplier Quotation", {"docstatus": ["<", 2]}),
	),
	"makes": (("BOM", {"docstatus": ["<", 2]}), ("Work Order", {"docstatus": ["<", 2]})),
}


def _has(doctype: str, filters: dict) -> bool:
	return bool(frappe.db.table_exists(doctype) and frappe.db.exists(doctype, filters))


def read() -> list[str]:
	return [trait for trait, records in RECORDS.items() if any(_has(*record) for record in records)]


def shop_uses() -> list[str]:
	"""The traits of this shop, up to USES_TTL seconds old. They say what kind of shop it is and nothing of a record, so anyone who opens Muelle gets them."""
	kept = frappe.cache.get_value(USES_KEY, expires=True)
	if kept is None:
		kept = read()
		frappe.cache.set_value(USES_KEY, kept, expires_in_sec=USES_TTL)
	return kept
