from __future__ import annotations

import frappe

from crm.telephony.provider import Provider


class ExotelProvider(Provider):
	key = "exotel"
	medium = "Exotel"
	settings_doctype = "CRM Exotel Settings"
	number_field = "exotel_number"

	def recording_auth(self) -> tuple[str, str] | None:
		settings = frappe.get_single(self.settings_doctype)
		token = settings.get_password("api_token", raise_exception=False)
		return (settings.api_key, token) if settings.api_key and token else None
