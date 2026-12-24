"""The WhatsApp customer behind a conversation: a phone number, or Meta's id for them when they hide it."""

# A conversation keeps the peer it began with. When a customer known only by their user id gives a
# number, frappe_whatsapp ties the two (`identity`) and `canonical` leads either one to the
# conversation they have. A user id is never a phone: its digits are not dialled, matched or shown.

import re

import frappe

SUFFIX = 10
MESSAGE = "WhatsApp Message"
USER_ID = r"[A-Z]{2}\.(?:ENT\.)?[A-Za-z0-9]{1,128}"
PATTERN = rf"(?:[0-9]{{1,40}}|{USER_ID})"


def _identity():
	"""frappe_whatsapp's record of numbers and user ids, None on a site (or a release) without it."""
	try:
		from frappe_whatsapp import identity
	except ImportError:
		return None
	return identity if "frappe_whatsapp" in frappe.get_installed_apps() and identity.ready() else None


def is_user_id(value):
	return isinstance(value, str) and re.fullmatch(USER_ID, value) is not None


def digits(value):
	"""The digits of a phone; none for a user id."""
	return "" if is_user_id(value) else re.sub(r"[^0-9]", "", str(value or ""))


def address(peer):
	"""How a WhatsApp request names this customer."""
	return {"recipient": peer} if is_user_id(peer) else {"to": peer}


def readdress(payload, peer):
	"""The same request to the peer of the conversation that governs it."""
	return {
		**{key: value for key, value in payload.items() if key not in ("to", "recipient")},
		**address(peer),
	}


def has_user_ids():
	return bool(frappe.db.has_column(MESSAGE, "wa_user_id"))


def _spellings(phone):
	try:
		from frappe_whatsapp.window import peer_candidates
	except ImportError:
		return [phone]
	return list(dict.fromkeys([phone, *peer_candidates(phone)]))


def person(account_id, peer):
	"""{phone, user_ids}: everything Meta has said names this customer on this business number."""
	identity = _identity()
	if is_user_id(peer):
		known = identity.phone_of(identity.business_of(account_id), peer) if identity else ""
		return frappe._dict(phone=known, user_ids=[peer])
	phone = digits(peer)
	if not identity or not phone:
		return frappe._dict(phone=phone, user_ids=[])
	return frappe._dict(
		phone=phone, user_ids=identity.user_ids_of(identity.business_of(account_id), _spellings(phone))
	)


def phone_of(account_id, peer):
	"""The customer's number, «» while they hide it."""
	return person(account_id, peer).phone if is_user_id(peer) else digits(peer)


def earlier_ids(account, user_id):
	"""The user ids this customer had before they changed their number."""
	identity = _identity()
	business = identity and account and frappe.db.get_value("WhatsApp Account", account, "business_id")
	return identity.earlier_ids(business, user_id) if business else []


def canonical(provider, account_id, peer):
	"""The peer of the conversation this customer already has, whichever of their two names Meta used now."""
	if provider != "WhatsApp" or not isinstance(peer, str) or not isinstance(account_id, str):
		return peer
	from crm.api import conversations as control

	who = person(account_id, peer)
	for user_id in who.user_ids:
		if frappe.db.exists(control.DOCTYPE, control.conversation_key(provider, account_id, user_id)):
			return user_id
	return who.phone if is_user_id(peer) and who.phone else peer


def number_sql(alias=""):
	"""The customer's number on a message row, «» while they hide it."""
	return f"COALESCE(CASE WHEN {alias}type='Incoming' THEN {alias}`from` ELSE {alias}`to` END,'')"


def peer_sql(alias=""):
	"""What names the customer on a message row: their number, else their user id."""
	number = number_sql(alias)
	return f"COALESCE(NULLIF({number},''),{alias}wa_user_id)" if has_user_ids() else number


def rows_of(account_id, peer, *, alias="", number=None, exact=False):
	"""(SQL, values): the message rows of this customer. Numbers match by their last ten digits (`exact`: whole), a user id only whole."""
	number = number or number_sql(alias)
	by_number = f"{number}=%s" if exact else f"RIGHT({number},{SUFFIX})=RIGHT(%s,{SUFFIX})"
	if not is_user_id(peer):
		return by_number, [peer]
	if not has_user_ids():
		return "1=0", []
	phone = phone_of(account_id, peer)
	if not phone:
		return f"{alias}wa_user_id=%s", [peer]
	return f"({alias}wa_user_id=%s OR {by_number})", [peer, phone]


def known(user_ids):
	"""{user_id: {phone, profile_name, username}} as Meta last reported them."""
	user_ids = sorted({value for value in user_ids if is_user_id(value)})
	if not user_ids or not _identity():
		return {}
	rows = frappe.get_all(
		"WhatsApp User ID",
		filters={"user_id": ["in", user_ids]},
		fields=["user_id", "phone", "profile_name", "username"],
		order_by="modified asc",
	)
	return {row.user_id: row for row in rows}


def user_ids_with(tail):
	"""The user ids of customers whose number ends in these digits."""
	if len(tail or "") < 7 or not _identity():
		return []
	return frappe.get_all("WhatsApp User ID", filters={"phone": ["like", f"%{tail}"]}, pluck="user_id")


def peer_filters(tail):
	"""or_filters for the conversations of a number by its last digits. A user id only ends like a number by chance: those are looked up."""
	numbers = [["peer_id", "like", f"%{tail}"], ["peer_id", "not like", "%.%"]]
	user_ids = user_ids_with(tail)
	names = frappe.get_all("CRM Conversation", filters=numbers, pluck="name", limit=50) if tail else []
	return [["name", "in", names or [""]], ["peer_id", "in", user_ids or [""]]]


def governed_numbers(account_id):
	"""{last ten digits: user id} of the customers whose conversation on this number began without one."""
	identity = _identity()
	if not identity:
		return {}
	rows = frappe.db.sql(
		"""SELECT u.phone, u.user_id FROM `tabWhatsApp User ID` u
		JOIN `tabCRM Conversation` c ON c.peer_id=u.user_id
		WHERE c.provider='WhatsApp' AND c.account_id=%s AND u.business_id=%s AND COALESCE(u.phone,'')<>''""",
		(account_id, identity.business_of(account_id) or ""),
	)
	return {phone[-SUFFIX:]: user_id for phone, user_id in rows}


def on_number_known(event):
	"""Hook `whatsapp_number_known`, inside the webhook's transaction: the record their chat was filed under gets the number, and a chat filed nowhere goes to the customer who already has it."""
	from crm.api.whatsapp_routing import resolve_inbound_reference

	phone, scope = (
		event["phone"],
		{"wa_user_id": event["user_id"], "whatsapp_account": ["in", event["accounts"]]},
	)
	filed = frappe.get_all(
		MESSAGE,
		filters={
			**scope,
			"reference_doctype": ["in", ["CRM Lead", "CRM Deal"]],
			"reference_name": ["is", "set"],
		},
		fields=["reference_doctype", "reference_name"],
		distinct=True,
		order_by=None,
	)
	for row in filed:
		# Saving a customer's record runs every app's checks: apart, so none can lose the message.
		frappe.enqueue(
			"crm.whatsapp_peer.record_number",
			queue="short",
			enqueue_after_commit=True,
			doctype=row.reference_doctype,
			name=row.reference_name,
			phone=phone,
		)
	for account_id in frappe.get_all(
		"WhatsApp Account", filters={"name": ["in", event["accounts"]]}, pluck="phone_id"
	):
		# Apart too: a conversation is locked before message rows, and this transaction holds those.
		frappe.enqueue(
			"crm.whatsapp_peer.close_earlier",
			queue="short",
			enqueue_after_commit=True,
			account_id=account_id,
			user_id=event["user_id"],
			phone=phone,
		)
	if filed:
		return
	name, doctype = resolve_inbound_reference(phone)
	if not name:
		return
	for message in frappe.get_all(
		MESSAGE, filters={**scope, "reference_name": ["is", "not set"]}, pluck="name"
	):
		frappe.db.set_value(
			MESSAGE, message, {"reference_doctype": doctype, "reference_name": name}, update_modified=False
		)


def close_earlier(account_id, user_id, phone):
	"""A customer who wrote before with their number and then without it had two conversations: the one they are in goes on, with both histories, and the earlier one closes."""
	from crm.api import conversations as control
	from crm.inbox import system_event

	if not frappe.db.exists(control.DOCTYPE, control.conversation_key("WhatsApp", account_id, user_id)):
		return
	for number in _spellings(phone):
		name = control.conversation_key("WhatsApp", account_id, number)
		if not frappe.db.exists(control.DOCTYPE, name):
			continue
		with control.conversation_fence(name):
			doc = control._load(name)
			if doc.control_state == "Closed":
				continue
			before = control._snapshot(doc)
			doc.control_state, doc.human_owner, doc.bot_enabled = "Closed", None, 0
			system_event(
				doc, before, "same-customer:" + user_id, "close", reason="customer_continues_elsewhere"
			)


def record_number(doctype, name, phone):
	"""Write the number a customer shared on their lead, or on their deal's contact, when it has none."""
	from crm.integrations.api import _modern_mexican_number

	number = _modern_mexican_number(phone)
	number = number if number.startswith("+") else "+" + number
	if doctype == "CRM Lead":
		lead = frappe.get_doc(doctype, name)
		if not lead.mobile_no and not lead.converted:
			lead.mobile_no = number
			lead.save(ignore_permissions=True)
		return
	contact = frappe.db.get_value(
		"CRM Contacts", {"parent": name, "parenttype": doctype, "is_primary": 1}, "contact"
	)
	contact = frappe.get_doc("Contact", contact) if contact else None
	if contact and not contact.phone_nos:
		contact.add_phone(number, is_primary_mobile_no=1, is_primary_phone=1)
		contact.save(ignore_permissions=True)
