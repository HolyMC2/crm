"""Entrega de turno (Hoy): the closing person hands the shift over from one screen."""

import datetime
import hashlib
import json
import re

import frappe
from frappe import _
from frappe.utils import add_days, cstr, get_datetime, getdate, now_datetime, nowdate

HOOK = "crm_handover_sections"
DOCTYPE = "CRM Shift Note"
FIELD = "hoy_settings"
MANAGER_ROLES = frozenset({"System Manager", "Sales Manager"})
ROW_LIMIT = 8
NOTE_LIMIT = 1000
VISIBLE_HOURS = 24
OPEN_TASKS = ("Backlog", "Todo", "In Progress")
# Hidden ToDo fields doco adds: a record's owner mark, and a decision asked of someone.
OWNER_ASSIGNMENT = "crm_owner_assignment"
APPROVAL_FIELD = "doco_approval"


# «Resumen de ayer» (crm.morning): the hours the owner may choose, site time.
MORNING_HOURS = (6, 7, 8, 9, 10, 11)


def defaults() -> dict:
	return {"handover": True, "morning": True, "morning_hour": 8}


def _valid(key, value) -> bool:
	if key == "morning_hour":
		return isinstance(value, int) and not isinstance(value, bool) and value in MORNING_HOURS
	return isinstance(value, bool)


def settings() -> dict:
	values = defaults()
	for key, value in _stored().items():
		if key in values and _valid(key, value):
			values[key] = value
	return values


def can_change(user: str | None = None) -> bool:
	user = user or frappe.session.user
	return user == "Administrator" or bool(MANAGER_ROLES.intersection(frappe.get_roles(user)))


def save_settings(changes: dict) -> dict:
	if not can_change():
		frappe.throw(_("Only the owner or a manager changes Hoy."), frappe.PermissionError)
	if not isinstance(changes, dict) or set(changes) - set(defaults()):
		frappe.throw(_("Choose a Hoy setting to change."))
	stored = _stored()
	for key, value in changes.items():
		if key == "morning_hour":
			try:
				hour = int(value)
			except (TypeError, ValueError):
				hour = -1
			if isinstance(value, bool) or hour not in MORNING_HOURS:
				frappe.throw(_("Choose one of the offered hours."))
			stored[key] = hour
			continue
		if not isinstance(value, bool) and value not in (0, 1, "0", "1"):
			frappe.throw(_("Turn the setting on or off."))
		stored[key] = bool(int(value)) if not isinstance(value, bool) else value
	frappe.db.set_single_value("FCRM Settings", FIELD, json.dumps(stored, sort_keys=True))
	values = defaults()
	values.update({key: value for key, value in stored.items() if key in values and _valid(key, value)})
	return values


def _stored() -> dict:
	if not frappe.get_meta("FCRM Settings").has_field(FIELD):
		return {}
	raw = frappe.db.get_single_value("FCRM Settings", FIELD)
	try:
		value = json.loads(raw) if raw else {}
	except (TypeError, ValueError):
		return {}
	return value if isinstance(value, dict) else {}


def sections(user: str | None = None) -> list[dict]:
	"""Every section of the handover, in order; empty ones are left out."""
	user = user or frappe.session.user
	built = [_own_pendientes(user), _tomorrow(user)]
	for path in _paths():
		try:
			built += _load(path)(user) or []
		except Exception:
			# One app failing costs only its own section, never the handover.
			frappe.logger("crm.handover").exception(f"Handover section {path} failed")
			frappe.clear_last_message()
	return [section for section in built if section and section.get("count")]


def _paths() -> list[str]:
	return list(frappe.get_hooks(HOOK) or [])


def _load(path):
	return frappe.get_attr(path)


def _own_pendientes(user) -> dict | None:
	"""My pendientes due by today and still open: what the next person may need to pick up."""
	today = getdate(nowdate())
	end = datetime.datetime.combine(today, datetime.time.max)
	rows, count = [], 0
	if frappe.has_permission("ToDo", "read"):
		todos = frappe.get_list(
			"ToDo",
			filters=_work_todos(user, today),
			fields=["name", "description", "date", "reference_type", "reference_name"],
			order_by="date asc",
			limit=ROW_LIMIT + 1,
		)
		count += len(todos)
		rows += [
			{
				"title": _first_line(row.description),
				"detail": _due_words(row.date),
				"to": f"/pendientes/todo/{row.name}",
			}
			for row in todos
		]
	if frappe.db.exists("DocType", "CRM Task") and frappe.has_permission("CRM Task", "read"):
		tasks = frappe.get_list(
			"CRM Task",
			filters=[
				["assigned_to", "=", user],
				["status", "in", OPEN_TASKS],
				# Frappe reads a missing date as the earliest one: an undated task is not due.
				["due_date", "is", "set"],
				["due_date", "<=", end],
			],
			fields=["name", "title", "due_date"],
			order_by="due_date asc",
			limit=ROW_LIMIT + 1,
		)
		count += len(tasks)
		rows += [
			{"title": row.title, "detail": _due_words(row.due_date), "to": f"/pendientes/crm-task/{row.name}"}
			for row in tasks
		]
	return {
		"key": "pendientes",
		"title": _("Your pendientes still open"),
		"count": min(count, ROW_LIMIT * 2),
		"rows": rows[:ROW_LIMIT],
	}


def _work_todos(user, today) -> list:
	"""My open ToDos due by today that are work, as Pendientes counts them: not the mirror of a sales task, not a record's owner mark, not a decision someone asked of me."""
	meta = frappe.get_meta("ToDo")
	filters = [
		["allocated_to", "=", user],
		["status", "=", "Open"],
		["date", "is", "set"],
		["date", "<=", today],
		["reference_type", "!=", "CRM Task"],
	]
	if meta.has_field(OWNER_ASSIGNMENT):
		filters.append([OWNER_ASSIGNMENT, "!=", 1])
	if meta.has_field(APPROVAL_FIELD):
		filters.append([APPROVAL_FIELD, "is", "not set"])
	return filters


def _tomorrow(user) -> dict | None:
	"""Follow-ups due tomorrow, anyone's: the customers who said they come back."""
	if not frappe.db.exists("DocType", "CRM Task") or not frappe.has_permission("CRM Task", "read"):
		return None
	day = getdate(add_days(nowdate(), 1))
	start = datetime.datetime.combine(day, datetime.time.min)
	end = datetime.datetime.combine(day, datetime.time.max)
	tasks = frappe.get_list(
		"CRM Task",
		filters={"status": ["in", OPEN_TASKS], "due_date": ["between", [start, end]]},
		fields=["name", "title", "due_date", "assigned_to", "reference_doctype", "reference_docname"],
		order_by="due_date asc",
		limit=ROW_LIMIT + 1,
	)
	rows = []
	for row in tasks[:ROW_LIMIT]:
		who = _record_label(row.reference_doctype, row.reference_docname)
		owner = cstr(frappe.utils.get_fullname(row.assigned_to)).split(" ")[0] if row.assigned_to else ""
		rows.append(
			{
				"title": " · ".join(part for part in (row.title, who) if part),
				"detail": " · ".join(part for part in (_clock(row.due_date), owner) if part),
				"to": _record_route(row.reference_doctype, row.reference_docname),
			}
		)
	return {
		"key": "manana",
		"title": _("Follow-ups for tomorrow"),
		"count": len(tasks),
		"rows": rows,
	}


def prepare() -> dict:
	"""What the «Entregar turno» sheet shows."""
	return {
		"enabled": settings()["handover"],
		"can_change": can_change(),
		"sections": sections() if settings()["handover"] else [],
		"last": _dto(_last()),
	}


def hand_over(note: str = "", request_id: str | None = None) -> dict:
	"""Write the shift note. The same request sent again (a retry after a lost answer) answers with the note it wrote and writes nothing new."""
	name = _request_name(request_id)
	if name and frappe.db.exists(DOCTYPE, name):
		return _given(frappe.get_doc(DOCTYPE, name))
	if not settings()["handover"]:
		frappe.throw(_("The shift handover is off in this shop."))
	note = cstr(note).strip()
	if len(note) > NOTE_LIMIT:
		frappe.throw(_("Write a note of at most {0} characters.").format(NOTE_LIMIT))
	doc = frappe.get_doc(
		{
			"doctype": DOCTYPE,
			"handed_by": frappe.session.user,
			"handed_at": now_datetime(),
			"note": note,
			"sections": json.dumps(sections(), ensure_ascii=False, default=str),
			"seen_by": json.dumps([frappe.session.user]),
		}
	)
	try:
		# Hoy's own gate (every staff account) decides; the doctype grants Desk reads only.
		doc.insert(ignore_permissions=True, set_name=name)
	except frappe.QueryDeadlockError:
		# MariaDB's snapshot isolation refuses a name saved after this copy's read began.
		if not (name and _saved_by_first_copy(name)):
			raise
		return _given(frappe.get_doc(DOCTYPE, name))
	if name and doc.name != name:
		# A taken random name gets another one: the first copy of this request saved it.
		_saved_by_first_copy(name)
		return _given(frappe.get_doc(DOCTYPE, name))
	return _given(doc)


def _given(doc) -> dict:
	return {"message": _("Shift handed over. The next person sees it on their Hoy."), "last": _dto(doc)}


def _saved_by_first_copy(name: str) -> bool:
	"""The same request, sent twice at once: this copy's own write goes and the note is read anew, past this copy's older read."""
	frappe.db.rollback()
	return bool(frappe.db.exists(DOCTYPE, name))


def _request_name(request_id) -> str | None:
	"""The note a request writes is named after the person and the request, so a retry finds it."""
	request_id = cstr(request_id).strip()
	if not request_id:
		return None
	return hashlib.sha256(f"{frappe.session.user}\n{request_id}".encode()).hexdigest()[:20]


def pending_for(user: str | None = None) -> dict | None:
	"""The latest handover of the last day by someone else, if this person has not seen it."""
	user = user or frappe.session.user
	row = _last()
	if not row or row.handed_by == user or user in _seen(row):
		return None
	return _dto(row, full=True)


def acknowledge(name: str) -> dict:
	"""«Enterado»: this person saw the handover. Said again (a retry after a lost answer), it changes nothing."""
	user = frappe.session.user
	if not name or not frappe.db.exists(DOCTYPE, name):
		frappe.throw(_("This handover no longer exists."), frappe.DoesNotExistError)
	doc = frappe.get_doc(DOCTYPE, name, for_update=True)
	seen = _seen(doc)
	if user not in seen:
		seen.append(user)
		frappe.db.set_value(DOCTYPE, name, "seen_by", json.dumps(seen), update_modified=False)
	return {"seen": True}


def hoy_state() -> dict:
	"""Hoy's «Turno» section: on or off, the handover waiting for me, the last one given."""
	if not frappe.db.exists("DocType", DOCTYPE) or not settings()["handover"]:
		return {"available": False, "reason": None}
	return {"available": True, "pending": pending_for(), "last": _dto(_last())}


def _last():
	since = now_datetime() - datetime.timedelta(hours=VISIBLE_HOURS)
	name = frappe.db.get_value(DOCTYPE, {"handed_at": [">=", since]}, "name", order_by="handed_at desc")
	return frappe.get_doc(DOCTYPE, name) if name else None


def _seen(doc) -> list:
	try:
		value = json.loads(doc.seen_by or "[]")
	except (TypeError, ValueError):
		return []
	return value if isinstance(value, list) else []


def _dto(doc, full: bool = False) -> dict | None:
	if not doc:
		return None
	out = {
		"name": doc.name,
		"by": doc.handed_by,
		"by_name": frappe.utils.get_fullname(doc.handed_by) or doc.handed_by,
		"at": str(get_datetime(doc.handed_at)),
		"when": _when_words(doc.handed_at),
	}
	if full:
		try:
			snapshot = json.loads(doc.sections or "[]")
		except (TypeError, ValueError):
			snapshot = []
		out["note"] = doc.note or ""
		out["sections"] = snapshot if isinstance(snapshot, list) else []
	return out


def _first_line(text) -> str:
	"""A ToDo's title: its first line, as Pendientes shows it (paragraphs and checklist stay out)."""
	try:
		from doco.pendientes.tarea import split_todo
	except ImportError:
		split_todo = None
	if split_todo:
		return cstr(split_todo(text)[0]).strip()[:140]
	from frappe.utils import strip_html

	plain = strip_html(re.sub(r"(?i)<br\s*/?>|</(p|div|li)>", "\n", cstr(text))).strip()
	return (plain.splitlines() or [""])[0][:140]


def _due_words(value) -> str:
	if not value:
		return ""
	day = getdate(value)
	today = getdate(nowdate())
	if day < today:
		return _("Overdue since {0}", context="Handover").format(frappe.utils.format_date(day, "d MMM"))
	return _("Due today")


def _when_words(value) -> str:
	"""«hoy a las 21:05» / «ayer a las 21:05», in site time."""
	moment = get_datetime(value)
	clock = moment.strftime("%H:%M")
	if moment.date() == getdate(nowdate()):
		return _("today at {0}").format(clock)
	if moment.date() == getdate(add_days(nowdate(), -1)):
		return _("yesterday at {0}").format(clock)
	return _("{0} at {1}", context="Handover").format(frappe.utils.format_date(moment.date(), "d MMM"), clock)


def _clock(value) -> str:
	if not value:
		return ""
	moment = get_datetime(value)
	return "" if moment.time() == datetime.time(0, 0) else moment.strftime("%H:%M")


def _record_label(doctype, name) -> str:
	if not doctype or not name or not frappe.db.exists(doctype, name):
		return ""
	meta = frappe.get_meta(doctype)
	for field in ("lead_name", "deal_name", "first_name", "organization"):
		if meta.has_field(field):
			value = frappe.db.get_value(doctype, name, field)
			if value:
				return cstr(value)
	return ""


def _record_route(doctype, name) -> str | None:
	if doctype == "CRM Deal":
		return f"/deals/{name}"
	if doctype == "CRM Lead":
		return f"/prospectos/{name}"
	return None
