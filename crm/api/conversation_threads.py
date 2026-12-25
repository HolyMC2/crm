"""Customer Inbox/Desk broker: exact identities, finite projections, no sending."""

import json
import re
from contextlib import contextmanager
from urllib.parse import urlencode, urlsplit

import frappe
from frappe import _
from frappe.permissions import has_permission
from frappe.utils.password import decrypt, encrypt

from crm import whatsapp_peer
from crm.api import conversations as control
from crm.conversation_scope import assert_customer_peer
from crm.utils import buscar

MAX_PAGE = 50
SCAN = 200
REFS = tuple(sorted(control.REFERENCES))
# WhatsApp addresses one customer in two spellings: an incoming `from` carries
# the provider's long form (e.g. 5216463445324) while the outgoing `to` we store
# is the short form (526463445324). Same phone, so history and the thread list
# key WhatsApp peers by their last PEER_SUFFIX digits — the phone-key contract
# shared with doco_marketing.services.dedupe.normalize_phone and the SPA's
# phoneNormalize.js. Before this, every reply lived in a second, nameless
# thread.
PEER_SUFFIX = whatsapp_peer.SUFFIX


def _limit(value):
	try:
		value = int(value)
	except (TypeError, ValueError):
		frappe.throw(_("Invalid page size."))
	return min(max(value, 1), MAX_PAGE)


def _actor():
	"""Channel staff, or a department member who may hold routed conversations."""
	actor = frappe.session.user
	roles = control._roles(actor)
	if not roles.intersection(control._channel_roles("WhatsApp")) and not roles.intersection(
		control.departments.member_roles()
	):
		control._deny()
	return actor


@contextmanager
def _quiet_denial():
	messages = list(getattr(frappe.local, "message_log", []) or [])
	try:
		yield
	finally:
		frappe.local.message_log = messages


def _permitted(check):
	try:
		with _quiet_denial():
			check()
		return True
	except (frappe.PermissionError, frappe.DoesNotExistError):
		return False


def _account_probe(provider, account_id, *, write=False):
	control.conversation_key(provider, account_id, "0" * 64 if provider == "Webchat" else "1")
	probe = frappe._dict(
		provider=provider,
		account_id=account_id,
		name=None,
		reference_doctype=None,
		reference_name=None,
		shop_key=None,
	)
	roles, account = control._authorize(probe, write=write)
	return roles, account


def _channel_available(provider):
	apps = frappe.get_installed_apps()
	if provider == "Webchat":
		return all(
			frappe.db.exists("DocType", dt)
			for dt in ("CRM Webchat Channel", "CRM Webchat Message", "CRM Webchat Session")
		)
	if provider == "WhatsApp":
		return (
			"frappe_whatsapp" in apps
			and frappe.db.exists("DocType", "WhatsApp Account")
			and frappe.db.exists("DocType", "WhatsApp Message")
		)
	if provider == "API":
		return bool(frappe.db.exists("DocType", "CRM Channel Message"))
	return (
		"doco_marketing" in apps
		and frappe.db.exists("DocType", "Messenger Page")
		and frappe.db.exists("DocType", "Messenger Message")
	)


def _cursor(value, context):
	if not value:
		return None
	if not isinstance(value, str) or len(value) > 3000:
		frappe.throw(_("Invalid page cursor."))
	try:
		payload = json.loads(decrypt(value))
		if payload["context"] != [frappe.session.user, *context]:
			raise ValueError()
		return payload["position"]
	except Exception:
		frappe.throw(_("Invalid page cursor."))


def _next(position, context):
	# Encryption also prevents cursors disclosing skipped/private peer IDs.
	return encrypt(
		json.dumps({"context": [frappe.session.user, *context], "position": position}, default=str)
	)


def _private_peer(provider, peer):
	return not _permitted(lambda: assert_customer_peer(provider, peer))


def _source_allowed(row, conversation_reference=None):
	dt, name = row.get("reference_doctype"), row.get("reference_name")
	if not dt and not name:
		return True
	if dt not in REFS or not name:
		return False
	if conversation_reference and (dt, name) == conversation_reference:
		# The conversation itself was just authorized for this exact record,
		# through its read permission or the department's own linked record.
		return True

	def check():
		doc = frappe.get_doc(dt, name, for_update=control._locked())
		if not has_permission(dt, "read", doc=doc, user=frappe.session.user, print_logs=False):
			control._deny()

	return _permitted(check)


def _scope(provider, account_id, doc=None):
	"""Per-provider SQL fragments."""
	if doc is not None:
		if (doc.provider, doc.account_id) != (provider, account_id):
			control._deny()
		_, account = control._authorize(doc)
	else:
		_, account = _account_probe(provider, account_id)
	if provider == "Webchat":
		return frappe._dict(
			doctype="CRM Webchat Message",
			table="`tabCRM Webchat Message`",
			peer="m.peer_id",
			peer_match="m.peer_id=%s",
			where="m.channel=%s AND m.direction IN ('Incoming','Outgoing')",
			args=[account.name],
			timestamp="m.creation",
		)
	if provider == "API":
		return frappe._dict(
			doctype="CRM Channel Message",
			table="`tabCRM Channel Message`",
			peer="m.peer_id",
			peer_match="m.peer_id=%s",
			where="m.integration=%s AND m.direction IN ('Incoming','Outgoing')",
			args=[account.name],
			timestamp="m.creation",
		)
	if provider == "WhatsApp":
		return frappe._dict(
			doctype="WhatsApp Message",
			table="`tabWhatsApp Message`",
			peer=whatsapp_peer.peer_sql("m."),
			account_id=account_id,
			where="m.whatsapp_account=%s AND m.type IN ('Incoming','Outgoing')",
			args=[account.name],
			timestamp="COALESCE(m.external_sent_at,m.creation)"
			if frappe.db.has_column("WhatsApp Message", "external_sent_at")
			else "m.creation",
		)
	page_id = frappe.db.get_value("Messenger Page", account.name, "page_id", for_update=control._locked())
	platform = (
		"(m.platform='Messenger' OR m.platform IS NULL OR m.platform='')"
		if provider == "Messenger"
		else "m.platform='Instagram'"
	)
	return frappe._dict(
		doctype="Messenger Message",
		table="`tabMessenger Message`",
		peer="m.psid",
		peer_match="m.psid=%s",
		where=f"m.page_id=%s AND {platform} AND m.direction IN ('Incoming','Outgoing')"
		" AND COALESCE(NULLIF(m.event_type,''),'message') IN ('message','echo')",
		args=[page_id],
		timestamp="COALESCE(m.sent_ts,m.creation)",
	)


def _peer_rows(scope, peer):
	"""(SQL, values): this customer's rows in `scope`."""
	if scope.doctype == "WhatsApp Message":
		return whatsapp_peer.rows_of(scope.account_id, peer, alias="m.")
	return scope.peer_match, [peer]


def _reference_clause(scope=None):
	# Never even fetch Chart/Patient/non-CRM content or attachment columns.
	if scope and scope.doctype in ("CRM Webchat Message", "CRM Channel Message"):
		return "1=1"  # This private transcript has no source-document fields.
	return "(COALESCE(m.reference_doctype,'')='' OR m.reference_doctype IN ('CRM Inquiry','CRM Lead','CRM Deal'))"


def _reference_columns(scope):
	if scope.doctype in ("CRM Webchat Message", "CRM Channel Message"):
		return "NULL AS reference_doctype, NULL AS reference_name"
	return "m.reference_doctype, m.reference_name"


def message_metadata(scope, name):
	"""One message's history metadata inside `scope` (None when it lies outside it)."""
	# Security review: _scope supplies only fixed SQL structure; the name is a bound parameter.
	rows = frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
		f"""SELECT m.name, {_reference_columns(scope)}, {scope.timestamp} AS timestamp
        FROM {scope.table} m WHERE m.name=%s AND {scope.where} AND {_reference_clause(scope)}""",
		[name, *scope.args],
		as_dict=True,
	)
	return rows[0] if rows else None


def _metadata(scope, peer, *, cursor=None, limit=SCAN):
	customer, names = _peer_rows(scope, peer)
	args = [*scope.args, *names]
	before = ""
	if cursor:
		if not isinstance(cursor, list) or len(cursor) != 2 or not all(isinstance(v, str) for v in cursor):
			frappe.throw(_("Invalid history cursor."))
		before = f" AND ({scope.timestamp}<%s OR ({scope.timestamp}=%s AND m.name<%s))"
		args.extend([cursor[0], cursor[0], cursor[1]])
	references = _reference_columns(scope)
	# Security review: _scope supplies only fixed SQL structure; all request values use bound parameters.
	return frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
		f"""SELECT m.name, {references},
        {scope.timestamp} AS timestamp FROM {scope.table} m
        WHERE {scope.where} AND {customer} AND {_reference_clause(scope)}{before}
        ORDER BY {scope.timestamp} DESC,m.name DESC LIMIT {int(limit)}{control._for_update()}""",
		args,
		as_dict=True,
	)


def _first_visible(scope, peer):
	if scope.doctype in ("CRM Webchat Message", "CRM Channel Message"):
		rows = _metadata(scope, peer, limit=1)
		return rows[0] if rows else None
	customer, names = _peer_rows(scope, peer)
	# Permission-check distinct references before selecting the preview. A long
	# run of denied messages must not hide an older, readable customer message.
	# Security review: _scope supplies only fixed SQL structure; all request values use bound parameters.
	references = frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
		f"""SELECT DISTINCT m.reference_doctype,m.reference_name
        FROM {scope.table} m WHERE {scope.where} AND {customer}
        AND {_reference_clause()}""",
		[*scope.args, *names],
		as_dict=True,
	)
	clauses, args = [], []
	for row in references:
		if _source_allowed(row):
			clauses.append("(COALESCE(m.reference_doctype,'')=%s AND COALESCE(m.reference_name,'')=%s)")
			args.extend([row.reference_doctype or "", row.reference_name or ""])
	if not clauses:
		return None
	# Security review: _scope supplies only fixed SQL structure; all request values use bound parameters.
	rows = frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
		f"""SELECT m.name,m.reference_doctype,m.reference_name,
        {scope.timestamp} AS timestamp FROM {scope.table} m
        WHERE {scope.where} AND {customer} AND ({" OR ".join(clauses)})
        ORDER BY {scope.timestamp} DESC,m.name DESC LIMIT 1{control._for_update()}""",
		[*scope.args, *names, *args],
		as_dict=True,
	)
	return rows[0] if rows else None


def _safe_attachment(value, doctype, message_name):
	if not isinstance(value, str) or len(value) > 1000:
		return None
	parsed = urlsplit(value)
	if (
		parsed.scheme
		or parsed.netloc
		or parsed.query
		or parsed.fragment
		or not parsed.path.startswith(("/files/", "/private/files/"))
	):
		return None
	if any(part in {".", ".."} for part in parsed.path.split("/")) or "%" in value or "\\" in value:
		return None
	files = frappe.db.get_values(
		"File",
		{"file_url": value},
		["name", "is_private", "attached_to_doctype", "attached_to_name"],
		as_dict=True,
		for_update=control._locked(),
	)
	if len(files) != 1:
		return None
	f = files[0]
	if f.attached_to_doctype == doctype and f.attached_to_name == message_name:
		pass
	elif f.attached_to_doctype in REFS and _source_allowed(
		{"reference_doctype": f.attached_to_doctype, "reference_name": f.attached_to_name}
	):
		pass
	else:
		return None
	# Protected downloads still require Frappe's actual File permission. This
	# broker does not create public copies or proxy arbitrary provider URLs.
	if f.is_private:
		file_doc = frappe.get_doc("File", f.name, for_update=control._locked())
		if not has_permission("File", "read", doc=file_doc, user=frappe.session.user, print_logs=False):
			return None
	return value


def _message(scope, metadata):
	locked = control._locked()
	if scope.doctype == "CRM Webchat Message":
		files = ["content_type", "attach"] if frappe.db.has_column(scope.doctype, "attach") else []
		row = frappe.db.get_value(
			scope.doctype,
			metadata.name,
			["direction", "text", "conversation", *files, *_reading_fields(scope.doctype)],
			as_dict=True,
			for_update=locked,
		)
		direction, content = row.direction, row.text
		# A visitor's photo or PDF is a private File only its message holds: staff read it through
		# webchat_file, which authorizes the conversation like this history did. One the site no longer
		# keeps (crm.api.webchat.purge_old_files) still says what it was.
		kind = row.get("content_type") if row.get("content_type") in ("image", "document") else None
		row.update(
			{
				"attach": webchat_file_url(row.conversation, metadata.name)
				if kind and row.get("attach")
				else None,
				"content_type": kind or "text",
				"status": "",
			}
		)
	elif scope.doctype == "CRM Channel Message":
		row = frappe.db.get_value(
			scope.doctype, metadata.name, ["direction", "text", "status"], as_dict=True, for_update=locked
		)
		direction, content = row.direction, row.text
		row.update({"attach": None, "content_type": "text"})
	elif scope.doctype == "WhatsApp Message":
		fields = [
			"type",
			"message",
			"content_type",
			"attach",
			"status",
			"is_demo",
			"template",
			"template_parameters",
			"body_param",
			*_transcript_fields(scope.doctype),
			*_reading_fields(scope.doctype),
		]
		row = frappe.db.get_value(scope.doctype, metadata.name, fields, as_dict=True, for_update=locked)
		direction, content = row.type, row.message
	else:
		fields = [
			"direction",
			"content",
			"content_type",
			"attach",
			"status",
			*_transcript_fields(scope.doctype),
			*_reading_fields(scope.doctype),
		]
		row = frappe.db.get_value(scope.doctype, metadata.name, fields, as_dict=True, for_update=locked)
		direction, content = row.direction, row.content
	if scope.doctype == "CRM Webchat Message":
		attachment = row.attach
	else:
		attachment = _safe_attachment(row.attach, scope.doctype, metadata.name) if row.attach else None
	content_type = row.content_type or "text"
	text = str(content or "")[:20000]
	if not text and scope.doctype == "WhatsApp Message" and row.get("template"):
		# A template send stores only the template name and its parameters.
		text = _template_text(metadata.name, row)[:20000]
	if content_type != "text" and not text:
		text = {"image": "Imagen", "video": "Video", "audio": "Audio", "document": "Documento"}.get(
			content_type, "Mensaje sin texto"
		)
	return {
		"id": metadata.name,
		"direction": "out" if direction == "Outgoing" else "in",
		"content": text,
		"content_type": content_type,
		"attach": attachment,
		"attachment_restricted": bool(row.attach and not attachment),
		"timestamp": str(metadata.timestamp),
		"status": row.status or "",
		"is_demo": bool(row.get("is_demo")),
		# A customer's voice note in words, when doco_marketing transcribed it.
		"transcript": row.get("doco_transcript") or None,
		"transcript_state": row.get("doco_transcript_state") or None,
		# What a picture, document or video is, when doco read it (comprobantes_pago): one line and its
		# state, and whether an app proposed something with it for a person to decide.
		**media_reading(row),
		"media_proposal": media_proposal(scope.doctype, metadata.name, row),
	}


WEBCHAT_FILE = "/api/method/crm.api.conversation_threads.webchat_file"


def webchat_file_url(conversation, message):
	return f"{WEBCHAT_FILE}?{urlencode({'conversation': conversation, 'message': message})}"


@frappe.whitelist(methods=["GET"])
def webchat_file(conversation: str, message: str):
	"""A photo or PDF a Webchat visitor sent, for staff who may read that conversation (the same checks as its history); its bytes as stored, typed by their own content."""
	from crm.api import webchat

	_actor()
	doc = control._load(conversation)
	control._authorize(doc)
	if doc.provider != "Webchat" or _private_peer(doc.provider, doc.peer_id):
		control._deny()
	if frappe.db.get_value("CRM Webchat Message", message, "conversation") != doc.name:
		control._deny()
	content, mime = webchat.message_file(message, channel=doc.account_id, peer_id=doc.peer_id)
	return webchat.file_response(content, mime, cache="private, max-age=3600")


READING = ("doco_lectura_estado", "doco_lectura_tipo", "doco_lectura")


def preview_text(message):
	"""A queue row's one line for a message: what doco read in a picture, document or video («Foto del equipo: pantalla estrellada»), else its text («Imagen» when nothing read it)."""
	return str(message.get("media_label") or message.get("content") or "")


PROPOSAL = "Propuesta de Medio"


def media_proposal(doctype, name, row):
	"""Whether doco's reading left a proposal on this message (evidence for an order, a customer's fiscal data); False on a site without doco."""
	if not str(row.get("doco_lectura_estado") or "").startswith("Listo"):
		return False
	if row.get("doco_lectura_tipo") in (None, "", "comprobante_pago", "otro"):
		return False
	if not frappe.db.table_exists(PROPOSAL):
		return False
	return bool(frappe.db.exists(PROPOSAL, {"mensaje_doctype": doctype, "mensaje": name}))


# Apps that read files draw the card a read file opens: f(message doctype, names) -> {name: card}.
MEDIA_CARDS_HOOK = "crm_media_cards"


def media_cards(doctype, names):
	"""The cards the apps draw for these read files (doco: a payment proof's check, for those who review proofs), so the chip opens one drawn; a failing app leaves its chips to read on the tap."""
	cards = {}
	if not names:
		return cards
	for path in frappe.get_hooks(MEDIA_CARDS_HOOK) or []:
		try:
			cards.update(frappe.get_attr(path)(doctype, list(names)) or {})
		except Exception:
			frappe.log_error(title=f"crm_media_cards {path}")
	return cards


def with_media_cards(doctype, messages, key):
	"""Each read file among `messages` takes its card (`media_card`) in one call per app."""
	read = [
		m[key]
		for m in messages
		if str(m.get("media_state") or m.get("doco_lectura_estado") or "").startswith("Listo")
	]
	cards = media_cards(doctype, read)
	for message in messages:
		if message[key] in cards:
			message["media_card"] = cards[message[key]]
	return messages


def _reading_fields(doctype):
	return list(READING) if frappe.db.has_column(doctype, "doco_lectura_estado") else []


def media_reading(row):
	"""{media_state, media_kind, media_label} of a message doco read; empty values when it was not read (a site without doco, a line that does not read pictures)."""
	state = str(row.get("doco_lectura_estado") or "")
	label = " ".join(str(row.get("doco_lectura") or "").split())[:280]
	if state.startswith(("Omitido", "Error")):
		label = ""
	return {
		"media_state": state or None,
		"media_kind": row.get("doco_lectura_tipo") or None,
		"media_label": label or None,
	}


def _transcript_fields(doctype):
	return (
		["doco_transcript", "doco_transcript_state"]
		if frappe.db.has_column(doctype, "doco_transcript")
		else []
	)


def _actions(doc):
	if not _permitted(lambda: control._authorize(doc, write=True)):
		return [], False
	actor = frappe.session.user
	roles = control._roles(actor)
	manager = control.manager_for(roles, doc)
	owns = doc.human_owner == actor
	actions = []
	if doc.control_state != "Closed" and (not doc.human_owner or owns or manager):
		actions.append("take")
	if doc.control_state == "Human" and doc.human_owner and not owns:
		actions.append("request")
	if doc.control_state == "Human" and (owns or manager):
		actions.extend(["transfer", "release"])
	if doc.control_state != "Closed" and (owns or manager or doc.control_state == "Bot"):
		actions.append("pause")
	if owns or manager:
		actions.append("close" if doc.control_state != "Closed" else "reopen")
	return actions, manager and not owns


def _detail(doc):
	result = control._projection(doc)
	result["display_name"] = _display_names(doc.provider, [doc.peer_id]).get(doc.peer_id, doc.peer_id)
	result.update(_number(doc.provider, doc.account_id, doc.peer_id))
	result["allowed_actions"], result["manager_reason_required"] = _actions(doc)
	result["actor"] = frappe.session.user
	from crm.api.outbox import channel_send_ready

	result["send_available"] = bool(
		doc.control_state == "Human"
		and doc.human_owner == frappe.session.user
		and "release" in result["allowed_actions"]
		and doc.provider_control in ("Not Applicable", "Ours")
		and frappe.db.exists("DocType", "CRM Outbound Intent")
		and (doc.provider in {"WhatsApp", "Webchat"} or channel_send_ready(doc.provider))
	)
	result["context_links"] = control.context_view(doc)
	result["automation_run"] = doc.get("automation_run") or None
	result["routed_at"] = doc.get("routed_at")
	from crm.inbox.labels import parse

	result["labels"] = parse(doc.get("labels"))
	result["snoozed_until"] = doc.get("snoozed_until")
	result["snoozed_by"] = doc.get("snoozed_by")
	from crm.inbox import csat, waiting

	result["waiting_since"] = (
		waiting.waiting_since(doc, waiting.last_replies([doc.name])) if waiting.ready() else None
	)
	result["ratings"] = csat.recent(doc.name)
	result["control_requests"] = frappe.db.get_values(
		control.EVENT,
		{"conversation": doc.name, "action": "request", "to_generation": doc.generation},
		["actor_user", "creation"],
		as_dict=True,
		order_by="creation desc",
		limit=20,
	)
	return result


def _display_name(provider, peer_id):
	if whatsapp_peer.is_user_id(peer_id) and provider == "WhatsApp":
		return _("WhatsApp customer")
	return "Visitante " + peer_id[:8].upper() if provider == "Webchat" else peer_id


def hidden_name(user_id):
	"""What a customer who hides their number is called: the name their WhatsApp sends, never their id."""
	return _display_names("WhatsApp", [user_id]).get(user_id) or _("WhatsApp customer")


def _number(provider, account_id, peer):
	"""{number_hidden, phone} of a WhatsApp customer: `phone` is what may be dialled or shown as a number."""
	if provider != "WhatsApp":
		return {}
	phone = whatsapp_peer.phone_of(account_id, peer)
	return {"phone": phone or None, "number_hidden": not phone}


def _display_names(provider, peers):
	"""{peer: label}. A WhatsApp peer resolves to the Contact that owns the number (last PEER_SUFFIX digits), else the profile name the customer's own WhatsApp sent with an incoming message, else the raw number."""
	peers = [p for p in peers if p]
	names = {p: _display_name(provider, p) for p in peers}
	if provider == "API" and peers:
		# The name the bridged channel sent with the customer's latest message.
		for row in frappe.db.sql(
			"""SELECT peer_id, sender_name FROM `tabCRM Channel Message`
            WHERE direction='Incoming' AND COALESCE(sender_name,'')<>'' AND peer_id IN %(peers)s
            ORDER BY creation DESC""",
			{"peers": tuple(sorted(set(peers))[:SCAN])},
			as_dict=True,
		):
			if names.get(row.peer_id) == row.peer_id:
				names[row.peer_id] = row.sender_name
		return names
	if provider != "WhatsApp" or not peers:
		return names
	people = whatsapp_peer.known(peers)
	for p, person in people.items():
		names[p] = person.profile_name or (person.username and f"@{person.username}") or names[p]
	keys = {
		p: phone[-PEER_SUFFIX:]
		for p in peers
		if (phone := (people.get(p) or {}).get("phone") if whatsapp_peer.is_user_id(p) else p)
	}
	if not keys:
		return names
	wanted = tuple(sorted(set(keys.values()))[:SCAN])
	found = {}
	for c in frappe.db.sql(
		"""SELECT RIGHT(REGEXP_REPLACE(COALESCE(mobile_no,''),'[^0-9]',''),%(suffix)s) AS k,
            full_name, first_name, last_name
        FROM `tabContact`
        WHERE RIGHT(REGEXP_REPLACE(COALESCE(mobile_no,''),'[^0-9]',''),%(suffix)s) IN %(keys)s
        ORDER BY modified DESC""",
		{"keys": wanted, "suffix": PEER_SUFFIX},
		as_dict=True,
	):
		full = c.full_name or " ".join(p for p in [c.first_name, c.last_name] if p).strip()
		if full:
			found.setdefault(c.k, full)
	missing = tuple(k for k in wanted if k not in found)
	if missing:
		for row in frappe.db.sql(
			"""SELECT RIGHT(m.`from`,%(suffix)s) AS k, m.profile_name
            FROM `tabWhatsApp Message` m WHERE m.type='Incoming' AND COALESCE(m.profile_name,'')<>''
            AND RIGHT(m.`from`,%(suffix)s) IN %(keys)s ORDER BY m.creation DESC""",
			{"keys": missing, "suffix": PEER_SUFFIX},
			as_dict=True,
		):
			found.setdefault(row.k, row.profile_name)
	for p, k in keys.items():
		if k in found:
			names[p] = found[k]
	return names


def _template_text(message_name, row):
	"""Body of a template send: the supervised queue keeps the exact rendered preview (wins when present); else the template body with its stored parameters substituted; else the template's name."""
	from crm.api.whatsapp import redact_for_display

	return redact_for_display(_template_body(message_name, row))


def _template_body(message_name, row):
	if frappe.db.exists("DocType", "WhatsApp Send Review"):
		preview = frappe.db.get_value("WhatsApp Send Review", {"wa_message": message_name}, "preview")
		if preview:
			return str(preview)
	body = frappe.db.get_value("WhatsApp Templates", row.template, "template") if row.template else None
	if not body:
		return "Plantilla: " + str(row.template or "")
	values = []
	for raw in (row.get("template_parameters"), row.get("body_param")):
		if not raw:
			continue
		try:
			parsed = json.loads(raw) if isinstance(raw, str) else raw
		except (TypeError, ValueError):
			continue
		if isinstance(parsed, dict):
			values = [parsed[k] for k in sorted(parsed, key=lambda k: int(k) if str(k).isdigit() else 0)]
		elif isinstance(parsed, list):
			values = parsed
		if values:
			break

	def substitute(match):
		index = int(match.group(1)) - 1
		return str(values[index]) if 0 <= index < len(values) else match.group(0)

	return re.sub(r"\{\{(\d+)\}\}", substitute, str(body))


@frappe.whitelist()
def list_for_reference(doctype: str, name: str, cursor: str | None = None):
	"""Conversations that belong to this record: the native conversations explicitly linked to it, plus (first page only) the threads implied by the record's OWN messages, i.e."""
	_actor()
	if doctype not in REFS or not _source_allowed({"reference_doctype": doctype, "reference_name": name}):
		control._deny()
	context = ["reference_threads", doctype, name]
	after = _cursor(cursor, context) or ""
	if not isinstance(after, str) or (after and not re.fullmatch(r"[0-9a-f]{64}", after)):
		frappe.throw(_("Invalid page cursor."))
	references = [(doctype, name), *_converted_from(doctype, name)]
	rows = frappe.get_all(
		control.DOCTYPE,
		filters={
			"reference_doctype": ["in", sorted({dt for dt, _ in references})],
			"reference_name": ["in", sorted({ref for _, ref in references})],
			"name": [">", after],
		},
		fields=["name"],
		order_by="name asc",
		limit=SCAN + 1,
	)
	items, seen = [], set()
	for row in rows[:SCAN]:
		doc = control._load(row.name)
		# Check the row again: a concurrent relink must not leak it.
		if (doc.reference_doctype, doc.reference_name) not in references:
			continue
		if _permitted(lambda: control._authorize(doc)):
			items.append(_reference_item(doc.provider, doc.account_id, doc.peer_id, doc))
			seen.add(doc.name)
	if not after:
		for ref_doctype, ref_name in references:
			items.extend(_implied_threads(ref_doctype, ref_name, seen))
	return {"items": items, "next_cursor": _next(rows[SCAN - 1].name, context) if len(rows) > SCAN else None}


def _converted_from(doctype, name):
	"""The lead a deal was converted from, when the user may read it."""
	if doctype != "CRM Deal" or "CRM Lead" not in REFS:
		return []
	lead = frappe.db.get_value("CRM Deal", name, "lead")
	if not lead or not _source_allowed({"reference_doctype": "CRM Lead", "reference_name": lead}):
		return []
	return [("CRM Lead", lead)]


def _reference_item(provider, account_id, peer, doc=None):
	"""One row of list_for_reference: the conversation when materialized, else the exact legacy identity, plus the newest visible message as preview."""
	scope = None
	try:
		with _quiet_denial():
			scope = _scope(provider, account_id)
	except (frappe.PermissionError, frappe.DoesNotExistError):
		scope = None
	visible = _first_visible(scope, peer) if scope else None
	message = _message(scope, visible) if visible else None
	return {
		"name": doc.name if doc else None,
		"provider": provider,
		"account_id": account_id,
		"peer_id": peer,
		"display_name": _display_names(provider, [peer]).get(peer, peer),
		"materialized": bool(doc),
		"control_state": doc.control_state if doc else "Human",
		"human_owner": doc.human_owner if doc else None,
		"preview": preview_text(message)[:160] if message else "",
		"last_message_at": message["timestamp"] if message else None,
		**_number(provider, account_id, peer),
	}


def _implied_threads(doctype, name, seen):
	"""(provider, account_id, peer) triples named by the record's own messages, one per customer (WhatsApp spellings collapsed), each authorized as the thread list would; already listed conversations are skipped."""
	candidates = []  # (provider, account_id, peer)
	if _channel_available("WhatsApp"):
		if whatsapp_peer.has_user_ids():
			query = """SELECT m.whatsapp_account AS account,
				COALESCE(NULLIF(COALESCE(CASE WHEN m.type='Incoming' THEN m.`from` ELSE m.`to` END,''),''),m.wa_user_id) AS peer
				FROM `tabWhatsApp Message` m
				WHERE m.reference_doctype=%s AND m.reference_name=%s AND m.type IN ('Incoming','Outgoing')
				GROUP BY 1, 2"""
		else:
			query = """SELECT m.whatsapp_account AS account,
				COALESCE(CASE WHEN m.type='Incoming' THEN m.`from` ELSE m.`to` END,'') AS peer
				FROM `tabWhatsApp Message` m
				WHERE m.reference_doctype=%s AND m.reference_name=%s AND m.type IN ('Incoming','Outgoing')
				GROUP BY 1, 2"""
		rows = frappe.db.sql(query, (doctype, name), as_dict=True)
		accounts = {}
		if rows:
			accounts = {
				a.name: a.phone_id
				for a in frappe.get_all(
					"WhatsApp Account",
					filters={"name": ["in", sorted({r.account for r in rows if r.account})]},
					fields=["name", "phone_id"],
					limit_page_length=0,
				)
			}
		candidates.extend(("WhatsApp", accounts.get(r.account), r.peer) for r in rows)
	if _channel_available("Messenger"):
		rows = frappe.db.sql(
			"""SELECT m.page_id, m.psid, COALESCE(m.platform,'') AS platform
            FROM `tabMessenger Message` m
            WHERE m.reference_doctype=%s AND m.reference_name=%s AND m.direction IN ('Incoming','Outgoing')
            GROUP BY 1, 2, 3""",
			(doctype, name),
			as_dict=True,
		)
		pages = {}
		if rows:
			pages = {
				p.page_id: p.ig_account_id
				for p in frappe.get_all(
					"Messenger Page",
					filters={"page_id": ["in", sorted({r.page_id for r in rows if r.page_id})]},
					fields=["page_id", "ig_account_id"],
					limit_page_length=0,
				)
			}
		for r in rows:
			if r.platform == "Instagram":
				candidates.append(("Instagram", pages.get(r.page_id), r.psid))
			else:
				candidates.append(("Messenger", r.page_id, r.psid))
	items = []
	for provider, account_id, peer in sorted({c for c in candidates if c[1] and c[2]}):
		if not re.fullmatch(r"[0-9]{1,40}", str(account_id)) or not re.fullmatch(
			control.peer_pattern(provider), str(peer)
		):
			continue
		if not _permitted(lambda: _account_probe(provider, account_id)) or _private_peer(provider, peer):
			continue
		items.append((provider, account_id, peer))
	out = []
	by_account = {}
	for provider, account_id, peer in items:
		by_account.setdefault((provider, account_id), []).append(frappe._dict(peer_id=peer))
	for (provider, account_id), peers in by_account.items():
		for row in _collapse_spellings(provider, account_id, peers):
			peer = row.peer_id
			key = control.conversation_key(provider, account_id, peer)
			doc = control._load(key) if frappe.db.get_value(control.DOCTYPE, key, "name") else None
			if doc and (doc.name in seen or not _permitted(lambda: control._authorize(doc))):
				continue
			item = _reference_item(provider, account_id, peer, doc)
			if doc or item["preview"] or item["last_message_at"]:
				out.append(item)
	return out


@frappe.whitelist()
def list_accounts():
	_actor()
	result = []
	for provider in ("WhatsApp", "Messenger", "Instagram", "Webchat", "API"):
		if not _channel_available(provider):
			continue
		filters = {}
		if provider == "Webchat":
			doctype, field, label, status = "CRM Webchat Channel", "account_id", "label", "enabled"
		elif provider == "API":
			doctype, field, label, status = "CRM Integration", "channel_account_id", "title", "enabled"
			filters = {"api_channel": 1}
		elif provider == "WhatsApp":
			doctype, field, label, status = "WhatsApp Account", "phone_id", "account_name", "status"
		else:
			doctype, field, label, status = (
				"Messenger Page",
				"page_id" if provider == "Messenger" else "ig_account_id",
				"page_name",
				"enabled",
			)
		for row in frappe.db.get_values(
			doctype, filters, ["name", field, label, status], as_dict=True, for_update=control._locked()
		):
			identity = row.get(field)
			if not isinstance(identity, str) or not re.fullmatch(control.account_pattern(provider), identity):
				continue
			if _permitted(lambda: _account_probe(provider, identity)):
				result.append(
					{
						"provider": provider,
						"account_id": identity,
						"label": row.get(label) or identity,
						"active": row.get(status) in ("Active", 1),
					}
				)
	return {
		"available": bool(result),
		"accounts": result,
		"actor": frappe.session.user,
		"send_available": False,
	}


@frappe.whitelist()
def list_threads(provider: str, account_id: str, cursor: str | None = None, limit: int | str = 30):
	from crm.inbox.labels import parse as parse_labels

	_actor()
	scope = _scope(provider, account_id)
	context = ["threads", provider, account_id]
	after = _cursor(cursor, context) or ""
	pattern = control.peer_pattern(provider)
	if not isinstance(after, str) or (after and not re.fullmatch(pattern, after)):
		frappe.throw(_("Invalid page cursor."))
	size = _limit(limit)
	# Metadata-only union: materialized controls plus exact historical peers.
	# Security review: _scope supplies only fixed SQL structure; all request values use bound parameters.
	peers = frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
		f"""SELECT peer_id FROM (
        SELECT peer_id FROM `tabCRM Conversation` WHERE provider=%s AND account_id=%s
        UNION SELECT {scope.peer} AS peer_id FROM {scope.table} m
            WHERE {scope.where} AND {_reference_clause(scope)}
        ) AS candidates WHERE peer_id REGEXP %s AND peer_id>%s
        ORDER BY peer_id LIMIT {SCAN + 1}""",
		[provider, account_id, *scope.args, "^" + pattern + "$", after],
		as_dict=True,
	)
	items, position = [], None
	for row in _collapse_spellings(provider, account_id, peers[:SCAN], listing=True):
		peer, position = row.peer_id, row.position
		if _private_peer(provider, peer):
			continue
		name = control.conversation_key(provider, account_id, peer)
		exists = frappe.db.get_value(control.DOCTYPE, name, "name", for_update=control._locked())
		doc = control._load(name) if exists else None
		if doc and not _permitted(lambda: control._authorize(doc)):
			continue
		visible = _first_visible(scope, peer)
		if not doc and not visible:
			continue
		message = _message(scope, visible) if visible else None
		item = {
			"name": name if doc else None,
			"provider": provider,
			"account_id": account_id,
			"peer_id": peer,
			"display_name": peer,
			"materialized": bool(doc),
			"control_state": doc.control_state if doc else "Human",
			"human_owner": doc.human_owner if doc else None,
			"preview": preview_text(message)[:160] if message else "",
			"last_message_at": message["timestamp"] if message else None,
			**_number(provider, account_id, peer),
			"labels": parse_labels(doc.get("labels")) if doc else [],
			"snoozed_until": doc.get("snoozed_until") if doc else None,
		}
		items.append(item)
		if len(items) == size:
			break
	names = _display_names(provider, [item["peer_id"] for item in items])
	for item in items:
		item["display_name"] = names.get(item["peer_id"], item["peer_id"])
	more = bool(position and any(row.peer_id > position for row in peers))
	return {"items": items, "next_cursor": _next(position, context) if more else None}


def _collapse_spellings(provider, account_id, rows, *, listing=False):
	"""One thread per customer: the spellings of a phone, or the user id of one whose chat began without it (`listing`: that conversation comes by itself among the rows, maybe on another page)."""
	if provider != "WhatsApp":
		return [frappe._dict(peer_id=r.peer_id, position=r.peer_id) for r in rows]
	groups, hidden = {}, whatsapp_peer.governed_numbers(account_id)
	for r in rows:
		if whatsapp_peer.is_user_id(r.peer_id):
			groups[r.peer_id] = [r.peer_id]
		elif r.peer_id[-PEER_SUFFIX:] not in hidden:
			groups.setdefault(r.peer_id[-PEER_SUFFIX:], []).append(r.peer_id)
		elif not listing:
			user_id = hidden[r.peer_id[-PEER_SUFFIX:]]
			groups[user_id] = [user_id]
	keys = {
		control.conversation_key(provider, account_id, p): p
		for members in groups.values()
		if len(members) > 1
		for p in members
	}
	known = set()
	if keys:
		known = {
			keys[n]
			for n in frappe.get_all(control.DOCTYPE, filters={"name": ["in", list(keys)]}, pluck="name")
		}
	out = []
	for members in groups.values():
		chosen = [p for p in members if p in known] or sorted(members, key=len, reverse=True)
		out.append(frappe._dict(peer_id=chosen[0], position=max(members)))
	out.sort(key=lambda r: r.position)
	return out


@frappe.whitelist(methods=["POST"])
def open_thread(provider: str, account_id: str, peer_id: str):
	_actor()
	peer_id = whatsapp_peer.canonical(provider, account_id, peer_id)
	name = control.conversation_key(provider, account_id, peer_id)
	if _private_peer(provider, peer_id):
		control._deny()
	with control.conversation_fence(name):
		_account_probe(provider, account_id, write=True)
		if frappe.db.get_value(control.DOCTYPE, name, "name", for_update=True):
			doc = control._load(name)
			control._authorize(doc)
			return _detail(doc)
		scope = _scope(provider, account_id)
		if not _first_visible(scope, peer_id):
			control._deny()
		# Explicit historical open is the sole mutation: no inferred reference,
		# Lead/person creation, bot policy copy, reply or mark-read provider call.
		return _detail(control.get_or_create(provider, account_id, peer_id))


@frappe.whitelist()
def get_history(conversation: str, cursor: str | None = None, limit: int | str = 50):
	_actor()
	doc = control._load(conversation)
	control._authorize(doc)
	if _private_peer(doc.provider, doc.peer_id):
		control._deny()
	scope = _scope(doc.provider, doc.account_id, doc=doc)
	context = ["history", doc.name]
	position = _cursor(cursor, context)
	rows = _metadata(scope, doc.peer_id, cursor=position, limit=SCAN + 1)
	size, items, last = _limit(limit), [], None
	same = (doc.reference_doctype, doc.reference_name) if doc.reference_doctype else None
	for row in rows[:SCAN]:
		last = [str(row.timestamp), row.name]
		if _source_allowed(row, same):
			items.append(_message(scope, row))
		if len(items) == size:
			break
	more = bool(last and any((str(row.timestamp), row.name) < tuple(last) for row in rows))
	with_media_cards(scope.doctype, items, "id")
	return {
		"conversation": _detail(doc),
		"messages": list(reversed(items)),
		"next_cursor": _next(last, context) if more else None,
	}


@frappe.whitelist()
def list_operators(conversation: str, query: str | None = ""):
	_actor()
	doc = control._load(conversation)
	control._authorize(doc, write=True)
	if _private_peer(doc.provider, doc.peer_id) or "transfer" not in _actions(doc)[0]:
		control._deny()
	query = control._text(query, 80, required=False)
	searched, values = buscar.sql(["name", "full_name"], query)
	# every value is bound; the clause is buscar's own
	candidates = frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
		f"""SELECT name, full_name FROM `tabUser`
        WHERE enabled=1 AND user_type='System User' AND name NOT IN ('Guest','Administrator')
        AND {searched} ORDER BY full_name,name LIMIT 100""",
		values,
		as_dict=True,
	)
	return [
		{"name": row.name, "label": row.full_name or row.name}
		for row in candidates
		if _permitted(lambda: control._authorize(doc, row.name, write=True))
	][:30]
