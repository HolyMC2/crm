"""How long a customer has waited for a person, and one alert per wait past the goal."""

from datetime import timedelta

import frappe
from frappe import _
from frappe.utils import get_datetime, now_datetime

from crm import inbox
from crm.inbox import office_hours

CONVERSATION = "CRM Conversation"
SENT = ("Accepted", "Delivered", "Read")
OPEN = ("Human", "Paused")
BOT, STOPPED = "Bot", "Blocked"
MEDIA = "unhandled_media_at"
SCAN = 200


def ready():
	return frappe.db.has_column(CONVERSATION, "awaiting_since")


def media_ready():
	return frappe.db.has_column(CONVERSATION, MEDIA)


def media_unhandled(conversation, at):
	"""A customer's file nobody could read, or the assistant handed to people: the conversation is the people's from `at` on, until a person replies."""
	if not conversation or not media_ready() or not frappe.db.exists(CONVERSATION, conversation):
		return
	at = get_datetime(at) if at else now_datetime()
	since = frappe.db.get_value(CONVERSATION, conversation, MEDIA)
	reply = last_replies([conversation]).get(conversation)
	if since and not (reply and reply >= get_datetime(since)) and get_datetime(since) <= at:
		return
	frappe.db.set_value(CONVERSATION, conversation, MEDIA, at, update_modified=False)


def _media_since(doc):
	"""When an unhandled file put this conversation in the people's hands (None: none)."""
	if isinstance(doc, dict) and MEDIA in doc:
		return doc.get(MEDIA)
	if not isinstance(doc, dict):
		# a loaded conversation carries the field once the column exists
		return doc.get(MEDIA) if media_ready() else None
	if not doc.get("name") or not media_ready():
		return None
	return frappe.db.get_value(CONVERSATION, doc.get("name"), MEDIA)


def last_replies(names):
	"""{conversation: when a person last sent a reply that left}."""
	names = [n for n in dict.fromkeys(names) if n]
	if not names:
		return {}
	out = {
		name: get_datetime(at)
		for name, at in frappe.db.sql(
			"""SELECT conversation, MAX(accepted_at) FROM `tabCRM Outbound Intent`
			WHERE conversation IN %s AND origin='Human' AND state IN %s AND accepted_at IS NOT NULL
			GROUP BY conversation""",
			(tuple(names), SENT),
		)
	}
	for name, at in frappe.get_all(
		CONVERSATION,
		filters={"name": ["in", names], "last_reply_at": ["is", "set"]},
		fields=["name", "last_reply_at"],
		as_list=True,
	):
		at = get_datetime(at)
		out[name] = max(out.get(name) or at, at)
	return out


def for_people(doc):
	"""People must answer: a person holds it or may take it, its assistant stopped, or its customer sent a file the assistant could not handle."""
	state = doc.get("control_state")
	if state in OPEN:
		return True
	return state == BOT and (doc.get("automation_state") == STOPPED or bool(_media_since(doc)))


def people_filters():
	"""(filters, or_filters) for the conversations `for_people` admits."""
	if not frappe.db.has_column(CONVERSATION, "automation_state"):
		return {"control_state": ["in", list(OPEN)]}, None
	either = [
		["control_state", "in", list(OPEN)],
		["automation_state", "=", STOPPED],
	]
	if media_ready():
		either.append([MEDIA, "is", "set"])
	return {"control_state": ["in", [*OPEN, BOT]]}, either


def people_fields():
	"""The fields `for_people` reads, for a caller that lists conversations itself."""
	return ["control_state", "automation_state", *([MEDIA] if media_ready() else [])]


def waiting_since(doc, replies):
	"""When this customer started waiting for a person, or None."""
	if not for_people(doc):
		return None
	reply = replies.get(doc.get("name"))
	if doc.get("control_state") == BOT and doc.get("automation_state") != STOPPED:
		since = _media_since(doc)
	else:
		since = doc.get("awaiting_since")
	if not since:
		return None
	return None if reply and reply >= get_datetime(since) else since


def media_waiting(doc, replies):
	"""When this customer's unhandled file started waiting for a person (any state), or None."""
	since = _media_since(doc)
	if not since:
		return None
	reply = replies.get(doc.get("name"))
	return None if reply and reply >= get_datetime(since) else since


def unanswered(doctype, names, user):
	"""The ones of these customer messages that still wait for `user`: nobody replied, no colleague holds the conversation, and no assistant that has it answered. A person of the team writing to the business's number is not a customer."""
	from crm.api import conversation_threads as threads
	from crm.integrations.events import message_identity

	out, conversations = set(), {}
	for name in names:
		identity = message_identity(doctype, name)
		if not identity or threads._private_peer(identity[0], identity[2]):
			continue
		at = frappe.db.get_value(doctype, name, "creation")
		if identity not in conversations:
			conversations[identity] = _held_by(*identity)
		doc = conversations[identity]
		if doc and not _waits_for(doc, user, at):
			continue
		if doc and (reply := last_replies([doc.name]).get(doc.name)) and reply >= at:
			continue
		by_anyone = not doc or doc.control_state == BOT
		if doctype == "WhatsApp Message" and _wrote_back(name, at, by_anyone):
			continue
		out.add(name)
	return out


def _held_by(provider, account_id, peer_id):
	from crm.integrations.events import _existing_conversation

	name = _existing_conversation(provider, account_id, peer_id)
	fields = ["name", "control_state", "human_owner", "modified"]
	return frappe.db.get_value(CONVERSATION, name, fields, as_dict=True) if name else None


def _waits_for(doc, user, at=None):
	"""It is not in a colleague's hands, and nobody closed it since `at`: what a customer writes on a closed one waits like any other."""
	if doc.control_state == "Closed":
		return bool(at and doc.modified < at)
	return not (doc.control_state == "Human" and doc.human_owner and doc.human_owner != user)


def _wrote_back(name, at, by_anyone):
	"""A message left for the same customer after this one: a person's, or also an automatic one (`by_anyone`: the assistant holds the conversation, or CRM has none of it to tell them apart)."""
	row = frappe.db.get_value("WhatsApp Message", name, ["from", "whatsapp_account"], as_dict=True)
	peer = "".join(c for c in str(row["from"] or "") if c.isdigit())[-10:]
	filters = {
		"type": "Outgoing",
		"whatsapp_account": row.whatsapp_account,
		"to": ["like", f"%{peer}"],
		"creation": [">", at],
	}
	if not by_anyone:
		filters["owner"] = ["not in", ["Administrator", "Guest"]]
	return bool(peer and frappe.db.exists("WhatsApp Message", filters))


def calls_unanswered(names, user):
	"""The ones of these missed calls that nobody returned: no later call with that number was talked, and no person wrote to it."""
	out = set()
	for name in names:
		log = frappe.db.get_value("CRM Call Log", name, ["from", "creation"], as_dict=True)
		peer = "".join(c for c in str((log and log["from"]) or "") if c.isdigit())[-10:]
		if not peer or _talked(peer, log.creation) or _reply_to(peer, log.creation):
			continue
		out.add(name)
	return out


def _talked(peer, at):
	return any(
		frappe.db.exists(
			"CRM Call Log",
			{
				side: ["like", f"%{peer}"],
				"status": ["in", ["Completed", "In Progress"]],
				"creation": [">", at],
			},
		)
		for side in ("from", "to")
	)


def _reply_to(peer, at):
	names = frappe.get_all(
		CONVERSATION, filters={"provider": "WhatsApp", "peer_id": ["like", f"%{peer}"]}, pluck="name", limit=5
	)
	return any(reply >= at for reply in last_replies(names).values())


def record_waits(reference_doctype, reference_name, user):
	"""A customer of this deal or lead waits for `user`; True as well when CRM keeps no conversation of it."""
	docs = frappe.get_all(
		CONVERSATION,
		filters={"reference_doctype": reference_doctype, "reference_name": reference_name},
		fields=["name", "human_owner", *people_fields(), *(["awaiting_since"] if ready() else [])],
		limit=20,
	)
	if not docs or not ready():
		return True
	replies = last_replies([doc.name for doc in docs])
	return any(_waits_for(doc, user) and waiting_since(doc, replies) for doc in docs)


def customer_wrote(conversation, at):
	values = {"last_customer_message_at": at}
	if ready():
		since = frappe.db.get_value(CONVERSATION, conversation, "awaiting_since")
		reply = last_replies([conversation]).get(conversation)
		if not since or (reply and reply >= get_datetime(since)):
			values.update(awaiting_since=at, sla_alerted_at=None)
	frappe.db.set_value(CONVERSATION, conversation, values, update_modified=False)


def _managers(doc):
	from crm.api import conversation_threads as threads
	from crm.api import conversations as control
	from crm.inbox.report import MANAGER_ROLES

	roles = set(MANAGER_ROLES)
	department = doc.get("department")
	if department:
		from crm.api import automation_departments as departments

		roles.update(departments.DEPARTMENTS.get(department, {}).get("managers") or ())
	users = frappe.get_all(
		"Has Role",
		filters={
			"role": ["in", sorted(roles)],
			"parenttype": "User",
			"parent": ["not in", ["Administrator"]],
		},
		pluck="parent",
		distinct=True,
	)
	enabled = frappe.get_all(
		"User",
		filters={"name": ["in", users or [""]], "enabled": 1, "user_type": "System User"},
		pluck="name",
	)
	return [u for u in sorted(enabled) if threads._permitted(lambda u=u: control._authorize(doc, u))]


def alert_overdue():
	"""Cron: tell someone about each customer waiting past the reply goal, once per wait."""
	from crm.api import conversations as control
	from crm.integrations.webhooks import emit

	settings = inbox.settings()
	minutes = int(settings.get("first_response_minutes") or 0)
	if not ready() or not settings.get("sla_alerts_enabled") or not minutes:
		return
	now = now_datetime()
	if office_hours.configured(settings) and not office_hours.is_open(settings, now):
		return
	filters, either = people_filters()
	filters["awaiting_since"] = ["<", now - timedelta(minutes=minutes)]
	if frappe.db.has_column(CONVERSATION, "snoozed_until"):
		filters["snoozed_until"] = ["is", "not set"]
	fields = ["name", "awaiting_since", "sla_alerted_at", *people_fields()]
	rows = frappe.get_all(
		CONVERSATION,
		filters=filters,
		or_filters=either,
		fields=fields,
		order_by="awaiting_since asc",
		limit=SCAN,
	)
	replies = last_replies([row.name for row in rows])
	goal = now - timedelta(minutes=minutes)
	for row in rows:
		# an assistant's conversation waits from the file it could not handle, not from its first message
		since = waiting_since(row, replies)
		if not since or get_datetime(since) > goal:
			continue
		if row.sla_alerted_at and get_datetime(row.sla_alerted_at) >= get_datetime(since):
			continue
		try:
			doc = control._load(row.name)
			people = [doc.human_owner] if doc.human_owner else _managers(doc)
			waited = int((now - get_datetime(since)).total_seconds() // 60)
			for user in people:
				_tell(user, doc, waited)
			frappe.db.set_value(CONVERSATION, row.name, "sla_alerted_at", now, update_modified=False)
			emit(
				"conversation.reply_overdue",
				CONVERSATION,
				row.name,
				version=str(since),
				context={"waiting_since": str(since), "goal_minutes": minutes},
			)
			frappe.db.commit()  # nosemgrep: frappe-manual-commit -- one conversation per commit in a cron sweep
		except Exception:
			frappe.db.rollback()
			frappe.log_error(title="CRM late reply alert failed", message=frappe.get_traceback())


def _tell(user, doc, waited):
	from crm.api import conversation_threads as threads

	who = threads._display_names(doc.provider, [doc.peer_id]).get(doc.peer_id, doc.peer_id)
	if frappe.db.exists("DocType", "CRM Notification"):
		frappe.get_doc(
			{
				"doctype": "CRM Notification",
				"from_user": "Administrator",
				"to_user": user,
				"type": "Assignment",
				"notification_text": _("{0} has been waiting {1} minutes for a reply").format(who, waited),
				"reference_doctype": CONVERSATION,
				"reference_name": doc.name,
			}
		).insert(ignore_permissions=True)
	frappe.publish_realtime(
		"crm_conversation_updated", {"name": doc.name, "overdue": True}, user=user, after_commit=True
	)
