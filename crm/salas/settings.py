"""Salas Settings, read once per request from a site cache and checked when saved.

`get()` is what every hook asks first (a record save, a Desk form's timeline): a dict from
Redis, so a site with rooms off pays one cache read and nothing else.
"""

import frappe
from frappe import _
from frappe.utils import cint

from crm.salas import rules

DOCTYPE = "Salas Settings"
CACHE_KEY = "crm_salas_settings"
TYPE_TABLE = "record_types"
# How an app's assistant takes part in rooms (the app reads them; crm only keeps them).
BOT_FIELDS = ("bot_follows_all", "bot_card_first")
# People outside the business (crm.salas.outside): the switch, the kinds the owner allows, and
# whether a worker whose phone confirmed their number is reached without review.
OUTSIDE_FIELDS = {
	"outside_enabled": "externals_enabled",
	"outside_suppliers": "externals_suppliers",
	"outside_contacts": "externals_contacts",
	"outside_workers": "externals_workers",
	"workers_direct": "workers_direct",
}
OUTSIDE_DEFAULTS = {
	"externals_enabled": 0,
	"externals_suppliers": 1,
	"externals_contacts": 1,
	"externals_workers": 1,
	"workers_direct": 1,
}
# An app whose assistant joins rooms names a function → {user, name} (or None while it cannot).
BOT_HOOK = "salas_bot"
# People an app knows a record names beyond its fields: {doctype: {"_name": {label, people, suggest}}},
# `people` a function of the record → users (a repair order's branch manager).
SOURCES_HOOK = "salas_member_sources"
# The rule a record type starts with when an app knows it better than its metadata:
# {doctype: "dotted.path"}, a function of the doctype → {members, closed_field, closed_values}.
PRESETS_HOOK = "salas_type_presets"
# Records that can never hold a room: the rooms themselves and the framework's plumbing.
NEVER = frozenset(
	{
		"Sala",
		"Sala Miembro",
		"Sala Mensaje",
		"Sala Entrega",
		"Salas Settings",
		"DocType",
		"User",
		"Role",
		"File",
		"Comment",
		"Version",
		"Communication",
		"Notification Log",
		"ToDo",
		"Error Log",
	}
)


def get():
	"""{enabled, archive_after_days, show_text, bot_follows_all, bot_card_first, outside: {enabled,
	kinds: {Supplier, Contact, Employee}, workers_direct}, types: {doctype: {members, closed_field,
	closed_values}}} for this site."""
	return frappe.cache.get_value(CACHE_KEY, _load)


def clear_cache(*_args, **_kwargs):
	frappe.cache.delete_value(CACHE_KEY)


def _load():
	if not frappe.db.exists("DocType", DOCTYPE):
		return {
			"enabled": False,
			"archive_after_days": rules.ARCHIVE_DAYS_DEFAULT,
			"show_text": False,
			"bot_follows_all": False,
			"bot_card_first": False,
			"outside": _outside({}),
			"types": {},
		}
	doc = frappe.get_cached_doc(DOCTYPE)
	types = {}
	for row in doc.get(TYPE_TABLE) or []:
		if not row.record_doctype or row.record_doctype in types:
			continue
		types[row.record_doctype] = {
			"members": rules.member_fields(row.member_fields),
			"closed_field": (row.closed_field or "").strip(),
			"closed_values": rules.split_list(row.closed_values),
		}
	return {
		"enabled": bool(cint(doc.enabled)),
		"archive_after_days": rules.archive_days(doc.archive_after_days),
		"show_text": bool(cint(doc.show_text_in_notifications)),
		"bot_follows_all": bool(cint(doc.get("bot_follows_all"))),
		"bot_card_first": bool(cint(doc.get("bot_card_first"))),
		"outside": _outside(doc),
		"types": types,
	}


def _value(doc, field):
	"""A Check of the settings, its default while the field is not there yet."""
	value = doc.get(field) if hasattr(doc, "get") else None
	return bool(cint(OUTSIDE_DEFAULTS[field] if value is None else value))


def _outside(doc):
	return {
		"enabled": _value(doc, "externals_enabled"),
		"kinds": {
			"Supplier": _value(doc, "externals_suppliers"),
			"Contact": _value(doc, "externals_contacts"),
			"Employee": _value(doc, "externals_workers"),
		},
		"workers_direct": _value(doc, "workers_direct"),
	}


def outside_sender():
	"""An installed app reaches people outside (crm.salas.outside), so the page offers them."""
	return bool(frappe.get_hooks("salas_outside_send"))


def enabled():
	return get()["enabled"]


def type_rule(doctype):
	"""The rule of a record type with rooms on, or None (rooms off, or not this type)."""
	data = get()
	if not data["enabled"]:
		return None
	return data["types"].get(doctype)


def room_bot():
	"""The assistant an installed app puts in rooms, {user, name}, or None."""
	for path in reversed(frappe.get_hooks(BOT_HOOK) or []):
		try:
			bot = frappe.get_attr(path)()
		except Exception:
			frappe.log_error(frappe.get_traceback(), "salas: room bot")
			continue
		if isinstance(bot, dict) and bot.get("user"):
			return {"user": bot["user"], "name": bot.get("name") or bot["user"]}
	return None


def can_hold_rooms(doctype):
	"""A doctype a room may be tied to: a real, non-single, non-child document type."""
	if not doctype or doctype in NEVER or not frappe.db.exists("DocType", doctype):
		return False
	meta = frappe.get_meta(doctype)
	return not (meta.istable or meta.issingle or meta.is_virtual)


def _fields(meta):
	return [
		{
			"fieldname": f.fieldname,
			"fieldtype": f.fieldtype,
			"options": f.options,
			"label": _(f.label or ""),
			"read_only": f.read_only,
			"hidden": f.hidden,
		}
		for f in meta.fields
		if f.fieldname
	]


def member_sources(doctype):
	"""The people sources installed apps name for `doctype` (rules.app_sources)."""
	hooks = frappe.get_hooks(SOURCES_HOOK) or {}
	return rules.app_sources(hooks.get(doctype) if isinstance(hooks, dict) else None)


def member_options(doctype):
	meta = frappe.get_meta(doctype)
	labels = {
		rules.ASSIGNED: _("Assigned to"),
		rules.OWNER: _("Created by"),
		rules.CONFIRMED: _("Who confirmed it"),
	}
	out = []
	sources = member_sources(doctype)
	for option in rules.member_field_options(_fields(meta), bool(meta.is_submittable), sources):
		if option["kind"] == "app":
			option["label"] = _(option["label"])
		option["label"] = labels.get(option["fieldname"]) or option["label"]
		out.append(option)
	return out


def closed_options(doctype):
	meta = frappe.get_meta(doctype)
	out = []
	for option in rules.closed_field_options(_fields(meta), bool(meta.is_submittable)):
		if option["fieldname"] == rules.DOCSTATUS:
			option["label"] = _("Cancelled")
			option["choices"] = [{"value": rules.CANCELLED, "label": _("Cancelled")}]
		elif option["fieldtype"] == "Check":
			# a switch closes the record when it is on: the choice reads as the switch («Disabled»)
			option["choices"] = [{"value": "1", "label": option["label"]}]
		else:
			option["choices"] = [{"value": value, "label": _(value)} for value in option["options"]]
		out.append(option)
	return out


def preset(doctype):
	"""The starting rule an installed app gives `doctype` (`salas_type_presets`), or None."""
	hooks = frappe.get_hooks(PRESETS_HOOK) or {}
	paths = hooks.get(doctype) if isinstance(hooks, dict) else None
	for path in reversed(paths or []):
		try:
			value = frappe.get_attr(path)(doctype)
		except Exception:
			frappe.log_error(frappe.get_traceback(), "salas: record type preset")
			continue
		if isinstance(value, dict):
			return value
	return None


def suggestion(doctype):
	"""Members and closed rule a new record type starts with (the owner changes them): an app's
	preset kept to what this doctype has, else what its metadata suggests."""
	start = rules.preset_rule(preset(doctype), member_options(doctype), closed_options(doctype))
	if start and start["members"]:
		return start
	meta = frappe.get_meta(doctype)
	fields = _fields(meta)
	field, values = rules.suggested_rule(fields, bool(meta.is_submittable))
	members = rules.suggested_members(fields, bool(meta.is_submittable), member_sources(doctype))
	return {"members": members, "closed_field": field, "closed_values": values}


def validate(doc):
	"""Salas Settings.validate: every row a doctype that can hold rooms, once; its member and
	closed fields its own; the delay in range."""
	doc.archive_after_days = rules.archive_days(doc.archive_after_days)
	seen = set()
	for row in doc.get(TYPE_TABLE) or []:
		doctype = row.record_doctype
		if not can_hold_rooms(doctype):
			frappe.throw(_("{0} cannot have rooms. Choose a kind of record.").format(_(doctype or "")))
		if doctype in seen:
			frappe.throw(_("{0} is listed twice. Keep one row.").format(_(doctype)))
		seen.add(doctype)
		allowed = {option["fieldname"] for option in member_options(doctype)}
		# a source of an app no longer installed names nobody: it leaves quietly
		fields = [
			name
			for name in rules.member_fields(row.member_fields)
			if name in allowed or not name.startswith("_")
		]
		unknown = [name for name in fields if name not in allowed]
		if unknown:
			frappe.throw(
				_("{0} has no field {1} that names a person. Pick one of its people fields.").format(
					_(doctype), ", ".join(unknown)
				)
			)
		row.member_fields = rules.join_list(fields)
		closed = (row.closed_field or "").strip()
		if closed:
			options = {option["fieldname"]: option for option in closed_options(doctype)}
			if closed not in options:
				frappe.throw(_("{0} has no field {1} that can close it.").format(_(doctype), closed))
			values = [v for v in rules.split_list(row.closed_values) if v in options[closed]["options"]]
			row.closed_values = rules.join_list(values)
		else:
			row.closed_values = ""
		row.closed_field = closed


# ── the owner's page and the bot ─────────────────────────────────────────────


def can_change():
	return bool(frappe.has_permission(DOCTYPE, "write"))


def require_change():
	if not can_change():
		frappe.throw(_("Only the owner changes how rooms work."), frappe.PermissionError)


def page():
	"""The settings page: values, each record type with its options, and what can be added."""
	data = get()
	doc = frappe.get_single(DOCTYPE)
	types = []
	for row in doc.get(TYPE_TABLE) or []:
		if not can_hold_rooms(row.record_doctype):
			continue
		types.append(
			{
				"doctype": row.record_doctype,
				"label": _(row.record_doctype),
				"members": rules.member_fields(row.member_fields),
				"closed_field": row.closed_field or "",
				"closed_values": rules.split_list(row.closed_values),
				"member_options": member_options(row.record_doctype),
				"closed_options": closed_options(row.record_doctype),
			}
		)
	return {
		"enabled": data["enabled"],
		"archive_after_days": rules.archive_days(doc.archive_after_days),
		"show_text": bool(cint(doc.show_text_in_notifications)),
		"bot": room_bot(),
		"bot_follows_all": bool(cint(doc.get("bot_follows_all"))),
		"bot_card_first": bool(cint(doc.get("bot_card_first"))),
		"outside": {**_outside(doc), "available": outside_sender()},
		"types": types,
		"can_change": can_change(),
	}


def candidates(query=""):
	"""Record types the owner may add: doctypes they can read that can hold rooms, by label."""
	query = (query or "").strip().lower()
	rows = frappe.get_all(
		"DocType",
		filters={"istable": 0, "issingle": 0, "is_virtual": 0},
		fields=["name", "module"],
		order_by="name asc",
	)
	taken = set(get()["types"])
	out = []
	for row in rows:
		if row.name in NEVER or row.name in taken:
			continue
		label = _(row.name)
		if query and query not in label.lower() and query not in row.name.lower():
			continue
		if not frappe.has_permission(row.name, "read"):
			continue
		out.append({"doctype": row.name, "label": label})
		if len(out) >= 30:
			break
	return out


def save(values):
	"""Write the page's values (any subset): enabled, archive_after_days, show_text,
	bot_follows_all, bot_card_first, the OUTSIDE_FIELDS, types. `types` replaces the whole list:
	[{doctype, members, closed_field, closed_values}]."""
	require_change()
	doc = frappe.get_single(DOCTYPE)
	if "enabled" in values:
		doc.enabled = 1 if values["enabled"] else 0
	if "archive_after_days" in values:
		doc.archive_after_days = rules.archive_days(values["archive_after_days"])
	if "show_text" in values:
		doc.show_text_in_notifications = 1 if values["show_text"] else 0
	for key in BOT_FIELDS:
		if key in values:
			doc.set(key, 1 if values[key] else 0)
	for key, field in OUTSIDE_FIELDS.items():
		if key in values:
			doc.set(field, 1 if values[key] else 0)
	if "types" in values:
		doc.set(TYPE_TABLE, [])
		for item in values["types"] or []:
			if not isinstance(item, dict):
				continue
			doc.append(
				TYPE_TABLE,
				{
					"record_doctype": item.get("doctype"),
					"member_fields": rules.join_list(item.get("members") or []),
					"closed_field": item.get("closed_field") or "",
					"closed_values": rules.join_list(item.get("closed_values") or []),
				},
			)
	doc.save()
	clear_cache()
	return page()


def add_type(doctype):
	"""Add a record type with its suggested members and closed rule (idempotent)."""
	require_change()
	if not can_hold_rooms(doctype):
		frappe.throw(_("{0} cannot have rooms. Choose a kind of record.").format(_(doctype or "")))
	doc = frappe.get_single(DOCTYPE)
	if any(row.record_doctype == doctype for row in doc.get(TYPE_TABLE) or []):
		return page()
	start = suggestion(doctype)
	doc.append(
		TYPE_TABLE,
		{
			"record_doctype": doctype,
			"member_fields": rules.join_list(start["members"]),
			"closed_field": start["closed_field"],
			"closed_values": rules.join_list(start["closed_values"]),
		},
	)
	doc.save()
	clear_cache()
	return page()


def remove_type(doctype):
	require_change()
	doc = frappe.get_single(DOCTYPE)
	doc.set(TYPE_TABLE, [row for row in doc.get(TYPE_TABLE) or [] if row.record_doctype != doctype])
	doc.save()
	clear_cache()
	return page()


# ── «Ajustes del negocio» (crm.business_settings) and the owner's bot ──────────

# Record types offered as one tap in «Ajustes del negocio» when the site has them; any other
# type is added on the Salas page. Common business records, no vertical's own.
COMMON_TYPES = (
	"CRM Deal",
	"CRM Lead",
	"Customer",
	"Supplier",
	"Purchase Order",
	"Material Request",
	"Sales Order",
	"Project",
	"Task",
	"Issue",
	"Warranty Claim",
)
EXTRA_TYPES_HOOK = "salas_record_types"


def offered_types():
	"""Record types the business-settings row offers: the configured ones, the ones installed
	apps list under `salas_record_types`, and the common ones present here."""
	out = list(get()["types"])
	for name in list(frappe.get_hooks(EXTRA_TYPES_HOOK) or []) + list(COMMON_TYPES):
		if name not in out and can_hold_rooms(name):
			out.append(name)
	return out[:15]


def business_types():
	return list(get()["types"])


def set_business_type(value, on):
	if on:
		add_type(value)
	else:
		remove_type(value)


# People outside the business as one «Ajustes del negocio» choice: which kinds may join rooms.
OUTSIDE_KINDS = {
	"Supplier": "externals_suppliers",
	"Contact": "externals_contacts",
	"Employee": "externals_workers",
}


def outside_kinds():
	kinds = get()["outside"]["kinds"]
	return [kind for kind in OUTSIDE_KINDS if kinds.get(kind)]


def set_outside_kind(value, on):
	if value not in OUTSIDE_KINDS:
		frappe.throw(_("Choose a supplier, a contact or a worker."))
	key = next(k for k, field in OUTSIDE_FIELDS.items() if field == OUTSIDE_KINDS[value])
	save({key: bool(on)})
