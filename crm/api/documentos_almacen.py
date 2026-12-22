"""What a warehouse holds, for its record in Documentos: pieces, products, what is below zero and, for who may see costs, its value."""

import frappe
from frappe.query_builder.functions import Count, Sum
from frappe.utils import cint, flt

from crm.api import costs, money

TOP = 8


@frappe.whitelist()
def contenido(name: str):
	"""{products, pieces, negative, value, top, children} of one Warehouse (a group adds up the ones under it). `value` is None for who may not see costs."""
	warehouse = frappe.get_doc("Warehouse", name)
	warehouse.check_permission("read")
	frappe.has_permission("Bin", "read", throw=True)
	inside = _under(warehouse)
	Bin = frappe.qb.DocType("Bin")
	Item = frappe.qb.DocType("Item")
	total = (
		frappe.qb.from_(Bin)
		.select(Count(Bin.item_code).distinct(), Sum(Bin.actual_qty), Sum(Bin.stock_value))
		.where(Bin.warehouse.isin(inside) & (Bin.actual_qty != 0))
	).run()[0]
	negative = (
		frappe.qb.from_(Bin).select(Count(Bin.name)).where(Bin.warehouse.isin(inside) & (Bin.actual_qty < 0))
	).run()[0][0]
	pieces = Sum(Bin.actual_qty)
	top = (
		frappe.qb.from_(Bin)
		.join(Item)
		.on(Item.name == Bin.item_code)
		.select(Item.name, Item.item_name, Item.image, pieces.as_("qty"))
		.where(Bin.warehouse.isin(inside) & (Bin.actual_qty > 0))
		.groupby(Item.name, Item.item_name, Item.image)
		.orderby(pieces, order=frappe.qb.desc)
		.limit(TOP)
	).run(as_dict=True)
	shown = not (costs.hidden() or money.hidden())
	return {
		"products": cint(total[0]),
		"pieces": flt(total[1]),
		"negative": cint(negative),
		"value": flt(total[2]) if shown else None,
		"top": top,
		"children": _children(warehouse) if warehouse.is_group else [],
	}


def _under(warehouse):
	if not warehouse.is_group:
		return [warehouse.name]
	names = frappe.get_list(
		"Warehouse",
		filters={"lft": [">=", warehouse.lft], "rgt": ["<=", warehouse.rgt], "is_group": 0},
		pluck="name",
		limit_page_length=0,
	)
	return names or [warehouse.name]


def _children(warehouse):
	return frappe.get_list(
		"Warehouse",
		filters={"parent_warehouse": warehouse.name, "disabled": 0},
		fields=["name", "warehouse_name", "is_group"],
		order_by="warehouse_name asc",
		limit_page_length=50,
	)
