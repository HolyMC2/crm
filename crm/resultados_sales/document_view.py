# Copyright (c) 2026, Doco México
# For license information, please see license.txt

"""Read-only summary of one ERPNext document for Resultados' document sheet."""

from __future__ import annotations

import frappe
from frappe import _
from frappe.utils import flt

from crm.api import costs

#: The documents Resultados lists point at. Anything else is refused.
DOCTYPES = frozenset(
	{
		"Sales Invoice",
		"POS Invoice",
		"Delivery Note",
		"Purchase Invoice",
		"Purchase Receipt",
		"Stock Entry",
		"Stock Reconciliation",
		"POS Closing Shift",
	}
)

#: Header fields, in reading order; a field the doctype lacks is skipped.
HEADER_FIELDS = (
	"status",
	"posting_date",
	"posting_time",
	"customer",
	"customer_name",
	"supplier",
	"supplier_name",
	"company",
	"pos_profile",
	"posa_pos_opening_shift",
	"set_warehouse",
	"set_target_warehouse",
	"purpose",
	"stock_entry_type",
	"from_warehouse",
	"to_warehouse",
	"is_return",
	"return_against",
	"currency",
	"total_qty",
	"total",
	"discount_amount",
	"additional_discount_percentage",
	"net_total",
	"total_taxes_and_charges",
	"grand_total",
	"rounded_total",
	"outstanding_amount",
	"paid_amount",
	"change_amount",
	"total_amount",
	"difference_amount",
	"due_date",
	"posa_return_valid_upto",
	"is_financed",
	"credit_provider",
	"financing_compliance",
	"period_start_date",
	"period_end_date",
	"remarks",
)

#: Line fields; Stock Entry and Stock Reconciliation add their own.
ITEM_FIELDS = (
	"item_code",
	"item_name",
	"item_group",
	"image",
	"qty",
	"uom",
	"stock_uom",
	"price_list_rate",
	"discount_percentage",
	"rate",
	"amount",
	"warehouse",
	"s_warehouse",
	"t_warehouse",
	"current_qty",
	"quantity_difference",
	"valuation_rate",
	"current_valuation_rate",
	"amount_difference",
	"serial_no",
	"batch_no",
)
COST_LINE_FIELDS = frozenset({"valuation_rate", "current_valuation_rate", "amount_difference"})

PAYMENT_FIELDS = ("mode_of_payment", "amount")
TAX_FIELDS = ("description", "rate", "tax_amount", "included_in_print_rate")
SALES_TEAM_FIELDS = ("sales_person", "allocated_percentage")
RECONCILIATION_FIELDS = (
	"mode_of_payment",
	"opening_amount",
	"expected_amount",
	"closing_amount",
	"difference",
)

MAX_LINES = 200


def _plain(value):
	"""JSON-friendly scalars: dates and times as strings, Decimals as floats."""
	if value is None or isinstance(value, bool | int | float | str):
		return value
	try:
		return flt(value) if hasattr(value, "as_integer_ratio") else str(value)
	except Exception:
		return str(value)


def _pick(row, meta, fields) -> dict:
	return {f: _plain(row.get(f)) for f in fields if meta.has_field(f) and row.get(f) not in (None, "")}


def _table(doc, fieldname: str, fields) -> list[dict]:
	meta = doc.meta
	if not meta.has_field(fieldname):
		return []
	child_doctype = meta.get_field(fieldname).options
	child_meta = frappe.get_meta(child_doctype)
	return [_pick(row, child_meta, fields) for row in (doc.get(fieldname) or [])[:MAX_LINES]]


def _with_thumbs(items: list[dict]) -> list[dict]:
	"""Each line's ``thumb``: the small copy of its photo (doco's media layer) for the line's 44 px box, when it has one."""
	owners = {row["image"]: row.get("item_code") for row in items if row.get("image")}
	if not owners:
		return items
	try:
		from doco.docoutils.media.resolve import small_copy_urls
	except ImportError:
		return items
	try:
		copies = small_copy_urls(list(owners), owner_doctype="Item", owners=owners)
	except Exception:
		frappe.log_error(title="document sheet: media resolution failed", message=frappe.get_traceback())
		return items
	for row in items:
		if thumb := copies.get(row.get("image")):
			row["thumb"] = thumb
	return items


def get_summary(doctype: str, name: str) -> dict:
	if doctype not in DOCTYPES:
		frappe.throw(_("This document does not open here."), frappe.PermissionError)
	if not name or not frappe.db.exists(doctype, name):
		frappe.throw(_("Document {0} was not found.").format(name or ""))
	doc = frappe.get_doc(doctype, name)
	doc.check_permission("read")
	doc.apply_fieldlevel_read_permissions()
	costs.strip(doc)

	item_fields = (
		tuple(f for f in ITEM_FIELDS if f not in COST_LINE_FIELDS) if costs.hidden() else ITEM_FIELDS
	)
	header = _pick(doc, doc.meta, HEADER_FIELDS)
	lines = doc.get("items") or []
	payments = _table(doc, "payments", PAYMENT_FIELDS)
	reconciliation = _table(doc, "payment_reconciliation", RECONCILIATION_FIELDS)
	taxes = [row for row in _table(doc, "taxes", TAX_FIELDS) if flt(row.get("tax_amount"))]
	return {
		"doctype": doctype,
		"name": doc.name,
		"docstatus": doc.docstatus,
		"owner": doc.owner,
		"creation": _plain(doc.creation),
		"header": header,
		"items": _with_thumbs(_table(doc, "items", item_fields)),
		"items_total": len(lines),
		"payments": payments,
		"reconciliation": reconciliation,
		"taxes": taxes,
		"sales_team": _table(doc, "sales_team", SALES_TEAM_FIELDS),
	}
