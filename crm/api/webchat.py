"""Finite visitor capabilities over the existing customer conversation runtime.

Capabilities authorize only one channel/session. No staff impersonation, identity
merge, consent claim, model, remote transport or transaction boundary lives here.
"""

import hashlib
import hmac
import io
import json
import re
import secrets
from contextlib import contextmanager
from datetime import timedelta, timezone
from functools import wraps
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

import frappe
from frappe.utils import get_datetime, get_system_timezone, now_datetime
from werkzeug.exceptions import HTTPException
from werkzeug.wrappers import Response

CHANNEL = "CRM Webchat Channel"
SESSION = "CRM Webchat Session"
MESSAGE = "CRM Webchat Message"
# Preserve raw JSON types until _post and the endpoint validators run inside
# the guest error envelope; Frappe's argument adapter otherwise coerces 1.0 to 1.
JSONValue = str | int | float | bool | dict | list | None
MAX_BODY_BYTES = 16 * 1024
# A photo or PDF the visitor sends: its own bytes say what it is; nothing else is kept.
MAX_FILE_BYTES = 8 * 1024 * 1024
MAX_UPLOAD_BYTES = MAX_FILE_BYTES + MAX_BODY_BYTES
# A photo's pixels: a phone camera's largest is about 50 MP (the store sends camera shots at 2560 px).
MAX_FILE_PIXELS = 64_000_000
# Anyone with a browser opens a session, so a channel's visitors store at most this much a day and their
# files leave the site after FILE_DAYS (the message keeps what it was and what was read in it).
CHANNEL_FILE_BYTES_A_DAY = 256 * 1024 * 1024
FILE_DAYS = 30
# Apps whose records still point at a visitor's file: f(message names) -> the names whose file stays.
FILE_IN_USE_HOOK = "crm_webchat_file_in_use"
FILE_KINDS = {
	"image/jpeg": ("image", "jpg"),
	"image/png": ("image", "png"),
	"image/webp": ("image", "webp"),
	"application/pdf": ("document", "pdf"),
}
PAGE_SIZE = 50
_WRITE_TOKEN = object()
_PUBLIC_METHODS = frozenset(
	{
		"get_channel",
		"bootstrap",
		"history",
		"send",
		"upload",
		"media",
		"revoke",
		"share_order",
		"share_account",
	}
)
_AUTHENTICATED_METHODS = frozenset(
	{"history", "send", "upload", "media", "revoke", "share_order", "share_account"}
)
# Why a file was refused, for the visitor's own words: (status, reason).
_FILE_REFUSALS = {
	"file_too_large": 413,
	"file_type": 415,
	"attachments_off": 409,
}
_VISITOR_PATHS = {
	prefix + "crm.api.webchat." + method: method
	for prefix in ("/api/method/", "/api/v1/method/")
	for method in _PUBLIC_METHODS
}
_RATE_SCRIPT = (
	"local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n"
)
_SPEND_SCRIPT = (
	"local n=redis.call('INCRBY',KEYS[1],ARGV[2]); "
	"if redis.call('TTL',KEYS[1])<0 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n"
)


class _RequestAuthority:
	__slots__ = ("digest", "path", "request")

	def __init__(self, request, digest):
		self.request, self.path, self.digest = request, request.path, digest

	def __repr__(self):
		return "<private Webchat request authority>"


class FileRefused(frappe.ValidationError):
	"""A visitor's file the channel does not take: too large, another type, or files are off."""

	def __init__(self, reason):
		super().__init__("Webchat file refused.")
		self.reason = reason


def _require(condition, message="Invalid Webchat request."):
	if not condition:
		raise frappe.ValidationError(message)


def _deny():
	raise frappe.PermissionError("Webchat session or channel is unavailable.")


def _canonical(value):
	return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def _hash(value):
	return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _key(*values):
	return _hash(_canonical(list(values)))


def _hex(value):
	_require(isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value))
	return value


def _short(value, maximum=140):
	_require(isinstance(value, str) and 0 < len(value) <= maximum and value == value.strip())
	_require(not any(ord(char) < 32 for char in value))
	try:
		value.encode("utf-8")
	except UnicodeError:
		raise frappe.ValidationError("Invalid Webchat request.") from None
	return value


def _text(value):
	_require(isinstance(value, str) and bool(value.strip()) and len(value) <= 2000)
	_require(not any(ord(char) < 32 and char not in "\n\r\t" for char in value))
	try:
		value.encode("utf-8")
	except UnicodeError:
		raise frappe.ValidationError("Invalid Webchat text.") from None
	return value  # Plain text; never parse/render HTML or normalize frozen text.


def _request_id(value):
	_require(isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,79}", value))
	return value


def _origin(value):
	_short(value, 512)
	try:
		parsed = urlsplit(value)
		_require(
			parsed.scheme == "https"
			and not parsed.username
			and not parsed.password
			and not parsed.query
			and not parsed.fragment
			and parsed.path in {"", "/"}
		)
		host = parsed.hostname.encode("idna").decode("ascii").lower()
		_require(
			len(host) <= 253 and re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?", host) and ".." not in host
		)
		port = parsed.port
		_require(port is None or 1 <= port <= 65535)
		return "https://" + host + (":" + str(port) if port and port != 443 else "")
	except (ValueError, AttributeError, UnicodeError):
		raise frappe.ValidationError(
			frappe._(
				"Enter the website address as https:// plus the domain only, for example https://yourshop.com."
			)
		) from None


def _no_store():
	if getattr(frappe.local, "response_headers", None) is None:
		frappe.local.response_headers = {}
	frappe.local.response_headers.update({"Cache-Control": "private, no-store", "Pragma": "no-cache"})


def _public_time(value):
	return (
		get_datetime(value)
		.replace(tzinfo=ZoneInfo(get_system_timezone()))
		.astimezone(timezone.utc)
		.isoformat()
		.replace("+00:00", "Z")
	)


def _expiry(value):
	zone = ZoneInfo(get_system_timezone())
	start = get_datetime(value).replace(tzinfo=zone).astimezone(timezone.utc)
	return (start + timedelta(hours=24)).astimezone(zone).replace(tzinfo=None)


def _scrub_diagnostics():
	"""Discard visitor request material after validation, including cached JSON.

	Frappe's error sanitizer does not recognize 'capability'. This does not
	replace raw validation or claim to protect failures before RPC dispatch.
	"""
	form = getattr(frappe.local, "form_dict", None)
	if form is not None:
		for key in tuple(form):
			if key != "cmd":
				form[key] = "[redacted]"
	request = getattr(frappe.local, "request", None)
	if request is not None:
		request.__dict__["_cached_data"] = b"{}"
		request.__dict__["_cached_json"] = ({}, {})
		request.__dict__.pop("form", None)
		for upload in (request.__dict__.pop("files", None) or {}).values():
			try:
				upload.close()
			except Exception:
				pass


def _guest(fn=None, *, scrub_after=True):
	"""Static HTTP errors preserve request rollback without secret snapshots.

	Frappe handles HTTPException directly, skipping generic Error Log/Sentry
	traceback snapshots (which otherwise include RPC argument frame locals).
	"""
	if fn is None:
		return lambda function: _guest(function, scrub_after=scrub_after)

	@wraps(fn)
	def protected(*args, **kwargs):
		try:
			return fn(*args, **kwargs)
		except Exception as error:
			_scrub_diagnostics()
			if isinstance(error, frappe.PermissionError):
				status, reason, message = (
					403,
					"session_unavailable",
					"Webchat session or channel is unavailable.",
				)
			elif isinstance(error, frappe.RateLimitExceededError):
				status, reason, message = (
					429,
					"rate_limited",
					"Webchat is temporarily unavailable. Try again later.",
				)
			elif isinstance(error, frappe.TimestampMismatchError):
				# A fence timeout does not disprove an earlier in-flight command.
				# Preserve the client's frozen retry identity like other outages.
				status, reason, message = (
					503,
					"conflict_retry",
					"Webchat is temporarily unavailable. Try again later.",
				)
			elif isinstance(error, FileRefused) and error.reason in _FILE_REFUSALS:
				status, reason, message = _FILE_REFUSALS[error.reason], error.reason, "Webchat file refused."
			elif isinstance(error, frappe.ValidationError):
				status, reason, message = 417, "request_invalid", "Invalid Webchat request."
			else:
				status, reason, message = (
					503,
					"temporarily_unavailable",
					"Webchat is temporarily unavailable. Try again later.",
				)
		finally:
			if scrub_after:
				_scrub_diagnostics()
		# Raise outside the except block: no chained provider/SQL message or
		# traceback can enter the public response, including developer mode.
		response = Response(
			_canonical({"message": message, "reason": reason}),
			status=status,
			content_type="application/json",
			headers={"Cache-Control": "private, no-store", "Pragma": "no-cache"},
		)
		raise HTTPException(response=response) from None

	return protected


@_guest(scrub_after=False)
def prepare_request():
	"""Fixed before-request hook, before Frappe's OAuth/API authentication.

	Normal RPC JSON contains no credential. Keep only its hash in an opaque,
	exact-request context; never create a staff principal or accept body tokens.
	"""
	request = getattr(frappe.local, "request", None)
	method = _VISITOR_PATHS.get(getattr(request, "path", None))
	if not method:
		return
	_no_store()
	token = request.environ.pop("HTTP_AUTHORIZATION", "")
	# Recorder runs earlier in Frappe's before_request list. Exclude only this
	# request, including any header/form copy already captured. No global flag.
	recorder = getattr(frappe.local, "_recorder", None)
	if recorder is not None:
		recorder.headers, recorder.form_dict = {}, {}
		recorder.calls, recorder.events = [], []
		recorder.cleanup()
		recorder._recording = False
	_require(request.method == "POST" and not request.args)
	if frappe.session.user != "Guest":
		_deny()
	digest = None
	if method in _AUTHENTICATED_METHODS:
		if not isinstance(token, str) or not re.fullmatch(r"Bearer [A-Za-z0-9_-]{43}", token):
			_deny()
		digest = _hash(token[7:])
	elif token:
		_deny()
	frappe.local.webchat_authority = _RequestAuthority(request, digest)


def _request_authority():
	context = getattr(frappe.local, "webchat_authority", None)
	request = getattr(frappe.local, "request", None)
	if (
		type(context) is not _RequestAuthority
		or context.request is not request
		or context.path != request.path
	):
		_deny()
	return context


def _post(arguments, optional=()):
	_no_store()
	_request_authority()
	request = getattr(frappe, "request", None)
	_require(request and request.method == "POST" and request.mimetype == "application/json")
	_require(not request.args)  # Capabilities/routing values never accepted in URLs.
	_require(request.content_length is None or 0 < request.content_length <= MAX_BODY_BYTES)
	raw = request.get_data()
	_require(isinstance(raw, bytes) and 0 < len(raw) <= MAX_BODY_BYTES)

	def unique(pairs):
		result = {}
		for key, value in pairs:
			_require(key not in result)
			result[key] = value
		return result

	def nonfinite(_):
		raise ValueError()

	try:
		body = json.loads(raw, object_pairs_hook=unique, parse_constant=nonfinite)
		_require(isinstance(body, dict) and set(arguments) - set(optional) <= set(body) <= set(arguments))
		_require(all(body.get(key) == value for key, value in arguments.items()))
	except (ValueError, TypeError, RecursionError, UnicodeError):
		raise frappe.ValidationError("Invalid Webchat request body.") from None
	_scrub_diagnostics()


def file_kind(content):
	"""The allowed type of a visitor's file by its own bytes (never its name or declared type), or None."""
	if not isinstance(content, bytes):
		return None
	if content[:3] == b"\xff\xd8\xff":
		return "image/jpeg"
	if content[:8] == b"\x89PNG\r\n\x1a\n":
		return "image/png"
	if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
		return "image/webp"
	if content[:5] == b"%PDF-":
		return "application/pdf"
	return None


def file_problem(content, mime):
	"""Why a file whose bytes say `mime` cannot be stored as it is, or None: a photo that does not open
	whole or has too many pixels, a PDF that does not open or carries scripts (what Frappe's File checks
	when it stores and strips a photo, asked before anything is stored)."""
	try:
		if mime == "application/pdf":
			from frappe.utils.pdf import pdf_contains_js

			return "file_type" if pdf_contains_js(content) else None
		from PIL import Image

		with Image.open(io.BytesIO(content)) as image:
			if image.width * image.height > MAX_FILE_PIXELS:
				return "file_too_large"
			image.load()
		return None
	except Exception:
		return "file_type"


def _post_upload(arguments):
	"""Exact Guest multipart: these form fields once each and one part «file»; → the file's bytes.

	The part's name and declared type are ignored; its size is checked before anything is stored.
	"""
	_no_store()
	_request_authority()
	request = getattr(frappe, "request", None)
	_require(request and request.method == "POST" and request.mimetype == "multipart/form-data")
	_require(not request.args)
	if request.content_length is not None and request.content_length > MAX_UPLOAD_BYTES:
		raise FileRefused("file_too_large")
	_require(request.content_length is None or request.content_length > 0)
	try:
		form, files = request.form, request.files
		_require(set(form) == set(arguments) and all(len(form.getlist(key)) == 1 for key in form))
		_require(all(form.get(key) == value for key, value in arguments.items()))
		_require(list(files) == ["file"] and len(files.getlist("file")) == 1)
		content = files["file"].stream.read(MAX_FILE_BYTES + 1)
	except (ValueError, TypeError, UnicodeError, KeyError, OSError):
		raise frappe.ValidationError("Invalid Webchat request body.") from None
	finally:
		_scrub_diagnostics()
	_require(isinstance(content, bytes) and len(content) > 0)
	if len(content) > MAX_FILE_BYTES:
		raise FileRefused("file_too_large")
	return content


def _rate(kind, identity, limit, seconds=60):
	# Atomic first-increment expiry. The general decorator uses a caller form key
	# and forwarded request_ip; neither is appropriate for this bearer protocol.
	try:
		key = frappe.cache.make_key("webchat:" + _key(kind, identity))
		count = frappe.cache.eval(_RATE_SCRIPT, 1, key, seconds)
		if type(count) is not int or count < 1:
			raise ValueError()
	except Exception:
		raise frappe.RateLimitExceededError("Webchat is temporarily unavailable.") from None
	if count > limit:
		raise frappe.RateLimitExceededError("Webchat request limit reached. Try again later.")


def _spend_file_bytes(channel_id, size):
	"""Count a new file's bytes against its channel's day; refused past CHANNEL_FILE_BYTES_A_DAY."""
	try:
		key = frappe.cache.make_key("webchat:" + _key("file_bytes", channel_id, f"{now_datetime():%Y%m%d}"))
		total = frappe.cache.eval(_SPEND_SCRIPT, 1, key, 2 * 86400, size)
		if type(total) is not int or total < size:
			raise ValueError()
	except Exception:
		raise frappe.RateLimitExceededError("Webchat is temporarily unavailable.") from None
	if total > CHANNEL_FILE_BYTES_A_DAY:
		raise frappe.RateLimitExceededError("Webchat request limit reached. Try again later.")


def _public_rate(channel_id, action):
	remote = getattr(frappe.request, "remote_addr", None)
	_require(isinstance(remote, str) and 0 < len(remote) <= 80)
	# Shared BFF egress/channel budgets, not a claim of per-visitor IP identity.
	_rate("ip", remote, 6000)
	_rate("channel", channel_id, 600)
	if action == "bootstrap":
		_rate("bootstrap_ip", remote, 3000, 3600)
		_rate("bootstrap_channel", channel_id, 300, 3600)


def _mark(doc):
	doc.flags.crm_webchat_service = _WRITE_TOKEN
	return doc


def _guard(doc):
	if doc.flags.get("crm_webchat_service") is not _WRITE_TOKEN:
		raise frappe.PermissionError("Use the Webchat service.")


def validate_channel(doc):
	_guard(doc)
	_require(_hex(doc.name) == _hex(doc.account_id))
	_short(doc.label)
	_short(doc.profile)
	_require(
		doc.public_origin == _origin(doc.public_origin)
		and doc.binding_key == _key(doc.profile, doc.public_origin)
	)
	_require(doc.enabled in (0, 1))
	_require(doc.get("allow_attachments") in (None, 0, 1))
	if not doc.is_new():
		old = frappe.db.get_value(
			CHANNEL,
			doc.name,
			["account_id", "profile", "public_origin", "binding_key"],
			as_dict=True,
			for_update=True,
		)
		_require(
			old and all(doc.get(field) == old.get(field) for field in old),
			"Webchat channel binding is immutable.",
		)


def validate_session(doc):
	_guard(doc)
	_hex(doc.name)
	_hex(doc.channel)
	_hex(doc.peer_id)
	_hex(doc.capability_hash)
	_require(doc.name != doc.peer_id and doc.revoked in (0, 1))
	if doc.is_new():
		# Frappe assigns the authoritative creation timestamp before validate.
		# Expiry is server-derived, never a caller-provided extension.
		doc.expires_at = _expiry(doc.creation)
	_require(get_datetime(doc.expires_at) == _expiry(doc.creation))
	if not doc.is_new():
		old = frappe.db.get_value(
			SESSION,
			doc.name,
			["channel", "peer_id", "capability_hash", "expires_at", "creation", "revoked"],
			as_dict=True,
			for_update=True,
		)
		_require(
			old
			and all(str(doc.get(field)) == str(old.get(field)) for field in old if field != "revoked")
			and old.revoked == 0
			and doc.revoked == 1,
			"Webchat sessions may only be revoked.",
		)


def validate_message(doc):
	_guard(doc)
	_require(doc.is_new(), "Webchat transcript is immutable.")
	for field in ("name", "message_key", "channel", "session", "peer_id", "conversation"):
		_hex(doc.get(field))
	_require(doc.direction in {"Incoming", "Outgoing"})
	_request_id(doc.request_id)
	_require(type(doc.control_generation) is int and doc.control_generation >= 1)
	kind = doc.get("content_type") or "text"
	_require(kind in {"text", "image", "document"})
	if kind == "text":
		_require(not doc.get("attach") and not doc.get("attach_hash"))
		_require(doc.text_hash == _hash(_text(doc.text)))
	else:
		# A visitor's own file: no words, and the private File this message alone holds.
		_require(doc.direction == "Incoming" and not doc.get("card"))
		_require(not doc.text and doc.text_hash == _hash(""))
		_hex(doc.attach_hash)
		_require(_private_path(doc.attach))
		_require(
			frappe.db.exists(
				"File",
				{
					"file_url": doc.attach,
					"attached_to_doctype": MESSAGE,
					"attached_to_name": doc.name,
					"is_private": 1,
				},
			)
		)
	if doc.get("card"):
		_require(doc.direction == "Outgoing")
		_card(json.loads(doc.card))
	_require(doc.name == doc.message_key == _key(1, doc.channel, doc.peer_id, doc.direction, doc.request_id))
	session = current_session(doc.channel, doc.peer_id)
	_require(doc.session == session.name)
	from crm.api.conversations import conversation_key

	_require(doc.conversation == conversation_key("Webchat", doc.channel, doc.peer_id))


def _manager():
	user = frappe.session.user
	if not user or user == "Guest" or frappe.db.get_value("User", user, "enabled", for_update=True) != 1:
		raise frappe.PermissionError("System Manager access is required.")
	roles = frappe.db.get_values(
		"Has Role",
		{"parent": user, "parenttype": "User", "parentfield": "roles", "role": "System Manager"},
		"name",
		for_update=True,
	)
	if user != "Administrator" and not roles:
		raise frappe.PermissionError("System Manager access is required.")


def _channel(channel_id, active=True):
	_hex(channel_id)
	row = frappe.db.get_value(
		CHANNEL,
		channel_id,
		["name", "account_id", "enabled", "label", "profile", "public_origin", "binding_key", "modified"],
		as_dict=True,
		for_update=True,
	)
	if not row or row.account_id != channel_id or (active and row.enabled != 1):
		_deny()
	return row


def _config_projection(row):
	out = {
		key: str(row.get(key)) if key == "modified" else row.get(key)
		for key in ("account_id", "label", "profile", "public_origin", "enabled", "modified")
	}
	if row.get("allow_attachments") is not None:
		out["allow_attachments"] = int(row.allow_attachments)
	return out


@frappe.whitelist(methods=["POST"])
def list_channels():
	"""Bounded current-manager configuration projection; no visitor records."""
	_no_store()
	_manager()
	files = ",allow_attachments" if frappe.db.has_column(CHANNEL, "allow_attachments") else ""
	# `files` is a fixed column name chosen above, never caller input.
	# nosemgrep: frappe-sql-format-injection
	rows = frappe.db.sql(
		f"""SELECT account_id,label,profile,public_origin,enabled,modified{files}
        FROM `tabCRM Webchat Channel` ORDER BY label,name LIMIT 101""",
		as_dict=True,
	)
	return {"channels": [_config_projection(row) for row in rows[:100]], "has_more": len(rows) > 100}


@frappe.whitelist(methods=["POST"])
def configure_channel(
	label: str,
	profile: str,
	public_origin: str,
	enabled: bool | int | float | str = 0,
	channel_id: str | None = None,
	expected_modified: str | None = None,
	allow_attachments: bool | int | str | None = None,
):
	"""Create or change a channel. `allow_attachments` (visitors may send photos and PDF): None keeps
	it, a new channel takes them."""
	_no_store()
	_manager()
	label, profile, public_origin = _short(label), _short(profile), _origin(public_origin)
	enabled = _flag(enabled)
	if allow_attachments is not None:
		allow_attachments = _flag(allow_attachments)
	creating = channel_id is None
	if creating:
		_require(expected_modified is None)
		_require(
			not frappe.db.get_value(CHANNEL, {"binding_key": _key(profile, public_origin)}, "name"),
			"This binding already exists. Use its saved channel and revision.",
		)
		channel_id = secrets.token_hex(32)
		doc = frappe.get_doc(
			{
				"doctype": CHANNEL,
				"name": channel_id,
				"account_id": channel_id,
				"binding_key": _key(profile, public_origin),
				"profile": profile,
				"public_origin": public_origin,
			}
		)
	else:
		_channel(channel_id, active=False)
		doc = frappe.get_doc(CHANNEL, channel_id, for_update=True)
		_require(
			isinstance(expected_modified, str) and str(doc.modified) == expected_modified,
			"Webchat channel changed. Reload before saving.",
		)
		_require(
			doc.profile == profile and doc.public_origin == public_origin,
			"Webchat channel binding is immutable.",
		)
	doc.label, doc.enabled = label, enabled
	if allow_attachments is not None and doc.meta.has_field("allow_attachments"):
		doc.allow_attachments = allow_attachments
	if creating:
		_mark(doc).insert(ignore_permissions=True, set_name=doc.name)
	else:
		_mark(doc).save(ignore_permissions=True)
	return _config_projection(doc)


# Security review: Public availability only; _post enforces exact Guest JSON request and _public_rate bounds enumeration.
@frappe.whitelist(allow_guest=True, xss_safe=True, methods=["POST"])  # nosemgrep: guest-whitelisted-method
@_guest
def get_channel(profile: JSONValue, public_origin: JSONValue):
	_post({"profile": profile, "public_origin": public_origin})
	profile, public_origin = _short(profile), _origin(public_origin)
	_public_rate(_key(profile, public_origin), "availability")
	name = frappe.db.get_value(CHANNEL, {"binding_key": _key(profile, public_origin)}, "name")
	if not name:
		return {"available": False}
	row = _channel(name, active=False)
	if row.enabled != 1 or row.profile != profile or row.public_origin != public_origin:
		return {"available": False}
	return {
		"available": True,
		"channel_id": row.name,
		"label": row.label,
		"attachments": attachments_on(row.name),
	}


def _flag(value):
	_require((type(value) in {bool, int} and value in (0, 1)) or (type(value) is str and value in {"0", "1"}))
	return int(value)


def set_attachments(channel_id, allow):
	"""The owner's switch «Clientes pueden mandar fotos y PDF» on one channel (a manager's change,
	from the reading settings or the owner's assistant). → the channel's configuration."""
	_manager()
	_channel(channel_id, active=False)
	_require(frappe.db.has_column(CHANNEL, "allow_attachments"), "This site has not been updated yet.")
	doc = frappe.get_doc(CHANNEL, channel_id, for_update=True)
	doc.allow_attachments = _flag(1 if allow in (True, 1, "1") else 0)
	_mark(doc).save(ignore_permissions=True)
	return _config_projection(doc)


# Security review: Public session creation only; exact Guest JSON and rate limits; returns a new random scoped capability.
@frappe.whitelist(allow_guest=True, xss_safe=True, methods=["POST"])  # nosemgrep: guest-whitelisted-method
@_guest
def bootstrap(channel_id: JSONValue):
	_post({"channel_id": channel_id})
	_hex(channel_id)
	_public_rate(channel_id, "bootstrap")
	_channel(channel_id)
	capability, peer, name = secrets.token_urlsafe(32), secrets.token_hex(32), secrets.token_hex(32)
	created = now_datetime()
	doc = _mark(
		frappe.get_doc(
			{
				"doctype": SESSION,
				"name": name,
				"owner": "Guest",
				"creation": created,
				"channel": channel_id,
				"peer_id": peer,
				"capability_hash": _hash(capability),
				"expires_at": created + timedelta(hours=24),
				"revoked": 0,
			}
		)
	).insert(ignore_permissions=True, set_name=name)
	return {"capability": capability, "expires_at": _public_time(doc.expires_at)}


def current_session(channel_id, peer_id, *, allow_revoked=False):
	"""Internal current eligibility for core dispatch; never a visitor endpoint."""
	_channel(channel_id)
	_hex(peer_id)
	name = frappe.db.get_value(SESSION, {"channel": channel_id, "peer_id": peer_id}, "name", for_update=True)
	if not name:
		_deny()
	doc = frappe.get_doc(SESSION, name, for_update=True)
	if (
		doc.channel != channel_id
		or doc.peer_id != peer_id
		or (doc.revoked and not allow_revoked)
		or get_datetime(doc.expires_at) <= now_datetime()
	):
		_deny()
	return doc


@contextmanager
def _visitor(channel_id, *, allow_revoked=False):
	_hex(channel_id)
	digest = _request_authority().digest
	if not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{64}", digest):
		_deny()
	# Nonlocking routing hint only. Acquire the core fence before any account or
	# session lock; outbound dispatch uses the same lock order.
	hint = frappe.db.get_value(
		SESSION, {"channel": channel_id, "capability_hash": digest}, ["name", "peer_id"], as_dict=True
	)
	if not hint:
		_deny()
	from crm.api import conversations as control

	name = control.conversation_key("Webchat", channel_id, hint.peer_id)
	with control.conversation_fence(name):
		doc = current_session(channel_id, hint.peer_id, allow_revoked=allow_revoked)
		if doc.name != hint.name or not hmac.compare_digest(doc.capability_hash, digest):
			_deny()
		_rate("session", doc.name, 90)
		yield doc, name


def _message_projection(row):
	out = {
		"id": row.name,
		"text": row.text or "",
		"direction": row.direction,
		"created_at": _public_time(row.creation),
	}
	if row.get("content_type") in ("image", "document"):
		# The visitor's own file: what it is; its bytes come through `media`, never a URL.
		out["attachment"] = {"kind": row.content_type}
	if row.get("card"):
		try:
			out["card"] = _card(json.loads(row.card))
		except (TypeError, ValueError, frappe.ValidationError):
			pass  # a malformed card shows as its caption text
	return out


def _history(session, conversation, cursor=None):
	values = [session.channel, session.name, session.peer_id]
	anchor_time = None
	if cursor is not None:
		_hex(cursor)
		anchor = frappe.db.get_value(
			MESSAGE, cursor, ["channel", "session", "peer_id", "creation"], as_dict=True, for_update=True
		)
		_require(
			anchor and (anchor.channel, anchor.session, anchor.peer_id) == tuple(values),
			"Invalid Webchat history cursor.",
		)
		anchor_time = anchor.creation
	card = ",card" if _has_card_column() else ""
	card += ",content_type" if _has_file_columns() else ""
	# `card` holds fixed column names chosen above, never caller input.
	# nosemgrep: frappe-sql-format-injection
	rows = frappe.db.sql(
		f"""SELECT name,text,direction,creation{card} FROM `tabCRM Webchat Message`
        WHERE channel=%s AND session=%s AND peer_id=%s
        AND (%s IS NULL OR creation < %s OR (creation=%s AND name < %s))
        ORDER BY creation DESC,name DESC LIMIT 51 FOR UPDATE""",
		(*values, cursor, anchor_time, anchor_time, cursor),
		as_dict=True,
	)
	selected = rows[:PAGE_SIZE]
	state = frappe.db.get_value("CRM Conversation", conversation, "control_state", for_update=True)
	out = {
		"messages": [_message_projection(row) for row in reversed(selected)],
		"next_cursor": selected[-1].name if len(rows) > PAGE_SIZE else None,
		"control_state": state if state in {"Human", "Bot", "Paused", "Closed"} else None,
	}
	if cursor is None:
		# «Escribiendo…» and «Visto», only for the switches the shop turned on.
		from crm.api.conversation_signals import webchat_state

		signals = webchat_state(conversation)
		if signals.get("seen_at"):
			signals["seen_at"] = _public_time(signals["seen_at"])
		out.update(signals)
	return out


# Security review: Exact Guest JSON plus constant-time capability/session/expiry checks in _visitor; no cross-session history.
@frappe.whitelist(allow_guest=True, xss_safe=True, methods=["POST"])  # nosemgrep: guest-whitelisted-method
@_guest
def history(channel_id: JSONValue, cursor: JSONValue = None):
	_post({"channel_id": channel_id, "cursor": cursor}, optional={"cursor"})
	_hex(channel_id)
	_public_rate(channel_id, "history")
	with _visitor(channel_id) as (session, conversation):
		return _history(session, conversation, cursor)


def _existing(key, session, direction, request_id, text):
	row = frappe.db.get_value(
		MESSAGE,
		key,
		["name", "channel", "session", "peer_id", "direction", "request_id", "text", "text_hash", "creation"],
		as_dict=True,
		for_update=True,
	)
	if row:
		_require(
			(row.channel, row.session, row.peer_id, row.direction, row.request_id, row.text, row.text_hash)
			== (session.channel, session.name, session.peer_id, direction, request_id, text, _hash(text)),
			"This Webchat message request already has different text.",
		)
	return row


def _insert(session, conversation, direction, request_id, text, generation, card=None):
	key = _key(1, session.channel, session.peer_id, direction, request_id)
	doc = frappe.get_doc(
		{
			"doctype": MESSAGE,
			"name": key,
			"message_key": key,
			"channel": session.channel,
			"session": session.name,
			"peer_id": session.peer_id,
			"conversation": conversation,
			"direction": direction,
			"request_id": request_id,
			"text": text,
			"text_hash": _hash(text),
			"control_generation": generation,
		}
	)
	if card is not None:
		_require(direction == "Outgoing" and _has_card_column())
		doc.card = _canonical(_card(card))
	if direction == "Incoming":
		doc.owner = "Guest"
	return _mark(doc).insert(ignore_permissions=True, set_name=doc.name)


def _has_card_column():
	return bool(frappe.db.has_column(MESSAGE, "card"))


def _has_file_columns():
	return bool(frappe.db.has_column(MESSAGE, "attach"))


def _private_path(value):
	return (
		isinstance(value, str)
		and re.fullmatch(r"/private/files/[^/\\\x00-\x1f]{1,200}", value) is not None
		and ".." not in value
	)


def attachments_on(channel_id):
	"""The channel takes visitors' photos and PDFs (the shop's switch, on unless it turned it off)."""
	if not frappe.db.has_column(CHANNEL, "allow_attachments"):
		return False
	return frappe.db.get_value(CHANNEL, channel_id, "allow_attachments") != 0


def _existing_file(key, session, request_id, digest):
	row = frappe.db.get_value(
		MESSAGE,
		key,
		[
			"name",
			"channel",
			"session",
			"peer_id",
			"direction",
			"request_id",
			"attach_hash",
			"text",
			"creation",
			"content_type",
		],
		as_dict=True,
		for_update=True,
	)
	if row:
		_require(
			(row.channel, row.session, row.peer_id, row.direction, row.request_id, row.attach_hash)
			== (session.channel, session.name, session.peer_id, "Incoming", request_id, digest),
			"This Webchat message request already has a different file.",
		)
	return row


def _insert_file(session, conversation, request_id, content, mime, digest, generation):
	"""The visitor's file as a private File held by its own message (stored before the message, so
	the message's validation finds it and no comment lands on a message that does not exist yet)."""
	key = _key(1, session.channel, session.peer_id, "Incoming", request_id)
	kind, extension = FILE_KINDS[mime]
	saved = frappe.get_doc(
		{
			"doctype": "File",
			"file_name": f"webchat-{key[:20]}.{extension}",
			"content": content,
			"is_private": 1,
			"attached_to_doctype": MESSAGE,
			"attached_to_name": key,
		}
	)
	saved.flags.ignore_permissions = True
	saved.insert(ignore_permissions=True)
	doc = frappe.get_doc(
		{
			"doctype": MESSAGE,
			"name": key,
			"message_key": key,
			"channel": session.channel,
			"session": session.name,
			"peer_id": session.peer_id,
			"conversation": conversation,
			"direction": "Incoming",
			"request_id": request_id,
			"text": "",
			"text_hash": _hash(""),
			"content_type": kind,
			"attach": saved.file_url,
			"attach_hash": digest,
			"control_generation": generation,
		}
	)
	doc.owner = "Guest"
	return _mark(doc).insert(ignore_permissions=True, set_name=key)


def message_file(name, *, channel, peer_id, session=None):
	"""(bytes, type) of the file a visitor sent in one message of this channel and peer (and this
	session when given); denied for anything else."""
	_hex(name)
	row = frappe.db.get_value(
		MESSAGE,
		name,
		["name", "channel", "session", "peer_id", "direction", "content_type", "attach"],
		as_dict=True,
	)
	if (
		not row
		or row.channel != channel
		or row.peer_id != peer_id
		or (session is not None and row.session != session)
		or row.direction != "Incoming"
		or row.content_type not in ("image", "document")
		or not _private_path(row.attach)
	):
		_deny()
	files = frappe.get_all(
		"File",
		filters={
			"file_url": row.attach,
			"attached_to_doctype": MESSAGE,
			"attached_to_name": row.name,
			"is_private": 1,
		},
		pluck="name",
		limit=1,
	)
	if not files:
		_deny()
	content = frappe.get_doc("File", files[0]).get_content()
	if isinstance(content, str):
		content = content.encode()
	mime = file_kind(content)
	if not mime or len(content) > MAX_FILE_BYTES:
		_deny()
	return content, mime


def file_response(content, mime, *, cache="private, no-store"):
	"""The file's bytes as they are: its sniffed type, never sniffed again by the browser."""
	kind, extension = FILE_KINDS[mime]
	return Response(
		content,
		status=200,
		content_type=mime,
		headers={
			"Cache-Control": cache,
			"X-Content-Type-Options": "nosniff",
			"Content-Disposition": f'inline; filename="{"foto" if kind == "image" else "documento"}.{extension}"',
		},
	)


def _notify_message(conversation, actor=None):
	"""ID-only after-commit hint to current authorized owner/execution actor.

	Unowned staff queues keep their bounded authorized polling fallback; there
	is no account/global room broadcast or enumeration of potential listeners.
	"""
	from crm.api import conversations as control

	doc = control._load(conversation)
	for user in {doc.human_owner, actor} - {None, "", "Guest"}:
		try:
			control._authorize(doc, user)
		except frappe.PermissionError:
			continue
		frappe.publish_realtime("crm_conversation_updated", {"name": doc.name}, user=user, after_commit=True)


# Security review: Exact Guest JSON plus _visitor capability/session checks, rate limits and immutable request idempotency.
@frappe.whitelist(allow_guest=True, xss_safe=True, methods=["POST"])  # nosemgrep: guest-whitelisted-method
@_guest
def send(channel_id: JSONValue, request_id: JSONValue, text: JSONValue):
	_post({"channel_id": channel_id, "request_id": request_id, "text": text})
	_hex(channel_id)
	_request_id(request_id)
	_text(text)
	_public_rate(channel_id, "send")
	with _visitor(channel_id) as (session, conversation):
		_rate("send", session.name, 30)
		key = _key(1, channel_id, session.peer_id, "Incoming", request_id)
		existing = _existing(key, session, "Incoming", request_id, text)
		if existing:
			return {
				**_history(session, conversation),
				"message": _message_projection(existing),
				"replayed": True,
			}
		from crm.api import conversations as control

		doc = control.get_or_create("Webchat", channel_id, session.peer_id)
		_require(doc.control_state != "Closed", "This conversation is closed.")
		message = _insert(session, conversation, "Incoming", request_id, text, doc.generation)
		control.internal_webchat_customer_reply(conversation, message.name)
		_notify_message(conversation)
		return {**_history(session, conversation), "message": _message_projection(message), "replayed": False}


# Security review: send's guest checks (exact Guest request, _visitor capability/session, _public_rate,
# per-session and per-channel limits, immutable request idempotency) on a multipart body; the type comes
# from the file's own bytes (JPEG, PNG, WebP, PDF) and the file must open as that type (file_problem),
# 8 MB at most and a channel's day of bytes, kept as a private File of its message.
@frappe.whitelist(allow_guest=True, xss_safe=True, methods=["POST"])  # nosemgrep: guest-whitelisted-method
@_guest
def upload(channel_id: JSONValue, request_id: JSONValue):
	content = _post_upload({"channel_id": channel_id, "request_id": request_id})
	_hex(channel_id)
	_request_id(request_id)
	_public_rate(channel_id, "upload")
	mime = file_kind(content)
	if not mime:
		raise FileRefused("file_type")
	with _visitor(channel_id) as (session, conversation):
		# A visitor sends a few files; a store's chat takes about one a minute. The channel's cap
		# bounds what fresh sessions can store between them.
		_rate("upload", session.name, 6)
		_rate("upload_hour", session.name, 20, 3600)
		_rate("upload_channel", channel_id, 60, 3600)
		digest = hashlib.sha256(content).hexdigest()
		key = _key(1, channel_id, session.peer_id, "Incoming", request_id)
		existing = _existing_file(key, session, request_id, digest)
		if existing:
			return {
				**_history(session, conversation),
				"message": _message_projection(existing),
				"replayed": True,
			}
		if not attachments_on(channel_id):
			raise FileRefused("attachments_off")
		problem = file_problem(content, mime)
		if problem:
			raise FileRefused(problem)
		from crm.api import conversations as control

		doc = control.get_or_create("Webchat", channel_id, session.peer_id)
		_require(doc.control_state != "Closed", "This conversation is closed.")
		_spend_file_bytes(channel_id, len(content))
		message = _insert_file(session, conversation, request_id, content, mime, digest, doc.generation)
		control.internal_webchat_customer_reply(conversation, message.name)
		_notify_message(conversation)
		return {**_history(session, conversation), "message": _message_projection(message), "replayed": False}


# Security review: Exact Guest JSON plus _visitor capability checks; only the file this session sent in
# its own message, re-checked by its bytes.
@frappe.whitelist(allow_guest=True, xss_safe=True, methods=["POST"])  # nosemgrep: guest-whitelisted-method
@_guest
def media(channel_id: JSONValue, message_id: JSONValue):
	_post({"channel_id": channel_id, "message_id": message_id})
	_hex(channel_id)
	_hex(message_id)
	_public_rate(channel_id, "media")
	with _visitor(channel_id) as (session, _):
		_rate("media", session.name, 60)
		content, mime = message_file(
			message_id, channel=channel_id, peer_id=session.peer_id, session=session.name
		)
	return file_response(content, mime)


def purge_old_files():
	"""Daily: a visitor's photo or PDF older than FILE_DAYS leaves the site and its message keeps no file
	(the thread shows what it was), unless an app's record still points at it (FILE_IN_USE_HOOK)."""
	if not _has_file_columns():
		return
	cutoff = now_datetime() - timedelta(days=FILE_DAYS)
	hooks = frappe.get_hooks(FILE_IN_USE_HOOK) or []
	kept = 0
	for _page in range(10):  # 2000 messages a day at most; the next day takes the rest
		rows = frappe.get_all(
			MESSAGE,
			filters={"direction": "Incoming", "attach": ["is", "set"], "creation": ["<", cutoff]},
			pluck="name",
			order_by="creation asc",
			limit_start=kept,
			limit_page_length=200,
		)
		if not rows:
			return
		in_use = set()
		for path in hooks:
			in_use |= set(frappe.get_attr(path)(list(rows)) or ())
		for name in rows:
			if name in in_use:
				kept += 1
				continue
			for file in frappe.get_all(
				"File", filters={"attached_to_doctype": MESSAGE, "attached_to_name": name}, pluck="name"
			):
				# Unlinked first: the message gets no «attachment removed» comment.
				frappe.db.set_value(
					"File",
					file,
					{"attached_to_doctype": None, "attached_to_name": None},
					update_modified=False,
				)
				frappe.delete_doc("File", file, ignore_permissions=True)
			frappe.db.set_value(MESSAGE, name, "attach", None, update_modified=False)
		if len(rows) < 200:
			return


def notify_reading(name):
	"""Another app wrote what a visitor's file is (its reading): the open thread repaints."""
	conversation = frappe.db.get_value(MESSAGE, name, "conversation")
	if conversation and frappe.db.exists("CRM Conversation", conversation):
		_notify_message(conversation)


# Security review: Exact Guest JSON plus _visitor capability check; may revoke only that capability session.
@frappe.whitelist(allow_guest=True, xss_safe=True, methods=["POST"])  # nosemgrep: guest-whitelisted-method
@_guest
def revoke(channel_id: JSONValue):
	_post({"channel_id": channel_id})
	_hex(channel_id)
	_public_rate(channel_id, "revoke")
	with _visitor(channel_id, allow_revoked=True) as (session, _):
		if not session.revoked:
			session.revoked = 1
			_mark(session).save(ignore_permissions=True)
		return {"revoked": True}


# Security review: two scoped bearer proofs, strict Guest JSON, current session/channel/profile;
# finite acknowledgement only, no order/payment mutation or staff authority.
@frappe.whitelist(allow_guest=True, xss_safe=True, methods=["POST"])  # nosemgrep: guest-whitelisted-method
@_guest
def share_order(channel_id: JSONValue, order_token: JSONValue):
	_post({"channel_id": channel_id, "order_token": order_token})
	_hex(channel_id)
	_require(isinstance(order_token, str) and re.fullmatch(r"[A-Za-z0-9]{36}", order_token))
	_public_rate(channel_id, "share_order")
	with _visitor(channel_id) as (session, conversation):
		_rate("share_order", session.name, 30)
		from crm.api.webchat_commerce import share

		return share(session, conversation, order_token)


# Security review: two scoped bearer proofs (the chat capability, and the storefront account session
# doco proves for this channel's shop); strict Guest JSON; a context link only, no identity merge.
@frappe.whitelist(allow_guest=True, xss_safe=True, methods=["POST"])  # nosemgrep: guest-whitelisted-method
@_guest
def share_account(channel_id: JSONValue, account_token: JSONValue):
	_post({"channel_id": channel_id, "account_token": account_token})
	_hex(channel_id)
	_require(isinstance(account_token, str) and 0 < len(account_token) <= 200)
	_public_rate(channel_id, "share_account")
	with _visitor(channel_id) as (session, conversation):
		_rate("share_account", session.name, 30)
		from crm.api.webchat_commerce import share_account as share

		return share(session, conversation, account_token)


CARD_FIELDS = frozenset({"title", "detail", "link", "image", "button"})


def _https(value):
	_require(
		isinstance(value, str)
		and 8 < len(value) <= 2000
		and not any(c.isspace() or ord(c) < 32 for c in value)
	)
	parts = urlsplit(value)
	_require(parts.scheme == "https" and bool(parts.hostname) and not parts.username and not parts.password)
	_require(parts.port in (None, 443) and not parts.fragment)
	return value


def _card(value):
	"""A product card the visitor sees in the transcript: plain strings and https URLs.
	Which hosts and files may appear is the outbox's check (outbox_media); this is the
	transcript's own shape."""
	_require(isinstance(value, dict) and {"title", "button"} <= set(value) <= CARD_FIELDS)
	for key, maximum, required in (("title", 80, True), ("detail", 80, False), ("button", 20, True)):
		item = value.get(key, "")
		_require(isinstance(item, str) and len(item) <= maximum and (bool(item.strip()) or not required))
		_require(not any(ord(char) < 32 for char in item))
	for key in ("link", "image"):
		if key in value:
			_https(value[key])
	return value


def validate_payload(payload, *, account_id, peer_id):
	"""Pure finite local payload (text, or a Bot's product card with its caption text);
	canonical bytes shared with native outbox."""
	try:
		_hex(account_id)
		_hex(peer_id)
		_require(isinstance(payload, dict) and payload.get("type") in {"text", "card"})
		if payload["type"] == "text":
			_require(set(payload) == {"type", "text"})
		else:
			_require(set(payload) == {"type", "text", "card"})
			_card(payload["card"])
		_text(payload["text"])
		return _canonical(payload).encode("utf-8")
	except Exception:
		raise ValueError("frozen_payload_invalid") from None


def deliver_local(intent, payload):
	"""One local transcript effect under core authority; outer worker commits it."""
	from crm.api.outbox import require_dispatch

	require_dispatch(intent.name, intent.provider, intent.account_id, intent.peer_id, payload=payload)
	_require(intent.provider == "Webchat")
	frozen = json.loads(validate_payload(payload, account_id=intent.account_id, peer_id=intent.peer_id))
	session = current_session(intent.account_id, intent.peer_id)
	from crm.api import conversations as control

	conversation = control.conversation_key("Webchat", intent.account_id, intent.peer_id)
	_require(conversation == intent.conversation)
	key = _key(1, intent.account_id, intent.peer_id, "Outgoing", intent.name)
	if not _existing(key, session, "Outgoing", intent.name, frozen["text"]):
		_insert(
			session,
			conversation,
			"Outgoing",
			intent.name,
			frozen["text"],
			intent.conversation_generation,
			card=frozen.get("card"),
		)
		_notify_message(conversation, intent.get("actor_user"))
	return {"state": "Accepted", "provider_message_id": "webchat." + key}
