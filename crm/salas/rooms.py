"""Rooms: open one for a record, who is in it, the lists a person sees.

One open room per record: opening is idempotent, and a record whose room was archived gets
the same room back, with its history. Members come from the record's people fields (the
settings name them per record type) and from people the members add. Nobody joins a room
about a record they cannot read.

Writes run as the system (`ignore_permissions`) after the checks here; the doctypes' own
permissions only grant read (crm.salas.access).
"""

import json

import frappe
from frappe import _
from frappe.utils import cint, cstr, get_fullname, now_datetime

from crm.salas import access, rules, settings

ROOM = access.ROOM
MEMBER = access.MEMBER
MESSAGE = access.MESSAGE
LIST_LIMIT = 200


class RoomRace(frappe.ValidationError):
	"""Two people opened the same record's first room at once: the second one retries."""


def record_key(doctype, name):
	"""One room per record: the unique key of (doctype, name)."""
	import hashlib

	return hashlib.sha256(f"{doctype}\n{name}".encode()).hexdigest()[:40]


# ── people ───────────────────────────────────────────────────────────────────


def person_name(user):
	"""The person's name for co-workers; never an email or a hash id."""
	if not user:
		return ""
	if user == "Administrator":
		return _("System")
	name = (get_fullname(user) or "").strip()
	if not name or name == user or "@" in name:
		return _("A coworker")
	return name


def is_staff(user):
	"""An enabled desk user (rooms are for staff; customers stay in the inbox)."""
	if not user or user in ("Guest",):
		return False
	row = frappe.db.get_value("User", user, ["enabled", "user_type"], as_dict=True)
	return bool(row and cint(row.enabled) and row.user_type == "System User")


def _employee_user(employee):
	if not employee:
		return None
	return frappe.db.get_value("Employee", employee, "user_id")


def _maker(doc):
	"""Who made the record: the person the assistant wrote it for, else its owner."""
	from crm.api.documentos import _behind

	return _behind(doc.doctype, doc) or doc.get("owner")


def _confirmer(doc):
	"""Who confirmed a submitted record: the person submitting it now (its Version is written
	after the save's hooks), else the one whose save moved it from draft in its Versions, else its
	owner when it was submitted as it was made. A doctype that keeps no Versions names nobody
	after the fact."""
	if cint(doc.get("docstatus")) != 1:
		return None
	if getattr(doc, "_action", None) == "submit":
		return frappe.session.user
	if not frappe.get_meta(doc.doctype).track_changes:
		return None
	from crm.api.documentos_compras import confirmed_by, submit_versions

	user, _when = confirmed_by(submit_versions(doc.doctype, doc.name))
	return user or doc.get("owner")


def _app_people(doc, source):
	"""The users an app's source names for the record; a failing source names nobody."""
	try:
		people = frappe.get_attr(source["people"])(doc)
	except Exception:
		frappe.log_error(
			frappe.get_traceback(),
			"salas: member source",
			reference_doctype=doc.doctype,
			reference_name=doc.name,
		)
		return []
	return [user for user in people or () if isinstance(user, str)]


def record_people(doc, fields):
	"""Users the record names in its member fields, in field order, without repeats."""
	meta = frappe.get_meta(doc.doctype)
	out = []
	sources = None

	def add(user):
		if user and isinstance(user, str) and user not in out:
			out.append(user)

	for fieldname in fields or ():
		if fieldname == rules.ASSIGNED:
			try:
				for user in json.loads(doc.get("_assign") or "[]") or []:
					add(user)
			except (TypeError, ValueError):
				pass
			continue
		if fieldname == rules.OWNER:
			add(_maker(doc))
			continue
		if fieldname == rules.CONFIRMED:
			add(_confirmer(doc))
			continue
		if fieldname.startswith("_"):
			if sources is None:
				sources = {source["fieldname"]: source for source in settings.member_sources(doc.doctype)}
			if fieldname in sources:
				for user in _app_people(doc, sources[fieldname]):
					add(user)
			continue
		field = meta.get_field(fieldname)
		if not field or field.fieldtype != "Link":
			continue
		value = doc.get(fieldname)
		if field.options == "User":
			add(value)
		elif field.options == "Employee":
			add(_employee_user(value))
	return out


def auto_members(doc, rule):
	"""The record's people who may join its room: staff who can read the record. An app's
	assistant that made or confirmed the record joins as the assistant, never as a person."""
	out = []
	bot = settings.room_bot()
	skip = {"Administrator", bot["user"] if bot else None}
	for user in record_people(doc, (rule or {}).get("members")):
		if user in skip or not is_staff(user):
			continue
		if access.record_readable(doc.doctype, doc.name, user):
			out.append(user)
	return out


# ── rooms ────────────────────────────────────────────────────────────────────


def record_title(doctype, name):
	"""How the room reads: the record's own title («Samsung Galaxy A06»); a record without one
	reads as its kind and name («Orden de compra PO-0001»). The kind shows beside it anyway."""
	from crm.avisos.resolve import record_label

	label = cstr(record_label(doctype, name) or "")
	text = label if label and label != cstr(name) else f"{_(doctype)} {name}"
	return text[: rules.TITLE_MAX]


def rooms_of(doctype, name, status=None):
	filters = {"linked_doctype": doctype, "linked_name": name}
	if status:
		filters["status"] = status
	return frappe.get_all(ROOM, filters=filters, fields=["name", "status"], order_by="creation desc")


def _system_message(room, text, sender=None):
	from crm.salas import messages

	return messages.insert_system(room, text, sender)


def _member_rows(room, active_only=True):
	filters = {"sala": room}
	if active_only:
		filters["left_on"] = ("is", "not set")
	return frappe.get_all(
		MEMBER,
		filters=filters,
		fields=["name", "user", "member_type", "display_name", "role", "auto", "last_read", "left_on"],
		order_by="creation asc",
	)


def active_users(room):
	return {row.user for row in _member_rows(room) if row.member_type == "User" and row.user}


def bot_users(room):
	"""The accounts of the assistants in the room (an app's bot, `settings.room_bot`)."""
	return {row.user for row in _member_rows(room) if row.member_type == "Bot" and row.user}


def add_bot(room, bot, added_by=None, quiet=False):
	"""Put the app's assistant (`{user, name}`, settings.room_bot) in an open room, or bring it
	back; idempotent. Server code calls it for a person who may already write in the room.
	`quiet`: no «joined» line (a room it is in from the start)."""
	if not bot or not bot.get("user"):
		return False
	existing = frappe.db.get_value(
		MEMBER, {"sala": room, "user": bot["user"], "member_type": "Bot"}, ["name", "left_on"], as_dict=True
	)
	if existing and not existing.left_on:
		return False
	if existing:
		frappe.db.set_value(
			MEMBER, existing.name, {"left_on": None, "added_by": added_by}, update_modified=True
		)
	else:
		frappe.get_doc(
			{
				"doctype": MEMBER,
				"sala": room,
				"member_type": "Bot",
				"user": bot["user"],
				"display_name": cstr(bot.get("name") or "")[:140] or _("Assistant"),
				"role": "Member",
				"added_by": added_by,
			}
		).insert(ignore_permissions=True)
	if not quiet:
		_system_message(room, _("{0} joined").format(bot.get("name") or _("Assistant")), added_by)
	return True


def _join(room, user, role="Member", auto=False, added_by=None):
	"""Add or bring back `user` in `room`. Returns True when they were not in it."""
	existing = frappe.db.get_value(
		MEMBER, {"sala": room, "user": user, "member_type": "User"}, ["name", "left_on"], as_dict=True
	)
	if existing and not existing.left_on:
		return False
	now = now_datetime()
	if existing:
		frappe.db.set_value(
			MEMBER,
			existing.name,
			{"left_on": None, "role": role, "auto": 1 if auto else 0, "added_by": added_by, "last_read": now},
			update_modified=True,
		)
		return True
	member = frappe.get_doc(
		{
			"doctype": MEMBER,
			"sala": room,
			"member_type": "User",
			"user": user,
			"display_name": person_name(user),
			"role": role,
			"auto": 1 if auto else 0,
			"added_by": added_by,
			"last_read": now,
		}
	)
	member.insert(ignore_permissions=True)
	return True


def _left_before(room, user):
	"""True when `user` left this room or was taken out: the record's fields do not bring
	them back by themselves."""
	return bool(
		frappe.db.exists(
			MEMBER, {"sala": room, "user": user, "member_type": "User", "left_on": ("is", "set")}
		)
	)


def sync_auto_members(room, doc, rule):
	"""Bring in the record's people who are not in the room yet (never one who left)."""
	added = []
	current = active_users(room)
	for user in auto_members(doc, rule):
		if user in current or _left_before(room, user):
			continue
		if _join(room, user, auto=True):
			added.append(user)
	return added


def may_self_join(doc, rule, user):
	"""Who may join a record's room on their own: the record's people, whoever may change the
	record, and the owner role. Others are added by a member."""
	if user in record_people(doc, (rule or {}).get("members")):
		return True
	if "System Manager" in frappe.get_roles(user):
		return True
	try:
		return bool(frappe.has_permission(doc.doctype, "write", doc=doc, user=user))
	except Exception:
		frappe.clear_last_message()
		return False


def _load_record(doctype, name, user):
	if not doctype or not name:
		frappe.throw(_("Pick the record the room is about."))
	rule = settings.type_rule(doctype)
	if rule is None:
		access.rooms_on()
		frappe.throw(
			_("{0} has no rooms in this business. The owner adds it in Ajustes, Salas.").format(_(doctype)),
			frappe.PermissionError,
		)
	if not frappe.db.exists(doctype, name):
		frappe.throw(_("{0} {1} does not exist.").format(_(doctype), name), frappe.DoesNotExistError)
	if not access.record_readable(doctype, name, user):
		frappe.throw(
			_("You cannot open {0} {1}, so you cannot open its room.").format(_(doctype), name),
			frappe.PermissionError,
		)
	return frappe.get_doc(doctype, name), rule


def open_for_record(doctype, name, user=None):
	"""The record's room for `user`, created on first use, brought back if archived, with
	`user` in it when they may join. Returns the room's name."""
	user = user or frappe.session.user
	doc, rule = _load_record(doctype, name, user)
	existing = rooms_of(doctype, name)
	if existing:
		room = existing[0].name
		row = frappe.db.get_value(ROOM, room, ["status"], as_dict=True)
		if not access.is_member(room, user):
			if not may_self_join(doc, rule, user):
				frappe.throw(
					_("This record already has a room and you are not in it. Ask someone in it to add you."),
					frappe.PermissionError,
				)
			_join(room, user, added_by=user)
			_system_message(room, _("{0} joined").format(person_name(user)), user)
		if row.status != "Open":
			frappe.db.set_value(
				ROOM, room, {"status": "Open", "archived_on": None, "record_closed_since": None}
			)
			_system_message(room, _("{0} opened the room again").format(person_name(user)), user)
		sync_auto_members(room, doc, rule)
		bot = settings.room_bot()
		if bot and not frappe.db.exists(MEMBER, {"sala": room, "user": bot["user"], "member_type": "Bot"}):
			# a room from before the assistant was installed; one it was taken out of stays without it
			add_bot(room, bot, added_by=user, quiet=True)
		return room
	# Whoever can read the record may start its room (they are its first admin); once it
	# exists, joining follows may_self_join.
	sala = frappe.get_doc(
		{
			"doctype": ROOM,
			"title": record_title(doctype, name),
			"kind": "Record",
			"status": "Open",
			"linked_doctype": doctype,
			"linked_name": name,
			"record_key": record_key(doctype, name),
			"opened_by": user,
		}
	)
	frappe.db.savepoint("sala_open")
	try:
		sala.insert(ignore_permissions=True)
	except (frappe.UniqueValidationError, frappe.DuplicateEntryError):
		# Someone opened it in the same instant; this transaction cannot see their row yet.
		frappe.db.rollback(save_point="sala_open")
		frappe.throw(_("Someone just opened this room. Try again."), RoomRace)
	_join(sala.name, user, role="Admin", added_by=user)
	sync_auto_members(sala.name, doc, rule)
	# An installed app's assistant is in every new room (someone in it may take it out).
	bot = settings.room_bot()
	if bot:
		add_bot(sala.name, bot, added_by=user, quiet=True)
	_system_message(sala.name, _("{0} opened the room").format(person_name(user)), user)
	return sala.name


def add_member(room, target, user=None):
	user = user or frappe.session.user
	row = access.require_read(room, user)
	access.require_open(row)
	bot = settings.room_bot()
	if bot and target == bot["user"]:
		# The assistant joins as itself, never as a person.
		add_bot(room, bot, added_by=user)
		return members(room)
	if not is_staff(target):
		frappe.throw(_("Only people with a Muelle account can be in a room."))
	if not access.record_readable(row.linked_doctype, row.linked_name, target):
		frappe.throw(
			_("{0} cannot open this record, so they cannot be in its room. Give them access first.").format(
				person_name(target)
			),
			frappe.PermissionError,
		)
	if _join(room, target, added_by=user):
		_system_message(room, _("{0} added {1}").format(person_name(user), person_name(target)), user)
		from crm.salas import messages

		messages.notify_members(room, {"type": "members"})
	return members(room)


def remove_member(room, target, user=None):
	user = user or frappe.session.user
	access.require_read(room, user)
	if target != user and not access.manages(room, user):
		frappe.throw(
			_("Only the room's admin takes someone out. You can leave it yourself."), frappe.PermissionError
		)
	member = access.member_row(room, target)
	if not member and target in bot_users(room):
		name = frappe.db.get_value(
			MEMBER,
			{"sala": room, "user": target, "member_type": "Bot", "left_on": ("is", "not set")},
			["name", "display_name"],
			as_dict=True,
		)
		frappe.db.set_value(MEMBER, name.name, {"left_on": now_datetime()}, update_modified=True)
		_system_message(room, _("{0} took {1} out").format(person_name(user), name.display_name), user)
		from crm.salas import messages

		messages.notify_members(room, {"type": "members"})
		return members(room)
	if not member:
		return members(room)
	frappe.db.set_value(MEMBER, member.name, {"left_on": now_datetime()}, update_modified=True)
	text = (
		_("{0} left").format(person_name(user))
		if target == user
		else _("{0} took {1} out").format(person_name(user), person_name(target))
	)
	_system_message(room, text, user)
	from crm.salas import messages

	messages.notify_members(room, {"type": "members"}, extra=[target])
	return members(room)


def members(room):
	out = []
	me = frappe.session.user
	for row in _member_rows(room):
		if row.member_type == "Bot" and row.user:
			# The assistant: mentioned with «@» like a person, never an admin or a notice.
			out.append(
				{
					"user": row.user,
					"name": row.display_name or _("Assistant"),
					"role": "Member",
					"auto": False,
					"me": False,
					"bot": True,
				}
			)
			continue
		if row.member_type != "User":
			continue
		out.append(
			{
				"user": row.user,
				"name": person_name(row.user),
				"role": row.role,
				"auto": bool(row.auto),
				"me": row.user == me,
			}
		)
	return out


def archive(room, reason=None):
	"""Archive a room (the daily job, or the record closing); idempotent."""
	if frappe.db.get_value(ROOM, room, "status") != "Open":
		return False
	frappe.db.set_value(ROOM, room, {"status": "Archived", "archived_on": now_datetime()})
	_system_message(room, reason or _("The room was archived"))
	return True


# ── lists ────────────────────────────────────────────────────────────────────


def _unread_counts(user, rooms):
	"""{room: messages from others after the person's last read}."""
	if not rooms:
		return {}
	rows = frappe.db.sql(
		"""
		select m.sala, count(*) as unread
		from `tabSala Mensaje` m
		join `tabSala Miembro` mm on mm.sala = m.sala and mm.user = %(user)s
			and mm.member_type = 'User' and mm.left_on is null
		where m.sala in %(rooms)s
			and coalesce(m.sender, '') != %(user)s
			and m.kind != 'System'
			and (mm.last_read is null or m.creation > mm.last_read)
		group by m.sala
		""",
		{"user": user, "rooms": tuple(rooms)},
		as_dict=True,
	)
	return {row.sala: cint(row.unread) for row in rows}


def _record_route(doctype, name):
	"""Where the room's record opens in the shell, from avisos' map (the same doors)."""
	if not doctype or not name:
		return {}
	from crm.avisos import resolve

	target = resolve.record_target({"doctype": doctype, "docname": name}, resolve.Access())
	return {key: target.get(key) for key in ("route", "href", "desk") if target.get(key)}


def list_mine(view="open", user=None, limit=LIST_LIMIT):
	"""The person's rooms, newest activity first, with unread counts. `view`: open · unread ·
	archived."""
	user = user or frappe.session.user
	status = "Archived" if view == "archived" else "Open"
	rows = frappe.db.sql(
		"""
		select s.name, s.title, s.status, s.linked_doctype, s.linked_name, s.last_message_at,
			s.last_message_preview, s.creation, mm.muted_until
		from `tabSala` s
		join `tabSala Miembro` mm on mm.sala = s.name and mm.user = %(user)s
			and mm.member_type = 'User' and mm.left_on is null
		where s.status = %(status)s
		order by coalesce(s.last_message_at, s.creation) desc
		limit %(limit)s
		""",
		{"user": user, "status": status, "limit": int(limit)},
		as_dict=True,
	)
	rows = [row for row in rows if access.record_readable(row.linked_doctype, row.linked_name, user)]
	unread = _unread_counts(user, [row.name for row in rows])
	out = []
	for row in rows:
		count = unread.get(row.name, 0)
		if view == "unread" and not count:
			continue
		out.append(
			{
				"name": row.name,
				"title": row.title,
				"status": row.status,
				"kind": _(row.linked_doctype) if row.linked_doctype else "",
				"doctype": row.linked_doctype,
				"docname": row.linked_name,
				"preview": row.last_message_preview or "",
				"at": cstr(row.last_message_at or row.creation),
				"unread": count,
			}
		)
	return out


def unread_total(user=None):
	"""Rooms with something new for the person, the messages in them, and how many open rooms
	the person is in (the doors show only for someone with rooms)."""
	user = user or frappe.session.user
	if not settings.enabled():
		return {"enabled": False, "rooms": 0, "messages": 0, "open": 0}
	rooms = list_mine("open", user)
	waiting = [row for row in rooms if row["unread"]]
	return {
		"enabled": True,
		"rooms": len(waiting),
		"messages": sum(row["unread"] for row in waiting),
		"open": len(rooms),
	}


def for_record(doctype, name, user=None):
	"""What a record page's Sala island shows: whether rooms are on for this record, its room
	for this person (unread), and whether they may open or join it."""
	user = user or frappe.session.user
	rule = settings.type_rule(doctype)
	if rule is None or not name:
		return {"enabled": False, "rooms": []}
	if not access.record_readable(doctype, name, user):
		return {"enabled": False, "rooms": []}
	found = rooms_of(doctype, name)
	mine = [row.name for row in found if access.is_member(row.name, user)]
	unread = _unread_counts(user, mine)
	rooms = []
	for row in found:
		member = row.name in mine
		rooms.append(
			{
				"name": row.name,
				"status": row.status,
				"member": member,
				"unread": unread.get(row.name, 0) if member else 0,
				"people": len(active_users(row.name)),
			}
		)
	doc = frappe.get_doc(doctype, name)
	return {
		"enabled": True,
		"rooms": rooms,
		"can_open": bool(mine) or may_self_join(doc, rule, user),
	}


def header(row, user=None):
	"""A room's top: title, its record and where it opens, members, the people from outside and the
	record's customer conversation (crm.salas.outside), what the person may do."""
	from crm.salas import outside

	user = user or frappe.session.user
	open_ = row.status == "Open"
	return {
		"name": row.name,
		"title": row.title,
		"status": row.status,
		"record": {
			"doctype": row.linked_doctype,
			"name": row.linked_name,
			"kind": _(row.linked_doctype) if row.linked_doctype else "",
			**_record_route(row.linked_doctype, row.linked_name),
		}
		if row.linked_doctype
		else None,
		"members": members(row.name),
		"outside": outside.listing(row.name, user),
		"can_add_outside": bool(
			open_ and outside.on() and outside.sender() and access.manages(row.name, user)
		),
		"customer": outside.customer(row, user),
		"manages": access.manages(row.name, user),
		"show_text": settings.get()["show_text"],
	}
