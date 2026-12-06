"""«Exportar» on the shell's lists (/crm/documentos/<tipo>): the list as a csv or xlsx file.

It goes through doco's export (`doco.docoutils.assistant.exportar_tools.lista_archivo`), the same doctype
checks and writer the assistant's `exportar` uses: Frappe's «Export» right on the doctype for the person
signed in, the columns they may read, and the rows frappe.get_list gives them. The list's own filters,
search, order and columns (crm.api.documentos) decide what goes in, so the file is the list on screen.
On a site whose doco has no export the button is not offered (`disponible`).
"""

from __future__ import annotations

import importlib

import frappe
from frappe import _

FORMATS = ("xlsx", "csv")


def _engine():
	try:
		return importlib.import_module("doco.docoutils.assistant.exportar_tools")
	except ImportError:
		return None


@frappe.whitelist()
def disponible(doctype: str) -> dict:
	"""Whether this person may export `doctype` from the list (Frappe's «Export» right)."""
	if not frappe.has_permission(doctype, "export"):
		return {"disponible": False}
	return {"disponible": bool(_engine())}


@frappe.whitelist(methods=["GET"])
def lista(
	doctype: str,
	filters: str | list | dict | None = None,
	search: str | None = None,
	order_by: str | None = None,
	fields: str | list | None = None,
	formato: str = "xlsx",
) -> None:
	"""Stream the list as the person reads it; refused without the «Export» right."""
	from crm.api import documentos

	engine = _engine()
	if not engine:
		frappe.throw(_("Exporting is not available on this site yet. Ask whoever runs Muelle to update it."))
	if formato not in FORMATS:
		frappe.throw(_("Unsupported export format: {0}").format(formato))
	if not frappe.has_permission(doctype, "export"):
		frappe.throw(_("You are not allowed to export {0}").format(_(doctype)), frappe.PermissionError)
	meta = documentos._require(doctype)
	display = documentos._display(meta)
	columns = [f for f in documentos._wanted_fields(meta, display, fields) if not str(f).startswith("_")]
	name, content = engine.lista_archivo(
		doctype,
		["name", *[c for c in columns if c != "name"]],
		documentos._parse(filters, None),
		documentos._order_by(meta, display, order_by),
		None,
		formato,
		documentos._search_filters(meta, display, search),
	)
	frappe.response["filename"] = name
	frappe.response["filecontent"] = content
	frappe.response["type"] = "binary"
