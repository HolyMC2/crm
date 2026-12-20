"""«Registrar llamada»: a call the worker logs by hand, with the person it was with and the shop's line."""

from __future__ import annotations

import re

import frappe
from frappe import _
from frappe.utils import add_to_date, cint, cstr, now_datetime

from crm.utils import buscar

DOCTYPE = "CRM Call Log"
AGENT = "CRM Telephony Agent"
TYPES = ("Incoming", "Outgoing")
OUTCOMES = ("Completed", "No Answer", "Busy")
PEOPLE = ("Contact", "CRM Deal", "CRM Lead")
PICKS = 8
LONGEST = 24 * 60 * 60
REQUEST = re.compile(r"^[A-Za-z0-9-]{8,64}$")
ROW_FIELDS = (
	"name",
	"type",
	"status",
	"from",
	"to",
	"duration",
	"start_time",
	"reference_doctype",
	"reference_docname",
)


def _digits(value) -> str:
	return re.sub(r"\D", "", cstr(value))


def people(q: str = "", doctype: str = "", name: str = "") -> list[dict]:
	"""Contacts, deals and leads the caller may read that match the words or the number, each with its phone; one of them when `doctype` and `name` are given."""
	if doctype or name:
		return [row for row in [_one(doctype, name)] if row]
	text = cstr(q).strip()[:80]
	if len(text) < 2:
		return []
	found = _contacts(text) + _deals(text) + _leads(text)
	return found[:PICKS]


def _one(doctype: str, name: str) -> dict | None:
	if doctype not in PEOPLE or not name or not frappe.has_permission(doctype, "read", name):
		return None
	if doctype == "Contact":
		row = frappe.db.get_value(doctype, name, ["name", "full_name", "mobile_no", "phone"], as_dict=True)
		return _pick(doctype, row, row.full_name) if row else None
	if doctype == "CRM Deal":
		from crm.api.palette import deal_title

		fields = [
			f
			for f in ("deal_name", "organization", "lead_name", "first_name", "last_name")
			if _has(doctype, f)
		]
		row = frappe.db.get_value(
			doctype, name, ["name", "mobile_no", "phone", "email", *fields], as_dict=True
		)
		return _pick(doctype, row, deal_title(row)) if row else None
	row = frappe.db.get_value(
		doctype, name, ["name", "lead_name", "first_name", "last_name", "mobile_no", "phone"], as_dict=True
	)
	return _pick(doctype, row, _lead_label(row)) if row else None


def _has(doctype, field) -> bool:
	return frappe.get_meta(doctype).has_field(field)


def _pick(doctype, row, label) -> dict:
	return {
		"doctype": doctype,
		"name": row.name,
		"label": label or row.name,
		"phone": row.get("mobile_no") or row.get("phone") or "",
	}


def _lead_label(row) -> str:
	return row.lead_name or " ".join(p for p in (row.first_name, row.last_name) if p) or row.name


def _contacts(text: str) -> list[dict]:
	"""Contactos' own lookup when installed (any spelling of a name or a number), else a permission-filtered list."""
	if not frappe.has_permission("Contact", "read"):
		return []
	fields = ["name", "full_name", "mobile_no", "phone"]
	try:
		from doco.contactos.api import lookup
	except ImportError:
		lookup = None
	if lookup:
		names = [row["name"] for row in lookup("contact", text).get("rows", [])][:PICKS]
		if not names:
			return []
		rows = {
			row.name: row
			for row in frappe.get_list("Contact", filters={"name": ["in", names]}, fields=fields)
		}
		return [_pick("Contact", rows[n], rows[n].full_name) for n in names if n in rows]
	return [
		_pick("Contact", row, row.full_name)
		for row in frappe.get_list(
			"Contact",
			or_filters=buscar.or_filters("Contact", ["full_name", "mobile_no", "phone"], text),
			fields=fields,
			order_by="modified desc",
			limit_page_length=PICKS,
		)
	]


def _deals(text: str) -> list[dict]:
	from crm.api.palette import search_deals

	return [
		{
			"doctype": "CRM Deal",
			"name": row["name"],
			"label": row["title"],
			"phone": row.get("mobile_no") or "",
		}
		for row in search_deals(text, limit=PICKS)
	]


def _leads(text: str) -> list[dict]:
	if not frappe.has_permission("CRM Lead", "read"):
		return []
	return [
		_pick("CRM Lead", row, _lead_label(row))
		for row in frappe.get_list(
			"CRM Lead",
			filters={"converted": 0},
			or_filters=buscar.or_filters(
				"CRM Lead", ["lead_name", "first_name", "last_name", "mobile_no", "phone"], text
			),
			fields=["name", "lead_name", "first_name", "last_name", "mobile_no", "phone"],
			order_by="modified desc",
			limit_page_length=PICKS,
		)
	]


def shop_line() -> str:
	"""The number the shop's calls go through: the worker's own line, else the one given to anyone; blank without telephony."""
	mine = frappe.db.get_value(AGENT, frappe.session.user, ["twilio_number", "exotel_number"], as_dict=True)
	if mine and (mine.twilio_number or mine.exotel_number):
		return mine.twilio_number or mine.exotel_number
	for field in ("twilio_number", "exotel_number"):
		numbers = frappe.get_all(AGENT, filters={field: ["is", "set"]}, pluck=field, limit=1)
		if numbers:
			return numbers[0]
	return ""


def log(
	request_id: str,
	direction: str,
	outcome: str,
	number: str,
	duration: int | str = 0,
	note: str = "",
	reference_doctype: str | None = None,
	reference_docname: str | None = None,
) -> dict:
	"""Log a call. The call is named after the request, so the same request sent again (a retry after a lost answer) answers with the call it logged and logs nothing new."""
	frappe.has_permission(DOCTYPE, "create", throw=True)
	request_id = cstr(request_id).strip()
	if not REQUEST.match(request_id):
		frappe.throw(_("This call could not be logged. Try again."))
	if frappe.db.exists(DOCTYPE, request_id):
		return _again(request_id)
	if direction not in TYPES or outcome not in OUTCOMES:
		frappe.throw(_("Choose whether the call came in or went out, and how it went."))
	# what the worker typed, kept as the numbers Twilio writes: digits and a leading «+»
	number = re.sub(r"(?!^\+)[^\d]", "", cstr(number).strip())[:20]
	if len(_digits(number)) < 7:
		frappe.throw(_("Write the number of the person you talked to."))
	if reference_doctype or reference_docname:
		if bool(reference_doctype) != bool(reference_docname):
			frappe.throw(_("You cannot log a call for this record."), frappe.PermissionError)
		if reference_doctype not in PEOPLE or not frappe.has_permission(
			reference_doctype, "read", reference_docname
		):
			frappe.throw(_("You cannot log a call for this record."), frappe.PermissionError)
	seconds = min(max(cint(duration), 0), LONGEST) if outcome == "Completed" else 0
	ended = now_datetime()
	line = shop_line()
	doc = frappe.get_doc(
		{
			"doctype": DOCTYPE,
			"id": request_id,
			"type": direction,
			"status": outcome,
			"from": number if direction == "Incoming" else line,
			"to": line if direction == "Incoming" else number,
			"duration": seconds,
			"start_time": add_to_date(ended, seconds=-seconds),
			"end_time": ended,
			"telephony_medium": "Manual",
			"caller": frappe.session.user if direction == "Outgoing" else None,
			"receiver": frappe.session.user if direction == "Incoming" else None,
			"reference_doctype": reference_doctype or None,
			"reference_docname": reference_docname or None,
		}
	)
	# The shop's side stays blank when the shop has no telephony line.
	doc.flags.ignore_mandatory = not line
	try:
		doc.insert()
	except (frappe.DuplicateEntryError, frappe.QueryDeadlockError):
		# The same request sent twice at once: the first copy logged it.
		frappe.db.rollback()
		if frappe.db.exists(DOCTYPE, request_id):
			return _again(request_id)
		raise
	text = cstr(note).strip()
	if text:
		kept = frappe.get_doc({"doctype": "FCRM Note", "title": _("Call note"), "content": text}).insert(
			ignore_permissions=True
		)
		frappe.db.set_value(DOCTYPE, doc.name, "note", kept.name, update_modified=False)
	return _row(doc.name)


def _again(name: str) -> dict:
	if frappe.db.get_value(DOCTYPE, name, "owner") != frappe.session.user:
		frappe.throw(_("This call could not be logged. Try again."))
	return _row(name)


def _row(name: str) -> dict:
	return frappe.db.get_value(DOCTYPE, name, list(ROW_FIELDS), as_dict=True)
