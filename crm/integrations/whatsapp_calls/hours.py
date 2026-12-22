"""The shop's office hours as Meta keeps them: outside them WhatsApp offers the next opening instead of a call."""

from __future__ import annotations

import hashlib
import json
from datetime import date, timedelta

import frappe
from frappe.utils import getdate

from crm import inbox
from crm.inbox import office_hours

from .provider import ACCOUNT, answering_accounts

RANGES_A_DAY = 2


def for_meta(settings, today: date) -> dict:
	"""Meta's `call_hours`. A holiday of the coming week takes its weekday out until it has passed: Meta's own holiday field does not say whether its hours are open or closed."""
	if not office_hours.configured(settings):
		return {"status": "DISABLED"}
	week, open_days = {}, []
	for row in settings.get("working_hours") or []:
		start, end = office_hours._time(row.start_time), office_hours._time(row.end_time)
		if start and end and start < end:
			week.setdefault(row.workday, []).append((start.strftime("%H%M"), end.strftime("%H%M")))
	closed = _holiday_weekdays(settings, today)
	for day, ranges in week.items():
		if day in closed and len(week) > len(closed):
			continue
		open_days += [
			{"day_of_week": day.upper(), "open_time": start, "close_time": end}
			for start, end in _join(sorted(ranges))
		]
	if not open_days:
		return {"status": "DISABLED"}
	return {
		"status": "ENABLED",
		"timezone_id": frappe.utils.get_system_timezone(),
		"weekly_operating_hours": open_days,
	}


def _holiday_weekdays(settings, today: date) -> set[str]:
	if not settings.get("holiday_list"):
		return set()
	coming = [today + timedelta(days=n) for n in range(7)]
	found = frappe.get_all(
		"CRM Holiday",
		filters={
			"parent": settings.holiday_list,
			"parenttype": "CRM Holiday List",
			"date": ["between", [coming[0], coming[-1]]],
		},
		pluck="date",
	)
	return {getdate(day).strftime("%A") for day in found}


def _join(ranges: list[tuple[str, str]]) -> list[tuple[str, str]]:
	"""Overlaps joined, then the closest ones until Meta's two a day are left."""
	joined = []
	for start, end in ranges:
		if joined and start <= joined[-1][1]:
			joined[-1] = (joined[-1][0], max(joined[-1][1], end))
		else:
			joined.append((start, end))
	while len(joined) > RANGES_A_DAY:
		at = min(range(len(joined) - 1), key=lambda i: int(joined[i + 1][0]) - int(joined[i][1]))
		joined[at : at + 2] = [(joined[at][0], joined[at + 1][1])]
	return joined


def digest(hours: dict) -> str:
	return hashlib.sha256(json.dumps(hours, sort_keys=True).encode()).hexdigest()[:40]


def sync() -> None:
	"""Send the hours to every answering number whose copy changed (daily, and when they are edited)."""
	from frappe_whatsapp import calling

	accounts = answering_accounts()
	if not accounts:
		return
	hours = for_meta(inbox.settings(), getdate())
	sent = digest(hours)
	for row in accounts:
		account = frappe.get_doc(ACCOUNT, row.name)
		if account.calls_hours_hash == sent:
			continue
		try:
			calling.write_settings(account, {"call_hours": hours})
		except calling.CallingError as refused:
			frappe.log_error(
				title="WhatsApp call hours not sent",
				message=f"{refused.reason_code} {refused.provider_code or ''}",
				reference_doctype=ACCOUNT,
				reference_name=account.name,
			)
			continue
		account.db_set("calls_hours_hash", sent, update_modified=False)


def sync_soon(doc=None, method=None) -> None:
	"""After the office hours or a holiday list are saved."""
	if answering_accounts():
		frappe.enqueue(
			"crm.integrations.whatsapp_calls.hours.sync",
			queue="short",
			enqueue_after_commit=True,
			job_id="crm-whatsapp-call-hours",
			deduplicate=True,
		)
