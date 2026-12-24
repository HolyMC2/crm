# Copyright (c) 2026, Grupo Doco and contributors
# For license information, please see license.txt
"""WhatsApp attribution."""

import json
import re

import frappe
from frappe.utils import add_days, get_datetime, now_datetime

from crm import whatsapp_peer
from crm.integrations.api import (
	_PHONE_CANDIDATE_LIMIT as _LINK_LIMIT,
)
from crm.integrations.api import (
	_get_contact_for_verified_provider,
	_phone_deals,
	_phone_fields,
	_phone_rows,
	get_contact_by_phone_number,
)

POST_SALE_GRACE_DAYS = 14
_TERMINAL_STATUS_TYPES = {"Won", "Lost", "Junk"}


def resolve_inbound_reference(number: str):
	"""Attribution ladder for an unreferenced inbound message. (docname, doctype) or (None, None)."""
	contact = _get_contact_for_verified_provider(number)
	lead = contact.get("lead")
	contact_name = None if lead else contact.get("name")
	if not contact_name and not lead:
		# WhatsApp sends MX numbers as 521XXXXXXXXXX while contacts often store
		# +52 XX...; fall back to the prefix-agnostic trailing ten digits.
		contact_name = _contact_by_trailing_digits(number)
	deals = []
	if contact_name:
		deals = frappe.db.sql(
			"""SELECT cd.name, cd.modified, st.type AS status_type
			FROM `tabCRM Deal` cd
			JOIN `tabCRM Contacts` cc ON cc.parent = cd.name AND cc.parenttype = 'CRM Deal'
			LEFT JOIN `tabCRM Deal Status` st ON st.name = cd.status
			WHERE cc.contact = %s AND cc.is_primary = 1
			ORDER BY cd.modified DESC""",
			(contact_name,),
			as_dict=True,
		)
	for deal in deals:
		if deal.status_type not in _TERMINAL_STATUS_TYPES:
			return deal.name, "CRM Deal"
	grace_floor = add_days(now_datetime(), -POST_SALE_GRACE_DAYS)
	for deal in deals:
		if get_datetime(deal.modified) >= grace_floor or _deal_has_active_warranty(deal.name, trusted=True):
			return deal.name, "CRM Deal"
	if lead:
		return lead, "CRM Lead"
	return None, None


def reference_of_user_id(user_id, account, *, worker=False):
	"""The lead or deal this customer's chat is filed under when they hide their number: the newest one still open, or closed within the same grace a number gets. (docname, doctype) or (None, None)."""
	if not whatsapp_peer.is_user_id(user_id):
		return None, None
	rows = frappe.get_all(
		"WhatsApp Message",
		filters={
			"wa_user_id": ["in", [user_id, *whatsapp_peer.earlier_ids(account, user_id)]],
			"reference_doctype": ["in", ["CRM Deal", "CRM Lead"]],
			"reference_name": ["is", "set"],
		},
		fields=["reference_doctype", "reference_name"],
		order_by="creation desc",
		limit=1,
	)
	if not rows:
		return None, None
	doctype, name = rows[0].reference_doctype, rows[0].reference_name
	if doctype == "CRM Lead":
		name, doctype = _converted(name)
	if worker and not frappe.has_permission(doctype, "read", doc=name):
		return None, None
	if doctype == "CRM Lead":
		return name, doctype
	deal = frappe.db.get_value("CRM Deal", name, ["name", "modified", "status"], as_dict=True)
	closed = deal and frappe.db.get_value("CRM Deal Status", deal.status, "type") in _TERMINAL_STATUS_TYPES
	if not deal or (
		closed
		and get_datetime(deal.modified) < add_days(now_datetime(), -POST_SALE_GRACE_DAYS)
		and not _deal_has_active_warranty(name, trusted=not worker)
	):
		return None, None
	return name, doctype


def _converted(lead):
	"""The deal a lead became, else the lead itself (none when it was deleted)."""
	deal = frappe.get_all("CRM Deal", filters={"lead": lead}, pluck="name", order_by="modified desc", limit=1)
	if deal:
		return deal[0], "CRM Deal"
	return (lead, "CRM Lead") if frappe.db.exists("CRM Lead", lead) else (None, "CRM Lead")


def _contact_by_trailing_digits(number):
	"""Newest contact whose phone (any row) shares the trailing ten digits."""
	digits = re.sub(r"\D", "", number or "")[-10:]
	if len(digits) < 10:
		return None
	rows = frappe.db.sql(
		"""SELECT cp.parent FROM `tabContact Phone` cp
		JOIN `tabContact` c ON c.name = cp.parent
		WHERE cp.parenttype = 'Contact'
		AND RIGHT(REGEXP_REPLACE(cp.phone, '[^0-9]', ''), 10) = %s
		ORDER BY c.modified DESC LIMIT 1""",
		(digits,),
	)
	return rows[0][0] if rows else None


def resolve_reference_for_number(number: str):
	"""Worker lookup. No private provider authority is inferred from the actor role."""
	contact = get_contact_by_phone_number(number)
	if contact.get("lead"):
		return contact["lead"], "CRM Lead"
	if not contact.get("name"):
		return None, None
	deals = _phone_deals(contact["name"])
	statuses = _phone_rows(
		"CRM Deal Status", {row.status for row in deals if row.get("status")}, ["name", "type"]
	)
	types = {row.name: row.get("type") for row in statuses}
	opened = [
		row
		for row in deals
		if types.get(row.get("status")) and types[row.status] not in _TERMINAL_STATUS_TYPES
	]
	if opened:
		return (opened[0].name, "CRM Deal") if len(opened) == 1 else (None, None)
	grace_floor = add_days(now_datetime(), -POST_SALE_GRACE_DAYS)
	eligible = [
		row
		for row in deals
		if types.get(row.get("status")) in _TERMINAL_STATUS_TYPES
		and (
			(row.get("modified") and get_datetime(row.modified) >= grace_floor)
			or _deal_has_active_warranty(row.name)
		)
	]
	return (eligible[0].name, "CRM Deal") if len(eligible) == 1 else (None, None)


def _deal_has_active_warranty(deal_name, *, trusted=False):
	if "taller" not in frappe.get_installed_apps() or not (
		trusted
		or (
			"repair_orders" in _phone_fields("CRM Deal")
			and "repair_order" in _phone_fields("CRM Deal Repair Order", parenttype="CRM Deal")
		)
	):
		return False
	links = frappe.get_all(
		"CRM Deal Repair Order",
		filters={"parent": deal_name, "parenttype": "CRM Deal", "parentfield": "repair_orders"},
		fields=["repair_order"],
		limit_page_length=_LINK_LIMIT + 1,
	)
	if len(links) > _LINK_LIMIT:
		return False
	rows = _phone_rows(
		"Repair Order", {row.repair_order for row in links}, ["name", "warranty_expires_on"], trusted=trusted
	)
	return any(
		row.get("warranty_expires_on")
		and get_datetime(row.warranty_expires_on).date() >= now_datetime().date()
		for row in rows
	)


def verified_receipt_reference(doc):
	"""Use an existing account/peer conversation only under its verified worker receipt."""
	receipt_name = frappe.flags.get("meta_webhook_receipt")
	if not receipt_name or getattr(frappe, "request", None) or doc.get("type") != "Incoming":
		return None, None
	if not doc.get("whatsapp_account") or not doc.get("message_id"):
		return None, None
	if not all(frappe.db.exists("DocType", name) for name in ("Meta Webhook Receipt", "WhatsApp Account")):
		return None, None
	from crm.api import conversation_activity
	from crm.api import conversations as control

	try:
		payload = frappe.db.get_value("Meta Webhook Receipt", receipt_name, "payload")
		if not isinstance(payload, str) or len(payload.encode()) > 128 * 1024:
			return None, None
		message = json.loads(payload)["change"]["value"]["messages"][0]
		peer = conversation_activity.sender_of(message)
		if (
			message.get("id") != doc.message_id
			or not peer
			or peer not in (doc.get("from"), doc.get("wa_user_id"))
		):
			return None, None
		account = frappe.get_doc("WhatsApp Account", doc.whatsapp_account)
		row, envelope, _ = conversation_activity._receipt(
			receipt_name, "WhatsApp", account.phone_id, peer, int(message["timestamp"])
		)
		if not (
			account.status == "Active"
			and (account.mode or "Live") == "Live"
			and account.app_id == row.app_id
			and account.business_id == envelope["business_id"]
		):
			return None, None
		peer = whatsapp_peer.canonical("WhatsApp", account.phone_id, peer)
		name = control.conversation_key("WhatsApp", account.phone_id, peer)
		if not frappe.db.exists(
			control.EVENT, {"conversation": name, "source_receipt": receipt_name, "action": "customer_reply"}
		):
			return None, None
		conversation = control._load(name)
		if not (
			conversation.provider == "WhatsApp"
			and conversation.account_id == account.phone_id
			and conversation.account_record == account.name
			and conversation.peer_id == peer
			and (conversation.shop_key or "") == (account.get("doco_shop") or "")
			and conversation.reference_doctype in {"CRM Lead", "CRM Deal"}
			and conversation.reference_name
			and frappe.db.exists(conversation.reference_doctype, conversation.reference_name)
		):
			return None, None
		return conversation.reference_name, conversation.reference_doctype
	except (
		ValueError,
		TypeError,
		KeyError,
		IndexError,
		frappe.DoesNotExistError,
		conversation_activity.CustomerActivityError,
	):
		return None, None
