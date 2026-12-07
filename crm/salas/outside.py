"""People outside the business in a room: suppliers, outside contacts and workers without an account.

They have no Muelle account, so they never read the room. They get only what someone in the room
sends them («para» them, `messages.post(outside=…)`), on WhatsApp or by email, and their answers come
back into the room under their name (`post_from`). The record's customer is never a member: a room
links to the customer's conversation, and a message «al cliente» goes to that conversation.

Who may be reached, and how:

* The owner turns people from outside on (Salas Settings) and picks which kinds: suppliers, outside
  contacts (a Contact that is nobody's customer), workers without an account (an active Employee
  with no user).
* Only the room's admin or the owner role adds them, only someone they can read, and only at a number
  or an email saved on that person's own record.
* What reaches a supplier, a contact or the customer always waits in the review queue first
  (`rules.outside_reviewed`). A worker without an account may be reached directly once their own
  phone sent a one-time code (`confirm_code` → `propose`) and someone who manages the room said yes
  (`confirm`), and only while the owner allows it (`workers_direct`).

crm keeps the members, the messages and the delivery log (Sala Entrega, one row per message and
outside person, its review row when it waits); the app that sends implements `salas_outside_send`
and does the sending, the review and the replies. Without one, nobody from outside can be added.
"""

import json
import secrets

import frappe
from frappe import _
from frappe.utils import cint, cstr, now_datetime

from crm.salas import access, rooms, rules, settings

MEMBER = access.MEMBER
MESSAGE = access.MESSAGE
ENTREGA = "Sala Entrega"
SEND_HOOK = "salas_outside_send"
CUSTOMER_HOOK = "salas_customer_conversation"
LINK_HOOK = "salas_outside_link"
CONVERSATIONS = ("CRM Deal", "CRM Lead")
CODE_MINUTES = 30
CANDIDATES_MAX = 20
_CODE_KEY = "crm_salas_outside_code:{0}"
MEMBER_FIELDS = [
	"name",
	"sala",
	"member_type",
	"party_doctype",
	"party_name",
	"display_name",
	"channel",
	"address",
	"pending_address",
	"confirmed_on",
	"added_by",
	"left_on",
]
# Sala Entrega.status → what the room shows
STATES = {
	"In review": "review",
	"Waiting": "waiting",
	"Sent": "sent",
	"Delivered": "sent",
	"Read": "sent",
	"Failed": "failed",
	"Skipped": "failed",
	"Discarded": "discarded",
}


def kind_label(kind):
	return {"Supplier": _("Supplier"), "Contact": _("Outside contact"), "Employee": _("Worker")}.get(
		kind, _(kind or "")
	)


# ── on or off ────────────────────────────────────────────────────────────────


def sender():
	"""The installed app that reaches people outside (`salas_outside_send`), or None."""
	paths = frappe.get_hooks(SEND_HOOK) or []
	return paths[-1] if paths else None


def on(kind=None):
	"""People from outside are on here (and this kind of them, when given)."""
	data = settings.get()
	outside = data.get("outside") or {}
	if not data["enabled"] or not outside.get("enabled"):
		return False
	return True if kind is None else bool((outside.get("kinds") or {}).get(kind))


def require_on(kind=None):
	if not on():
		frappe.throw(
			_("People outside the business are off in rooms. The owner turns them on in Ajustes, Salas."),
			frappe.PermissionError,
		)
	if kind and not on(kind):
		frappe.throw(
			_("{0} cannot be in rooms in this business. The owner allows them in Ajustes, Salas.").format(
				kind_label(kind)
			),
			frappe.PermissionError,
		)
	if not sender():
		frappe.throw(_("Nothing installed here can reach people outside the business."))


def reviewed(member):
	"""Whether what reaches this outside member waits in the review queue first."""
	outside = settings.get().get("outside") or {}
	return rules.outside_reviewed(
		member.get("party_doctype"),
		member.get("channel"),
		bool(member.get("confirmed_on")),
		bool(outside.get("workers_direct")),
	)


# ── who they are and where they are reached ──────────────────────────────────


def _contacts_of(doctype, name):
	return frappe.get_all(
		"Dynamic Link",
		filters={"link_doctype": doctype, "link_name": name, "parenttype": "Contact"},
		pluck="parent",
		limit=20,
	)


def _region():
	"""ISO-3166 code a number saved without its country code is read in: the default company's
	country, else the site's."""
	company = frappe.defaults.get_global_default("company")
	country = company and frappe.get_cached_value("Company", company, "country")
	country = country or frappe.db.get_single_value("System Settings", "country")
	code = country and frappe.get_cached_value("Country", country, "code")
	return (code or "").upper() or None


def _international(value, region=None):
	"""A phone as international digits (its country code first) when it reads as a number of
	`region` or carries its own code; else its digits as written."""
	import phonenumbers

	text = cstr(value).strip()
	try:
		number = phonenumbers.parse(text, region)
		if phonenumbers.is_valid_number(number):
			return phonenumbers.format_number(number, phonenumbers.PhoneNumberFormat.E164).lstrip("+")
	except phonenumbers.NumberParseException:
		pass
	return text


def clean(channel, value, region=None):
	"""The address someone outside is reached at on `channel`: a phone as international digits, a
	plain email; "" when it is neither."""
	if channel == "WhatsApp":
		return rules.clean_address(channel, _international(value, region or _region()))
	return rules.clean_address(channel, value)


def addresses(doctype, name):
	"""[{channel, address, hint}] where this person can be reached, read from their own record: a
	worker's mobile, a contact's phones and emails, a supplier's contacts'."""
	out = []
	region = _region()

	def add(channel, value):
		address = clean(channel, value, region)
		if not address:
			return
		for known in out:
			if known["channel"] != channel:
				continue
			if (channel == "WhatsApp" and rules.same_number(known["address"], address)) or (
				known["address"] == address
			):
				return
		out.append({"channel": channel, "address": address, "hint": rules.masked_address(channel, address)})

	if doctype == "Employee":
		add("WhatsApp", frappe.db.get_value("Employee", name, "cell_number"))
		return out
	contacts = [name] if doctype == "Contact" else _contacts_of(doctype, name)
	for contact in contacts:
		for phone in frappe.get_all(
			"Contact Phone",
			filters={"parent": contact, "parenttype": "Contact"},
			fields=["phone"],
			order_by="is_primary_mobile_no desc, idx asc",
		):
			add("WhatsApp", phone.phone)
		for email in frappe.get_all(
			"Contact Email",
			filters={"parent": contact, "parenttype": "Contact"},
			fields=["email_id"],
			order_by="is_primary desc, idx asc",
		):
			add("Email", email.email_id)
	if doctype == "Supplier":
		meta = frappe.get_meta("Supplier")
		fields = [f for f in ("mobile_no", "email_id") if meta.has_field(f)]
		row = frappe.db.get_value("Supplier", name, fields, as_dict=True) if fields else None
		if row:
			add("WhatsApp", row.get("mobile_no"))
			add("Email", row.get("email_id"))
	return out


def _customer_contact(contact):
	"""A contact who is someone's customer (a Customer's, or a deal's or lead's person)."""
	if frappe.db.exists(
		"Dynamic Link",
		{"parent": contact, "parenttype": "Contact", "link_doctype": ("in", ("Customer", *CONVERSATIONS))},
	):
		return True
	return bool(
		frappe.db.exists("DocType", "CRM Contacts") and frappe.db.exists("CRM Contacts", {"contact": contact})
	)


def _supplier_contact(contact):
	return bool(
		frappe.db.exists(
			"Dynamic Link", {"parent": contact, "parenttype": "Contact", "link_doctype": "Supplier"}
		)
	)


def display_name(doctype, name):
	field = {"Supplier": "supplier_name", "Contact": "full_name", "Employee": "employee_name"}.get(doctype)
	value = frappe.db.get_value(doctype, name, field) if field else None
	return cstr(value or name)[:140]


def _check_party(doctype, name):
	"""Who may be an outside member: never a customer (they stay in the inbox), never someone with an
	account (they join as a person of the room)."""
	if doctype == "Contact" and frappe.db.get_value("Contact", name, "user"):
		frappe.throw(
			_("{0} has a Muelle account: add them as a person of the room.").format(
				display_name(doctype, name)
			)
		)
	if doctype == "Contact" and _customer_contact(name):
		frappe.throw(
			_(
				"{0} is a customer: customers stay in the inbox. Send them a room's message with «Cliente»."
			).format(display_name(doctype, name))
		)
	if doctype == "Contact" and _supplier_contact(name):
		frappe.throw(
			_("{0} is a supplier's contact: add the supplier, at this contact's number or email.").format(
				display_name(doctype, name)
			)
		)
	if doctype == "Employee":
		row = frappe.db.get_value("Employee", name, ["user_id", "status"], as_dict=True)
		if row and row.user_id:
			frappe.throw(
				_("{0} has a Muelle account: add them as a person of the room.").format(
					display_name(doctype, name)
				)
			)
		if not row or row.status != "Active":
			frappe.throw(_("{0} is not an active worker.").format(display_name(doctype, name)))
	if doctype == "Supplier" and cint(frappe.db.get_value("Supplier", name, "disabled")):
		frappe.throw(_("{0} is a disabled supplier.").format(display_name(doctype, name)))


def _member(name):
	row = frappe.db.get_value(MEMBER, name, MEMBER_FIELDS, as_dict=True) if name else None
	if not row or row.member_type != "External":
		frappe.throw(_("That person is not in this room."), frappe.DoesNotExistError)
	return row


def _active(room, name):
	row = _member(name)
	if row.sala != room or row.left_on:
		frappe.throw(_("{0} is not in this room anymore.").format(row.display_name))
	return row


# ── the room's admin adds and takes out ──────────────────────────────────────


def _require_manager(room, user):
	if not access.manages(room, user):
		frappe.throw(
			_("Only the room's admin adds or takes out someone from outside."), frappe.PermissionError
		)


def candidates(room, query="", user=None):
	"""People from outside the room's admin may add, by name: [{doctype, name, label, kind, kind_label,
	addresses}] of the kinds the owner allows and the caller can read; a contact who is a customer and a
	worker with an account never show."""
	user = user or frappe.session.user
	row = access.require_read(room, user)
	access.require_open(row)
	require_on()
	_require_manager(room, user)
	query = cstr(query).strip()
	inside = {
		(m.party_doctype, m.party_name)
		for m in frappe.get_all(
			MEMBER,
			filters={"sala": room, "member_type": "External", "left_on": ("is", "not set")},
			fields=["party_doctype", "party_name"],
		)
	}
	like = f"%{query}%"
	searches = {
		"Supplier": (
			{"disabled": 0},
			{"supplier_name": ("like", like), "name": ("like", like)},
			"supplier_name",
		),
		"Contact": (
			{"user": ("is", "not set")},
			{"full_name": ("like", like), "company_name": ("like", like)},
			"full_name",
		),
		"Employee": (
			{"status": "Active", "user_id": ("is", "not set")},
			{"employee_name": ("like", like), "name": ("like", like)},
			"employee_name",
		),
	}
	out = []
	for kind, (filters, or_filters, label) in searches.items():
		if not on(kind) or not frappe.has_permission(kind, "read", user=user):
			continue
		found = frappe.get_list(
			kind,
			filters=filters,
			or_filters=or_filters if query else None,
			fields=["name", label],
			order_by=f"{label} asc",
			limit=8,
		)
		for party in found:
			if (kind, party.name) in inside:
				continue
			if kind == "Contact" and (_customer_contact(party.name) or _supplier_contact(party.name)):
				continue  # a customer stays in the inbox; a supplier's contact comes with its supplier
			out.append(
				{
					"doctype": kind,
					"name": party.name,
					"label": cstr(party.get(label) or party.name),
					"kind": kind,
					"kind_label": kind_label(kind),
					"addresses": [
						a
						for a in addresses(kind, party.name)
						if kind != "Employee" or a["channel"] == "WhatsApp"
					],
				}
			)
			if len(out) >= CANDIDATES_MAX:
				return out
	return out


def add(room, doctype, name, channel, address, user=None):
	"""Put someone from outside in the room at one of their own addresses; idempotent, and a person
	taken out comes back. Returns the room's outside list."""
	user = user or frappe.session.user
	row = access.require_read(room, user)
	access.require_open(row)
	if doctype not in rules.OUTSIDE_KINDS:
		frappe.throw(_("Choose a supplier, a contact or a worker."))
	require_on(doctype)
	_require_manager(room, user)
	if not name or not frappe.db.exists(doctype, name):
		frappe.throw(_("{0} {1} does not exist.").format(kind_label(doctype), name), frappe.DoesNotExistError)
	if not frappe.has_permission(doctype, "read", doc=name, user=user):
		frappe.throw(_("You cannot open {0}.").format(display_name(doctype, name)), frappe.PermissionError)
	_check_party(doctype, name)
	if channel not in rules.OUTSIDE_CHANNELS:
		frappe.throw(_("Choose WhatsApp or email."))
	if doctype == "Employee" and channel != "WhatsApp":
		frappe.throw(_("A worker without an account is reached on WhatsApp."))
	wanted = clean(channel, address)
	found = next(
		(
			a
			for a in addresses(doctype, name)
			if a["channel"] == channel
			and (
				a["address"] == wanted or (channel == "WhatsApp" and rules.same_number(a["address"], wanted))
			)
		),
		None,
	)
	if not found:
		frappe.throw(_("Use a number or an email saved on their record. Add it there first."))
	label = display_name(doctype, name)
	existing = frappe.db.get_value(
		MEMBER,
		{"sala": room, "member_type": "External", "party_doctype": doctype, "party_name": name},
		["name", "left_on", "channel", "address"],
		as_dict=True,
	)
	same = bool(existing) and _same_address(channel, existing.channel, existing.address, found["address"])
	if same and not existing.left_on:
		return listing(room, user)
	values = {
		"display_name": label,
		"channel": channel,
		"address": existing.address if same else found["address"],
		"left_on": None,
		"added_by": user,
	}
	if existing:
		if not same:
			# a new address is not the one a worker's phone confirmed
			values.update(confirmed_on=None, pending_address=None)
		frappe.db.set_value(MEMBER, existing.name, values, update_modified=True)
	else:
		frappe.get_doc(
			{
				"doctype": MEMBER,
				"sala": room,
				"member_type": "External",
				"party_doctype": doctype,
				"party_name": name,
				"role": "Member",
				**values,
			}
		).insert(ignore_permissions=True)
	rooms._system_message(room, _("{0} added {1} from outside").format(rooms.person_name(user), label), user)
	_notify(room)
	return listing(room, user)


def _same_address(channel, other_channel, a, b):
	if channel != other_channel:
		return False
	return rules.same_number(a, b) if channel == "WhatsApp" else bool(a) and a == b


def remove(room, member, user=None):
	user = user or frappe.session.user
	access.require_read(room, user)
	row = _active(room, member)
	if not access.manages(room, user) and row.added_by != user:
		frappe.throw(_("Only the room's admin takes someone out."), frappe.PermissionError)
	frappe.db.set_value(MEMBER, row.name, {"left_on": now_datetime()}, update_modified=True)
	rooms._system_message(room, _("{0} took {1} out").format(rooms.person_name(user), row.display_name), user)
	_notify(room)
	return listing(room, user)


def _notify(room):
	from crm.salas import messages

	messages.notify_members(room, {"type": "members"})


def listing(room, user=None):
	"""The room's people from outside as its members see them: name, kind, channel and a hint of the
	address, whether what goes to them waits in review, and a worker's number confirmation."""
	user = user or frappe.session.user
	if not on():
		return []
	manages = access.manages(room, user)
	out = []
	for m in frappe.get_all(
		MEMBER,
		filters={"sala": room, "member_type": "External", "left_on": ("is", "not set")},
		fields=MEMBER_FIELDS,
		order_by="creation asc",
	):
		out.append(
			{
				"member": m.name,
				"name": m.display_name,
				"kind": m.party_doctype,
				"kind_label": kind_label(m.party_doctype),
				"channel": m.channel,
				"hint": rules.masked_address(m.channel, m.address),
				"reviewed": reviewed(m),
				"confirmable": m.party_doctype == "Employee" and m.channel == "WhatsApp",
				"confirmed": bool(m.confirmed_on),
				"pending": rules.masked_address("WhatsApp", m.pending_address) if m.pending_address else "",
				"can_remove": manages or m.added_by == user,
			}
		)
	return out


# ── the record's customer ────────────────────────────────────────────────────


def customer_of(doctype, name):
	"""(doctype, name) of the customer conversation a record is about: a deal or a lead itself, what an
	installed app says (`salas_customer_conversation`), else the record's own link to one."""
	if not doctype or not name:
		return None
	if doctype in CONVERSATIONS:
		return (doctype, name)
	for path in reversed(frappe.get_hooks(CUSTOMER_HOOK) or []):
		try:
			found = frappe.get_attr(path)(doctype, name)
		except Exception:
			frappe.log_error(frappe.get_traceback(), "salas: customer conversation")
			continue
		if found and len(found) == 2 and found[0] in CONVERSATIONS and found[1]:
			return (found[0], found[1])
	meta = frappe.get_meta(doctype)
	for field in meta.fields:
		if field.fieldtype == "Link" and field.options in CONVERSATIONS:
			value = frappe.db.get_value(doctype, name, field.fieldname)
			if value:
				return (field.options, value)
	return None


def customer(row, user=None):
	"""The room's customer conversation for this person: {doctype, name, label, route}, or None (no
	customer, or one they cannot open)."""
	user = user or frappe.session.user
	found = customer_of(row.get("linked_doctype"), row.get("linked_name"))
	if not found or not access.record_readable(found[0], found[1], user):
		return None
	from crm.avisos.resolve import record_label

	return {
		"doctype": found[0],
		"name": found[1],
		"label": cstr(record_label(found[0], found[1]) or found[1]),
		"route": {"name": "Inbox", "query": {"deal": found[1], "doctype": found[0]}},
		"can_send": bool(on() and sender()),
	}


# ── a message that goes outside ──────────────────────────────────────────────


def prepare(row, outside=None, to_customer=False, files=None, text="", user=None):
	"""Check a message's people from outside (member names) and its customer before it is written:
	→ (members, conversation). Throws with what to change."""
	user = user or frappe.session.user
	names = list(dict.fromkeys(n for n in (outside or []) if isinstance(n, str) and n))
	if not names and not to_customer:
		return [], None
	require_on()
	if files:
		frappe.throw(
			_("Files stay in the room: only text goes outside. Send the file without anyone from outside.")
		)
	if not text:
		frappe.throw(_("Write what goes to them."))
	members = []
	for name in names:
		member = _active(row.name, name)
		if not on(member.party_doctype):
			frappe.throw(
				_("{0} cannot be in rooms in this business. The owner allows them in Ajustes, Salas.").format(
					kind_label(member.party_doctype)
				)
			)
		member["reviewed"] = reviewed(member)
		members.append(member)
	conversation = None
	if to_customer:
		conversation = customer_of(row.linked_doctype, row.linked_name)
		if not conversation or not access.record_readable(conversation[0], conversation[1], user):
			frappe.throw(_("This room's record has no customer conversation you can open."))
	return members, conversation


def dispatch(message, members, conversation, user):
	"""Hand the message to the app that reaches people outside (`salas_outside_send`): it writes each
	person's Sala Entrega row (`record`), puts what must be reviewed in its review queue, and sends
	only to a member whose `reviewed` is False."""
	frappe.get_attr(sender())(message=message, members=members, customer=conversation, user=user)


def record(message, channel, status, member=None, review=None, provider_id=None, reason=None, cost="Free"):
	"""One delivery row for a message to someone outside (`member`) or to the customer (no member)."""
	sala = frappe.db.get_value(MESSAGE, message, "sala")
	doc = frappe.get_doc(
		{
			"doctype": ENTREGA,
			"message": message,
			"sala": sala,
			"member": member,
			"channel": channel,
			"status": status,
			"review": review,
			"provider_id": provider_id,
			"skip_reason": cstr(reason or "")[:140] or None,
			"cost_class": cost or "Free",
		}
	)
	# the room's own delivery log, written by the app that sends for the person who posted
	doc.insert(ignore_permissions=True)
	return doc.name


def update(name, **values):
	"""Move a delivery row (status, provider_id, skip_reason) and tell the room's members."""
	values = {k: v for k, v in values.items() if k in ("status", "provider_id", "skip_reason", "cost_class")}
	if "skip_reason" in values:
		values["skip_reason"] = cstr(values["skip_reason"] or "")[:140] or None
	frappe.db.set_value(ENTREGA, name, values, update_modified=True)
	row = frappe.db.get_value(ENTREGA, name, ["sala", "message"], as_dict=True)
	if row and row.sala:
		from crm.salas import messages

		messages.notify_members(row.sala, {"type": "message", "message": row.message})


def states(message_name):
	"""What became of a message to people outside: {people: [{name, state, reason}], customer: state}."""
	rows = frappe.get_all(
		ENTREGA,
		filters={"message": message_name, "user": ("is", "not set")},
		fields=["member", "status", "skip_reason"],
		order_by="creation asc",
	)
	names = {}
	members = [r.member for r in rows if r.member]
	if members:
		names = dict(
			frappe.get_all(
				MEMBER, filters={"name": ("in", members)}, fields=["name", "display_name"], as_list=True
			)
		)
	people, customer_state = [], None
	for r in rows:
		state = {"state": STATES.get(r.status, "failed"), "reason": cstr(r.skip_reason or "")}
		if r.member:
			people.append({"name": names.get(r.member) or "", **state})
		else:
			customer_state = state
	return {"people": people, "customer": customer_state}


# ── what someone outside answers ─────────────────────────────────────────────


def members_at(channel, address):
	"""The active outside members reached at this address, in open rooms, newest first."""
	if not on():
		return []
	if channel == "WhatsApp":
		digits = rules.phone_digits(address)
		if not digits:
			return []
		tail = rules.number_tail(digits)
		# the same trailing digits, or a shorter saved number that ends this one
		rows = frappe.db.sql(
			"""select m.name from `tabSala Miembro` m join `tabSala` s on s.name = m.sala
			where m.member_type = 'External' and m.channel = 'WhatsApp' and m.left_on is null
				and s.status = 'Open'
				and (right(m.address, %(n)s) = %(tail)s
					or (char_length(m.address) < %(n)s and right(%(tail)s, char_length(m.address)) = m.address))
			order by m.modified desc limit 50""",
			{"n": len(tail), "tail": tail},
			pluck=True,
		)
	else:
		email = rules.email_address(address)
		if not email:
			return []
		rows = frappe.db.sql(
			"""select m.name from `tabSala Miembro` m join `tabSala` s on s.name = m.sala
			where m.member_type = 'External' and m.channel = 'Email' and m.left_on is null
				and s.status = 'Open' and m.address = %(email)s
			order by m.modified desc limit 50""",
			{"email": email},
			pluck=True,
		)
	return [frappe.db.get_value(MEMBER, name, MEMBER_FIELDS, as_dict=True) for name in rows]


def post_from(
	member, body="", files=None, reply_to=None, client_id=None, source_channel="WhatsApp", mention=None
):
	"""What an outside member answered, into their room under their name. Server code only: the app that
	received it matched the sender to this member. `files`: File names already attached to the room.
	`mention`: the person in the room to tell (who wrote what they answer). Returns the message name;
	a repeat of `client_id` returns the first."""
	from crm.salas import messages

	row = _member(member)
	if row.left_on or not on(row.party_doctype):
		frappe.throw(_("{0} is not in this room anymore.").format(row.display_name))
	room = frappe.db.get_value(access.ROOM, row.sala, ["name", "title", "status"], as_dict=True)
	access.require_open(room)
	client_id = cstr(client_id or "")[:64] or None
	if client_id:
		existing = frappe.db.get_value(
			MESSAGE, {"sala": room.name, "external_member": row.name, "client_id": client_id}, "name"
		)
		if existing:
			return existing
	text = rules.clean_body(body)
	names = [n for n in (files or []) if isinstance(n, str)][: rules.FILES_MAX]
	attached = []
	if names:
		found = frappe.get_all(
			"File",
			filters={
				"name": ("in", names),
				"attached_to_doctype": access.ROOM,
				"attached_to_name": room.name,
			},
			fields=["name", "file_name", "file_url"],
		)
		attached = [
			{
				"name": f.name,
				"file_name": f.file_name,
				"url": f.file_url,
				"kind": rules.file_kind(f.file_name),
			}
			for f in found
		]
	if not text and not attached:
		frappe.throw(_("Write something or attach a file."))
	if reply_to and frappe.db.get_value(MESSAGE, reply_to, "sala") != room.name:
		reply_to = None
	source = source_channel if source_channel in messages.SOURCES else "WhatsApp"
	targets = [mention] if mention and mention in rooms.active_users(room.name) else []
	message = frappe.get_doc(
		{
			"doctype": MESSAGE,
			"sala": room.name,
			"kind": "File" if attached and not text else "Text",
			"sender_name": row.display_name,
			"source_channel": source,
			"body": text,
			"attachments": json.dumps(attached) if attached else None,
			"mentions": json.dumps(targets) if targets else None,
			"reply_to": reply_to,
			"client_id": client_id,
			"external_member": row.name,
		}
	)
	message.insert(ignore_permissions=True)
	messages._touch(room.name, rules.preview(text, len(attached)), message.creation)
	if targets:
		_answer_aviso(room, message, targets, row.display_name)
	messages.notify_members(room.name, {"type": "message", "message": message.name})
	return message.name


def _answer_aviso(room, message, targets, who):
	from frappe.desk.doctype.notification_log.notification_log import make_notification_logs

	show = settings.get()["show_text"]
	make_notification_logs(
		{
			"type": "Mention",
			"document_type": access.ROOM,
			"document_name": room.name,
			"subject": _("{0} answered in «{1}»").format(frappe.bold(who), frappe.bold(room.title)),
			"email_content": frappe.utils.escape_html(rules.preview(message.body)) if show else "",
		},
		targets,
	)


# ── a worker's own phone confirms their number ───────────────────────────────


def confirm_code(room, member, user=None):
	"""A one-time code for a worker's phone to send to the business's WhatsApp: {code, url, qr, minutes}.
	The number that sends it waits for a yes in the room (`confirm`)."""
	user = user or frappe.session.user
	access.require_read(room, user)
	_require_manager(room, user)
	row = _active(room, member)
	if row.party_doctype != "Employee" or row.channel != "WhatsApp":
		frappe.throw(_("Only a worker's WhatsApp number is confirmed from their phone."))
	code = rules.new_outside_code(secrets.choice)
	frappe.cache.set_value(
		_CODE_KEY.format(code), {"member": row.name, "by": user}, expires_in_sec=CODE_MINUTES * 60
	)
	text = _("This is my WhatsApp for the rooms of {0}. Code: {1}").format(_business(), code)
	url = None
	for path in reversed(frappe.get_hooks(LINK_HOOK) or []):
		try:
			url = frappe.get_attr(path)(text)
		except Exception:
			frappe.log_error(frappe.get_traceback(), "salas: outside link")
		if url:
			break
	return {"code": code, "url": url, "qr": _qr(url) if url else None, "minutes": CODE_MINUTES}


def _business():
	company = frappe.defaults.get_global_default("company")
	return cstr(company or frappe.utils.get_host_name() or "")


def _qr(url):
	import base64
	import io

	from pyqrcode import create

	buffer = io.BytesIO()
	create(url, error="M").svg(buffer, scale=4, xmldecl=False, omithw=True, quiet_zone=2)
	return "data:image/svg+xml;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")


def _record_number(row, digits):
	"""The member's address `digits` is a spelling of: the number they were added at, else one on their
	record now; None when the number is neither."""
	if rules.same_number(row.address, digits):
		return row.address
	for way in addresses(row.party_doctype, row.party_name):
		if way["channel"] == "WhatsApp" and rules.same_number(way["address"], digits):
			return way["address"]
	return None


def _alert(user, row, subject):
	if not user:
		return
	frappe.get_doc(
		{
			"doctype": "Notification Log",
			"for_user": user,
			"type": "Alert",
			"subject": subject,
			"document_type": access.ROOM,
			"document_name": row.sala,
		}
	).insert(ignore_permissions=True)


def propose(text, number):
	"""A WhatsApp message from `number` that carries a live code: when the number is the worker's own
	(on their record), it waits on their member for the yes of whoever manages the room. Server code
	(the app that received it). → the member, or None."""
	digits = rules.phone_digits(number)
	if not digits:
		return None
	for code in rules.outside_codes(text):
		key = _CODE_KEY.format(code)
		data = frappe.cache.get_value(key)
		if not isinstance(data, dict) or not data.get("member"):
			continue
		frappe.cache.delete_value(key)
		row = frappe.db.get_value(MEMBER, data["member"], MEMBER_FIELDS, as_dict=True)
		if not row or row.left_on:
			return None
		hint = rules.masked_address("WhatsApp", digits)
		if not _record_number(row, digits):
			# a code proves only a phone the worker's record already names: any other number stays out
			_alert(
				data.get("by"),
				row,
				_(
					"{0}'s code came from {1}, a number that is not on their record. Save their number there, then show them a new code."
				).format(row.display_name, hint),
			)
			return None
		frappe.db.set_value(MEMBER, row.name, {"pending_address": digits}, update_modified=True)
		_notify(row.sala)
		_alert(
			data.get("by"),
			row,
			_("{0} sent the code from {1}: confirm it in the room.").format(row.display_name, hint),
		)
		return row.name
	return None


def confirm(room, member, user=None):
	"""The yes: the number that sent the worker's code is theirs."""
	user = user or frappe.session.user
	access.require_read(room, user)
	_require_manager(room, user)
	row = _active(room, member)
	if not row.pending_address:
		frappe.throw(_("No number is waiting. Show them the code again."))
	number = _record_number(row, row.pending_address)
	if not number:
		frappe.throw(
			_("The number that sent the code is not on {0}'s record: decline it.").format(row.display_name)
		)
	frappe.db.set_value(
		MEMBER,
		row.name,
		{"address": number, "pending_address": None, "confirmed_on": now_datetime()},
		update_modified=True,
	)
	rooms._system_message(
		room,
		_("{0} confirmed the WhatsApp of {1}").format(rooms.person_name(user), row.display_name),
		user,
	)
	_notify(room)
	return listing(room, user)


def decline(room, member, user=None):
	user = user or frappe.session.user
	access.require_read(room, user)
	_require_manager(room, user)
	row = _active(room, member)
	frappe.db.set_value(MEMBER, row.name, {"pending_address": None}, update_modified=True)
	_notify(room)
	return listing(room, user)
