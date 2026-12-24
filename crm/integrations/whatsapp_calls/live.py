"""A call while it lasts: its audio session and who hears about it, in Redis and over the socket."""

from __future__ import annotations

import frappe

from crm.utils.realtime_scope import publish_to_users

EVENT = "crm_whatsapp_call"
# Meta gives up on an unanswered call after about a minute.
RINGING_SECONDS = 90


def _key(call_id: str) -> str:
	return f"crm_whatsapp_call:{call_id}"


def keep(call_id: str, **values) -> None:
	frappe.cache.set_value(_key(call_id), values, expires_in_sec=RINGING_SECONDS)


def read(call_id: str) -> dict:
	return frappe.cache.get_value(_key(call_id), expires=True) or {}


def forget(call_id: str) -> None:
	frappe.cache.delete_value(_key(call_id))


def tell(users, kind: str, call_id: str, **details) -> None:
	publish_to_users(EVENT, {"kind": kind, "call_id": call_id, **details}, users)


def push(users, *, title: str, body: str, call_id: str, urgent: bool = False) -> None:
	"""Notify phones with Muelle closed; a site without worker push rings open tabs only."""
	if not users or "doco_marketing" not in frappe.get_installed_apps():
		return
	frappe.enqueue(
		"doco_marketing.services.push.send_to_users",
		queue="short",
		at_front=urgent,
		users=list(users),
		payload={
			"title": title,
			"body": body,
			"tag": f"call:{call_id}",
			"url": "/crm/call-logs",
			"urgent": urgent,
		},
		quiet=False,
		urgency="high",
		ttl=RINGING_SECONDS if urgent else None,
	)
