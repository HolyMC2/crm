"""A serial number's life for its record in Documentos: bought, moved, sold, returned, claimed and repaired, newest first. An event whose document the worker may not read keeps its kind and day, without the party or the link."""

import frappe
from frappe import _
from frappe.utils import cstr, get_datetime

LIMIT = 60
# Documents that move a unit: the field that names the other party, and what an
# inward and an outward one mean.
VOUCHERS = {
	"Purchase Receipt": ("supplier_name", "compra", "devuelta"),
	"Purchase Invoice": ("supplier_name", "compra", "devuelta"),
	"Delivery Note": ("customer_name", "regreso", "venta"),
	"Sales Invoice": ("customer_name", "regreso", "venta"),
	"POS Invoice": ("customer_name", "regreso", "venta"),
	"Stock Entry": (None, "entrada", "salida"),
	"Stock Reconciliation": (None, "ajuste", "ajuste"),
}


@frappe.whitelist()
def vida(name: str):
	"""{events: [{kind, at, doctype, name, party, warehouse, from, status}], more} of one Serial No the worker may read."""
	serial = frappe.get_doc("Serial No", name)
	serial.check_permission("read")
	events = [*_moves(serial), *_claims(serial.name), *_repairs(serial.name)]
	events.sort(key=lambda event: event["at"], reverse=True)
	return {"events": events[:LIMIT], "more": len(events) > LIMIT}


def _event(kind, at, doctype=None, name=None, **said):
	readable = bool(doctype and name and frappe.has_permission(doctype, "read", doc=name))
	out = {"kind": kind, "at": cstr(get_datetime(at)), "doctype": doctype, "name": name if readable else None}
	return out | ({key: value for key, value in said.items() if value} if readable else {})


def _moves(serial):
	parents = frappe.get_all(
		"Serial and Batch Entry", filters={"serial_no": serial.name}, pluck="parent", limit=LIMIT * 2
	)
	meta = frappe.get_meta("Serial and Batch Bundle")
	when = "posting_datetime" if meta.has_field("posting_datetime") else "creation"
	bundles = frappe.get_all(
		"Serial and Batch Bundle",
		filters={"name": ["in", parents or [""]], "docstatus": 1, "is_cancelled": 0},
		fields=["voucher_type", "voucher_no", "type_of_transaction", "warehouse", f"{when} as at"],
		order_by=f"{when} asc",
	)
	# A transfer writes two bundles for one document: out of one place, into another.
	by_voucher = {}
	for row in bundles:
		move = by_voucher.setdefault((row.voucher_type, row.voucher_no), {"at": row.at})
		move["out" if row.type_of_transaction == "Outward" else "in"] = row.warehouse
	if not by_voucher and serial.get("reference_doctype") and serial.get("reference_name"):
		# Received before bundles existed: the serial still names its first document.
		by_voucher[(serial.reference_doctype, serial.reference_name)] = {
			"at": serial.get("posting_date") or serial.creation,
			"in": serial.warehouse,
		}
	return [_move(doctype, name, move) for (doctype, name), move in by_voucher.items()]


def _move(doctype, name, move):
	party_field, inward, outward = VOUCHERS.get(doctype, (None, "entrada", "salida"))
	came, left = move.get("in"), move.get("out")
	kind = "traslado" if came and left else inward if came else outward
	party = frappe.db.get_value(doctype, name, party_field) if party_field else None
	return _event(
		kind,
		move["at"],
		doctype,
		name,
		party=party,
		warehouse=_place(came or left),
		origin=_place(came and left),
	)


def _place(warehouse):
	return frappe.get_cached_value("Warehouse", warehouse, "warehouse_name") if warehouse else None


def _claims(serial):
	if not frappe.db.exists("DocType", "Warranty Claim"):
		return []
	rows = frappe.get_all(
		"Warranty Claim",
		filters={"serial_no": serial, "docstatus": ["<", 2]},
		fields=["name", "complaint_date", "creation", "status", "customer_name"],
		limit=LIMIT,
	)
	return [
		_event(
			"garantia",
			row.complaint_date or row.creation,
			"Warranty Claim",
			row.name,
			party=row.customer_name,
			status=row.status,
		)
		for row in rows
	]


def _repairs(serial):
	"""Taller's orders for this unit, where the shop has Taller."""
	if not frappe.db.exists("DocType", "Repair Order Serial No"):
		return []
	orders = frappe.get_all(
		"Repair Order Serial No",
		filters={"serial_no": serial, "parenttype": "Repair Order"},
		pluck="parent",
		limit=LIMIT,
		distinct=True,
	)
	rows = frappe.get_all(
		"Repair Order",
		filters={"name": ["in", orders or [""]], "docstatus": ["<", 2]},
		fields=["name", "creation", "status"],
	)
	return [
		_event(
			"reparacion", row.creation, "Repair Order", row.name, status=_(row.status) if row.status else None
		)
		for row in rows
	]
