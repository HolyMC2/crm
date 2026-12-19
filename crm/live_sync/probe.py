"""How long ago the doctypes a live view shows last changed, at least, for the signed-in worker."""

import json

import frappe

from crm.live_sync import journal

MAX_DOCTYPES = 64
# Workers' clocks may differ by this much: an age comes out that much younger.
CLOCK_SLACK_MS = 2000


def _doctypes(value) -> list[str]:
	if isinstance(value, str):
		try:
			value = json.loads(value or "[]")
		except ValueError:
			return []
	if not isinstance(value, list | tuple):
		return []
	names = [d for d in value if isinstance(d, str) and 0 < len(d) <= 140]
	return list(dict.fromkeys(names))[:MAX_DOCTYPES]


def _answerable(doctype: str) -> bool:
	"""Whether the worker may learn when the doctype changed: they read it, or this site has no such doctype."""
	# Checked first: a missing doctype's meta read would print «not found» into the answer.
	if not frappe.db.exists("DocType", doctype, cache=True):
		return True
	if frappe.has_permission(doctype, "read"):
		return True
	return False


def changed_since(doctypes) -> dict[str, int]:
	"""{doctype: ms since it last changed, at least}; 0 for one the worker cannot read or the record cannot vouch for."""
	names = _doctypes(doctypes)
	answerable = [d for d in names if _answerable(d)]
	began, last = journal.last_changes(answerable)
	now = journal.now_ms()
	ages = dict.fromkeys(names, 0)
	for doctype in answerable:
		ages[doctype] = max(0, now - last.get(doctype, began) - CLOCK_SLACK_MS)
	return ages
