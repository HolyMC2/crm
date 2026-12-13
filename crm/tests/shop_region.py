"""Run a block as a shop in another country: System Settings' country and language, put back after."""

from contextlib import contextmanager

import frappe

FIELDS = ("country", "language")


def _write(values):
	for field, value in values.items():
		frappe.db.set_single_value("System Settings", field, value)
	frappe.clear_document_cache("System Settings", "System Settings")
	# get_system_settings reads the client cache, whose own invalidation arrives later.
	frappe.client_cache.delete_value(frappe.get_document_cache_key("System Settings", "System Settings"))


@contextmanager
def shop_in(country, language):
	before = {field: frappe.db.get_single_value("System Settings", field) for field in FIELDS}
	_write({"country": country, "language": language})
	try:
		yield
	finally:
		_write(before)
