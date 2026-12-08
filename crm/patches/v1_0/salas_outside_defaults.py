import frappe


def execute():
	"""Salas Settings gained the switches for people outside the business."""
	from crm.salas.settings import DOCTYPE, OUTSIDE_DEFAULTS, clear_cache

	if not frappe.db.exists("DocType", DOCTYPE) or not frappe.db.count("Singles", {"doctype": DOCTYPE}):
		return
	meta = frappe.get_meta(DOCTYPE)
	for field, default in OUTSIDE_DEFAULTS.items():
		if not meta.has_field(field):
			continue
		if frappe.db.exists("Singles", {"doctype": DOCTYPE, "field": field}):
			continue
		frappe.db.set_single_value(DOCTYPE, field, default)
	frappe.clear_cache(doctype=DOCTYPE)
	clear_cache()
