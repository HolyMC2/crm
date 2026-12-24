"""Documentos: one engine for business documents in the Muelle shell (Shell Wave D, SPEC §6)."""

import hashlib
import json
import re
from html import unescape

import frappe
from frappe import _
from frappe.model.workflow import get_workflow_name
from frappe.utils import cint, cstr, flt, get_fullname, getdate, nowdate, strip_html

from crm.api import costs, documentos_pasos
from crm.utils import buscar
from crm.utils.doctypes import doctype_exists

# The module each curated doctype lights in the shell. Order is the hub order.
DOCUMENTOS_DOCTYPES = (
	"Quotation",
	"Sales Order",
	"Delivery Note",
	"Sales Invoice",
	"POS Invoice",
	"Payment Entry",
	"Material Request",
	"Request for Quotation",
	"Supplier Quotation",
	"Purchase Order",
	"Purchase Receipt",
	"Purchase Invoice",
)
INVENTARIO_DOCTYPES = (
	"Stock Entry",
	"Stock Reconciliation",
	"Stock Ledger Entry",
	"Warehouse",
	# The shipping app's parcels: they have pages of their own under /inventario/envios.
	"Envia Shipment",
)
MODULE_DOCTYPES = {"documentos": DOCUMENTOS_DOCTYPES, "inventario": INVENTARIO_DOCTYPES}

# How a curated doctype reads in a list and a record header. `title` lists the party or name
# fields in preference order (never the ID); `amount`, `date` and `due` name the hero amount,
# the document date and the date that asks for action.
DISPLAY = {
	"Quotation": {
		"title": ("customer_name", "party_name"),
		"amount": "grand_total",
		"date": "transaction_date",
		"due": "valid_till",
		"party": ("quotation_to", "party_name"),
	},
	"Sales Order": {
		"title": ("customer_name", "customer"),
		"amount": "grand_total",
		"date": "transaction_date",
		"due": "delivery_date",
		"party": ("Customer", "customer"),
	},
	"Delivery Note": {
		"title": ("customer_name", "customer"),
		"amount": "grand_total",
		"date": "posting_date",
		"party": ("Customer", "customer"),
	},
	"Sales Invoice": {
		"title": ("customer_name", "customer"),
		"amount": "grand_total",
		"date": "posting_date",
		"due": "due_date",
		"outstanding": "outstanding_amount",
		"party": ("Customer", "customer"),
	},
	"POS Invoice": {
		"title": ("customer_name", "customer"),
		"amount": "grand_total",
		"date": "posting_date",
		"party": ("Customer", "customer"),
	},
	"Payment Entry": {
		"title": ("party_name", "party"),
		"amount": "paid_amount",
		"currency": "paid_from_account_currency",
		"date": "posting_date",
		"party": ("party_type", "party"),
	},
	"Material Request": {"title": ("title",), "date": "transaction_date", "due": "schedule_date"},
	"Request for Quotation": {"title": (), "date": "transaction_date", "due": "schedule_date"},
	"Supplier Quotation": {
		"title": ("supplier_name", "supplier"),
		"amount": "grand_total",
		"date": "transaction_date",
		"due": "valid_till",
		"party": ("Supplier", "supplier"),
	},
	"Purchase Order": {
		"title": ("supplier_name", "supplier"),
		"amount": "grand_total",
		"date": "transaction_date",
		"due": "schedule_date",
		"party": ("Supplier", "supplier"),
	},
	"Purchase Receipt": {
		"title": ("supplier_name", "supplier"),
		"amount": "grand_total",
		"date": "posting_date",
		"party": ("Supplier", "supplier"),
	},
	"Purchase Invoice": {
		"title": ("supplier_name", "supplier"),
		"amount": "grand_total",
		"date": "posting_date",
		"due": "due_date",
		"outstanding": "outstanding_amount",
		"party": ("Supplier", "supplier"),
	},
	# Stock documents read by what they do and where (`stock`: the fields `_stock_title` reads):
	# «Traspaso · Centro → Bodega», «Ajuste · Centro». `lines` counts the rows of that table.
	"Stock Entry": {
		"title": ("stock_entry_type",),
		"stock": ("purpose", "from_warehouse", "to_warehouse"),
		"amount": "total_amount",
		"date": "posting_date",
	},
	"Stock Reconciliation": {
		"title": ("purpose",),
		"stock": ("purpose", "set_warehouse"),
		"lines": "items",
		# The hero amount is what the count moved (Stock Reconciliation Item's
		# amount_difference), not the value it counted: «Diferencia · -$300.00».
		"amount": "difference_amount",
		"date": "posting_date",
	},
	"Stock Ledger Entry": {"title": ("item_code",), "date": "posting_date"},
	"Warehouse": {"title": ("warehouse_name",)},
}
# What the bar and a row say of a doctype whose list stays on the floor: its
# columns and facets still come from its own meta.
FACES = {
	"Journal Entry": {
		"title": ("title", "pay_to_recd_from"),
		"amount": "total_debit",
		"date": "posting_date",
	},
	"Serial No": {"title": ("item_name", "item_code"), "date": "posting_date"},
}

MAX_PAGE = 100
MAX_CHIPS = 12
MAX_SEARCH = 140
_ORDER = re.compile(r"^([a-z_][a-z0-9_]*)(?:\s+(asc|desc))?$", re.I)
_STANDARD = ("name", "owner", "creation", "modified", "modified_by", "docstatus", "idx")
_LAYOUT = {"Section Break", "Column Break", "Tab Break", "HTML", "Button", "Fold", "Heading", "Image"}
_HIDDEN_TYPES = _LAYOUT | {
	"Table",
	"Table MultiSelect",
	"Password",
	"Code",
	"Signature",
	"Geolocation",
	"JSON",
}
_ITEM_FIELDS = (
	"item_code",
	"item_name",
	"description",
	"qty",
	"uom",
	"stock_uom",
	"rate",
	"amount",
	"warehouse",
	"serial_no",
	"s_warehouse",
	"t_warehouse",
	"image",
	"discount_percentage",
	"delivered_qty",
	"received_qty",
	"billed_amt",
	"ordered_qty",
)
# What an Ajuste's own rows say that no other document's rows do: the quantity found on
# hand and how far the count moved it (Stock Reconciliation Item). `_items()` adds them
# for a Stock Reconciliation only; the form and editor paths keep `_ITEM_FIELDS` as is.
_ITEM_EXTRAS = {
	"Stock Reconciliation": ("current_qty", "quantity_difference", "amount_difference"),
}
_TOTAL_FIELDS = (
	"total_qty",
	"net_total",
	"total",
	"discount_amount",
	"total_taxes_and_charges",
	"grand_total",
	"rounding_adjustment",
	"rounded_total",
	"paid_amount",
	"outstanding_amount",
	"advance_paid",
	"per_delivered",
	"per_billed",
	"per_received",
	"per_ordered",
)


def _blocked_modules():
	user = frappe.session.user
	if user == "Administrator":
		return set()
	# A plain read of the child rows: a session user without a User row (tests, Guest-like
	# sessions) has no blocked modules instead of failing the boot.
	return set(
		frappe.get_all(
			"Block Module",
			filters={"parent": user, "parenttype": "User", "parentfield": "block_modules"},
			pluck="module",
		)
	)


def _exists(doctype):
	return bool(doctype) and doctype_exists(doctype)


def readable(doctype, blocked=None):
	"""True when the worker may list `doctype` here: it exists, it is a normal document type, Frappe grants read, and its module is not blocked for the user."""
	if not isinstance(doctype, str) or not _exists(doctype):
		return False
	meta = frappe.get_meta(doctype)
	if meta.istable or meta.issingle or meta.is_virtual:
		return False
	if meta.module in (_blocked_modules() if blocked is None else blocked):
		return False
	return bool(frappe.has_permission(doctype, "read"))


def _require(doctype):
	if not readable(doctype):
		frappe.throw(
			_("You cannot open these documents. Ask your manager for access."), frappe.PermissionError
		)
	return frappe.get_meta(doctype)


def get_capabilities(module):
	"""Shell capability for `documentos` or `inventario`: on when at least one of its doctypes is readable."""
	if frappe.session.user == "Guest":
		return {"enabled": False, "reason": _("Sign in to open your documents."), "capabilities": {}}
	blocked = _blocked_modules()
	doctypes = [dt for dt in MODULE_DOCTYPES[module] if readable(dt, blocked)]
	if not doctypes:
		return {
			"enabled": False,
			"reason": _(
				"Your user cannot read any of these documents. Ask the owner or the manager for access."
			),
			"capabilities": {},
		}
	return {
		"enabled": True,
		"reason": None,
		"capabilities": {
			"read": True,
			"doctypes": doctypes,
			"create": [dt for dt in doctypes if frappe.has_permission(dt, "create")],
			"costs": not costs.hidden(),
		},
	}


def check_documentos_permission():
	return bool(get_capabilities("documentos").get("enabled"))


def check_inventario_permission():
	return bool(get_capabilities("inventario").get("enabled"))


def _display(meta):
	known = DISPLAY.get(meta.name) or FACES.get(meta.name) or {}
	title = tuple(f for f in known.get("title", ()) if meta.has_field(f))
	if not title and meta.title_field and meta.title_field != "name" and meta.has_field(meta.title_field):
		title = (meta.title_field,)
	status = "status" if meta.has_field("status") else None

	def field(key, fallbacks=()):
		value = known.get(key)
		if value and meta.has_field(value):
			return value
		for name in fallbacks:
			if meta.has_field(name):
				return name
		return None

	lines = known.get("lines")
	date = field("date", () if known else ("posting_date", "transaction_date", "date"))
	if not known and not date:
		# The floor: a document whose moment is one of its own list fields (a checkin's «time»).
		date = next(
			(df.fieldname for df in meta.fields if df.in_list_view and df.fieldtype in ("Date", "Datetime")),
			None,
		)
	return {
		"title": title,
		"stock": tuple(f for f in known.get("stock", ()) if meta.has_field(f)),
		"lines": lines if lines and meta.has_field(lines) else None,
		"status": status,
		"amount": field("amount", () if known else ("grand_total",)),
		"currency": field("currency", ("currency",)),
		"date": date,
		"due": field("due"),
		"outstanding": field("outstanding"),
	}


def _list_fields(meta):
	"""In-list fields for the generic floor (any doctype)."""
	fields = []
	for df in meta.fields:
		if (
			df.in_list_view
			and df.fieldtype not in _HIDDEN_TYPES
			and not df.permlevel
			and df.fieldname != NAME_PATTERN
		):
			fields.append(df.fieldname)
	return fields[:6]


# The floor (any doctype without a curated profile) reads its list from the meta, as Desk
# does: the row carries the fields Desk lists, and the list is sliced by its status, choices
# and links («facets»). A curated profile says all of this better and never uses it.
# «HR-ATT-.YYYY.-»: what the record's name is made with says nothing on its row.
NAME_PATTERN = "naming_series"
FLOOR_COLUMNS = 4
FLOOR_FACETS = 5
FACET_VALUES = 8
MAX_FACET_GROUPS = 60
_FACET_TYPES = ("Select", "Link", "Check")


def _select_choices(df):
	"""A Select's options in the worker's language: {stored: shown}."""
	return {o: _(o) for o in (opt.strip() for opt in cstr(df.options).split("\n")) if o}


def _floor_usable(df, shown):
	return (
		df.fieldtype not in _HIDDEN_TYPES
		and not df.permlevel
		and not df.hidden
		and df.fieldname not in shown
		and df.fieldname != NAME_PATTERN
	)


def _floor_columns(meta, display):
	"""The cells of a floor row: the list-view fields Desk shows (else the required ones), minus what the row already carries as title, status, amount or date."""
	shown = _header_fields(display) | {display["currency"]} | costs.hidden_fields(meta.name)
	fields = [df for df in meta.fields if df.in_list_view and _floor_usable(df, shown)]
	if not fields:
		fields = [df for df in meta.fields if df.reqd and _floor_usable(df, shown)]
	out = []
	for df in fields[:FLOOR_COLUMNS]:
		col = {
			"fieldname": df.fieldname,
			"label": _(df.label) if df.label else df.fieldname,
			"fieldtype": df.fieldtype,
			"options": df.options if df.fieldtype in ("Link", "Dynamic Link") else None,
		}
		if df.fieldtype == "Select":
			col["choices"] = _select_choices(df)
		out.append(col)
	return out


def _floor_facets(meta, display):
	"""What a floor list is sliced by: its status, then the choices, links and switches Desk lists or filters on."""
	shown = set(display["title"]) | {
		display["amount"],
		display["currency"],
		display["date"],
		display["due"],
		display["outstanding"],
	}
	out = []
	for df in meta.fields:
		if df.fieldtype not in _FACET_TYPES or not _floor_usable(df, shown):
			continue
		if df.fieldname != display["status"] and not (df.in_list_view or df.in_standard_filter):
			continue
		if _bookkeeping_link(meta.name, df):
			continue
		out.append(
			{
				"fieldname": df.fieldname,
				"label": _(df.label) if df.label else df.fieldname,
				"fieldtype": df.fieldtype,
				"options": df.options if df.fieldtype == "Link" else None,
			}
		)
	out.sort(key=lambda facet: facet["fieldname"] != display["status"])
	return out[:FLOOR_FACETS]


def _link_titles(wanted):
	"""{(doctype, name): title} for linked records whose doctype names them by a title field, one query per doctype and only where the worker may read it."""
	titles = {}
	for link_doctype, names in wanted.items():
		if not names or not _exists(link_doctype) or not frappe.has_permission(link_doctype, "read"):
			continue
		meta = frappe.get_meta(link_doctype)
		field = meta.title_field if meta.title_field and meta.title_field != "name" else None
		if not field or not meta.has_field(field):
			continue
		for found in frappe.get_list(
			link_doctype, filters={"name": ["in", list(names)]}, fields=["name", field]
		):
			if found.get(field):
				titles[(link_doctype, found.name)] = cstr(found.get(field)).strip()
	return titles


def _column_doctype(col, doc):
	return doc.get(col["options"]) if col["fieldtype"] == "Dynamic Link" else col["options"]


def _column_titles(meta, display, docs, rows):
	"""`row.titles`: what each linked record a floor row shows is called («Turno matutino», never its ID), one query per linked doctype."""
	links = [c for c in _floor_columns(meta, display) if c["fieldtype"] in ("Link", "Dynamic Link")]
	if not links or not docs:
		return
	wanted = {}
	for doc in docs:
		for col in links:
			link_doctype = _column_doctype(col, doc)
			if link_doctype and doc.get(col["fieldname"]):
				wanted.setdefault(link_doctype, set()).add(doc.get(col["fieldname"]))
	titles = _link_titles({k: v for k, v in wanted.items() if k != "DocType"})
	for doc, row in zip(docs, rows, strict=False):
		row["titles"] = {}
		for col in links:
			link_doctype = _column_doctype(col, doc)
			value = doc.get(col["fieldname"])
			# A document type names itself, in the worker's language («Nota»).
			title = _(value) if link_doctype == "DocType" and value else titles.get((link_doctype, value))
			if title:
				row["titles"][col["fieldname"]] = title


_ABBR = re.compile(r"\s+-\s+[^\s-]{1,12}$")
# Stock Entry purposes that only add stock, and those that only take it.
_STOCK_IN = {"Material Receipt", "Receive from Customer"}
_STOCK_OUT = {
	"Material Issue",
	"Material Consumption for Manufacture",
	"Return Raw Material to Customer",
	"Subcontracting Delivery",
}


def _store(warehouse):
	"""«Centro - D» → «Centro»: a warehouse without ERPNext's company suffix."""
	text = cstr(warehouse).strip()
	return _ABBR.sub("", text) or text


def _stock_word(purpose):
	"""The worker's word for a stock document's purpose (frontend profiles say the same)."""
	return {
		"Material Receipt": _("Stock in"),
		"Receive from Customer": _("Stock in"),
		"Material Issue": _("Stock out"),
		"Return Raw Material to Customer": _("Stock out"),
		"Subcontracting Delivery": _("Stock out"),
		"Material Consumption for Manufacture": _("Stock consumption"),
		"Material Transfer": _("Stock transfer"),
		"Material Transfer for Manufacture": _("Stock transfer"),
		"Send to Subcontractor": _("Stock transfer"),
		"Manufacture": _("Stock manufacture"),
		"Repack": _("Stock repack"),
		"Disassemble": _("Stock disassembly"),
		"Opening Stock": _("Opening stock count"),
		"Stock Reconciliation": _("Stock count adjustment"),
	}.get(cstr(purpose))


def _stock_title(doc):
	"""«Traspaso · Centro → Bodega», «Entrada · Centro», «Ajuste · Bodega»: what the stock document does and where, never its ID; '' when the purpose is unknown."""
	purpose = cstr(doc.get("purpose"))
	word = _stock_word(purpose)
	if not word:
		return ""
	source, target = _store(doc.get("from_warehouse")), _store(doc.get("to_warehouse"))
	if purpose in _STOCK_IN:
		where = target
	elif purpose in _STOCK_OUT:
		where = source
	elif source and target and source != target:
		where = f"{source} → {target}"
	else:
		where = target or source or _store(doc.get("set_warehouse"))
	return f"{word} · {where}" if where else word


def _row(doc, display):
	title = next((cstr(doc.get(f)).strip() for f in display["title"] if cstr(doc.get(f)).strip()), "")
	if display.get("stock"):
		title = _stock_title(doc) or title
	return {
		"name": doc.name,
		"title": title,
		"status": doc.get(display["status"]) if display["status"] else None,
		"docstatus": cint(doc.get("docstatus")),
		"amount": doc.get(display["amount"]) if display["amount"] else None,
		"currency": doc.get(display["currency"]) if display["currency"] else None,
		"date": cstr(doc.get(display["date"])) if display["date"] else None,
		"due": cstr(doc.get(display["due"])) if display["due"] and doc.get(display["due"]) else None,
		"outstanding": doc.get(display["outstanding"]) if display["outstanding"] else None,
		"modified": cstr(doc.get("modified")),
		"fields": doc,
	}


def _party_titles(doctype, docs, rows):
	"""Rows without a title name their party by its own title (a Lead's name on a quotation), one query per party doctype, never the party's ID."""
	spec = DISPLAY.get(doctype, {}).get("party")
	if not spec:
		return
	wanted = {}
	for doc, row in zip(docs, rows, strict=False):
		if row["title"]:
			continue
		party_type = spec[0] if spec[0][:1].isupper() else doc.get(spec[0])
		if party_type and doc.get(spec[1]) and _exists(party_type):
			wanted.setdefault(party_type, set()).add(doc.get(spec[1]))
	titles = {}
	for party_type, names in wanted.items():
		meta = frappe.get_meta(party_type)
		field = meta.title_field if meta.title_field and meta.has_field(meta.title_field) else None
		if not field or not frappe.has_permission(party_type, "read"):
			continue
		for found in frappe.get_list(
			party_type, filters={"name": ["in", list(names)]}, fields=["name", field]
		):
			titles[(party_type, found.name)] = found.get(field)
	for doc, row in zip(docs, rows, strict=False):
		if not row["title"]:
			party_type = spec[0] if spec[0][:1].isupper() else doc.get(spec[0])
			row["title"] = cstr(titles.get((party_type, doc.get(spec[1])))).strip()


def _line_counts(meta, display, rows):
	"""`row.lines` for a list that counts its rows («3 artículos» on an Ajuste): one grouped query on the child table, only for the parents the worker could already list."""
	if not display["lines"] or not rows:
		return
	from crm.api.doc import COUNT_NAME

	field = display["lines"]
	found = frappe.get_all(
		meta.get_field(field).options,
		filters={"parenttype": meta.name, "parentfield": field, "parent": ["in", [r["name"] for r in rows]]},
		fields=["parent", COUNT_NAME],
		group_by="parent",
	)
	counts = {r.parent: cint(r.total_count) for r in found}
	for row in rows:
		row["lines"] = counts.get(row["name"], 0)


def _parse(value, default):
	if value in (None, ""):
		return default
	if isinstance(value, str):
		try:
			return json.loads(value)
		except ValueError:
			frappe.throw(_("The filters could not be read."), frappe.ValidationError)
	return value


def _filters(doctype, asked):
	"""A page's filters, without the ones on a cost its person may not see."""
	return costs.query(doctype, filters=_parse(asked, None))["filters"]


def _order_by(meta, display, order_by):
	match = _ORDER.match(cstr(order_by).strip()) if order_by else None
	if match and match.group(1) in costs.hidden_fields(meta.name):
		match = None
	if match and (match.group(1) in _STANDARD or meta.has_field(match.group(1))):
		return f"`tab{meta.name}`.`{match.group(1)}` {(match.group(2) or 'desc').lower()}"
	field = display["date"] or "modified"
	return f"`tab{meta.name}`.`{field}` desc, `tab{meta.name}`.`modified` desc"


def _wanted_fields(meta, display, extra):
	fields = {"name", "docstatus", "modified"}
	fields.update(display["title"])
	fields.update(display["stock"])
	for key in ("status", "amount", "currency", "date", "due", "outstanding"):
		if display[key]:
			fields.add(display[key])
	if not DISPLAY.get(meta.name):
		fields.update(_list_fields(meta))
		for col in _floor_columns(meta, display):
			fields.add(col["fieldname"])
			if col["fieldtype"] == "Dynamic Link" and meta.has_field(col["options"]):
				fields.add(col["options"])
	for key in (
		"party",
		"party_type",
		"payment_type",
		"purpose",
		"customer",
		"supplier",
		"company",
		"is_return",
		"return_against",
	):
		if meta.has_field(key):
			fields.add(key)
	for key in DISPLAY.get(meta.name, {}).get("party") or ():
		if meta.has_field(key):
			fields.add(key)
	for name in _parse(extra, []) or []:
		# Profiles may ask for more columns; only real, permlevel-0 fields of this doctype.
		df = meta.get_field(name) if isinstance(name, str) else None
		if df and not df.permlevel and df.fieldtype not in _HIDDEN_TYPES:
			fields.add(name)
	return sorted(fields - costs.hidden_fields(meta.name))


def _search_filters(meta, display, search):
	term = cstr(search).strip()[:MAX_SEARCH]
	if not term:
		return None
	fields = ["name", *display["title"]]
	for key in ("customer_name", "supplier_name", "party_name", "title", "item_name"):
		if meta.has_field(key) and key not in fields:
			fields.append(key)
	if meta.search_fields:
		for key in (f.strip() for f in meta.search_fields.split(",")):
			if key and meta.has_field(key) and key not in fields:
				fields.append(key)
	hidden = costs.hidden_fields(meta.name)
	fields = [field for field in fields if field not in hidden]
	return buscar.or_filters(meta.name, fields[:8], term)


@frappe.whitelist()
def rows(
	doctype: str,
	filters: str | list | dict | None = None,
	search: str | None = None,
	order_by: str | None = None,
	start: int | str = 0,
	limit: int | str = 30,
	fields: str | list | None = None,
):
	"""One page of display rows: the party or name as title (never the ID), the status, the amount, the document and due dates."""
	meta = _require(doctype)
	display = _display(meta)
	limit = max(1, min(cint(limit) or 30, MAX_PAGE))
	found = frappe.get_list(
		doctype,
		fields=_wanted_fields(meta, display, fields),
		filters=_filters(doctype, filters),
		or_filters=_search_filters(meta, display, search),
		order_by=_order_by(meta, display, order_by),
		limit_start=max(0, cint(start)),
		limit_page_length=limit + 1,
	)
	out = [_row(doc, display) for doc in found[:limit]]
	_party_titles(doctype, found[:limit], out)
	if not DISPLAY.get(meta.name):
		_column_titles(meta, display, found[:limit], out)
	if "_items" in (_parse(fields, []) or []):
		_items_summary(meta, out)
	_line_counts(meta, display, out)
	return {
		"rows": out,
		"has_more": len(found) > limit,
		"label": _(doctype),
		# A document that is never confirmed is never a «Borrador» either.
		"submittable": bool(meta.is_submittable),
	}


ITEMS_IN_ROW = 3


def _items_summary(meta, rows):
	"""What each listed document carries, for its row («Concha, 2 pzas y 3 más»): the first items by position and how many there are, one query for the page."""
	table = _items_table(meta)
	if not table or not rows:
		return
	child = frappe.get_meta(table.options)
	name_field = "item_name" if child.has_field("item_name") else "item_code"
	fields = ["parent", name_field, "idx"]
	fields += [f for f in ("qty", "uom") if child.has_field(f)]
	# Stock rows say where they moved: a lab or imported entry keeps its stores on the
	# rows, not the header (Stock Entry Detail s/t_warehouse, Stock Reconciliation Item warehouse).
	stores = [f for f in ("s_warehouse", "t_warehouse", "warehouse") if child.has_field(f)]
	fields += stores
	found = frappe.get_all(
		table.options,
		filters={
			"parent": ["in", [row["name"] for row in rows]],
			"parenttype": meta.name,
			"parentfield": table.fieldname,
		},
		fields=fields,
		order_by="parent asc, idx asc",
		limit_page_length=0,
	)
	by_parent = {}
	for item in found:
		by_parent.setdefault(item.parent, []).append(item)

	def first_store(items, field):
		return next((cstr(i.get(field)) for i in items if field in stores and i.get(field)), "")

	for row in rows:
		items = by_parent.get(row["name"]) or []
		row["items"] = {
			"count": len(items),
			"first": [
				{"name": cstr(i.get(name_field)), "qty": i.get("qty"), "uom": i.get("uom")}
				for i in items[:ITEMS_IN_ROW]
			],
		}
		if stores:
			row["items"]["source"] = first_store(items, "s_warehouse")
			row["items"]["target"] = first_store(items, "t_warehouse") or first_store(items, "warehouse")


def _count(doctype, filters, or_filters=None):
	from crm.api.doc import COUNT_NAME

	result = frappe.get_list(doctype, filters=filters, or_filters=or_filters, fields=[COUNT_NAME])
	return cint(result[0].total_count) if result else 0


@frappe.whitelist()
def counts(doctype: str, chips: str | dict | None = None, search: str | None = None):
	"""Counts for a list's filter chips: `{key: filters}` → `{key: count}`."""
	meta = _require(doctype)
	chips = _parse(chips, {}) or {}
	if not isinstance(chips, dict):
		frappe.throw(_("The filters could not be read."), frappe.ValidationError)
	or_filters = _search_filters(meta, _display(meta), search)
	return {
		cstr(key)[:40]: _count(doctype, _filters(doctype, value) or None, or_filters)
		for key, value in list(chips.items())[:MAX_CHIPS]
	}


@frappe.whitelist()
def floor(doctype: str):
	"""The generic floor's profile, from the meta: what a row shows (`columns`), what the list is sliced by (`facets`), the status words for its chips, the date it orders by and whether a draft exists at all (`submittable`)."""
	meta = _require(doctype)
	display = _display(meta)
	status = None
	if display["status"] and meta.get_field("status").fieldtype == "Select":
		status = [{"value": k, "label": v} for k, v in _select_choices(meta.get_field("status")).items()]
	date = meta.get_field(display["date"]) if display["date"] else None
	return {
		"label": _(doctype),
		"submittable": bool(meta.is_submittable),
		"title": list(display["title"]),
		"date": {
			"fieldname": date.fieldname,
			"fieldtype": date.fieldtype,
			"label": _(date.label) if date.label else date.fieldname,
		}
		if date
		else None,
		"status": status,
		# Cells only where `rows` carries them: a server-curated doctype (DISPLAY) reads
		# its own title, amount and date and nothing more.
		"columns": [] if DISPLAY.get(meta.name) else _floor_columns(meta, display),
		"facets": _floor_facets(meta, display),
	}


def _facet_label(facet, value, titles):
	if facet["fieldtype"] == "Check":
		return _("Yes") if cint(value) else _("No")
	if facet["fieldtype"] == "Link":
		return titles.get((facet["options"], value)) or _(cstr(value))
	return _(cstr(value))


@frappe.whitelist()
def facets(doctype: str, fields: str | dict | None = None, search: str | None = None):
	"""How many documents each value of a floor facet holds within the list's other filters: `{fieldname: filters}` → `{fieldname: {values: [{value, label, count}], more}}`."""
	from crm.api.doc import COUNT_NAME

	meta = _require(doctype)
	display = _display(meta)
	asked = _parse(fields, {}) or {}
	if not isinstance(asked, dict):
		frappe.throw(_("The filters could not be read."), frappe.ValidationError)
	allowed = {facet["fieldname"]: facet for facet in _floor_facets(meta, display)}
	or_filters = _search_filters(meta, display, search)
	out = {}
	for fieldname, filters in list(asked.items())[:MAX_CHIPS]:
		facet = allowed.get(cstr(fieldname))
		if not facet:
			frappe.throw(
				_("{0} is not a filter of {1}.").format(cstr(fieldname)[:40], _(doctype)),
				frappe.ValidationError,
			)
		groups = frappe.get_list(
			doctype,
			filters=_filters(doctype, filters) or None,
			or_filters=or_filters,
			fields=[facet["fieldname"], COUNT_NAME],
			group_by=facet["fieldname"],
			limit_page_length=MAX_FACET_GROUPS,
		)
		counted = sorted(
			(
				(group.get(facet["fieldname"]), cint(group.total_count))
				for group in groups
				if group.get(facet["fieldname"]) not in (None, "")
			),
			key=lambda pair: -pair[1],
		)
		top = counted[:FACET_VALUES]
		titles = (
			_link_titles({facet["options"]: {value for value, _count_ in top}})
			if facet["fieldtype"] == "Link"
			else {}
		)
		out[facet["fieldname"]] = {
			"values": [
				{"value": cstr(value), "label": _facet_label(facet, value, titles), "count": count}
				for value, count in top
			],
			"more": len(counted) > FACET_VALUES,
		}
	return out


# «Vistas»: a list's chip, search, sort and filters saved under a name. They live
# in CRM View Settings (the app's own views) marked with this route, which the
# CRM's sidebar and view picker skip (crm.api.views.get_views).
VIEW_ROUTE = "documentos"
MAX_VIEW_LABEL = 60
MAX_VIEWS = 50
VIEW_KEYS = ("estado", "q", "orden", "de", "de_label")


def _clean_view_query(query):
	"""The list's URL query (documentos/listState writeListQuery), nothing else."""
	query = _parse(query, {}) or {}
	if not isinstance(query, dict):
		frappe.throw(_("The filters could not be read."), frappe.ValidationError)
	out = {}
	for key, value in query.items():
		key = cstr(key)
		if (key in VIEW_KEYS or re.fullmatch(r"f_[a-z0-9_]{1,60}", key)) and isinstance(value, str):
			out[key] = value[:500]
	return out


def _can_publish_views():
	from crm.fcrm.doctype.crm_view_settings.crm_view_settings import can_publish

	return can_publish()


def _view_rows(doctype, label=None):
	View = frappe.qb.DocType("CRM View Settings")
	query = (
		frappe.qb.from_(View)
		.select(View.name, View.label, View.filters, View.public, View.user)
		.where(View.dt == doctype)
		.where(View.route_name == VIEW_ROUTE)
		.where((View.user == frappe.session.user) | (View.public == 1))
		.orderby(View.public)
		.orderby(View.label)
		.limit(MAX_VIEWS)
	)
	if label is not None:
		query = query.where(View.label == label)
	return query.run(as_dict=True)


def _check_view(name):
	from crm.fcrm.doctype.crm_view_settings.crm_view_settings import check_permission

	doc = frappe.get_doc("CRM View Settings", name)
	if doc.route_name != VIEW_ROUTE:
		frappe.throw(_("That view is not a document list view."), frappe.ValidationError)
	check_permission(doc)
	return doc


@frappe.whitelist()
def views(doctype: str):
	"""The saved views of one list: the worker's own and the team's."""
	_require(doctype)
	me = frappe.session.user
	publish = _can_publish_views()
	return {
		"views": [
			{
				"name": cstr(row.name),
				"label": row.label,
				"query": _clean_view_query(row.filters),
				"public": bool(row.public),
				"mine": row.user == me,
				"can_change": row.user == me
				or (bool(row.public) and publish)
				or "System Manager" in frappe.get_roles(),
			}
			for row in _view_rows(doctype)
		],
		"can_publish": publish,
	}


@frappe.whitelist(methods=["POST"])
def save_view(doctype: str, label: str, query: str | dict | None = None, public: int | str = 0):
	"""Save the list as it is under a name; the same name again updates that view."""
	_require(doctype)
	label = " ".join(cstr(label).split())[:MAX_VIEW_LABEL]
	if not label:
		frappe.throw(_("Give the view a name."), frappe.ValidationError)
	public = cint(public)
	if public and not _can_publish_views():
		frappe.throw(
			_("Only a manager can save a view for the whole team. Save it for yourself."),
			frappe.PermissionError,
		)
	filters = json.dumps(_clean_view_query(query), sort_keys=True)
	same = [row for row in _view_rows(doctype, label) if bool(row.public) == bool(public)]
	if same:
		doc = _check_view(same[0].name)
		doc.filters = filters
		doc.save(ignore_permissions=True)
	else:
		frappe.get_doc(
			{
				"doctype": "CRM View Settings",
				"dt": doctype,
				"route_name": VIEW_ROUTE,
				"type": "list",
				"label": label,
				"filters": filters,
				"public": public,
				"user": "" if public else frappe.session.user,
			}
		).insert(ignore_permissions=True)
	return views(doctype)


@frappe.whitelist(methods=["POST"])
def delete_view(name: str):
	doc = _check_view(name)
	doctype = doc.dt
	frappe.delete_doc("CRM View Settings", doc.name, ignore_permissions=True)
	return views(doctype)


# What asks for action in each curated list, for the hub's supporting line.
ATTENTION = {
	"Quotation": [["docstatus", "=", 1], ["status", "in", ["Open", "Replied"]]],
	"Sales Order": [
		["docstatus", "=", 1],
		["status", "in", ["To Deliver and Bill", "To Deliver", "To Bill"]],
	],
	"Delivery Note": [["docstatus", "=", 1], ["status", "=", "To Bill"]],
	"Sales Invoice": [["docstatus", "=", 1], ["status", "in", ["Overdue", "Overdue and Discounted"]]],
	"Material Request": [["docstatus", "=", 1], ["status", "in", ["Pending", "Partially Ordered"]]],
	"Purchase Order": [["docstatus", "=", 1], ["status", "in", ["To Receive and Bill", "To Receive"]]],
	"Purchase Receipt": [["docstatus", "=", 1], ["status", "=", "To Bill"]],
	"Purchase Invoice": [["docstatus", "=", 1], ["status", "in", ["Overdue", "Overdue and Discounted"]]],
}


@frappe.whitelist()
def hub(module: str = "documentos"):
	"""Per readable list of a module: drafts waiting and documents that ask for action."""
	if module not in MODULE_DOCTYPES:
		frappe.throw(_("The filters could not be read."), frappe.ValidationError)
	blocked = _blocked_modules()
	out = {}
	for doctype in MODULE_DOCTYPES[module]:
		if not readable(doctype, blocked):
			continue
		meta = frappe.get_meta(doctype)
		row = {"drafts": _count(doctype, [["docstatus", "=", 0]]) if meta.is_submittable else 0}
		if doctype in ATTENTION:
			row["attention"] = _count(doctype, ATTENTION[doctype])
		out[doctype] = row
	return out


@frappe.whitelist()
def search(q: str | None = None, limit: int | str = 8):
	"""Palette `#`: documents by number or party across the curated lists this worker reads."""
	term = cstr(q).strip().lstrip("#").strip()[:MAX_SEARCH]
	if len(term) < 2:
		return []
	limit = max(1, min(cint(limit) or 8, 20))
	blocked = _blocked_modules()
	out = []
	for doctype in (*DOCUMENTOS_DOCTYPES, "Stock Entry", "Stock Reconciliation"):
		if not readable(doctype, blocked):
			continue
		meta = frappe.get_meta(doctype)
		display = _display(meta)
		fields = _wanted_fields(meta, display, None)
		found = frappe.get_list(
			doctype,
			fields=fields,
			or_filters=_search_filters(meta, display, term),
			order_by=f"`tab{doctype}`.`modified` desc",
			limit_page_length=3,
		)
		for doc in found:
			row = _row(doc, display)
			row["doctype"] = doctype
			out.append(row)
	out.sort(key=lambda row: row["modified"], reverse=True)
	return out[:limit]


def listable_doctypes():
	"""Every document type the worker can read and list here, by Spanish label: no child, single or virtual type, nothing from a blocked module."""
	from unidecode import unidecode

	user = frappe.get_user()
	# UserPermissions fills can_read/can_create lazily: ask through the getter.
	readable = set(user.get_can_read())
	if not readable:
		return []
	can_create = set(user.can_create)
	can_report = set(user.can_get_report)
	blocked = _blocked_modules()
	out = []
	for row in frappe.get_all(
		"DocType",
		filters={"istable": 0, "issingle": 0, "is_virtual": 0},
		fields=["name", "module"],
		order_by="name asc",
	):
		if row.name not in readable or row.module in blocked:
			continue
		out.append(
			{
				"doctype": row.name,
				"label": _(row.name),
				"module": _(row.module),
				"create": row.name in can_create,
				"report": row.name in can_report,
			}
		)
	out.sort(key=lambda row: unidecode(row["label"].lower()))
	return out


@frappe.whitelist()
def doctypes(search: str | None = None):
	"""«Todos los tipos»: document types the worker can read, by their Spanish name."""
	term = cstr(search).strip()[:MAX_SEARCH]
	return [row for row in listable_doctypes() if buscar.matches(term, row["label"], row["doctype"])][:60]


def _person(user):
	"""A worker's full name; «Sistema» for automation; never an email."""
	if not user or user in ("Administrator", "Guest"):
		return _("System")
	name = get_fullname(user) or ""
	if not name or "@" in name:
		local = cstr(user).split("@")[0].replace(".", " ").replace("_", " ").strip()
		return local.title() if local else _("Someone")
	return name


def _behind(doctype, doc):
	"""The person the assistant wrote this record for: `Captura Contable.requested_by` of the capture that created it, when the bot (doco's agent user) owns the record."""
	if "doco" not in frappe.get_installed_apps():
		return None
	try:
		from doco.docoutils.books.actors import is_agent
	except ImportError:  # a doco older than the helper: the record is the owner's
		return None

	if not is_agent(doc.owner):
		return None
	return (
		frappe.db.get_value(
			"Captura Contable",
			{"created_doc_type": doctype, "created_doc": doc.name, "requested_by": ("is", "set")},
			"requested_by",
		)
		or None
	)


def _made_by(doctype, doc):
	"""Who made the record, and through whom: `(person, None)` for a person's own record, `(person, agent)` when the assistant built it for them («Ernesto · con Contabot»)."""
	behind = _behind(doctype, doc)
	if behind:
		return _person(behind), _person(doc.owner)
	return _person(doc.owner), None


def _actions(doc):
	meta = doc.meta
	docstatus = cint(doc.docstatus)
	# frappe.has_permission does not msgprint a denial; Document.has_permission does, once per ptype.
	has = lambda ptype: bool(frappe.has_permission(doc.doctype, ptype, doc=doc))  # noqa: E731
	can_create = False
	if frappe.has_permission(doc.doctype, "create"):
		can_create = True
	submittable = bool(meta.is_submittable)
	out = {}

	def put(key, allowed, reason=None):
		out[key] = {"allowed": bool(allowed), "reason": None if allowed else reason}

	no_perm = _("Your user does not have this permission.")
	put("edit", docstatus == 0 and has("write"), _("Only a draft can be edited.") if docstatus else no_perm)
	put("submit", submittable and docstatus == 0 and has("submit"), no_perm if docstatus == 0 else None)
	put(
		"cancel",
		submittable and docstatus == 1 and has("cancel"),
		_("Only a confirmed document can be cancelled.") if docstatus != 1 else no_perm,
	)
	put(
		"amend",
		submittable and docstatus == 2 and has("amend") and can_create,
		_("Only a cancelled document can be amended.") if docstatus != 2 else no_perm,
	)
	put(
		"delete",
		docstatus != 1 and has("delete"),
		_("Cancel it first; a confirmed document cannot be deleted.") if docstatus == 1 else no_perm,
	)
	put("duplicate", can_create and not meta.allow_copy, no_perm)
	put("comment", True)
	put("assign", has("read"))
	put("attach", has("write") or docstatus == 1, no_perm)
	put("share", has("share"), no_perm)
	put("print", has("print"), no_perm)
	put("email", has("email"), no_perm)
	# The mappers this document offers («Pedir», «Facturar»): a next step needs create on its target.
	for (source, key), (_path, target) in MAKERS.items():
		if source == doc.doctype and docstatus == 1:
			put(
				f"make_{key}",
				_may_make(source, key, target),
				_("Payments are made by an accounts manager; ask them to pay it.")
				if key == "payment" and source in PAYS_OUT
				else no_perm,
			)
	# Shell D12: «Repetir cada…» (Auto Repeat) with the reason in words when it cannot.
	from crm.api.automatizaciones import accion_repetir

	repeat_ok, repeat_reason = accion_repetir(doc)
	put("auto_repeat", repeat_ok, repeat_reason)
	return out


def _link_title(doctype, value):
	"""The title of a linked record when its doctype names records by a title field."""
	if not doctype or not value or not _exists(doctype):
		return None
	meta = frappe.get_meta(doctype)
	field = meta.title_field if meta.title_field and meta.title_field != "name" else None
	if not field and meta.show_title_field_in_link:
		field = meta.title_field
	if not field or not meta.has_field(field):
		return None
	try:
		return frappe.db.get_value(doctype, value, field)
	except Exception:
		return None


# Bookkeeping a worker never reads in Datos: the header, items and totals already show the rest.
_DATOS_SKIP = {
	"naming_series",
	"status",
	"title",
	"conversion_rate",
	"plc_conversion_rate",
	"price_list_currency",
	"rounding_adjustment",
	"rounded_total",
	"grand_total",
	"net_total",
	"total",
	"total_qty",
	"total_net_weight",
	"total_taxes_and_charges",
	"outstanding_amount",
	"discount_amount",
	"language",
	"letter_head",
	"select_print_heading",
	"group_same_items",
	"disable_rounded_total",
	"amount_eligible_for_commission",
	"ignore_pricing_rule",
	"apply_discount_on",
	"set_posting_time",
	"posting_time",
	"auto_repeat",  # Conexiones shows the repeat; Datos would show its raw ID
	"transaction_time",  # a pedido's «Hora 16:28:2.303451»: the date says enough
	"party_account_currency",
	"is_internal_customer",
	"is_internal_supplier",
	"scan_barcode",
	"company_address",
	"company_address_display",
	"address_display",
	"shipping_address",
	"contact_display",
	"customer_group",
	"territory",
	"other_charges_calculation",
	"tc_name",
	"customer_name_in_arabic",
	"return_kind",
	"source_exchange_rate",
	"target_exchange_rate",
	"paid_from_account_currency",
	"paid_to_account_currency",
	"paid_from_account_type",
	"paid_to_account_type",
	# Purchase documents (D3 walk): printed addresses, the company's own billing address,
	# reverse charge (not used in Mexico) and the tax subtotals the totals already show.
	"billing_address",
	"billing_address_display",
	"shipping_address_display",
	"dispatch_address",
	"dispatch_address_display",
	"reverse_charge",
	"recoverable_reverse_charge",
	"taxes_and_charges_added",
	"taxes_and_charges_deducted",
}
_DATOS_PREFIXES = ("base_", "per_", "total_billing", "in_words", "advance_", "posa_")
# Bookkeeping links a worker does not read on a document (accounts, price lists, templates).
_DATOS_LINK_SKIP = {
	"Account",
	"Cost Center",
	"Price List",
	"Sales Taxes and Charges Template",
	"Purchase Taxes and Charges Template",
	"Item Tax Template",
	"Terms and Conditions",
	"Tax Category",
	"POS Profile",
	"POS Opening Shift",
	"POS Opening Entry",
	"Letter Head",
	"Print Heading",
	"Finance Book",
	"Accounting Dimension",
}
# …except on the record they are about: a price without its list says nothing.
_DATOS_LINK_KEEP = {"Item Price": {"Price List"}}
# depends_on of the plain «show when this field is set» kind: eval:doc.is_financed
_DEPENDS_ON_FIELD = re.compile(r"^eval:\s*doc\.([a-z_][a-z0-9_]*)\s*$")
# A machine reference (request ids, hashes): no spaces, long, digits and separators.
_MACHINE_ID = re.compile(r"^(?=.*\d)[A-Za-z0-9]+[-_.][A-Za-z0-9_.-]{10,}$")
# A moment Frappe keeps as text (User.last_login is a Read Only field).
_MOMENT = re.compile(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$")


# Lists of words ERPNext keeps as doctypes: read translated, never as a link.
_DATOS_WORDS = {"Gender", "Employment Type", "Salutation"}


def _is_json(text) -> bool:
	try:
		return isinstance(json.loads(text), dict | list)
	except ValueError:
		return False


def _bookkeeping_link(doctype, df) -> bool:
	return (
		df.fieldtype == "Link"
		and df.options in _DATOS_LINK_SKIP
		and df.options not in _DATOS_LINK_KEEP.get(doctype, ())
	)


def _data_fields(doc, skip=()):
	"""Datos: fields with a value, labelled in the worker's language, by meta order."""
	out = []
	for df in doc.meta.fields:
		if df.fieldtype in _HIDDEN_TYPES or df.hidden or df.fieldname not in doc.__dict__:
			continue
		name = df.fieldname
		if (
			name in _DATOS_SKIP
			or name in skip
			or name.startswith(_DATOS_PREFIXES)
			or name.endswith("_in_words")
		):
			continue
		# A field Desk shows only under a switch (`eval:doc.is_financed`): not when it is off
		# («Cumplimiento: Faltante» on every invoice that was never financed).
		gate = _DEPENDS_ON_FIELD.match(df.depends_on or "")
		if gate and not doc.get(gate.group(1)):
			continue
		if name == "currency" and doc.get("currency") == frappe.get_cached_value(
			"Company", doc.get("company"), "default_currency"
		):
			continue
		value = doc.get(df.fieldname)
		if value in (None, "", 0, 0.0) and df.fieldtype not in ("Check",):
			continue
		# Switches read as noise on a document («Impreso: Sí»); the edit sheet shows them.
		if df.fieldtype == "Check":
			continue
		if _bookkeeping_link(doc.doctype, df):
			continue
		if df.fieldtype == "Data" and isinstance(value, str) and _MACHINE_ID.match(value) and not df.options:
			continue
		# What a program wrote for itself («[[1.0, 80.0]]», «{"fecha": …}»).
		if isinstance(value, str) and value[:1] in ("[", "{") and _is_json(value):
			continue
		row = {
			"fieldname": df.fieldname,
			"label": _(df.label) if df.label else df.fieldname,
			"fieldtype": df.fieldtype,
			"options": df.options if df.fieldtype in ("Link", "Select", "Currency") else None,
			"value": value,
		}
		if df.fieldtype == "Link" and df.options == "DocType":
			row["title"] = _(value)
		elif df.fieldtype == "Link" and df.options in _DATOS_WORDS:
			# A word from a short list («Male», «Full-time»), not a record to open.
			row |= {"title": _(value), "options": None}
		elif df.fieldtype == "Link":
			row["title"] = _link_title(df.options, value)
		elif df.fieldtype == "Dynamic Link":
			row["link_doctype"] = doc.get(df.options)
			row["title"] = _link_title(doc.get(df.options), value)
		elif df.fieldtype == "Select" and isinstance(value, str):
			row["title"] = _yes_no(df, value) or _(value)
		elif df.fieldtype in ("Text Editor", "Text", "Small Text", "Long Text"):
			row["value"] = strip_html(cstr(value))[:600]
		elif df.fieldtype in ("Read Only", "Data") and _MOMENT.match(cstr(value)):
			row["fieldtype"] = "Datetime"
		out.append(row)
		if len(out) >= 60:
			break
	return out


_YES_NO = {"Y": True, "N": False, "Yes": True, "No": False}


def _yes_no(df, value):
	"""A Select that is a switch in disguise (options Y/N or Yes/No) reads Sí/No, never «N»."""
	options = {o.strip() for o in cstr(df.options).split("\n") if o.strip()}
	if options and options <= set(_YES_NO) and value in _YES_NO:
		return _("Yes") if _YES_NO[value] else _("No")
	return None


def _header_fields(display):
	out = set(display["title"])
	for key in ("status", "amount", "date", "due", "outstanding"):
		if display[key]:
			out.add(display[key])
	return out


def _items(doc):
	if doc.doctype == "Serial and Batch Bundle":
		return None  # one product; its rows are the serials (documentos_tablas)
	table = None
	for df in doc.meta.get_table_fields():
		if df.fieldname == "items" or frappe.get_meta(df.options).has_field("item_code"):
			table = df
			break
	if not table:
		return None
	# An invoice's delivered_qty only moves for an Entrega made FROM it; one billed from an
	# Entrega or a Pedido keeps 0 and would read «Entregado 0». An Entrega's received_qty is
	# for transfers between own stores («Recibido 0» on a sale). The chain says what moved.
	skip = {
		"Sales Invoice": {"delivered_qty"},
		"POS Invoice": {"delivered_qty"},
		"Delivery Note": {"received_qty"},
	}.get(doc.doctype, set())
	# A stock count says what it changed: «antes 10 · ahora 7 · diferencia -3».
	fields = (*_ITEM_FIELDS, *_ITEM_EXTRAS.get(doc.doctype, ()))
	rows = []
	for row in doc.get(table.fieldname) or []:
		rows.append(
			{
				"name": row.name,
				"_idx": cint(row.idx),
				**{f: row.get(f) for f in fields if f not in skip and row.get(f) not in (None, "")},
			}
		)
	return {"fieldname": table.fieldname, "label": _(table.label or "Items"), "rows": rows}


def _taxes(doc):
	if not doc.meta.has_field("taxes"):
		return []
	return [
		{
			"description": cstr(row.get("description"))[:120],
			"amount": row.get("tax_amount"),
			"rate": row.get("rate"),
		}
		for row in doc.get("taxes") or []
		if row.get("tax_amount")
	]


# ERPNext names these by a hash whatever their naming rule says.
_HASHED = frozenset({"GL Entry", "Payment Ledger Entry", "Stock Ledger Entry"})


def _random_name(meta) -> bool:
	"""True when the doctype names its records at random (ToDo's «t68pjubv9e»)."""
	if meta.name in _HASHED:
		return True
	rule = (meta.autoname or "").strip().lower()
	return rule in ("hash", "uuid") or meta.get("naming_rule") == "Random"


# Where to reach the record's person, in order: the document's own contact, then the party's.
_REACH_FIELDS = {
	"phone": ("contact_mobile", "mobile_no", "contact_phone", "phone"),
	"email": ("contact_email", "email_id", "email"),
}


def _reach(doc, party):
	"""The phone and email the record's call, WhatsApp and mail icons use ("" when none)."""

	def first(source, meta, kind):
		for field in _REACH_FIELDS[kind]:
			if meta.has_field(field) and cstr(source.get(field)).strip():
				return cstr(source.get(field)).strip()
		return ""

	reach = {kind: first(doc, doc.meta, kind) for kind in _REACH_FIELDS}
	missing = [kind for kind, value in reach.items() if not value]
	if missing and party and frappe.has_permission(party["doctype"], "read", party["name"]):
		meta = frappe.get_meta(party["doctype"])
		fields = [f for kind in missing for f in _REACH_FIELDS[kind] if meta.has_field(f)]
		values = (
			frappe.db.get_value(party["doctype"], party["name"], fields, as_dict=True) if fields else None
		)
		for kind in missing:
			reach[kind] = first(values or {}, meta, kind)
	return reach


def _header(doc, display):
	row = _row(doc, display)
	party = None
	spec = DISPLAY.get(doc.doctype, {}).get("party")
	if spec:
		party_type = spec[0] if spec[0][:1].isupper() else doc.get(spec[0])
		party_name = doc.get(spec[1])
		if party_type and party_name:
			party = {
				"doctype": party_type,
				"name": party_name,
				"title": row["title"] or _link_title(party_type, party_name),
			}
	return {
		"title": row["title"],
		"number": doc.name,
		# A hash or UUID name is no document number: the app bar leaves it out.
		"random_name": _random_name(doc.meta),
		"status": row["status"],
		"docstatus": row["docstatus"],
		"amount": row["amount"],
		"currency": row["currency"] or doc.get("currency"),
		"date": row["date"],
		"due": row["due"],
		"outstanding": row["outstanding"],
		"party": party,
		"reach": _reach(doc, party),
		"company": doc.get("company"),
		"is_return": cint(doc.get("is_return")),
		"amended_from": doc.get("amended_from"),
	}


def _connections(doc):
	"""Desk's Conexiones: the dashboard's groups with counts; each chip names the filter that opens the target list scoped to this record."""
	from frappe.desk.notifications import get_open_count

	try:
		data = doc.meta.get_dashboard_data()
	except Exception:
		return []
	if not data or not data.get("transactions"):
		return []
	# A dashboard can name a doctype no installed app ships (ERPNext 16.52 lists «Item Standard
	# Cost» on Item); Frappe's counter would raise on it and take the whole record down.
	blocked = _blocked_modules()
	for group in data.get("transactions"):
		group["items"] = [t for t in group.get("items") or [] if readable(t, blocked)]
	items = [t for group in data.get("transactions") for t in group["items"]]
	if not items:
		return []
	try:
		found = (get_open_count(doc.doctype, doc.name, items) or {}).get("count") or {}
	except frappe.PermissionError:
		return []
	counts = {}
	for entry in (found.get("external_links_found") or []) if isinstance(found, dict) else []:
		counts[entry["doctype"]] = entry
	for entry in (found.get("internal_links_found") or []) if isinstance(found, dict) else []:
		counts[entry["doctype"]] = entry
	fieldname = data.get("fieldname")
	non_standard = data.get("non_standard_fieldnames") or {}
	groups = []
	for group in data.get("transactions"):
		items = []
		for target in group["items"]:
			entry = counts.get(target) or {}
			count = entry.get("count")
			names = entry.get("names")
			if names:
				filters = [[target, "name", "in", names]]
			else:
				field = non_standard.get(target, fieldname)
				filters = [[_field_doctype(target, field), field, "=", doc.name]] if field else None
			items.append(
				{
					"doctype": target,
					"label": _(target),
					"count": count if isinstance(count, int) else None,
					"open_count": entry.get("open_count") or 0,
					"filters": filters,
				}
			)
		if items:
			groups.append({"label": _(group.get("label") or ""), "items": items})
	return groups


def _field_doctype(doctype, fieldname):
	"""The doctype (parent or a child table) that holds `fieldname`, for a list filter."""
	meta = frappe.get_meta(doctype)
	if meta.has_field(fieldname) or fieldname in _STANDARD:
		return doctype
	for df in meta.get_table_fields():
		if frappe.get_meta(df.options).has_field(fieldname):
			return df.options
	return doctype


# A Version row keeps what was saved, and Frappe's get_diff already formatted the values
# for the worker's locale. Actividad reads the change itself, not only a field count:
# «Monto: $2,000.00 → $2,500.00», «+1 Funda iPhone», «Cantidad 1 → 2». The payload stays
# small (it feeds a phone) and private: only fields this user may read.
MAX_DIFF_FIELDS = 6
MAX_DIFF_TEXT = 80
MAX_DIFF_ROWS = 6
MAX_ROW_CHANGES = 3
# Bookkeeping, printed addresses and fields that duplicate another one: a worker never
# reads them as «what changed». Totals and status do stay (that is the whole point).
_DIFF_SKIP = frozenset(_STANDARD) | {
	"naming_series",
	"title",
	"language",
	"letter_head",
	"select_print_heading",
	"posting_time",
	"transaction_time",
	"scan_barcode",
	"amended_from",
	"amendment_date",
	"conversion_rate",
	"plc_conversion_rate",
	"price_list_currency",
	"party_account_currency",
	"company_address",
	"company_address_display",
	"address_display",
	"shipping_address",
	"shipping_address_display",
	"billing_address",
	"billing_address_display",
	"dispatch_address",
	"dispatch_address_display",
	"other_charges_calculation",
	"auto_repeat",
	"tc_name",
	"terms",
	"terms_and_conditions",
	"rounding_adjustment",
	"base_rounding_adjustment",
}
_TEXT_TYPES = ("Text", "Small Text", "Long Text", "Text Editor", "Markdown Editor")
_TABLE_TYPES = ("Table", "Table MultiSelect")
# Child columns a save derives from another one («stock_qty» from «qty», «base_amount»
# from «amount», net/valuation rates): the ledger keeps the worker's own entry.
_ROW_DIFF_SKIP = frozenset(
	{
		"stock_qty",
		"received_qty",
		"conversion_factor",
		"stock_uom",
		"uom",
		"net_rate",
		"net_amount",
		"valuation_rate",
		"base_rate",
		"base_amount",
		"base_net_rate",
		"base_net_amount",
		"billed_amt",
		"available_stock_qty",
		"expense_account",
		"cost_center",
		"project",
		# Tax and payment rows only mirror the header totals a save recalculates
		# («tax_amount», «total», «payment_amount», «outstanding»): the header diff
		# already tells that money moved, so they do not make a row event of their own.
		"tax_amount",
		"tax_amount_after_discount_amount",
		"total",
		"payment_amount",
		"outstanding",
	}
)
# What a worker changed in a row first: the item, then how much, then the rest.
_ROW_CHANGE_ORDER = {"item_code": 0, "item_name": 0, "qty": 1, "rate": 2, "amount": 2, "warehouse": 3}
_NUMBERS = re.compile(r"-?\d[\d,\s]*(?:\.\d+)?")
# How a child row names itself in the ledger: the item, a description, a payment line, a
# contact's address, phone or linked record. A row with none of these only counts.
_ROW_TITLES = (
	"item_name",
	"item_code",
	"description",
	"payment_term",
	"mode_of_payment",
	"email_id",
	"phone",
	"link_title",
	"link_name",
)


def _diff_field(value, limit=MAX_DIFF_TEXT):
	"""One line of text: whitespace collapsed and cut, never an HTML dump."""
	text = " ".join(cstr(value).split())
	return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _as_number(value):
	"""The number behind a Version value (it may already be formatted: «$ 1,290.00»)."""
	if isinstance(value, bool):
		return None
	if isinstance(value, int | float):
		return float(value)
	match = _NUMBERS.search(cstr(value))
	if not match:
		return None
	try:
		return float(match.group(0).replace(",", "").replace(" ", ""))
	except ValueError:
		return None


def _diff_side(df, value):
	"""`(type, value)` for one side of a change, as the ledger shows it."""
	if value is None or value == "":
		return "text", ""
	if df.fieldtype == "Check":
		return "text", _("Yes") if cint(value) else _("No")
	# A User link holds a login: the ledger names the person instead.
	if df.fieldtype == "Link" and df.options == "User":
		return "text", _person(value)
	if df.fieldtype in ("Currency", "Float", "Int", "Percent"):
		number = _as_number(value)
		if number is not None:
			return {"Currency": "money", "Percent": "percent"}.get(df.fieldtype, "number"), number
	if df.fieldtype == "Select":
		return "text", _diff_field(_(cstr(value)))
	if df.fieldtype in _TEXT_TYPES:
		return "text", _diff_field(strip_html(cstr(value)))
	return "text", _diff_field(value)


def _diff_fields(doc):
	"""Field metadata this worker may read: permlevel, mask, hidden and password rules."""
	meta = doc.meta
	allowed = set(meta.get_permlevel_access("read") or [])
	masked = {df.fieldname for df in meta.get_masked_fields() or []} | costs.hidden_fields(doc.doctype)
	out = {}
	for df in meta.fields:
		if not df.fieldname or df.fieldname in masked or df.hidden:
			continue
		# A table field stays in the map: its label names the rows and without it the
		# worker cannot read the rows at all.
		if df.fieldtype in _HIDDEN_TYPES and df.fieldtype not in _TABLE_TYPES:
			continue
		if df.permlevel and df.permlevel not in allowed:
			continue
		out[df.fieldname] = df
	return out


def _skip_diff_field(field, df):
	"""True for a field whose value is bookkeeping, a duplicate or not in the doctype."""
	if not df or not df.label or df.fieldname in _DIFF_SKIP:
		return True
	return cstr(field).startswith(_DATOS_PREFIXES)


def _reset_noise(old, new):
	"""Frappe re-saves inherited or optional columns as empty → null on every save («tax_code»: "" → null, «discount»: 0 → null): not something the worker changed."""
	return new is None and (old is None or old == "" or old == 0)


def _changed_diff(fields, changed):
	"""The changed fields with their old → new values, capped for a phone."""
	candidates = []
	for entry in changed:
		if not isinstance(entry, list | tuple) or len(entry) < 3:
			continue
		field, old, new = entry[0], entry[1], entry[2]
		df = fields.get(cstr(field))
		if _skip_diff_field(field, df):
			continue
		old_kind, old_value = _diff_side(df, old)
		new_kind, new_value = _diff_side(df, new)
		if old_value == new_value:
			continue
		kind = new_kind if new_value != "" else old_kind
		candidates.append({"label": _(df.label), "type": kind, "from": old_value, "to": new_value})
	# One save writes the same amount under several labels («Total» and «Grand Total»):
	# keep the last the meta lists (the record's own number) and drop its twins.
	seen = set()
	out = []
	for change in reversed(candidates):
		if change["type"] in ("money", "number", "percent"):
			key = (change["type"], cstr(change["from"]), cstr(change["to"]))
			if key in seen:
				continue
			seen.add(key)
		out.append(change)
	out.reverse()
	return out[:MAX_DIFF_FIELDS], max(0, len(out) - MAX_DIFF_FIELDS)


def _row_meta(doc, table):
	"""The child table's meta with this worker's readable permlevels and masked fields."""
	table_df = doc.meta.get_field(cstr(table))
	if not table_df or not table_df.options:
		return None, set(), set()
	try:
		child = frappe.get_meta(table_df.options)
	except Exception:
		return None, set(), set()
	allowed = set(doc.meta.get_permlevel_access("read") or [])
	masked = {df.fieldname for df in child.get_masked_fields(parenttype=doc.doctype) or []}
	return child, allowed, masked | costs.hidden_fields(table_df.options)


def _is_item_table(doc, fieldname, child=None):
	"""True when `fieldname` is the document's item table (rows carry an item_code)."""
	if child is not None:
		return child.has_field("item_code")
	df = doc.meta.get_field(cstr(fieldname))
	if not df or df.fieldtype not in _TABLE_TYPES or not df.options:
		return False
	try:
		return frappe.get_meta(df.options).has_field("item_code")
	except Exception:
		return False


def _row_title(row, child=None, allowed=(), masked=()):
	"""The row as a worker names it: the item, else a short description (readable fields)."""
	if not row:
		return ""
	for key in _ROW_TITLES:
		value = row.get(key)
		if not value:
			continue
		if child is not None:
			df = child.get_field(key)
			if not df or df.hidden or df.fieldtype in _HIDDEN_TYPES:
				continue
			if df.fieldname in masked or (df.permlevel and df.permlevel not in allowed):
				continue
		return _diff_field(strip_html(cstr(value)), 40)
	return ""


def _find_row(doc, table, name):
	for row in doc.get(cstr(table)) or []:
		if cstr(row.name) == cstr(name):
			return row
	return None


def _child_changes(doc, table, diffs, child=None, allowed=None, masked=None):
	"""A changed row's own fields, without the reset-to-default noise, private fields out."""
	if child is None:
		child, allowed, masked = _row_meta(doc, table)
	if child is None:
		return []
	out = []
	for entry in diffs or []:
		if not isinstance(entry, list | tuple) or len(entry) < 3:
			continue
		field, old, new = entry[0], entry[1], entry[2]
		df = child.get_field(cstr(field))
		if _skip_diff_field(field, df) or df.hidden or df.fieldtype in _HIDDEN_TYPES:
			continue
		if df.fieldname in masked or df.fieldname in _ROW_DIFF_SKIP:
			continue
		if df.permlevel and df.permlevel not in allowed:
			continue
		if _reset_noise(old, new):
			continue
		old_kind, old_value = _diff_side(df, old)
		new_kind, new_value = _diff_side(df, new)
		if old_value == new_value:
			continue
		kind = new_kind if new_value != "" else old_kind
		out.append(
			(
				_ROW_CHANGE_ORDER.get(df.fieldname, 4),
				len(out),
				{"label": _(df.label), "type": kind, "from": old_value, "to": new_value},
			)
		)
	out.sort(key=lambda item: (item[0], item[1]))
	return [change for _, _, change in out[:MAX_ROW_CHANGES]]


def _row_diff(doc, fields, data):
	"""Rows added, removed and changed: which item and how much, plus a count per table."""
	added = data.get("added") or []
	removed = data.get("removed") or []
	changed = data.get("row_changed") or []
	tables = {}
	meta_cache = {}
	items = {"added": [], "removed": [], "changed": []}

	def label_for(fieldname):
		df = fields.get(cstr(fieldname))
		return _(df.label) if df is not None and df.label else _diff_field(fieldname)

	def bump(fieldname):
		entry = tables.setdefault(cstr(fieldname), {"label": label_for(fieldname), "count": 0})
		entry["count"] += 1

	def row_meta(fieldname):
		key = cstr(fieldname)
		if key not in meta_cache:
			meta_cache[key] = _row_meta(doc, key)
		return meta_cache[key]

	def readable_table(fieldname):
		return cstr(fieldname) in fields

	def detail(rows, brief):
		for entry in rows:
			if not isinstance(entry, list | tuple) or len(entry) < 2:
				continue
			if not readable_table(entry[0]):
				continue
			bump(entry[0])
			row = entry[1]
			child, allowed, masked = row_meta(entry[0])
			if not isinstance(row, dict):
				continue
			title = _row_title(row, child, allowed, masked)
			# A row that cannot name itself (a payment schedule line) only adds to the count;
			# an item row is detailed even untitled («Artículo»).
			if not title and not _is_item_table(doc, entry[0], child):
				continue
			if len(items[brief]) < MAX_DIFF_ROWS:
				items[brief].append(
					{
						"label": title,
						"qty": _as_number(row.get("qty")),
						"amount": None if "amount" in masked else _as_number(row.get("amount")),
					}
				)

	def changed_rows(rows):
		for entry in rows:
			if not isinstance(entry, list | tuple) or len(entry) < 4:
				continue
			table, name, diffs = entry[0], entry[2], entry[3]
			if not readable_table(table):
				continue
			child, allowed, masked = row_meta(table)
			meaningful = _child_changes(doc, table, diffs, child, allowed, masked)
			if not meaningful:
				continue
			bump(table)
			if len(items["changed"]) >= MAX_DIFF_ROWS:
				continue
			title = _row_title(_find_row(doc, table, name), child, allowed, masked)
			if title or _is_item_table(doc, table, child):
				items["changed"].append({"label": title, "changes": meaningful})

	detail(added, "added")
	detail(removed, "removed")
	changed_rows(changed)
	return sum(table["count"] for table in tables.values()), list(tables.values()), items


def _version_event(doc, row):
	try:
		data = json.loads(row.data or "{}")
	except ValueError:
		return None
	changed = data.get("changed") or []
	for field, old, new in changed:
		if field == "docstatus":
			kind = {(0, 1): "submit", (1, 2): "cancel"}.get((cint(old), cint(new)))
			if kind:
				return {"kind": kind}
	# A save that writes null over 0.00 («Importe reclamado: $0.00 → —») changed nothing.
	changed = [c for c in changed if not (len(c) >= 3 and _reset_noise(c[1], c[2]))]
	fields = _diff_fields(doc)
	# A person's record (Equipo's Employee) reads as the steps the owner took, not a ledger.
	read_steps = documentos_pasos.reader(doc.doctype)
	if read_steps:
		rows = _row_diff(doc, fields, data)[0]
		steps = read_steps(changed, fields, rows)
		return {"kind": "edit", "steps": steps} if steps else None
	labels = []
	for field, _old, _new in changed:
		df = fields.get(cstr(field))
		if not df or not df.label or df.hidden or df.read_only or df.fieldname in _DATOS_SKIP:
			continue
		labels.append(_(df.label))
	changes, changes_more = _changed_diff(fields, changed)
	rows, tables, items = _row_diff(doc, fields, data)
	if not labels and not rows and not changes:
		return None
	event = {
		"kind": "edit",
		"fields": labels[:3],
		"more": max(0, len(labels) - 3),
		"rows": rows,
		"changes": changes,
		"tables": tables,
	}
	if any(items.values()):
		event["items"] = items
	if changes_more:
		event["changes_more"] = changes_more
	return event


def _timeline(doc):
	"""Actividad: who did what and when, newest first, with full names (never emails)."""
	from frappe.desk.form.load import add_comments, get_assignments, get_attachments, get_versions

	info = frappe._dict()
	add_comments(doc, info)
	who, via = _made_by(doc.doctype, doc)
	events = [{"kind": "create", "at": cstr(doc.creation), "who": who, **({"via": via} if via else {})}]
	for row in get_versions(doc):
		event = _version_event(doc, frappe._dict(row))
		if event:
			event.update({"at": cstr(row.get("creation")), "who": _person(row.get("owner"))})
			events.append(event)
	for c in info.comments:
		events.append(
			{
				"kind": "comment",
				"at": cstr(c.creation),
				"who": _person(c.owner),
				"text": unescape(strip_html(cstr(c.content).replace("<br>", "\n")))[:600],
				"id": c.name,
			}
		)
	for key, kind in (
		("assignment_logs", "assignment"),
		("attachment_logs", "attachment"),
		("info_logs", "info"),
		("shared", "share"),
		("workflow_logs", "workflow"),
	):
		for c in info.get(key) or []:
			events.append(
				{
					# ERPNext's set_status notes the new status as a «Label» comment
					# («To Bill», or «Por facturar» when written in Spanish).
					"kind": "status" if c.get("comment_type") == "Label" else kind,
					"at": cstr(c.creation),
					"who": _person(c.owner),
					"text": strip_html(cstr(c.content))[:300],
					# A file taken off the record says so («quitó el archivo …»).
					**({"removed": True} if c.get("comment_type") == "Attachment Removed" else {}),
				}
			)
	events.extend(_room_events(doc))
	events.sort(key=lambda e: e["at"], reverse=True)
	assigned = [
		{"user": row.owner, "name": _person(row.owner)}
		for row in get_assignments(doc.doctype, doc.name)
		if row.get("owner")
	]
	attachments = [
		{"name": row.name, "file_name": row.file_name, "file_url": row.file_url, "is_private": row.is_private}
		for row in get_attachments(doc.doctype, doc.name)
	]
	return {
		"events": events[:80],
		"assigned": assigned,
		"attachments": attachments,
		"tags": _tags_of(doc.doctype, doc.name),
		"shared": _shared_with(doc),
		# what the record's Actividad offers this worker (Etiquetar, Compartir, Correo);
		# frappe.has_permission asks without the denial toast Document.has_permission prints
		"can": {
			key: bool(frappe.has_permission(doc.doctype, ptype, doc=doc))
			for key, ptype in (("tag", "write"), ("share", "share"), ("email", "email"))
		},
	}


def _room_events(doc):
	"""The record's room messages (crm.salas) for a member of the room; nobody else sees them."""
	from crm.salas import messages

	try:
		items = messages.timeline_messages(doc.doctype, doc.name)
	except Exception:
		frappe.log_error(title="Salas: timeline", reference_doctype=doc.doctype, reference_name=doc.name)
		return []
	return [
		{
			"kind": "sala",
			"at": item["at"],
			"who": item["who"],
			"text": item["text"],
			"room": item["room"],
			"files": item["files"],
		}
		for item in items
	]


def _tags_of(doctype, name):
	value = frappe.db.get_value(doctype, name, "_user_tags", ignore=True) or ""
	return [t.strip() for t in cstr(value).split(",") if t.strip()]


def _shared_with(doc):
	"""Who else reads this record through a share: people by full name, and «everyone»."""
	rows = frappe.get_all(
		"DocShare",
		filters={"share_doctype": doc.doctype, "share_name": cstr(doc.name)},
		fields=["user", "everyone", "write"],
		order_by="creation asc",
	)
	return [
		{
			"user": row.user or "",
			"name": _("Everyone") if row.everyone else _person(row.user),
			"everyone": bool(row.everyone),
			"write": bool(row.write),
		}
		for row in rows
		if row.everyone or row.user
	]


def _workflow_state(doc):
	"""`{value, label}` of the active Workflow's state on this record, or None."""
	name = get_workflow_name(doc.doctype)
	if not name:
		return None
	field = frappe.get_cached_value("Workflow", name, "workflow_state_field") or "workflow_state"
	value = cstr(doc.get(field)).strip()
	return {"value": value, "label": _(value)} if value else None


def _parts(doc):
	display = _display(doc.meta)
	return {
		"header": _header(doc, display),
		"fields": _data_fields(doc, skip=_header_fields(display)),
		"actions": _actions(doc),
		# Shell D12: the hero chip reads the workflow's state («Aprobada»), not the docstatus.
		"workflow_state": _workflow_state(doc),
		"activity": _timeline(doc),
	}


def record_parts(doc):
	"""What a change on `doc` moves on its record page (header, Datos, actions, workflow state, Actividad, the read fields), as `record` shows them; None when the worker may not open these documents here."""
	if not readable(doc.doctype):
		return None
	doc.apply_fieldlevel_read_permissions()
	costs.strip(doc)
	return {
		**_parts(doc),
		"modified": cstr(doc.modified),
		"doc": doc.as_dict(no_default_fields=False, convert_dates_to_str=True),
	}


@frappe.whitelist()
def record(doctype: str, name: str):
	"""The record bundle: the document (read fields only), its header, items and totals, the actions this worker may take now, Datos, Conexiones and Actividad."""
	_require(doctype)
	doc = frappe.get_doc(doctype, name)
	doc.check_permission("read")
	return _bundle(doc)


def _bundle(doc):
	from crm.api import documentos_tablas

	meta = doc.meta
	doc.apply_fieldlevel_read_permissions()
	costs.strip(doc)
	totals = {f: doc.get(f) for f in _TOTAL_FIELDS if meta.has_field(f) and doc.get(f) not in (None, "")}
	return {
		"doctype": doc.doctype,
		"name": doc.name,
		"label": _(doc.doctype),
		"submittable": bool(meta.is_submittable),
		"items": (items := _items(doc)),
		# A curated page draws its own; any other type shows every table it has.
		"tables": []
		if DISPLAY.get(doc.doctype)
		else documentos_tablas.tables(doc, skip={items["fieldname"]} if items else ()),
		"taxes": _taxes(doc),
		"totals": totals,
		# Shell D12: the record shows its approval steps only when a Workflow is active.
		"workflow": bool(get_workflow_name(doc.doctype)),
		**_parts(doc),
		# Last: Frappe's link counter caps each later query of this request at 1 s.
		"connections": _connections(doc),
		"modified": cstr(doc.modified),
		"doc": doc.as_dict(no_default_fields=False, convert_dates_to_str=True),
	}


def _echo(doctype, name):
	"""The record as `record` answers it, for a write's answer; None when the worker may not read it or building it fails (the write stands and the page reads it)."""
	said = len(frappe.local.message_log)
	try:
		doc = frappe.get_doc(doctype, name)
		if not readable(doctype) or not frappe.has_permission(doctype, "read", doc=doc):
			return None
		return _bundle(doc)
	except Exception as e:
		if frappe.db.is_deadlocked(e):
			raise  # the database rolled the write back with it
		del frappe.local.message_log[said:]
		frappe.log_error(title="crm: documentos sin eco", reference_doctype=doctype, reference_name=name)
		return None


# A write sent again with its request id (its answer was lost) gets its first answer back.
REPLAY_SEC = 600
CLAIM_SEC = 120


def _replay_key(method, request_id, *parts):
	if not cstr(request_id).strip():
		return None
	blob = json.dumps([frappe.session.user, method, *parts, cstr(request_id)[:80]], default=str)
	return f"crm:documentos:{method}:{hashlib.sha256(blob.encode()).hexdigest()[:32]}"


def _replayed(key):
	"""The first answer of a repeated request id; while that request still runs, «still on its way» and the page asks again."""
	if not key:
		return None
	answered = frappe.cache.get_value(key, use_local_cache=False)
	if answered:
		return answered
	claim = frappe.cache.make_key(f"{key}:claim")
	# The claim is already site-prefixed by make_key; set_value has no nx, which the claim needs.
	# nosemgrep: frappe-cache-breaks-multitenancy
	if not frappe.cache.set(claim, 1, ex=CLAIM_SEC, nx=True):
		frappe.throw(_("Still on its way. Try again in a moment."), frappe.TooManyRequestsError)
	frappe.db.after_rollback.add(lambda: frappe.cache.delete(claim))
	return None


def _kept(key, answer):
	"""`answer`, kept for its request id once the write is committed (a write rolled back answers nothing again)."""
	if key:
		claim = frappe.cache.make_key(f"{key}:claim")

		def keep():
			frappe.cache.set_value(key, answer, expires_in_sec=REPLAY_SEC)
			frappe.cache.delete(claim)

		frappe.db.after_commit.add(keep)
	return answer


@frappe.whitelist()
def connections(doctype: str, name: str):
	_require(doctype)
	doc = frappe.get_doc(doctype, name)
	doc.check_permission("read")
	return _connections(doc)


@frappe.whitelist()
def timeline(doctype: str, name: str):
	_require(doctype)
	doc = frappe.get_doc(doctype, name)
	doc.check_permission("read")
	return _timeline(doc)


# ERPNext mappers a profile may offer as its next step or a contextual create. (source
# doctype, key) → (dotted path, target doctype). Only these run; each is
# `@frappe.whitelist()` in ERPNext 16. Profiles name the key (`nextStep() → { make: key }`).
_PE = "erpnext.accounts.doctype.payment_entry.payment_entry.get_payment_entry"
MAKERS = {
	("Quotation", "sales_order"): (
		"erpnext.selling.doctype.quotation.quotation.make_sales_order",
		"Sales Order",
	),
	("Quotation", "sales_invoice"): (
		"erpnext.selling.doctype.quotation.quotation.make_sales_invoice",
		"Sales Invoice",
	),
	("Sales Order", "delivery_note"): (
		"erpnext.selling.doctype.sales_order.sales_order.make_delivery_note",
		"Delivery Note",
	),
	("Sales Order", "sales_invoice"): (
		"erpnext.selling.doctype.sales_order.sales_order.make_sales_invoice",
		"Sales Invoice",
	),
	("Sales Order", "payment"): (_PE, "Payment Entry"),
	("Delivery Note", "sales_invoice"): (
		"erpnext.stock.doctype.delivery_note.delivery_note.make_sales_invoice",
		"Sales Invoice",
	),
	("Delivery Note", "return"): (
		"erpnext.stock.doctype.delivery_note.delivery_note.make_sales_return",
		"Delivery Note",
	),
	("Sales Invoice", "payment"): (_PE, "Payment Entry"),
	("Sales Invoice", "return"): (
		"erpnext.accounts.doctype.sales_invoice.sales_invoice.make_sales_return",
		"Sales Invoice",
	),
	("Sales Invoice", "delivery_note"): (
		"erpnext.accounts.doctype.sales_invoice.sales_invoice.make_delivery_note",
		"Delivery Note",
	),
	("Material Request", "purchase_order"): (
		"erpnext.stock.doctype.material_request.material_request.make_purchase_order",
		"Purchase Order",
	),
	("Material Request", "request_for_quotation"): (
		"erpnext.stock.doctype.material_request.material_request.make_request_for_quotation",
		"Request for Quotation",
	),
	("Material Request", "supplier_quotation"): (
		"erpnext.stock.doctype.material_request.material_request.make_supplier_quotation",
		"Supplier Quotation",
	),
	("Request for Quotation", "supplier_quotation"): (
		"erpnext.buying.doctype.request_for_quotation.request_for_quotation.make_supplier_quotation_from_rfq",
		"Supplier Quotation",
	),
	("Supplier Quotation", "purchase_order"): (
		"erpnext.buying.doctype.supplier_quotation.supplier_quotation.make_purchase_order",
		"Purchase Order",
	),
	("Purchase Order", "purchase_receipt"): (
		"erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_receipt",
		"Purchase Receipt",
	),
	("Purchase Order", "purchase_invoice"): (
		"erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_invoice",
		"Purchase Invoice",
	),
	("Purchase Order", "payment"): (_PE, "Payment Entry"),
	("Purchase Receipt", "purchase_invoice"): (
		"erpnext.stock.doctype.purchase_receipt.purchase_receipt.make_purchase_invoice",
		"Purchase Invoice",
	),
	("Purchase Invoice", "payment"): (_PE, "Payment Entry"),
}

# Field types the edit sheet has a control for (components/documentos/fields).
_EDIT_TYPES = {
	"Data",
	"Link",
	"Dynamic Link",
	"Select",
	"Date",
	"Datetime",
	"Time",
	"Int",
	"Float",
	"Currency",
	"Percent",
	"Check",
	"Small Text",
	"Text",
	"Long Text",
	"Text Editor",
	"Phone",
}
# Never offered in the sheet: bookkeeping the server sets, or Desk-only knobs.
_EDIT_SKIP = {
	"naming_series",
	"amended_from",
	"status",
	"conversion_rate",
	"plc_conversion_rate",
	"price_list_currency",
	"language",
	"letter_head",
	"select_print_heading",
	"scan_barcode",
	"set_posting_time",
	"posting_time",
	"is_pos",
	"is_return",
	"return_against",
	"update_stock",
}
# What a worker changes on an item row; `item_code` only on a new row.
_ROW_EDIT = (
	"qty",
	"rate",
	"uom",
	"discount_percentage",
	"warehouse",
	"schedule_date",
	"delivery_date",
	"serial_no",
)
MAX_EDIT_FIELDS = 24


def _no_perm():
	frappe.throw(_("Your user does not have this permission."), frappe.PermissionError)


def _select_options(df):
	options = [o for o in cstr(df.options).split("\n") if o.strip()]
	return [{"value": o, "label": _(o)} for o in options]


def _form_field(df, multi_company):
	if df.fieldtype not in _EDIT_TYPES or df.hidden or df.read_only or df.permlevel:
		return None
	if df.fieldname in _EDIT_SKIP or df.fieldname.startswith(_DATOS_PREFIXES) or df.fetch_from:
		return None
	if df.fieldname == "company" and not multi_company:
		return None
	# A sales or purchase `title` is computed from the party; a Note's title is the worker's.
	if df.fieldname == "title" and not df.reqd:
		return None
	row = {
		"fieldname": df.fieldname,
		"label": _(df.label) if df.label else df.fieldname,
		"fieldtype": df.fieldtype,
		"reqd": cint(df.reqd),
		"description": _(df.description) if df.description and len(df.description) < 160 else None,
		"depends_on": df.depends_on or None,
	}
	if df.fieldtype == "Select":
		row["options"] = _select_options(df)
	elif df.fieldtype in ("Link", "Dynamic Link", "Currency"):
		row["options"] = df.options
	return row


def _items_table(meta):
	for df in meta.get_table_fields():
		if df.fieldname == "items" or frappe.get_meta(df.options).has_field("item_code"):
			return df
	return None


@frappe.whitelist()
def form(doctype: str, fields: str | list | None = None):
	"""The edit sheet's controls: the fields a profile names (`fields`), else the required and list fields this worker may write, in form order; plus the items table when there is one."""
	meta = _require(doctype)
	wanted = [f for f in (_parse(fields, []) or []) if isinstance(f, str)]
	multi_company = cint(frappe.db.count("Company")) > 1
	by_name = {}
	kept = frozenset() if doctype in costs.TYPED else costs.hidden_fields(doctype)
	for df in meta.fields:
		row = _form_field(df, multi_company) if df.fieldname not in kept else None
		if row:
			by_name[df.fieldname] = (df, row)
	if wanted:
		out = [by_name[f][1] for f in wanted if f in by_name]
	else:
		out = [
			row
			for df, row in by_name.values()
			if df.reqd or df.in_list_view or df.in_standard_filter or df.bold or df.allow_in_quick_entry
		]
	table = _items_table(meta)
	items = None
	if table:
		child = frappe.get_meta(table.options)
		items = {
			"fieldname": table.fieldname,
			"label": _(table.label or "Items"),
			"fields": [f for f in ("item_code", *_ROW_EDIT) if child.has_field(f)],
		}
	return {"fields": out[:MAX_EDIT_FIELDS], "items": items, "submittable": bool(meta.is_submittable)}


def _editable(meta, fieldname):
	df = meta.get_field(fieldname)
	return bool(df) and df.fieldtype in _EDIT_TYPES and not df.read_only and not df.permlevel


def _apply_rows(doc, table, rows):
	"""Item rows by `_idx` (the row's position before the edit): kept rows take the worker's changes, missing rows go, rows without `_idx` are new (`item_code` + changes)."""
	child = frappe.get_meta(table.options)
	existing = {cint(row.idx): row for row in doc.get(table.fieldname) or []}
	kept = []
	for wanted in rows or []:
		if not isinstance(wanted, dict):
			continue
		row = existing.get(cint(wanted.get("_idx"))) if wanted.get("_idx") else None
		if row is None:
			if not wanted.get("item_code"):
				continue
			row = frappe.new_doc(table.options, parent_doc=doc, parentfield=table.fieldname)
			row.item_code = wanted["item_code"]
		for field in _ROW_EDIT:
			if field != "serial_no" and field in wanted and child.has_field(field):
				row.set(field, wanted[field])
		if "serial_no" in wanted and child.has_field("serial_no"):
			_set_serials(row, child, wanted["serial_no"])
		kept.append(row)
	doc.set(table.fieldname, [])
	for idx, row in enumerate(kept, start=1):
		row.idx = idx
		doc.append(table.fieldname, row)


def _serial_lines(value):
	return "\n".join(part.strip() for part in str(value or "").splitlines() if part.strip())


def _set_serials(row, child, value):
	"""Serials typed on a draft line, one per line (an IMEI each): the line's own field, which ERPNext turns into its serial bundle on submit."""
	typed = _serial_lines(value)
	if typed == _serial_lines(row.get("serial_no")):
		return
	if row.get("serial_and_batch_bundle"):
		frappe.throw(
			_("The serials of {0} are already in a bundle; change them on the full form.").format(
				row.get("item_name") or row.get("item_code")
			)
		)
	row.serial_no = typed
	if typed and child.has_field("use_serial_batch_fields"):
		row.use_serial_batch_fields = 1


def _payment_account(doc, given, mode_before):
	"""Desk moves a payment's money account when the way of paying changes (cash to the till, a transfer to the bank)."""
	mode = doc.get("mode_of_payment")
	if not mode or mode == mode_before or not doc.get("company"):
		return
	if doc.get("payment_type") == "Internal Transfer":
		return
	side = "paid_from" if doc.get("payment_type") == "Pay" else "paid_to"
	# the worker picked the account too («Más datos»): theirs stays
	if side in given:
		return
	account = frappe.db.get_value(
		"Mode of Payment Account", {"parent": mode, "company": doc.company}, "default_account"
	)
	current = doc.get(side)
	if not account or account == current:
		return

	def currency(name):
		return frappe.get_cached_value("Account", name, "account_currency")

	# an account in another currency changes the amounts: that one the worker picks
	if current and currency(account) != currency(current):
		return
	doc.set(side, account)
	# ERPNext fills both from the account when they are empty (set_missing_values)
	doc.set(f"{side}_account_currency", None)
	doc.set(f"{side}_account_type", None)


def _apply(doc, values):
	meta = doc.meta
	table = _items_table(meta)
	given = values or {}
	mode_before = doc.get("mode_of_payment")
	for fieldname, value in given.items():
		if table and fieldname == table.fieldname:
			_apply_rows(doc, table, value if isinstance(value, list) else [])
		elif fieldname in _STANDARD or fieldname.startswith("_"):
			continue
		elif _editable(meta, fieldname):
			doc.set(fieldname, value)
	# Desk fills an item row's store from the document's default one (Ajustes need it).
	if table and meta.has_field("set_warehouse") and doc.get("set_warehouse"):
		for row in doc.get(table.fieldname) or []:
			if row.meta.has_field("warehouse") and not row.get("warehouse"):
				row.warehouse = doc.set_warehouse
	# A new Ajuste belongs to its store's company (the worker's default company may be another
	# one: ERPNext then refuses the store), as Desk sets it when the store is picked first.
	if (
		meta.name == "Stock Reconciliation"
		and doc.is_new()
		and "company" not in given
		and doc.get("set_warehouse")
	):
		company = frappe.db.get_value("Warehouse", doc.set_warehouse, "company")
		if company:
			doc.company = company
	# Desk asks ERPNext for an Ajuste's difference account when its purpose changes: an opening
	# count posts against Temporary Opening, and cannot be saved against Stock Adjustment.
	if meta.name == "Stock Reconciliation" and doc.get("company") and "expense_account" not in given:
		if "purpose" in given or not doc.get("expense_account"):
			from erpnext.stock.doctype.stock_reconciliation.stock_reconciliation import (
				get_difference_account,
			)

			doc.expense_account = get_difference_account(doc.purpose, doc.company) or doc.expense_account
	if meta.name == "Payment Entry":
		_payment_account(doc, given, mode_before)
	_header_dates(doc)
	if hasattr(doc, "set_missing_values"):
		try:
			doc.set_missing_values(for_validate=True)
		except TypeError:
			doc.set_missing_values()
	# Only documents with sales or purchase totals, from item rows: ERPNext's calculator reads
	# item rates and taxes a stock document has not (a Stock Reconciliation row has no `rate`),
	# and a Payment Entry has no items at all (its validate sets its amounts).
	if table and hasattr(doc, "calculate_taxes_and_totals") and meta.has_field("grand_total"):
		doc.calculate_taxes_and_totals()


def _maker(doctype, key):
	spec = MAKERS.get((doctype, cstr(key)))
	if not spec:
		_no_perm()
	return spec


# Paying a supplier is for Accounts Managers, as in Gastos
# (doco.workspaces.payables.PAYER_ROLES): the engine's «Pagar» follows the same rule.
PAYS_OUT = {"Purchase Invoice", "Purchase Order"}
PAYER_ROLES = {"Accounts Manager"}


def _may_make(source, key, target):
	"""Whether this worker may start `target` from a `source` document with mapper `key`."""
	if key == "payment" and source in PAYS_OUT and not PAYER_ROLES & set(frappe.get_roles()):
		return False
	return bool(frappe.has_permission(target, "create"))


def _mapped(doctype, name, key):
	path, target = _maker(doctype, key)
	_require(doctype)
	source = frappe.get_doc(doctype, name)
	source.check_permission("read")
	if not readable(target) or not _may_make(doctype, key, target):
		_no_perm()
	fn = frappe.get_attr(path)
	return fn(doctype, name) if path == _PE else fn(name)


# Defaults a blank document needs that its meta lacks (a required purpose without one).
_NEW_DEFAULTS = {"Stock Reconciliation": {"purpose": "Stock Reconciliation"}}


def _header_dates(doc, fallback=None):
	"""Desk fills an order's «Required By» (header and rows); ERPNext's Material Request → Purchase Order mapper leaves both empty and the save then refuses."""
	if not doc.is_new() or not doc.meta.has_field("schedule_date"):
		return
	table = _items_table(doc.meta)
	rows = [
		r for r in (doc.get(table.fieldname) if table else None) or [] if r.meta.has_field("schedule_date")
	]
	today = getdate(nowdate())
	default = fallback or doc.get("schedule_date") or today
	default = max(getdate(default), today)
	for row in rows:
		if not row.get("schedule_date"):
			row.schedule_date = default
		elif getdate(row.schedule_date) < today:
			row.schedule_date = today
	if not doc.get("schedule_date"):
		doc.schedule_date = min((getdate(r.schedule_date) for r in rows), default=default)


# Orders whose mapped rows come without a price (a requisición has none): Desk's buyer types
# it; the shell starts from the item's last purchase rate (per stock unit, times the row's factor).
_LAST_RATE_DOCTYPES = {"Purchase Order", "Supplier Quotation"}


def _last_purchase_rates(doc):
	if doc.doctype not in _LAST_RATE_DOCTYPES or not doc.is_new():
		return
	table = _items_table(doc.meta)
	rows = [r for r in (doc.get(table.fieldname) if table else None) or [] if not flt(r.get("rate"))]
	codes = sorted({r.item_code for r in rows if r.get("item_code")})
	if not codes:
		return
	last = {
		i.name: flt(i.last_purchase_rate)
		for i in frappe.get_all(
			"Item", filters={"name": ("in", codes)}, fields=["name", "last_purchase_rate"]
		)
	}
	for row in rows:
		rate = last.get(row.item_code)
		if rate:
			row.rate = rate * (flt(row.get("conversion_factor")) or 1)
	if hasattr(doc, "calculate_taxes_and_totals"):
		doc.calculate_taxes_and_totals()


def _source_doc(doctype, source):
	"""A new, unsaved document from `source`: a mapper `{doctype, name, make}`, a copy `{duplicate: name}` or an amendment `{amend: name}`; else a blank one with defaults."""
	source = _parse(source, None) or {}
	if source.get("make"):
		doc = _mapped(source.get("doctype"), source.get("name"), source.get("make"))
		if doc.doctype != doctype:
			_no_perm()
		origin = source.get("doctype")
		fallback = None
		if origin and _exists(origin) and frappe.get_meta(origin).has_field("schedule_date"):
			fallback = frappe.db.get_value(origin, source.get("name"), "schedule_date")
		_header_dates(doc, fallback)
		_last_purchase_rates(doc)
		return doc
	if source.get("duplicate") or source.get("amend"):
		original = frappe.get_doc(doctype, source.get("duplicate") or source.get("amend"))
		original.check_permission("read")
		if source.get("amend"):
			if cint(original.docstatus) != 2:
				frappe.throw(_("Only a cancelled document can be amended."), frappe.ValidationError)
			if not original.has_permission("amend"):
				_no_perm()
		elif original.meta.allow_copy:
			_no_perm()
		doc = frappe.copy_doc(original)
		if source.get("amend"):
			doc.amended_from = original.name
		return doc
	doc = frappe.new_doc(doctype)
	for fieldname, value in _NEW_DEFAULTS.get(doctype, {}).items():
		if not doc.get(fieldname):
			doc.set(fieldname, value)
	return doc


@frappe.whitelist()
def draft(doctype: str, source: str | dict | None = None):
	"""The prefill of the create sheet (nothing is saved): the mapped, copied or blank document."""
	meta = _require(doctype)
	if not frappe.has_permission(doctype, "create"):
		_no_perm()
	doc = _source_doc(doctype, source)
	costs.strip(doc)
	data = doc.as_dict(convert_dates_to_str=True)
	table = _items_table(meta)
	items = None
	if table:
		items = {
			"fieldname": table.fieldname,
			"rows": [
				{
					"_idx": cint(row.idx),
					**{f: row.get(f) for f in _ITEM_FIELDS if row.get(f) not in (None, "")},
				}
				for row in doc.get(table.fieldname) or []
			],
		}
	return {
		"doctype": doctype,
		"doc": data,
		"items": items,
		"title": _row(doc, _display(meta))["title"],
		# the record a save opens at the tap offers «Confirmar» while it saves
		"submittable": bool(meta.is_submittable),
	}


@frappe.whitelist(methods=["POST"])
def save(
	doctype: str,
	values: str | dict | None = None,
	name: str | None = None,
	modified: str | None = None,
	source: str | dict | None = None,
	comment: str | None = None,
	request_id: str | None = None,
):
	"""Create (from `source`, see `_source_doc`) or update a draft with the worker's changes; the answer carries the record (`registro`), and the same `request_id` gets its first answer again."""
	meta = _require(doctype)
	key = _replay_key("save", request_id, doctype, name)
	answered = _replayed(key)
	if answered:
		return answered
	values = _parse(values, {}) or {}
	if not isinstance(values, dict):
		frappe.throw(_("The filters could not be read."), frappe.ValidationError)
	if name:
		doc = frappe.get_doc(doctype, name)
		doc.check_permission("write")
		if cint(doc.docstatus) != 0:
			frappe.throw(_("Only a draft can be edited."), frappe.ValidationError)
		if modified and cstr(doc.modified) != cstr(modified):
			frappe.throw(
				_(
					"Someone changed this document while you were editing it. Open it again to see their changes."
				),
				frappe.TimestampMismatchError,
			)
		_apply(doc, values)
		doc.save()
	else:
		if not frappe.has_permission(doctype, "create"):
			_no_perm()
		doc = _source_doc(doctype, source)
		_apply(doc, values)
		doc.insert()
	if cstr(comment).strip():
		doc.add_comment("Comment", frappe.utils.escape_html(cstr(comment).strip()[:500]))
	return _kept(
		key,
		{
			"doctype": doctype,
			"name": doc.name,
			"docstatus": cint(doc.docstatus),
			"slug_hint": _hint(doc, meta),
			"registro": _echo(doctype, doc.name),
		},
	)


def _hint(doc, meta):
	return {"payment_type": doc.get("payment_type")} if meta.has_field("payment_type") else None


@frappe.whitelist(methods=["POST"])
def act(doctype: str, name: str, action: str, request_id: str | None = None):
	"""Confirm (submit), cancel or delete one document with the worker's own permissions; a confirm or cancel answers the record (`registro`), and the same `request_id` gets its first answer again."""
	_require(doctype)
	key = _replay_key("act", request_id, doctype, name, action)
	answered = _replayed(key)
	if answered:
		return answered
	doc = frappe.get_doc(doctype, name)
	allowed = _actions(doc)
	if action not in ("submit", "cancel", "delete") or not allowed.get(action, {}).get("allowed"):
		frappe.throw(
			(allowed.get(action) or {}).get("reason") or _("Your user does not have this permission."),
			frappe.PermissionError,
		)
	if action == "submit":
		doc.submit()
	elif action == "cancel":
		doc.cancel()
	else:
		frappe.delete_doc(doctype, name)
		return _kept(key, {"deleted": True})
	return _kept(
		key, {"name": doc.name, "docstatus": cint(doc.docstatus), "registro": _echo(doctype, doc.name)}
	)


@frappe.whitelist()
def print_formats(doctype: str):
	"""Print formats for the PDF picker: the doctype's enabled formats, «Standard» last."""
	_require(doctype)
	if not frappe.has_permission(doctype, "print"):
		_no_perm()
	# Shell D12: the owner's default is marked (it wins over the profile's order) and
	# damaged Print Designer formats (saved without their design) are left out.
	from crm.api.impresion import is_broken

	default = frappe.get_meta(doctype).default_print_format
	fields = ["name"]
	if frappe.get_meta("Print Format").has_field("print_designer"):
		fields += ["print_designer", "print_designer_settings", "print_designer_body"]
	found = frappe.get_all(
		"Print Format", filters={"doc_type": doctype, "disabled": 0}, fields=fields, order_by="name asc"
	)
	out = [
		{
			"name": pf.name,
			"label": _(pf.name),
			"default": pf.name == default,
			"owner_default": pf.name == default,
		}
		for pf in found
		if not is_broken(pf)
	]
	out.append(
		{
			"name": "Standard",
			"label": _("Standard"),
			"default": not default or default == "Standard",
			"owner_default": default == "Standard",
		}
	)
	return out


@frappe.whitelist()
def people(search: str | None = None, limit: int | str = 20):
	"""Coworkers for Asignar: enabled desk users by full name (never their emails as the label)."""
	if frappe.session.user == "Guest":
		_no_perm()
	term = cstr(search).strip()[:MAX_SEARCH]
	filters = {"enabled": 1, "user_type": "System User", "name": ["not in", ["Administrator", "Guest"]]}
	or_filters = buscar.or_filters("User", ["full_name", "name"], term)
	found = frappe.get_all(
		"User",
		filters=filters,
		or_filters=or_filters,
		fields=["name", "full_name", "user_image"],
		order_by="full_name asc",
		limit_page_length=max(1, min(cint(limit) or 20, 50)),
	)
	return [{"user": u.name, "name": _person(u.name), "image": u.user_image} for u in found]


@frappe.whitelist(methods=["POST"])
def comment(doctype: str, name: str, text: str, request_id: str | None = None):
	"""Comentar: a comment in the worker's own name; returns the refreshed Actividad (the same `request_id` gets its first answer again)."""
	from frappe.desk.form.utils import add_comment
	from frappe.utils import escape_html

	_require(doctype)
	key = _replay_key("comment", request_id, doctype, name)
	answered = _replayed(key)
	if answered:
		return answered
	text = cstr(text).strip()[:4000]
	if not text:
		frappe.throw(_("Write the comment first."), frappe.ValidationError)
	user = frappe.session.user
	add_comment(doctype, name, escape_html(text).replace("\n", "<br>"), user, get_fullname(user))
	return _kept(key, _timeline(frappe.get_doc(doctype, name)))


@frappe.whitelist(methods=["POST"])
def assign(
	doctype: str,
	name: str,
	add: str | list | None = None,
	remove: str | list | None = None,
	request_id: str | None = None,
):
	"""Asignar: add or remove coworkers (Frappe's ToDo assignments, with its own checks); the same `request_id` gets its first answer again."""
	from frappe.desk.form import assign_to

	_require(doctype)
	key = _replay_key("assign", request_id, doctype, name)
	answered = _replayed(key)
	if answered:
		return answered
	doc = frappe.get_doc(doctype, name)
	doc.check_permission("read")
	for user in [u for u in (_parse(remove, []) or []) if isinstance(u, str)][:20]:
		assign_to.remove(doctype, name, user)
	users = [u for u in (_parse(add, []) or []) if isinstance(u, str)][:20]
	if users:
		assign_to.add({"assign_to": users, "doctype": doctype, "name": name})
	return _kept(key, _timeline(frappe.get_doc(doctype, name)))


MAX_TAG_LEN = 40


def _clean_tag(tag):
	"""One tag as Desk stores it: no commas (the column's separator), single spaces, short."""
	return " ".join(cstr(tag).replace(",", " ").split())[:MAX_TAG_LEN]


@frappe.whitelist(methods=["POST"])
def tag(
	doctype: str,
	name: str,
	add: str | list | None = None,
	remove: str | list | None = None,
	request_id: str | None = None,
):
	"""Etiquetar: add or remove the record's tags (Desk's `_user_tags`); needs write, like the bulk «Etiquetar»; the same `request_id` gets its first answer again."""
	from frappe.desk.doctype.tag.tag import DocTags

	_require(doctype)
	key = _replay_key("tag", request_id, doctype, name)
	answered = _replayed(key)
	if answered:
		return answered
	doc = frappe.get_doc(doctype, name)
	doc.check_permission("write")
	tags = DocTags(doctype)
	for value in [t for t in (_parse(remove, []) or []) if isinstance(t, str)][:20]:
		if _clean_tag(value):
			tags.remove(doc.name, _clean_tag(value))
	current = {t.lower() for t in _tags_of(doctype, doc.name)}
	for value in [t for t in (_parse(add, []) or []) if isinstance(t, str)][:20]:
		value = _clean_tag(value)
		if value and value.lower() not in current:
			tags.add(doc.name, value)
			current.add(value.lower())
	return _kept(key, _timeline(frappe.get_doc(doctype, name)))


@frappe.whitelist()
def tag_suggestions(doctype: str, search: str | None = None, limit: int | str = 12):
	"""Tags for «Etiquetar», from the records this worker may read: the ones of this doctype, most used first, then any other whose name matches the search."""
	from crm.permissions.tags import readable_tags

	_require(doctype)
	term = cstr(search).strip().lower()[:MAX_SEARCH]
	limit = max(1, min(cint(limit) or 12, 30))
	out = [t for t in readable_tags(doctype) if buscar.matches(term, t)]
	if term and len(out) < limit:
		out += [t for t in readable_tags() if t not in out and buscar.matches(term, t)]
	return out[:limit]


@frappe.whitelist(methods=["POST"])
def share(
	doctype: str,
	name: str,
	add: str | list | None = None,
	remove: str | list | None = None,
	write: int | str = 0,
	request_id: str | None = None,
):
	"""Compartir con…: give coworkers read (or read and write) access to this one record, or take it back; the same `request_id` gets its first answer again."""
	from frappe.share import add_docshare, check_share_permission
	from frappe.share import remove as remove_share

	_require(doctype)
	key = _replay_key("share", request_id, doctype, name)
	answered = _replayed(key)
	if answered:
		return answered
	doc = frappe.get_doc(doctype, name)
	doc.check_permission("read")
	removing = [u for u in (_parse(remove, []) or []) if isinstance(u, str) and u][:20]
	adding = [u for u in (_parse(add, []) or []) if isinstance(u, str) and u][:20]
	if removing:
		check_share_permission(doctype, doc.name)
		for user in removing:
			remove_share(doctype, doc.name, user)
	for user in adding:
		if not frappe.db.exists("User", {"name": user, "enabled": 1}):
			frappe.throw(_("That person is not on your team."), frappe.ValidationError)
		add_docshare(doctype, doc.name, user=user, read=1, write=cint(write), notify=1)
	return _kept(key, _timeline(frappe.get_doc(doctype, name)))
