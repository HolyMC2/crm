"""The CRM Call Log of a call a provider carries."""

from __future__ import annotations

import json

import frappe

DOCTYPE = "CRM Call Log"
# Statuses after which a call does not change any more.
FINAL = frozenset({"Completed", "Failed", "Busy", "No Answer", "Canceled"})
# How a call nobody took ended (`dial_outcome`), and the status it leaves on the log.
CLOSED, NO_ANSWER = "closed", "no-answer"
OUTCOME_STATUS = {
	CLOSED: "No Answer",
	NO_ANSWER: "No Answer",
	"busy": "Busy",
	"failed": "Failed",
	"canceled": "Canceled",
}
# How a ringing device ends when it was not the one that answered.
UNANSWERED_LEG = frozenset({"canceled", "no-answer", "busy", "failed"})


def locked(call_id: str):
	"""The call's log with its row locked, or None; the first read of a fresh transaction."""
	found = frappe.db.get_value(DOCTYPE, call_id, "name", for_update=True)
	return frappe.get_doc(DOCTYPE, found) if found else None


def is_write_conflict(exc: Exception) -> bool:
	"""The log moved under this request: 1020 «Record has changed since last read» (Frappe raises QueryDeadlockError), a 1213 deadlock, or Frappe's own «modified after you opened it» check."""
	if isinstance(exc, frappe.QueryDeadlockError | frappe.TimestampMismatchError):
		return True
	args = getattr(exc, "args", None) or ()
	return bool(args) and args[0] in (1020, 1213)


def link_customer(log, contact: dict) -> None:
	"""Put the call on the person's open deal, else their lead, else their contact."""
	if not contact.get("name"):
		return
	if contact.get("lead"):
		log.link_with_reference_doc("CRM Lead", contact["lead"])
	elif contact.get("deal"):
		log.link_with_reference_doc("CRM Deal", contact["deal"])
	else:
		log.link_with_reference_doc("Contact", contact["name"])


def unanswered(log) -> bool:
	outcome = log.get("dial_outcome") or ""
	return log.get("type") == "Incoming" and bool(outcome) and outcome != "completed"


def next_status(log, status: str, *, keep_final: bool = False) -> str:
	"""The status the log takes when the provider reports `status`."""
	if unanswered(log):
		return log.status  # the caller's leg ending «completed» after a message is not an answer
	if keep_final and log.status in FINAL and status not in FINAL:
		return log.status
	return status


def mark_unanswered(call_id: str | None, outcome: str, *, after_hours: bool = False) -> None:
	"""Note that nobody was rung or answered, so a later status of the caller's leg does not turn the call into an answered one."""
	if not call_id or not frappe.db.exists(DOCTYPE, call_id):
		return
	meta = frappe.get_meta(DOCTYPE)
	values = {"status": OUTCOME_STATUS.get(outcome, "No Answer")}
	if meta.has_field("dial_outcome"):
		values["dial_outcome"] = outcome
	if after_hours and meta.has_field("after_hours"):
		values["after_hours"] = 1
	_write(call_id, values)


def note_ring(call_id: str | None, entry: dict) -> None:
	"""Keep who was at work and who rang (crm.call_rule.log_entry)."""
	if not call_id or not frappe.get_meta(DOCTYPE).has_field("ring_log"):
		return
	if frappe.db.exists(DOCTYPE, call_id):
		_write(call_id, {"ring_log": json.dumps(entry, separators=(",", ":"))})


def note_answer(call_id: str | None, leg_id: str, user: str) -> None:
	"""The device that answered: whoever took an incoming call becomes its receiver. The first answer stays."""
	if not call_id or not frappe.get_meta(DOCTYPE).has_field("answered_leg"):
		return
	current = frappe.db.get_value(DOCTYPE, call_id, ["answered_leg", "type"], as_dict=True)
	if not current or current.answered_leg:
		return
	values = {"answered_leg": leg_id}
	if user and current.type == "Incoming":
		values["receiver"] = user
	_write(call_id, values)


def lost_the_race(call_id: str | None, leg_id: str, leg_status: str) -> bool:
	"""True for a device that stopped ringing because another one answered: it must not move the call's status."""
	if leg_status not in UNANSWERED_LEG or not call_id:
		return False
	if not frappe.get_meta(DOCTYPE).has_field("answered_leg"):
		return False
	answered = frappe.db.get_value(DOCTYPE, call_id, "answered_leg")
	return bool(answered) and answered != leg_id


def _write(call_id: str, values: dict) -> None:
	frappe.db.set_value(DOCTYPE, call_id, values, update_modified=False)
	frappe.db.commit()  # nosemgrep: frappe-manual-commit -- a provider's webhook: its answer follows
