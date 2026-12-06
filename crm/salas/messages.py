"""Messages in a room: post, read, mark read, files, mentions, and what members are told.

A message is written once and never edited. Posting checks the sender is an active member of
an open room about a record they can read; its files must be ones the sender uploaded to that
room; its mentions only reach other active members. Members get a realtime event on their own
user channel (never a broadcast), and a mention also becomes a «Mention» aviso so the bell
counts it. Retries are safe: a message carries the client's id and a repeat returns the first.
"""

import json

import frappe
from frappe import _
from frappe.utils import cint, cstr, now_datetime

from crm.salas import access, rooms, rules, settings

PAGE = 50
EVENT = "crm_sala"
FIELDS = [
	"name",
	"kind",
	"sender",
	"sender_name",
	"body",
	"attachments",
	"mentions",
	"reply_to",
	"source_channel",
	"card",
	"creation",
]
CARD_HOOK = "salas_card_handlers"


def _json(value, default):
	if value in (None, ""):
		return default
	if isinstance(value, list | dict):
		return value
	try:
		return json.loads(value)
	except (TypeError, ValueError):
		return default


def _touch(room, preview, at):
	frappe.db.set_value(
		access.ROOM,
		room,
		{"last_message_at": at, "last_message_preview": preview},
		update_modified=False,
	)


def insert_system(room, text, sender=None):
	"""A system line («Ana added Luis»): no mention, no aviso, counted by nobody as unread."""
	message = frappe.get_doc(
		{
			"doctype": access.MESSAGE,
			"sala": room,
			"kind": "System",
			"sender": sender,
			"sender_name": rooms.person_name(sender) if sender else "",
			"source_channel": "System",
			"body": rules.clean_body(text),
		}
	)
	message.insert(ignore_permissions=True)
	notify_members(room, {"type": "message", "message": message.name})
	return message.name


# ── files ────────────────────────────────────────────────────────────────────


def upload(room, user=None):
	"""Store the request's `file` as a private file of the room; members can open it."""
	user = user or frappe.session.user
	row = access.require_read(room, user)
	access.require_open(row)
	upload = frappe.request.files.get("file") if frappe.request and frappe.request.files else None
	if not upload:
		frappe.throw(_("Choose a file to send."))
	content = upload.stream.read()
	if not content:
		frappe.throw(_("That file is empty."))
	file = frappe.get_doc(
		{
			"doctype": "File",
			"file_name": cstr(upload.filename)[:140] or "archivo",
			"attached_to_doctype": access.ROOM,
			"attached_to_name": room,
			"is_private": 1,
			"content": content,
		}
	)
	file.insert(ignore_permissions=True)
	return {
		"name": file.name,
		"file_name": file.file_name,
		"url": file.file_url,
		"kind": rules.file_kind(file.file_name),
	}


def _own_files(room, names, user):
	"""The files a message may carry: uploaded to this room by the sender, at most FILES_MAX."""
	names = [n for n in (names or []) if isinstance(n, str)][: rules.FILES_MAX]
	if not names:
		return []
	rows = frappe.get_all(
		"File",
		filters={
			"name": ("in", names),
			"attached_to_doctype": access.ROOM,
			"attached_to_name": room,
			"owner": user,
		},
		fields=["name", "file_name", "file_url"],
	)
	found = {row.name: row for row in rows}
	if len(found) != len(set(names)):
		frappe.throw(_("A file of this message is not from this room. Attach it again."))
	return [
		{
			"name": n,
			"file_name": found[n].file_name,
			"url": found[n].file_url,
			"kind": rules.file_kind(found[n].file_name),
		}
		for n in dict.fromkeys(names)
	]


# ── posting ──────────────────────────────────────────────────────────────────


def post(room, body="", files=None, mentions=None, reply_to=None, client_id=None, user=None):
	user = user or frappe.session.user
	row = access.require_read(room, user)
	access.require_open(row)
	client_id = cstr(client_id or "")[:64] or None
	if client_id:
		existing = frappe.db.get_value(
			access.MESSAGE, {"sala": room, "sender": user, "client_id": client_id}, "name"
		)
		if existing:
			return shape(frappe.get_doc(access.MESSAGE, existing), user)
	text = rules.clean_body(body)
	attached = _own_files(room, _json(files, []), user)
	if not text and not attached:
		frappe.throw(_("Write something or attach a file."))
	if reply_to and frappe.db.get_value(access.MESSAGE, reply_to, "sala") != room:
		reply_to = None
	members = rooms.active_users(room)
	targets = rules.mention_targets(_json(mentions, []), members, user)
	message = frappe.get_doc(
		{
			"doctype": access.MESSAGE,
			"sala": room,
			"kind": "File" if attached and not text else "Text",
			"sender": user,
			"sender_name": rooms.person_name(user),
			"source_channel": "In-app",
			"body": text,
			"attachments": json.dumps(attached) if attached else None,
			"mentions": json.dumps(targets) if targets else None,
			"reply_to": reply_to,
			"client_id": client_id,
		}
	)
	message.insert(ignore_permissions=True)
	_touch(room, rules.preview(text, len(attached)), message.creation)
	mark_read(room, user, at=message.creation, quiet=True)
	if targets:
		_mention_avisos(row, message, targets, user)
	notify_members(room, {"type": "message", "message": message.name})
	return shape(message, user)


def _mention_avisos(row, message, targets, sender):
	"""A mention is a «Mention» Notification Log on the room: the bell counts it, opens the
	room, and the person's own notification settings decide on its email."""
	from frappe.desk.doctype.notification_log.notification_log import make_notification_logs

	show = settings.get()["show_text"]
	who = rooms.person_name(sender)
	subject = _("{0} mentioned you in «{1}»").format(frappe.bold(who), frappe.bold(row.title))
	detail = rules.preview(message.body) if show else ""
	make_notification_logs(
		{
			"type": "Mention",
			"document_type": access.ROOM,
			"document_name": row.name,
			"subject": subject,
			"email_content": frappe.utils.escape_html(detail) if detail else "",
			"from_user": sender,
		},
		targets,
	)


def notify_members(room, payload, extra=None):
	"""Tell each active member (and `extra` users, such as one just taken out) on their own
	channel, after the commit; the client reads the change through the API."""
	data = {"room": room, **payload}
	users = rooms.active_users(room) | set(extra or ())
	for user in users:
		frappe.publish_realtime(EVENT, data, user=user, after_commit=True)


# ── reading ──────────────────────────────────────────────────────────────────


def shape(message, user):
	"""One message for the client."""
	card = _json(message.card, None) if message.kind == "Card" else None
	if card:
		# The card says whom it is for by name; the login stays on the server.
		card = {
			**card,
			"mine": card.get("for_user") == user,
			"for_name": rooms.person_name(card.get("for_user")),
		}
		card.pop("for_user", None)
	mentions = _json(message.mentions, [])
	return {
		"name": message.name,
		"kind": message.kind,
		"sender": message.sender,
		"sender_name": message.sender_name or rooms.person_name(message.sender),
		"mine": bool(message.sender and message.sender == user),
		"body": message.body or "",
		"files": _json(message.attachments, []),
		"mentions": [{"user": u, "name": rooms.person_name(u), "me": u == user} for u in mentions],
		"reply_to": message.reply_to,
		"channel": message.source_channel,
		"at": cstr(message.creation),
		"card": card,
	}


def read(room, before=None, limit=PAGE, user=None):
	"""The room and a page of its messages, oldest first, ending at `before` (exclusive)."""
	user = user or frappe.session.user
	row = access.require_read(room, user)
	limit = max(1, min(cint(limit) or PAGE, 200))
	filters = {"sala": room}
	if before:
		filters["creation"] = ("<", before)
	rows = frappe.get_all(
		access.MESSAGE,
		filters=filters,
		fields=FIELDS,
		order_by="creation desc, name desc",
		limit=limit + 1,
		ignore_permissions=True,
	)
	more = len(rows) > limit
	docs = list(reversed(rows[:limit]))
	member = access.member_row(room, user)
	return {
		"room": rooms.header(row, user),
		"messages": [shape(doc, user) for doc in docs],
		"more": more,
		"last_read": cstr(member.last_read) if member and member.last_read else None,
	}


def mark_read(room, user=None, at=None, quiet=False):
	"""The person read the room up to now (or `at`); their mention avisos on it too."""
	user = user or frappe.session.user
	if not quiet:
		access.require_read(room, user)
	member = access.member_row(room, user)
	if not member:
		return {"room": room, "unread": 0}
	at = at or now_datetime()
	if not member.last_read or str(member.last_read) < str(at):
		frappe.db.set_value(access.MEMBER, member.name, "last_read", at, update_modified=False)
	frappe.db.sql(
		"""update `tabNotification Log` set `read` = 1
		where for_user = %s and document_type = %s and document_name = %s and `read` = 0""",
		(user, access.ROOM, room),
	)
	if not quiet:
		frappe.publish_realtime(EVENT, {"room": room, "type": "read"}, user=user, after_commit=True)
		frappe.publish_realtime("avisos_changed", {}, user=user, after_commit=True)
	return {"room": room, "unread": 0}


# ── cards ────────────────────────────────────────────────────────────────────


def card_action(message, action, user=None):
	"""A tap on a card's button. Only the person the card is for may act on it (a room never
	authorizes for someone else); the app that posted the card handles the action through its
	`salas_card_handlers` hook, as that person."""
	user = user or frappe.session.user
	doc = frappe.get_doc(access.MESSAGE, message)
	row = access.require_read(doc.sala, user)
	access.require_open(row)
	card = _json(doc.card, None) if doc.kind == "Card" else None
	if not card:
		frappe.throw(_("That message has no buttons."))
	if not card.get("for_user") or card.get("for_user") != user:
		frappe.throw(_("This card is for someone else. Only they can answer it."), frappe.PermissionError)
	actions = {a.get("key") for a in card.get("actions") or [] if isinstance(a, dict)}
	if action not in actions:
		frappe.throw(_("That button is not on this card."))
	handlers = frappe.get_hooks(CARD_HOOK) or {}
	path = (handlers.get(card.get("kind")) or [None])[-1] if isinstance(handlers, dict) else None
	if not path:
		frappe.throw(_("Nobody handles this card here anymore."))
	return frappe.get_attr(path)(message=doc, card=card, action=action, user=user)


# ── the record's timeline ────────────────────────────────────────────────────

TIMELINE_LIMIT = 30


def timeline_messages(doctype, name, user=None, limit=TIMELINE_LIMIT):
	"""The person's rooms on this record and their latest messages, for the record's Actividad."""
	user = user or frappe.session.user
	if not settings.type_rule(doctype):
		return []
	out = []
	for room in rooms.rooms_of(doctype, name):
		if not access.is_member(room.name, user):
			continue
		rows = frappe.get_all(
			access.MESSAGE,
			filters={"sala": room.name, "kind": ("in", ("Text", "File"))},
			fields=["name", "sender", "sender_name", "body", "attachments", "creation"],
			order_by="creation desc",
			limit=limit,
			ignore_permissions=True,
		)
		for row in rows:
			files = _json(row.attachments, [])
			out.append(
				{
					"room": room.name,
					"message": row.name,
					"who": row.sender_name or rooms.person_name(row.sender),
					"text": (row.body or "")[:600],
					"files": len(files),
					"at": cstr(row.creation),
				}
			)
	return out


def desk_timeline(doctype, docname):
	"""additional_timeline_content: room messages on the Desk form, for members only."""
	if not settings.type_rule(doctype):
		return []
	out = []
	for item in timeline_messages(doctype, docname):
		text = frappe.utils.escape_html(item["text"]) or ("📎" if item["files"] else "")
		link = f"/crm/salas/{item['room']}"
		out.append(
			{
				"icon": "comment",
				"is_card": True,
				"creation": item["at"],
				"content": (
					f'<a href="{frappe.utils.escape_html(link)}" class="text-muted">'
					f"{frappe.utils.escape_html(_('Room'))}</a> · "
					f"<b>{frappe.utils.escape_html(item['who'])}</b>: {text}"
				),
			}
		)
	return out
