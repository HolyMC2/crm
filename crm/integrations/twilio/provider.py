from __future__ import annotations

import frappe
from frappe.utils import cint

from crm.telephony.provider import Provider


class TwilioProvider(Provider):
	key = "twilio"
	medium = "Twilio"
	settings_doctype = "CRM Twilio Settings"
	number_field = "twilio_number"
	rings_team = True

	def account_numbers(self) -> list[str]:
		from .twilio_handler import Twilio

		twilio = Twilio.connect()
		return twilio.get_phone_numbers() if twilio else []

	def recording_auth(self) -> tuple[str, str] | None:
		settings = frappe.get_single(self.settings_doctype)
		secret = settings.get_password("api_secret", raise_exception=False)
		return (settings.api_key, secret) if settings.api_key and secret else None

	def softphones(self) -> bool:
		settings = frappe.get_single(self.settings_doctype)
		return bool(cint(settings.get("enable_sip_phone")) and settings.get("sip_domain"))
