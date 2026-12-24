"""Automatizaciones nativas (Shell D12, SPEC §6 DD20): Frappe's own engines, in worker words."""

import ast
import json
import re
from urllib.parse import quote

import frappe
from frappe import _
from frappe.utils import cint, cstr, get_fullname, getdate, strip_html, today

from crm.utils import buscar
from crm.utils.doctypes import doctype_exists

MANAGER = "System Manager"
_FIELDNAME = re.compile(r"^[a-z_][a-z0-9_]{0,139}$")
_MACHINE_ID = re.compile(r"^(?=.*\d)[A-Za-z0-9]+[-_.][A-Za-z0-9_.-]{6,}$")
_TOKEN = re.compile(r"\[([^\[\]\n]{1,80})\]")
_JINJA_EXPR = re.compile(r"\{\{(.*?)\}\}", re.S)
_JINJA_BLOCK = re.compile(r"\{%.*?%\}|\{#.*?#\}", re.S)
_DOC_FIELD = re.compile(r"\bdoc\.([a-z_][a-z0-9_]*)")
MAX_TEXT = 2000
MAX_SUBJECT = 140
MAX_VALUE = 140
MAX_DAYS = 90
NO_ROLES = {"Guest", "All", "Administrator", "Desk User"}

# Doctypes whose workflow is a work queue with its own screen and rules: the generic provider
# and the record's bar leave them to their owner (doco Garantías asks a note on some actions).
PROPIOS = {"Warranty Claim": "Garantías"}

# The worker's noun for a doctype: (singular, gender, plural).
KINDS = {
	"Quotation": ("cotización", "f", "cotizaciones"),
	"Sales Order": ("pedido", "m", "pedidos"),
	"Delivery Note": ("entrega", "f", "entregas"),
	"Sales Invoice": ("factura", "f", "facturas"),
	"POS Invoice": ("ticket", "m", "tickets"),
	"Payment Entry": ("pago", "m", "pagos"),
	"Material Request": ("requisición", "f", "requisiciones"),
	"Request for Quotation": ("solicitud de cotización", "f", "solicitudes de cotización"),
	"Supplier Quotation": ("cotización de proveedor", "f", "cotizaciones de proveedor"),
	"Purchase Order": ("orden de compra", "f", "órdenes de compra"),
	"Purchase Receipt": ("recepción", "f", "recepciones"),
	"Purchase Invoice": ("factura de proveedor", "f", "facturas de proveedor"),
	"Journal Entry": ("póliza", "f", "pólizas"),
	"Stock Entry": ("movimiento de inventario", "m", "movimientos de inventario"),
	"Warranty Claim": ("garantía", "f", "garantías"),
	"Customer": ("cliente", "m", "clientes"),
	"Supplier": ("proveedor", "m", "proveedores"),
	"Item": ("producto", "m", "productos"),
	"Lead": ("prospecto", "m", "prospectos"),
	"CRM Lead": ("prospecto", "m", "prospectos"),
	"CRM Deal": ("trato", "m", "tratos"),
	"Opportunity": ("oportunidad", "f", "oportunidades"),
	"Issue": ("caso", "m", "casos"),
	"HD Ticket": ("caso", "m", "casos"),
	"Expense Claim": ("gasto de empleado", "m", "gastos de empleados"),
	"Leave Application": ("solicitud de ausencia", "f", "solicitudes de ausencia"),
	"Employee": ("empleado", "m", "empleados"),
	"Note": ("nota", "f", "notas"),
	"Project": ("proyecto", "m", "proyectos"),
	"Task": ("tarea", "f", "tareas"),
	"Contact": ("contacto", "m", "contactos"),
}

# Documents offered first in «Nuevo aviso» and «Nueva regla» (the rest by search).
PICKER_DOCTYPES = (
	"Sales Invoice",
	"Quotation",
	"Sales Order",
	"Delivery Note",
	"Payment Entry",
	"Material Request",
	"Purchase Order",
	"Purchase Receipt",
	"Purchase Invoice",
	"Warranty Claim",
	"CRM Lead",
	"CRM Deal",
	"Issue",
	"Customer",
	"Supplier",
	"Item",
)

EVENTS = ("New", "Submit", "Cancel", "Value Change", "Days Before", "Days After")
CHANNELS = {"Email": "Correo", "System Notification": "Aviso en Muelle", "SMS": "SMS", "Slack": "Slack"}
OFFERED_CHANNELS = ("System Notification", "Email")
RULE_MODES = {
	"Round Robin": "por turnos",
	"Load Balancing": "al que tenga menos pendientes",
	"Based on Field": "a la persona del campo",
	"Weighted Distribution": "según el peso de cada quien",
}
OFFERED_MODES = ("Round Robin", "Load Balancing", "Based on Field")
FREQUENCIES = {
	"Daily": "Cada día",
	"Weekly": "Cada semana",
	"Fortnightly": "Cada 15 días",
	"Monthly": "Cada mes",
	"Quarterly": "Cada 3 meses",
	"Half-yearly": "Cada 6 meses",
	"Yearly": "Cada año",
}
WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
# Field types a simple «campo = valor» condition may use, and the ones a message may insert.
CONDITION_TYPES = {"Select", "Link", "Data", "Check", "Int", "Float", "Currency", "Percent"}
INSERT_TYPES = CONDITION_TYPES | {"Date", "Datetime", "Small Text", "Text", "Dynamic Link", "Read Only"}
FORMATTED = {"Date", "Datetime", "Currency", "Float", "Percent"}


def _exists(doctype):
	return bool(doctype) and isinstance(doctype, str) and doctype_exists(doctype)


def etiqueta(doctype):
	"""«Factura» for Sales Invoice; the translated doctype name otherwise."""
	known = KINDS.get(doctype)
	if known:
		return known[0][:1].upper() + known[0][1:]
	return _(doctype)


def con_articulo(doctype, indefinido=True):
	"""«una factura» / «la factura»; «un registro de X» when the doctype has no worker noun."""
	known = KINDS.get(doctype)
	if not known:
		return ("un registro de {0}" if indefinido else "el registro de {0}").format(_(doctype))
	noun, gender, _plural = known
	if indefinido:
		return ("una " if gender == "f" else "un ") + noun
	return ("la " if gender == "f" else "el ") + noun


def plural(doctype):
	"""«las facturas» / «los pedidos» / «los registros de X»."""
	known = KINDS.get(doctype)
	if not known:
		return "los registros de {0}".format(_(doctype))
	_noun, gender, many = known
	return ("las " if gender == "f" else "los ") + many


def lista_y(items):
	items = [cstr(i) for i in items if cstr(i)]
	if not items:
		return ""
	if len(items) == 1:
		return items[0]
	return ", ".join(items[:-1]) + " y " + items[-1]


def acciones_texto(labels):
	"""«Acciones: Aprobar · Rechazar» — each action its own word, never one «Aprobar y Rechazar»."""
	labels = [cstr(i) for i in labels if cstr(i)]
	return _("Acciones: {0}").format(" · ".join(labels)) if labels else ""


def _label(meta, fieldname):
	if fieldname == "name":
		return "Número"
	if fieldname == "owner":
		return "Quien lo creó"
	df = meta.get_field(fieldname) if meta else None
	return _(df.label) if df and df.label else fieldname.replace("_", " ").capitalize()


def minuscula(label):
	"""A field label inside a sentence: «Estado» → «estado»; acronyms stay («RFC», «UUID»)."""
	label = cstr(label)
	if len(label) > 1 and label[0].isupper() and label[1].islower():
		return label[0].lower() + label[1:]
	return label


def _fecha_de(label):
	low = label.lower()
	return "la " + low if low.startswith("fecha") else "la fecha «{0}»".format(label)


def frase_evento(event, doctype, label="", dias=0):
	"""The moment a Notification fires, in words («3 días antes de la fecha de vencimiento»)."""
	what = con_articulo(doctype)
	dias = cint(dias)
	if event == "New":
		return "Al crear {0}".format(what)
	if event == "Save":
		return "Cada vez que se guarda {0}".format(what)
	if event == "Submit":
		return "Al confirmar {0}".format(what)
	if event == "Cancel":
		return "Al cancelar {0}".format(what)
	if event in ("Days Before", "Days After"):
		fecha = _fecha_de(label or "Fecha")
		if not dias:
			return "El mismo día de {0}".format(fecha)
		unidad = "día" if dias == 1 else "días"
		lado = "antes" if event == "Days Before" else "después"
		return "{0} {1} {2} de {3}".format(dias, unidad, lado, fecha)
	if event in ("Minutes Before", "Minutes After"):
		lado = "antes" if event == "Minutes Before" else "después"
		return "{0} minutos {1} de {2}".format(dias, lado, _fecha_de(label or "Fecha"))
	if event == "Value Change":
		return "Cuando cambia {0}".format(minuscula(label) if label else "un campo")
	if event == "Method":
		return "Cuando el sistema lo indica"
	return "Con una regla a la medida"


# Standard ERPNext/HR Notifications keep English subjects («{{ doc.name }} has been received»).
_INGLES = frozenset(
	"has have been the is are was for new scheduled received notification notifications your you "
	"please reminder due submitted created updated cancelled approved rejected pending of to and "
	"with on at by from".split()
)
_ESPANOL = frozenset(
	"de del la las el los un una unos unas para por con que se es está están nuevo nueva su sus "
	"recordatorio aviso vence vencida factura pedido cuando ya lista listo pago cliente cita "
	"entrega pendiente hoy mañana".split()
)
_ACENTOS = re.compile(r"[áéíóúüñ¿¡«»]", re.I)


def parece_ingles(texto):
	"""True when a subject reads as English: its words (Jinja left out) lean English, or it has letters but neither Spanish characters nor a common Spanish word."""
	limpio = _JINJA_BLOCK.sub(" ", _JINJA_EXPR.sub(" ", cstr(texto))).lower()
	palabras = re.findall(r"[a-záéíóúüñ]+", limpio)
	if not palabras:
		return False
	ingles = sum(1 for w in palabras if w in _INGLES)
	espanol = sum(1 for w in palabras if w in _ESPANOL or _ACENTOS.search(w))
	if ingles:
		return ingles > espanol
	return not espanol and not _ACENTOS.search(limpio) and len(palabras) > 1


def solo_etiquetas(asunto):
	"""True for a subject that is a tag and a placeholder only («[Error] {{ doc.title }}»): no words of its own outside `[…]` and Jinja, so it says nothing as a title."""
	texto = cstr(asunto)
	if "[" not in texto:
		return False
	resto = re.sub(r"\[[^\]]*\]", " ", _JINJA_BLOCK.sub(" ", _JINJA_EXPR.sub(" ", texto)))
	return not re.search(r"[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{2,}", resto)


def asunto_legible(texto):
	"""Whether the owner's «Asunto:» line is worth showing: Spanish, no «…» left where a placeholder could not be put in words."""
	texto = cstr(texto).strip()
	return bool(texto) and "…" not in texto and not parece_ingles(texto)


def titulo_aviso(asunto, traducido, cuando):
	"""(title, original) for a Notification card: the subject when it reads in Spanish (or `_()` translated it); else the event sentence («Al confirmar un resultado de capacitación») as the title and the untranslated subject as `original` (shown to the owner only)."""
	asunto = cstr(asunto).strip()
	traducido = cstr(traducido).strip()
	if not asunto:
		return cuando, None
	if traducido and traducido != asunto:
		return traducido, None
	if solo_etiquetas(asunto):
		return cuando, None
	if parece_ingles(asunto):
		return cuando, asunto
	return asunto, None


def valor_en_palabras(df, value):
	if df is not None and df.fieldtype == "Check":
		return "sí" if cint(value) else "no"
	if df is not None and df.fieldtype == "Select":
		return _(cstr(value))
	return cstr(value)


def frase_condicion(meta, fieldname, value):
	df = meta.get_field(fieldname) if meta else None
	return "{0} es {1}".format(_label(meta, fieldname), valor_en_palabras(df, value))


def frase_regla(doctype, modo, usuarios=(), condicion="", campo=""):
	"""«Las garantías nuevas se reparten por turnos entre Ana y Beto»."""
	sujeto = plural(doctype)
	sujeto = sujeto[:1].upper() + sujeto[1:]
	cuando = " cuando {0}".format(condicion) if condicion else ""
	if modo == "Based on Field":
		return "{0}{1} se asignan a la persona de «{2}»".format(sujeto, cuando, campo or "un campo")
	como = RULE_MODES.get(modo, "")
	quienes = lista_y(usuarios)
	entre = " entre {0}".format(quienes) if quienes else ""
	return "{0}{1} se reparten {2}{3}".format(sujeto, cuando, como, entre)


def _person(user):
	if not user or user in ("Administrator", "Guest"):
		return "Sistema"
	name = get_fullname(user) or ""
	if not name or "@" in name:
		local = cstr(user).split("@")[0].replace(".", " ").replace("_", " ").strip()
		return local.title() if local else "Alguien"
	return name


def _texto_plantilla(meta, template):
	"""A Jinja subject or message as words: `{{ doc.employee }}` → «Empleado», blocks dropped."""
	text = _JINJA_BLOCK.sub("", cstr(template))

	def field(match):
		found = _DOC_FIELD.search(match.group(1))
		return _label(meta, found.group(1)) if found else "…"

	text = _JINJA_EXPR.sub(field, text)
	return re.sub(r"\s+", " ", strip_html(text)).strip()


def es_dueno():
	return MANAGER in frappe.get_roles()


def _dueno_o_error():
	if not es_dueno():
		frappe.throw(_("Solo el dueño puede cambiar las automatizaciones."), frappe.PermissionError)


def _parse(value):
	if isinstance(value, str):
		try:
			value = json.loads(value)
		except ValueError:
			frappe.throw(_("Los datos no se pudieron leer. Vuelve a intentarlo."))
	if not isinstance(value, dict):
		frappe.throw(_("Los datos no se pudieron leer. Vuelve a intentarlo."))
	return value


def _doctype_valido(doctype):
	if not _exists(doctype):
		frappe.throw(_("Ese tipo de documento no existe."))
	meta = frappe.get_meta(doctype)
	if meta.istable or meta.issingle or meta.is_virtual:
		frappe.throw(_("Ese tipo de documento no se puede usar aquí."))
	return meta


def _campo(meta, fieldname, tipos=None):
	"""A real field of the doctype (validated name and type), or a Spanish refusal."""
	if not isinstance(fieldname, str) or not _FIELDNAME.match(fieldname):
		frappe.throw(_("Elige un campo de la lista."))
	df = meta.get_field(fieldname)
	if not df or (tipos and df.fieldtype not in tipos):
		frappe.throw(_("Ese campo no existe en {0}.").format(plural(meta.name)))
	return df


def _valor(df, value):
	"""A condition value checked against its field: Select options, numbers, a real link."""
	text = cstr(value).strip()
	if len(text) > MAX_VALUE:
		frappe.throw(_("El valor es demasiado largo."))
	if df.fieldtype == "Check":
		if text not in ("0", "1"):
			frappe.throw(_("Elige sí o no."))
		return int(text)
	if df.fieldtype in ("Int",):
		try:
			return int(text)
		except ValueError:
			frappe.throw(_("Escribe un número entero."))
	if df.fieldtype in ("Float", "Currency", "Percent"):
		try:
			return float(text)
		except ValueError:
			frappe.throw(_("Escribe un número."))
	if not text:
		frappe.throw(_("Escribe el valor de la condición."))
	if df.fieldtype == "Select":
		options = [o for o in cstr(df.options).split("\n") if o]
		if text not in options:
			frappe.throw(_("Elige uno de los valores de la lista."))
	if df.fieldtype == "Link" and _exists(df.options) and not frappe.db.exists(df.options, text):
		frappe.throw(_("No encontramos «{0}».").format(text))
	return text


def condicion_python(fieldname, value):
	"""`status == "Open"` from a validated fieldname and a literal (Assignment Rule)."""
	if not _FIELDNAME.match(cstr(fieldname)):
		frappe.throw(_("Elige un campo de la lista."))
	if isinstance(value, bool) or not isinstance(value, int | float | str):
		frappe.throw(_("El valor no es válido."))
	literal = json.dumps(value, ensure_ascii=True) if isinstance(value, str) else repr(value)
	expression = "{0} == {1}".format(fieldname, literal)
	ast.parse(expression, mode="eval")  # a single comparison, nothing else
	return expression


def leer_condicion(expression):
	"""(fieldname, value) when `expression` is one of ours (`campo == literal`), else None."""
	match = re.match(r"^\s*([a-z_][a-z0-9_]*)\s*==\s*(.+?)\s*$", cstr(expression))
	if not match:
		return None
	try:
		value = ast.literal_eval(match.group(2))
	except (ValueError, SyntaxError):
		return None
	if not isinstance(value, int | float | str):
		return None
	return match.group(1), value


def _a_quien(meta, notification, recipients):
	out = []
	for row in recipients:
		if row.receiver_by_role:
			out.append(_(row.receiver_by_role))
		field = cstr(row.receiver_by_document_field)
		if field == "owner":
			out.append("el dueño del documento")
		elif field:
			data_field, _sep, child = field.partition(",")
			if child:
				table = meta.get_field(child) if meta else None
				child_meta = frappe.get_meta(table.options) if table and _exists(table.options) else None
				out.append("{0} de cada fila".format(_label(child_meta, data_field).lower()))
			else:
				out.append(_label(meta, data_field).lower())
		if row.cc or row.bcc:
			out.append("otros correos")
	if notification.get("send_to_all_assignees"):
		out.append("las personas asignadas")
	seen = []
	for item in out:
		if item not in seen:
			seen.append(item)
	return seen


def _por_donde(notification):
	channel = CHANNELS.get(notification.channel, notification.channel or "")
	if notification.get("send_system_notification") and notification.channel != "System Notification":
		return "{0} y aviso en Muelle".format(channel)
	return channel


def _condicion_aviso(meta, notification):
	if notification.condition_type == "Filters" and notification.filters:
		try:
			filters = json.loads(notification.filters)
		except ValueError:
			return "solo con una condición"
		parts = []
		for f in filters if isinstance(filters, list) else []:
			if isinstance(f, list) and len(f) >= 3:
				field, op, value = (f[1], f[2], f[3]) if len(f) >= 4 else (f[0], f[1], f[2])
				if op in ("=", "=="):
					parts.append(frase_condicion(meta, field, value))
				else:
					parts.append("{0} {1} {2}".format(_label(meta, field), op, value))
		return "solo si " + " y ".join(parts) if parts else ""
	if notification.condition:
		return "solo cuando se cumple una condición del sistema"
	return ""


def _fila_aviso(notification, recipients=None):
	doctype = notification.document_type
	meta = frappe.get_meta(doctype) if _exists(doctype) else None
	if recipients is None:
		recipients = frappe.get_all(
			"Notification Recipient",
			filters={"parent": notification.name, "parenttype": "Notification"},
			fields=["receiver_by_document_field", "receiver_by_role", "cc", "bcc"],
		)
	label = ""
	if notification.event in ("Days Before", "Days After"):
		label = _label(meta, notification.date_changed) if notification.date_changed else ""
	elif notification.event in ("Minutes Before", "Minutes After"):
		label = _label(meta, notification.datetime_changed) if notification.get("datetime_changed") else ""
	elif notification.event == "Value Change" and notification.value_changed:
		label = _label(meta, notification.value_changed)
	dias = (
		notification.get("minutes_offset")
		if notification.event in ("Minutes Before", "Minutes After")
		else notification.days_in_advance
	)
	subject = notification.subject or notification.get("notification_title") or ""
	cuando = frase_evento(notification.event, doctype, label, dias)
	# An English subject `_()` leaves as is reads as the event sentence; the owner still sees
	# the subject (field names in words, never raw Jinja) on a second line.
	titulo, original = titulo_aviso(subject, _(subject) if subject else "", cuando)
	titulo = _texto_plantilla(meta, titulo) or cuando or notification.name
	original = _texto_plantilla(meta, original) if original and es_dueno() else None
	if original and (not asunto_legible(original) or parece_ingles(subject)):
		# «Asunto: Número has been received» says nothing; judge the raw subject too, since a
		# field label put in words («Número») would make English read as Spanish.
		original = None
	a_quien = _a_quien(meta, notification, recipients)
	return {
		"name": notification.name,
		"activo": bool(cint(notification.enabled)),
		"estandar": bool(cint(notification.is_standard)),
		"titulo": titulo[:MAX_SUBJECT],
		"asunto_original": original[:MAX_SUBJECT] if original else None,
		"cuando": cuando,
		"condicion": _condicion_aviso(meta, notification) if meta else "",
		"a_quien": lista_y(a_quien) or "Nadie todavía",
		"por_donde": _por_donde(notification),
		"documento": etiqueta(doctype) if meta else _(doctype or ""),
	}


@frappe.whitelist()
def avisos() -> dict:
	"""Every Notification in words, for Disparadores, «Avisos del sistema» (owner only)."""
	if not es_dueno():
		return {"manager": False, "motivo": _("Solo el dueño ve los avisos del sistema."), "avisos": []}
	rows = frappe.get_list(
		"Notification",
		fields=[
			"name",
			"enabled",
			"is_standard",
			"subject",
			*_titulo_propio(),
			"document_type",
			"event",
			"days_in_advance",
			"date_changed",
			"datetime_changed",
			"minutes_offset",
			"value_changed",
			"channel",
			"send_system_notification",
			"send_to_all_assignees",
			"condition",
			"condition_type",
			"filters",
		],
		order_by="enabled desc, modified desc",
		limit_page_length=200,
	)
	recipients = {}
	if rows:
		for row in frappe.get_all(
			"Notification Recipient",
			filters={"parenttype": "Notification", "parent": ["in", [r.name for r in rows]]},
			fields=["parent", "receiver_by_document_field", "receiver_by_role", "cc", "bcc"],
		):
			recipients.setdefault(row.parent, []).append(row)
	out = [_fila_aviso(row, recipients.get(row.name, [])) for row in rows if _exists(row.document_type)]
	return {"manager": True, "motivo": None, "avisos": out}


@frappe.whitelist(methods=["POST"])
def activar_aviso(name: str, activo: int | str | bool = 1) -> dict:
	"""Turn a Notification on or off. A standard one keeps its content: only `enabled` changes."""
	_dueno_o_error()
	doc = frappe.get_doc("Notification", cstr(name))
	doc.check_permission("write")
	value = 1 if cint(activo) else 0
	if _por_cambios("aviso", {"operacion": "encender" if value else "apagar", "aviso": doc.name}):
		return _fila_aviso(frappe.get_doc("Notification", doc.name))
	if doc.is_standard:
		# Frappe refuses saving an enabled standard Notification outside developer mode; the
		# switch is the one property the owner may change, so it is written alone.
		doc.db_set("enabled", value)
		from frappe.email.doctype.notification.notification import clear_notification_cache

		clear_notification_cache()
	else:
		doc.enabled = value
		doc.save()
	return _fila_aviso(frappe.get_doc("Notification", doc.name))


def _tipos(search=""):
	search = cstr(search).strip().lower()[:60]
	out = []
	names = list(PICKER_DOCTYPES)
	if search:
		found = frappe.get_all(
			"DocType",
			filters=buscar.filters(
				"DocType", ["name"], search, {"istable": 0, "issingle": 0, "is_virtual": 0}
			),
			pluck="name",
			limit=30,
		)
		names = [n for n in names if buscar.matches(search, n, etiqueta(n))] + [
			n for n in found if n not in names
		]
	for doctype in names:
		if not _exists(doctype):
			continue
		meta = frappe.get_meta(doctype)
		if meta.istable or meta.issingle or meta.is_virtual or not frappe.has_permission(doctype, "read"):
			continue
		out.append({"doctype": doctype, "label": etiqueta(doctype), "plural": plural(doctype)})
	return out[:40]


@frappe.whitelist()
def tipos(search: str = "") -> list:
	"""Documents to pick in «Nuevo aviso» / «Nueva regla» (owner only)."""
	_dueno_o_error()
	return _tipos(search)


def _roles():
	return [
		{"role": r, "label": _(r)}
		for r in frappe.get_all(
			"Role", filters={"disabled": 0, "desk_access": 1}, pluck="name", order_by="name asc"
		)
		if r not in NO_ROLES and not r.startswith("_")
	]


# Bookkeeping and integration fields a worker never picks (CFDI stamping, POS internals…).
_SKIP_PREFIXES = ("base_", "mx_", "posa_", "amended_from", "naming_series", "_")
MAX_PICKS = 30


def _campos(meta, tipos, cap=MAX_PICKS):
	"""Fields a worker would pick, most useful first: the record's title, amount, dates and status, then the list, filter, bold and required fields, then the rest; never hidden, above the caller's permission levels or internal ones."""
	from crm.api.documentos import DISPLAY

	known = DISPLAY.get(meta.name) or {}
	levels = set(meta.get_permlevel_access("read"))
	first = [*known.get("title", ()), "status"] + [
		known.get(k) for k in ("amount", "date", "due", "outstanding") if known.get(k)
	]
	usable = [
		df
		for df in meta.fields
		if df.fieldtype in tipos
		and df.label
		and not df.hidden
		and cint(df.permlevel) in levels
		and _FIELDNAME.match(df.fieldname)
		and not df.fieldname.startswith(_SKIP_PREFIXES)
	]

	def rank(df):
		if df.fieldname in first:
			return (0, first.index(df.fieldname))
		if df.in_list_view or df.in_standard_filter or df.bold or df.reqd:
			return (1, 0)
		return (2, 0)

	return sorted(usable, key=rank)[:cap]


def _campos_insertables(meta):
	return [{"fieldname": "name", "label": "Número", "fieldtype": "Data"}] + [
		{"fieldname": df.fieldname, "label": _(df.label), "fieldtype": df.fieldtype}
		for df in _campos(meta, INSERT_TYPES)
	]


def _opciones_select(df):
	if df.fieldtype != "Select":
		return []
	return [{"value": o, "label": _(o)} for o in cstr(df.options).split("\n") if o]


@frappe.whitelist()
def opciones_aviso(doctype: str) -> dict:
	"""The pickers of «Nuevo aviso» for one doctype: moments, fields, people, channels."""
	_dueno_o_error()
	meta = _doctype_valido(doctype)
	events = [
		{"value": e, "label": frase_evento(e, doctype, "…" if e == "Value Change" else "")}
		for e in EVENTS
		if e not in ("Submit", "Cancel") or meta.is_submittable
	]
	return {
		"doctype": doctype,
		"label": etiqueta(doctype),
		"articulo": con_articulo(doctype),
		"plural": plural(doctype),
		"eventos": events,
		"fechas": [
			{"fieldname": df.fieldname, "label": _(df.label)} for df in _campos(meta, {"Date", "Datetime"})
		],
		"cambios": [
			{"fieldname": df.fieldname, "label": _(df.label)}
			for df in _campos(meta, CONDITION_TYPES | {"Date"})
		],
		"condiciones": [
			{
				"fieldname": df.fieldname,
				"label": _(df.label),
				"fieldtype": df.fieldtype,
				"options": _opciones_select(df),
			}
			for df in _campos(meta, CONDITION_TYPES)
		],
		"correos": [{"fieldname": "owner", "label": "El dueño del documento"}]
		+ [
			{"fieldname": df.fieldname, "label": _(df.label)}
			for df in _campos(meta, {"Data", "Link"}, cap=500)
			if (df.fieldtype == "Data" and df.options == "Email") or df.options == "User"
		],
		"roles": _roles(),
		"canales": [{"value": c, "label": CHANNELS[c]} for c in OFFERED_CHANNELS],
		"insertables": _campos_insertables(meta),
	}


def _plantilla(meta, text, corto=False):
	"""Plain Spanish with «[Campo]» tokens → Jinja."""
	text = cstr(text).replace("{", "(").replace("}", ")")
	labels = {}
	for item in _campos_insertables(meta):
		labels.setdefault(item["label"].strip().lower(), item)
		labels.setdefault(item["fieldname"], item)

	def token(match):
		item = labels.get(match.group(1).strip().lower())
		if not item:
			return match.group(0)
		fieldname = item["fieldname"]
		fieldtype = item.get("fieldtype")
		if fieldtype in FORMATTED and not corto:
			df = meta.get_field(fieldname)
			options = cstr(df.options) if df and fieldtype == "Currency" else ""
			spec = json.dumps({"fieldtype": fieldtype, "options": options})
			return "{{ frappe.format(doc.%s, %s, doc) }}" % (fieldname, spec)
		return '{{ doc.%s or "" }}' % fieldname

	return _TOKEN.sub(token, text)


def aviso_valores(datos):
	"""A Notification's values from the pickers, every one validated: {document_type, event, channel, …, recipients: [rows]}."""
	datos = _parse(datos)
	meta = _doctype_valido(datos.get("doctype"))
	doctype = meta.name
	event = datos.get("evento")
	if event not in EVENTS:
		frappe.throw(_("Elige cuándo se manda el aviso."))
	if event in ("Submit", "Cancel") and not meta.is_submittable:
		frappe.throw(_("{0} no se confirman ni se cancelan.").format(plural(doctype).capitalize()))
	channel = datos.get("canal") or "System Notification"
	if channel not in OFFERED_CHANNELS:
		frappe.throw(_("Elige por dónde llega: correo o aviso en Muelle."))
	subject = cstr(datos.get("asunto")).strip()
	message = cstr(datos.get("mensaje")).strip()
	if not subject:
		frappe.throw(_("Escribe el título del aviso."))
	if len(subject) > MAX_SUBJECT or len(message) > MAX_TEXT:
		frappe.throw(_("El texto es demasiado largo."))

	values = {
		"document_type": doctype,
		"event": event,
		"channel": channel,
		"enabled": 1,
		"message_type": "Markdown",
		"value_changed": None,
		"date_changed": None,
		"days_in_advance": 0,
		"condition": None,
		"set_property_after_alert": None,
	}
	if event == "Value Change":
		values["value_changed"] = _campo(meta, datos.get("campo")).fieldname
	if event in ("Days Before", "Days After"):
		values["date_changed"] = _campo(meta, datos.get("campo"), {"Date", "Datetime"}).fieldname
		dias = cint(datos.get("dias"))
		if dias < 0 or dias > MAX_DAYS:
			frappe.throw(_("Elige entre 0 y {0} días.").format(MAX_DAYS))
		values["days_in_advance"] = dias

	condition = datos.get("condicion") or None
	values["condition_type"] = "Filters"
	values["filters"] = None
	if condition:
		if not isinstance(condition, dict):
			frappe.throw(_("Elige un campo de la lista."))
		df = _campo(meta, condition.get("campo"), CONDITION_TYPES)
		if cint(df.permlevel) not in meta.get_permlevel_access("read"):
			frappe.throw(_("Elige un campo de la lista."))
		value = _valor(df, condition.get("valor"))
		values["filters"] = json.dumps([[doctype, df.fieldname, "=", value]])

	who = datos.get("destinatarios") or {}
	if not isinstance(who, dict):
		frappe.throw(_("Elige a quién le llega."))
	roles = who.get("roles") or []
	if not isinstance(roles, list) or len(roles) > 20:
		frappe.throw(_("Elige a quién le llega."))
	valid_roles = {r["role"] for r in _roles()}
	recipients = []
	for role in roles:
		if role not in valid_roles:
			frappe.throw(_("Ese equipo no existe."))
		recipients.append({"receiver_by_role": role})
	if cint(who.get("dueno")):
		recipients.append({"receiver_by_document_field": "owner"})
	field = who.get("campo")
	if field and field != "owner":
		df = _campo(meta, field, {"Data", "Link"})
		if not ((df.fieldtype == "Data" and df.options == "Email") or df.options == "User"):
			frappe.throw(_("Ese campo no tiene un correo."))
		recipients.append({"receiver_by_document_field": df.fieldname})
	if not recipients:
		frappe.throw(_("Elige a quién le llega el aviso."))
	values["recipients"] = recipients

	values["subject"] = _plantilla(meta, subject, corto=True)
	if len(values["subject"]) > MAX_SUBJECT:
		frappe.throw(_("El título es demasiado largo con esos campos. Quita alguno."))
	values["message"] = _plantilla(meta, message) or values["subject"]
	if channel == "System Notification":
		# Frappe before 16.60 gives a System Notification a title and message of its own; 16.60
		# shows the subject and message.
		for key in ("notification_title", "notification_message"):
			if frappe.get_meta("Notification").has_field(key):
				values[key] = values["subject"] if key == "notification_title" else values["message"]
	return values


def a_clientes(values):
	"""True when a Notification's values mail someone outside the team: a document field holding an email address (a customer's, a supplier's), never a User link, the document's owner or a role."""
	if values.get("channel") != "Email":
		return False
	doctype = values.get("document_type")
	meta = frappe.get_meta(doctype) if _exists(doctype) else None
	for row in values.get("recipients") or ():
		field = cstr(row.get("receiver_by_document_field"))
		if not field or field == "owner":
			continue
		data_field, _sep, child = field.partition(",")
		target = meta
		if child and meta:
			table = meta.get_field(child)
			target = frappe.get_meta(table.options) if table and _exists(table.options) else None
		df = target.get_field(data_field) if target else None
		if not df or df.options != "User":
			return True
	return False


def _aviso_doc(datos):
	"""An unsaved Notification from the pickers, every value validated."""
	doc = frappe.new_doc("Notification")
	doc.update(aviso_valores(datos))
	return doc


def _titulo_propio():
	"""["notification_title"] where Notification still has that field (Frappe before 16.60)."""
	return [f for f in ("notification_title",) if frappe.get_meta("Notification").has_field(f)]


def _ultimo(doctype):
	rows = frappe.get_list(doctype, fields=["name"], order_by="modified desc", limit_page_length=1)
	return rows[0].name if rows else None


@frappe.whitelist(methods=["GET", "POST"])
def vista_previa(datos: str | dict) -> dict:
	"""The new aviso's title and message rendered against the latest record the owner can read."""
	_dueno_o_error()
	doc = _aviso_doc(datos)
	name = _ultimo(doc.document_type)
	if not name:
		return {"registro": None, "asunto": None, "mensaje": None}
	record = frappe.get_doc(doc.document_type, name)
	return {
		"registro": _titulo(record),
		"asunto": strip_html(cstr(doc.preview_subject(name))).strip(),
		"mensaje": strip_html(cstr(doc.preview_message(name))).strip(),
		"cumple": cstr(doc.preview_meets_condition(name)),
	}


def _unico(doctype, base):
	base = cstr(base).strip()[:120] or "Aviso"
	name, n = base, 2
	while frappe.db.exists(doctype, name):
		name = f"{base} ({n})"
		n += 1
	return name


def nombre_aviso(datos):
	"""The name a new aviso takes: its title in words, unique."""
	title = _TOKEN.sub(r"\1", strip_html(cstr(_parse(datos).get("asunto"))))
	return _unico("Notification", title.replace("{", "(").replace("}", ")"))


def _por_cambios(tipo, datos):
	"""An owner's write through doco's change pipeline (versioned, undoable, fenced): the first record it wrote {doctype, name}, or None where the pipeline is not installed."""
	from crm.api import cambios

	if not cambios.disponible():
		return None
	return cambios.aplicar(tipo, datos)


@frappe.whitelist(methods=["POST"])
def crear_aviso(datos: str | dict) -> dict:
	"""Create a Notification from the pickers (owner only); returns its row in words."""
	_dueno_o_error()
	frappe.has_permission("Notification", "create", throw=True)
	hecho = _por_cambios("aviso", {**_parse(datos), "operacion": "crear"})
	if hecho:
		return _fila_aviso(frappe.get_doc("Notification", hecho["name"]))
	doc = _aviso_doc(datos)
	doc.name = nombre_aviso(datos)
	doc.insert()
	return _fila_aviso(frappe.get_doc("Notification", doc.name))


@frappe.whitelist(methods=["POST"])
def editar_aviso(name: str, datos: str | dict) -> dict:
	"""Change an aviso from the pickers (owner only). A standard one is only switched on or off."""
	_dueno_o_error()
	doc = frappe.get_doc("Notification", cstr(name))
	doc.check_permission("write")
	if doc.is_standard:
		frappe.throw(_("This notice comes with the system: it can only be switched on or off."))
	hecho = _por_cambios("aviso", {**_parse(datos), "operacion": "editar", "aviso": doc.name})
	if not hecho:
		values = aviso_valores(datos)
		values.pop("enabled", None)
		doc.update(values)
		doc.save()
	return _fila_aviso(frappe.get_doc("Notification", doc.name))


@frappe.whitelist(methods=["POST"])
def borrar_aviso(name: str) -> dict:
	"""Delete an aviso (owner only); «Deshacer» in Cambios del sistema brings it back."""
	_dueno_o_error()
	doc = frappe.get_doc("Notification", cstr(name))
	doc.check_permission("delete")
	if doc.is_standard:
		frappe.throw(_("This notice comes with the system: switch it off instead of deleting it."))
	if not _por_cambios("aviso", {"operacion": "borrar", "aviso": doc.name}):
		frappe.delete_doc("Notification", doc.name)
	return {"ok": True, "mensaje": _("Notice deleted.")}


@frappe.whitelist()
def aviso(name: str) -> dict:
	"""One aviso's pickers as the owner set them, for «Editar aviso»: None for what was not built from pickers (the Desk's own conditions are shown, not edited here)."""
	_dueno_o_error()
	doc = frappe.get_doc("Notification", cstr(name))
	doc.check_permission("read")
	return {"fila": _fila_aviso(doc), "datos": datos_de_aviso(doc)}


def datos_de_aviso(doc):
	"""The pickers' values of a Notification built from them, else None."""
	if doc.is_standard or doc.condition or doc.set_property_after_alert:
		return None
	meta = frappe.get_meta(doc.document_type) if _exists(doc.document_type) else None
	if not meta:
		return None
	condicion = None
	if doc.filters:
		try:
			rows = json.loads(doc.filters)
		except ValueError:
			return None
		if len(rows) != 1 or len(rows[0]) < 4 or rows[0][2] != "=":
			return None
		condicion = {"campo": rows[0][1], "valor": rows[0][3]}
	who = {"roles": [], "dueno": 0, "campo": None}
	for row in doc.recipients:
		if row.receiver_by_role:
			who["roles"].append(row.receiver_by_role)
		elif row.receiver_by_document_field == "owner":
			who["dueno"] = 1
		elif row.receiver_by_document_field:
			who["campo"] = row.receiver_by_document_field
	campo = doc.value_changed or doc.date_changed
	return {
		"doctype": doc.document_type,
		"evento": doc.event,
		"campo": campo,
		"dias": cint(doc.days_in_advance),
		"canal": doc.channel,
		"condicion": condicion,
		"destinatarios": who,
		"asunto": a_tokens(meta, doc.subject),
		"mensaje": a_tokens(meta, doc.message),
	}


def a_tokens(meta, template):
	"""A template built by `_plantilla` back to the owner's words: `{{ doc.x }}` → «[Etiqueta]»."""
	text = _JINJA_BLOCK.sub("", cstr(template))

	def field(match):
		found = _DOC_FIELD.search(match.group(1))
		if not found:
			return "…"
		if found.group(1) == "name":
			return "[Número]"
		return "[{0}]".format(_label(meta, found.group(1)))

	return _JINJA_EXPR.sub(field, text).strip()


def _fila_regla(rule):
	doctype = rule.document_type
	meta = frappe.get_meta(doctype) if _exists(doctype) else None
	users = [row.user for row in (rule.get("users") or rule.get("weighted_users") or [])]
	condition = ""
	ours = leer_condicion(rule.assign_condition)
	if ours and meta and meta.has_field(ours[0]):
		condition = frase_condicion(meta, ours[0], ours[1])
	elif cstr(rule.assign_condition).strip() not in ("", "True", "1"):
		condition = "se cumple una condición del sistema"
	field = _label(meta, rule.field) if rule.get("field") and meta else ""
	return {
		"name": rule.name,
		"activo": not cint(rule.disabled),
		"documento": etiqueta(doctype),
		"doctype": doctype,
		"modo": rule.rule,
		"modo_texto": RULE_MODES.get(rule.rule, ""),
		"usuarios": [_person(u) for u in users],
		"frase": frase_regla(doctype, rule.rule, [_person(u) for u in users], condition, field),
	}


@frappe.whitelist()
def reglas() -> dict:
	"""Every Assignment Rule as a sentence (owner only)."""
	if not es_dueno():
		return {"manager": False, "motivo": _("Solo el dueño ve las reglas de asignación."), "reglas": []}
	names = frappe.get_list(
		"Assignment Rule", pluck="name", order_by="disabled asc, priority desc, modified desc", limit=200
	)
	out = []
	for name in names:
		rule = frappe.get_doc("Assignment Rule", name)
		if _exists(rule.document_type):
			out.append(_fila_regla(rule))
	return {"manager": True, "motivo": None, "reglas": out}


@frappe.whitelist(methods=["POST"])
def activar_regla(name: str, activo: int | str | bool = 1) -> dict:
	_dueno_o_error()
	doc = frappe.get_doc("Assignment Rule", cstr(name))
	doc.check_permission("write")
	hecho = _por_cambios("regla", {"operacion": "encender" if cint(activo) else "apagar", "regla": doc.name})
	if hecho:
		return _fila_regla(frappe.get_doc("Assignment Rule", doc.name))
	doc.disabled = 0 if cint(activo) else 1
	doc.save()
	return _fila_regla(doc)


@frappe.whitelist()
def opciones_regla(doctype: str) -> dict:
	"""The pickers of «Nueva regla»: condition fields and the fields that name a person."""
	_dueno_o_error()
	meta = _doctype_valido(doctype)
	data = opciones_aviso(doctype)
	return {
		"doctype": doctype,
		"label": etiqueta(doctype),
		"plural": plural(doctype),
		"condiciones": data["condiciones"],
		"personas": [
			{"fieldname": df.fieldname, "label": _(df.label)}
			for df in meta.fields
			if df.fieldtype == "Link" and df.options == "User" and df.label
		],
		"modos": [{"value": m, "label": RULE_MODES[m]} for m in OFFERED_MODES],
	}


def regla_valores(datos):
	"""An Assignment Rule's values from the pickers, validated → (values, sentence)."""
	datos = _parse(datos)
	meta = _doctype_valido(datos.get("doctype"))
	doctype = meta.name
	if doctype == "ToDo":
		frappe.throw(_("Los pendientes no se reparten con una regla."))
	mode = datos.get("modo")
	if mode not in OFFERED_MODES:
		frappe.throw(_("Elige cómo se reparten."))
	users = datos.get("usuarios") or []
	if not isinstance(users, list) or len(users) > 50:
		frappe.throw(_("Elige a las personas."))
	clean = []
	for user in users:
		if cstr(user) in ("Administrator", "Guest"):
			frappe.throw(_("{0} no puede recibir documentos.").format(cstr(user)))
		if not frappe.db.get_value("User", {"name": cstr(user), "enabled": 1, "user_type": "System User"}):
			frappe.throw(_("{0} no puede recibir documentos.").format(cstr(user)))
		if user not in clean:
			clean.append(user)
	field_label = ""
	values = {"document_type": doctype, "rule": mode, "priority": 0, "field": None}
	if mode == "Based on Field":
		df = _campo(meta, datos.get("campo"), {"Link"})
		if df.options != "User":
			frappe.throw(_("Ese campo no nombra a una persona."))
		values["field"] = df.fieldname
		field_label = _(df.label)
	elif not clean:
		frappe.throw(_("Elige al menos a una persona."))
	values["users"] = [{"user": user} for user in clean]

	condition = datos.get("condicion") or None
	words = ""
	if condition:
		if not isinstance(condition, dict):
			frappe.throw(_("Elige un campo de la lista."))
		df = _campo(meta, condition.get("campo"), CONDITION_TYPES)
		value = _valor(df, condition.get("valor"))
		values["assign_condition"] = condicion_python(df.fieldname, value)
		words = frase_condicion(meta, df.fieldname, value)
	else:
		values["assign_condition"] = "True"
	values["assignment_days"] = [{"day": day} for day in WEEKDAYS]
	sentence = frase_regla(doctype, mode, [_person(u) for u in clean], words, field_label)
	values["description"] = sentence
	return values, sentence


def datos_de_regla(rule):
	"""The pickers' values of an Assignment Rule built from them, else None."""
	ours = leer_condicion(rule.assign_condition)
	plain = cstr(rule.assign_condition).strip() in ("", "True", "1")
	if not ours and not plain:
		return None
	return {
		"doctype": rule.document_type,
		"modo": rule.rule,
		"usuarios": [row.user for row in rule.get("users") or []],
		"campo": rule.get("field"),
		"condicion": {"campo": ours[0], "valor": ours[1]} if ours else None,
	}


@frappe.whitelist()
def regla(name: str) -> dict:
	_dueno_o_error()
	rule = frappe.get_doc("Assignment Rule", cstr(name))
	rule.check_permission("read")
	return {"fila": _fila_regla(rule), "datos": datos_de_regla(rule)}


@frappe.whitelist(methods=["POST"])
def crear_regla(datos: str | dict) -> dict:
	"""Create an Assignment Rule from the pickers (owner only)."""
	_dueno_o_error()
	frappe.has_permission("Assignment Rule", "create", throw=True)
	hecho = _por_cambios("regla", {**_parse(datos), "operacion": "crear"})
	if hecho:
		return _fila_regla(frappe.get_doc("Assignment Rule", hecho["name"]))
	values, sentence = regla_valores(datos)
	doc = frappe.new_doc("Assignment Rule")
	doc.update(values)
	doc.name = _unico("Assignment Rule", sentence[:120])
	doc.insert()
	return _fila_regla(doc)


@frappe.whitelist(methods=["POST"])
def editar_regla(name: str, datos: str | dict) -> dict:
	"""Change an Assignment Rule from the pickers (owner only)."""
	_dueno_o_error()
	doc = frappe.get_doc("Assignment Rule", cstr(name))
	doc.check_permission("write")
	if not _por_cambios("regla", {**_parse(datos), "operacion": "editar", "regla": doc.name}):
		values, _sentence = regla_valores(datos)
		doc.update(values)
		doc.save()
	return _fila_regla(frappe.get_doc("Assignment Rule", doc.name))


def _titulo(doc):
	"""The record as a worker names it: party or title, never the ID when avoidable."""
	from crm.api.documentos import DISPLAY

	meta = doc.meta
	fields = list((DISPLAY.get(doc.doctype) or {}).get("title", ()))
	if meta.title_field and meta.title_field != "name":
		fields.append(meta.title_field)
	fields += [
		"customer_name",
		"supplier_name",
		"party_name",
		"employee_name",
		"pay_to_recd_from",
		"title",
		"subject",
		"full_name",
		"lead_name",
	]
	for field in fields:
		if meta.has_field(field) or field == meta.title_field:
			value = cstr(doc.get(field)).strip()
			if value and not _MACHINE_ID.match(value) and value != doc.name:
				return value[:140]
	return "{0} {1}".format(etiqueta(doc.doctype), doc.name)


def _activo_de(doctype, name):
	rows = frappe.get_all(
		"Auto Repeat",
		filters={"reference_doctype": doctype, "reference_document": name},
		fields=["name", "frequency", "next_schedule_date", "start_date", "end_date", "disabled", "status"],
		order_by="disabled asc, modified desc",
		limit=1,
	)
	return rows[0] if rows else None


def _fila_repeticion(row):
	return {
		"name": row.name,
		"frecuencia": row.frequency,
		"frecuencia_texto": FREQUENCIES.get(row.frequency, row.frequency),
		"siguiente": cstr(row.next_schedule_date) or None,
		"inicio": cstr(row.start_date) or None,
		"fin": cstr(row.end_date) or None,
		"activo": not cint(row.disabled) and row.status == "Active",
		"estado": {"Active": "Activa", "Disabled": "Apagada", "Completed": "Terminada"}.get(
			row.status, row.status
		),
	}


def motivo_repetir(doc):
	"""None when the caller may repeat this record, else the reason in words."""
	meta = doc.meta
	if not _exists("Auto Repeat"):
		return _("Este sistema no puede repetir documentos.")
	if not meta.allow_auto_repeat:
		return _("{0} todavía no se pueden repetir. El dueño puede permitirlo.").format(
			plural(doc.doctype).capitalize()
		)
	if not frappe.has_permission("Auto Repeat", "create"):
		return _("Tu usuario no puede programar repeticiones. Pídelo al encargado.")
	if meta.is_submittable and cint(doc.docstatus) != 1:
		if cint(doc.docstatus) == 2:
			return _("Un documento cancelado no se repite.")
		femenino = (KINDS.get(doc.doctype) or ("", "m"))[1] == "f"
		return (
			_("Confirma {0} antes de repetirla.") if femenino else _("Confirma {0} antes de repetirlo.")
		).format(con_articulo(doc.doctype, False))
	# frappe.has_permission does not msgprint a denial; Document.has_permission does.
	if not frappe.has_permission(doc.doctype, "write", doc=doc):
		return _("Tu usuario no puede cambiar este documento.")
	return None


def accion_repetir(doc):
	"""(allowed, reason) for the record's «Repetir cada…» tool (documentos `_actions`)."""
	reason = motivo_repetir(doc)
	return reason is None, reason


@frappe.whitelist()
def repeticion(doctype: str, name: str) -> dict:
	"""The record's repetition (if any) and whether the caller may set one."""
	if not _exists(doctype):
		frappe.throw(_("Ese tipo de documento no existe."))
	doc = frappe.get_doc(doctype, name)
	doc.check_permission("read")
	current = _activo_de(doctype, doc.name) if _exists("Auto Repeat") else None
	reason = motivo_repetir(doc)
	return {
		"titulo": _titulo(doc),
		"articulo": con_articulo(doctype, False),
		"plural": plural(doctype),
		"documento": etiqueta(doctype),
		"actual": _fila_repeticion(current) if current and not cint(current.disabled) else None,
		"permitido": reason is None,
		"motivo": reason,
		"puede_permitir": bool(
			es_dueno() and not doc.meta.allow_auto_repeat and not doc.meta.custom and _exists("Auto Repeat")
		),
		"frecuencias": [{"value": k, "label": v} for k, v in FREQUENCIES.items()],
		"puede_quitar": bool(current and frappe.has_permission("Auto Repeat", "write", current.name)),
	}


def repeticion_valores(doc, frecuencia, inicio=None, fin=None, notificar=0):
	"""An Auto Repeat's values for `doc`, validated as the caller."""
	reason = motivo_repetir(doc)
	if reason:
		frappe.throw(reason, frappe.PermissionError)
	if frecuencia not in FREQUENCIES:
		frappe.throw(_("Elige cada cuánto se repite."))
	start = getdate(inicio) if inicio else getdate(today())
	if start < getdate(today()):
		frappe.throw(_("La repetición no puede empezar antes de hoy."))
	end = getdate(fin) if fin else None
	if end and (end <= start or end == getdate(today())):
		frappe.throw(_("La fecha de fin debe ser después del inicio."))
	values = {
		"reference_doctype": doc.doctype,
		"reference_document": doc.name,
		"frequency": frecuencia,
		"start_date": str(start),
		"end_date": str(end) if end else None,
		"submit_on_creation": 0,
		"notify_by_email": 0,
	}
	if cint(notificar):
		email = frappe.db.get_value("User", frappe.session.user, "email")
		if not email:
			frappe.throw(_("Tu usuario no tiene correo para avisarte."))
		values.update(
			{
				"notify_by_email": 1,
				"recipients": email,
				"subject": "{0}: {1}".format(etiqueta(doc.doctype), _titulo(doc))[:140],
				"message": _("Se creó una copia nueva de {0}.").format(con_articulo(doc.doctype, False)),
			}
		)
	return values


@frappe.whitelist(methods=["POST"])
def repetir(
	doctype: str,
	name: str,
	frecuencia: str,
	inicio: str | None = None,
	fin: str | None = None,
	notificar: int | str | bool = 0,
) -> dict:
	"""Repeat a record as the caller."""
	if not _exists(doctype):
		frappe.throw(_("Ese tipo de documento no existe."))
	doc = frappe.get_doc(doctype, name)
	doc.check_permission("read")
	current = _activo_de(doctype, doc.name)
	if current and not cint(current.disabled):
		frappe.throw(_("Este documento ya se repite. Quita la repetición antes de poner otra."))
	values = repeticion_valores(doc, frecuencia, inicio, fin, notificar)
	if es_dueno() and _por_cambios(
		"repeticion",
		{
			"operacion": "crear",
			"doctype": doctype,
			"documento": doc.name,
			"frecuencia": frecuencia,
			"inicio": inicio,
			"fin": fin,
			"notificar": cint(notificar),
		},
	):
		return repeticion(doctype, doc.name)
	auto = frappe.new_doc("Auto Repeat")
	auto.update(values)
	auto.insert()
	return repeticion(doctype, doc.name)


@frappe.whitelist(methods=["POST"])
def editar_repeticion(name: str, frecuencia: str, fin: str | None = None) -> dict:
	"""Change how often a repetition repeats and until when."""
	auto = frappe.get_doc("Auto Repeat", cstr(name))
	auto.check_permission("write")
	if frecuencia not in FREQUENCIES:
		frappe.throw(_("Elige cada cuánto se repite."))
	end = getdate(fin) if fin else None
	if end and end <= getdate(auto.start_date):
		frappe.throw(_("La fecha de fin debe ser después del inicio."))
	if not (
		es_dueno()
		and _por_cambios(
			"repeticion",
			{"operacion": "editar", "repeticion": auto.name, "frecuencia": frecuencia, "fin": fin},
		)
	):
		auto.frequency = frecuencia
		auto.end_date = end
		auto.submit_on_creation = 0
		auto.save()
	row = frappe.get_all(
		"Auto Repeat",
		filters={"name": auto.name},
		fields=["name", "frequency", "next_schedule_date", "start_date", "end_date", "disabled", "status"],
	)[0]
	return _fila_repeticion(row)


@frappe.whitelist(methods=["POST"])
def quitar_repeticion(name: str) -> dict:
	"""Stop a repetition (disable; the history stays)."""
	auto = frappe.get_doc("Auto Repeat", cstr(name))
	auto.check_permission("write")
	if not (es_dueno() and _por_cambios("repeticion", {"operacion": "apagar", "repeticion": auto.name})):
		auto.disabled = 1
		auto.save()
	return {"ok": True, "mensaje": _("Ya no se repite.")}


@frappe.whitelist()
def repeticiones() -> dict:
	"""«Repeticiones»: every repetition the caller can read, titled by the record's party."""
	if not _exists("Auto Repeat") or not frappe.has_permission("Auto Repeat", "read"):
		return {
			"puede_ver": False,
			"motivo": _("Tu usuario no ve las repeticiones. Pídelo al encargado."),
			"filas": [],
		}
	rows = frappe.get_list(
		"Auto Repeat",
		fields=[
			"name",
			"reference_doctype",
			"reference_document",
			"frequency",
			"next_schedule_date",
			"start_date",
			"end_date",
			"disabled",
			"status",
		],
		order_by="disabled asc, next_schedule_date asc",
		limit_page_length=200,
	)
	out = []
	for row in rows:
		if not _exists(row.reference_doctype) or not frappe.db.exists(
			row.reference_doctype, row.reference_document
		):
			continue
		if not frappe.has_permission(row.reference_doctype, "read", row.reference_document):
			continue
		ref = frappe.get_doc(row.reference_doctype, row.reference_document)
		item = _fila_repeticion(row)
		item.update(
			{
				"doctype": row.reference_doctype,
				"documento": row.reference_document,
				"tipo": etiqueta(row.reference_doctype),
				"titulo": _titulo(ref),
			}
		)
		out.append(item)
	return {"puede_ver": True, "motivo": None, "filas": out}


@frappe.whitelist(methods=["POST"])
def permitir_repeticion(doctype: str) -> dict:
	"""Owner only: let a doctype repeat, as Customize Form does (Property Setter `allow_auto_repeat` + the `auto_repeat` link field the records need)."""
	_dueno_o_error()
	frappe.has_permission("Property Setter", "create", throw=True)
	meta = _doctype_valido(doctype)
	if meta.custom:
		frappe.throw(_("Este tipo de documento se cambia desde su propia definición."))
	from frappe.custom.doctype.customize_form.customize_form import core_doctypes_list

	if doctype in core_doctypes_list:
		frappe.throw(_("Este tipo de documento no se puede repetir."))
	if not meta.allow_auto_repeat and _por_cambios(
		"repeticion", {"operacion": "permitir", "doctype": doctype}
	):
		frappe.clear_cache(doctype=doctype)
	elif not meta.allow_auto_repeat:
		from frappe.custom.doctype.custom_field.custom_field import create_custom_field
		from frappe.custom.doctype.property_setter.property_setter import delete_property_setter

		delete_property_setter(doctype, "allow_auto_repeat")
		frappe.make_property_setter(
			{
				"doctype": doctype,
				"doctype_or_field": "DocType",
				"property": "allow_auto_repeat",
				"value": "1",
				"property_type": "Check",
			},
			is_system_generated=False,
		)
		if not meta.has_field("auto_repeat"):
			create_custom_field(
				doctype,
				{
					"fieldname": "auto_repeat",
					"label": "Auto Repeat",
					"fieldtype": "Link",
					"options": "Auto Repeat",
					"insert_after": meta.fields[-1].fieldname if meta.fields else None,
					"read_only": 1,
					"no_copy": 1,
					"print_hide": 1,
				},
			)
		frappe.clear_cache(doctype=doctype)
	return {"ok": True, "mensaje": _("Listo: {0} ya se pueden repetir.").format(plural(doctype))}


def ruta(doctype, name):
	"""The shell record for a workflow row (documentos generic floor; the lead mounts the bar there)."""
	return "/crm/documentos/tipo/{0}/{1}".format(quote(cstr(doctype), safe=""), quote(cstr(name), safe=""))


def _workflow(doctype):
	from frappe.model.workflow import get_workflow_name

	name = get_workflow_name(doctype)
	return frappe.get_cached_doc("Workflow", name) if name else None


def _mis_transiciones(doc, workflow=None):
	from frappe.model.workflow import get_transitions, has_approval_access

	try:
		rows = get_transitions(doc, workflow, raise_exception=True)
	except Exception:
		frappe.clear_last_message()
		return []
	user = frappe.session.user
	return [t for t in rows if has_approval_access(user, doc, t)]


_APRUEBA = re.compile(r"aprob|approve|autoriz|acept|confirm|resolver", re.I)
_RECHAZA = re.compile(r"rechaz|reject|cancel|deneg|sin procede", re.I)


def tono(accion):
	if _APRUEBA.search(cstr(accion)):
		return "filled"
	if _RECHAZA.search(cstr(accion)):
		return "danger"
	return "tonal"


def _acciones(transitions):
	out, seen = [], set()
	for t in transitions:
		if t.action in seen:
			continue
		seen.add(t.action)
		out.append(
			{
				"accion": t.action,
				"label": _(t.action),
				"siguiente": _(t.next_state),
				"a": t.next_state,
				"tono": tono(t.action),
			}
		)
	if out and not any(a["tono"] == "filled" for a in out):
		out[0]["tono"] = "filled"
	return out


def _detalle(doc, state):
	from crm.api.documentos import DISPLAY

	parts = [etiqueta(doc.doctype), _(state)]
	amount_field = (DISPLAY.get(doc.doctype) or {}).get("amount")
	if amount_field and doc.get(amount_field):
		from frappe.utils import fmt_money

		parts.append(fmt_money(doc.get(amount_field), currency=doc.get("currency")))
	return " · ".join(p for p in parts if p)


def _decide_quien(workflow, state):
	roles = sorted({t.allowed for t in workflow.transitions if t.state == state})
	return lista_y([_(r) for r in roles])


def flujo_aprobaciones(view="decide", limit=20):
	"""Provider for doco's Pendientes (hook `doco_approval_sources`): open Workflow Actions."""
	if view not in ("decide", "waiting") or not _exists("Workflow Action"):
		return None
	active = frappe.get_all("Workflow", filters={"is_active": 1}, fields=["name", "document_type"])
	active = [w for w in active if w.document_type not in PROPIOS and _exists(w.document_type)]
	if not active:
		return None
	user = frappe.session.user
	roles = set(frappe.get_roles())
	doctypes = [w.document_type for w in active]
	if view == "decide":
		allowed = frappe.get_all(
			"Workflow Transition",
			filters={"parent": ["in", [w.name for w in active]], "allowed": ["in", list(roles)]},
			pluck="parent",
			limit=1,
		)
		if not allowed:
			return None
	answer = {
		"key": "flujos",
		"label": _("Documentos"),
		"where": _("Documentos"),
		"count": 0,
		"capped": False,
		"rows": [],
	}
	limit = max(cint(limit), 0)
	if not limit:
		return answer
	cap = 100
	if view == "decide":
		actions = frappe.get_list(
			"Workflow Action",
			filters={"status": "Open", "reference_doctype": ["in", doctypes]},
			fields=["name", "reference_doctype", "reference_name", "workflow_state", "creation"],
			order_by="creation asc",
			limit_page_length=cap + 1,
		)
	else:
		actions = frappe.get_all(
			"Workflow Action",
			filters={"status": "Open", "reference_doctype": ["in", doctypes]},
			fields=["name", "reference_doctype", "reference_name", "workflow_state", "creation"],
			order_by="creation asc",
			limit_page_length=500,
		)
	rows, seen = [], set()
	for action in actions:
		key = (action.reference_doctype, action.reference_name)
		if key in seen or not frappe.db.exists(*key):
			continue
		seen.add(key)
		doc = frappe.get_doc(*key)
		if view == "waiting" and doc.owner != user:
			continue
		if not doc.has_permission("read"):
			if view == "decide":
				rows.append(
					{
						"doctype": key[0],
						"name": key[1],
						"title": etiqueta(key[0]),
						"url": None,
						"state": "pending",
						"guard": {
							"code": "no_access",
							"message": _("Tu usuario ya no puede abrir este documento."),
							"actions": [],
						},
					}
				)
			continue
		workflow = _workflow(doc.doctype)
		if not workflow:
			continue
		state = doc.get(workflow.workflow_state_field)
		resolved = state != action.workflow_state
		if view == "decide":
			mine = _mis_transiciones(doc, workflow)
			if not mine and not resolved:
				continue
			detail = _detalle(doc, state)
			if mine and not resolved:
				acciones = acciones_texto([a["label"] for a in _acciones(mine)])
				detail = " · ".join(x for x in (detail, acciones) if x)
		else:
			if resolved or _mis_transiciones(doc, workflow):
				continue
			detail = _detalle(doc, state)
		row = {
			"doctype": doc.doctype,
			"name": doc.name,
			"title": _titulo(doc),
			"detail": detail,
			"requested_by": doc.modified_by if doc.modified_by not in ("Administrator", "Guest") else None,
			"requested_at": action.creation,
			"decider": _decide_quien(workflow, state) if view == "waiting" else None,
			"url": ruta(doc.doctype, doc.name),
			"state": "resolved" if resolved else "pending",
			"guard": None,
		}
		if view == "decide" and mine and not resolved:
			# decided in place (contract v2 of doco's deck): the caller's transitions as its options;
			# the id carries the state, so a card shown in another state is another card
			row["id"] = _tarjeta_id(doc, state)
			row["card"] = _tarjeta(doc, workflow, state, mine)
			row["act"] = True
		rows.append(row)
		if len(rows) >= cap:
			break
	answer.update({"count": min(len(rows), cap), "capped": len(actions) > cap, "rows": rows[:limit]})
	return answer


# a document type's module → the round's area its card belongs to (doco assistant/ronda/areas.py)
AREA_MODULO = {
	"Accounts": "dinero",
	"Buying": "inventario",
	"Stock": "inventario",
	"Selling": "ventas",
	"FCRM": "ventas",
	"CRM": "ventas",
	"HR": "personal",
	"Payroll": "personal",
}
MAX_OPCIONES = 6


def _opciones(mine):
	"""(option key, transition) per action the caller may take: «aprobar» for the first that approves, «rechazar» for the first that refuses (the deck's right and left), the rest keyed by their action's own name, so a key never lands on another action."""
	out, taken = [], set()
	for accion in _acciones(mine)[:MAX_OPCIONES]:
		t = next(t for t in mine if t.action == accion["accion"])
		key = _clave_accion(t.action)
		if _APRUEBA.search(cstr(t.action)) and "aprobar" not in taken:
			key = "aprobar"
		elif _RECHAZA.search(cstr(t.action)) and "rechazar" not in taken:
			key = "rechazar"
		taken.add(key)
		out.append((key, t, accion["label"]))
	return out


def _clave_accion(accion):
	"""«t» and a short digest of the action's name: a deck option key (a-z, 0-9, ≤ 20)."""
	import hashlib

	return "t" + hashlib.sha256(cstr(accion).encode()).hexdigest()[:10]


def _estado_id(state):
	import hashlib

	return hashlib.sha256(cstr(state).encode()).hexdigest()[:12]


def _tarjeta_id(doc, state):
	"""«flujos:<doctype>:<name>:<state digest>» (doco pendientes/tarjeta.card_id)."""
	safe = " -_.@+()#/"
	return ":".join(
		("flujos", quote(doc.doctype, safe=safe), quote(cstr(doc.name), safe=safe), _estado_id(state))
	)


def _tarjeta(doc, workflow, state, mine):
	from crm.api.documentos import DISPLAY

	estados = {s.state: cstr(s.doc_status or "0") for s in workflow.states}
	amount_field = (DISPLAY.get(doc.doctype) or {}).get("amount")
	amount = doc.get(amount_field) if amount_field else None
	options = []
	for key, t, label in _opciones(mine):
		# a transition into a confirmed or cancelled state submits or cancels the document
		effect = "submit" if estados.get(t.next_state, "0") in ("1", "2") else "write"
		options.append(
			{
				"key": key,
				"label": label[:60],
				"recommended": False,
				"effect": effect,
				"money": bool(amount) and effect == "submit",
				"needs": None,
				"undo": False,
			}
		)
	meta = frappe.get_meta(doc.doctype)
	party = next(
		(doc.get(f) for f in _PARTES if meta.has_field(f) and doc.get(f)),
		None,
	)
	return {
		"kind": "flujo",
		"area": AREA_MODULO.get(meta.module, "operacion"),
		"hero": {"initials": _iniciales(party or etiqueta(doc.doctype))},
		"amount": float(amount) if amount else None,
		"currency": doc.get("currency") or None,
		"chips": [x for x in (etiqueta(doc.doctype), _(state) if state else None, party) if x],
		"options": options,
		"snapshot_hash": _huella(doc, state, mine),
	}


_PARTES = ("customer_name", "supplier_name", "employee_name", "party_name")


def _iniciales(name):
	words = [w for w in cstr(name).split() if w[:1].isalpha()]
	return "".join(w[0].upper() for w in words[:2])


def _huella(doc, state, mine):
	import hashlib

	blob = json.dumps(
		[doc.doctype, doc.name, cstr(doc.modified), state, [t.action for t in mine]], default=str
	)
	return hashlib.sha256(blob.encode()).hexdigest()[:32]


def flujo_act(ref, option, changes, note, request_id):
	"""The deck's tap on a workflow card: the action behind the option, through `_aplicar` as the caller (Frappe's own transition and self-approval rules)."""
	doc = frappe.get_doc(ref.doctype, ref.name)
	doc.check_permission("read")
	workflow = _workflow(doc.doctype)
	if not workflow or doc.doctype in PROPIOS:
		frappe.throw(_("Este documento no pasa por aprobación."))
	state = doc.get(workflow.workflow_state_field)
	if getattr(ref, "pid", None) != _estado_id(state):
		# the card was shown in another state: its options were that state's
		frappe.throw(_("This document changed state; open the card again."))
	opcion = next(
		(t for key, t, _label in _opciones(_mis_transiciones(doc, workflow)) if key == option), None
	)
	if not opcion:
		frappe.throw(_("You can no longer do that on this document."))
	doc, workflow = _aplicar(doc.doctype, doc.name, opcion.action, desde=cstr(state))
	return {"receipt": _listo(doc.get(workflow.workflow_state_field))}


flujo_aprobaciones.label = "Documentos por aprobar"
flujo_aprobaciones.key = "flujos"
flujo_aprobaciones.act = flujo_act


def _barra(doc, workflow):
	"""The record's workflow bar: the state in words and as stored (`clave`), the caller's actions («Aprobar» first) and who decides when they have none."""
	state = doc.get(workflow.workflow_state_field)
	bar = {"flujo": workflow.name, "estado": _(state) if state else None, "clave": state or None}
	if doc.doctype in PROPIOS:
		return {**bar, "acciones": [], "motivo": _("Esto se decide en {0}.").format(PROPIOS[doc.doctype])}
	mine = _mis_transiciones(doc, workflow)
	acciones = _acciones(mine)
	if acciones:
		confirman, siguen = _despues(doc, workflow)
		for a in acciones:
			a["confirma"] = a["a"] in confirman
			a["sigue"] = a["a"] in siguen
			# when nothing follows for the caller, the line the answer's bar will show
			a["motivo"] = None if a["sigue"] else _lo_decide(workflow, a["a"])
	reason = _lo_decide(workflow, state) if not mine and state else None
	return {**bar, "acciones": acciones, "motivo": reason}


def _lo_decide(workflow, state):
	who = _decide_quien(workflow, state)
	return _("Lo decide: {0}.").format(who) if who else None


def _despues(doc, workflow):
	"""Before a step's answer: the states that confirm or cancel the document (it posts, and may stamp or send) and those that offer the caller another action (by role; a condition is only known after the step)."""
	from frappe.model.workflow import has_approval_access

	now = cstr(doc.docstatus or 0)
	confirman = {s.state for s in workflow.states if cstr(s.doc_status or "0") != now}
	roles, user = set(frappe.get_roles()), frappe.session.user
	siguen = {
		t.state for t in workflow.transitions if t.allowed in roles and has_approval_access(user, doc, t)
	}
	return confirman, siguen


@frappe.whitelist()
def transiciones(doctype: str, name: str) -> dict:
	"""The record's workflow: state in words and the caller's actions («Aprobar» first)."""
	if not _exists(doctype):
		frappe.throw(_("Ese tipo de documento no existe."))
	doc = frappe.get_doc(doctype, name)
	doc.check_permission("read")
	workflow = _workflow(doctype)
	if not workflow:
		return {"flujo": None, "estado": None, "clave": None, "acciones": [], "motivo": None}
	return _barra(doc, workflow)


def _listo(state):
	return _("Listo: quedó en «{0}».").format(_(state)) if state else _("Listo.")


def _aplicar(doctype, name, accion, desde=None):
	"""One workflow step as the caller on the locked row: refused when the state is no longer `desde` (nothing advances twice) or the action is not the caller's; the document as the step left it."""
	from frappe.model.workflow import apply_workflow

	if not _exists(doctype):
		frappe.throw(_("Ese tipo de documento no existe."))
	if doctype in PROPIOS:
		frappe.throw(_("Esto se decide en {0}.").format(PROPIOS[doctype]), frappe.PermissionError)
	doc = frappe.get_doc(doctype, name, for_update=True)
	doc.check_permission("read")
	workflow = _workflow(doctype)
	if not workflow:
		frappe.throw(_("Este documento no pasa por aprobación."))
	state = cstr(doc.get(workflow.workflow_state_field))
	if desde is not None and state != cstr(desde):
		frappe.throw(
			_("This document already moved to «{0}».").format(_(state)), frappe.TimestampMismatchError
		)
	if accion not in {t.action for t in _mis_transiciones(doc, workflow)}:
		frappe.throw(_("Ya no puedes hacer «{0}» en este documento.").format(_(cstr(accion))))
	apply_workflow(doc, accion)
	return frappe.get_doc(doctype, name), workflow


PASO_SEG = 3600


def _eco(doc, workflow):
	"""The new bar and the record's changed parts for a step's answer; when building them fails, none (the page reads them) and the step stands."""
	from crm.api.documentos import record_parts

	said = len(frappe.local.message_log)
	try:
		return {"barra": _barra(doc, workflow), "registro": record_parts(doc)}
	except Exception as e:
		if frappe.db.is_deadlocked(e):
			raise  # the database rolled the step back with it
		del frappe.local.message_log[said:]
		frappe.log_error(title="crm: aplicar_transicion sin eco")
		return {"barra": None, "registro": None}


def _clave_paso(doctype, name, accion, request_id):
	import hashlib

	if not request_id:
		return None
	blob = json.dumps([doctype, name, accion, cstr(request_id)[:80]])
	return "crm:transicion:" + hashlib.sha256(blob.encode()).hexdigest()[:32]


@frappe.whitelist(methods=["POST"])
def aplicar_transicion(
	doctype: str, name: str, accion: str, desde: str | None = None, request_id: str | None = None
) -> dict:
	"""Apply one workflow action as the caller: the same `request_id` gets its first answer again, a state no longer `desde` is refused, and the answer carries the new bar and what the step changed on the record."""
	key = _clave_paso(doctype, name, accion, request_id)
	if key:
		answered = frappe.cache.get_value(key, user=frappe.session.user)
		if answered:
			return answered
	doc, workflow = _aplicar(doctype, name, accion, desde)
	state = doc.get(workflow.workflow_state_field)
	answer = {"estado": _(state) if state else None, "mensaje": _listo(state), **_eco(doc, workflow)}
	if key:
		user = frappe.session.user
		# kept once the step is committed: a step rolled back answers nothing again
		frappe.db.after_commit.add(
			lambda: frappe.cache.set_value(key, answer, user=user, expires_in_sec=PASO_SEG)
		)
	return answer


DOCSTATUS = {"borrador": "0", "confirmado": "1", "cancelado": "2"}
DOCSTATUS_WORDS = {"0": "borrador", "1": "confirmado", "2": "cancelado"}
MAX_STATES = 12
MAX_TRANSITIONS = 30
STATE_FIELD = "workflow_state"
_NAME_TEXT = re.compile(r"^[^\n<>{}\[\]]{1,60}$")


def _nombre_simple(value, what):
	text = " ".join(cstr(value).split())
	if not _NAME_TEXT.match(text):
		frappe.throw(_("Write the name of {0} (up to 60 letters, no symbols).").format(what))
	return text


def _rol_valido(role, what):
	role = cstr(role).strip()
	if not role or role in NO_ROLES or not frappe.db.exists("Role", role):
		frappe.throw(_("Choose which role {0}.").format(what))
	return role


def condicion_doc(fieldname, value):
	"""`doc.status == "Open"` for a workflow transition (evaluated with the document as `doc`)."""
	return "doc." + condicion_python(fieldname, value)


def leer_condicion_doc(expression):
	text = cstr(expression).strip()
	return leer_condicion(text[4:]) if text.startswith("doc.") else None


@frappe.whitelist()
def opciones_aprobacion(doctype: str) -> dict:
	"""The pickers of the Aprobaciones designer for one doctype, and its current workflow as the designer's values (None when it has none or one not built from pickers)."""
	_dueno_o_error()
	meta = _doctype_valido(doctype)
	current = _workflow(doctype)
	return {
		"doctype": doctype,
		"label": etiqueta(doctype),
		"plural": plural(doctype),
		"confirmable": bool(meta.is_submittable),
		"roles": _roles(),
		"condiciones": opciones_aviso(doctype)["condiciones"],
		"flujo": current.name if current else None,
		"datos": datos_de_aprobacion(current) if current else None,
		"propio": doctype in PROPIOS,
	}


def datos_de_aprobacion(workflow):
	transitions = []
	for t in workflow.transitions:
		cond = None
		if cstr(t.condition).strip():
			cond = leer_condicion_doc(t.condition)
			if not cond:
				return None
			cond = {"campo": cond[0], "valor": cond[1]}
		transitions.append(
			{
				"de": t.state,
				"accion": t.action,
				"a": t.next_state,
				"rol": t.allowed,
				"condicion": cond,
				"propio": cint(t.allow_self_approval),
			}
		)
	return {
		"doctype": workflow.document_type,
		"nombre": workflow.workflow_name,
		"activo": cint(workflow.is_active),
		"estados": [
			{
				"nombre": s.state,
				"documento": DOCSTATUS_WORDS.get(cstr(s.doc_status), "borrador"),
				"edita": s.allow_edit,
			}
			for s in workflow.states
		],
		"transiciones": transitions,
	}


def aprobacion_valores(datos):
	"""A Workflow's values from the designer, validated → (values, new states, new actions)."""
	datos = _parse(datos)
	meta = _doctype_valido(datos.get("doctype"))
	doctype = meta.name
	if doctype in PROPIOS:
		frappe.throw(_("Esto se decide en {0}.").format(PROPIOS[doctype]))
	states = datos.get("estados") or []
	transitions = datos.get("transiciones") or []
	if not isinstance(states, list) or not 2 <= len(states) <= MAX_STATES:
		frappe.throw(_("An approval workflow has 2 to {0} states.").format(MAX_STATES))
	if not isinstance(transitions, list) or not 1 <= len(transitions) <= MAX_TRANSITIONS:
		frappe.throw(_("Add at least one step (from one state to another)."))
	rows, names = [], []
	for state in states:
		if not isinstance(state, dict):
			frappe.throw(_("Choose each state from the list."))
		name = _nombre_simple(state.get("nombre"), _("each state"))
		if name in names:
			frappe.throw(_("The state «{0}» is there twice.").format(name))
		docstatus = DOCSTATUS.get(cstr(state.get("documento") or "borrador").lower())
		if docstatus is None:
			frappe.throw(
				_("Choose whether in «{0}» the document is a draft, submitted or cancelled.").format(name)
			)
		if docstatus != "0" and not meta.is_submittable:
			frappe.throw(
				_("{0} are not submitted: all their states are drafts.").format(plural(doctype).capitalize())
			)
		names.append(name)
		rows.append(
			{
				"state": name,
				"doc_status": docstatus,
				"allow_edit": _rol_valido(
					state.get("edita"), _("changes the document in «{0}»").format(name)
				),
			}
		)
	steps, actions = [], []
	for t in transitions:
		if not isinstance(t, dict):
			frappe.throw(_("Choose each step from the list."))
		source, target = cstr(t.get("de")), cstr(t.get("a"))
		if source not in names or target not in names:
			frappe.throw(_("Each step goes from one state of the workflow to another."))
		action = _nombre_simple(t.get("accion"), _("the action of each step"))
		step = {
			"state": source,
			"action": action,
			"next_state": target,
			"allowed": _rol_valido(t.get("rol"), _("does «{0}»").format(action)),
			"allow_self_approval": 1 if cint(t.get("propio", 1)) else 0,
			"condition": None,
		}
		cond = t.get("condicion")
		if cond:
			if not isinstance(cond, dict):
				frappe.throw(_("Elige un campo de la lista."))
			df = _campo(meta, cond.get("campo"), CONDITION_TYPES)
			step["condition"] = condicion_doc(df.fieldname, _valor(df, cond.get("valor")))
		actions.append(action)
		steps.append(step)
	title = _nombre_simple(
		datos.get("nombre") or _("Approval of {0}").format(plural(doctype)), _("the workflow")
	)
	values = {
		"workflow_name": title,
		"document_type": doctype,
		"is_active": 1 if cint(datos.get("activo", 1)) else 0,
		"workflow_state_field": STATE_FIELD,
		"send_email_alert": 0,
		"override_status": 0,
		"states": rows,
		"transitions": steps,
	}
	new_states = [n for n in names if not frappe.db.exists("Workflow State", n)]
	new_actions = [a for a in dict.fromkeys(actions) if not frappe.db.exists("Workflow Action Master", a)]
	return values, new_states, new_actions


def vista_aprobacion(values):
	"""What a workflow would do, read before it exists: per role, the steps it may take, and how many existing documents would take a state when it is saved (Frappe gives every document with no state the first state of its docstatus)."""
	doctype = values["document_type"]
	by_role = {}
	for t in values["transitions"]:
		by_role.setdefault(t["allowed"], []).append(
			"{0} ({1} → {2})".format(t["action"], t["state"], t["next_state"])
			+ (" si se cumple una condición" if t.get("condition") else "")
		)
	meta = frappe.get_meta(doctype)
	has_field = bool(meta.get_field(values.get("workflow_state_field") or STATE_FIELD))
	first = {}
	for s in values["states"]:
		first.setdefault(s["doc_status"], s["state"])
	docs = []
	for docstatus, state in first.items():
		filters = {"docstatus": cint(docstatus)}
		if has_field:
			filters[values.get("workflow_state_field") or STATE_FIELD] = ["is", "not set"]
		n = len(frappe.get_list(doctype, filters=filters, pluck="name", limit_page_length=5001))
		if n:
			docs.append(
				{
					"estado": state,
					"documentos": n,
					"texto": "{0}{1} {2} quedarían en «{3}»".format(
						n, "+" if n > 5000 else "", plural(doctype), state
					),
				}
			)
	return {
		"por_rol": [{"rol": _(r), "pasos": pasos} for r, pasos in by_role.items()],
		"documentos": docs,
	}


@frappe.whitelist(methods=["GET", "POST"])
def probar_aprobacion(datos: str | dict) -> dict:
	"""The designer's preview: who moves what, and which documents would take a state."""
	_dueno_o_error()
	values, new_states, new_actions = aprobacion_valores(datos)
	out = vista_aprobacion(values)
	out.update({"estados_nuevos": new_states, "acciones_nuevas": new_actions})
	return out


@frappe.whitelist(methods=["POST"])
def guardar_aprobacion(datos: str | dict) -> dict:
	"""Create or change a doctype's approval workflow from the designer (owner only)."""
	_dueno_o_error()
	frappe.has_permission("Workflow", "create", throw=True)
	datos = _parse(datos)
	current = _workflow(datos.get("doctype")) if _exists(datos.get("doctype")) else None
	op = "editar" if current else "crear"
	hecho = _por_cambios("aprobacion", {**datos, "operacion": op, "flujo": current.name if current else None})
	if not hecho:
		values, new_states, new_actions = aprobacion_valores(datos)
		for state in new_states:
			frappe.get_doc({"doctype": "Workflow State", "workflow_state_name": state}).insert()
		for action in new_actions:
			frappe.get_doc({"doctype": "Workflow Action Master", "workflow_action_name": action}).insert()
		doc = frappe.get_doc("Workflow", current.name) if current else frappe.new_doc("Workflow")
		doc.update(values)
		doc.save()
		name = doc.name
	else:
		name = hecho["name"]
	return {"flujo": name, "datos": datos_de_aprobacion(frappe.get_doc("Workflow", name))}


@frappe.whitelist(methods=["POST"])
def activar_aprobacion(name: str, activo: int | str | bool = 1) -> dict:
	_dueno_o_error()
	doc = frappe.get_doc("Workflow", cstr(name))
	doc.check_permission("write")
	if not _por_cambios(
		"aprobacion", {"operacion": "encender" if cint(activo) else "apagar", "flujo": doc.name}
	):
		doc.is_active = 1 if cint(activo) else 0
		doc.save()
	return {"flujo": doc.name, "activo": bool(cint(frappe.db.get_value("Workflow", doc.name, "is_active")))}


@frappe.whitelist()
def aprobaciones() -> dict:
	"""Every approval workflow in words (owner only)."""
	if not es_dueno():
		return {"manager": False, "motivo": _("Only the owner sees the approval workflows."), "flujos": []}
	out = []
	for name in frappe.get_list(
		"Workflow", pluck="name", order_by="is_active desc, modified desc", limit=100
	):
		w = frappe.get_doc("Workflow", name)
		if not _exists(w.document_type):
			continue
		out.append(
			{
				"name": w.name,
				"documento": etiqueta(w.document_type),
				"doctype": w.document_type,
				"activo": bool(cint(w.is_active)),
				# Frappe keeps one row per state and role: each state is said once
				"estados": list(dict.fromkeys(s.state for s in w.states)),
				"pasos": len(w.transitions),
				"editable": datos_de_aprobacion(w) is not None and w.document_type not in PROPIOS,
			}
		)
	return {"manager": True, "motivo": None, "flujos": out}


WEBHOOK_EVENTS = {
	"after_insert": "Al crear",
	"on_update": "Al guardar",
	"on_submit": "Al confirmar",
	"on_cancel": "Al cancelar",
	"on_trash": "Al borrar",
}
WEBHOOK_METHODS = ("POST", "PUT")
MAX_WEBHOOK_FIELDS = 40
_NO_SEND_TYPES = {"Password", "Attach", "Attach Image", "Signature", "Code", "JSON", "HTML Editor"}


def _campos_webhook(meta):
	"""Fields a webhook may send: the ones the owner reads, never a password, a file or code."""
	levels = set(meta.get_permlevel_access("read"))
	out = [{"fieldname": "name", "label": "Número"}]
	for df in meta.fields:
		if (
			df.fieldtype in _LAYOUT_TYPES
			or df.fieldtype in _NO_SEND_TYPES
			or df.fieldtype in ("Table", "Table MultiSelect")
			or cint(df.permlevel) not in levels
			or not df.label
			or not _FIELDNAME.match(df.fieldname)
		):
			continue
		out.append({"fieldname": df.fieldname, "label": _(df.label)})
	return out


_LAYOUT_TYPES = {"Section Break", "Column Break", "Tab Break", "HTML", "Button", "Fold", "Heading", "Image"}


@frappe.whitelist()
def opciones_webhook(doctype: str) -> dict:
	_dueno_o_error()
	meta = _doctype_valido(doctype)
	return {
		"doctype": doctype,
		"label": etiqueta(doctype),
		"eventos": [
			{"value": k, "label": v}
			for k, v in WEBHOOK_EVENTS.items()
			if k not in ("on_submit", "on_cancel") or meta.is_submittable
		],
		"campos": _campos_webhook(meta),
		"condiciones": opciones_aviso(doctype)["condiciones"],
	}


def webhook_valores(datos):
	"""A Webhook's values from the sheet, validated: a fixed https address, fields picked from the list, a condition from a field and a value."""
	datos = _parse(datos)
	meta = _doctype_valido(datos.get("doctype"))
	event = datos.get("evento")
	if event not in WEBHOOK_EVENTS or (event in ("on_submit", "on_cancel") and not meta.is_submittable):
		frappe.throw(_("Choose when it is sent."))
	url = cstr(datos.get("url")).strip()
	if not re.match(r"^https://[^\s/?#@]+(/[^\s#]*)?$", url) or len(url) > 500:
		frappe.throw(_("The address must start with https:// and carry no spaces or user."))
	method = cstr(datos.get("metodo") or "POST").upper()
	if method not in WEBHOOK_METHODS:
		frappe.throw(_("Choose POST or PUT."))
	allowed = {c["fieldname"]: c["label"] for c in _campos_webhook(meta)}
	fields = datos.get("campos") or []
	if not isinstance(fields, list) or not 1 <= len(fields) <= MAX_WEBHOOK_FIELDS:
		frappe.throw(_("Choose 1 to {0} fields to send.").format(MAX_WEBHOOK_FIELDS))
	rows = []
	for fieldname in dict.fromkeys(cstr(f) for f in fields):
		if fieldname not in allowed:
			frappe.throw(_("«{0}» cannot be sent.").format(fieldname))
		rows.append({"fieldname": fieldname, "key": fieldname})
	values = {
		"webhook_doctype": meta.name,
		"webhook_docevent": event,
		"request_url": url,
		"request_method": method,
		"request_structure": "Form URL-Encoded",
		"is_dynamic_url": 0,
		"webhook_json": None,
		"webhook_data": rows,
		"enabled": 1 if cint(datos.get("activo", 1)) else 0,
		"timeout": 5,
		"condition": None,
	}
	cond = datos.get("condicion")
	if cond:
		if not isinstance(cond, dict):
			frappe.throw(_("Elige un campo de la lista."))
		df = _campo(meta, cond.get("campo"), CONDITION_TYPES)
		values["condition"] = condicion_doc(df.fieldname, _valor(df, cond.get("valor")))
	return values


def nombre_webhook(values):
	"""The name a new webhook takes: its record type and where it sends, unique."""
	host = re.sub(r"^https?://", "", cstr(values.get("request_url"))).split("/")[0]
	return _unico("Webhook", "{0} a {1}".format(etiqueta(values.get("webhook_doctype")), host)[:120])


def datos_de_webhook(doc):
	cond = None
	if cstr(doc.condition).strip():
		parsed = leer_condicion_doc(doc.condition)
		if not parsed:
			return None
		cond = {"campo": parsed[0], "valor": parsed[1]}
	if cint(doc.is_dynamic_url) or cstr(doc.webhook_json).strip():
		return None
	return {
		"doctype": doc.webhook_doctype,
		"evento": doc.webhook_docevent,
		"url": doc.request_url,
		"metodo": doc.request_method,
		"campos": [r.fieldname for r in doc.webhook_data],
		"condicion": cond,
		"activo": cint(doc.enabled),
	}


def _fila_webhook(doc):
	host = re.sub(r"^https?://", "", cstr(doc.request_url)).split("/")[0]
	return {
		"name": doc.name,
		"activo": bool(cint(doc.enabled)),
		"documento": etiqueta(doc.webhook_doctype) if _exists(doc.webhook_doctype) else doc.webhook_doctype,
		"doctype": doc.webhook_doctype,
		"cuando": WEBHOOK_EVENTS.get(doc.webhook_docevent, doc.webhook_docevent),
		"destino": host,
		"campos": len(doc.webhook_data),
		"con_clave": bool(cint(doc.enable_security)),
		"encabezados": len(doc.webhook_headers),
		"editable": datos_de_webhook(doc) is not None,
	}


@frappe.whitelist()
def webhooks() -> dict:
	if not es_dueno():
		return {"manager": False, "motivo": _("Only the owner sees the webhooks."), "webhooks": []}
	rows = [
		frappe.get_doc("Webhook", n)
		for n in frappe.get_list("Webhook", pluck="name", order_by="modified desc", limit=100)
	]
	return {"manager": True, "motivo": None, "webhooks": [_fila_webhook(d) for d in rows]}


@frappe.whitelist()
def webhook(name: str) -> dict:
	_dueno_o_error()
	doc = frappe.get_doc("Webhook", cstr(name))
	doc.check_permission("read")
	return {"fila": _fila_webhook(doc), "datos": datos_de_webhook(doc)}


@frappe.whitelist(methods=["GET", "POST"])
def probar_webhook(datos: str | dict) -> dict:
	"""What the webhook would send for the latest record the owner reads; nothing is sent."""
	_dueno_o_error()
	values = webhook_valores(datos)
	doc = frappe.new_doc("Webhook")
	doc.update(values)
	name = _ultimo(values["webhook_doctype"])
	if not name:
		return {"registro": None, "datos": None}
	from frappe.integrations.doctype.webhook.webhook import get_webhook_data

	record = frappe.get_doc(values["webhook_doctype"], name)
	return {"registro": _titulo(record), "datos": get_webhook_data(record, doc)}


@frappe.whitelist(methods=["POST"])
def guardar_webhook(datos: str | dict, name: str | None = None) -> dict:
	"""Create or change a webhook from the sheet (owner only)."""
	_dueno_o_error()
	frappe.has_permission("Webhook", "write" if name else "create", throw=True)
	hecho = _por_cambios(
		"webhook", {**_parse(datos), "operacion": "editar" if name else "crear", "webhook": name}
	)
	if hecho:
		return _fila_webhook(frappe.get_doc("Webhook", hecho["name"]))
	values = webhook_valores(datos)
	doc = frappe.get_doc("Webhook", name) if name else frappe.new_doc("Webhook")
	doc.update(values)
	if not name:
		doc.name = nombre_webhook(values)
	doc.save()
	return _fila_webhook(doc)


@frappe.whitelist(methods=["POST"])
def activar_webhook(name: str, activo: int | str | bool = 1) -> dict:
	_dueno_o_error()
	doc = frappe.get_doc("Webhook", cstr(name))
	doc.check_permission("write")
	if not _por_cambios(
		"webhook", {"operacion": "encender" if cint(activo) else "apagar", "webhook": doc.name}
	):
		doc.enabled = 1 if cint(activo) else 0
		doc.save()
	return _fila_webhook(frappe.get_doc("Webhook", doc.name))


@frappe.whitelist(methods=["POST"])
def borrar_webhook(name: str) -> dict:
	_dueno_o_error()
	doc = frappe.get_doc("Webhook", cstr(name))
	doc.check_permission("delete")
	if not _por_cambios("webhook", {"operacion": "borrar", "webhook": doc.name}):
		frappe.delete_doc("Webhook", doc.name)
	return {"ok": True}


@frappe.whitelist(methods=["POST"])
def secreto_webhook(name: str, secreto: str | None = None, encabezados: str | list | None = None) -> dict:
	"""The webhook's signing secret and headers, typed by the owner in the sheet only: never through the chat, never in a change's diff, Version or export."""
	_dueno_o_error()
	doc = frappe.get_doc("Webhook", cstr(name))
	doc.check_permission("write")
	if secreto is not None:
		secreto = cstr(secreto)
		if secreto:
			from frappe.utils.password import set_encrypted_password

			if len(secreto) > 200:
				frappe.throw(_("The signing secret is too long."))
			set_encrypted_password("Webhook", doc.name, secreto, "webhook_secret")
		frappe.db.set_value(
			"Webhook", doc.name, "enable_security", 1 if secreto else 0, update_modified=False
		)
	if encabezados is not None:
		rows = frappe.parse_json(encabezados) if isinstance(encabezados, str) else encabezados
		if not isinstance(rows, list) or len(rows) > 10:
			frappe.throw(_("Up to 10 headers."))
		doc.reload()
		doc.set("webhook_headers", [])
		for row in rows:
			key = cstr((row or {}).get("clave")).strip()
			if not re.match(r"^[A-Za-z0-9-]{1,60}$", key) or key.lower() in (
				"host",
				"content-length",
				"cookie",
			):
				frappe.throw(_("«{0}» is not a valid header.").format(key))
			doc.append("webhook_headers", {"key": key, "value": cstr((row or {}).get("valor"))[:500]})
		doc.flags.ignore_version = True
		doc.save(ignore_version=True)
	frappe.client_cache.delete_value("webhooks")
	return _fila_webhook(frappe.get_doc("Webhook", doc.name))
