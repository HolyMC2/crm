import frappe


def execute():
	"""The team tree now defaults to the organization chart."""
	if frappe.db.get_single_value("FCRM Settings", "enable_sales_hierarchy"):
		frappe.db.set_single_value("FCRM Settings", "sales_hierarchy_own_tree", 1)
