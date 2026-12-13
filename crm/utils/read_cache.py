"""Short-lived per-user copies of the shell's reads, dropped by starting a new generation."""

import json

import frappe


def bump(base_key: str, user: str | None = None) -> None:
	"""Start a new generation: for one user's copies, or without a user for everyone's."""
	key = f"{base_key}:u:{user}" if user else base_key
	frappe.cache.incr(frappe.cache.make_key(key))  # nosemgrep: frappe-cache-breaks-multitenancy


def generation(base_key: str, user: str) -> str:
	"""The key part that changes whenever `bump` ran for the site or for this user."""
	site_key, own_key = frappe.cache.make_key(base_key), frappe.cache.make_key(f"{base_key}:u:{user}")
	site = frappe.cache.get(site_key)  # nosemgrep: frappe-cache-breaks-multitenancy
	mine = frappe.cache.get(own_key)  # nosemgrep: frappe-cache-breaks-multitenancy
	return f"{int(site or 0)}:{int(mine or 0)}"


def plain(value):
	"""The value as the JSON data a stored copy gives back (dates as text), so a first read and a repeated one agree."""
	return json.loads(json.dumps(value, default=str))


def read(key: str, user: str):
	"""The stored copy, or None."""
	stored = frappe.cache.get_value(key, user=user)
	return json.loads(stored) if stored is not None else None


def keep(key: str, user: str, value, ttl: int) -> None:
	"""Store `value` (already `plain`) for `ttl` seconds."""
	frappe.cache.set_value(key, json.dumps(value), user=user, expires_in_sec=ttl)
