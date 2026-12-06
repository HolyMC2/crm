"""The shell's writes of configuration, through doco's change pipeline (doco.docoutils.cambios).

An owner's edit in Scripts, Impresión and Automatizaciones (a client script, a custom field, a
property, a print format, an aviso, a rule, a repetition, an approval workflow, a webhook) is planned,
fenced, tried and applied as the owner by the pipeline, which keeps it as a Cambio de Sistema with
its diff and «Deshacer» (/crm/ajustes/cambios). Where doco is not installed the screens keep their
own direct save.
"""

import frappe


def pipeline():
	try:
		from doco.docoutils import cambios
	except ImportError:
		return None
	return cambios


def disponible():
	return pipeline() is not None and bool(frappe.db.exists("DocType", "Cambio de Sistema"))


def aplicar(tipo, datos):
	"""Apply an owner's edit through the pipeline → {cambio, doctype, name} of its main record."""
	return pipeline().aplicar_desde_pantalla(tipo, dict(datos or {}), frappe.session.user)
