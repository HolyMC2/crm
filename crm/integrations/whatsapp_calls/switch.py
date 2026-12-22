"""The owner's switch for calls on each WhatsApp number: Meta's settings, the webhook and who answers."""

from __future__ import annotations

import frappe
from frappe import _
from frappe.utils import getdate

from crm import inbox
from crm.api.shell import bump_boot_cache
from crm.telephony import registry

from . import hours, reasons
from .provider import ACCOUNT, WhatsAppProvider, available, line_number

AGENT = "CRM Telephony Agent"


def numbers() -> list[dict]:
	"""The shop's WhatsApp numbers, whether each takes calls and what stops one that should."""
	if not available():
		return []
	rows = frappe.get_all(
		ACCOUNT,
		filters={"status": "Active"},
		fields=["name", "account_name", "phone_id", "display_phone_number", "calls_enabled"],
		order_by="creation asc",
	)
	return [
		{
			"account": row.name,
			"label": row.account_name or row.name,
			"number": line_number(row),
			"on": bool(row.calls_enabled),
			"problem": _problem(row.name) if row.calls_enabled else "",
		}
		for row in rows
	]


def _problem(name: str) -> str:
	from frappe_whatsapp import calling

	account = frappe.get_doc(ACCOUNT, name)
	try:
		live = calling.read_settings(account)
		if str(live.get("status")).upper() != "ENABLED":
			return _("Meta turned this number's calls off. Turn them off and on again here.")
		if (live.get("restrictions") or {}).get("restrictions_list"):
			return reasons.message("paused_by_meta")
		return "" if calling.listens(account) else reasons.message("webhook_missing")
	except calling.CallingError as refused:
		return reasons.message(refused.reason_code)


def turn(name: str, on: bool) -> list[dict]:
	from frappe_whatsapp import calling

	account = frappe.get_doc(ACCOUNT, name, for_update=True)
	try:
		if on:
			_turn_on(account, calling)
		else:
			calling.write_settings(account, {"status": "DISABLED"})
			account.db_set("calls_enabled", 0)
	except calling.CallingError as refused:
		frappe.throw(reasons.message(refused.reason_code), title=_("Calls did not change"))
	# Every open Muelle learns on its next boot whether it rings.
	bump_boot_cache()
	return numbers()


def _turn_on(account, calling) -> None:
	if not line_number(account):
		account.db_set("display_phone_number", calling.display_number(account))
	calling.listen(account)
	call_hours = hours.for_meta(inbox.settings(), getdate())
	calling.write_settings(
		account,
		{
			"status": "ENABLED",
			"call_icon_visibility": "DEFAULT",
			# A customer who calls may let the shop call back without being asked.
			"callback_permission_status": "ENABLED",
			"call_hours": call_hours,
		},
	)
	account.db_set({"calls_enabled": 1, "calls_hours_hash": hours.digest(call_hours)})
	_same_people(line_number(account))


def _same_people(number: str) -> None:
	"""Whoever already answers the shop's phone line answers WhatsApp too."""
	mine = WhatsAppProvider.number_field
	for provider in registry.providers():
		if not provider.rings_team or provider.number_field == mine:
			continue
		for user in frappe.get_all(
			AGENT, filters={provider.number_field: ["is", "set"], mine: ["is", "not set"]}, pluck="name"
		):
			frappe.db.set_value(AGENT, user, mine, number)


def all_on() -> bool:
	return WhatsAppProvider().enabled()


def turn_all(on: bool) -> None:
	"""The one switch of Ajustes del negocio and of the owner's assistant."""
	from crm.call_team import require_manager

	require_manager()
	for row in numbers():
		if row["on"] != bool(on):
			turn(row["account"], bool(on))
