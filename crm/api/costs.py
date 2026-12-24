"""What the merchandise cost, kept from whoever must not see it: the app that hides it says from whom (hook `muelle_cost_hidden`), which fields of a doctype are one (`muelle_cost_fields`) and what is left of a list's question without them (`muelle_cost_query`)."""

import frappe

HOOK = "muelle_cost_hidden"
FIELDS_HOOK = "muelle_cost_fields"
QUERY_HOOK = "muelle_cost_query"
# Whoever makes one of these types its cost: their own draft shows it to them, here as in Desk.
TYPED = frozenset({"BOM", "Landed Cost Voucher", "Stock Entry", "Stock Reconciliation", "Work Order"})


def hidden(user: str | None = None) -> bool:
	user = user or frappe.session.user
	for path in frappe.get_hooks(HOOK) or []:
		try:
			if frappe.get_attr(path)(user):
				return True
		except Exception:
			frappe.logger("crm.costs").exception("muelle_cost_hidden hook failed: %s", path)
			return True
	return False


def _fields(doctype: str) -> frozenset[str]:
	return frozenset().union(
		*(frappe.get_attr(path)(doctype) for path in frappe.get_hooks(FIELDS_HOOK) or [])
	)


def hidden_fields(doctype: str) -> frozenset[str]:
	"""The names that say a cost on `doctype`, for whoever may not see it; none for anyone else."""
	return _fields(doctype) if hidden() else frozenset()


def query(doctype: str, **asked) -> dict:
	"""What a page asks a list of `doctype` with (`fields`, `filters`, `or_filters`, `order_by`), without its costs for whoever may not see them: a list found, counted or ordered by a cost tells it. The same keys come back, None where nothing is left."""
	if not hidden():
		return asked
	left = asked
	for path in frappe.get_hooks(QUERY_HOOK) or []:
		left = frappe.get_attr(path)(doctype, left)
	return {key: left.get(key) for key in asked}


def _typing(doc) -> bool:
	return (
		doc.doctype in TYPED
		and not doc.get("__islocal")
		and not doc.get("docstatus")
		and doc.get("owner") == frappe.session.user
	)


def strip(doc) -> None:
	"""Take the costs out of a document already loaded for reading, and out of its rows, when the person may not see them."""
	if _typing(doc) or not hidden():
		return
	rows = [row for df in doc.meta.get_table_fields() for row in doc.get(df.fieldname) or []]
	for part in (doc, *rows):
		for field in _fields(part.doctype) & part.__dict__.keys():
			part.set(field, None)
