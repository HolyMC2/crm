"""Meta's refusals in the worker's words, each with what to do next."""

from __future__ import annotations

from frappe import _


def message(reason: str) -> str:
	words = {
		"permission_needed": _("This customer has not agreed to receive your calls."),
		"asked_too_often": _("You already asked this customer. WhatsApp lets you ask once a day."),
		"already_allowed": _("This customer already accepts your calls. Call them."),
		"peer_unreachable": _("WhatsApp cannot call this number. Call them by phone."),
		"already_on_a_call": _("This customer is already on a call with the shop."),
		"daily_limit": _("WhatsApp does not allow more calls today. Try tomorrow, or call by phone."),
		"rate_limited": _("Too many calls at once. Try again in a minute."),
		"country_unavailable": _("WhatsApp does not let numbers of this country place calls."),
		"paused_by_meta": _("Meta paused this number's calls because of low ratings."),
		"number_not_eligible": _("Meta allows calls once the number can message 2,000 customers a day."),
		"payment_missing": _("Add a payment method to the WhatsApp account in Meta, then try again."),
		"calling_off": _("Calls are off for this number. Turn them on in Bandeja › Llamadas."),
		"sip_on": _("This number's calls go to another phone system. Turn SIP off in Meta first."),
		"webhook_missing": _(
			"Meta is not sending this number's calls to Muelle. Report the problem to support."
		),
		"access_denied": _("Meta did not give Muelle permission for calls. Connect WhatsApp again."),
		"authentication_failed": _("The WhatsApp connection expired. Connect it again."),
		"account_incomplete": _("Finish connecting WhatsApp first."),
		"invalid_number": _("This number cannot be called on WhatsApp."),
		"invalid_audio_session": _("The microphone did not start. Check its permission and try again."),
	}
	return words.get(reason) or _("WhatsApp did not answer. Try again in a moment.")
