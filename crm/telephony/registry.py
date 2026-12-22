"""The telephony providers this site knows, in the order the `crm_telephony_providers` hook lists them."""

from __future__ import annotations

import frappe

from .provider import Provider

HOOK = "crm_telephony_providers"


def providers() -> list[Provider]:
	return [frappe.get_attr(path)() for path in dict.fromkeys(frappe.get_hooks(HOOK) or [])]


def by_medium(medium: str | None) -> Provider | None:
	"""The provider a call log or a person's default medium names; None for a call logged by hand."""
	return next((p for p in providers() if medium and p.medium == medium), None)


def lines() -> list[Provider]:
	"""Every provider whose calls ring the team now; the one `line` falls back to when none is on."""
	return [p for p in providers() if p.rings_team and p.enabled()] or [line()]


def line() -> Provider:
	"""The provider whose calls ring the team: the one switched on, else the first that could, else one that is off."""
	ringing = [p for p in providers() if p.rings_team]
	return next((p for p in ringing if p.enabled()), ringing[0] if ringing else Provider())
