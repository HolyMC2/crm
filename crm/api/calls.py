"""The calls page: its tracking board, and who the shop's line rings."""

import frappe
from frappe import _
from frappe.utils import cint, now_datetime

from crm import call_entry, call_team, calls_board


@frappe.whitelist()
def people(q: str = "", doctype: str = "", name: str = ""):
	"""«Registrar llamada»'s picker: whom the caller may read, each with a phone."""
	return call_entry.people(q, doctype, name)


@frappe.whitelist(methods=["POST"])
def log(
	request_id: str,
	direction: str,
	outcome: str,
	number: str,
	duration: int | str = 0,
	note: str = "",
	reference_doctype: str | None = None,
	reference_docname: str | None = None,
):
	return call_entry.log(
		request_id, direction, outcome, number, duration, note, reference_doctype, reference_docname
	)


@frappe.whitelist()
def board(days: int | str = 30):
	days = cint(days)
	if days not in calls_board.PERIODS:
		days = 30
	if not frappe.has_permission(calls_board.DOCTYPE, "read"):
		frappe.throw(_("You cannot see the shop's calls."), frappe.PermissionError)
	return calls_board.board(days, now_datetime())


@frappe.whitelist()
def team():
	return call_team.team()


@frappe.whitelist(methods=["POST"])
def save_team_member(
	user: str,
	rings: int | str = 1,
	device: str | None = None,
	mobile_no: str | None = None,
	always: int | str | None = None,
):
	return call_team.save(user, rings, device or None, mobile_no, always)


@frappe.whitelist()
def ring_now(rule: str | None = None, fallback: str | None = None, skip_areas: str | None = None):
	"""Who a call would ring right now under the page's (maybe unsaved) choices."""
	return call_team.ring_now(rule, fallback, skip_areas)
