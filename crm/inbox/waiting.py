"""How long a customer has waited for a person, and one alert per wait past the goal.

A wait starts with the customer's first message after the last reply a person sent
(an accepted reply from the inbox, or one sent from the phone app) and ends with the
next such reply. Only the customer job writes the wait (awaiting_since); replies are
read from the outbox, so sending a reply never writes the conversation row.

People answer a conversation a person holds or may take (Human, Paused), one whose
assistant stopped (Bot with automation_state Blocked): a stopped assistant answers
nobody, so its customer waits for a person like any other; and one whose assistant still
holds it but whose customer sent a picture, document or video nobody could read or the
assistant handed to people (unhandled_media_at, written by the app that reads them): from
that file on, until a person replies.
"""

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
	"""A customer's file nobody could read, or the assistant handed to people: the conversation is
	the people's from `at` on, until a person replies. A newer file keeps the first one's time while
	nobody has answered."""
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
	"""People must answer: a person holds it or may take it, its assistant stopped, or its
	customer sent a file the assistant could not handle."""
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
	"""When this customer started waiting for a person, or None. A conversation the assistant holds
	waits from the file it could not handle."""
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
