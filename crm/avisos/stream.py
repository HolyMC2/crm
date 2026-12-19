"""Avisos: one scoped stream over the caller's Notification Log and CRM Notification rows."""

import json
import re

import frappe
from frappe import _
from frappe.utils import add_days, cint, get_datetime, now_datetime

from crm.avisos import kinds, resolve
from crm.utils import buscar

PREFS_DEFAULT = "muelle_avisos_prefs"
UNREAD_LIMIT = 1000
HISTORY_LIMIT = 300
HISTORY_DAYS = 30
# Raw rows one source pass may read past rejected ones before reporting «capped».
SCAN_LIMIT = 20000
SCAN_BATCH = 500
PAGE = 50
VIEWS = ("inbox", "history", "muted")
# Native direct notices whose text the stream rewrites in the reader's language.
_ASSIGNED = re.compile(r"assigned (?:a new task |a |you)|te asignó|asignó", re.I)
_MENTIONED = re.compile(r"mentioned you|te mencionó", re.I)
_SHARED = re.compile(r"shared .* with you|compartió", re.I)
_GENERIC_ASSIGNMENT = re.compile(
	r"assigned an? \S+(?: \S+)? \S+ to you$|(?:le|te) asignó \S+(?: \S+)? (?:[A-Z][A-Z0-9-]*)?\d+$"
)
# A public form submission assigns as Guest. Its stored text opens with the actor in the writer's
# language: «Guest le asignó …» or «Form «Contacto» le asignó …».
_FORM_ACTOR = re.compile(r"^(?:Form|Formulario) «(?P<form>[^»]+)»\s+")
_GUEST_ACTOR = re.compile(r"^(?:Guest|Invitado)\s+")
# doco storefront's return request (docoutils/storefront/returns.py), stored in Spanish with the
# order's ID as the only thing that tells two requests apart: the reason does that, the record
# (customer) goes in the meta line.
_RETURN_REQUEST = re.compile(r"^Solicitud de devolución — pedido \S+ \((?P<reason>[^)]+)\)$")
# Frappe's assignment e-mail line, stored as the body: «Assignment for CRM Lead CRM-LEAD-2026-00291».
_ASSIGNMENT_FOR = re.compile(r"^(?:Assignment for|Asignación para) \S+(?: \S+)? \S+$")
# A user id with no name set, such as «4vv6e0b4bu»: one lowercase word with digits, no spaces.
_HASH_ID = re.compile(r"^(?=.*\d)[a-z0-9]{8,12}$")
# The built-in admin user, as stored in a sender field or in its English/Spanish removal text.
_SYSTEM_NAMES = ("Administrator", "Administrador")


def _user():
	user = frappe.session.user
	if user == "Guest":
		frappe.throw(_("Sign in to see your avisos."), frappe.AuthenticationError)
	return user


def is_enabled(user=None):
	user = user or frappe.session.user
	if user in (None, "", "Guest"):
		return False
	return frappe.db.get_value("User", user, ["enabled", "user_type"], as_dict=True) == {
		"enabled": 1,
		"user_type": "System User",
	}


def get_prefs(user=None):
	raw = frappe.defaults.get_user_default(PREFS_DEFAULT, user=user or frappe.session.user)
	try:
		data = json.loads(raw) if raw else {}
	except ValueError:
		data = {}
	return kinds.normalize_prefs(data)


def _save_prefs(prefs):
	clean = kinds.normalize_prefs(prefs)
	frappe.defaults.set_user_default(PREFS_DEFAULT, json.dumps(clean), user=frappe.session.user)
	return clean


def save_categories(categories):
	prefs = get_prefs()
	prefs["categories"].update(categories if isinstance(categories, dict) else {})
	return _save_prefs(prefs)


def set_muted(kind, muted):
	cat = kinds.key_category(kind)
	if cat not in kinds.MUTABLE:
		frappe.throw(
			_("Mentions and assignments cannot be muted. Mark them as read when you have handled them."),
			frappe.ValidationError,
		)
	prefs = get_prefs()
	keys = [key for key in prefs["muted"] if key != kind]
	if muted:
		keys.append(kind)
	prefs["muted"] = keys
	return _save_prefs(prefs)


def _scan(query, table, accept, limit, direct):
	"""Newest-first keyset pages, direct work first; rejected rows never use the limit."""
	rows, capped, direct = [], False, sorted(direct)
	for portion in (
		query.where(table.type.isin(direct)),
		query.where(table.type.notin(direct) | table.type.isnull()),
	):
		accepted, scanned, last = 0, 0, None
		while accepted < limit:
			if scanned >= SCAN_LIMIT:
				capped = True
				break
			page = portion
			if last:
				page = page.where(
					(table.creation < last[0]) | ((table.creation == last[0]) & (table.name < last[1]))
				)
			size = min(SCAN_BATCH, SCAN_LIMIT - scanned)
			batch = (
				page.orderby(table.creation, order=frappe.qb.desc)
				.orderby(table.name, order=frappe.qb.desc)
				.limit(size)
				.run(as_dict=True)
			)
			scanned += len(batch)
			for row in batch:
				if accept(row):
					rows.append(row)
					accepted += 1
					if accepted >= limit:
						capped = True
						break
			if len(batch) < size:
				break
			last = (batch[-1].creation, batch[-1].name)
	return rows, capped


def _native_rows(user, read, since=None, limit=UNREAD_LIMIT, lock=False, names=None):
	log = frappe.qb.DocType("Notification Log")
	query = (
		frappe.qb.from_(log)
		.select(
			log.name,
			log.type,
			log.title,
			log.subject,
			log.description,
			log.email_content,
			log.document_type,
			log.document_name,
			log.link,
			log.from_user,
			log.read,
			log.creation,
		)
		.where(log.for_user == user)
	)
	if read is not None:
		query = query.where(log.read == (1 if read else 0))
	if since:
		query = query.where(log.creation >= since)
	if names is not None:
		query = query.where(log.name.isin(names or [""]))
	if lock:
		query = query.for_update()
	found, capped = _scan(query, log, lambda row: True, limit, kinds.NATIVE_DIRECT)
	rows = []
	for row in found:
		rows.append(
			{
				"source": "native",
				"name": row.name,
				"type": row.type or "Alert",
				"title": kinds.plain(row.title or row.subject, 240),
				"raw_title": kinds.plain(row.title or row.subject),
				"body": kinds.plain(row.description or row.email_content, 280),
				"doctype": row.document_type,
				"docname": row.document_name,
				"link": _local_link(row.link),
				"removed": row.type == "Assignment" and kinds.is_removal(row.subject),
				"from_user": row.from_user,
				"read": cint(row.read),
				"creation": row.creation,
			}
		)
	return rows, capped


def _crm_available():
	return "crm" in frappe.get_installed_apps() and frappe.db.table_exists("CRM Notification")


def _crm_rows(user, read, since=None, limit=UNREAD_LIMIT, lock=False, names=None):
	if not _crm_available():
		return [], False
	from crm.permissions.whatsapp_read import ReadScope

	note = frappe.qb.DocType("CRM Notification")
	query = (
		frappe.qb.from_(note)
		.select(
			note.name,
			note.type,
			note.to_user,
			note.from_user,
			note.notification_text,
			note.message,
			note.notification_type_doctype,
			note.notification_type_doc,
			note.reference_doctype,
			note.reference_name,
			note.read,
			note.creation,
		)
		.where(note.to_user == user)
	)
	if read is not None:
		query = query.where(note.read == (1 if read else 0))
	if since:
		query = query.where(note.creation >= since)
	if names is not None:
		query = query.where(note.name.isin(names or [""]))
	if lock:
		query = query.for_update()
	scope = ReadScope()

	def accept(row):
		if not scope.notification(row, user):
			return False
		return row.reference_doctype != "CRM Inquiry" or resolve._readable("CRM Inquiry", row.reference_name)

	found, capped = _scan(query, note, accept, limit, kinds.CRM_DIRECT)
	rows = []
	for row in found:
		title = kinds.plain(row.notification_text, 240)
		if not title and row.type == "Mention":
			title = _("{0} mentioned you").format(_full_name(row.from_user))
		removed = row.type == "Assignment" and kinds.is_removal(row.message, row.notification_text)
		doctype, docname, hash = row.reference_doctype, row.reference_name, _crm_hash(row)
		if hash == "#tasks" and row.notification_type_doc:
			# The assignment is the task, not the deal it hangs on: open the task itself.
			doctype, docname, hash = "CRM Task", row.notification_type_doc, ""
		rows.append(
			{
				"source": "crm",
				"name": row.name,
				"type": row.type,
				"title": title or _("New notification"),
				"raw_title": title,
				# A removal's message is the same sentence with the record's ID: «CRM Task 1079».
				"body": "" if row.type == "WhatsApp" or removed else kinds.plain(row.message, 280),
				"removed": removed,
				"doctype": doctype,
				"docname": docname,
				"link": None,
				"hash": hash,
				"from_user": row.from_user,
				"read": cint(row.read),
				"creation": row.creation,
			}
		)
	return rows, capped


def _crm_hash(row):
	if row.type == "Mention" and row.notification_type_doc:
		return "#" + row.notification_type_doc
	if row.type == "WhatsApp":
		return "#whatsapp"
	if row.type == "Assignment" and row.notification_type_doctype == "CRM Task":
		return "" if kinds.is_removal(row.message, row.notification_text) else "#tasks"
	return ""


def _local_link(value):
	link = (value or "").strip()
	if not link.startswith("/") or link.startswith("//") or "\\" in link or len(link) > 1000:
		return None
	return link


def _full_name(user):
	"""The person's name for the reader."""
	if not user:
		return ""
	if user in _SYSTEM_NAMES:
		# Work the system did (or an admin acting as it) reads «Sistema», never «Administrator».
		return _("System")
	if user == "Guest":
		# Someone who is not signed in (a public form): «Un visitante», never «Guest».
		return _("A visitor")
	name = (frappe.utils.get_fullname(user) or "").strip()
	if not name or name == user or "@" in name or _HASH_ID.match(name):
		return ""
	return name


def _rows(user, view):
	if view == "history":
		since = add_days(now_datetime(), -HISTORY_DAYS)
		native, native_capped = _native_rows(user, True, since, HISTORY_LIMIT)
		crm, crm_capped = _crm_rows(user, True, since, HISTORY_LIMIT)
	else:
		native, native_capped = _native_rows(user, False)
		crm, crm_capped = _crm_rows(user, False)
	return native + crm, native_capped or crm_capped


def group_rows(rows, prefs):
	"""Rows → groups (newest first) with each group's visibility under prefs."""
	groups = {}
	for row in rows:
		cat = kinds.category(row)
		kind = kinds.kind_key(row, cat)
		key = kinds.group_key(row, cat)
		group = groups.get(key)
		if not group:
			group = groups[key] = {
				"key": key,
				"kind": kind,
				"category": cat,
				"source": row["source"],
				"type": row["type"],
				"title": row["title"],
				"raw_title": row.get("raw_title") or row["title"],
				"body": row["body"],
				"doctype": row.get("doctype"),
				"docname": row.get("docname"),
				"link": row.get("link"),
				"hash": row.get("hash") or "",
				"from_user": row.get("from_user"),
				"latest": row["creation"],
				"count": 0,
				"unread": 0,
				"rows": [],
				"removed": bool(row.get("removed")),
				"mutable": cat in kinds.MUTABLE,
				"muted": kind in prefs["muted"],
				"visibility": kinds.visibility(cat, kind, prefs),
			}
		group["count"] += 1
		group["unread"] += 0 if row["read"] else 1
		group["rows"].append((row["source"], row["name"]))
		if get_datetime(row["creation"]) > get_datetime(group["latest"]):
			group.update(
				latest=row["creation"],
				title=row["title"],
				raw_title=row.get("raw_title") or row["title"],
				body=row["body"],
				from_user=row.get("from_user"),
				hash=row.get("hash") or group["hash"],
			)
	return sorted(groups.values(), key=lambda g: get_datetime(g["latest"]), reverse=True)


def _in_view(group, view):
	if view == "muted":
		return group["visibility"] == "off"
	if view == "inbox":
		return group["visibility"] != "off"
	return True


def _matches(group, category, q):
	if category not in (None, "", "all") and group["category"] != category:
		return False
	if q:
		return buscar.matches(
			q, *(str(group.get(field) or "") for field in ("title", "body", "docname", "doctype"))
		)
	return True


def _muted_label(key):
	if key.endswith(kinds.KEY_SEPARATOR + kinds.REMOVED):
		return _("Assignments taken off you")
	return kinds.kind_label(key)


def badge_count(groups):
	return sum(1 for group in groups if group["unread"] and group["visibility"] == "badge")


def _direct_title(group, out):
	"""«Ana assigned a CRM Task 418 to you» → «Ana te asignó «Avisar equipo listo»» in the reader's language."""
	label = out["target"].get("label")
	who = out["from_name"]
	if not (label and who and group["category"] == "direct" and group.get("doctype")):
		return None
	text = group.get("raw_title") or group["title"]
	if "removed" in text or "quitó" in text:
		return None
	if group["type"] in ("Assignment", "Task") and _ASSIGNED.search(text):
		return _("{0} assigned you «{1}»").format(who, label)
	if group["type"] == "Mention" and _MENTIONED.search(text):
		return _("{0} mentioned you in «{1}»").format(who, label)
	if group["type"] == "Share" and _SHARED.search(text):
		return _("{0} shared «{1}» with you").format(who, label)
	return None


def _removed_title(group, out):
	"""«Your assignment on task Dar seguimiento has been removed by Administrator» (stored in the actor's language) → «Administrator te quitó la tarea «Dar seguimiento» de Ana López»."""
	parts = kinds.removal_parts(group.get("raw_title") or group["title"])
	what, who, is_task = parts or ("", "", False)
	if who in _SYSTEM_NAMES:
		who = _("System")
	who = out["from_name"] or who
	if group["count"] > 1 and who:
		return _("{0} took you off {1} assignments").format(who, group["count"])
	label = out["target"].get("label")
	if is_task and what and who:
		if label and label != what:
			return _("{0} took you off the task «{1}» for {2}").format(who, what, label)
		return _("{0} took you off the task «{1}»").format(who, what)
	what = label or what
	if what and who:
		return _("{0} took you off «{1}»").format(who, what)
	return _("An assignment was taken off you")


def _actor_name(group):
	"""The reader's name for who did it."""
	user = group.get("from_user")
	if not user:
		return ""
	if user == "Guest":
		found = _FORM_ACTOR.match(kinds.plain(group.get("raw_title") or group["title"]))
		if found:
			return _("Form «{0}»").format(found.group("form"))
	return _full_name(user)


def _reworded(title, group, out):
	"""Stored text the stream can say better: a Guest actor in the writer's language, and a return request named by its order ID."""
	if group.get("from_user") == "Guest" and out["from_name"]:
		for pattern in (_FORM_ACTOR, _GUEST_ACTOR):
			found = pattern.match(title)
			if found:
				return f"{out['from_name']} {title[found.end() :]}"
	found = _RETURN_REQUEST.match(title)
	if found:
		return _("Return request: {0}").format(found.group("reason"))
	return title


def _row_names(group):
	"""The group's rows as mark_read takes them back: {"native": [...], "crm": [...]}."""
	names = {"native": [], "crm": []}
	for source, name in group["rows"]:
		names[source].append(name)
	return names


def _public(group, access, names=False):
	out = {key: value for key, value in group.items() if key not in ("rows", "raw_title")}
	if names:
		out["names"] = _row_names(group)
	out["latest"] = str(group["latest"])
	out["from_name"] = _actor_name(group)
	out["target"] = resolve.target(group, access)
	if group.get("removed"):
		out["title"] = _removed_title(group, out)
	else:
		out["title"] = _direct_title(group, out) or _reworded(
			kinds.display(group["title"], 240) or _("New notification"), group, out
		)
	body = kinds.display(group["body"], 280)
	if body.startswith(out["title"]):
		# Producers that repeat the subject as the first line of the body.
		body = body[len(out["title"]) :].strip()
	if (
		body == out["title"]
		or _GENERIC_ASSIGNMENT.search(body)
		or _ASSIGNMENT_FOR.match(body)
		or body == out["target"].get("label")
	):
		body = ""
	out["body"] = body
	out["title"] = kinds.doctype_in_words(out["title"], group.get("doctype"), _)
	return out


def stream(view="inbox", category="all", q="", start=0, limit=PAGE, actionable=False):
	"""``actionable`` (Hoy «Avisos que piden acción») leaves out quiet system news, such as an assignment someone took off you."""
	user = _user()
	view = view if view in VIEWS else "inbox"
	category = category if category in kinds.CATEGORIES else "all"
	start, limit = max(cint(start), 0), min(max(cint(limit) or PAGE, 1), 100)
	q = (q or "").strip()[:120]
	prefs = get_prefs(user)
	rows, capped = _rows(user, "history" if view == "history" else "inbox")
	groups = group_rows(rows, prefs)
	counts = {cat: 0 for cat in kinds.CATEGORIES}
	if view == "history":
		unread_groups = group_rows(_rows(user, "inbox")[0], prefs)
	else:
		unread_groups = groups
	for group in unread_groups:
		if group["unread"] and group["visibility"] != "off":
			counts[group["category"]] += 1
	visible = [
		g
		for g in groups
		if _in_view(g, view) and _matches(g, category, q) and not (actionable and g["category"] == "system")
	]
	access = resolve.Access()
	# Each unread group carries its rows, so marking it read updates them by name. A capped
	# scan may have left some of a group's rows out: those groups go by key.
	names = view != "history" and not capped
	page = [_public(group, access, names) for group in visible[start : start + limit]]
	muted = [
		{"kind": key, "category": kinds.key_category(key), "label": _muted_label(key)}
		for key in prefs["muted"]
	]
	return {
		"view": view,
		"category": category,
		"groups": page,
		"total": len(visible),
		"more": start + limit < len(visible),
		"capped": capped,
		"counts": counts,
		"badge": badge_count(unread_groups),
		"prefs": prefs,
		"muted_kinds": muted if view == "muted" else [],
	}


def badge():
	user = _user()
	rows, capped = _rows(user, "inbox")
	return {"count": badge_count(group_rows(rows, get_prefs(user))), "capped": capped}


def _lock_conflict(exc):
	code = exc.args[0] if getattr(exc, "args", None) else None
	return code in (1020, 1205, 1213) or frappe.db.is_deadlocked(exc) or frappe.db.is_timedout(exc)


def _locked(fetch):
	try:
		return fetch()
	except Exception as exc:
		if _lock_conflict(exc):
			raise frappe.TimestampMismatchError(
				_("Your avisos changed in another window. Refresh and try again.")
			) from None
		raise


def _set_read(rows, value, request_id=None):
	user = frappe.session.user
	native = [name for source, name in rows if source == "native"]
	crm = [name for source, name in rows if source == "crm"]
	if native:
		log = frappe.qb.DocType("Notification Log")
		(
			frappe.qb.update(log)
			.set(log.read, value)
			.where(log.for_user == user)
			.where(log.name.isin(native))
		).run()
	if crm:
		note = frappe.qb.DocType("CRM Notification")
		(
			frappe.qb.update(note)
			.set(note.read, value)
			.where(note.to_user == user)
			.where(note.name.isin(crm))
		).run()
	if native or crm:
		# The writer's own tab knows the request id and skips this echo; its other tabs reload.
		payload = {"request_id": str(request_id)[:64]} if request_id else {}
		frappe.publish_realtime("avisos_changed", payload, user=user, after_commit=True)
	return {"native": native, "crm": crm}


def _names(value):
	return [str(name) for name in (value or []) if name][:5000]


def _own_rows(user, read, native, crm):
	"""The caller's rows among these names whose read flag is ``read`` now: by name, with no scan or lock."""
	rows = []
	if native:
		log = frappe.qb.DocType("Notification Log")
		found = (
			frappe.qb.from_(log)
			.select(log.name)
			.where(log.for_user == user)
			.where(log.read == (1 if read else 0))
			.where(log.name.isin(native))
		).run(pluck=True)
		rows.extend(("native", name) for name in found)
	if crm:
		# CRM rows keep the stream's read scope (a WhatsApp notice the reader may no longer open).
		rows.extend(("crm", row["name"]) for row in _crm_rows(user, read, limit=5000, names=crm)[0])
	return rows


def mark_read(keys=None, category=None, view="inbox", names=None, request_id=None):
	"""Mark the caller's unread rows of the given groups (or of a whole category) read; ``names`` (the groups' rows from the stream) skips the regrouping."""
	user = _user()
	keys = [str(key) for key in (keys or []) if key][:200]
	wanted = set(keys)
	if isinstance(names, dict):
		chosen = _locked(
			lambda: _own_rows(user, False, _names(names.get("native")), _names(names.get("crm")))
		)
	else:
		if not keys and category is None:
			frappe.throw(_("Choose which avisos to mark as read."), frappe.ValidationError)
		prefs = get_prefs(user)
		rows = _locked(
			lambda: _native_rows(user, False, lock=True, limit=5000)[0]
			+ _crm_rows(user, False, lock=True, limit=5000)[0]
		)
		chosen = []
		for group in group_rows(rows, prefs):
			if wanted:
				if group["key"] not in wanted:
					continue
			elif not (_in_view(group, view) and _matches(group, category, "")):
				continue
			chosen.extend(group["rows"])
	result = _locked(lambda: _set_read(chosen, 1, request_id))
	result["groups"] = len(wanted) if wanted else None
	return result


def mark_unread(native=None, crm=None, request_id=None):
	"""Undo: only the caller's rows, only those currently read."""
	user = _user()
	rows = _locked(lambda: _own_rows(user, True, _names(native), _names(crm)))
	return _locked(lambda: _set_read(rows, 0, request_id))
