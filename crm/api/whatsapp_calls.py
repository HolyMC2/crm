"""Calls on the shop's WhatsApp numbers: the softphone of the SPA and the owner's switch."""

import frappe
from frappe.utils import cint

from crm.call_team import require_manager
from crm.integrations.whatsapp_calls import calls, recording, switch


@frappe.whitelist()
def ringing() -> dict:
	"""What rings for the caller now, and whether their browser records the calls it takes."""
	frappe.has_permission("CRM Call Log", "read", throw=True)
	return {"calls": calls.ringing(frappe.session.user), "record": recording.wanted()}


@frappe.whitelist(methods=["POST"])
def answer(call_id: str, sdp: str) -> None:
	calls.answer(call_id, sdp, frappe.session.user)


@frappe.whitelist(methods=["POST"])
def decline(call_id: str) -> None:
	calls.decline(call_id, frappe.session.user)


@frappe.whitelist(methods=["POST"])
def hang_up(call_id: str) -> None:
	calls.hang_up(call_id, frappe.session.user)


@frappe.whitelist(methods=["POST"])
def place(number: str, sdp: str) -> dict:
	frappe.has_permission("CRM Call Log", "create", throw=True)
	return calls.place(number, sdp, frappe.session.user)


@frappe.whitelist()
def progress(call_id: str) -> dict:
	return calls.progress(call_id, frappe.session.user)


@frappe.whitelist(methods=["POST"])
def ask(number: str, request_id: str) -> dict:
	frappe.has_permission("CRM Call Log", "create", throw=True)
	return calls.ask(number, request_id, frappe.session.user)


@frappe.whitelist(methods=["POST"])
def save_recording(call_id: str) -> None:
	audio = frappe.request.files.get("file")
	content = audio.stream.read(recording.MAX_BYTES + 1) if audio else b""
	recording.save(call_id, content, audio.mimetype if audio else "", frappe.session.user)


@frappe.whitelist()
def numbers() -> list[dict]:
	require_manager()
	return switch.numbers()


@frappe.whitelist(methods=["POST"])
def turn(account: str, on: int | str) -> list[dict]:
	require_manager()
	return switch.turn(account, bool(cint(on)))
