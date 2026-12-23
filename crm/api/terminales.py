"""Terminales de pago (`/crm/negocio/terminales`): the shop's card readers, which the payment_terminals app keeps."""

import frappe

from crm.api.cuenta import account

APP = "payment_terminals"
# Whom the app lets pair a reader (payment_terminals.api.pairing.PAIRING_MANAGER_ROLES).
# A shop without the app has nobody else to ask, and refuses the same people.
MANAGER_ROLES = ("System Manager", "Accounts Manager", "POS Manager")


def _who_adds_the_app() -> str:
	"""Who turns an app on here: «me» (this person opens Mi cuenta), «owner» (someone else does) or «muelle» (the site has no account page)."""
	mine = account()
	if mine["cuenta"]:
		return "me"
	return "owner" if mine["available"] else "muelle"


@frappe.whitelist(methods=["GET", "POST"])
def page() -> dict:
	"""The shop's readers as the app lists them, or on a shop without the app `setup`: who adds it."""
	if APP in frappe.get_installed_apps():
		return frappe.get_attr(f"{APP}.api.pairing.listar_terminales_configuradas")()
	frappe.only_for(MANAGER_ROLES)
	return {"setup": _who_adds_the_app()}
