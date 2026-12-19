# Copyright (c) 2026, Doco and contributors
# For license information, please see license.txt

"""«Resumen de ayer» (Hoy). Thin wrappers over crm.morning, which holds the rules."""

import json

import frappe
from frappe import _

from crm import handover, morning
from crm.api.hoy import _require
from crm.utils import read_cache

# Yesterday's rows are read once per person and day: the key carries the day, so the copy
# ends at the shop's midnight, and the person's roles and language, so it never outlives them.
SUMMARY_CACHE_TTL = 24 * 3600


@frappe.whitelist(methods=["GET", "POST"])
def summary() -> dict:
	_require()
	day = morning.yesterday()
	user = frappe.session.user
	key = _summary_cache_key(user, day)
	kept = read_cache.read(key, user)
	if kept is None:
		kept = read_cache.plain(
			{
				"day": str(day),
				"day_label": frappe.utils.format_date(day, "EEEE d 'de' MMMM"),
				"rows": morning.rows(day),
			}
		)
		read_cache.keep(key, user, kept, SUMMARY_CACHE_TTL)
	# The owner's choices change during the day: always as they are now.
	return {**kept, "settings": morning.settings_rows()}


def _summary_cache_key(user: str, day) -> str:
	from crm.api.shell import scope_hash

	return f"crm:morning:summary:v1:{scope_hash(user)}:{frappe.local.lang or ''}:{day}"


@frappe.whitelist(methods=["POST"])
def save_settings(changes: dict | str) -> dict:
	_require()
	if isinstance(changes, str):
		changes = json.loads(changes or "{}")
	if not isinstance(changes, dict) or set(changes) - {"morning", "morning_hour"}:
		frappe.throw(_("Choose a summary setting to change."))
	handover.save_settings(changes)
	return {"settings": morning.settings_rows()}
