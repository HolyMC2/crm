"""Where each person takes the shop's calls."""

from __future__ import annotations

import frappe

from .answer import BROWSER, PHONE, SOFTPHONE, Target
from .provider import Provider

COMPUTER, OWN_PHONE, SIP_PHONE = "Computer", "Phone", "SIP Phone"


def owners(provider: Provider, number: str) -> dict:
	"""{user: device details} of the people on `number`. Reads past permissions: a provider's webhook asks as Guest."""
	digits = "".join(c for c in number or "" if c.isdigit() or c == "+")
	if not provider.number_field or not digits:
		return {}
	agent = frappe.qb.DocType("CRM Telephony Agent")
	user = frappe.qb.DocType("User")
	fields = [
		agent.name,
		agent.call_receiving_device,
		agent.sip_username,
		agent.mobile_no.as_("agent_mobile"),
		user.mobile_no,
	]
	if frappe.get_meta("CRM Telephony Agent").has_field("ring_always"):
		fields.append(agent.ring_always)
	rows = (
		frappe.qb.from_(agent)
		.join(user)
		.on(user.name == agent.name)
		.select(*fields)
		.where(agent[provider.number_field] == digits)
		.orderby(agent.user_name)
	).run(as_dict=True)
	return {row.name: row for row in rows}


def signed_in(users) -> set[str]:
	"""Those of `users` with an open session: only they have Muelle ringing in a browser."""
	users = list(users)
	if not users:
		return set()
	session = frappe.qb.DocType("Sessions")
	rows = frappe.qb.from_(session).select(session.user).distinct().where(session.user.isin(users)).run()
	return {row[0] for row in rows}


def targets(provider: Provider, people: dict) -> dict[str, list[Target]]:
	"""{user: every place that rings for them}; an empty list when nothing can."""
	present = signed_in(people)
	if provider.browser_only:
		return {name: [Target(BROWSER, name)] if name in present else [] for name in people}
	softphones = provider.softphones()
	return {
		name: _targets_of(name, details, present=name in present, softphones=softphones)
		for name, details in people.items()
	}


def _targets_of(name: str, details: dict, *, present: bool, softphones: bool) -> list[Target]:
	device = details.get("call_receiving_device") or COMPUTER
	mobile = details.get("agent_mobile") or details.get("mobile_no")
	if device == OWN_PHONE and mobile:
		return [Target(PHONE, mobile)]
	found = []
	if device == SIP_PHONE and softphones and details.get("sip_username"):
		found.append(Target(SOFTPHONE, details["sip_username"]))
	if present:
		# Their own phone without a number falls back to Muelle in the browser.
		found.append(Target(BROWSER, name))
	return found


def user_of_softphone(username: str) -> str:
	if not username:
		return ""
	return frappe.db.get_value("CRM Telephony Agent", {"sip_username": username}, "user") or ""


def user_of_phone(number: str) -> str:
	"""The person whose calls go to this phone number, compared by its last ten digits."""
	digits = "".join(c for c in number or "" if c.isdigit())
	if len(digits) < 7:
		return ""
	agent = frappe.qb.DocType("CRM Telephony Agent")
	user = frappe.qb.DocType("User")
	rows = (
		frappe.qb.from_(agent)
		.join(user)
		.on(user.name == agent.name)
		.select(agent.name, agent.mobile_no, user.mobile_no)
		.where(agent.call_receiving_device == OWN_PHONE)
	).run()
	for name, agent_mobile, user_mobile in rows:
		mobile = "".join(c for c in agent_mobile or user_mobile or "" if c.isdigit())
		if mobile and mobile[-10:] == digits[-10:]:
			return name
	return ""
