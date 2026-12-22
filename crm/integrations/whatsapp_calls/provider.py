from __future__ import annotations

import frappe

from crm.telephony.provider import Provider

ACCOUNT = "WhatsApp Account"


class WhatsAppProvider(Provider):
	"""Calls customers make to the shop's WhatsApp number, answered in Muelle."""

	key = "whatsapp"
	medium = "WhatsApp"
	number_field = "whatsapp_number"
	rings_team = True
	browser_only = True
	plays_audio = False

	def enabled(self) -> bool:
		return bool(answering_accounts())

	def account_numbers(self) -> list[str]:
		return [line_number(row) for row in answering_accounts() if line_number(row)]


def available() -> bool:
	return "frappe_whatsapp" in frappe.get_installed_apps() and frappe.get_meta(ACCOUNT).has_field(
		"calls_enabled"
	)


def answering_accounts() -> list[dict]:
	if not available():
		return []
	return frappe.get_all(
		ACCOUNT,
		filters={"calls_enabled": 1, "status": "Active"},
		fields=["name", "account_name", "phone_id", "display_phone_number"],
		order_by="creation asc",
	)


def line_number(account) -> str:
	"""The number customers call, as CRM Telephony Agent keeps it."""
	digits = "".join(c for c in account.get("display_phone_number") or "" if c.isdigit())
	return f"+{digits}" if digits else ""
