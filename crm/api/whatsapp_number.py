"""Ask a customer who hides their number on WhatsApp to share it, with WhatsApp's own button."""

import frappe
from frappe import _

from crm import whatsapp_peer
from crm.api import outbox, outbox_bridge


def freeze(conversation):
	"""The question as WhatsApp takes it; WhatsApp draws the button and words it in the customer's language."""
	from frappe_whatsapp.native_outbox import validate_payload

	if conversation.provider != "WhatsApp":
		frappe.throw(_("Only a WhatsApp customer can be asked for their number."))
	question = {
		"messaging_product": "whatsapp",
		"recipient_type": "individual",
		**whatsapp_peer.address(conversation.peer_id),
		"type": "interactive",
		"interactive": {
			"type": "request_contact_info",
			"body": {"text": _("Would you share your phone number with us so we can help you better?")},
			"action": {"name": "request_contact_info"},
		},
	}
	try:
		return validate_payload(
			question, account_id=conversation.account_id, peer_id=conversation.peer_id
		).decode()
	except ValueError:
		frappe.throw(_("Invalid reply content."))


@frappe.whitelist(methods=["POST"])
def ask(customer: str, request_id: str) -> dict:
	"""Send the question in the customer's conversation; it follows the same ownership as any reply."""
	from frappe_whatsapp import window

	from crm.api.whatsapp import validate_access
	from crm.permissions.whatsapp_read import can_read_message

	validate_access()
	if not whatsapp_peer.is_user_id(customer):
		frappe.throw(_("We already have this customer's number."))
	last = frappe.get_all(
		"WhatsApp Message",
		filters={"wa_user_id": customer, "type": "Incoming"},
		fields=["name", "whatsapp_account"],
		order_by="creation desc",
		limit=1,
	)
	if not last or not can_read_message(last[0].name):
		frappe.throw(_("Not permitted to access this conversation."), frappe.PermissionError)
	account = frappe.get_doc("WhatsApp Account", last[0].whatsapp_account)
	if whatsapp_peer.phone_of(account.phone_id, customer):
		frappe.throw(_("We already have this customer's number."))
	if not window.is_open(account.name, customer, exact=True).open:
		frappe.throw(_("You can ask within 24 hours of their last message."))
	conversation = outbox_bridge.conversation_for_reply(
		account, customer, frappe.session.user, f"number:{request_id}"
	)
	return outbox.queue_number_request(conversation.name, conversation.generation, request_id)
