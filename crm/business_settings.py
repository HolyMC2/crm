"""«Ajustes del negocio»: every switch the owner may change, in one place in Muelle."""

import frappe
from frappe import _
from frappe.utils import cint, cstr

HOOK = "muelle_business_settings"
# The shell paints with the shop's colour (crm.api.shell._palette reads it from doco's
# appearance), so the row that sets it is the shell's own: listed whether or not a hook names it.
SHELL_COLOUR = "doco.erp_experience.appearance.business_rows"
SKIPPED_APPS = frozenset({"frappe", "erpnext"})
MAX_ADVANCED = 600

# The areas, in the order the page shows them.
AREAS = (
	("ventas", "Sales and prospects"),
	("caja", "Cash register"),
	("taller", "Workshop"),
	("inventario", "Inventory"),
	("equipo", "Team"),
	("hoy", "Hoy and pendientes"),
	("mensajes", "Messages"),
	("otros", "Other settings"),
)


def areas() -> list[dict]:
	return [{"key": key, "label": _(label)} for key, label in AREAS]


def curated() -> list[dict]:
	rows = []
	for path in _paths():
		try:
			answer = _load(path)() or []
		except Exception:
			# One app failing hides only its rows.
			frappe.logger("crm.business_settings").exception(f"Settings provider {path} failed")
			frappe.clear_last_message()
			continue
		for row in answer:
			clean = _resolve(row, path)
			if clean:
				rows.append(clean)
	return rows


def _paths() -> list[str]:
	paths = list(frappe.get_hooks(HOOK) or [])
	return paths + [path for path in _shell_paths() if path not in paths]


def _shell_paths() -> list[str]:
	if "doco" not in frappe.get_installed_apps():
		return []
	try:
		frappe.get_attr(SHELL_COLOUR)
	except Exception:
		# A doco from before the colour row: nothing to list.
		return []
	return [SHELL_COLOUR]


def _load(path):
	return frappe.get_attr(path)


def _resolve(row, provider) -> dict | None:
	if not isinstance(row, dict) or not row.get("key") or not row.get("label"):
		return None
	area = row.get("area") if row.get("area") in dict(AREAS) else "otros"
	out = {
		"key": cstr(row["key"])[:140],
		"area": area,
		"kind": row.get("kind") or "switch",
		"label": cstr(row["label"]),
		"help": cstr(row.get("help") or ""),
		"on": cstr(row.get("on") or ""),
		"off": cstr(row.get("off") or ""),
		"provider": provider,
		"listed": row.get("listed") is not False,
	}
	if out["kind"] == "screen":
		if not (row.get("to") or row.get("href")):
			return None
		out.update(to=row.get("to"), href=row.get("href"))
		return out
	if out["kind"] == "palette":
		return _palette_row(row, out)
	if out["kind"] == "select":
		return _select_row(row, out)
	if out["kind"] == "number":
		return _number_row(row, out)
	if row.get("doctype") and row.get("field"):
		if not _single_check(row["doctype"], row["field"]):
			return None
		out.update(
			doctype=row["doctype"],
			field=row["field"],
			value=bool(cint(frappe.db.get_single_value(row["doctype"], row["field"]))),
			can_change=_may_write(row["doctype"]),
		)
		return out
	if row.get("get") and row.get("set"):
		args = row.get("args") or {}
		if not isinstance(args, dict):
			return None
		try:
			value = bool(frappe.get_attr(row["get"])(**args))
		except Exception:
			frappe.logger("crm.business_settings").exception(f"Setting {out['key']} could not be read")
			frappe.clear_last_message()
			return None
		out.update(value=value, can_change=bool(row.get("can_change", True)), covers=_covers(row))
		return out
	return None


def _covers(row) -> list[list[str]]:
	"""The Single Check fields a ``get`` / ``set`` row stands for: ``[[doctype, field], …]``."""
	out = []
	for pair in row.get("covers") or []:
		if isinstance(pair, list | tuple) and len(pair) == 2 and all(isinstance(part, str) for part in pair):
			out.append([pair[0], pair[1]])
	return out


def _options(row) -> list[dict]:
	out, seen = [], set()
	for option in row.get("options") or []:
		if not isinstance(option, dict) or option.get("value") is None:
			continue
		value = cstr(option["value"])
		if value in seen:
			continue
		seen.add(value)
		out.append(
			{
				"value": value,
				"label": cstr(option.get("label") or value),
				"help": cstr(option.get("help") or ""),
				"disabled": bool(option.get("disabled")),
			}
		)
	return out


def _chosen(raw) -> list[str]:
	return [cstr(value) for value in raw] if isinstance(raw, list | tuple | set) else []


def _select_row(row, out) -> dict | None:
	options = _options(row)
	multiple = bool(row.get("multiple"))
	if not options:
		return None
	if row.get("doctype") and row.get("field"):
		if multiple or not _single_select(row["doctype"], row["field"], options):
			return None
		value = cstr(frappe.db.get_single_value(row["doctype"], row["field"]))
		out.update(doctype=row["doctype"], field=row["field"], can_change=_may_write(row["doctype"]))
	elif row.get("get") and row.get("set"):
		args = row.get("args") or {}
		if not isinstance(args, dict):
			return None
		try:
			raw = frappe.get_attr(row["get"])(**args)
		except Exception:
			frappe.logger("crm.business_settings").exception(f"Setting {out['key']} could not be read")
			frappe.clear_last_message()
			return None
		value = _chosen(raw) if multiple else cstr(raw if raw is not None else "")
		out.update(can_change=bool(row.get("can_change", True)))
	else:
		return None
	out.update(options=options, multiple=multiple, value=value)
	return out


def _number_row(row, out) -> dict | None:
	if not (row.get("get") and row.get("set")):
		return None
	args = row.get("args") or {}
	if not isinstance(args, dict):
		return None
	try:
		raw = frappe.get_attr(row["get"])(**args)
	except Exception:
		frappe.logger("crm.business_settings").exception(f"Setting {out['key']} could not be read")
		frappe.clear_last_message()
		return None
	value = frappe.utils.flt(raw)
	out.update(
		value=value,
		format=cstr(row.get("format") or ""),
		currency=cstr(row.get("currency") or ""),
		min=row.get("min"),
		max=row.get("max"),
		can_change=bool(row.get("can_change", True)),
	)
	return out


def _single_select(doctype, field, options) -> bool:
	if not frappe.db.exists("DocType", {"name": doctype, "issingle": 1}):
		return False
	meta_field = frappe.get_meta(doctype).get_field(field)
	if not (meta_field and meta_field.fieldtype == "Select"):
		return False
	allowed = set(cstr(meta_field.options).split("\n"))
	return all(option["value"] in allowed for option in options)


def _palette_row(row, out) -> dict | None:
	swatches = [
		{key: cstr(swatch.get(key) or "") for key in ("key", "label", "accent", "light", "dark")}
		for swatch in row.get("swatches") or []
		if isinstance(swatch, dict) and swatch.get("key") and swatch.get("light")
	]
	doctype = row.get("doctype")
	if not (swatches and row.get("save") and doctype and frappe.db.exists("DocType", doctype)):
		return None
	out.update(
		doctype=doctype,
		save=cstr(row["save"]),
		swatches=swatches,
		stored=row.get("stored") if isinstance(row.get("stored"), dict) else {},
		palette=row.get("palette") if isinstance(row.get("palette"), dict) else {},
		can_change=_may_write(doctype),
	)
	return out


def advanced(skip: set | None = None) -> list[dict]:
	"""Check fields of the installed Muelle apps' settings Singles the user may read."""
	skip = skip or set()
	modules = _app_modules()
	singles = frappe.get_all(
		"DocType",
		filters={"issingle": 1, "istable": 0, "module": ["in", list(modules)]},
		fields=["name", "module"],
		order_by="name asc",
	)
	rows = []
	for single in singles:
		if not frappe.has_permission(single.name, "read"):
			continue
		meta = frappe.get_meta(single.name)
		writable = _may_write(single.name)
		values = None
		for field in meta.fields:
			if (
				field.fieldtype != "Check"
				or field.hidden
				or field.read_only
				or cint(field.permlevel)
				or (single.name, field.fieldname) in skip
			):
				continue
			if values is None:
				values = frappe.get_single(single.name)
			rows.append(
				{
					"key": f"{single.name}:{field.fieldname}",
					"app": modules[single.module],
					"doctype": single.name,
					"doctype_label": _(single.name),
					"field": field.fieldname,
					"label": _(field.label or field.fieldname),
					"help": _(field.description) if field.description else "",
					"value": bool(cint(values.get(field.fieldname))),
					"can_change": writable,
				}
			)
			if len(rows) >= MAX_ADVANCED:
				return rows
	return rows


def _app_modules() -> dict:
	"""{module: app} for the installed apps whose settings Muelle shows."""
	out = {}
	for app in frappe.get_installed_apps():
		if app in SKIPPED_APPS:
			continue
		for module in frappe.get_module_list(app) or []:
			out[module] = app
	return out


def _may_write(doctype) -> bool:
	"""A flag for the switches; set_switch checks write again before saving."""
	return bool(frappe.has_permission(doctype, "write"))  # nosemgrep: unchecked-frappe-permission-call


def _single_check(doctype, field) -> bool:
	if not frappe.db.exists("DocType", {"name": doctype, "issingle": 1}):
		return False
	meta_field = frappe.get_meta(doctype).get_field(field)
	return bool(meta_field and meta_field.fieldtype == "Check")


def _operation_tier_state() -> dict:
	"""Current operational tier and per-user Accountant Lens for Ajustes del negocio."""
	from crm.api import shell

	roles = frappe.get_roles()
	return {
		"tier": shell._operation_tier(),
		"can_change": shell._may_change_operation_tier(),
		"accountant_lens": shell._accountant_lens(roles),
	}


def page() -> dict:
	rows = curated()
	taken = {(row["doctype"], row["field"]) for row in rows if row.get("doctype") and row.get("field")}
	taken |= {tuple(pair) for row in rows for pair in row.get("covers") or ()}
	listed = [row for row in rows if row["listed"]]
	return {
		"areas": areas(),
		"curated": listed,
		"advanced": advanced(skip=taken),
		"operation_tier": _operation_tier_state(),
	}


def set_switch(key: str, value) -> dict:
	"""Turn a curated switch (by key) or a Single's Check (``Doctype:field``) on or off."""
	value = _boolean(value)
	rows = curated()
	row = next((row for row in rows if row["key"] == key), None)
	if row is None:
		# A Single's Check that a curated row stands for changes through that row.
		pair = list(cstr(key).partition(":")[::2])
		row = next((row for row in rows if pair in (row.get("covers") or [])), None)
		if row:
			return {**set_switch(row["key"], value), "key": key}
	if row and row["kind"] != "switch":
		frappe.throw(_("That setting does not exist."))
	if row and row["kind"] == "switch" and not row.get("doctype"):
		raw = _raw(row)
		args = raw.get("args") or {}
		frappe.get_attr(raw["set"])(value, **args)
		return {"key": key, "value": bool(frappe.get_attr(raw["get"])(**args))}
	if row and row.get("doctype"):
		doctype, field = row["doctype"], row["field"]
	else:
		doctype, _sep, field = cstr(key).partition(":")
		if not _single_check(doctype, field) or doctype not in {
			single.name
			for single in frappe.get_all(
				"DocType", filters={"issingle": 1, "module": ["in", list(_app_modules())]}, fields=["name"]
			)
		}:
			frappe.throw(_("That setting does not exist."))
	if not frappe.has_permission(doctype, "write"):
		frappe.throw(
			_("Only who may change {0} turns this on or off.").format(_(doctype)), frappe.PermissionError
		)
	doc = frappe.get_single(doctype)
	doc.set(field, 1 if value else 0)
	doc.save()
	return {"key": key, "value": bool(cint(frappe.db.get_single_value(doctype, field)))}


def _raw(row) -> dict:
	"""The row as its provider wrote it: its ``get``, ``set`` and ``args``."""
	return next(
		(
			item
			for item in (_load(row["provider"])() or [])
			if isinstance(item, dict) and item.get("key") == row["key"]
		),
		{},
	)


def set_choice(key: str, value, on=None) -> dict:
	"""Choose an option of a curated ``select`` row (by key); with ``multiple``, turn that option on or off (``on``)."""
	row = next((row for row in curated() if row["key"] == key), None)
	if not row or row["kind"] != "select":
		frappe.throw(_("That setting does not exist."))
	value = cstr(value if value is not None else "")
	option = next((option for option in row["options"] if option["value"] == value), None)
	if not option or option["disabled"]:
		frappe.throw(_("Choose one of the setting’s options."))
	if not row["can_change"]:
		frappe.throw(_("Only who may change this setting chooses here."), frappe.PermissionError)
	if row.get("doctype"):
		doctype, field = row["doctype"], row["field"]
		if not frappe.has_permission(doctype, "write"):
			frappe.throw(
				_("Only who may change {0} chooses here.").format(_(doctype)), frappe.PermissionError
			)
		doc = frappe.get_single(doctype)
		doc.set(field, value)
		doc.save()
		return {"key": key, "value": cstr(frappe.db.get_single_value(doctype, field))}
	raw = _raw(row)
	args = raw.get("args") or {}
	if row["multiple"]:
		frappe.get_attr(raw["set"])(value, _boolean(on), **args)
		return {"key": key, "value": _chosen(frappe.get_attr(raw["get"])(**args))}
	frappe.get_attr(raw["set"])(value, **args)
	answer = frappe.get_attr(raw["get"])(**args)
	return {"key": key, "value": cstr(answer if answer is not None else "")}


def set_number(key: str, value) -> dict:
	"""Set a curated ``number`` row (by key) through its provider setter."""
	row = next((row for row in curated() if row["key"] == key), None)
	if not row or row["kind"] != "number":
		frappe.throw(_("That setting does not exist."))
	if not row["can_change"]:
		frappe.throw(_("Only who may change this setting edits it here."), frappe.PermissionError)
	try:
		number = float(value)
	except (TypeError, ValueError, OverflowError):
		frappe.throw(_("Enter a valid number."))
	if row.get("min") is not None and number < float(row["min"]):
		frappe.throw(_("Enter a value of {0} or greater.").format(row["min"]))
	if row.get("max") is not None and number > float(row["max"]):
		frappe.throw(_("Enter a value up to {0}.").format(row["max"]))
	raw = _raw(row)
	args = raw.get("args") or {}
	frappe.get_attr(raw["set"])(number, **args)
	return {"key": key, "value": frappe.utils.flt(frappe.get_attr(raw["get"])(**args))}


def _boolean(value) -> bool:
	if isinstance(value, bool):
		return value
	if value in (0, 1, "0", "1"):
		return bool(int(value))
	frappe.throw(_("Turn the setting on or off."))


def crm_rows() -> list[dict]:
	"""crm's provider: its settings screens and switches."""
	from crm.lead import settings as prospect_settings

	rows = []
	if prospect_settings.can_change():
		rows.append(
			{
				"key": "crm.prospectos",
				"area": "ventas",
				"kind": "screen",
				"label": _("How you register prospects"),
				"help": _("What the prospect form asks, Consultas, the first follow-up and the origins."),
				"to": "/prospectos?ajustes=1",
			}
		)
	try:
		from crm import handover
	except ImportError:
		handover = None
	if handover and handover.can_change():
		rows.append(
			{
				"key": "crm.entrega_turno",
				"area": "hoy",
				"kind": "switch",
				"label": _("Ask for the shift handover"),
				"on": _("Hoy offers «Hand over the shift» and shows it to the next person."),
				"off": _("Nobody is asked to hand over the shift."),
				"get": "crm.business_settings.handover_on",
				"set": "crm.business_settings.set_handover",
			}
		)
		rows.append(
			{
				"key": "crm.resumen_ayer",
				"area": "hoy",
				"kind": "switch",
				"label": _("Yesterday’s summary each morning"),
				"on": _("Owners and managers get it as a notice; the hour is chosen in Hoy’s summary."),
				"off": _("Nobody gets it; it stays here in Hoy."),
				"get": "crm.business_settings.morning_on",
				"set": "crm.business_settings.set_morning",
			}
		)
	rows.extend(whatsapp_call_rows())
	rows.extend(salas_rows())
	return rows


def whatsapp_call_rows() -> list[dict]:
	from crm.call_team import MANAGERS
	from crm.integrations.whatsapp_calls.provider import available

	if not MANAGERS & set(frappe.get_roles()) or not available():
		return []
	return [
		{
			"key": "crm.llamadas_whatsapp",
			"area": "mensajes",
			"kind": "switch",
			"label": _("WhatsApp calls"),
			"on": _("Customers call your WhatsApp number and your team answers in Muelle."),
			"off": _("Customers can only write to your WhatsApp number."),
			"get": "crm.integrations.whatsapp_calls.switch.all_on",
			"set": "crm.integrations.whatsapp_calls.switch.turn_all",
		}
	]


def salas_rows() -> list[dict]:
	"""Salas (crm.salas): the switch, which records get rooms, the text in notifications, how an app's assistant takes part (when one is installed), and the page with who joins and when rooms archive."""
	from crm.salas import settings as salas

	if not frappe.db.exists("DocType", salas.DOCTYPE):
		return []
	rows = [
		{
			"key": "crm.salas",
			"area": "mensajes",
			"kind": "switch",
			"label": _("Rooms on records"),
			"on": _("Staff talk about a record in its room: text, photos and mentions."),
			"off": _("No rooms; nobody can open one."),
			"doctype": salas.DOCTYPE,
			"field": "enabled",
		},
		{
			"key": "crm.salas.texto",
			"area": "mensajes",
			"kind": "switch",
			"label": _("Room text in notifications"),
			"on": _("Mentions show what was written, also on a locked phone."),
			"off": _("Mentions say who wrote and in which room, not the text."),
			"doctype": salas.DOCTYPE,
			"field": "show_text_in_notifications",
		},
	]
	if salas.room_bot():
		rows += [
			{
				"key": "crm.salas.asistente_todo",
				"area": "mensajes",
				"kind": "switch",
				"label": _("Assistant follows every room conversation"),
				"on": _("It reads each conversation and offers what to do on a card to whoever wrote."),
				"off": _("It takes part only when someone mentions it in the room."),
				"doctype": salas.DOCTYPE,
				"field": "bot_follows_all",
			},
			{
				"key": "crm.salas.asistente_tarjeta",
				"area": "mensajes",
				"kind": "switch",
				"label": _("Assistant confirms rooms and tasks with a card"),
				"on": _("Before it opens a room or assigns a task it shows a card to whoever asked."),
				"off": _("When the owner or a manager asks, it opens the room or assigns the task at once."),
				"doctype": salas.DOCTYPE,
				"field": "bot_card_first",
			},
		]
	if salas.outside_sender():
		rows += [
			{
				"key": "crm.salas.externos",
				"area": "mensajes",
				"kind": "switch",
				"label": _("People outside the business in rooms"),
				"on": _(
					"Suppliers, outside contacts and workers without an account join a room by WhatsApp or email, and a room can write to its customer. What reaches a supplier, a contact or a customer waits in Por aprobar first."
				),
				"off": _("Rooms are only for the staff; nothing in them goes outside."),
				"doctype": salas.DOCTYPE,
				"field": "externals_enabled",
			},
			{
				"key": "crm.salas.externos.quienes",
				"area": "mensajes",
				"kind": "select",
				"multiple": True,
				"label": _("Who from outside may be in rooms"),
				"options": [
					{"value": "Supplier", "label": _("Suppliers")},
					{"value": "Contact", "label": _("Outside contacts")},
					{"value": "Employee", "label": _("Workers without an account")},
				],
				"get": "crm.salas.settings.outside_kinds",
				"set": "crm.salas.settings.set_outside_kind",
				"covers": [[salas.DOCTYPE, field] for field in salas.OUTSIDE_KINDS.values()],
				"can_change": salas.can_change(),
			},
			{
				"key": "crm.salas.externos.trabajadores",
				"area": "mensajes",
				"kind": "switch",
				"label": _("Workers without an account read the room without review"),
				"on": _("Once their own phone confirmed their WhatsApp, what is sent to them goes at once."),
				"off": _("What is sent to them waits in Por aprobar, like a supplier's."),
				"doctype": salas.DOCTYPE,
				"field": "workers_direct",
			},
		]
	offered = salas.offered_types()
	if offered:
		rows.append(
			{
				"key": "crm.salas.registros",
				"area": "mensajes",
				"kind": "select",
				"multiple": True,
				"label": _("Records with rooms"),
				"options": [{"value": name, "label": _(name)} for name in offered],
				"get": "crm.salas.settings.business_types",
				"set": "crm.salas.settings.set_business_type",
				"can_change": salas.can_change(),
			}
		)
	rows.append(
		{
			"key": "crm.salas.ajustes",
			"area": "mensajes",
			"kind": "screen",
			"label": _("Rooms: who joins and when they archive"),
			"help": _("Per kind of record: the people who join its room and the state that closes it."),
			"to": "/salas/ajustes",
		}
	)
	return rows


def handover_on() -> bool:
	from crm import handover

	return handover.settings()["handover"]


def set_handover(value: bool) -> None:
	from crm import handover

	handover.save_settings({"handover": bool(value)})


def morning_on() -> bool:
	from crm import handover

	return handover.settings()["morning"]


def set_morning(value: bool) -> None:
	from crm import handover

	handover.save_settings({"morning": bool(value)})
