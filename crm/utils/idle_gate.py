"""Remembered answers to «has this cron anything to do on this site?».

A scheduled sweep that finds nothing still costs a worker, a site connection and
its queries on every tick, for every site. A sweep whose work depends on
configuration (which lead sources are switched on, which tables exist) asks
that once and keeps the answer in Redis, until the configuration changes:

    if not remembered("lead_sync:Hourly", probe): return

The writer of that configuration calls `forget(name)` (or `forget()` for all)
on save, delete and migrate, so a source switched on is seen by the next tick.
A sweep whose work is *data* (a due retry, an upcoming event) does not use this:
it runs one indexed probe query every time, which is always right.
"""

import frappe

CACHE_KEY = "crm_idle_gate"


def remembered(name: str, probe):
	"""The kept answer for `name`, else `probe()` (a JSON-like value), kept until `forget`."""
	kept = frappe.cache.hget(CACHE_KEY, name)
	if kept is not None:
		return kept
	value = probe()
	frappe.cache.hset(CACHE_KEY, name, value)
	return value


def forget(*names: str) -> None:
	"""Drop the named answers, or all of them when none is named."""
	if not names:
		frappe.cache.delete_value(CACHE_KEY)
		return
	for name in names:
		frappe.cache.hdel(CACHE_KEY, name)


def table_ready(doctype: str) -> bool:
	"""Whether the DocType's table exists. Only a yes is kept: a missing table is asked again (a migrate may add it)."""
	name = f"table:{doctype}"
	if frappe.cache.hget(CACHE_KEY, name):
		return True
	ready = bool(frappe.db.table_exists(doctype))
	if ready:
		frappe.cache.hset(CACHE_KEY, name, True)
	return ready


def clear_on_event(*_args, **_kwargs) -> None:
	"""A doc_events / after_migrate target: drop every kept answer."""
	forget()
