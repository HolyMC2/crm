"""Salas API for the /crm SPA: thin, every rule in crm.salas.

Every call needs a signed-in staff account; each room call checks the caller is an active
member who can read the room's record (crm.salas.access.require_read), raising PermissionError
with the reason otherwise. Settings writes need write on Salas Settings.
"""

import json

import frappe
from frappe import _

from crm.salas import access, messages, outside, rooms, settings


def _staff():
	user = frappe.session.user
	if not rooms.is_staff(user) and user != "Administrator":
		frappe.throw(_("Rooms are for the shop's staff accounts."), frappe.PermissionError)
	return user


def _list(value):
	if isinstance(value, list):
		return value
	if not value:
		return []
	try:
		data = json.loads(value)
	except (TypeError, ValueError):
		return []
	return data if isinstance(data, list) else []


@frappe.whitelist()
def status():
	"""Rooms on or off here, the record types with rooms, and the caller's unread count."""
	_staff()
	data = settings.get()
	unread = rooms.unread_total() if data["enabled"] else {"rooms": 0, "messages": 0, "open": 0}
	return {
		"enabled": data["enabled"],
		"doctypes": list(data["types"]) if data["enabled"] else [],
		"unread": unread,
		"can_change": settings.can_change(),
	}


@frappe.whitelist()
def mine(view: str = "open"):
	_staff()
	access.rooms_on()
	if view not in ("open", "unread", "archived"):
		view = "open"
	return rooms.list_mine(view)


@frappe.whitelist()
def for_record(doctype: str, name: str):
	_staff()
	if not access.record_readable(doctype, name, frappe.session.user):
		frappe.throw(_("You cannot open this record."), frappe.PermissionError)
	return rooms.for_record(doctype, name)


@frappe.whitelist(methods=["POST"])
def open_for_record(doctype: str, name: str):
	_staff()
	access.rooms_on()
	return {"room": rooms.open_for_record(doctype, name)}


@frappe.whitelist()
def read(room: str, before: str | None = None, limit: int = messages.PAGE):
	_staff()
	return messages.read(room, before=before, limit=limit)


@frappe.whitelist(methods=["POST"])
def post(
	room: str,
	body: str = "",
	files: str | list | None = None,
	mentions: str | list | None = None,
	reply_to: str | None = None,
	client_id: str | None = None,
	outside: str | list | None = None,
	to_customer: int | bool = 0,
):
	"""`outside`: the room's people from outside it also goes to; `to_customer`: also to the record's
	customer. What reaches them waits in the review queue (crm.salas.outside)."""
	_staff()
	access.rooms_on()
	return messages.post(
		room,
		body=body,
		files=_list(files),
		mentions=_list(mentions),
		reply_to=reply_to,
		client_id=client_id,
		outside=_list(outside),
		to_customer=to_customer,
	)


# ── people from outside the business (crm.salas.outside) ─────────────────────


@frappe.whitelist()
def outside_candidates(room: str, q: str = ""):
	"""Suppliers, outside contacts and workers without an account the room's admin may add."""
	_staff()
	access.rooms_on()
	return outside.candidates(room, q)


@frappe.whitelist(methods=["POST"])
def add_outside(room: str, doctype: str, name: str, channel: str, address: str):
	_staff()
	access.rooms_on()
	return outside.add(room, doctype, name, channel, address)


@frappe.whitelist(methods=["POST"])
def remove_outside(room: str, member: str):
	_staff()
	access.rooms_on()
	return outside.remove(room, member)


@frappe.whitelist(methods=["POST"])
def outside_code(room: str, member: str):
	"""A one-time code a worker's phone sends to confirm their WhatsApp number."""
	_staff()
	access.rooms_on()
	return outside.confirm_code(room, member)


@frappe.whitelist(methods=["POST"])
def outside_confirm(room: str, member: str, ok: int | bool = 1):
	"""The yes (or «not theirs») for the number that sent a worker's code."""
	_staff()
	access.rooms_on()
	if frappe.utils.cint(ok):
		return outside.confirm(room, member)
	return outside.decline(room, member)


@frappe.whitelist(methods=["POST"])
def upload(room: str):
	_staff()
	access.rooms_on()
	return messages.upload(room)


@frappe.whitelist(methods=["POST"])
def mark_read(room: str):
	_staff()
	return messages.mark_read(room)


@frappe.whitelist(methods=["POST"])
def add_member(room: str, user: str):
	_staff()
	access.rooms_on()
	return rooms.add_member(room, user)


@frappe.whitelist(methods=["POST"])
def remove_member(room: str, user: str):
	_staff()
	return rooms.remove_member(room, user)


@frappe.whitelist()
def people(room: str, q: str = ""):
	"""Coworkers who could join: staff who can read the room's record, by name."""
	_staff()
	row = access.require_read(room)
	q = (q or "").strip()
	filters = {"enabled": 1, "user_type": "System User", "name": ("not in", ["Administrator", "Guest"])}
	or_filters = {"full_name": ("like", f"%{q}%"), "name": ("like", f"%{q}%")} if q else None
	rows = frappe.get_all(
		"User",
		filters=filters,
		or_filters=or_filters,
		fields=["name", "full_name"],
		order_by="full_name asc",
		limit=40,
	)
	inside = rooms.active_users(room) | rooms.bot_users(room)
	out = []
	for user in rows:
		if user.name in inside:
			continue
		if not access.record_readable(row.linked_doctype, row.linked_name, user.name):
			continue
		out.append({"user": user.name, "name": rooms.person_name(user.name)})
		if len(out) >= 20:
			break
	return out


@frappe.whitelist(methods=["POST"])
def card_action(message: str, action: str, value: str | None = None):
	"""A tap on a card's button; `value` is what the button asked for (a coworker to pass it to).
	Answers the card as it reads now, with its answer and the buttons it keeps."""
	user = _staff()
	access.rooms_on()
	messages.card_action(message, action, value=value)
	return {"message": messages.shape(frappe.get_doc(access.MESSAGE, message), user)}


# ── settings (the owner's page) ──────────────────────────────────────────────


@frappe.whitelist()
def settings_page():
	_staff()
	settings.require_change()
	return settings.page()


@frappe.whitelist(methods=["POST"])
def save_settings(values: str | dict):
	_staff()
	settings.require_change()
	data = values if isinstance(values, dict) else json.loads(values or "{}")
	if not isinstance(data, dict):
		frappe.throw(_("Nothing to save."))
	return settings.save(data)


@frappe.whitelist()
def record_type_candidates(q: str = ""):
	_staff()
	settings.require_change()
	return settings.candidates(q)


@frappe.whitelist(methods=["POST"])
def add_record_type(doctype: str):
	_staff()
	settings.require_change()
	return settings.add_type(doctype)


@frappe.whitelist(methods=["POST"])
def remove_record_type(doctype: str):
	_staff()
	settings.require_change()
	return settings.remove_type(doctype)
