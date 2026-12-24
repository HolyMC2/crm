"""What a person does with a WhatsApp call: answer, decline, hang up, call, ask for permission."""

from __future__ import annotations

import json

import frappe
from frappe import _
from frappe.utils import add_to_date, now_datetime, time_diff_in_seconds

from crm import whatsapp_peer
from crm.telephony import call_log

from . import events, live, reasons
from .provider import ACCOUNT, WhatsAppProvider, answering_accounts


def ringing(user: str) -> list[dict]:
	"""The calls ringing for this person now: a tab opened from a notice missed the live event."""
	recent = frappe.get_all(
		call_log.DOCTYPE,
		filters={
			"telephony_medium": WhatsAppProvider.medium,
			"type": "Incoming",
			"status": "Ringing",
			"start_time": [">", add_to_date(now_datetime(), seconds=-live.RINGING_SECONDS)],
		},
		pluck="name",
		order_by="start_time asc",
	)
	found = []
	for call_id in recent:
		call = live.read(call_id)
		if user in (call.get("users") or []):
			found.append({"call_id": call_id, **{key: call.get(key) for key in ("sdp", "number", "name")}})
	return found


def answer(call_id: str, sdp: str, user: str) -> None:
	"""The first person to answer takes the call; for the others it stops ringing."""
	from frappe_whatsapp import calling

	log = _ringing_for(call_id, user)
	log.db_set({"status": "In Progress", "receiver": user, "answered_leg": user}, update_modified=False)
	frappe.db.commit()  # nosemgrep: frappe-manual-commit -- the claim holds before Meta is asked
	try:
		calling.answer(_account(log), call_id, sdp)
	except calling.CallingError as refused:
		_give_back(call_id, user)
		frappe.throw(reasons.message(refused.reason_code), title=_("The call was not answered"))
	others = [name for name in live.read(call_id).get("users") or [] if name != user]
	live.tell(others, "taken", call_id, by=frappe.utils.get_fullname(user))


def _give_back(call_id: str, user: str) -> None:
	"""Meta refused the answer: the call rings on for everyone unless it ended meanwhile."""
	log = call_log.locked(call_id)
	if log and log.status == "In Progress" and log.receiver == user:
		log.db_set({"status": "Ringing", "receiver": None, "answered_leg": ""}, update_modified=False)
	frappe.db.commit()  # nosemgrep: frappe-manual-commit -- kept although the request fails


def decline(call_id: str, user: str) -> None:
	"""It stops ringing for this person; once everyone declined, the customer hears that."""
	from frappe_whatsapp import calling

	log = _ringing_for(call_id, user)
	call = live.read(call_id)
	left = [name for name in call["users"] if name != user]
	if left:
		live.keep(call_id, **{**call, "users": left})
		return
	live.forget(call_id)
	call_log.mark_unanswered(call_id, "busy")
	try:
		calling.reject(_account(log), call_id)
	except calling.CallingError:
		# The customer hung up first, or Meta ends the unanswered call by itself.
		return


def hang_up(call_id: str, user: str) -> None:
	from frappe_whatsapp import calling

	log = call_log.locked(call_id)
	if not log or log.telephony_medium != WhatsAppProvider.medium or user not in (log.caller, log.receiver):
		frappe.throw(_("This call is not yours."), frappe.PermissionError)
	account = _account(log)
	if log.status not in call_log.FINAL:
		# Meta's own times replace these when it reports the end.
		talking, log.end_time = log.status == "In Progress", now_datetime()
		log.status = "Completed" if talking else "Canceled"
		log.duration = max(int(time_diff_in_seconds(log.end_time, log.start_time)), 0) if talking else 0
		log.save(ignore_permissions=True)
	frappe.db.commit()  # nosemgrep: frappe-manual-commit -- frees the log before Meta reports the end
	try:
		calling.hang_up(account, call_id)
	except calling.CallingError as refused:
		if refused.reason_code in {"provider_unreachable", "rate_limited"}:
			frappe.throw(reasons.message(refused.reason_code))


def place(number: str, sdp: str, user: str) -> dict:
	"""Call a customer. {call_id, sdp} (`sdp` when their audio is already here), or why not: {reason, message, can_ask}."""
	from frappe_whatsapp import calling

	from crm.api.conversation_threads import hidden_name

	account, peer = _way_to(number)
	try:
		call_id = calling.place(account, peer, sdp)
	except calling.CallingError as refused:
		return _refused(account, peer, refused.reason_code)
	event = {
		"call_id": call_id,
		"direction": "Outgoing",
		"peer": whatsapp_peer.phone_of(account.phone_id, peer),
		"profile_name": hidden_name(peer) if whatsapp_peer.is_user_id(peer) else "",
		"at": now_datetime(),
	}
	log = events.open_log(event, account)
	log.db_set({"caller": user, "status": "Initiated"}, update_modified=False)
	frappe.db.commit()  # nosemgrep: frappe-manual-commit -- Meta's events look for this call
	return {"call_id": call_id, "sdp": live.read(call_id).get("sdp") or ""}


def progress(call_id: str, user: str) -> dict:
	"""How a call the person placed goes, for a browser whose socket dropped."""
	log = frappe.db.get_value(call_log.DOCTYPE, call_id, ["caller", "status"], as_dict=True)
	if not log or log.caller != user:
		frappe.throw(_("This call is not yours."), frappe.PermissionError)
	return {"status": log.status, "sdp": live.read(call_id).get("sdp") or ""}


def _refused(account, peer: str, reason: str) -> dict:
	from frappe_whatsapp import calling

	can_ask = False
	if reason == "permission_needed":
		try:
			can_ask = calling.permission(account, peer)["can_ask"] and _window_open(account, peer)
		except calling.CallingError:
			can_ask = False
	return {"reason": reason, "message": reasons.message(reason), "can_ask": can_ask}


def ask(number: str, request_id: str, user: str) -> dict:
	"""Send the customer WhatsApp's own «may we call you» question, as a message of the conversation."""
	from crm.api import outbox, outbox_bridge

	account, peer = _way_to(number)
	if not _window_open(account, peer):
		frappe.throw(_("Write to this customer first: you can ask within 24 hours of their last message."))
	conversation = outbox_bridge.conversation_for_reply(account, peer, user, f"call:{request_id}")
	sent = outbox.queue_call_permission(
		conversation.name,
		conversation.generation,
		request_id,
		{"text": _("May we call you on WhatsApp to help you?")},
	)
	frappe.cache.set_value(events.asked_key(account.name, peer), user, expires_in_sec=7 * 24 * 3600)
	return sent


def _window_open(account, peer: str) -> bool:
	from frappe_whatsapp import window

	return bool(window.is_open(account.name, peer, exact=True).open)


def _ringing_for(call_id: str, user: str):
	log = call_log.locked(call_id)
	if not log or log.telephony_medium != WhatsAppProvider.medium or user not in _rang(log):
		frappe.throw(_("This call is not yours."), frappe.PermissionError)
	if log.answered_leg:
		frappe.throw(_("{0} already answered.").format(frappe.utils.get_fullname(log.receiver)))
	if log.status != "Ringing" or user not in (live.read(call_id).get("users") or []):
		frappe.throw(_("The call already ended."))
	return log


def _rang(log) -> list[str]:
	return json.loads(log.ring_log or "{}").get("rang") or []


def _account(log):
	return frappe.get_doc(ACCOUNT, log.medium)


def _way_to(number: str):
	"""(account, peer): the shop's number this customer last wrote to and how WhatsApp spells theirs."""
	from frappe_whatsapp import channel, window

	accounts = answering_accounts()
	if not accounts:
		frappe.throw(reasons.message("calling_off"))
	hidden = whatsapp_peer.is_user_id(number)
	spellings = [number] if hidden else window.peer_candidates(channel.wa_digits(number))
	if not spellings:
		frappe.throw(reasons.message("invalid_number"))
	last = frappe.get_all(
		"WhatsApp Message",
		filters={
			"type": "Incoming",
			"wa_user_id" if hidden else "from": ["in", spellings],
			"whatsapp_account": ["in", [a.name for a in accounts]],
		},
		fields=["from", "whatsapp_account"],
		order_by="creation desc",
		limit=1,
	)
	name = last[0].whatsapp_account if last else accounts[0].name
	return frappe.get_doc(ACCOUNT, name), last[0]["from"] if last and not hidden else spellings[0]
