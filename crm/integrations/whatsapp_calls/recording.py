"""The audio of a WhatsApp call, recorded by the browser that took it."""

from __future__ import annotations

import frappe
from frappe import _
from frappe.utils import cint

from crm import inbox
from crm.telephony import call_log

from .provider import WhatsAppProvider

TYPES = {"audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a"}
MAX_BYTES = 40 * 1024 * 1024


def wanted() -> bool:
	return bool(cint(inbox.settings().get("call_record_whatsapp")))


def save(call_id: str, content: bytes, content_type: str, user: str) -> None:
	log = call_log.locked(call_id)
	if not log or log.telephony_medium != WhatsAppProvider.medium or user not in (log.caller, log.receiver):
		frappe.throw(_("This call is not yours."), frappe.PermissionError)
	extension = TYPES.get((content_type or "").split(";", 1)[0].strip().lower())
	if not wanted() or log.recording_url or not extension or not 0 < len(content) <= MAX_BYTES:
		frappe.throw(_("The recording was not saved."))
	stored = frappe.get_doc(
		{
			"doctype": "File",
			"file_name": f"llamada-{frappe.generate_hash(length=10)}.{extension}",
			"attached_to_doctype": call_log.DOCTYPE,
			"attached_to_name": log.name,
			"attached_to_field": "recording_url",
			"is_private": 1,
			"content": content,
		}
	).insert(ignore_permissions=True)  # the caller took this call, checked above
	log.db_set("recording_url", stored.file_url, update_modified=False)
