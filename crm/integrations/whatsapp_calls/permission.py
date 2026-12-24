from __future__ import annotations

import frappe
from frappe import _

from crm import whatsapp_peer


def freeze(payload: dict, conversation) -> str:
	"""WhatsApp's own question to the customer, with «Allow» and «Don't allow» under the text."""
	from frappe_whatsapp.native_outbox import validate_payload

	if conversation.provider != "WhatsApp":
		frappe.throw(_("Calls need a WhatsApp conversation."))
	question = {
		"messaging_product": "whatsapp",
		"recipient_type": "individual",
		**whatsapp_peer.address(conversation.peer_id),
		"type": "interactive",
		"interactive": {
			"type": "call_permission_request",
			"body": {"text": payload["text"]},
			"action": {"name": "call_permission_request"},
		},
	}
	try:
		return validate_payload(
			question, account_id=conversation.account_id, peer_id=conversation.peer_id
		).decode()
	except ValueError:
		frappe.throw(_("Invalid reply content."))
