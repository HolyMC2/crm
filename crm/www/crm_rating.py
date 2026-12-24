"""Customer page to rate a closed conversation: /rate/<token>. The token is the only capability."""

import frappe
from frappe import _

from crm.forms.settings import business_name
from crm.inbox import csat
from crm.utils import customer_page

no_cache = 1


def get_context(context):
	customer_page.prepare(context)
	token = frappe.form_dict.get("token") or ""
	row = csat.resolve(token)
	if not row:
		return customer_page.dead_link(context)
	try:
		context.csrf_token = frappe.sessions.get_csrf_token()
	except Exception:
		context.csrf_token = ""
	context.token = token
	context.status = row.status
	context.company = business_name()
	context.i18n = {
		"title": _("How did we do?"),
		"intro": _("Tell us how we helped you in this conversation."),
		# Context keeps these short words from changing «Good» or «Bad» anywhere else.
		"stars": [
			_("Very bad", context="Customer rating"),
			_("Bad", context="Customer rating"),
			_("Okay", context="Customer rating"),
			_("Good", context="Customer rating"),
			_("Excellent", context="Customer rating"),
		],
		"comment": _("Anything else you want to tell us? (optional)"),
		"send": _("Send rating"),
		"thanks": _("Thank you! We received your rating."),
		"expired": _("This rating link has expired. Thank you for writing to us."),
		"choose": _("Choose from 1 to 5 stars."),
		"error": _("Something went wrong. Reload the page and try again."),
	}
