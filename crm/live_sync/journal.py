"""When each doctype last changed on this site, for the shell's live views to ask instead of reloading."""

import time

import frappe
import redis

KEY = "crm_live_sync_changed"
# The hash's own field for when it began: a change before then was not kept.
BEGAN = "__began"
LOCAL = "crm_live_sync_pending"


def now_ms() -> int:
	return int(time.time() * 1000)


def note_change(doc, method=None):
	"""doc_events hook: remember the doctype; it is written once the transaction commits."""
	note_doctype(doc.doctype)


def note_doctype(doctype: str) -> None:
	"""The same note for a write no doc event sees (a set_value, a new child row): once per transaction after its commit, dropped on a rollback."""
	if frappe.flags.in_install or not getattr(frappe.local, "db", None):
		return
	pending = getattr(frappe.local, LOCAL, None)
	if pending is None:
		pending = set()
		setattr(frappe.local, LOCAL, pending)
	if not pending:
		frappe.db.after_commit.add(_flush)
		frappe.db.after_rollback.add(pending.clear)
	pending.add(doctype)


def _flush():
	pending = getattr(frappe.local, LOCAL, None)
	if not pending:
		return
	doctypes = sorted(pending)
	pending.clear()
	at = now_ms()
	name = frappe.cache.make_key(KEY)
	try:
		pipe = frappe.cache.pipeline()
		pipe.hsetnx(name, BEGAN, at)
		pipe.hset(name, mapping=dict.fromkeys(doctypes, at))
		pipe.execute()
	except redis.exceptions.RedisError:
		# Runs after the commit: an Error Log insert here would note itself again.
		frappe.logger("crm").warning("live sync could not record changes to %s", doctypes)


def last_changes(doctypes: list[str]) -> tuple[int, dict[str, int]]:
	"""(epoch ms the record began, {doctype: epoch ms of its last change}); the record starts now when missing."""
	name = frappe.cache.make_key(KEY)
	at = now_ms()
	values = redis.Redis.hmget(frappe.cache, name, [BEGAN, *doctypes])
	began = int(values[0]) if values[0] else None
	if began is None:
		redis.Redis.hsetnx(frappe.cache, name, BEGAN, at)
		began = at
	return began, {d: int(v) for d, v in zip(doctypes, values[1:], strict=True) if v}
