"""The child tables of a record in Documentos, for the types without a page of their own: the columns Desk lists, the linked records by their name, and nothing about how the system keeps them."""

import frappe
from frappe import _
from frappe.utils import cstr

MAX_TABLES = 8
MAX_ROWS = 100
MAX_COLUMNS = 5
# Rows of the machinery, not of the document.
SKIP = frozenset({"Block Module", "DefaultValue", "Has Role", "User Email", "User Social Login"})

# Rows a program filled in that bury the ones somebody chose: {child doctype: the check that marks them}.
GENERATED = {"Holiday": "weekly_off"}


def tables(doc, skip=()):
	"""[{fieldname, label, count, columns, rows}] for each table with rows the worker may read. `skip`: tables the record draws some other way (its items)."""
	from crm.api import documentos

	levels = doc.meta.get_permlevel_access("read")
	out = []
	for df in doc.meta.get_table_fields():
		mark = GENERATED.get(df.options)
		rows = [row for row in doc.get(df.fieldname) or [] if not (mark and row.get(mark))]
		if not rows or df.hidden or df.fieldname in skip or df.options in SKIP or df.permlevel not in levels:
			continue
		gate = documentos._DEPENDS_ON_FIELD.match(df.depends_on or "")
		if gate and not doc.get(gate.group(1)):
			continue
		columns = _columns(frappe.get_meta(df.options), rows)
		if columns:
			out.append(
				{
					"fieldname": df.fieldname,
					"label": _(df.label) if df.label else _(df.options),
					"count": len(rows),
					"columns": columns,
					"rows": _rows(rows[:MAX_ROWS], columns),
				}
			)
		if len(out) == MAX_TABLES:
			break
	return out


def _columns(meta, rows):
	from crm.api import documentos

	def usable(df):
		return df.fieldtype not in documentos._HIDDEN_TYPES and not df.hidden and not df.permlevel

	fields = [df for df in meta.fields if df.in_list_view and usable(df)]
	fields = fields or [df for df in meta.fields if df.reqd and usable(df)]
	# «Factura de venta» beside the invoice it names says nothing more.
	kinds = {df.options for df in fields if df.fieldtype == "Dynamic Link"}
	out = []
	for df in fields:
		if df.fieldname in kinds or not any(row.get(df.fieldname) not in (None, "", 0) for row in rows):
			continue
		col = {
			"fieldname": df.fieldname,
			"label": _(df.label) if df.label else df.fieldname,
			"fieldtype": df.fieldtype,
			"options": df.options if df.fieldtype in ("Link", "Dynamic Link") else None,
		}
		if df.fieldtype == "Select":
			col["choices"] = documentos._select_choices(df)
		out.append(col)
	return out[:MAX_COLUMNS]


def _rows(rows, columns):
	from crm.api import documentos

	links = [col for col in columns if col["fieldtype"] in ("Link", "Dynamic Link")]
	wanted = {}
	for row in rows:
		for col in links:
			linked, value = documentos._column_doctype(col, row), row.get(col["fieldname"])
			if linked and value:
				wanted.setdefault(linked, set()).add(value)
	titles = documentos._link_titles(wanted)
	out = []
	for row in rows:
		cells = {}
		for col in columns:
			value = row.get(col["fieldname"])
			if value in (None, ""):
				continue
			cell = {"value": value if isinstance(value, int | float) else cstr(value)}
			if col in links:
				cell["doctype"] = documentos._column_doctype(col, row)
				cell["title"] = titles.get((cell["doctype"], value))
			cells[col["fieldname"]] = cell
		out.append({"name": row.name, "cells": cells})
	return out
