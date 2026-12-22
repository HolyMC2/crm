"""Whether a person may see what the merchandise cost (hook `muelle_cost_hidden`), and a stock document without those figures."""

import frappe

HOOK = "muelle_cost_hidden"
# What the stock ledger writes, and the recipes and orders built on it, with the fields (their
# own or their rows') that say a cost. A Stock Entry and a Stock Reconciliation are not here:
# whoever makes one types its cost.
DOCTYPES = frozenset(
	{
		"BOM",
		"Batch",
		"Bin",
		"Landed Cost Voucher",
		"Serial No",
		"Serial and Batch Bundle",
		"Stock Ledger Entry",
		"Work Order",
	}
)
FIELDS = frozenset(
	{
		"additional_costs",
		"amount",
		"amount_difference",
		"applicable_charges",
		"avg_rate",
		"base_amount",
		"base_rate",
		"base_total_cost",
		"basic_amount",
		"basic_rate",
		"current_amount",
		"current_valuation_rate",
		"difference_amount",
		"incoming_rate",
		"operating_cost",
		"outgoing_rate",
		"purchase_rate",
		"raw_material_cost",
		"rate",
		"stock_queue",
		"stock_value",
		"stock_value_difference",
		"total_additional_costs",
		"total_amount",
		"total_cost",
		"total_incoming_value",
		"total_outgoing_value",
		"valuation_rate",
		"value_difference",
	}
)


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


def strip(doc) -> None:
	"""Take the cost figures out of a stock document (already loaded for reading) when the worker may not see them. A draft they may write keeps them: they fill them in."""
	if doc.doctype not in DOCTYPES or not hidden():
		return
	if doc.meta.is_submittable and not doc.docstatus:
		if frappe.has_permission(doc.doctype, "write", doc=doc):
			return
	rows = [row for df in doc.meta.get_table_fields() for row in doc.get(df.fieldname) or []]
	for part in (doc, *rows):
		for field in FIELDS & part.__dict__.keys():
			part.set(field, None)
