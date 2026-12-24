"""What every page a customer opens from a link shares: its language, its privacy headers and its answer when the link opens nothing."""

import frappe
from frappe import _

from crm.forms.settings import business_name


def prepare(context) -> None:
	"""A guest reads the seller's language, not whatever their browser negotiates; nobody stores or indexes the page."""
	if frappe.session.user == "Guest":
		frappe.local.lang = frappe.db.get_single_value("System Settings", "language") or frappe.local.lang
	headers = frappe.local.response_headers
	headers["Cache-Control"] = "no-store"
	headers["Referrer-Policy"] = "no-referrer"
	headers["X-Robots-Tag"] = "noindex, nofollow"
	context.no_cache = 1
	context.lang = frappe.local.lang


def dead_link(context):
	"""404 with the shop's name and what to do. The same words for a wrong, a replaced and a deleted link: it never says which."""
	context.http_status_code = 404
	context.dead_link = {
		"shop": business_name(),
		"title": _("This link does not open anything"),
		"message": _(
			"It may be incomplete, or the shop replaced it. Check the message you received or write to the shop."
		),
	}
	return context
