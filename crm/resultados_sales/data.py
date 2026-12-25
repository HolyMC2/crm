# Copyright (c) 2026, Doco México
# For license information, please see license.txt

"""Resultados — data access (works with Mercado shops or native ERPNext/Doco)."""

from __future__ import annotations

import json

import frappe
from frappe import _
from frappe.utils import add_days, flt, nowdate

from crm.resultados_sales import scope as sales_scope

LAYOUT_KEY = "mercado_resultados_layout"
MAX_LAYOUT_BYTES = 16 * 1024

OPTIONAL_INVOICE_FIELDS = (
	"is_financed",
	"financed_amount",
	"customer_offered_price",
	"enganche",
	"expected_settlement",
	"credit_provider",
	"credit_plan",
)
OPTIONAL_ITEM_FIELDS = ("mercado_financed",)


def company_scope(user: str) -> set[str] | None:
	return sales_scope.company_scope(user)


def scoped_shops(user: str, shop: str | None, company: str | None = None) -> list[dict]:
	return sales_scope.scoped_shops(user, shop, company)


def profile_rows(shop_names: list[str] | list[dict]) -> list[dict]:
	"""Return [{parent, pos_profile}, ...] for the given shops (Mercado or Native)."""
	if not shop_names:
		return []
	if isinstance(shop_names[0], dict):
		# Fast path when native shop_rows already carry their pos_profiles.
		if not sales_scope.mercado_shops_active():
			return [
				{"parent": r["name"], "pos_profile": p}
				for r in shop_names
				for p in (r.get("pos_profiles") or ())
				if p
			]
		names = [r["name"] for r in shop_names]
	else:
		names = list(shop_names)

	if sales_scope.mercado_shops_active():
		if not frappe.db.exists("DocType", "Mercado Shop POS Profile"):
			return []
		return frappe.get_all(
			"Mercado Shop POS Profile",
			filters={"parenttype": "Mercado Shop", "parent": ["in", names]},
			fields=["parent", "pos_profile"],
		)

	if frappe.db.exists("DocType", "POS Store Profile"):
		rows = frappe.get_all(
			"POS Store Profile",
			filters={"parent": ["in", names]},
			fields=["parent", "pos_profile"],
		)
		if rows:
			return [dict(r) for r in rows]

	if frappe.db.exists("DocType", "POS Profile"):
		existing = frappe.get_all(
			"POS Profile",
			filters={"name": ["in", names], "disabled": 0},
			pluck="name",
		)
		return [{"parent": p, "pos_profile": p} for p in existing]
	return []


def profile_customers(profiles: list[str]) -> set[str]:
	"""Default customer of every scoped POS Profile — the identity a counter sale gets when nobody named the buyer."""
	if not profiles or not frappe.db.exists("DocType", "POS Profile"):
		return set()
	rows = frappe.get_all("POS Profile", filters={"name": ["in", profiles]}, fields=["customer"])
	return {r["customer"] for r in rows if r.get("customer")}


def _optional_select(doctype: str, alias: str, fields: tuple[str, ...]) -> str:
	"""Select only optional custom columns that actually exist on this tenant's DocType."""
	try:
		meta = frappe.get_meta(doctype)
		valid = set(meta.get_valid_columns())
	except Exception:
		valid = set()
	present = [f"{alias}.{f}" for f in fields if f in valid]
	return (", " + ", ".join(present)) if present else ""


def _pos_invoice_enabled(user: str | None = None) -> bool:
	"""True when ERPNext POS Invoice exists with unconsolidated support and the user can read it."""
	if not frappe.db.exists("DocType", "POS Invoice"):
		return False
	actor = user or frappe.session.user
	if not frappe.has_permission("POS Invoice", "read", user=actor):
		return False
	try:
		return frappe.get_meta("POS Invoice").has_field("consolidated_invoice")
	except Exception:
		return False


def invoice_rows(
	companies: list[str],
	d_from: str | None,
	d_to: str | None,
	*,
	shops: list[str] | None = None,
	shop_rows: list[dict] | None = None,
	user: str | None = None,
	include_pos_invoices: bool = True,
) -> list[dict]:
	"""Submitted Sales Invoices (plus unconsolidated ERPNext POS Invoices when present) of the window."""
	if not companies or not d_from or not d_to:
		return []
	extra = _optional_select("Sales Invoice", "si", OPTIONAL_INVOICE_FIELDS)
	cond = sales_scope.invoice_condition(
		"si", user=user, shops=shops, shop_rows=shop_rows, doctype="Sales Invoice"
	)
	rows = frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
		f"""
		SELECT si.name, si.posting_date, si.posting_time, si.grand_total,
		       si.is_return, si.pos_profile, si.set_warehouse, si.company,
		       si.owner, si.customer, si.customer_name{extra}
		FROM `tabSales Invoice` si
		WHERE si.docstatus = 1
		  AND si.posting_date BETWEEN %(d_from)s AND %(d_to)s
		  AND si.company IN %(companies)s
		  AND ({cond})
		""",
		{"d_from": d_from, "d_to": d_to, "companies": tuple(companies)},
		as_dict=True,
	)
	for r in rows:
		r["doctype"] = "Sales Invoice"

	if include_pos_invoices and not sales_scope.mercado_shops_active() and _pos_invoice_enabled(user):
		pos_extra = _optional_select("POS Invoice", "pi", OPTIONAL_INVOICE_FIELDS)
		pos_cond = sales_scope.invoice_condition(
			"pi", user=user, shops=shops, shop_rows=shop_rows, doctype="POS Invoice"
		)
		pos_rows = frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
			f"""
			SELECT pi.name, pi.posting_date, pi.posting_time, pi.grand_total,
			       pi.is_return, pi.pos_profile, pi.set_warehouse, pi.company,
			       pi.owner, pi.customer, pi.customer_name{pos_extra}
			FROM `tabPOS Invoice` pi
			WHERE pi.docstatus = 1
			  AND COALESCE(pi.consolidated_invoice, '') = ''
			  AND pi.posting_date BETWEEN %(d_from)s AND %(d_to)s
			  AND pi.company IN %(companies)s
			  AND ({pos_cond})
			""",
			{"d_from": d_from, "d_to": d_to, "companies": tuple(companies)},
			as_dict=True,
		)
		for r in pos_rows:
			r["doctype"] = "POS Invoice"
		rows.extend(pos_rows)
	return rows


def cancelled_rows(
	companies: list[str],
	d_from: str | None,
	d_to: str | None,
	*,
	shops: list[str] | None = None,
	shop_rows: list[dict] | None = None,
	user: str | None = None,
	include_pos_invoices: bool = True,
) -> list[dict]:
	"""Cancelled (docstatus=2) invoices."""
	if not companies or not d_from or not d_to:
		return []
	cond = sales_scope.invoice_condition(
		"si", user=user, shops=shops, shop_rows=shop_rows, doctype="Sales Invoice"
	)
	rows = frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
		f"""
		SELECT si.name, si.posting_date, si.grand_total, si.pos_profile,
		       si.set_warehouse, si.company, si.owner
		FROM `tabSales Invoice` si
		WHERE si.docstatus = 2
		  AND si.posting_date BETWEEN %(d_from)s AND %(d_to)s
		  AND si.company IN %(companies)s
		  AND ({cond})
		""",
		{"d_from": d_from, "d_to": d_to, "companies": tuple(companies)},
		as_dict=True,
	)
	for r in rows:
		r["doctype"] = "Sales Invoice"

	if include_pos_invoices and not sales_scope.mercado_shops_active() and _pos_invoice_enabled(user):
		pos_cond = sales_scope.invoice_condition(
			"pi", user=user, shops=shops, shop_rows=shop_rows, doctype="POS Invoice"
		)
		pos_rows = frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
			f"""
			SELECT pi.name, pi.posting_date, pi.grand_total, pi.pos_profile,
			       pi.set_warehouse, pi.company, pi.owner
			FROM `tabPOS Invoice` pi
			WHERE pi.docstatus = 2
			  AND COALESCE(pi.consolidated_invoice, '') = ''
			  AND pi.posting_date BETWEEN %(d_from)s AND %(d_to)s
			  AND pi.company IN %(companies)s
			  AND ({pos_cond})
			""",
			{"d_from": d_from, "d_to": d_to, "companies": tuple(companies)},
			as_dict=True,
		)
		for r in pos_rows:
			r["doctype"] = "POS Invoice"
		rows.extend(pos_rows)
	return rows


def item_rows(names: list[str], *, pos_names: list[str] | None = None) -> list[dict]:
	rows: list[dict] = []
	if names:
		extra = _optional_select("Sales Invoice Item", "sii", OPTIONAL_ITEM_FIELDS)
		rows.extend(
			frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
				f"""
				SELECT sii.parent, sii.item_code, sii.item_name, sii.item_group,
				       sii.qty, sii.amount, sii.base_net_amount, sii.incoming_rate,
				       sii.discount_amount, sii.distributed_discount_amount{extra}
				FROM `tabSales Invoice Item` sii
				WHERE sii.parent IN %(names)s
				""",
				{"names": tuple(names)},
				as_dict=True,
			)
		)
	if pos_names and frappe.db.exists("DocType", "POS Invoice Item"):
		pos_extra = _optional_select("POS Invoice Item", "pii", OPTIONAL_ITEM_FIELDS)
		rows.extend(
			frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
				f"""
				SELECT pii.parent, pii.item_code, pii.item_name, pii.item_group,
				       pii.qty, pii.amount, pii.base_net_amount, pii.incoming_rate,
				       pii.discount_amount, pii.distributed_discount_amount{pos_extra}
				FROM `tabPOS Invoice Item` pii
				WHERE pii.parent IN %(names)s
				""",
				{"names": tuple(pos_names)},
				as_dict=True,
			)
		)
	return rows


def payment_rows(names: list[str], *, pos_names: list[str] | None = None) -> list[dict]:
	"""POS payment splits of the given invoices. Non-POS invoices have no child rows here."""
	rows: list[dict] = []
	if names:
		rows.extend(
			frappe.db.sql(
				"""
				SELECT sip.parent, sip.mode_of_payment, sip.amount
				FROM `tabSales Invoice Payment` sip
				WHERE sip.parenttype = 'Sales Invoice'
				  AND sip.parent IN %(names)s
				""",
				{"names": tuple(names)},
				as_dict=True,
			)
		)
	if pos_names:
		rows.extend(
			frappe.db.sql(
				"""
				SELECT sip.parent, sip.mode_of_payment, sip.amount
				FROM `tabSales Invoice Payment` sip
				WHERE sip.parenttype = 'POS Invoice'
				  AND sip.parent IN %(names)s
				""",
				{"names": tuple(pos_names)},
				as_dict=True,
			)
		)
	return rows


def ar_snapshot(
	companies: list[str],
	*,
	shops: list[str] | None = None,
	shop_rows: list[dict] | None = None,
	user: str | None = None,
) -> dict:
	if not companies:
		return {"outstanding": 0.0, "count": 0, "overdue": 0.0, "overdue_count": 0}
	cond = sales_scope.invoice_condition(
		"`tabSales Invoice`", user=user, shops=shops, shop_rows=shop_rows, doctype="Sales Invoice"
	)
	row = frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
		f"""
		SELECT COALESCE(SUM(outstanding_amount),0) AS outstanding, COUNT(*) AS cnt,
		       COALESCE(SUM(CASE WHEN due_date < %(today)s THEN outstanding_amount ELSE 0 END),0) AS overdue,
		       SUM(CASE WHEN due_date < %(today)s THEN 1 ELSE 0 END) AS overdue_cnt
		FROM `tabSales Invoice`
		WHERE docstatus = 1 AND outstanding_amount > 0 AND company IN %(companies)s
		  AND ({cond})
		""",
		{"today": nowdate(), "companies": tuple(companies)},
		as_dict=True,
	)[0]
	return {
		"outstanding": round(flt(row["outstanding"]), 2),
		"count": int(row["cnt"] or 0),
		"overdue": round(flt(row["overdue"]), 2),
		"overdue_count": int(row["overdue_cnt"] or 0),
	}


def _day_bounds(d_from: str, d_to: str) -> tuple[str, str]:
	"""Half-open datetime bounds `[d_from 00:00:00, next_day 00:00:00)` so datetime indexes stay usable."""
	return f"{d_from} 00:00:00", f"{add_days(d_to, 1)} 00:00:00"


def customers_created(names: list[str], d_from: str, d_to: str) -> set[str]:
	"""Of the given customers, the ones whose record was created inside the window."""
	if not names:
		return set()
	start_dt, end_dt = _day_bounds(d_from, d_to)
	rows = frappe.db.sql(
		"""
		SELECT name FROM `tabCustomer`
		WHERE name IN %(names)s AND creation >= %(start_dt)s AND creation < %(end_dt)s
		""",
		{"names": tuple(names), "start_dt": start_dt, "end_dt": end_dt},
		as_dict=True,
	)
	return {r["name"] for r in rows}


def closing_shift_rows(profiles: list[str], d_from: str, d_to: str) -> list[dict]:
	"""One row per POS Closing Shift closed inside the window, with its difference summed over every mode of payment."""
	if not profiles or not frappe.db.exists("DocType", "POS Closing Shift"):
		return []
	start_dt, end_dt = _day_bounds(d_from, d_to)
	return frappe.db.sql(
		"""
		SELECT pcs.name, pcs.pos_profile,
		       COALESCE(SUM(d.difference), 0) AS difference
		FROM `tabPOS Closing Shift` pcs
		LEFT JOIN `tabPOS Closing Shift Detail` d
		       ON d.parent = pcs.name AND d.parenttype = 'POS Closing Shift'
		WHERE pcs.docstatus = 1
		  AND pcs.period_end_date >= %(start_dt)s AND pcs.period_end_date < %(end_dt)s
		  AND pcs.pos_profile IN %(profiles)s
		GROUP BY pcs.name, pcs.pos_profile
		""",
		{"profiles": tuple(profiles), "start_dt": start_dt, "end_dt": end_dt},
		as_dict=True,
	)


def flagged_cash_counts(profiles: list[str], d_from: str, d_to: str) -> int:
	"""POS custody cash counts of the scoped registers left in `Exception` and created inside the window."""
	if not profiles or not frappe.db.exists("DocType", "POS Cash Count"):
		return 0
	if not all(frappe.db.has_column("POS Cash Count", col) for col in ("state", "pos_profile")):
		return 0
	start_dt, end_dt = _day_bounds(d_from, d_to)
	row = frappe.db.sql(
		"""
		SELECT COUNT(*) AS cnt
		FROM `tabPOS Cash Count` c
		WHERE c.state = 'Exception'
		  AND c.pos_profile IN %(profiles)s
		  AND c.creation >= %(start_dt)s AND c.creation < %(end_dt)s
		""",
		{"profiles": tuple(profiles), "start_dt": start_dt, "end_dt": end_dt},
		as_dict=True,
	)[0]
	return int(row["cnt"] or 0)


def user_names(users: list[str]) -> dict[str, str]:
	if not users:
		return {}
	rows = frappe.get_all("User", filters={"name": ["in", users]}, fields=["name", "full_name"])
	return {r["name"]: (r["full_name"] or r["name"]) for r in rows}


def read_layout(user: str | None = None) -> dict | None:
	"""The caller's stored board layout, or None."""
	raw = frappe.defaults.get_user_default(LAYOUT_KEY, user or frappe.session.user)
	if not raw:
		return None
	try:
		parsed = json.loads(raw)
	except (TypeError, ValueError):
		return None
	return parsed if isinstance(parsed, dict) else None


def write_layout(layout) -> None:
	"""Store the layout verbatim."""
	parsed = layout
	if isinstance(parsed, str):
		try:
			parsed = json.loads(parsed)
		except (TypeError, ValueError):
			parsed = None
	if not isinstance(parsed, dict):
		frappe.throw(_("Invalid layout."), frappe.ValidationError)
		return
	version = parsed.get("version")
	if not isinstance(version, int) or isinstance(version, bool):
		frappe.throw(_("Layout requires a version."), frappe.ValidationError)
	blob = json.dumps(parsed, separators=(",", ":"))
	if len(blob.encode("utf-8")) > MAX_LAYOUT_BYTES:
		frappe.throw(_("Layout exceeds maximum size."), frappe.ValidationError)
	frappe.defaults.set_user_default(LAYOUT_KEY, blob)
