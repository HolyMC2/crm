"""What the customer sees while a person answers: «escribiendo…» and their messages read."""

import secrets
from contextvars import ContextVar
from datetime import timedelta

import frappe
from frappe import _
from frappe.utils import cint, get_datetime, now_datetime

from crm import whatsapp_peer
from crm.api import conversations as control

SETTINGS = "CRM Inbox Settings"
SWITCHES = {"typing": "show_typing_to_customer", "read": "send_read_receipts"}
# WhatsApp shows «escribiendo…» for up to 25 s or until the reply; Messenger 20 s.
TYPING_EVERY = 15
WEBCHAT_TYPING_SECONDS = 8
READ_MEMORY = 7 * 24 * 3600
WINDOW = timedelta(hours=24)

_grant: ContextVar[tuple | None] = ContextVar("crm_conversation_signal", default=None)


def enabled(kind):
	field = SWITCHES.get(kind)
	if not field or not frappe.db.exists("DocType", SETTINGS):
		return False
	if not frappe.get_meta(SETTINGS).has_field(field):
		return False
	return bool(cint(frappe.db.get_single_value(SETTINGS, field)))


def refusal(doc, kind, actor, now=None):
	"""Why this person's signal must not go now, or None. Pure over the conversation row."""
	if doc.get("provider") == "API":
		return "channel_without_signals"
	if doc.get("provider") in ("Messenger", "Instagram") and doc.get("provider_control") != "Ours":
		return "provider_control_other"
	# WhatsApp answers the exact message, whose own time is checked when it is found.
	last = doc.get("last_customer_message_at")
	if doc.get("provider") != "WhatsApp" and (
		not last or get_datetime(last) < (now or now_datetime()) - WINDOW
	):
		return "outside_window"
	if kind == "typing":
		if doc.get("control_state") != "Human":
			return "not_human"
		if doc.get("human_owner") not in (None, "", actor):
			return "owned_by_other"
	return None


def _record_conversation(reference_doctype, reference_name, phone, whatsapp_account):
	"""The WhatsApp conversation of a Deal or Lead thread, as its strip resolves it."""
	from crm.api import outbox_bridge as bridge
	from crm.api.whatsapp import validate_access

	if reference_doctype not in ("CRM Deal", "CRM Lead"):
		return None
	validate_access(reference_doctype, reference_name)
	peer = phone if whatsapp_peer.is_user_id(phone) else whatsapp_peer.digits(phone)
	if not peer or not bridge._record_number(reference_doctype, reference_name, peer):
		return None  # only this record's own numbers; never a probe for arbitrary phones
	account = bridge._send_account(whatsapp_account)
	return (account and bridge.governing_conversation(account, peer)) or None


def _throttled(kind, name, target):
	"""Claim this signal's slot; False when the same one went out moments ago."""
	cache = frappe.cache()
	if kind == "typing":
		return not cache.set(cache.make_key(f"crm:signal:typing:{name}"), 1, ex=TYPING_EVERY, nx=True)
	key = cache.make_key(f"crm:signal:read:{name}")
	seen = cache.get(key)
	if seen is not None and seen.decode() == target:
		return True
	cache.set(key, target, ex=READ_MEMORY)
	return False


def _whatsapp_target(doc):
	"""The customer's newest message in this conversation: (row name, wamid), else None."""
	customer, values = whatsapp_peer.rows_of(doc.account_id, doc.peer_id, number="`from`", exact=True)
	# Security review: rows_of returns fixed SQL; every value is bound.
	rows = frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
		f"""SELECT name, message_id, creation FROM `tabWhatsApp Message`
		WHERE type='Incoming' AND {customer} AND whatsapp_account=%s AND message_id LIKE 'wamid.%%'
		ORDER BY creation DESC, name DESC LIMIT 1""",
		(*values, doc.account_record),
		as_dict=True,
	)
	if not rows or get_datetime(rows[0].creation) < now_datetime() - WINDOW:
		return None
	return rows[0].name, rows[0].message_id


def _target(doc):
	"""What the signal points at: the message for WhatsApp, the newest customer time otherwise."""
	if doc.provider == "WhatsApp":
		found = _whatsapp_target(doc)
		return found and found[1]
	return str(get_datetime(doc.last_customer_message_at))


@frappe.whitelist(methods=["POST"])
def signal(
	kind: str,
	conversation: str | None = None,
	reference_doctype: str | None = None,
	reference_name: str | None = None,
	phone: str | None = None,
	whatsapp_account: str | None = None,
):
	"""Tell the customer a person is writing («typing») or has read them («read»)."""
	if kind not in SWITCHES:
		frappe.throw(_("Invalid conversation signal."))
	if not enabled(kind):
		return {"queued": False, "reason": "off"}
	name = conversation or _record_conversation(reference_doctype, reference_name, phone, whatsapp_account)
	if not name:
		return {"queued": False, "reason": "no_conversation"}
	doc = control._load(name)
	actor = frappe.session.user
	control._authorize(doc, actor, write=True)
	reason = refusal(doc, kind, actor)
	if reason:
		return {"queued": False, "reason": reason}
	target = _target(doc)
	if not target:
		return {"queued": False, "reason": "no_customer_message"}
	if _throttled(kind, name, target):
		return {"queued": False, "reason": "recent"}
	frappe.enqueue(
		"crm.api.conversation_signals.deliver",
		queue="short",
		enqueue_after_commit=True,
		name=name,
		kind=kind,
		actor=actor,
	)
	return {"queued": True}


def deliver(name, kind, actor):
	"""Send one signal under the conversation fence; a send in flight wins."""
	if getattr(frappe.local, "request", None) is not None:
		frappe.throw(_("Conversation signals are sent by the worker."), frappe.PermissionError)
	try:
		with control.conversation_fence(name, timeout=1):
			if not enabled(kind):
				return "off"
			doc = control._load(name)
			try:
				control._authorize(doc, actor, write=True)
			except frappe.PermissionError:
				return "authority_revoked"
			reason = refusal(doc, kind, actor)
			if reason:
				return reason
			return _send(doc, kind)
	except frappe.TimestampMismatchError:
		return "conversation_busy"


def _send(doc, kind):
	if doc.provider == "Webchat":
		return _webchat(doc, kind)
	if doc.provider == "WhatsApp":
		found = _whatsapp_target(doc)
		if not found:
			return "no_customer_message"
		target = found[1]
		try:
			from frappe_whatsapp.native_signals import send_signal
		except ImportError:
			return "channel_not_ready"
	else:
		from crm.api.outbox import channel_adapter

		adapter = channel_adapter(doc.provider)
		send_signal = getattr(adapter, "send_signal", None) if adapter else None
		if not callable(send_signal):
			return "channel_not_ready"
		target = None
	token = _grant.set(
		(doc.name, doc.provider, doc.account_id, doc.peer_id, kind, target, secrets.token_hex(16))
	)
	try:
		result = send_signal(doc, kind, target)
	except Exception:
		result = "provider_response_uncertain"
	finally:
		_grant.reset(token)
	return result if isinstance(result, str) else "provider_response_uncertain"


def granted_signal():
	"""The grant `deliver` lends right now (the WhatsApp transport guard reads it), else None."""
	if getattr(frappe.local, "request", None) is not None:
		return None
	return _grant.get()


def require_signal(provider, account_id, peer_id, kind, target):
	"""A transport's first operation: only `deliver`'s exact grant lets it post."""
	grant = _grant.get()
	if (
		getattr(frappe.local, "request", None) is not None
		or not grant
		or grant[1:6] != (provider, account_id, peer_id, kind, target)
	):
		control._deny()
	control._assert_fence(grant[0])


def _webchat(doc, kind):
	cache = frappe.cache()
	if kind == "typing":
		cache.set(cache.make_key(f"crm:webchat:typing:{doc.name}"), 1, ex=WEBCHAT_TYPING_SECONDS)
	else:
		cache.set(
			cache.make_key(f"crm:webchat:seen:{doc.name}"),
			str(get_datetime(doc.last_customer_message_at)),
			ex=READ_MEMORY,
		)
	return "accepted"


def webchat_state(conversation):
	"""What the visitor's history read shows: {"agent_typing", "seen_at"} for the switches that are on."""
	out = {}
	cache = frappe.cache()
	if enabled("typing"):
		out["agent_typing"] = bool(cache.get(cache.make_key(f"crm:webchat:typing:{conversation}")))
	if enabled("read"):
		seen = cache.get(cache.make_key(f"crm:webchat:seen:{conversation}"))
		out["seen_at"] = seen.decode() if seen else None
	return out
