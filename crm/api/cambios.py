"""The shell's writes of configuration, through doco's change pipeline (doco.docoutils.cambios)."""

import frappe


def pipeline():
	try:
		from doco.docoutils import cambios
	except ImportError:
		return None
	return cambios


def disponible():
	"""Whether this write goes through the pipeline: doco installed, and the caller a person of the shop (the pipeline refuses Administrator)."""
	if frappe.session.user in ("Administrator", "Guest"):
		return False
	return pipeline() is not None and bool(frappe.db.exists("DocType", "Cambio de Sistema"))


def aplicar(tipo, datos):
	"""Apply an owner's edit through the pipeline → {cambio, doctype, name} of its main record."""
	return pipeline().aplicar_desde_pantalla(tipo, dict(datos or {}), frappe.session.user)
