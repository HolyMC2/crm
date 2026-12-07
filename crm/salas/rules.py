"""Salas rules that need no bench: parsing the settings, who an aviso names, previews.

Everything here takes plain values (the settings rows, a doctype's field list as dicts, a
message) so it is tested without a site. crm.salas.settings, rooms and messages read the
site and call these.
"""

import re

# A member field of a record type: a Link to User or Employee, the record's creator, whoever
# the record is assigned to (Frappe's `_assign`), who confirmed a submittable record, or a
# source an installed app names for the doctype (`salas_member_sources`, a name starting «_»).
ASSIGNED = "_assign"
OWNER = "owner"
CONFIRMED = "_confirmed_by"
PSEUDO_FIELDS = (ASSIGNED, OWNER, CONFIRMED)
MEMBER_LINKS = ("User", "Employee")
# Frappe's own underscore columns and crm's pseudo fields: never an app's source name.
RESERVED_SOURCES = frozenset({ASSIGNED, CONFIRMED, "_comments", "_liked_by", "_user_tags", "_seen"})
# A closed rule on `docstatus` closes a cancelled document.
DOCSTATUS = "docstatus"
CANCELLED = "2"

BODY_MAX = 4000
PREVIEW_MAX = 140
TITLE_MAX = 140
FILES_MAX = 10
ARCHIVE_DAYS_DEFAULT = 7
ARCHIVE_DAYS_MAX = 365

_FIELDNAME = re.compile(r"^[a-z_][a-z0-9_]{0,139}$")
_SOURCE = re.compile(r"^_[a-z][a-z0-9_]{0,60}$")
_SPLIT = re.compile(r"[\n,]+")
_SPACE = re.compile(r"\s+")
# Status words that read as finished in the languages Frappe ships the defaults in. Only a
# suggestion the owner sees and changes when adding a record type; never applied by itself.
_CLOSED_WORD = re.compile(
	r"clos|complet|cancel|lost|deliver|done|finish|reject|resolv|"
	r"cerrad|cancelad|perdid|entregad|terminad|finaliz|rechazad|resuelt|hech"
)


def split_list(text):
	"""«a, b\nc» → ["a", "b", "c"] without blanks or repeats, in order."""
	out = []
	for part in _SPLIT.split(str(text or "")):
		part = part.strip()
		if part and part not in out:
			out.append(part)
	return out


def join_list(values):
	return "\n".join(split_list("\n".join(str(v) for v in values or ())))


def member_fields(text):
	"""The fieldnames a record type takes its members from, malformed names dropped."""
	return [name for name in split_list(text) if _FIELDNAME.match(name)]


def member_field_options(fields, submittable=False, sources=()):
	"""Which fields of a doctype can bring members, from its metadata: `fields` is a list of
	{fieldname, fieldtype, options, label}, `sources` the app sources of `app_sources`. Returns
	[{fieldname, label, kind, chosen?}] with the pseudo fields (assigned, creator, and who
	confirmed it when the doctype is submittable) first and the apps' sources last."""
	out = [
		{"fieldname": ASSIGNED, "label": "Assigned to", "kind": "assigned"},
		{"fieldname": OWNER, "label": "Created by", "kind": "owner"},
	]
	if submittable:
		out.append({"fieldname": CONFIRMED, "label": "Who confirmed it", "kind": "confirmed"})
	for field in fields or ():
		if field.get("fieldtype") == "Link" and field.get("options") in MEMBER_LINKS:
			out.append(
				{
					"fieldname": field["fieldname"],
					"label": field.get("label") or field["fieldname"],
					"kind": "user" if field["options"] == "User" else "employee",
					# a person the record names by choice, not one it stamps (who signed, who closed)
					"chosen": not (field.get("read_only") or field.get("hidden")),
				}
			)
	for source in sources or ():
		out.append(
			{
				"fieldname": source["fieldname"],
				"label": source.get("label") or source["fieldname"],
				"kind": "app",
				"chosen": bool(source.get("suggest")),
			}
		)
	return out


def _last(value):
	"""A hook leaf: Frappe merges every app's value into a list; the last app's wins."""
	if isinstance(value, list | tuple):
		return value[-1] if value else None
	return value


def app_sources(raw):
	"""The people sources installed apps name for one doctype (the `salas_member_sources` hook's
	value for it: {"_name": {"label", "people", "suggest"}}, each leaf merged into a list by
	Frappe). Returns [{fieldname, label, people, suggest}]; a name that is not «_word», one of
	Frappe's or crm's own, or a source without `people`, is dropped."""
	out = []
	if not isinstance(raw, dict):
		return out
	for name, spec in raw.items():
		if not isinstance(name, str) or not _SOURCE.match(name) or name in RESERVED_SOURCES:
			continue
		if not isinstance(spec, dict):
			continue
		people = _last(spec.get("people"))
		if not isinstance(people, str) or not people:
			continue
		out.append(
			{
				"fieldname": name,
				"label": str(_last(spec.get("label")) or name),
				"people": people,
				"suggest": bool(_last(spec.get("suggest"))),
			}
		)
	return out


def preset_rule(preset, member_options, closed_options):
	"""An app's starting rule for a record type (`salas_type_presets`) kept to what this site's
	doctype has: members among its member options, in the preset's order; the closed field among
	its closed options with only the values it can take. None when the preset is not a rule."""
	if not isinstance(preset, dict):
		return None
	allowed = {option["fieldname"] for option in member_options or ()}
	members = [name for name in member_fields(join_list(preset.get("members") or ())) if name in allowed]
	options = {option["fieldname"]: option for option in closed_options or ()}
	field = str(preset.get("closed_field") or "").strip()
	values = []
	if field in options:
		values = [
			v
			for v in split_list(join_list(preset.get("closed_values") or ()))
			if v in options[field]["options"]
		]
	if not values:
		field = ""
	return {"members": members, "closed_field": field, "closed_values": values}


def closed_field_options(fields, submittable=False):
	"""Fields whose value can say a record is closed: its Select fields and switches, and
	`docstatus` when the doctype is submittable. [{fieldname, label, fieldtype, options}]."""
	out = []
	if submittable:
		out.append(
			{"fieldname": DOCSTATUS, "label": "Cancelled", "fieldtype": "Docstatus", "options": [CANCELLED]}
		)
	for field in fields or ():
		kind = field.get("fieldtype")
		if kind == "Select":
			options = [o for o in split_list(field.get("options")) if o]
			if options:
				out.append(
					{
						"fieldname": field["fieldname"],
						"label": field.get("label") or field["fieldname"],
						"fieldtype": kind,
						"options": options,
					}
				)
		elif kind == "Check":
			out.append(
				{
					"fieldname": field["fieldname"],
					"label": field.get("label") or field["fieldname"],
					"fieldtype": kind,
					"options": ["1"],
				}
			)
	return out


def suggested_rule(fields, submittable=False):
	"""A first closed rule for a new record type: the `status` Select's finished-looking
	options, else cancellation for a submittable doctype, else none. (field, values)."""
	for field in closed_field_options(fields, submittable):
		if field["fieldname"] == "status" and field["fieldtype"] == "Select":
			values = [o for o in field["options"] if _CLOSED_WORD.search(o.lower())]
			if values:
				return "status", values
	if submittable:
		return DOCSTATUS, [CANCELLED]
	return "", []


def suggested_members(fields, submittable=False, sources=()):
	"""The member fields a new record type starts with: whoever the record is assigned to, the
	people it names by choice (its editable User and Employee links), not the ones it stamps when
	someone signs or closes a step, and the people an app's source suggests."""
	return [
		option["fieldname"]
		for option in member_field_options(fields, submittable, sources)
		if option["kind"] == "assigned" or option.get("chosen")
	]


def is_closed(value, values):
	"""True when a record's value of its closed field is one of the rule's values."""
	if not values:
		return False
	text = "" if value is None else str(value)
	if isinstance(value, bool):
		text = "1" if value else "0"
	return text in {str(v) for v in values}


def clean_body(text):
	"""A message's text: control characters out (tab and newline stay), trimmed, capped."""
	text = "".join(ch for ch in str(text or "") if ch in "\n\t" or ord(ch) >= 32)
	text = text.replace("\r\n", "\n").strip()
	return text[:BODY_MAX]


def preview(body, files=0, kind="Text"):
	"""One line for the rooms list: the text, or what was sent when there is none."""
	line = _SPACE.sub(" ", str(body or "")).strip()
	if line:
		return line[: PREVIEW_MAX - 1] + "…" if len(line) > PREVIEW_MAX else line
	if files:
		return "📎"
	return ""


def mention_targets(asked, members, sender):
	"""The users a message may mention: those asked for who are active members, never the
	sender, in the order asked. `members` is the set of active member users."""
	out = []
	for user in asked or ():
		if isinstance(user, str) and user in members and user != sender and user not in out:
			out.append(user)
	return out


def archive_days(value):
	try:
		days = int(value)
	except (TypeError, ValueError):
		return ARCHIVE_DAYS_DEFAULT
	return max(0, min(days, ARCHIVE_DAYS_MAX))


def file_kind(file_name, mime=None):
	"""image · video · audio · file, from a MIME type or the file's extension."""
	mime = str(mime or "").lower()
	for kind in ("image", "video", "audio"):
		if mime.startswith(kind + "/"):
			return kind
	ext = str(file_name or "").rsplit(".", 1)[-1].lower() if "." in str(file_name or "") else ""
	if ext in ("jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "bmp"):
		return "image"
	if ext in ("mp4", "mov", "webm", "m4v", "3gp"):
		return "video"
	if ext in ("mp3", "m4a", "ogg", "oga", "opus", "wav", "aac", "weba"):
		return "audio"
	return "file"


def notice_text(sender, room, body, show_text):
	"""What a mention says in the bell and on a lock screen: who and where, and the text only
	when the shop allows it. Returns (subject, detail) with the words to translate as keys."""
	detail = preview(body) if show_text else ""
	return {"sender": sender or "", "room": room or "", "detail": detail}


# ── people outside the business (crm.salas.outside) ──────────────────────────

# The kinds of record an outside member is (a supplier, a contact, a worker without an account).
OUTSIDE_KINDS = ("Supplier", "Contact", "Employee")
OUTSIDE_CHANNELS = ("WhatsApp", "Email")
# How many trailing digits make two spellings of one phone the same number (a country code, a
# retired mobile prefix or a leading plus before them never matters); a shorter one compares whole.
NUMBER_TAIL = 10
# The fewest digits a phone number has (a short national number of some countries).
NUMBER_MIN = 8
_EMAIL = re.compile(r"^[^@\s<>\"']+@[^@\s<>\"']+\.[^@\s<>\"']+$")
_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_CODE = re.compile(r"\bSL-([A-HJ-NP-Z2-9]{6})\b", re.IGNORECASE)


def phone_digits(text):
	"""A phone as its digits, or "" when it is too short to be one."""
	digits = "".join(ch for ch in str(text or "") if ch.isdigit())
	return digits if len(digits) >= NUMBER_MIN else ""


def number_tail(digits):
	"""The trailing digits two spellings of one number share: the last NUMBER_TAIL, or all of a
	shorter one."""
	return str(digits or "")[-NUMBER_TAIL:]


def same_number(a, b):
	"""Two spellings of one phone («+52 1 667 123 4567», «526671234567»; «+34 612 345 678»,
	«612345678»): the shorter's trailing digits, at most NUMBER_TAIL, end the longer."""
	a, b = phone_digits(a), phone_digits(b)
	if not a or not b:
		return False
	n = min(NUMBER_TAIL, len(a), len(b))
	return a[-n:] == b[-n:]


def email_address(text):
	"""A plain, lower-case email address, or ""."""
	value = str(text or "").strip().lower()
	return value if _EMAIL.match(value) else ""


def clean_address(channel, text):
	"""The address an outside member is reached at on `channel`, or ""."""
	if channel == "WhatsApp":
		return phone_digits(text)
	if channel == "Email":
		return email_address(text)
	return ""


def masked_address(channel, address):
	"""How co-workers tell an address apart without reading it whole: «••4567», «lu•••@taller.mx»."""
	if channel == "WhatsApp":
		digits = phone_digits(address)
		return f"••{digits[-4:]}" if digits else ""
	email = email_address(address)
	if not email:
		return ""
	local, domain = email.split("@", 1)
	return f"{local[:2]}•••@{domain}"


def outside_reviewed(kind, channel, confirmed, workers_direct):
	"""Whether what reaches this outside member waits in the review queue first. Suppliers and
	outside contacts always; a worker without an account only until their own phone confirmed their
	WhatsApp number, and then only when the owner wants it so."""
	if kind != "Employee" or channel != "WhatsApp":
		return True
	return not (confirmed and workers_direct)


def new_outside_code(choice):
	"""A one-time code a worker's phone sends to confirm their number («SL-7KQ2MX»). `choice` picks
	one character from a string (secrets.choice)."""
	return "SL-" + "".join(choice(_CODE_CHARS) for _ in range(6))


def outside_codes(text):
	"""Every confirmation code in a message, as minted, last first."""
	return [f"SL-{m.upper()}" for m in reversed(_CODE.findall(str(text or "")))]
