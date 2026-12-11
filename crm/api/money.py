"""Whether the owner keeps the business's money from a person."""

import frappe
from frappe import _

HOOK = "muelle_money_hidden"


def hidden(user: str | None = None) -> bool:
	user = user or frappe.session.user
	if not user or user == "Guest":
		return False
	use_memo = not frappe.flags.in_test
	if use_memo:
		memo = getattr(frappe.local, "_muelle_money_hidden", None)
		if isinstance(memo, dict) and user in memo:
			return memo[user]
	result = False
	for path in frappe.get_hooks(HOOK) or []:
		try:
			if frappe.get_attr(path)(user):
				result = True
				break
		except Exception:
			frappe.logger("crm.money").exception("muelle_money_hidden hook failed: %s", path)
			result = True
			break
	if use_memo:
		memo = getattr(frappe.local, "_muelle_money_hidden", None)
		if not isinstance(memo, dict):
			memo = {}
			frappe.local._muelle_money_hidden = memo
		memo[user] = result
	return result


def reason() -> str:
	return _("The owner does not share the business's money with you. Ask them if you need it.")
