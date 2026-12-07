"""One read per record page: Deal 360 and the contact record, in one round trip.

Each page used to fire its reads as its parts mounted, one wave per lazy chunk
(Deal 360: 21 calls in four waves; the contact: 11 in six). A page read runs those
same reads in-process when the tap starts, and the page's parts take their answer
from it instead of asking again.

Every read is the whitelisted endpoint the part already calls, run with the same
arguments as the signed-in user, so each keeps its own permission checks: no read
gets wider than the endpoint it replaces. A read that fails or is refused answers
`ok: False` and the part asks its own endpoint, as before; it never blanks the page.
The old endpoints stay for every other caller.
"""

import frappe

DEAL_FIELDS = [
	"deal_name",
	"status",
	"lead",
	"mobile_no",
	"first_name",
	"lead_name",
	"deal_owner",
	"pipeline",
]
OVERVIEW_FIELDS = [
	"deal_name",
	"status",
	"deal_owner",
	"currency",
	"expected_deal_value",
	"expected_closure_date",
	"next_activity_task",
	"next_activity_title",
	"next_activity_at",
	"next_activity_type",
]
LEAD_FIELDS = ["lead_score", "score_grade", "lead_name", "mobile_no"]
REPAIR_FIELDS = ["name", "device_model", "status", "quote_amount", "balance_due"]

# Contactos route source → the DocType its record is (crm frontend utils/contactos SOURCE_TYPES).
SOURCE_TYPES = {
	"contact": "Contact",
	"customer": "Customer",
	"supplier": "Supplier",
	"organization": "CRM Organization",
	"lead": "Lead",
	"crm-lead": "CRM Lead",
	"address": "Address",
}


# Every caller passes `method` as a string literal: a request never picks the function.
def _read(method: str, args: dict) -> dict:
	"""One part: the whitelisted `method` with `args`, as the signed-in user, never raising."""
	entry = {"method": method, "args": args}
	if method.split(".", 1)[0] not in frappe.get_installed_apps():
		return {**entry, "ok": False, "off": True}
	try:
		fn = frappe.get_attr(method)
		if fn not in frappe.whitelisted:
			return {**entry, "ok": False, "off": True}
		data = fn(**args)
	except frappe.PermissionError:
		frappe.clear_last_message()
		return {**entry, "ok": False, "denied": True}
	except (ImportError, AttributeError):
		return {**entry, "ok": False, "off": True}
	except Exception:
		frappe.logger("crm.record_page").exception("Record page part failed: %s", method)
		frappe.clear_last_message()
		return {**entry, "ok": False, "failed": True}
	return {**entry, "ok": True, "data": data}


def _wanted(parts, key: str) -> bool:
	return not parts or key in parts


def _parts(parts) -> set[str]:
	if isinstance(parts, str):
		parts = frappe.parse_json(parts) if parts.startswith("[") else parts.split(",")
	return {str(p).strip() for p in parts or [] if str(p).strip()}


def _require_user():
	if frappe.session.user == "Guest":
		raise frappe.PermissionError


@frappe.whitelist(methods=["GET", "POST"])
def deal(name: str, parts: str | list | None = None) -> dict:
	"""Deal 360's reads for `name`. `parts` picks groups (default: all).

	The header read decides the page: a deal this user cannot read answers
	`state` missing or denied and nothing else, as Deal 360's own check did.
	"""
	_require_user()
	parts = _parts(parts)
	header = _read(
		"frappe.client.get_value",
		{"doctype": "CRM Deal", "filters": name, "fieldname": DEAL_FIELDS},
	)
	if not header["ok"]:
		return {"state": "denied" if header.get("denied") else "error", "reads": []}
	if not header["data"]:
		return {"state": "missing", "reads": []}
	reads = [header]
	ref = {"reference_doctype": "CRM Deal", "reference_name": name}
	record = {"reference_type": "CRM Deal", "reference_name": name}
	if _wanted(parts, "header"):
		lead = header["data"].get("lead")
		if lead:
			reads.append(
				_read(
					"frappe.client.get_value",
					{"doctype": "CRM Lead", "filters": lead, "fieldname": LEAD_FIELDS},
				)
			)
		reads.append(_read("crm.pipeline.api.get_pipelines", {"include_archived": True}))
		reads.append(
			_read(
				"frappe.client.get_value",
				{"doctype": "CRM Deal", "filters": name, "fieldname": OVERVIEW_FIELDS},
			)
		)
		reads.append(_read("crm.pipeline.api.get_deal_amounts", {"names": [name]}))
		if "taller" in frappe.get_installed_apps():
			reads.append(
				_read(
					"frappe.client.get_list",
					{
						"doctype": "Repair Order",
						"filters": {"crm_deal": name},
						"fields": REPAIR_FIELDS,
						"order_by": "creation desc",
						"limit_page_length": 20,
					},
				)
			)
		if "frappe_whatsapp" in frappe.get_installed_apps():
			# The header's 24-hour WhatsApp window: the last incoming message.
			reads.append(
				_read(
					"frappe.client.get_list",
					{
						"doctype": "WhatsApp Message",
						"fields": ["creation"],
						"filters": {
							"reference_doctype": "CRM Deal",
							"reference_name": name,
							"type": "Incoming",
						},
						"order_by": "creation desc",
						"limit_page_length": 1,
					},
				)
			)
		if _sales_docs_enabled():
			reads.append(_read("doco_marketing.api.sales_docs.get_deal_sales_summary", {"deal": name}))
		reads.append(_read("doco_marketing.api.cadence.enrollment_status", {"deal": name}))
		reads.append(_read("doco_marketing.api.inbox.get_contact_card", ref))
		reads.append(_read("doco_marketing.api.auto_reply.pending_for_ref", ref))
	if _wanted(parts, "record"):
		reads.append(
			_read(
				"crm.api.conversation_threads.list_for_reference",
				{"doctype": "CRM Deal", "name": name, "cursor": None},
			)
		)
		reads.append(_read("doco.pendientes.api.on_record", record))
		reads.append(_read("doco.proyectos.api.de_registro", record))
	return {"state": "ok", "reads": reads}


def _sales_docs_enabled() -> bool:
	try:
		from doco_marketing.services import sales_docs
	except ImportError:
		return False
	try:
		return bool(sales_docs.enabled())
	except Exception:
		return False


@frappe.whitelist(methods=["GET", "POST"])
def contact(source: str, name: str, parts: str | list | None = None) -> dict:
	"""The contact record's reads (Contactos `/contactos/:source/:name`). `parts` picks groups.

	The record read decides the page: when it is refused or fails, `state` says so
	and the page asks `doco.contactos.api.get_record` itself for its own message.
	The "rest" group (files, overview, Actividad, mail) never waits for the record:
	the page asks it beside the "record" group, so the record paints first.
	"""
	_require_user()
	parts = _parts(parts)
	doctype = SOURCE_TYPES.get(source)
	reads = []
	if _wanted(parts, "record"):
		record = _read("doco.contactos.api.get_record", {"source": source, "name": name})
		if not record["ok"]:
			state = "off" if record.get("off") else "denied" if record.get("denied") else "error"
			return {"state": state, "reads": []}
		reads.append(record)
		reads.append(_read("doco.contactos.api.bootstrap", {}))
		reads.append(_read("doco_marketing.api.contact360.get_contact360_sections", {}))
		for status in ("Closed", "Cancelled"):
			reads.append(
				_read("doco.contactos.api.list_followups", {"source": source, "name": name, "status": status})
			)
		data = record["data"] or {}
		parent = {"doctype": data.get("doctype") or doctype, "name": data.get("name") or name}
		if parent["doctype"]:
			reads.append(
				_read(
					"doco.pendientes.api.on_record",
					{"reference_type": parent["doctype"], "reference_name": parent["name"]},
				)
			)
			reads.append(_read("doco.docoutils.assistant.memorias_api.listar", dict(parent)))
	if _wanted(parts, "rest") and doctype:
		reads.append(
			_read(
				"doco.docoutils.documents.bandeja.record_files",
				{"reference_doctype": doctype, "reference_name": name},
			)
		)
		if doctype == "Contact":
			reads.append(
				_read(
					"doco_marketing.api.contact360.get_contact_overview", {"contact": name, "customer": None}
				)
			)
		reads.append(_read("crm.api.documentos.timeline", {"doctype": doctype, "name": name}))
		reads.append(_read("crm.api.correo.hilo", {"doctype": doctype, "name": name}))
	return {"state": "ok", "reads": reads}
