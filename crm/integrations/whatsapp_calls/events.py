"""What Meta reports about a call, on the CRM Call Log and in the browsers it concerns."""

from __future__ import annotations

import re
from functools import partial

import frappe
from frappe import _
from frappe.utils import now_datetime, time_diff_in_seconds

from crm import whatsapp_peer
from crm.integrations.api import _get_contact_for_verified_provider
from crm.telephony import call_log, line
from crm.telephony.answer import Ring

from . import live
from .provider import ACCOUNT, WhatsAppProvider, line_number

TRIES = 3
OUTGOING_STATUS = {"RINGING": "Ringing", "ACCEPTED": "In Progress", "REJECTED": "Busy"}


def on_event(event: dict) -> None:
	"""Hook `whatsapp_call_event`: runs once the receipt is stored, in a transaction of its own."""
	frappe.db.after_commit.add(partial(handle, event))


def handle(event: dict) -> None:
	for attempt in range(1, TRIES + 1):
		try:
			_handler(event)(event)
			frappe.db.commit()  # nosemgrep: frappe-manual-commit -- background job boundary
			return
		except Exception as exc:
			frappe.db.rollback()
			if attempt < TRIES and call_log.is_write_conflict(exc):
				continue
			frappe.log_error(
				title="WhatsApp call event not handled",
				reference_doctype=call_log.DOCTYPE,
				reference_name=event["call_id"],
			)
			frappe.db.commit()  # nosemgrep: frappe-manual-commit -- keeps the Error Log row
			return


def _handler(event):
	if event["kind"] == "status":
		return outgoing_status
	if event["kind"] == "terminate":
		return ended
	return incoming if event["direction"] == "Incoming" else outgoing_answered


def incoming(event: dict) -> None:
	call_id = event["call_id"]
	if frappe.db.exists(call_log.DOCTYPE, call_id):
		return
	account = _account(event["account"])
	open_log(event, account)
	at = event["at"]
	if at and time_diff_in_seconds(now_datetime(), at) > live.RINGING_SECONDS:
		call_log.mark_unanswered(call_id, call_log.NO_ANSWER)
		return
	number = line_number(account)
	steps = line.incoming(WhatsAppProvider(), caller=caller_of(event), number=number, call_id=call_id)
	ring = next((step for step in steps if isinstance(step, Ring)), None)
	if not ring:
		return
	users = [target.value for target in ring.targets]
	name = event["profile_name"]
	live.keep(call_id, users=users, sdp=event["sdp"], number=caller_of(event), name=name)
	live.tell(users, "ringing", call_id, sdp=event["sdp"], number=caller_of(event), name=name)
	live.push(
		users,
		title=_("WhatsApp call"),
		body=name or caller_of(event) or _("Customer"),
		call_id=call_id,
		urgent=True,
	)


def outgoing_answered(event: dict) -> None:
	"""The customer's side of the audio. It can come before `place` has stored the call: whoever looks second finds it."""
	live.keep(event["call_id"], sdp=event["sdp"])
	caller = frappe.db.get_value(call_log.DOCTYPE, event["call_id"], "caller", for_update=True)
	if caller:
		live.tell([caller], "audio", event["call_id"], sdp=event["sdp"])


def outgoing_status(event: dict) -> None:
	status = OUTGOING_STATUS.get(event["status"])
	log = call_log.locked(event["call_id"])
	if not status or not log or log.type != "Outgoing":
		return
	log.status = call_log.next_status(log, status, keep_final=True)
	if status == "In Progress" and not log.start_time:
		log.start_time = event["at"]
	log.save(ignore_permissions=True)
	live.tell([log.caller], "status", event["call_id"], status=log.status)


def ended(event: dict) -> None:
	call_id = event["call_id"]
	log = call_log.locked(call_id) or open_log(event, _account(event["account"]))
	log.end_time = event["ended_at"] or event["at"] or now_datetime()
	log.start_time = event["started_at"] or log.start_time
	log.duration = event["duration"] or log.duration or 0
	log.status = _final_status(log, event)
	missed = log.type == "Incoming" and not log.answered_leg
	if missed and not log.dial_outcome:
		log.dial_outcome = call_log.NO_ANSWER
	log.save(ignore_permissions=True)
	ringing = live.read(call_id).get("users") or []
	live.forget(call_id)
	live.tell([*ringing, log.caller, log.receiver], "ended", call_id, status=log.status)
	if missed and ringing:
		live.push(
			ringing,
			title=_("Missed WhatsApp call"),
			body=event["profile_name"] or caller_of(event) or _("Customer"),
			call_id=call_id,
		)


def _final_status(log, event) -> str:
	if log.type == "Incoming" and not log.answered_leg:
		return log.status if log.status in call_log.FINAL else "No Answer"
	if event["duration"]:
		return "Completed"
	if log.status in call_log.FINAL:
		return log.status
	if event["status"] == "FAILED":
		return "Failed"
	return "Completed" if log.type == "Incoming" else "No Answer"


def on_permission(event: dict) -> None:
	"""Hook `whatsapp_call_permission`: tell whoever asked that the customer answered."""
	for peer in (p for p in (event["peer"], event.get("peer_id")) if p):
		asked = frappe.cache.get_value(asked_key(event["account"], peer), expires=True)
		if asked:
			frappe.db.after_commit.add(
				partial(live.tell, [asked], "permission", "", number=peer, allowed=event["allowed"])
			)
			return


def asked_key(account: str, peer: str) -> str:
	key = peer if whatsapp_peer.is_user_id(peer) else peer[-10:]
	return f"crm_whatsapp_call_asked:{account}:{key}"


def open_log(event: dict, account) -> frappe._dict:
	incoming_call = event["direction"] == "Incoming"
	customer, shop = caller_of(event), line_number(account)
	log = frappe.get_doc(
		{
			"doctype": call_log.DOCTYPE,
			"id": event["call_id"],
			"telephony_medium": WhatsAppProvider.medium,
			"medium": account.name,
			"type": event["direction"],
			"status": "Ringing",
			"from": customer if incoming_call else shop,
			"to": shop if incoming_call else customer,
			"start_time": event["at"] or now_datetime(),
		}
	)
	# A customer may hide their number, and a new account may not know its own yet.
	log.flags.ignore_mandatory = True
	if event["peer"]:
		call_log.link_customer(log, _get_contact_for_verified_provider(customer))
	return log.insert(ignore_permissions=True)


def caller_of(event: dict) -> str:
	"""The customer's number; their name when WhatsApp hides it."""
	if event["peer"]:
		return f"+{event['peer']}"
	# They choose that name: with its digits it could pass for somebody else's number.
	return re.sub(r"[\d+]", "", event["profile_name"]).strip() or _("WhatsApp customer")


def _account(name: str):
	return frappe.db.get_value(ACCOUNT, name, ["name", "phone_id", "display_phone_number"], as_dict=True)
