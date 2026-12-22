"""How the shop's line answers a call nobody can take: outside office hours, or when the team doesn't pick up in time."""

from __future__ import annotations

import frappe
from frappe.utils import cint

from crm.telephony.answer import HangUp, Say, Step, TakeMessage
from crm.tenant_locale import country_code

DEFAULT_RING_SECONDS = 25
MIN_RING_SECONDS, MAX_RING_SECONDS = 5, 60
MESSAGE_SECONDS = 120


def policy(settings) -> dict:
	"""The line's answer settings from CRM Inbox Settings (a doc or a mapping)."""
	get = settings.get
	ring = cint(get("call_ring_seconds")) or DEFAULT_RING_SECONDS
	return {
		"after_hours": bool(
			cint(get("call_after_hours")) and (get("call_after_hours_message") or "").strip()
		),
		"after_hours_message": (get("call_after_hours_message") or "").strip(),
		"voicemail": bool(cint(get("call_voicemail"))),
		"voicemail_prompt": (get("call_voicemail_prompt") or "").strip(),
		"ring_seconds": min(max(ring, MIN_RING_SECONDS), MAX_RING_SECONDS),
	}


def speech_language(lang: str, country_code: str) -> str:
	"""«es» + «mx» → «es-MX»; a language that already names its region keeps it."""
	lang = (lang or "").strip().replace("_", "-")
	if not lang:
		return ""
	base, _sep, region = lang.partition("-")
	region = (region or country_code or "").strip()
	return f"{base.lower()}-{region.upper()}" if region else base.lower()


def site_language() -> str:
	lang = frappe.db.get_single_value("System Settings", "language") or frappe.local.lang or ""
	return speech_language(lang, country_code())


def unanswered(rules: dict, *, closed: bool, language: str) -> list[Step]:
	"""What the caller hears when the shop is closed (`closed`) or nobody answered: the after-hours message when closed, then the message prompt and a recording when the owner allows messages."""
	steps = []
	if closed and rules["after_hours"]:
		steps.append(Say(rules["after_hours_message"], language))
	if rules["voicemail"]:
		if rules["voicemail_prompt"]:
			steps.append(Say(rules["voicemail_prompt"], language))
		steps.append(TakeMessage(MESSAGE_SECONDS))
	steps.append(HangUp())
	return steps
