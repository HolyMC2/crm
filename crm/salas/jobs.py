"""Salas background work: rooms archive once their record has been closed long enough, and a
record's new people join its room when the record changes or someone is assigned to it.

Both start with one cached settings read and stop there when rooms are off or the doctype
has no rooms, so a site that never uses rooms pays nothing on a save.
"""

import frappe
from frappe import _
from frappe.utils import add_days, get_datetime, now_datetime

from crm.salas import access, rooms, rules, settings

BATCH = 500


def record_updated(doc, method=None):
	"""doc_events «*» on_update: a record with rooms gets its new people into its open room."""
	if getattr(doc, "doctype", None) in settings.NEVER:
		return
	rule = settings.type_rule(doc.doctype)
	if rule is None:
		return
	try:
		for room in rooms.rooms_of(doc.doctype, doc.name, status="Open"):
			rooms.sync_auto_members(room.name, doc, rule)
	except Exception:
		# A room's members never block saving the record; the next save or open tries again.
		frappe.log_error(
			title="Salas: members not synced", reference_doctype=doc.doctype, reference_name=doc.name
		)


def assignment_changed(todo, method=None):
	"""ToDo on_update: a person a record with rooms is assigned to (asked to approve it, say)
	joins its open room at once. Frappe writes the record's `_assign` without saving it, so
	`record_updated` does not see the change."""
	doctype, name = todo.get("reference_type"), todo.get("reference_name")
	if not doctype or not name or todo.get("status") != "Open" or not todo.get("allocated_to"):
		return
	if doctype in settings.NEVER:
		return
	rule = settings.type_rule(doctype)
	if rule is None or rules.ASSIGNED not in (rule.get("members") or ()):
		return
	try:
		open_rooms = rooms.rooms_of(doctype, name, status="Open")
		if not open_rooms or not frappe.db.exists(doctype, name):
			return
		doc = frappe.get_doc(doctype, name)
		for room in open_rooms:
			rooms.sync_auto_members(room.name, doc, rule)
	except Exception:
		# A room's members never block an assignment; the record's next save or open tries again.
		frappe.log_error(title="Salas: members not synced", reference_doctype=doctype, reference_name=name)


def _closed_since(doctype, rule, names):
	"""{name: True when closed, False when open, None when the record is gone}."""
	field, values = rule.get("closed_field"), rule.get("closed_values") or []
	out = {name: None for name in names}
	if not names:
		return out
	fields = ["name"] + ([field] if field else [])
	for row in frappe.get_all(
		doctype, filters={"name": ("in", names)}, fields=fields, ignore_permissions=True
	):
		out[row.name] = bool(field) and rules.is_closed(row.get(field), values)
	return out


def archive_closed_rooms():
	"""Daily: mark when each open room's record closed; archive the room once the owner's
	delay has passed since then; a record that reopened clears the mark. A room whose record
	was deleted is archived at once."""
	data = settings.get()
	if not data["enabled"]:
		return 0
	now = now_datetime()
	limit = add_days(now, -data["archive_after_days"])
	archived = 0
	for doctype, rule in data["types"].items():
		if not settings.can_hold_rooms(doctype):
			continue
		open_rooms = frappe.get_all(
			access.ROOM,
			filters={"linked_doctype": doctype, "status": "Open"},
			fields=["name", "linked_name", "record_closed_since"],
		)
		for start in range(0, len(open_rooms), BATCH):
			batch = open_rooms[start : start + BATCH]
			state = _closed_since(doctype, rule, [room.linked_name for room in batch])
			for room in batch:
				closed = state.get(room.linked_name)
				if closed is None:
					archived += rooms.archive(
						room.name, _("The record no longer exists, so the room was archived")
					)
					continue
				if not closed:
					if room.record_closed_since:
						frappe.db.set_value(
							access.ROOM, room.name, "record_closed_since", None, update_modified=False
						)
					continue
				since = room.record_closed_since
				if not since:
					frappe.db.set_value(
						access.ROOM, room.name, "record_closed_since", now, update_modified=False
					)
					since = now
				if get_datetime(since) <= limit:
					archived += rooms.archive(room.name, _("The record was closed, so the room was archived"))
		if not frappe.flags.in_test:
			frappe.db.commit()  # nosemgrep: frappe-manual-commit (a long job commits per record type)
	return archived
