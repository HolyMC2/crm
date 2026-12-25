# Copyright (c) 2026, Doco México
# For license information, please see license.txt

"""What was sold and how it was paid, for a list of Sales Invoices / POS Invoices."""

from __future__ import annotations

import frappe

PREVIEW_PER_INVOICE = 3


def item_previews(
	names: list[str],
	per_invoice: int = PREVIEW_PER_INVOICE,
	*,
	doctype: str = "Sales Invoice",
) -> dict[str, dict]:
	"""`{invoice: {"count": n, "items": [{item_code, item_name, qty}, …]}}`, the first `per_invoice` lines in their `idx` order."""
	if not names:
		return {}
	table = "`tabPOS Invoice Item`" if doctype == "POS Invoice" else "`tabSales Invoice Item`"
	rows = frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
		f"""
		SELECT parent, item_code, item_name, qty
		FROM {table}
		WHERE parent IN %(names)s
		ORDER BY parent, idx
		""",
		{"names": tuple(names)},
		as_dict=True,
	)
	out: dict[str, dict] = {}
	for r in rows:
		entry = out.setdefault(r["parent"], {"count": 0, "items": []})
		entry["count"] += 1
		if len(entry["items"]) < per_invoice:
			entry["items"].append(
				{
					"item_code": r.get("item_code") or "",
					"item_name": r.get("item_name") or r.get("item_code") or "",
					"qty": float(r.get("qty") or 0),
				}
			)
	return out


def payments(names: list[str], *, doctype: str = "Sales Invoice") -> dict[str, list[dict]]:
	"""`{invoice: [{mode, amount}, …]}`."""
	if not names:
		return {}
	params = {"names": tuple(names), "parenttype": doctype}
	pos_rows = frappe.db.sql(
		"""
		SELECT parent, mode_of_payment, SUM(amount) AS amount
		FROM `tabSales Invoice Payment`
		WHERE parenttype = %(parenttype)s AND parent IN %(names)s AND amount != 0
		GROUP BY parent, mode_of_payment
		""",
		params,
		as_dict=True,
	)
	entry_rows = (
		frappe.db.sql(
			"""
			SELECT per.reference_name AS parent, pe.mode_of_payment,
			       SUM(per.allocated_amount) AS amount
			FROM `tabPayment Entry Reference` per
			JOIN `tabPayment Entry` pe ON pe.name = per.parent
			WHERE pe.docstatus = 1 AND per.reference_doctype = 'Sales Invoice'
			  AND per.reference_name IN %(names)s
			GROUP BY per.reference_name, pe.mode_of_payment
			""",
			{"names": tuple(names)},
			as_dict=True,
		)
		if doctype == "Sales Invoice"
		else []
	)
	out: dict[str, list[dict]] = {}
	for p in [*pos_rows, *entry_rows]:
		out.setdefault(p["parent"], []).append(
			{"mode": p.get("mode_of_payment") or "?", "amount": float(p.get("amount") or 0)}
		)
	return out
