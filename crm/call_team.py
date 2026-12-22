"""Who the shop's line rings: the people on its number (CRM Telephony Agent), where each one takes calls and who always rings, set by a manager from Bandeja de clientes > Llamadas."""

from __future__ import annotations

import frappe
from frappe import _
from frappe.utils import cint

from crm.telephony import registry

AGENT = "CRM Telephony Agent"
DEVICES = ("Computer", "Phone", "SIP Phone")
MANAGERS = {"System Manager", "Sales Manager"}


def require_manager():
	if not MANAGERS & set(frappe.get_roles()):
		frappe.throw(_("Only a manager can choose who answers the shop's line."), frappe.PermissionError)


def _digits(value) -> str:
	return "".join(c for c in str(value or "") if c.isdigit())


def shop_numbers() -> list[str]:
	"""Every number customers call: the ones already given to someone, else the provider accounts'."""
	return [number for _provider, numbers in _lines() for number in numbers]


def _lines() -> list[tuple]:
	return [(provider, provider.shop_numbers()) for provider in registry.lines()]


def _members(lines) -> dict:
	"""or_filters for the people on any of the lines."""
	return {provider.number_field: ["in", numbers] for provider, numbers in lines if numbers}


def team() -> dict:
	require_manager()
	lines = _lines()
	members = _members(lines)
	fields = ["name", "call_receiving_device", "mobile_no", "sip_username"]
	if frappe.get_meta(AGENT).has_field("ring_always"):
		fields.append("ring_always")
	rows = (
		frappe.get_all(AGENT, or_filters=members, fields=fields, order_by="user_name asc") if members else []
	)
	people = []
	for row in rows:
		mobile = row.mobile_no or frappe.db.get_value("User", row.name, "mobile_no") or ""
		people.append(
			{
				"user": row.name,
				"full_name": frappe.utils.get_fullname(row.name),
				"device": row.call_receiving_device or "Computer",
				"has_mobile": bool(_digits(mobile)),
				"mobile_end": _digits(mobile)[-4:],
				"has_sip": bool(row.sip_username),
				"always": bool(cint(row.get("ring_always"))),
			}
		)
	from crm import call_rule

	staff = call_rule.staff(listed=[p["user"] for p in people], team_only=True) or {}
	kept = bool(staff.get("kept"))
	return {
		"numbers": [number for _provider, numbers in lines for number in numbers],
		"people": people,
		"enabled": any(provider.enabled() for provider, _numbers in lines),
		# Without a phone line every call is answered in Muelle: there is no device to choose.
		"devices": any(not provider.browser_only for provider, _numbers in lines),
		"kept": kept,
		"default_rule": call_rule.rule_of("", kept),
		"areas": call_rule.areas(staff.get("team")),
	}


def save(user: str, rings, device: str | None = None, mobile_no: str | None = None, always=None) -> dict:
	"""Put a person on the line (or take them off), say where they take calls and whether they ring on every call while the line rings whoever is on shift."""
	require_manager()
	if not frappe.db.get_value("User", user, "enabled"):
		frappe.throw(_("Choose an active person."))
	rings = bool(cint(rings))
	lines = _lines()
	if rings and not any(numbers for _provider, numbers in lines):
		frappe.throw(_("Connect the shop's phone number first, in Ajustes › Teléfono."))
	if rings and any(len(numbers) > 1 for _provider, numbers in lines):
		frappe.throw(_("This shop has several numbers; set each person's number in Ajustes › Teléfono."))
	if device and device not in DEVICES:
		frappe.throw(_("Choose where this person takes calls."))
	doc = frappe.get_doc(AGENT, user) if frappe.db.exists(AGENT, user) else None
	if not rings:
		if doc:
			for provider, _numbers in lines:
				doc.set(provider.number_field, "")
			doc.save(ignore_permissions=True)
		return team()
	if not doc:
		doc = frappe.new_doc(AGENT)
		doc.user = user
		doc.user_name = frappe.utils.get_fullname(user)
	for provider, numbers in lines:
		if numbers:
			doc.set(provider.number_field, numbers[0])
	doc.default_medium = doc.default_medium or lines[0][0].medium
	if mobile_no is not None and _digits(mobile_no):
		doc.mobile_no = mobile_no.strip()
	device = device or doc.call_receiving_device or "Computer"
	if device == "Phone" and not _digits(doc.mobile_no or frappe.db.get_value("User", user, "mobile_no")):
		frappe.throw(
			_("Write {0}'s mobile number to send calls to it.").format(frappe.utils.get_fullname(user))
		)
	if device == "SIP Phone" and not doc.sip_username:
		frappe.throw(
			_("{0} has no SIP softphone yet; they set it up in Ajustes › Teléfono.").format(
				frappe.utils.get_fullname(user)
			)
		)
	doc.call_receiving_device = device
	if always is not None and doc.meta.has_field("ring_always"):
		doc.ring_always = 1 if cint(always) else 0
	if doc.is_new():
		doc.insert(ignore_permissions=True)
	else:
		doc.save(ignore_permissions=True)
	return team()


def _reach(details: dict, signed_in: set, sip_on: bool, in_muelle: bool = False) -> dict:
	"""Where a call finds this person: their phone, a SIP softphone, or Muelle (open or not); `in_muelle` when the line has no other way."""
	device = "Computer" if in_muelle else details.get("call_receiving_device") or "Computer"
	mobile = _digits(details.get("agent_mobile") or details.get("mobile_no"))
	if device == "Phone" and mobile:
		return {"reach": "phone", "mobile_end": mobile[-4:]}
	if device == "SIP Phone" and sip_on and details.get("sip_username"):
		return {"reach": "sip", "mobile_end": ""}
	name = details.get("name") or ""
	return {"reach": "muelle" if name in signed_in else "muelle_off", "mobile_end": ""}


def ring_now(rule: str | None = None, fallback: str | None = None, skip_areas=None) -> dict:
	"""Who a call to the shop's line would ring right now, and why, for the settings page."""
	require_manager()
	from crm import call_rule, calls_answer
	from crm.telephony import line, reach

	provider = registry.line()
	numbers = provider.shop_numbers()
	settings = line.settings()
	closed = calls_answer.policy(settings)["after_hours"] and line.is_closed(settings)
	if not numbers:
		return {"numbers": 0, "closed": closed, "rule": "", "mode": "", "because": "", "people": []}
	plan = call_rule.plan(
		numbers[0],
		settings=settings,
		rule=rule or None,
		fallback=fallback or None,
		skip=skip_areas if skip_areas is not None else None,
		provider=provider,
	)
	owners = plan["owners"]
	for user, details in owners.items():
		details.setdefault("name", user)
	signed_in = reach.signed_in(owners)
	sip_on = provider.enabled() and provider.softphones()
	people = []
	for user in plan["ring"]:
		why = plan["why"].get(user) or {}
		people.append(
			{
				"user": user,
				"full_name": frappe.utils.get_fullname(user),
				"kind": why.get("kind") or "list",
				"shift": why.get("shift") or "",
				"checked_in": why.get("checked_in") or "",
				**_reach(owners.get(user) or {}, signed_in, sip_on, provider.browser_only),
			}
		)
	return {
		"numbers": len(numbers),
		"closed": closed,
		"rule": plan["rule"],
		"mode": plan["mode"],
		"because": plan["because"],
		"fallback": plan["fallback"],
		"kept": plan["kept"],
		"people": people,
	}
