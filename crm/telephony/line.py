"""What an incoming call to the shop does: ring whoever the shop's rule picks, or answer for them."""

from __future__ import annotations

from frappe import _
from frappe.utils import now_datetime

from . import call_log, reach
from .answer import HangUp, Ring, Say, Step
from .provider import Provider


def settings():
	from crm import inbox

	return inbox.settings()


def is_closed(values) -> bool:
	from crm.inbox import office_hours

	return office_hours.configured(values) and not office_hours.is_open(values, now_datetime())


def incoming(provider: Provider, *, caller: str, number: str, call_id: str | None) -> list[Step]:
	"""The steps for a call that just came in; its log keeps who was at work and who rang."""
	from crm import call_rule, calls_answer

	values = settings()
	rules = calls_answer.policy(values)
	language = calls_answer.site_language()
	if rules["after_hours"] and is_closed(values):
		call_log.mark_unanswered(call_id, call_log.CLOSED, after_hours=True)
		if not provider.plays_audio:
			return [HangUp()]
		return calls_answer.unanswered(rules, closed=True, language=language)

	# «Then the message» needs a provider that can take one; without it the list rings.
	fallback = None if provider.plays_audio else call_rule.LIST
	plan = call_rule.plan(number, settings=values, fallback=fallback, provider=provider)
	by_user = reach.targets(provider, plan["owners"])
	call_log.note_ring(call_id, call_rule.log_entry(plan, {user for user, found in by_user.items() if found}))
	targets = tuple(target for user in plan["ring"] for target in by_user.get(user) or ())
	if targets:
		return [Ring(targets, caller=caller, seconds=rules["ring_seconds"])]

	call_log.mark_unanswered(call_id, call_log.NO_ANSWER)
	if not provider.plays_audio:
		return [HangUp()]
	if rules["voicemail"]:
		return calls_answer.unanswered(rules, closed=False, language=language)
	return [Say(_("Agent is unavailable to take the call, please call after some time."), language)]


def not_answered(call_id: str | None, outcome: str) -> list[Step]:
	"""The steps after the team was rung and nobody took the call."""
	from crm import calls_answer

	call_log.mark_unanswered(call_id, outcome)
	return calls_answer.unanswered(
		calls_answer.policy(settings()), closed=False, language=calls_answer.site_language()
	)
