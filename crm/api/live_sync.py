"""The shell's live views ask which of their doctypes changed since they read."""

import frappe

from crm.live_sync import probe


@frappe.whitelist(methods=["POST"])
def changed_since(doctypes: str | list) -> dict:
	"""{doctype: ms since it last changed, at least}; only doctypes the caller can read get a real answer."""
	return probe.changed_since(doctypes)
