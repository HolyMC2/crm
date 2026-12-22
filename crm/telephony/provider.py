"""What the CRM asks of whoever carries the shop's calls."""

from __future__ import annotations

import frappe
from frappe.utils import cint

AGENT = "CRM Telephony Agent"


class Provider:
	"""One telephony provider. A subclass names itself and overrides what it can do; the defaults describe a provider that is off and has no numbers of its own."""

	key = ""
	# The provider as CRM Call Log.telephony_medium and CRM Telephony Agent.default_medium store it.
	medium = ""
	settings_doctype = ""
	# The CRM Telephony Agent field with the provider's number a person calls from and answers.
	number_field = ""
	# An incoming call rings the people the shop's rule picks (crm.call_rule).
	rings_team = False
	# Its calls can only be answered in Muelle, never on a person's phone or softphone.
	browser_only = False
	# The caller can hear a message and leave one.
	plays_audio = True

	def enabled(self) -> bool:
		if not self.settings_doctype or not frappe.db.exists("DocType", self.settings_doctype):
			return False
		return bool(cint(frappe.db.get_single_value(self.settings_doctype, "enabled")))

	def account_numbers(self) -> list[str]:
		"""The numbers the provider's account holds; asks the provider."""
		return []

	def recording_auth(self) -> tuple[str, str] | None:
		"""User and password that open this provider's recordings, or None when they need none."""
		return None

	def softphones(self) -> bool:
		"""Whether people can answer on a SIP softphone."""
		return False

	def number_of(self, user: str) -> str:
		if not self.number_field or not user:
			return ""
		return frappe.db.get_value(AGENT, user, self.number_field) or ""

	def assigned_numbers(self) -> list[str]:
		"""The numbers already given to someone."""
		if not self.number_field:
			return []
		found = frappe.get_all(AGENT, filters={self.number_field: ["is", "set"]}, pluck=self.number_field)
		return sorted({number for number in found if number})

	def shop_numbers(self) -> list[str]:
		"""The line's numbers: the ones given to someone, else the account's."""
		numbers = self.assigned_numbers()
		if numbers or not self.enabled():
			return numbers
		try:
			return sorted(number for number in self.account_numbers() if number)
		except Exception:
			frappe.log_error(title=f"{self.medium} numbers not readable")
			return []
