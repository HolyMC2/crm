"""The shop's country, currency and print language, read from Company and System Settings; no code here names a country."""

import frappe

from crm.tenant_locale_pure import print_language


def country_code() -> str:
	"""System Settings' country as its ISO code («MX», «CO»); '' when the site names none."""
	country = frappe.get_system_settings("country")
	return (frappe.get_cached_value("Country", country, "code") or "").upper() if country else ""


def company_currency(company: str | None = None) -> str | None:
	"""The company's currency, else the site's default currency; None when neither is set."""
	currency = frappe.get_cached_value("Company", company, "default_currency") if company else None
	return currency or frappe.defaults.get_global_default("currency") or None


def shop_print_language(requested: str | None = None, print_format: str | None = None) -> str | None:
	"""The language a customer's document prints in (`print_language`): the caller's, else the format's own, else the shop's country's («es-CO» in Colombia), else the site's."""
	format_language = (
		frappe.get_cached_value("Print Format", print_format, "default_print_language")
		if print_format and frappe.db.exists("Print Format", print_format)
		else None
	)
	return print_language(
		requested,
		format_language,
		frappe.get_system_settings("language"),
		country_code(),
		lambda code: bool(frappe.db.exists("Language", code)),
	)
