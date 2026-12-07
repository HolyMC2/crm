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
	"to_members",
	"to_customer",
	"external_member",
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


SOURCES = ("In-app", "WhatsApp", "Telegram", "Email")


def post(
	room,
	body="",
	files=None,
	mentions=None,
	reply_to=None,
	client_id=None,
	user=None,
	source_channel="In-app",
	outside=None,
	to_customer=False,
):
	"""A person's message in the room. `source_channel`: where they wrote it (server code that relays a
	member's answer from WhatsApp, Telegram or email names it; the SPA's endpoint never does).
	`outside`: the room's people from outside it also goes to (their Sala Miembro names), and
	`to_customer`: also to the record's customer; crm.salas.outside checks them, and the app that
	reaches people outside puts what must be reviewed in its review queue."""
	from crm.salas import outside as outside_people

	user = user or frappe.session.user
	if source_channel not in SOURCES:
		source_channel = "In-app"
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
	out_members, conversation = outside_people.prepare(
		row, _json(outside, []), bool(cint(to_customer)), attached, text, user
	)
	if reply_to and frappe.db.get_value(access.MESSAGE, reply_to, "sala") != room:
		reply_to = None
	members = rooms.active_users(room)
	bots = rooms.bot_users(room)
	# The room's assistant may be mentioned too: the app that runs it reads the mention.
	targets = rules.mention_targets(_json(mentions, []), members | bots, user)
	message = frappe.get_doc(
		{
			"doctype": access.MESSAGE,
			"sala": room,
			"kind": "File" if attached and not text else "Text",
			"sender": user,
			"sender_name": rooms.person_name(user),
			"source_channel": source_channel,
			"body": text,
			"attachments": json.dumps(attached) if attached else None,
			"mentions": json.dumps(targets) if targets else None,
			"reply_to": reply_to,
			"client_id": client_id,
			"to_members": json.dumps([m.name for m in out_members]) if out_members else None,
			"to_customer": 1 if conversation else 0,
		}
	)
	message.insert(ignore_permissions=True)
	if out_members or conversation:
		outside_people.dispatch(message, out_members, conversation, user)
	_touch(room, rules.preview(text, len(attached)), message.creation)
	mark_read(room, user, at=message.creation, quiet=True)
	people = [target for target in targets if target not in bots]
	if people:
		_mention_avisos(row, message, people, user)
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
		card.pop("ref", None)
		answer = card.get("answer")
		if isinstance(answer, dict):
			card["answer"] = {
				"text": cstr(answer.get("text") or ""),
				"by": rooms.person_name(answer.get("by")) if answer.get("by") else "",
				"at": cstr(answer.get("at") or ""),
			}
	mentions = _json(message.mentions, [])
	outside = None
	if message.get("to_members") or cint(message.get("to_customer")):
		from crm.salas import outside as outside_people

		outside = outside_people.states(message.name)
	from_outside = None
	if message.get("external_member"):
		member = frappe.db.get_value(
			access.MEMBER, message.external_member, ["party_doctype", "channel"], as_dict=True
		)
		if member:
			from crm.salas import outside as outside_people

			from_outside = {
				"kind": outside_people.kind_label(member.party_doctype),
				"channel": member.channel,
			}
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
		"outside": outside,
		"from_outside": from_outside,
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


CARD_ACTIONS_MAX = 4
# What a button asks before it is sent: one of the room's other people, or a short reason.
PICKS = ("member", "text")
REASON_MAX = 280


def clean_actions(actions):
	"""A card's buttons as stored: [{key, label, pick?}], at most CARD_ACTIONS_MAX, keys once."""
	out, seen = [], set()
	for item in actions or []:
		if not isinstance(item, dict):
			continue
		key = cstr(item.get("key") or "").strip()[:40]
		if not key or key in seen:
			continue
		seen.add(key)
		action = {"key": key, "label": cstr(item.get("label") or key)[:40]}
		if item.get("pick") in PICKS:
			action["pick"] = item["pick"]
		out.append(action)
	return out[:CARD_ACTIONS_MAX]


def card_action(message, action, user=None, value=None):
	"""A tap on a card's button. Only the person the card is for may act on it (a room never
	authorizes for someone else); the app that posted the card handles the action through its
	`salas_card_handlers` hook, as that person. A button that picks a coworker (`pick: member`)
	carries one of the room's other people in `value`, one that asks why (`pick: text`) a short
	reason. The handler may answer `{answer, actions}`:
	the card then shows that answer to everyone and keeps only those buttons."""
	user = user or frappe.session.user
	doc = frappe.get_doc(access.MESSAGE, message)
	row = access.require_read(doc.sala, user)
	access.require_open(row)
	card = _json(doc.card, None) if doc.kind == "Card" else None
	if not card:
		frappe.throw(_("That message has no buttons."))
	if not card.get("for_user") or card.get("for_user") != user:
		frappe.throw(_("This card is for someone else. Only they can answer it."), frappe.PermissionError)
	button = next(
		(a for a in card.get("actions") or [] if isinstance(a, dict) and a.get("key") == action), None
	)
	if not button:
		frappe.throw(_("That button is not on this card."))
	value = cstr(value or "").strip() or None
	if button.get("pick") == "member":
		if not value or value == user or value not in rooms.active_users(doc.sala):
			frappe.throw(_("Choose someone who is in this room."))
	elif button.get("pick") == "text":
		if not value:
			frappe.throw(_("Write the reason."))
		value = rules.clean_body(value)[:REASON_MAX]
	else:
		value = None
	handlers = frappe.get_hooks(CARD_HOOK) or {}
	path = (handlers.get(card.get("kind")) or [None])[-1] if isinstance(handlers, dict) else None
	if not path:
		frappe.throw(_("Nobody handles this card here anymore."))
	result = frappe.get_attr(path)(message=doc, card=card, action=action, user=user, value=value)
	if isinstance(result, dict) and ("answer" in result or "actions" in result):
		update_card(doc.name, answer=result.get("answer"), actions=result.get("actions"), by=user)
	return result


def update_card(message, answer=None, actions=None, by=None):
	"""Write what a card's answer is now (`answer`: its text) and which buttons it keeps
	(`actions`, None: unchanged), then tell the members. The app that posted the card calls it
	when the work behind the card changed elsewhere (done from Pendientes, passed to someone)."""
	doc = frappe.get_doc(access.MESSAGE, message)
	card = _json(doc.card, None) if doc.kind == "Card" else None
	if not card:
		return None
	if answer is not None:
		card["answer"] = {"text": cstr(answer)[:200], "by": by, "at": cstr(now_datetime())}
	if actions is not None:
		card["actions"] = clean_actions(actions)
	frappe.db.set_value(access.MESSAGE, doc.name, "card", json.dumps(card), update_modified=False)
	notify_members(doc.sala, {"type": "card", "message": doc.name})
	return card


# ── the room's assistant ─────────────────────────────────────────────────────


def _ref(card):
	"""The record a card is about ({doctype, name} in its `ref`), as the message's indexed link."""
	ref = (card or {}).get("ref") or {}
	doctype, name = cstr(ref.get("doctype") or ""), cstr(ref.get("name") or "")
	if doctype and name and frappe.db.exists("DocType", doctype):
		return {"ref_doctype": doctype, "ref_name": name}
	return {}


def cards_about(doctype, name):
	"""The cards posted about one record (a pendiente, an ask), newest first: [{name, sala, card}]."""
	rows = frappe.get_all(
		access.MESSAGE,
		filters={"kind": "Card", "ref_doctype": doctype, "ref_name": cstr(name)},
		fields=["name", "sala", "card"],
		order_by="creation desc",
		limit=20,
		ignore_permissions=True,
	)
	return [{"name": row.name, "sala": row.sala, "card": _json(row.card, {})} for row in rows]


def post_as_bot(room, body="", card=None, on_behalf=None, mentions=None, reply_to=None):
	"""A message from the app's assistant (settings.room_bot), who must be in the room: plain
	text, or a card with buttons for one of the room's people (`card`: {kind, for_user, summary,
	detail, actions}). `on_behalf`: the person who asked for it; they must be able to read the
	room, and the message reads «Assistant · for Ana». Server code only: the app checked what
	the person may ask for before calling it."""
	# without a person, the app's own job posts (as the system reads the room)
	row = access.require_read(room, on_behalf or "Administrator")
	access.require_open(row)
	bot = settings.room_bot()
	if not bot or bot["user"] not in rooms.bot_users(room):
		frappe.throw(_("The assistant is not in this room."))
	members = rooms.active_users(room)
	stored = None
	if card:
		if not isinstance(card, dict) or not card.get("kind") or card.get("for_user") not in members:
			frappe.throw(_("A card is for someone who is in the room."))
		stored = {
			"kind": cstr(card["kind"])[:40],
			"for_user": card["for_user"],
			"summary": cstr(card.get("summary") or "")[:500],
			"detail": cstr(card.get("detail") or "")[:2000],
			"actions": clean_actions(card.get("actions")),
			**({"ref": card["ref"]} if isinstance(card.get("ref"), dict) else {}),
		}
	text = rules.clean_body(body)
	if not text and not stored:
		frappe.throw(_("Write something or attach a file."))
	if reply_to and frappe.db.get_value(access.MESSAGE, reply_to, "sala") != room:
		reply_to = None
	targets = rules.mention_targets(_json(mentions, []), members, bot["user"])
	name = bot.get("name") or _("Assistant")
	if on_behalf:
		name = _("{0} · for {1}").format(name, rooms.person_name(on_behalf))
	message = frappe.get_doc(
		{
			"doctype": access.MESSAGE,
			"sala": room,
			"kind": "Card" if stored else "Text",
			"sender": bot["user"],
			"sender_name": name[:140],
			"source_channel": "In-app",
			"body": text,
			"mentions": json.dumps(targets) if targets else None,
			"card": json.dumps(stored) if stored else None,
			"reply_to": reply_to,
			**_ref(stored),
		}
	)
	message.insert(ignore_permissions=True)
	_touch(room, rules.preview(text or stored["summary"]), message.creation)
	if targets:
		_mention_avisos(row, message, targets, on_behalf or bot["user"])
	notify_members(room, {"type": "message", "message": message.name})
	return message.name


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
