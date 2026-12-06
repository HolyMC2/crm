"""«Importar» for any other kind of record in Muelle's shell (/crm/importar): the sheet into any doctype the
person may import, with the same steps as products and customers.

The screen runs doco's generic import (`doco.docoutils.importacion.datos`), the one the assistant's
`preparar_importacion_datos` and `importar_datos` card use: the columns mapped to fields (the person
confirms or changes them), the first rows, the rows refused and why, a dry run of the first 20 rows
undone, then Frappe's Data Import as the person in the background, never submitted, and «Deshacer»
through its assistant action. Nothing here reads a sheet or writes a record.

    tipos      the doctypes this person may import here, and whether the owner opened the path
    revisar    the uploaded file as the screen shows it; kept 12 hours as doco's preview (`vista`)
    importar   the review into a Data Import, as the person
    estado     how it goes, and what it did once it ends; how its undo goes
    deshacer   the import taken back (doco's «deshacer»; a big one in the background)

The fence and the rights are doco's (`cerca`): the owner's switch «El asistente importa», products,
customers and suppliers sent to their own importer, bank movements to the statement, ledgers and
platform records closed, Frappe's «Import» right plus create or write on the doctype.
"""

from __future__ import annotations

import importlib
import json

import frappe
from frappe import _
from frappe.utils import cint, strip_html

MAX_TYPES = 300
SHOWN_ROWS = 5
SHOWN_REFUSED = 50


def _doco():
	"""doco's generic import modules, or None where this site's doco has none yet."""
	try:
		return frappe._dict(
			aplicar=importlib.import_module("doco.docoutils.importacion.datos.aplicar"),
			cerca=importlib.import_module("doco.docoutils.importacion.datos.cerca"),
			vista=importlib.import_module("doco.docoutils.importacion.datos.vista"),
			mapeo=importlib.import_module("doco.docoutils.importacion.datos.mapeo"),
			ajustes=importlib.import_module("doco.docoutils.assistant.datos_ajustes"),
			acciones=importlib.import_module("doco.docoutils.assistant.herramientas.acciones"),
		)
	except ImportError:
		return None


def _need():
	eng = _doco()
	if not eng:
		frappe.throw(_("Importing is not available on this site yet. Ask whoever runs Muelle to update it."))
	return eng


def _sentence(error) -> str:
	return strip_html(str(error) or "")[:400]


@frappe.whitelist()
def tipos() -> dict:
	"""Whether the generic import is open here and the doctypes this person may import with it."""
	eng = _doco()
	if not eng:
		return {"disponible": False, "abierto": False, "tipos": []}
	if not eng.ajustes.importa_cualquier_tipo():
		return {"disponible": True, "abierto": False, "motivo": eng.cerca.SWITCH_OFF, "tipos": []}
	rows = frappe.get_all(
		"DocType",
		filters={"allow_import": 1, "istable": 0, "issingle": 0},
		fields=["name"],
		order_by="name asc",
		limit=2000,
	)
	out = []
	user = frappe.session.user
	for row in rows:
		# Frappe's «Import» right first (cached): the full fence only for what the person may import
		if row.name in eng.cerca.OWN_IMPORTER or not frappe.has_permission(row.name, "import"):
			continue
		insert = eng.cerca.refusal(row.name, user, None, "insertar") is None
		update = not insert and eng.cerca.refusal(row.name, user, None, "actualizar") is None
		if insert or update:
			out.append({"doctype": row.name, "etiqueta": _(row.name), "insertar": insert})
		if len(out) >= MAX_TYPES:
			break
	out.sort(key=lambda r: r["etiqueta"].casefold())
	return {"disponible": True, "abierto": True, "tipos": out, "limite_filas": eng.ajustes.max_filas()}


@frappe.whitelist()
def puede(doctype: str) -> dict:
	"""Whether this person may import `doctype` here (the list's «Importar» action)."""
	eng = _doco()
	if not eng or not frappe.has_permission(doctype, "import"):
		return {"puede": False}
	user = frappe.session.user
	insert = eng.cerca.refusal(doctype, user, None, "insertar") is None
	update = not insert and eng.cerca.refusal(doctype, user, None, "actualizar") is None
	return {"puede": insert or update, "insertar": insert}


@frappe.whitelist(methods=["POST"])
def revisar(
	doctype: str,
	archivo: str,
	modo: str = "insertar",
	columnas: str | dict | None = None,
	fijos: str | dict | None = None,
	valores: str | dict | None = None,
	llave: str | None = None,
	quitar: str | None = None,
	hoja: str | None = None,
) -> dict:
	"""The uploaded file as doco's preview: mapping, first rows, refused rows, the dry run."""
	eng = _need()
	user = frappe.session.user
	try:
		opts = eng.vista.opciones(_json(columnas), _json(fijos), _json(valores), llave, hoja, quitar, None)
		out = eng.vista.preparar(
			persona=user, bot=None, doctype_text=doctype, modo=modo, archivo=archivo, opts=opts
		)
	except frappe.PermissionError as error:
		frappe.clear_messages()
		frappe.throw(_sentence(error), frappe.PermissionError)
	except (eng.vista.VistaError, ValueError) as error:
		frappe.clear_messages()
		frappe.throw(_sentence(error))
	if not out.get("pid") and out.get("code"):
		frappe.throw(
			out["text"], frappe.PermissionError if out["code"] == "sin_permiso" else frappe.ValidationError
		)
	return _review(eng, out)


def _json(value):
	if value in (None, "") or isinstance(value, dict):
		return value or None
	try:
		return json.loads(value)
	except (TypeError, ValueError):
		return value


def _review(eng, out) -> dict:
	plan, data = out["plan"], out["data"]
	header, rows = plan.sheet_rows()
	letter = eng.vista._letter
	columns = [
		{
			"columna": letter(col),
			"titulo": plan.header[col] if col < len(plan.header) else "",
			"campo": key,
			"etiqueta": plan.campos[key].label,
		}
		for key, col in sorted(plan.propuesta.columns.items(), key=lambda kv: kv[1])
	]
	fields = sorted(plan.campos.values(), key=lambda c: (not c.reqd, c.table is not None, c.label.casefold()))
	return {
		"vista": out["pid"],
		"doctype": data["doctype"],
		"etiqueta": _(data["doctype"]),
		"modo": data["modo"],
		"archivo": data["file_name"],
		"hoja": data["sheet"],
		"encabezado": data["header_row"] + 1,
		"columnas": columns,
		"titulos": [{"columna": letter(i), "titulo": t} for i, t in enumerate(plan.header) if t],
		"sin_usar": list(plan.propuesta.unclaimed),
		"fijos": {
			k: v
			for k, v in zip(header, rows[0] if rows else [], strict=False)
			if k not in plan.propuesta.columns and k in plan.campos and k != "name"
		},
		"campos": [{"campo": c.key, "etiqueta": c.label, "obligatorio": c.reqd} for c in fields],
		"llave": [{"campo": k, "etiqueta": plan.campos[k].label} for k in plan.llave],
		"filas": [
			{
				"fila": plan.hoja.origen[i],
				"celdas": [eng.mapeo._text(v) if v is not None else "" for v in row],
			}
			for i, row in enumerate(rows[:SHOWN_ROWS])
		],
		"cabeceras": [plan.campos[k].label if k in plan.campos else k for k in header],
		"total": data["filas"],
		"importables": data["importables"],
		"rechazadas": [
			{"fila": cint(n), "motivo": why} for n, why in list(data["rechazadas"].items())[:SHOWN_REFUSED]
		],
		"rechazadas_total": data["rechazadas_total"],
		"ensayo": data.get("ensayo"),
		"bloqueos": data.get("blockers") or [],
		"avisos": list(plan.avisos),
		# a submittable doctype's records arrive as drafts (doco never submits an import)
		"borrador": bool(frappe.get_meta(data["doctype"]).is_submittable),
	}


@frappe.whitelist(methods=["POST"])
def importar(vista: str) -> dict:
	"""The review into a Data Import as the person, in the background (doco's aplicar.confirm)."""
	eng = _need()
	user = frappe.session.user
	try:
		data = eng.vista.load(str(vista or "").strip(), user)
	except frappe.PermissionError:
		frappe.clear_messages()
		frappe.throw(_("That review is someone else's."), frappe.PermissionError)
	except frappe.ValidationError:
		frappe.clear_messages()
		frappe.throw(_("That review is gone (it lasts 12 hours). Upload the file again."))
	try:
		done = eng.aplicar.confirm(data, user, origin="shell")
	except frappe.PermissionError as error:
		frappe.clear_messages()
		frappe.throw(_sentence(error), frappe.PermissionError)
	except frappe.ValidationError as error:
		frappe.clear_messages()
		frappe.throw(_sentence(error))
	eng.aplicar.queue(done.data_import.name, done.accion)
	return {
		"registro": done.data_import.name,
		"accion": done.accion,
		"filas": done.filas,
		"estado": "Pending",
	}


def _own(registro) -> frappe._dict:
	"""The Data Import, for the person who made it (or a System Manager)."""
	name = str(registro or "").strip()
	row = (
		frappe.db.get_value(
			"Data Import",
			name,
			["name", "owner", "status", "reference_doctype", "import_type", "payload_count"],
			as_dict=True,
		)
		if name
		else None
	)
	if not row:
		frappe.throw(_("That import does not exist."), frappe.DoesNotExistError)
	if row.owner != frappe.session.user and "System Manager" not in frappe.get_roles():
		frappe.throw(_("That import is someone else's."), frappe.PermissionError)
	return row


@frappe.whitelist()
def estado(registro: str) -> dict:
	"""How the import goes: Frappe's status and its log's counts; the receipt once it ended."""
	eng = _need()
	row = _own(registro)
	logs = frappe.get_all(
		"Data Import Log",
		filters={"data_import": row.name},
		fields=["success", "messages", "exception"],
		limit=0,
	)
	ok = sum(1 for log in logs if cint(log.success))
	same = sum(
		1 for log in logs if not cint(log.success) and eng.vista.unchanged(f"{log.messages} {log.exception}")
	)
	accion = frappe.db.get_value(eng.acciones.DOCTYPE, {"request_id": f"datos::{row.name}"}, "name")
	done = row.status not in ("Pending", "In Progress")
	line = _undo_line(eng, accion, row.name)
	return {
		"registro": row.name,
		"estado": row.status,
		"terminado": done,
		"doctype": row.reference_doctype,
		"total": cint(row.payload_count),
		"hechas": ok,
		"sin_cambios": same,
		"fallidas": len(logs) - ok - same,
		# the screen's own words: the Desk link of the chat's receipt stays out
		"recibo": _without_links(eng.aplicar.resultado(row.name, None)) if done else "",
		"accion": accion,
		"deshecha": bool(accion)
		and frappe.db.get_value(eng.acciones.DOCTYPE, accion, "estado") == "Deshecha",
		# a big import goes back in a job: the line says so until the job marks it
		"deshaciendo": bool(line.get("deshaciendo")) and line.get("estado") == "aplicada",
		"deshacer_recibo": (line.get("deshecho") or {}).get("resultado") or line.get("undo_error") or "",
	}


def _undo_line(eng, accion, registro) -> dict:
	"""The import's line on its assistant action ({} when there is none)."""
	if not accion:
		return {}
	for line in eng.acciones.lines_of(frappe.get_doc(eng.acciones.DOCTYPE, accion)):
		if ((line.get("undo") or {}).get("args") or {}).get("data_import") == registro:
			return line
	return {}


def _without_links(text: str) -> str:
	return "\n".join(line for line in str(text or "").splitlines() if not line.startswith("http"))


@frappe.whitelist(methods=["POST"])
def deshacer(registro: str) -> dict:
	"""The import taken back through its assistant action, as the person."""
	eng = _need()
	row = _own(registro)
	accion = frappe.db.get_value(eng.acciones.DOCTYPE, {"request_id": f"datos::{row.name}"}, "name")
	if not accion:
		frappe.throw(_("That import does not exist."), frappe.DoesNotExistError)
	try:
		out = eng.acciones.undo_detalle(accion, frappe.session.user)
	except frappe.PermissionError as error:
		frappe.throw(_sentence(error), frappe.PermissionError)
	return {
		"recibo": out["recibo"],
		"hechas": len(out["done"]),
		"fallidas": out["failed"],
		# a big import goes back in the background: the screen follows it through `estado`
		"en_curso": bool(out.get("queued")),
	}
