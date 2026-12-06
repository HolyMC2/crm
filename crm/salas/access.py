"""Who may read a room: an active member who can also read the record the room is about.

Both halves always hold. Leaving a room, or losing read on its record (a reassigned order, a
narrowed role), closes the room to that person at once, for its messages and files too: the
hooks below are the doctypes' `has_permission`, and a room's files are attached to the Sala, so
Frappe's File permission asks the same question.

`permission_query_conditions` keeps lists to the caller's rooms (membership only: a record's
read rule is not SQL); every crm.salas API also checks the record.
"""

import frappe
from frappe import _

from crm.salas import settings

ROOM = "Sala"
MEMBER = "Sala Miembro"
MESSAGE = "Sala Mensaje"


def _privileged(user):
	return user == "Administrator"


def member_row(room, user):
	"""The active membership row of `user` in `room`, or None."""
	if not room or not user:
		return None
	return frappe.db.get_value(
		MEMBER,
		{"sala": room, "user": user, "member_type": "User", "left_on": ("is", "not set")},
		["name", "role", "last_read", "muted_until", "auto"],
		as_dict=True,
	)


def is_member(room, user):
	return bool(member_row(room, user))


def record_readable(doctype, name, user):
	"""Read on the record the room is about, asked without the denial toast."""
	if not doctype:
		return True
	if not name or not frappe.db.exists(doctype, name):
		return False
	try:
		return bool(frappe.has_permission(doctype, "read", doc=name, user=user))
	except Exception:
		frappe.clear_last_message()
		return False


def can_read(room, user=None):
	"""`room` is a name or a dict/doc with name, linked_doctype, linked_name."""
	user = user or frappe.session.user
	if not user or user == "Guest":
		return False
	if _privileged(user):
		return True
	if isinstance(room, str):
		row = frappe.db.get_value(ROOM, room, ["name", "linked_doctype", "linked_name"], as_dict=True)
	else:
		row = room
	if not row:
		return False
	if not is_member(row.get("name"), user):
		return False
	return record_readable(row.get("linked_doctype"), row.get("linked_name"), user)


def require_read(room, user=None):
	"""The room as a dict when the caller may read it; else PermissionError with the reason."""
	user = user or frappe.session.user
	row = frappe.db.get_value(
		ROOM,
		room,
		["name", "title", "kind", "status", "linked_doctype", "linked_name", "opened_by", "last_message_at"],
		as_dict=True,
	)
	if not row:
		frappe.throw(_("That room does not exist anymore."), frappe.DoesNotExistError)
	if _privileged(user):
		return row
	if not is_member(row.name, user):
		frappe.throw(
			_("You are not in this room. Ask someone in it to add you."),
			frappe.PermissionError,
		)
	if not record_readable(row.linked_doctype, row.linked_name, user):
		frappe.throw(
			_("You can no longer open the record this room is about. Ask your manager for access."),
			frappe.PermissionError,
		)
	return row


def require_open(row):
	if row.status != "Open":
		frappe.throw(
			_("This room is archived. Open it again from its record to write in it."),
			frappe.ValidationError,
		)


def is_room_admin(room, user):
	row = member_row(room, user)
	return bool(row and row.role == "Admin")


def manages(room, user):
	"""May add and remove other people: a room admin or the site's owner role."""
	return _privileged(user) or is_room_admin(room, user) or "System Manager" in frappe.get_roles(user)


# ── doctype hooks ────────────────────────────────────────────────────────────


def room_permission(doc, ptype=None, user=None, debug=False):
	"""Sala has_permission: membership and record read, whatever the ptype."""
	user = user or frappe.session.user
	if _privileged(user):
		return True
	return can_read(doc.as_dict() if hasattr(doc, "as_dict") else doc, user)


def child_permission(doc, ptype=None, user=None, debug=False):
	"""Sala Miembro and Sala Mensaje: whoever may read their room."""
	user = user or frappe.session.user
	if _privileged(user):
		return True
	room = doc.get("sala") if hasattr(doc, "get") else None
	return bool(room) and can_read(room, user)


def _member_rooms_sql(user):
	return (
		"select `tabSala Miembro`.sala from `tabSala Miembro` "
		f"where `tabSala Miembro`.user = {frappe.db.escape(user)} "
		"and `tabSala Miembro`.member_type = 'User' and `tabSala Miembro`.left_on is null"
	)


def room_query(user=None, doctype=None):
	user = user or frappe.session.user
	if _privileged(user):
		return ""
	return f"`tabSala`.name in ({_member_rooms_sql(user)})"


def member_query(user=None, doctype=None):
	user = user or frappe.session.user
	if _privileged(user):
		return ""
	return f"`tabSala Miembro`.sala in ({_member_rooms_sql(user)})"


def message_query(user=None, doctype=None):
	user = user or frappe.session.user
	if _privileged(user):
		return ""
	return f"`tabSala Mensaje`.sala in ({_member_rooms_sql(user)})"


def rooms_on():
	"""PermissionError with the next step while the shop has rooms off."""
	if not settings.enabled():
		frappe.throw(
			_("Rooms are off in this business. The owner turns them on in Ajustes, Salas."),
			frappe.PermissionError,
		)
