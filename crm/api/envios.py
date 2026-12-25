"""Envíos (`/crm/negocio/envios`): where the shop's parcels leave from, its boxes and rules, which the shipping app keeps."""

import frappe

from crm.api.terminales import who_adds_the_app

APP = "envia_connector"
# Whom the app lets change shipping (envia_connector.services.permissions.require_settings).
# A shop without the app refuses the same people.
MANAGER_ROLES = ("System Manager",)


@frappe.whitelist(methods=["GET", "POST"])
def page() -> dict:
	"""The shop's shipping settings as the app answers them, or on a shop without the app `setup`: who adds it."""
	if APP in frappe.get_installed_apps():
		return frappe.get_attr(f"{APP}.api.cuentas.page")()
	frappe.only_for(MANAGER_ROLES)
	return {"setup": who_adds_the_app()}
